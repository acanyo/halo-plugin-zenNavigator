package cc.lik.zenNavigator.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import cc.lik.zenNavigator.dto.LinkDetailDTO;
import java.net.InetAddress;
import java.net.URI;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ServerWebInputException;

class LinkRequestTest {

    @Test
    void validateSafeUriRejectsNonHttpAndInternalHosts() {
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri(""));
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri("file:///etc/passwd"));
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri("ftp://example.com/a"));
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri("http://localhost:8090/admin"));
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri("http://127.0.0.1:8090/"));
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri("http://169.254.169.254/latest/meta-data/"));
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri("http://10.0.0.1/"));
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri("http://192.168.1.1/"));
        assertThrows(ServerWebInputException.class, () -> LinkRequest.validateSafeUri("http://user:pass@example.com/"));
    }

    @Test
    void isDisallowedAddressBlocksPrivateAndAllowsPublicIps() throws Exception {
        assertTrue(LinkRequest.isDisallowedAddress(InetAddress.getByName("127.0.0.1")));
        assertTrue(LinkRequest.isDisallowedAddress(InetAddress.getByName("10.0.0.5")));
        assertTrue(LinkRequest.isDisallowedAddress(InetAddress.getByName("172.16.0.1")));
        assertTrue(LinkRequest.isDisallowedAddress(InetAddress.getByName("192.168.0.1")));
        assertTrue(LinkRequest.isDisallowedAddress(InetAddress.getByName("169.254.169.254")));
        assertTrue(LinkRequest.isDisallowedAddress(InetAddress.getByName("100.64.0.1")));
        assertTrue(LinkRequest.isDisallowedAddress(InetAddress.getByName("::1")));
        assertTrue(LinkRequest.isDisallowedAddress(InetAddress.getByName("fc00::1")));

        assertFalse(LinkRequest.isDisallowedAddress(InetAddress.getByName("1.1.1.1")));
        assertFalse(LinkRequest.isDisallowedAddress(InetAddress.getByName("8.8.8.8")));
    }

    @Test
    void parseDocumentExtractsTitleDescriptionAndAppleTouchIcon() {
        String html = """
            <html>
              <head>
                <title>Zen Site</title>
                <meta property="og:description" content="Fallback OG Description">
                <link rel="apple-touch-icon" href="/assets/apple-icon.png">
                <meta property="og:image" content="/assets/cover.png">
              </head>
              <body></body>
            </html>
            """;
        URI base = URI.create("https://example.org/docs/start");
        Document doc = Jsoup.parse(html, base.toString());

        LinkDetailDTO dto = LinkRequest.parseDocument(doc, base);
        assertEquals("Zen Site", dto.getTitle());
        assertEquals("Fallback OG Description", dto.getDescription());
        assertEquals("https://example.org/assets/apple-icon.png", dto.getIcon());
        assertEquals("https://example.org/assets/cover.png", dto.getImage());
    }

    @Test
    void parseDocumentFallsBackToFaviconIcoWhenNoIconTagPresent() {
        String html = "<html><head><meta property='og:title' content='OG Title'></head></html>";
        URI base = URI.create("https://example.org/sub/page");
        Document doc = Jsoup.parse(html, base.toString());

        LinkDetailDTO dto = LinkRequest.parseDocument(doc, base);
        assertEquals("OG Title", dto.getTitle());
        assertEquals("", dto.getDescription());
        assertEquals("https://example.org/favicon.ico", dto.getIcon());
    }
}
