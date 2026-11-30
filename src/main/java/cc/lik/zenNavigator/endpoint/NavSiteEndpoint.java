package cc.lik.zenNavigator.endpoint;

import static org.springdoc.core.fn.builders.apiresponse.Builder.responseBuilder;
import static org.springdoc.core.fn.builders.parameter.Builder.parameterBuilder;
import static org.springdoc.webflux.core.fn.SpringdocRouteBuilder.route;

import cc.lik.zenNavigator.ZenNavigatorQuery;
import cc.lik.zenNavigator.dto.LinkDetailDTO;
import cc.lik.zenNavigator.entity.NavGroup;
import cc.lik.zenNavigator.entity.NavSite;
import cc.lik.zenNavigator.entity.NavTabState;
import cc.lik.zenNavigator.entity.NavUserBookmark;
import cc.lik.zenNavigator.navtab.NavTabImageValidator;
import cc.lik.zenNavigator.navtab.NavTabTileRenderer;
import cc.lik.zenNavigator.service.NavSiteService;
import cc.lik.zenNavigator.service.SettingConfigGetter;
import cc.lik.zenNavigator.util.LinkRequest;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.swagger.v3.oas.annotations.enums.ParameterIn;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.core.io.ClassPathResource;
import org.springframework.data.domain.Sort;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.server.RouterFunction;
import org.springframework.web.reactive.function.server.ServerRequest;
import org.springframework.web.reactive.function.server.ServerResponse;
import org.springframework.web.server.ServerWebInputException;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;
import run.halo.app.core.extension.endpoint.CustomEndpoint;
import run.halo.app.extension.GroupVersion;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.ListResult;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.ReactiveExtensionClient;

@Slf4j
@Component
@RequiredArgsConstructor
public class NavSiteEndpoint implements CustomEndpoint {

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Pattern HTTP_PROTO = Pattern.compile("^https?://", Pattern.CASE_INSENSITIVE);
    private static final Pattern NON_SCHEME_PROTO = Pattern.compile("^[a-z][a-z0-9+.-]*:(?!\\d)", Pattern.CASE_INSENSITIVE);

    private final NavSiteService navSiteService;
    private final ReactiveExtensionClient extensionClient;
    private final NavTabTileRenderer tileRenderer;
    private final SettingConfigGetter settingConfigGetter;

    @Override
    public RouterFunction<ServerResponse> endpoint() {
        final var tag = "api.zenNavigator.lik.cc/v1alpha1/Nav";
        return route()
            .GET("navsites", this::listNavSites,
                builder -> {
                    builder.operationId("ListNavSites")
                        .description("List navigation sites.")
                        .tag(tag)
                        .response(responseBuilder().implementation(
                            ListResult.generateGenericClass(NavSite.class)));

                    ZenNavigatorQuery.buildParameters(builder);
                }
            )
            .GET("link-detail", this::getLinkDetail, builder -> {
                builder.operationId("GetLinkDetail")
                    .description("Fetch remote link metadata (title, description, icon) safely.")
                    .tag(tag)
                    .parameter(parameterBuilder()
                        .name("url")
                        .description("Target website URL (http/https)")
                        .in(ParameterIn.QUERY)
                        .implementation(String.class)
                        .required(true)
                    )
                    .response(responseBuilder().implementation(LinkDetailDTO.class));
            })
            .GET("navsites-export", this::exportNavSites, builder -> {
                builder.operationId("ExportNavSites")
                    .description("Export all navigation groups and sites as portable JSON.")
                    .tag(tag);
            })
            .POST("navsites-import", this::importNavSites, builder -> {
                builder.operationId("ImportNavSites")
                    .description("Batch import navigation sites (and auto-create missing groups) from JSON.")
                    .tag(tag);
            })
            .POST("navsites-batch-move", this::batchMoveNavSites, builder -> {
                builder.operationId("BatchMoveNavSites")
                    .description("Move multiple navigation sites to another group.")
                    .tag(tag);
            })
            .GET("nav-overview", this::getNavOverview, builder -> {
                builder.operationId("GetNavOverview")
                    .description("Get Console overview counts and wallpaper settings summary.")
                    .tag(tag);
            })
            .GET("admin-user-bookmarks", this::listAdminUserBookmarks, builder -> {
                builder.operationId("ListAdminUserBookmarks")
                    .description("List all user-saved personal bookmarks for Console administration.")
                    .tag(tag);
            })
            .DELETE("admin-user-bookmarks/{name}", this::deleteAdminUserBookmark, builder -> {
                builder.operationId("DeleteAdminUserBookmark")
                    .description("Delete a user-saved personal bookmark from Console.")
                    .tag(tag);
            })
            .build();
    }

