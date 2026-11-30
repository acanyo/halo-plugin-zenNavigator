package cc.lik.zenNavigator.service;

import lombok.Data;
import reactor.core.publisher.Mono;

public interface SettingConfigGetter {
    Mono<BasicsConfig> getBasicsConfig();

    @Data
    class BasicsConfig {
        public static final String GROUP = "basics";

        private String navTitle;
        private String bgImages;
        private Boolean allowCustomWallpaper;
        private Integer maxWallpaperSizeMb;
        private String wallpaperPolicyName;
        private String defaultEngine;
        private String motto;
        private Boolean disableCopyright;
    }
}
