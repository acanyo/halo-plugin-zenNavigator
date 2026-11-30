package cc.lik.zenNavigator.service.impl;

import static org.springframework.data.domain.Sort.Order.asc;
import static run.halo.app.extension.router.selector.SelectorUtil.labelAndFieldSelectorToListOptions;

import cc.lik.zenNavigator.ZenNavigatorQuery;
import cc.lik.zenNavigator.entity.NavSite;
import cc.lik.zenNavigator.service.NavSiteService;
import org.apache.commons.lang3.StringUtils;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.ListResult;
import run.halo.app.extension.PageRequestImpl;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.app.extension.index.query.QueryFactory;

@Component
class NavSiteServiceImpl implements NavSiteService {

    private static final Sort DEFAULT_SORT = Sort.by(
        asc("spec.priority"),
        asc("metadata.creationTimestamp"),
        asc("metadata.name")
    );

    private final ReactiveExtensionClient client;

    public NavSiteServiceImpl(ReactiveExtensionClient client) {
        this.client = client;
    }

    @Override
    public Mono<ListResult<NavSite>> listSite(ZenNavigatorQuery query) {
        Sort sort = query.getSort().isSorted() ? query.getSort() : DEFAULT_SORT;
        return this.client.listBy(
            NavSite.class,
            toListOptions(query),
            PageRequestImpl.of(query.getPage(), query.getSize(), sort)
        );
    }

    ListOptions toListOptions(ZenNavigatorQuery query) {
        var builder = ListOptions.builder(labelAndFieldSelectorToListOptions(
            query.getLabelSelector(), query.getFieldSelector()
        ));

        if (StringUtils.isNotBlank(query.getKeyword())) {
            String kw = query.getKeyword().trim();
            builder.andQuery(QueryFactory.or(
                QueryFactory.contains("spec.name", kw),
                QueryFactory.contains("spec.description", kw),
                QueryFactory.contains("spec.url", kw)
            ));
        }
        if (StringUtils.isNotBlank(query.getGroup())) {
            builder.andQuery(QueryFactory.equal("spec.groupName", query.getGroup().trim()));
        }
        return builder.build();
    }
}
