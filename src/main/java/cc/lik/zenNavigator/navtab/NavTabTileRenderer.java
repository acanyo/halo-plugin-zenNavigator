package cc.lik.zenNavigator.navtab;

import cc.lik.zenNavigator.entity.NavTabState;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.text.DecimalFormat;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.CRC32;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

/**
 * 1:1 port of NavTab's tile-link.php, tile-folder.php, Support.php, and all 15 tool card.php renderers.
 */
@Component
@RequiredArgsConstructor
public class NavTabTileRenderer {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final ZoneId ZONE = ZoneId.systemDefault();

    private static final Pattern CTRL_CHARS = Pattern.compile("[\\x00-\\x1F\\x7F]");
    private static final Pattern HEX_COLOR = Pattern.compile("^#[0-9a-fA-F]{3,6}$");
    private static final Pattern DATE_PATTERN = Pattern.compile("^(\\d{4})-(\\d{2})-(\\d{2})$");
    private static final Pattern BLOCK_TAGS = Pattern.compile(
        "<(script|style|iframe|object|embed|svg|math|template)\\b[^>]*>.*?</\\1\\s*>",
        Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern ANY_TAG = Pattern.compile("<[^>]*>");
    private static final Pattern TAG_NAME = Pattern.compile("^<(/?)\\s*([a-z0-9]+)[^>]*>$", Pattern.CASE_INSENSITIVE);
    private static final Set<String> ALLOWED_MEMO_TAGS = Set.of(
        "p", "br", "div", "b", "strong", "i", "em", "u", "s", "strike",
        "h1", "h2", "h3", "ul", "ol", "li", "blockquote", "pre", "code", "span"
    );

    private static final Map<String, String> LEGACY_BG = Map.of(
        "g1", "#2f6bff",
        "g2", "#5d4ade",
        "g3", "#cf3f68",
        "g4", "#b8862a",
        "g5", "#1e8a5c",
        "g6", "#7b3fa0"
    );

    private static final Map<String, Pattern> ANNIV_ICON_RULES = new LinkedHashMap<>();
    static {
        ANNIV_ICON_RULES.put("cake", Pattern.compile("生日|出生|周岁|成年"));
        ANNIV_ICON_RULES.put("work", Pattern.compile("工资|薪|奖金|收入|提成|发薪|入职|上班"));
        ANNIV_ICON_RULES.put("card", Pattern.compile("还|账|贷款|花呗|房租|缴费|借"));
        ANNIV_ICON_RULES.put("star", Pattern.compile("相约|约|见面|聚会|旅行|出发|假期|旅游"));
        ANNIV_ICON_RULES.put("heart", Pattern.compile("爱|恋|TA|在一起|结婚|婚|情|想念|喜欢"));
    }

    private final NavTabCalendarService calendarService;

    public record LinkView(
        int id,
        String siteName,
        String name,
        String url,
        String icon,
        String description,
        String bg,
        int sort,
        String note,
        String catName,
        String catId
    ) {
        public LinkView(
            int id, String siteName, String name, String url, String icon,
            String description, String bg, int sort, String note, String catName
        ) {
            this(id, siteName, name, url, icon, description, bg, sort, note, catName, "");
        }
    }

    public record FolderView(
        int id,
        String name,
        int sort,
        List<LinkView> items
    ) {
    }

    /* ---------------- Helper utilities (Support.php parity) ---------------- */

    public String h(String value) {
        if (value == null || value.isEmpty()) {
            return "";
        }
        StringBuilder sb = new StringBuilder(value.length() + 16);
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            switch (c) {
                case '&' -> sb.append("&amp;");
                case '<' -> sb.append("&lt;");
                case '>' -> sb.append("&gt;");
                case '"' -> sb.append("&quot;");
                case '\'' -> sb.append("&#039;");
                default -> sb.append(c);
            }
        }
        return sb.toString();
    }

    public String safeUrl(String rawUrl, boolean isImage) {
        if (rawUrl == null) {
            return "";
        }
        String url = CTRL_CHARS.matcher(rawUrl).replaceAll("").trim();
        if (url.isEmpty()) {
            return "";
        }
        String lower = url.toLowerCase(Locale.ROOT);
        if (lower.startsWith("http://") || lower.startsWith("https://")
            || lower.startsWith("//") || lower.startsWith("/")
            || lower.startsWith("#") || lower.startsWith("?")) {
            return url;
        }
        if (isImage && lower.matches("^data:image/(png|jpe?g|gif|webp|x-icon|vnd\\.microsoft\\.icon);.*")) {
            return url;
        }
        if (!lower.matches("^[a-z][a-z0-9+.-]*:.*")) {
            return "https://" + url;
        }
        return "";
    }

    public String hostOf(String url) {
        if (StringUtils.isBlank(url)) {
            return "";
        }
        try {
            URI uri = URI.create(url);
            return StringUtils.defaultString(uri.getHost());
        } catch (Exception e) {
            return "";
        }
    }

    public String iconOf(String rawIcon, String url) {
        if (StringUtils.isNotBlank(rawIcon)) {
            String trimmed = rawIcon.trim();
            if (trimmed.startsWith("text:") || trimmed.startsWith("ri-")) {
                return "";
            }
            return safeUrl(trimmed, true);
        }
        String host = hostOf(url);
        return !host.isEmpty() ? safeUrl("https://" + host + "/favicon.ico", true) : "";
    }

