/*
 * EL9 公用日历面板（1.7.5 起）
 *
 * 干什么：给「提醒事项」的截止日期、「纪念日」的起始时间共用一套日历视图。
 * 画法照微软 Fluent CalendarView：标题 + 上下翻月、周一开头固定 6 行、底部 清除 / 今天。
 * 样子（方块、配色）全在 assets/calendar.css，这里只管结构和交互。
 *
 * 用法：
 *   var cal = el9Calendar.create(hostEl, {
 *       onpick:  function (value) {},   // value 是 YYYY-MM-DD，清空时是 ''
 *       onopen:  function () {},        // 可选：宿主自己挂遮罩、改宽度
 *       onclose: function () {}
 *   });
 *   cal.open('2026-11-10');   // 不开也行，传 '' 就从当前月开始
 *   cal.hide();
 *
 * 注意：别在宿主里另外绑日历的 click —— create() 已经在 host 上做了事件委托，
 * 两边都绑会点一次触发两回。
 */
(function () {
    'use strict';

    var WD = ['一', '二', '三', '四', '五', '六', '日'];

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

    function todayStr() {
        return toStr(new Date());
    }

    function html(y, m, sel) {
        var today = todayStr();

        /* 周一当第一列：getDay() 里周日是 0，先加 6 再取模挪到最右 */
        var lead = (new Date(y, m, 1).getDay() + 6) % 7;
        var start = new Date(y, m, 1 - lead);

        var up = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"'
            + ' stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>';
        var down = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"'
            + ' stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

        var out = '<div class="el9-cal-head">'
            + '<span class="el9-cal-title">' + y + '年' + (m + 1) + '月</span>'
            + '<button class="el9-cal-btn" type="button" data-cal-nav="-1" aria-label="上个月">' + up + '</button>'
            + '<button class="el9-cal-btn" type="button" data-cal-nav="1" aria-label="下个月">' + down + '</button>'
            + '</div><div class="el9-cal-week">';

        WD.forEach(function (w) { out += '<span>' + w + '</span>'; });
        out += '</div><div class="el9-cal-grid">';

        /* 固定 6 行，翻月时面板高度不跳 */
        for (var i = 0; i < 42; i++) {
            var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            var s = toStr(d);
            var cls = 'el9-cal-day';

            if (d.getMonth() !== m) { cls += ' is-out'; }
            if (s === today)        { cls += ' is-today'; }
            if (s === sel)          { cls += ' is-sel'; }

            /*
             * 法定假期 / 调休：数据来自 window.el9Holidays（PHP 注入，格式 'r春节'）。
             * 只在框里加个角标，不动格子的尺寸和选中态 —— 这个面板在提醒事项、
             * 纪念日里都在用，改版式会牵连一片。
             */
            var hol = (window.el9Holidays || {})[s] || '';
            var rest = 'r' === hol.charAt(0);
            var mark = '';

            if (hol) {
                cls += rest ? ' is-off' : ' is-work';
                mark = '<i class="el9-cal-off' + (rest ? '' : ' is-work') + '">'
                    + (rest ? '休' : '班') + '</i>';
            }

            out += '<button class="' + cls + '" type="button" data-cal-day="' + s + '"'
                + ' aria-label="' + (d.getMonth() + 1) + '月' + d.getDate() + '日'
                + (hol ? '，' + hol.slice(1) + (rest ? '放假' : '调休上班') : '') + '">'
                + d.getDate() + mark + '</button>';
        }

        out += '</div><div class="el9-cal-foot">'
            + '<button class="el9-cal-link" type="button" data-cal-clear' + (sel ? '' : ' disabled') + '>清除</button>'
            + '<button class="el9-cal-link" type="button" data-cal-today>今天</button>'
            + '</div>';

        return out;
    }

    function create(host, opts) {
        if (!host) { return null; }

        opts = opts || {};

        var state = { y: 0, m: 0, sel: '', open: false };

        function paint() {
            host.innerHTML = html(state.y, state.m, state.sel);
        }

        function show(value) {
            var d = parseStr(value) || new Date();

            state.y  = d.getFullYear();
            state.m  = d.getMonth();
            state.sel = value || '';
            state.open = true;

            host.hidden = false;
            paint();

            if (opts.onopen) { opts.onopen(); }
        }

        function hide() {
            if (!state.open) { return; }

            state.open = false;
            host.hidden = true;

            if (opts.onclose) { opts.onclose(); }
        }

        function pick(value) {
            state.sel = value;
            if (opts.onpick) { opts.onpick(value); }
        }

        host.addEventListener('click', function (e) {
            var t = e.target;
            if (!t || !t.closest) { return; }

            var nav = t.closest('[data-cal-nav]');

            if (nav) {
                var n = parseInt(nav.getAttribute('data-cal-nav'), 10) || 0;
                var m = state.m + n;

                state.y += Math.floor(m / 12);
                state.m = ((m % 12) + 12) % 12;
                paint();
                return;
            }

            if (t.closest('[data-cal-today]')) { pick(todayStr()); return; }
            if (t.closest('[data-cal-clear]')) { pick('');        return; }

            var day = t.closest('[data-cal-day]');

            if (day) {
                var v = day.getAttribute('data-cal-day');
                if (parseStr(v)) { pick(v); }
            }
        });

        return {
            open: show,
            hide: hide,
            isOpen: function () { return state.open; },
            repaint: function () { if (state.open) { paint(); } },
            el: host
        };
    }

    window.el9Calendar = {
        create: create,
        html: html,
        today: todayStr,
        toStr: toStr,
        parse: parseStr
    };
})();
