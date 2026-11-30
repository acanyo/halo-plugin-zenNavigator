(function () {
    'use strict';

    var SETS = {
        upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
        lower: 'abcdefghijklmnopqrstuvwxyz',
        digits: '0123456789',
        symbols: '!@#$%^&*()-_=+[]{};:,.?'
    };
    var AMBIG = /[0O1lI]/g;
    var WORDS = [
        'amber','atlas','breeze','cedar','cloud','comet','coral','delta','ember','falcon',
        'frost','harbor','horizon','ivory','jade','lotus','lunar','maple','meadow','nebula',
        'oasis','olive','orbit','pebble','phoenix','pine','prism','quartz','river','saffron',
        'shadow','silver','solar','spark','summit','timber','velvet','voyage','willow','zenith'
    ];

    var sheet = null;
    var current = '';

    function randInt(max) {
        var arr = new Uint32Array(1);
        var limit = Math.floor(0xffffffff / max) * max;
        var val;
        do {
            (window.crypto || window.msCrypto).getRandomValues(arr);
            val = arr[0];
        } while (val >= limit);
        return val % max;
    }

    function readOpts() {
        if (!sheet) { return { len: 16, upper: true, lower: true, digits: true, symbols: true, noAmbig: true, phrase: false }; }
        var chk = function (sel) { var el = sheet.querySelector(sel); return !!(el && el.checked); };
        var lenEl = sheet.querySelector('[data-pw-len]');
        return {
            len: lenEl ? parseInt(lenEl.value, 10) || 16 : 16,
            upper: chk('[data-pw-upper]'),
            lower: chk('[data-pw-lower]'),
            digits: chk('[data-pw-digits]'),
            symbols: chk('[data-pw-symbols]'),
            noAmbig: chk('[data-pw-noambig]'),
            phrase: chk('[data-pw-phrase]')
        };
    }

    function makeOne(o) {
        if (o.phrase) {
            var count = Math.max(3, Math.min(8, Math.round(o.len / 4)));
            var picked = [];
            for (var i = 0; i < count; i++) {
                var w = WORDS[randInt(WORDS.length)];
                if (o.upper) { w = w.charAt(0).toUpperCase() + w.slice(1); }
                picked.push(w);
            }
            if (o.digits) { picked[picked.length - 1] += String(randInt(90) + 10); }
            return { value: picked.join('-'), pool: WORDS.length, entropy: Math.round(count * Math.log2(WORDS.length) + (o.digits ? 6.5 : 0)) };
        }

        var pools = [];
        ['upper', 'lower', 'digits', 'symbols'].forEach(function (k) {
            if (o[k]) {
                var s = o.noAmbig ? SETS[k].replace(AMBIG, '') : SETS[k];
                if (s.length) { pools.push(s); }
            }
        });
        if (!pools.length) { pools.push(SETS.lower); }
        var all = pools.join('');
        var chars = [];
        pools.forEach(function (p) { chars.push(p.charAt(randInt(p.length))); });
        while (chars.length < o.len) { chars.push(all.charAt(randInt(all.length))); }
        // Fisher-Yates shuffle
        for (var j = chars.length - 1; j > 0; j--) {
            var r = randInt(j + 1);
            var tmp = chars[j]; chars[j] = chars[r]; chars[r] = tmp;
        }
        return { value: chars.join(''), pool: all.length, entropy: Math.round(o.len * Math.log2(all.length)) };
    }

    function copyText(text, trigger) {
        if (!text) { return; }
        var done = function () {
            if (!trigger) { return; }
            var old = trigger.textContent;
            trigger.textContent = '已复制';
            setTimeout(function () { trigger.textContent = old; }, 1200);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done);
        } else {
            var ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
            done();
        }
    }

    function generate() {
        if (!sheet) { return; }
        var o = readOpts();
        var lenVal = sheet.querySelector('[data-pw-len-val]');
        if (lenVal) { lenVal.textContent = o.phrase ? Math.max(3, Math.min(8, Math.round(o.len / 4))) + ' 词' : o.len + ' 位'; }

        var main = makeOne(o);
        current = main.value;
        var out = sheet.querySelector('[data-pw-out]');
        if (out) { out.textContent = current; }

        var bar = sheet.querySelector('[data-pw-bar]');
        var level = sheet.querySelector('[data-pw-level]');
        var ent = sheet.querySelector('[data-pw-entropy]');
        var pct = Math.min(100, Math.round(main.entropy / 128 * 100));
        var label = '弱', color = '#ef4444';
        if (main.entropy >= 90) { label = '极强'; color = '#10b981'; }
        else if (main.entropy >= 65) { label = '强'; color = '#22c55e'; }
        else if (main.entropy >= 45) { label = '中等'; color = '#f59e0b'; }

        if (bar) { bar.style.width = Math.max(12, pct) + '%'; bar.style.background = color; }
        if (level) { level.textContent = '强度：' + label; level.style.color = color; }
        if (ent) { ent.textContent = '熵值约 ' + main.entropy + ' bits'; }

        var batchEl = sheet.querySelector('[data-pw-batch]');
        if (batchEl) {
            batchEl.innerHTML = '';
            for (var i = 0; i < 4; i++) {
                var c = makeOne(o).value;
                var row = document.createElement('div');
                row.className = 'pw-cand';
                var sp = document.createElement('span');
                sp.textContent = c;
                var sm = document.createElement('small');
                sm.textContent = '点击复制';
                row.appendChild(sp);
                row.appendChild(sm);
                (function (val, labelEl) {
                    row.addEventListener('click', function () { copyText(val, labelEl); });
                })(c, sm);
                batchEl.appendChild(row);
            }
        }
    }

    function bind() {
        sheet = document.getElementById('password-sheet');
        if (!sheet) { return; }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-pw-close]')) { sheet.hidden = true; return; }
            if (e.target.closest('[data-pw-regen]')) { generate(); return; }
            var cp = e.target.closest('[data-pw-copy]');
            if (cp) { copyText(current, cp); }
        });
        sheet.addEventListener('input', generate);
        sheet.addEventListener('change', generate);
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && sheet && !sheet.hidden) { sheet.hidden = true; }
        });
    }

    window.el9PasswordOpen = function () {
        if (!sheet) { bind(); }
        if (!sheet) { return; }
        generate();
        sheet.hidden = false;
    };
})();