    public String firstChar(String text) {
        if (StringUtils.isBlank(text)) {
            return "";
        }
        String s = text.trim();
        int cp = s.codePointAt(0);
        return new String(Character.toChars(cp));
    }

    public String hueOf(String url, String name) {
        String seed = hostOf(url);
        if (seed.isEmpty()) {
            seed = StringUtils.defaultString(name);
        }
        CRC32 crc = new CRC32();
        crc.update(seed.getBytes(StandardCharsets.UTF_8));
        return String.valueOf(crc.getValue() % 360);
    }

    public String cleanMemoHtml(String rawHtml) {
        if (rawHtml == null || rawHtml.isEmpty()) {
            return "";
        }
        String html = BLOCK_TAGS.matcher(rawHtml).replaceAll("");
        Matcher m = ANY_TAG.matcher(html);
        StringBuilder out = new StringBuilder(html.length());
        int last = 0;
        while (m.find()) {
            out.append(html, last, m.start());
            String tag = m.group();
            Matcher tm = TAG_NAME.matcher(tag);
            if (tm.matches()) {
                String slash = tm.group(1);
                String name = tm.group(2).toLowerCase(Locale.ROOT);
                if (ALLOWED_MEMO_TAGS.contains(name)) {
                    out.append('<').append(slash).append(name).append('>');
                }
            }
            last = m.end();
        }
        out.append(html, last, html.length());
        String cleaned = out.toString().replaceAll("[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F]", "");
        return cleaned.length() > 200_000 ? cleaned.substring(0, 200_000) : cleaned;
    }

    /* ---------------- Link & Folder Tile Renderers ---------------- */

    public String renderLinkTile(LinkView link, boolean isAdmin, String panelUrl) {
        String icon = iconOf(link.icon(), link.url());
        String linkUrl = safeUrl(link.url(), false);
        if (linkUrl.isEmpty()) {
            linkUrl = "#";
        }
        String searchText = (StringUtils.defaultString(link.name()) + " "
            + StringUtils.defaultString(link.description()) + " "
            + linkUrl).toLowerCase(Locale.ROOT);
        String editUrl = isAdmin && StringUtils.isNotBlank(panelUrl) ? panelUrl : "";
        String note = StringUtils.defaultString(link.note());

        String textBadge = firstChar(link.name());
        if (StringUtils.isNotBlank(link.icon()) && link.icon().trim().startsWith("text:")) {
            String customText = link.icon().trim().substring(5).trim();
            if (!customText.isEmpty()) {
                textBadge = customText.length() > 5 ? customText.substring(0, 5) : customText;
            }
        }

        StringBuilder style = new StringBuilder("--hue: ").append(h(hueOf(linkUrl, link.name()))).append(";");
        if (StringUtils.isNotBlank(link.bg()) && HEX_COLOR.matcher(link.bg().trim()).matches()) {
            style.append(" background: ").append(h(link.bg().trim())).append(";");
        }

        StringBuilder sb = new StringBuilder(512);
        sb.append("<div class=\"app-cell").append(!note.trim().isEmpty() ? " has-note" : "").append("\"")
            .append(" data-id=\"").append(link.id()).append("\"")
            .append(" data-sort=\"").append(link.sort()).append("\"")
            .append(" data-cat=\"").append(h(StringUtils.defaultString(link.catId()))).append("\"")
            .append(" data-cat-name=\"").append(h(StringUtils.defaultString(link.catName()))).append("\"")
            .append(" data-url=\"").append(h(linkUrl)).append("\"")
            .append(" data-note=\"").append(h(note)).append("\"")
            .append(" data-edit=\"").append(h(editUrl)).append("\">")
            .append("<a class=\"app\" href=\"").append(h(linkUrl)).append("\"")
            .append(" target=\"_blank\" rel=\"noopener\" draggable=\"false\"")
            .append(" data-text=\"").append(h(searchText)).append("\">")
            .append("<span class=\"app-icon").append(icon.isEmpty() ? " is-fallback" : "").append("\"")
            .append(" style=\"").append(style).append("\">");
        if (!icon.isEmpty()) {
            sb.append("<img src=\"").append(h(icon)).append("\" alt=\"\" loading=\"lazy\" draggable=\"false\"")
                .append(" referrerpolicy=\"no-referrer\"")
                .append(" onload=\"this.parentNode.classList.add('is-loaded');\"")
                .append(" onerror=\"this.parentNode.classList.add('is-fallback');this.remove();\">");
        }
        sb.append("<b>").append(h(textBadge)).append("</b>")
            .append("</span>")
            .append("<span class=\"app-name\">").append(h(link.name())).append("</span>")
            .append("</a></div>");
        return sb.toString();
    }

    public String renderFolderTile(FolderView folder) {
        List<LinkView> items = folder.items() != null ? folder.items() : List.of();
        StringBuilder sb = new StringBuilder(512);
        sb.append("<div class=\"app-cell app-folder\"")
            .append(" data-folder=\"").append(folder.id()).append("\"")
            .append(" data-sort=\"").append(folder.sort()).append("\"")
            .append(" data-name=\"").append(h(folder.name())).append("\">")
            .append("<button class=\"folder\" type=\"button\">")
            .append("<span class=\"folder-inner\">");

        for (int i = 0; i < 4; i++) {
            LinkView mini = i < items.size() ? items.get(i) : null;
            sb.append("<span class=\"folder-mini").append(mini == null ? " is-empty" : "").append("\">");
            if (mini != null) {
                String miniIcon = iconOf(mini.icon(), mini.url());
                if (!miniIcon.isEmpty()) {
                    sb.append("<img src=\"").append(h(miniIcon))
                        .append("\" alt=\"\" loading=\"lazy\" draggable=\"false\" referrerpolicy=\"no-referrer\" onerror=\"this.remove();\">");
                } else {
                    sb.append("<b>").append(h(firstChar(mini.name()))).append("</b>");
                }
            }
            sb.append("</span>");
        }

        sb.append("</span>")
            .append("<span class=\"app-name\">").append(h(folder.name())).append("</span>")
            .append("</button></div>");
        return sb.toString();
    }

