(function () {
    'use strict';

    var CITIES = [
        { name: '北京 / 上海', tz: 'Asia/Shanghai' },
        { name: '东京', tz: 'Asia/Tokyo' },
        { name: '新加坡', tz: 'Asia/Singapore' },
        { name: '悉尼', tz: 'Australia/Sydney' },
        { name: '伦敦', tz: 'Europe/London' },
        { name: '巴黎', tz: 'Europe/Paris' },
        { name: '纽约', tz: 'America/New_York' },
        { name: '旧金山', tz: 'America/Los_Angeles' }
    ];

    var sheet = null;
    var tab = 'clock';
    var clockTimer = null;

    var swRunning = false;
    var swStart = 0;
    var swElapsed = 0;
    var swRaf = 0;
    var laps = [];

    function fmtSw(ms) {
        var totalCs = Math.floor(ms / 10);
        var cs = totalCs % 100;
        var totalS = Math.floor(totalCs / 100);
        var s = totalS % 60;
        var m = Math.floor(totalS / 60);
        var p = function (n) { return n < 10 ? '0' + n : '' + n; };
        return p(m) + ':' + p(s) + '.' + p(cs);
    }

    function paintClocks() {
        if (!sheet || sheet.hidden) { return; }
        var grid = sheet.querySelector('[data-wc-grid]');
        if (!grid) { return; }
        var now = new Date();
        grid.innerHTML = '';

        CITIES.forEach(function (c) {
            var timeStr = '--:--:--';
            var dateStr = '';
            var hour = 12;
            try {
                timeStr = new Intl.DateTimeFormat('zh-CN', {
                    timeZone: c.tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
                }).format(now);
                dateStr = new Intl.DateTimeFormat('zh-CN', {
                    timeZone: c.tz, month: 'numeric', day: 'numeric', weekday: 'short'
                }).format(now);
                hour = parseInt(new Intl.DateTimeFormat('en-US', {
                    timeZone: c.tz, hour: '2-digit', hour12: false
                }).format(now), 10);
            } catch (e) {}

            var isNight = hour < 6 || hour >= 19;
            var card = document.createElement('div');
            card.className = 'wc-city' + (isNight ? ' is-night' : '');
            card.innerHTML = '<div class="wc-city-info"><span class="wc-city-name">'
                + (isNight ? '🌙 ' : '☀️ ') + c.name + '</span><span class="wc-city-sub">'
                + dateStr + ' · ' + c.tz.split('/')[1].replace('_', ' ') + '</span></div>'
                + '<span class="wc-city-time">' + timeStr + '</span>';
            grid.appendChild(card);
        });
    }

    function paintSw() {
        if (!sheet) { return; }
        var el = sheet.querySelector('[data-wc-sw-time]');
        var cur = swRunning ? (swElapsed + (performance.now() - swStart)) : swElapsed;
        if (el) { el.textContent = fmtSw(cur); }
        if (swRunning) { swRaf = requestAnimationFrame(paintSw); }
    }

    function paintLaps() {
        if (!sheet) { return; }
        var box = sheet.querySelector('[data-wc-laps]');
        if (!box) { return; }
        box.innerHTML = '';
        laps.forEach(function (lp, idx) {
            var row = document.createElement('div');
            row.className = 'wc-lap';
            row.innerHTML = '<span>计次 #' + (laps.length - idx) + '</span><span>+' + fmtSw(lp.delta) + '</span><b>' + fmtSw(lp.total) + '</b>';
            box.appendChild(row);
        });
    }

    function updateSwButtons() {
        if (!sheet) { return; }
        var toggle = sheet.querySelector('[data-wc-sw-toggle]');
        var lapBtn = sheet.querySelector('[data-wc-sw-lap]');
        if (toggle) { toggle.textContent = swRunning ? '暂停' : (swElapsed > 0 ? '继续' : '开始'); }
        if (lapBtn) { lapBtn.disabled = !swRunning; }
    }

    function setTab(next) {
        tab = next;
        sheet.querySelectorAll('[data-wc-tab]').forEach(function (b) {
            b.classList.toggle('is-active', b.getAttribute('data-wc-tab') === tab);
        });
        sheet.querySelectorAll('[data-wc-pane]').forEach(function (p) {
            p.hidden = p.getAttribute('data-wc-pane') !== tab;
        });
        if (tab === 'clock') { paintClocks(); }
    }

    function stopTicker() {
        if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    }

    function bind() {
        sheet = document.getElementById('worldclock-sheet');
        if (!sheet) { return; }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-wc-close]')) {
                sheet.hidden = true;
                stopTicker();
                return;
            }
            var tb = e.target.closest('[data-wc-tab]');
            if (tb) { setTab(tb.getAttribute('data-wc-tab')); return; }

            if (e.target.closest('[data-wc-sw-toggle]')) {
                if (swRunning) {
                    swElapsed += performance.now() - swStart;
                    swRunning = false;
                    cancelAnimationFrame(swRaf);
                } else {
                    swStart = performance.now();
                    swRunning = true;
                    paintSw();
                }
                updateSwButtons();
                return;
            }
            if (e.target.closest('[data-wc-sw-lap]') && swRunning) {
                var total = swElapsed + (performance.now() - swStart);
                var prev = laps.length ? laps[0].total : 0;
                laps.unshift({ total: total, delta: total - prev });
                paintLaps();
                return;
            }
            if (e.target.closest('[data-wc-sw-reset]')) {
                swRunning = false;
                cancelAnimationFrame(swRaf);
                swElapsed = 0;
                laps = [];
                paintSw();
                paintLaps();
                updateSwButtons();
            }
        });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && sheet && !sheet.hidden) {
                sheet.hidden = true;
                stopTicker();
            }
        });
    }

    window.el9WorldclockOpen = function () {
        if (!sheet) { bind(); }
        if (!sheet) { return; }
        sheet.hidden = false;
        paintClocks();
        paintSw();
        updateSwButtons();
        stopTicker();
        clockTimer = setInterval(paintClocks, 1000);
    };
})();
