package cc.lik.zenNavigator.navtab;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.http.MediaType;

/**
 * Validates uploaded custom wallpaper images by magic bytes and configured size limit.
 */
public final class NavTabImageValidator {

    public static final int DEFAULT_MAX_WALLPAPER_MB = 5;
    public static final int MIN_MAX_WALLPAPER_MB = 1;
    public static final int MAX_MAX_WALLPAPER_MB = 50;

    private NavTabImageValidator() {
    }

    public record DetectedImage(MediaType mediaType, String extension) {
    }

    public static int resolveMaxSizeMb(Integer configured) {
        if (configured == null || configured <= 0) {
            return DEFAULT_MAX_WALLPAPER_MB;
        }
        return Math.max(MIN_MAX_WALLPAPER_MB, Math.min(MAX_MAX_WALLPAPER_MB, configured));
    }

    public static long maxBytesForMb(int maxMb) {
        return maxMb * 1024L * 1024L;
    }

    /**
     * Detects safe raster image formats solely from binary magic bytes (rejects SVG/HTML/scripts).
     */
    public static DetectedImage detectImage(byte[] bytes) {
        if (bytes == null || bytes.length < 12) {
            return null;
        }
        // JPEG: FF D8 FF
        if ((bytes[0] & 0xFF) == 0xFF
            && (bytes[1] & 0xFF) == 0xD8
            && (bytes[2] & 0xFF) == 0xFF) {
            return new DetectedImage(MediaType.IMAGE_JPEG, "jpg");
        }
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if ((bytes[0] & 0xFF) == 0x89
            && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
            && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A) {
            return new DetectedImage(MediaType.IMAGE_PNG, "png");
        }
        // GIF: GIF87a / GIF89a
        if (bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == '8'
            && (bytes[4] == '7' || bytes[4] == '9') && bytes[5] == 'a') {
            return new DetectedImage(MediaType.IMAGE_GIF, "gif");
        }
        // WebP: RIFF....WEBP
        if (bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
            && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return new DetectedImage(MediaType.parseMediaType("image/webp"), "webp");
        }
        // AVIF / HEIF ISO BMFF: ....ftypavif / ftypavis
        if (bytes[4] == 'f' && bytes[5] == 't' && bytes[6] == 'y' && bytes[7] == 'p') {
            String brand = new String(bytes, 8, Math.min(16, bytes.length - 8), StandardCharsets.US_ASCII);
            if (brand.startsWith("avif") || brand.startsWith("avis") || brand.contains("avif")) {
                return new DetectedImage(MediaType.parseMediaType("image/avif"), "avif");
            }
        }
        return null;
    }

    public static String generateSafeFilename(String extension) {
        return "navtab-wp-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12) + "." + extension;
    }
}