    /* ---------------- All 15 Widget Card Renderers ---------------- */

    public String renderCardTile(
        NavTabState.CardItem card,
        String assetBase,
        String assetVer,
        String navUrl,
        List<NavTabState.MemoNote> userNotes,
        boolean showUserNotes
    ) {
        String type = StringUtils.defaultString(card.getType()).replaceAll("[^a-zA-Z0-9_-]", "");
        Map<String, Object> data = parseJsonMap(card.getData());
        return switch (type) {
            case "note" -> renderNoteCard(card, data, assetBase, assetVer, userNotes, showUserNotes);
            case "calendar" -> renderCalendarCard(card, data);
            case "anniversary" -> renderAnniversaryCard(card, data);
            case "countdown" -> renderCountdownCard(card, data);
            case "amount" -> renderAmountCard(card, data, assetBase, assetVer);
            case "food" -> renderFoodCard(card, data, assetBase, assetVer);
            case "image" -> renderImageCard(card, data, assetBase, assetVer);
            case "devtools" -> renderDevtoolsCard(card, data, assetBase);
            case "ext" -> renderExtCard(card, assetBase, assetVer, navUrl);
            case "calc" -> renderSimpleIconCard(card, "calc", "calc", "calc-mini", "计算器",
                assetBase + "/assets/widgets/calc.png?v=" + assetVer);
            case "conv" -> renderSimpleIconCard(card, "conv", "conv", "conv-mini", "单位换算",
                assetBase + "/assets/widgets/conv.png?v=" + assetVer);
            case "sweeper" -> renderSimpleIconCard(card, "sweeper", "sweeper", "sweeper-mini", "扫雷",
                assetBase + "/assets/widgets/sweeper.png?v=" + assetVer);
            case "game2048" -> renderSimpleIconCard(card, "game2048", "game2048", "g2-mini", "2048",
                assetBase + "/assets/widgets/game2048.png?v=" + assetVer);
            case "breakout" -> renderSimpleIconCard(card, "breakout", "breakout", "bk-mini", "打砖块",
                assetBase + "/assets/widgets/breakout.png?v=" + assetVer);
            case "todo" -> renderSimpleIconCard(card, "todo", "todo", "td-mini", "提醒事项",
                assetBase + "/assets/widgets/todo.png?v=" + assetVer);
            case "pomodoro" -> renderPomodoroCard(card, data, assetBase, assetVer);
            case "qrcode" -> renderSimpleIconCard(card, "qrcode", "qrcode", "qr-mini", "二维码工坊",
                assetBase + "/assets/widgets/qrcode.svg?v=" + assetVer);
            case "password" -> renderSimpleIconCard(card, "password", "password", "pwd-mini", "密码生成器",
                assetBase + "/assets/widgets/password.svg?v=" + assetVer);
            case "palette" -> renderSimpleIconCard(card, "palette", "palette", "pal-mini", "配色与渐变",
                assetBase + "/assets/widgets/palette.svg?v=" + assetVer);
            case "worldclock" -> renderSimpleIconCard(card, "worldclock", "worldclock", "wc-mini", "世界时钟",
                assetBase + "/assets/widgets/worldclock.svg?v=" + assetVer);
            case "markdown" -> renderSimpleIconCard(card, "markdown", "markdown", "md-mini", "Markdown",
                assetBase + "/assets/widgets/markdown.svg?v=" + assetVer);
            default -> "";
        };
    }

    private String renderPomodoroCard(
        NavTabState.CardItem card, Map<String, Object> data, String assetBase, String assetVer
    ) {
        String size = "2x2".equals(str(data.get("size"))) ? "2x2" : "1x1";
        if ("1x1".equals(size)) {
            return "<div class=\"app-cell app-card app-card--pomodoro\""
                + " data-card=\"" + card.getId() + "\""
                + " data-sort=\"" + card.getSort() + "\""
                + " data-type=\"pomodoro\" data-size=\"1x1\" data-span=\"1\" data-title=\"番茄钟\">"
                + "<button class=\"app-icon pomo-mini\" type=\"button\" title=\"番茄钟\" aria-label=\"番茄钟\">"
                + "<img src=\"" + h(assetBase + "/assets/widgets/pomodoro.svg?v=" + assetVer) + "\" alt=\"\" draggable=\"false\" onload=\"this.parentNode.classList.add('is-loaded');\">"
                + "</button>"
                + "<span class=\"app-name\">番茄钟</span>"
                + "</div>";
        }
        return "<div class=\"app-cell app-card app-card--pomodoro is-2x2\""
            + " data-card=\"" + card.getId() + "\""
            + " data-sort=\"" + card.getSort() + "\""
            + " data-type=\"pomodoro\" data-size=\"2x2\" data-span=\"2\" data-title=\"番茄钟\">"
            + "<button class=\"pomo-big\" type=\"button\" aria-label=\"打开番茄钟\">"
            + "<span class=\"pomo-big-top\"><span data-pm-card-label>番茄钟</span><i class=\"pomo-big-dot\"></i></span>"
            + "<span class=\"pomo-big-time\" data-pm-card-time>25:00</span>"
            + "<span class=\"pomo-big-sub\"><span data-pm-card-count>今日 0 个</span><span>点击开启 →</span></span>"
            + "</button>"
            + "<span class=\"app-name\">番茄钟</span>"
            + "</div>";
    }