    @Override
    public GroupVersion groupVersion() {
        return GroupVersion.parseAPIVersion("api.zenNavigator.lik.cc/v1alpha1");
    }

    private Mono<ServerResponse> getLinkDetail(ServerRequest request) {
        final var url = request.queryParam("url")
            .map(String::trim)
            .filter(u -> !u.isEmpty())
            .orElseThrow(() -> new ServerWebInputException("Invalid url."));
        return Mono.fromCallable(() -> LinkRequest.getLinkDetail(url))
            .subscribeOn(Schedulers.boundedElastic())
            .flatMap(dto -> ServerResponse.ok().bodyValue(dto));
    }

    private Mono<ServerResponse> listNavSites(ServerRequest serverRequest) {
        ZenNavigatorQuery query = new ZenNavigatorQuery(serverRequest.exchange());
        return navSiteService.listSite(query)
            .flatMap(sites -> ServerResponse.ok().bodyValue(sites));
    }

    private Mono<ServerResponse> getNavOverview(ServerRequest request) {
        return Mono.zip(
            extensionClient.listAll(NavGroup.class, ListOptions.builder().build(), Sort.unsorted()).count(),
            extensionClient.listAll(NavSite.class, ListOptions.builder().build(), Sort.unsorted()).count(),
            extensionClient.listAll(NavUserBookmark.class, ListOptions.builder().build(), Sort.unsorted()).collectList(),
            extensionClient.listAll(NavTabState.class, ListOptions.builder().build(), Sort.unsorted()).collectList(),
            settingConfigGetter.getBasicsConfig().defaultIfEmpty(new SettingConfigGetter.BasicsConfig())
        ).flatMap(tuple -> {
            long groupCount = tuple.getT1();
            long siteCount = tuple.getT2();
            List<NavUserBookmark> userBookmarks = tuple.getT3();
            List<NavTabState> states = tuple.getT4();
            SettingConfigGetter.BasicsConfig cfg = tuple.getT5();

            Set<String> bookmarkOwners = new HashSet<>();
            for (NavUserBookmark bm : userBookmarks) {
                if (bm.getSpec() != null && StringUtils.isNotBlank(bm.getSpec().getOwner())) {
                    bookmarkOwners.add(bm.getSpec().getOwner());
                }
            }
            long customWallpaperCount = 0;
            for (NavTabState st : states) {
                if (st.getSpec() != null && st.getSpec().getCustomWallpapers() != null) {
                    customWallpaperCount += st.getSpec().getCustomWallpapers().size();
                }
            }

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("groupCount", groupCount);
            out.put("siteCount", siteCount);
            out.put("userBookmarkCount", userBookmarks.size());
            out.put("bookmarkUserCount", bookmarkOwners.size());
            out.put("customWallpaperCount", customWallpaperCount);
            out.put("allowCustomWallpaper", cfg.getAllowCustomWallpaper() == null || Boolean.TRUE.equals(cfg.getAllowCustomWallpaper()));
            out.put("maxWallpaperSizeMb", NavTabImageValidator.resolveMaxSizeMb(cfg.getMaxWallpaperSizeMb()));
            return ServerResponse.ok().contentType(MediaType.APPLICATION_JSON).bodyValue(out);
        });
    }

