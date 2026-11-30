/*
 * 提醒事项小组件（1.7.5）
 *
 * 功能骨架照 mtab 的 todo，版式照 ao / Microsoft To-Do，配色只保留微软浅色一套。
 * 数据走「本机为主 + 登录同步」：localStorage 是主存储，访客也能用；
 * 登录用户再把变更批量同步到 navtab_todos，打开时拉回来按 updated 合并。
 * 这套链路跟 assets/game-stats.js 是同一个范式（rid 幂等 + 待上报队列）。
 *
 * 1.7.5：日期选择不再用原生 input[type=date]（弹出的是浏览器自己的面板，黑方块 + 西文），
 *   自绘成微软 Fluent CalendarView，添加条和编辑弹层两处共用一套 calHTML()。
 *
 * 1.7.4 老卢拍板的四件事：
 *   ① 删掉「清单」整块（分组 / 列表 / 新建），搜索框加回侧栏；
 *   ② 「今天」改名「我的一天」；
 *   ③ 添加改成内联条：一行输入 + 截止 / 重复两个按钮 + 添加（不要闹钟那个）；
 *   ④ 重要性不再手选，只有「重要」分类下添加的才算重要。
 *
 * 安全：所有外部数据（localStorage / 服务端回包）先 normalize 再渲染，
 * 动态文本一律 esc() 或 textContent，不直接拼原始 HTML。
 */