    private String renderSimpleIconCard(
        NavTabState.CardItem card, String type, String cssMod, String btnClass, String title, String iconUrl
    ) {
        return "<div class=\"app-cell app-card app-card--" + cssMod + "\""
            + " data-card=\"" + card.getId() + "\""
            + " data-sort=\"" + card.getSort() + "\""
            + " data-type=\"" + type + "\""
            + " data-size=\"1x1\" data-span=\"1\" data-single=\"1\""
            + " data-title=\"" + h(title) + "\">"
            + "<button class=\"app-icon " + btnClass + "\" type=\"button\" title=\"" + h(title) + "\" aria-label=\"" + h(title) + "\">"
            + "<img src=\"" + h(iconUrl) + "\" alt=\"\" draggable=\"false\" onload=\"this.parentNode.classList.add('is-loaded');\">"
            + "</button>"
            + "<span class=\"app-name\">" + h(title) + "</span>"
            + "</div>";
    }

    private String renderNoteCard(
        NavTabState.CardItem card,
        Map<String, Object> data,
        String assetBase,
        String assetVer,
        List<NavTabState.MemoNote> userNotes,
        boolean showUserNotes
    ) {
        String size = "2x2".equals(str(data.get("size"))) ? "2x2" : "1x1";
        StringBuilder sb = new StringBuilder(1024);
        sb.append("<div class=\"app-cell app-card app-card--note").append("2x2".equals(size) ? " is-2x2" : "").append("\"")
            .append(" data-card=\"").append(card.getId()).append("\"")
            .append(" data-sort=\"").append(card.getSort()).append("\"")
            .append(" data-type=\"note\" data-size=\"").append(size).append("\"")
            .append(" data-span=\"").append("2x2".equals(size) ? 2 : 1).append("\" data-title=\"备忘录\">");

        if ("1x1".equals(size)) {
            sb.append("<button class=\"app-icon note-mini\" type=\"button\" title=\"备忘录\" aria-label=\"备忘录\">")
                .append("<img src=\"").append(h(assetBase + "/assets/widgets/note.png?v=" + assetVer))
                .append("\" alt=\"\" draggable=\"false\" onload=\"this.parentNode.classList.add('is-loaded');\">")
                .append("</button>");
        } else {
            List<String> titles = new ArrayList<>();
            if (showUserNotes && userNotes != null) {
                userNotes.stream()
                    .sorted(Comparator.comparingInt(NavTabState.MemoNote::getSort)
                        .thenComparing(Comparator.comparingLong(NavTabState.MemoNote::getUpdated).reversed()))
                    .limit(4)
                    .forEach(n -> titles.add(StringUtils.defaultString(n.getTitle())));
            }
            while (titles.size() < 4) {
                titles.add("");
            }

            sb.append("<div class=\"note\" data-role=\"open\">")
                .append("<span class=\"note-spine\" aria-hidden=\"true\"><i></i><i></i><i></i><i></i></span>")
                .append("<div class=\"note-sheet\">")
                .append("<div class=\"note-top\">")
                .append("<span class=\"note-title\">备忘录</span>")
                .append("<button class=\"note-eye\" type=\"button\" data-role=\"eye\" title=\"隐藏标题\" aria-label=\"隐藏标题\">")
                .append("<svg class=\"note-eye-open\" viewBox=\"0 0 24 24\" width=\"15\" height=\"15\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z\"></path><circle cx=\"12\" cy=\"12\" r=\"3\"></circle></svg>")
                .append("<svg class=\"note-eye-shut\" viewBox=\"0 0 24 24\" width=\"15\" height=\"15\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94\"></path><path d=\"M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19\"></path><line x1=\"1\" y1=\"1\" x2=\"23\" y2=\"23\"></line></svg>")
                .append("</button></div>")
                .append("<div class=\"note-lines\">");
            for (String t : titles) {
                sb.append("<div class=\"note-line\"><span class=\"note-row-text\">").append(h(t)).append("</span></div>");
            }
            sb.append("</div></div></div>");
        }
        sb.append("<span class=\"app-name\">备忘录</span></div>");
        return sb.toString();
    }