    private Mono<ServerResponse> listAdminUserBookmarks(ServerRequest request) {
        String ownerFilter = request.queryParam("owner").map(String::trim).orElse("");
        String kw = request.queryParam("keyword").map(String::trim).orElse("").toLowerCase(Locale.ROOT);
        return extensionClient.listAll(NavUserBookmark.class, ListOptions.builder().build(), Sort.unsorted())
            .collectList()
            .flatMap(list -> {
                List<Map<String, Object>> items = new ArrayList<>();
                Set<String> owners = new HashSet<>();
                list.sort(Comparator.comparing(
                    (NavUserBookmark b) -> b.getSpec() != null && b.getSpec().getUpdatedAt() != null
                        ? b.getSpec().getUpdatedAt() : java.time.Instant.EPOCH
                ).reversed());

                for (NavUserBookmark b : list) {
                    if (b.getSpec() == null || b.getMetadata() == null) {
                        continue;
                    }
                    String owner = StringUtils.defaultString(b.getSpec().getOwner());
                    if (!owner.isEmpty()) {
                        owners.add(owner);
                    }
                    if (!ownerFilter.isEmpty() && !ownerFilter.equals(owner)) {
                        continue;
                    }
                    String name = StringUtils.defaultString(b.getSpec().getName());
                    String url = StringUtils.defaultString(b.getSpec().getUrl());
                    String desc = StringUtils.defaultString(b.getSpec().getDescription());
                    if (!kw.isEmpty()
                        && !name.toLowerCase(Locale.ROOT).contains(kw)
                        && !url.toLowerCase(Locale.ROOT).contains(kw)
                        && !desc.toLowerCase(Locale.ROOT).contains(kw)
                        && !owner.toLowerCase(Locale.ROOT).contains(kw)) {
                        continue;
                    }
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("resourceName", b.getMetadata().getName());
                    row.put("owner", owner);
                    row.put("linkId", b.getSpec().getLinkId());
                    row.put("name", name);
                    row.put("url", url);
                    row.put("icon", tileRenderer.iconOf(b.getSpec().getIcon(), url));
                    row.put("description", desc);
                    row.put("note", StringUtils.defaultString(b.getSpec().getNote()));
                    row.put("updatedAt", b.getSpec().getUpdatedAt() != null ? b.getSpec().getUpdatedAt().toString() : "");
                    items.add(row);
                }
                List<String> sortedOwners = new ArrayList<>(owners);
                sortedOwners.sort(String::compareTo);
                return ServerResponse.ok()
                    .contentType(MediaType.APPLICATION_JSON)
                    .bodyValue(Map.of("items", items, "owners", sortedOwners, "total", items.size()));
            });
    }

    private Mono<ServerResponse> deleteAdminUserBookmark(ServerRequest request) {
        String resourceName = request.pathVariable("name");
        return extensionClient.fetch(NavUserBookmark.class, resourceName)
            .flatMap(bm -> extensionClient.delete(bm)
                .then(ServerResponse.ok().contentType(MediaType.APPLICATION_JSON)
                    .bodyValue(Map.of("deleted", true, "name", resourceName))))
            .switchIfEmpty(ServerResponse.notFound().build());
    }

