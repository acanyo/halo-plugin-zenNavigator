/*
 * 开发者工具箱
 *
 * 照 mtab 的 devTools 搬：左侧分类树 + 搜索，右侧当前工具。
 * 22 个工具里 21 个可用（SM2 需要国密算法库，见文件末尾说明）。
 * 编码/哈希/加密都走浏览器原生能力（Web Crypto），不引第三方库。
 */
(function () {
    'use strict';

    var sheet = document.getElementById('devtools-sheet');

    if (!sheet) {
        return;
    }

    var listEl = document.getElementById('dt-cats');
    var mainEl = document.getElementById('dt-main');
    var searchEl = document.getElementById('dt-search');

    var current = 'jsonFormat';
    var keyword = '';

    /* ---------- 小工具 ---------- */

    function el(tag, cls, html) {
        var node = document.createElement(tag);

        if (cls) {
            node.className = cls;
        }

        if (html !== undefined) {
            node.innerHTML = html;
        }

        return node;
    }

    function $(sel, root) {
        return (root || mainEl).querySelector(sel);
    }

    function toast(msg) {
        if (window.el9Toast) {
            window.el9Toast(msg);
        }
    }

    function download(name, text, type) {
        var blob = new Blob([text], { type: type || 'text/plain;charset=utf-8' });
        var a = document.createElement('a');

        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);

        window.setTimeout(function () {
            URL.revokeObjectURL(a.href);
        }, 1000);
    }

    function copy(text) {
        if (!text) {
            return;
        }

        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
                toast('已复制');
            }, fallback);
            return;
        }

        fallback();

        function fallback() {
            var ta = el('textarea');

            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();

            try {
                document.execCommand('copy');
                toast('已复制');
            } catch (e) {
                toast('复制失败');
            }

            document.body.removeChild(ta);
        }
    }

    function bytesOf(len) {
        return len < 1024 ? len + ' B' : (len / 1024).toFixed(2) + ' KB';
    }

    /* ---------- MD5（Web Crypto 不提供，自己算） ---------- */

    function md5(str) {
        function rl(n, c) {
            return (n << c) | (n >>> (32 - c));
        }

        function au(x, y) {
            var l = (x & 0xFFFF) + (y & 0xFFFF);
            return (((x >> 16) + (y >> 16) + (l >> 16)) << 16) | (l & 0xFFFF);
        }

        function cmn(q, a, b, x, s, t) {
            return au(rl(au(au(a, q), au(x, t)), s), b);
        }

        function ff(a, b, c, d, x, s, t) {
            return cmn((b & c) | (~b & d), a, b, x, s, t);
        }

        function gg(a, b, c, d, x, s, t) {
            return cmn((b & d) | (c & ~d), a, b, x, s, t);
        }

        function hh(a, b, c, d, x, s, t) {
            return cmn(b ^ c ^ d, a, b, x, s, t);
        }

        function ii(a, b, c, d, x, s, t) {
            return cmn(c ^ (b | ~d), a, b, x, s, t);
        }

        function sb(s) {
            var i;
            var nblk = ((s.length + 8) >> 6) + 1;
            var blks = new Array(nblk * 16);

            for (i = 0; i < nblk * 16; i++) {
                blks[i] = 0;
            }

            for (i = 0; i < s.length; i++) {
                blks[i >> 2] |= s.charCodeAt(i) << ((i % 4) * 8);
            }

            blks[i >> 2] |= 0x80 << ((i % 4) * 8);
            blks[nblk * 16 - 2] = s.length * 8;
            return blks;
        }

        var utf = unescape(encodeURIComponent(str));
        var x = sb(utf);
        var a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;

        for (var i = 0; i < x.length; i += 16) {
            var oa = a, ob = b, oc = c, od = d;
            a = ff(a, b, c, d, x[i], 7, -680876936);
            d = ff(d, a, b, c, x[i + 1], 12, -389564586);
            c = ff(c, d, a, b, x[i + 2], 17, 606105819);
            b = ff(b, c, d, a, x[i + 3], 22, -1044525330);
            a = ff(a, b, c, d, x[i + 4], 7, -176418897);
            d = ff(d, a, b, c, x[i + 5], 12, 1200080426);
            c = ff(c, d, a, b, x[i + 6], 17, -1473231341);
            b = ff(b, c, d, a, x[i + 7], 22, -45705983);
            a = ff(a, b, c, d, x[i + 8], 7, 1770035416);
            d = ff(d, a, b, c, x[i + 9], 12, -1958414417);
            c = ff(c, d, a, b, x[i + 10], 17, -42063);
            b = ff(b, c, d, a, x[i + 11], 22, -1990404162);
            a = ff(a, b, c, d, x[i + 12], 7, 1804603682);
            d = ff(d, a, b, c, x[i + 13], 12, -40341101);
            c = ff(c, d, a, b, x[i + 14], 17, -1502002290);
            b = ff(b, c, d, a, x[i + 15], 22, 1236535329);
            a = gg(a, b, c, d, x[i + 1], 5, -165796510);
            d = gg(d, a, b, c, x[i + 6], 9, -1069501632);
            c = gg(c, d, a, b, x[i + 11], 14, 643717713);
            b = gg(b, c, d, a, x[i], 20, -373897302);
            a = gg(a, b, c, d, x[i + 5], 5, -701558691);
            d = gg(d, a, b, c, x[i + 10], 9, 38016083);
            c = gg(c, d, a, b, x[i + 15], 14, -660478335);
            b = gg(b, c, d, a, x[i + 4], 20, -405537848);
            a = gg(a, b, c, d, x[i + 9], 5, 568446438);
            d = gg(d, a, b, c, x[i + 14], 9, -1019803690);
            c = gg(c, d, a, b, x[i + 3], 14, -187363961);
            b = gg(b, c, d, a, x[i + 8], 20, 1163531501);
            a = gg(a, b, c, d, x[i + 13], 5, -1444681467);
            d = gg(d, a, b, c, x[i + 2], 9, -51403784);
            c = gg(c, d, a, b, x[i + 7], 14, 1735328473);
            b = gg(b, c, d, a, x[i + 12], 20, -1926607734);
            a = hh(a, b, c, d, x[i + 5], 4, -378558);
            d = hh(d, a, b, c, x[i + 8], 11, -2022574463);
            c = hh(c, d, a, b, x[i + 11], 16, 1839030562);
            b = hh(b, c, d, a, x[i + 14], 23, -35309556);
            a = hh(a, b, c, d, x[i + 1], 4, -1530992060);
            d = hh(d, a, b, c, x[i + 4], 11, 1272893353);
            c = hh(c, d, a, b, x[i + 7], 16, -155497632);
            b = hh(b, c, d, a, x[i + 10], 23, -1094730640);
            a = hh(a, b, c, d, x[i + 13], 4, 681279174);
            d = hh(d, a, b, c, x[i], 11, -358537222);
            c = hh(c, d, a, b, x[i + 3], 16, -722521979);
            b = hh(b, c, d, a, x[i + 6], 23, 76029189);
            a = hh(a, b, c, d, x[i + 9], 4, -640364487);
            d = hh(d, a, b, c, x[i + 12], 11, -421815835);
            c = hh(c, d, a, b, x[i + 15], 16, 530742520);
            b = hh(b, c, d, a, x[i + 2], 23, -995338651);
            a = ii(a, b, c, d, x[i], 6, -198630844);
            d = ii(d, a, b, c, x[i + 7], 10, 1126891415);
            c = ii(c, d, a, b, x[i + 14], 15, -1416354905);
            b = ii(b, c, d, a, x[i + 5], 21, -57434055);
            a = ii(a, b, c, d, x[i + 12], 6, 1700485571);
            d = ii(d, a, b, c, x[i + 3], 10, -1894986606);
            c = ii(c, d, a, b, x[i + 10], 15, -1051523);
            b = ii(b, c, d, a, x[i + 1], 21, -2054922799);
            a = ii(a, b, c, d, x[i + 8], 6, 1873313359);
            d = ii(d, a, b, c, x[i + 15], 10, -30611744);
            c = ii(c, d, a, b, x[i + 6], 15, -1560198380);
            b = ii(b, c, d, a, x[i + 13], 21, 1309151649);
            a = ii(a, b, c, d, x[i + 4], 6, -145523070);
            d = ii(d, a, b, c, x[i + 11], 10, -1120210379);
            c = ii(c, d, a, b, x[i + 2], 15, 718787259);
            b = ii(b, c, d, a, x[i + 9], 21, -343485551);
            a = au(a, oa);
            b = au(b, ob);
            c = au(c, oc);
            d = au(d, od);
        }

        return [a, b, c, d].map(function (n) {
            var s = '';

            for (var j = 0; j < 4; j++) {
                s += ('0' + ((n >> (j * 8)) & 0xFF).toString(16)).slice(-2);
            }

            return s;
        }).join('');
    }

    /* Web Crypto 只在 HTTPS / localhost 下可用，http 站上 crypto.subtle 是 undefined */
    var HAS_SUBTLE = !!(window.crypto && window.crypto.subtle && window.crypto.subtle.digest);

    /* ---------- SHA-1 / SHA-256（纯 JS，不依赖 Web Crypto） ---------- */

    function utf8Bytes(str) {
        var out = [];
        var enc = unescape(encodeURIComponent(str));

        for (var i = 0; i < enc.length; i++) {
            out.push(enc.charCodeAt(i));
        }

        return out;
    }

    function toHex(words) {
        return words.map(function (w) {
            return ('00000000' + (w >>> 0).toString(16)).slice(-8);
        }).join('');
    }

    function padWords(bytes) {
        var len = bytes.length;
        var words = [];

        for (var i = 0; i < len; i++) {
            words[i >> 2] = (words[i >> 2] || 0) | (bytes[i] << (24 - (i % 4) * 8));
        }

        words[len >> 2] = (words[len >> 2] || 0) | (0x80 << (24 - (len % 4) * 8));

        var total = (((len + 8) >> 6) + 1) * 16;

        for (i = words.length; i < total; i++) {
            words[i] = 0;
        }

        words[total - 2] = Math.floor(len * 8 / 4294967296);
        words[total - 1] = (len * 8) >>> 0;
        return words;
    }

    function sha256(str) {
        var K = [
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
            0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
            0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
            0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
        ];
        var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
        var w = padWords(utf8Bytes(str));

        for (var i = 0; i < w.length; i += 16) {
            var m = w.slice(i, i + 16);
            var W = m.slice(0);

            for (var t = 16; t < 64; t++) {
                var s0 = (rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3)) >>> 0;
                var s1 = (rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10)) >>> 0;
                W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
            }

            var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];

            for (t = 0; t < 64; t++) {
                var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
                var ch = ((e & f) ^ (~e & g)) >>> 0;
                var t1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
                var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
                var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
                var t2 = (S0 + maj) >>> 0;

                h = g; g = f; f = e; e = (d + t1) >>> 0;
                d = c; c = b; b = a; a = (t1 + t2) >>> 0;
            }

            H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
            H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
        }

        return toHex(H);
    }

    function sha1(str) {
        var w = padWords(utf8Bytes(str));
        var H = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];

        for (var i = 0; i < w.length; i += 16) {
            var W = w.slice(i, i + 16);

            for (var t = 16; t < 80; t++) {
                W[t] = rotl(W[t - 3] ^ W[t - 8] ^ W[t - 14] ^ W[t - 16], 1);
            }

            var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4];

            for (t = 0; t < 80; t++) {
                var f, k;

                if (t < 20) {
                    f = (b & c) | (~b & d); k = 0x5a827999;
                } else if (t < 40) {
                    f = b ^ c ^ d; k = 0x6ed9eba1;
                } else if (t < 60) {
                    f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc;
                } else {
                    f = b ^ c ^ d; k = 0xca62c1d6;
                }

                var temp = (rotl(a, 5) + (f >>> 0) + e + k + W[t]) >>> 0;

                e = d; d = c; c = rotl(b, 30); b = a; a = temp;
            }

            H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0;
            H[3] = (H[3] + d) >>> 0; H[4] = (H[4] + e) >>> 0;
        }

        return H.map(function (x) {
            return ('00000000' + x.toString(16)).slice(-8);
        }).join('');
    }

    function rotr(x, n) {
        return ((x >>> n) | (x << (32 - n))) >>> 0;
    }

    function rotl(x, n) {
        return ((x << n) | (x >>> (32 - n))) >>> 0;
    }

    /* ---------- 编码工具 ---------- */

    function b64encode(str) {
        return btoa(unescape(encodeURIComponent(str)));
    }

    function b64decode(str) {
        return decodeURIComponent(escape(atob(str.replace(/\s/g, ''))));
    }

    /* ---------- 工具定义 ---------- */

    /*
     * 工具内容照 mtab 的 devTools 组件搭：
     * 每个工具都是 .tool-panel > .panel-header(.panel-title) + 内容 + .btn-group + .info-msg，
     * 类名、按钮顺序、说明文字、参考区一律照抄，样式在 card.css 里（都挂在 .dt-root 下）。
     */

    var TOOLS = {};

    /* 定时器（时间戳那个每秒刷新）切走工具时要清掉 */
    var tickTimer = null;
    var ctxMenu = null;

    function stopTick() {
        if (tickTimer) {
            window.clearInterval(tickTimer);
            tickTimer = null;
        }
    }

    function panel(title) {
        return '<div class="tool-panel">'
            + '<div class="panel-header"><div><div class="panel-title">' + title + '</div></div></div>';
    }

    function escHtml(s) {
        return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function pad2(n) {
        return (n < 10 ? '0' : '') + n;
    }

    /* 点击复制按钮的统一处理：按钮自带 data-copy 或由回调现取 */
    function bindCopy(root) {
        root.addEventListener('click', function (e) {
            var btn = e.target.closest('[data-copy]');

            if (!btn) {
                return;
            }

            copy(btn.getAttribute('data-copy'));
        });
    }

    /* ---------- 1. JSON 格式化 / 压缩 / 校验 ---------- */

    TOOLS.jsonFormat = {
        label: 'JSON 格式化',
        render: function (host) {
            host.innerHTML = panel('JSON 格式化 / 压缩 / 校验')
                + '<div class="two-col">'
                + '<div class="col">'
                + '<label class="label">输入 JSON</label>'
                + '<textarea class="textarea h-full" id="jf-in" spellcheck="false"'
                + ' placeholder=\'{"name": "张三", "age": 25, "tags": ["dev", "admin"]}\'></textarea>'
                + '</div>'
                + '<div class="col">'
                + '<label class="label">输出结果</label>'
                + '<div class="jf-slot" id="jf-slot"></div>'
                + '</div>'
                + '</div>'
                + '<div class="btn-group" id="jf-btns">'
                + '<button class="btn btn-primary" data-act="format">格式化</button>'
                + '<button class="btn btn-warning" data-act="minify">压缩</button>'
                + '<button class="btn btn-info" data-act="check">校验</button>'
                + '<button class="btn btn-danger" data-act="clear">清空</button>'
                + '<div class="btn-spacer"></div>'
                + '</div>'
                + '</div>';

            var input = document.getElementById('jf-in');
            var slot = document.getElementById('jf-slot');
            var btns = document.getElementById('jf-btns');

            var parsed = null;      // 树视图用的对象，null = 不在树模式
            var text = '';          // 格式化 / 压缩后的字符串
            var collapsed = {};     // 折叠掉的路径
            var extraBtns = [];     // 展开全部 / 折叠全部 / 复制

            function emptyBox() {
                slot.innerHTML = '<div class="output-empty">'
                    + '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
                    + ' stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">'
                    + '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>'
                    + '<polyline points="14 2 14 8 20 8"></polyline>'
                    + '<line x1="16" y1="13" x2="8" y2="13"></line>'
                    + '<line x1="16" y1="17" x2="8" y2="17"></line>'
                    + '<polyline points="10 9 9 9 8 9"></polyline>'
                    + '</svg><span>格式化结果将显示在这里</span></div>';
            }

            function errorBox(msg) {
                slot.innerHTML = '<div class="error-msg">' + escHtml(msg) + '</div>';
            }

            /* 一条条拍平成表格行（跟 mtab 的递归完全一致） */
            function buildRows(value) {
                var rows = [];

                (function walk(node, key, path, depth, last) {
                    var isArr = Array.isArray(node);
                    var isObj = node !== null && typeof node === 'object';
                    var type = node === null ? 'null' : (isArr ? 'array' : typeof node);
                    var isCollapsed = !!collapsed[path];

                    if (isObj) {
                        var pairs = isArr
                            ? node.map(function (v, i) { return [i, v]; })
                            : Object.keys(node).map(function (k) { return [k, node[k]]; });

                        rows.push({
                            path: path, key: key, depth: depth, expandable: true, type: type,
                            preview: isArr ? '[' : '{', childCount: pairs.length, comma: !last
                        });

                        if (!isCollapsed) {
                            pairs.forEach(function (pair, i) {
                                walk(pair[1], pair[0],
                                    isArr ? path + '[' + pair[0] + ']' : path + '.' + pair[0],
                                    depth + 1, i === pairs.length - 1);
                            });

                            rows.push({
                                path: path + '__close', key: null, depth: depth, expandable: false,
                                type: 'bracket', display: isArr ? ']' : '}', comma: !last
                            });
                        }
                    } else {
                        rows.push({
                            path: path, key: key, depth: depth, expandable: false, type: type,
                            display: node === null ? 'null' : (typeof node === 'string' ? '"' + node + '"' : String(node)),
                            comma: !last
                        });
                    }
                })(value, null, '$', 0, true);

                return rows;
            }

            function paintTree() {
                var rows = buildRows(parsed);

                slot.innerHTML = '<div class="tree-view">' + rows.map(function (row) {
                    var gutter = '<span class="tree-gutter">' + (row.expandable
                        ? '<span class="toggle-icon' + (collapsed[row.path] ? ' collapsed' : '') + '">'
                        + '<svg width="12" height="12" viewBox="0 0 12 12"><polyline points="4,2 8,6 4,10"'
                        + ' fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"'
                        + ' stroke-linejoin="round"></polyline></svg></span>'
                        : '') + '</span>';

                    var body = '<span class="tree-content" style="padding-left:' + (row.depth * 20) + 'px">'
                        + (null === row.key ? ''
                            : '<span class="node-key">"' + escHtml(row.key) + '"</span><span class="node-colon">: </span>')
                        + (row.expandable
                            ? '<span class="node-bracket">' + row.preview + '</span>'
                            : '<span class="node-' + row.type + '">' + escHtml(row.display) + '</span>')
                        + (row.comma ? '<span class="node-comma">,</span>' : '')
                        + (row.expandable && collapsed[row.path]
                            ? '<span class="collapsed-count">' + row.childCount + ' '
                              + ('array' === row.type ? '项' : '个属性') + '</span>'
                            : '')
                        + '</span>';

                    return '<div class="tree-row" data-path="' + escHtml(row.path) + '">' + gutter + body + '</div>';
                }).join('') + '</div>';
            }

            function highlight(str) {
                return escHtml(str).replace(
                    /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
                    function (m) {
                        var cls = 'hl-number';

                        if (/^"/.test(m)) {
                            if (/:$/.test(m)) {
                                cls = 'hl-key';
                                return '<span class="' + cls + '">' + m.slice(0, -1) + '</span>:';
                            }

                            cls = 'hl-string';
                        } else if (/true|false/.test(m)) {
                            cls = 'hl-boolean';
                        } else if (/null/.test(m)) {
                            cls = 'hl-null';
                        }

                        return '<span class="' + cls + '">' + m + '</span>';
                    }
                );
            }

            function paintPlain() {
                slot.innerHTML = '<pre class="output-box">' + highlight(text) + '</pre>';
            }

            function clearExtra() {
                extraBtns.forEach(function (b) {
                    if (b.parentNode) {
                        b.parentNode.removeChild(b);
                    }
                });
                extraBtns = [];
            }

            function addExtra() {
                clearExtra();

                var expand = el('button', 'btn', '展开全部');
                var fold = el('button', 'btn', '折叠全部');
                var copyBtn = el('button', 'btn btn-info', '复制');

                expand.setAttribute('type', 'button');
                fold.setAttribute('type', 'button');
                copyBtn.setAttribute('type', 'button');

                expand.addEventListener('click', function () {
                    collapsed = {};
                    paintTree();
                    expand.textContent = '已展开';
                });

                fold.addEventListener('click', function () {
                    collapsed = {};
                    (function walk(node, path) {
                        if (node !== null && typeof node === 'object') {
                            collapsed[path] = true;
                            (Array.isArray(node)
                                ? node.map(function (v, i) { return [i, v]; })
                                : Object.keys(node).map(function (k) { return [k, node[k]]; })
                            ).forEach(function (pair) {
                                walk(pair[1], Array.isArray(node) ? path + '[' + pair[0] + ']' : path + '.' + pair[0]);
                            });
                        }
                    })(parsed, '$');
                    paintTree();
                });

                copyBtn.addEventListener('click', function () {
                    copy(text);
                });

                btns.appendChild(expand);
                btns.appendChild(fold);
                btns.appendChild(copyBtn);
                extraBtns = [expand, fold, copyBtn];
            }

            function parseInput() {
                var raw = input.value.trim();

                if (!raw) {
                    return undefined;
                }

                try {
                    return JSON.parse(raw);
                } catch (e) {
                    /* 单引号 / 没引号的键，先修一遍再试（mtab 同款容错） */
                    var fixed = raw.replace(/'/g, '"')
                        .replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/g, '$1"$2":')
                        .replace(/,(\s*[}\]])/g, '$1');

                    return JSON.parse(fixed);
                }
            }

            function format(minify) {
                if (!input.value.trim()) {
                    return;
                }

                var obj;

                try {
                    obj = parseInput();
                } catch (e) {
                    parsed = null;
                    text = '';
                    clearExtra();
                    errorBox('解析错误: ' + e.message);
                    return;
                }

                collapsed = {};

                if (minify) {
                    parsed = null;
                    text = JSON.stringify(obj);
                    clearExtra();
                    paintPlain();
                } else {
                    parsed = obj;
                    text = JSON.stringify(obj, null, 2);
                    paintTree();
                    addExtra();
                }
            }

            function check() {
                if (!input.value.trim()) {
                    slot.innerHTML = '';
                    return;
                }

                try {
                    parseInput();
                    toast('JSON 格式正确！');
                } catch (e) {
                    errorBox('校验失败: ' + e.message);
                }
            }

            function reset() {
                input.value = '';
                parsed = null;
                text = '';
                collapsed = {};
                clearExtra();
                emptyBox();
            }

            host.addEventListener('click', function (e) {
                var btn = e.target.closest('.btn-group [data-act]');
                var row = e.target.closest('.tree-row');

                if (row && !ctxMenu) {
                    var path = row.getAttribute('data-path');

                    if (collapsed[path]) {
                        delete collapsed[path];
                    } else if (null !== path && parsed !== null) {
                        /* 只有容器才折叠，叶子点了没反应 */
                        var rows = buildRows(parsed).filter(function (r) { return r.path === path && r.expandable; });
                        if (rows.length) {
                            collapsed[path] = true;
                        }
                    }

                    paintTree();
                    return;
                }

                if (!btn) {
                    return;
                }

                var act = btn.getAttribute('data-act');

                if ('format' === act) {
                    format(false);
                } else if ('minify' === act) {
                    format(true);
                } else if ('check' === act) {
                    check();
                } else if ('clear' === act) {
                    reset();
                }
            });

            /* 右键菜单：复制键名 / 值 / 节点 JSON / 路径 */
            host.addEventListener('contextmenu', function (e) {
                var row = e.target.closest('.tree-row');

                if (!row || null === parsed) {
                    return;
                }

                e.preventDefault();
                /* 只弹自己这套菜单：不放行的话书签页的右键菜单会同时冒出来 */
                e.stopPropagation();
                showMenu(e.clientX, e.clientY, row.getAttribute('data-path'));
            });

            function nodeAt(path) {
                var parts = path.replace(/^\$\.?/, '').split(/\.|\[|\]/).filter(Boolean);
                var cur = parsed;

                for (var i = 0; i < parts.length; i++) {
                    if (null === cur || undefined === cur) {
                        return undefined;
                    }

                    cur = cur[parts[i]];
                }

                return cur;
            }

            function showMenu(x, y, path) {
                hideMenu();

                var rows = buildRows(parsed).filter(function (r) { return r.path === path; });
                var row = rows[0];
                var value = nodeAt(path);
                var items = [];

                if (row && null !== row.key) {
                    items.push(['复制键名', function () { copy(String(row.key)); }]);
                }

                items.push(['复制值', function () {
                    var v = value;
                    copy(null === v ? 'null' : (undefined === v ? 'undefined'
                        : (typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v))));
                }]);

                if (row && row.expandable) {
                    items.push(['复制节点JSON', function () {
                        if (null !== value && 'object' === typeof value) {
                            copy(JSON.stringify(value, null, 2));
                        }
                    }]);
                }

                if ('$' !== path) {
                    items.push(['复制路径', function () { copy(path); }]);
                }

                ctxMenu = el('div', 'json-context-menu');

                items.forEach(function (it) {
                    var node = el('div', 'json-context-menu-item', it[0]);

                    node.addEventListener('click', function () {
                        it[1]();
                        hideMenu();
                    });
                    ctxMenu.appendChild(node);
                });

                ctxMenu.style.left = x + 'px';
                ctxMenu.style.top = y + 'px';
                document.body.appendChild(ctxMenu);
            }

            emptyBox();
        }
    };

    function hideMenu() {
        if (ctxMenu && ctxMenu.parentNode) {
            ctxMenu.parentNode.removeChild(ctxMenu);
        }

        ctxMenu = null;
    }

    document.addEventListener('mousedown', function (e) {
        /* e.target 可能是 document 本身（脚本合成的事件），closest 不一定存在 */
        if (ctxMenu && !(e.target && e.target.closest && e.target.closest('.json-context-menu'))) {
            hideMenu();
        }
    });

    /* ---------- 2. Base64 编解码 ---------- */

    TOOLS.base64 = {
        label: 'Base64 编解码',
        render: function (host) {
            host.innerHTML = panel('Base64 编解码')
                + '<div class="two-col">'
                + '<div class="col"><label class="label">输入文本</label>'
                + '<textarea class="textarea h-full" id="b64-in" placeholder="输入需要编码或解码的文本"></textarea></div>'
                + '<div class="col"><label class="label">输出结果</label>'
                + '<textarea class="textarea h-full" id="b64-out" readonly placeholder="结果将显示在这里"></textarea>'
                + '<div id="b64-err"></div></div>'
                + '</div>'
                + '<div class="btn-group">'
                + '<button class="btn btn-primary" data-act="enc">编码</button>'
                + '<button class="btn btn-info" data-act="dec">解码</button>'
                + '<button class="btn btn-success" data-act="copy" hidden>复制</button>'
                + '<button class="btn btn-danger" data-act="clear">清空</button>'
                + '</div>'
                + '<div class="info-msg">Base64 编码将每 3 个字节（24 位）转换为 4 个可打印的 ASCII 字符'
                + '（64 个字符集：A-Z、a-z、0-9、+、/），不足 3 字节时用 = 号填充。常用于电子邮件附件、'
                + '图片内嵌（Data URL）、API 数据传输等场景，使二进制数据能在仅支持文本的环境中安全传输。</div>'
                + '</div>';

            var input = document.getElementById('b64-in');
            var output = document.getElementById('b64-out');
            var errBox = document.getElementById('b64-err');
            var copyBtn = host.querySelector('[data-act="copy"]');

            function paintErr(msg) {
                errBox.innerHTML = msg ? '<div class="error-msg">' + escHtml(msg) + '</div>' : '';
                copyBtn.hidden = !output.value;
            }

            host.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-act]');

                if (!btn) {
                    return;
                }

                var act = btn.getAttribute('data-act');

                if ('clear' === act) {
                    input.value = '';
                    output.value = '';
                    paintErr('');
                    return;
                }

                if ('copy' === act) {
                    copy(output.value);
                    return;
                }

                try {
                    output.value = 'enc' === act ? b64encode(input.value) : b64decode(input.value);
                    paintErr('');
                } catch (e2) {
                    output.value = '';
                    paintErr('解码错误: 输入不是有效的Base64字符串');
                }
            });
        }
    };

    /* ---------- 3. URL 编解码 ---------- */

    TOOLS.urlEncode = {
        label: 'URL 编解码',
        render: function (host) {
            host.innerHTML = panel('URL 编解码')
                + '<div class="two-col">'
                + '<div class="col"><label class="label">输入 URL / 文本</label>'
                + '<textarea class="textarea h-full" id="url-in" placeholder="输入需要编码或解码的URL或文本"></textarea></div>'
                + '<div class="col"><label class="label">输出结果</label>'
                + '<textarea class="textarea h-full" id="url-out" readonly placeholder="结果将显示在这里"></textarea></div>'
                + '</div>'
                + '<div class="btn-group">'
                + '<button class="btn btn-primary" data-act="enc">URL 编码</button>'
                + '<button class="btn btn-info" data-act="dec">URL 解码</button>'
                + '<button class="btn btn-success" data-act="copy" hidden>复制</button>'
                + '<button class="btn btn-danger" data-act="clear">清空</button>'
                + '</div>'
                + '<div class="info-msg">URL 编码（Percent-encoding）会将特殊字符转换为 %XX 格式'
                + '（如空格 → %20，中文 → %E4%B8%AD）。常用于查询参数中包含中文、空格、&amp;、= 等特殊字符时的处理，'
                + '确保 URL 在不同系统间传输时不会因特殊字符导致解析错误。</div>'
                + '</div>';

            var input = document.getElementById('url-in');
            var output = document.getElementById('url-out');
            var copyBtn = host.querySelector('[data-act="copy"]');

            host.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-act]');

                if (!btn) {
                    return;
                }

                var act = btn.getAttribute('data-act');

                if ('clear' === act) {
                    input.value = '';
                    output.value = '';
                    copyBtn.hidden = true;
                    return;
                }

                if ('copy' === act) {
                    copy(output.value);
                    return;
                }

                if ('enc' === act) {
                    output.value = encodeURIComponent(input.value);
                } else {
                    try {
                        output.value = decodeURIComponent(input.value);
                    } catch (e2) {
                        output.value = '解码失败：输入不是有效的URL编码';
                    }
                }

                copyBtn.hidden = !output.value;
            });
        }
    };

    /* ---------- 4. 进制转换 ---------- */

    TOOLS.radix = {
        label: '进制转换',
        render: function (host) {
            /*
             * 以前是四列宽表格，窗口一窄就被右边切掉。
             * 改成一块块小卡（十进制当标题，下面三种进制并排），
             * 用 auto-fill 自动折行，永远不会横向溢出。
             */
            var ref = [
                [0, '0', '0', '0'], [1, '1', '1', '1'], [2, '10', '2', '2'], [3, '11', '3', '3'],
                [4, '100', '4', '4'], [5, '101', '5', '5'], [6, '110', '6', '6'], [7, '111', '7', '7'],
                [8, '1000', '10', '8'], [9, '1001', '11', '9'], [10, '1010', '12', 'A'], [11, '1011', '13', 'B'],
                [12, '1100', '14', 'C'], [13, '1101', '15', 'D'], [14, '1110', '16', 'E'], [15, '1111', '17', 'F']
            ];

            host.innerHTML = panel('进制转换')
                + '<div class="radix-grid">'
                + '<div class="radix-item"><label class="label">二进制 (BIN)</label>'
                + '<input class="input" id="rd-bin" placeholder="1010"></div>'
                + '<div class="radix-item"><label class="label">八进制 (OCT)</label>'
                + '<input class="input" id="rd-oct" placeholder="12"></div>'
                + '<div class="radix-item"><label class="label">十进制 (DEC)</label>'
                + '<input class="input" id="rd-dec" placeholder="10"></div>'
                + '<div class="radix-item"><label class="label">十六进制 (HEX)</label>'
                + '<input class="input" id="rd-hex" placeholder="A"></div>'
                + '</div>'
                + '<div class="section-card"><div class="section-title">常用进制参考</div>'
                + '<div class="radix-ref">'
                + ref.map(function (r) {
                    return '<div class="radix-ref-item"><b>' + r[0] + '</b>'
                        + '<span><i>0b' + r[1] + '</i><i>0o' + r[2] + '</i><i>0x' + r[3] + '</i></span></div>';
                }).join('')
                + '</div></div>'
                + '</div>';

            var bin = document.getElementById('rd-bin');
            var oct = document.getElementById('rd-oct');
            var dec = document.getElementById('rd-dec');
            var hex = document.getElementById('rd-hex');

            function sync(from) {
                var raw = ({ bin: bin, oct: oct, dec: dec, hex: hex })[from].value.trim();
                var base = { bin: 2, oct: 8, dec: 10, hex: 16 }[from];

                if (!raw) {
                    bin.value = '';
                    oct.value = '';
                    dec.value = '';
                    hex.value = '';
                    return;
                }

                var n = parseInt(raw.replace(/^0[xX]/, ''), base);

                if (isNaN(n)) {
                    return;
                }

                if ('bin' !== from) {
                    bin.value = n.toString(2);
                }

                if ('oct' !== from) {
                    oct.value = n.toString(8);
                }

                if ('dec' !== from) {
                    dec.value = n.toString(10);
                }

                if ('hex' !== from) {
                    hex.value = n.toString(16).toUpperCase();
                }
            }

            bin.addEventListener('input', function () { sync('bin'); });
            oct.addEventListener('input', function () { sync('oct'); });
            dec.addEventListener('input', function () { sync('dec'); });
            hex.addEventListener('input', function () { sync('hex'); });
        }
    };

    /* ---------- 5. 颜色值转换 ---------- */

    TOOLS.color = {
        label: '颜色值转换',
        render: function (host) {
            host.innerHTML = panel('颜色值转换')
                + '<div class="color-section">'
                + '<div class="color-inputs">'
                + '<div class="color-item"><label class="label">HEX</label>'
                + '<input class="input" id="cl-hex" placeholder="#3b82f6"></div>'
                + '<div class="color-item"><label class="label">RGB</label>'
                + '<input class="input" id="cl-rgb" placeholder="rgb(59, 130, 246)"></div>'
                + '<div class="color-item"><label class="label">HSL</label>'
                + '<input class="input" id="cl-hsl" placeholder="hsl(217, 91%, 60%)"></div>'
                + '<div class="color-item"><label class="label">RGBA</label>'
                + '<input class="input" id="cl-rgba" placeholder="rgba(59, 130, 246, 1)"></div>'
                + '</div>'
                + '<div class="color-preview" id="cl-preview"><span class="color-preview-text" id="cl-text">#3B82F6</span></div>'
                + '</div>'
                + '<div class="section-card"><div class="section-title">常用颜色参考</div>'
                + '<div class="info-msg">'
                + '<strong>白色：</strong>#FFFFFF &nbsp;|&nbsp; <strong>黑色：</strong>#000000 &nbsp;|&nbsp; '
                + '<strong>红色：</strong>#FF0000 &nbsp;|&nbsp; <strong>绿色：</strong>#00FF00 &nbsp;|&nbsp; '
                + '<strong>蓝色：</strong>#0000FF<br>'
                + '<strong>黄色：</strong>#FFFF00 &nbsp;|&nbsp; <strong>青色：</strong>#00FFFF &nbsp;|&nbsp; '
                + '<strong>品红：</strong>#FF00FF &nbsp;|&nbsp; <strong>橙色：</strong>#FFA500 &nbsp;|&nbsp; '
                + '<strong>灰色：</strong>#808080<br>'
                + '<strong>天蓝：</strong>#87CEEB &nbsp;|&nbsp; <strong>珊瑚：</strong>#FF7F50 &nbsp;|&nbsp; '
                + '<strong>金色：</strong>#FFD700 &nbsp;|&nbsp; <strong>紫色：</strong>#800080 &nbsp;|&nbsp; '
                + '<strong>银色：</strong>#C0C0C0'
                + '</div></div>'
                + '</div>';

            var fields = {
                hex: document.getElementById('cl-hex'),
                rgb: document.getElementById('cl-rgb'),
                hsl: document.getElementById('cl-hsl'),
                rgba: document.getElementById('cl-rgba')
            };
            var preview = document.getElementById('cl-preview');
            var previewText = document.getElementById('cl-text');

            function toRgb(str) {
                str = String(str).trim().toLowerCase();

                var m = str.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/);

                if (m) {
                    var h = m[1];
                    if (3 === h.length) {
                        h = h.split('').map(function (c) { return c + c; }).join('');
                    }

                    return {
                        r: parseInt(h.slice(0, 2), 16),
                        g: parseInt(h.slice(2, 4), 16),
                        b: parseInt(h.slice(4, 6), 16),
                        a: 1
                    };
                }

                m = str.match(/^rgba?\(([^)]+)\)$/);

                if (m) {
                    var p = m[1].split(/[,/\s]+/).filter(function (x) { return '' !== x; });
                    return {
                        r: Math.round(parseFloat(p[0])) || 0,
                        g: Math.round(parseFloat(p[1])) || 0,
                        b: Math.round(parseFloat(p[2])) || 0,
                        a: undefined === p[3] ? 1 : parseFloat(p[3])
                    };
                }

                m = str.match(/^hsla?\(([^)]+)\)$/);

                if (m) {
                    var q = m[1].split(/[,/\s]+/).filter(function (x) { return '' !== x; });
                    var c = hslToRgb(parseFloat(q[0]), parseFloat(q[1]) / 100, parseFloat(q[2]) / 100);
                    c.a = undefined === q[3] ? 1 : parseFloat(q[3]);

                    return c;
                }

                return null;
            }

            function hslToRgb(h, s, l) {
                h = ((h % 360) + 360) % 360 / 360;

                function f(p, q, t) {
                    if (t < 0) { t += 1; }
                    if (t > 1) { t -= 1; }
                    if (t < 1 / 6) { return p + (q - p) * 6 * t; }
                    if (t < 1 / 2) { return q; }
                    if (t < 2 / 3) { return p + (q - p) * (2 / 3 - t) * 6; }
                    return p;
                }

                var r, g, b;

                if (0 === s) {
                    r = g = b = l;
                } else {
                    var q2 = l < 0.5 ? l * (1 + s) : l + s - l * s;
                    var p2 = 2 * l - q2;
                    r = f(p2, q2, h + 1 / 3);
                    g = f(p2, q2, h);
                    b = f(p2, q2, h - 1 / 3);
                }

                return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255) };
            }

            function rgbToHsl(r, g, b) {
                r /= 255;
                g /= 255;
                b /= 255;

                var max = Math.max(r, g, b);
                var min = Math.min(r, g, b);
                var l = (max + min) / 2;
                var d = max - min;
                var h = 0;
                var s = 0;

                if (d) {
                    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

                    if (max === r) {
                        h = (g - b) / d + (g < b ? 6 : 0);
                    } else if (max === g) {
                        h = (b - r) / d + 2;
                    } else {
                        h = (r - g) / d + 4;
                    }

                    h /= 6;
                }

                return {
                    h: Math.round(h * 360),
                    s: Math.round(s * 100),
                    l: Math.round(l * 100)
                };
            }

            function hex2(n) {
                return ('0' + n.toString(16)).slice(-2).toUpperCase();
            }

            function sync(from) {
                var rgb = toRgb(fields[from].value);

                if (!rgb) {
                    return;
                }

                var hex = '#' + hex2(rgb.r) + hex2(rgb.g) + hex2(rgb.b);
                var hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
                var alpha = undefined === rgb.a ? 1 : Math.round(rgb.a * 100) / 100;

                if ('hex' !== from) {
                    fields.hex.value = hex;
                }

                if ('rgb' !== from) {
                    fields.rgb.value = 'rgb(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ')';
                }

                if ('hsl' !== from) {
                    fields.hsl.value = 'hsl(' + hsl.h + ', ' + hsl.s + '%, ' + hsl.l + '%)';
                }

                if ('rgba' !== from) {
                    fields.rgba.value = 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', ' + alpha + ')';
                }

                preview.style.background = 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', ' + alpha + ')';
                previewText.textContent = hex;
            }

            Object.keys(fields).forEach(function (k) {
                fields[k].addEventListener('input', function () { sync(k); });
            });

            fields.hex.value = '#3B82F6';
            sync('hex');
        }
    };

    /* ---------- 6. 哈希计算 ---------- */

    TOOLS.hash = {
        label: '哈希计算',
        render: function (host) {
            host.innerHTML = panel('哈希计算')
                + '<div class="hash-section">'
                + '<div><label class="label">输入文本</label>'
                + '<textarea class="textarea" id="hs-in" rows="4" placeholder="输入需要计算哈希的文本"></textarea></div>'
                + '<div class="btn-group"><button class="btn btn-primary" data-act="run">计算哈希</button></div>'
                + '<div id="hs-err"></div>'
                + '<div class="hash-results" id="hs-out"></div>'
                + '</div>'
                + '<div class="info-msg">'
                + '<strong>MD5</strong>（128 位）：速度快，已被证明不安全，不建议用于密码存储或安全场景，仅用于数据校验。<br>'
                + '<strong>SHA-1</strong>（160 位）：已被 Google 证明存在碰撞漏洞，逐步被淘汰。<br>'
                + '<strong>SHA-256</strong>（256 位）：SHA-2 系列，安全性高，广泛用于数字证书、区块链等。<br>'
                + '<strong>SHA-512</strong>（512 位）：SHA-2 系列，输出更长，安全性更高，适合高安全需求场景。<br>'
                + '<strong>常见用途：</strong>数据完整性校验、文件校验、密码存储（加盐后）、数字签名等。'
                + '</div>'
                + '</div>';

            var input = document.getElementById('hs-in');
            var out = document.getElementById('hs-out');
            var errBox = document.getElementById('hs-err');

            var hashSeq = 0;

            function rows(list) {
                return list.map(function (one) {
                    return '<div class="hash-result-item">'
                        + '<div class="output-header"><label class="label">' + one[0] + '</label>'
                        + '<button class="copy-btn" data-copy="' + escHtml(one[1]) + '">复制</button></div>'
                        + '<input class="input mono" readonly value="' + escHtml(one[1]) + '"></div>';
                }).join('');
            }

            host.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-act="run"]');

                if (!btn) {
                    return;
                }

                var seq = ++hashSeq;
                var v = input.value;

                if (!v) {
                    out.innerHTML = '';
                    errBox.innerHTML = '';
                    return;
                }

                errBox.innerHTML = '';

                var list = [['MD5', md5(v)], ['SHA-1', sha1(v)], ['SHA-256', sha256(v)]];

                out.innerHTML = rows(list);

                if (!HAS_SUBTLE) {
                    errBox.innerHTML = '<div class="error-msg">SHA-512 需要 HTTPS（浏览器只在安全上下文开放 Web Crypto），'
                        + '当前是 http 访问。</div>';
                    return;
                }

                window.crypto.subtle.digest('SHA-512', new TextEncoder().encode(v)).then(function (buf) {
                    /* 期间又点了「计算」就丢弃这一条，否则会出现两行 SHA-512 */
                    if (seq !== hashSeq) {
                        return;
                    }

                    var hex = [].map.call(new Uint8Array(buf), function (x) {
                        return ('0' + x.toString(16)).slice(-2);
                    }).join('');

                    out.insertAdjacentHTML('beforeend', rows([['SHA-512', hex]]));
                }, function () { });
            });

            bindCopy(host);
        }
    };

    /* ---------- 7. JWT 解析 ---------- */

    TOOLS.jwt = {
        label: 'JWT 解析',
        render: function (host) {
            host.innerHTML = panel('JWT 解析')
                + '<div><label class="label">输入 JWT Token</label>'
                + '<textarea class="textarea" id="jwt-in" rows="4"'
                + ' placeholder="粘贴 JWT Token（格式：xxxxx.yyyyy.zzzzz）"></textarea></div>'
                + '<div class="btn-group"><button class="btn btn-primary" data-act="parse">解析</button></div>'
                + '<div class="info-msg">JWT（JSON Web Token）由三部分组成，以 "." 分隔：<br>'
                + '<strong>Header</strong>（头部）：声明令牌类型和签名算法（如 HS256）。<br>'
                + '<strong>Payload</strong>（载荷）：携带用户信息和声明（如 sub、exp、iat）。<br>'
                + '<strong>Signature</strong>（签名）：对前两部分的签名，用于验证令牌未被篡改。<br>'
                + '常用于身份认证（登录令牌）和安全信息交换，注意 Payload 仅 Base64 编码，并未加密。</div>'
                + '<div id="jwt-err"></div>'
                + '<div class="jwt-results" id="jwt-out"></div>'
                + '</div>';

            var input = document.getElementById('jwt-in');
            var out = document.getElementById('jwt-out');
            var errBox = document.getElementById('jwt-err');

            function b64url(str) {
                return b64decode(str.replace(/-/g, '+').replace(/_/g, '/'));
            }

            function section(title, body) {
                return '<div class="jwt-section">'
                    + '<div class="output-header"><label class="label">' + title + '</label>'
                    + '<button class="copy-btn" data-copy="' + escHtml(body) + '">复制</button></div>'
                    + '<pre class="output-box">' + escHtml(body) + '</pre></div>';
            }

            host.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-act="parse"]');

                if (!btn) {
                    return;
                }

                errBox.innerHTML = '';
                out.innerHTML = '';

                var raw = input.value.trim();

                if (!raw) {
                    errBox.innerHTML = '<div class="error-msg">请输入 JWT Token</div>';
                    return;
                }

                var parts = raw.split('.');

                if (3 !== parts.length) {
                    errBox.innerHTML = '<div class="error-msg">JWT 格式不对，应该是三段用 . 分隔</div>';
                    return;
                }

                var header, payload, html = '';

                try {
                    header = JSON.stringify(JSON.parse(b64url(parts[0])), null, 2);
                } catch (e2) {
                    errBox.innerHTML = '<div class="error-msg">Header 解析失败: ' + escHtml(e2.message) + '</div>';
                    return;
                }

                try {
                    payload = JSON.stringify(JSON.parse(b64url(parts[1])), null, 2);
                } catch (e2) {
                    errBox.innerHTML = '<div class="error-msg">Payload 解析失败: ' + escHtml(e2.message) + '</div>';
                    return;
                }

                html += section('Header（头部）', header);
                html += section('Payload（载荷）', payload);

                if (parts[2]) {
                    html += section('Signature（签名）', parts[2]);
                }

                out.innerHTML = html;
            });

            bindCopy(out);
        }
    };

    /* ---------- 8. UUID 生成器 ---------- */

    TOOLS.uuid = {
        label: 'UUID 生成器',
        render: function (host) {
            host.innerHTML = panel('UUID 生成器')
                + '<div class="uuid-controls">'
                + '<div class="control-group"><label class="label">生成数量</label>'
                + '<input type="number" class="input short" id="uuid-n" min="1" max="100" value="10" placeholder="1-100"></div>'
                + '<div class="control-group"><label class="label">输出格式</label>'
                + '<span class="dt-select-wrap"><select class="input dev-select" id="uuid-fmt">'
                + '<option value="standard">标准（含连字符）</option>'
                + '<option value="nohyphen">无连字符</option>'
                + '<option value="uppercase">大写</option>'
                + '</select><svg class=\"dt-select-caret\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"6 9 12 15 18 9\"></polyline></svg></span></div>'
                + '<div class="control-actions">'
                + '<button class="btn btn-primary" data-act="gen">生成</button>'
                + '<button class="btn btn-info" data-act="copyall" hidden>全部复制</button>'
                + '</div>'
                + '</div>'
                + '<div class="uuid-list" id="uuid-out"></div>'
                + '<div class="info-msg">UUID v4 是随机生成的 128 位标识符，格式为 8-4-4-4-12 的十六进制字符串'
                + '（如 550e8400-e29b-41d4-a716-446655440000）。常用于数据库主键、分布式系统唯一标识、'
                + 'API 请求追踪等场景，几乎不可能产生重复。</div>'
                + '</div>';

            var num = document.getElementById('uuid-n');
            var fmt = document.getElementById('uuid-fmt');
            var out = document.getElementById('uuid-out');
            var copyAll = host.querySelector('[data-act="copyall"]');

            function one() {
                var buf = new Uint8Array(16);

                if (window.crypto && window.crypto.getRandomValues) {
                    window.crypto.getRandomValues(buf);
                } else {
                    for (var i = 0; i < 16; i++) {
                        buf[i] = Math.floor(Math.random() * 256);
                    }
                }

                buf[6] = (buf[6] & 15) | 64;
                buf[8] = (buf[8] & 63) | 128;

                var s = [].map.call(buf, function (b) {
                    return ('0' + b.toString(16)).slice(-2);
                }).join('');

                return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
            }

            function gen() {
                var n = Math.max(1, Math.min(100, parseInt(num.value, 10) || 1));
                var list = [];

                for (var i = 0; i < n; i++) {
                    var id = one();

                    if ('nohyphen' === fmt.value) {
                        id = id.replace(/-/g, '');
                    } else if ('uppercase' === fmt.value) {
                        id = id.toUpperCase();
                    }

                    list.push(id);
                }

                out.innerHTML = list.map(function (id, i) {
                    return '<div class="uuid-item"><span class="uuid-index">' + (i + 1) + '.</span>'
                        + '<code class="uuid-value">' + id + '</code>'
                        + '<button class="copy-btn" data-copy="' + id + '">复制</button></div>';
                }).join('');

                copyAll.hidden = false;
                copyAll.setAttribute('data-list', list.join('\n'));
            }

            host.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-act]');

                if (!btn) {
                    return;
                }

                if ('gen' === btn.getAttribute('data-act')) {
                    gen();
                } else {
                    copy(btn.getAttribute('data-list') || '');
                }
            });

            bindCopy(out);
        }
    };

    /* ---------- 9. 随机字符串 / 密码生成器 ---------- */

    TOOLS.random = {
        label: '随机密码',
        render: function (host) {
            var opts = [
                ['upper', '大写字母 (A-Z)'],
                ['lower', '小写字母 (a-z)'],
                ['digit', '数字 (0-9)'],
                ['symbol', '特殊符号 (!@#$...)']
            ];

            host.innerHTML = panel('随机字符串 / 密码生成器')
                + '<div class="random-options">'
                + '<div class="option-row"><label class="label">密码长度</label>'
                + '<input type="number" class="input short" id="rnd-len" min="1" max="256" value="16"></div>'
                + '<div class="option-row checkboxes">'
                + opts.map(function (o) {
                    return '<label class="dt-check on" data-k="' + o[0] + '">'
                        + '<span class="dt-check-box"><svg viewBox="0 0 24 24" width="14" height="14" fill="none"'
                        + ' stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">'
                        + '<polyline points="20 6 9 17 4 12"></polyline></svg></span>'
                        + '<span>' + o[1] + '</span></label>';
                }).join('')
                + '</div></div>'
                + '<div class="btn-group">'
                + '<button class="btn btn-primary" data-act="gen">生成密码</button>'
                + '<button class="btn btn-info" data-act="copy" hidden>复制</button>'
                + '</div>'
                + '<div id="rnd-out"></div>'
                + '<div class="info-msg">密码安全建议：长度至少 12 位、包含大小写字母和数字及特殊符号、'
                + '避免使用个人信息（如生日、姓名拼音）、不同平台使用不同密码、定期更换密码。</div>'
                + '</div>';

            var len = document.getElementById('rnd-len');
            var out = document.getElementById('rnd-out');
            var copyBtn = host.querySelector('[data-act="copy"]');

            var pool = {
                upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
                lower: 'abcdefghijklmnopqrstuvwxyz',
                digit: '0123456789',
                symbol: '!@#$%^&*()_+-=[]{}|;:,.<>?'
            };

            function picked() {
                return [].filter.call(host.querySelectorAll('.dt-check'), function (one) {
                    return one.classList.contains('on');
                }).map(function (one) {
                    return one.getAttribute('data-k');
                });
            }

            function gen() {
                var keys = picked();

                if (!keys.length) {
                    out.innerHTML = '<div class="error-msg">请至少选择一种字符类型</div>';
                    copyBtn.hidden = true;
                    return;
                }

                var all = keys.map(function (k) { return pool[k]; }).join('');
                var n = Math.max(1, Math.min(256, parseInt(len.value, 10) || 1));
                var chars = [];

                /* 每种类型先保一个，剩下的从全集里抽 */
                keys.forEach(function (k) {
                    chars.push(pool[k].charAt(Math.floor(Math.random() * pool[k].length)));
                });

                while (chars.length < n) {
                    chars.push(all.charAt(Math.floor(Math.random() * all.length)));
                }

                for (var i = chars.length - 1; i > 0; i--) {
                    var j = Math.floor(Math.random() * (i + 1));
                    var t = chars[i];
                    chars[i] = chars[j];
                    chars[j] = t;
                }

                var pwd = chars.slice(0, n).join('');

                out.innerHTML = '<div class="output-header"><label class="label">生成结果</label></div>'
                    + '<input class="input mono large" readonly value="' + escHtml(pwd) + '">';
                copyBtn.hidden = false;
                copyBtn.setAttribute('data-copy', pwd);
            }

            host.addEventListener('click', function (e) {
                var chk = e.target.closest('.dt-check');
                var btn = e.target.closest('[data-act]');

                if (chk) {
                    chk.classList.toggle('on');
                    gen();
                    return;
                }

                if (!btn) {
                    return;
                }

                if ('copy' === btn.getAttribute('data-act')) {
                    copy(btn.getAttribute('data-copy') || '');
                } else {
                    gen();
                }
            });

            len.addEventListener('input', gen);

            gen();
        }
    };

    /* ---------- 10. 时间戳转换 ---------- */

    TOOLS.timestamp = {
        label: '时间戳转换',
        render: function (host) {
            host.innerHTML = panel('时间戳转换')
                + '<div class="current-info">'
                + '<div class="info-item"><label class="label">当前时间戳（秒）</label>'
                + '<div class="info-value" id="ts-sec">-</div></div>'
                + '<div class="info-item"><label class="label">当前时间戳（毫秒）</label>'
                + '<div class="info-value" id="ts-ms">-</div></div>'
                + '<div class="info-item"><label class="label">当前时间</label>'
                + '<div class="info-value" id="ts-now">-</div></div>'
                + '</div>'
                + '<div class="convert-section">'
                + '<label class="label">时间戳 → 日期时间</label>'
                + '<div class="convert-row">'
                + '<input class="input mono" id="ts-in" placeholder="输入Unix时间戳（秒或毫秒）">'
                + '<button class="btn btn-primary" data-act="ts2date">转换</button></div>'
                + '<div class="result-box" id="ts-out1"></div>'
                + '</div>'
                + '<div class="convert-section">'
                + '<label class="label">日期时间 → 时间戳</label>'
                + '<div class="convert-row">'
                + '<input class="input" type="datetime-local" id="ts-dt">'
                + '<button class="btn btn-primary" data-act="date2ts">转换</button></div>'
                + '<div class="result-box" id="ts-out2"></div>'
                + '</div>'
                + '<div id="ts-err"></div>'
                + '</div>';

            var sec = document.getElementById('ts-sec');
            var ms = document.getElementById('ts-ms');
            var now = document.getElementById('ts-now');
            var input = document.getElementById('ts-in');
            var dt = document.getElementById('ts-dt');
            var out1 = document.getElementById('ts-out1');
            var out2 = document.getElementById('ts-out2');
            var errBox = document.getElementById('ts-err');

            function localTime(d) {
                return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
                    + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
            }

            function paintNow() {
                var d = new Date();

                sec.textContent = Math.floor(d.getTime() / 1000);
                ms.textContent = d.getTime();
                now.textContent = localTime(d);
            }

            paintNow();
            stopTick();
            tickTimer = window.setInterval(paintNow, 1000);

            function results(box, pairs) {
                box.innerHTML = pairs.map(function (p) {
                    return '<div class="result-item"><span class="result-label">' + p[0] + ':</span>'
                        + '<span class="result-value">' + escHtml(p[1]) + '</span></div>';
                }).join('');
            }

            host.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-act]');

                if (!btn) {
                    return;
                }

                errBox.innerHTML = '';

                if ('ts2date' === btn.getAttribute('data-act')) {
                    var raw = input.value.trim();

                    if (!raw) {
                        errBox.innerHTML = '<div class="error-msg">请输入时间戳</div>';
                        return;
                    }

                    if (!/^\d+$/.test(raw)) {
                        errBox.innerHTML = '<div class="error-msg">无效的时间戳格式</div>';
                        return;
                    }

                    var num = parseInt(raw, 10);
                    var d = new Date(raw.length > 10 ? num : num * 1000);

                    if (isNaN(d.getTime())) {
                        errBox.innerHTML = '<div class="error-msg">无效的时间戳值</div>';
                        return;
                    }

                    results(out1, [
                        ['本地时间', localTime(d)],
                        ['UTC时间', d.toUTCString()],
                        ['ISO格式', d.toISOString()]
                    ]);
                    return;
                }

                if (!dt.value) {
                    errBox.innerHTML = '<div class="error-msg">请选择日期时间</div>';
                    return;
                }

                var picked = new Date(dt.value);

                if (isNaN(picked.getTime())) {
                    errBox.innerHTML = '<div class="error-msg">无效的日期时间</div>';
                    return;
                }

                results(out2, [
                    ['秒级时间戳', String(Math.floor(picked.getTime() / 1000))],
                    ['毫秒级时间戳', String(picked.getTime())],
                    ['本地时间', localTime(picked)],
                    ['ISO格式', picked.toISOString()]
                ]);
            });
        }
    };

    /* ---------- 11. 假数据生成 ---------- */

    TOOLS.fakeData = {
        label: '假数据生成',
        render: function (host) {
            var XING = '张李王刘陈杨赵黄周吴徐孙胡朱高林何郭马罗梁宋郑谢韩唐冯于董萧'.split('');
            var MING = ['伟', '芳', '娜', '秀英', '敏', '静', '丽', '强', '磊', '军', '洋', '勇', '艳', '杰',
                '涛', '明', '超', '秀兰', '霞', '平', '刚', '桂英', '文', '华', '飞', '鑫', '浩', '博',
                '晨', '宇', '思', '雨', '欣', '怡', '子涵', '梓轩', '浩然', '一诺', '奕辰', '宇轩'];
            var PROV = ['北京市', '上海市', '广东省', '浙江省', '江苏省', '四川省', '湖北省', '山东省',
                '河南省', '湖南省', '福建省', '安徽省', '河北省', '陕西省', '辽宁省'];
            var CITY = ['杭州市', '成都市', '武汉市', '南京市', '重庆市', '西安市', '苏州市', '长沙市',
                '郑州市', '青岛市', '大连市', '宁波市', '厦门市', '昆明市', '合肥市'];
            var ROAD = ['人民路', '中山路', '解放路', '建设路', '和平路', '北京路', '南京路', '长安街',
                '中关村', '建国路', '科技路', '学府路', '长江路', '黄河路', '西湖路'];
            var CONAME = ['中兴', '华为', '阿里', '腾讯', '百度', '京东', '小米', '字节', '美团', '拼多多',
                '网易', '携程', '滴滴', '快手', '哔哩'];
            var COTAIL = ['科技有限公司', '信息技术有限公司', '网络技术有限公司', '电子商务有限公司',
                '智能科技有限公司', '数据服务有限公司', '云计算有限公司', '软件开发有限公司'];
            var TRADE = ['互联网', '金融', '教育', '医疗', '电子商务', '人工智能', '新能源', '房地产', '物流', '制造业'];

            host.innerHTML = panel('假数据生成')
                + '<div class="fake-options">'
                + '<div class="option-row"><label class="label">生成数量</label>'
                + '<input type="number" class="input short" id="fk-n" min="1" max="100" value="10"></div>'
                + '<div class="option-row"><label class="label">数据类型</label>'
                + '<span class="dt-select-wrap"><select class="input dev-select" id="fk-type">'
                + '<option value="person">个人信息</option>'
                + '<option value="address">地址</option>'
                + '<option value="company">公司</option>'
                + '<option value="mixed">综合</option>'
                + '</select><svg class=\"dt-select-caret\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"6 9 12 15 18 9\"></polyline></svg></span></div>'
                + '</div>'
                + '<div class="btn-group">'
                + '<button class="btn btn-primary" data-act="gen">生成</button>'
                + '<button class="btn btn-info" data-act="copyall" hidden>全部复制</button>'
                + '</div>'
                + '<div class="info-msg">生成的数据均为随机虚构数据，仅用于开发测试，不涉及真实个人信息。'
                + '请勿将生成的数据用于非法用途或冒充真实身份。</div>'
                + '<div class="fake-results" id="fk-out"></div>'
                + '</div>';

            var num = document.getElementById('fk-n');
            var type = document.getElementById('fk-type');
            var out = document.getElementById('fk-out');
            var copyAll = host.querySelector('[data-act="copyall"]');
            var current = '';

            function pick(arr) {
                return arr[Math.floor(Math.random() * arr.length)];
            }

            function phone() {
                return pick(['130', '131', '132', '133', '135', '136', '137', '138', '139', '150', '151',
                    '152', '153', '155', '156', '157', '158', '159', '170', '176', '177', '178', '180',
                    '181', '182', '183', '184', '185', '186', '187', '188', '189'])
                    + String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
            }

            function mail() {
                var s = '';

                for (var i = 0; i < 6; i++) {
                    s += 'abcdefghijklmnopqrstuvwxyz'.charAt(Math.floor(Math.random() * 26));
                }

                return s + Math.floor(Math.random() * 1000) + '@'
                    + pick(['qq.com', '163.com', 'gmail.com', 'outlook.com', 'foxmail.com', '126.com']);
            }

            function person() {
                return {
                    '姓名': pick(XING) + pick(MING),
                    '手机': phone(),
                    '邮箱': mail(),
                    '年龄': Math.floor(Math.random() * 48) + 18
                };
            }

            function address() {
                return {
                    '省份': pick(PROV),
                    '城市': pick(CITY),
                    '街道': pick(ROAD),
                    '门牌号': (Math.floor(Math.random() * 999) + 1) + '号'
                };
            }

            function company() {
                return {
                    '公司名': pick(CONAME) + pick(COTAIL),
                    '行业': pick(TRADE),
                    '联系电话': phone(),
                    '地址': pick(PROV) + pick(CITY) + pick(ROAD) + (Math.floor(Math.random() * 200) + 1) + '号'
                };
            }

            function mixed() {
                var a = person(), b = address();
                a['省份'] = b['省份'];
                a['城市'] = b['城市'];
                a['街道'] = b['街道'];
                a['门牌号'] = b['门牌号'];
                a['公司'] = pick(CONAME) + pick(COTAIL);

                return a;
            }

            function gen() {
                var n = Math.max(1, Math.min(100, parseInt(num.value, 10) || 1));
                var maker = { person: person, address: address, company: company, mixed: mixed }[type.value] || person;
                var list = [];

                for (var i = 0; i < n; i++) {
                    list.push(maker());
                }

                current = JSON.stringify(list, null, 2);
                out.innerHTML = '<pre class="output-box">' + escHtml(current) + '</pre>';
                copyAll.hidden = false;
            }

            host.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-act]');

                if (!btn) {
                    return;
                }

                if ('gen' === btn.getAttribute('data-act')) {
                    gen();
                } else {
                    copy(current);
                }
            });

            gen();
        }
    };

    /* ---------- 分类与框架 ---------- */

    /*
     * 只留日常真会点的那几个：22 个的时候一半是「看到了也不知道干什么用」。
     * 砍掉的是 Cron 生成器、文本对比、文本统计、大小写、HTML 转义、Unicode 互转，
     * 外加 AES / RSA（这两个要 Web Crypto，http 站上直接不可用）。
     * 进制转换和假数据生成是他点名要留的。空的分类 paintSidebar 会自动跳过。
     */
    var CATS = [
        { name: '编码与转换', tools: ['jsonFormat', 'base64', 'urlEncode', 'radix', 'color'] },
        { name: '加密与哈希', tools: ['hash', 'jwt'] },
        { name: '生成与转换', tools: ['uuid', 'random', 'timestamp', 'fakeData'] }
    ];

    function paintSidebar() {
        if (!listEl) {
            return;
        }

        var kw = keyword.trim().toLowerCase();
        listEl.innerHTML = '';

        CATS.forEach(function (cat) {
            var hits = cat.tools.filter(function (id) {
                if (!kw) {
                    return true;
                }

                var t = TOOLS[id];

                return t && (t.label.toLowerCase().indexOf(kw) >= 0 || id.toLowerCase().indexOf(kw) >= 0);
            });

            if (!hits.length) {
                return;
            }

            listEl.appendChild(el('div', 'category-name', cat.name));

            hits.forEach(function (id) {
                var item = el('div', 'tool-item' + (id === current ? ' active' : ''),
                    '<span class="tool-label">' + TOOLS[id].label + '</span>');

                item.setAttribute('data-tool', id);
                listEl.appendChild(item);
            });
        });
    }

    function openTool(id) {
        if (!TOOLS[id]) {
            return;
        }

        current = id;
        paintSidebar();

        stopTick();
        hideMenu();

        mainEl.innerHTML = '';
        mainEl.scrollTop = 0;

        var host = el('div', 'dt-host');

        mainEl.appendChild(host);
        TOOLS[id].render(host);

        /* 内容比面板高时给底边加淡出，滚到底撤掉（滚动条是隐藏的，不然看着像被切了） */
        var panel = host.querySelector('.tool-panel');

        if (panel) {
            var syncFade = function () {
                panel.classList.toggle('is-more',
                    panel.scrollHeight - panel.scrollTop - panel.clientHeight > 6);
            };

            panel.addEventListener('scroll', syncFade);
            window.requestAnimationFrame(syncFade);
        }
    }

    /* ---------- 开关 ---------- */

    function openSheet() {
        sheet.hidden = false;
        document.body.classList.add('is-sheet-open');
        openTool(current);
    }

    function closeSheet() {
        if (sheet.hidden) {
            return;
        }

        stopTick(); // 时间戳那个每秒刷的定时器关窗也要停
        sheet.hidden = true;
        document.body.classList.remove('is-sheet-open');
    }

    window.el9DevOpen = openSheet;

    if (listEl) {
        listEl.addEventListener('click', function (e) {
            var item = e.target.closest('[data-tool]');

            if (item) {
                openTool(item.getAttribute('data-tool'));
            }
        });
    }

    if (searchEl) {
        searchEl.addEventListener('input', function () {
            keyword = searchEl.value;
            paintSidebar();
        });
    }

    sheet.addEventListener('click', function (e) {
        if (e.target.closest('[data-dev-close]')) {
            closeSheet();
        }
    });

    document.addEventListener('keydown', function (e) {
        /* 只管自己这一层：没打开就别抢 Escape，免得战绩面板/别的弹层关不掉 */
        if (sheet.hidden || 'Escape' !== e.key) {
            return;
        }

        e.preventDefault();
        closeSheet();
    });
})();