    private String renderCalendarCard(NavTabState.CardItem card, Map<String, Object> data) {
        String size = "2x2".equals(str(data.get("size"))) ? "2x2" : "1x1";
        NavTabCalendarService.TodayCardInfo today = calendarService.todayCardInfo();
        StringBuilder sb = new StringBuilder(512);
        sb.append("<div class=\"app-cell app-card app-card--cal").append("2x2".equals(size) ? " is-2x2" : "").append("\"")
            .append(" data-card=\"").append(card.getId()).append("\"")
            .append(" data-sort=\"").append(card.getSort()).append("\"")
            .append(" data-type=\"calendar\" data-size=\"").append(size).append("\"")
            .append(" data-span=\"").append("2x2".equals(size) ? 2 : 1).append("\" data-title=\"日历\">")
            .append("<button class=\"cal-tile").append(today.isRed() ? " is-red" : "").append("\" type=\"button\">");

        if (today.holiday() != null) {
            sb.append("<span class=\"cal-off").append(today.holiday().off() ? "" : " is-work").append("\">")
                .append(today.holiday().off() ? "休" : "班").append("</span>");
        }
        if ("2x2".equals(size)) {
            sb.append("<span class=\"cal-head\">").append(today.year()).append("年").append(today.month()).append("月</span>")
                .append("<strong class=\"cal-num\">").append(today.day()).append("</strong>")
                .append("<span class=\"cal-meta\">第").append(today.dayOfYear()).append("天 · 第").append(today.weekOfYear()).append("周</span>")
                .append("<span class=\"cal-lunar\">").append(h(today.lunarLabel())).append(" · ").append(h(today.weekShort())).append("</span>");
            if (today.holiday() != null) {
                sb.append("<span class=\"cal-holiday").append(today.holiday().off() ? "" : " is-work").append("\">")
                    .append(h(today.holiday().name())).append(" · ").append(today.holiday().off() ? "放假" : "调休上班")
                    .append("</span>");
            }
        } else {
            sb.append("<span class=\"cal-week\">").append(h(today.weekShort())).append("</span>")
                .append("<strong class=\"cal-num\">").append(today.day()).append("</strong>");
        }
        sb.append("</button><span class=\"app-name\">日历</span></div>");
        return sb.toString();
    }

    private String renderAnniversaryCard(NavTabState.CardItem card, Map<String, Object> data) {
        String name = StringUtils.defaultIfBlank(str(data.get("title")), "纪念日");
        String kicker = str(data.get("kicker")).trim();
        String date = str(data.get("date")).trim();
        String repeat = str(data.get("repeat"));
        if (!Set.of("none", "year", "quarter", "month", "week").contains(repeat)) {
            repeat = "none";
        }
        boolean lunar = "1".equals(str(data.get("lunar"))) || Boolean.TRUE.equals(data.get("lunar"));
        String font = str(data.get("font"));
        if (!Set.of("default", "mono", "round").contains(font)) {
            font = "default";
        }
        String bg = StringUtils.defaultIfBlank(str(data.get("bg")).trim(), "#2f3336");
        bg = LEGACY_BG.getOrDefault(bg, bg);
        String color = str(data.get("color")).trim();
        if (!HEX_COLOR.matcher(color).matches()) {
            color = "#ffffff";
        }
        int shade = clamp(toInt(data.get("shade"), 0), 0, 100);
        String size = "2x2".equals(str(data.get("size"))) ? "2x2" : "1x1";

        StringBuilder style = new StringBuilder("color: ").append(color).append(";");
        if (bg.startsWith("img:")) {
            String photo = bg.substring(4).trim().replace("\\", "\\\\").replace("'", "\\'");
            style.append(" background-image: url('").append(h(photo))
                .append("'); background-size: cover; background-position: center; background-color: #1c2230;");
        } else {
            String safeBg = HEX_COLOR.matcher(bg).matches() ? bg : "#2f3336";
            style.append(" background-color: ").append(safeBg).append(";");
        }

        LocalDate today = LocalDate.now(ZONE);
        LocalDate target = resolveAnnivDate(date, repeat, lunar, today);
        long days = target != null ? ChronoUnit.DAYS.between(today, target) : 0;
        String number = (date.isEmpty() || target == null) ? "--" : String.valueOf(Math.abs(days));
        String label = !kicker.isEmpty() ? kicker : (days < 0 ? "已过去" : "距离");

        String icon = "calendar";
        String hay = name + " " + kicker;
        for (var entry : ANNIV_ICON_RULES.entrySet()) {
            if (entry.getValue().matcher(hay).find()) {
                icon = entry.getKey();
                break;
            }
        }

        String dateText = "";
        Matcher dm = DATE_PATTERN.matcher(date);
        if (dm.matches()) {
            dateText = (lunar ? "农历" : "") + Integer.parseInt(dm.group(1)) + "年"
                + Integer.parseInt(dm.group(2)) + "月" + Integer.parseInt(dm.group(3)) + "日";
        }

        StringBuilder sb = new StringBuilder(640);
        sb.append("<div class=\"app-cell app-card app-card--anniv").append("2x2".equals(size) ? " is-2x2" : "").append("\"")
            .append(" data-card=\"").append(card.getId()).append("\"")
            .append(" data-sort=\"").append(card.getSort()).append("\"")
            .append(" data-type=\"anniversary\" data-date=\"").append(h(date)).append("\"")
            .append(" data-size=\"").append(size).append("\"")
            .append(" data-span=\"").append("2x2".equals(size) ? 2 : 1).append("\"")
            .append(" data-title=\"").append(h(name)).append("\"")
            .append(" data-json=\"").append(h(toJson(data))).append("\">")
            .append("<button class=\"mcard-tile\" type=\"button\" style=\"").append(style)
            .append("\" data-font=\"").append(h(font)).append("\" data-icon=\"").append(h(icon)).append("\">");
        if (shade > 0) {
            sb.append("<span class=\"mcard-tile-shade\" style=\"opacity: ").append(shade / 100.0).append(";\" aria-hidden=\"true\"></span>");
        }
        sb.append("<span class=\"mcard-tile-kicker\">").append(h(label)).append("</span>")
            .append("<strong class=\"mcard-tile-days\" data-len=\"").append(number.length()).append("\">")
            .append(h(number)).append("<i class=\"mcard-tile-unit\">天</i></strong>");
        if ("2x2".equals(size) && !dateText.isEmpty()) {
            sb.append("<span class=\"mcard-tile-date\">").append(h(dateText)).append("</span>");
        }
        sb.append("</button><span class=\"app-name\" title=\"双击改名\">").append(h(name)).append("</span></div>");
        return sb.toString();
    }

