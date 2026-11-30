/**
 * 书签管理小组件（扩展下载）：现场把模板打成 zip 下载
 *
 * 为什么在浏览器里拼 zip：
 *   PHP 的 zip 扩展不是每台机器都有（本地这台就没装），而扩展只有几十 KB，
 *   前端拼一个 store 模式的包足够快；更关键的是能直接拿到当前导航页地址，
 *   下载下来装上就能用，不用让人手动改 manifest。
 */
(function () {
    'use strict';

    /*
     * 清单：src 是站点上的真实文件名，name 是打进 zip 里的名字。
     *
     * 新标签页那一份模板故意存成 .tpl，打出来的包里才叫 newtab.html。
     * 原因是插件包本身（NavTab-x.y.z.zip）要传到一些会「解开压缩包、抓里面第一个
     * .html 当网页存」的地方 —— 包内只要存在一个 .html，整包就会被吞成一个网页，
     * 下载下来只剩个空白页。把 html 挪到运行时生成，打包上传就不再踩这个坑。
     */
    var FILES = [
        { src: 'manifest.json', name: 'manifest.json' },
        { src: 'newtab.tpl',    name: 'newtab.html' },
        { src: 'newtab.js',     name: 'newtab.js' },
        { src: 'README.txt',    name: 'README.txt' },
        { src: 'icon/16.png',   name: 'icon/16.png' },
        { src: 'icon/48.png',   name: 'icon/48.png' },
        { src: 'icon/128.png',  name: 'icon/128.png' }
    ];

    var busy = false;

    /* ---------------- CRC32 ---------------- */

    var CRC_TABLE = (function () {
        var table = new Uint32Array(256);

        for (var i = 0; i < 256; i++) {
            var c = i;

            for (var k = 0; k < 8; k++) {
                c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            }

            table[i] = c >>> 0;
        }

        return table;
    })();

    function crc32(buf) {
        var c = 0xFFFFFFFF;

        for (var i = 0; i < buf.length; i++) {
            c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
        }

        return (c ^ 0xFFFFFFFF) >>> 0;
    }

    /* ---------------- 拼 zip（store，不压缩） ---------------- */

    function makeZip(files) {
        var enc = new TextEncoder();
        var parts = [];
        var central = [];
        var offset = 0;

        var now = new Date();
        var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xFFFF;
        var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

        files.forEach(function (f) {
            var nameBytes = enc.encode(f.name);
            var data = f.data;
            var crc = crc32(data);

            var local = new DataView(new ArrayBuffer(30));
            local.setUint32(0, 0x04034b50, true);   /* 本地文件头 */
            local.setUint16(4, 20, true);           /* 解压所需版本 */
            local.setUint16(6, 0x0800, true);       /* bit 11：文件名是 UTF-8 */
            local.setUint16(8, 0, true);            /* 0 = 不压缩 */
            local.setUint16(10, dosTime, true);
            local.setUint16(12, dosDate, true);
            local.setUint32(14, crc, true);
            local.setUint32(18, data.length, true);
            local.setUint32(22, data.length, true);
            local.setUint16(26, nameBytes.length, true);
            local.setUint16(28, 0, true);

            parts.push(new Uint8Array(local.buffer), nameBytes, data);

            var cen = new DataView(new ArrayBuffer(46));
            cen.setUint32(0, 0x02014b50, true);     /* 中央目录项 */
            cen.setUint16(4, 20, true);
            cen.setUint16(6, 20, true);
            cen.setUint16(8, 0x0800, true);
            cen.setUint16(10, 0, true);
            cen.setUint16(12, dosTime, true);
            cen.setUint16(14, dosDate, true);
            cen.setUint32(16, crc, true);
            cen.setUint32(20, data.length, true);
            cen.setUint32(24, data.length, true);
            cen.setUint16(28, nameBytes.length, true);
            cen.setUint16(30, 0, true);
            cen.setUint16(32, 0, true);
            cen.setUint16(34, 0, true);
            cen.setUint16(36, 0, true);
            cen.setUint32(38, 0, true);
            cen.setUint32(42, offset, true);

            central.push(new Uint8Array(cen.buffer), nameBytes);

            offset += 30 + nameBytes.length + data.length;
        });

        var cenSize = 0;
        central.forEach(function (p) { cenSize += p.length; });

        var eocd = new DataView(new ArrayBuffer(22));
        eocd.setUint32(0, 0x06054b50, true);        /* 中央目录结束记录 */
        eocd.setUint16(4, 0, true);
        eocd.setUint16(6, 0, true);
        eocd.setUint16(8, files.length, true);
        eocd.setUint16(10, files.length, true);
        eocd.setUint32(12, cenSize, true);
        eocd.setUint32(16, offset, true);
        eocd.setUint16(20, 0, true);

        var all = parts.concat(central, [new Uint8Array(eocd.buffer)]);
        var total = 0;
        all.forEach(function (p) { total += p.length; });

        var out = new Uint8Array(total);
        var pos = 0;
        all.forEach(function (p) {
            out.set(p, pos);
            pos += p.length;
        });

        return out;
    }

    /* ---------------- 轻提示 ---------------- */

    function flash(msg) {
        var el = document.createElement('div');
        el.textContent = msg;
        el.style.cssText = 'position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:9999;'
            + 'max-width:86vw;padding:9px 16px;border-radius:10px;background:rgba(20,24,32,.92);color:#fff;'
            + 'font:13px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif;'
            + 'box-shadow:0 8px 24px rgba(0,0,0,.3);pointer-events:none;transition:opacity .25s';

        document.body.appendChild(el);

        setTimeout(function () { el.style.opacity = '0'; }, 1800);
        setTimeout(function () { el.remove(); }, 2200);
    }

    /* ---------------- 下载 ---------------- */

    function download(card, btn) {
        if (busy) {
            return;
        }

        busy = true;

        /* 按钮在下载面板里，没有 .ext-tip 那行了，直接换按钮自己的文字 */
        var label = btn.getAttribute('data-label') || btn.textContent.trim();

        btn.setAttribute('data-label', label);
        btn.disabled = true;
        btn.textContent = '打包中…';

        var base = (card.getAttribute('data-ext-base') || '').replace(/\/+$/, '');
        var nav = card.getAttribute('data-ext-nav') || (location.origin + '/nav');

        /* 地址不合法就退回当前站点，别把配置里的怪东西带进扩展脚本 */
        if (!/^https?:\/\//i.test(nav) || /[\r\n]/.test(nav)) {
            nav = location.origin + '/nav';
        }

        Promise.all(FILES.map(function (f) {
            return fetch(base + '/assets/extension/' + f.src, {
                credentials: 'same-origin',
                cache: 'no-store'
            }).then(function (res) {
                if (!res.ok) {
                    throw new Error(f.src + ' → ' + res.status);
                }

                return res.arrayBuffer();
            }).then(function (buf) {
                return { name: f.name, data: new Uint8Array(buf) };
            });
        })).then(function (files) {
            files.forEach(function (f) {
                if (!/\.(html|js|json|txt)$/i.test(f.name)) {
                    return;
                }

                /*
                 * 占位符代表整个 JS 字面量，用 JSON.stringify 生成它：
                 * 引号、反斜杠、换行都会被正确转义，站点地址不可能逃出字符串。
                 */
                var literal = JSON.stringify(nav);
                var txt = new TextDecoder('utf-8').decode(f.data).split('__NAV_URL__').join(literal);
                f.data = new TextEncoder().encode(txt);
            });

            var blob = new Blob([makeZip(files)], { type: 'application/zip' });
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');

            a.href = url;
            a.download = 'navtab-extension.zip';
            document.body.appendChild(a);
            a.click();

            setTimeout(function () {
                a.remove();
                URL.revokeObjectURL(url);
            }, 1500);

            flash('已开始下载，解压后按里面的 README 加载');
        }).catch(function (e) {
            flash('模板没取到：' + (e && e.message ? e.message : '刷新页面再试'));
        }).then(function () {
            busy = false;

            btn.disabled = false;
            btn.textContent = label;
        });
    }

    /*
     * 捕获阶段拦：卡片外面还套着整页的点击委托（打开 / 拖动），
     * 不拦的话点下载会顺带把别的事也触发一遍。
     */
    document.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-ext-download]');

        if (!btn) {
            return;
        }

        e.preventDefault();
        e.stopPropagation();

        var card = btn.closest('[data-ext-base]');

        if (card) {
            download(card, btn);
        }
    }, true);
    /* ---------------- 打开 / 关闭面板 ---------------- */

    /*
     * 点卡片先开这个面板，由 nav.js 的点击委托调进来（data-type="ext"）。
     * 卡片自己不再直接下载 —— 面板里点「下载扩展」才真打包。
     */
    window.el9ExtOpen = function (card) {
        var sheet = document.getElementById('ext-sheet');

        if (!sheet) {
            return;
        }

        var panel = sheet.querySelector('.ext-panel');

        if (panel) {
            panel.setAttribute('data-ext-base', card.getAttribute('data-ext-base') || '');
            panel.setAttribute('data-ext-nav', card.getAttribute('data-ext-nav') || '');
        }

        /* 上次万一卡在「打包中…」，进来先复位 */
        var dl = sheet.querySelector('[data-ext-download]');

        if (dl) {
            dl.disabled = false;
            dl.textContent = dl.getAttribute('data-label') || '下载扩展';
        }

        sheet.hidden = false;

        if (dl) {
            setTimeout(function () { dl.focus(); }, 30);
        }
    };

    function closeExtSheet() {
        var sheet = document.getElementById('ext-sheet');

        if (sheet) {
            sheet.hidden = true;
        }
    }

    document.addEventListener('click', function (e) {
        if (e.target.closest('[data-ext-close]')) {
            e.preventDefault();
            closeExtSheet();
        }
    });

    document.addEventListener('keydown', function (e) {
        if ('Escape' !== e.key) {
            return;
        }

        var sheet = document.getElementById('ext-sheet');

        if (sheet && !sheet.hidden) {
            closeExtSheet();
        }
    });

})();
