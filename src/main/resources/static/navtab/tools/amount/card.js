/*
 * 金额换算：点卡片打开，输入金额实时转人民币大写
 *
 * 换算规则与 mtab 的「金额换算」一致（万 / 亿 / 兆 分段、元后按角分补零），
 * 服务端 card.php 里也有一份同样的（首屏不用等 JS）。
 */
(function () {
    'use strict';

    var sheet = document.getElementById('amt-sheet');

    if (!sheet) {
        return;
    }

    var input = document.getElementById('amt-input');
    var wrapEl = document.getElementById('amt-wrap');
    var placeholderEl = document.getElementById('amt-ph');
    var clearBtn = document.getElementById('amt-clear');
    var digitsEl = document.getElementById('amt-digits');
    var previewEl = document.getElementById('amt-preview');
    var resultCardEl = document.getElementById('amt-result-card');
    var resultEl = document.getElementById('amt-result');
    var stateEl = document.getElementById('amt-state');
    var copyBtn = document.getElementById('amt-copy');
    var quickEl = sheet.querySelector('.ac-quick-row');

    var body = document.body;

    var DIGITS = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
    var UNITS = ['', '拾', '佰', '仟'];
    var GROUPS = ['', '万', '亿', '兆'];

    var cardElTarget = null;   // 当前编辑的卡片
    var lastCn = '';
    var invalid = false;

    /* ---------- 换算 ---------- */

    function toChinese(num) {
        if (Math.abs(num) > 999999999999999) {
            return '数值过大，超出转换范围';
        }

        if (0 === num) {
            return '零元整';
        }

        var abs = Math.abs(num);
        var int = Math.floor(abs);
        var cents = Math.round((abs - int) * 100);
        var out = '';

        if (int > 0) {
            var s = String(int);
            var len = s.length;
            var round = Math.ceil(len / 4);

            for (var g = 0; g < round; g++) {
                var start = Math.max(0, len - 4 * (g + 1));
                var chunk = s.substring(start, len - 4 * g);
                var part = '';

                for (var i = 0; i < chunk.length; i++) {
                    var d = parseInt(chunk.charAt(i), 10);
                    var u = UNITS[chunk.length - i - 1];

                    if (0 !== d) {
                        part += DIGITS[d] + u;
                    } else if (part && part.slice(-1) !== '零') {
                        part += '零';
                    }
                }

                part = part.replace(/零+$/, '');

                if (part) {
                    out = part + GROUPS[g] + out;
                }
            }

            out = out.replace(/零+/g, '零').replace(/零$/, '') + '元';
        } else {
            out = '零元';
        }

        if (cents > 0) {
            var jiao = Math.floor(cents / 10);
            var fen = cents % 10;

            if (jiao > 0) {
                out += DIGITS[jiao] + '角';
            }

            if (fen > 0) {
                if (0 === jiao && int > 0) {
                    out += '零';
                }

                out += DIGITS[fen] + '分';
            }
        } else {
            out += '整';
        }

        return num < 0 ? '负' + out : out;
    }

    /* 千分位；小数位原样保留（没输小数就不补 .00，输入过程中看着更顺） */
    function groupNumber(intPart) {
        return (intPart || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function moneyText(raw) {
        var text = String(raw || '').trim();

        if (!text || '-' === text || '.' === text || '-.' === text) {
            return '';
        }

        var sign = '-' === text.charAt(0) ? '-' : '';
        var rest = '-' === sign ? text.slice(1) : text;
        var parts = rest.split('.');
        var int = parts[0] || '0';
        var dec = parts.length > 1 ? parts[1] : null;
        var dot = null === dec ? '' : '.' + dec;

        return sign + '¥ ' + groupNumber(int) + dot;
    }

    /* 只留数字、一个点和开头的负号，跟 mtab 的输入清洗一致 */
    function sanitize(value) {
        var v = String(value || '').replace(/[^\d.-]/g, '');

        if (v.indexOf('-') !== -1) {
            v = ('-' === v.charAt(0) ? '-' : '') + v.replace(/-/g, '');
        }

        var dot = v.indexOf('.');

        if (-1 !== dot) {
            v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '');
        }

        return v;
    }

    function isValidNumber(v) {
        return /^-?\d*(\.\d*)?$/.test(v) && '-1' !== v;
    }

    /* ---------- 渲染 ---------- */

    function paint() {
        var raw = sanitize(input.value);

        if (raw !== input.value) {
            var atEnd = input.selectionStart === input.value.length;
            input.value = raw;

            if (atEnd) {
                input.setSelectionRange(raw.length, raw.length);
            }
        }

        invalid = false;
        lastCn = '';

        /* 只有「空的 / 单个负号 / 单个点 / 负号加点」才算没输入，别写成 `|| '-.'` */
        var empty = !raw || '-' === raw || '.' === raw || '-.' === raw;
        var text = moneyText(raw);

        /* 位数：整数部分去掉前导零 */
        var intPart = raw.replace(/^-/, '').split('.')[0] || '0';
        var digits = intPart.replace(/^0+/, '').length || 1;

        digitsEl.textContent = digits + ' 位整数';
        previewEl.textContent = text || '等待输入';

        /* 占位提示与清空按钮：有内容才显示清空 */
        if (placeholderEl) {
            placeholderEl.hidden = !!raw;
        }

        if (clearBtn) {
            clearBtn.hidden = !raw;
        }

        if (empty) {
            setResult('place');
            stateEl.textContent = '等待输入';
            wrapEl.classList.remove('is-error');
            resultCardEl.classList.remove('is-error');
            return;
        }

        var num = Number(raw);

        if (!isValidNumber(raw) || !isFinite(num) || Math.abs(num) > 999999999999999) {
            invalid = true;
            setResult('error');
            stateEl.textContent = '请输入有效的数字金额';
            wrapEl.classList.add('is-error');
            resultCardEl.classList.add('is-error');
            return;
        }

        lastCn = toChinese(num);
        setResult('value');
        stateEl.textContent = '转换完成';
        wrapEl.classList.remove('is-error');
        resultCardEl.classList.remove('is-error');
    }

    /* 结果块三态：占位 / 正常 / 出错 */
    function setResult(mode) {
        resultCardEl.classList.toggle('is-error', 'error' === mode);

        if ('value' === mode) {
            resultEl.textContent = lastCn;
            resultEl.classList.remove('placeholder');
        } else {
            resultEl.textContent = 'error' === mode ? '请输入有效的数字金额' : '转换结果将显示在这里';
            resultEl.classList.add('placeholder');
        }

        copyBtn.disabled = 'value' !== mode;
    }

    /* ---------- 开关 ---------- */

    function open(target) {
        cardElTarget = target || null;

        var value = cardElTarget ? (cardElTarget.getAttribute('data-amount') || '') : '';

        sheet.hidden = false;
        input.value = value;
        paint();

        setTimeout(function () {
            input.focus();

            if (input.value) {
                input.select();
            }
        }, 30);
    }

    function close() {
        sheet.hidden = true;
        cardElTarget = null;
    }

    window.el9AmountOpen = open;

    sheet.addEventListener('click', function (event) {
        if (event.target.closest('[data-amt-close]')) {
            close();
        }
    });

    document.addEventListener('keydown', function (event) {
        if (sheet.hidden) {
            return;
        }

        if ('Escape' === event.key) {
            event.preventDefault();
            close();
        }
    });

    /* ---------- 交互 ---------- */

    input.addEventListener('input', paint);

    if (clearBtn) {
        clearBtn.addEventListener('click', function () {
            input.value = '';
            paint();
            input.focus();
        });
    }

    if (quickEl) {
        quickEl.addEventListener('click', function (event) {
            var btn = event.target.closest('button[data-amt-quick]');

            if (!btn) {
                return;
            }

            input.value = btn.getAttribute('data-amt-quick');
            paint();
            input.focus();
        });
    }

    if (copyBtn) {
        copyBtn.addEventListener('click', function () {
            if (!lastCn || invalid) {
                return;
            }

            var done = function () {
                if (window.el9Toast) {
                    window.el9Toast('大写金额已复制');
                }
            };

            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(lastCn).then(done, function () {
                    stateEl.textContent = '复制失败，请手动复制';
                });
                return;
            }

            var ta = document.createElement('textarea');
            ta.value = lastCn;
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();

            try {
                document.execCommand('copy');
                done();
            } catch (e) {
                stateEl.textContent = '复制失败，请手动复制';
            }

            document.body.removeChild(ta);
        });
    }

    /*
     * 1.6.48：2x2 卡片和「保存到卡片」都取消了。
     * 这个窗口现在只负责实时转写 + 复制，不再往服务端写金额。
     */
    paint();
})();