    private LocalDate resolveAnnivDate(String date, String repeat, boolean lunar, LocalDate today) {
        Matcher dm = DATE_PATTERN.matcher(date);
        if (!dm.matches()) {
            return null;
        }
        try {
            int y = Integer.parseInt(dm.group(1));
            int mo = Integer.parseInt(dm.group(2));
            int d = Integer.parseInt(dm.group(3));
            if (lunar && "year".equals(repeat)) {
                return calendarService.lunarToNextSolar(mo, d);
            }
            return switch (repeat) {
                case "none" -> LocalDate.of(y, mo, d);
                case "year" -> {
                    LocalDate c = safeDate(today.getYear(), mo, d);
                    yield !c.isAfter(today) ? safeDate(today.getYear() + 1, mo, d) : c;
                }
                case "quarter" -> {
                    LocalDate c = safeDate(today.getYear(), mo, d);
                    for (int qi = 1; qi <= 4 && !c.isAfter(today); qi++) {
                        c = safeDate(today.getYear(), mo, d).plusMonths(qi * 3L);
                    }
                    yield c;
                }
                case "month" -> {
                    LocalDate c = safeDate(today.getYear(), today.getMonthValue(), d);
                    yield !c.isAfter(today) ? safeDate(today.plusMonths(1).getYear(), today.plusMonths(1).getMonthValue(), d) : c;
                }
                case "week" -> {
                    LocalDate base = LocalDate.of(y, mo, d);
                    int diff = (7 + base.getDayOfWeek().getValue() - today.getDayOfWeek().getValue()) % 7;
                    LocalDate c = today.plusDays(diff);
                    yield !c.isAfter(today) ? c.plusDays(7) : c;
                }
                default -> LocalDate.of(y, mo, d);
            };
        } catch (Exception e) {
            return null;
        }
    }

    private static LocalDate safeDate(int y, int m, int d) {
        int max = LocalDate.of(y, m, 1).lengthOfMonth();
        return LocalDate.of(y, m, Math.min(d, max));
    }

    private String renderCountdownCard(NavTabState.CardItem card, Map<String, Object> data) {
        long nowSec = Instant.now().getEpochSecond();
        String title = StringUtils.defaultIfBlank(str(data.get("title")).trim(), "倒数时间");
        String event = StringUtils.defaultIfBlank(str(data.get("event")).trim(), title);
        String date = str(data.get("date")).trim();
        String repeat = str(data.get("repeat"));
        if (!Set.of("none", "day", "week", "quarter", "month", "year").contains(repeat)) {
            repeat = "none";
        }
        String color = str(data.get("color")).trim();
        if (!HEX_COLOR.matcher(color).matches()) {
            color = "#3b82f6";
        }
        String glow = str(data.get("glow")).trim();
        if (!HEX_COLOR.matcher(glow).matches()) {
            glow = "#1d4ed8";
        }
        String font = str(data.get("font"));
        if (!Set.of("default", "mono", "round").contains(font)) {
            font = "default";
        }
        String size = "2x2".equals(str(data.get("size"))) ? "2x2" : "1x1";

        long created = toLong(data.get("created"), nowSec);
        if (created > 100_000_000_000L) {
            created = created / 1000L;
        }
        if (created <= 0 || created > nowSec + 86400) {
            created = nowSec;
        }

        LocalDate today = LocalDate.now(ZONE);
        LocalDate targetDate = "day".equals(repeat) ? today.plusDays(1) : resolveAnnivDate(date, repeat, false, today);
        long targetTs = targetDate != null ? targetDate.atStartOfDay(ZONE).toEpochSecond() : 0L;

        long left = targetTs > 0 ? Math.max(0L, targetTs - nowSec) : 0L;
        long days = left / 86400L;
        long hours = (left % 86400L) / 3600L;
        long mins = (left % 3600L) / 60L;
        long secs = left % 60L;

        double pct = 0.0;
        if (targetTs > 0) {
            long span = targetTs - created;
            if (span <= 0) {
                pct = targetTs <= nowSec ? 100.0 : 0.0;
            } else {
                pct = Math.max(0.0, Math.min(100.0, (nowSec - created) * 100.0 / span));
            }
        }

        StringBuilder sb = new StringBuilder(640);
        sb.append("<div class=\"app-cell app-card app-card--cd").append("2x2".equals(size) ? " is-2x2" : "").append("\"")
            .append(" data-card=\"").append(card.getId()).append("\"")
            .append(" data-sort=\"").append(card.getSort()).append("\"")
            .append(" data-type=\"countdown\" data-size=\"").append(size).append("\"")
            .append(" data-span=\"").append("2x2".equals(size) ? 2 : 1).append("\"")
            .append(" data-ts=\"").append(targetTs).append("\"")
            .append(" data-repeat=\"").append(h(repeat)).append("\"")
            .append(" data-date=\"").append(h(date)).append("\"")
            .append(" data-created=\"").append(created).append("\"")
            .append(" data-title=\"").append(h(title)).append("\"")
            .append(" data-json=\"").append(h(toJson(data))).append("\">")
            .append("<button class=\"cd-tile\" type=\"button\" style=\"--cd-ink: ").append(h(color))
            .append("; --cd-glow: ").append(h(glow)).append(";\" data-cd-font=\"").append(h(font)).append("\">")
            .append("<span class=\"cd-glow\" aria-hidden=\"true\"></span>");
        if ("2x2".equals(size)) {
            sb.append("<span class=\"cd-kicker\">距离</span>")
                .append("<span class=\"cd-event\" title=\"").append(h(event)).append("\">").append(h(event)).append("</span>");
        }
        sb.append("<strong class=\"cd-days\"><b data-cd-days data-len=\"").append(String.valueOf(days).length())
            .append("\">").append(days).append("</b>天</strong>");
        if ("2x2".equals(size)) {
            sb.append(String.format("<span class=\"cd-time\" data-cd-time>%02d<i class=\"cd-u\">时</i>%02d<i class=\"cd-u\">分</i>%02d<i class=\"cd-u\">秒</i></span>", hours, mins, secs))
                .append(String.format(Locale.ROOT, "<span class=\"cd-bar\" aria-hidden=\"true\"><i data-cd-bar style=\"width: %.1f%%;\"></i></span>", pct));
        } else {
            sb.append(String.format("<span class=\"cd-time\" data-cd-time>%02d:%02d:%02d</span>", hours, mins, secs));
        }
        sb.append("</button><span class=\"app-name\" title=\"双击改名\">").append(h(title)).append("</span></div>");
        return sb.toString();
    }

