package cc.lik.zenNavigator.navtab;

import cc.lik.zenNavigator.dto.LinkDetailDTO;
import cc.lik.zenNavigator.entity.NavTabState;
import cc.lik.zenNavigator.entity.NavUserBookmark;
import cc.lik.zenNavigator.finders.NavFinder;
import cc.lik.zenNavigator.service.SettingConfigGetter;
import cc.lik.zenNavigator.util.LinkRequest;
import cc.lik.zenNavigator.vo.NavGroupVo;
import cc.lik.zenNavigator.vo.NavSiteVo;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.regex.Pattern;
import java.util.zip.CRC32;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.pf4j.PluginWrapper;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferLimitException;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.core.io.buffer.DefaultDataBufferFactory;
import org.springframework.data.domain.Sort;
import org.springframework.http.MediaType;
import org.springframework.http.codec.multipart.FilePart;
import org.springframework.http.codec.multipart.FormFieldPart;
import org.springframework.http.codec.multipart.Part;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.web.reactive.function.server.ServerRequest;
import org.springframework.web.reactive.function.server.ServerResponse;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;
import run.halo.app.core.extension.User;
import run.halo.app.core.extension.attachment.Attachment;
import run.halo.app.core.extension.attachment.Policy;
import run.halo.app.core.extension.service.AttachmentService;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.app.extension.index.query.QueryFactory;

