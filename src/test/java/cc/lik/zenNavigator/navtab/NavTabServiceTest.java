package cc.lik.zenNavigator.navtab;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import cc.lik.zenNavigator.entity.NavGroup;
import cc.lik.zenNavigator.entity.NavTabState;
import cc.lik.zenNavigator.entity.NavUserBookmark;
import cc.lik.zenNavigator.finders.NavFinder;
import cc.lik.zenNavigator.service.SettingConfigGetter;
import cc.lik.zenNavigator.vo.NavGroupVo;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.pf4j.PluginDescriptor;
import org.pf4j.PluginWrapper;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DefaultDataBufferFactory;
import org.springframework.http.MediaType;
import org.springframework.http.codec.multipart.FilePart;
import org.springframework.http.codec.multipart.FormFieldPart;
import org.springframework.http.codec.multipart.Part;
import org.springframework.mock.web.reactive.function.server.MockServerRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.security.core.context.SecurityContextImpl;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.reactive.function.server.EntityResponse;
import org.springframework.web.reactive.function.server.ServerResponse;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import run.halo.app.core.extension.User;
import run.halo.app.core.extension.attachment.Attachment;
import run.halo.app.core.extension.attachment.Policy;
import run.halo.app.core.extension.service.AttachmentService;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.ReactiveExtensionClient;

class NavTabServiceTest {

    private ReactiveExtensionClient extensionClient;
    private AttachmentService attachmentService;
    private NavFinder navFinder;
    private SettingConfigGetter settingConfigGetter;
    private NavTabService service;

    private final Map<String, NavTabState> stateStore = new ConcurrentHashMap<>();
    private final Map<String, NavUserBookmark> bookmarkStore = new ConcurrentHashMap<>();

    @BeforeEach
    void setUp() {
        extensionClient = mock(ReactiveExtensionClient.class);
        attachmentService = mock(AttachmentService.class);
        navFinder = mock(NavFinder.class);
        settingConfigGetter = mock(SettingConfigGetter.class);
        PluginWrapper pluginWrapper = mock(PluginWrapper.class);
        PluginDescriptor descriptor = mock(PluginDescriptor.class);
        when(pluginWrapper.getDescriptor()).thenReturn(descriptor);
        when(descriptor.getVersion()).thenReturn("2.1.0");

        when(navFinder.getFullNavigation()).thenReturn(Flux.empty());

        SettingConfigGetter.BasicsConfig cfg = new SettingConfigGetter.BasicsConfig();
        cfg.setAllowCustomWallpaper(true);
        cfg.setMaxWallpaperSizeMb(2);
        when(settingConfigGetter.getBasicsConfig()).thenReturn(Mono.just(cfg));

        when(extensionClient.fetch(eq(User.class), anyString())).thenReturn(Mono.empty());
        when(extensionClient.fetch(eq(Policy.class), eq("default-policy"))).thenAnswer(inv -> {
            Policy p = new Policy();
            Metadata m = new Metadata();
            m.setName("default-policy");
            p.setMetadata(m);
            return Mono.just(p);
        });

        when(extensionClient.fetch(eq(NavTabState.class), anyString())).thenAnswer(inv -> {
            NavTabState s = stateStore.get(inv.getArgument(1, String.class));
            return s != null ? Mono.just(s) : Mono.empty();
        });
        when(extensionClient.create(any(NavTabState.class))).thenAnswer(inv -> {
            NavTabState s = inv.getArgument(0);
            stateStore.put(s.getMetadata().getName(), s);
            return Mono.just(s);
        });
        when(extensionClient.update(any(NavTabState.class))).thenAnswer(inv -> {
            NavTabState s = inv.getArgument(0);
            stateStore.put(s.getMetadata().getName(), s);
            return Mono.just(s);
        });

        when(extensionClient.create(any(NavUserBookmark.class))).thenAnswer(inv -> {
            NavUserBookmark bm = inv.getArgument(0);
            bookmarkStore.put(bm.getMetadata().getName(), bm);
            return Mono.just(bm);
        });
        when(extensionClient.update(any(NavUserBookmark.class))).thenAnswer(inv -> {
            NavUserBookmark bm = inv.getArgument(0);
            bookmarkStore.put(bm.getMetadata().getName(), bm);
            return Mono.just(bm);
        });
        when(extensionClient.delete(any(NavUserBookmark.class))).thenAnswer(inv -> {
            NavUserBookmark bm = inv.getArgument(0);
            bookmarkStore.remove(bm.getMetadata().getName());
            return Mono.just(bm);
        });
        when(extensionClient.fetch(eq(NavUserBookmark.class), anyString())).thenAnswer(inv -> {
            NavUserBookmark bm = bookmarkStore.get(inv.getArgument(1, String.class));
            return bm != null ? Mono.just(bm) : Mono.empty();
        });
        when(extensionClient.listAll(eq(NavUserBookmark.class), any(ListOptions.class), any()))
            .thenAnswer(inv -> Flux.fromIterable(bookmarkStore.values()));

        NavTabCalendarService calService = new NavTabCalendarService();
        NavTabTileRenderer renderer = new NavTabTileRenderer(calService);
        service = new NavTabService(
            extensionClient, attachmentService, navFinder,
            settingConfigGetter, calService, renderer, pluginWrapper
        );
    }

