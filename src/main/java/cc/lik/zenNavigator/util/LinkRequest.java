package cc.lik.zenNavigator.util;

import cc.lik.zenNavigator.dto.LinkDetailDTO;
import java.io.IOException;
import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.apache.commons.lang3.StringUtils;
import org.jsoup.Connection;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.springframework.web.server.ServerErrorException;
import org.springframework.web.server.ServerWebInputException;

public final class LinkRequest {

    private static final String USER_AGENT =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
            + "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private static final int TIMEOUT_MS = 6_000;
    private static final int MAX_BODY_SIZE_BYTES = 2 * 1024 * 1024;
    private static final int MAX_REDIRECTS = 3;

    private static final List<String> ICON_SELECTORS = List.of(
        "link[rel='apple-touch-icon']",
        "link[rel='apple-touch-icon-precomposed']",
        "link[rel~=(?i)^(shortcut\\s+)?icon$]",
        "link[rel~=(?i)icon]"
    );

    private LinkRequest() {
    }

    public static LinkDetailDTO getLinkDetail(String linkUrl) {
        URI currentUri = validateSafeUri(linkUrl);
        try {
            Connection.Response response = executeWithSafeRedirects(currentUri);
            Document document = response.parse();
            URI finalUri = response.url() != null ? response.url().toURI() : currentUri;
            return parseDocument(document, finalUri);
        } catch (ServerWebInputException e) {
            throw e;
        } catch (IOException | URISyntaxException e) {
            throw new ServerErrorException("Failed to fetch link detail: " + e.getMessage(), e);
        }
    }

