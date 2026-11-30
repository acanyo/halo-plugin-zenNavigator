/*
 * 记事本
 *
 * 逻辑照 mtab 的 noteApp（/noteApp 那一页）：
 *   左栏 = 搜索 + 新建 + 笔记列表（选中那条才露出删除按钮）
 *   右栏 = 标题 + 工具条 + 编辑区 + 底部（颜色标记 / 字数 / 保存）
 *   切换笔记、关窗口前会先把改动存掉；Ctrl/Cmd + S 手动保存
 *
 * 编辑区换成 contenteditable（mtab 是 wangEditor），工具条位置和图标不动。
 * 接口全是 memo-*（note-* 已经被图标备注占了），走跟卡片一样的 token 校验。
 */
(function () {
    'use strict';

    var body = document.body;
    var apiUrl = body.getAttribute('data-sort-url') || '';
    var token = body.getAttribute('data-sort-token') || '';
    /* 访客（未登录）：笔记只存在这台设备上，不往服务器写 */
    var GUEST = '0' === body.getAttribute('data-can-edit');

    function toast(msg, kind) {
        if (window.el9Toast) {
            window.el9Toast(msg, kind);
        }
    }

    /* ---------- 笔记正文清洗 ---------- */

    /*
     * contenteditable 里粘进来的 HTML 会原样存、下次打开原样 innerHTML 回放，
     * <img src=x onerror=…> 就变成一条持久脚本。服务端 cleanMemoHtml 只管登录态，
     * 访客那份在 localStorage，所以前后端各洗一遍；加载时也洗，顺带救回旧脏数据。
     *
     * 白名单跟 PHP 那边保持一致：只留排版标签，属性一律不要。
     */
    var MEMO_KEEP = {
        p: 1, br: 1, div: 1, b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, strike: 1,
        h1: 1, h2: 1, h3: 1, ul: 1, ol: 1, li: 1, blockquote: 1, pre: 1, code: 1, span: 1
    };

    function cleanMemo(html) {
        var raw = String(html == null ? '' : html).slice(0, 200000);

        if (!raw) {
            return '';
        }

        var doc;

        try {
            doc = new DOMParser().parseFromString('<div id="memo-sanitizer">' + raw + '</div>', 'text/html');
        } catch (e) {
            return '';
        }

        var root = doc.getElementById('memo-sanitizer');

        if (!root) {
            return '';
        }

        /* 这几类连内容一起扔掉，其余标签只脱壳保留文字 */
        [].slice.call(root.querySelectorAll(
            'script,style,iframe,object,embed,svg,math,template'
        )).forEach(function (el) {
            if (el.parentNode) {
                el.parentNode.removeChild(el);
            }
        });

        [].slice.call(root.querySelectorAll('*')).forEach(function (el) {
            /*
             * querySelectorAll('*') 本来就只返回后代、不含 root，
             * 之前那句 `|| el.id === 'memo-sanitizer'` 是多余的，而且是洞：
             * 粘进来的 <img id="memo-sanitizer" src=x onerror=...> 会被整段跳过清洗，
             * 属性、标签全都原样留下来，存进去再回放就是持久 XSS。
             */
            if (!el.parentNode) {
                return;
            }

            [].slice.call(el.attributes).forEach(function (attr) {
                el.removeAttribute(attr.name);
            });

            if (!MEMO_KEEP[el.tagName.toLowerCase()]) {
                while (el.firstChild) {
                    el.parentNode.insertBefore(el.firstChild, el);
                }

                el.parentNode.removeChild(el);
            }
        });

        return root.innerHTML.slice(0, 200000);
    }

    /* ---------- 访客的本地「备忘录表」 ---------- */

    var GUEST_KEY = 'navtab:guest:memo';

    function guestAll() {
        try {
            var raw = localStorage.getItem(GUEST_KEY);
            var list = raw ? JSON.parse(raw) : [];

            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function guestPut(list) {
        try {
            localStorage.setItem(GUEST_KEY, JSON.stringify(list));
        } catch (e) {
            /* 存不下就算了，别把界面卡死 */
        }
    }

    function guestNow() {
        var d = new Date();
        var p = function (n) {
            return (n < 10 ? '0' : '') + n;
        };

        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
            + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    }

    /*
     * 把 memo-* 那几个动作在 localStorage 上模拟一遍。
     * 返回结构和 PHP 那边保持一致（res.code / res.list / res.note / res.weight），
     * 所以下面的业务代码一行都不用改。
     */
    function guestPost(action, fields) {
        fields = fields || {};

        var list = guestAll();
        var id = parseInt(fields.id, 10) || 0;
        var one = list.filter(function (x) {
            return x.id === id;
        })[0];

        if ('memo-list' === action) {
            var sorted = list.slice().sort(function (a, b) {
                return (a.sort - b.sort) || (a.updated < b.updated ? 1 : -1);
            });

            return Promise.resolve({
                code: 1,
                list: sorted.map(function (n) {
                    return {id: n.id, title: n.title, weight: n.weight, sort: n.sort, updated: n.updated};
                })
            });
        }

        if ('memo-new' === action) {
            var maxId = list.reduce(function (m, x) {
                return Math.max(m, x.id);
            }, 0);
            var maxSort = list.reduce(function (m, x) {
                return Math.max(m, x.sort);
            }, -1);

            var note = {id: maxId + 1, title: '', text: '', weight: 0, sort: maxSort + 1, updated: guestNow()};

            list.push(note);
            guestPut(list);

            return Promise.resolve({code: 1, note: note});
        }

        if (!one) {
            return Promise.resolve({code: 0, msg: '没有这条笔记'});
        }

        if ('memo-get' === action) {
            /* 旧数据可能已经被塞过东西，读出来先洗一遍 */
            return Promise.resolve({
                code: 1,
                note: {
                    id: one.id,
                    title: one.title,
                    weight: one.weight,
                    sort: one.sort,
                    updated: one.updated,
                    text: cleanMemo(one.text)
                }
            });
        }

        if ('memo-save' === action) {
            var title = String(fields.title || '').trim();
            var text = cleanMemo(fields.text);

            /* 标题没填就拿正文第一行顶上，跟服务端一个规矩 */
            if ('' === title) {
                title = text.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ')
                    .replace(/\s+/g, ' ').trim().slice(0, 30);
            }

            one.title = title.slice(0, 50);
            one.text = text;
            one.updated = guestNow();
            guestPut(list);

            return Promise.resolve({code: 1, note: {id: one.id, title: one.title, updated: one.updated}});
        }

        if ('memo-weight' === action) {
            one.weight = Math.max(0, Math.min(6, parseInt(fields.weight, 10) || 0));
            one.updated = guestNow();
            guestPut(list);

            return Promise.resolve({code: 1, weight: one.weight});
        }

        if ('memo-del' === action) {
            guestPut(list.filter(function (x) {
                return x.id !== id;
            }));

            return Promise.resolve({code: 1});
        }

        if ('memo-sort' === action) {
            var ids = [];

            try {
                ids = JSON.parse(fields.ids || '[]');
            } catch (e) {
                ids = [];
            }

            if (Array.isArray(ids)) {
                ids.forEach(function (want, i) {
                    var hit = list.filter(function (x) {
                        return x.id === (parseInt(want, 10) || 0);
                    })[0];

                    if (hit) {
                        hit.sort = i;
                    }
                });

                guestPut(list);
            }

            return Promise.resolve({code: 1});
        }

        return Promise.resolve({code: 0, msg: '不认识的操作'});
    }

    function post(action, fields) {
        /*
         * 访客（1.7.12）：卡片和窗口照常给看，欢迎页也在，但一条笔记都不给建。
         * 读列表只回空态，写操作一律 code:0 —— 不再往 localStorage 里写「访客笔记」，
         * 否则游客等于还能用备忘录。服务端 handleMemo() 本来就 hasLogin() 校验。
         */
        if (GUEST) {
            if ('memo-list' === action) {
                return Promise.resolve({code: 1, list: []});
            }

            return Promise.resolve({code: 0, msg: '请登录后操作'});
        }

        var data = new FormData();

        data.append('action', action);
        data.append('token', token);

        Object.keys(fields || {}).forEach(function (key) {
            data.append(key, fields[key] === null || fields[key] === undefined ? '' : fields[key]);
        });

        return fetch(apiUrl, {
            method: 'POST',
            body: data,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        });
    }

    /* ---------- 卡片：标题打码 ---------- */

    var HIDE_KEY = 'navtab-note-hidden';

    function readHidden() {
        try {
            return '1' === localStorage.getItem(HIDE_KEY);
        } catch (e) {
            return false;
        }
    }

    function writeHidden(on) {
        try {
            if (on) {
                localStorage.setItem(HIDE_KEY, '1');
            } else {
                localStorage.removeItem(HIDE_KEY);
            }
        } catch (e) {}
    }

    /* ---------- 卡片 ---------- */

    var hiddenNow = readHidden();

    /* 原样记住标题，切换回来时不用再问服务端 */
    function rememberTitles(cell) {
        [].forEach.call(cell.querySelectorAll('.note-row-text'), function (el) {
            el.setAttribute('data-title', el.textContent);
        });
    }

    function paintHidden(cell, on) {
        cell.classList.toggle('is-hidden-title', on);

        [].forEach.call(cell.querySelectorAll('.note-row-text'), function (el) {
            var raw = el.getAttribute('data-title') || '';

            el.textContent = on && raw ? raw.replace(/./g, '*') : raw;
        });

        var eye = cell.querySelector('[data-role="eye"]');

        if (eye) {
            eye.setAttribute('title', on ? '显示标题' : '隐藏标题');
        }
    }

    function initNoteCard(cell) {
        rememberTitles(cell);
        paintHidden(cell, hiddenNow);

        cell.addEventListener('click', function (event) {
            if (!event.target.closest('[data-role="eye"]')) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            hiddenNow = !hiddenNow;
            writeHidden(hiddenNow);

            [].forEach.call(document.querySelectorAll('.app-card[data-type="note"]'), function (one) {
                paintHidden(one, hiddenNow);
            });
        });
    }

    [].forEach.call(document.querySelectorAll('.app-card[data-type="note"]'), initNoteCard);

    /* 新加的卡片由 nav.js 局部插入（不整页刷新），这里补一次初始化 */
    document.addEventListener('el9:cards-added', function (event) {
        ((event.detail) || []).forEach(function (cell) {
            if (cell && cell.matches && cell.matches('.app-card[data-type="note"]')) {
                initNoteCard(cell);
            }
        });
    });

    /* ---------- 窗口 ---------- */

    var sheet = document.getElementById('note-sheet');

    if (!sheet) {
        return;
    }

    /* 卡片别处交给 nav.js 分发（跟日历、金额、今天吃什么一样），双击名字改名不算 */
    window.el9NoteOpen = function () {
        openSheet();
    };

    var searchBox = document.getElementById('nt-search-box');
    var searchHead = document.querySelector('#note-sheet .noteApp-left-head');
    var searchInput = document.getElementById('nt-search');
    var listEl = document.getElementById('nt-list');
    var newBtn = document.getElementById('nt-new');
    var newBtnEmpty = document.getElementById('nt-new-empty');
    var titleEl = document.getElementById('noteAppTitle');
    var editor = document.getElementById('nt-editor');
    var toolbar = document.getElementById('nt-toolbar');
    var weightsEl = document.getElementById('nt-weights');
    var countEl = document.getElementById('nt-count');
    var saveBtn = document.getElementById('nt-save');
    var emptyEl = document.getElementById('nt-empty');
    var contextEl = document.getElementById('nt-context');

    var notes = [];
    var current = null;      // {id, title, weight, text}
    var dirty = false;
    var keyword = '';
    var sorter = null;

    if (editor) {
        editor.setAttribute('data-ph', '开始记录点什么…');
    }

    function openSheet() {
        sheet.hidden = false;
        body.classList.add('is-sheet-open');

        loadList();
    }

    /**
     * 新建了又什么都没写就切走 / 关窗 —— 把那条空笔记删掉
     *
     * 不删的话卡片上会一直挂着一行空白，点「新建笔记」也会越攒越多。
     * mtab 也有这个毛病，这里顺手治了。
     */
    function dropIfEmpty() {
        if (!current || !current.id) {
            return false;
        }

        var text = (editor.innerText || '').replace(/\s+/g, '');
        var title = (titleEl.value || '').trim();

        if ('' !== text || '' !== title) {
            return false;
        }

        var id = current.id;
        var gone = notes.filter(function (n) { return n.id === id; })[0];

        notes = notes.filter(function (n) { return n.id !== id; });
        post('memo-del', { id: id }).then(function (res) {
            if (res && 1 === res.code) {
                return;
            }

            if (gone) {
                notes.unshift(gone);
                paintList();
            }

            toast((res && res.msg) || '删除失败');
        }, function () {
            if (gone) {
                notes.unshift(gone);
                paintList();
            }

            toast('删除失败');
        });

        current = null;
        dirty = false;

        paintList();

        return true;
    }

    function closeSheet() {
        if (sheet.hidden) {
            return;
        }

        /* 关之前先把没存的存掉，别让人白写；什么都没写就干脆删掉 */
        if (current && current.id) {
            if (!dropIfEmpty() && dirty) {
                save(true);
            }
        }

        sheet.hidden = true;
        body.classList.remove('is-sheet-open');
    }

    /* ---------- 列表 ---------- */

    function loadList() {
        post('memo-list').then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '笔记读取失败');
                return;
            }

            notes = res.list || [];

            paintList();

            if (!notes.length) {
                showEmpty(true);
                return;
            }

            showEmpty(false);

            /* 默认打开第一条（mtab 也是这样） */
            if (!current || !notes.some(function (one) { return one.id === current.id; })) {
                pick(notes[0].id);
            } else {
                paintActive(current.id);
            }
        }, function () {
            toast('笔记读取失败');
        });
    }

    function visibleNotes() {
        if (!keyword) {
            return notes;
        }

        return notes.filter(function (one) {
            return String(one.title || '').indexOf(keyword) >= 0;
        });
    }

    function paintList() {
        if (!listEl) {
            return;
        }

        listEl.innerHTML = '';

        visibleNotes().forEach(function (one) {
            var item = document.createElement('div');
            item.className = 'noteApp-item';
            item.setAttribute('data-id', String(one.id));

            var title = document.createElement('div');
            title.className = 'noteApp-title';
            title.textContent = one.title || '新建笔记';
            item.appendChild(title);

            var meta = document.createElement('div');
            meta.className = 'noteApp-meta';

            if (one.weight > 0) {
                var dot = document.createElement('div');
                dot.className = 'note-weight weight-' + one.weight;
                meta.appendChild(dot);
            }

            var time = document.createElement('div');
            time.className = 'noteApp-time';
            time.textContent = one.updated || '';
            meta.appendChild(time);

            var del = document.createElement('button');
            del.type = 'button';
            del.className = 'delNote';
            del.title = '删除笔记';
            del.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" '
                + 'stroke-width="2" stroke-linecap="round"><path d="M3 6h18"></path>'
                + '<path d="M8 6V4h8v2"></path><path d="M6 6l1 14h10l1-14"></path></svg>';
            del.addEventListener('click', function (event) {
                event.stopPropagation();
                removeNote(one.id);
            });
            meta.appendChild(del);

            item.appendChild(meta);

            item.addEventListener('click', function () {
                pick(one.id);
            });

            listEl.appendChild(item);
        });

        if (current) {
            paintActive(current.id);
        }

        paintCardTitles();
        setupSort();
    }

    /**
     * 把最近 4 条标题同步到卡片的 2x2 上
     *
     * 卡片首屏是服务端渲染的，窗口里改了标题 / 新建 / 删除之后它不会自己变，
     * 以前必须刷新整页才更新。列表和卡片用同一份 notes（同序），所以直接照抄前 4 条。
     */
    function paintCardTitles() {
        [].forEach.call(document.querySelectorAll('.app-card[data-type="note"]'), function (cell) {
            var rows = [].slice.call(cell.querySelectorAll('.note-row-text'));

            rows.forEach(function (el, i) {
                var title = (notes[i] && notes[i].title) || '';

                el.setAttribute('data-title', title);
                el.textContent = hiddenNow && title ? title.replace(/./g, '*') : title;
            });
        });
    }

    function paintActive(id) {
        [].forEach.call(listEl.querySelectorAll('.noteApp-item'), function (item) {
            item.classList.toggle('noteApp-listSelect', parseInt(item.getAttribute('data-id'), 10) === id);
        });
    }

    function showEmpty(on) {
        if (emptyEl) {
            emptyEl.hidden = !on;
        }

        if (contextEl) {
            contextEl.style.visibility = on ? 'hidden' : '';
        }
    }

    /* 拖拽排序：Sortable 在主脚本之后才加载，所以等真要用的时候再建 */
    function setupSort() {
        if (sorter || !listEl || !window.Sortable) {
            return;
        }

        sorter = new window.Sortable(listEl, {
            animation: 400,
            delay: 1000,
            delayOnTouchOnly: true,
            draggable: '.noteApp-item',
            onEnd: function () {
                var ids = [].map.call(listEl.querySelectorAll('.noteApp-item'), function (item) {
                    return parseInt(item.getAttribute('data-id'), 10);
                }).filter(function (n) { return n > 0; });

                /* 先把本地顺序摆好，再告诉服务端 */
                notes.sort(function (a, b) {
                    return ids.indexOf(a.id) - ids.indexOf(b.id);
                });

                post('memo-sort', { ids: JSON.stringify(ids) });
            }
        });
    }

    /* ---------- 选中 / 保存 ---------- */

    /*
     * 手机上是单栏：选中笔记就切到编辑区，靠右上角返回箭头回列表。
     * 桌面端这套类名没有对应的样式，加了也没影响。
     */
    function enterEdit() {
        var app = document.getElementById('note-app');

        if (app) {
            app.classList.add('is-editing');
        }
    }

    function pick(id) {
        if (current && current.id === id) {
            /* 手机上再点一次同一条，也应该切进编辑区 */
            enterEdit();
            return;
        }

        if (current && current.id) {
            if (!dropIfEmpty() && dirty) {
                save(true);
            }
        }

        paintActive(id);

        post('memo-get', { id: id }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '这篇笔记打不开');
                return;
            }

            current = res.note;
            dirty = false;

            enterEdit();

            titleEl.value = current.title || '';
            editor.innerHTML = cleanMemo(current.text);
            editor.scrollTop = 0;

            paintWeights(current.weight);
            paintCount();
        }, function () {
            toast('这篇笔记打不开');
        });
    }

    function save(silent) {
        if (!current || !current.id) {
            if (!silent) {
                toast('先选一条笔记再保存');
            }
            return;
        }

        var title = titleEl.value.trim();
        var html = cleanMemo(editor.innerHTML);

        saveBtn.disabled = true;
        saveBtn.textContent = '保存中…';

        post('memo-save', {
            id: current.id,
            title: title,
            text: html
        }).then(function (res) {
            saveBtn.disabled = false;

            if (!res || res.code !== 1) {
                saveBtn.textContent = '保存失败';
                resetSaveLabel(1600);
                toast((res && res.msg) || '保存失败');
                return;
            }

            saveBtn.textContent = '已保存';
            resetSaveLabel(1200);

            dirty = false;

            var one = notes.filter(function (n) { return n.id === current.id; })[0];

            if (one) {
                one.title = res.note.title;
                one.updated = res.note.updated;
            }

            current.title = res.note.title;

            /* 标题可能是后端拿正文首行补的，回填一下 */
            if (!title && res.note.title) {
                titleEl.value = res.note.title;
            }

            paintList();

            if (!silent) {
                toast('已保存');
            }
        }, function () {
            saveBtn.disabled = false;
            saveBtn.textContent = '保存失败';
            resetSaveLabel(1600);
            toast('保存失败');
        });
    }

    /* 按钮上的字过一会儿变回「保存」，别一直挂着「已保存」 */
    function resetSaveLabel(ms) {
        window.clearTimeout(resetSaveLabel.timer);
        resetSaveLabel.timer = window.setTimeout(function () {
            if (saveBtn) {
                saveBtn.textContent = '保存';
            }
        }, ms);
    }

    /* 取消：丢掉这次改动直接关（参考图右下那颗「取消」） */
    var cancelBtn = document.getElementById('nt-cancel');

    if (cancelBtn) {
        cancelBtn.addEventListener('click', function () {
            dirty = false;
            closeSheet();
        });
    }

    /* 清除所有内容：二次确认后一条条删 */
    var clearBtn = document.getElementById('nt-clear');

    if (clearBtn) {
        clearBtn.addEventListener('click', function () {
            if (!notes.length) {
                toast('还没有笔记');
                return;
            }

            window.el9Confirm('清空全部 ' + notes.length + ' 条笔记？清空后不能恢复。', '清空笔记')
                .then(function (yes) {
                    if (!yes) {
                        return;
                    }

                    var all = notes.slice();

                    notes = [];
                    current = null;
                    dirty = false;

                    titleEl.value = '';
                    editor.innerHTML = '';

                    paintList();
                    paintCount();
                    paintWeights(0);
                    showEmpty(true);

                    /* 串行删，任一条失败就以服务端为准重画，别留一屏假空 */
                    var chain = Promise.resolve();

                    all.forEach(function (one) {
                        chain = chain.then(function () {
                            return post('memo-del', {id: one.id}).then(function (res) {
                                if (!res || 1 !== res.code) {
                                    throw new Error((res && res.msg) || '清空失败');
                                }
                            });
                        });
                    });

                    chain.then(function () {
                        toast('已清空全部笔记');
                    }, function (err) {
                        toast((err && err.message) || '清空失败');
                        loadList();
                    });
                });
        });
    }

    function removeNote(id) {
        var one = notes.filter(function (n) { return n.id === id; })[0];
        var name = one && one.title ? one.title : '这条笔记';

        window.el9Confirm('删除「' + name + '」将无法恢复，确定删除？', '删除笔记').then(function (yes) {
            if (!yes) {
                return;
            }

            post('memo-del', { id: id }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '删除失败');
                return;
            }

            var wasCurrent = current && current.id === id;

            notes = notes.filter(function (n) { return n.id !== id; });

            if (wasCurrent) {
                current = null;
                dirty = false;
                titleEl.value = '';
                editor.innerHTML = '';
                paintWeights(0);
                paintCount();
            }

            paintList();

            if (!notes.length) {
                showEmpty(true);
                return;
            }

            if (wasCurrent) {
                pick(notes[0].id);
            }
            }, function () {
                toast('删除失败');
            });
        });
    }

    /* ---------- 新建 ---------- */

    function createNote() {
        if (current && current.id) {
            if (!dropIfEmpty() && dirty) {
                save(true);
            }
        }

        post('memo-new').then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '新建失败');
                return;
            }

            current = res.note;
            dirty = false;

            enterEdit();
            keyReset();

            titleEl.value = '';
            editor.innerHTML = '';
            paintWeights(0);
            paintCount();
            showEmpty(false);

            /*
             * 重新拉一遍列表，而不是自己往数组里塞一条 ——
             * 让顺序跟服务端（也就是卡片上的标题顺序）严格一致。
             */
            loadList();

            titleEl.focus();
        }, function () {
            toast('新建失败');
        });
    }

    var backBtn = document.getElementById('nt-back');

    if (backBtn) {
        backBtn.addEventListener('click', function () {
            var app = document.getElementById('note-app');

            if (app) {
                app.classList.remove('is-editing');
            }
        });
    }

    /*
     * 访客点「新建笔记」只给一句提示（老卢 1.7.12 指定的位置：窗口里那颗橙色按钮，
     * 不是点卡片时、也不是把卡片藏起来）。其它写操作走 post() 的 code:0 也会被挡。
     */
    function onCreateClick() {
        if (GUEST) {
            toast('请登录后操作', 'warn');
            return;
        }

        createNote();
    }

    if (newBtn) {
        newBtn.addEventListener('click', onCreateClick);
    }

    if (newBtnEmpty) {
        newBtnEmpty.addEventListener('click', onCreateClick);
    }

    /* ---------- 颜色标记 ---------- */

    var WEIGHT_TIPS = ['不标记', '黄', '橙', '绿', '蓝', '紫', '红'];

    function paintWeights(active) {
        if (!weightsEl) {
            return;
        }

        weightsEl.innerHTML = '';

        for (var i = 0; i < 7; i++) {
            (function (n) {
                var dot = document.createElement('button');
                dot.type = 'button';
                dot.className = 'note-weight maxWeight weight-' + n + (n === active ? ' selWeight' : '');
                dot.title = WEIGHT_TIPS[n];

                dot.addEventListener('click', function () {
                    if (!current || !current.id) {
                        return;
                    }

                    /* 再点一下同一个就取消（服务端 weight=0 就是不标记） */
                    var next = n === current.weight ? 0 : n;

                    current.weight = next;
                    paintWeights(next);

                    post('memo-weight', { id: current.id, weight: next }).then(function (res) {
                        if (!res || res.code !== 1) {
                            toast((res && res.msg) || '标记失败');
                            return;
                        }

                        var one = notes.filter(function (x) { return x.id === current.id; })[0];

                        if (one) {
                            one.weight = next;
                        }

                        paintList();
                    }, function () {
                        toast('标记失败');
                    });
                });

                weightsEl.appendChild(dot);
            })(i);
        }
    }

    /* ---------- 字数 / 工具条 ---------- */

    function paintCount() {
        if (countEl) {
            countEl.textContent = '字数：' + (editor.innerText || '').length;
        }
    }

    if (editor) {
        editor.addEventListener('input', function () {
            dirty = true;
            paintCount();
        });
    }

    if (titleEl) {
        titleEl.addEventListener('input', function () {
            dirty = true;
        });
    }

    if (toolbar) {
        toolbar.addEventListener('mousedown', function (event) {
            /* 点工具条别把编辑区的选区弄丢 */
            if (event.target.closest('button')) {
                event.preventDefault();
            }
        });

        toolbar.addEventListener('click', function (event) {
            var btn = event.target.closest('button[data-cmd]');

            if (!btn) {
                return;
            }

            editor.focus();

            var cmd = btn.getAttribute('data-cmd');
            var arg = btn.getAttribute('data-arg') || null;

            try {
                document.execCommand(cmd, false, arg);
            } catch (e) {}

            dirty = true;
            paintCount();
        });
    }

    if (saveBtn) {
        saveBtn.addEventListener('click', function () {
            save(false);
        });
    }

    document.addEventListener('keydown', function (event) {
        if (sheet.hidden) {
            return;
        }

        var key = (event.key || '').toLowerCase();

        if ((event.ctrlKey || event.metaKey) && 's' === key) {
            event.preventDefault();
            save(false);
            return;
        }

        if ('escape' === key) {
            closeSheet();
        }
    });

    /* ---------- 搜索 ---------- */

    function keyReset() {
        keyword = '';
        if (searchInput) {
            searchInput.value = '';
        }
        if (searchHead) {
            searchHead.classList.remove('is-open');
        }
    }

    if (searchBox && searchInput && searchHead) {
        searchBox.addEventListener('click', function (event) {
            event.stopPropagation();
            searchHead.classList.add('is-open');
            setTimeout(function () {
                searchInput.focus();
            }, 30);
        });

        searchInput.addEventListener('input', function () {
            keyword = searchInput.value.trim();
            paintList();
        });

        searchInput.addEventListener('keydown', function (event) {
            if ('escape' === event.key) {
                event.stopPropagation();
                keyReset();
                paintList();
            }
        });
    }

    /* ---------- 关窗 ---------- */

    sheet.addEventListener('click', function (event) {
        if (event.target.closest('[data-note-close]')) {
            closeSheet();
        }
    });
})();