    private static SecurityContextImpl authContext(String username) {
        var auth = new UsernamePasswordAuthenticationToken(
            username, "N/A", List.of(new SimpleGrantedAuthority("ROLE_authenticated"))
        );
        return new SecurityContextImpl(auth);
    }

    private String tokenFor(String username) {
        MockServerRequest req = MockServerRequest.builder().uri(URI.create("http://localhost:8090/nav")).build();
        Map<String, Object> model = service.buildPageModel(req)
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext(username))))
            .block();
        assertNotNull(model);
        return (String) model.get("sortToken");
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> extractBody(ServerResponse resp) {
        assertTrue(resp instanceof EntityResponse<?>);
        return (Map<String, Object>) ((EntityResponse<?>) resp).entity();
    }

    private static FormFieldPart fieldPart(String name, String value) {
        FormFieldPart p = mock(FormFieldPart.class);
        when(p.name()).thenReturn(name);
        when(p.value()).thenReturn(value);
        return p;
    }

    private static FilePart filePart(String filename, byte[] bytes) {
        FilePart p = mock(FilePart.class);
        when(p.name()).thenReturn("file");
        when(p.filename()).thenReturn(filename);
        DataBuffer buf = DefaultDataBufferFactory.sharedInstance.wrap(bytes);
        when(p.content()).thenReturn(Flux.just(buf));
        return p;
    }

    @Test
    @SuppressWarnings("unchecked")
    void perUserBookmarksArePersistedAndIsolatedByOwner() {
        String aliceToken = tokenFor("alice");

        // Alice saves a personal bookmark
        MultiValueMap<String, String> addForm = new LinkedMultiValueMap<>();
        addForm.add("action", "add-new");
        addForm.add("token", aliceToken);
        addForm.add("name", "Alice Docs");
        addForm.add("url", "https://docs.halo.run");
        addForm.add("desc", "Halo Docs");
        addForm.add("text_icon", "HD");

        ServerResponse addResp = service.handlePostAction(MockServerRequest.builder().body(Mono.just(addForm)))
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        Map<String, Object> addBody = extractBody(addResp);
        assertEquals(1, addBody.get("code"));
        assertEquals(1, bookmarkStore.size());

        NavUserBookmark saved = bookmarkStore.values().iterator().next();
        assertEquals("alice", saved.getSpec().getOwner());
        assertEquals("Alice Docs", saved.getSpec().getName());
        assertEquals("text:HD", saved.getSpec().getIcon());
        int linkId = saved.getSpec().getLinkId();
        String resourceName = saved.getMetadata().getName();

        // Bob cannot update or delete Alice's bookmark
        ServerResponse bobDelResp = service.handleDeleteBookmarkRest(
            MockServerRequest.builder().pathVariable("name", resourceName).build())
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("bob"))))
            .block();
        assertEquals(0, extractBody(bobDelResp).get("code"));
        assertEquals(1, bookmarkStore.size());

        // Alice removes her bookmark via remove-site -> deleted with owner=true
        MultiValueMap<String, String> delForm = new LinkedMultiValueMap<>();
        delForm.add("action", "remove-site");
        delForm.add("token", aliceToken);
        delForm.add("id", String.valueOf(linkId));

        ServerResponse delResp = service.handlePostAction(MockServerRequest.builder().body(Mono.just(delForm)))
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        Map<String, Object> delBody = extractBody(delResp);
        assertEquals(1, delBody.get("code"));
        assertEquals(true, delBody.get("owner"));
        assertTrue(bookmarkStore.isEmpty());
    }

    @Test
    void customWallpaperUploadRespectsSizeLimitAndMagicBytes() {
        String aliceToken = tokenFor("alice");

        // 1. Oversized upload (> 2 MB configured in setUp) is rejected before AttachmentService
        byte[] oversized = new byte[2 * 1024 * 1024 + 64];
        oversized[0] = (byte) 0x89;
        oversized[1] = 0x50;
        oversized[2] = 0x4E;
        oversized[3] = 0x47;
        oversized[4] = 0x0D;
        oversized[5] = 0x0A;
        oversized[6] = 0x1A;
        oversized[7] = 0x0A;

        MultiValueMap<String, Part> overParts = new LinkedMultiValueMap<>();
        overParts.add("action", fieldPart("action", "wallpaper-upload"));
        overParts.add("token", fieldPart("token", aliceToken));
        overParts.add("file", filePart("huge.png", oversized));

        ServerResponse overResp = service.handlePostAction(
            MockServerRequest.builder()
                .header("Content-Type", MediaType.MULTIPART_FORM_DATA_VALUE)
                .body(Mono.just(overParts)))
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        Map<String, Object> overBody = extractBody(overResp);
        assertEquals(0, overBody.get("code"));
        assertTrue(overBody.get("msg").toString().contains("2 MB"));
        verify(attachmentService, never()).upload(anyString(), any(), anyString(), any(), any(MediaType.class));

        // 2. Non-image SVG upload is rejected
        byte[] svg = "<svg><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8);
        MultiValueMap<String, Part> svgParts = new LinkedMultiValueMap<>();
        svgParts.add("action", fieldPart("action", "wallpaper-upload"));
        svgParts.add("token", fieldPart("token", aliceToken));
        svgParts.add("file", filePart("evil.svg", svg));

        ServerResponse svgResp = service.handlePostAction(
            MockServerRequest.builder()
                .header("Content-Type", MediaType.MULTIPART_FORM_DATA_VALUE)
                .body(Mono.just(svgParts)))
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        assertEquals(0, extractBody(svgResp).get("code"));

        // 3. Valid PNG within limit uploads via AttachmentService and persists in user state
        Attachment uploadedAtt = new Attachment();
        Metadata attMeta = new Metadata();
        attMeta.setName("att-wp-001");
        uploadedAtt.setMetadata(attMeta);
        Attachment.AttachmentStatus attStatus = new Attachment.AttachmentStatus();
        attStatus.setPermalink("/upload/navtab-wp-test.png");
        uploadedAtt.setStatus(attStatus);

        when(attachmentService.upload(eq("default-policy"), isNull(), anyString(), any(), eq(MediaType.IMAGE_PNG)))
            .thenReturn(Mono.just(uploadedAtt));

        byte[] validPng = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4, 5, 6};
        MultiValueMap<String, Part> okParts = new LinkedMultiValueMap<>();
        okParts.add("action", fieldPart("action", "wallpaper-upload"));
        okParts.add("token", fieldPart("token", aliceToken));
        okParts.add("file", filePart("sky.png", validPng));

        ServerResponse okResp = service.handlePostAction(
            MockServerRequest.builder()
                .header("Content-Type", MediaType.MULTIPART_FORM_DATA_VALUE)
                .body(Mono.just(okParts)))
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        Map<String, Object> okBody = extractBody(okResp);
        assertEquals(1, okBody.get("code"));
        assertEquals("/upload/navtab-wp-test.png", okBody.get("url"));

        // 4. Delete custom wallpaper removes it from state and cleans up Attachment
        Attachment.AttachmentSpec attSpec = new Attachment.AttachmentSpec();
        attSpec.setOwnerName("alice");
        uploadedAtt.setSpec(attSpec);
        when(extensionClient.fetch(eq(Attachment.class), eq("att-wp-001"))).thenReturn(Mono.just(uploadedAtt));
        when(attachmentService.delete(eq(uploadedAtt))).thenReturn(Mono.just(uploadedAtt));

        MultiValueMap<String, String> delWpForm = new LinkedMultiValueMap<>();
        delWpForm.add("action", "wallpaper-delete");
        delWpForm.add("token", aliceToken);
        delWpForm.add("url", "/upload/navtab-wp-test.png");

        ServerResponse delWpResp = service.handlePostAction(MockServerRequest.builder().body(Mono.just(delWpForm)))
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        assertEquals(1, extractBody(delWpResp).get("code"));
        verify(attachmentService).delete(eq(uploadedAtt));
    }

    @Test
    @SuppressWarnings("unchecked")
    void categoryAddMoveAndAutoRestorePersistsPerUser() {
        NavGroup g1 = new NavGroup();
        Metadata m1 = new Metadata();
        m1.setName("grp-tools");
        g1.setMetadata(m1);
        NavGroup.NavGroupSpec s1 = new NavGroup.NavGroupSpec();
        s1.setName("常用工具");
        g1.setSpec(s1);

        NavGroup g2 = new NavGroup();
        Metadata m2 = new Metadata();
        m2.setName("grp-dev");
        g2.setMetadata(m2);
        NavGroup.NavGroupSpec s2 = new NavGroup.NavGroupSpec();
        s2.setName("开发文档");
        g2.setSpec(s2);

        when(navFinder.getFullNavigation()).thenReturn(Flux.just(
            NavGroupVo.from(g1).build(),
            NavGroupVo.from(g2).build()
        ));

        String token = tokenFor("alice");

        // 1. Add a bookmark while active on grp-tools -> saved directly in grp-tools
        MultiValueMap<String, String> addForm = new LinkedMultiValueMap<>();
        addForm.add("action", "add-new");
        addForm.add("token", token);
        addForm.add("name", "Figma");
        addForm.add("url", "https://figma.com");
        addForm.add("text_icon", "FG");
        addForm.add("cat_id", "grp-tools");

        ServerResponse addResp = service.handlePostAction(MockServerRequest.builder().body(Mono.just(addForm)))
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        Map<String, Object> addBody = extractBody(addResp);
        assertEquals(1, addBody.get("code"));
        Map<String, Object> addedItem = (Map<String, Object>) addBody.get("item");
        assertEquals("grp-tools", addedItem.get("catId"));
        int linkId = ((Number) addedItem.get("id")).intValue();

        // 2. Sidebar categories only include 主页 + real Halo NavGroups (no 我的/设计/云服务)
        MockServerRequest pageReq = MockServerRequest.builder().uri(URI.create("http://localhost:8090/nav")).build();
        Map<String, Object> model1 = service.buildPageModel(pageReq)
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        List<Map<String, Object>> cats = (List<Map<String, Object>>) model1.get("navCategories");
        assertEquals(3, cats.size());
        assertEquals("all", cats.get(0).get("id"));
        assertEquals("grp-tools", cats.get(1).get("id"));
        assertEquals("grp-dev", cats.get(2).get("id"));
        assertTrue(((String) model1.get("tilesHtml")).contains("data-cat=\"grp-tools\""));

        // 3. Move bookmark to grp-dev -> persisted and auto-restored on next load
        MultiValueMap<String, String> moveForm = new LinkedMultiValueMap<>();
        moveForm.add("action", "move-cat");
        moveForm.add("token", token);
        moveForm.add("id", String.valueOf(linkId));
        moveForm.add("cat_id", "grp-dev");

        ServerResponse moveResp = service.handlePostAction(MockServerRequest.builder().body(Mono.just(moveForm)))
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        Map<String, Object> moveBody = extractBody(moveResp);
        assertEquals(1, moveBody.get("code"));
        assertEquals("grp-dev", moveBody.get("catId"));

        Map<String, Object> model2 = service.buildPageModel(pageReq)
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        assertTrue(((String) model2.get("tilesHtml")).contains("data-cat=\"grp-dev\""));
    }

    @Test
    @SuppressWarnings("unchecked")
    void customCategoriesCrudAndHideDefaultGroupAutoSync() {
        NavGroup g1 = new NavGroup();
        Metadata m1 = new Metadata();
        m1.setName("grp-tools");
        g1.setMetadata(m1);
        NavGroup.NavGroupSpec s1 = new NavGroup.NavGroupSpec();
        s1.setName("常用工具");
        g1.setSpec(s1);
        when(navFinder.getFullNavigation()).thenReturn(Flux.just(NavGroupVo.from(g1).build()));

        String token = tokenFor("alice");

        // 1. Create custom category
        MultiValueMap<String, String> createCat = new LinkedMultiValueMap<>();
        createCat.add("action", "cat-save");
        createCat.add("token", token);
        createCat.add("name", "AI 工作台");
        createCat.add("icon", "ai");
        Map<String, Object> created = extractBody(
            service.handlePostAction(MockServerRequest.builder().body(Mono.just(createCat)))
                .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
                .block());
        assertEquals(1, created.get("code"));
        Map<String, Object> catObj = (Map<String, Object>) created.get("category");
        String customCatId = (String) catObj.get("id");
        assertTrue(customCatId.startsWith("cat-u-"));
        assertEquals("ai", catObj.get("icon"));

        // 2. Add bookmark directly into that custom category
        MultiValueMap<String, String> addBm = new LinkedMultiValueMap<>();
        addBm.add("action", "add-new");
        addBm.add("token", token);
        addBm.add("name", "Claude");
        addBm.add("url", "https://claude.ai");
        addBm.add("text_icon", "CL");
        addBm.add("cat_id", customCatId);
        Map<String, Object> bmBody = extractBody(
            service.handlePostAction(MockServerRequest.builder().body(Mono.just(addBm)))
                .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
                .block());
        assertEquals(1, bmBody.get("code"));
        assertEquals(customCatId, ((Map<String, Object>) bmBody.get("item")).get("catId"));

        // 3. Hide default Halo group -> hidden from navCategories, custom category remains
        MultiValueMap<String, String> hideForm = new LinkedMultiValueMap<>();
        hideForm.add("action", "cat-hide");
        hideForm.add("token", token);
        hideForm.add("id", "grp-tools");
        hideForm.add("hidden", "1");
        assertEquals(1, extractBody(
            service.handlePostAction(MockServerRequest.builder().body(Mono.just(hideForm)))
                .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
                .block()).get("code"));

        MockServerRequest pageReq = MockServerRequest.builder().uri(URI.create("http://localhost:8090/nav")).build();
        Map<String, Object> model = service.buildPageModel(pageReq)
            .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
            .block();
        List<Map<String, Object>> cats = (List<Map<String, Object>>) model.get("navCategories");
        assertEquals(2, cats.size());
        assertEquals("all", cats.get(0).get("id"));
        assertEquals(customCatId, cats.get(1).get("id"));
        assertTrue(((String) model.get("hiddenDefaultCatsJson")).contains("grp-tools"));

        // 4. Delete custom category -> bookmark safely falls back to "all"
        MultiValueMap<String, String> delCat = new LinkedMultiValueMap<>();
        delCat.add("action", "cat-remove");
        delCat.add("token", token);
        delCat.add("id", customCatId);
        assertEquals(1, extractBody(
            service.handlePostAction(MockServerRequest.builder().body(Mono.just(delCat)))
                .contextWrite(ReactiveSecurityContextHolder.withSecurityContext(Mono.just(authContext("alice"))))
                .block()).get("code"));

        NavUserBookmark remaining = bookmarkStore.values().iterator().next();
        assertEquals("all", remaining.getSpec().getCatId());
    }
}
