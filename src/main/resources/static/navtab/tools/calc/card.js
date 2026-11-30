/**
 * 计算器
 *
 * 版式照百度那个网页版计算器：上面一行是**你输入的整个算式**，下面实时给出结果，
 * 下面再挂一条历史（算过的点一下能把结果拿回来）。
 *
 * 跟 iOS 计算器的区别（也是这次改的原因）：
 *   iOS 是「即时运算」，1 + 2 × 3 会得 9；
 *   这里是**标准优先级**，1 + 2 × 3 = 7，跟你手写在纸上一样。
 *
 * 表达式就一个字符串 exp（内部用 * / - 这种 ASCII 符号），
 * 显示的时候再换成 × ÷ −；求值走两趟：先乘除，后加减。
 */
(function () {
    'use strict';

    var MAX_LEN = 60;

    var sheet = null;
    var exprEl = null;
    var valueEl = null;

    var exp = '';          // 内部表达式，如 "12+3*4"
    var shown = '';        // 刚按下 = 之后：显示成 "12 + 3 × 4 ="
    var result = null;     // 刚按下 = 之后的结果字符串
    var failed = false;
    var failMsg = '';

    /* 记忆：null = 没存过；0 是合法的存值，别拿 0 当空 */
    var memory = null;
    var memFlagEl = null;

    /*
     * 一元运算（1/x、x²、√）是就地替换成数字的，历史里要是只记 "0.25" 就看不出干了啥。
     * 这里记一句「1/(4)」这种说明，按下等号时如果算式没再动过，就用它当历史标题。
     */
    var unaryHint = '';
    var unaryExp = '';

    var SYMBOL = { '+': '+', '-': '−', '*': '×', '/': '÷' };
    var FLIP = { '×': '*', '÷': '/', '−': '-' };

    /* ---------------- 数字格式化 ---------------- */

    function group(str) {
        var neg = str.charAt(0) === '-';

        if (neg) {
            str = str.slice(1);
        }

        var parts = str.split('.');
        var head = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        var out = parts.length > 1 ? head + '.' + parts[1] : head;

        return neg ? '-' + out : out;
    }

    /* 结果转字符串：切掉 0.30000000000000004 这种浮点尾巴 */
    function numText(n) {
        if (!isFinite(n)) {
            return '';
        }

        if (Math.abs(n) >= 1e15) {
            return String(n.toExponential(8)).replace('e+', 'e');
        }

        return String(parseFloat(n.toPrecision(12)));
    }

    /* ---------------- 表达式 → 结果 ---------------- */

    function tokenize(src) {
        var out = [];
        var i = 0;

        while (i < src.length) {
            var c = src.charAt(i);

            if (/[0-9.]/.test(c)) {
                var j = i;

                while (j < src.length && /[0-9.]/.test(src.charAt(j))) {
                    j++;
                }

                out.push(src.slice(i, j));
                i = j;
                continue;
            }

            // 负号：出现在开头或运算符后面，算「这个数的符号」，不是减法
            if (c === '-' && (out.length === 0 || /[+\-*/]$/.test(String(out[out.length - 1])))) {
                var k = i + 1;
                var num = '-';

                while (k < src.length && /[0-9.]/.test(src.charAt(k))) {
                    num += src.charAt(k);
                    k++;
                }

                if (num !== '-') {
                    out.push(num);
                    i = k;
                    continue;
                }
            }

            out.push(c);
            i++;
        }

        return out;
    }

    function evaluate(src) {
        var tokens = tokenize(src);

        // 末尾是运算符就丢掉，让「边打边算」能出中间结果
        while (tokens.length && /[+\-*/]$/.test(tokens[tokens.length - 1])) {
            tokens.pop();
        }

        if (!tokens.length) {
            return null;
        }

        // 第一趟：乘除
        var mid = [];

        for (var i = 0; i < tokens.length; i++) {
            var tk = tokens[i];

            if (tk === '*' || tk === '/') {
                var left = parseFloat(mid.pop());
                var right = parseFloat(tokens[++i]);

                if (isNaN(left) || isNaN(right)) {
                    return null;
                }

                if (tk === '/' && right === 0) {
                    return NaN;
                }

                mid.push(tk === '*' ? left * right : left / right);
            } else {
                mid.push(tk);
            }
        }

        // 第二趟：加减
        var total = parseFloat(mid[0]);

        if (isNaN(total)) {
            return null;
        }

        for (var k = 1; k < mid.length; k += 2) {
            var v = parseFloat(mid[k + 1]);

            if (isNaN(v)) {
                return null;
            }

            total = mid[k] === '+' ? total + v : total - v;
        }

        return total;
    }

    function displayExp(src) {
        return src.replace(/[*/]/g, function (m) {
            return m === '*' ? '×' : '÷';
        }).replace(/-/g, '−');
    }

    /* ---------------- 输入 ---------------- */

    /* 最后一个数字段（用来处理小数点、百分号、正负号） */
    function lastNumberStart(src) {
        var i = src.length;

        while (i > 0 && /[0-9.]/.test(src.charAt(i - 1))) {
            i--;
        }

        return i;
    }

    function push(chunk) {
        if (failed) {
            clearAll();
        }

        unaryHint = '';

        if (shown) {
            // 刚算完就直接接着算：拿结果继续
            exp = result || '';
            shown = '';
            result = null;
        }

        if (exp.length >= MAX_LEN) {
            return;
        }

        exp += chunk;
        render();
    }

    function digit(d) {
        if (failed) {
            clearAll();
        }

        if (shown) {
            exp = '';
            shown = '';
            result = null;
        }

        // 避免 05、00 这种；小数点和负号后面照常补
        var start = lastNumberStart(exp);
        var seg = exp.slice(start);

        if (seg === '0') {
            exp = exp.slice(0, start) + d;
            render();
            return;
        }

        push(d);
    }

    function dot() {
        if (failed) {
            clearAll();
        }

        if (shown) {
            exp = '';
            shown = '';
            result = null;
        }

        var start = lastNumberStart(exp);
        var seg = exp.slice(start);

        if (seg.indexOf('.') !== -1) {
            return;
        }

        push(seg === '' ? '0.' : '.');
    }

    function pickOp(o) {
        if (failed) {
            clearAll();
        }

        if (shown) {
            exp = result || '';
            shown = '';
            result = null;
        }

        if (exp === '') {
            // 开局按减号，当成负号
            if (o === '-') {
                exp = '-';
                render();
            }

            return;
        }

        var last = exp.slice(-1);

        if (/[+\-*/]/.test(last)) {
            // 连着按运算符 = 换一个，别堆成一串
            exp = exp.slice(0, -1) + o;
        } else {
            exp += o;
        }

        render();
    }

    /*
     * 百分号：照 Windows 计算器的语义 ——
     *   100 + 10%  → 110（10% 取的是左边那个 100 的百分之十）
     *   100 × 10%  → 10 （乘除就是单纯除以 100）
     */
    function percent() {
        if (failed) {
            clearAll();
        }

        if (shown) {
            exp = result || '';
            shown = '';
            result = null;
        }

        var start = lastNumberStart(exp);
        var seg = exp.slice(start);

        if (!seg || seg === '-') {
            return;
        }

        var n = parseFloat(seg);

        if (isNaN(n)) {
            return;
        }

        var before = exp.slice(0, start);
        var rel = null;
        var tail = before.slice(-1);

        if ((tail === '+' || tail === '-') && before.length > 1) {
            var left = evaluate(before.slice(0, -1));

            if (left !== null && isFinite(left)) {
                rel = left * n / 100;
            }
        }

        exp = before + numText(rel === null ? n / 100 : rel);
        render();
    }

    function negate() {
        if (failed) {
            clearAll();
        }

        if (shown) {
            exp = result || '';
            shown = '';
            result = null;
        }

        var start = lastNumberStart(exp);
        var seg = exp.slice(start);
        var before = exp.slice(0, start);

        if (!seg) {
            return;
        }

        // 前面是运算符（或什么都没有）才把它当符号翻
        if (before === '' || /[+\-*/]$/.test(before)) {
            if (seg.charAt(0) === '-') {
                exp = before + seg.slice(1);
            } else {
                // 前面已经是减号了（比如 5-3），翻符号要吃掉那个减号
                if (before.slice(-1) === '-') {
                    exp = before.slice(0, -1) + seg;
                } else {
                    exp = before + '-' + seg;
                }
            }
        }

        render();
    }

    function backspace() {
        if (failed) {
            clearAll();
            return;
        }

        if (shown) {
            clearAll();
            return;
        }

        exp = exp.slice(0, -1);
        render();
    }

    function clearAll() {
        exp = '';
        shown = '';
        result = null;
        failed = false;
        failMsg = '';
        render();
    }

    /* CE：只清当前这一条数字，前面算到一半的算式留着（Windows 的 Clear Entry） */
    function clearEntry() {
        if (failed || shown) {
            clearAll();
            return;
        }

        exp = exp.slice(0, lastNumberStart(exp));
        render();
    }

    /*
     * 一元运算：倒数 / 平方 / 开方。
     * 只作用在「当前这一段数字」上，跟 Windows 一致 ——
     * 12+3 时按 x² 得到 12+9，而不是 (12+3)²。
     */
    function applyUnary(kind) {
        if (failed) {
            clearAll();
        }

        if (shown) {
            exp = result || '';
            shown = '';
            result = null;
        }

        var start = lastNumberStart(exp);
        var seg = exp.slice(start);

        if (seg === '' || seg === '-' || seg === '.') {
            seg = '0';
            start = exp.length;
        }

        var n = parseFloat(seg);

        if (isNaN(n)) {
            return;
        }

        var out;

        if (kind === 'inv') {
            if (n === 0) {
                fail('不能除以 0');
                return;
            }

            out = 1 / n;
        } else if (kind === 'sqr') {
            out = n * n;
        } else {
            if (n < 0) {
                fail('负数不能开方');
                return;
            }

            out = Math.sqrt(n);
        }

        unaryHint = kind === 'inv'
            ? '1/(' + group(seg) + ')'
            : (kind === 'sqr' ? '(' + group(seg) + ')\u00b2' : '\u221a(' + group(seg) + ')');
        exp = exp.slice(0, start) + numText(out);
        unaryExp = exp;
        render();
    }

    /* ---------------- 记忆 ---------------- */

    function displayValue() {
        if (shown) {
            return parseFloat(result || '0');
        }

        var r = exp ? evaluate(exp) : null;

        return r === null || !isFinite(r) ? 0 : r;
    }

    function memAction(kind) {
        if (kind === 'mc') {
            memory = null;
        } else if (kind === 'ms') {
            memory = displayValue();
        } else if (kind === 'm+') {
            memory = (memory === null ? 0 : memory) + displayValue();
        } else if (kind === 'm-') {
            memory = (memory === null ? 0 : memory) - displayValue();
        } else if (kind === 'mr') {
            if (memory === null) {
                return;
            }

            if (failed) {
                clearAll();
            }

            if (shown) {
                exp = '';
                shown = '';
                result = null;
            }

            var text = numText(memory);

            if (exp === '' || /[+\-*/]$/.test(exp)) {
                exp += text;
            } else {
                exp = exp.slice(0, lastNumberStart(exp)) + text;
            }
        }

        paintMem();
        render();
    }

    function paintMem() {
        var empty = memory === null;

        if (memFlagEl) {
            memFlagEl.hidden = empty;
        }

        if (!sheet) {
            return;
        }

        Array.prototype.forEach.call(sheet.querySelectorAll('.clc-memkey'), function (btn) {
            var act = btn.getAttribute('data-mem');

            /* MC / MR 没东西可读就灰掉；M+ M− MS 一直能按 */
            btn.disabled = empty && (act === 'mc' || act === 'mr');
        });
    }

    function equals() {
        if (failed || exp === '') {
            return;
        }

        // 末尾是运算符：帮它补掉再算
        var src = exp.replace(/[+\-*/]+$/, '');
        var r = evaluate(src);

        if (r === null) {
            render();
            return;
        }

        if (!isFinite(r)) {
            failed = true;
            shown = displayExp(exp);
            exp = '';
            render();
            return;
        }

        var text = numText(r);

        shown = (unaryHint && unaryExp === exp ? unaryHint : displayExp(exp)) + ' =';
        result = text;
        exp = '';

        unaryHint = '';
        unaryExp = '';
        render();
    }

    /* ---------------- 渲染 ---------------- */

    function render() {
        if (!valueEl || !exprEl) {
            return;
        }

        if (failed) {
            exprEl.textContent = shown || displayExp(exp);
            valueEl.className = 'clc-value is-error';
            valueEl.textContent = failMsg || '无法除以 0';
            return;
        }

        if (shown) {
            exprEl.textContent = shown;
            valueEl.className = 'clc-value' + longClass(result);
            valueEl.textContent = group(result || '0');
            return;
        }

        var live = exp ? evaluate(exp) : null;

        exprEl.textContent = exp ? displayExp(exp) : '0';
        valueEl.className = 'clc-value is-live' + longClass(live === null ? '' : numText(live));
        valueEl.textContent = live === null
            ? ''
            : (isFinite(live) ? '= ' + group(numText(live)) : '不能除以 0');
    }

    function longClass(text) {
        var n = String(text || '').length;

        return n > 15 ? ' is-longer' : n > 11 ? ' is-long' : '';
    }

    /* ---------------- 复制 ---------------- */

    function copyValue() {
        var text = failed ? '' : (shown ? result : numText(evaluate(exp)));

        if (!text) {
            return;
        }

        text = String(text).replace(/,/g, '');

        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
                flashCopy('已复制');
            }, function () {
                flashCopy('复制失败');
            });
        } else {
            flashCopy('复制失败');
        }
    }

    function flashCopy(word) {
        var btn = sheet && sheet.querySelector('[data-calc-copy]');

        if (!btn) {
            return;
        }

        var old = btn.getAttribute('data-label') || '复制结果';

        btn.textContent = word;
        setTimeout(function () {
            btn.textContent = old;
        }, 900);
    }

    /* ---------------- 键盘 ---------------- */

    var KEY_OP = { '+': '+', '-': '-', '*': '*', 'x': '*', 'X': '*', '/': '/' };

    function pressButton(key) {
        if (!sheet) {
            return;
        }

        var btn = sheet.querySelector('.clc-key[data-key="' + key + '"]');

        if (!btn) {
            return;
        }

        btn.classList.add('is-hit');
        setTimeout(function () {
            btn.classList.remove('is-hit');
        }, 90);
    }

    function onKey(e) {
        if (!sheet || sheet.hidden) {
            return;
        }

        var k = e.key;

        if (k >= '0' && k <= '9') {
            e.preventDefault();
            pressButton(k);
            digit(k);
            return;
        }

        if (k === '.' || k === ',' || k === '。') {
            e.preventDefault();
            pressButton('.');
            dot();
            return;
        }

        if (KEY_OP[k]) {
            e.preventDefault();
            pressButton(KEY_OP[k]);
            pickOp(KEY_OP[k]);
            return;
        }

        if (k === 'Enter' || k === '=') {
            e.preventDefault();
            pressButton('=');
            equals();
            return;
        }

        if (k === 'Backspace') {
            e.preventDefault();
            pressButton('back');
            backspace();
            return;
        }

        if (k === 'Delete' || k === 'c' || k === 'C') {
            e.preventDefault();
            pressButton('AC');
            clearAll();
            return;
        }

        if (k === '%') {
            e.preventDefault();
            pressButton('%');
            percent();
            return;
        }

        if (k === 'Escape') {
            e.preventDefault();
            closeSheet();
        }
    }

    /* ---------------- 面板开合 ---------------- */

    function closeSheet() {
        if (sheet) {
            sheet.hidden = true;
        }
    }

    window.el9CalcOpen = function () {
        if (!sheet) {
            return;
        }

        /* 每次打开都从干净状态开始，历史留着 */
        clearAll();
        sheet.hidden = false;
    };

    function init() {
        sheet = document.getElementById('calc-sheet');

        if (!sheet) {
            return;
        }

        exprEl = sheet.querySelector('[data-calc-expr]');
        valueEl = sheet.querySelector('[data-calc-value]');
        memFlagEl = sheet.querySelector('[data-calc-mflag]');

        var keys = sheet.querySelector('.clc-keys');

        if (keys) {
            keys.addEventListener('click', function (e) {
                var btn = e.target.closest('.clc-key');

                if (!btn) {
                    return;
                }

                e.preventDefault();

                var act = btn.getAttribute('data-act');
                var val = btn.getAttribute('data-val');

                if (act === 'eq') {
                    equals();
                } else if (act === 'ac') {
                    clearAll();
                } else if (act === 'ce') {
                    clearEntry();
                } else if (act === 'inv' || act === 'sqr' || act === 'sqrt') {
                    applyUnary(act);
                } else if (act === 'back') {
                    backspace();
                } else if (act === 'pct') {
                    percent();
                } else if (act === 'neg') {
                    negate();
                } else if (act === 'dot') {
                    dot();
                } else if (act === 'op') {
                    pickOp(val);
                } else {
                    digit(val);
                }
            });
        }

        var memRow = sheet.querySelector('[data-calc-mem]');

        if (memRow) {
            memRow.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-mem]');

                if (!btn || btn.disabled) {
                    return;
                }

                e.preventDefault();
                memAction(btn.getAttribute('data-mem'));
            });
        }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-calc-close]')) {
                e.preventDefault();
                closeSheet();
            }

            if (e.target.closest('[data-calc-copy]')) {
                e.preventDefault();
                copyValue();
            }

        });

        document.addEventListener('keydown', onKey);
        paintMem();
        render();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
