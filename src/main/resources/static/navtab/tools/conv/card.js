/**
 * 单位换算
 *
 * 单位换算。分类 + 两个单位下拉 + 一个输入框，改哪边都实时出结果。
 * 温度单独处理（不是简单的倍率，是要先转成摄氏度再转出去）。
 *
 * 数据写死在前端：换算表就几十条，没必要来回请求服务端；
 * 上次用的分类和单位存在 localStorage，下次点开还是那一组。
 */
(function () {
    'use strict';

    var STATE_KEY = 'el9:conv:state';

    /* [显示名, 下拉里的小字, 相对基准单位的倍率] */
    var CATS = [
        {
            key: 'length', name: '长度',
            units: [['毫米', 'mm', 0.001], ['厘米', 'cm', 0.01], ['米', 'm', 1],
                ['千米', 'km', 1000], ['英寸', 'in', 0.0254], ['英尺', 'ft', 0.3048],
                ['码', 'yd', 0.9144], ['英里', 'mi', 1609.344]],
            def: [2, 5]
        },
        {
            key: 'weight', name: '重量',
            units: [['毫克', 'mg', 0.001], ['克', 'g', 1], ['千克', 'kg', 1000],
                ['吨', 't', 1000000], ['斤', '斤', 500], ['磅', 'lb', 453.59237],
                ['盎司', 'oz', 28.349523125]],
            def: [2, 5]
        },
        {
            key: 'temp', name: '温度', special: true,
            units: [['摄氏度', '°C'], ['华氏度', '°F'], ['开尔文', 'K']],
            def: [0, 1]
        },
        {
            key: 'area', name: '面积',
            units: [['平方厘米', 'cm²', 0.0001], ['平方米', 'm²', 1], ['公顷', 'ha', 10000],
                ['亩', '亩', 666.6666667], ['平方千米', 'km²', 1000000],
                ['平方英尺', 'ft²', 0.09290304]],
            def: [1, 5]
        },
        {
            key: 'volume', name: '体积',
            units: [['毫升', 'mL', 0.001], ['升', 'L', 1], ['立方米', 'm³', 1000],
                ['加仑(US)', 'gal', 3.785411784], ['品脱(US)', 'pt', 0.473176473]],
            def: [1, 3]
        },
        {
            key: 'speed', name: '速度',
            units: [['米/秒', 'm/s', 1], ['千米/小时', 'km/h', 0.2777777778],
                ['英里/小时', 'mph', 0.44704], ['节', 'kn', 0.5144444444]],
            def: [1, 2]
        },
        {
            key: 'data', name: '数据',
            units: [['位', 'bit', 0.125], ['字节', 'B', 1], ['KB', 'KB', 1024],
                ['MB', 'MB', 1048576], ['GB', 'GB', 1073741824], ['TB', 'TB', 1099511627776]],
            def: [3, 4]
        },
        {
            key: 'time', name: '时间',
            units: [['毫秒', 'ms', 0.001], ['秒', 's', 1], ['分钟', 'min', 60],
                ['小时', 'h', 3600], ['天', 'd', 86400], ['周', 'wk', 604800]],
            def: [3, 2]
        }
    ];

    var sheet = null;
    var catsEl = null;
    var fromInput = null;
    var toOut = null;
    var fromUnit = null;
    var toUnit = null;

    var catIndex = 0;
    var fromIdx = 0;
    var toIdx = 1;

    /* ---------------- 换算 ---------------- */

    function toCelsius(v, unit) {
        if (unit === 1) {
            return (v - 32) * 5 / 9;
        }

        if (unit === 2) {
            return v - 273.15;
        }

        return v;
    }

    function fromCelsius(c, unit) {
        if (unit === 1) {
            return c * 9 / 5 + 32;
        }

        if (unit === 2) {
            return c + 273.15;
        }

        return c;
    }

    function convert(value) {
        var cat = CATS[catIndex];

        if (cat.special) {
            return fromCelsius(toCelsius(value, fromIdx), toIdx);
        }

        var base = value * cat.units[fromIdx][2];

        return base / cat.units[toIdx][2];
    }

    /* ---------------- 数字格式 ---------------- */

    function group(text) {
        var neg = text.charAt(0) === '-';

        if (neg) {
            text = text.slice(1);
        }

        var parts = text.split('.');
        var head = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        var out = parts.length > 1 ? head + '.' + parts[1] : head;

        return neg ? '-' + out : out;
    }

    /*
     * 结果格式：默认最多 6 位小数，去掉末尾的 0；
     * 特别大或者特别小就用科学计数，不然一行塞不下。
     */
    function fmt(n) {
        if (!isFinite(n)) {
            return '—';
        }

        var abs = Math.abs(n);

        if (abs !== 0 && (abs >= 1e12 || abs < 1e-6)) {
            return n.toExponential(6).replace('e+', 'e');
        }

        var s = parseFloat(n.toFixed(6)).toString();

        return group(s);
    }

    /* ---------------- 渲染 ---------------- */

    function fillUnits() {
        var cat = CATS[catIndex];

        [fromUnit, toUnit].forEach(function (sel) {
            sel.textContent = '';

            cat.units.forEach(function (u, i) {
                var op = document.createElement('option');

                op.value = String(i);
                op.textContent = u[1] === u[0] ? u[0] : u[0] + ' (' + u[1] + ')';
                sel.appendChild(op);
            });
        });

        fromUnit.value = String(fromIdx);
        toUnit.value = String(toIdx);
    }

    function paintCats() {
        if (!catsEl) {
            return;
        }

        catsEl.textContent = '';

        CATS.forEach(function (cat, i) {
            var btn = document.createElement('button');

            btn.type = 'button';
            btn.className = 'cv-cat' + (i === catIndex ? ' is-on' : '');
            btn.textContent = cat.name;
            btn.setAttribute('data-conv-cat', String(i));

            catsEl.appendChild(btn);
        });
    }

    function update() {
        var raw = (fromInput.value || '').replace(/,/g, '').trim();

        if (raw === '' || raw === '-') {
            toOut.textContent = '—';
            toOut.classList.add('is-dim');
            return;
        }

        var v = parseFloat(raw);

        if (isNaN(v)) {
            toOut.textContent = '—';
            toOut.classList.add('is-dim');
            return;
        }

        toOut.textContent = fmt(convert(v));
        toOut.classList.remove('is-dim');
    }

    function saveState() {
        try {
            window.localStorage.setItem(STATE_KEY, JSON.stringify({
                cat: catIndex, from: fromIdx, to: toIdx
            }));
        } catch (e) {
            /* 存不了就算了 */
        }
    }

    /* 返回 true 表示读到了上次的状态；读不到就让调用方用分类自带的默认单位 */
    function loadState() {
        try {
            var raw = window.localStorage.getItem(STATE_KEY);
            var st = raw ? JSON.parse(raw) : null;

            if (!st) {
                return false;
            }

            if (typeof st.cat === 'number' && CATS[st.cat]) {
                catIndex = st.cat;
            }

            var cat = CATS[catIndex];

            if (typeof st.from === 'number' && cat.units[st.from]) {
                fromIdx = st.from;
            }

            if (typeof st.to === 'number' && cat.units[st.to]) {
                toIdx = st.to;
            }

            return true;
        } catch (e) {
            /* 坏数据就当没存过 */
            return false;
        }
    }

    /* 交换单位，并把上一次的结果当成新的输入（连续换算才顺手） */
    function doSwap() {
        var tmp = fromIdx;
        fromIdx = toIdx;
        toIdx = tmp;

        var shownText = (toOut.textContent || '').replace(/,/g, '');

        if (shownText && shownText !== '—') {
            fromInput.value = shownText;
        }

        fillUnits();
        update();
        saveState();
    }

    /* 数字键盘：按一下就往输入框里补一位 */
    function padInput(kind, val) {
        var cur = (fromInput.value || '').trim();

        if (kind === 'digit') {
            if (cur === '0') {
                cur = val;
            } else if (cur === '' || cur === '-') {
                cur = (cur === '-' ? '-' : '') + val;
            } else {
                cur += val;
            }

            /* 别攒出一串前导 0（"000" → "0"） */
            if (/^-?0\d/.test(cur)) {
                cur = cur.replace(/^(-?)0+(?=\d)/, '$1');
            }
        } else if (kind === 'dot') {
            var unsigned = cur.charAt(0) === '-' ? cur.slice(1) : cur;

            if (unsigned.indexOf('.') === -1) {
                cur = (cur === '' || cur === '-' ? cur + '0' : cur) + '.';
            }
        }

        fromInput.value = cur;
        update();
    }

    function padAction(act) {
        var cur = (fromInput.value || '').trim();

        if (act === 'back') {
            fromInput.value = cur.slice(0, -1);
        } else if (act === 'clear') {
            fromInput.value = '0';
        } else if (act === 'neg') {
            if (cur !== '' && cur !== '0') {
                fromInput.value = cur.charAt(0) === '-' ? cur.slice(1) : '-' + cur;
            }
        } else if (act === 'dot') {
            padInput('dot');
            return;
        } else if (act === 'swap') {
            doSwap();
            return;
        }

        update();
    }

    function applyCategory(index) {
        catIndex = index;

        var cat = CATS[catIndex];

        fromIdx = cat.def[0];
        toIdx = cat.def[1];

        paintCats();
        fillUnits();
        update();
        saveState();
    }

    /* ---------------- 面板 ---------------- */

    function closeSheet() {
        if (sheet) {
            sheet.hidden = true;
        }
    }

    window.el9ConvOpen = function () {
        if (!sheet) {
            return;
        }

        paintCats();
        fillUnits();
        update();
        sheet.hidden = false;

        /* 打开就能直接敲数字 */
        setTimeout(function () {
            if (fromInput) {
                fromInput.focus();
                fromInput.select();
            }
        }, 30);
    };

    function init() {
        sheet = document.getElementById('conv-sheet');

        if (!sheet) {
            return;
        }

        catsEl = sheet.querySelector('[data-conv-cats]');
        fromInput = sheet.querySelector('[data-conv-from]');
        toOut = sheet.querySelector('[data-conv-to]');
        fromUnit = sheet.querySelector('[data-conv-from-unit]');
        toUnit = sheet.querySelector('[data-conv-to-unit]');

        /* 第一次用：按分类的默认单位（长度是米→英尺，温度是摄氏→华氏…） */
        if (!loadState()) {
            fromIdx = CATS[catIndex].def[0];
            toIdx = CATS[catIndex].def[1];
        }

        paintCats();
        fillUnits();
        update();

        if (catsEl) {
            catsEl.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-conv-cat]');

                if (!btn) {
                    return;
                }

                e.preventDefault();
                applyCategory(parseInt(btn.getAttribute('data-conv-cat'), 10));
            });
        }

        if (fromInput) {
            /* 只让人敲数字、小数点和负号，别的字符直接吃掉 */
            fromInput.addEventListener('input', function () {
                var clean = fromInput.value.replace(/[^\d.\-]/g, '');

                if (clean !== fromInput.value) {
                    fromInput.value = clean;
                }

                update();
            });
        }

        var pad = sheet.querySelector('.cv-pad');

        if (pad) {
            pad.addEventListener('click', function (e) {
                var digit = e.target.closest('[data-cv-key]');

                if (digit) {
                    e.preventDefault();
                    padInput('digit', digit.getAttribute('data-cv-key'));
                    return;
                }

                var act = e.target.closest('[data-cv-act]');

                if (act) {
                    e.preventDefault();
                    padAction(act.getAttribute('data-cv-act'));
                }
            });
        }

        if (fromUnit) {
            fromUnit.addEventListener('change', function () {
                fromIdx = parseInt(fromUnit.value, 10) || 0;
                update();
                saveState();
            });
        }

        if (toUnit) {
            toUnit.addEventListener('change', function () {
                toIdx = parseInt(toUnit.value, 10) || 0;
                update();
                saveState();
            });
        }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-conv-close]')) {
                e.preventDefault();
                closeSheet();
                return;
            }

            if (e.target.closest('[data-conv-swap]')) {
                e.preventDefault();
                doSwap();
            }
        });

        document.addEventListener('keydown', function (e) {
            if (!sheet.hidden && e.key === 'Escape') {
                e.preventDefault();
                closeSheet();
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
