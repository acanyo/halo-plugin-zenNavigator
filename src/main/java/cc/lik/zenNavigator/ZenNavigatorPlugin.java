package cc.lik.zenNavigator;

import cc.lik.zenNavigator.entity.NavGroup;
import cc.lik.zenNavigator.entity.NavSite;
import cc.lik.zenNavigator.entity.NavTabState;
import cc.lik.zenNavigator.entity.NavUserBookmark;
import org.springframework.stereotype.Component;
import run.halo.app.extension.GroupVersionKind;
import run.halo.app.extension.SchemeManager;
import run.halo.app.extension.index.IndexSpecs;
import run.halo.app.plugin.BasePlugin;
import run.halo.app.plugin.PluginContext;

/**
 * Plugin main class to manage the lifecycle of ZenNavigator.
 */
@Component
public class ZenNavigatorPlugin extends BasePlugin {
    private final SchemeManager schemeManager;

    public ZenNavigatorPlugin(PluginContext pluginContext, SchemeManager schemeManager) {
        super(pluginContext);
        this.schemeManager = schemeManager;
    }

    @Override
    public void start() {
        schemeManager.register(NavSite.class, indexSpecs -> {
            indexSpecs.add(IndexSpecs.<NavSite, String>single("spec.groupName", String.class)
                .indexFunc(site -> site.getSpec() != null ? site.getSpec().getGroupName() : null));
            indexSpecs.add(IndexSpecs.<NavSite, String>single("spec.name", String.class)
                .indexFunc(site -> site.getSpec() != null ? site.getSpec().getName() : null));
            indexSpecs.add(IndexSpecs.<NavSite, String>single("spec.url", String.class)
                .indexFunc(site -> site.getSpec() != null ? site.getSpec().getUrl() : null));
            indexSpecs.add(IndexSpecs.<NavSite, String>single("spec.icon", String.class)
                .indexFunc(site -> site.getSpec() != null ? site.getSpec().getIcon() : null));
            indexSpecs.add(IndexSpecs.<NavSite, String>single("spec.description", String.class)
                .indexFunc(site -> site.getSpec() != null ? site.getSpec().getDescription() : null));
            indexSpecs.add(IndexSpecs.<NavSite, String>single("spec.priority", String.class)
                .indexFunc(site -> formatPriority(
                    site.getSpec() != null ? site.getSpec().getPriority() : null)));
        });

        schemeManager.register(NavGroup.class, indexSpecs -> {
            indexSpecs.add(IndexSpecs.<NavGroup, String>single("spec.priority", String.class)
                .indexFunc(group -> formatPriority(
                    group.getSpec() != null ? group.getSpec().getPriority() : null)));
            indexSpecs.add(IndexSpecs.<NavGroup, String>single("spec.name", String.class)
                .indexFunc(group -> group.getSpec() != null ? group.getSpec().getName() : null));
        });

        schemeManager.register(NavTabState.class, indexSpecs ->
            indexSpecs.add(IndexSpecs.<NavTabState, String>single("spec.owner", String.class)
                .indexFunc(state -> state.getSpec() != null ? state.getSpec().getOwner() : null)));

        schemeManager.register(NavUserBookmark.class, indexSpecs -> {
            indexSpecs.add(IndexSpecs.<NavUserBookmark, String>single("spec.owner", String.class)
                .indexFunc(bm -> bm.getSpec() != null ? bm.getSpec().getOwner() : null));
            indexSpecs.add(IndexSpecs.<NavUserBookmark, String>single("spec.linkId", String.class)
                .indexFunc(bm -> bm.getSpec() != null ? String.valueOf(bm.getSpec().getLinkId()) : null));
            indexSpecs.add(IndexSpecs.<NavUserBookmark, String>single("spec.normalizedUrl", String.class)
                .indexFunc(bm -> bm.getSpec() != null ? bm.getSpec().getNormalizedUrl() : null));
        });
    }

    @Override
    public void stop() {
        schemeManager.fetch(GroupVersionKind.fromExtension(NavSite.class))
            .ifPresent(schemeManager::unregister);
        schemeManager.fetch(GroupVersionKind.fromExtension(NavGroup.class))
            .ifPresent(schemeManager::unregister);
        schemeManager.fetch(GroupVersionKind.fromExtension(NavTabState.class))
            .ifPresent(schemeManager::unregister);
        schemeManager.fetch(GroupVersionKind.fromExtension(NavUserBookmark.class))
            .ifPresent(schemeManager::unregister);
    }

    /**
     * Format integer priority as fixed-width zero-padded string so lexicographic index sorting
     * matches numeric ordering (e.g. "2" before "10").
     */
    static String formatPriority(Integer priority) {
        int val = priority != null ? Math.max(0, priority) : 0;
        return String.format("%010d", val);
    }
}
