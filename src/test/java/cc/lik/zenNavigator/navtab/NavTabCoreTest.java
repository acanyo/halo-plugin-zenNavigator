package cc.lik.zenNavigator.navtab;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import cc.lik.zenNavigator.entity.NavTabState;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

class NavTabCoreTest {

    private final NavTabCalendarService calendarService = new NavTabCalendarService();
    private final NavTabTileRenderer renderer = new NavTabTileRenderer(calendarService);

    @Test
    void holidaysLookupAndClientMap() {
        var spring = NavTabHolidays.lookup("2026-02-17");
        assertNotNull(spring);
        assertTrue(spring.off());
        assertEquals("春节", spring.name());

        var workday = NavTabHolidays.lookup("2026-02-14");
        assertNotNull(workday);
        assertFalse(workday.off());

        Map<String, String> map = NavTabHolidays.clientMap();
        assertEquals("r春节", map.get("2026-02-17"));
        assertEquals("w春节", map.get("2026-02-14"));
        assertTrue(NavTabHolidays.years().contains(2026));
    }

    @Test
    @SuppressWarnings("unchecked")
    void calendarMonthGridAndAlmanacWork() {
        Map<String, Object> grid = calendarService.monthGrid(2026, 2, 1);
        assertEquals(1, grid.get("code"));
        List<Map<String, Object>> days = (List<Map<String, Object>>) grid.get("days");
        assertEquals(42, days.size());

        Map<String, Object> almanacResp = calendarService.dayAlmanac(2026, 2, 17);
        assertEquals(1, almanacResp.get("code"));
        Map<String, Object> almanac = (Map<String, Object>) almanacResp.get("almanac");
        assertNotNull(almanac.get("yi"));
        assertNotNull(almanac.get("ji"));
        assertNotNull(almanac.get("xi"));
    }

    @Test
    void rendererSanitizesUrlsAndRendersWidgets() {
        assertEquals("", renderer.safeUrl("javascript:alert(1)", false));
        assertEquals("https://example.com", renderer.safeUrl("example.com", false));
        assertFalse(renderer.cleanMemoHtml("<p>hi</p><script>alert(1)</script>").contains("script"));

        String linkHtml = renderer.renderLinkTile(
            new NavTabTileRenderer.LinkView(101, "s1", "GitHub", "https://github.com", "", "Code", "", 10, "", "Dev"),
            false,
            ""
        );
        assertTrue(linkHtml.contains("data-id=\"101\""));
        assertTrue(linkHtml.contains("https://github.com"));

        String noteHtml = renderer.renderCardTile(
            NavTabState.CardItem.builder().id(10).type("note").data("{\"size\":\"2x2\"}").sort(10).build(),
            NavTabService.ASSET_BASE,
            "1",
            "http://localhost:8090/nav",
            List.of(),
            false
        );
        assertTrue(noteHtml.contains("app-card--note is-2x2"));

        String calHtml = renderer.renderCardTile(
            NavTabState.CardItem.builder().id(11).type("calendar").data("{\"size\":\"1x1\"}").sort(20).build(),
            NavTabService.ASSET_BASE,
            "1",
            "http://localhost:8090/nav",
            List.of(),
            false
        );
        assertTrue(calHtml.contains("app-card--cal"));

        String pomo2x2 = renderer.renderCardTile(
            NavTabState.CardItem.builder().id(21).type("pomodoro").data("{\"size\":\"2x2\"}").sort(30).build(),
            NavTabService.ASSET_BASE, "1", "http://localhost:8090/nav", List.of(), false
        );
        assertTrue(pomo2x2.contains("app-card--pomodoro is-2x2"));
        assertTrue(pomo2x2.contains("pomo-big"));

        for (String t : List.of("pomodoro", "qrcode", "password", "palette", "worldclock", "markdown")) {
            String html = renderer.renderCardTile(
                NavTabState.CardItem.builder().id(22).type(t).data("{\"size\":\"1x1\"}").sort(31).build(),
                NavTabService.ASSET_BASE, "1", "http://localhost:8090/nav", List.of(), false
            );
            assertTrue(html.contains("data-type=\"" + t + "\""), "Expected widget HTML for " + t);
        }
    }

    @Test
    void imageValidatorEnforcesMagicBytesAndSizeLimits() {
        assertEquals(5, NavTabImageValidator.resolveMaxSizeMb(null));
        assertEquals(5, NavTabImageValidator.resolveMaxSizeMb(0));
        assertEquals(12, NavTabImageValidator.resolveMaxSizeMb(12));
        assertEquals(50, NavTabImageValidator.resolveMaxSizeMb(200));
        assertEquals(5L * 1024 * 1024, NavTabImageValidator.maxBytesForMb(5));

        byte[] png = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
        var pngDet = NavTabImageValidator.detectImage(png);
        assertNotNull(pngDet);
        assertEquals(MediaType.IMAGE_PNG, pngDet.mediaType());
        assertEquals("png", pngDet.extension());

        byte[] jpeg = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 0, 0, 0, 0, 0, 0, 0};
        assertEquals("jpg", NavTabImageValidator.detectImage(jpeg).extension());

        byte[] webp = "RIFF\0\0\0\0WEBPextra".getBytes(StandardCharsets.US_ASCII);
        assertEquals("webp", NavTabImageValidator.detectImage(webp).extension());

        byte[] svgXss = "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"
            .getBytes(StandardCharsets.UTF_8);
        assertNull(NavTabImageValidator.detectImage(svgXss));
        assertNull(NavTabImageValidator.detectImage("hello world!".getBytes(StandardCharsets.UTF_8)));
    }
}