/**
 * Reactive backend service implementing 1:1 parity with Typecho NavTab's Widget.php,
 * enhanced with dedicated per-user bookmark persistence ({@link NavUserBookmark})
 * and configurable custom wallpaper uploads backed by Halo {@link AttachmentService}.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class NavTabService {

    public static final String ASSET_BASE = "/plugins/ZenNavigator/assets/static/navtab";
    public static final String NAVTAB_API_URL = "/apis/api.zenNavigator.lik.cc/v1alpha1/navtab";
    private static final String DEFAULT_STATE_NAME = "navtab-state-default";
    private static final String DEFAULT_POLICY_NAME = "default-policy";
    private static final int MAX_CUSTOM_WALLPAPERS_PER_USER = 20;
    private static final String STARTUP_VER = String.valueOf(Instant.now().getEpochSecond());

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final ZoneId ZONE = ZoneId.systemDefault();
    private static final DateTimeFormatter MEMO_FMT =
        DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm").withZone(ZONE);

    private static final Pattern HEX_COLOR = Pattern.compile("^#[0-9a-fA-F]{3,6}$");
    private static final Pattern DATE_PATTERN = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");
    private static final Pattern IMG_BG_PATTERN = Pattern.compile("^img:https?://[^\\s'\"()<>\\\\]+$", Pattern.CASE_INSENSITIVE);
    private static final Pattern GRADIENT_PATTERN = Pattern.compile("^(linear|radial|conic)-gradient\\(", Pattern.CASE_INSENSITIVE);
    private static final Pattern RID_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{1,40}$");
    private static final Pattern NON_SCHEME_PROTO = Pattern.compile("^[a-z][a-z0-9+.-]*:(?!\\d)", Pattern.CASE_INSENSITIVE);
    private static final Pattern HTTP_PROTO = Pattern.compile("^https?://", Pattern.CASE_INSENSITIVE);

    private static final Set<String> SUPPORTED_CARD_TYPES = Set.of(
        "note", "calendar", "anniversary", "countdown", "amount", "food",
        "image", "devtools", "ext", "calc", "conv", "sweeper", "game2048",
        "breakout", "todo",
        "pomodoro", "qrcode", "password", "palette", "worldclock", "markdown"
    );

    private static final Set<String> SIMPLE_SIZE_CARD_TYPES = Set.of(
        "calendar", "note", "image", "devtools", "calc",
        "conv", "sweeper", "game2048", "breakout", "todo",
        "pomodoro", "qrcode", "password", "palette", "worldclock", "markdown"
    );

    private static final Set<String> VALID_GAMES = Set.of("sweeper", "game2048", "breakout");

    private static final List<String> TOOL_CSS_DIRS = List.of(
        "amount", "anniversary", "breakout", "calc", "calendar", "conv",
        "countdown", "devtools", "ext", "food", "game2048", "image",
        "note", "sweeper", "todo",
        "pomodoro", "qrcode", "password", "palette", "worldclock", "markdown"
    );

    private static final List<String> TOOL_JS_DIRS = List.of(
        "amount", "breakout", "calc", "conv", "countdown", "devtools",
        "ext", "food", "game2048", "image", "note", "sweeper", "todo",
        "pomodoro", "qrcode", "password", "palette", "worldclock", "markdown"
    );

    private static final List<Map<String, String>> ENGINES = List.of(
        Map.of("key", "baidu", "name", "百度", "url", "https://www.baidu.com/s?wd="),
        Map.of("key", "bing", "name", "必应", "url", "https://www.bing.com/search?q="),
        Map.of("key", "google", "name", "Google", "url", "https://www.google.com/search?q="),
        Map.of("key", "ddg", "name", "DuckDuckGo", "url", "https://duckduckgo.com/?q=")
    );

    private static final List<String> BUILTIN_WALLPAPERS = buildBuiltinWallpapers();
    private volatile List<CatalogSite> cachedCatalog;

    private final ReactiveExtensionClient extensionClient;
    private final AttachmentService attachmentService;
    private final NavFinder navFinder;
    private final SettingConfigGetter settingConfigGetter;
    private final NavTabCalendarService calendarService;
    private final NavTabTileRenderer tileRenderer;
    private final PluginWrapper pluginWrapper;

    private record UserContext(
        boolean loggedIn,
        boolean admin,
        String username,
        String displayName,
        String avatarUrl,
        String stateName
    ) {
        String sortToken() {
            if (!loggedIn || StringUtils.isBlank(username)) {
                return "";
            }
            return sha256Hex("zen-navigator-navtab-v1:" + username).substring(0, 32);
        }
    }

    private record ParsedPostRequest(Map<String, String> params, FilePart filePart) {
    }

    private record CatalogSite(int id, String name, String url, String desc, String icon, String cat) {
    }

    private record PoolEntry(
        int id,
        String siteName,
        String name,
        String url,
        String icon,
        String desc,
        String bg,
        String cat,
        String catId,
        int defaultSort,
        boolean defaultVisible
    ) {
    }

    /* ---------------- Page Model Builder (GET /nav) ---------------- */

    public Mono<Map<String, Object>> buildPageModel(ServerRequest request) {
        return Mono.zip(
            resolveUserContext(),
            loadConfig(),
            navFinder.getFullNavigation().collectList()
        ).flatMap(tuple -> {
            UserContext user = tuple.getT1();
            SettingConfigGetter.BasicsConfig cfg = tuple.getT2();
            List<NavGroupVo> groups = tuple.getT3();

            return Mono.zip(
                loadEffectiveState(user, true),
                listUserBookmarks(user)
            ).map(stateAndBookmarks -> {
                NavTabState state = stateAndBookmarks.getT1();
                List<NavUserBookmark> userBookmarks = stateAndBookmarks.getT2();

                String pluginVer = pluginWrapper.getDescriptor().getVersion();
                String assetVer = pluginVer + "-" + STARTUP_VER;
                String navUrl = buildNavAbsoluteUrl(request);

                boolean allowCustomWp = isCustomWallpaperAllowed(cfg);
                int maxWpMb = NavTabImageValidator.resolveMaxSizeMb(cfg.getMaxWallpaperSizeMb());
                List<String> customWpUrls = extractCustomWallpaperUrls(state.getSpec());
                List<String> wallpapers = buildUserWallpaperList(cfg, state.getSpec());

                NavTabState.WallpaperLook wpLook = resolveWallpaperLook(state, cfg);
                String bgRaw = StringUtils.defaultString(wpLook.getUrl()).trim();
                boolean hasWallpaper = !bgRaw.isEmpty();
                String bgCss = formatBgCss(bgRaw);
                String wpPreload = (!bgRaw.isEmpty() && !GRADIENT_PATTERN.matcher(bgRaw).find()) ? bgRaw : "";
                int wpBrightness = clamp(wpLook.getBrightness(), 0, 100);
                int wpBlur = clamp(wpLook.getBlur(), 0, 100);
                double wpBlurPx = Math.round(wpBlur * 0.24 * 100.0) / 100.0;
                double wpBrightRatio = Math.round((wpBrightness / 100.0) * 1000.0) / 1000.0;
                double scrimA = Math.round(((100 - wpBrightness) / 100.0) * 0.46 * 1000.0) / 1000.0;
                String wpStyle = hasWallpaper
                    ? "--wp-img: " + bgCss + "; --wp-filter: brightness(" + wpBrightRatio
                        + ") blur(" + wpBlurPx + "px); --wp-blur-px: " + wpBlurPx + "px;"
                    : "";

                // Engines
                String defaultEngineKey = StringUtils.defaultIfBlank(cfg.getDefaultEngine(), "baidu").toLowerCase(Locale.ROOT);
                Map<String, String> engineIcons = new LinkedHashMap<>();
                List<Map<String, String>> engineList = new ArrayList<>();
                Map<String, String> activeEngine = ENGINES.get(0);
                for (Map<String, String> e : ENGINES) {
                    String key = e.get("key");
                    String ico = ASSET_BASE + "/assets/engines/" + key + ".svg";
                    engineIcons.put(key, ico);
                    Map<String, String> item = new LinkedHashMap<>();
                    item.put("key", key);
                    item.put("name", e.get("name"));
                    item.put("url", e.get("url"));
                    item.put("icon", ico);
                    engineList.add(item);
                    if (key.equals(defaultEngineKey)) {
                        activeEngine = item;
                    }
                }

                // Assemble desktop tiles (links + folders + cards)
                Map<Integer, PoolEntry> pool = buildPublicPool(groups);
                NavTabState.NavTabStateSpec spec = state.getSpec();
                Map<Integer, NavTabState.PickItem> pickMap = indexPicks(spec.getPicks());
                Map<Integer, List<NavTabTileRenderer.LinkView>> folderLinks = new LinkedHashMap<>();
                for (NavTabState.FolderItem f : safeList(spec.getFolders())) {
                    folderLinks.put(f.getId(), new ArrayList<>());
                }

                List<NavTabTileRenderer.LinkView> desktopLinks = new ArrayList<>();
                Map<String, Integer> catCounts = new LinkedHashMap<>();
                Map<String, String> catNames = new LinkedHashMap<>();
                Map<String, String> catIcons = new LinkedHashMap<>();
                Set<String> customCatIds = new LinkedHashSet<>();
                Set<String> hiddenCatSet = new LinkedHashSet<>(safeList(spec.getHiddenCategories()));
                List<Map<String, String>> hiddenDefaultCats = new ArrayList<>();

                for (NavGroupVo g : groups) {
                    if (g.getMetadata() != null && g.getSpec() != null && StringUtils.isNotBlank(g.getSpec().getName())) {
                        String gid = g.getMetadata().getName();
                        String gname = g.getSpec().getName().trim();
                        String gicon = resolveCategoryIcon(gname);
                        if (hiddenCatSet.contains(gid)) {
                            hiddenDefaultCats.add(Map.of("id", gid, "name", gname, "icon", gicon));
                            continue;
                        }
                        catNames.put(gid, gname);
                        catIcons.put(gid, gicon);
                        catCounts.put(gid, 0);
                    }
                }
                List<NavTabState.CustomCategory> customCats = new ArrayList<>(safeList(spec.getCustomCategories()));
                customCats.sort(Comparator.comparingInt(NavTabState.CustomCategory::getSort));
                for (NavTabState.CustomCategory cc : customCats) {
                    if (cc != null && StringUtils.isNotBlank(cc.getId()) && StringUtils.isNotBlank(cc.getName())) {
                        String cid = cc.getId().trim();
                        String cname = cc.getName().trim();
                        String cicon = normalizeCatIcon(cc.getIcon(), cname);
                        catNames.put(cid, cname);
                        catIcons.put(cid, cicon);
                        catCounts.put(cid, 0);
                        customCatIds.add(cid);
                    }
                }
                int totalSites = 0;

                // 1. Public pool links (Halo NavSite + picked catalog items)
                for (PoolEntry entry : pool.values()) {
                    NavTabState.PickItem pick = pickMap.get(entry.id());
                    boolean visible = pick != null ? !pick.isHidden() : entry.defaultVisible();
                    if (!visible) {
                        continue;
                    }
                    int sort = pick != null ? pick.getSort() : entry.defaultSort();
                    int folderId = pick != null ? pick.getFolderId() : 0;
                    String note = pick != null && user.loggedIn() ? StringUtils.defaultString(pick.getNote()) : "";
                    String rawCatId = (pick != null && StringUtils.isNotBlank(pick.getCatId()))
                        ? pick.getCatId().trim()
                        : StringUtils.defaultIfBlank(entry.catId(), "all");
                    String effCatId = catNames.containsKey(rawCatId) ? rawCatId : "all";
                    String effCatName = "all".equals(effCatId) ? "主页" : catNames.get(effCatId);

                    NavTabTileRenderer.LinkView lv = new NavTabTileRenderer.LinkView(
                        entry.id(), entry.siteName(), entry.name(), entry.url(),
                        entry.icon(), entry.desc(), entry.bg(), sort, note, effCatName, effCatId
                    );
                    totalSites++;
                    if (folderId > 0 && folderLinks.containsKey(folderId)) {
                        folderLinks.get(folderId).add(lv);
                    } else {
                        desktopLinks.add(lv);
                        if (!"all".equals(effCatId)) {
                            catCounts.merge(effCatId, 1, Integer::sum);
                        }
                    }
                }

                // 2. Per-user saved personal bookmarks (NavUserBookmark Extension)
                Set<Integer> seenPersonalIds = new LinkedHashSet<>();
                for (NavUserBookmark bm : userBookmarks) {
                    if (bm.getSpec() == null) {
                        continue;
                    }
                    NavUserBookmark.NavUserBookmarkSpec bs = bm.getSpec();
                    int id = bs.getLinkId();
                    if (id <= 0 || !seenPersonalIds.add(id)) {
                        continue;
                    }
                    NavTabState.PickItem pick = pickMap.get(id);
                    if (pick != null && pick.isHidden()) {
                        continue;
                    }
                    int sort = pick != null ? pick.getSort() : bs.getSort();
                    int folderId = bs.getFolderId() > 0 ? bs.getFolderId() : (pick != null ? pick.getFolderId() : 0);
                    String note = StringUtils.isNotEmpty(bs.getNote())
                        ? bs.getNote()
                        : (pick != null ? StringUtils.defaultString(pick.getNote()) : "");
                    String rawCatId = StringUtils.isNotBlank(bs.getCatId())
                        ? bs.getCatId().trim()
                        : (pick != null && StringUtils.isNotBlank(pick.getCatId()) ? pick.getCatId().trim() : "all");
                    String effCatId = catNames.containsKey(rawCatId) ? rawCatId : "all";
                    String effCatName = "all".equals(effCatId) ? "主页" : catNames.get(effCatId);

                    NavTabTileRenderer.LinkView lv = new NavTabTileRenderer.LinkView(
                        id, "", bs.getName(), bs.getUrl(),
                        bs.getIcon(), bs.getDescription(), bs.getBg(), sort, note, effCatName, effCatId
                    );
                    totalSites++;
                    if (folderId > 0 && folderLinks.containsKey(folderId)) {
                        folderLinks.get(folderId).add(lv);
                    } else {
                        desktopLinks.add(lv);
                        if (!"all".equals(effCatId)) {
                            catCounts.merge(effCatId, 1, Integer::sum);
                        }
                    }
                }

                // 3. Legacy private links in NavTabState (backward compatibility)
                for (NavTabState.PrivateLink priv : safeList(spec.getPrivateLinks())) {
                    if (!seenPersonalIds.add(priv.getId())) {
                        continue;
                    }
                    NavTabState.PickItem pick = pickMap.get(priv.getId());
                    if (pick != null && pick.isHidden()) {
                        continue;
                    }
                    int sort = pick != null ? pick.getSort() : priv.getSort();
                    int folderId = pick != null ? pick.getFolderId() : 0;
                    String note = pick != null && user.loggedIn() ? StringUtils.defaultString(pick.getNote()) : "";
                    String rawCatId = StringUtils.isNotBlank(priv.getCatId())
                        ? priv.getCatId().trim()
                        : (pick != null && StringUtils.isNotBlank(pick.getCatId()) ? pick.getCatId().trim() : "all");
                    String effCatId = catNames.containsKey(rawCatId) ? rawCatId : "all";
                    String effCatName = "all".equals(effCatId) ? "主页" : catNames.get(effCatId);

                    NavTabTileRenderer.LinkView lv = new NavTabTileRenderer.LinkView(
                        priv.getId(), "", priv.getName(), priv.getUrl(),
                        priv.getIcon(), priv.getDescription(), priv.getBg(), sort, note, effCatName, effCatId
                    );
                    totalSites++;
                    if (folderId > 0 && folderLinks.containsKey(folderId)) {
                        folderLinks.get(folderId).add(lv);
                    } else {
                        desktopLinks.add(lv);
                        if (!"all".equals(effCatId)) {
                            catCounts.merge(effCatId, 1, Integer::sum);
                        }
                    }
                }

                // Build iTab-style sidebar category list: 主页 + visible Halo NavGroups + user custom categories
                List<Map<String, Object>> navCategories = new ArrayList<>();
                navCategories.add(Map.of(
                    "id", "all",
                    "name", "主页",
                    "icon", "home",
                    "custom", false,
                    "count", totalSites
                ));
                for (Map.Entry<String, String> ce : catNames.entrySet()) {
                    String cid = ce.getKey();
                    String cname = ce.getValue();
                    int cnt = catCounts.getOrDefault(cid, 0);
                    navCategories.add(Map.of(
                        "id", cid,
                        "name", cname,
                        "icon", catIcons.getOrDefault(cid, resolveCategoryIcon(cname)),
                        "custom", customCatIds.contains(cid),
                        "count", cnt
                    ));
                }

                // Sort items inside each folder and build FolderViews + folders-data JSON
                List<NavTabTileRenderer.FolderView> folderViews = new ArrayList<>();
                Map<Integer, Map<String, Object>> foldersJsonMap = new LinkedHashMap<>();
                for (NavTabState.FolderItem f : safeList(spec.getFolders())) {
                    List<NavTabTileRenderer.LinkView> items = folderLinks.getOrDefault(f.getId(), List.of());
                    items.sort(Comparator.comparingInt(NavTabTileRenderer.LinkView::sort));
                    folderViews.add(new NavTabTileRenderer.FolderView(f.getId(), f.getName(), f.getSort(), items));

                    List<Map<String, Object>> jsonItems = new ArrayList<>();
                    for (NavTabTileRenderer.LinkView it : items) {
                        Map<String, Object> ji = new LinkedHashMap<>();
                        ji.put("id", it.id());
                        ji.put("name", StringUtils.defaultString(it.name()));
                        ji.put("url", tileRenderer.safeUrl(it.url(), false));
                        ji.put("desc", StringUtils.defaultString(it.description()));
                        ji.put("icon", tileRenderer.iconOf(it.icon(), it.url()));
                        ji.put("hue", tileRenderer.hueOf(it.url(), it.name()));
                        ji.put("text", (StringUtils.defaultString(it.name()) + " "
                            + StringUtils.defaultString(it.description()) + " "
                            + StringUtils.defaultString(it.url())).toLowerCase(Locale.ROOT));
                        ji.put("note", StringUtils.defaultString(it.note()));
                        jsonItems.add(ji);
                    }
                    Map<String, Object> fj = new LinkedHashMap<>();
                    fj.put("name", StringUtils.defaultString(f.getName()));
                    fj.put("items", jsonItems);
                    foldersJsonMap.put(f.getId(), fj);
                }

                // Merge tiles (links + folders + cards) sorted by sort asc
                record RenderedTile(int sort, int order, String html) {}
                List<RenderedTile> renderedTiles = new ArrayList<>();
                int seq = 0;

                String panelUrl = "/console/navigation";
                for (NavTabTileRenderer.LinkView lv : desktopLinks) {
                    renderedTiles.add(new RenderedTile(
                        lv.sort(), seq++,
                        tileRenderer.renderLinkTile(lv, user.admin(), panelUrl)
                    ));
                }
                for (NavTabTileRenderer.FolderView fv : folderViews) {
                    renderedTiles.add(new RenderedTile(
                        fv.sort(), seq++,
                        tileRenderer.renderFolderTile(fv)
                    ));
                }

                List<NavTabState.MemoNote> userNotes = user.loggedIn() ? safeList(spec.getNotes()) : List.of();
                for (NavTabState.CardItem card : safeList(spec.getCards())) {
                    if ("hidden".equals(card.getType()) || "weather".equals(card.getType())) {
                        continue;
                    }
                    String html = tileRenderer.renderCardTile(
                        card, ASSET_BASE, assetVer, navUrl, userNotes, user.loggedIn()
                    );
                    if (!html.isEmpty()) {
                        renderedTiles.add(new RenderedTile(card.getSort(), seq++, html));
                    }
                }

                renderedTiles.sort(Comparator.comparingInt(RenderedTile::sort)
                    .thenComparingInt(RenderedTile::order));

                StringBuilder tilesHtml = new StringBuilder(8192);
                for (RenderedTile rt : renderedTiles) {
                    tilesHtml.append(rt.html());
                }

                // Auth URLs & display
                String loginUrl = "/login?redirect=/nav";
                String userUrl = user.loggedIn() ? (user.admin() ? "/console" : "/uc") : loginUrl;
                String userHint = user.loggedIn() ? (user.admin() ? "进入后台" : user.displayName()) : "登录";

                Map<String, Object> model = new HashMap<>();
                model.put("pageTitle", StringUtils.defaultIfBlank(cfg.getNavTitle(), "禅导航"));
                model.put("accent", "#4f6ef7");
                model.put("assetBase", ASSET_BASE);
                model.put("assetVer", assetVer);
                model.put("iconVer", STARTUP_VER);
                model.put("toolCssDirs", TOOL_CSS_DIRS);
                model.put("toolJsDirs", TOOL_JS_DIRS);

                model.put("hasWallpaper", hasWallpaper);
                model.put("wpPreload", wpPreload);
                model.put("wallpaperRaw", bgRaw);
                model.put("wallpapersJson", toJson(wallpapers));
                model.put("customWallpapersJson", toJson(customWpUrls));
                model.put("allowCustomWallpaper", user.loggedIn() && allowCustomWp);
                model.put("maxWallpaperSizeMb", maxWpMb);
                model.put("wpBrightness", wpBrightness);
                model.put("wpBlur", wpBlur);
                model.put("wpStyle", wpStyle);
                model.put("scrimStyle", "--scrim-a: " + scrimA);

                model.put("engine", activeEngine.get("key"));
                model.put("engineName", activeEngine.get("name"));
                model.put("engineUrl", activeEngine.get("url"));
                model.put("engineIcon", activeEngine.get("icon"));
                model.put("engineFirstChar", tileRenderer.firstChar(activeEngine.get("name")));
                model.put("engineList", engineList);
                model.put("engineListJson", toJson(engineList));
                model.put("engineIconsJson", toJson(engineIcons));
                model.put("newtab", "1");

                model.put("canEdit", user.loggedIn());
                model.put("isAdmin", user.admin());
                model.put("isLogin", user.loggedIn());
                model.put("userName", user.displayName());
                model.put("userFirstChar", tileRenderer.firstChar(user.displayName()));
                model.put("avatarUrl", StringUtils.defaultString(user.avatarUrl()));
                model.put("userUrl", userUrl);
                model.put("userHint", userHint);
                model.put("loginUrl", loginUrl);
                model.put("panelUrl", panelUrl);
                model.put("apiUrl", NAVTAB_API_URL);
                model.put("sortUrl", NAVTAB_API_URL);
                model.put("sortToken", user.sortToken());

                model.put("tilesHtml", tilesHtml.toString());
                model.put("navCategories", navCategories);
                model.put("hiddenDefaultCatsJson", toSafeScriptJson(hiddenDefaultCats));
                model.put("foldersJson", toSafeScriptJson(foldersJsonMap));
                model.put("totalSites", totalSites + renderedTiles.size());
                model.put("navtabVer", pluginVer);
                model.put("siteBio", StringUtils.defaultIfBlank(cfg.getMotto(), "化繁为简，专注所需"));
                model.put("showCopyright", !Boolean.TRUE.equals(cfg.getDisableCopyright()));
                model.put("holidaysJson", toSafeScriptJson(NavTabHolidays.clientMap()));
                model.put("holidayYearsJson", toSafeScriptJson(NavTabHolidays.years()));
                model.put("extBase", ASSET_BASE + "/assets/extension/");
                model.put("navUrl", navUrl);
                return model;
            });
        });
    }

    /* ---------------- GET Action Handler ---------------- */

    public Mono<ServerResponse> handleGetAction(ServerRequest request, String action) {
        return switch (action) {
            case "library" -> handleLibrary();
            case "calendar" -> handleCalendar(request);
            case "calendar-day" -> handleCalendarDay(request);
            case "bookmarks" -> handleListBookmarksApi();
            default -> jsonFail("未知操作");
        };
    }

    private Mono<ServerResponse> handleLibrary() {
        return Mono.zip(
            resolveUserContext(),
            navFinder.getFullNavigation().collectList()
        ).flatMap(tuple -> {
            UserContext user = tuple.getT1();
            List<NavGroupVo> groups = tuple.getT2();
            return loadEffectiveState(user, false).flatMap(state -> {
                Map<Integer, PoolEntry> pool = buildPublicPool(groups);
                Map<Integer, NavTabState.PickItem> pickMap = indexPicks(state.getSpec().getPicks());
                List<Map<String, Object>> items = new ArrayList<>();

                for (PoolEntry entry : pool.values()) {
                    String url = tileRenderer.safeUrl(entry.url(), false);
                    if (url.isEmpty()) {
                        continue;
                    }
                    NavTabState.PickItem pick = pickMap.get(entry.id());
                    boolean added = pick != null ? !pick.isHidden() : entry.defaultVisible();

                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("id", entry.id());
                    row.put("name", entry.name());
                    row.put("url", url);
                    row.put("desc", entry.desc());
                    row.put("icon", tileRenderer.iconOf(entry.icon(), url));
                    row.put("cat", StringUtils.defaultIfBlank(entry.cat(), "未分类"));
                    row.put("catId", StringUtils.defaultString(entry.catId()));
                    row.put("hue", tileRenderer.hueOf(url, entry.name()));
                    row.put("added", added);
                    items.add(row);
                }
                return jsonOk(Map.of("code", 1, "items", items));
            });
        });
    }

    private Mono<ServerResponse> handleCalendar(ServerRequest request) {
        int y = parseInt(request.queryParam("y").orElse("0"), 0);
        int m = parseInt(request.queryParam("m").orElse("0"), 0);
        int start = parseInt(request.queryParam("start").orElse("0"), 0);
        return jsonOk(calendarService.monthGrid(y, m, start));
    }

    private Mono<ServerResponse> handleCalendarDay(ServerRequest request) {
        int y = parseInt(request.queryParam("y").orElse("0"), 0);
        int m = parseInt(request.queryParam("m").orElse("0"), 0);
        int d = parseInt(request.queryParam("d").orElse("0"), 0);
        return jsonOk(calendarService.dayAlmanac(y, m, d));
    }

    /* ---------------- RESTful Per-User Bookmark Endpoints ---------------- */

    public Mono<ServerResponse> handleListBookmarksApi() {
        return resolveUserContext().flatMap(user -> {
            if (!user.loggedIn()) {
                return jsonFail("请先登录");
            }
            return listUserBookmarks(user).flatMap(list -> {
                List<Map<String, Object>> items = list.stream()
                    .sorted(Comparator.comparingInt(b -> b.getSpec() != null ? b.getSpec().getSort() : 0))
                    .map(this::bookmarkToMap)
                    .toList();
                return jsonOk(Map.of("code", 1, "owner", user.username(), "items", items));
            });
        });
    }

    public Mono<ServerResponse> handleCreateBookmarkRest(ServerRequest request) {
        return resolveUserContext().flatMap(user -> {
            if (!user.loggedIn()) {
                return jsonFail("请先登录");
            }
            return request.bodyToMono(new org.springframework.core.ParameterizedTypeReference<Map<String, Object>>() {})
                .defaultIfEmpty(Map.of())
                .flatMap(body -> {
                    Map<String, String> params = new LinkedHashMap<>();
                    body.forEach((k, v) -> {
                        if (v != null) {
                            params.put(k, v.toString());
                        }
                    });
                    params.put("token", user.sortToken());
                    return handleAddNew(params);
                });
        });
    }

    public Mono<ServerResponse> handleUpdateBookmarkRest(ServerRequest request) {
        String resourceName = request.pathVariable("name");
        return resolveUserContext().flatMap(user -> {
            if (!user.loggedIn()) {
                return jsonFail("请先登录");
            }
            return request.bodyToMono(new org.springframework.core.ParameterizedTypeReference<Map<String, Object>>() {})
                .defaultIfEmpty(Map.of())
                .flatMap(body -> extensionClient.fetch(NavUserBookmark.class, resourceName)
                    .flatMap(existing -> {
                        if (existing.getSpec() == null || !user.username().equals(existing.getSpec().getOwner())) {
                            return jsonFail("没有权限修改这条书签");
                        }
                        NavUserBookmark.NavUserBookmarkSpec spec = existing.getSpec();
                        if (body.containsKey("name")) {
                            String nm = truncate(str(body.get("name")).trim(), 120);
                            if (nm.isEmpty()) {
                                return jsonFail("书签名称不能为空");
                            }
                            spec.setName(nm);
                        }
                        if (body.containsKey("url")) {
                            String normalized = sanitizeHttpUrl(str(body.get("url")).trim());
                            if (normalized.isEmpty()) {
                                return jsonFail("只支持 http/https 地址");
                            }
                            spec.setUrl(normalized);
                            spec.setNormalizedUrl(normUrl(normalized));
                        }
                        if (body.containsKey("desc") || body.containsKey("description")) {
                            Object d = body.containsKey("description") ? body.get("description") : body.get("desc");
                            spec.setDescription(truncate(str(d).trim(), 200));
                        }
                        if (body.containsKey("icon")) {
                            String iconIn = str(body.get("icon")).trim();
                            spec.setIcon(iconIn.startsWith("text:")
                                ? "text:" + truncate(iconIn.substring(5).trim(), 5)
                                : tileRenderer.safeUrl(iconIn, true));
                        }
                        if (body.containsKey("bg")) {
                            String bgIn = str(body.get("bg")).trim();
                            spec.setBg(HEX_COLOR.matcher(bgIn).matches() ? bgIn : "");
                        }
                        if (body.containsKey("note")) {
                            spec.setNote(truncate(str(body.get("note")).trim(), 1000));
                        }
                        spec.setUpdatedAt(Instant.now());
                        return extensionClient.update(existing)
                            .flatMap(saved -> jsonOk(Map.of("code", 1, "item", bookmarkToMap(saved))));
                    })
                    .switchIfEmpty(jsonFail("没有找到这条书签")));
        });
    }

    public Mono<ServerResponse> handleDeleteBookmarkRest(ServerRequest request) {
        String resourceName = request.pathVariable("name");
        return resolveUserContext().flatMap(user -> {
            if (!user.loggedIn()) {
                return jsonFail("请先登录");
            }
            return extensionClient.fetch(NavUserBookmark.class, resourceName)
                .flatMap(existing -> {
                    if (existing.getSpec() == null || !user.username().equals(existing.getSpec().getOwner())) {
                        return jsonFail("没有权限删除这条书签");
                    }
                    int linkId = existing.getSpec().getLinkId();
                    return extensionClient.delete(existing)
                        .then(cleanupBookmarkPick(user, linkId))
                        .then(jsonOk(Map.of("code", 1, "name", resourceName, "id", linkId)));
                })
                .switchIfEmpty(jsonFail("没有找到这条书签"));
        });
    }

    /* ---------------- POST Action Dispatcher ---------------- */

    public Mono<ServerResponse> handlePostAction(ServerRequest request) {
        return readPostRequest(request).flatMap(parsed -> {
            Map<String, String> params = parsed.params();
            String action = StringUtils.defaultString(params.get("action")).trim();
            return switch (action) {
                case "sort" -> handleSort(params);
                case "add-site" -> handleAddSite(params);
                case "add-new" -> handleAddNew(params);
                case "move-cat" -> handleMoveCat(params);
                case "cat-save" -> handleCatSave(params);
                case "cat-remove" -> handleCatRemove(params);
                case "cat-hide" -> handleCatHide(params);
                case "remove-site" -> handleRemoveSite(params);
                case "bookmark-update" -> handleBookmarkUpdateAction(params);
                case "folder-new" -> handleFolderCreate(params);
                case "folder-rename" -> handleFolderRename(params);
                case "folder-remove" -> handleFolderDelete(params);
                case "folder-move" -> handleFolderMove(params);
                case "folder-sort" -> handleFolderSort(params);
                case "card-save" -> handleCardSave(request, params);
                case "card-remove" -> handleCardDelete(params);
                case "note-save" -> handleNoteSave(params);
                case "wallpaper-set" -> handleWallpaperSet(params);
                case "wallpaper-upload" -> handleWallpaperUpload(parsed);
                case "wallpaper-delete" -> handleWallpaperDelete(params);
                case "game-stats-list", "game-stats-save" -> handleGameStats(action, params);
                case "todo-list", "todo-save" -> handleTodo(action, params);
                default -> {
                    if (action.startsWith("memo-")) {
                        yield handleMemo(action, params);
                    }
                    yield jsonFail("不认识的操作");
                }
            };
        });
    }

    /* ---------------- POST Action Implementations ---------------- */

    private Mono<ServerResponse> handleSort(Map<String, String> params) {
        return requireAuth(params, user -> {
            List<String> rawItems = parseStringList(params.get("items"));
            if (rawItems.isEmpty()) {
                List<Integer> legacy = parseIntList(params.get("ids"));
                for (Integer id : legacy) {
                    rawItems.add("link:" + id);
                }
            }
            if (rawItems.isEmpty() || rawItems.size() > 500) {
                return jsonFail("数据不合法");
            }
            Map<Integer, Integer> linkSorts = new LinkedHashMap<>();
            return mutateState(user, state -> {
                NavTabState.NavTabStateSpec spec = state.getSpec();
                Map<Integer, NavTabState.PickItem> pickMap = indexPicks(spec.getPicks());
                Map<Integer, NavTabState.FolderItem> folderMap = new HashMap<>();
                for (NavTabState.FolderItem f : safeList(spec.getFolders())) {
                    folderMap.put(f.getId(), f);
                }
                Map<Integer, NavTabState.CardItem> cardMap = new HashMap<>();
                for (NavTabState.CardItem c : safeList(spec.getCards())) {
                    cardMap.put(c.getId(), c);
                }

                int sort = 0;
                for (String entry : rawItems) {
                    if (entry == null || !entry.contains(":")) {
                        continue;
                    }
                    String[] parts = entry.split(":", 2);
                    String kind = parts[0];
                    int id = parseInt(parts[1], 0);
                    if (id <= 0) {
                        continue;
                    }
                    sort += 10;
                    if ("link".equals(kind)) {
                        linkSorts.put(id, sort);
                        NavTabState.PickItem pick = pickMap.get(id);
                        if (pick != null) {
                            pick.setSort(sort);
                        } else {
                            NavTabState.PickItem created = NavTabState.PickItem.builder()
                                .linkId(id).sort(sort).folderId(0).note("").hidden(false).build();
                            spec.getPicks().add(created);
                            pickMap.put(id, created);
                        }
                    } else if ("folder".equals(kind)) {
                        NavTabState.FolderItem f = folderMap.get(id);
                        if (f != null) {
                            f.setSort(sort);
                        }
                    } else if ("card".equals(kind)) {
                        NavTabState.CardItem c = cardMap.get(id);
                        if (c != null) {
                            c.setSort(sort);
                        }
                    }
                }
                return Map.of("code", 1, "msg", "已保存");
            }).flatMap(resp -> syncUserBookmarkSorts(user, linkSorts).thenReturn(resp));
        });
    }

    private Mono<ServerResponse> handleAddSite(Map<String, String> params) {
        int linkId = parseInt(params.get("link_id"), 0);
        String requestedCatId = StringUtils.defaultString(params.get("cat_id")).trim();
        return Mono.zip(resolveUserContext(), navFinder.getFullNavigation().collectList())
            .flatMap(tuple -> {
                UserContext user = tuple.getT1();
                List<NavGroupVo> groups = tuple.getT2();
                if (user.loggedIn() && !validToken(user, params)) {
                    return jsonFail("令牌无效");
                }
                Map<Integer, PoolEntry> pool = buildPublicPool(groups);
                PoolEntry entry = pool.get(linkId);
                if (entry == null) {
                    return jsonFail("池子里没有这一条");
                }
                String url = tileRenderer.safeUrl(entry.url(), false);
                if (url.isEmpty()) {
                    return jsonFail("这条地址不合法");
                }

                if (!user.loggedIn()) {
                    Map<String, String> validGroups = extractGroupNameMap(groups);
                    String targetCatId = isSafeGuestCustomCat(requestedCatId)
                        ? requestedCatId
                        : resolveTargetCatId(requestedCatId, entry.catId(), validGroups);
                    String targetCatName = "all".equals(targetCatId) ? "主页" : validGroups.getOrDefault(targetCatId, "");
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", entry.id());
                    item.put("name", entry.name());
                    item.put("url", url);
                    item.put("desc", entry.desc());
                    item.put("icon", tileRenderer.iconOf(entry.icon(), url));
                    item.put("cat", targetCatName);
                    item.put("catId", targetCatId);
                    item.put("hue", tileRenderer.hueOf(url, entry.name()));
                    return jsonOk(Map.of("code", 1, "local", true, "item", item));
                }

                return mutateState(user, state -> {
                    NavTabState.NavTabStateSpec spec = state.getSpec();
                    Map<String, String> validCats = extractAllCatNameMap(groups, spec);
                    String targetCatId = resolveTargetCatId(requestedCatId, entry.catId(), validCats);
                    String targetCatName = "all".equals(targetCatId) ? "主页" : validCats.getOrDefault(targetCatId, "主页");

                    NavTabState.PickItem existing = findPick(spec, linkId);
                    if (existing != null && !existing.isHidden()) {
                        return Map.of("code", 0, "msg", "已经在你的列表里了");
                    }
                    if (existing == null && entry.defaultVisible()) {
                        return Map.of("code", 0, "msg", "已经在你的列表里了");
                    }
                    int nextSort = maxSort(spec) + 10;
                    if (existing != null) {
                        existing.setHidden(false);
                        existing.setFolderId(0);
                        existing.setCatId(targetCatId);
                        existing.setSort(nextSort);
                    } else {
                        spec.getPicks().add(NavTabState.PickItem.builder()
                            .linkId(linkId)
                            .siteName(entry.siteName())
                            .sort(nextSort)
                            .folderId(0)
                            .catId(targetCatId)
                            .note("")
                            .hidden(false)
                            .build());
                    }
                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", entry.id());
                    item.put("name", entry.name());
                    item.put("url", url);
                    item.put("desc", entry.desc());
                    item.put("icon", tileRenderer.iconOf(entry.icon(), url));
                    item.put("cat", targetCatName);
                    item.put("catId", targetCatId);
                    item.put("hue", tileRenderer.hueOf(url, entry.name()));
                    return Map.of("code", 1, "item", item);
                });
            });
    }

    /**
     * Adds a user-defined bookmark to the user's current active category tab.
     * Guests receive a local-only item ({@code local: true}).
     * Logged-in users persist a dedicated {@link NavUserBookmark} Halo Extension scoped to their username.
     */
    private Mono<ServerResponse> handleAddNew(Map<String, String> params) {
        String requestedCatId = StringUtils.defaultString(params.get("cat_id")).trim();
        return Mono.zip(resolveUserContext(), navFinder.getFullNavigation().collectList()).flatMap(ctx -> {
            UserContext user = ctx.getT1();
            List<NavGroupVo> groups = ctx.getT2();
            if (user.loggedIn() && !validToken(user, params)) {
                return jsonFail("令牌无效");
            }
            String name = StringUtils.defaultString(params.get("name")).trim();
            String rawUrl = StringUtils.defaultString(params.get("url")).trim();
            String desc = truncate(StringUtils.defaultString(params.get("desc")).trim(), 200);
            String textIcon = truncate(StringUtils.defaultString(params.get("text_icon")).trim(), 5);
            String iconIn = StringUtils.defaultString(params.get("icon")).trim();
            String bg = StringUtils.defaultString(params.get("bg")).trim();

            if (!bg.isEmpty() && !HEX_COLOR.matcher(bg).matches()) {
                bg = "";
            }
            if (name.isEmpty() || rawUrl.isEmpty()) {
                return jsonFail("名称和网址都要填");
            }
            String url = sanitizeHttpUrl(rawUrl);
            if (url.isEmpty()) {
                return jsonFail("只支持 http/https 地址");
            }

            final String finalName = truncate(name, 120);
            final String finalUrl = url;
            final String finalBg = bg;
            final String norm = normUrl(finalUrl);

            if (!user.loggedIn()) {
                Map<String, String> validGroups = extractGroupNameMap(groups);
                String targetCatId = isSafeGuestCustomCat(requestedCatId)
                    ? requestedCatId
                    : resolveTargetCatId(requestedCatId, "all", validGroups);
                String targetCatName = "all".equals(targetCatId) ? "主页" : validGroups.getOrDefault(targetCatId, "");
                String safeIcon = tileRenderer.safeUrl(iconIn, true);
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("id", 0);
                item.put("name", finalName);
                item.put("url", finalUrl);
                item.put("desc", desc);
                item.put("icon", safeIcon.isEmpty() ? tileRenderer.iconOf("", finalUrl) : safeIcon);
                item.put("bg", finalBg);
                item.put("cat", targetCatName);
                item.put("catId", targetCatId);
                item.put("hue", tileRenderer.hueOf(finalUrl, finalName));
                return jsonOk(Map.of("code", 1, "local", true, "item", item));
            }

            // Resolve icon: user-provided URL -> text icon -> safe server-side favicon fetch -> fallback
            Mono<String> iconMono;
            if (!iconIn.isEmpty()) {
                iconMono = Mono.just(tileRenderer.safeUrl(iconIn, true));
            } else if (!textIcon.isEmpty()) {
                iconMono = Mono.just("text:" + textIcon);
            } else {
                iconMono = fetchSafeFavicon(finalUrl);
            }

            return Mono.zip(listUserBookmarks(user), iconMono, loadEffectiveState(user, false)).flatMap(tuple -> {
                List<NavUserBookmark> existingList = tuple.getT1();
                String resolvedIcon = tuple.getT2();
                NavTabState effectiveState = tuple.getT3();
                Map<String, String> validCats = extractAllCatNameMap(groups, effectiveState.getSpec());
                final String targetCatId = resolveTargetCatId(requestedCatId, "all", validCats);

                NavUserBookmark dup = existingList.stream()
                    .filter(b -> b.getSpec() != null && norm.equals(b.getSpec().getNormalizedUrl()))
                    .findFirst().orElse(null);

                if (dup != null) {
                    NavUserBookmark.NavUserBookmarkSpec ds = dup.getSpec();
                    ds.setName(finalName);
                    if (!desc.isEmpty()) {
                        ds.setDescription(desc);
                    }
                    if (!resolvedIcon.isEmpty()) {
                        ds.setIcon(resolvedIcon);
                    }
                    if (!finalBg.isEmpty()) {
                        ds.setBg(finalBg);
                    }
                    ds.setFolderId(0);
                    ds.setCatId(targetCatId);
                    ds.setUpdatedAt(Instant.now());
                    return extensionClient.update(dup).flatMap(saved ->
                        mutateState(user, state -> {
                            int nextSort = maxSort(state.getSpec()) + 10;
                            saved.getSpec().setSort(nextSort);
                            NavTabState.PickItem pick = findPick(state.getSpec(), saved.getSpec().getLinkId());
                            if (pick != null) {
                                pick.setHidden(false);
                                pick.setFolderId(0);
                                pick.setCatId(targetCatId);
                                pick.setSort(nextSort);
                            } else {
                                state.getSpec().getPicks().add(NavTabState.PickItem.builder()
                                    .linkId(saved.getSpec().getLinkId())
                                    .sort(nextSort).folderId(0).catId(targetCatId).note("").hidden(false).build());
                            }
                            return Map.of("code", 1, "item", bookmarkToTileItem(saved));
                        })
                    );
                }

                return allocateBookmarkSlot(user).flatMap(slot -> {
                    Instant now = Instant.now();
                    NavUserBookmark bm = new NavUserBookmark();
                    Metadata meta = new Metadata();
                    meta.setName("nav-bm-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
                    bm.setMetadata(meta);
                    bm.setSpec(NavUserBookmark.NavUserBookmarkSpec.builder()
                        .owner(user.username())
                        .linkId(slot.linkId())
                        .name(finalName)
                        .url(finalUrl)
                        .normalizedUrl(norm)
                        .icon(resolvedIcon)
                        .description(desc)
                        .bg(finalBg)
                        .sort(slot.sort())
                        .folderId(0)
                        .catId(targetCatId)
                        .note("")
                        .createdAt(now)
                        .updatedAt(now)
                        .build());

                    return extensionClient.create(bm)
                        .flatMap(saved -> jsonOk(Map.of("code", 1, "item", bookmarkToTileItem(saved))));
                });
            });
        });
    }

    /**
     * Moves any site tile (Halo NavSite, catalog site, or user bookmark) to a target category tab
     * (either a Halo NavGroup or a user custom category) and persists the placement to the logged-in user's account.
     */
    private Mono<ServerResponse> handleMoveCat(Map<String, String> params) {
        int linkId = parseInt(params.get("id"), 0);
        String requestedCatId = StringUtils.defaultString(params.get("cat_id")).trim();
        if (linkId <= 0) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user ->
            Mono.zip(navFinder.getFullNavigation().collectList(), listUserBookmarks(user), loadEffectiveState(user, false))
                .flatMap(tuple -> {
                    List<NavGroupVo> groups = tuple.getT1();
                    List<NavUserBookmark> userBookmarks = tuple.getT2();
                    NavTabState curState = tuple.getT3();
                    Map<String, String> validCats = extractAllCatNameMap(groups, curState.getSpec());
                    String targetCatId = "all".equals(requestedCatId) || requestedCatId.isEmpty()
                        ? "all"
                        : (validCats.containsKey(requestedCatId) ? requestedCatId : null);
                    if (targetCatId == null) {
                        return jsonFail("目标分类不存在");
                    }
                    String targetCatName = "all".equals(targetCatId) ? "主页" : validCats.get(targetCatId);

                    NavUserBookmark owned = findInList(userBookmarks, linkId);
                    Mono<Void> updateOwned = Mono.empty();
                    if (owned != null && owned.getSpec() != null) {
                        owned.getSpec().setCatId(targetCatId);
                        owned.getSpec().setUpdatedAt(Instant.now());
                        updateOwned = extensionClient.update(owned).then();
                    }

                    Map<Integer, PoolEntry> pool = buildPublicPool(groups);
                    PoolEntry poolEntry = pool.get(linkId);

                    return updateOwned.then(mutateState(user, state -> {
                        NavTabState.NavTabStateSpec spec = state.getSpec();
                        for (NavTabState.PrivateLink pl : safeList(spec.getPrivateLinks())) {
                            if (pl.getId() == linkId) {
                                pl.setCatId(targetCatId);
                            }
                        }
                        NavTabState.PickItem pick = findPick(spec, linkId);
                        if (pick != null) {
                            pick.setCatId(targetCatId);
                            pick.setHidden(false);
                        } else {
                            int sort = poolEntry != null ? poolEntry.defaultSort() : (maxSort(spec) + 10);
                            spec.getPicks().add(NavTabState.PickItem.builder()
                                .linkId(linkId)
                                .siteName(poolEntry != null ? poolEntry.siteName() : "")
                                .sort(sort)
                                .folderId(0)
                                .catId(targetCatId)
                                .note("")
                                .hidden(false)
                                .build());
                        }
                        return Map.of(
                            "code", 1,
                            "id", linkId,
                            "catId", targetCatId,
                            "catName", targetCatName
                        );
                    }));
                })
        );
    }

    private Mono<ServerResponse> handleCatSave(Map<String, String> params) {
        String id = StringUtils.defaultString(params.get("id")).trim();
        String name = truncate(StringUtils.defaultString(params.get("name")).trim(), 24);
        String rawIcon = StringUtils.defaultString(params.get("icon")).trim();
        if (name.isEmpty()) {
            return jsonFail("分类名称不能为空");
        }
        String icon = normalizeCatIcon(rawIcon, name);
        return requireAuth(params, user ->
            mutateState(user, state -> {
                NavTabState.NavTabStateSpec spec = state.getSpec();
                List<NavTabState.CustomCategory> list = spec.getCustomCategories();
                if (!id.isEmpty()) {
                    for (NavTabState.CustomCategory existing : list) {
                        if (id.equals(existing.getId())) {
                            existing.setName(name);
                            existing.setIcon(icon);
                            return Map.of("code", 1, "category", Map.of(
                                "id", existing.getId(),
                                "name", existing.getName(),
                                "icon", existing.getIcon(),
                                "custom", true
                            ));
                        }
                    }
                    return Map.of("code", 0, "msg", "没有找到该自定义分类");
                }
                if (list.size() >= 30) {
                    return Map.of("code", 0, "msg", "自定义分类最多 30 个");
                }
                int maxCatSort = 0;
                for (NavTabState.CustomCategory c : list) {
                    if (c.getSort() > maxCatSort) {
                        maxCatSort = c.getSort();
                    }
                }
                String newId = "cat-u-" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
                NavTabState.CustomCategory created = NavTabState.CustomCategory.builder()
                    .id(newId)
                    .name(name)
                    .icon(icon)
                    .sort(maxCatSort + 10)
                    .build();
                list.add(created);
                return Map.of("code", 1, "category", Map.of(
                    "id", created.getId(),
                    "name", created.getName(),
                    "icon", created.getIcon(),
                    "custom", true
                ));
            })
        );
    }

    private Mono<ServerResponse> handleCatRemove(Map<String, String> params) {
        String id = StringUtils.defaultString(params.get("id")).trim();
        if (id.isEmpty()) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user ->
            listUserBookmarks(user).flatMap(bookmarks -> {
                List<Mono<NavUserBookmark>> resetBms = new ArrayList<>();
                for (NavUserBookmark bm : bookmarks) {
                    if (bm.getSpec() != null && id.equals(bm.getSpec().getCatId())) {
                        bm.getSpec().setCatId("all");
                        bm.getSpec().setUpdatedAt(Instant.now());
                        resetBms.add(extensionClient.update(bm));
                    }
                }
                Mono<Void> resetOwned = resetBms.isEmpty() ? Mono.empty() : Flux.concat(resetBms).then();
                return resetOwned.then(mutateState(user, state -> {
                    NavTabState.NavTabStateSpec spec = state.getSpec();
                    boolean removed = spec.getCustomCategories().removeIf(c -> id.equals(c.getId()));
                    if (!removed) {
                        return Map.of("code", 0, "msg", "没有找到该自定义分类");
                    }
                    for (NavTabState.PickItem p : safeList(spec.getPicks())) {
                        if (id.equals(p.getCatId())) {
                            p.setCatId("all");
                        }
                    }
                    for (NavTabState.PrivateLink pl : safeList(spec.getPrivateLinks())) {
                        if (id.equals(pl.getCatId())) {
                            pl.setCatId("all");
                        }
                    }
                    return Map.of("code", 1, "id", id);
                }));
            })
        );
    }

    private Mono<ServerResponse> handleCatHide(Map<String, String> params) {
        String id = StringUtils.defaultString(params.get("id")).trim();
        boolean hide = !"0".equals(StringUtils.defaultString(params.get("hidden"), "1").trim());
        if (id.isEmpty() || "all".equals(id)) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user ->
            mutateState(user, state -> {
                NavTabState.NavTabStateSpec spec = state.getSpec();
                List<String> hidden = spec.getHiddenCategories();
                if (hide) {
                    if (!hidden.contains(id)) {
                        hidden.add(id);
                    }
                } else {
                    hidden.removeIf(id::equals);
                }
                return Map.of("code", 1, "id", id, "hidden", hide);
            })
        );
    }

    private static final Set<String> ALLOWED_CAT_ICONS = Set.of(
        "home", "ai", "code", "design", "tool", "cloud", "news",
        "media", "drive", "shop", "office", "study", "game", "bookmark", "grid"
    );

    private static String normalizeCatIcon(String rawIcon, String fallbackName) {
        String s = StringUtils.defaultString(rawIcon).trim().toLowerCase(Locale.ROOT);
        if (ALLOWED_CAT_ICONS.contains(s)) {
            return s;
        }
        return resolveCategoryIcon(fallbackName);
    }

    private static boolean isSafeGuestCustomCat(String catId) {
        return catId != null && catId.matches("^cat-g-[a-z0-9]{4,24}$");
    }

    private static Map<String, String> extractGroupNameMap(List<NavGroupVo> groups) {
        Map<String, String> map = new LinkedHashMap<>();
        if (groups != null) {
            for (NavGroupVo g : groups) {
                if (g.getMetadata() != null && g.getSpec() != null && StringUtils.isNotBlank(g.getSpec().getName())) {
                    map.put(g.getMetadata().getName(), g.getSpec().getName().trim());
                }
            }
        }
        return map;
    }

    private static Map<String, String> extractAllCatNameMap(
            List<NavGroupVo> groups, NavTabState.NavTabStateSpec spec) {
        Map<String, String> map = extractGroupNameMap(groups);
        if (spec != null) {
            for (NavTabState.CustomCategory cc : safeList(spec.getCustomCategories())) {
                if (cc != null && StringUtils.isNotBlank(cc.getId()) && StringUtils.isNotBlank(cc.getName())) {
                    map.put(cc.getId().trim(), cc.getName().trim());
                }
            }
        }
        return map;
    }

    private static String resolveTargetCatId(String requestedCatId, String fallbackCatId, Map<String, String> validGroups) {
        if ("all".equals(requestedCatId)) {
            return "all";
        }
        if (StringUtils.isNotBlank(requestedCatId) && validGroups.containsKey(requestedCatId)) {
            return requestedCatId;
        }
        if (StringUtils.isNotBlank(fallbackCatId) && validGroups.containsKey(fallbackCatId)) {
            return fallbackCatId;
        }
        return "all";
    }

    private Mono<ServerResponse> handleBookmarkUpdateAction(Map<String, String> params) {
        int linkId = parseInt(params.get("id"), 0);
        if (linkId <= 0) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user -> findUserBookmarkByLinkId(user, linkId)
            .flatMap(existing -> {
                NavUserBookmark.NavUserBookmarkSpec spec = existing.getSpec();
                String name = StringUtils.defaultString(params.get("name")).trim();
                if (!name.isEmpty()) {
                    spec.setName(truncate(name, 120));
                }
                String rawUrl = StringUtils.defaultString(params.get("url")).trim();
                if (!rawUrl.isEmpty()) {
                    String safe = sanitizeHttpUrl(rawUrl);
                    if (safe.isEmpty()) {
                        return jsonFail("只支持 http/https 地址");
                    }
                    spec.setUrl(safe);
                    spec.setNormalizedUrl(normUrl(safe));
                }
                if (params.containsKey("desc")) {
                    spec.setDescription(truncate(StringUtils.defaultString(params.get("desc")).trim(), 200));
                }
                if (params.containsKey("icon")) {
                    String iconIn = StringUtils.defaultString(params.get("icon")).trim();
                    spec.setIcon(iconIn.startsWith("text:")
                        ? "text:" + truncate(iconIn.substring(5).trim(), 5)
                        : tileRenderer.safeUrl(iconIn, true));
                }
                if (params.containsKey("bg")) {
                    String bg = StringUtils.defaultString(params.get("bg")).trim();
                    spec.setBg(HEX_COLOR.matcher(bg).matches() ? bg : "");
                }
                spec.setUpdatedAt(Instant.now());
                return extensionClient.update(existing)
                    .flatMap(saved -> jsonOk(Map.of("code", 1, "item", bookmarkToTileItem(saved))));
            })
            .switchIfEmpty(jsonFail("没有找到这条个人书签")));
    }

    private Mono<ServerResponse> handleRemoveSite(Map<String, String> params) {
        int id = parseInt(params.get("id"), 0);
        int folderId = parseInt(params.get("folder_id"), 0);
        if (id <= 0) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user ->
            Mono.zip(navFinder.getFullNavigation().collectList(), listUserBookmarks(user))
                .flatMap(tuple -> {
                    Map<Integer, PoolEntry> pool = buildPublicPool(tuple.getT1());
                    List<NavUserBookmark> userBookmarks = tuple.getT2();
                    NavUserBookmark ownedBookmark = findInList(userBookmarks, id);

                    if (ownedBookmark != null) {
                        String bmName = ownedBookmark.getSpec() != null
                            ? StringUtils.defaultString(ownedBookmark.getSpec().getName()) : "";
                        List<NavUserBookmark> remaining = userBookmarks.stream()
                            .filter(b -> b.getSpec() == null || b.getSpec().getLinkId() != id)
                            .toList();
                        return extensionClient.delete(ownedBookmark).then(
                            mutateState(user, state -> {
                                NavTabState.NavTabStateSpec spec = state.getSpec();
                                spec.getPicks().removeIf(p -> p.getLinkId() == id);
                                spec.getPrivateLinks().removeIf(pl -> pl.getId() == id);
                                String folderHtml = folderId > 0
                                    ? renderFolderHtml(spec, pool, remaining, folderId) : "";
                                Map<String, Object> res = new LinkedHashMap<>();
                                res.put("code", 1);
                                res.put("name", bmName);
                                res.put("id", id);
                                res.put("owner", true);
                                res.put("folderHtml", folderHtml);
                                return res;
                            })
                        );
                    }

                    return mutateState(user, state -> {
                        NavTabState.NavTabStateSpec spec = state.getSpec();
                        NavTabTileRenderer.LinkView link = resolveLinkView(spec, pool, userBookmarks, id, true);
                        if (link == null) {
                            return Map.of("code", 0, "msg", "这条已经不在池子里了");
                        }
                        NavTabState.PickItem pick = findPick(spec, id);
                        if (pick != null) {
                            pick.setHidden(true);
                            pick.setFolderId(0);
                        } else {
                            spec.getPicks().add(NavTabState.PickItem.builder()
                                .linkId(id)
                                .siteName(link.siteName())
                                .sort(0)
                                .folderId(0)
                                .note("")
                                .hidden(true)
                                .build());
                        }
                        String folderHtml = folderId > 0 ? renderFolderHtml(spec, pool, userBookmarks, folderId) : "";
                        Map<String, Object> res = new LinkedHashMap<>();
                        res.put("code", 1);
                        res.put("name", link.name());
                        res.put("id", id);
                        res.put("owner", false);
                        res.put("folderHtml", folderHtml);
                        return res;
                    });
                })
        );
    }

    private Mono<ServerResponse> handleFolderCreate(Map<String, String> params) {
        String name = StringUtils.defaultString(params.get("name")).trim();
        if (name.isEmpty()) {
            return jsonFail("给文件夹起个名字");
        }
        String finalName = truncate(name, 60);
        return requireAuth(params, user ->
            mutateState(user, state -> {
                NavTabState.NavTabStateSpec spec = state.getSpec();
                int id = allocateId(spec);
                int sort = maxSort(spec) + 10;
                spec.getFolders().add(NavTabState.FolderItem.builder()
                    .id(id).name(finalName).sort(sort).build());
                return Map.of("code", 1, "id", id, "name", finalName, "sort", sort);
            })
        );
    }

    private Mono<ServerResponse> handleFolderRename(Map<String, String> params) {
        int id = parseInt(params.get("id"), 0);
        String name = StringUtils.defaultString(params.get("name")).trim();
        if (id <= 0 || name.isEmpty()) {
            return jsonFail("参数不完整");
        }
        String finalName = truncate(name, 60);
        return requireAuth(params, user ->
            mutateState(user, state -> {
                NavTabState.FolderItem folder = findFolder(state.getSpec(), id);
                if (folder == null) {
                    return Map.of("code", 0, "msg", "没找到这个文件夹");
                }
                folder.setName(finalName);
                return Map.of("code", 1, "name", finalName);
            })
        );
    }

    private Mono<ServerResponse> handleFolderDelete(Map<String, String> params) {
        int id = parseInt(params.get("id"), 0);
        if (id <= 0) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user ->
            Mono.zip(navFinder.getFullNavigation().collectList(), listUserBookmarks(user))
                .flatMap(tuple -> {
                    Map<Integer, PoolEntry> pool = buildPublicPool(tuple.getT1());
                    List<NavUserBookmark> userBookmarks = tuple.getT2();

                    List<NavUserBookmark> bookmarksToRelease = userBookmarks.stream()
                        .filter(b -> b.getSpec() != null && b.getSpec().getFolderId() == id)
                        .toList();

                    Mono<Void> releaseBookmarks = Flux.fromIterable(bookmarksToRelease)
                        .flatMap(b -> {
                            b.getSpec().setFolderId(0);
                            b.getSpec().setUpdatedAt(Instant.now());
                            return extensionClient.update(b);
                        }).then();

                    return releaseBookmarks.then(mutateState(user, state -> {
                        NavTabState.NavTabStateSpec spec = state.getSpec();
                        NavTabState.FolderItem folder = findFolder(spec, id);
                        if (folder == null) {
                            return Map.of("code", 0, "msg", "没找到这个文件夹");
                        }
                        Set<Integer> releasedIds = new LinkedHashSet<>();
                        List<NavTabState.PickItem> releasedPicks = new ArrayList<>();
                        for (NavTabState.PickItem p : safeList(spec.getPicks())) {
                            if (p.getFolderId() == id && !p.isHidden()) {
                                releasedPicks.add(p);
                                releasedIds.add(p.getLinkId());
                            }
                        }
                        releasedPicks.sort(Comparator.comparingInt(NavTabState.PickItem::getSort));
                        for (NavTabState.PickItem p : releasedPicks) {
                            p.setFolderId(0);
                        }
                        for (NavUserBookmark b : bookmarksToRelease) {
                            releasedIds.add(b.getSpec().getLinkId());
                        }
                        spec.getFolders().removeIf(f -> f.getId() == id);

                        List<String> tiles = new ArrayList<>();
                        for (Integer linkId : releasedIds) {
                            NavTabTileRenderer.LinkView lv = resolveLinkView(spec, pool, userBookmarks, linkId, true);
                            if (lv != null) {
                                tiles.add(tileRenderer.renderLinkTile(lv, user.admin(), "/console/navigation"));
                            }
                        }
                        return Map.of("code", 1, "id", id, "count", tiles.size(), "tiles", tiles);
                    }));
                })
        );
    }

    private Mono<ServerResponse> handleFolderMove(Map<String, String> params) {
        int linkId = parseInt(params.get("link_id"), 0);
        int folderId = parseInt(params.get("folder_id"), 0);
        if (linkId <= 0) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user ->
            Mono.zip(navFinder.getFullNavigation().collectList(), listUserBookmarks(user))
                .flatMap(tuple -> {
                    Map<Integer, PoolEntry> pool = buildPublicPool(tuple.getT1());
                    List<NavUserBookmark> userBookmarks = tuple.getT2();
                    NavUserBookmark owned = findInList(userBookmarks, linkId);

                    Mono<Void> updateOwnedFolder = Mono.empty();
                    if (owned != null && owned.getSpec() != null) {
                        owned.getSpec().setFolderId(folderId);
                        owned.getSpec().setUpdatedAt(Instant.now());
                        updateOwnedFolder = extensionClient.update(owned).then();
                    }

                    return updateOwnedFolder.then(mutateState(user, state -> {
                        NavTabState.NavTabStateSpec spec = state.getSpec();
                        NavTabTileRenderer.LinkView existing = resolveLinkView(spec, pool, userBookmarks, linkId, true);
                        NavTabState.PickItem pick = findPick(spec, linkId);
                        if (existing == null || (pick != null && pick.isHidden())) {
                            return Map.of("code", 0, "msg", "你的页面上没有这个站点");
                        }
                        if (folderId > 0 && findFolder(spec, folderId) == null) {
                            return Map.of("code", 0, "msg", "没找到这个文件夹");
                        }
                        int oldFolderId = pick != null ? pick.getFolderId() : 0;
                        if (pick != null) {
                            pick.setFolderId(folderId);
                        } else {
                            spec.getPicks().add(NavTabState.PickItem.builder()
                                .linkId(linkId)
                                .siteName(existing.siteName())
                                .sort(existing.sort())
                                .folderId(folderId)
                                .note("")
                                .hidden(false)
                                .build());
                        }
                        NavTabTileRenderer.LinkView updated = resolveLinkView(spec, pool, userBookmarks, linkId, true);
                        Map<String, Object> itemMap = updated != null ? linkViewToLegacyMap(updated) : null;
                        String itemHtml = updated != null
                            ? tileRenderer.renderLinkTile(updated, user.admin(), "/console/navigation")
                            : "";
                        String folderHtml = folderId > 0
                            ? renderFolderHtml(spec, pool, userBookmarks, folderId)
                            : renderFolderHtml(spec, pool, userBookmarks, oldFolderId);

                        Map<String, Object> res = new LinkedHashMap<>();
                        res.put("code", 1);
                        res.put("folder", folderId);
                        res.put("oldFolder", oldFolderId);
                        res.put("item", itemMap);
                        res.put("itemHtml", itemHtml);
                        res.put("folderHtml", folderHtml);
                        return res;
                    }));
                })
        );
    }

    private Mono<ServerResponse> handleFolderSort(Map<String, String> params) {
        int folderId = parseInt(params.get("folder_id"), 0);
        List<Integer> ids = parseIntList(params.get("ids"));
        if (folderId <= 0 || ids.isEmpty()) {
            return jsonFail("数据不合法");
        }
        return requireAuth(params, user -> {
            Map<Integer, Integer> newSorts = new LinkedHashMap<>();
            return mutateState(user, state -> {
                NavTabState.NavTabStateSpec spec = state.getSpec();
                if (findFolder(spec, folderId) == null) {
                    return Map.of("code", 0, "msg", "没找到这个文件夹");
                }
                int sort = maxSort(spec);
                for (Integer id : ids) {
                    if (id == null || id <= 0) {
                        continue;
                    }
                    NavTabState.PickItem p = findPick(spec, id);
                    if (p != null && p.getFolderId() == folderId) {
                        sort += 10;
                        p.setSort(sort);
                        newSorts.put(id, sort);
                    }
                }
                return Map.of("code", 1);
            }).flatMap(resp -> syncUserBookmarkSorts(user, newSorts).thenReturn(resp));
        });
    }

    private Mono<ServerResponse> handleCardSave(ServerRequest request, Map<String, String> params) {
        return resolveUserContext().flatMap(user -> {
            if (user.loggedIn() && !validToken(user, params)) {
                return jsonFail("令牌无效");
            }
            int rawId = user.loggedIn() ? parseInt(params.get("id"), 0) : 0;
            String type = StringUtils.defaultString(params.get("type")).replaceAll("[^a-zA-Z0-9_-]", "");
            if (type.isEmpty() || !SUPPORTED_CARD_TYPES.contains(type)) {
                return jsonFail("没有这个小组件");
            }
            String payloadRaw = StringUtils.defaultString(params.get("payload"));
            if (payloadRaw.length() > 262_144) {
                return jsonFail("配置内容太长了");
            }
            Map<String, Object> payload = parseJsonMap(payloadRaw);
            if (payload.isEmpty() && (params.containsKey("title") || params.containsKey("date"))) {
                payload = new LinkedHashMap<>();
                payload.put("title", StringUtils.defaultString(params.get("title")));
                payload.put("date", StringUtils.defaultString(params.get("date")));
            }
            final Map<String, Object> finalPayload = payload;
            String assetVer = pluginWrapper.getDescriptor().getVersion() + "-" + STARTUP_VER;
            String navUrl = buildNavAbsoluteUrl(request);

            if (!user.loggedIn()) {
                CardBuildResult built = buildCardData(type, finalPayload, Map.of());
                if (built.error() != null) {
                    return jsonFail(built.error());
                }
                NavTabState.CardItem temp = NavTabState.CardItem.builder()
                    .id(0).type(type).data(built.dataJson()).sort(0).build();
                String html = tileRenderer.renderCardTile(temp, ASSET_BASE, assetVer, navUrl, List.of(), false);
                return jsonOk(Map.of("code", 1, "id", 0, "data", built.dataJson(), "html", html));
            }

            return mutateState(user, state -> {
                NavTabState.NavTabStateSpec spec = state.getSpec();
                NavTabState.CardItem existing = rawId > 0 ? findCard(spec, rawId) : null;
                Map<String, Object> prevData = existing != null ? parseJsonMap(existing.getData()) : Map.of();

                CardBuildResult built = buildCardData(type, finalPayload, prevData);
                if (built.error() != null) {
                    return Map.of("code", 0, "msg", built.error());
                }

                NavTabState.CardItem saved;
                if (existing != null) {
                    existing.setData(built.dataJson());
                    saved = existing;
                } else {
                    int newId = allocateId(spec);
                    int sort = maxSort(spec) + 10;
                    saved = NavTabState.CardItem.builder()
                        .id(newId).type(type).data(built.dataJson()).sort(sort).build();
                    spec.getCards().add(saved);
                    spec.setCardsInitialized(true);
                }

                String html = tileRenderer.renderCardTile(
                    saved, ASSET_BASE, assetVer, navUrl, safeList(spec.getNotes()), true
                );
                return Map.of("code", 1, "id", saved.getId(), "data", saved.getData(), "html", html);
            });
        });
    }

    private Mono<ServerResponse> handleCardDelete(Map<String, String> params) {
        int id = parseInt(params.get("id"), 0);
        return requireAuth(params, user ->
            mutateState(user, state -> {
                NavTabState.NavTabStateSpec spec = state.getSpec();
                if (id <= 0) {
                    spec.setCardsInitialized(true);
                    return Map.of("code", 1, "id", 0);
                }
                boolean removed = spec.getCards().removeIf(c -> c.getId() == id);
                if (!removed) {
                    return Map.of("code", 0, "msg", "没找到这个小组件");
                }
                spec.setCardsInitialized(true);
                return Map.of("code", 1);
            })
        );
    }

    private Mono<ServerResponse> handleNoteSave(Map<String, String> params) {
        int linkId = parseInt(params.get("link_id"), 0);
        String note = truncate(StringUtils.defaultString(params.get("note")).trim(), 1000);
        if (linkId <= 0) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user ->
            Mono.zip(navFinder.getFullNavigation().collectList(), listUserBookmarks(user))
                .flatMap(tuple -> {
                    Map<Integer, PoolEntry> pool = buildPublicPool(tuple.getT1());
                    List<NavUserBookmark> userBookmarks = tuple.getT2();
                    NavUserBookmark owned = findInList(userBookmarks, linkId);

                    Mono<Void> updateOwned = Mono.empty();
                    if (owned != null && owned.getSpec() != null) {
                        owned.getSpec().setNote(note);
                        owned.getSpec().setUpdatedAt(Instant.now());
                        updateOwned = extensionClient.update(owned).then();
                    }

                    return updateOwned.then(mutateState(user, state -> {
                        NavTabState.NavTabStateSpec spec = state.getSpec();
                        NavTabTileRenderer.LinkView existing = resolveLinkView(spec, pool, userBookmarks, linkId, true);
                        if (existing == null) {
                            return Map.of("code", 0, "msg", "你的页面上没有这个站点");
                        }
                        NavTabState.PickItem pick = findPick(spec, linkId);
                        if (pick != null) {
                            pick.setNote(note);
                        } else {
                            spec.getPicks().add(NavTabState.PickItem.builder()
                                .linkId(linkId)
                                .siteName(existing.siteName())
                                .sort(existing.sort())
                                .folderId(0)
                                .note(note)
                                .hidden(false)
                                .build());
                        }
                        return Map.of("code", 1, "note", note);
                    }));
                })
        );
    }

    private Mono<ServerResponse> handleMemo(String action, Map<String, String> params) {
        return requireAuth(params, user -> {
            if ("memo-list".equals(action)) {
                return loadEffectiveState(user, false).flatMap(state -> {
                    List<NavTabState.MemoNote> notes = new ArrayList<>(safeList(state.getSpec().getNotes()));
                    notes.sort(Comparator.comparingInt(NavTabState.MemoNote::getSort)
                        .thenComparing(Comparator.comparingLong(NavTabState.MemoNote::getUpdated).reversed()));
                    List<Map<String, Object>> list = notes.stream().map(this::memoSummary).toList();
                    return jsonOk(Map.of("code", 1, "list", list));
                });
            }
            if ("memo-get".equals(action)) {
                int id = parseInt(params.get("id"), 0);
                return loadEffectiveState(user, false).flatMap(state -> {
                    NavTabState.MemoNote note = findMemo(state.getSpec(), id);
                    if (note == null) {
                        return jsonFail("没有这条笔记");
                    }
                    Map<String, Object> m = new LinkedHashMap<>(memoSummary(note));
                    m.put("text", StringUtils.defaultString(note.getText()));
                    return jsonOk(Map.of("code", 1, "note", m));
                });
            }

            long now = Instant.now().getEpochSecond();
            return mutateState(user, state -> {
                NavTabState.NavTabStateSpec spec = state.getSpec();
                if ("memo-new".equals(action)) {
                    int maxS = safeList(spec.getNotes()).stream()
                        .mapToInt(NavTabState.MemoNote::getSort).max().orElse(0);
                    int newId = allocateId(spec);
                    NavTabState.MemoNote n = NavTabState.MemoNote.builder()
                        .id(newId).title("").text("").weight(0)
                        .sort(maxS + 1).created(now).updated(now).build();
                    spec.getNotes().add(n);
                    Map<String, Object> m = new LinkedHashMap<>(memoSummary(n));
                    m.put("text", "");
                    return Map.of("code", 1, "note", m);
                }

                if ("memo-sort".equals(action)) {
                    List<Integer> ids = parseIntList(params.get("ids"));
                    int idx = 0;
                    for (Integer nid : ids) {
                        NavTabState.MemoNote n = findMemo(spec, nid);
                        if (n != null) {
                            n.setSort(idx++);
                        }
                    }
                    return Map.of("code", 1);
                }

                int id = parseInt(params.get("id"), 0);
                NavTabState.MemoNote target = findMemo(spec, id);
                if (target == null) {
                    return Map.of("code", 0, "msg", "没有这条笔记");
                }

                if ("memo-save".equals(action)) {
                    String text = tileRenderer.cleanMemoHtml(StringUtils.defaultString(params.get("text")));
                    String title = StringUtils.defaultString(params.get("title")).trim();
                    if (title.isEmpty()) {
                        String plain = text.replaceAll("<[^>]*>", " ").replaceAll("\\s+", " ").trim();
                        title = truncate(plain, 30);
                    }
                    title = truncate(title, 50);
                    target.setTitle(title);
                    target.setText(text);
                    target.setUpdated(now);
                    return Map.of("code", 1, "note", Map.of(
                        "id", id,
                        "title", title,
                        "updated", formatEpoch(now)
                    ));
                }
                if ("memo-weight".equals(action)) {
                    int weight = clamp(parseInt(params.get("weight"), 0), 0, 6);
                    target.setWeight(weight);
                    target.setUpdated(now);
                    return Map.of("code", 1, "weight", weight);
                }
                if ("memo-del".equals(action)) {
                    spec.getNotes().removeIf(n -> n.getId() == id);
                    return Map.of("code", 1);
                }
                return Map.of("code", 0, "msg", "不认识的操作");
            });
        });
    }

    /* ---------------- Wallpaper Set / Upload / Delete ---------------- */

    private Mono<ServerResponse> handleWallpaperSet(Map<String, String> params) {
        return requireAuth(params, user ->
            loadConfig().flatMap(cfg ->
                mutateState(user, state -> {
                    NavTabState.NavTabStateSpec spec = state.getSpec();
                    List<String> allowed = buildUserWallpaperList(cfg, spec);
                    NavTabState.WallpaperLook cur = spec.getWallpaper();
                    if (cur == null) {
                        cur = new NavTabState.WallpaperLook(null, 100, 0);
                        spec.setWallpaper(cur);
                    }
                    String url = cur.getUrl() != null ? cur.getUrl() : "";
                    if (params.containsKey("url")) {
                        String urlIn = StringUtils.defaultString(params.get("url")).trim();
                        if (!urlIn.isEmpty() && !allowed.contains(urlIn)) {
                            return Map.of("code", 0, "msg", "这张壁纸不在库里");
                        }
                        url = truncate(urlIn, 500);
                    }
                    int brightness = params.containsKey("brightness")
                        ? clamp(parseInt(params.get("brightness"), cur.getBrightness()), 0, 100)
                        : cur.getBrightness();
                    int blur = params.containsKey("blur")
                        ? clamp(parseInt(params.get("blur"), cur.getBlur()), 0, 100)
                        : cur.getBlur();
                    cur.setUrl(url);
                    cur.setBrightness(brightness);
                    cur.setBlur(blur);
                    return Map.of("code", 1, "url", url, "brightness", brightness, "blur", blur);
                })
            )
        );
    }

    private Mono<ServerResponse> handleWallpaperUpload(ParsedPostRequest parsed) {
        return requireAuth(parsed.params(), user ->
            loadConfig().flatMap(cfg -> {
                if (!isCustomWallpaperAllowed(cfg)) {
                    return jsonFail("管理员已关闭自定义壁纸上传");
                }
                FilePart filePart = parsed.filePart();
                if (filePart == null) {
                    return jsonFail("请选择要上传的壁纸图片");
                }
                int maxMb = NavTabImageValidator.resolveMaxSizeMb(cfg.getMaxWallpaperSizeMb());
                long maxBytes = NavTabImageValidator.maxBytesForMb(maxMb);
                int bufferLimit = (int) Math.min(maxBytes + 1, Integer.MAX_VALUE);

                return DataBufferUtils.join(filePart.content(), bufferLimit)
                    .map(buf -> {
                        try {
                            byte[] bytes = new byte[buf.readableByteCount()];
                            buf.read(bytes);
                            return bytes;
                        } finally {
                            DataBufferUtils.release(buf);
                        }
                    })
                    .switchIfEmpty(Mono.just(new byte[0]))
                    .flatMap(bytes -> {
                        if (bytes.length == 0) {
                            return jsonFail("壁纸文件为空");
                        }
                        if (bytes.length > maxBytes) {
                            return jsonFail("壁纸大小超过限制（最大 " + maxMb + " MB）");
                        }
                        NavTabImageValidator.DetectedImage detected = NavTabImageValidator.detectImage(bytes);
                        if (detected == null) {
                            return jsonFail("仅支持 JPG / PNG / WebP / GIF / AVIF 图片格式");
                        }

                        String safeFilename = NavTabImageValidator.generateSafeFilename(detected.extension());
                        return resolveAttachmentPolicy(cfg).flatMap(policyName -> {
                            DataBuffer uploadBuf = DefaultDataBufferFactory.sharedInstance.wrap(bytes);
                            return attachmentService.upload(
                                    policyName, null, safeFilename, Flux.just(uploadBuf), detected.mediaType()
                                )
                                .flatMap(att -> resolveAttachmentUrl(att)
                                    .flatMap(url -> {
                                        if (StringUtils.isBlank(url)) {
                                            return jsonFail("壁纸上传成功但未获取到访问地址");
                                        }
                                        String attName = att.getMetadata() != null
                                            ? StringUtils.defaultString(att.getMetadata().getName()) : "";
                                        long now = Instant.now().getEpochSecond();
                                        return mutateState(user, state -> {
                                            NavTabState.NavTabStateSpec spec = state.getSpec();
                                            List<NavTabState.CustomWallpaper> list = spec.getCustomWallpapers();
                                            list.removeIf(w -> url.equals(w.getUrl()));
                                            list.add(0, NavTabState.CustomWallpaper.builder()
                                                .url(url)
                                                .attachmentName(attName)
                                                .filename(safeFilename)
                                                .size(bytes.length)
                                                .createdAt(now)
                                                .build());
                                            if (list.size() > MAX_CUSTOM_WALLPAPERS_PER_USER) {
                                                spec.setCustomWallpapers(
                                                    new ArrayList<>(list.subList(0, MAX_CUSTOM_WALLPAPERS_PER_USER)));
                                            }
                                            if (spec.getWallpaper() == null) {
                                                spec.setWallpaper(new NavTabState.WallpaperLook(url, 100, 0));
                                            } else {
                                                spec.getWallpaper().setUrl(url);
                                            }
                                            Map<String, Object> res = new LinkedHashMap<>();
                                            res.put("code", 1);
                                            res.put("url", url);
                                            res.put("attachmentName", attName);
                                            res.put("customWallpapers", extractCustomWallpaperUrls(spec));
                                            res.put("wallpapers", buildUserWallpaperList(cfg, spec));
                                            return res;
                                        });
                                    })
                                );
                        });
                    })
                    .onErrorResume(DataBufferLimitException.class, e ->
                        jsonFail("壁纸大小超过限制（最大 " + maxMb + " MB）"))
                    .onErrorResume(e -> {
                        log.warn("Custom wallpaper upload failed for user {}", user.username(), e);
                        return jsonFail("壁纸上传失败：" + StringUtils.defaultIfBlank(e.getMessage(), "服务器异常"));
                    });
            })
        );
    }

    private Mono<ServerResponse> handleWallpaperDelete(Map<String, String> params) {
        String targetUrl = StringUtils.defaultString(params.get("url")).trim();
        if (targetUrl.isEmpty()) {
            return jsonFail("参数不正确");
        }
        return requireAuth(params, user ->
            loadConfig().flatMap(cfg -> {
                final String[] deletedAttachmentName = new String[1];
                return mutateState(user, state -> {
                    NavTabState.NavTabStateSpec spec = state.getSpec();
                    NavTabState.CustomWallpaper found = spec.getCustomWallpapers().stream()
                        .filter(w -> targetUrl.equals(w.getUrl()))
                        .findFirst().orElse(null);
                    if (found == null) {
                        return Map.of("code", 0, "msg", "没有找到这张自定义壁纸");
                    }
                    deletedAttachmentName[0] = found.getAttachmentName();
                    spec.getCustomWallpapers().removeIf(w -> targetUrl.equals(w.getUrl()));
                    String currentUrl = spec.getWallpaper() != null
                        ? StringUtils.defaultString(spec.getWallpaper().getUrl()) : "";
                    if (targetUrl.equals(currentUrl)) {
                        String fallback = BUILTIN_WALLPAPERS.isEmpty() ? "" : BUILTIN_WALLPAPERS.get(0);
                        spec.getWallpaper().setUrl(fallback);
                        currentUrl = fallback;
                    }
                    Map<String, Object> res = new LinkedHashMap<>();
                    res.put("code", 1);
                    res.put("current", currentUrl);
                    res.put("customWallpapers", extractCustomWallpaperUrls(spec));
                    res.put("wallpapers", buildUserWallpaperList(cfg, spec));
                    return res;
                }).flatMap(resp -> {
                    if (StringUtils.isNotBlank(deletedAttachmentName[0])) {
                        return extensionClient.fetch(Attachment.class, deletedAttachmentName[0])
                            .filter(att -> att.getSpec() != null
                                && user.username().equals(att.getSpec().getOwnerName()))
                            .flatMap(attachmentService::delete)
                            .onErrorResume(e -> {
                                log.debug("Best-effort attachment delete skipped for {}", deletedAttachmentName[0], e);
                                return Mono.empty();
                            })
                            .thenReturn(resp);
                    }
                    return Mono.just(resp);
                });
            })
        );
    }

    private Mono<String> resolveAttachmentPolicy(SettingConfigGetter.BasicsConfig cfg) {
        String configured = StringUtils.defaultString(cfg.getWallpaperPolicyName()).trim();
        if (!configured.isEmpty()) {
            return Mono.just(configured);
        }
        return extensionClient.fetch(Policy.class, DEFAULT_POLICY_NAME)
            .map(p -> DEFAULT_POLICY_NAME)
            .switchIfEmpty(Mono.defer(() ->
                extensionClient.listAll(Policy.class, ListOptions.builder().build(), Sort.unsorted())
                    .next()
                    .map(p -> p.getMetadata().getName())
                    .defaultIfEmpty(DEFAULT_POLICY_NAME)
            ));
    }

    private Mono<String> resolveAttachmentUrl(Attachment att) {
        if (att.getStatus() != null && StringUtils.isNotBlank(att.getStatus().getPermalink())) {
            return Mono.just(att.getStatus().getPermalink());
        }
        return attachmentService.getPermalink(att)
            .map(URI::toString)
            .defaultIfEmpty("");
    }

    private Mono<ServerResponse> handleGameStats(String action, Map<String, String> params) {
        return requireAuth(params, user -> {
            if ("game-stats-list".equals(action)) {
                return loadEffectiveState(user, false).flatMap(state -> {
                    List<NavTabState.GameStatItem> items = new ArrayList<>(safeList(state.getSpec().getGameStats()));
                    items.sort(Comparator.comparingLong(NavTabState.GameStatItem::getAt).reversed());
                    if (items.size() > 500) {
                        items = items.subList(0, 500);
                    }
                    return jsonOk(Map.of("code", 1, "items", items));
                });
            }
            String raw = StringUtils.defaultString(params.get("rows"));
            if (raw.isEmpty() || raw.length() > 32_768) {
                return jsonFail("数据不合法");
            }
            List<Map<String, Object>> rows = parseMapList(raw);
            if (rows.isEmpty() || rows.size() > 20) {
                return jsonFail("数据不合法");
            }
            long now = Instant.now().getEpochSecond();
            return mutateState(user, state -> {
                List<NavTabState.GameStatItem> list = state.getSpec().getGameStats();
                int saved = 0;
                for (Map<String, Object> r : rows) {
                    String rid = str(r.get("rid"));
                    String game = str(r.get("game"));
                    if (!RID_PATTERN.matcher(rid).matches() || !VALID_GAMES.contains(game)) {
                        continue;
                    }
                    boolean exists = list.stream().anyMatch(g -> rid.equals(g.getRid()));
                    if (exists) {
                        continue;
                    }
                    long at = parseLong(r.get("at"), 0);
                    list.add(NavTabState.GameStatItem.builder()
                        .rid(rid)
                        .game(game)
                        .mode(truncate(str(r.get("mode")), 24))
                        .win(asBoolInt(r.get("win")))
                        .duration(clamp(parseIntObj(r.get("duration"), 0), 0, 86_400))
                        .score(clamp(parseIntObj(r.get("score"), 0), 0, 99_999_999))
                        .extra(truncate(str(r.get("extra")), 500))
                        .at(at > 0 ? at : now)
                        .build());
                    saved++;
                }
                if (list.size() > 600) {
                    list.sort(Comparator.comparingLong(NavTabState.GameStatItem::getAt).reversed());
                    state.getSpec().setGameStats(new ArrayList<>(list.subList(0, 500)));
                }
                return Map.of("code", 1, "saved", saved);
            });
        });
    }

    private Mono<ServerResponse> handleTodo(String action, Map<String, String> params) {
        return requireAuth(params, user -> {
            if ("todo-list".equals(action)) {
                return loadEffectiveState(user, false).flatMap(state -> {
                    List<NavTabState.TodoSyncItem> items = new ArrayList<>(safeList(state.getSpec().getTodos()));
                    items.sort(Comparator.comparingLong(NavTabState.TodoSyncItem::getUpdated).reversed());
                    if (items.size() > 1000) {
                        items = items.subList(0, 1000);
                    }
                    return jsonOk(Map.of("code", 1, "items", items));
                });
            }
            String raw = StringUtils.defaultString(params.get("rows"));
            if (raw.isEmpty() || raw.length() > 262_144) {
                return jsonFail("数据不合法");
            }
            List<Map<String, Object>> rows = parseMapList(raw);
            if (rows.isEmpty() || rows.size() > 50) {
                return jsonFail("数据不合法");
            }
            long now = Instant.now().getEpochSecond();
            return mutateState(user, state -> {
                List<NavTabState.TodoSyncItem> list = state.getSpec().getTodos();
                int saved = 0;
                for (Map<String, Object> r : rows) {
                    String rid = str(r.get("rid"));
                    String kind = str(r.get("kind"));
                    if (!RID_PATTERN.matcher(rid).matches()
                        || (!"folder".equals(kind) && !"todo".equals(kind))) {
                        continue;
                    }
                    long updatedIn = parseLong(r.get("updated"), 0);
                    long updated = (updatedIn > 0 && updatedIn <= now) ? updatedIn : now;
                    int deleted = asBoolInt(r.get("deleted"));
                    @SuppressWarnings("unchecked")
                    Map<String, Object> data = r.get("data") instanceof Map<?, ?> m
                        ? (Map<String, Object>) m
                        : Map.of();

                    Map<String, Object> clean = new LinkedHashMap<>();
                    if ("folder".equals(kind)) {
                        clean.put("name", truncate(str(data.get("name")), 40));
                        clean.put("at", Math.max(0L, Math.min(2_147_483_647L, parseLong(data.get("at"), 0))));
                    } else {
                        String due = str(data.get("due"));
                        if (!DATE_PATTERN.matcher(due).matches()) {
                            due = "";
                        }
                        String folder = str(data.get("folder"));
                        if (!RID_PATTERN.matcher(folder).matches()) {
                            folder = "";
                        }
                        int weight = clamp(parseIntObj(data.get("weight"), 0), 0, 6);
                        int important = asBoolInt(data.get("important"));
                        if (important == 0 && weight > 0) {
                            important = 1;
                        }
                        String repeat = str(data.get("repeat"));
                        if (!Set.of("daily", "weekday", "weekly", "monthly", "yearly").contains(repeat)) {
                            repeat = "";
                        }
                        clean.put("text", truncate(str(data.get("text")), 500));
                        clean.put("folder", folder);
                        clean.put("status", asBoolInt(data.get("status")));
                        clean.put("important", important);
                        clean.put("weight", weight);
                        clean.put("due", due);
                        clean.put("repeat", repeat);
                        clean.put("at", Math.max(0L, Math.min(2_147_483_647L, parseLong(data.get("at"), 0))));
                    }

                    NavTabState.TodoSyncItem existing = list.stream()
                        .filter(t -> rid.equals(t.getRid()))
                        .findFirst().orElse(null);
                    if (existing != null) {
                        if (existing.getUpdated() >= updated) {
                            continue;
                        }
                        existing.setKind(kind);
                        existing.setData(clean);
                        existing.setUpdated(updated);
                        existing.setDeleted(deleted);
                    } else {
                        list.add(NavTabState.TodoSyncItem.builder()
                            .rid(rid).kind(kind).data(clean).updated(updated).deleted(deleted).build());
                    }
                    saved++;
                }
                return Map.of("code", 1, "saved", saved);
            });
        });
    }

    /* ---------------- Per-User Bookmark Persistence Helpers ---------------- */

    private record AllocatedSlot(int linkId, int sort) {}

    private Mono<AllocatedSlot> allocateBookmarkSlot(UserContext user) {
        return extensionClient.fetch(NavTabState.class, user.stateName())
            .flatMap(existing -> {
                normalizeState(existing);
                int id = allocateId(existing.getSpec());
                int sort = maxSort(existing.getSpec()) + 10;
                existing.getSpec().getPicks().add(NavTabState.PickItem.builder()
                    .linkId(id).sort(sort).folderId(0).note("").hidden(false).build());
                return extensionClient.update(existing).thenReturn(new AllocatedSlot(id, sort));
            })
            .switchIfEmpty(Mono.defer(() -> loadEffectiveState(user, false).flatMap(fresh -> {
                fresh.getMetadata().setName(user.stateName());
                fresh.getMetadata().setVersion(null);
                int id = allocateId(fresh.getSpec());
                int sort = maxSort(fresh.getSpec()) + 10;
                fresh.getSpec().getPicks().add(NavTabState.PickItem.builder()
                    .linkId(id).sort(sort).folderId(0).note("").hidden(false).build());
                return extensionClient.create(fresh).thenReturn(new AllocatedSlot(id, sort));
            })));
    }

    private Mono<List<NavUserBookmark>> listUserBookmarks(UserContext user) {
        if (!user.loggedIn() || StringUtils.isBlank(user.username())) {
            return Mono.just(List.of());
        }
        ListOptions opts = ListOptions.builder()
            .fieldQuery(QueryFactory.equal("spec.owner", user.username()))
            .build();
        return extensionClient.listAll(NavUserBookmark.class, opts, Sort.unsorted())
            .collectList()
            .onErrorReturn(List.of());
    }

    private Mono<NavUserBookmark> findUserBookmarkByLinkId(UserContext user, int linkId) {
        if (!user.loggedIn() || linkId <= 0) {
            return Mono.empty();
        }
        ListOptions opts = ListOptions.builder()
            .fieldQuery(QueryFactory.and(
                QueryFactory.equal("spec.owner", user.username()),
                QueryFactory.equal("spec.linkId", String.valueOf(linkId))
            ))
            .build();
        return extensionClient.listAll(NavUserBookmark.class, opts, Sort.unsorted()).next();
    }

    private Mono<Void> syncUserBookmarkSorts(UserContext user, Map<Integer, Integer> linkSorts) {
        if (!user.loggedIn() || linkSorts.isEmpty()) {
            return Mono.empty();
        }
        return listUserBookmarks(user)
            .flatMapMany(Flux::fromIterable)
            .filter(b -> b.getSpec() != null && linkSorts.containsKey(b.getSpec().getLinkId()))
            .flatMap(b -> {
                int newSort = linkSorts.get(b.getSpec().getLinkId());
                if (b.getSpec().getSort() == newSort) {
                    return Mono.empty();
                }
                b.getSpec().setSort(newSort);
                b.getSpec().setUpdatedAt(Instant.now());
                return extensionClient.update(b);
            })
            .then();
    }

    private Mono<Void> cleanupBookmarkPick(UserContext user, int linkId) {
        return extensionClient.fetch(NavTabState.class, user.stateName())
            .flatMap(state -> {
                normalizeState(state);
                boolean removed = state.getSpec().getPicks().removeIf(p -> p.getLinkId() == linkId);
                return removed ? extensionClient.update(state).then() : Mono.empty();
            })
            .then();
    }

    private Mono<String> fetchSafeFavicon(String url) {
        return Mono.fromCallable(() -> {
            LinkDetailDTO dto = LinkRequest.getLinkDetail(url);
            if (dto != null && StringUtils.isNotBlank(dto.getIcon())) {
                return tileRenderer.safeUrl(dto.getIcon(), true);
            }
            return "";
        })
            .subscribeOn(Schedulers.boundedElastic())
            .timeout(Duration.ofSeconds(3))
            .onErrorReturn("");
    }

    private Map<String, Object> bookmarkToTileItem(NavUserBookmark bm) {
        NavUserBookmark.NavUserBookmarkSpec s = bm.getSpec();
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", s.getLinkId());
        item.put("resourceName", bm.getMetadata() != null ? bm.getMetadata().getName() : "");
        item.put("name", StringUtils.defaultString(s.getName()));
        item.put("url", StringUtils.defaultString(s.getUrl()));
        item.put("desc", StringUtils.defaultString(s.getDescription()));
        item.put("icon", tileRenderer.iconOf(s.getIcon(), s.getUrl()));
        item.put("bg", StringUtils.defaultString(s.getBg()));
        item.put("cat", "");
        item.put("catId", StringUtils.defaultIfBlank(s.getCatId(), "all"));
        item.put("hue", tileRenderer.hueOf(s.getUrl(), s.getName()));
        return item;
    }

    private Map<String, Object> bookmarkToMap(NavUserBookmark bm) {
        NavUserBookmark.NavUserBookmarkSpec s = bm.getSpec();
        Map<String, Object> m = new LinkedHashMap<>(bookmarkToTileItem(bm));
        m.put("owner", StringUtils.defaultString(s.getOwner()));
        m.put("sort", s.getSort());
        m.put("folderId", s.getFolderId());
        m.put("note", StringUtils.defaultString(s.getNote()));
        m.put("createdAt", s.getCreatedAt() != null ? s.getCreatedAt().toString() : "");
        m.put("updatedAt", s.getUpdatedAt() != null ? s.getUpdatedAt().toString() : "");
        return m;
    }

    private static NavUserBookmark findInList(List<NavUserBookmark> list, int linkId) {
        for (NavUserBookmark b : list) {
            if (b.getSpec() != null && b.getSpec().getLinkId() == linkId) {
                return b;
            }
        }
        return null;
    }

    /* ---------------- Card Data Sanitization (Widget.php parity) ---------------- */

    private record CardBuildResult(String dataJson, String error) {}

    private CardBuildResult buildCardData(
        String type, Map<String, Object> payload, Map<String, Object> prev
    ) {
        String size = str(payload.get("size"));
        if (!"1x1".equals(size) && !"2x2".equals(size)) {
            size = "2x2".equals(str(prev.get("size"))) ? "2x2" : "1x1";
        }

        if (SIMPLE_SIZE_CARD_TYPES.contains(type)) {
            return new CardBuildResult(toJson(Map.of("size", size)), null);
        }

        if ("ext".equals(type)) {
            return new CardBuildResult(toJson(Map.of("size", "1x1")), null);
        }

        if ("amount".equals(type)) {
            String amt = str(payload.get("amount")).trim();
            if (amt.isEmpty()) {
                amt = str(prev.get("amount")).trim();
            }
            amt = amt.replaceAll("[^\\d.\\-]", "");
            double val;
            try {
                val = Double.parseDouble(amt);
                if (!Double.isFinite(val) || Math.abs(val) > 999_999_999_999_999.0) {
                    val = 1234.56;
                }
            } catch (Exception e) {
                val = 1234.56;
            }
            String formatted = String.format(Locale.ROOT, "%.2f", val)
                .replaceAll("0+$", "").replaceAll("\\.$", "");
            if (formatted.isEmpty() || "-0".equals(formatted)) {
                formatted = "0";
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("size", "1x1");
            m.put("amount", formatted);
            return new CardBuildResult(toJson(m), null);
        }

        if ("countdown".equals(type)) {
            String title = firstNonBlank(str(payload.get("title")), str(prev.get("title")), "倒数时间");
            String event = firstNonBlank(str(payload.get("event")), str(prev.get("event")), title);
            String date = firstNonBlank(str(payload.get("date")), str(prev.get("date")), "");
            if (!date.isEmpty() && !DATE_PATTERN.matcher(date).matches()) {
                return new CardBuildResult(null, "日期要写成 2026-01-01 这样");
            }
            String repeat = firstNonBlank(str(payload.get("repeat")), str(prev.get("repeat")), "none");
            if (!Set.of("none", "day", "week", "month", "quarter", "year").contains(repeat)) {
                repeat = "none";
            }
            String color = firstNonBlank(str(payload.get("color")), str(prev.get("color")), "#3b82f6");
            color = HEX_COLOR.matcher(color).matches() ? color.toLowerCase(Locale.ROOT) : "#3b82f6";
            String glow = firstNonBlank(str(payload.get("glow")), str(prev.get("glow")), "#1d4ed8");
            glow = HEX_COLOR.matcher(glow).matches() ? glow.toLowerCase(Locale.ROOT) : "#1d4ed8";
            String font = firstNonBlank(str(payload.get("font")), str(prev.get("font")), "default");
            if (!Set.of("default", "mono", "round").contains(font)) {
                font = "default";
            }
            long created = parseLong(payload.get("created"), parseLong(prev.get("created"), 0));
            if (created <= 0) {
                created = Instant.now().getEpochSecond();
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("title", truncate(title, 40));
            m.put("event", truncate(event, 40));
            m.put("date", date);
            m.put("repeat", repeat);
            m.put("color", color);
            m.put("glow", glow);
            m.put("font", font);
            m.put("created", created);
            m.put("size", size);
            return new CardBuildResult(toJson(m), null);
        }

        if ("food".equals(type)) {
            Object rawItems = payload.get("items");
            if (!(rawItems instanceof List<?>)) {
                rawItems = prev.get("items");
            }
            List<String> clean = new ArrayList<>();
            if (rawItems instanceof List<?> list) {
                for (Object o : list) {
                    if (o == null || o instanceof Map<?, ?> || o instanceof List<?>) {
                        continue;
                    }
                    String s = o.toString().replaceAll("\\s+", " ").trim();
                    if (s.isEmpty()) {
                        continue;
                    }
                    s = truncate(s, 30);
                    if (!clean.contains(s)) {
                        clean.add(s);
                    }
                    if (clean.size() >= 500) {
                        break;
                    }
                }
            }
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("size", size);
            m.put("items", clean);
            return new CardBuildResult(toJson(m), null);
        }

        // Anniversary card
        String title = firstNonBlank(str(payload.get("title")), str(prev.get("title")), "");
        String date = firstNonBlank(str(payload.get("date")), str(prev.get("date")), "");
        if (title.isEmpty()) {
            return new CardBuildResult(null, "给这个事件起个名字");
        }
        if (!date.isEmpty() && !DATE_PATTERN.matcher(date).matches()) {
            return new CardBuildResult(null, "日期要写成 2026-01-01 这样");
        }
        String bg = firstNonBlank(str(payload.get("bg")), str(prev.get("bg")), "");
        if (HEX_COLOR.matcher(bg).matches()) {
            bg = bg.toLowerCase(Locale.ROOT);
        } else if (IMG_BG_PATTERN.matcher(bg).matches()) {
            bg = truncate(bg, 300);
        } else {
            bg = "#2f3336";
        }
        String color = firstNonBlank(str(payload.get("color")), str(prev.get("color")), "#ffffff");
        color = HEX_COLOR.matcher(color).matches() ? color.toLowerCase(Locale.ROOT) : "#ffffff";
        int shade = clamp(parseIntObj(payload.get("shade"), parseIntObj(prev.get("shade"), 40)), 0, 100);
        String kicker = firstNonBlank(str(payload.get("kicker")), str(prev.get("kicker")), "");
        String repeat = firstNonBlank(str(payload.get("repeat")), str(prev.get("repeat")), "none");
        if (!Set.of("none", "year", "quarter", "month", "week").contains(repeat)) {
            repeat = "none";
        }
        String font = firstNonBlank(str(payload.get("font")), str(prev.get("font")), "default");
        if (!Set.of("default", "mono", "round").contains(font)) {
            font = "default";
        }
        int lunar = parseIntObj(payload.get("lunar"), parseIntObj(prev.get("lunar"), 0)) == 1 ? 1 : 0;

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("title", truncate(title, 40));
        m.put("kicker", truncate(kicker, 40));
        m.put("date", date);
        m.put("bg", bg);
        m.put("color", color);
        m.put("shade", shade);
        m.put("repeat", repeat);
        m.put("font", font);
        m.put("lunar", lunar);
        m.put("size", size);
        return new CardBuildResult(toJson(m), null);
    }

    /* ---------------- State Persistence & Seeding ---------------- */

    private Mono<NavTabState> loadEffectiveState(UserContext user, boolean allowSeedDefault) {
        return extensionClient.fetch(NavTabState.class, user.stateName())
            .switchIfEmpty(Mono.defer(() -> {
                if (!DEFAULT_STATE_NAME.equals(user.stateName())) {
                    return extensionClient.fetch(NavTabState.class, DEFAULT_STATE_NAME)
                        .map(def -> cloneStateForUser(user, def))
                        .switchIfEmpty(Mono.fromSupplier(() -> createDefaultState(user.stateName(), user.username())));
                }
                NavTabState fresh = createDefaultState(DEFAULT_STATE_NAME, "default");
                if (allowSeedDefault) {
                    return extensionClient.create(fresh)
                        .onErrorResume(e -> extensionClient.fetch(NavTabState.class, DEFAULT_STATE_NAME)
                            .defaultIfEmpty(fresh));
                }
                return Mono.just(fresh);
            }))
            .map(this::normalizeState);
    }

    private Mono<ServerResponse> mutateState(
        UserContext user, Function<NavTabState, Map<String, Object>> mutator
    ) {
        return extensionClient.fetch(NavTabState.class, user.stateName())
            .flatMap(existing -> {
                normalizeState(existing);
                Map<String, Object> result = mutator.apply(existing);
                if (!Integer.valueOf(1).equals(result.get("code"))) {
                    return jsonOk(result);
                }
                return extensionClient.update(existing).then(jsonOk(result));
            })
            .switchIfEmpty(Mono.defer(() -> loadEffectiveState(user, false).flatMap(fresh -> {
                fresh.getMetadata().setName(user.stateName());
                fresh.getMetadata().setVersion(null);
                Map<String, Object> result = mutator.apply(fresh);
                if (!Integer.valueOf(1).equals(result.get("code"))) {
                    return jsonOk(result);
                }
                return extensionClient.create(fresh).then(jsonOk(result));
            })));
    }

    private NavTabState createDefaultState(String name, String owner) {
        NavTabState state = new NavTabState();
        Metadata metadata = new Metadata();
        metadata.setName(name);
        state.setMetadata(metadata);

        NavTabState.NavTabStateSpec spec = new NavTabState.NavTabStateSpec();
        spec.setOwner(StringUtils.defaultIfBlank(owner, "default"));
        spec.setNextId(100);
        spec.setCardsInitialized(true);
        spec.setWallpaper(new NavTabState.WallpaperLook(null, 100, 0));

        List<NavTabState.CardItem> cards = new ArrayList<>();
        cards.add(NavTabState.CardItem.builder().id(10).type("note").data("{\"size\":\"2x2\"}").sort(10).build());
        cards.add(NavTabState.CardItem.builder().id(11).type("calendar").data("{\"size\":\"1x1\"}").sort(20).build());
        cards.add(NavTabState.CardItem.builder().id(12).type("image").data("{\"size\":\"1x1\"}").sort(30).build());
        cards.add(NavTabState.CardItem.builder().id(13).type("devtools").data("{\"size\":\"1x1\"}").sort(40).build());
        cards.add(NavTabState.CardItem.builder().id(14).type("calc").data("{\"size\":\"1x1\"}").sort(50).build());
        cards.add(NavTabState.CardItem.builder().id(15).type("conv").data("{\"size\":\"1x1\"}").sort(60).build());
        cards.add(NavTabState.CardItem.builder().id(16).type("todo").data("{\"size\":\"1x1\"}").sort(70).build());
        cards.add(NavTabState.CardItem.builder().id(17).type("food").data("{\"size\":\"1x1\",\"items\":[]}").sort(80).build());
        cards.add(NavTabState.CardItem.builder().id(18).type("sweeper").data("{\"size\":\"1x1\"}").sort(90).build());
        cards.add(NavTabState.CardItem.builder().id(19).type("game2048").data("{\"size\":\"1x1\"}").sort(95).build());
        cards.add(NavTabState.CardItem.builder().id(20).type("ext").data("{\"size\":\"1x1\"}").sort(98).build());
        spec.setCards(cards);
        state.setSpec(spec);
        return state;
    }

    private NavTabState cloneStateForUser(UserContext user, NavTabState base) {
        normalizeState(base);
        NavTabState copy = createDefaultState(user.stateName(), user.username());
        NavTabState.NavTabStateSpec bSpec = base.getSpec();
        NavTabState.NavTabStateSpec cSpec = copy.getSpec();
        cSpec.setNextId(Math.max(100, bSpec.getNextId()));
        cSpec.setCardsInitialized(bSpec.isCardsInitialized());
        if (bSpec.getWallpaper() != null) {
            cSpec.setWallpaper(new NavTabState.WallpaperLook(
                bSpec.getWallpaper().getUrl(),
                bSpec.getWallpaper().getBrightness(),
                bSpec.getWallpaper().getBlur()
            ));
        }
        cSpec.setCards(new ArrayList<>(safeList(bSpec.getCards()).stream()
            .map(c -> NavTabState.CardItem.builder()
                .id(c.getId()).type(c.getType()).data(c.getData()).sort(c.getSort()).build())
            .toList()));
        return copy;
    }

    private NavTabState normalizeState(NavTabState state) {
        if (state.getSpec() == null) {
            state.setSpec(new NavTabState.NavTabStateSpec());
        }
        NavTabState.NavTabStateSpec s = state.getSpec();
        if (s.getWallpaper() == null) {
            s.setWallpaper(new NavTabState.WallpaperLook(null, 100, 0));
        }
        if (s.getCustomWallpapers() == null) s.setCustomWallpapers(new ArrayList<>());
        if (s.getPicks() == null) s.setPicks(new ArrayList<>());
        if (s.getPrivateLinks() == null) s.setPrivateLinks(new ArrayList<>());
        if (s.getFolders() == null) s.setFolders(new ArrayList<>());
        if (s.getCards() == null) s.setCards(new ArrayList<>());
        if (s.getNotes() == null) s.setNotes(new ArrayList<>());
        if (s.getGameStats() == null) s.setGameStats(new ArrayList<>());
        if (s.getTodos() == null) s.setTodos(new ArrayList<>());
        if (s.getNextId() < 100) s.setNextId(100);
        return state;
    }

    /* ---------------- User & Config Resolution ---------------- */

    private Mono<UserContext> resolveUserContext() {
        return ReactiveSecurityContextHolder.getContext()
            .map(ctx -> ctx.getAuthentication())
            .filter(Objects::nonNull)
            .filter(auth -> auth.isAuthenticated()
                && StringUtils.isNotBlank(auth.getName())
                && !"anonymousUser".equals(auth.getName()))
            .flatMap(auth -> {
                String username = auth.getName();
                boolean admin = isAdminAuth(auth);
                // Strictly isolate every logged-in user (including each admin account)
                String stateName = "navtab-state-u-" + sha256Hex(username).substring(0, 16);
                return extensionClient.fetch(User.class, username)
                    .map(u -> {
                        String display = (u.getSpec() != null && StringUtils.isNotBlank(u.getSpec().getDisplayName()))
                            ? u.getSpec().getDisplayName() : username;
                        String avatar = u.getSpec() != null ? StringUtils.defaultString(u.getSpec().getAvatar()) : "";
                        return new UserContext(true, admin, username, display, avatar, stateName);
                    })
                    .defaultIfEmpty(new UserContext(true, admin, username, username, "", stateName));
            })
            .defaultIfEmpty(new UserContext(false, false, "", "", "", DEFAULT_STATE_NAME));
    }

    private boolean isAdminAuth(Authentication auth) {
        if (auth.getAuthorities() == null) {
            return false;
        }
        return auth.getAuthorities().stream()
            .map(a -> StringUtils.defaultString(a.getAuthority()))
            .anyMatch(a -> "ROLE_super-role".equals(a)
                || "plugin:zen-navigator:manage".equals(a)
                || a.contains("super-role"));
    }

    private Mono<SettingConfigGetter.BasicsConfig> loadConfig() {
        return settingConfigGetter.getBasicsConfig()
            .defaultIfEmpty(new SettingConfigGetter.BasicsConfig());
    }

    /* ---------------- Pool & Lookup Helpers ---------------- */

    private Map<Integer, PoolEntry> buildPublicPool(List<NavGroupVo> groups) {
        Map<Integer, PoolEntry> map = new LinkedHashMap<>();
        int sort = 100;
        if (groups != null) {
            for (NavGroupVo g : groups) {
                String catName = g.getSpec() != null ? StringUtils.defaultString(g.getSpec().getName()) : "";
                String catId = g.getMetadata() != null ? StringUtils.defaultString(g.getMetadata().getName()) : "";
                if (g.getSites() == null) {
                    continue;
                }
                for (NavSiteVo s : g.getSites()) {
                    if (s.getSpec() == null || s.getMetadata() == null) {
                        continue;
                    }
                    String siteName = s.getMetadata().getName();
                    int id = siteIdOf(siteName);
                    int sSort = s.getSpec().getPriority() != null ? (100 + s.getSpec().getPriority() * 10) : sort;
                    sort += 10;
                    map.put(id, new PoolEntry(
                        id,
                        siteName,
                        StringUtils.defaultString(s.getSpec().getName()),
                        StringUtils.defaultString(s.getSpec().getUrl()),
                        StringUtils.defaultString(s.getSpec().getIcon()),
                        StringUtils.defaultString(s.getSpec().getDescription()),
                        "",
                        catName,
                        catId,
                        sSort,
                        true
                    ));
                }
            }
        }

        for (CatalogSite c : loadCatalog()) {
            map.putIfAbsent(c.id(), new PoolEntry(
                c.id(), "", c.name(), c.url(), c.icon(), c.desc(), "", c.cat(),
                "all", 50_000 + c.id(), false
            ));
        }
        return map;
    }

    private static String resolveCategoryIcon(String name) {
        String s = StringUtils.defaultString(name).toLowerCase(Locale.ROOT);
        if (s.contains("ai") || s.contains("智能") || s.contains("模型")) return "ai";
        if (s.contains("开发") || s.contains("代码") || s.contains("dev") || s.contains("编程") || s.contains("技术")) return "code";
        if (s.contains("设计") || s.contains("ui") || s.contains("图") || s.contains("创意")) return "design";
        if (s.contains("工具") || s.contains("效率") || s.contains("常用") || s.contains("tool")) return "tool";
        if (s.contains("云") || s.contains("服务") || s.contains("cloud") || s.contains("运维")) return "cloud";
        if (s.contains("资讯") || s.contains("新闻") || s.contains("社区") || s.contains("博客") || s.contains("阅读")) return "news";
        if (s.contains("影音") || s.contains("视频") || s.contains("音乐") || s.contains("娱乐") || s.contains("影视")) return "media";
        if (s.contains("网盘") || s.contains("存储") || s.contains("资源") || s.contains("下载")) return "drive";
        if (s.contains("购物") || s.contains("商城") || s.contains("生活")) return "shop";
        if (s.contains("办公") || s.contains("文档") || s.contains("工作") || s.contains("笔记")) return "office";
        if (s.contains("学习") || s.contains("教程") || s.contains("文档")) return "study";
        if (s.contains("游戏") || s.contains("game")) return "game";
        return "grid";
    }

    private List<CatalogSite> loadCatalog() {
        if (cachedCatalog != null) {
            return cachedCatalog;
        }
        List<CatalogSite> list = new ArrayList<>();
        try (InputStream is = new ClassPathResource("navtab/sites.json", NavTabService.class.getClassLoader()).getInputStream()) {
            List<Map<String, Object>> raw = MAPPER.readValue(is, new TypeReference<>() {});
            int idx = 1;
            for (Map<String, Object> r : raw) {
                String name = str(r.get("name"));
                String url = str(r.get("url"));
                if (name.isEmpty() || url.isEmpty()) {
                    continue;
                }
                list.add(new CatalogSite(
                    1_000_000 + idx++,
                    name,
                    url,
                    str(r.get("desc")),
                    str(r.get("icon")),
                    StringUtils.defaultIfBlank(str(r.get("cat")), "精选")
                ));
            }
        } catch (Exception e) {
            log.warn("Failed to load built-in navtab/sites.json catalog", e);
        }
        cachedCatalog = List.copyOf(list);
        return cachedCatalog;
    }

    private NavTabTileRenderer.LinkView resolveLinkView(
        NavTabState.NavTabStateSpec spec,
        Map<Integer, PoolEntry> pool,
        List<NavUserBookmark> userBookmarks,
        int id,
        boolean includeNote
    ) {
        NavTabState.PickItem pick = findPick(spec, id);
        String pickNote = includeNote && pick != null ? StringUtils.defaultString(pick.getNote()) : "";
        PoolEntry pub = pool.get(id);
        if (pub != null) {
            return new NavTabTileRenderer.LinkView(
                pub.id(), pub.siteName(), pub.name(), pub.url(), pub.icon(), pub.desc(),
                pub.bg(), pick != null ? pick.getSort() : pub.defaultSort(), pickNote, pub.cat(), pub.catId()
            );
        }
        NavUserBookmark owned = findInList(userBookmarks, id);
        if (owned != null && owned.getSpec() != null) {
            NavUserBookmark.NavUserBookmarkSpec bs = owned.getSpec();
            String note = includeNote
                ? (StringUtils.isNotEmpty(bs.getNote()) ? bs.getNote() : pickNote)
                : "";
            return new NavTabTileRenderer.LinkView(
                bs.getLinkId(), "", bs.getName(), bs.getUrl(), bs.getIcon(), bs.getDescription(),
                bs.getBg(), pick != null ? pick.getSort() : bs.getSort(), note, "我的", "personal"
            );
        }
        for (NavTabState.PrivateLink pl : safeList(spec.getPrivateLinks())) {
            if (pl.getId() == id) {
                return new NavTabTileRenderer.LinkView(
                    pl.getId(), "", pl.getName(), pl.getUrl(), pl.getIcon(), pl.getDescription(),
                    pl.getBg(), pick != null ? pick.getSort() : pl.getSort(), pickNote, "我的", "personal"
                );
            }
        }
        return null;
    }

    private String renderFolderHtml(
        NavTabState.NavTabStateSpec spec,
        Map<Integer, PoolEntry> pool,
        List<NavUserBookmark> userBookmarks,
        int folderId
    ) {
        if (folderId <= 0) {
            return "";
        }
        NavTabState.FolderItem folder = findFolder(spec, folderId);
        if (folder == null) {
            return "";
        }
        Set<Integer> ids = new LinkedHashSet<>();
        for (NavTabState.PickItem p : safeList(spec.getPicks())) {
            if (p.getFolderId() == folderId && !p.isHidden()) {
                ids.add(p.getLinkId());
            }
        }
        for (NavUserBookmark bm : userBookmarks) {
            if (bm.getSpec() != null && bm.getSpec().getFolderId() == folderId) {
                ids.add(bm.getSpec().getLinkId());
            }
        }
        List<NavTabTileRenderer.LinkView> items = new ArrayList<>();
        for (Integer lid : ids) {
            NavTabTileRenderer.LinkView lv = resolveLinkView(spec, pool, userBookmarks, lid, true);
            if (lv != null) {
                items.add(lv);
            }
        }
        items.sort(Comparator.comparingInt(NavTabTileRenderer.LinkView::sort));
        return tileRenderer.renderFolderTile(
            new NavTabTileRenderer.FolderView(folder.getId(), folder.getName(), folder.getSort(), items)
        );
    }

    private Map<String, Object> linkViewToLegacyMap(NavTabTileRenderer.LinkView lv) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", lv.id());
        m.put("name", StringUtils.defaultString(lv.name()));
        m.put("url", tileRenderer.safeUrl(lv.url(), false));
        m.put("icon", tileRenderer.iconOf(lv.icon(), lv.url()));
        m.put("description", StringUtils.defaultString(lv.description()));
        m.put("bg", StringUtils.defaultString(lv.bg()));
        m.put("_sort", lv.sort());
        m.put("_note", StringUtils.defaultString(lv.note()));
        return m;
    }

    /* ---------------- Wallpaper Helpers ---------------- */

    private static List<String> buildBuiltinWallpapers() {
        List<String> list = new ArrayList<>();
        for (int i = 22; i <= 38; i++) {
            list.add(ASSET_BASE + "/assets/wallpapers/u" + i + ".webp");
        }
        list.add("linear-gradient(to top, #09203f 0%, #537895 100%)");
        list.add("linear-gradient(-20deg, #616161 0%, #9bc5c3 100%)");
        return List.copyOf(list);
    }

    private boolean isCustomWallpaperAllowed(SettingConfigGetter.BasicsConfig cfg) {
        return cfg.getAllowCustomWallpaper() == null || Boolean.TRUE.equals(cfg.getAllowCustomWallpaper());
    }

    private List<String> extractCustomWallpaperUrls(NavTabState.NavTabStateSpec spec) {
        List<String> urls = new ArrayList<>();
        for (NavTabState.CustomWallpaper cw : safeList(spec.getCustomWallpapers())) {
            if (cw != null && StringUtils.isNotBlank(cw.getUrl())) {
                urls.add(cw.getUrl());
            }
        }
        return urls;
    }

    private List<String> buildUserWallpaperList(
        SettingConfigGetter.BasicsConfig cfg, NavTabState.NavTabStateSpec spec
    ) {
        LinkedHashSet<String> set = new LinkedHashSet<>(extractCustomWallpaperUrls(spec));
        String cfgBg = StringUtils.defaultString(cfg.getBgImages()).trim();
        if (!cfgBg.isEmpty() && !isVideoUrl(cfgBg)) {
            set.add(cfgBg);
        }
        set.addAll(BUILTIN_WALLPAPERS);
        return new ArrayList<>(set);
    }

    private NavTabState.WallpaperLook resolveWallpaperLook(
        NavTabState state, SettingConfigGetter.BasicsConfig cfg
    ) {
        NavTabState.WallpaperLook look = state.getSpec().getWallpaper();
        int brightness = look != null ? look.getBrightness() : 100;
        int blur = look != null ? look.getBlur() : 0;
        if (look != null && look.getUrl() != null) {
            return new NavTabState.WallpaperLook(look.getUrl(), brightness, blur);
        }
        String cfgBg = StringUtils.defaultString(cfg.getBgImages()).trim();
        if (!cfgBg.isEmpty() && !isVideoUrl(cfgBg)) {
            return new NavTabState.WallpaperLook(cfgBg, brightness, blur);
        }
        return new NavTabState.WallpaperLook(ASSET_BASE + "/assets/wallpapers/u29.webp", 100, 0);
    }

    private static boolean isVideoUrl(String url) {
        String lower = url.toLowerCase(Locale.ROOT);
        return lower.endsWith(".mp4") || lower.endsWith(".webm") || lower.endsWith(".ogg");
    }

    private static String formatBgCss(String bgRaw) {
        if (bgRaw.isEmpty()) {
            return "";
        }
        if (GRADIENT_PATTERN.matcher(bgRaw).find()) {
            return bgRaw.replaceAll("[<>\"]", "").replaceAll("[;\\s]+$", "");
        }
        String safe = bgRaw.replaceAll("['\"<>]", "");
        return "url('" + safe + "')";
    }

    /* ---------------- Request / Response / Auth Utilities ---------------- */

    private Mono<ServerResponse> requireAuth(
        Map<String, String> params, Function<UserContext, Mono<ServerResponse>> handler
    ) {
        return resolveUserContext().flatMap(user -> {
            if (!user.loggedIn()) {
                return jsonFail("请先登录");
            }
            if (!validToken(user, params)) {
                return jsonFail("令牌无效");
            }
            return handler.apply(user);
        });
    }

    private boolean validToken(UserContext user, Map<String, String> params) {
        String supplied = StringUtils.defaultString(params.get("token"));
        return !supplied.isEmpty() && supplied.equals(user.sortToken());
    }

    private Mono<ParsedPostRequest> readPostRequest(ServerRequest request) {
        Map<String, String> base = new LinkedHashMap<>();
        request.queryParams().forEach((k, v) -> {
            if (v != null && !v.isEmpty()) {
                base.put(k, v.get(0));
            }
        });
        Optional<MediaType> ct = request.headers().contentType();
        if (ct.isPresent() && MediaType.MULTIPART_FORM_DATA.isCompatibleWith(ct.get())) {
            return request.multipartData().map(parts -> {
                FilePart filePart = null;
                for (Map.Entry<String, List<Part>> entry : parts.entrySet()) {
                    if (entry.getValue() == null || entry.getValue().isEmpty()) {
                        continue;
                    }
                    Part first = entry.getValue().get(0);
                    if (first instanceof FormFieldPart ffp) {
                        base.put(entry.getKey(), ffp.value());
                    } else if (first instanceof FilePart fp && filePart == null) {
                        filePart = fp;
                    }
                }
                return new ParsedPostRequest(base, filePart);
            }).onErrorReturn(new ParsedPostRequest(base, null));
        }
        return request.formData().map(form -> {
            form.forEach((k, v) -> {
                if (v != null && !v.isEmpty()) {
                    base.put(k, v.get(0));
                }
            });
            return new ParsedPostRequest(base, null);
        }).onErrorReturn(new ParsedPostRequest(base, null));
    }

    private Mono<ServerResponse> jsonOk(Map<String, Object> body) {
        return ServerResponse.ok()
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(body);
    }

    private Mono<ServerResponse> jsonFail(String msg) {
        return jsonOk(Map.of("code", 0, "msg", msg));
    }

    /* ---------------- Misc Helpers ---------------- */

    private String sanitizeHttpUrl(String rawUrl) {
        if (rawUrl.isEmpty()) {
            return "";
        }
        if (!HTTP_PROTO.matcher(rawUrl).find() && NON_SCHEME_PROTO.matcher(rawUrl).find()) {
            return "";
        }
        String candidate = HTTP_PROTO.matcher(rawUrl).find() ? rawUrl : ("https://" + rawUrl);
        return tileRenderer.safeUrl(candidate, false);
    }

    private Map<String, Object> memoSummary(NavTabState.MemoNote n) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", n.getId());
        m.put("title", StringUtils.defaultString(n.getTitle()));
        m.put("weight", n.getWeight());
        m.put("sort", n.getSort());
        m.put("updated", formatEpoch(n.getUpdated()));
        return m;
    }

    private String formatEpoch(long sec) {
        return MEMO_FMT.format(Instant.ofEpochSecond(sec > 0 ? sec : Instant.now().getEpochSecond()));
    }

    private static String buildNavAbsoluteUrl(ServerRequest request) {
        try {
            var uri = request.uri();
            if (uri.getScheme() != null && uri.getHost() != null) {
                int port = uri.getPort();
                String portPart = (port > 0 && port != 80 && port != 443) ? (":" + port) : "";
                return uri.getScheme() + "://" + uri.getHost() + portPart + "/nav";
            }
        } catch (Exception ignored) {
        }
        return "/nav";
    }

    private static int siteIdOf(String siteName) {
        CRC32 crc = new CRC32();
        crc.update(StringUtils.defaultString(siteName).getBytes(StandardCharsets.UTF_8));
        return 100_000 + (int) (crc.getValue() % 800_000L);
    }

    private static int allocateId(NavTabState.NavTabStateSpec spec) {
        int next = Math.max(100, spec.getNextId());
        spec.setNextId(next + 1);
        return next;
    }

    private static int maxSort(NavTabState.NavTabStateSpec spec) {
        int m = 0;
        for (NavTabState.PickItem p : safeList(spec.getPicks())) {
            m = Math.max(m, p.getSort());
        }
        for (NavTabState.FolderItem f : safeList(spec.getFolders())) {
            m = Math.max(m, f.getSort());
        }
        for (NavTabState.CardItem c : safeList(spec.getCards())) {
            m = Math.max(m, c.getSort());
        }
        return Math.max(m, 100);
    }

    private static Map<Integer, NavTabState.PickItem> indexPicks(List<NavTabState.PickItem> picks) {
        Map<Integer, NavTabState.PickItem> map = new HashMap<>();
        for (NavTabState.PickItem p : safeList(picks)) {
            map.put(p.getLinkId(), p);
        }
        return map;
    }

    private static NavTabState.PickItem findPick(NavTabState.NavTabStateSpec spec, int linkId) {
        for (NavTabState.PickItem p : safeList(spec.getPicks())) {
            if (p.getLinkId() == linkId) {
                return p;
            }
        }
        return null;
    }

    private static NavTabState.FolderItem findFolder(NavTabState.NavTabStateSpec spec, int id) {
        for (NavTabState.FolderItem f : safeList(spec.getFolders())) {
            if (f.getId() == id) {
                return f;
            }
        }
        return null;
    }

    private static NavTabState.CardItem findCard(NavTabState.NavTabStateSpec spec, int id) {
        for (NavTabState.CardItem c : safeList(spec.getCards())) {
            if (c.getId() == id) {
                return c;
            }
        }
        return null;
    }

    private static NavTabState.MemoNote findMemo(NavTabState.NavTabStateSpec spec, int id) {
        for (NavTabState.MemoNote n : safeList(spec.getNotes())) {
            if (n.getId() == id) {
                return n;
            }
        }
        return null;
    }

    private static <T> List<T> safeList(List<T> list) {
        return list != null ? list : List.of();
    }

    private static String normUrl(String url) {
        String s = StringUtils.defaultString(url).trim().toLowerCase(Locale.ROOT);
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        return s;
    }

    private static String toJson(Object obj) {
        try {
            return MAPPER.writeValueAsString(obj);
        } catch (Exception e) {
            return "{}";
        }
    }

    private static String toSafeScriptJson(Object obj) {
        return toJson(obj)
            .replace("<", "\\u003c")
            .replace(">", "\\u003e")
            .replace("&", "\\u0026");
    }

    private static Map<String, Object> parseJsonMap(String json) {
        if (StringUtils.isBlank(json)) {
            return Map.of();
        }
        try {
            return MAPPER.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return Map.of();
        }
    }

    private static List<String> parseStringList(String json) {
        if (StringUtils.isBlank(json)) {
            return new ArrayList<>();
        }
        try {
            List<Object> raw = MAPPER.readValue(json, new TypeReference<>() {});
            List<String> out = new ArrayList<>(raw.size());
            for (Object o : raw) {
                if (o != null && !(o instanceof Map<?, ?>) && !(o instanceof List<?>)) {
                    out.add(o.toString());
                }
            }
            return out;
        } catch (Exception e) {
            return new ArrayList<>();
        }
    }

    private static List<Integer> parseIntList(String json) {
        if (StringUtils.isBlank(json)) {
            return List.of();
        }
        try {
            List<Object> raw = MAPPER.readValue(json, new TypeReference<>() {});
            List<Integer> out = new ArrayList<>(raw.size());
            for (Object o : raw) {
                int v = parseIntObj(o, 0);
                if (v > 0) {
                    out.add(v);
                }
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    private static List<Map<String, Object>> parseMapList(String json) {
        if (StringUtils.isBlank(json)) {
            return List.of();
        }
        try {
            return MAPPER.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private static String str(Object o) {
        return o == null ? "" : o.toString();
    }

    private static String firstNonBlank(String... candidates) {
        for (String c : candidates) {
            if (StringUtils.isNotBlank(c)) {
                return c.trim();
            }
        }
        return "";
    }

    private static String truncate(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() <= max ? s : s.substring(0, max);
    }

    private static int clamp(int val, int min, int max) {
        return Math.max(min, Math.min(max, val));
    }

    private static int parseInt(String s, int fallback) {
        if (StringUtils.isBlank(s)) {
            return fallback;
        }
        try {
            return Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static int parseIntObj(Object o, int fallback) {
        if (o instanceof Number n) {
            return n.intValue();
        }
        return o == null ? fallback : parseInt(o.toString(), fallback);
    }

    private static long parseLong(Object o, long fallback) {
        if (o instanceof Number n) {
            return n.longValue();
        }
        if (o == null) {
            return fallback;
        }
        try {
            return Long.parseLong(o.toString().trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static int asBoolInt(Object o) {
        if (o instanceof Boolean b) {
            return b ? 1 : 0;
        }
        if (o instanceof Number n) {
            return n.intValue() != 0 ? 1 : 0;
        }
        if (o instanceof String s) {
            return "1".equals(s) || "true".equalsIgnoreCase(s) ? 1 : 0;
        }
        return 0;
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            return Integer.toHexString(input.hashCode());
        }
    }
}
