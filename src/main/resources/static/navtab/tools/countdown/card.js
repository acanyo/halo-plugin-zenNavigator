/*
 * 倒数时间
 *
 * 两件事：
 *   1. 每秒刷新网格里所有倒数卡片（天数、时分秒、2x2 的进度条）
 *   2. 点卡片打开配置面板（组件名称 / 事件名称 / 日期 / 重复 / 两套颜色 / 字体）
 *
 * 目标时间的算法跟 tools/countdown/card.php 里那份保持一致 —— 重复模式下目标
 * 会一直往前推（每天/每周/每月/每年），推到这个时刻之后最近的那一个。
 * 改口径两边一起改，不然刷新前和刷新后会差一天。
 */
(function () {
    'use strict';

    var body = document.body;
    var apiUrl = body.getAttribute('data-sort-url') || '';
    var token = body.getAttribute('data-sort-token') || '';
    var canEdit = '0' !== body.getAttribute('data-can-edit');

    function toast(msg, kind) {
        if (window.el9Toast) {
            window.el9Toast(msg, kind);
        }
    }

    function pad(n) {
        return n < 10 ? '0' + n : String(n);
    }

    /* ---------- 目标时间 ---------- */

    function targetOf(date, repeat, nowTs) {
        var hit = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');

        if (!hit) {
            return 0;
        }

        var y = +hit[1];
        var m = +hit[2] - 1;
        var d = +hit[3];
        var base = new Date(y, m, d).getTime();

        if (isNaN(base)) {
            return 0;
        }

        var now = new Date(nowTs);
        var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        var t;

        switch (repeat) {
            case 'day':
                return today > nowTs ? today : today + 86400000;

            case 'week':
                var push = (7 + new Date(base).getDay() - new Date(today).getDay()) % 7;
                t = today + push * 86400000;

                return t > nowTs ? t : t + 7 * 86400000;

            case 'month':
                t = new Date(now.getFullYear(), now.getMonth(), d).getTime();

                return t > nowTs ? t : new Date(now.getFullYear(), now.getMonth() + 1, d).getTime();

            case 'year':
                t = new Date(now.getFullYear(), m, d).getTime();

                return t > nowTs ? t : new Date(now.getFullYear() + 1, m, d).getTime();
        }

        return base;
    }

    /* ---------- 卡片刷新 ---------- */

    /*
     * 只写真正变了的节点。每秒整片重写一次 innerHTML 也不是不行，
     * 但页面上同时有好几张倒数卡时，那种写法会一直打断 hover / 选中。
     */
    function setText(el, text) {
        if (el && el.textContent !== text) {
            el.textContent = text;
        }
    }

    function paintCell(cell, now) {
        var date = cell.getAttribute('data-date') || '';
        var repeat = cell.getAttribute('data-repeat') || 'none';
        var created = parseInt(cell.getAttribute('data-created'), 10) || 0;

        /*
         * 服务端存的是**秒**，这里算的是毫秒。不换算的话 span 会大三个数量级，
         * 进度条一上来就是满格（踩过）。顺手认一下毫秒格式的老数据。
         */
        if (created > 0 && created < 1e11) {
            created *= 1000;
        }

        var target = targetOf(date, repeat, now);

        /* 没填日期（刚加进来还没配置）：留着 -- ，别显示 0 天骗人 */
        if (!target) {
            setText(cell.querySelector('[data-cd-days]'), '--');
            setText(cell.querySelector('[data-cd-time]'),
                cell.classList.contains('is-2x2') ? '未设置日期' : '--:--:--');
            return;
        }

        var left = Math.max(0, target - now);
        var days = Math.floor(left / 86400000);
        var hours = Math.floor((left % 86400000) / 3600000);
        var mins = Math.floor((left % 3600000) / 60000);
        var secs = Math.floor((left % 60000) / 1000);

        var dayEl = cell.querySelector('[data-cd-days]');
        setText(dayEl, String(days));

        /* 位数变了要跟着换字号档（99→100 那种），不然会顶出方块 */
        if (dayEl) {
            var len = String(days).length;

            if (dayEl.getAttribute('data-len') !== String(len)) {
                dayEl.setAttribute('data-len', String(len));
            }
        }

        /* 单位（时/分/秒）要单独上色，跟参考图一样压暗一档，所以这里拼 HTML 不拼纯文本 */
        var time = cell.classList.contains('is-2x2')
            ? pad(hours) + '<i class="cd-u">时</i>' + pad(mins) + '<i class="cd-u">分</i>'
                + pad(secs) + '<i class="cd-u">秒</i>'
            : pad(hours) + ':' + pad(mins) + ':' + pad(secs);

        var timeEl = cell.querySelector('[data-cd-time]');

        if (timeEl) {
            if (cell.classList.contains('is-2x2')) {
                timeEl.innerHTML = time;
            } else {
                timeEl.textContent = time;
            }
        }

        var bar = cell.querySelector('[data-cd-bar]');

        if (bar) {
            var span = target - created;
            var pct;

            if (span <= 0) {
                pct = target <= now ? 100 : 0;
            } else {
                pct = (now - created) / span * 100;
            }

            pct = Math.max(0, Math.min(100, pct));
            bar.style.width = pct.toFixed(1) + '%';
        }
    }

    var timer = null;

    function tick() {
        var now = Date.now();
        var cells = document.querySelectorAll('.app-card[data-type="countdown"]');

        for (var i = 0; i < cells.length; i++) {
            paintCell(cells[i], now);
        }
    }

    function startTicker() {
        tick();

        if (timer) {
            return;
        }

        timer = setInterval(tick, 1000);
    }

    function stopTicker() {
        if (timer) {
            clearInterval(timer);
            timer = null;
        }
    }

    /* 切到后台就别烧 CPU 了，页面一回来先补一次（不然会停在离开那一刻） */
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            stopTicker();
        } else {
            startTicker();
        }
    });

    startTicker();

    document.addEventListener('el9:cards-added', tick);

    /* ---------- 配置面板 ---------- */

    var modal = document.getElementById('cd-modal');

    if (!modal) {
        return;
    }

    var nameEl = document.getElementById('cd-name');
    var eventEl = document.getElementById('cd-event');
    var dateEl = document.getElementById('cd-date');
    var repeatEl = document.getElementById('cd-repeat');
    var colorEl = document.getElementById('cd-color');
    var glowEl = document.getElementById('cd-glow');
    var fontEl = document.getElementById('cd-font');
    var previewEl = document.getElementById('cd-preview');
    var calMask = modal.querySelector('[data-cd-cal-mask]');
    var calBox = modal.querySelector('[data-cd-cal]');

    var TEXT_COLORS = ['#3b82f6', '#22c55e', '#a855f7', '#f59e0b', '#ef4444', '#ffffff'];
    var GLOW_COLORS = ['#1d4ed8', '#16a34a', '#7c3aed', '#b45309', '#b91c1c', '#64748b'];

    var cell = null;
    var cal = null;
    var state = {
        name: '',
        event: '',
        date: '',
        repeat: 'none',
        color: '#3b82f6',
        glow: '#1d4ed8',
        font: 'default',
        created: 0
    };

    /* 宽松解析手输日期，跟纪念日那份一致：2026-11-14 / 2026/11/14 / 2026年11月14日 / 20261114 / 11-14 */
    function cdParseDate(raw) {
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
        var d2 = parseInt(m[3], 10);

        if (!(mo >= 1 && mo <= 12 && d2 >= 1 && d2 <= 31)) { return ''; }

        var dt = new Date(y, mo - 1, d2);

        if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d2) {
            return '';
        }

        return y + '-' + (mo < 10 ? '0' + mo : mo) + '-' + (d2 < 10 ? '0' + d2 : d2);
    }

    function paintDate() {
        var d = window.el9Calendar && state.date ? el9Calendar.parse(state.date) : null;

        if (!dateEl) { return; }

        /* 正在输入时不回写，免得打到一半被规范化掉 */
        if (document.activeElement !== dateEl) {
            dateEl.value = state.date || '';
        }

        if (dateEl.parentNode) {
            dateEl.parentNode.classList.toggle('is-empty', !d);
        }
    }

    if (dateEl) {
        dateEl.addEventListener('input', function () {
            var v = cdParseDate(dateEl.value);

            if (v) {
                state.date = v;
                paintPreview();
            }
        });

        dateEl.addEventListener('blur', function () {
            var v = cdParseDate(dateEl.value);

            if (v) {
                state.date = v;
            }

            dateEl.value = state.date || '';
            paintDate();
            paintPreview();
        });

        dateEl.addEventListener('keydown', function (event) {
            if ('Enter' === event.key) {
                event.preventDefault();
                dateEl.blur();
            }
        });
    }

    function paintDots(host, list, current, key) {
        if (!host) {
            return;
        }

        host.innerHTML = '';

        list.forEach(function (color) {
            var dot = document.createElement('button');
            dot.type = 'button';
            dot.className = 'cm-dot' + (color === current ? ' is-active' : '');
            dot.style.background = color;
            dot.title = color;
            dot.setAttribute('data-cd-color', color);
            dot.setAttribute('data-cd-key', key);
            host.appendChild(dot);
        });

        /* 最后一个彩虹圈是自定义取色，跟截图一致 */
        var wrap = document.createElement('span');
        wrap.className = 'cd-custom';

        var input = document.createElement('input');
        input.type = 'color';
        input.value = /^#[0-9a-f]{6}$/i.test(current) ? current : list[0];
        input.setAttribute('data-cd-custom', key);
        input.title = '自定义颜色';

        wrap.appendChild(input);
        host.appendChild(wrap);
    }

    /*
     * 预览：跟卡片同一套结构，只是尺寸固定成 2x2 那一版。
     * 数字按当前填的日期实算，改日期 / 重复模式会当场变。
     */
    function paintPreview() {
        if (!previewEl) {
            return;
        }

        var now = Date.now();
        var target = targetOf(state.date, state.repeat, now);
        var left = target ? Math.max(0, target - now) : 0;
        var days = Math.floor(left / 86400000);
        var hours = Math.floor((left % 86400000) / 3600000);
        var mins = Math.floor((left % 3600000) / 60000);
        var secs = Math.floor((left % 60000) / 1000);

        previewEl.style.setProperty('--cd-ink', state.color);
        previewEl.style.setProperty('--cd-glow', state.glow);
        previewEl.setAttribute('data-cd-font', state.font);

        var kicker = state.repeat !== 'none' || (state.date && target < now)
            ? (target >= now ? '距离' : '已过去')
            : '距离';

        previewEl.innerHTML = '<span class="cd-glow" aria-hidden="true"></span>'
            + '<span class="cd-kicker">' + kicker + '</span>'
            + '<span class="cd-event">' + escapeHtml(state.event || state.name || '事件名称') + '</span>'
            + '<strong class="cd-days"><b>' + (target ? days : '--') + '</b>天</strong>'
            + '<span class="cd-time">' + (target
                ? pad(hours) + '<i class="cd-u">时</i>' + pad(mins) + '<i class="cd-u">分</i>'
                    + pad(secs) + '<i class="cd-u">秒</i>'
                : '未设置日期') + '</span>'
            + '<span class="cd-bar" aria-hidden="true"><i style="width: '
            + (target ? Math.max(0, Math.min(100, state.created
                ? (target - state.created > 0 ? (now - state.created) / (target - state.created) * 100 : 100)
                : 0)).toFixed(1) : 0) + '%;"></i></span>';
    }

    function escapeHtml(s) {
        return String(s === undefined || s === null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function syncFromInputs() {
        state.name = nameEl ? nameEl.value.trim() : state.name;
        state.event = eventEl ? eventEl.value.trim() : state.event;
        state.repeat = repeatEl ? repeatEl.value : state.repeat;
        state.font = fontEl ? fontEl.value : state.font;
        paintDate();
        paintPreview();
    }

    function open(card) {
        cell = card;

        var data = {};

        try {
            data = JSON.parse(card.getAttribute('data-json') || '{}') || {};
        } catch (e) {
            data = {};
        }

        /* 同 paintCell：服务端给的是秒，这里统一换成毫秒 */
        var createdMs = parseInt(card.getAttribute('data-created'), 10) || 0;

        if (createdMs > 0 && createdMs < 1e11) {
            createdMs *= 1000;
        }

        state = {
            name: data.title || card.getAttribute('data-title') || '倒数时间',
            event: data.event || data.title || '',
            date: data.date || '',
            repeat: data.repeat || 'none',
            color: data.color || '#3b82f6',
            glow: data.glow || '#1d4ed8',
            font: data.font || 'default',
            created: createdMs || Date.now()
        };

        if (nameEl) {
            nameEl.value = state.name;
        }

        if (eventEl) {
            eventEl.value = state.event;
        }

        if (repeatEl) {
            repeatEl.value = state.repeat;
        }

        if (fontEl) {
            fontEl.value = state.font;
        }

        paintDots(colorEl, TEXT_COLORS, state.color, 'color');
        paintDots(glowEl, GLOW_COLORS, state.glow, 'glow');
        paintDate();
        paintPreview();

        modal.hidden = false;

        if (nameEl) {
            nameEl.focus();
            nameEl.select();
        }
    }

    function close() {
        if (cal) {
            cal.hide();
        }

        if (calMask) {
            calMask.hidden = true;
        }

        modal.hidden = true;
        cell = null;
    }

    function save(clone) {
        if (!state.date) {
            toast('先选个日期');
            return;
        }

        var payload = {
            title: state.name || '倒数时间',
            event: state.event || state.name || '倒数时间',
            date: state.date,
            repeat: state.repeat,
            color: state.color,
            glow: state.glow,
            font: state.font,
            size: cell ? (cell.getAttribute('data-size') || '1x1') : '1x1'
        };

        if (clone || !cell) {
            /* 服务端按**秒**存，跟 card.php 的 time() 对齐 */
            payload.created = Math.floor(Date.now() / 1000);
        }

        var fd = new FormData();
        fd.append('action', 'card-save');
        fd.append('token', token);
        fd.append('id', clone ? '0' : String(cell ? (canEdit ? (cell.getAttribute('data-card') || '0') : '0') : '0'));
        fd.append('type', 'countdown');
        fd.append('payload', JSON.stringify(payload));

        fetch(apiUrl, {
            method: 'POST',
            body: fd,
            credentials: 'same-origin'
        }).then(function (res) {
            return res.json();
        }).then(function (res) {
            if (!res || res.code !== 1) {
                toast((res && res.msg) || '保存失败');
                return;
            }

            if (typeof window.el9MountCard === 'function') {
                window.el9MountCard(res.html, clone ? null : cell);
            }

            close();
            toast(clone ? '已新建一个倒数组件' : '已保存');
        }, function () {
            toast('保存失败');
        });
    }

    if (window.el9Calendar && calBox) {
        cal = el9Calendar.create(calBox, {
            onopen: function () { if (calMask) { calMask.hidden = false; } },
            onclose: function () { if (calMask) { calMask.hidden = true; } },
            onpick: function (v) {
                state.date = v;
                cal.hide();
                paintDate();
                paintPreview();
            }
        });
    }

    modal.addEventListener('click', function (event) {
        if (event.target.closest('[data-cd-close]')) {
            close();
            return;
        }

        if (event.target.closest('[data-cd-date]')) {
            if (cal) {
                cal.open(state.date);
            }
            return;
        }

        if (event.target.closest('[data-cd-cal-mask]')) {
            if (cal) {
                cal.hide();
            }
            return;
        }

        var dot = event.target.closest('[data-cd-color]');

        if (dot) {
            var key = dot.getAttribute('data-cd-key');
            var val = dot.getAttribute('data-cd-color');

            state['color' === key ? 'color' : 'glow'] = val;
            paintDots('color' === key ? colorEl : glowEl,
                'color' === key ? TEXT_COLORS : GLOW_COLORS, val, key);
            paintPreview();
            return;
        }

        if (event.target.closest('[data-cd-save]')) {
            save(false);
            return;
        }

        if (event.target.closest('[data-cd-clone]')) {
            save(true);
        }
    });

    modal.addEventListener('input', function (event) {
        var custom = event.target.closest('[data-cd-custom]');

        if (custom) {
            var key = custom.getAttribute('data-cd-custom');

            state['color' === key ? 'color' : 'glow'] = custom.value;
            paintPreview();
            return;
        }

        if (event.target === nameEl || event.target === eventEl
            || event.target === repeatEl || event.target === fontEl) {
            syncFromInputs();
        }
    });

    modal.addEventListener('change', function (event) {
        if (event.target === repeatEl || event.target === fontEl) {
            syncFromInputs();
        }
    });

    window.el9CountdownOpen = open;
})();
