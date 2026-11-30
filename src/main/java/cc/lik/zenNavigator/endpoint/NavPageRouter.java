package cc.lik.zenNavigator.endpoint;

import static org.springframework.web.reactive.function.server.RequestPredicates.GET;
import static org.springframework.web.reactive.function.server.RequestPredicates.POST;
import static org.springframework.web.reactive.function.server.RouterFunctions.route;

import cc.lik.zenNavigator.navtab.NavTabService;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.context.annotation.Bean;
import org.springframework.security.web.server.csrf.CsrfToken;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.server.RouterFunction;
import org.springframework.web.reactive.function.server.ServerRequest;
import org.springframework.web.reactive.function.server.ServerResponse;
import reactor.core.publisher.Mono;
import run.halo.app.theme.TemplateNameResolver;

/**
 * 提供导航页面的路由及 NavTab 1:1 交互接口处理
 */
@Component
@RequiredArgsConstructor
public class NavPageRouter {

    private final NavTabService navTabService;
    private final TemplateNameResolver templateNameResolver;

    @Bean
    RouterFunction<ServerResponse> navRouterFunction() {
        return route(GET("/nav"), this::handleGet)
            .andRoute(POST("/nav"), navTabService::handlePostAction);
    }

    private Mono<ServerResponse> handleGet(ServerRequest request) {
        String action = request.queryParam("action").map(String::trim).orElse("");
        if (StringUtils.isNotBlank(action)) {
            return navTabService.handleGetAction(request, action);
        }
        Mono<CsrfToken> csrfToken = request.exchange().getAttribute(CsrfToken.class.getName());
        Mono<Void> ensureCsrf = csrfToken != null ? csrfToken.then() : Mono.empty();
        return ensureCsrf.then(
            templateNameResolver.resolveTemplateNameOrDefault(request.exchange(), "nav")
                .flatMap(templateName -> navTabService.buildPageModel(request)
                    .flatMap(model -> ServerResponse.ok().render(templateName, model)))
        );
    }
}
