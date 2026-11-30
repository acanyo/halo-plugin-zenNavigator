package cc.lik.zenNavigator.entity;

import io.swagger.v3.oas.annotations.media.Schema;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;
import run.halo.app.extension.AbstractExtension;
import run.halo.app.extension.GVK;

@Data
@EqualsAndHashCode(callSuper = true)
@GVK(group = "zenNavigator.lik.cc", version = "v1alpha1", kind = "NavTabState",
    plural = "navtabstates", singular = "navtabstate")
public class NavTabState extends AbstractExtension {

    @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
    private NavTabStateSpec spec = new NavTabStateSpec();

    @Data
    public static class NavTabStateSpec {
        private String owner;
        private int nextId = 100;
        private boolean cardsInitialized = false;
        private WallpaperLook wallpaper = new WallpaperLook();
        private List<CustomWallpaper> customWallpapers = new ArrayList<>();
        private List<PickItem> picks = new ArrayList<>();
        private List<PrivateLink> privateLinks = new ArrayList<>();
        private List<FolderItem> folders = new ArrayList<>();
        private List<CustomCategory> customCategories = new ArrayList<>();
        private List<String> hiddenCategories = new ArrayList<>();
        private List<CardItem> cards = new ArrayList<>();
        private List<MemoNote> notes = new ArrayList<>();
        private List<GameStatItem> gameStats = new ArrayList<>();
        private List<TodoSyncItem> todos = new ArrayList<>();
    }

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class WallpaperLook {
        private String url;
        private int brightness = 100;
        private int blur = 0;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CustomWallpaper {
        private String url;
        private String attachmentName;
        private String filename;
        private long size;
        private long createdAt;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PickItem {
        private int linkId;
        private String siteName;
        private int sort;
        private int folderId;
        private String catId;
        private String note;
        private boolean hidden;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class PrivateLink {
        private int id;
        private String name;
        private String url;
        private String icon;
        private String description;
        private String bg;
        private String catId;
        private int sort;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class FolderItem {
        private int id;
        private String name;
        private int sort;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CustomCategory {
        private String id;
        private String name;
        private String icon;
        private int sort;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CardItem {
        private int id;
        private String type;
        private String data;
        private int sort;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class MemoNote {
        private int id;
        private String title;
        private String text;
        private int weight;
        private int sort;
        private long created;
        private long updated;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class GameStatItem {
        private String rid;
        private String game;
        private String mode;
        private int win;
        private int duration;
        private int score;
        private String extra;
        private long at;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TodoSyncItem {
        private String rid;
        private String kind;
        private Map<String, Object> data;
        private long updated;
        private int deleted;
    }
}
