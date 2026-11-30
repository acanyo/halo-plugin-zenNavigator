package cc.lik.zenNavigator.endpoint;

import static org.springdoc.webflux.core.fn.SpringdocRouteBuilder.route;

import cc.lik.zenNavigator.navtab.NavTabService;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.server.RouterFunction;
import org.springframework.web.reactive.function.server.ServerResponse;
import run.halo.app.core.extension.endpoint.CustomEndpoint;
import run.halo.app.extension.GroupVersion;

/**
 * Halo CustomEndpoint for NavTab 1:1 interactive actions & per-user bookmarks.
 * Mounted at /apis/api.zenNavigator.lik.cc/v1alpha1/navtab and /user-bookmarks.
 */
@Component
@RequiredArgsConstructor
public class NavTabEndpoint implements CustomEndpoint {

    private final NavTabService navTabService;

    @Override
    public RouterFunction<ServerResponse> endpoint() {
        final var tag = "api.zenNavigator.lik.cc/v1alpha1/NavTab";
        return route()
            .GET("navtab", request -> {
                String action = request.queryParam("action").map(String::trim).orElse("");
                if (StringUtils.isBlank(action)) {
                    return ServerResponse.badRequest().bodyValue("Missing action");
                }
                return navTabService.handleGetAction(request, action);
            }, builder -> builder
                .operationId("NavTabGetAction")
                .description("NavTab read actions (library, calendar, calendar-day, bookmarks).")
                .tag(tag))
            .POST("navtab", navTabService::handlePostAction, builder -> builder
                .operationId("NavTabPostAction")
                .description("NavTab interactive actions (bookmarks/sort/folders/cards/memo/wallpaper-upload/todo/game-stats).")
                .tag(tag))
            .GET("user-bookmarks", request -> navTabService.handleListBookmarksApi(), builder -> builder
                .operationId("ListUserBookmarks")
                .description("List personal bookmarks saved by the currently logged-in user.")
                .tag(tag))
            .POST("user-bookmarks", navTabService::handleCreateBookmarkRest, builder -> builder
                .operationId("CreateUserBookmark")
                .description("Create a personal bookmark for the currently logged-in user.")
                .tag(tag))
            .PUT("user-bookmarks/{name}", navTabService::handleUpdateBookmarkRest, builder -> builder
                .operationId("UpdateUserBookmark")
                .description("Update a personal bookmark owned by the currently logged-in user.")
                .tag(tag))
            .DELETE("user-bookmarks/{name}", navTabService::handleDeleteBookmarkRest, builder -> builder
                .operationId("DeleteUserBookmark")
                .description("Delete a personal bookmark owned by the currently logged-in user.")
                .tag(tag))
            .build();
    }

    @Override
    public GroupVersion groupVersion() {
        return GroupVersion.parseAPIVersion("api.zenNavigator.lik.cc/v1alpha1");
    }
}
