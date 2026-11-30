package cc.lik.zenNavigator.service.impl;

import static org.springframework.data.domain.Sort.Order.asc;
import static org.springframework.data.domain.Sort.Order.desc;
import static run.halo.app.extension.router.selector.SelectorUtil.labelAndFieldSelectorToListOptions;

import cc.lik.zenNavigator.ZenNavigatorQuery;
import cc.lik.zenNavigator.entity.NavGroup;
import cc.lik.zenNavigator.service.NavGroupService;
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
class NavGroupServiceImpl implements NavGroupService {

    private static final Sort DEFAULT_SORT = Sort.by(
        asc("spec.priority"),
        desc("metadata.creationTimestamp"),
        asc("metadata.name")
    );

    private final ReactiveExtensionClient client;

    public NavGroupServiceImpl(ReactiveExtensionClient client) {
        this.client = client;
    }

    @Override
    public Mono<ListResult<NavGroup>> listNavGroup(ZenNavigatorQuery query) {
        Sort sort = query.getSort().isSorted() ? query.getSort() : DEFAULT_SORT;
        return this.client.listBy(
            NavGroup.class,
            toListOptions(query),
            PageRequestImpl.of(query.getPage(), query.getSize(), sort)
        );
    }

    ListOptions toListOptions(ZenNavigatorQuery query) {
        var builder = ListOptions.builder(labelAndFieldSelectorToListOptions(
            query.getLabelSelector(), query.getFieldSelector()
        ));
        if (StringUtils.isNotBlank(query.getKeyword())) {
            builder.andQuery(QueryFactory.contains("spec.name", query.getKeyword().trim()));
        }
        return builder.build();
    }
}