    private String renderAmountCard(NavTabState.CardItem card, Map<String, Object> data, String assetBase, String assetVer) {
        String amount = StringUtils.defaultIfBlank(str(data.get("amount")).trim(), "1234.56");
        double val = 1234.56;
        try {
            val = Double.parseDouble(amount);
        } catch (NumberFormatException ignored) {
            amount = "1234.56";
        }
        String formatted = new DecimalFormat("#,##0.00").format(val);
        String icon = assetBase + "/assets/widgets/amount.svg?v=" + assetVer;

        return "<div class=\"app-cell app-card app-card--amt\""
            + " data-card=\"" + card.getId() + "\""
            + " data-sort=\"" + card.getSort() + "\""
            + " data-type=\"amount\" data-size=\"1x1\" data-span=\"1\" data-single=\"1\""
            + " data-amount=\"" + h(amount) + "\" data-title=\"金额换算\">"
            + "<button class=\"app-icon amt-mini\" type=\"button\" title=\"金额换算 · ¥" + h(formatted) + "\" aria-label=\"金额换算\">"
            + "<img src=\"" + h(icon) + "\" alt=\"\" draggable=\"false\">"
            + "</button><span class=\"app-name\">金额换算</span></div>";
    }

    private String renderFoodCard(NavTabState.CardItem card, Map<String, Object> data, String assetBase, String assetVer) {
        String size = "2x2".equals(str(data.get("size"))) ? "2x2" : "1x1";
        Object itemsObj = data.get("items");
        List<String> items = new ArrayList<>();
        if (itemsObj instanceof List<?> list) {
            for (Object o : list) {
                if (o != null && StringUtils.isNotBlank(o.toString())) {
                    items.add(o.toString().trim());
                }
            }
        }
        String icon = assetBase + "/assets/widgets/food.png?v=" + assetVer;
        StringBuilder sb = new StringBuilder(512);
        sb.append("<div class=\"app-cell app-card app-card--food").append("2x2".equals(size) ? " is-2x2" : "").append("\"")
            .append(" data-card=\"").append(card.getId()).append("\"")
            .append(" data-sort=\"").append(card.getSort()).append("\"")
            .append(" data-type=\"food\" data-size=\"").append(size).append("\"")
            .append(" data-span=\"").append("2x2".equals(size) ? 2 : 1).append("\"")
            .append(" data-items=\"").append(h(toJson(items))).append("\" data-title=\"今天吃什么\">");
        if ("1x1".equals(size)) {
            sb.append("<button class=\"app-icon food-mini\" type=\"button\" title=\"今天吃什么\" aria-label=\"今天吃什么\">")
                .append("<img src=\"").append(h(icon)).append("\" alt=\"\" draggable=\"false\"></button>");
        } else {
            sb.append("<div class=\"food-card\"><span class=\"food-deco\" aria-hidden=\"true\"></span>")
                .append("<h2 class=\"food-ask\">今天吃什么？</h2>")
                .append("<div class=\"foodsName\" data-role=\"dish\"></div>")
                .append("<button class=\"food-start\" type=\"button\" data-role=\"roll\">开始</button>")
                .append("<div class=\"food-fly\" data-role=\"fly\" aria-hidden=\"true\"></div></div>");
        }
        sb.append("<span class=\"app-name\">今天吃什么</span></div>");
        return sb.toString();
    }