    @SuppressWarnings("unchecked")
    private Mono<ServerResponse> batchMoveNavSites(ServerRequest request) {
        return request.bodyToMono(new ParameterizedTypeReference<Map<String, Object>>() {})
            .defaultIfEmpty(Map.of())
            .flatMap(body -> {
                String targetGroup = str(body.get("targetGroupName"));
                List<String> names = new ArrayList<>();
                if (body.get("siteNames") instanceof List<?> list) {
                    for (Object o : list) {
                        if (o != null && StringUtils.isNotBlank(o.toString())) {
                            names.add(o.toString().trim());
                        }
                    }
                }
                if (targetGroup.isEmpty() || names.isEmpty()) {
                    return ServerResponse.badRequest()
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(Map.of("message", "请选择要移动的站点和目标分组"));
                }
                return extensionClient.fetch(NavGroup.class, targetGroup)
                    .switchIfEmpty(Mono.error(new ServerWebInputException("目标分组不存在")))
                    .thenMany(Flux.fromIterable(names)
                        .concatMap(name -> extensionClient.fetch(NavSite.class, name)
                            .flatMap(site -> {
                                if (site.getSpec() != null) {
                                    site.getSpec().setGroupName(targetGroup);
                                    return extensionClient.update(site);
                                }
                                return Mono.empty();
                            })))
                    .count()
                    .flatMap(moved -> ServerResponse.ok()
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(Map.of("moved", moved, "targetGroupName", targetGroup)));
            });
    }

    private Mono<ServerResponse> exportNavSites(ServerRequest request) {
        return Mono.zip(
            extensionClient.listAll(NavGroup.class, ListOptions.builder().build(), Sort.unsorted()).collectList(),
            extensionClient.listAll(NavSite.class, ListOptions.builder().build(), Sort.unsorted()).collectList()
        ).flatMap(tuple -> {
            List<NavGroup> groups = new ArrayList<>(tuple.getT1());
            groups.sort(Comparator.comparingInt(g -> g.getSpec() != null && g.getSpec().getPriority() != null
                ? g.getSpec().getPriority() : 0));
            Map<String, String> groupNames = new HashMap<>();
            Map<String, Integer> groupOrder = new HashMap<>();
            int idx = 0;
            for (NavGroup g : groups) {
                if (g.getMetadata() != null && g.getSpec() != null) {
                    groupNames.put(g.getMetadata().getName(), StringUtils.defaultString(g.getSpec().getName()));
                    groupOrder.put(g.getMetadata().getName(), idx++);
                }
            }

            List<NavSite> sites = new ArrayList<>(tuple.getT2());
            sites.sort(Comparator
                .comparingInt((NavSite s) -> groupOrder.getOrDefault(
                    s.getSpec() != null ? s.getSpec().getGroupName() : "", Integer.MAX_VALUE))
                .thenComparingInt(s -> s.getSpec() != null && s.getSpec().getPriority() != null
                    ? s.getSpec().getPriority() : 0));

            List<Map<String, Object>> out = new ArrayList<>(sites.size());
            for (NavSite s : sites) {
                if (s.getSpec() == null) {
                    continue;
                }
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("name", StringUtils.defaultString(s.getSpec().getName()));
                row.put("url", StringUtils.defaultString(s.getSpec().getUrl()));
                row.put("desc", StringUtils.defaultString(s.getSpec().getDescription()));
                row.put("icon", StringUtils.defaultString(s.getSpec().getIcon()));
                row.put("cat", groupNames.getOrDefault(s.getSpec().getGroupName(), "未分类"));
                out.add(row);
            }
            return ServerResponse.ok()
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(out);
        });
    }

