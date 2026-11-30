/* ==========================================================================
   NavTab 前台交互
   时钟 / 深浅色 / 搜索引擎切换 / 即时过滤 / 拖拽重排 / 卡片菜单 / 添加链接抽屉
   ========================================================================== */

(function () {
    'use strict';

    var body = document.body;
    var canEdit = body.getAttribute('data-can-edit') === '1';
    var newTab = body.getAttribute('data-newtab') === '1';
    var apiUrl = body.getAttribute('data-api') || '';
    var sortUrl = body.getAttribute('data-sort-url') || '';
    var sortToken = body.getAttribute('data-sort-token') || '';
    var panelUrl = body.getAttribute('data-panel') || '';
    var assetsBase = body.getAttribute('data-assets') || '';
    /*
     * 组件图标的版本号（theme/nav.php 的 data-icon-ver = assets/widgets 里最新 mtime）。
     * 不带它的话，抽屉里的图标地址跟当初一样，浏览器就一直用缓存里的旧图 ——
     * 1x1 卡片是 PHP 拼的（带 ?v=）会更新，抽屉是 JS 拼的，只有这里补上才对得上。
     */
    var iconVer = body.getAttribute('data-icon-ver') || '';
    var engines = [];

    try {
        engines = JSON.parse(body.getAttribute('data-engines') || '[]');
    } catch (e) {
        engines = [];
    }

    var form = document.getElementById('search-form');
    var input = document.getElementById('search-input');
    var grid = document.getElementById('apps');
    var noResult = document.getElementById('no-result');
    var toastEl = document.getElementById('toast');

    /* ---------- 地址白名单 ---------- */

    /*
     * href / src 只认 http(s)、协议相对、站内路径，图片额外认 data:image/*。
     *
     * DOM API 里 a.href = 'javascript:...' 照样会执行 —— setAttribute 不是转义。
     * 站库是读数据库来的，老数据、导入文件、被改过的库都可能混进伪协议，
     * 所以在拼 DOM 之前统一过一遍，跟服务端 Support::safeUrl 是同一套规则。
     */
    function cleanUrl(url) {
        return String(url == null ? '' : url).replace(/[\x00-\x1f\x7f]/g, '').trim();
    }

    function safeHref(url) {
        var s = cleanUrl(url);

        if (!s) {
            return '#';
        }

        if (/^(?:https?:)?\/\//i.test(s) || /^[/#?]/.test(s)) {
            return s;
        }

        // 裸域名补协议；带冒号的自定义 scheme（javascript: / data: …）一律拒绝
        return /^[a-z][a-z0-9+.-]*:/i.test(s) ? '#' : 'https://' + s;
    }

    function safeImgSrc(url) {
        var s = cleanUrl(url);

        if (!s) {
            return '';
        }

        if (/^(?:https?:)?\/\//i.test(s) || /^[/#?]/.test(s)) {
            return s;
        }

        // 内联图片只收位图，SVG 不放（同域 SVG 直接打开能带脚本）
        if (/^data:image\/(?:png|jpe?g|gif|webp|x-icon|vnd\.microsoft\.icon);/i.test(s)) {
            return s;
        }

        return /^[a-z][a-z0-9+.-]*:/i.test(s) ? '' : 'https://' + s;
    }

    /* ---------- 本地数据的两个小约束 ---------- */

    /*
     * 访客新建的格子用的是 g… 本机 id。它只该留在 localStorage，
     * 发给服务端的 id 一律当 0（=新建），否则字符串 id 混进服务端主键查询。
     */
    function serverId(value) {
        var s = String(value == null ? '' : value).trim();

        return /^\d+$/.test(s) ? s : '0';
    }

    /* localStorage 里的 key / id 只允许这些字符，别拿去拼选择器或当对象键 */
    function safeKey(value) {
        var s = String(value == null ? '' : value);

        return /^[A-Za-z0-9_-]+$/.test(s)
            && '__proto__' !== s && 'constructor' !== s && 'prototype' !== s;
    }

    /*
     * 卡片配置合并：不用 Object.assign({}, ...)。
     * data-json 是页面上的属性，被改过的本地卡片 HTML 能塞 {"__proto__":{...}}，
     * Object.assign 会触发 __proto__ setter 把 payload 的原型换掉。
     */
    function plainMerge(a, b) {
        var out = Object.create(null);

        [a, b].forEach(function (src) {
            if (!src || 'object' !== typeof src) {
                return;
            }

            Object.keys(src).forEach(function (key) {
                if ('__proto__' !== key && 'constructor' !== key && 'prototype' !== key) {
                    out[key] = src[key];
                }
            });
        });

        return out;
    }

    /* ---------- 本地 HTML 消毒 ---------- */

    /*
     * 访客把整段格子 HTML 存进 localStorage，刷新时再 innerHTML 贴回来。
     * localStorage 是同域可读写的，只要这条链上有一处能写（另一个 XSS、
     * 控制台粘贴、恶意扩展），就能把 <img onerror=…> 变成持久化的脚本。
     *
     * 这里在插入 DOM **之前**消毒：删危险标签、删所有内联事件（只留组件模板
     * 里那两句固定的 onload/onerror，删了图标加载态会坏）、把 href/src 过白名单。
     * 服务端返回的局部 HTML 也走这里，规则一样，不影响正常渲染。
     */
    function sanitizeTileHtml(html) {
        var text = String(html == null ? '' : html).trim();

        if (!text) {
            return '';
        }

        var doc;

        try {
            doc = new DOMParser().parseFromString('<div id="navtab-sanitizer">' + text + '</div>', 'text/html');
        } catch (e) {
            return '';
        }

        var root = doc.getElementById('navtab-sanitizer');

        if (!root) {
            return '';
        }

        /*
         * 危险标签连同内容一起扔掉。
         *
         * 后半串（noscript/noembed/xmp/plaintext/textarea/title…）是**必须**删的：
         * DOMParser 里 scripting 是关的，这些标签里的内容会被当成纯文本序列化；
         * 等这串 HTML 被 holder.innerHTML 重新插进页面（scripting 开着）时，
         * 同一段文字又被解析成真标签 —— 经典的 mXSS，光清属性挡不住。
         */
        [].slice.call(root.querySelectorAll(
            'script,iframe,object,embed,link,meta,base,form,svg,math,template,style,'
            + 'noscript,noembed,noframes,xmp,plaintext,listing,textarea,title'
        )).forEach(function (el) {
            if (el.parentNode) {
                el.parentNode.removeChild(el);
            }
        });

        [].slice.call(root.querySelectorAll('*')).forEach(function (el) {
            [].slice.call(el.attributes).forEach(function (attr) {
                var name = attr.name.toLowerCase();
                var value = (attr.value || '').trim();

                if (0 === name.indexOf('on')) {
                    /* 只认模板里这几句固定写法，其它一律删 */
                    var harmless = ('onload' === name || 'onerror' === name) && (
                        /^this\.parentNode\.classList\.add\('is-(?:loaded|fallback)'\);(?:this\.remove\(\);)?$/.test(value)
                        /* theme/tile-folder.php 里预览图加载失败时的固定写法 */
                        || 'this.remove();' === value
                    );

                    if (!harmless) {
                        el.removeAttribute(attr.name);
                    }

                    return;
                }

                if ('href' === name || 'action' === name || 'formaction' === name || 'data-url' === name) {
                    el.setAttribute(attr.name, safeHref(value));
                    return;
                }

                if ('src' === name || 'xlink:href' === name || 'poster' === name) {
                    var src = safeImgSrc(value);

                    if (src) {
                        el.setAttribute(attr.name, src);
                    } else {
                        el.removeAttribute(attr.name);
                    }

                    return;
                }

                if ('srcdoc' === name || 'data' === name || 'srcset' === name || 'ping' === name
                    || 'background' === name || 'lowsrc' === name || 'dynsrc' === name) {
                    el.removeAttribute(attr.name);
                    return;
                }

                if ('style' === name
                    && /(expression\s*\(|@import|javascript:|behavior\s*:|url\s*\(\s*['"]?\s*(?:data|vbscript):)/i.test(value)) {
                    el.removeAttribute(attr.name);
                }
            });
        });

        return root.innerHTML;
    }

    /* ---------- 小工具 ---------- */

    /* 小组件脚本（tools/<name>/card.js）也要提示，挂一个到 window 上 */
    function toast(text, kind) {
        if (!toastEl) {
            return;
        }

        toastEl.textContent = text;
        /* 'warn' 给「不允许操作」那类提示用：浅橙底 + ⚠，跟普通黑胶囊区分开 */
        toastEl.classList.toggle('is-warn', 'warn' === kind);
        toastEl.hidden = false;
        toastEl.classList.add('is-show');

        clearTimeout(toastEl._timer);
        toastEl._timer = setTimeout(function () {
            toastEl.classList.remove('is-show');
            setTimeout(function () {
                toastEl.hidden = true;
            }, 220);
        }, 1600);
    }

    window.el9Toast = toast;

    /*
     * 通用确认框：window.el9Confirm(正文, 标题) → Promise<boolean>
     *
     * 为什么不直接用 window.confirm：Chrome 把它画成贴着页面顶部的一条横条，
     * 位置和样式都跟这个插件无关；这个自己画的走屏幕正中，跟其他弹窗一套皮。
     * 页面里没有这个结构时（老版本模板）退回原生 confirm。
     */
    var cfSheet = document.getElementById('el9-confirm');
    var cfTitleEl = document.getElementById('cf-title');
    var cfTextEl = document.getElementById('cf-text');
    var cfOk = document.getElementById('cf-ok');
    var cfResolver = null;

    function cfClose(value) {
        if (!cfSheet) {
            return;
        }

        cfSheet.hidden = true;

        var fn = cfResolver;

        cfResolver = null;

        if (fn) {
            fn(value);
        }
    }

    if (cfSheet && cfOk) {
        cfOk.addEventListener('click', function () {
            cfClose(true);
        });

        [].forEach.call(cfSheet.querySelectorAll('[data-cf-cancel]'), function (one) {
            one.addEventListener('click', function () {
                cfClose(false);
            });
        });

        document.addEventListener('keydown', function (event) {
            if (!cfSheet || cfSheet.hidden) {
                return;
            }

            if ('Escape' === event.key) {
                event.preventDefault();
                cfClose(false);
            } else if ('Enter' === event.key) {
                event.preventDefault();
                cfClose(true);
            }
        });
    }

    window.el9Confirm = function (text, title) {
        if (!cfSheet || !cfOk) {
            return Promise.resolve(window.confirm(text));
        }

        /* 上一个还没答就先当取消处理，别让两个 resolve 叠着 */
        if (cfResolver) {
            var stale = cfResolver;

            cfResolver = null;
            stale(false);
        }

        if (cfTitleEl) {
            cfTitleEl.textContent = title || '确认';
        }

        if (cfTextEl) {
            cfTextEl.textContent = text;
        }

        cfSheet.hidden = false;

        return new Promise(function (resolve) {
            cfResolver = resolve;
            cfOk.focus();
        });
    };

    function store(key, value) {
        try {
            if (value === undefined) {
                return localStorage.getItem(key);
            }
            localStorage.setItem(key, value);
        } catch (e) {
            return null;
        }

        return value;
    }

    /* ---------- 时钟 ---------- */

    var timeEl = document.getElementById('clock-time');
    var dateEl = document.getElementById('clock-date');
    var weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

    function pad(n) {
        return String(n).padStart(2, '0');
    }

    function tick() {
        if (!timeEl) {
            return;
        }

        var now = new Date();

        timeEl.textContent = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());

        if (dateEl) {
            dateEl.textContent = (now.getMonth() + 1) + ' 月 ' + now.getDate() + ' 日 ' + weekdays[now.getDay()];
        }
    }

    tick();
    setInterval(tick, 1000);

    /*
     * 只做亮色了（老卢 2026-11-08 定的）：html 上钉死 data-theme="light"，
     * 深色样式全部不再命中，右上角的切换按钮也撤了。
     */
    var root = document.documentElement;
    root.setAttribute('data-theme', 'light');

    /* ---------- 搜索引擎切换 ---------- */

    var engineIcons = {};

    try {
        engineIcons = JSON.parse(body.getAttribute('data-engine-icons') || '{}');
    } catch (e) {
        engineIcons = {};
    }

    var engineBtn = document.getElementById('engine-btn');
    var engineMenu = document.getElementById('engine-menu');
    var engineIco = document.getElementById('engine-ico');
    var engineFallback = document.getElementById('engine-fallback');
    var activeEngine = {
        key: body.getAttribute('data-engine-key') || 'baidu',
        url: body.getAttribute('data-engine') || ''
    };

    var savedEngine = store('navtab-engine');

    if (savedEngine) {
        engines.forEach(function (item) {
            if (item.key === savedEngine) {
                activeEngine = {key: item.key, url: item.url};
            }
        });
    }

    /**
     * 引擎图标：优先用插件自带的那套 SVG（data-engine-icons），
     * 没配图的才退回它域名下的 favicon，再不行显示首字
     */
    function engineHost(url) {
        try {
            return new URL(String(url).replace('%s', '')).hostname;
        } catch (e) {
            return '';
        }
    }

    function engineIconOf(item) {
        if (engineIcons[item.key]) {
            return engineIcons[item.key];
        }

        var host = engineHost(item.url);

        return host ? 'https://' + host + '/favicon.ico' : '';
    }

    function paintEngine() {
        engines.forEach(function (item) {
            if (item.key !== activeEngine.key) {
                return;
            }

            if (engineFallback) {
                engineFallback.textContent = (item.name || '?').charAt(0);
            }

            if (engineIco) {
                var src = engineIconOf(item);

                if (engineBtn) {
                    engineBtn.classList.remove('has-ico');
                }

                engineIco.src = safeImgSrc(src);
            }
        });

        if (engineMenu) {
            engineMenu.querySelectorAll('[data-key]').forEach(function (btn) {
                btn.classList.toggle('is-active', btn.getAttribute('data-key') === activeEngine.key);
            });
        }
    }

    if (engineMenu) {
        engineMenu.addEventListener('click', function (event) {
            var btn = event.target.closest('[data-key]');

            if (!btn) {
                return;
            }

            activeEngine = {key: btn.getAttribute('data-key'), url: btn.getAttribute('data-url')};
            store('navtab-engine', activeEngine.key);
            paintEngine();
            engineMenu.hidden = true;

            if (engineBtn) {
                engineBtn.setAttribute('aria-expanded', 'false');
            }

            if (input) {
                input.focus();
            }
        });
    }

    if (engineBtn && engineMenu) {
        engineBtn.addEventListener('click', function (event) {
            event.stopPropagation();
            engineMenu.hidden = !engineMenu.hidden;
            engineBtn.setAttribute('aria-expanded', engineMenu.hidden ? 'false' : 'true');
        });

        document.addEventListener('click', function () {
            engineMenu.hidden = true;
            engineBtn.setAttribute('aria-expanded', 'false');
        });
    }

    paintEngine();

    /* ---------- 即时过滤 & iTab 分类导航 ---------- */

    var keyword = '';
    var activeCat = 'all';
    var itabRail = document.getElementById('itab-rail');
    var itabList = document.getElementById('itab-list');
    var itabCatAdd = document.getElementById('itab-cat-add');
    var itabCollapse = document.getElementById('itab-collapse');
    var itabExpand = document.getElementById('itab-expand');
    var itabCatMenu = document.getElementById('itab-cat-menu');
    var itabCatMenuBtn = null;
    var catEditModal = document.getElementById('cat-edit-modal');
    var catEditTitle = document.getElementById('cat-edit-title');
    var catEditForm = document.getElementById('cat-edit-form');
    var catEditName = document.getElementById('cat-edit-name');
    var catEditIcons = document.getElementById('cat-edit-icons');
    var catRestoreWrap = document.getElementById('cat-restore-wrap');
    var catRestoreList = document.getElementById('cat-restore-list');
    var catEditId = '';
    var catEditIconKey = 'grid';
    var hiddenDefaultCats = [];
    try {
        var hcEl = document.getElementById('hidden-cats-data');
        hiddenDefaultCats = hcEl ? (JSON.parse(hcEl.textContent) || []) : [];
    } catch (e) {
        hiddenDefaultCats = [];
    }
    var catEmptyEl = document.getElementById('cat-empty');
    var catEmptyText = document.getElementById('cat-empty-text');
    var catEmptyAdd = document.getElementById('cat-empty-add');
    var catEmptyHome = document.getElementById('cat-empty-home');

    var CAT_ICON_LIST = [
        {key: 'grid', label: '通用', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></svg>'},
        {key: 'ai', label: 'AI', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/></svg>'},
        {key: 'code', label: '开发', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/><line x1="14" y1="4" x2="10" y2="20"/></svg>'},
        {key: 'tool', label: '工具', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0 5 5l-9.2 9.2a2.1 2.1 0 1 1-3-3l9.2-9.2a4 4 0 0 0-2-2z"/></svg>'},
        {key: 'design', label: '设计', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".8" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".8" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".8" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".8" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-4.9-4.5-8.6-10-8.6z"/></svg>'},
        {key: 'office', label: '办公', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7"/><line x1="3" y1="12.5" x2="21" y2="12.5"/></svg>'},
        {key: 'study', label: '学习', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5v-16z"/><path d="M4 19a2 2 0 0 1 2-2h14"/></svg>'},
        {key: 'cloud', label: '云服', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.5 19H7a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18.2 8a4 4 0 0 1-.7 11z"/></svg>'},
        {key: 'news', label: '资讯', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h11A1.5 1.5 0 0 1 18 5.5V19a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V5.5z"/><path d="M18 8h2a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2h-1"/><line x1="8" y1="9" x2="14" y2="9"/><line x1="8" y1="13" x2="14" y2="13"/><line x1="8" y1="16.5" x2="12" y2="16.5"/></svg>'},
        {key: 'media', label: '影音', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><polygon points="10 9.5 15.5 12 10 14.5" fill="currentColor" stroke="none"/></svg>'},
        {key: 'drive', label: '网盘', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 6.6A1.6 1.6 0 0 1 5.2 5h4l1.8 2h7.8a1.6 1.6 0 0 1 1.6 1.6v8.8a1.6 1.6 0 0 1-1.6 1.6H5.2a1.6 1.6 0 0 1-1.6-1.6V6.6z"/></svg>'},
        {key: 'shop', label: '购物', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l1 12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L6 7z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/></svg>'},
        {key: 'game', label: '摸鱼', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="7" width="19" height="10" rx="5"/><line x1="7.5" y1="10" x2="7.5" y2="14"/><line x1="5.5" y1="12" x2="9.5" y2="12"/><circle cx="15.5" cy="11" r=".8" fill="currentColor"/><circle cx="17.5" cy="13" r=".8" fill="currentColor"/></svg>'},
        {key: 'bookmark', label: '收藏', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4h11A1.5 1.5 0 0 1 19 5.5V20l-7-4.4L5 20V5.5A1.5 1.5 0 0 1 6.5 4z"/></svg>'},
        {key: 'home', label: '主页', svg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h4v-5.5a1.5 1.5 0 0 1 3 0V21h4a1 1 0 0 0 1-1V9.5"/></svg>'}
    ];

    function catIconSvg(key) {
        for (var i = 0; i < CAT_ICON_LIST.length; i++) {
            if (CAT_ICON_LIST[i].key === key) {
                return CAT_ICON_LIST[i].svg;
            }
        }
        return CAT_ICON_LIST[0].svg;
    }

    function createItabButton(cat) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.className = 'itab-item';
        btn.setAttribute('aria-selected', 'false');
        btn.setAttribute('data-itab-cat', cat.id);
        btn.setAttribute('data-itab-name', cat.name);
        btn.setAttribute('data-itab-icon', cat.icon || 'grid');
        btn.setAttribute('data-itab-custom', cat.custom ? '1' : '0');
        btn.title = cat.name;

        var ico = document.createElement('span');
        ico.className = 'itab-ico';
        ico.setAttribute('aria-hidden', 'true');
        ico.innerHTML = catIconSvg(cat.icon || 'grid');

        var label = document.createElement('span');
        label.className = 'itab-label';
        label.textContent = cat.name;

        btn.appendChild(ico);
        btn.appendChild(label);
        return btn;
    }

    function setRailCollapsed(collapsed) {
        body.classList.toggle('is-itab-collapsed', !!collapsed);
        store('navtab-rail-collapsed', collapsed ? '1' : '0');
    }

    function closeItabCatMenu() {
        if (itabCatMenu) {
            itabCatMenu.hidden = true;
        }
        itabCatMenuBtn = null;
    }

    function closeCatEditModal() {
        if (catEditModal) {
            catEditModal.hidden = true;
        }
        catEditId = '';
    }

    function paintCatIconPicker() {
        if (!catEditIcons) {
            return;
        }
        catEditIcons.innerHTML = '';
        CAT_ICON_LIST.forEach(function (it) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'cat-icon-opt' + (it.key === catEditIconKey ? ' is-active' : '');
            b.setAttribute('data-pick-icon', it.key);
            b.title = it.label;
            b.innerHTML = it.svg;
            catEditIcons.appendChild(b);
        });
    }

    function paintHiddenRestoreChips() {
        if (!catRestoreWrap || !catRestoreList) {
            return;
        }
        if (catEditId || !hiddenDefaultCats.length) {
            catRestoreWrap.hidden = true;
            return;
        }
        catRestoreList.innerHTML = '';
        hiddenDefaultCats.forEach(function (c) {
            var chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'cat-restore-chip';
            chip.setAttribute('data-restore-cat', c.id);
            chip.textContent = '+ 恢复「' + c.name + '」';
            catRestoreList.appendChild(chip);
        });
        catRestoreWrap.hidden = false;
    }

    function openCatEditModal(editBtn) {
        if (!catEditModal || !catEditName) {
            return;
        }
        if (editBtn) {
            catEditId = editBtn.getAttribute('data-itab-cat') || '';
            catEditName.value = editBtn.getAttribute('data-itab-name') || '';
            catEditIconKey = editBtn.getAttribute('data-itab-icon') || 'grid';
            if (catEditTitle) {
                catEditTitle.textContent = '编辑分类';
            }
        } else {
            catEditId = '';
            catEditName.value = '';
            catEditIconKey = 'grid';
            if (catEditTitle) {
                catEditTitle.textContent = '新建自定义分类';
            }
        }
        paintCatIconPicker();
        paintHiddenRestoreChips();
        catEditModal.hidden = false;
        setTimeout(function () {
            catEditName.focus();
            catEditName.select();
        }, 30);
    }

    function saveCustomCategory(editId, name, icon) {
        name = (name || '').trim().slice(0, 24);
        if (!name) {
            toast('请输入分类名称');
            return;
        }

        if (!canEdit) {
            var st = guestRead();
            if (editId) {
                var found = null;
                for (var i = 0; i < st.customCats.length; i++) {
                    if (st.customCats[i].id === editId) {
                        st.customCats[i].name = name;
                        st.customCats[i].icon = icon;
                        found = st.customCats[i];
                        break;
                    }
                }
                if (found) {
                    guestWrite(st);
                    var existingBtn = findItabButton(editId);
                    if (existingBtn) {
                        existingBtn.setAttribute('data-itab-name', name);
                        existingBtn.setAttribute('data-itab-icon', icon);
                        existingBtn.title = name;
                        var l = existingBtn.querySelector('.itab-label');
                        var ic = existingBtn.querySelector('.itab-ico');
                        if (l) { l.textContent = name; }
                        if (ic) { ic.innerHTML = catIconSvg(icon); }
                    }
                    closeCatEditModal();
                    guestNotice('已更新分类「' + name + '」');
                }
                return;
            }
            var newCat = {
                id: 'cat-g-' + Date.now().toString(36) + Math.floor(Math.random() * 100),
                name: name,
                icon: icon,
                custom: true
            };
            st.customCats.push(newCat);
            guestWrite(st);
            if (itabList) {
                itabList.appendChild(createItabButton(newCat));
            }
            closeCatEditModal();
            setActiveCat(newCat.id, true);
            guestNotice('已新建分类「' + name + '」');
            return;
        }

        var data = new FormData();
        data.append('action', 'cat-save');
        data.append('token', sortToken);
        if (editId) {
            data.append('id', editId);
        }
        data.append('name', name);
        data.append('icon', icon);

        fetch(sortUrl, {method: 'POST', body: data, credentials: 'same-origin'})
            .then(function (r) { return r.json(); })
            .then(function (res) {
                if (!res || res.code !== 1 || !res.category) {
                    toast((res && res.msg) || '保存失败');
                    return;
                }
                var cat = res.category;
                var btn = findItabButton(cat.id);
                if (btn) {
                    btn.setAttribute('data-itab-name', cat.name);
                    btn.setAttribute('data-itab-icon', cat.icon || 'grid');
                    btn.title = cat.name;
                    var l = btn.querySelector('.itab-label');
                    var ic = btn.querySelector('.itab-ico');
                    if (l) { l.textContent = cat.name; }
                    if (ic) { ic.innerHTML = catIconSvg(cat.icon || 'grid'); }
                } else if (itabList) {
                    itabList.appendChild(createItabButton(cat));
                    setActiveCat(cat.id, true);
                }
                closeCatEditModal();
                toast(editId ? ('已更新分类「' + cat.name + '」') : ('已新建分类「' + cat.name + '」'));
            }, function () {
                toast('保存失败');
            });
    }

    function deleteCustomCategory(btn) {
        if (!btn) {
            return;
        }
        var cid = btn.getAttribute('data-itab-cat') || '';
        var cname = btn.getAttribute('data-itab-name') || '';
        if (!cid || cid === 'all') {
            return;
        }

        function finishDelete() {
            if (btn.parentNode) {
                btn.parentNode.removeChild(btn);
            }
            currentCells().forEach(function (cell) {
                if (cell.getAttribute('data-cat') === cid) {
                    cell.setAttribute('data-cat', 'all');
                    cell.setAttribute('data-cat-name', '主页');
                }
            });
            if (activeCat === cid) {
                setActiveCat('all', true);
            } else {
                applyFilter();
            }
        }

        if (!canEdit) {
            var st = guestRead();
            st.customCats = st.customCats.filter(function (c) { return c.id !== cid; });
            Object.keys(st.catMap).forEach(function (k) {
                if (st.catMap[k] === cid) {
                    st.catMap[k] = 'all';
                }
            });
            guestWrite(st);
            finishDelete();
            guestNotice('已删除分类「' + cname + '」，站点已归入主页');
            return;
        }

        var data = new FormData();
        data.append('action', 'cat-remove');
        data.append('token', sortToken);
        data.append('id', cid);

        fetch(sortUrl, {method: 'POST', body: data, credentials: 'same-origin'})
            .then(function (r) { return r.json(); })
            .then(function (res) {
                if (!res || res.code !== 1) {
                    toast((res && res.msg) || '删除失败');
                    return;
                }
                finishDelete();
                toast('已删除分类「' + cname + '」，站点已归入主页');
            }, function () {
                toast('删除失败');
            });
    }

    function hideDefaultCategory(btn) {
        if (!btn) {
            return;
        }
        var cid = btn.getAttribute('data-itab-cat') || '';
        var cname = btn.getAttribute('data-itab-name') || '';
        var cicon = btn.getAttribute('data-itab-icon') || 'grid';
        if (!cid || cid === 'all') {
            return;
        }

        function finishHide() {
            if (btn.parentNode) {
                btn.parentNode.removeChild(btn);
            }
            if (!hiddenDefaultCats.some(function (c) { return c.id === cid; })) {
                hiddenDefaultCats.push({id: cid, name: cname, icon: cicon});
            }
            if (activeCat === cid) {
                setActiveCat('all', true);
            }
        }

        if (!canEdit) {
            var st = guestRead();
            if (st.hiddenCats.indexOf(cid) < 0) {
                st.hiddenCats.push(cid);
                guestWrite(st);
            }
            finishHide();
            guestNotice('已隐藏「' + cname + '」，可在新建分类里恢复');
            return;
        }

        var data = new FormData();
        data.append('action', 'cat-hide');
        data.append('token', sortToken);
        data.append('id', cid);
        data.append('hidden', '1');

        fetch(sortUrl, {method: 'POST', body: data, credentials: 'same-origin'})
            .then(function (r) { return r.json(); })
            .then(function (res) {
                if (!res || res.code !== 1) {
                    toast((res && res.msg) || '隐藏失败');
                    return;
                }
                finishHide();
                toast('已隐藏「' + cname + '」，可在新建分类里恢复');
            }, function () {
                toast('隐藏失败');
            });
    }

    function restoreDefaultCategory(cid) {
        var found = null;
        for (var i = 0; i < hiddenDefaultCats.length; i++) {
            if (hiddenDefaultCats[i].id === cid) {
                found = hiddenDefaultCats[i];
                break;
            }
        }
        if (!found) {
            return;
        }

        function finishRestore() {
            hiddenDefaultCats = hiddenDefaultCats.filter(function (c) { return c.id !== cid; });
            if (itabList && !findItabButton(cid)) {
                var newBtn = createItabButton({id: found.id, name: found.name, icon: found.icon, custom: false});
                // 插在所有自定义分类之前
                var firstCustom = itabList.querySelector('[data-itab-custom="1"]');
                if (firstCustom) {
                    itabList.insertBefore(newBtn, firstCustom);
                } else {
                    itabList.appendChild(newBtn);
                }
            }
            paintHiddenRestoreChips();
        }

        if (!canEdit) {
            var st = guestRead();
            st.hiddenCats = st.hiddenCats.filter(function (x) { return x !== cid; });
            guestWrite(st);
            finishRestore();
            guestNotice('已恢复分类「' + found.name + '」');
            return;
        }

        var data = new FormData();
        data.append('action', 'cat-hide');
        data.append('token', sortToken);
        data.append('id', cid);
        data.append('hidden', '0');

        fetch(sortUrl, {method: 'POST', body: data, credentials: 'same-origin'})
            .then(function (r) { return r.json(); })
            .then(function (res) {
                if (!res || res.code !== 1) {
                    toast((res && res.msg) || '恢复失败');
                    return;
                }
                finishRestore();
                toast('已恢复分类「' + found.name + '」');
            }, function () {
                toast('恢复失败');
            });
    }

    function currentCells() {
        return grid ? Array.prototype.slice.call(grid.querySelectorAll('.app-cell')) : [];
    }

    function itabButtons() {
        return itabList ? Array.prototype.slice.call(itabList.querySelectorAll('[data-itab-cat]')) : [];
    }

    function findItabButton(catId) {
        var btns = itabButtons();
        for (var i = 0; i < btns.length; i++) {
            if (btns[i].getAttribute('data-itab-cat') === catId) {
                return btns[i];
            }
        }
        return null;
    }

    var catMoveModal = document.getElementById('cat-move-modal');
    var catMoveSub = document.getElementById('cat-move-sub');
    var catMoveList = document.getElementById('cat-move-list');
    var catMoveCell = null;

    function closeMoveCat() {
        if (catMoveModal) {
            catMoveModal.hidden = true;
        }
        catMoveCell = null;
    }

    function openMoveCat(cell) {
        if (!catMoveModal || !catMoveList || !cell) {
            return;
        }
        var btns = itabButtons();
        if (!btns.length) {
            toast('当前没有可移动的分类');
            return;
        }
        catMoveCell = cell;
        var nameEl = cell.querySelector('.app-name');
        var siteName = nameEl ? nameEl.textContent.trim() : '';
        if (catMoveSub) {
            catMoveSub.textContent = siteName ? ('将「' + siteName + '」移动到：') : '选择目标分类：';
        }
        var curCat = cell.getAttribute('data-cat') || 'all';
        catMoveList.innerHTML = '';

        btns.forEach(function (b) {
            var cid = b.getAttribute('data-itab-cat') || 'all';
            var cname = b.getAttribute('data-itab-name') || b.textContent.trim() || '主页';
            var opt = document.createElement('button');
            opt.type = 'button';
            opt.className = 'cat-move-opt' + (cid === curCat ? ' is-current' : '');
            opt.setAttribute('data-move-cat-id', cid);
            opt.setAttribute('data-move-cat-name', cname);

            var labelSpan = document.createElement('span');
            labelSpan.textContent = cname;
            opt.appendChild(labelSpan);

            if (cid === curCat) {
                var check = document.createElement('span');
                check.className = 'cat-move-opt-check';
                check.textContent = '当前';
                opt.appendChild(check);
            }
            catMoveList.appendChild(opt);
        });

        catMoveModal.hidden = false;
    }

    function applyMovedCat(cell, targetCatId, targetCatName) {
        cell.setAttribute('data-cat', targetCatId);
        cell.setAttribute('data-cat-name', targetCatName);
        applyFilter();
        layoutRefresh();
    }

    function moveCellToCat(cell, targetCatId, targetCatName) {
        if (!cell) {
            return;
        }
        var curCat = cell.getAttribute('data-cat') || 'all';
        if (curCat === targetCatId) {
            closeMoveCat();
            return;
        }

        if (!canEdit) {
            var st = guestRead();
            var key = cellKey(cell);
            st.catMap[key] = targetCatId;
            guestWrite(st);
            applyMovedCat(cell, targetCatId, targetCatName);
            closeMoveCat();
            guestNotice('已移动到「' + targetCatName + '」');
            return;
        }

        var id = cell.getAttribute('data-id');
        if (!id) {
            closeMoveCat();
            return;
        }

        var data = new FormData();
        data.append('action', 'move-cat');
        data.append('token', sortToken);
        data.append('id', id);
        data.append('cat_id', targetCatId);

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '移动失败');
                return;
            }
            applyMovedCat(cell, res.catId || targetCatId, res.catName || targetCatName);
            closeMoveCat();
            toast('已移动到「' + (res.catName || targetCatName) + '」');
        }, function () {
            toast('移动失败');
        });
    }

    if (catMoveModal) {
        catMoveModal.addEventListener('click', function (event) {
            if (event.target.closest('[data-cat-move-close]')) {
                closeMoveCat();
                return;
            }
            var opt = event.target.closest('[data-move-cat-id]');
            if (opt && catMoveCell) {
                moveCellToCat(
                    catMoveCell,
                    opt.getAttribute('data-move-cat-id') || 'all',
                    opt.getAttribute('data-move-cat-name') || '主页'
                );
            }
        });
    }

    function applyFilter() {
        var cells = currentCells();
        var visible = 0;

        cells.forEach(function (cell) {
            var isCard = cell.classList.contains('app-card');
            var isFolder = cell.classList.contains('app-folder');
            var show = true;

            if (activeCat !== 'all') {
                if (isCard || isFolder) {
                    show = false;
                } else {
                    show = (cell.getAttribute('data-cat') || '') === activeCat;
                }
            }

            if (show && keyword && !isFolder) {
                var link = cell.querySelector('.app');
                var text = link ? (link.getAttribute('data-text') || '') : '';
                if (text.indexOf(keyword) === -1) {
                    show = false;
                }
            }

            /* 访客在本机藏起来的格子，别因为搜索/过滤又被翻出来 */
            if (guestHidden[cellKey(cell)]) {
                show = false;
            }

            cell.hidden = !show;

            if (show) {
                visible++;
            }
        });

        if (noResult) {
            noResult.hidden = !(keyword && visible === 0 && cells.length > 0);
        }

        if (catEmptyEl) {
            var showCatEmpty = activeCat !== 'all' && !keyword && visible === 0;
            catEmptyEl.hidden = !showCatEmpty;

            if (showCatEmpty && catEmptyText) {
                var activeBtn = findItabButton(activeCat);
                var catName = activeBtn ? (activeBtn.getAttribute('data-itab-name') || activeBtn.textContent.trim()) : '';
                catEmptyText.textContent = catName ? ('「' + catName + '」分类下暂无站点') : '该分类下暂无站点';
            }
        }
    }

    function setActiveCat(catId, animate) {
        var target = (catId && findItabButton(catId)) ? catId : 'all';
        var changed = target !== activeCat;
        activeCat = target;

        itabButtons().forEach(function (btn) {
            var on = btn.getAttribute('data-itab-cat') === activeCat;
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-selected', on ? 'true' : 'false');
            if (on && animate && btn.scrollIntoView) {
                try {
                    btn.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'});
                } catch (e) {
                    btn.scrollIntoView();
                }
            }
        });

        store('navtab-active-cat', activeCat);
        applyFilter();

        if (animate && changed && grid) {
            grid.classList.remove('is-cat-switching');
            void grid.offsetWidth;
            grid.classList.add('is-cat-switching');
            clearTimeout(grid._catAnimTimer);
            grid._catAnimTimer = setTimeout(function () {
                grid.classList.remove('is-cat-switching');
            }, 240);
        }
    }

    function stepCategory(delta) {
        var btns = itabButtons();
        if (btns.length < 2) {
            return;
        }
        var idx = 0;
        for (var i = 0; i < btns.length; i++) {
            if (btns[i].getAttribute('data-itab-cat') === activeCat) {
                idx = i;
                break;
            }
        }
        var next = Math.max(0, Math.min(btns.length - 1, idx + delta));
        if (next !== idx) {
            setActiveCat(btns[next].getAttribute('data-itab-cat'), true);
        }
    }

    function initItabCategories() {
        if (!itabRail || !itabList) {
            return;
        }

        // 恢复侧栏折叠状态
        if (store('navtab-rail-collapsed') === '1') {
            body.classList.add('is-itab-collapsed');
        }

        var queryCat = '';
        try {
            queryCat = new URLSearchParams(window.location.search).get('cat') || '';
        } catch (e) {
            queryCat = '';
        }
        var savedCat = queryCat || store('navtab-active-cat') || 'all';
        setActiveCat(savedCat, false);

        itabList.addEventListener('click', function (event) {
            var btn = event.target.closest('[data-itab-cat]');
            if (!btn) {
                return;
            }
            setActiveCat(btn.getAttribute('data-itab-cat'), true);
        });

        // 右键侧栏分类：编辑/删除自定义分类，或隐藏默认分类
        if (itabCatMenu) {
            itabList.addEventListener('contextmenu', function (event) {
                var btn = event.target.closest('[data-itab-cat]');
                if (!btn || btn.getAttribute('data-itab-cat') === 'all') {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                closeAllMenus();
                itabCatMenuBtn = btn;
                var isCustom = btn.getAttribute('data-itab-custom') === '1';
                var editItem = itabCatMenu.querySelector('[data-cat-act="edit"]');
                var delItem = itabCatMenu.querySelector('[data-cat-act="delete"]');
                var hideItem = itabCatMenu.querySelector('[data-cat-act="hide"]');
                if (editItem) { editItem.hidden = !isCustom; }
                if (delItem) { delItem.hidden = !isCustom; }
                if (hideItem) { hideItem.hidden = isCustom; }

                itabCatMenu.hidden = false;
                var mw = itabCatMenu.offsetWidth;
                var mh = itabCatMenu.offsetHeight;
                itabCatMenu.style.left = Math.max(12, Math.min(event.clientX, window.innerWidth - mw - 12)) + 'px';
                itabCatMenu.style.top = Math.max(12, Math.min(event.clientY, window.innerHeight - mh - 12)) + 'px';
            });

            itabCatMenu.addEventListener('click', function (event) {
                var hit = event.target.closest('[data-cat-act]');
                var act = hit ? hit.getAttribute('data-cat-act') : '';
                var targetBtn = itabCatMenuBtn;
                closeItabCatMenu();
                if (!act || !targetBtn) {
                    return;
                }
                if (act === 'edit') {
                    openCatEditModal(targetBtn);
                } else if (act === 'delete') {
                    deleteCustomCategory(targetBtn);
                } else if (act === 'hide') {
                    hideDefaultCategory(targetBtn);
                }
            });

            document.addEventListener('click', function (event) {
                if (!itabCatMenu.hidden && !event.target.closest('#itab-cat-menu')) {
                    closeItabCatMenu();
                }
            });
            window.addEventListener('scroll', closeItabCatMenu, {passive: true});
        }

        if (itabCatAdd) {
            itabCatAdd.addEventListener('click', function () {
                openCatEditModal(null);
            });
        }

        if (itabCollapse) {
            itabCollapse.addEventListener('click', function () {
                setRailCollapsed(true);
            });
        }

        if (itabExpand) {
            itabExpand.addEventListener('click', function () {
                setRailCollapsed(false);
            });
        }

        if (catEditModal) {
            catEditModal.addEventListener('click', function (event) {
                if (event.target.closest('[data-cat-edit-close]')) {
                    closeCatEditModal();
                    return;
                }
                var iconBtn = event.target.closest('[data-pick-icon]');
                if (iconBtn) {
                    catEditIconKey = iconBtn.getAttribute('data-pick-icon') || 'grid';
                    paintCatIconPicker();
                    return;
                }
                var restoreBtn = event.target.closest('[data-restore-cat]');
                if (restoreBtn) {
                    restoreDefaultCategory(restoreBtn.getAttribute('data-restore-cat') || '');
                }
            });
        }

        if (catEditForm) {
            catEditForm.addEventListener('submit', function (event) {
                event.preventDefault();
                saveCustomCategory(catEditId, catEditName ? catEditName.value : '', catEditIconKey);
            });
        }

        if (catEmptyAdd) {
            catEmptyAdd.addEventListener('click', function () {
                var addTrigger = document.getElementById('add-btn');
                if (addTrigger) {
                    addTrigger.click();
                }
            });
        }

        if (catEmptyHome) {
            catEmptyHome.addEventListener('click', function () {
                setActiveCat('all', true);
            });
        }

        // 桌面端在左侧分类栏上滚动鼠标滚轮可快速切换分类（iTab 交互体验）
        var lastWheelAt = 0;
        itabRail.addEventListener('wheel', function (event) {
            if (window.innerWidth < 768) {
                return;
            }
            if (itabList.scrollHeight > itabList.clientHeight + 8) {
                return;
            }
            if (Math.abs(event.deltaY) < 6) {
                return;
            }
            event.preventDefault();
            var now = Date.now();
            if (now - lastWheelAt < 220) {
                return;
            }
            lastWheelAt = now;
            stepCategory(event.deltaY > 0 ? 1 : -1);
        }, {passive: false});
    }

    /*
     * 搜索框只负责搜索网页（回车 / 点箭头走当前搜索引擎），不过滤图标。
     * mtab 就是这个行为：输入什么都不会把桌面上的图标藏起来。
     */
    var clearBtn = document.getElementById('search-clear');

    // 有内容才显示右侧的清空按钮
    function syncClear() {
        if (!clearBtn || !input) {
            return;
        }

        clearBtn.hidden = '' === input.value.trim();
    }

    if (input) {
        input.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') {
                input.value = '';
                syncClear();
                input.blur();
            }
        });

        input.addEventListener('input', syncClear);
        syncClear();
    }

    if (clearBtn && input) {
        clearBtn.addEventListener('click', function () {
            input.value = '';
            syncClear();
            input.focus();
        });
    }

    if (form) {
        form.addEventListener('submit', function (event) {
            event.preventDefault();

            var value = input ? input.value.trim() : '';

            if (!value) {
                return;
            }

            if (activeEngine.url) {
                window.location.href = safeHref(activeEngine.url) + encodeURIComponent(value);
            }
        });
    }

    document.addEventListener('keydown', function (event) {
        var tag = (event.target.tagName || '').toLowerCase();
        var typing = tag === 'input' || tag === 'textarea' || event.target.isContentEditable;

        if (event.key === '/' && !typing && input) {
            event.preventDefault();
            input.focus();
        }
    });

    /* ---------- 访客模式：改动只留在这台设备 ---------- */

    /*
     * 没登录的人也能改桌面：加站点、加小组件、改名、藏图标、拖顺序、写备忘录，
     * 但一律只写 localStorage，不碰服务器。照 mtab 的做法：登录后才同步，
     * 登录后以服务器数据为准，所以这份本地记录在 canEdit 为真时整个不生效。
     *
     * 存储结构（键 navtab:guest）：
     *   hide   ['link:12']              本机藏起来的格子
     *   rename {'link:12': '新名字'}     本机改过的名字
     *   note   {'link:12': '...'}       本机写的备忘录
     *   order  ['link:5', 'card:g1']    本机拖出来的顺序
     *   added  [{key, html}]            本机新加的格子（整段 HTML，刷新时原样贴回去）
     *   cards  {'card:7': html}         本机改过配置的卡片（覆盖服务端那一张）
     *   picked [12, 15]                 本机从站库里加过哪些（抽屉里显示「已添加」）
     */
    var GUEST_KEY = 'navtab:guest';
    /* 本机藏起来的 key，applyFilter 要认它，别把藏起来的又显示出来 */
    var guestHidden = Object.create(null);
    /* 本地新增卡片的 id 序号：card:g + 时间戳 + 序号，撞不上服务端的数字 id */
    var guestSeq = 0;

    function guestRead() {
        var out = {
            hide: [], rename: {}, note: {}, order: [],
            added: [], cards: {}, picked: [], folders: [], catMap: {},
            customCats: [], hiddenCats: []
        };
        var raw = store(GUEST_KEY);

        if (!raw) {
            return out;
        }

        try {
            var saved = JSON.parse(raw);

            if (saved && typeof saved === 'object') {
                out.hide = Array.isArray(saved.hide) ? saved.hide : [];
                out.rename = (saved.rename && typeof saved.rename === 'object') ? saved.rename : {};
                out.note = (saved.note && typeof saved.note === 'object') ? saved.note : {};
                out.order = Array.isArray(saved.order) ? saved.order : [];
                out.added = Array.isArray(saved.added) ? saved.added : [];
                out.cards = (saved.cards && typeof saved.cards === 'object') ? saved.cards : {};
                out.picked = Array.isArray(saved.picked) ? saved.picked : [];
                out.folders = Array.isArray(saved.folders) ? saved.folders : [];
                out.catMap = (saved.catMap && typeof saved.catMap === 'object') ? saved.catMap : {};
                out.customCats = Array.isArray(saved.customCats) ? saved.customCats : [];
                out.hiddenCats = Array.isArray(saved.hiddenCats) ? saved.hiddenCats : [];
            }
        } catch (e) {
            /* 存坏了就当没有，别让整个页面挂掉 */
        }

        return out;
    }

    function guestWrite(state) {
        store(GUEST_KEY, JSON.stringify(state));
    }

    /* 格子的唯一键：链接 / 文件夹 / 小组件分三种前缀，跟服务端的 sort 一样区分 */
    function cellKey(cell) {
        if (!cell) {
            return '';
        }

        if (cell.classList.contains('app-folder')) {
            return 'folder:' + (cell.getAttribute('data-folder') || '0');
        }

        if (cell.classList.contains('app-card')) {
            return 'card:' + (cell.getAttribute('data-card') || '0');
        }

        return 'link:' + (cell.getAttribute('data-id') || '0');
    }

    /* 按 key 找格子（key 就是 cellKey 那套格式） */
    function guestFindCell(key) {
        if (!grid || !key) {
            return null;
        }

        var parts = String(key).split(':');
        var attr = 'folder' === parts[0] ? 'data-folder' : ('card' === parts[0] ? 'data-card' : 'data-id');

        /* key 来自 localStorage，拼进 CSS 选择器前先卡白名单：
           带 ] / , / [ 的脏 key 会让 querySelector 抛异常，把整个 guestApply 打断 */
        if (!safeKey(parts[1])) {
            return null;
        }

        return grid.querySelector('.app-cell[' + attr + '="' + parts[1] + '"]');
    }

    function guestCardId() {
        guestSeq += 1;

        return 'g' + Date.now().toString(36) + guestSeq;
    }

    /*
     * 第一次往本机记东西时多提一句。
     * 一个会话只提一次，之后照常报结果，不然每次右键都念一遍太吵。
     */
    function guestNotice(done) {
        var first = false;

        try {
            first = !sessionStorage.getItem('navtab:guest-hint');

            if (first) {
                sessionStorage.setItem('navtab:guest-hint', '1');
            }
        } catch (e) {
            /* 存不了就每次都提 */
            first = true;
        }

        toast(first ? '都记在这台设备上了，登录以后换台电脑也能接着用' : done);
    }

    /*
     * 打开页面先把本机记的东西摆回去：
     * 自己加的格子 → 改过的卡片 → 顺序 → 藏起来 → 改名 → 备忘录
     */
    function guestApply() {
        if (canEdit || !grid) {
            return;
        }

        var st = guestRead();
        var fresh = [];

        /* ① 本机新加的格子：整段 HTML 原样贴回来（key 已经写进 HTML 的 data 属性） */
        st.added.forEach(function (rec) {
            if (!rec || !rec.key || !rec.html || guestFindCell(rec.key)) {
                return;
            }

            var el = htmlToCell(rec.html);

            if (el) {
                grid.appendChild(el);
                fresh.push(el);
            }
        });

        /* 本地文件夹要先画出来，下面的顺序整理才带得上它们 */
        guestPaintFolders();

        /* 贴回来的卡片跟 mountCard 一样要喊一声，记事本那些才会自己初始化 */
        if (fresh.length) {
            try {
                document.dispatchEvent(new CustomEvent('el9:cards-added', {detail: fresh}));
            } catch (e) {}
        }

        /* ② 本机改过配置的卡片：拿存下来的 HTML 换掉服务端那张 */
        Object.keys(st.cards).forEach(function (key) {
            var node = guestFindCell(key);
            var el = st.cards[key] ? htmlToCell(st.cards[key]) : null;

            if (node && el && node.parentNode) {
                node.parentNode.replaceChild(el, node);
            }
        });
        var cells = currentCells();
        var gone = 0;

        if (st.order.length) {
            var rank = {};

            st.order.forEach(function (key, i) {
                rank[key] = i;
            });

            /* 没存过的（比如新加的公共站点）排后面，内部仍按 data-sort */
            cells.sort(function (a, b) {
                var ra = rank[cellKey(a)];
                var rb = rank[cellKey(b)];

                if (ra === undefined) {
                    ra = 1e6 + (parseInt(a.getAttribute('data-sort'), 10) || 0);
                }

                if (rb === undefined) {
                    rb = 1e6 + (parseInt(b.getAttribute('data-sort'), 10) || 0);
                }

                return ra - rb;
            });

            cells.forEach(function (cell) {
                grid.appendChild(cell);
            });
        }

        cells.forEach(function (cell) {
            var key = cellKey(cell);

            if (st.hide.indexOf(key) >= 0) {
                guestHidden[key] = true;
                cell.hidden = true;
                gone++;
            }

            if (st.rename[key]) {
                var nameEl = cell.querySelector('.app-name');

                if (nameEl) {
                    nameEl.textContent = st.rename[key];
                }
            }

            if (typeof st.note[key] === 'string') {
                cell.setAttribute('data-note', st.note[key]);
                cell.classList.toggle('has-note', '' !== st.note[key]);
            }

            if (typeof st.catMap[key] === 'string' && st.catMap[key]) {
                cell.setAttribute('data-cat', st.catMap[key]);
            }
        });

        if (gone) {
            updateTotal(-gone);
        }

        // 恢复访客在本机隐藏的默认分类与新建的自定义分类
        if (itabList) {
            st.hiddenCats.forEach(function (cid) {
                var btn = findItabButton(cid);
                if (btn && btn.getAttribute('data-itab-custom') !== '1') {
                    var cname = btn.getAttribute('data-itab-name') || btn.textContent.trim();
                    var cicon = btn.getAttribute('data-itab-icon') || 'grid';
                    if (!hiddenDefaultCats.some(function (c) { return c.id === cid; })) {
                        hiddenDefaultCats.push({id: cid, name: cname, icon: cicon});
                    }
                    if (btn.parentNode) {
                        btn.parentNode.removeChild(btn);
                    }
                }
            });
            st.customCats.forEach(function (cat) {
                if (cat && cat.id && cat.name && !findItabButton(cat.id)) {
                    itabList.appendChild(createItabButton({
                        id: cat.id,
                        name: cat.name,
                        icon: cat.icon || 'grid',
                        custom: true
                    }));
                }
            });
        }

        applyFilter();
        layoutRefresh();
    }

    function guestRename(cell) {
        var nameEl = cell.querySelector('.app-name');
        var old = nameEl ? nameEl.textContent.trim() : '';

        ask({
            title: '重命名',
            input: true,
            value: old,
            placeholder: '标签名字'
        }).then(function (name) {
            if (null === name) {
                return;
            }

            name = (name || '').trim();

            if ('' === name || name === old) {
                return;
            }

            var key = cellKey(cell);
            var st = guestRead();

            st.rename[key] = name;

            /* 文件夹里的图标改名字，快照也跟着改，不然下次打开弹层还是旧名字 */
            var lid = cell.getAttribute('data-id') || '';

            if (lid) {
                st.folders = (st.folders || []).map(function (f) {
                    (f.items || []).forEach(function (it) {
                        if (String(it.id) === String(lid)) {
                            it.name = name;
                        }
                    });

                    return f;
                });
            }

            guestWrite(st);

            if (lid) {
                guestPaintFolders();
            }

            if (nameEl) {
                nameEl.textContent = name;
            }

            guestNotice('已经改好名字了');
        });
    }

    /* 记下「本机新加了一个格子」：整段 HTML 存起来，刷新时贴回去 */
    function guestAddCell(cell, key) {
        if (!cell || !key) {
            return;
        }

        var st = guestRead();
        var html = cell.outerHTML;

        st.added = st.added.filter(function (one) {
            return one && one.key !== key;
        });
        st.added.push({key: key, html: html});
        guestWrite(st);
    }

    /* 记下「刚从这个站库加过这一条」，下次开抽屉还显示已添加 */
    function guestPick(linkId) {
        var id = parseInt(linkId, 10) || 0;

        if (id <= 0) {
            return;
        }

        var st = guestRead();

        if (st.picked.indexOf(id) === -1) {
            st.picked.push(id);
            guestWrite(st);
        }
    }

    /*
     * 卡片存下来：本机加的进 added，服务端那张被改过的进 cards（覆盖用）。
     * 调用点固定是 mountCard —— 新建、改配置、切尺寸最后都走它。
     */
    function guestRememberCard(cell, oldCell) {
        var key = oldCell ? cellKey(oldCell) : '';
        var id = key ? key.slice(5) : guestCardId();

        /* 新建的发一个本地 id，改过的沿用原来的 id，别让本地记录对不上 */
        cell.setAttribute('data-card', id);

        var newKey = 'card:' + id;
        var st = guestRead();
        var html = cell.outerHTML;
        var found = false;

        st.added = st.added.map(function (one) {
            if (one && one.key === newKey) {
                found = true;

                return {key: newKey, html: html};
            }

            return one;
        });

        if (!found) {
            if (/^card:g/.test(newKey)) {
                st.added.push({key: newKey, html: html});
            } else {
                /* 服务端那张卡片：存一份覆盖，刷新后拿它替换 */
                st.cards[newKey] = html;
            }
        }

        guestWrite(st);
    }

    /* ---------- 访客的本地文件夹 ---------- */

    /*
     * 文件夹本来全靠服务端的 navtab_folders / folder_id，访客没有账号，
     * 就在 localStorage 里另存一份：{id, name, items:[图标快照]}。
     * 打开文件夹时把这份塞进 foldersData，弹层那边一行都不用改。
     */

    function guestFolders() {
        var st = guestRead();

        return Array.isArray(st.folders) ? st.folders : [];
    }

    /* 把本地文件夹写进 foldersData（openFolder 就是从这里读的） */
    function guestSyncFolders() {
        var list = guestRead().folders;

        (Array.isArray(list) ? list : []).forEach(function (f) {
            /* f.id 同样来自本地记录：__proto__ / constructor 之类不能当对象键 */
            if (f && safeKey(f.id)) {
                foldersData[f.id] = {name: f.name || '文件夹', items: f.items || []};
            }
        });
    }

    function guestSaveFolders(list) {
        var st = guestRead();

        st.folders = list;
        guestWrite(st);
        guestSyncFolders();
    }

    /* 一张图标格的快照：进文件夹时存这一份，弹层里 buildApp 直接就能画 */
    function guestItemOf(cell) {
        var nameEl = cell.querySelector('.app-name');
        var img = cell.querySelector('.app-icon img');
        var ico = cell.querySelector('.app-icon');

        return {
            id: cell.getAttribute('data-id') || '',
            name: nameEl ? nameEl.textContent.trim() : '',
            url: cell.getAttribute('data-url') || '',
            desc: '',
            icon: img ? img.src : '',
            hue: ico && ico.style.getPropertyValue('--hue')
                ? ico.style.getPropertyValue('--hue').trim()
                : '220',
            text: ''
        };
    }

    function guestFolderCell(f) {
        var cell = document.createElement('div');

        cell.className = 'app-cell app-folder';
        cell.setAttribute('data-folder', f.id);
        cell.setAttribute('data-name', f.name || '文件夹');
        /* 本地文件夹排在默认内容后面；拖过顺序的由 order 决定 */
        cell.setAttribute('data-sort', '999999');

        var btn = document.createElement('button');
        btn.className = 'folder';
        btn.type = 'button';

        var inner = document.createElement('span');
        inner.className = 'folder-inner';

        var label = document.createElement('span');
        label.className = 'app-name';
        label.textContent = f.name || '文件夹';

        btn.appendChild(inner);
        btn.appendChild(label);
        cell.appendChild(btn);

        fillPreview(inner, f.items || []);

        return cell;
    }

    /* 重画本地文件夹：没建过格的补一格，已有的换掉（预览要跟着变） */
    function guestPaintFolders() {
        guestSyncFolders();

        guestFolders().forEach(function (f) {
            if (!f || !f.id || !grid) {
                return;
            }

            var old = guestFindCell('folder:' + f.id);
            var fresh = guestFolderCell(f);

            if (old && old.parentNode) {
                old.parentNode.replaceChild(fresh, old);
            } else {
                grid.appendChild(fresh);
            }
        });
    }

    function guestCreateFolder() {
        var list = guestFolders();
        var n = list.length + 1;

        var folder = {
            id: guestCardId(),
            name: 1 === n ? '新建文件夹' : '新建文件夹' + n,
            items: []
        };

        list.push(folder);
        guestSaveFolders(list);
        guestPaintFolders();
        applyFilter();
        layoutRefresh();
        guestNotice('文件夹建好了');

        /* 跟登录后的行为一致：建完直接打开，名字在顶部改 */
        openFolder(folder.id);
    }

    function guestRenameFolder(folderId, name) {
        var list = guestFolders();
        var hit = list.filter(function (f) {
            return f.id === folderId;
        })[0];

        if (!hit) {
            return;
        }

        hit.name = name;
        guestSaveFolders(list);
        guestPaintFolders();
        guestNotice('名字改好了');
    }

    /* 删文件夹：里面的图标放回桌面（不是删掉） */
    function guestDeleteFolder(folderCell) {
        var id = folderCell.getAttribute('data-folder');
        var list = guestFolders();
        var hit = list.filter(function (f) {
            return f.id === id;
        })[0];

        list = list.filter(function (f) {
            return f.id !== id;
        });

        var st = guestRead();

        st.folders = list;

        if (hit && Array.isArray(hit.items)) {
            hit.items.forEach(function (it) {
                var key = 'link:' + it.id;

                st.hide = st.hide.filter(function (k) {
                    return k !== key;
                });

                delete guestHidden[key];

                var back = guestFindCell(key);

                if (back) {
                    back.hidden = false;
                }
            });
        }

        guestWrite(st);
        guestSyncFolders();

        if (folderCell.parentNode) {
            folderCell.parentNode.removeChild(folderCell);
        }

        closeFolder();
        applyFilter();
        layoutRefresh();
        guestNotice('文件夹删掉了，里面的图标回到桌面');
    }

    /* 拖进文件夹：图标从桌面收起来，快照进文件夹 */
    function guestIntoFolder(cell, folderCell) {
        if (!cell || !folderCell || !grid) {
            layoutRefresh();
            return;
        }

        var id = folderCell.getAttribute('data-folder');
        var key = cellKey(cell);
        var list = guestFolders();
        var hit = list.filter(function (f) {
            return f.id === id;
        })[0];

        if (!hit) {
            layoutRefresh();
            return;
        }

        hit.items = (hit.items || []).concat([guestItemOf(cell)]);

        var st = guestRead();

        st.folders = list;

        if (st.hide.indexOf(key) === -1) {
            st.hide.push(key);
        }

        guestWrite(st);
        guestSyncFolders();

        guestHidden[key] = true;
        cell.hidden = true;

        applyFilter();
        layoutRefresh();
        guestPaintFolders();
        guestNotice('放进文件夹了');
    }

    /* 从文件夹里拿出来：解掉 hide，图标回桌面 */
    function guestOutOfFolder(wrap) {
        var linkId = wrap ? wrap.getAttribute('data-id') : '';

        if (!linkId || !openedFolderId) {
            return;
        }

        var list = guestFolders();
        var hit = list.filter(function (f) {
            return f.id === openedFolderId;
        })[0];

        if (!hit) {
            return;
        }

        hit.items = (hit.items || []).filter(function (it) {
            return String(it.id) !== String(linkId);
        });

        var st = guestRead();
        var key = 'link:' + linkId;

        st.folders = list;
        st.hide = st.hide.filter(function (k) {
            return k !== key;
        });

        guestWrite(st);
        guestSyncFolders();

        delete guestHidden[key];

        var back = guestFindCell(key);

        if (back) {
            back.hidden = false;
        }

        if (wrap.parentNode) {
            wrap.parentNode.removeChild(wrap);
        }

        guestPaintFolders();
        applyFilter();
        layoutRefresh();
        guestNotice('移回桌面了');
    }

    /* 右键「移除」：访客只是从这台机器上拿掉，公共池一根毛都不动 */
    function guestRemove(cell) {
        var key = cellKey(cell);

        if (!key) {
            return;
        }

        var st = guestRead();
        var inAdded = false;

        /* 自己加的东西直接删掉那条记录；原有的格子只是「藏起来」 */
        st.added = st.added.filter(function (one) {
            if (one && one.key === key) {
                inAdded = true;

                return false;
            }

            return true;
        });

        if (!inAdded && st.hide.indexOf(key) === -1) {
            st.hide.push(key);
        }

        /* 从站库加过的，把「已添加」也撤掉，抽屉里能再点添加 */
        if (0 === key.indexOf('link:')) {
            var linkId = parseInt(key.slice(5), 10) || 0;

            st.picked = st.picked.filter(function (id) {
                return id !== linkId;
            });
        }

        guestWrite(st);

        guestHidden[key] = true;
        cell.hidden = true;
        applyFilter();
        updateTotal(-1);
        guestNotice('已经从你的页面上拿掉了');
    }

    /*
     * 空白处右键「清空本地改动」：
     * 把存在这台设备上的东西（加的书签/组件、本地文件夹、改过的名字和顺序、
     * 记事本里的笔记）一把清掉，然后重新按默认内容加载。
     */
    function guestReset() {
        ask({
            title: '清空本地改动',
            text: '在这台设备上加的书签、组件、文件夹，还有改过的名字和顺序都会清掉，重新按默认内容加载。'
        }).then(function (ok) {
            if (!ok) {
                return;
            }

            try {
                localStorage.removeItem(GUEST_KEY);
                localStorage.removeItem('navtab:guest:memo');
                sessionStorage.removeItem('navtab:guest-hint');
            } catch (e) {
                /* 存不了就随它去 */
            }

            window.location.reload();
        });
    }

    /* ---------- 卡片菜单（事件委托，新加的卡片也能用） ---------- */

    var menu = document.getElementById('app-menu');
    var menuCell = null;

    function closeMenu() {
        if (!menu) {
            return;
        }

        menu.hidden = true;
        menuCell = null;
    }

    /*
     * 右键是「换一个菜单」而不是「叠一个菜单」：
     * 标签 / 文件夹 / 小组件 / 空白区四套菜单，开任何一套之前先把其余的全关掉。
     */
    function closeAllMenus() {
        closeMenu();
        closeCardMenu();
        closeItabCatMenu();

        if (folderMenu) {
            folderMenu.hidden = true;
            folderMenuCell = null;
        }

        if (gridMenu) {
            gridMenu.hidden = true;
        }
    }

    function openMenu(cell, x, y) {
        if (!menu || !cell) {
            return;
        }

        menuCell = cell;
        menu.hidden = false;

        /*
         * 用 offsetWidth 而不是 getBoundingClientRect().width：
         * 菜单是「从 0.06 缩放到 1」的入场动画，刚显示的这一刻 rect 量到的是
         * 缩放后的小尺寸（约 9px），夹边会按错的宽度算 —— 菜单贴着屏幕右缘时
         * 直接被裁掉一截（手机长按菜单就是这么露出去的）。
         * offsetWidth / offsetHeight 量的是布局尺寸，不受 transform 影响。
         */
        var menuW = menu.offsetWidth;
        var menuH = menu.offsetHeight;

        menu.style.left = Math.max(12, Math.min(x, window.innerWidth - menuW - 12)) + 'px';
        menu.style.top = Math.max(12, Math.min(y, window.innerHeight - menuH - 12)) + 'px';

        var edit = menu.querySelector('[data-act="edit"]');

        if (edit) {
            edit.setAttribute('href', cell.getAttribute('data-edit') || '#');
        }
    }

    /*
     * 这套菜单访客也能用（只对普通标签；文件夹和小组件各有自己的菜单）。
     * 访客版本里「编辑」不会渲染、「重命名」换成本地改名，
     * 「移除」只从本机藏起来 —— 见 guestRemove()。
     */
    if (menu && grid) {
        grid.addEventListener('contextmenu', function (event) {
            var cell = event.target.closest('.app-cell');

            if (!cell) {
                return;
            }

            /*
             * 文件夹和小组件各有自己的菜单，这里只管普通标签。
             *
             * 以前没排除：右键小组件会同时弹出「打开/复制链接…」和「布局/删除」两个菜单，
             * 右键文件夹还会调到一个根本不存在的 openFolderMenu()。
             */
            if (cell.classList.contains('app-folder') || cell.classList.contains('app-card')) {
                return;
            }

            event.preventDefault();
            closeAllMenus();

            openMenu(cell, event.clientX, event.clientY);
        });

        document.addEventListener('click', function (event) {
            if (!menu.hidden && !event.target.closest('#app-menu')) {
                closeMenu();
            }
        });

        window.addEventListener('scroll', closeMenu, {passive: true});

        menu.addEventListener('click', function (event) {
            var hit = event.target.closest('[data-act]');
            var action = hit ? hit.getAttribute('data-act') : '';
            var cell = menuCell;

            if (!action || !cell) {
                return;
            }

            if (action === 'open') {
                window.open(safeHref(cell.getAttribute('data-url')), '_blank', 'noopener');
                closeMenu();
            }

            if (action === 'copy') {
                var url = cell.getAttribute('data-url') || '';

                if (navigator.clipboard) {
                    navigator.clipboard.writeText(url).then(function () {
                        toast('已复制链接');
                    }, function () {
                        toast('复制失败，请手动复制');
                    });
                } else {
                    toast('当前浏览器不支持自动复制');
                }

                closeMenu();
            }

            if (action === 'move-cat') {
                closeMenu();
                openMoveCat(cell);
            }

            if (action === 'edit') {
                closeMenu();
            }

            /* 访客专用：改名只改本机显示 */
            if (action === 'rename') {
                closeMenu();
                guestRename(cell);
            }

            if (action === 'note') {
                openNote(cell);
                closeMenu();
            }

            if (action === 'remove') {
                if (canEdit) {
                    removeCell(cell);
                } else {
                    closeMenu();
                    guestRemove(cell);
                }
            }
        });

        /*
         * 手机上根本没有右键，长按 480ms 弹同一个菜单（只给访客）。
         * 手指一动就取消 —— 那是滚动或者拖排序，别抢它们的手势。
         */
        if (!canEdit) {
            var pressTimer = 0;
            var pressCell = null;
            var pressAt = null;

            var cancelPress = function () {
                if (pressTimer) {
                    clearTimeout(pressTimer);
                    pressTimer = 0;
                }

                pressCell = null;
            };

            grid.addEventListener('touchstart', function (event) {
                cancelPress();

                if (1 !== event.touches.length || body.classList.contains('is-sorting')) {
                    return;
                }

                var cell = event.target.closest('.app-cell');

                if (!cell || cell.classList.contains('app-folder') || cell.classList.contains('app-card')) {
                    return;
                }

                var touch = event.touches[0];

                pressAt = {x: touch.clientX, y: touch.clientY};
                pressCell = cell;
                pressTimer = setTimeout(function () {
                    pressTimer = 0;

                    if (!pressCell || !pressAt) {
                        return;
                    }

                    var hit = pressCell;

                    pressCell = null;

                    /* 松手那一下别顺手把链接打开 */
                    var swallow = function (e) {
                        e.preventDefault();
                        e.stopPropagation();
                        document.removeEventListener('click', swallow, true);
                    };

                    document.addEventListener('click', swallow, true);
                    setTimeout(function () {
                        document.removeEventListener('click', swallow, true);
                    }, 900);

                    if (navigator.vibrate) {
                        navigator.vibrate(12);
                    }

                    closeAllMenus();
                    openMenu(hit, pressAt.x, pressAt.y);
                }, 480);
            }, {passive: true});

            grid.addEventListener('touchmove', function (event) {
                if (!pressTimer || !pressAt) {
                    return;
                }

                var touch = event.touches[0];

                if (Math.abs(touch.clientX - pressAt.x) > 8 || Math.abs(touch.clientY - pressAt.y) > 8) {
                    cancelPress();
                }
            }, {passive: true});

            grid.addEventListener('touchend', cancelPress, {passive: true});
            grid.addEventListener('touchcancel', cancelPress, {passive: true});
        }
    }

    /* ---------- 拖拽排序：交给 Sortable（跟 mtab 同一个库） ---------- */

    /*
     * 网格改成正常文档流（CSS Grid）之后，拖拽就能直接用 Sortable 了。
     *
     * 之前是绝对定位 + 自己算格子，只能自研一套 pointer 拖拽：跟手要自己插值、
     * 被挤开的图标要自己算新位置，手感总差一截。现在位置全交给 CSS，
     * 「克隆跟手 + 兄弟元素平滑让位」也全交给库 —— 跟 mtab 走的是同一条路。
     */
    var gridSortable = null;
    var overFolderEl = null;

    function clearDropMark() {
        if (overFolderEl) {
            overFolderEl.classList.remove('is-drop');
            overFolderEl = null;
        }
    }

    /*
     * 拖到文件夹上松手 = 放进这个文件夹。
     *
     * 原来这里调的是一个根本不存在的 moveIntoFolder()，真拖到文件夹上会直接抛
     * ReferenceError：图标既不进文件夹、也没回原位。改成老老实实走 folder-move 接口。
     */
    function dropIntoFolder(cell, folder) {
        /* 访客：文件夹也存本地，直接收进去 */
        if (!canEdit) {
            guestIntoFolder(cell, folder);
            return;
        }

        var linkId = cell.getAttribute('data-id');

        if (!linkId || !folder) {
            layoutRefresh();
            return;
        }

        var data = new FormData();
        data.append('action', 'folder-move');
        data.append('token', sortToken);
        data.append('link_id', linkId);
        data.append('folder_id', folder.getAttribute('data-folder'));

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                /*
                 * 失败不用刷新回滚：onMove 里已经挡掉了占位块，被拖的那格压根没动过。
                 * 以前这里 reload 只是为了「保险」，代价是整页重来、壁纸闪一下。
                 */
                toast((res && res.msg) || '放不进去');
                layoutRefresh();
                return;
            }

            if (cell.parentNode) {
                cell.parentNode.removeChild(cell);
            }

            /* 文件夹那一格的 4 个预览图标要跟着变 —— 服务端把这一格重渲染好了 */
            if (res.folderHtml) {
                replaceTile(folder, res.folderHtml);
            }

            applyFilter();
            layoutRefresh();
            toast('已放进「' + (folder.getAttribute('data-name') || '文件夹') + '」');
        }, function () {
            toast('放不进去');
            layoutRefresh();
        });
    }

    /* 拖完浏览器还会补一次 click，会把链接点开，得吞掉 */
    function blockNextClick() {
        var fn = function (event) {
            event.preventDefault();
            event.stopPropagation();
            document.removeEventListener('click', fn, true);
        };

        document.addEventListener('click', fn, true);
        setTimeout(function () {
            document.removeEventListener('click', fn, true);
        }, 320);
    }

    /*
     * 顺序全由 DOM 决定，不用再算坐标；留着这个名字只是让「增删之后刷一下」
     * 有个统一的落点（现在刷新是免费的，Sortable 自己会认新元素）。
     */
    function layoutRefresh() {
        if (grid) {
            grid.style.height = '';
        }
    }

    if (grid && window.Sortable) {
        gridSortable = new window.Sortable(grid, {
            /* 220ms 跟 mtab 一个节奏：让位看得见，又不拖泥带水 */
            animation: 220,
            easing: 'cubic-bezier(.2, .7, .3, 1)',

            draggable: '.app-cell',

            /*
             * Sortable 默认 ignore: 'a, img' —— 也就是「从链接或图片上按下不算拖」。
             * 我们整块格子就是 <a>，不放开的话只有边缘几像素能拖，等于没法拖。
             */
            ignore: '',

            // 文件夹本来就不参与拖动（点它是打开），保持原行为
            filter: '.app-folder',
            preventOnFilter: false,

            /* 用自绘 clone 跟手：原生 HTML5 拖放会带一张半透明截图，很难看 */
            forceFallback: true,
            fallbackOnBody: true,
            fallbackTolerance: 3,
            fallbackClass: 'app-cell--fallback',

            ghostClass: 'app-cell--ghost',
            chosenClass: 'app-cell--chosen',
            dragClass: 'app-cell--drag',

            onStart: function () {
                body.classList.add('is-sorting');
                closeMenu();
            },

            onMove: function (evt) {
                var over = evt.related && evt.related.closest
                    ? evt.related.closest('.app-folder')
                    : null;

                if (over === overFolderEl) {
                    return;
                }

                clearDropMark();

                if (over && over !== evt.dragged) {
                    overFolderEl = over;
                    over.classList.add('is-drop');
                }

                /*
                 * 悬在文件夹上就别让占位块跑：不然松手时拖着的那个已经插到
                 * 文件夹旁边了，用户看到的高亮和实际落点对不上。
                 */
                if (overFolderEl) {
                    return false;
                }
            },

            onEnd: function (evt) {
                var folder = overFolderEl;

                clearDropMark();
                body.classList.remove('is-sorting');
                blockNextClick();

                if (folder && evt.item !== folder) {
                    dropIntoFolder(evt.item, folder);
                    return;
                }

                // 点了没拖、或被 onMove 拦下 —— 位置没变就不用写库
                if (evt.oldIndex !== evt.newIndex) {
                    saveOrder();
                }
            }
        });
    }

    function saveOrder() {
        // 图标 / 文件夹 / 卡片混排，用 kind:id 区分，后端各存各的 sort
        var items = currentCells().map(function (cell) {
            if (cell.classList.contains('app-folder')) {
                return 'folder:' + cell.getAttribute('data-folder');
            }

            if (cell.classList.contains('app-card')) {
                return 'card:' + (cell.getAttribute('data-card') || '0');
            }

            return 'link:' + cell.getAttribute('data-id');
        }).filter(function (v) {
            return v && v.indexOf(':') > 0;
        });

        if (!items.length) {
            return;
        }

        /* 访客：顺序只记在本机，不发给服务器 */
        if (!canEdit) {
            var st = guestRead();

            st.order = items;
            guestWrite(st);
            guestNotice('顺序记住了');

            return;
        }

        var data = new FormData();
        data.append('action', 'sort');
        data.append('token', sortToken);
        data.append('items', JSON.stringify(items));

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '顺序没保存成功');
            }
        }, function () {
            toast('顺序没保存成功');
        });
    }

    /* 移除一个书签：右键菜单里点「移除」走这里 */
    function updateTotal(delta) {
        var el = document.getElementById('site-total');

        if (!el) {
            return;
        }

        var n = (parseInt(el.getAttribute('data-total'), 10) || 0) + delta;

        if (n < 0) {
            n = 0;
        }

        el.setAttribute('data-total', n);
        el.textContent = n + ' 个站点';
    }

    function removeCell(cell) {
        /* 访客：文件夹里的是「移出文件夹」，桌面上的是「从本机拿掉」 */
        if (!canEdit) {
            if (folderGridEl && folderGridEl.contains(cell)) {
                guestOutOfFolder(cell);
            } else {
                guestRemove(cell);
                cell.hidden = true;
            }

            return;
        }

        var id = cell.getAttribute('data-id');
        var nameEl = cell.querySelector('.app-name');
        var name = nameEl ? nameEl.textContent : '这个站点';

        if (!id) {
            return;
        }

        closeMenu();

        var inFolder = !!folderGridEl && folderGridEl.contains(cell);
        /* 在文件夹里删的，要告诉服务端是哪一个，好把那一格的预览重画 */
        var folderIdOfCell = inFolder ? (openedFolderId || 0) : 0;

        /*
         * 前台移除对谁都是「从我的标签页移走」，池子不动；删公共库去后台。
         * 不弹确认 —— mtab 删标签也是点了就删，靠底下那条 toast 给个反馈。
         */
        (function () {
            var data = new FormData();
            data.append('action', 'remove-site');
            data.append('token', sortToken);
            data.append('id', id);
            data.append('folder_id', String(folderIdOfCell));

            fetch(sortUrl, {
                method: 'POST',
                body: data,
                credentials: 'same-origin'
            }).then(function (res) {
                return res.json();
            }).then(function (res) {
                if (!res || res.code !== 1) {
                    toast((res && res.msg) || '移除失败');
                    return;
                }

                if (cell.parentNode) {
                    cell.parentNode.removeChild(cell);
                }

                libItems = null;

                if (inFolder) {
                    /* 文件夹里删掉一个：桌面那一格的预览要重画，不刷新 */
                    var folderCell = grid && folderIdOfCell > 0
                        ? grid.querySelector('.app-folder[data-folder="' + folderIdOfCell + '"]')
                        : null;

                    if (folderCell && res.folderHtml) {
                        replaceTile(folderCell, res.folderHtml);
                    }

                    applyFilter();
                    updateTotal(-1);
                    layoutRefresh();
                    toast('已移除：' + (res.name || name));
                    return;
                }

                applyFilter();
                updateTotal(-1);
                toast('已移除：' + (res.name || name));
            }, function () {
                toast('移除失败');
            });
        })();
    }

    if (canEdit && grid) {
        // 兜底：图片、链接自带原生拖放，一律拦掉
        grid.addEventListener('dragstart', function (event) {
            event.preventDefault();
        });

    }

    /* ---------- 文件夹 ---------- */

    var folderModal = document.getElementById('folder-modal');
    var folderNameEl = document.getElementById('folder-modal-name');
    var folderGridEl = document.getElementById('folder-modal-grid');
    var folderMenu = document.getElementById('folder-menu');
    var gridMenu = document.getElementById('grid-menu');
    var folderMenuCell = null;
    var foldersData = {};
    var openedFolderId = 0;

    try {
        var folderRaw = document.getElementById('folders-data');
        foldersData = folderRaw ? (JSON.parse(folderRaw.textContent) || {}) : {};
    } catch (e) {
        foldersData = {};
    }

    /**
     * 一个图标（弹层、预览都用它）
     */
    function buildApp(item) {
        var a = document.createElement('a');
        a.className = 'app';
        a.href = safeHref(item.url);
        a.draggable = false;

        if (newTab) {
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
        }

        var ico = document.createElement('span');
        ico.className = 'app-icon' + (item.icon ? '' : ' is-fallback');
        ico.style.setProperty('--hue', item.hue || '220');

        if (item.icon) {
            var img = document.createElement('img');
            img.src = safeImgSrc(item.icon);
            img.alt = '';
            img.loading = 'lazy';
            img.draggable = false;
            img.setAttribute('referrerpolicy', 'no-referrer');
            img.onerror = function () {
                ico.classList.add('is-fallback');
                img.remove();
            };
            ico.appendChild(img);
        }

        var b = document.createElement('b');
        b.textContent = (item.name || '').slice(0, 1);
        ico.appendChild(b);

        var name = document.createElement('span');
        name.className = 'app-name';
        name.textContent = item.name || '';

        a.appendChild(ico);
        a.appendChild(name);

        return a;
    }

    /**
     * 文件夹方块里的 2×2 小预览
     */
    function fillPreview(inner, items) {
        inner.innerHTML = '';

        for (var i = 0; i < 4; i++) {
            var mini = document.createElement('span');
            var it = items[i];

            if (!it) {
                mini.className = 'folder-mini is-empty';
                inner.appendChild(mini);
                continue;
            }

            mini.className = 'folder-mini';

            if (it.icon) {
                var img = document.createElement('img');
                img.src = safeImgSrc(it.icon);
                img.alt = '';
                img.loading = 'lazy';
                img.draggable = false;
                img.onerror = function () {
                    this.remove();
                };
                mini.appendChild(img);
            } else {
                var b = document.createElement('b');
                b.textContent = (it.name || '').slice(0, 1);
                mini.appendChild(b);
            }

            inner.appendChild(mini);
        }
    }

    function buildFolderCell(id, name, items) {
        var cell = document.createElement('div');
        cell.className = 'app-cell app-folder';
        cell.setAttribute('data-folder', id);
        cell.setAttribute('data-name', name);

        var btn = document.createElement('button');
        btn.className = 'folder';
        btn.type = 'button';

        var inner = document.createElement('span');
        inner.className = 'folder-inner';
        fillPreview(inner, items || []);

        var label = document.createElement('span');
        label.className = 'app-name';
        label.textContent = name;

        btn.appendChild(inner);
        btn.appendChild(label);
        cell.appendChild(btn);

        return cell;
    }

    function paintPreview(cell, items) {
        var inner = cell.querySelector('.folder-inner');

        if (inner) {
            fillPreview(inner, items);
        }
    }

    function openFolder(id) {
        if (!folderModal) {
            return;
        }

        var data = foldersData[id] || {name: '', items: []};

        if (folderNameEl) {
            folderNameEl.value = data.name || '文件夹';
        }
        folderGridEl.innerHTML = '';

        if (!data.items.length) {
            var tip = document.createElement('p');
            tip.className = 'folder-modal-empty';
            tip.textContent = '这个文件夹还是空的，把图标拖到文件夹上就放进来了。';
            folderGridEl.appendChild(tip);
        } else {
            data.items.forEach(function (item) {
                var wrap = document.createElement('div');
                wrap.className = 'folder-app';
                wrap.setAttribute('data-id', item.id);
                wrap.setAttribute('data-url', item.url || '');
                /*
                 * 备忘录：右键菜单读的是当前格子上的 data-note。
                 * 文件夹里的格子是这里现生成的，folders-data 不带 note 的话
                 * 打开永远是空的（存得进去、读不出来）。
                 */
                wrap.setAttribute('data-note', item.note || '');
                wrap.setAttribute('data-edit', panelUrl ? panelUrl + '&edit=' + item.id : '');
                wrap.appendChild(buildApp(item));
                folderGridEl.appendChild(wrap);
            });
        }

        openedFolderId = id;
        folderModal.hidden = false;
    }

    function closeFolder() {
        if (folderModal) {
            folderModal.hidden = true;
        }
    }

    /*
     * 点文件夹面板外面（四周空白 / 遮罩）就关掉 —— mtab 就是这个手感。
     * 只认「不在 .folder-modal-box 里面」，所以点面板本身、点图标都不会误关。
     */
    if (folderModal) {
        folderModal.addEventListener('click', function (event) {
            if (!event.target.closest('.folder-modal-box')) {
                closeFolder();
            }
        });
    }

    // Esc 关掉最上层的弹层
    document.addEventListener('keydown', function (event) {
        if ('Escape' !== event.key) {
            return;
        }

        if (cardModal && !cardModal.hidden) {
            closeCardModal();
            return;
        }

        if (folderModal && !folderModal.hidden) {
            closeFolder();
        }
    });

    /* 双击标题改名 */

    function saveFolderName(id, name) {
        if (!canEdit) {
            guestRenameFolder(id, name);

            if (folderNameEl && id === openedFolderId) {
                folderNameEl.value = name;
            }

            return;
        }

        var data = new FormData();
        data.append('action', 'folder-rename');
        data.append('token', sortToken);
        data.append('id', id);
        data.append('name', name);

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '改名失败');
                return;
            }

            if (folderNameEl && id === openedFolderId) {
                folderNameEl.value = res.name;
            }

            if (foldersData[id]) {
                foldersData[id].name = res.name;
            }

            var cell = grid ? grid.querySelector('.app-folder[data-folder="' + id + '"]') : null;

            if (cell) {
                cell.setAttribute('data-name', res.name);

                var label = cell.querySelector('.app-name');

                if (label) {
                    label.textContent = res.name;
                }
            }

            toast('已改名：' + res.name);
        }, function () {
            toast('改名失败');
        });
    }

    /*
     * 名字直接在顶部改（跟 mtab 一样：标题就是一个输入框）。
     * 回车 / 失焦保存，Esc 撤回；空名字不提交（后端也不收）。
     */
    if (folderNameEl) {
        var folderNameOld = '';

        folderNameEl.addEventListener('focus', function () {
            folderNameOld = folderNameEl.value;
            folderNameEl.select();
        });

        folderNameEl.addEventListener('keydown', function (event) {
            if ('Enter' === event.key) {
                event.preventDefault();
                folderNameEl.blur();
            } else if ('Escape' === event.key) {
                event.preventDefault();
                event.stopPropagation();
                folderNameEl.value = folderNameOld;
                folderNameEl.blur();
            }
        });

        folderNameEl.addEventListener('blur', function () {
            var name = folderNameEl.value.trim();

            if (!openedFolderId) {
                return;
            }

            if ('' === name) {
                folderNameEl.value = folderNameOld;
                return;
            }

            if (name !== folderNameOld) {
                saveFolderName(openedFolderId, name);
            }
        });
    }

    /* ---------- 新建 / 改名 / 删除文件夹 ---------- */

    function folderPost(action, fields) {
        var data = new FormData();
        data.append('action', action);
        data.append('token', sortToken);

        Object.keys(fields || {}).forEach(function (k) {
            data.append(k, fields[k]);
        });

        return fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        });
    }

    /* 默认名：新建文件夹 / 新建文件夹 2 / 3…（跟系统里新建文件夹一个习惯） */
    function nextFolderName() {
        var base = '新建文件夹';
        var used = {};

        [].forEach.call(grid ? grid.querySelectorAll('.app-folder') : [], function (cell) {
            used[(cell.getAttribute('data-name') || '').trim()] = 1;
        });

        if (!used[base]) {
            return base;
        }

        for (var i = 2; i < 100; i++) {
            if (!used[base + ' ' + i]) {
                return base + ' ' + i;
            }
        }

        return base + ' ' + Date.now().toString().slice(-4);
    }

    /**
     * 新建文件夹：跟 mtab 一样「先建出来，再在里面改名」
     *
     * 不弹输入框，默认名「新建文件夹」，重名自动加序号；
     * 建好直接打开，名字输入框已经聚焦全选，想改直接打字。
     */
    function createFolder(name) {
        if (!grid) {
            return;
        }

        folderPost('folder-new', {name: name}).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '建文件夹失败');
                return;
            }

            foldersData[res.id] = {name: res.name, items: []};

            var cell = buildFolderCell(res.id, res.name, []);
            grid.appendChild(cell);

            if (typeof layoutRefresh === 'function') {
                layoutRefresh();
            }

            openFolder(res.id);

            if (folderNameEl) {
                // 光把光标放进去就行，全选会把名字整段涂蓝，看着像选错了
                folderNameEl.focus();
                folderNameEl.setSelectionRange(folderNameEl.value.length, folderNameEl.value.length);
            }
        }, function () {
            toast('建文件夹失败');
        });
    }

    /* 右键「重命名」走这里：抽屉里的输入框是主入口，这里只是快捷方式 */
    function renameFolder(cell, name) {
        var id = parseInt(cell.getAttribute('data-folder'), 10) || 0;

        if (id > 0) {
            saveFolderName(id, name);
        }
    }

    function deleteFolder(cell) {
        if (!canEdit) {
            guestDeleteFolder(cell);
            return;
        }

        var id = parseInt(cell.getAttribute('data-folder'), 10) || 0;

        if (id <= 0) {
            return;
        }

        folderPost('folder-remove', {id: id}).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '删除失败');
                return;
            }

            /*
             * 里面的图标后端已经放回桌面了，接口连渲染好的 HTML 一起返回，
             * 这里按 data-sort 一个个插回去 —— 顺序由数据决定，不会排乱。
             */
            (res.tiles || []).forEach(function (html) {
                insertTileBySort(htmlToCell(html));
            });

            if (cell.parentNode) {
                cell.parentNode.removeChild(cell);
            }

            applyFilter();
            layoutRefresh();
            toast((res.count || 0) > 0
                ? '已删除，' + res.count + ' 个站点回到桌面'
                : '已删除');
        }, function () {
            toast('删除失败');
        });
    }

    /* 文件夹内拖拽排序 + 拖出面板＝移回桌面 */

    var folderSortable = null;

    function pointInside(el, x, y, pad) {
        var r = el.getBoundingClientRect();
        pad = pad || 0;

        return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    }

    function folderPanel() {
        return folderGridEl ? folderGridEl.closest('.folder-modal-panel') : null;
    }

    function saveFolderOrder() {
        if (!openedFolderId || !folderGridEl) {
            return;
        }

        var ids = Array.prototype.slice.call(folderGridEl.querySelectorAll('.folder-app'))
            .map(function (w) {
                return w.getAttribute('data-id');
            });

        if (!ids.length) {
            return;
        }

        var data = new FormData();
        data.append('action', 'folder-sort');
        data.append('token', sortToken);
        data.append('folder_id', openedFolderId);
        data.append('ids', JSON.stringify(ids));

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast('顺序没保存成功');
            }
        }, function () {
            toast('顺序没保存成功');
        });
    }

    if (folderGridEl) {
        // 文件夹里的图标右键菜单跟桌面上一样
        folderGridEl.addEventListener('contextmenu', function (event) {
            var wrap = event.target.closest('.folder-app');

            if (!wrap) {
                return;
            }

            event.preventDefault();
            closeMenu();
            openMenu(wrap, event.clientX, event.clientY);
        });
    }

    /*
     * 文件夹内拖拽：用 Sortable（mtab 的依赖，见 assets/sortable.js）。
     * 跟手、插队、被挤开的那段动画都由库算 —— 之前自己拼 transform，
     * 图标一换格子基准就变了，「一下跳好远」就是那么来的。
     */
    function removeFromFolder(linkId) {
        var data = new FormData();
        data.append('action', 'folder-move');
        data.append('token', sortToken);
        data.append('link_id', linkId);
        data.append('folder_id', '0');

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '移不出来');
                return;
            }

            /* 文件夹面板里摘掉这一条 */
            var wrap = folderGridEl
                ? folderGridEl.querySelector('.folder-app[data-id="' + linkId + '"]')
                : null;

            if (wrap && wrap.parentNode) {
                wrap.parentNode.removeChild(wrap);
            }

            /* 桌面按 data-sort 插回去，跟原来的顺序一致 */
            if (res.itemHtml) {
                insertTileBySort(htmlToCell(res.itemHtml));
            }

            /* 文件夹那一格的预览少了一个图标 */
            var folderCell = openedFolderId > 0 && grid
                ? grid.querySelector('.app-folder[data-folder="' + openedFolderId + '"]')
                : null;

            if (folderCell && res.folderHtml) {
                replaceTile(folderCell, res.folderHtml);
            }

            applyFilter();
            layoutRefresh();
            toast('已移回桌面');
        }, function () {
            toast('移不出来');
        });
    }

    if (folderGridEl && canEdit && window.Sortable) {
        folderSortable = new window.Sortable(folderGridEl, {
            animation: 200,
            easing: 'cubic-bezier(.2, .7, .3, 1)',
            draggable: '.folder-app',
            // 用自绘 clone 跟手：原生 HTML5 拖放在容器里会切图，
            // 顺带把手机端也算上（原生拖放在移动端根本不动）
            forceFallback: true,
            fallbackOnBody: true,
            fallbackTolerance: 3,
            ghostClass: 'folder-app--ghost',
            chosenClass: 'folder-app--chosen',
            dragClass: 'folder-app--drag',
            onEnd: function (evt) {
                // 拖完浏览器还会补一次 click，会把链接点开，得吞掉
                var blockClick = function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    document.removeEventListener('click', blockClick, true);
                };

                document.addEventListener('click', blockClick, true);
                setTimeout(function () {
                    document.removeEventListener('click', blockClick, true);
                }, 320);

                var panel = folderPanel();
                var oe = evt.originalEvent || {};
                var x = typeof oe.clientX === 'number' ? oe.clientX : null;
                var y = typeof oe.clientY === 'number' ? oe.clientY : null;

                // 松手落在面板外 = 从文件夹里移出去
                if (panel && null !== x && !pointInside(panel, x, y, 28)) {
                    removeFromFolder(evt.item.getAttribute('data-id'));
                    return;
                }

                saveFolderOrder();
            }
        });
    }

    /*
     * 文件夹 / 卡片的点击 + 空白处右键（新建文件夹）
     *
     * 用 capture 挂在 document 上：拖拽结束时有个 blockClick 会吞掉冒泡阶段的 click，
     * 挂在 grid 上会被它截断，点文件夹和右键空白都会失灵。
     */

    if (grid) {
        document.addEventListener('click', function (event) {
            if (!event.target.closest) {
                return;
            }

            var folderCell = event.target.closest('.app-folder');

            if (folderCell) {
                event.preventDefault();
                openFolder(folderCell.getAttribute('data-folder'));
                return;
            }

            var cardCell = event.target.closest('.app-card');

            if (cardCell) {
                // 名字那行留给双击改名，别顺带把配置弹窗也打开
                if (event.target.closest('.app-name')) {
                    return;
                }

                event.preventDefault();

                if ('calendar' === cardCell.getAttribute('data-type')) {
                    calOpen();
                    return;
                }

                if ('amount' === cardCell.getAttribute('data-type')) {
                    if (window.el9AmountOpen) {
                        window.el9AmountOpen(cardCell);
                    }
                    return;
                }

                /*
                 * 今天吃什么：卡片上的「开始」按钮自己滚菜名，别顺带把窗口打开；
                 * 点卡片别处（图标、标题、菜名）才开窗口。
                 */
                if ('food' === cardCell.getAttribute('data-type')) {
                    if (event.target.closest('[data-role="roll"]')) {
                        return;
                    }

                    if (window.el9FoodOpen) {
                        window.el9FoodOpen(cardCell);
                    }
                    return;
                }


                if ('devtools' === cardCell.getAttribute('data-type')) {
                    if (window.el9DevOpen) {
                        window.el9DevOpen(cardCell);
                    }
                    return;
                }

                if ('image' === cardCell.getAttribute('data-type')) {
                    if (window.el9ImageOpen) {
                        window.el9ImageOpen(cardCell);
                    }
                    return;
                }

                /*
                 * 记事本：卡片上那颗眼睛只管打码标题，不打开窗口；
                 * 点蓝头或标题行才打开。
                 */
                if ('note' === cardCell.getAttribute('data-type')) {
                    if (event.target.closest('[data-role="eye"]')) {
                        return;
                    }

                    if (window.el9NoteOpen) {
                        window.el9NoteOpen(cardCell);
                    }
                    return;
                }

                /*
                 * 扩展下载：开的是自己的说明面板，不是纪念日那个编辑框。
                 * 以前没这个分支，会一路落到下面的 openCardModal() —— 那是纪念日的配置面板，
                 * 所以点这张卡会莫名其妙弹出「纪念日」。
                 */
                if ('game2048' === cardCell.getAttribute('data-type')) {
                    if (window.el9Game2048Open) {
                        window.el9Game2048Open();
                    }
                    return;
                }

                if ('sweeper' === cardCell.getAttribute('data-type')) {
                    if (window.el9SweeperOpen) {
                        window.el9SweeperOpen();
                    }
                    return;
                }

                /* 打砖块：跟扫雷一样，卡片只是入口，玩在弹窗里 */
                if ('breakout' === cardCell.getAttribute('data-type')) {
                    if (window.el9BreakoutOpen) {
                        window.el9BreakoutOpen();
                    }
                    return;
                }

                if ('conv' === cardCell.getAttribute('data-type')) {
                    if (window.el9ConvOpen) {
                        window.el9ConvOpen();
                    }
                    return;
                }

                if ('calc' === cardCell.getAttribute('data-type')) {
                    if (window.el9CalcOpen) {
                        window.el9CalcOpen();
                    }
                    return;
                }

                if ('ext' === cardCell.getAttribute('data-type')) {
                    if (window.el9ExtOpen) {
                        window.el9ExtOpen(cardCell);
                    }
                    return;
                }

                if ('todo' === cardCell.getAttribute('data-type')) {
                    if (window.el9TodoOpen) {
                        window.el9TodoOpen();
                    }
                    return;
                }

                if ('pomodoro' === cardCell.getAttribute('data-type')) {
                    if (window.el9PomodoroOpen) { window.el9PomodoroOpen(); }
                    return;
                }

                if ('qrcode' === cardCell.getAttribute('data-type')) {
                    if (window.el9QrcodeOpen) { window.el9QrcodeOpen(); }
                    return;
                }

                if ('password' === cardCell.getAttribute('data-type')) {
                    if (window.el9PasswordOpen) { window.el9PasswordOpen(); }
                    return;
                }

                if ('palette' === cardCell.getAttribute('data-type')) {
                    if (window.el9PaletteOpen) { window.el9PaletteOpen(); }
                    return;
                }

                if ('worldclock' === cardCell.getAttribute('data-type')) {
                    if (window.el9WorldclockOpen) { window.el9WorldclockOpen(); }
                    return;
                }

                if ('markdown' === cardCell.getAttribute('data-type')) {
                    if (window.el9MarkdownOpen) { window.el9MarkdownOpen(); }
                    return;
                }

                /* 倒数时间：点卡片开自己的配置面板（不是纪念日那个） */
                if ('countdown' === cardCell.getAttribute('data-type')) {
                    if (window.el9CountdownOpen) {
                        window.el9CountdownOpen(cardCell);
                    }
                    return;
                }

                openCardModal(cardCell);
            }
        }, true);
    }

    function placeMenu(el, x, y) {
        el.hidden = false;

        /* 同上：入场动画是缩放的，rect 量到的是缩放后的小尺寸，夹边要用 offsetWidth */
        var w = el.offsetWidth;
        var h = el.offsetHeight;

        el.style.left = Math.max(12, Math.min(x, window.innerWidth - w - 12)) + 'px';
        el.style.top = Math.max(12, Math.min(y, window.innerHeight - h - 12)) + 'px';
    }

    if (grid && gridMenu) {
        // 空白处右键：新建文件夹。挂在 document 上，页面底部那片空白也算
        document.addEventListener('contextmenu', function (event) {
            if (!event.target.closest) {
                return;
            }

            /*
             * 弹层里右键不该冒出新菜单，也别让浏览器菜单盖上来。
             *
             * `.cal-sheet` 必须写全：13 个小组件弹层用的都是这个类名，
             * 而 `.sheet` 是另一套（ask/note/wp/look 模态框）的独立 token，
             * 两个名字不通用。漏了它，弹层内右键会一路冒泡到 document，
             * 在扫雷棋盘上插个旗都能弹出「新建文件夹 / 添加书签」。
             */
            if (event.target.closest('.folder-modal, .card-modal, .sheet, .cal-sheet')) {
                event.preventDefault();
                return;
            }

            // 卡片、文件夹、抽屉、菜单自己有自己的右键
            if (event.target.closest('.app-cell, #drawer, .app-menu, #itab-rail, #itab-expand, .cat-move-modal, header, footer')) {
                return;
            }

            event.preventDefault();
            closeMenu();

            if (folderMenu) {
                folderMenu.hidden = true;
            }

            placeMenu(gridMenu, event.clientX, event.clientY);
        });

        document.addEventListener('click', function (event) {
            if (!gridMenu.hidden && !event.target.closest('#grid-menu')) {
                gridMenu.hidden = true;
            }
        });

        gridMenu.addEventListener('click', function (event) {
            var hit = event.target.closest('[data-act]');
            var act = hit ? hit.getAttribute('data-act') : '';

            // 壁纸那一行右侧的小图标是「随机换一张」
            if ('wallpaper-random' === act) {
                gridMenu.hidden = true;
                randomWallpaper();
                return;
            }

            if ('wallpaper' === act) {
                gridMenu.hidden = true;
                openWallpaper();
                return;
            }

            if ('look' === act) {
                gridMenu.hidden = true;
                openLook();
                return;
            }

            if ('add-link' === act) {
                gridMenu.hidden = true;
                openDrawer('online');
                return;
            }

            if ('add-widget' === act) {
                gridMenu.hidden = true;
                openDrawer('widget');
                return;
            }

            if ('reset-guest' === act) {
                gridMenu.hidden = true;
                guestReset();
                return;
            }

            if ('new-folder' !== act) {
                return;
            }

            gridMenu.hidden = true;

            /*
             * 跟 mtab 一样不弹输入框：直接建一个「新建文件夹」，建完就打开，
             * 名字在抽屉顶部改（重名自动加序号）。
             */
            if (!canEdit) {
                guestCreateFolder();
                return;
            }

            createFolder(nextFolderName());
        });
    }

    if (grid && folderMenu) {
        // 文件夹右键：重命名 / 删除（访客的改动只记本机）
        grid.addEventListener('contextmenu', function (event) {
            var folderCell = event.target.closest('.app-folder');

            if (!folderCell) {
                return;
            }

            event.preventDefault();
            closeAllMenus();

            folderMenuCell = folderCell;
            placeMenu(folderMenu, event.clientX, event.clientY);
        });

        document.addEventListener('click', function (event) {
            if (!folderMenu.hidden && !event.target.closest('#folder-menu')) {
                folderMenu.hidden = true;
                folderMenuCell = null;
            }
        });

        folderMenu.addEventListener('click', function (event) {
            var hit = event.target.closest('[data-act]');
            var act = hit ? hit.getAttribute('data-act') : '';
            var cell = folderMenuCell;

            folderMenu.hidden = true;
            folderMenuCell = null;

            if (!act || !cell) {
                return;
            }

            if ('open-folder' === act) {
                var btn = cell.querySelector('.folder');

                if (btn) {
                    btn.click();
                }

                return;
            }

            if ('rename' === act) {
                var oldName = cell.getAttribute('data-name') || '';

                ask({
                    title: '重命名文件夹',
                    input: true,
                    value: oldName,
                    placeholder: '文件夹名称'
                }).then(function (name) {
                    if (null === name) {
                        return;
                    }

                    name = (name || '').trim();

                    if ('' !== name && name !== oldName) {
                        renameFolder(cell, name);
                    }
                });

                return;
            }

            if ('delete' === act) {
                /*
                 * 不再弹确认：里面的图标后端会原样放回桌面，删了不丢东西，
                 * 每次都问一遍太吵（老卢 1.7.0）。
                 */
                deleteFolder(cell);
            }
        });
    }

    /* ---------- 通用弹窗（替代原生 confirm / prompt，原生那个会贴在窗口顶上） ---------- */

    var askModal = document.getElementById('ask-modal');
    var askTitleEl = document.getElementById('ask-title');
    var askTextEl = document.getElementById('ask-text');
    var askInputEl = document.getElementById('ask-input');
    var askResolve = null;

    function closeAsk(value) {
        if (!askModal) {
            return;
        }

        askModal.hidden = true;

        var done = askResolve;
        askResolve = null;

        if (done) {
            done(value);
        }
    }

    /**
     * 居中弹窗
     *
     * @param {Object} opts {title, text, input, value, placeholder}
     * @return {Promise} 取消 = null，确认 = true 或输入的文本
     */
    function ask(opts) {
        opts = opts || {};

        return new Promise(function (resolve) {
            if (!askModal) {
                resolve(true);
                return;
            }

            closeFolder();

            askTitleEl.textContent = opts.title || '';
            askTextEl.textContent = opts.text || '';

            if (opts.input) {
                askInputEl.hidden = false;
                askInputEl.value = opts.value || '';
                askInputEl.placeholder = opts.placeholder || '';
            } else {
                askInputEl.hidden = true;
                askInputEl.value = '';
            }

            askResolve = resolve;
            askModal.hidden = false;

            setTimeout(function () {
                if (opts.input) {
                    askInputEl.focus();
                    askInputEl.select();
                }
            }, 30);
        });
    }

    if (askModal) {
        askModal.addEventListener('click', function (event) {
            if (event.target.closest('[data-ask-close]')) {
                closeAsk(null);
            } else if (event.target.closest('[data-ask-ok]')) {
                closeAsk(askInputEl.hidden ? true : askInputEl.value.trim());
            }
        });

        askInputEl.addEventListener('keydown', function (event) {
            if ('Enter' === event.key) {
                event.preventDefault();
                closeAsk(askInputEl.value.trim());
            } else if ('Escape' === event.key) {
                event.preventDefault();
                event.stopPropagation();
                closeAsk(null);
            }
        });
    }

    /* ---------- 备忘录：只自己可见，跟着 pick 走 ---------- */

    var noteModal = document.getElementById('note-modal');
    var noteTitleEl = document.getElementById('note-title');
    var noteTextEl = document.getElementById('note-text');
    var noteCountEl = document.getElementById('note-count');
    var noteCell = null;

    /*
     * 文件夹里的备注写完要同步回 foldersData。
     *
     * 弹层每次打开都按这份快照重建 DOM，不同步的话：写完关掉、再打开，
     * 刚写的内容又变空了（读的还是页面加载时那份旧的）。
     */
    function syncFolderNote(cell, text) {
        if (!folderGridEl || !folderGridEl.contains(cell)) {
            return;
        }

        var id = String(cell.getAttribute('data-id') || '');

        if (!id) {
            return;
        }

        Object.keys(foldersData).forEach(function (fid) {
            (foldersData[fid].items || []).forEach(function (it) {
                if (String(it.id) === id) {
                    it.note = text;
                }
            });
        });
    }

    function openNote(cell) {
        if (!noteModal) {
            return;
        }

        noteCell = cell;

        var nameEl = cell.querySelector('.app-name');
        var name = nameEl ? nameEl.textContent.trim() : '';

        noteTitleEl.textContent = '' === name ? '备忘录' : '备忘录 - ' + name;
        noteTextEl.value = cell.getAttribute('data-note') || '';
        syncNoteCount();
        noteModal.hidden = false;

        setTimeout(function () {
            noteTextEl.focus();
        }, 30);
    }

    function syncNoteCount() {
        if (noteCountEl && noteTextEl) {
            noteCountEl.textContent = noteTextEl.value.length + '/' + noteTextEl.maxLength;
        }
    }

    function closeNote() {
        if (noteModal) {
            noteModal.hidden = true;
        }

        noteCell = null;
    }

    if (noteTextEl) {
        noteTextEl.addEventListener('input', syncNoteCount);
    }

    if (noteModal) {
        noteModal.addEventListener('click', function (event) {
            if (event.target.closest('[data-note-close]')) {
                closeNote();
                return;
            }

            if (!event.target.closest('[data-note-save]') || !noteCell) {
                return;
            }

            var cell = noteCell;
            var text = noteTextEl.value.trim();

            /* 访客：备忘录只记在本机，不走服务器 */
            if (!canEdit) {
                var gKey = cellKey(cell);
                var gSt = guestRead();

                if ('' === text) {
                    delete gSt.note[gKey];
                } else {
                    gSt.note[gKey] = text;
                }

                guestWrite(gSt);

                cell.setAttribute('data-note', text);
                cell.classList.toggle('has-note', '' !== text);
                syncFolderNote(cell, text);
                closeNote();
                guestNotice('' === text ? '备忘录清空了' : '备忘录存好了');

                return;
            }

            var data = new FormData();
            data.append('action', 'note-save');
            data.append('token', sortToken);
            data.append('link_id', cell.getAttribute('data-id'));
            data.append('note', text);

            fetch(sortUrl, {
                method: 'POST',
                body: data,
                credentials: 'same-origin'
            }).then(function (res) {
                return res.json();
            }).then(function (res) {
                if (!res || res.code !== 1) {
                    toast((res && res.msg) || '保存失败');
                    return;
                }

                cell.setAttribute('data-note', text);
                cell.classList.toggle('has-note', '' !== text);
                syncFolderNote(cell, text);
                closeNote();
                toast('' === text ? '备忘录已清空' : '备忘录已保存');
            }, function () {
                toast('保存失败');
            });
        });
    }

    /* ---------- 小组件卡片：点一下能改 ---------- */

    /* ---------- 纪念日：编辑面板 ---------- */

    var cardModal = document.getElementById('card-modal');
    var cfId = document.getElementById('cf-id');
    var cfTitle = document.getElementById('cf-title');
    var cfKicker = document.getElementById('cf-kicker');
    var cfDate = document.getElementById('cf-date');
    var cfRepeat = document.getElementById('cf-repeat');
    var cfFont = document.getElementById('cf-font');
    var cfCalMode = document.getElementById('cf-calmode');
    var cfTpl = document.getElementById('cf-tpl');
    var cfDateVal = '';   /* 起始时间的实际值；#cf-date 是按钮不是 input 了 */
    var cfCalIsLunar = 0; /* 0 公历 / 1 农历 */
    var tplIndex = 0;
    var cfCal = null;
    var cfCalMask = document.querySelector('[data-cf-cal-mask]');

    /*
     * 宽松解析手输的日期：2026-11-14 / 2026/11/14 / 2026.11.14 / 2026年11月14日
     * / 20261114 / 11-14（补今年）。返回 YYYY-MM-DD，认不出来回 ''。
     *
     * 以前起始时间只能点日历翻，翻到去年得点十几次月份箭头 —— 老卢要能直接敲。
     */
    function cfParseDate(raw) {
        var s = String(raw || '').trim();

        if (!s) { return ''; }

        var m = /^(\d{4})\s*[-\/\.年]\s*(\d{1,2})\s*[-\/\.月]\s*(\d{1,2})\s*日?$/.exec(s);

        if (!m) {
            m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
        }

        if (!m) {
            /* 只写了月日：补今年 */
            var md = /^(\d{1,2})\s*[-\/\.月]\s*(\d{1,2})\s*日?$/.exec(s);

            if (!md) { return ''; }

            m = [s, String(new Date().getFullYear()), md[1], md[2]];
        }

        var y = parseInt(m[1], 10);
        var mo = parseInt(m[2], 10);
        var d = parseInt(m[3], 10);

        if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) { return ''; }

        var dt = new Date(y, mo - 1, d);

        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) {
            return '';
        }

        return y + '-' + (mo < 10 ? '0' + mo : mo) + '-' + (d < 10 ? '0' + d : d);
    }

    function paintCfDate() {
        if (!cfDate) { return; }

        var d = window.el9Calendar ? el9Calendar.parse(cfDateVal) : null;

        /* 正在输入时别回写，不然打到一半就被规范化覆盖了 */
        if (document.activeElement !== cfDate) {
            cfDate.value = cfDateVal;
        }

        if (cfDate.parentNode) {
            cfDate.parentNode.classList.toggle('is-empty', !d);
        }
    }
    var cfColorEl = document.getElementById('cf-color');
    var cfBgEl = document.getElementById('cf-bg');
    var cfBgMode = document.getElementById('cf-bgmode');
    var cfBgImg = document.getElementById('cf-bgimg');
    var cfShade = document.getElementById('cf-shade');
    var cfPreview = document.getElementById('cf-preview');
    var cfPreviewName = document.getElementById('cf-preview-name');
    var cfPreviewDate = document.getElementById('cf-preview-date');

    var cardCell = null;
    var cardBg = '#2f3336';
    var cardColor = '#ffffff';
    /* 当前色是不是从取色器来的：色板里有「临时补进来的旧值」，光靠 indexOf 判断会高亮两个 */
    var textCustom = false;
    var bgCustom = false;
    var cardMode = 'color';

    /* 文字颜色（末尾那颗彩虹是自定义取色，见 paintTextColors） */
    var TEXT_COLORS = ['#ffffff', '#0f1419', '#2563eb', '#8b5cf6', '#22c55e', '#f59e0b', '#ef4444'];

    /*
     * 主题色：照截图收成九个常用色（白 / 深黑 / 深灰 / 蓝 / 紫 / 绿 / 橙 / 红 / 粉），
     * 末尾那颗彩虹是自定义取色。
     *
     * 老卡片可能是 17 色时代任一个值 —— 不在表里就打开时临时插到最前
     * （见 paintBg），不然色板上没有一个是亮的，看着像没配过颜色。
     */
    var BG_COLORS = [
        '#ffffff', '#0f172a', '#1e293b', '#2563eb', '#7c3aed',
        '#22c55e', '#f59e0b', '#ef4444', '#f472b6'
    ];

    /* 老数据存的是 g1~g6 渐变，打开时换成同色系的纯色 */
    var LEGACY_BG = {
        g1: '#2f6bff', g2: '#5d4ade', g3: '#cf3f68',
        g4: '#b8862a', g5: '#1e8a5c', g6: '#7b3fa0'
    };

    function cardDays(date) {
        if (!date) {
            return null;
        }

        var p = date.split('-');
        var target = new Date(+p[0], +p[1] - 1, +p[2]);
        var now = new Date();
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        return Math.round((target - today) / 86400000);
    }

    function paintTextColors() {
        if (!cfColorEl) {
            return;
        }

        cfColorEl.innerHTML = '';

        var list = TEXT_COLORS.slice();

        if (cardColor && list.indexOf(cardColor) === -1) {
            list.unshift(cardColor);
        }

        list.forEach(function (color) {
            var dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'cm-dot' + (color === cardColor ? ' is-active' : '');
            dot.style.background = color;

            // 白块上打勾要看得见
            dot.style.color = color === '#ffffff' ? '#0f1419' : '#fff';

            dot.addEventListener('click', function () {
                cardColor = color;
                textCustom = false;
                paintTextColors();
                paintPreview();
            });

            cfColorEl.appendChild(dot);
        });

        // 自定义：色块里塞一个原生取色器
        var custom = document.createElement('label');
        custom.className = 'cm-dot is-custom' + (textCustom ? ' is-active' : '');

        var picker = document.createElement('input');
        picker.type = 'color';
        picker.value = textCustom ? cardColor : '#ff5722';
        picker.addEventListener('input', function () {
            cardColor = picker.value;
            textCustom = true;

            /* 不能调 paintTextColors()：它会清空整个容器，拖色盘时把自己删掉就失焦了 */
            Array.prototype.slice.call(cfColorEl.children).forEach(function (el) {
                el.classList.toggle('is-active', el === custom);
            });

            paintPreview();
        });

        custom.appendChild(picker);
        cfColorEl.appendChild(custom);
    }

    function paintBg() {
        if (!cfBgEl) {
            return;
        }

        cfBgEl.innerHTML = '';

        var list = BG_COLORS.slice();

        if (cardBg && list.indexOf(cardBg) === -1) {
            list.unshift(cardBg);
        }

        list.forEach(function (color) {
            var sw = document.createElement('button');
            sw.type = 'button';
            sw.className = 'cm-swatch' + ('color' === cardMode && color === cardBg ? ' is-active' : '');
            sw.style.background = color;

            sw.addEventListener('click', function () {
                cardMode = 'color';
                cardBg = color;
                bgCustom = false;
                paintBgMode();
                paintBg();
                paintPreview();
            });

            cfBgEl.appendChild(sw);
        });

        // 自定义背景色
        var custom = document.createElement('label');
        custom.className = 'cm-swatch is-custom' + ('color' === cardMode && bgCustom ? ' is-active' : '');
        custom.style.backgroundImage = 'conic-gradient(#f87171, #fbbf24, #34d399, #60a5fa, #a78bfa, #f87171)';

        var picker = document.createElement('input');
        picker.type = 'color';
        picker.value = (bgCustom && 0 === (cardBg || '').indexOf('#')) ? cardBg : '#f59e0b';
        picker.addEventListener('input', function () {
            cardMode = 'color';
            cardBg = picker.value;
            bgCustom = true;
            paintBgMode();

            /* 同上：paintBg() 会重建容器，这里只切高亮 */
            Array.prototype.slice.call(cfBgEl.children).forEach(function (el) {
                el.classList.toggle('is-active', el === custom);
            });

            paintPreview();
        });

        custom.appendChild(picker);
        cfBgEl.appendChild(custom);
    }

    function paintBgMode() {
        if (!cfBgMode) {
            return;
        }

        Array.prototype.slice.call(cfBgMode.children).forEach(function (btn) {
            btn.classList.toggle('is-active', btn.getAttribute('data-mode') === cardMode);
        });

        if (cfBgEl) {
            cfBgEl.hidden = 'color' !== cardMode;
        }

        if (cfBgImg) {
            cfBgImg.hidden = 'img' !== cardMode;
        }
    }

    /*
     * 六套内置模板，照老卢给的那张截图排：
     * 计日子（白底蓝字，算已过去）、距离相约（深底蓝字）、和TA在一起（粉底白字）、
     * 距下次生日（白底蓝字）、距离发工资（白底红字）、记得还款（浅橙底棕字）。
     *
     * 模板只负责「底色 + 字色 + 描述语 + 重复模式 + 字体」，日期永远用表单里那个 ——
     * 点模板不该把人家选好的日子冲掉。
     */
    var ANNIV_TPL = [
        {name: '计日子',     kicker: '已过去',     bg: '#ffffff', color: '#2563eb', font: 'default', repeat: 'none'},
        {name: '距离相约',   kicker: '距离相约',   bg: '#0f172a', color: '#3b82f6', font: 'default', repeat: 'year'},
        {name: '和TA在一起', kicker: '和TA在一起', bg: '#f472b6', color: '#ffffff', font: 'round',   repeat: 'year'},
        {name: '距下次生日', kicker: '距下次生日', bg: '#ffffff', color: '#2563eb', font: 'default', repeat: 'year'},
        {name: '距离发工资', kicker: '距离发工资', bg: '#ffffff', color: '#ef4444', font: 'default', repeat: 'month'},
        {name: '记得还款',   kicker: '记得还款',   bg: '#fde68a', color: '#b45309', font: 'default', repeat: 'month'}
    ];

    function annivEsc(str) {
        return String(str === undefined || str === null ? '' : str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /* 2022-08-09 → 2022年8月9日 */
    function annivDateCn(v) {
        var p = String(v || '').split('-');

        if (3 !== p.length) {
            return '';
        }

        return (+p[0]) + '年' + (+p[1]) + '月' + (+p[2]) + '日';
    }

    /*
     * 2x2 角上那颗水印图标：跟 tools/anniversary/card.php 里那份关键词表一一对应，
     * 顺序就是优先级。改一边必须改另一边，否则面板预览和网格里的卡片会长得不一样。
     */
    function annivIconOf(name, kicker) {
        var hay = String((name || '') + ' ' + (kicker || ''));
        var rules = [
            ['cake',  /生日|出生|周岁|成年/],
            ['work',  /工资|薪|奖金|收入|提成|发薪|入职|上班/],
            ['card',  /还|账|贷款|花呗|房租|缴费|借/],
            ['star',  /相约|约|见面|聚会|旅行|出发|假期|旅游/],
            ['heart', /爱|恋|TA|在一起|结婚|婚|情|想念|喜欢/]
        ];

        for (var i = 0; i < rules.length; i++) {
            if (rules[i][1].test(hay)) {
                return rules[i][0];
            }
        }

        return 'calendar';
    }

    function paintTemplates() {
        if (!cfTpl) {
            return;
        }

        /* 列表是可滚动的，重建 DOM 会把 scrollTop 清零 —— 点第二排模板时整栏弹回顶部像在抖 */
        var keepTop = cfTpl.scrollTop;

        cfTpl.innerHTML = '';

        var diff = cardDays(cfDateVal);

        ANNIV_TPL.forEach(function (t, i) {
            var item = document.createElement('div');
            item.className = 'cm-tpl-item';

            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'cm-tpl-card' + (i === tplIndex ? ' is-active' : '');
            btn.setAttribute('data-tpl', String(i));
            btn.style.background = t.bg;
            btn.style.color = t.color;
            btn.setAttribute('data-font', t.font);
            btn.setAttribute('data-icon', annivIconOf(t.name, t.kicker));
            btn.innerHTML = '<span class="cm-tpl-kicker">' + annivEsc(t.kicker) + '</span>'
                + '<strong class="cm-tpl-days">' + (null === diff ? '--' : Math.abs(diff)) + '<i>天</i></strong>'
                + '<span class="cm-tpl-date">' + (cfDateVal ? annivEsc(annivDateCn(cfDateVal)) : '未设置日期') + '</span>';

            var lb = document.createElement('span');
            lb.className = 'cm-tpl-name';
            lb.textContent = t.name;

            item.appendChild(btn);
            item.appendChild(lb);
            cfTpl.appendChild(item);
        });

        cfTpl.scrollTop = keepTop;
    }

    /*
     * 只换高亮，不重建 DOM。
     * 以前切模板走的是 paintTemplates()，整栏 innerHTML 重写 + 滚动归零，
     * 看着就是「点一下抖一下」。
     */
    function markTemplate() {
        if (!cfTpl) {
            return;
        }

        var items = cfTpl.querySelectorAll('[data-tpl]');

        for (var i = 0; i < items.length; i++) {
            var on = parseInt(items[i].getAttribute('data-tpl'), 10) === tplIndex;

            if (on) {
                items[i].classList.add('is-active');
            } else {
                items[i].classList.remove('is-active');
            }
        }
    }

    function applyTemplate(i) {
        var t = ANNIV_TPL[i];

        if (!t) {
            return;
        }

        tplIndex = i;

        if (cfTitle) {
            cfTitle.value = t.name;
        }

        if (cfKicker) {
            cfKicker.value = t.kicker;
        }

        if (cfRepeat) {
            cfRepeat.value = t.repeat;
        }

        if (cfFont) {
            cfFont.value = t.font;
        }

        cardBg = t.bg;
        cardColor = t.color;
        cardMode = 'color';

        paintTextColors();
        paintBg();
        markTemplate();
        paintPreview();
    }

    function paintPreview() {
        if (!cfPreview) {
            return;
        }

        var name = cfTitle.value.trim() || '纪念日';
        var kicker = cfKicker ? cfKicker.value.trim() : '';
        var diff = cardDays(cfDateVal);

        cfPreview.style.backgroundImage = 'none';
        cfPreview.style.backgroundColor = cardBg;
        cfPreview.style.color = cardColor;
        cfPreview.setAttribute('data-font', cfFont ? cfFont.value : 'default');
        cfPreview.setAttribute('data-icon', annivIconOf(name, kicker));
        cfPreview.innerHTML = '';

        /* 描述语（截图里「和TA在一起」那行小字） */
        var k = document.createElement('span');
        k.className = 'cm-tile-kicker';
        k.textContent = kicker || (null !== diff && diff < 0 ? '已过去' : '距离');
        cfPreview.appendChild(k);

        var d = document.createElement('strong');
        d.className = 'cm-tile-days';
        d.textContent = null === diff ? '--' : Math.abs(diff);
        /* 位数分档跟真卡片一致：五天数的要缩一档才不出格（见 card.css 的 data-len） */
        d.setAttribute('data-len', String(d.textContent.length));

        var u = document.createElement('span');
        u.className = 'cm-tile-unit';
        u.textContent = '天';
        d.appendChild(u);
        cfPreview.appendChild(d);

        var dt = document.createElement('span');
        dt.className = 'cm-tile-date';
        dt.textContent = cfDateVal ? annivDateCn(cfDateVal) : '还没有选日期';
        cfPreview.appendChild(dt);

        if (cfPreviewName) {
            cfPreviewName.textContent = name;
        }

        if (cfPreviewDate) {
            if (!cfDateVal) {
                cfPreviewDate.textContent = '';
            } else {
                var p = cfDateVal.split('-');
                var wk = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
                var day = new Date(+p[0], +p[1] - 1, +p[2]);
                var tail = null === diff ? '' : (diff > 0
                    ? '· 还有 ' + diff + ' 天'
                    : (0 === diff ? '· 就是今天' : '· 已经 ' + Math.abs(diff) + ' 天'));

                cfPreviewDate.textContent = (cfCalIsLunar ? '农历 · ' : '') + wk[day.getDay()] + ' ' + tail;
            }
        }
    }

    function openCardModal(cell) {
        if (!cardModal) {
            return;
        }

        cardCell = cell;

        var data = {};

        try {
            data = JSON.parse(cell.getAttribute('data-json') || '{}') || {};
        } catch (e) {
            data = {};
        }

        cfId.value = cell.getAttribute('data-card') || '0';
        cfTitle.value = data.title || '';

        if (cfKicker) {
            cfKicker.value = data.kicker || '';
        }

        if (cfRepeat) {
            cfRepeat.value = data.repeat || 'none';
        }

        if (cfFont) {
            cfFont.value = data.font || 'default';
        }

        cfCalIsLunar = (1 === (parseInt(data.lunar, 10) || 0)) ? 1 : 0;
        paintCfCalMode();

        cfDateVal = data.date || '';
        paintCfDate();

        cardColor = data.color || '#ffffff';
        /* 打开面板时上一律按「预设」算：不在表里的旧颜色会被临时插进色板，那颗亮就够了 */
        textCustom = false;

        var bg = String(data.bg || '');

        /*
         * 编辑面板里已经没有「图片背景」这一档了（照截图的版式：只有主题色）。
         * 但老卡片可能还是 img: 开头 —— 拿个深色兜底，别让一张图撑成整块底板。
         */
        cardMode = 'color';
        cardBg = 0 === bg.indexOf('img:') ? '#1c2230' : (LEGACY_BG[bg] || bg || '#2f3336');

        if (0 !== String(cardBg).indexOf('#')) {
            cardBg = '#2f3336';
        }

        bgCustom = false;

        paintBgMode();
        paintTextColors();
        paintBg();

        /* 按底色+字色找回当前用的哪套模板，箭头切换才接得上 */
        tplIndex = 0;

        ANNIV_TPL.forEach(function (t, i) {
            if (String(t.bg).toLowerCase() === String(cardBg).toLowerCase()
                && String(t.color).toLowerCase() === String(cardColor).toLowerCase()) {
                tplIndex = i;
            }
        });

        paintTemplates();
        paintPreview();

        cardModal.hidden = false;

        setTimeout(function () {
            cfTitle.focus();
            cfTitle.select();
        }, 30);
    }

    function closeCardModal() {
        if (cfCal) {
            cfCal.hide();
        }

        if (cardModal) {
            cardModal.hidden = true;
        }

        cardCell = null;
    }

    /**
     * 把一份完整配置写回卡片
     */
    function postCard(cell, payload) {
        /*
         * 访客的卡片没有 id（服务端只渲染不落库），「沿用原来那份配置」在服务端
         * 也就查不到 —— 这里先把卡片上现有的 data-json 垫底，再盖上这次改的字段。
         */
        if (!canEdit) {
            var base = {};

            try {
                base = JSON.parse(cell.getAttribute('data-json') || '{}') || {};
            } catch (e) {
                base = {};
            }

            payload = plainMerge(base, payload);
        }

        var data = new FormData();
        data.append('action', 'card-save');
        data.append('token', sortToken);
        data.append('id', serverId(cell.getAttribute('data-card')));
        data.append('type', cell.getAttribute('data-type') || 'anniversary');
        data.append('payload', JSON.stringify(payload));

        return fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        });
    }

    /**
     * 双击卡片下面的名字，就地改名
     */
    function editCardName(cell, nameEl) {
        var old = nameEl.textContent;
        var input = document.createElement('input');

        input.className = 'card-name-input';
        input.value = old;
        input.maxLength = 20;

        nameEl.textContent = '';
        nameEl.appendChild(input);
        input.focus();
        input.select();

        var finished = false;

        function finish(save) {
            if (finished) {
                return;
            }

            finished = true;

            var value = input.value.trim();

            nameEl.textContent = save && value ? value : old;

            if (!save || !value || value === old) {
                return;
            }

            var payload = {};

            try {
                payload = JSON.parse(cell.getAttribute('data-json') || '{}') || {};
            } catch (e) {
                payload = {};
            }

            payload.title = value;

            postCard(cell, payload).then(function (res) {
                if (!res || res.code !== 1) {
                    toast((res && res.msg) || '改名失败');
                    nameEl.textContent = old;
                    return;
                }

                cell.setAttribute('data-title', value);
                cell.setAttribute('data-json', JSON.stringify(payload));
                toast('已改名：' + value);
            }, function () {
                toast('改名失败');
                nameEl.textContent = old;
            });
        }

        input.addEventListener('blur', function () {
            finish(true);
        });

        input.addEventListener('keydown', function (event) {
            if ('Enter' === event.key) {
                event.preventDefault();
                finish(true);
            } else if ('Escape' === event.key) {
                event.preventDefault();
                event.stopPropagation();
                finish(false);
            }
        });
    }

    if (canEdit && grid) {
        grid.addEventListener('dblclick', function (event) {
            var nameEl = event.target.closest('.app-card > .app-name');

            if (nameEl) {
                editCardName(nameEl.parentNode, nameEl);
            }
        });
    }

    /*
     * $clone = true 是「保存为新组件」：按当前这套样式另建一张卡，不动原来那张。
     * 跟倒数时间面板里那颗按钮同一个语义。
     */
    function saveCardData(clone) {
        var title = cfTitle.value.trim();

        if (!title) {
            toast('给这个事件起个名字');
            return;
        }

        var payload = {
            title: title,
            kicker: cfKicker ? cfKicker.value.trim() : '',
            date: cfDateVal,
            bg: cardBg,
            color: cardColor,
            shade: 0,
            repeat: cfRepeat ? cfRepeat.value : 'none',
            font: cfFont ? cfFont.value : 'default',
            lunar: cfCalIsLunar,
            size: cardCell ? (cardCell.getAttribute('data-size') || '1x1') : '1x1'
        };

        var data = new FormData();
        data.append('action', 'card-save');
        data.append('token', sortToken);
        data.append('id', clone ? '0' : serverId(cfId.value));
        data.append('type', cardCell ? cardCell.getAttribute('data-type') : 'anniversary');
        data.append('payload', JSON.stringify(payload));

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '保存失败');
                return;
            }

            mountCard(res.html, clone ? null : (cardCell || null));
            closeCardModal();
            toast(clone ? '已新建一个纪念日' : '已保存');
        }, function () {
            toast('保存失败');
        });
    }

    /* 公历 / 农历分段：只影响日期怎么解读，存成 lunar 标记 */
    function paintCfCalMode() {
        if (!cfCalMode) {
            return;
        }

        Array.prototype.slice.call(cfCalMode.querySelectorAll('[data-cal]')).forEach(function (b) {
            b.classList.toggle('is-active',
                (1 === cfCalIsLunar ? 'lunar' : 'solar') === b.getAttribute('data-cal'));
        });
    }

    /* ---------- 日历弹窗 ---------- */

    var calSheet = document.getElementById('cal-sheet');
    var calGrid = document.getElementById('cs-grid');
    var calYearEl = document.getElementById('cs-year');
    var calMonthEl = document.getElementById('cs-month');
    var calDateEl = document.getElementById('cs-date');
    var calLunarEl = document.getElementById('cs-lunar');
    var calGzEl = document.getElementById('cs-gz');
    var calMetaEl = document.getElementById('cs-meta');
    var calChipEl = document.getElementById('cs-chip');
    var calData = null;
    var calLoadSeq = 0;   /* 快速翻月时只认最后一次，跟 calAlSeq 一个意思 */

    /* 黄历那块（宜忌 / 神位 / 月相 / 物候） */
    var calAlEl = document.getElementById('cs-al');
    var calAlYiEl = document.getElementById('cs-al-yi');
    var calAlJiEl = document.getElementById('cs-al-ji');
    var calAlGodEl = document.getElementById('cs-al-god');
    var calAlPairEl = document.getElementById('cs-al-pair');


    /* 一天只查一次：翻回去还是那几个字，没必要再请求一遍 */
    var calAlCache = {};
    var calAlSeq = 0;

    /* 一周从周日还是周一开始：0 = 周日，1 = 周一（记在本地，跟 mtab 那颗开关一个意思） */
    var weekStart = 0;

    try {
        weekStart = '1' === localStorage.getItem('navtab-week-start') ? 1 : 0;
    } catch (e) {
        weekStart = 0;
    }

    var calWeekEl = document.getElementById('cs-week');
    var calWkBtn = document.getElementById('cs-wkstart');

    function paintWeekHead() {
        if (calWeekEl) {
            var labels = ['日', '一', '二', '三', '四', '五', '六'];
            /* 用原始序号（0=周日 … 6=周六）而不是排好序的下标：
               切到「周一开头」时 order 的首尾变成「一」「日」，
               拿 :first-child 上色会把「一」也染红。 */
            var order = [0, 1, 2, 3, 4, 5, 6];

            if (weekStart) {
                order = order.slice(1).concat(order[0]);
            }

            calWeekEl.innerHTML = order.map(function (n) {
                return '<span data-w="' + n + '">' + labels[n] + '</span>';
            }).join('');
        }

        if (calWkBtn) {
            [].forEach.call(calWkBtn.querySelectorAll('i'), function (one) {
                one.classList.toggle('is-on', String(weekStart) === one.getAttribute('data-wk'));
            });
        }
    }

    paintWeekHead();

    var CN_NUM = ['〇', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
    /* 手机上月份是 30px 的大标题，写「十一月」才对得上日历 App 的写法 */
    var CN_MON = ['一月', '二月', '三月', '四月', '五月', '六月',
                  '七月', '八月', '九月', '十月', '十一月', '十二月'];
    var WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];

    if (calMonthEl && !calMonthEl.options.length) {
        for (var mIdx = 1; mIdx <= 12; mIdx++) {
            var op = document.createElement('option');
            op.value = String(mIdx);
            op.textContent = CN_MON[mIdx - 1];
            calMonthEl.appendChild(op);
        }
    }

    function pad2(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function yearCn(y) {
        return String(y).split('').map(function (c) {
            return CN_NUM[+c] || c;
        }).join('');
    }

    function calOpen(y, m, d) {
        if (!calSheet) {
            return;
        }

        var now = new Date();

        calSheet.hidden = false;
        document.body.classList.add('cal-open');

        calLoad(y || now.getFullYear(), m || (now.getMonth() + 1), d || now.getDate());
    }

    function calClose() {
        if (!calSheet) {
            return;
        }

        calSheet.hidden = true;
        document.body.classList.remove('cal-open');
    }

    function calLoad(y, m, d) {
        var seq = ++calLoadSeq;
        var url = apiUrl + (apiUrl.indexOf('?') === -1 ? '?' : '&')
            + 'action=calendar&y=' + y + '&m=' + m + '&start=' + weekStart;

        /*
         * 别清空网格再等接口：清空的那一两帧里面板会塌下去，
         * 切个月整块弹一下。这里只把旧内容压暗，新数据到了再一次性换掉
         * （calRender 里是同一次任务内替换，浏览器不会画中间态）。
         */
        calGrid.classList.add('is-loading');

        fetch(url, {credentials: 'same-origin'})
            .then(function (res) {
                return res.json();
            })
            .then(function (res) {
                if (!res || res.code !== 1) {
                    throw new Error((res && res.msg) || '加载失败');
                }

                /* 慢的旧请求回来时，用户已经翻到别的月了，别把画面盖回去 */
                if (seq !== calLoadSeq) {
                    return;
                }

                calData = res;
                calGrid.classList.remove('is-loading');
                calRender(d);
            })
            .catch(function () {
                if (seq !== calLoadSeq) {
                    return;
                }

                calGrid.classList.remove('is-loading');
                toast('日历加载失败');
            });
    }

    if (calWkBtn) {
        calWkBtn.addEventListener('click', function () {
            weekStart = weekStart ? 0 : 1;

            try {
                localStorage.setItem('navtab-week-start', String(weekStart));
            } catch (e) { }

            paintWeekHead();

            /* 换起点只影响排版，数据还是这个月：重新拉一遍最省事 */
            if (calData) {
                var on = calGrid.querySelector('.cs-cell.is-on span.cs-num');

                calLoad(calData.y, calData.m, on ? parseInt(on.textContent, 10) : 1);
            }
        });
    }

    function calStep(delta) {
        if (!calData) {
            return;
        }

        var y = calData.y;
        var m = calData.m + delta;

        if (m < 1) {
            m = 12;
            y--;
        } else if (m > 12) {
            m = 1;
            y++;
        }

        if (y < 1900 || y > 2100) {
            return;
        }

        calLoad(y, m, 1);
    }

    function calRender(pickDay) {
        if (!calData || !calGrid) {
            return;
        }

        var y = calData.y;
        var m = calData.m;
        var days = calData.days || [];

        calYearEl.value = y;
        calMonthEl.value = String(m);

        calGrid.innerHTML = '';

        var todayStr = calData.today;
        var picked = null;

        /*
         * 后端给的是固定 6 行 42 格（前后带相邻月份），所以这里不再补空格子。
         * 不是本月的加 is-out 灰掉，点它就翻到那个月。
         */
        days.forEach(function (it) {
            var cell = document.createElement('button');
            cell.type = 'button';
            cell.className = 'cs-cell';

            if (!it.cur) {
                cell.classList.add('is-out');
            }

            /* w 是 ISO 口径：1 = 周一 … 6 = 周六、7 = 周日 */
            if (6 === it.w || 7 === it.w) {
                cell.classList.add('is-weekend');
            }

            if (todayStr === it.date) {
                cell.classList.add('is-today');
            }

            var num = document.createElement('span');
            num.className = 'cs-num';
            num.textContent = pad2(it.d);
            cell.appendChild(num);

            var sub = document.createElement('span');
            sub.className = 'cs-sub';
            // 节气 > 节日 > 农历，跟常见日历一个优先级
            sub.textContent = it.term || it.fest || it.lunar;

            if (it.term) {
                sub.classList.add('is-term');
            } else if (it.fest) {
                sub.classList.add('is-fest');
            }

            cell.appendChild(sub);

            /*
             * 法定假期 / 调休：右上角一个小角标。
             *
             * 只标「休」和「班」，不改 cs-sub 那行 —— 假期名基本就是节日名
             * （春节 / 国庆节），cs-sub 已经在显示了，再写一遍是重复。
             */
            if (1 === it.off || 0 === it.off) {
                var offEl = document.createElement('span');
                offEl.className = 'cs-off' + (1 === it.off ? '' : ' is-work');
                offEl.textContent = 1 === it.off ? '休' : '班';
                cell.classList.add(1 === it.off ? 'is-off' : 'is-work');
                cell.appendChild(offEl);
            }
            cell.addEventListener('click', function () {
                if (!it.cur) {
                    calLoad(it.y, it.m, it.d);
                    return;
                }

                calSelect(it);
            });

            if (!picked && it.cur && ((pickDay && it.d === pickDay) || (!pickDay && todayStr === it.date))) {
                picked = it;
            }

            it._cell = cell;
            calGrid.appendChild(cell);
        });

        if (!picked) {
            picked = days.filter(function (d) {
                return d.cur;
            })[0] || days[0];
        }

        calSelect(picked);
    }

    function calSelect(it) {
        if (!it || !calData) {
            return;
        }

        Array.prototype.forEach.call(calGrid.querySelectorAll('.cs-cell'), function (c) {
            c.classList.remove('is-on');
        });

        if (it._cell) {
            it._cell.classList.add('is-on');
        }

        var y = calData.y;
        var m = calData.m;

        calDateEl.textContent = y + '-' + pad2(m) + '-' + pad2(it.d) + ' 周' + WEEK_CN[7 === it.w ? 0 : it.w];
        calChipEl.textContent = it.d;

        calLunarEl.textContent = yearCn(y) + '年' + it.full;

        var parts = [];

        if (it.fest) {
            parts.push(it.fest);
        }

        if (it.term) {
            parts.push(it.term);
        }

        calGzEl.textContent = it.gz + '（' + it.animal + '）年' + (parts.length ? ' · ' + parts.join(' · ') : '');
        /* 「当年第 319 天 · 处在第 46 周」：数字单独包一层，右栏给它们染色 */
        calMetaEl.textContent = '';
        calMetaEl.appendChild(document.createTextNode('当年第 '));
        var doyEl = document.createElement('b');
        doyEl.textContent = it.doy;
        calMetaEl.appendChild(doyEl);
        calMetaEl.appendChild(document.createTextNode(' 天 · 处在第 '));
        var woyEl = document.createElement('b');
        woyEl.textContent = it.woy;
        calMetaEl.appendChild(woyEl);
        calMetaEl.appendChild(document.createTextNode(' 周'));

        calAlmanac(it);
    }

    /**
     * 取选中那天的黄历（宜忌 / 神位 / 月相 / 物候 / 星座）
     *
     * 单独一个请求：黄历要算建除十二神和神煞，一次 20~30ms，
     * 42 天一起算就卡了。点哪天查哪天，同一天只查一次。
     */
    function calAlmanac(it) {
        if (!calAlEl || !it) {
            return;
        }

        var key = it.date;

        calAlEl.hidden = false;

        if (calAlCache[key]) {
            calAlPaint(calAlCache[key]);
            return;
        }

        calAlEl.classList.add('is-loading');
        calAlYiEl.textContent = '…';
        calAlJiEl.textContent = '…';
        calAlGodEl.innerHTML = '';

        var seq = ++calAlSeq;
        var url = apiUrl + (apiUrl.indexOf('?') === -1 ? '?' : '&')
            + 'action=calendar-day&y=' + it.y + '&m=' + it.m + '&d=' + it.d;

        fetch(url, {credentials: 'same-origin'})
            .then(function (res) {
                return res.json();
            })
            .then(function (res) {
                if (!res || res.code !== 1) {
                    throw new Error('bad');
                }

                calAlCache[key] = res.almanac || {};

                /* 连点几下时只认最后一次，别让慢的那个盖掉新的 */
                if (seq === calAlSeq) {
                    calAlPaint(calAlCache[key]);
                }
            })
            .catch(function () {
                if (seq === calAlSeq) {
                    calAlEl.classList.remove('is-loading');
                    calAlYiEl.textContent = '黄历暂时取不到';
                    calAlJiEl.textContent = '';
                }
            });
    }

    function calAlPaint(a) {
        if (!calAlEl) {
            return;
        }

        calAlEl.classList.remove('is-loading');

        if (!a || (!a.yi && !a.ji)) {
            calAlEl.hidden = true;
            return;
        }

        calAlEl.hidden = false;

        /* 月相 / 物候：一行一项，图标在左、值在右 */
        calAlPairEl.innerHTML = '';

        [
            ['is-moon', '☾', a.yuexiang],
            ['is-hou', '❁', a.wuhou]
        ].forEach(function (row) {
            if (!row[2]) {
                return;
            }

            var pairRow = document.createElement('div');
            pairRow.className = 'cs-al-row';

            var pairBadge = document.createElement('span');
            pairBadge.className = 'cs-al-badge ' + row[0];
            pairBadge.textContent = row[1];

            var pairTxt = document.createElement('p');
            pairTxt.className = 'cs-al-text';
            pairTxt.textContent = row[2];

            pairRow.appendChild(pairBadge);
            pairRow.appendChild(pairTxt);
            calAlPairEl.appendChild(pairRow);
        });

        calAlPairEl.hidden = !calAlPairEl.children.length;

        var fmt = function (arr) {
            return arr && arr.length ? arr.join(' · ') : '—';
        };

        calAlYiEl.textContent = fmt(a.yi);
        calAlJiEl.textContent = fmt(a.ji);

        calAlGodEl.innerHTML = '';

        [
            ['喜神位', a.xi],
            ['阳贵位', a.yangGui],
            ['阴贵位', a.yinGui],
            ['福神位', a.fu],
            ['财神位', a.cai]
        ].forEach(function (row) {
            if (!row[1]) {
                return;
            }

            var dt = document.createElement('dt');
            dt.textContent = row[0];
            var dd = document.createElement('dd');
            dd.textContent = row[1];
            calAlGodEl.appendChild(dt);
            calAlGodEl.appendChild(dd);
        });

        /* 值神 / 星宿：mtab 没这两项，放神位区末尾，不占上面的位置 */
        if (a.zhiXing || a.xiu) {
            var dtZ = document.createElement('dt');
            dtZ.textContent = '值神';
            var ddZ = document.createElement('dd');
            ddZ.textContent = (a.zhiXing || '—') + (a.xiu ? ' · ' + a.xiu + '宿' : '');
            calAlGodEl.appendChild(dtZ);
            calAlGodEl.appendChild(ddZ);
        }

        if (!calAlGodEl.children.length && a.chong) {
            var dt2 = document.createElement('dt');
            dt2.textContent = '冲煞';
            var dd2 = document.createElement('dd');
            dd2.textContent = a.chong + ' ' + (a.sha || '');
            calAlGodEl.appendChild(dt2);
            calAlGodEl.appendChild(dd2);
        }
    }

    if (calSheet) {
        calSheet.addEventListener('click', function (event) {
            if (event.target.closest('[data-cal-close]')) {
                calClose();
                return;
            }

            var step = event.target.closest('[data-cal-step]');

            if (step) {
                calStep(parseInt(step.getAttribute('data-cal-step'), 10) || 0);
            }
        });

        document.getElementById('cs-today').addEventListener('click', function () {
            var now = new Date();
            calLoad(now.getFullYear(), now.getMonth() + 1, now.getDate());
        });

        calYearEl.addEventListener('change', function () {
            var y = parseInt(calYearEl.value, 10);

            if (y >= 1900 && y <= 2100 && calData) {
                calLoad(y, calData.m, 1);
            }
        });

        calMonthEl.addEventListener('change', function () {
            if (calData) {
                calLoad(calData.y, parseInt(calMonthEl.value, 10), 1);
            }
        });

        document.addEventListener('keydown', function (event) {
            if ('Escape' === event.key && !calSheet.hidden) {
                calClose();
            }
        });
    }

    /* ---------- 卡片的右键菜单（布局 1x1 / 2x2 + 删除小组件） ---------- */

    var cardMenuEl = null;

    /* 菜单里的两个图标，跟 mtab 一样用 18px 线性图 */
    var CM_ICON = {
        layout: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="3.6" width="7" height="7" rx="1.6"/><rect x="13.4" y="3.6" width="7" height="7" rx="1.6"/><rect x="3.6" y="13.4" width="7" height="7" rx="1.6"/><rect x="13.4" y="13.4" width="7" height="7" rx="1.6"/></svg>',
        trash: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h14"/><path d="M9.2 7V5.3A1.3 1.3 0 0110.5 4h3A1.3 1.3 0 0114.8 5.3V7"/><path d="M6.6 7l.8 11.1A1.5 1.5 0 008.9 19.6h6.2a1.5 1.5 0 001.5-1.5L17.4 7"/></svg>'
    };

    function closeCardMenu() {
        if (cardMenuEl && cardMenuEl.parentNode) {
            cardMenuEl.parentNode.removeChild(cardMenuEl);
        }

        cardMenuEl = null;
    }

    function openCardMenu(card, x, y) {
        closeCardMenu();

        var size = card.getAttribute('data-size') || '1x1';
        var el = document.createElement('div');

        /*
         * 布局这一行只给「有 2x2 形态」的组件。
         * 计算器、扩展下载只有 1x1（模板里 data-single="1"），
         * 菜单里还挂个 2x2 给人点，点了也不会变，纯属骗人。
         */
        var single = '1' === card.getAttribute('data-single');

        el.className = 'card-menu';
        el.innerHTML = (single ? ''
            : '<div class="mouseItem is-static">' + CM_ICON.layout + '<span>布局</span></div>'
            + '<div class="layoutSet">'
            + '<div data-size="1x1"' + ('1x1' === size ? ' class="is-on"' : '') + '>1x1</div>'
            + '<div data-size="2x2"' + ('2x2' === size ? ' class="is-on"' : '') + '>2x2</div>'
            + '</div>')
            + '<div class="mouseItem mhover cm-del">' + CM_ICON.trash + '<span>删除小组件</span></div>';

        document.body.appendChild(el);

        var w = el.offsetWidth;
        var h = el.offsetHeight;

        el.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + 'px';
        el.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + 'px';

        cardMenuEl = el;

        el.addEventListener('click', function (event) {
            var chip = event.target.closest('[data-size]');

            if (chip) {
                var want = chip.getAttribute('data-size');

                if (!chip.classList.contains('is-on') && want !== size) {
                    setCardSize(card, want);
                }

                closeCardMenu();
                return;
            }

            // 不弹确认：mtab 删卡片也是点了就删（删文件夹才提示，因为会连带里面的图标）
            if (event.target.closest('.cm-del')) {
                closeCardMenu();
                deleteCard(card);
            }
        });
    }

    document.addEventListener('click', function (event) {
        if (cardMenuEl && !event.target.closest('.card-menu')) {
            closeCardMenu();
        }
    });

    /**
     * 换卡片尺寸：日历的 1x1 / 2x2 就是同一张卡片的两个尺寸
     */
    function setCardSize(card, size) {
        var payload = {size: size};

        /* 访客：尺寸之外的配置（标题、日期、颜色…）服务端查不到，得自己带上 */
        if (!canEdit) {
            try {
                payload = plainMerge(JSON.parse(card.getAttribute('data-json') || '{}'), payload);
            } catch (e) {
                payload = {size: size};
            }
        }

        var data = new FormData();
        data.append('action', 'card-save');
        data.append('token', sortToken);
        data.append('id', serverId(card.getAttribute('data-card')));
        data.append('type', card.getAttribute('data-type') || 'calendar');
        data.append('payload', JSON.stringify(payload));

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '切换失败');
                return;
            }

            mountCard(res.html, card);
        }, function () {
            toast('切换失败');
        });
    }

    function deleteCard(cell) {
        /* 访客：直接从本机记录里拿掉，不调接口 */
        if (!canEdit) {
            guestRemove(cell);

            if (cell.parentNode) {
                cell.parentNode.removeChild(cell);
            }

            layoutRefresh();

            return;
        }

        var cardId = parseInt(cell.getAttribute('data-card'), 10) || 0;

        /*
         * id=0 是那张还没入库的引导卡片。照样打接口 —— 后端会记一条 hidden，
         * 这样刷新之后不会又补一张出来（以前是前端自己摘掉 DOM，刷新就复活）
         */
        var data = new FormData();
        data.append('action', 'card-remove');
        data.append('token', sortToken);
        data.append('id', String(cardId));

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '删除失败');
                return;
            }

            if (cell.parentNode) {
                cell.parentNode.removeChild(cell);
            }

            layoutRefresh();
            toast('已删除');
        }, function () {
            toast('删除失败');
        });
    }

    if (cardModal) {
        /* 起始时间的日历：按钮打开、遮罩关闭。面板本身在 assets/calendar.js 里管 */
        cfCal = window.el9Calendar
            ? el9Calendar.create(cardModal.querySelector('[data-cf-cal]'), {
                onopen: function () { if (cfCalMask) { cfCalMask.hidden = false; } },
                onclose: function () { if (cfCalMask) { cfCalMask.hidden = true; } },
                onpick: function (v) {
                    cfDateVal = v;
                    cfCal.hide();
                    paintCfDate();
                    paintPreview();
                }
            })
            : null;

        cardModal.addEventListener('click', function (event) {
            if (event.target.closest('[data-cf-date]')) {
                if (cfCal) { cfCal.open(cfDateVal); }
            } else if (event.target.closest('[data-cf-cal-mask]')) {
                if (cfCal) { cfCal.hide(); }
            } else if (event.target.closest('[data-card-close]')) {
                closeCardModal();
            } else if (event.target.closest('[data-card-save]')) {
                saveCardData(false);
            } else if (event.target.closest('[data-card-clone]')) {
                saveCardData(true);
            } else if (event.target.closest('#cf-calmode [data-cal]')) {
                cfCalIsLunar = 'lunar' === event.target.closest('[data-cal]').getAttribute('data-cal') ? 1 : 0;
                paintCfCalMode();
                paintPreview();
            }
        });

        if (cfDate) {
            /* 手输：合法就实时更新预览，失焦时规范化（认不出来就退回上一次的值） */
            cfDate.addEventListener('input', function () {
                var v = cfParseDate(cfDate.value);

                if (v) {
                    cfDateVal = v;
                    paintPreview();
                }
            });

            cfDate.addEventListener('blur', function () {
                var v = cfParseDate(cfDate.value);

                if (v) {
                    cfDateVal = v;
                }

                cfDate.value = cfDateVal;
                paintCfDate();
                paintPreview();
            });

            cfDate.addEventListener('keydown', function (event) {
                if ('Enter' === event.key) {
                    event.preventDefault();
                    cfDate.blur();
                }
            });
        }

        [cfTitle, cfKicker].forEach(function (el) {
            if (!el) {
                return;
            }

            el.addEventListener('input', paintPreview);
            el.addEventListener('change', paintPreview);
        });

        [cfRepeat, cfFont].forEach(function (el) {
            if (el) {
                el.addEventListener('change', paintPreview);
            }
        });

        if (cfTpl) {
            cfTpl.addEventListener('click', function (event) {
                var b = event.target.closest('[data-tpl]');

                if (b) {
                    applyTemplate(parseInt(b.getAttribute('data-tpl'), 10) || 0);
                }
            });
        }

        if (cfBgMode) {
            cfBgMode.addEventListener('click', function (event) {
                var btn = event.target.closest('button[data-mode]');

                if (!btn) {
                    return;
                }

                cardMode = btn.getAttribute('data-mode');
                paintBgMode();
                paintBg();
                paintPreview();
            });
        }
    }

    if (grid) {
        // 右键卡片：日历能换布局，所有卡片都能删（访客的改动只记本机）
        grid.addEventListener('contextmenu', function (event) {
            var card = event.target.closest('.app-card');

            if (!card) {
                return;
            }

            event.preventDefault();
            closeAllMenus();
            openCardMenu(card, event.clientX, event.clientY);
        });
    }

    /* ---------- 壁纸：换一张 / 从库里挑 ---------- */

    var wpModal = document.getElementById('wp-modal');
    var wpGrid = document.getElementById('wp-grid');
    var wpPhoto = document.getElementById('wallpaper-photo');
    var wpUploadBtn = document.getElementById('wp-upload-btn');
    var wpUploadInput = document.getElementById('wp-upload-input');
    var wpMaxMb = parseInt(body.getAttribute('data-wp-max-mb') || '5', 10) || 5;
    var wpList = [];
    var customWpList = [];
    var currentBg = body.getAttribute('data-wallpaper') || '';

    try {
        wpList = JSON.parse(body.getAttribute('data-wallpapers') || '[]') || [];
    } catch (e) {
        wpList = [];
    }

    try {
        customWpList = JSON.parse(body.getAttribute('data-custom-wallpapers') || '[]') || [];
    } catch (e) {
        customWpList = [];
    }

    /* 首屏：壁纸图到齐之前先用渐变顶着 */
    primeWallpaperPhoto();

    /*
     * 壁纸预加载：图片下载完再加 wallpaper-ready。
     *
     * 这段时间 CSS 里 .wallpaper（内置渐变）是一直可见的，
     * 所以看到的是「渐变 → 壁纸淡入」，不再是「灰白 → 壁纸」硬切。
     */
    function primeWallpaperPhoto() {
        if (!wpPhoto) {
            body.classList.add('wallpaper-ready');
            return;
        }

        /*
         * 图地址现在放在 --wp-img 上（父层不再自己画那张图，避免画两遍）。
         * 旧版是读 ::before 的 background-image，改完就读不到了。
         */
        var bg = '';

        try {
            bg = (wpPhoto.style.getPropertyValue('--wp-img') || '').trim();
        } catch (e) {
            bg = '';
        }

        /* 没图、或者用的是 CSS 渐变（不需要下载）→ 直接放行 */
        if ('' === bg || -1 === bg.indexOf('url(')) {
            body.classList.add('wallpaper-ready');
            return;
        }

        var match = /url\(["']?([^"')]+)/.exec(bg);
        var src = match ? match[1] : '';

        if (!src) {
            body.classList.add('wallpaper-ready');
            return;
        }

        var probe = new Image();
        var done = function () {
            body.classList.add('wallpaper-ready');
        };

        probe.onload = done;
        probe.onerror = done;
        probe.src = src;

        /* 已经在缓存里 → onload 不会再来一次 */
        if (probe.complete) {
            done();
        }
    }

    /**
     * 把壁纸铺上去：空字符串 = 回到内置渐变
     */
    function applyWallpaper(url) {
        currentBg = url;
        body.setAttribute('data-wallpaper', url);

        if (wpPhoto) {
            // 壁纸库里也可能放 CSS 渐变
            var isCss = /^(linear|radial|conic)-gradient\(/i.test(url);

            wpPhoto.style.setProperty('--wp-img', '' === url ? 'none'
                : (isCss ? url : 'url(' + JSON.stringify(url) + ')'));
        }

        body.classList.toggle('has-wallpaper', !!url);

        /* 换壁纸时重新走一遍预加载，别拿旧图的位置硬切过去 */
        if ('' === url) {
            body.classList.add('wallpaper-ready');
        } else {
            body.classList.remove('wallpaper-ready');
            primeWallpaperPhoto();
        }
    }

    function saveWallpaper(url) {
        applyWallpaper(url);

        if (!sortToken) {
            return;
        }

        var data = new FormData();
        data.append('action', 'wallpaper-set');
        data.append('token', sortToken);
        data.append('url', url);

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '壁纸没保存上');
            }
        }, function () {
            toast('壁纸没保存上');
        });
    }

    function paintWallpapers() {
        if (!wpGrid) {
            return;
        }

        wpGrid.innerHTML = '';

        var none = document.createElement('button');
        none.type = 'button';
        none.className = 'wp-item is-none' + ('' === currentBg ? ' is-active' : '');
        none.textContent = '';
        var noneText = document.createElement('span');
        noneText.textContent = '无壁纸';
        none.appendChild(noneText);
        none.addEventListener('click', function () {
            saveWallpaper('');
            closeWallpaper();
        });
        wpGrid.appendChild(none);

        wpList.forEach(function (url) {
            var item = document.createElement('button');
            item.type = 'button';
            item.className = 'wp-item' + (url === currentBg ? ' is-active' : '');
            item.style.backgroundImage = /^(linear|radial|conic)-gradient\(/i.test(url)
                ? url
                : 'url(' + JSON.stringify(url) + ')';
            item.addEventListener('click', function () {
                saveWallpaper(url);
                closeWallpaper();
            });
            if (customWpList.indexOf(url) !== -1) {
                var del = document.createElement('span');
                del.className = 'wp-item-del';
                del.setAttribute('role', 'button');
                del.setAttribute('title', '删除自定义壁纸');
                del.setAttribute('aria-label', '删除自定义壁纸');
                del.textContent = '×';
                del.addEventListener('click', function (ev) {
                    ev.stopPropagation();
                    deleteCustomWallpaper(url);
                });
                item.appendChild(del);
            }
            wpGrid.appendChild(item);
        });
    }

    function deleteCustomWallpaper(url) {
        if (!sortToken) {
            return;
        }
        var data = new FormData();
        data.append('action', 'wallpaper-delete');
        data.append('token', sortToken);
        data.append('url', url);

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '删除失败');
                return;
            }
            if (Array.isArray(res.wallpapers)) {
                wpList = res.wallpapers;
                body.setAttribute('data-wallpapers', JSON.stringify(wpList));
            }
            if (Array.isArray(res.customWallpapers)) {
                customWpList = res.customWallpapers;
                body.setAttribute('data-custom-wallpapers', JSON.stringify(customWpList));
            }
            if (typeof res.current === 'string' && res.current !== currentBg) {
                applyWallpaper(res.current);
            }
            paintWallpapers();
            toast('已删除自定义壁纸');
        }, function () {
            toast('删除失败');
        });
    }

    if (wpUploadBtn && wpUploadInput) {
        wpUploadBtn.addEventListener('click', function () {
            wpUploadInput.value = '';
            wpUploadInput.click();
        });

        wpUploadInput.addEventListener('change', function () {
            var file = wpUploadInput.files && wpUploadInput.files[0];
            if (!file) {
                return;
            }
            if (file.size > wpMaxMb * 1024 * 1024) {
                toast('壁纸大小不能超过 ' + wpMaxMb + ' MB');
                wpUploadInput.value = '';
                return;
            }
            if (!sortToken) {
                toast('请先登录');
                return;
            }
            var labelSpan = wpUploadBtn.querySelector('span');
            var origText = labelSpan ? labelSpan.textContent : '上传自定义壁纸';
            wpUploadBtn.disabled = true;
            if (labelSpan) {
                labelSpan.textContent = '上传中…';
            }

            var data = new FormData();
            data.append('action', 'wallpaper-upload');
            data.append('token', sortToken);
            data.append('file', file);

            fetch(sortUrl, {
                method: 'POST',
                body: data,
                credentials: 'same-origin'
            }).then(function (res) {
                return res.json();
            }).then(function (res) {
                if (!res || res.code !== 1) {
                    toast((res && res.msg) || '壁纸上传失败');
                    return;
                }
                if (Array.isArray(res.wallpapers)) {
                    wpList = res.wallpapers;
                    body.setAttribute('data-wallpapers', JSON.stringify(wpList));
                }
                if (Array.isArray(res.customWallpapers)) {
                    customWpList = res.customWallpapers;
                    body.setAttribute('data-custom-wallpapers', JSON.stringify(customWpList));
                }
                if (res.url) {
                    applyWallpaper(res.url);
                }
                paintWallpapers();
                toast('自定义壁纸已上传并应用');
            }, function () {
                toast('壁纸上传失败');
            }).finally(function () {
                wpUploadBtn.disabled = false;
                if (labelSpan) {
                    labelSpan.textContent = origText;
                }
                wpUploadInput.value = '';
            });
        });
    }

    function openWallpaper() {
        if (!wpModal) {
            return;
        }

        currentBg = body.getAttribute('data-wallpaper') || '';
        paintWallpapers();
        wpModal.hidden = false;
    }

    function closeWallpaper() {
        if (wpModal) {
            wpModal.hidden = true;
        }
    }

    if (wpModal) {
        wpModal.addEventListener('click', function (event) {
            if (event.target.closest('[data-wp-close]')) {
                closeWallpaper();
            }
        });
    }

    function randomWallpaper() {
        if (!wpList.length) {
            toast('壁纸库是空的，去后台配置');
            return;
        }

        var pool = wpList.filter(function (url) {
            return url !== currentBg;
        });

        if (!pool.length) {
            pool = wpList;
        }

        saveWallpaper(pool[Math.floor(Math.random() * pool.length)]);
    }

    /* ---------- 亮度 / 模糊遮罩 ---------- */

    var lookModal = document.getElementById('look-modal');
    var lookBrightnessEl = document.getElementById('look-brightness');
    var lookBlurEl = document.getElementById('look-blur');
    var lookBrightnessVal = document.getElementById('look-brightness-value');
    var lookBlurVal = document.getElementById('look-blur-value');

    /**
     * 壁纸亮度 = filter brightness（0~100 → 0~1），模糊 = 0~100 → 0~24px
     */
    function applyLook(brightness, blur) {
        brightness = Math.max(0, Math.min(100, parseInt(brightness, 10) || 0));
        blur = Math.max(0, Math.min(100, parseInt(blur, 10) || 0));

        body.setAttribute('data-wp-brightness', brightness);
        body.setAttribute('data-wp-blur', blur);

        /*
         * 底下的压暗层跟着亮度走：100% 时是 0，看到的就是原图；
         * 越暗压得越狠，白字才站得住。以前固定 .3，怎么调都比原图暗三成
         */
        body.style.setProperty('--scrim-a', ((100 - brightness) / 100 * 0.46).toFixed(3));

        if (wpPhoto) {
            /* 模糊挂在 ::before 上，所以写变量，不直接写 filter */
            wpPhoto.style.setProperty('--wp-filter',
                'brightness(' + (brightness / 100) + ') blur(' + (blur * 0.24) + 'px)');
            wpPhoto.style.setProperty('--wp-blur-px', (blur * 0.24) + 'px');
        }

        if (lookBrightnessVal) {
            lookBrightnessVal.textContent = brightness + '%';
        }

        if (lookBlurVal) {
            lookBlurVal.textContent = blur + '%';
        }

        // 滑块左侧那条蓝线
        if (lookBrightnessEl) {
            lookBrightnessEl.style.setProperty('--look-fill', brightness + '%');
        }

        if (lookBlurEl) {
            lookBlurEl.style.setProperty('--look-fill', blur + '%');
        }
    }

    var lookTimer = null;

    function saveLook() {
        if (!sortToken) {
            return;
        }

        clearTimeout(lookTimer);

        var data = new FormData();
        data.append('action', 'wallpaper-set');
        data.append('token', sortToken);
        data.append('brightness', body.getAttribute('data-wp-brightness') || '100');
        data.append('blur', body.getAttribute('data-wp-blur') || '0');

        fetch(sortUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '没保存上');
            }
        }, function () {
            toast('没保存上');
        });
    }

    function openLook() {
        if (!lookModal) {
            return;
        }

        var b = body.getAttribute('data-wp-brightness') || '100';
        var bl = body.getAttribute('data-wp-blur') || '0';

        if (lookBrightnessEl) {
            lookBrightnessEl.value = b;
        }

        if (lookBlurEl) {
            lookBlurEl.value = bl;
        }

        applyLook(b, bl);
        lookModal.hidden = false;
    }

    function closeLook() {
        if (lookModal) {
            lookModal.hidden = true;
        }

        saveLook();
    }

    if (lookBrightnessEl) {
        lookBrightnessEl.addEventListener('input', function () {
            applyLook(lookBrightnessEl.value, lookBlurEl ? lookBlurEl.value : 0);
        });
        lookBrightnessEl.addEventListener('change', saveLook);
    }

    if (lookBlurEl) {
        lookBlurEl.addEventListener('input', function () {
            applyLook(lookBrightnessEl ? lookBrightnessEl.value : 100, lookBlurEl.value);
        });
        lookBlurEl.addEventListener('change', saveLook);
    }

    if (lookModal) {
        lookModal.addEventListener('click', function (event) {
            if (event.target.closest('[data-look-close]')) {
                closeLook();
            }
        });
    }

    /* ---------- 纯净模式：只留时钟和搜索 ---------- */

    var minimalBtn = document.getElementById('minimal-toggle');

    function setMinimal(on) {
        body.classList.toggle('is-minimal', !!on);
        store('navtab-minimal', on ? '1' : '0');

        if (minimalBtn) {
            minimalBtn.classList.toggle('is-on', !!on);
            minimalBtn.setAttribute('title', on ? '退出纯净模式' : '纯净模式');
        }
    }

    if (minimalBtn) {
        minimalBtn.addEventListener('click', function () {
            setMinimal(!body.classList.contains('is-minimal'));
        });
    }

    setMinimal('1' === store('navtab-minimal'));

    /* ---------- 添加链接抽屉 ---------- */

    var addBtn = document.getElementById('add-btn');
    var drawer = document.getElementById('drawer');
    var mask = document.getElementById('drawer-mask');
    var closeBtn = document.getElementById('drawer-close');
    var listEl = document.getElementById('lib-list');
    var catEl = document.getElementById('lib-cats');
    var qEl = document.getElementById('lib-q');

    // 三段式：在线添加 / 手动添加 / 卡片组件（跟 mtab 一样）
    var drawerTabs = document.getElementById('drawer-tabs');
    var widgetListEl = document.getElementById('widget-list');
    var drawerTab = 'online';
    var drawerPanes = {
        online: document.getElementById('pane-online'),
        manual: document.getElementById('pane-manual'),
        widget: document.getElementById('pane-widget')
    };

    var libItems = null;
    var libCat = 'all';
    var libQ = '';

    /* ---------- 局部更新的两个小工具（站点 / 文件夹 / 卡片通用） ---------- */

    function htmlToCell(html) {
        var holder = document.createElement('div');

        /* 服务端回的片段、localStorage 存回来的片段都先消毒再进 innerHTML */
        holder.innerHTML = sanitizeTileHtml(html);

        return holder.firstElementChild;
    }

    /*
     * 按 data-sort 插到正确位置。
     *
     * 网格里站点、文件夹、卡片的 sort 是混在一起排的（见 navtab_picks / navtab_cards 的 sort），
     * 所以新来的一格不能直接 append 到末尾 —— 得跟相邻几格的 data-sort 比一下。
     */
    function insertTileBySort(cell) {
        if (!grid || !cell) {
            return;
        }

        var sort = parseFloat(cell.getAttribute('data-sort'));

        if (isNaN(sort)) {
            grid.appendChild(cell);
            return;
        }

        var children = [].slice.call(grid.children);

        for (var i = 0; i < children.length; i++) {
            var sibling = parseFloat(children[i].getAttribute('data-sort'));

            if (!isNaN(sibling) && sibling > sort) {
                grid.insertBefore(cell, children[i]);
                return;
            }
        }

        grid.appendChild(cell);
    }

    /* 用新 HTML 换掉某一格（文件夹预览变了、卡片换了尺寸） */
    function replaceTile(oldEl, html) {
        var cell = htmlToCell(html);

        if (!cell) {
            return null;
        }

        if (oldEl && oldEl.parentNode) {
            oldEl.parentNode.replaceChild(cell, oldEl);
        } else {
            insertTileBySort(cell);
        }

        return cell;
    }

    /*
     * 卡片局部更新
     *
     * 以前「加组件 / 删组件 / 换尺寸 / 存内容」都是 window.location.reload()，
     * 整页重来一遍：壁纸层重建、先灰一下再淡入 —— 就是看着「背景闪一下」。
     * mtab 是单页应用，这些操作只改内存里的数据，不刷新。
     *
     * 现在服务端把渲染好的卡片 HTML 一起返回（Widget::renderCardHtml），
     * 这边直接换节点，跟「添加站点」用 cellHtml 追加是同一个套路。
     */
    function mountCard(html, oldCell) {
        /* 跟 htmlToCell 走同一套消毒，别在这里另开一个 innerHTML 口子 */
        var cell = htmlToCell(html);

        if (!cell) {
            /* 模板没输出（组件被删了之类）—— 退回刷新，别留个死界面 */
            window.location.reload();
            return null;
        }

        /*
         * 访客：服务端只渲染不落库（id 回来是 0），这里给一张本机的卡片 id，
         * 顺手把这段 HTML 记到 localStorage，刷新时再贴回来。
         */
        if (!canEdit) {
            guestRememberCard(cell, oldCell);
        }

        if (oldCell && oldCell.parentNode) {
            oldCell.parentNode.replaceChild(cell, oldCell);
        } else {
            var emptyState = document.getElementById('empty-state');

            if (emptyState && emptyState.parentNode) {
                emptyState.parentNode.removeChild(emptyState);
            }

            insertTileBySort(cell);
        }

        applyFilter();
        updateTotal(oldCell ? 0 : 1);
        layoutRefresh();

        /* 各组件收到再自己补一次初始化（记事本要挂眼睛…） */
        try {
            document.dispatchEvent(new CustomEvent('el9:cards-added', {detail: [cell]}));
        } catch (e) {}

        return cell;
    }

    /*
     * 给组件自己的脚本用（倒数时间保存后要把新 HTML 换上去）。
     * 组件脚本在主脚本之前 defer 加载，运行时这里已经有了。
     */
    window.el9MountCard = mountCard;

    function cellHtml(item) {
        var cell = document.createElement('div');
        cell.className = 'app-cell';
        cell.setAttribute('data-id', item.id);
        cell.setAttribute('data-url', safeHref(item.url));
        if (item.catId) {
            cell.setAttribute('data-cat', item.catId);
        }
        if (item.cat) {
            cell.setAttribute('data-cat-name', item.cat);
        }

        if (panelUrl) {
            cell.setAttribute('data-edit', panelUrl + '&edit=' + item.id);
        }

        var a = document.createElement('a');
        a.className = 'app';
        a.href = safeHref(item.url);
        // 链接默认「可拖动」，不禁掉的话鼠标拖着拖着就变成拖链接，pointermove 会断
        a.draggable = false;
        a.setAttribute('data-text', (item.name + ' ' + (item.desc || '') + ' ' + item.url).toLowerCase());

        if (newTab) {
            a.setAttribute('target', '_blank');
            a.setAttribute('rel', 'noopener noreferrer');
        }

        var ico = document.createElement('span');
        ico.className = 'app-icon' + (item.icon ? '' : ' is-fallback');
        ico.style.setProperty('--hue', item.hue);

        if (item.icon) {
            var img = document.createElement('img');
            img.src = safeImgSrc(item.icon);
            img.alt = '';
            img.loading = 'lazy';
            img.draggable = false;
            img.setAttribute('referrerpolicy', 'no-referrer');
            img.onerror = function () {
                ico.classList.add('is-fallback');
                img.remove();
            };
            ico.appendChild(img);
        }

        var b = document.createElement('b');
        b.textContent = item.name.slice(0, 1);
        ico.appendChild(b);

        var name = document.createElement('span');
        name.className = 'app-name';
        name.textContent = item.name;

        a.appendChild(ico);
        a.appendChild(name);
        cell.appendChild(a);

        return cell;
    }

    var ICON_LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
        + ' stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 14.5l5-5"></path>'
        + '<path d="M11 7l1.4-1.4a3.6 3.6 0 015.1 5.1L16 12.1"></path>'
        + '<path d="M13 17l-1.4 1.4a3.6 3.6 0 01-5.1-5.1L8 11.9"></path></svg>';

    var ICON_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
        + ' stroke-linecap="round"><circle cx="12" cy="12" r="8.4"></circle>'
        + '<path d="M12 8.4v7.2M8.4 12h7.2"></path></svg>';

    /*
     * 列表不分页：跟 mtab 一样一次铺开、列表自己往下滚。
     * 后端本来就一次返回全部条目（library 接口没有 page 参数），
     * 之前那个「每页 10 条」是前端自己切的 —— 一屏三列四行能放 12 张，
     * 结果第 11 张就被推到下一页，下面空一大片还得翻。
     */
    var libPager = document.getElementById('lib-pager');
    var libPageInfo = document.getElementById('lib-page-info');

    function paintLibrary() {
        if (!listEl || !libItems) {
            return;
        }

        // 先把这一组筛出来，分页才有得算
        var matched = libItems.filter(function (item) {
            if (libCat !== 'all' && item.cat !== libCat) {
                return false;
            }

            if (libQ) {
                var hay = (item.name + ' ' + item.desc + ' ' + item.url).toLowerCase();

                if (hay.indexOf(libQ) === -1) {
                    return false;
                }
            }

            return true;
        });

        listEl.innerHTML = '';
        listEl.scrollTop = 0;

        matched.forEach(function (item) {
            var card = document.createElement('div');
            card.className = 'li-card' + (item.added ? ' is-added' : '');

            var ico = document.createElement('span');
            ico.className = 'li-ico' + (item.icon ? '' : ' is-fallback');
            ico.style.setProperty('--hue', item.hue);

            if (item.icon) {
                var img = document.createElement('img');
                img.src = safeImgSrc(item.icon);
                img.alt = '';
                img.loading = 'lazy';
                img.setAttribute('referrerpolicy', 'no-referrer');
                img.onerror = function () {
                    ico.classList.add('is-fallback');
                    img.remove();
                };
                ico.appendChild(img);
            }

            var ib = document.createElement('b');
            ib.textContent = item.name.slice(0, 1);
            ico.appendChild(ib);

            var body = document.createElement('div');
            body.className = 'li-body';

            var nm = document.createElement('span');
            nm.className = 'li-name';
            nm.textContent = item.name;
            nm.title = item.name;

            var acts = document.createElement('div');
            acts.className = 'li-acts';

            /*
             * 动作行照 mtab：左边是「已添加」状态，右边是「访问 + 添加」两个按钮。
             * 状态用 margin-right:auto 推到最左，一组按钮靠右，不用再包一层。
             */
            if (item.added) {
                var done = document.createElement('span');
                done.className = 'li-act is-done';
                done.textContent = '已添加';
                acts.appendChild(done);
            }

            var visit = document.createElement('a');
            visit.className = 'li-act';
            visit.href = safeHref(item.url);
            visit.target = '_blank';
            visit.rel = 'noopener';
            visit.textContent = '访问';
            visit.insertAdjacentHTML('afterbegin', ICON_LINK);
            acts.appendChild(visit);

            if (!item.added) {
                var btn = document.createElement('button');
                // li-add 只用于事件委托，样式全在 li-act 上
                btn.className = 'li-act li-add';
                btn.type = 'button';
                btn.setAttribute('data-id', item.id);
                btn.textContent = '添加';
                btn.insertAdjacentHTML('afterbegin', ICON_PLUS);
                acts.appendChild(btn);
            }

            var ds = document.createElement('div');
            ds.className = 'li-desc';
            ds.textContent = item.desc || '';

            /* 名字 + 说明在正文栏（说明跟标题左对齐），动作行单独占卡片底部一行 */
            body.appendChild(nm);

            if (item.desc) {
                body.appendChild(ds);
            }

            card.appendChild(ico);
            card.appendChild(body);
            card.appendChild(acts);
            listEl.appendChild(card);
        });

        if (!matched.length) {
            var tip = document.createElement('p');
            tip.className = 'drawer-tip';
            tip.textContent = '没有匹配的站点';
            listEl.appendChild(tip);
        }

        paintPager(matched.length);
    }

    /* 底栏只报个数（搜索时能看出筛掉了多少），翻页已经不需要了 */
    function paintPager(total) {
        if (!libPager || !libPageInfo) {
            return;
        }

        libPager.hidden = false;
        libPageInfo.textContent = '共 ' + total + ' 个';
    }

    function paintCats() {
        if (!catEl || !libItems) {
            return;
        }

        var cats = ['all'];

        libItems.forEach(function (item) {
            if (item.cat && cats.indexOf(item.cat) === -1) {
                cats.push(item.cat);
            }
        });

        catEl.innerHTML = '';

        cats.forEach(function (cat) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = 'all' === cat ? '全部' : cat;
            btn.className = cat === libCat ? 'is-active' : '';
            btn.setAttribute('data-cat', cat);

            btn.addEventListener('click', function () {
                libCat = cat;
                paintCats();
                paintLibrary();
            });

            catEl.appendChild(btn);
        });
    }

    // 往 tools/ 里加组件之后，在这儿补一行
    // 图标直接用 mtab 那份（public/static/app/<组件>/ico.*），放在 assets/widgets/
    var WIDGETS = [
        {type: 'anniversary', name: '纪念日', desc: '倒数日、纪念提醒', icon: 'anniversary.svg'},
        // 倒数时间：1x1 是「N天 + 定时」，2x2 多一行事件名和进度条，点卡片开配置
        {type: 'countdown', size: '1x1', name: '倒数时间', desc: '距离目标还有多久', icon: 'countdown.png'},
        // 日历只有一张卡片，右键菜单里切 1x1 / 2x2
        {type: 'calendar', size: '1x1', name: '日历', desc: '点开是整月，右键能换大小', icon: 'calendar.png'},
        // 金额换算：数字转人民币大写，只有 1x1 图标，点开是转写窗口
        {type: 'amount', size: '1x1', name: '金额换算', desc: '数字转人民币大写', icon: 'amount.svg'},
        // 今天吃什么：跟 mtab 一样，卡片会滚菜名，点开按一下随机停一道
        {type: 'food', size: '1x1', name: '今天吃什么', desc: '点开随机挑一道菜', icon: 'food.png'},
        // 记事本：左列表 + 右编辑区，写完点保存（Ctrl/Cmd+S）
        {type: 'note', size: '1x1', name: '备忘录', desc: '随手记想法，按标题分条', icon: 'note.png'},
        // 图片压缩：本地重编码，不上传，照 mtab 的 imageConversion 做的外壳
        {type: 'image', size: '1x1', name: '图片压缩', desc: '转 WebP / JPEG，全程本地处理', icon: 'image.png'},
        // 开发者工具箱：编码/哈希/时间戳，照 mtab 的 devTools
        {type: 'devtools', size: '1x1', name: '开发者工具箱', desc: '编码转换、哈希、时间戳', icon: 'devtools.svg'},
        // 扩展下载：图标照 mtab 前台那张 1x1 卡片。点卡片开说明面板，面板里按「下载扩展」才打包，域名自动带当前站点
        {type: 'ext', size: '1x1', name: '扩展下载', desc: '安装扩展，新标签页直达导航', icon: 'ext.png'},
        // 计算器：只有 1x1（2x2 里塞不下能按的键盘），点开是 Windows 那套键位的弹窗
        {type: 'calc', size: '1x1', name: '计算器', desc: '四则运算，键盘也能敲', icon: 'calc.png'},
        // 单位换算：只有 1x1。点开是单位换算（长度/重量/温度/面积/体积/速度/数据/时间）
        {type: 'conv', size: '1x1', name: '单位换算', desc: '单位换算，改哪边都实时出结果', icon: 'conv.png'},
        // 扫雷：只有 1x1，点开在弹窗里玩（规则移植自 sheepzh/minesweeper）
        {type: 'sweeper', size: '1x1', name: '扫雷', desc: '经典扫雷，初级到高级', icon: 'sweeper.png'},
        // 2048：只有 1x1，点开在弹窗里玩（规则移植自 gabrielecirulli/2048）
        {type: 'game2048', size: '1x1', name: '2048', desc: '同数相撞翻倍，凑到 2048', icon: 'game2048.png'},
        // 打砖块：只有 1x1，点开在弹窗里玩（玩法照 Atari 的 Breakout，复古街机风）
        {type: 'breakout', size: '1x1', name: '打砖块', desc: '挡板接球，清屏进下一关', icon: 'breakout.png'},
        // 提醒事项：功能照 mtab 的 todo，版式照 ao，配色只用微软浅色
        {type: 'todo', size: '1x1', name: '提醒事项', desc: '我的一天、重要、截止与重复', icon: 'todo.png'},
        {type: 'pomodoro', size: '1x1', name: '番茄钟', desc: '专注倒计时与离线白噪音，支持右键切 2×2', icon: 'pomodoro.svg'},
        {type: 'qrcode', size: '1x1', name: '二维码工坊', desc: '纯本地生成网址、文本与 Wi-Fi 二维码', icon: 'qrcode.svg'},
        {type: 'password', size: '1x1', name: '密码生成器', desc: '本地 CSPRNG 随机密码与强度评估', icon: 'password.svg'},
        {type: 'palette', size: '1x1', name: '配色与渐变', desc: 'HEX/RGB/HSL、WCAG 对比度与 CSS 渐变', icon: 'palette.svg'},
        {type: 'worldclock', size: '1x1', name: '世界时钟', desc: '全球主要城市昼夜时间与毫秒级秒表', icon: 'worldclock.svg'},
        {type: 'markdown', size: '1x1', name: 'Markdown', desc: '分屏即时预览编辑、自动保存与导出', icon: 'markdown.svg'}
    ];

    function paintWidgets() {
        if (!widgetListEl) {
            return;
        }

        widgetListEl.innerHTML = '';

        WIDGETS.forEach(function (w) {
            var card = document.createElement('div');
            card.className = 'li-card';

            var ico = document.createElement('span');
            ico.className = 'li-ico';

            if (w.icon) {
                ico.classList.add('is-icon');
                var im = document.createElement('img');
                im.src = assetsBase + '/assets/widgets/' + w.icon
                    + (iconVer ? '?v=' + iconVer : '');
                im.alt = '';
                im.draggable = false;
                ico.appendChild(im);
            } else {
                // 没图标的组件退回「渐变底 + 一个字」
                ico.style.background = w.bg;
                var mark = document.createElement('span');
                mark.className = 'li-widget-mark';
                mark.textContent = w.mark || '31';
                ico.appendChild(mark);
            }

            var body = document.createElement('div');
            body.className = 'li-body';

            var nm = document.createElement('span');
            nm.className = 'li-name';
            nm.textContent = w.name;

            var acts = document.createElement('div');
            acts.className = 'li-acts';

            var btn = document.createElement('button');
            btn.className = 'li-act';
            btn.type = 'button';
            btn.textContent = '添加';
            btn.insertAdjacentHTML('afterbegin', ICON_PLUS);

            btn.addEventListener('click', function () {
                btn.disabled = true;
                btn.textContent = '添加中…';

                // 日历只认 size，金额换算要个初始金额，纪念日才要那一套颜色字段
                var payload;

                if ('calendar' === w.type || 'food' === w.type || 'note' === w.type
                    || 'image' === w.type || 'devtools' === w.type
                    || 'calc' === w.type || 'conv' === w.type || 'sweeper' === w.type
                    || 'game2048' === w.type || 'breakout' === w.type
                    || 'todo' === w.type || 'pomodoro' === w.type
                    || 'qrcode' === w.type || 'password' === w.type
                    || 'palette' === w.type || 'worldclock' === w.type
                    || 'markdown' === w.type) {
                    payload = JSON.stringify({size: w.size || '1x1'});
                } else if ('amount' === w.type) {
                    // 所有小组件建出来一律 1x1，想放大右键里换
                    payload = JSON.stringify({size: '1x1', amount: '1234.56'});
                } else if ('countdown' === w.type) {
                    /*
                     * 先按「一周后」建一张，紧接着把配置面板弹出来让人改。
                     * 不弹的话卡片上就是一堆占位数字，还得自己找入口。
                     */
                    var cdDate = new Date();
                    cdDate.setDate(cdDate.getDate() + 7);

                    var cdIso = cdDate.getFullYear() + '-'
                        + String(cdDate.getMonth() + 1).padStart(2, '0') + '-'
                        + String(cdDate.getDate()).padStart(2, '0');

                    payload = JSON.stringify({
                        title: w.name,
                        event: w.name,
                        date: cdIso,
                        repeat: 'none',
                        color: '#3b82f6',
                        glow: '#1d4ed8',
                        font: 'default',
                        size: w.size || '1x1',
                        created: Date.now()
                    });
                } else {
                    payload = JSON.stringify({
                        title: w.name,
                        date: '',
                        bg: '#2f3336',
                        color: '#ffffff',
                        shade: 40
                    });
                }
                var data = new FormData();
                data.append('action', 'card-save');
                data.append('token', sortToken);
                data.append('id', '0');
                data.append('type', w.type);
                data.append('payload', payload);

                fetch(sortUrl, {
                    method: 'POST',
                    body: data,
                    credentials: 'same-origin'
                }).then(function (res) {
                    return res.json();
                }).then(function (res) {
                    if (!res || res.code !== 1) {
                        toast((res && res.msg) || '添加失败');
                        btn.disabled = false;
                        btn.textContent = '添加';
                        return;
                    }

                    var liCard = btn.closest('.li-card');

                    if (liCard) {
                        liCard.classList.add('is-added');
                    }

                    var doneEl = document.createElement('span');
                    doneEl.className = 'li-act is-done';
                    doneEl.textContent = '已添加';
                    btn.parentNode.replaceChild(doneEl, btn);

                    var newCell = mountCard(res.html, null);

                    toast(canEdit
                        ? '已添加：' + w.name
                        : '已添加：' + w.name + '（留在这台设备上）');

                    /* 倒数时间刚建出来是占位日期，直接把配置面板推上去让人改 */
                    if ('countdown' === w.type && newCell && window.el9CountdownOpen) {
                        window.el9CountdownOpen(newCell);
                    }
                }, function () {
                    toast('添加失败');
                    btn.disabled = false;
                    btn.textContent = '添加';
                });
            });

            acts.appendChild(btn);

            var ds = document.createElement('div');
            ds.className = 'li-desc';
            ds.textContent = w.desc;

            body.appendChild(nm);

            if (w.desc) {
                body.appendChild(ds);
            }

            card.appendChild(ico);
            card.appendChild(body);
            card.appendChild(acts);
            widgetListEl.appendChild(card);
        });
    }

    function setDrawerTab(name) {
        drawerTab = drawerPanes[name] ? name : 'online';

        Object.keys(drawerPanes).forEach(function (key) {
            if (drawerPanes[key]) {
                drawerPanes[key].hidden = key !== drawerTab;
            }
        });

        if (drawerTabs) {
            Array.prototype.slice.call(drawerTabs.children).forEach(function (btn) {
                btn.classList.toggle('is-active', btn.getAttribute('data-tab') === drawerTab);
            });
        }

        if ('widget' === drawerTab) {
            paintWidgets();
            return;
        }

        if ('online' === drawerTab && !libItems) {
            loadLibrary().catch(function () {});
        }
    }

    function loadLibrary() {
        if (libItems) {
            return Promise.resolve();
        }

        if (!apiUrl) {
            return Promise.reject(new Error('no api'));
        }

        var url = apiUrl + (apiUrl.indexOf('?') === -1 ? '?' : '&') + 'action=library';

        return fetch(url, {credentials: 'same-origin'})
            .then(function (res) {
                return res.json();
            })
            .then(function (res) {
                if (!res || res.code !== 1) {
                    throw new Error((res && res.msg) || '加载失败');
                }

                libItems = res.items || [];

                /*
                 * 访客：服务端算的「已添加」是默认页那份，自己后来加的它不知道 ——
                 * 用本地记的 picked 补一遍，抽屉里才不会又劝你加一次。
                 */
                if (!canEdit) {
                    var gp = guestRead().picked;

                    libItems.forEach(function (item) {
                        if (item && gp.indexOf(parseInt(item.id, 10) || 0) >= 0) {
                            item.added = true;
                        }
                    });
                }

                paintCats();
                paintLibrary();
            });
    }

    /* ---------- 分类横滑：鼠标拖 / 滚轮 . 触屏走系统滚动 ---------- */

    function initCatsScroll() {
        if (!catEl) {
            return;
        }

        var dragging = false;
        var moved = false;
        var startX = 0;
        var startLeft = 0;

        /*
         * 这里不能用 setPointerCapture：一旦捕获，后续的 click 会被
         * 重定向到容器身上，按钮自己的点击就收不到了（分类点不动就是这么来的）。
         * 改成真正开始拖的时候才在 document 上挂 move/up 监听。
         */
        function onMove(event) {
            if (!dragging) {
                return;
            }

            var dx = event.clientX - startX;

            if (!moved) {
                if (Math.abs(dx) < 4) {
                    return;
                }

                moved = true;
                catEl.classList.add('is-dragging');
            }

            catEl.scrollLeft = startLeft - dx;
            event.preventDefault();
        }

        function onUp() {
            if (!dragging) {
                return;
            }

            dragging = false;
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
            catEl.classList.remove('is-dragging');
        }

        catEl.addEventListener('pointerdown', function (event) {
            if (event.pointerType !== 'mouse' || event.button !== 0) {
                return;
            }

            dragging = true;
            moved = false;
            startX = event.clientX;
            startLeft = catEl.scrollLeft;

            document.addEventListener('pointermove', onMove);
            document.addEventListener('pointerup', onUp);
            document.addEventListener('pointercancel', onUp);
        });

        // 拖完那一下不算点击，别顺手切了分类
        catEl.addEventListener('click', function (event) {
            if (moved) {
                event.preventDefault();
                event.stopPropagation();
                moved = false;
            }
        }, true);

        // 竖滚轮转横滚，鼠标没有横向滚动条也能翻
        catEl.addEventListener('wheel', function (event) {
            if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) {
                return;
            }

            if (catEl.scrollWidth <= catEl.clientWidth) {
                return;
            }

            event.preventDefault();
            catEl.scrollLeft += event.deltaY;
        }, {passive: false});
    }

    initCatsScroll();

    function openDrawer(tab) {
        if (!drawer) {
            return;
        }

        setDrawerTab(tab || drawerTab);

        drawer.hidden = false;
        mask.hidden = false;
        body.classList.add('drawer-open');

        requestAnimationFrame(function () {
            drawer.classList.add('is-open');
            mask.classList.add('is-open');
        });

        if (addBtn) {
            addBtn.classList.add('is-on');
        }

        if (!libItems && listEl) {
            listEl.innerHTML = '<p class="drawer-tip">加载中…</p>';
        }

        loadLibrary().catch(function (err) {
            if (listEl) {
                // 用 textContent：err.message 可能夹着服务端吐回来的 HTML（500 页面）
                var tip = document.createElement('p');
                tip.className = 'drawer-tip';
                tip.textContent = err && err.message ? err.message : '加载失败';
                listEl.innerHTML = '';
                listEl.appendChild(tip);
            }
        });

        if (qEl) {
            setTimeout(function () {
                qEl.focus();
            }, 260);
        }
    }

    function closeDrawer() {
        if (!drawer) {
            return;
        }

        drawer.classList.remove('is-open');
        mask.classList.remove('is-open');
        body.classList.remove('drawer-open');

        if (addBtn) {
            addBtn.classList.remove('is-on');
        }

        setTimeout(function () {
            if (!drawer.classList.contains('is-open')) {
                drawer.hidden = true;
                mask.hidden = true;
            }
        }, 280);
    }

    /* 绿点：清掉缓存重新拉一次站库（站库是分页拉的，缓存了就用旧的） */
    var refreshBtn = document.getElementById('drawer-refresh');

    if (refreshBtn) {
        refreshBtn.addEventListener('click', function () {
            if (refreshBtn.classList.contains('is-spin')) {
                return;
            }

            refreshBtn.classList.add('is-spin');
            window.setTimeout(function () {
                refreshBtn.classList.remove('is-spin');
            }, 620);

            libItems = null;

            if (listEl) {
                listEl.innerHTML = '<p class="drawer-tip">加载中…</p>';
            }

            loadLibrary().catch(function () {
                if (!listEl) {
                    return;
                }

                var tip = document.createElement('p');
                tip.className = 'drawer-tip';
                tip.textContent = '加载失败，稍后再试';
                listEl.innerHTML = '';
                listEl.appendChild(tip);
            });
        });
    }

    /*
     * 访客拿到的抽屉是同一套（在线添加 / 卡片组件都能用），只是「手动添加」
     * 那个 tab 点了会提示登录 —— 见 setDrawerTab。
     */
    if (addBtn && drawer) {
        addBtn.addEventListener('click', function () {
            if (drawer.classList.contains('is-open')) {
                closeDrawer();
            } else {
                openDrawer();
            }
        });

        mask.addEventListener('click', closeDrawer);

        if (drawerTabs) {
            drawerTabs.addEventListener('click', function (event) {
                var btn = event.target.closest('button[data-tab]');

                if (btn) {
                    setDrawerTab(btn.getAttribute('data-tab'));
                }
            });
        }

        if (closeBtn) {
            closeBtn.addEventListener('click', closeDrawer);
        }

        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && drawer.classList.contains('is-open')) {
                closeDrawer();
            }
        });

        if (qEl) {
            qEl.addEventListener('input', function () {
                libQ = qEl.value.trim().toLowerCase();
                paintLibrary();
            });
        }

        var emptyAdd = document.getElementById('empty-add');

        if (emptyAdd) {
            emptyAdd.addEventListener('click', openDrawer);
        }

        // 支持 /nav#add 直接打开
        if (window.location.hash === '#add') {
            openDrawer();
        }

        // 自己新增一条站点（不开放图片上传，图标由服务端抓）
        var newForm = document.getElementById('new-form');

        if (newForm) {
            var newName = document.getElementById('new-name');
            var newUrl = document.getElementById('new-url');
            var newDesc = document.getElementById('new-desc');
            var newText = document.getElementById('new-text');
            var newIcon = document.getElementById('new-icon');
            var newFetch = document.getElementById('new-fetch');
            var newSaveNext = document.getElementById('new-save-next');
            var newColors = document.getElementById('new-colors');
            var newBg = '';

            var COLOR_LIST = ['', '#1d9bf0', '#ffb400', '#f4212e', '#8a5a3c', '#78b159', '#134b7e', '#c3a06a', '#3b1220', '#1a2a6c'];

            function paintColors() {
                if (!newColors) {
                    return;
                }

                newColors.innerHTML = '';

                COLOR_LIST.forEach(function (color) {
                    var dot = document.createElement('button');
                    dot.type = 'button';
                    dot.className = 'mn-color' + (color === newBg ? ' is-active' : '');

                    if ('' === color) {
                        dot.classList.add('is-none');
                        dot.title = '无底色';
                    } else {
                        dot.style.background = color;
                    }

                    dot.addEventListener('click', function () {
                        newBg = color;
                        paintColors();
                    });

                    newColors.appendChild(dot);
                });
            }

            paintColors();

            // 获取图标：把 favicon 地址填进去，保存时后端还会再试一次抓取
            if (newFetch) {
                newFetch.addEventListener('click', function () {
                    var raw = (newUrl.value || '').trim();

                    if (!raw) {
                        toast('先填网址');
                        return;
                    }

                    var url = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;

                    try {
                        var host = new URL(url).hostname;
                        newIcon.value = 'https://' + host + '/favicon.ico';
                        toast('已填入 favicon 地址');
                    } catch (e) {
                        toast('网址格式不对');
                    }
                });
            }

            function submitNew(continueAfter) {
                var name = (newName.value || '').trim();
                var url = cleanUrl(newUrl.value || '');
                var icon = cleanUrl(newIcon.value || '');

                if (!name || !url) {
                    toast('名称和网址都要填');
                    return;
                }

                /*
                 * 伪协议在提交前就挡掉：原来服务端会给它补 https:// 变成
                 * https://javascript:... 存进库，虽然不执行但那条书签就废了。
                 */
                if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:\/\//i.test(url)) {
                    toast('网址只支持 http / https');
                    return;
                }

                var btn = newForm.querySelector('.mn-save');

                if (btn) {
                    btn.disabled = true;
                }

                var targetCat = activeCat || 'all';
                var data = new FormData();
                data.append('action', 'add-new');
                data.append('token', sortToken);
                data.append('name', name);
                data.append('url', url);
                data.append('desc', (newDesc.value || '').trim());
                data.append('text_icon', (newText.value || '').trim());
                data.append('icon', icon);
                data.append('bg', newBg);
                data.append('cat_id', targetCat);

                fetch(sortUrl, {method: 'POST', body: data, credentials: 'same-origin'})
                    .then(function (res) {
                        return res.json();
                    })
                    .then(function (res) {
                        if (!res || res.code !== 1) {
                            toast((res && res.msg) || '添加失败');
                            return;
                        }

                        var emptyState = document.getElementById('empty-state');

                        if (emptyState) {
                            emptyState.parentNode.removeChild(emptyState);
                        }

                        var made = cellHtml(res.item);
                        var finalCat = (res.item && res.item.catId) ? res.item.catId : targetCat;
                        made.setAttribute('data-cat', finalCat);

                        /*
                         * 访客手动加的站点没有服务端 id（回来是 0），给一个本机 id，
                         * 否则几条本地书签会撞成同一个 key，删一条全消失。
                         */
                        if (!canEdit && !parseInt(res.item.id, 10)) {
                            made.setAttribute('data-id', guestCardId());
                        }

                        grid.appendChild(made);
                        applyFilter();
                        updateTotal(1);
                        libItems = null;

                        if (!canEdit) {
                            guestAddCell(made, cellKey(made));
                        }

                        if (continueAfter) {
                            newName.value = '';
                            newUrl.value = '';
                            newDesc.value = '';
                            newText.value = '';
                            newIcon.value = '';
                            newBg = '';
                            paintColors();
                            newUrl.focus();
                        } else {
                            newName.value = '';
                            newUrl.value = '';
                            newDesc.value = '';
                            newText.value = '';
                            newIcon.value = '';
                        }

                        toast(canEdit
                            ? '已添加：' + res.item.name
                            : '已添加：' + res.item.name + '（留在这台设备上）');
                    })
                    .catch(function () { toast('添加失败'); })
                    .then(function () {
                        if (btn) {
                            btn.disabled = false;
                        }
                    });
            }

            newForm.addEventListener('submit', function (event) {
                event.preventDefault();
                submitNew(false);
            });

            if (newSaveNext) {
                newSaveNext.addEventListener('click', function () {
                    submitNew(true);
                });
            }
        }

        if (listEl) {
            listEl.addEventListener('click', function (event) {
                var btn = event.target.closest('.li-add');

                if (!btn) {
                    return;
                }

                var linkId = btn.getAttribute('data-id');

                btn.disabled = true;
                btn.textContent = '添加中';

                var targetCat = activeCat || 'all';
                var data = new FormData();
                data.append('action', 'add-site');
                data.append('token', sortToken);
                data.append('link_id', linkId);
                data.append('cat_id', targetCat);

                fetch(sortUrl, {
                    method: 'POST',
                    body: data,
                    credentials: 'same-origin'
                }).then(function (res) {
                    return res.json();
                }).then(function (res) {
                    if (!res || res.code !== 1) {
                        toast((res && res.msg) || '添加失败');
                        btn.disabled = false;
                        btn.textContent = '添加';
                        return;
                    }

                    var liCard = btn.closest('.li-card');

                    if (liCard) {
                        liCard.classList.add('is-added');
                    }

                    var doneEl = document.createElement('span');
                    doneEl.className = 'li-act is-done';
                    doneEl.textContent = '已添加';
                    btn.parentNode.replaceChild(doneEl, btn);

                    if (grid) {
                        var emptyState = document.getElementById('empty-state');

                        if (emptyState) {
                            emptyState.parentNode.removeChild(emptyState);
                        }

                        var addedCell = cellHtml(res.item);
                        var finalCat = (res.item && res.item.catId) ? res.item.catId : targetCat;
                        addedCell.setAttribute('data-cat', finalCat);

                        grid.appendChild(addedCell);

                        /* 访客：这条只在这台设备上，记进本地 */
                        if (!canEdit) {
                            guestAddCell(addedCell, cellKey(addedCell));
                            guestPick(res.item.id);
                        }

                        applyFilter();
                        updateTotal(1);
                        layoutRefresh();
                    }

                    toast(canEdit
                        ? '已添加：' + res.item.name
                        : '已添加：' + res.item.name + '（留在这台设备上）');
                }, function () {
                    toast('添加失败');
                    btn.disabled = false;
                    btn.textContent = '添加';
                });
            });
        }
    }

    /* ---------- 页脚签名：服务器抓不到接口时由浏览器补一刀 ---------- */

    /*
     * 页脚那句「微言」本来是 PHP 抓的（Widget::siteBio）。
     * 但有的服务器出网被墙、或者 curl / allow_url_fopen 全关，
     * 抓回来是空串，页脚就一路退到站点描述 —— 看着像「签名接口坏了」。
     * 所以 PHP 那边没抓到接口时会把地址丢下来，这里用浏览器再抓一次，
     * 抓到就换掉那段文字，抓不到就保持原样（不闪、不报错）。
     */
    function paintApiBio(foot, text) {
        var bio = foot.querySelector('.foot-bio');

        if (!text) {
            return;
        }

        if (!bio) {
            bio = document.createElement('span');
            bio.className = 'foot-bio';
            foot.appendChild(bio);
        }

        bio.textContent = text;
    }

    function loadApiBio() {
        var foot = document.querySelector('.foot[data-bio-api]');

        if (!foot) {
            return;
        }

        var url = foot.getAttribute('data-bio-api') || '';

        /* 服务端已按 safeHost 过滤，前端再确认一次只认 http(s) */
        if (!/^https?:\/\//i.test(url)) {
            return;
        }

        var ttlMin = parseInt(foot.getAttribute('data-bio-ttl'), 10);
        ttlMin = isNaN(ttlMin) ? 10 : ttlMin;
        /* 0 表示主题里关掉了缓存，那就每次都重新抓 */
        var ttl = ttlMin * 60 * 1000;
        var key = 'el9:bio:' + url;
        var store = null;

        try {
            store = window.localStorage;
        } catch (e) {
            store = null;
        }

        /* 缓存跟 PHP 那边同一档 TTL，刷新页面不再重复请求 */
        if (store && ttl > 0) {
            try {
                var saved = JSON.parse(store.getItem(key) || 'null');

                if (saved && saved.v && Date.now() - saved.t < ttl) {
                    paintApiBio(foot, saved.v);
                    return;
                }
            } catch (e) {
                /* 缓存坏了就当没有 */
            }
        }

        if (!window.fetch) {
            return;
        }

        fetch(url, { credentials: 'omit', cache: 'no-store' }).then(function (res) {
            var type = (res.headers.get('content-type') || '').toLowerCase();

            /* 接口挂了多半返回一张 HTML 错误页，别把那堆标签塞进页脚 */
            if (!res.ok || type.indexOf('text/plain') < 0) {
                return '';
            }

            return res.text();
        }).then(function (raw) {
            var text = String(raw || '')
                .replace(/<[^>]*>/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();

            if (!text) {
                return;
            }

            if (text.length > 120) {
                text = text.slice(0, 120);
            }

            paintApiBio(foot, text);

            if (store && ttl > 0) {
                try {
                    store.setItem(key, JSON.stringify({ v: text, t: Date.now() }));
                } catch (e) {
                    /* 隐私模式下写不进就算了 */
                }
            }
        }).catch(function () {
            /* 抓不到就保持服务端那句 */
        });
    }

    loadApiBio();

    /* 访客的本地记录：顺序 / 藏起来的 / 改过的名字 / 备忘录 */
    guestApply();
    initItabCategories();

    /* ---------- 键盘快捷键 ---------- */
    /*
     * 只留两条真高频的路径，不维护任何「当前选中的格子」状态：
     *   ⌘/Ctrl+K 或 /   → 聚焦搜索框
     *   Esc             → 清空搜索
     *
     * 1.8.0 曾经加过「方向键在网格里走位、选中的格子套一圈蓝框」。实际用下来，
     * 鼠标点一下图标浏览器也会派 focusin，被当成「键盘进入网格」套上那圈框，
     * 而鼠标操作不会去按 Esc，框就一路挂着，看着像卡住 —— 索性整个删掉。
     * 网格里的走位交回浏览器原生 Tab 顺序，不再自己算最近邻、也不再画框。
     */
    document.addEventListener('keydown', function (event) {
        var key = event.key;
        var el = document.activeElement;
        var typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

        /*
         * ⌘/Ctrl + K：浏览器自己也拿它聚焦地址栏，所以要 preventDefault 才抢得到。
         * 输入框里也允许 —— 正在写字时想换个词是常有的事。
         */
        if ((event.metaKey || event.ctrlKey) && ('k' === key || 'K' === key)) {
            if (input) {
                event.preventDefault();
                input.focus();
                input.select();
            }

            return;
        }

        /* 正在输入框里打字时 "/" 只是个普通字符，别抢 */
        if ('/' === key && !event.metaKey && !event.ctrlKey && !event.altKey) {
            if (typing) {
                return;
            }

            if (input) {
                event.preventDefault();
                input.focus();
            }

            return;
        }

        if ('Escape' === key && catEditModal && !catEditModal.hidden) {
            closeCatEditModal();
            event.preventDefault();
            return;
        }

        if ('Escape' === key && catMoveModal && !catMoveModal.hidden) {
            closeMoveCat();
            event.preventDefault();
            return;
        }

        if ('Escape' === key && !typing && input && '' !== input.value) {
            input.value = '';
            syncClear();
            event.preventDefault();
        }

        if (event.altKey && !typing && !body.classList.contains('is-minimal')) {
            if ('ArrowUp' === key) {
                event.preventDefault();
                stepCategory(-1);
            } else if ('ArrowDown' === key) {
                event.preventDefault();
                stepCategory(1);
            }
        }
    });

    /* ---------- 图标兜底 ---------- */

    currentCells().forEach(function (cell) {
        var img = cell.querySelector('.app-icon img');

        if (img && img.complete && img.naturalWidth === 0) {
            img.parentNode.classList.add('is-fallback');
            img.remove();
        }
    });
})();