    private String renderImageCard(NavTabState.CardItem card, Map<String, Object> data, String assetBase, String assetVer) {
        String size = "2x2".equals(str(data.get("size"))) ? "2x2" : "1x1";
        String icon = assetBase + "/assets/widgets/image.png?v=" + assetVer;
        String bg = assetBase + "/assets/widgets/image-bg.png?v=" + assetVer;
        StringBuilder sb = new StringBuilder(512);
        sb.append("<div class=\"app-cell app-card app-card--image").append("2x2".equals(size) ? " is-2x2" : "").append("\"")
            .append(" data-card=\"").append(card.getId()).append("\"")
            .append(" data-sort=\"").append(card.getSort()).append("\"")
            .append(" data-type=\"image\" data-size=\"").append(size).append("\"")
            .append(" data-span=\"").append("2x2".equals(size) ? 2 : 1).append("\" data-title=\"图片压缩\">");
        if ("1x1".equals(size)) {
            sb.append("<button class=\"app-icon image-mini\" type=\"button\" title=\"图片压缩\" aria-label=\"图片压缩\">")
                .append("<img src=\"").append(h(icon)).append("\" alt=\"\" draggable=\"false\" onload=\"this.parentNode.classList.add('is-loaded');\"></button>");
        } else {
            sb.append("<div class=\"image-card\" data-role=\"open\" style=\"background-image: url('").append(h(bg)).append("')\">")
                .append("<div class=\"image-card-text\"><strong>图片压缩</strong><small>WebP · JPEG · AVIF</small></div>")
                .append("<span class=\"image-card-ico\" aria-hidden=\"true\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"></rect><circle cx=\"8.5\" cy=\"9.5\" r=\"1.6\"></circle><path d=\"M21 16l-5-5-6 6-3-3-4 4\"></path></svg></span></div>");
        }
        sb.append("<span class=\"app-name\">图片压缩</span></div>");
        return sb.toString();
    }

    private String renderDevtoolsCard(NavTabState.CardItem card, Map<String, Object> data, String assetBase) {
        String size = "2x2".equals(str(data.get("size"))) ? "2x2" : "1x1";
        String icon = assetBase + "/assets/widgets/devtools.svg";
        StringBuilder sb = new StringBuilder(512);
        sb.append("<div class=\"app-cell app-card app-card--dev").append("2x2".equals(size) ? " is-2x2" : "").append("\"")
            .append(" data-card=\"").append(card.getId()).append("\"")
            .append(" data-sort=\"").append(card.getSort()).append("\"")
            .append(" data-type=\"devtools\" data-size=\"").append(size).append("\"")
            .append(" data-span=\"").append("2x2".equals(size) ? 2 : 1).append("\" data-title=\"开发者工具箱\">");
        if ("1x1".equals(size)) {
            sb.append("<button class=\"app-icon dev-mini\" type=\"button\" title=\"开发者工具箱\" aria-label=\"开发者工具箱\">")
                .append("<img src=\"").append(h(icon)).append("\" alt=\"\" draggable=\"false\" onload=\"this.parentNode.classList.add('is-loaded');\"></button>");
        } else {
            sb.append("<div class=\"dev-card\" data-role=\"open\"><span class=\"dev-card-ico\"><img src=\"")
                .append(h(icon)).append("\" alt=\"\" draggable=\"false\"></span>")
                .append("<strong class=\"dev-card-title\">开发者工具箱</strong>")
                .append("<small class=\"dev-card-sub\">编码 · 哈希 · 数据</small>")
                .append("<span class=\"dev-card-tags\"><i>JSON</i><i>Base64</i><i>MD5</i></span></div>");
        }
        sb.append("<span class=\"app-name\">开发者工具箱</span></div>");
        return sb.toString();
    }

    private String renderExtCard(NavTabState.CardItem card, String assetBase, String assetVer, String navUrl) {
        String icon = assetBase + "/assets/widgets/ext.png?v=" + assetVer;
        return "<div class=\"app-cell app-card app-card--ext\""
            + " data-card=\"" + card.getId() + "\""
            + " data-sort=\"" + card.getSort() + "\""
            + " data-type=\"ext\" data-size=\"1x1\" data-single=\"1\" data-span=\"1\""
            + " data-ext-nav=\"" + h(navUrl) + "\" data-ext-base=\"" + h(assetBase) + "\">"
            + "<button class=\"ext-tile\" type=\"button\" title=\"扩展下载\" aria-label=\"扩展下载\">"
            + "<img class=\"ext-ico\" src=\"" + h(icon) + "\" alt=\"\" draggable=\"false\" loading=\"lazy\">"
            + "</button><span class=\"ext-name\">扩展下载</span></div>";
    }

    public Map<String, Object> parseJsonMap(String json) {
        if (StringUtils.isBlank(json)) {
            return new HashMap<>();
        }
        try {
            return MAPPER.readValue(json, new TypeReference<>() {});
        } catch (Exception e) {
            return new HashMap<>();
        }
    }

    public String toJson(Object obj) {
        try {
            return MAPPER.writeValueAsString(obj);
        } catch (Exception e) {
            return "{}";
        }
    }

    private static String str(Object obj) {
        return obj == null ? "" : String.valueOf(obj);
    }

    private static int toInt(Object obj, int def) {
        if (obj instanceof Number n) {
            return n.intValue();
        }
        try {
            return Integer.parseInt(str(obj).trim());
        } catch (Exception e) {
            return def;
        }
    }

    private static long toLong(Object obj, long def) {
        if (obj instanceof Number n) {
            return n.longValue();
        }
        try {
            return Long.parseLong(str(obj).trim());
        } catch (Exception e) {
            return def;
        }
    }

    private static int clamp(int val, int min, int max) {
        return Math.max(min, Math.min(max, val));
    }
}
