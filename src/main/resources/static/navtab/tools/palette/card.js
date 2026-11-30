(function () {
    'use strict';

    var TRADITIONAL = [
        { name: '胭脂', hex: '#9d2933' }, { name: '朱砂', hex: '#ff461f' }, { name: '琥珀', hex: '#ca6924' },
        { name: '鹅黄', hex: '#f2be45' }, { name: '竹青', hex: '#789262' }, { name: '松柏', hex: '#21a675' },
        { name: '石青', hex: '#1685a9' }, { name: '靛蓝', hex: '#065279' }, { name: '景泰蓝', hex: '#2775b6' },
        { name: '紫檀', hex: '#4c221b' }, { name: '丁香', hex: '#cca4e3' }, { name: '黛紫', hex: '#574266' },
        { name: '月白', hex: '#d6ecf0' }, { name: '霜色', hex: '#e9f1f6' }, { name: '玄青', hex: '#3d3b4f' },
        { name: '墨灰', hex: '#424c50' }, { name: '鸦青', hex: '#2e317c' }, { name: '缃色', hex: '#f0c239' }
    ];

    var GRAD_PRESETS = [
        ['#4f6ef7', '#8b5cf6', 135], ['#ff6b6b', '#f59e0b', 135], ['#10b981', '#0ea5e9', 135], ['#ec4899', '#8b5cf6', 120],
        ['#0f172a', '#334155', 145], ['#09203f', '#537895', 180], ['#f97316', '#e11d48', 135], ['#06b6d4', '#3b82f6', 135]
    ];

    var sheet = null;
    var tab = 'color';

    function hexToRgb(hex) {
        var m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
        if (!m) { return null; }
        var n = parseInt(m[1], 16);
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    }

    function rgbToHsl(r, g, b) {
        r /= 255; g /= 255; b /= 255;
        var max = Math.max(r, g, b), min = Math.min(r, g, b), h = 0, s = 0, l = (max + min) / 2;
        if (max !== min) {
            var d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            if (max === r) { h = (g - b) / d + (g < b ? 6 : 0); }
            else if (max === g) { h = (b - r) / d + 2; }
            else { h = (r - g) / d + 4; }
            h /= 6;
        }
        return 'hsl(' + Math.round(h * 360) + ', ' + Math.round(s * 100) + '%, ' + Math.round(l * 100) + '%)';
    }

    function relLum(rgb) {
        var f = function (v) {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(rgb.r) + 0.7152 * f(rgb.g) + 0.0722 * f(rgb.b);
    }

    function copyText(str, btn) {
        if (!str) { return; }
        var done = function () {
            if (!btn) { return; }
            var old = btn.textContent;
            btn.textContent = '已复制';
            setTimeout(function () { btn.textContent = old; }, 1200);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(str).then(done);
        }
    }

    function updateColor() {
        if (!sheet) { return; }
        var bg = (sheet.querySelector('[data-pl-bg]') || {}).value || '#4f6ef7';
        var fg = (sheet.querySelector('[data-pl-fg]') || {}).value || '#ffffff';
        var rgb = hexToRgb(bg) || { r: 79, g: 110, b: 247 };
        var fgRgb = hexToRgb(fg) || { r: 255, g: 255, b: 255 };

        var hexInput = sheet.querySelector('[data-pl-hex]');
        var rgbInput = sheet.querySelector('[data-pl-rgb]');
        var hslInput = sheet.querySelector('[data-pl-hsl]');
        if (hexInput && document.activeElement !== hexInput) { hexInput.value = bg.toUpperCase(); }
        if (rgbInput) { rgbInput.value = 'rgb(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ')'; }
        if (hslInput) { hslInput.value = rgbToHsl(rgb.r, rgb.g, rgb.b); }

        var l1 = relLum(rgb), l2 = relLum(fgRgb);
        var ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        var prev = sheet.querySelector('[data-pl-preview]');
        var wcag = sheet.querySelector('[data-pl-wcag]');
        if (prev) { prev.style.background = bg; prev.style.color = fg; }
        if (wcag) {
            var aa = ratio >= 4.5 ? 'AA ✓' : 'AA ✗';
            var aaa = ratio >= 7.0 ? 'AAA ✓' : 'AAA ✗';
            wcag.innerHTML = '<span>对比度 ' + ratio.toFixed(2) + ':1</span><span class="pl-badge">' + aa + '</span><span class="pl-badge">' + aaa + '</span>';
        }
    }

    function updateGradient() {
        if (!sheet) { return; }
        var c1 = (sheet.querySelector('[data-pl-g1]') || {}).value || '#4f6ef7';
        var c2 = (sheet.querySelector('[data-pl-g2]') || {}).value || '#8b5cf6';
        var deg = (sheet.querySelector('[data-pl-deg]') || {}).value || '135';
        var degVal = sheet.querySelector('[data-pl-deg-val]');
        var css = 'linear-gradient(' + deg + 'deg, ' + c1 + ' 0%, ' + c2 + ' 100%)';
        var stage = sheet.querySelector('[data-pl-gstage]');
        var code = sheet.querySelector('[data-pl-gcss]');
        if (degVal) { degVal.textContent = deg + '°'; }
        if (stage) { stage.style.background = css; }
        if (code) { code.textContent = 'background: ' + css + ';'; }
    }

    function setTab(next) {
        tab = next;
        sheet.querySelectorAll('[data-pl-tab]').forEach(function (b) {
            b.classList.toggle('is-active', b.getAttribute('data-pl-tab') === tab);
        });
        sheet.querySelectorAll('[data-pl-pane]').forEach(function (p) {
            p.hidden = p.getAttribute('data-pl-pane') !== tab;
        });
    }

    function bind() {
        sheet = document.getElementById('palette-sheet');
        if (!sheet) { return; }

        var sw = sheet.querySelector('[data-pl-swatches]');
        if (sw && !sw.childElementCount) {
            TRADITIONAL.forEach(function (item) {
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'pl-swatch';
                btn.style.background = item.hex;
                var rgb = hexToRgb(item.hex);
                if (rgb && relLum(rgb) > 0.55) { btn.style.color = '#1e293b'; btn.style.textShadow = 'none'; }
                btn.innerHTML = '<span>' + item.name + '</span><small>' + item.hex.toUpperCase() + '</small>';
                btn.addEventListener('click', function () {
                    var bgIn = sheet.querySelector('[data-pl-bg]');
                    if (bgIn) { bgIn.value = item.hex; }
                    updateColor();
                });
                sw.appendChild(btn);
            });
        }

        var gp = sheet.querySelector('[data-pl-gpresets]');
        if (gp && !gp.childElementCount) {
            GRAD_PRESETS.forEach(function (p) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'pl-grad-preset';
                b.style.background = 'linear-gradient(' + p[2] + 'deg, ' + p[0] + ', ' + p[1] + ')';
                b.addEventListener('click', function () {
                    sheet.querySelector('[data-pl-g1]').value = p[0];
                    sheet.querySelector('[data-pl-g2]').value = p[1];
                    sheet.querySelector('[data-pl-deg]').value = String(p[2]);
                    updateGradient();
                });
                gp.appendChild(b);
            });
        }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-pl-close]')) { sheet.hidden = true; return; }
            var tb = e.target.closest('[data-pl-tab]');
            if (tb) { setTab(tb.getAttribute('data-pl-tab')); return; }
            var cp = e.target.closest('[data-pl-copy]');
            if (cp) {
                var sel = cp.getAttribute('data-pl-copy');
                var el = sheet.querySelector(sel);
                if (el) { copyText(el.value || el.textContent, cp); }
            }
        });

        var hexIn = sheet.querySelector('[data-pl-hex]');
        if (hexIn) {
            hexIn.addEventListener('input', function () {
                var v = hexIn.value.trim();
                if (/^#[0-9a-f]{6}$/i.test(v)) {
                    sheet.querySelector('[data-pl-bg]').value = v;
                    updateColor();
                }
            });
        }

        ['[data-pl-bg]', '[data-pl-fg]'].forEach(function (s) {
            var el = sheet.querySelector(s);
            if (el) { el.addEventListener('input', updateColor); }
        });
        ['[data-pl-g1]', '[data-pl-g2]', '[data-pl-deg]'].forEach(function (s) {
            var el = sheet.querySelector(s);
            if (el) { el.addEventListener('input', updateGradient); }
        });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && sheet && !sheet.hidden) { sheet.hidden = true; }
        });
    }

    window.el9PaletteOpen = function () {
        if (!sheet) { bind(); }
        if (!sheet) { return; }
        updateColor();
        updateGradient();
        sheet.hidden = false;
    };
})();
