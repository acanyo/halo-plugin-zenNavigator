package cc.lik.zenNavigator.endpoint;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import cc.lik.zenNavigator.entity.NavGroup;
import cc.lik.zenNavigator.entity.NavSite;
import cc.lik.zenNavigator.navtab.NavTabCalendarService;
import cc.lik.zenNavigator.navtab.NavTabTileRenderer;
import cc.lik.zenNavigator.service.NavSiteService;
import cc.lik.zenNavigator.service.SettingConfigGetter;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.reactive.server.WebTestClient;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.ReactiveExtensionClient;

class NavSiteImportExportTest {

    private final Map<String, NavGroup> groups = new ConcurrentHashMap<>();
    private final Map<String, NavSite> sites = new ConcurrentHashMap<>();
    private WebTestClient webClient;

    @BeforeEach
    void setUp() {
        ReactiveExtensionClient client = mock(ReactiveExtensionClient.class);
        NavSiteService navSiteService = mock(NavSiteService.class);
        NavTabTileRenderer renderer = new NavTabTileRenderer(new NavTabCalendarService());

        when(client.listAll(eq(NavGroup.class), any(ListOptions.class), any()))
            .thenAnswer(inv -> Flux.fromIterable(groups.values()));
        when(client.listAll(eq(NavSite.class), any(ListOptions.class), any()))
            .thenAnswer(inv -> Flux.fromIterable(sites.values()));
        when(client.create(any(NavGroup.class))).thenAnswer(inv -> {
            NavGroup g = inv.getArgument(0);
            groups.put(g.getMetadata().getName(), g);
            return Mono.just(g);
        });
        when(client.create(any(NavSite.class))).thenAnswer(inv -> {
            NavSite s = inv.getArgument(0);
            sites.put(s.getMetadata().getName(), s);
            return Mono.just(s);
        });

        SettingConfigGetter settingConfigGetter = mock(SettingConfigGetter.class);
        when(settingConfigGetter.getBasicsConfig()).thenReturn(Mono.just(new SettingConfigGetter.BasicsConfig()));
        NavSiteEndpoint endpoint = new NavSiteEndpoint(navSiteService, client, renderer, settingConfigGetter);
        webClient = WebTestClient.bindToRouterFunction(endpoint.endpoint()).build();
    }

    @Test
    void importCreatesGroupsSkipsDuplicatesAndExportsCleanJson() {
        Map<String, Object> payload = Map.of(
            "skipDuplicates", true,
            "items", List.of(
                Map.of("name", "GitHub", "url", "https://github.com", "desc", "Code", "cat", "开发"),
                Map.of("name", "GitHub Dup", "url", "https://github.com/", "cat", "开发"),
                Map.of("name", "XSS", "url", "javascript:alert(1)", "cat", "开发"),
                Map.of("name", "Figma", "url", "figma.com", "cat", "设计")
            )
        );

        webClient.post()
            .uri("/navsites-import")
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(payload)
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.imported").isEqualTo(2)
            .jsonPath("$.skipped").isEqualTo(1)
            .jsonPath("$.invalid").isEqualTo(1)
            .jsonPath("$.createdGroups").isEqualTo(2);

        assertEquals(2, groups.size());
        assertEquals(2, sites.size());

        webClient.get()
            .uri("/navsites-export")
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.length()").isEqualTo(2);
    }
}