    private static Connection.Response executeWithSafeRedirects(URI initialUri) throws IOException {
        URI currentUri = initialUri;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            Connection.Response response = Jsoup.connect(currentUri.toString())
                .followRedirects(false)
                .ignoreHttpErrors(true)
                .maxBodySize(MAX_BODY_SIZE_BYTES)
                .timeout(TIMEOUT_MS)
                .headers(Map.of(
                    "User-Agent", USER_AGENT,
                    "Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                    "Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8"
                ))
                .execute();

            int status = response.statusCode();
            if (isRedirectStatus(status)) {
                String location = response.header("Location");
                if (StringUtils.isBlank(location)) {
                    throw new IOException("Redirect response missing Location header");
                }
                if (hop == MAX_REDIRECTS) {
                    throw new IOException("Too many redirects");
                }
                URI resolved = currentUri.resolve(location.trim());
                currentUri = validateSafeUri(resolved.toString());
                continue;
            }

            if (status >= 400) {
                throw new IOException("Target returned HTTP status " + status);
            }
            return response;
        }
        throw new IOException("Too many redirects");
    }

    private static boolean isRedirectStatus(int status) {
        return status == 301 || status == 302 || status == 303 || status == 307 || status == 308;
    }

    /**
     * Validate that the URL uses HTTP/HTTPS and resolves only to public routable addresses
     * to prevent SSRF into localhost, cloud metadata, or private networks.
     */
    public static URI validateSafeUri(String rawUrl) {
        if (StringUtils.isBlank(rawUrl)) {
            throw new ServerWebInputException("URL must not be blank.");
        }
        URI uri;
        try {
            uri = new URI(rawUrl.trim());
        } catch (URISyntaxException e) {
            throw new ServerWebInputException("Invalid URL syntax.");
        }

        String scheme = uri.getScheme();
        if (scheme == null || (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme))) {
            throw new ServerWebInputException("Only http and https URLs are allowed.");
        }
        if (StringUtils.isNotBlank(uri.getUserInfo())) {
            throw new ServerWebInputException("URL credentials are not allowed.");
        }

        String host = uri.getHost();
        if (StringUtils.isBlank(host)) {
            throw new ServerWebInputException("URL host is missing.");
        }
        String lowerHost = host.toLowerCase(Locale.ROOT);
        if ("localhost".equals(lowerHost)
            || lowerHost.endsWith(".localhost")
            || lowerHost.endsWith(".local")
            || lowerHost.endsWith(".internal")) {
            throw new ServerWebInputException("Access to local or internal hosts is forbidden.");
        }

        try {
            InetAddress[] addresses = InetAddress.getAllByName(host);
            if (addresses.length == 0) {
                throw new ServerWebInputException("Unable to resolve host.");
            }
            for (InetAddress addr : addresses) {
                if (isDisallowedAddress(addr)) {
                    throw new ServerWebInputException("Target host resolves to a restricted network address.");
                }
            }
        } catch (UnknownHostException e) {
            throw new ServerWebInputException("Unable to resolve host: " + host);
        }

        return uri;
    }

    static boolean isDisallowedAddress(InetAddress addr) {
        if (addr.isAnyLocalAddress()
            || addr.isLoopbackAddress()
            || addr.isLinkLocalAddress()
            || addr.isSiteLocalAddress()
            || addr.isMulticastAddress()) {
            return true;
        }
        if (addr instanceof Inet4Address) {
            byte[] b = addr.getAddress();
            int b0 = b[0] & 0xFF;
            int b1 = b[1] & 0xFF;
            // 0.0.0.0/8 (current network)
            if (b0 == 0) {
                return true;
            }
            // 100.64.0.0/10 (Carrier-Grade NAT / shared address space)
            if (b0 == 100 && (b1 & 0xC0) == 64) {
                return true;
            }
            // 198.18.0.0/15 (benchmarking)
            if (b0 == 198 && (b1 == 18 || b1 == 19)) {
                return true;
            }
            // 240.0.0.0/4 (reserved / broadcast)
            if (b0 >= 240) {
                return true;
            }
        } else if (addr instanceof Inet6Address) {
            byte[] b = addr.getAddress();
            int b0 = b[0] & 0xFF;
            // fc00::/7 (Unique Local Addresses)
            if ((b0 & 0xFE) == 0xFC) {
                return true;
            }
        }
        return false;
    }

    /**
     * Extract normalized title, description, icon, and og:image from a parsed HTML document.
     */
    public static LinkDetailDTO parseDocument(Document document, URI baseUri) {
        LinkDetailDTO dto = new LinkDetailDTO();

        String title = StringUtils.trimToEmpty(document.title());
        if (title.isEmpty()) {
            title = selectMetaContent(document, "meta[property='og:title']", "meta[name='twitter:title']");
        }
        dto.setTitle(title);

        String description = selectMetaContent(
            document,
            "meta[name='description']",
            "meta[property='og:description']",
            "meta[name='twitter:description']"
        );
        dto.setDescription(description);

        String iconUrl = extractIconUrl(document, baseUri);
        dto.setIcon(iconUrl);

        Element imageElement = document.selectFirst("meta[property='og:image']");
        if (imageElement != null) {
            String ogImage = resolveUrl(imageElement.absUrl("content"), imageElement.attr("content"), baseUri);
            if (StringUtils.isNotBlank(ogImage)) {
                dto.setImage(ogImage);
            }
        }

        return dto;
    }

    private static String selectMetaContent(Document document, String... selectors) {
        for (String selector : selectors) {
            Element el = document.selectFirst(selector);
            if (el != null) {
                String content = StringUtils.trimToEmpty(el.attr("content"));
                if (!content.isEmpty()) {
                    return content;
                }
            }
        }
        return "";
    }

    private static String extractIconUrl(Document document, URI baseUri) {
        for (String selector : ICON_SELECTORS) {
            Element el = document.selectFirst(selector);
            if (el != null) {
                String resolved = resolveUrl(el.absUrl("href"), el.attr("href"), baseUri);
                if (StringUtils.isNotBlank(resolved)) {
                    return resolved;
                }
            }
        }
        if (baseUri != null && StringUtils.isNotBlank(baseUri.getScheme()) && StringUtils.isNotBlank(baseUri.getHost())) {
            int port = baseUri.getPort();
            String portPart = port > 0 ? ":" + port : "";
            return baseUri.getScheme() + "://" + baseUri.getHost() + portPart + "/favicon.ico";
        }
        return "";
    }

    private static String resolveUrl(String absUrl, String rawAttr, URI baseUri) {
        if (StringUtils.isNotBlank(absUrl)) {
            return absUrl.trim();
        }
        if (StringUtils.isNotBlank(rawAttr) && baseUri != null) {
            try {
                return baseUri.resolve(rawAttr.trim()).toString();
            } catch (IllegalArgumentException ignored) {
                return rawAttr.trim();
            }
        }
        return "";
    }
}
