package cc.lik.zenNavigator.entity;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;
import run.halo.app.extension.AbstractExtension;
import run.halo.app.extension.GVK;

/**
 * Per-user saved personal bookmark stored as a Halo Extension.
 * Strictly isolated per logged-in Halo username via {@code spec.owner}.
 */
@Data
@EqualsAndHashCode(callSuper = true)
@GVK(group = "zenNavigator.lik.cc", version = "v1alpha1", kind = "NavUserBookmark",
    plural = "navuserbookmarks", singular = "navuserbookmark")
public class NavUserBookmark extends AbstractExtension {

    @Schema(requiredMode = Schema.RequiredMode.REQUIRED)
    private NavUserBookmarkSpec spec = new NavUserBookmarkSpec();

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class NavUserBookmarkSpec {
        @Schema(description = "所属登录用户名", requiredMode = Schema.RequiredMode.REQUIRED)
        private String owner;

        @Schema(description = "前端网格使用的正整数书签 ID")
        private int linkId;

        @Schema(description = "书签名称", requiredMode = Schema.RequiredMode.REQUIRED)
        private String name;

        @Schema(description = "书签链接", requiredMode = Schema.RequiredMode.REQUIRED)
        private String url;

        @Schema(description = "归一化链接（用于同用户判重）")
        private String normalizedUrl;

        @Schema(description = "书签图标 URL 或 text:文字图标")
        private String icon;

        @Schema(description = "书签简介")
        private String description;

        @Schema(description = "图标背景色 (#rrggbb)")
        private String bg;

        @Schema(description = "排序值")
        private int sort;

        @Schema(description = "所在文件夹 ID（0 表示桌面）")
        private int folderId;

        @Schema(description = "所属分类 ID（空或 all 表示主页）")
        private String catId;

        @Schema(description = "私人备忘录")
        private String note;

        @Schema(description = "创建时间")
        private Instant createdAt;

        @Schema(description = "更新时间")
        private Instant updatedAt;
    }
}