    @SuppressWarnings("unchecked")
    private Mono<ServerResponse> importNavSites(ServerRequest request) {
        return request.bodyToMono(new ParameterizedTypeReference<Map<String, Object>>() {})
            .defaultIfEmpty(Map.of())
            .flatMap(body -> {
                boolean useBuiltin = Boolean.TRUE.equals(body.get("builtin"));
                boolean skipDuplicates = body.get("skipDuplicates") == null
                    || Boolean.TRUE.equals(body.get("skipDuplicates"));
                String defaultGroupName = StringUtils.defaultString(
                    body.get("defaultGroupName") != null ? body.get("defaultGroupName").toString() : "").trim();

                List<Map<String, Object>> rawItems;
                if (useBuiltin) {
                    rawItems = loadBuiltinSites();
                } else if (body.get("items") instanceof List<?> list) {
                    rawItems = new ArrayList<>(list.size());
                    for (Object o : list) {
                        if (o instanceof Map<?, ?> m) {
                            rawItems.add((Map<String, Object>) m);
                        }
                    }
                } else {
                    return ServerResponse.badRequest()
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(Map.of("message", "请提供 items 数组或启用 builtin 导入"));
                }

                if (rawItems.isEmpty()) {
                    return ServerResponse.badRequest()
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(Map.of("message", "导入列表为空"));
                }
                if (rawItems.size() > 1000) {
                    return ServerResponse.badRequest()
                        .contentType(MediaType.APPLICATION_JSON)
                        .bodyValue(Map.of("message", "单次最多导入 1000 条站点"));
                }

                return Mono.zip(
                    extensionClient.listAll(NavGroup.class, ListOptions.builder().build(), Sort.unsorted()).collectList(),
                    extensionClient.listAll(NavSite.class, ListOptions.builder().build(), Sort.unsorted()).collectList()
                ).flatMap(tuple -> {
                    List<NavGroup> existingGroups = tuple.getT1();
                    List<NavSite> existingSites = tuple.getT2();

                    Map<String, String> byGroupDisplay = new HashMap<>();
                    Map<String, String> byGroupMeta = new HashMap<>();
                    int maxGroupPriority = 0;
                    for (NavGroup g : existingGroups) {
                        if (g.getMetadata() == null || g.getSpec() == null) {
                            continue;
                        }
                        String metaName = g.getMetadata().getName();
                        String disp = StringUtils.defaultString(g.getSpec().getName()).trim();
                        byGroupMeta.put(metaName, metaName);
                        if (!disp.isEmpty()) {
                            byGroupDisplay.put(disp.toLowerCase(Locale.ROOT), metaName);
                        }
                        if (g.getSpec().getPriority() != null) {
                            maxGroupPriority = Math.max(maxGroupPriority, g.getSpec().getPriority());
                        }
                    }

                    Set<String> seenUrls = new HashSet<>();
                    Map<String, Integer> groupSitePriority = new HashMap<>();
                    for (NavSite s : existingSites) {
                        if (s.getSpec() == null) {
                            continue;
                        }
                        seenUrls.add(normUrl(s.getSpec().getUrl()));
                        String gn = StringUtils.defaultString(s.getSpec().getGroupName());
                        int p = s.getSpec().getPriority() != null ? s.getSpec().getPriority() : 0;
                        groupSitePriority.merge(gn, p, Math::max);
                    }

                    List<NavGroup> groupsToCreate = new ArrayList<>();
                    List<NavSite> sitesToCreate = new ArrayList<>();
                    int skipped = 0;
                    int invalid = 0;

                    for (Map<String, Object> row : rawItems) {
                        String name = str(row.get("name"));
                        if (name.isEmpty()) {
                            name = str(row.get("title"));
                        }
                        String rawUrl = str(row.get("url"));
                        String desc = str(row.get("desc"));
                        if (desc.isEmpty()) {
                            desc = str(row.get("description"));
                        }
                        String icon = tileRenderer.safeUrl(str(row.get("icon")), true);
                        String cat = firstNonBlank(
                            str(row.get("cat")),
                            str(row.get("category")),
                            str(row.get("group")),
                            str(row.get("groupName"))
                        );

                        String url = sanitizeHttpUrl(rawUrl);
                        if (name.isEmpty() || url.isEmpty()) {
                            invalid++;
                            continue;
                        }

                        String norm = normUrl(url);
                        if (skipDuplicates && seenUrls.contains(norm)) {
                            skipped++;
                            continue;
                        }
                        seenUrls.add(norm);

                        // Resolve or schedule creation of target group
                        String targetGroupMeta;
                        if (!cat.isEmpty()) {
                            if (byGroupMeta.containsKey(cat)) {
                                targetGroupMeta = cat;
                            } else {
                                String key = cat.toLowerCase(Locale.ROOT);
                                targetGroupMeta = byGroupDisplay.get(key);
                                if (targetGroupMeta == null) {
                                    targetGroupMeta = "nav-group-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
                                    maxGroupPriority++;
                                    NavGroup ng = new NavGroup();
                                    Metadata gm = new Metadata();
                                    gm.setName(targetGroupMeta);
                                    ng.setMetadata(gm);
                                    NavGroup.NavGroupSpec gs = new NavGroup.NavGroupSpec();
                                    gs.setName(truncate(cat, 60));
                                    gs.setPriority(maxGroupPriority);
                                    gs.setInTopMenu(false);
                                    ng.setSpec(gs);
                                    groupsToCreate.add(ng);
                                    byGroupDisplay.put(key, targetGroupMeta);
                                    byGroupMeta.put(targetGroupMeta, targetGroupMeta);
                                }
                            }
                        } else if (!defaultGroupName.isEmpty() && byGroupMeta.containsKey(defaultGroupName)) {
                            targetGroupMeta = defaultGroupName;
                        } else {
                            String fallbackKey = "未分类";
                            targetGroupMeta = byGroupDisplay.get(fallbackKey);
                            if (targetGroupMeta == null) {
                                targetGroupMeta = "nav-group-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
                                maxGroupPriority++;
                                NavGroup ng = new NavGroup();
                                Metadata gm = new Metadata();
                                gm.setName(targetGroupMeta);
                                ng.setMetadata(gm);
                                NavGroup.NavGroupSpec gs = new NavGroup.NavGroupSpec();
                                gs.setName(fallbackKey);
                                gs.setPriority(maxGroupPriority);
                                gs.setInTopMenu(false);
                                ng.setSpec(gs);
                                groupsToCreate.add(ng);
                                byGroupDisplay.put(fallbackKey, targetGroupMeta);
                                byGroupMeta.put(targetGroupMeta, targetGroupMeta);
                            }
                        }

                        int nextPriority = groupSitePriority.merge(targetGroupMeta, 1, Integer::sum);
                        NavSite ns = new NavSite();
                        Metadata sm = new Metadata();
                        sm.setName("navsite-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
                        ns.setMetadata(sm);
                        NavSite.NavSiteSpec ss = new NavSite.NavSiteSpec();
                        ss.setName(truncate(name, 120));
                        ss.setUrl(url);
                        ss.setDescription(truncate(desc, 300));
                        ss.setIcon(icon);
                        ss.setGroupName(targetGroupMeta);
                        ss.setPriority(nextPriority);
                        ns.setSpec(ss);
                        sitesToCreate.add(ns);
                    }

                    final int finalSkipped = skipped;
                    final int finalInvalid = invalid;
                    final int createdGroupCount = groupsToCreate.size();
                    final int importedCount = sitesToCreate.size();

                    return Flux.fromIterable(groupsToCreate)
                        .concatMap(extensionClient::create)
                        .thenMany(Flux.fromIterable(sitesToCreate).concatMap(extensionClient::create))
                        .then(ServerResponse.ok()
                            .contentType(MediaType.APPLICATION_JSON)
                            .bodyValue(Map.of(
                                "imported", importedCount,
                                "skipped", finalSkipped,
                                "invalid", finalInvalid,
                                "createdGroups", createdGroupCount
                            )));
                });
            });
    }

    private List<Map<String, Object>> loadBuiltinSites() {
        try (InputStream is = new ClassPathResource("navtab/sites.json", NavSiteEndpoint.class.getClassLoader()).getInputStream()) {
            return MAPPER.readValue(is, new TypeReference<>() {});
        } catch (Exception e) {
            log.warn("Failed to load builtin navtab/sites.json for import", e);
            return List.of();
        }
    }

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

    private static String normUrl(String url) {
        String s = StringUtils.defaultString(url).trim().toLowerCase(Locale.ROOT);
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        return s;
    }

    private static String str(Object o) {
        return o == null ? "" : o.toString().trim();
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (StringUtils.isNotBlank(v)) {
                return v.trim();
            }
        }
        return "";
    }

    private static String truncate(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max);
    }
}