(function () {
    'use strict';

    var sheet = document.getElementById('todo-sheet');

    if (!sheet) {
        return;
    }

    var panel  = sheet.querySelector('.td-panel');
    var body   = document.body;
    var api    = body.getAttribute('data-sort-url') || '';
    var token  = body.getAttribute('data-sort-token') || '';
    var logged = '' !== token;

    var KEY       = 'navtab:todo:v1';
    var QUEUE_KEY = 'navtab:todo:pending';
    var MAX_ITEMS = 300;      // 照 mtab 的上限
    var MAX_QUEUE = 400;

    var VIEWS = [
        {key: '',          label: '所有提醒', ico: 'list'},
        {key: 'myday',     label: '我的一天', ico: 'sun'},
        {key: 'important', label: '重要',     ico: 'star'},
        {key: 'completed', label: '已完成',   ico: 'check'}
    ];

    var REPEATS = [
        {key: 'daily',   label: '每天'},
        {key: 'weekday', label: '工作日'},
        {key: 'weekly',  label: '每周'},
        {key: 'monthly', label: '每月'},
        {key: 'yearly',  label: '每年'}
    ];

    var ICONS = {
        list:  '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
        sun:   '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
        star:  '<path d="m12 3 2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8L6.6 19.6l1-6L3.3 9.4l6-.9L12 3Z"/>',
        check: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="m8 12 2.6 2.6L16 9"/>',
        cal:   '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3.5v3M16 3.5v3"/>',
        repeat:'<path d="M3.6 10.4A8.4 8.4 0 0 1 18 6.6"/><path d="m17.4 2.6 2.6 4-4.6.6"/><path d="M20.4 13.6A8.4 8.4 0 0 1 6 17.4"/><path d="m6.6 21.4-2.6-4 4.6-.6"/>'
    };

    var flushing = false;
    var syncing  = false;
    var editRid  = '';
    var editDue  = '';   /* 编辑弹层里待保存的截止日期 */

    /* ---------- 基础工具 ---------- */

    function now() {
        return Math.floor(Date.now() / 1000);
    }

    function rid() {
        return 't' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function clampInt(v, lo, hi, dft) {
        var n = parseInt(v, 10);
        return isNaN(n) ? dft : Math.max(lo, Math.min(hi, n));
    }

    function readRaw(key, dft) {
        try {
            var raw = localStorage.getItem(key);
            var val = raw ? JSON.parse(raw) : null;
            return val == null ? dft : val;
        } catch (e) {
            return dft;
        }
    }

    function writeRaw(key, val) {
        try {
            localStorage.setItem(key, JSON.stringify(val));
        } catch (e) { /* 隐私模式 / 配额满：内存里还能用 */ }
    }

    /* ---------- 日期 ---------- */

    function pad2(n) {
        return n < 10 ? '0' + n : '' + n;
    }

    function toStr(d) {
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }

    function parseStr(s) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) { return null; }
        var p = String(s).split('-');
        var d = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
        return isNaN(d.getTime()) ? null : d;
    }

    /*
     * 手输日期的宽松解析：2026-11-14 / 2026/11/14 / 2026.11.14 / 2026年11月14日
     * / 20261114 / 11-14（补今年）。认不出来回 ''，调用方自己决定退回什么。
     */
    function looseDate(raw) {
        var s = String(raw || '').trim();

        if (!s) { return ''; }

        var m = /^(\d{4})\s*[-\/\.年]\s*(\d{1,2})\s*[-\/\.月]\s*(\d{1,2})\s*日?$/.exec(s);

        if (!m) {
            m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
        }

        if (!m) {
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

    function todayDate() {
        var n = new Date();
        n.setHours(0, 0, 0, 0);
        return n;
    }

    function todayStr() {
        return toStr(todayDate());
    }

    function shiftStr(s, days) {
        var d = parseStr(s) || todayDate();
        d.setDate(d.getDate() + days);
        return toStr(d);
    }

    /* 下周一（今天就是周一也算下一周，跟 To Do 的「下周」一致） */
    function nextMondayStr() {
        var d = todayDate();
        var diff = (8 - d.getDay()) % 7;
        if (0 === diff) { diff = 7; }
        d.setDate(d.getDate() + diff);
        return toStr(d);
    }

    function weekdayOf(d) {
        return '周' + ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    }

    function addMonths(d, n) {
        var day = d.getDate();
        var t = new Date(d.getFullYear(), d.getMonth() + n, 1);
        var last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
        t.setDate(Math.min(day, last));
        return t;
    }

    function stepRepeat(d, repeat) {
        var t = new Date(d.getTime());

        if ('daily' === repeat) {
            t.setDate(t.getDate() + 1);
        } else if ('weekday' === repeat) {
            do { t.setDate(t.getDate() + 1); } while (0 === t.getDay() || 6 === t.getDay());
        } else if ('weekly' === repeat) {
            t.setDate(t.getDate() + 7);
        } else if ('monthly' === repeat) {
            t = addMonths(t, 1);
        } else if ('yearly' === repeat) {
            t = addMonths(t, 12);
        }

        return t;
    }

    /* 勾完重复事项：推到下一个还没过的周期，仍然算未完成 */
    function nextDue(due, repeat) {
        if (!isRepeat(repeat)) { return due; }

        var t = stepRepeat(parseStr(due) || todayDate(), repeat);
        var guard = 0;
        var limit = todayDate().getTime();

        while (t.getTime() <= limit && guard++ < 2000) {
            t = stepRepeat(t, repeat);
        }

        return toStr(t);
    }

    function isRepeat(v) {
        for (var i = 0; i < REPEATS.length; i++) {
            if (REPEATS[i].key === v) { return true; }
        }
        return false;
    }

    function repeatLabel(v) {
        for (var i = 0; i < REPEATS.length; i++) {
            if (REPEATS[i].key === v) { return REPEATS[i].label; }
        }
        return '';
    }

    /* ---------- 数据规范化 ---------- */

    /* 所有外部数据过一遍：字段夹紧、白名单、长度 */
    function normFolder(d) {
        d = d && typeof d === 'object' ? d : {};
        return {
            name: String(d.name == null ? '' : d.name).slice(0, 40),
            at:   clampInt(d.at, 0, 2147483647, now())
        };
    }

    function normTodo(d) {
        d = d && typeof d === 'object' ? d : {};
        var due = String(d.due == null ? '' : d.due);

        if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) {
            due = '';
        }

        var rep = String(d.repeat == null ? '' : d.repeat);

        if (!isRepeat(rep)) {
            rep = '';
        }

        /*
         * 1.7.4 起重要性是个布尔：只有「重要」分类下添加的才为 1。
         * 老数据里 weight > 0（当年手选的 0~6 重要程度）一律当重要，别让历史标记丢掉。
         */
        var important = d.important ? 1 : (clampInt(d.weight, 0, 6, 0) > 0 ? 1 : 0);

        return {
            text:      String(d.text == null ? '' : d.text).slice(0, 500),
            folder:    /^[A-Za-z0-9_-]{1,40}$/.test(String(d.folder || '')) ? String(d.folder) : '',
            status:    d.status ? 1 : 0,
            important: important,
            due:       due,
            repeat:    rep,
            at:        clampInt(d.at, 0, 2147483647, now())
        };
    }

    function normRow(r) {
        if (!r || typeof r !== 'object') {
            return null;
        }

        var id   = String(r.rid || '');
        var kind = String(r.kind || '');

        if (!/^[A-Za-z0-9_-]{1,40}$/.test(id) || ('folder' !== kind && 'todo' !== kind)) {
            return null;
        }

        return {
            rid:     id,
            kind:    kind,
            data:    'folder' === kind ? normFolder(r.data) : normTodo(r.data),
            updated: clampInt(r.updated, 0, 2147483647, now()),
            deleted: r.deleted ? 1 : 0
        };
    }

    /*
     * state 里的 folders / todos 就是同步行的数组，渲染时过滤 deleted。
     * 1.7.4 清单的 UI 全撤了，folders 还留着读写 —— 老数据别丢，同步也照旧带着。
     * 视图只认四个 key，历史上存过 'today' / 'f:xxx' 的一律回落到「所有提醒」。
     */
    function read() {
        var raw = readRaw(KEY, null);

        if (!raw || typeof raw !== 'object') {
            raw = {};
        }

        var view = String(raw.view || '');

        if (!/^(myday|important|completed)?$/.test(view)) {
            view = '';
        }

        var out = {
            folders: [], todos: [],
            view:  view
        };

        var seen = {};

        (Array.isArray(raw.folders) ? raw.folders : []).forEach(function (r) {
            var n = normRow({rid: r.rid, kind: 'folder', data: r.data,
                             updated: r.updated, deleted: r.deleted});
            if (n && !seen[n.rid]) { out.folders.push(n); seen[n.rid] = 1; }
        });

        seen = {};
        (Array.isArray(raw.todos) ? raw.todos : []).forEach(function (r) {
            var n = normRow({rid: r.rid, kind: 'todo', data: r.data,
                             updated: r.updated, deleted: r.deleted});
            if (n && !seen[n.rid]) { out.todos.push(n); seen[n.rid] = 1; }
        });

        return out;
    }

    var state = read();
    state.q = '';

    function save() {
        writeRaw(KEY, {
            folders: state.folders.slice(-MAX_ITEMS),
            todos:   state.todos.slice(-MAX_ITEMS),
            view:    state.view
        });
    }

    function live(arr) {
        return arr.filter(function (r) { return !r.deleted; });
    }

    function find(arr, id) {
        var hit = null;
        arr.forEach(function (r) { if (r.rid === id) { hit = r; } });
        return hit;
    }

    /* ---------- 同步（登录才走） ---------- */

    function queue(row) {
        var q = readRaw(QUEUE_KEY, []);
        if (!Array.isArray(q)) { q = []; }

        /* 同一条只留最后一次变更 */
        q = q.filter(function (x) { return !x || x.rid !== row.rid; });
        q.push(row);
        writeRaw(QUEUE_KEY, q.slice(-MAX_QUEUE));
    }

    function post(action, fields) {
        var data = new FormData();
        data.append('action', action);
        data.append('token', token);
        Object.keys(fields || {}).forEach(function (k) {
            data.append(k, fields[k]);
        });
        return fetch(api, {method: 'POST', body: data, credentials: 'same-origin'})
            .then(function (r) { return r.json(); });
    }

    function flush() {
        if (!logged || flushing || '' === api) { return; }

        var q = readRaw(QUEUE_KEY, []);
        if (!Array.isArray(q) || !q.length) { return; }

        var batch = q.slice(0, 50).map(normRow).filter(Boolean);
        if (!batch.length) { writeRaw(QUEUE_KEY, q.slice(50)); return; }

        flushing = true;

        post('todo-save', {rows: JSON.stringify(batch)}).then(function (res) {
            /* 令牌失效也是 HTTP 200，只有 code=1 才敢清队列 */
            if (res && 1 === res.code) {
                writeRaw(QUEUE_KEY, q.slice(batch.length));
            }
        }, function () { /* 离线就留着，下次开再报 */ }).then(function () {
            flushing = false;
        });
    }

    function sync(done) {
        if (!logged || syncing || '' === api) { if (done) { done(); } return; }
        syncing = true;

        post('todo-list', {}).then(function (res) {
            if (!res || 1 !== res.code || !Array.isArray(res.items)) { return; }

            var changed = false;

            res.items.forEach(function (raw) {
                var r = normRow(raw);
                if (!r) { return; }

                var arr = 'folder' === r.kind ? state.folders : state.todos;
                var old = find(arr, r.rid);

                if (!old) {
                    arr.push(r);
                    changed = true;
                } else if (r.updated > old.updated) {
                    old.data = r.data;
                    old.updated = r.updated;
                    old.deleted = r.deleted;
                    changed = true;
                }
            });

            if (changed) {
                save();
                paintAll();
                paintBadges();
            }
        }, function () { /* 拉不到就继续用本机的 */ }).then(function () {
            syncing = false;
            if (done) { done(); }
        });
    }

    /* ---------- 写操作：一律先本机、再排队上报 ---------- */

    function putTodo(data) {
        var row = {
            rid: rid(), kind: 'todo',
            data: normTodo(data),
            updated: now(), deleted: 0
        };

        row.data.at = row.updated;
        state.todos.push(row);
        save();
        queue(row);
        flush();
        return row;
    }

    function patchTodo(id, changes) {
        var row = find(state.todos, id);
        if (!row || row.deleted) { return; }

        Object.keys(changes).forEach(function (k) { row.data[k] = changes[k]; });
        row.data = normTodo(row.data);
        row.updated = now();
        save();
        queue(row);
        flush();
        paintAll();
        paintBadges();
    }

    function dropTodo(id) {
        var row = find(state.todos, id);
        if (!row || row.deleted) { return; }

        row.deleted = 1;
        row.updated = now();
        save();
        queue(row);
        flush();
        paintAll();
        paintBadges();
    }

    /* ---------- 视图 / 过滤 ---------- */

    function isToday(due) {
        if (!due) { return false; }
        var d = parseStr(due), n = new Date();
        return !!d && d.getFullYear() === n.getFullYear()
            && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
    }

    function viewRows() {
        var v = state.view;
        var q = String(state.q || '').trim().toLowerCase();

        var rows = live(state.todos).filter(function (r) {
            var d = r.data;

            if (q && String(d.text).toLowerCase().indexOf(q) < 0) { return false; }

            if ('' === v)          { return true; }
            if ('myday' === v)     { return isToday(d.due); }
            if ('important' === v) { return 1 === d.important; }
            if ('completed' === v) { return 1 === d.status; }
            return true;
        });

        /* 照 mtab 的服务端排序：未完成在前，组内按创建时间升序 */
        rows.sort(function (a, b) {
            if (a.data.status !== b.data.status) { return a.data.status - b.data.status; }
            return a.data.at - b.data.at;
        });

        return rows;
    }

    function viewTitle() {
        var v = state.view, i;
        for (i = 0; i < VIEWS.length; i++) {
            if (VIEWS[i].key === v) { return VIEWS[i].label; }
        }
        return '所有提醒';
    }

    function viewCount(key) {
        var rows = live(state.todos);

        if ('completed' === key) {
            return rows.filter(function (r) { return 1 === r.data.status; }).length;
        }
        if ('important' === key) {
            return rows.filter(function (r) { return !r.data.status && 1 === r.data.important; }).length;
        }
        if ('myday' === key) {
            return rows.filter(function (r) { return !r.data.status && isToday(r.data.due); }).length;
        }
        if ('' === key) {
            return rows.filter(function (r) { return !r.data.status; }).length;
        }
        return 0;
    }

    /* 没日期的行不再写「未设置日期」，一行废话不剩 */
    function dueText(due, status) {
        if (status) { return {text: '已完成', cls: ''}; }
        if (!due)   { return {text: '', cls: ''}; }

        var d = parseStr(due);
        if (!d) { return {text: '', cls: ''}; }

        var text = (d.getMonth() + 1) + '月' + d.getDate() + '日';
        var left = Math.ceil((d.getTime() - Date.now()) / 86400000);

        return {text: text, cls: (left < 0 || left <= 3) ? 'is-soon' : 'is-due'};
    }

    /* ---------- 渲染 ---------- */

    var smartEl   = sheet.querySelector('[data-td-smart]');
    var listEl    = sheet.querySelector('[data-td-list]');
    var titleEl   = sheet.querySelector('[data-td-title]');
    var dialogEl  = sheet.querySelector('[data-td-dialog]');
    var composeEl = sheet.querySelector('[data-td-compose]');
    var inputEl   = sheet.querySelector('[data-td-input]');
    var addBtnEl  = sheet.querySelector('[data-td-add]');
    var chipsEl   = sheet.querySelector('[data-td-chips]');
    var dueBodyEl = sheet.querySelector('[data-td-due-body]');
    var repBodyEl = sheet.querySelector('[data-td-repeat-body]');
    var calMaskEl = sheet.querySelector('[data-td-cal-mask]');
    var popEls    = Array.prototype.slice.call(sheet.querySelectorAll('[data-td-pop]'));

    function navHtml(key, label, ico, count) {
        return '<button class="td-nav' + (state.view === key ? ' is-on' : '') + '" type="button"'
            + ' data-td-view="' + esc(key) + '">'
            + '<svg class="td-nav-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
            + ' stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'
            + (ICONS[ico] || ICONS.list) + '</svg>'
            + '<span class="td-nav-label">' + esc(label) + '</span>'
            + '<span class="td-nav-count">' + count + '</span>'
            + '</button>';
    }

    function paintSide() {
        var html = '';

        VIEWS.forEach(function (v) {
            html += navHtml(v.key, v.label, v.ico, viewCount(v.key));
        });

        smartEl.innerHTML = html;
    }

    function paintBanner() {
        titleEl.textContent = viewTitle();
    }

    function paintList() {
        var rows = viewRows();

        if (!rows.length) {
            var hint = String(state.q || '').trim() ? '没找到匹配的提醒' : '暂无提醒事项';
            listEl.innerHTML = '<div class="td-empty">' + hint + '</div>';
            return;
        }

        var html = '';

        rows.forEach(function (r) {
            var d = r.data;
            var due = dueText(d.due, d.status);
            var meta = '';

            if (due.text) {
                meta += '<span class="' + due.cls + '">' + esc(due.text) + '</span>';
            }

            if (d.repeat) {
                meta += (meta ? '<span>·</span>' : '')
                    + '<span>' + esc(repeatLabel(d.repeat)) + '</span>';
            }

            html += '<div class="td-row" data-td-row="' + esc(r.rid) + '">'
                + '<button class="td-check' + (d.status ? ' is-done' : '') + '" type="button"'
                + ' data-td-check="' + esc(r.rid) + '" aria-label="切换完成">'
                + (d.status ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"'
                    + ' stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4 4L19 7"/></svg>' : '')
                + '</button>'
                + '<div class="td-row-text">'
                + '<div class="td-row-title' + (d.status ? ' is-done' : '') + '">' + esc(d.text) + '</div>'
                + (meta ? '<div class="td-row-meta">' + meta + '</div>' : '')
                + '</div>'
                + (d.important
                    ? '<span class="td-star" aria-label="重要"><svg viewBox="0 0 24 24" fill="currentColor"'
                        + ' aria-hidden="true"><path d="m12 3 2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8L6.6 19.6l1-6L3.3 9.4l6-.9L12 3Z"/></svg></span>'
                    : '')
                + '<button class="td-row-del" type="button" data-td-del="' + esc(r.rid) + '"'
                + ' title="删除提醒" aria-label="删除提醒">'
                + '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"'
                + ' stroke-width="1.9" stroke-linecap="round"><path d="M5 7h14M9 7V5h6v2M7 7l1 12h8l1-12"/></svg>'
                + '</button></div>';
        });

        listEl.innerHTML = html;
    }

    function paintAll() {
        paintSide();
        paintBanner();
        paintList();
        paintCompose();
    }

    /* 1x1 卡片上的未完成条数：动态插入，别写进 card.php（访客插入要过 HTML 消毒） */
    function paintBadges() {
        var n = live(state.todos).filter(function (r) { return !r.data.status; }).length;

        Array.prototype.slice.call(document.querySelectorAll('.app-card[data-type="todo"] .app-icon'))
            .forEach(function (ico) {
                var b = ico.querySelector('.td-mini-badge');

                if (!b) {
                    b = document.createElement('span');
                    b.className = 'td-mini-badge';
                    ico.appendChild(b);
                }

                b.textContent = n > 99 ? '99+' : String(n);
                b.hidden = n <= 0;
            });
    }

    /* ---------- 内联添加条 ---------- */

    var comp = {due: '', repeat: ''};

    function fmtDue(due) {
        if (!due) { return ''; }
        if (isToday(due)) { return '今天'; }
        if (shiftStr(todayStr(), 1) === due) { return '明天'; }

        var d = parseStr(due);
        return d ? (d.getMonth() + 1) + '月' + d.getDate() + '日' : '';
    }

    function hidePops(except) {
        popEls.forEach(function (p) {
            if (p !== except) {
                p.hidden = true;
                p.classList.remove('is-cal');
            }
        });

        hideCal();
    }
    function openPop() {
        var open = '';
        popEls.forEach(function (p) { if (!p.hidden) { open = p.getAttribute('data-td-pop'); } });
        return open;
    }

    function paintChips() {
        var html = '';
        var X = '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor"'
            + ' stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

        if (comp.due) {
            html += '<span class="td-chip">' + esc(fmtDue(comp.due))
                + '<button class="td-chip-x" type="button" data-td-chip="due" aria-label="清除截止">'
                + X + '</button></span>';
        }

        if (comp.repeat) {
            html += '<span class="td-chip">' + esc(repeatLabel(comp.repeat))
                + '<button class="td-chip-x" type="button" data-td-chip="repeat" aria-label="清除重复">'
                + X + '</button></span>';
        }

        chipsEl.innerHTML = html;

        Array.prototype.slice.call(sheet.querySelectorAll('[data-td-pop-btn]')).forEach(function (b) {
            var on = ('due' === b.getAttribute('data-td-pop-btn') && !!comp.due)
                || ('repeat' === b.getAttribute('data-td-pop-btn') && !!comp.repeat);
            b.classList.toggle('is-on', on);
        });
    }

    function paintCompose() {
        /* 「已完成」里加一条新提醒是加不进去的（它默认未完成），干脆把添加条收起来 */
        composeEl.hidden = 'completed' === state.view;

        if (composeEl.hidden) {
            hidePops();
        }

        addBtnEl.disabled = '' === inputEl.value.trim();
        paintChips();
    }

    function paintDueBody() {
        var t = todayDate();
        var tomorrow = new Date(t.getTime()); tomorrow.setDate(tomorrow.getDate() + 1);
        var nextMon = parseStr(nextMondayStr());

        var items = [
            {k: 'today',    label: '今天',     wd: weekdayOf(t)},
            {k: 'tomorrow', label: '明天',     wd: weekdayOf(tomorrow)},
            {k: 'nextweek', label: '下周',     wd: weekdayOf(nextMon)},
            {k: 'pick',     label: '选择日期', wd: ''}
        ];

        var html = '';

        items.forEach(function (it) {
            if ('pick' === it.k) {
                html += '<div class="td-pop-sep"></div>';
            }

            html += '<button class="td-pop-item" type="button" data-td-due="' + it.k + '">'
                + '<svg class="td-pop-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
                + ' stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ICONS.cal + '</svg>'
                + '<span>' + it.label + '</span>'
                + (it.wd ? '<span class="td-pop-wd">' + it.wd + '</span>' : '')
                + '</button>';
        });

        dueBodyEl.innerHTML = html;
    }

    /* ---------- 日历面板 ----------
       结构和样式都挪到公用的 assets/calendar.js + calendar.css 了（纪念日也用同一套），
       这里只保留两个宿主自己的壳：pop 展开成日历时的宽度、编辑弹层那层遮罩。 */

    var duePopEl = sheet.querySelector('[data-td-pop="due"]');
    var calDue   = null;
    var calEdit  = null;
    var cals     = [];

    function calOpen() {
        return cals.some(function (c) { return c && c.isOpen(); });
    }

    function hideCal() {
        cals.forEach(function (c) { if (c) { c.hide(); } });

        if (calMaskEl) { calMaskEl.hidden = true; }
    }

    function initCals() {
        calDue = el9Calendar.create(sheet.querySelector('[data-td-cal="due"]'), {
            onopen: function () { duePopEl.classList.add('is-cal'); },
            onclose: function () { duePopEl.classList.remove('is-cal'); },
            onpick: function (v) {
                comp.due = v;
                hidePops();
                paintChips();
                inputEl.focus();
            }
        });

        calEdit = el9Calendar.create(sheet.querySelector('[data-td-cal="edit"]'), {
            onopen: function () { if (calMaskEl) { calMaskEl.hidden = false; } },
            onclose: function () { if (calMaskEl) { calMaskEl.hidden = true; } },
            onpick: function (v) {
                editDue = v;
                calEdit.hide();
                paintEditDue();
            }
        });

        cals = [calDue, calEdit];
    }

    function paintRepeatBody() {
        var html = '';

        REPEATS.forEach(function (r) {
            html += '<button class="td-pop-item' + (comp.repeat === r.key ? ' is-on' : '')
                + '" type="button" data-td-repeat="' + r.key + '">'
                + '<svg class="td-pop-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor"'
                + ' stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ICONS.repeat + '</svg>'
                + '<span>' + r.label + '</span></button>';
        });

        repBodyEl.innerHTML = html;
    }

    function addTodo() {
        var text = inputEl.value.trim();

        if (!text) {
            inputEl.focus();
            return;
        }

        var due = comp.due;

        /* 在「我的一天」里加、又没选日期：落到今天，否则一眼就看不见自己刚加的东西 */
        if (!due && 'myday' === state.view) {
            due = todayStr();
        }

        putTodo({
            text: text,
            folder: '',
            due: due,
            repeat: comp.repeat,
            /* ④ 重要性由分类决定：在「重要」里加的才算重要，别处加的一律普通 */
            important: 'important' === state.view ? 1 : 0,
            status: 0
        });

        inputEl.value = '';
        comp.due = '';
        comp.repeat = '';
        hidePops();

        paintAll();
        paintBadges();
        inputEl.focus();
    }

    /* ---------- 编辑弹层（点任务行打开） ---------- */

    (function initRepeatSelect() {
        var sel = sheet.querySelector('[data-td-edit-repeat]');
        var html = '<option value="">不重复</option>';

        REPEATS.forEach(function (r) {
            html += '<option value="' + r.key + '">' + r.label + '</option>';
        });

        sel.innerHTML = html;
    })();

    function paintEditDue() {
        var inp = sheet.querySelector('[data-td-edit-due-input]');

        if (!inp) { return; }

        /* 正在打字时不回写，不然打到一半会被规范化掉 */
        if (document.activeElement !== inp) {
            inp.value = editDue || '';
        }

        if (inp.parentNode) {
            inp.parentNode.classList.toggle('is-empty', !parseStr(editDue));
        }
    }

    (function bindEditDue() {
        var inp = sheet.querySelector('[data-td-edit-due-input]');

        if (!inp) { return; }

        inp.addEventListener('input', function () {
            var v = looseDate(inp.value);

            if (v) { editDue = v; }
        });

        inp.addEventListener('blur', function () {
            var v = looseDate(inp.value);

            if (v) { editDue = v; }

            inp.value = editDue || '';
            paintEditDue();
        });

        inp.addEventListener('keydown', function (event) {
            if ('Enter' === event.key) {
                event.preventDefault();
                inp.blur();
            }
        });
    })();

    function openForm(id) {
        var row = find(state.todos, id);
        if (!row || row.deleted) { return; }

        editRid = id;
        editDue = row.data.due || '';

        sheet.querySelector('[data-td-text]').value = row.data.text;
        sheet.querySelector('[data-td-edit-repeat]').value = row.data.repeat;
        paintEditDue();

        dialogEl.hidden = false;
        sheet.querySelector('[data-td-text]').focus();
    }

    function closeForm() {
        hideCal();
        dialogEl.hidden = true;
        editRid = '';
        editDue = '';
    }

    function submitForm() {
        if (!editRid) { return; }

        var row = find(state.todos, editRid);
        if (!row) { closeForm(); return; }

        var textEl = sheet.querySelector('[data-td-text]');
        var text = textEl.value.trim();

        if (!text) {
            textEl.focus();
            return;
        }

        patchTodo(editRid, {
            text: text,
            due: editDue,
            repeat: sheet.querySelector('[data-td-edit-repeat]').value,
            status: row.data.status,
            at: row.data.at
        });

        closeForm();
    }

    /* ---------- 开合 ---------- */

    function openSheet() {
        sheet.hidden = false;
        document.body.classList.add('is-sheet-open');
        paintAll();
        paintBadges();
        flush();
        sync();
    }

    function closeSheet() {
        if (sheet.hidden) { return; }
        closeForm();
        hidePops();
        sheet.hidden = true;
        document.body.classList.remove('is-sheet-open');
        panel.classList.remove('is-compact');
    }

    window.el9TodoOpen = openSheet;

    /* ---------- 事件 ---------- */

    sheet.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.closest) { return; }

        /* 点在下拉和它的触发按钮以外，先把下拉收起来（先记状态，下面还要用它做开合） */
        var wasOpen = openPop();

        if (!t.closest('.td-pop') && !t.closest('[data-td-pop-btn]')) {
            hidePops();
        }

        if (t.closest('[data-todo-close]') && !t.closest('.td-dialog')) {
            closeSheet();
            return;
        }

        if (t.closest('[data-td-menu]')) {
            panel.classList.toggle('is-compact');
            return;
        }

        var popBtn = t.closest('[data-td-pop-btn]');
        if (popBtn) {
            var name = popBtn.getAttribute('data-td-pop-btn');
            var el = sheet.querySelector('[data-td-pop="' + name + '"]');

            if (el) {
                if (wasOpen === name) {
                    el.hidden = true;
                } else {
                    hidePops(el);
                    el.hidden = false;

                    if ('due' === name) { paintDueBody(); }
                    if ('repeat' === name) { paintRepeatBody(); }
                }
            }
            return;
        }

        /* 日历自己的点击（翻月 / 选日 / 清除 / 今天）由 assets/calendar.js 在容器上处理，
           这里只接那层遮罩 —— 它在日历外面，calendar.js 够不着 */
        if (t.closest('[data-td-cal-mask]')) { hideCal(); return; }

        var duePick = t.closest('[data-td-due]');
        if (duePick) {
            var kind = duePick.getAttribute('data-td-due');

            if ('pick' === kind) {
                calDue.open(comp.due);
                return;
            }

            if ('today' === kind) {
                comp.due = todayStr();
            } else if ('tomorrow' === kind) {
                comp.due = shiftStr(todayStr(), 1);
            } else if ('nextweek' === kind) {
                comp.due = nextMondayStr();
            }

            hidePops();
            paintChips();
            inputEl.focus();
            return;
        }

        var repPick = t.closest('[data-td-repeat]');
        if (repPick) {
            var rk = repPick.getAttribute('data-td-repeat');
            comp.repeat = isRepeat(rk) ? rk : '';
            hidePops();
            paintChips();
            inputEl.focus();
            return;
        }

        var chipX = t.closest('[data-td-chip]');
        if (chipX) {
            if ('due' === chipX.getAttribute('data-td-chip')) {
                comp.due = '';
            } else {
                comp.repeat = '';
            }

            paintChips();
            inputEl.focus();
            return;
        }

        var viewBtn = t.closest('[data-td-view]');
        if (viewBtn) {
            state.view = viewBtn.getAttribute('data-td-view');
            save();
            panel.classList.remove('is-compact');
            paintAll();
            return;
        }

        if (t.closest('[data-td-edit-due]')) { calEdit.open(editDue); return; }

        if (t.closest('[data-td-add]'))     { addTodo();    return; }
        if (t.closest('[data-td-cancel]'))  { closeForm();  return; }
        if (t.closest('[data-td-confirm]')) { submitForm(); return; }

        var chk = t.closest('[data-td-check]');
        if (chk) {
            var c = find(state.todos, chk.getAttribute('data-td-check'));

            if (c) {
                if (!c.data.status && c.data.repeat) {
                    /* 重复事项勾完不推到下个周期，就再也见不到它了：顺延日子、保持未完成 */
                    patchTodo(c.rid, {status: 0, due: nextDue(c.data.due, c.data.repeat)});
                } else {
                    patchTodo(c.rid, {status: c.data.status ? 0 : 1});
                }
            }
            return;
        }

        var del = t.closest('[data-td-del]');
        if (del) {
            dropTodo(del.getAttribute('data-td-del'));
            return;
        }

        /* 点整行 = 编辑 */
        var row = t.closest('[data-td-row]');
        if (row && !t.closest('[data-td-dialog]')) {
            openForm(row.getAttribute('data-td-row'));
            return;
        }

        /* 点遮罩关表单；日历开着就先关日历 */
        if (t === dialogEl) {
            if (calOpen()) { hideCal(); return; }
            closeForm();
        }
    });

    inputEl.addEventListener('input', paintCompose);

    inputEl.addEventListener('keydown', function (e) {
        if ('Enter' === e.key) {
            e.preventDefault();
            addTodo();
        }
    });

    sheet.querySelector('[data-td-search]').addEventListener('input', function (e) {
        state.q = e.target.value;
        paintList();
    });

    sheet.querySelector('[data-td-text]').addEventListener('keydown', function (e) {
        if ('Enter' === e.key && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            submitForm();
        }
    });

    document.addEventListener('keydown', function (e) {
        if (sheet.hidden || 'Escape' !== e.key) { return; }

        /* 日历开着就先退回上一层（添加条回快捷项、编辑弹层回表单），再按才关 */
        if (calOpen()) {
            e.preventDefault();
            e.stopPropagation();
            hideCal();
            return;
        }

        if (dialogEl && !dialogEl.hidden) {
            e.preventDefault();
            e.stopPropagation();
            closeForm();
            return;
        }

        if (openPop()) {
            e.preventDefault();
            e.stopPropagation();
            hidePops();
            return;
        }

        if (panel.classList.contains('is-compact')) {
            e.preventDefault();
            e.stopPropagation();
            panel.classList.remove('is-compact');
            return;
        }

        e.preventDefault();
        e.stopPropagation();
        closeSheet();
    }, true);

    /* 新增卡片是局部插入的，补一次角标 */
    document.addEventListener('el9:cards-added', paintBadges);

    /* 首屏只画角标 + 补报离线队列；拉服务端数据放到打开窗口时，别每次 /nav 都打接口 */
    initCals();
    paintBadges();
    flush();
})();
