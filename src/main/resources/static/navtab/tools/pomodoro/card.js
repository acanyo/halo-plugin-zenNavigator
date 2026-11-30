(function () {
    'use strict';

    var MODES = {
        focus: { label: '专注中', mins: 25, isBreak: false },
        short: { label: '短休息', mins: 5, isBreak: true },
        long: { label: '长休息', mins: 15, isBreak: true }
    };
    var CIRC = 2 * Math.PI * 92;
    var STATS_KEY = 'el9-pomo-stats-v1';

    var sheet = null;
    var mode = 'focus';
    var totalSec = 25 * 60;
    var leftSec = 25 * 60;
    var running = false;
    var timer = null;

    var audioCtx = null;
    var noiseNode = null;
    var gainNode = null;
    var activeNoise = 'off';
    var volume = 0.25;

    function todayKey() {
        var d = new Date();
        return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    }

    function loadStats() {
        try {
            var raw = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
            if (raw.day === todayKey()) {
                return { day: raw.day, count: raw.count || 0, mins: raw.mins || 0 };
            }
        } catch (e) {}
        return { day: todayKey(), count: 0, mins: 0 };
    }

    function saveStats(st) {
        try { localStorage.setItem(STATS_KEY, JSON.stringify(st)); } catch (e) {}
    }

    function fmt(sec) {
        var m = Math.floor(sec / 60);
        var s = sec % 60;
        return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
    }

    function ensureAudio() {
        if (!audioCtx) {
            var Ctx = window.AudioContext || window.webkitAudioContext;
            if (Ctx) { audioCtx = new Ctx(); }
        }
        if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume();
        }
        return audioCtx;
    }

    function stopNoise() {
        if (noiseNode) {
            try { noiseNode.stop(); noiseNode.disconnect(); } catch (e) {}
            noiseNode = null;
        }
        if (gainNode) {
            try { gainNode.disconnect(); } catch (e) {}
            gainNode = null;
        }
    }

    function startNoise(kind) {
        stopNoise();
        activeNoise = kind;
        updateNoiseButtons();
        if (kind === 'off') { return; }

        var ctx = ensureAudio();
        if (!ctx) { return; }

        var sr = ctx.sampleRate;
        var len = sr * 3;
        var buf = ctx.createBuffer(1, len, sr);
        var data = buf.getChannelData(0);

        if (kind === 'white') {
            for (var i = 0; i < len; i++) { data[i] = (Math.random() * 2 - 1) * 0.35; }
        } else if (kind === 'pink') {
            var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
            for (var j = 0; j < len; j++) {
                var w = Math.random() * 2 - 1;
                b0 = 0.99886 * b0 + w * 0.0555179;
                b1 = 0.99332 * b1 + w * 0.0750759;
                b2 = 0.96900 * b2 + w * 0.1538520;
                b3 = 0.86650 * b3 + w * 0.3104856;
                b4 = 0.55000 * b4 + w * 0.5329522;
                b5 = -0.7616 * b5 - w * 0.0168980;
                data[j] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.05;
                b6 = w * 0.115926;
            }
        } else {
            // rain / brown noise
            var last = 0;
            for (var k = 0; k < len; k++) {
                var r = Math.random() * 2 - 1;
                last = (last + 0.025 * r) / 1.025;
                data[k] = last * 1.9 + (kind === 'rain' ? r * 0.06 : 0);
            }
        }

        var src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;

        var filter = ctx.createBiquadFilter();
        filter.type = kind === 'rain' ? 'bandpass' : 'lowpass';
        filter.frequency.value = kind === 'rain' ? 1100 : (kind === 'brown' ? 420 : 2800);

        var gain = ctx.createGain();
        gain.gain.value = volume;

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start();

        noiseNode = src;
        gainNode = gain;
    }

    function playChime() {
        var ctx = ensureAudio();
        if (!ctx) { return; }
        var now = ctx.currentTime;
        [523.25, 659.25, 783.99].forEach(function (freq, idx) {
            var osc = ctx.createOscillator();
            var g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq;
            g.gain.setValueAtTime(0.0001, now + idx * 0.14);
            g.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.03);
            g.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.45);
            osc.connect(g);
            g.connect(ctx.destination);
            osc.start(now + idx * 0.14);
            osc.stop(now + idx * 0.14 + 0.48);
        });
    }

    function syncCards() {
        var st = loadStats();
        document.querySelectorAll('.pomo-big').forEach(function (el) {
            el.classList.toggle('is-running', running);
            var t = el.querySelector('[data-pm-card-time]');
            var l = el.querySelector('[data-pm-card-label]');
            var c = el.querySelector('[data-pm-card-count]');
            if (t) { t.textContent = fmt(leftSec); }
            if (l) { l.textContent = running ? MODES[mode].label : '番茄钟'; }
            if (c) { c.textContent = '今日 ' + st.count + ' 个'; }
        });
    }

    function updateNoiseButtons() {
        if (!sheet) { return; }
        sheet.querySelectorAll('[data-pm-noise]').forEach(function (b) {
            b.classList.toggle('is-active', b.getAttribute('data-pm-noise') === activeNoise);
        });
    }

    function paint() {
        syncCards();
        if (!sheet) { return; }
        var clock = sheet.querySelector('[data-pm-clock]');
        var state = sheet.querySelector('[data-pm-state]');
        var ring = sheet.querySelector('[data-pm-ring]');
        var toggle = sheet.querySelector('[data-pm-toggle]');
        var statsEl = sheet.querySelector('[data-pm-stats]');
        var m = MODES[mode];

        if (clock) { clock.textContent = fmt(leftSec); }
        if (state) { state.textContent = running ? m.label : (leftSec === totalSec ? '准备开始' : '已暂停'); }
        if (ring) {
            var ratio = totalSec > 0 ? (1 - leftSec / totalSec) : 0;
            ring.style.strokeDasharray = CIRC.toFixed(2);
            ring.style.strokeDashoffset = (CIRC * (1 - ratio)).toFixed(2);
            ring.classList.toggle('is-break', m.isBreak);
        }
        if (toggle) {
            toggle.textContent = running ? '暂停' : (leftSec < totalSec ? '继续' : '开始专注');
            toggle.classList.toggle('is-break', m.isBreak);
        }
        sheet.querySelectorAll('[data-pm-mode]').forEach(function (b) {
            b.classList.toggle('is-active', b.getAttribute('data-pm-mode') === mode);
        });
        if (statsEl) {
            var st = loadStats();
            statsEl.innerHTML = '<span>今日完成 <b>' + st.count + '</b> 个番茄</span><span>累计 <b>' + st.mins + '</b> 分钟</span>';
        }
        updateNoiseButtons();
    }

    function pause() {
        running = false;
        if (timer) { clearInterval(timer); timer = null; }
        paint();
    }

    function tick() {
        if (leftSec > 1) {
            leftSec -= 1;
            paint();
            return;
        }
        leftSec = 0;
        pause();
        playChime();
        if (mode === 'focus') {
            var st = loadStats();
            st.count += 1;
            st.mins += MODES.focus.mins;
            saveStats(st);
        }
        setMode(mode === 'focus' ? 'short' : 'focus');
    }

    function start() {
        if (running) { return; }
        if (leftSec <= 0) { leftSec = totalSec; }
        running = true;
        timer = setInterval(tick, 1000);
        paint();
    }

    function setMode(nextMode) {
        if (!MODES[nextMode]) { return; }
        pause();
        mode = nextMode;
        totalSec = MODES[nextMode].mins * 60;
        leftSec = totalSec;
        paint();
    }

    function bind() {
        sheet = document.getElementById('pomodoro-sheet');
        if (!sheet) { return; }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-pm-close]')) {
                sheet.hidden = true;
                return;
            }
            var mBtn = e.target.closest('[data-pm-mode]');
            if (mBtn) {
                setMode(mBtn.getAttribute('data-pm-mode'));
                return;
            }
            if (e.target.closest('[data-pm-toggle]')) {
                running ? pause() : start();
                return;
            }
            if (e.target.closest('[data-pm-reset]')) {
                setMode(mode);
                return;
            }
            var nBtn = e.target.closest('[data-pm-noise]');
            if (nBtn) {
                startNoise(nBtn.getAttribute('data-pm-noise'));
            }
        });

        var volEl = sheet.querySelector('[data-pm-vol]');
        if (volEl) {
            volEl.addEventListener('input', function () {
                volume = Math.max(0, Math.min(1, parseFloat(volEl.value) / 100));
                if (gainNode) { gainNode.gain.value = volume; }
            });
        }

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && sheet && !sheet.hidden) {
                sheet.hidden = true;
            }
        });
    }

    window.el9PomodoroOpen = function () {
        if (!sheet) { bind(); }
        if (!sheet) { return; }
        paint();
        sheet.hidden = false;
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { bind(); syncCards(); });
    } else {
        bind();
        syncCards();
    }
})();
