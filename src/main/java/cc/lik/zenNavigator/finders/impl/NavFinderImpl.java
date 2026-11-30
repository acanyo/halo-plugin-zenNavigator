package cc.lik.zenNavigator.finders.impl;

import static org.springframework.data.domain.Sort.Order.asc;
import static org.springframework.data.domain.Sort.Order.desc;
import static run.halo.app.extension.index.query.QueryFactory.equal;

import cc.lik.zenNavigator.entity.NavGroup;
import cc.lik.zenNavigator.entity.NavSite;
import cc.lik.zenNavigator.finders.NavFinder;
import cc.lik.zenNavigator.vo.NavGroupVo;
import cc.lik.zenNavigator.vo.NavSiteVo;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.ListResult;
import run.halo.app.extension.PageRequestImpl;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.app.extension.index.query.QueryFactory;

@Component
@RequiredArgsConstructor
public class NavFinderImpl implements NavFinder {

    private final ReactiveExtensionClient client;

    @Override
    public Flux<NavGroupVo> listAllGroups() {
        return this.client.listAll(NavGroup.class, ListOptions.builder().build(), defaultGroupSort())
            .map(group -> NavGroupVo.from(group).build());
    }

    @Override
    public Mono<ListResult<NavGroupVo>> listGroups(Integer page, Integer size) {
        return this.client.listBy(NavGroup.class, ListOptions.builder().build(),
                PageRequestImpl.of(page, size, defaultGroupSort()))
            .map(listResult -> new ListResult<>(
                listResult.getPage(),
                listResult.getSize(),
                listResult.getTotal(),
                listResult.getItems().stream()
                    .map(group -> NavGroupVo.from(group).build())
                    .toList()
            ));
    }

    @Override
    public Mono<NavGroupVo> findGroupByName(String groupName) {
        var options = ListOptions.builder()
            .andQuery(equal("spec.name", groupName))
            .build();
        return this.client.listAll(NavGroup.class, options, defaultGroupSort())
            .next()
            .map(group -> NavGroupVo.from(group).build());
    }

    @Override
    public Flux<NavSiteVo> listAllSites() {
        return this.client.listAll(NavSite.class, ListOptions.builder().build(), defaultSiteSort())
            .map(NavSiteVo::from);
    }

    @Override
    public Mono<ListResult<NavSiteVo>> listSites(Integer page, Integer size) {
        return this.client.listBy(NavSite.class, ListOptions.builder().build(),
                PageRequestImpl.of(page, size, defaultSiteSort()))
            .map(listResult -> new ListResult<>(
                listResult.getPage(),
                listResult.getSize(),
                listResult.getTotal(),
                listResult.getItems().stream()
                    .map(NavSiteVo::from)
                    .toList()
            ));
    }

    @Override
    public Flux<NavSiteVo> listSitesByGroup(String groupName) {
        var builder = ListOptions.builder();
        if (StringUtils.isNotEmpty(groupName)) {
            builder.andQuery(QueryFactory.equal("spec.groupName", groupName));
        }
        return this.client.listAll(NavSite.class, builder.build(), defaultSiteSort())
            .map(NavSiteVo::from);
    }

    @Override
    public Mono<NavSiteVo> findSiteByName(String siteName) {
        var options = ListOptions.builder()
            .andQuery(equal("spec.name", siteName))
            .build();
        return this.client.listAll(NavSite.class, options, defaultSiteSort())
            .next()
            .map(NavSiteVo::from);
    }

    /**
     * Fetch all groups and sites in two parallel queries (avoiding N+1 DB lookups),
     * then assemble each group's site list in O(G + S).
     */
    @Override
    public Flux<NavGroupVo> getFullNavigation() {
        Mono<List<NavGroup>> groupsMono = this.client
            .listAll(NavGroup.class, ListOptions.builder().build(), defaultGroupSort())
            .collectList();
        Mono<List<NavSiteVo>> sitesMono = this.listAllSites().collectList();

        return Mono.zip(groupsMono, sitesMono)
            .flatMapMany(tuple -> {
                List<NavGroup> groups = tuple.getT1();
                List<NavSiteVo> sites = tuple.getT2();

                Map<String, List<NavSiteVo>> sitesByGroup = new LinkedHashMap<>();
                for (NavSiteVo site : sites) {
                    String groupName = site.getSpec() != null ? site.getSpec().getGroupName() : null;
                    if (StringUtils.isNotBlank(groupName)) {
                        sitesByGroup.computeIfAbsent(groupName, k -> new ArrayList<>()).add(site);
                    }
                }

                List<NavGroupVo> result = new ArrayList<>(groups.size());
                for (NavGroup group : groups) {
                    String groupKey = group.getMetadata().getName();
                    List<NavSiteVo> matchedSites = sitesByGroup.getOrDefault(groupKey, List.of());
                    result.add(NavGroupVo.from(group).sites(matchedSites).build());
                }
                return Flux.fromIterable(result);
            });
    }

    /**
     * 分类默认排序：按优先级升序，其次创建时间降序
     */
    static Sort defaultGroupSort() {
        return Sort.by(
            asc("spec.priority"),
            desc("metadata.creationTimestamp"),
            asc("metadata.name")
        );
    }

    /**
     * 站点默认排序：按优先级升序（支持后台拖拽排序），其次创建时间升序
     */
    static Sort defaultSiteSort() {
        return Sort.by(
            asc("spec.priority"),
            asc("metadata.creationTimestamp"),
            asc("metadata.name")
        );
    }
}
