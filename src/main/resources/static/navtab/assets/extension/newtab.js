/**
 * 新标签页跳板
 *
 * 必须独立成文件：MV3 的默认 CSP 是 `script-src 'self'`，
 * 内联 <script> 会被直接拦掉 —— 页面停在「正在打开导航…」不动，
 * 控制台报 "Refused to execute inline script"。
 */
(function () {
    /*
     * 打包时这里是被整段替换成一个 JSON 字符串字面量（见 tools/ext/card.js）。
     * 不要写成 '__NAV_URL__' —— 那种做法是把站点地址裸拼进引号里，
     * 地址里带个单引号就能往扩展脚本里塞任意代码。
     */
    var FALLBACK = __NAV_URL__;

    function go(url) {
        /* chrome.storage 里的自定义地址也可能是脏的，只认 http(s) */
        if (url && /^https?:\/\//i.test(String(url))) {
            location.replace(String(url));
        }
    }

    /*
     * 默认用打包时注入的站点地址。
     *
     * 留 chrome.storage.local.navUrl 这个口子：以后换域名不用重新下载扩展，
     * 在扩展页「检查视图」的控制台里执行一次
     *   chrome.storage.local.set({ navUrl: 'https://新域名/nav' })
     * 就改掉了。
     */
    try {
        if (window.chrome && chrome.storage && chrome.storage.local) {
            chrome.storage.local.get('navUrl', function (o) {
                go((o && o.navUrl) || FALLBACK);
            });
            return;
        }
    } catch (e) {}

    go(FALLBACK);
})();
