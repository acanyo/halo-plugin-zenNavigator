package cc.lik.zenNavigator.finders.impl;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import cc.lik.zenNavigator.entity.NavGroup;
import cc.lik.zenNavigator.entity.NavSite;
import cc.lik.zenNavigator.vo.NavGroupVo;
import java.util.List;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.ReactiveExtensionClient;

class NavFinderImplTest {

    @Test
    void getFullNavigationBatchesQueriesAndGroupsSitesCorrectly() {
        ReactiveExtensionClient client = mock(ReactiveExtensionClient.class);

        NavGroup g1 = createGroup("group-1", "常用工具", 1);
        NavGroup g2 = createGroup("group-2", "开发资源", 2);
        NavGroup g3 = createGroup("group-3", "空分类", 3);

        NavSite s1 = createSite("site-1", "GitHub", "group-2", 0);
        NavSite s2 = createSite("site-2", "Halo", "group-1", 0);
        NavSite s3 = createSite("site-3", "MDN", "group-2", 1);

        when(client.listAll(eq(NavGroup.class), any(), any()))
            .thenReturn(Flux.just(g1, g2, g3));
        when(client.listAll(eq(NavSite.class), any(), any()))
            .thenReturn(Flux.just(s1, s2, s3));

        NavFinderImpl finder = new NavFinderImpl(client);
        List<NavGroupVo> result = finder.getFullNavigation().collectList().block();

        assertEquals(3, result.size());
        assertEquals(1, result.get(0).getSites().size());
        assertEquals("Halo", result.get(0).getSites().get(0).getSpec().getName());

        assertEquals(2, result.get(1).getSites().size());
        assertEquals("GitHub", result.get(1).getSites().get(0).getSpec().getName());
        assertEquals("MDN", result.get(1).getSites().get(1).getSpec().getName());

        assertEquals(0, result.get(2).getSites().size());

        // Strictly 1 query for groups + 1 query for sites (no N+1)
        verify(client, times(1)).listAll(eq(NavGroup.class), any(), any());
        verify(client, times(1)).listAll(eq(NavSite.class), any(), any());
    }

    private static NavGroup createGroup(String id, String name, int priority) {
        NavGroup group = new NavGroup();
        Metadata meta = new Metadata();
        meta.setName(id);
        group.setMetadata(meta);
        NavGroup.NavGroupSpec spec = new NavGroup.NavGroupSpec();
        spec.setName(name);
        spec.setPriority(priority);
        group.setSpec(spec);
        return group;
    }

    private static NavSite createSite(String id, String name, String groupName, int priority) {
        NavSite site = new NavSite();
        Metadata meta = new Metadata();
        meta.setName(id);
        site.setMetadata(meta);
        NavSite.NavSiteSpec spec = new NavSite.NavSiteSpec();
        spec.setName(name);
        spec.setGroupName(groupName);
        spec.setUrl("https://example.org/" + id);
        spec.setPriority(priority);
        site.setSpec(spec);
        return site;
    }
}
