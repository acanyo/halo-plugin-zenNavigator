/*
 * 今天吃什么
 *
 * 逻辑照 mtab 的 food 组件搬：
 *   点「开始」→ 每 100ms 换一个菜名，同时在容器里随机位置飘一个半透明菜名（1.2s 淡出）
 *   点「停止」→ 停住，按钮变蓝「换一个」；再点继续滚
 *   窗口里还有「我的菜谱 / 系统菜谱」开关和「自定义菜谱」弹窗
 *
 * 跟 mtab 唯一的差别：自定义菜谱不存 localStorage，存进卡片 data ——
 * 换浏览器、换设备都还在，卡片和窗口读同一份。
 */
(function () {
    'use strict';

    /* mtab 的后端菜谱表（apps/food/Index.php 的 $foodListArr），一条不改 */
    var SYSTEM_DISHES = [
        '米饭', '馒头', '面条', '饺子', '包子', '馄饨', '油条', '豆浆', '豆腐脑', '煎饼果子',
        '鸡蛋灌饼', '肉夹馍', '凉皮', '葱油饼', '花卷', '烧麦', '粽子', '元宵', '月饼', '春卷',
        '蛋炒饭', '扬州炒饭', '盖浇饭', '炒面', '炒河粉', '炒米粉', '煲仔饭', '黄焖鸡米饭', '卤肉饭', '叉烧饭',
        '麻婆豆腐', '宫保鸡丁', '鱼香肉丝', '水煮鱼', '回锅肉', '辣子鸡', '夫妻肺片', '干煸四季豆', '酸菜鱼', '毛血旺',
        '北京烤鸭', '涮羊肉', '炸酱面', '京酱肉丝', '炒肝', '豆汁儿', '卤煮', '羊蝎子', '铜锅涮肉', '糖葫芦',
        '锅包肉', '地三鲜', '小鸡炖蘑菇', '猪肉炖粉条', '溜肉段', '酸菜白肉', '铁锅炖', '拔丝地瓜', '乱炖', '蘸酱菜',
        '白切鸡', '烧鹅', '叉烧', '虾饺', '肠粉', '云吞面', '干炒牛河', '白灼虾', '豉汁排骨', '皮蛋瘦肉粥',
        '小笼包', '生煎包', '糖醋排骨', '红烧狮子头', '响油鳝糊', '东坡肉', '西湖醋鱼', '龙井虾仁', '叫花鸡', '腌笃鲜',
        '剁椒鱼头', '小炒肉', '辣椒炒肉', '腊味合蒸', '臭豆腐', '糖油粑粑', '口味虾', '外婆菜', '剁椒蒸排骨', '永州血鸭',
        '兰州拉面', '羊肉泡馍', 'biangbiang面', '臊子面', '擀面皮', '肉丸糊辣汤', '水盆羊肉', '油泼面', '岐山臊子面', '甑糕',
        '过桥米线', '汽锅鸡', '鲜花饼', '饵块', '烤乳扇', '宣威火腿', '宜良烤鸭', '大理砂锅鱼', '傣味烤鱼', '炸洋芋',
        '螺蛳粉', '桂林米粉', '老友粉', '酸野', '纸包鸡', '柠檬鸭', '玉林牛巴', '梧州龟苓膏', '宾阳酸粉', '桂林田螺',
        '火锅', '麻辣烫', '烧烤', '酸辣粉', '麻辣香锅', '烤鱼', '冒菜', '串串香', '小龙虾', '花甲粉丝',
        '热干面', '鸭脖', '豆皮', '面窝', '排骨藕汤', '珍珠丸子', '武昌鱼', '沔阳三蒸', '孝感米酒', '精武鸭脖',
        '沙县小吃', '佛跳墙', '荔枝肉', '海蛎煎', '鱼丸', '肉燕', '扁食', '锅边糊', '土笋冻', '拌面',
        '红烧肉', '番茄炒蛋', '酸辣土豆丝', '可乐鸡翅', '糖醋里脊', '木须肉', '手撕包菜', '蒜蓉西兰花', '清炒时蔬', '紫菜蛋花汤'
    ];

    var body = document.body;
    var sortUrl = body.getAttribute('data-sort-url') || '';
    var sortToken = body.getAttribute('data-sort-token') || '';

    /* ---------- 通用小工具 ---------- */

    function toast(msg) {
        if (window.el9Toast) {
            window.el9Toast(msg);
        }
    }

    function parseItems(raw) {
        var list = [];

        try {
            list = JSON.parse(raw || '[]') || [];
        } catch (e) {
            list = [];
        }

        return list.filter(function (one) {
            return one && String(one).trim();
        }).map(function (one) {
            return String(one).trim();
        });
    }

    /**
     * 一轮「滚菜名」
     *
     * 卡片和窗口共用同一套动作，只是容器、按钮、飞字层不一样。
     */
    function makeRoller(opts) {
        var nameEl = opts.nameEl;
        var btn = opts.btn;
        var flyEl = opts.flyEl;
        var askEl = opts.askEl;

        var rolling = false;
        var timer = null;
        var seq = 0;

        function dishes() {
            var custom = opts.getItems();

            if (custom.length) {
                return custom;
            }

            return SYSTEM_DISHES;
        }

        function pick() {
            var list = dishes();

            return list[Math.floor(Math.random() * list.length)];
        }

        /**
         * 飘一个字：mtab 是「容器内随机位置 + 12~35px 随机字号 + 1.2s 淡出」
         */
        function fly() {
            if (!flyEl) {
                return;
            }

            var w = flyEl.clientWidth;
            var h = flyEl.clientHeight;
            var span = document.createElement('span');

            span.className = 'foodItem';
            span.textContent = pick();
            span.style.fontSize = (Math.floor(Math.random() * 24) + 12) + 'px';
            span.style.left = (Math.random() * w - 20) + 'px';
            span.style.top = (Math.random() * h - 20) + 'px';

            flyEl.appendChild(span);

            window.setTimeout(function () {
                if (span.parentNode) {
                    span.parentNode.removeChild(span);
                }
            }, 1200);
        }

        function paint() {
            if (!btn) {
                return;
            }

            btn.classList.toggle('is-rolling', rolling);
            btn.classList.toggle('is-again', !rolling && !!nameEl.textContent);
            btn.textContent = rolling ? '停止' : (nameEl.textContent ? '换一个' : '开始');
        }

        function tick() {
            nameEl.textContent = pick();
            fly();
        }

        function toggle() {
            if (rolling) {
                window.clearInterval(timer);
                timer = null;
                rolling = false;
                /* 停下来那一格就是结果，mtab 也是这么留的 */
                paint();
                return;
            }

            rolling = true;
            seq = 0;
            paint();

            tick();

            timer = window.setInterval(function () {
                tick();
                seq += 1;
            }, 100);
        }

        function stop() {
            if (timer) {
                window.clearInterval(timer);
                timer = null;
            }

            rolling = false;
        }

        if (btn) {
            btn.addEventListener('click', function (event) {
                event.stopPropagation();
                toggle();
            });
        }

        /* 窗口关掉、卡片被清掉时别留着定时器 */
        window.addEventListener('pagehide', stop);

        return {
            toggle: toggle,
            stop: stop,
            reset: function () {
                stop();
                nameEl.textContent = '';
                paint();
            },
            paintAsk: function (visible) {
                if (askEl) {
                    askEl.style.display = visible ? '' : 'none';
                }
            }
        };
    }

    /* ---------- 卡片 ---------- */

    var cardEls = [].slice.call(document.querySelectorAll('.app-card[data-type="food"]'));

    var sheet = document.getElementById('food-sheet');
    var sheetCell = null;   // 当前打开窗口对应的卡片

    /* 窗口里的元素 */
    var winName = document.getElementById('fd-name');
    var winBtn = document.getElementById('fd-roll');
    var winFly = document.getElementById('fd-fly');
    var winAsk = document.getElementById('fd-ask');
    var switchEl = document.getElementById('fd-switch');
    var switchLabel = switchEl ? switchEl.querySelector('.switch-label') : null;
    var dialogEl = document.getElementById('fd-dialog');
    var textEl = document.getElementById('fd-text');

    /* 窗口里的开关：mtab 叫「我的菜谱 / 系统菜谱」，没自定义菜谱时开关禁用 */
    var useCustom = true;

    var winRoller = null;

    if (sheet && winName && winBtn) {
        winRoller = makeRoller({
            nameEl: winName,
            btn: winBtn,
            flyEl: winFly,
            askEl: winAsk,
            getItems: function () {
                return useCustom && sheetCell ? parseItems(sheetCell.getAttribute('data-items')) : [];
            }
        });
    }

    function openSheet(cell) {
        if (!sheet) {
            return;
        }

        sheetCell = cell;
        useCustom = true;

        var items = cell ? parseItems(cell.getAttribute('data-items')) : [];

        if (winRoller) {
            winRoller.reset();
            winRoller.paintAsk(true);
        }

        if (textEl) {
            textEl.value = items.join('\n');
        }

        paintSwitch();

        sheet.hidden = false;
        body.classList.add('is-sheet-open');
    }

    function closeSheet() {
        if (!sheet || sheet.hidden) {
            return;
        }

        if (winRoller) {
            winRoller.stop();
        }

        sheet.hidden = true;
        body.classList.remove('is-sheet-open');
        sheetCell = null;
    }

    function paintSwitch() {
        if (!switchEl) {
            return;
        }

        var items = sheetCell ? parseItems(sheetCell.getAttribute('data-items')) : [];
        var empty = 0 === items.length;

        if (empty) {
            useCustom = false;
        }

        switchEl.classList.toggle('active', useCustom);
        switchEl.classList.toggle('disabled', empty);
        switchEl.setAttribute('aria-checked', useCustom ? 'true' : 'false');

        if (switchLabel) {
            switchLabel.textContent = useCustom ? '我的菜谱' : '系统菜谱';
        }
    }

    function initFoodCard(cell) {
        var nameEl = cell.querySelector('[data-role="dish"]');
        var btn = cell.querySelector('[data-role="roll"]');
        var flyEl = cell.querySelector('[data-role="fly"]');
        var askEl = cell.querySelector('.food-ask');

        if (nameEl && btn) {
            makeRoller({
                nameEl: nameEl,
                btn: btn,
                flyEl: flyEl,
                askEl: askEl,
                getItems: function () {
                    return parseItems(cell.getAttribute('data-items'));
                }
            });
        }
    }

    cardEls.forEach(initFoodCard);

    /* 新加的卡片由 nav.js 局部插入（不整页刷新），这里补一次绑定 */
    document.addEventListener('el9:cards-added', function (event) {
        ((event.detail) || []).forEach(function (cell) {
            if (cell && cell.matches && cell.matches('.app-card[data-type="food"]')) {
                initFoodCard(cell);
            }
        });
    });

    /*
     * 打开窗口交给 nav.js 统一分发（跟日历、金额换算一样）：
     * 卡片上的点击是 nav.js 在捕获阶段接的，这里自己再绑一次会开两回。
     */
    window.el9FoodOpen = openSheet;

    /* ---------- 窗口交互 ---------- */

    if (sheet) {
        sheet.addEventListener('click', function (event) {
            if (event.target.closest('[data-food-close]')) {
                closeSheet();
            }
        });

        document.addEventListener('keydown', function (event) {
            if ('Escape' !== event.key || !sheet || sheet.hidden) {
                return;
            }

            if (dialogEl && !dialogEl.hidden) {
                dialogEl.hidden = true;
                return;
            }

            closeSheet();
        });
    }

    if (switchEl) {
        switchEl.addEventListener('click', function () {
            if (switchEl.classList.contains('disabled')) {
                return;
            }

            useCustom = !useCustom;
            switchEl.classList.toggle('active', useCustom);
            switchEl.setAttribute('aria-checked', useCustom ? 'true' : 'false');

            if (switchLabel) {
                switchLabel.textContent = useCustom ? '我的菜谱' : '系统菜谱';
            }

            /* 换菜谱来源就把当前结果清掉，免得停在旧来源的名字上 */
            if (winRoller) {
                winRoller.reset();
            }
        });
    }

    /* 自定义菜谱弹窗 */
    var customBtn = document.getElementById('fd-custom');

    if (customBtn && dialogEl) {
        customBtn.addEventListener('click', function () {
            dialogEl.hidden = false;

            if (textEl) {
                var items = sheetCell ? parseItems(sheetCell.getAttribute('data-items')) : [];
                textEl.value = items.join('\n');
                textEl.focus();
            }
        });
    }

    if (dialogEl) {
        dialogEl.addEventListener('click', function (event) {
            if (event.target.closest('[data-food-dialog-close]') || event.target === dialogEl) {
                dialogEl.hidden = true;
            }
        });
    }

    /**
     * 保存自定义菜谱到卡片
     *
     * 走卡片那套 card-save，payload 只带 size + items；
     * 尺寸沿用卡片原来的，别因为存个菜谱把它降成 1x1。
     */
    var saveBtn = document.getElementById('fd-save');

    if (saveBtn) {
        saveBtn.addEventListener('click', function () {
            if (!sheetCell || !textEl) {
                return;
            }

            var items = textEl.value.split(/[\n\s]+/).filter(function (one) {
                return one && one.trim();
            }).map(function (one) {
                return one.trim().slice(0, 30);
            });

            /* 去掉重复的，顺手截断，别让一条超长菜名把卡片撑破 */
            items = items.filter(function (one, i) {
                return items.indexOf(one) === i;
            }).slice(0, 500);

            var cell = sheetCell;        /* 保存期间可能打开别的卡片，别改错对象 */
            var id = cell.getAttribute('data-card') || '0';
            var size = cell.getAttribute('data-size') || '2x2';

            saveBtn.disabled = true;
            saveBtn.textContent = '保存中…';

            var data = new FormData();
            data.append('action', 'card-save');
            data.append('token', sortToken);
            data.append('id', id);
            data.append('type', 'food');
            data.append('payload', JSON.stringify({size: size, items: items}));

            fetch(sortUrl, {
                method: 'POST',
                body: data,
                credentials: 'same-origin'
            }).then(function (res) {
                return res.json();
            }).then(function (res) {
                saveBtn.disabled = false;
                saveBtn.textContent = '保存';

                if (!res || res.code !== 1) {
                    toast((res && res.msg) || '保存失败，稍后再试');
                    return;
                }

                /* 就地更新，不刷新页面 */
                cell.setAttribute('data-items', JSON.stringify(items));

                /* 只有窗口还停在同一张卡上才同步全局状态 / 关窗 */
                if (sheetCell === cell) {
                    useCustom = items.length > 0;
                    paintSwitch();

                    if (winRoller) {
                        winRoller.reset();
                    }

                    dialogEl.hidden = true;
                }

                toast(items.length ? '已保存 ' + items.length + ' 个菜谱' : '已清空，改用系统菜谱');
            }, function () {
                saveBtn.disabled = false;
                saveBtn.textContent = '保存';
                toast('保存失败，稍后再试');
            });
        });
    }

    /* 朋友帮我选：把这页的地址复制出去，让对方自己按一下 */
    var shareBtn = document.getElementById('fd-share');

    if (shareBtn) {
        shareBtn.addEventListener('click', function () {
            var url = window.location.origin + window.location.pathname;

            function done() {
                toast('已复制链接，发给朋友吧');
            }

            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(done, fallback);
                return;
            }

            fallback();

            function fallback() {
                var ta = document.createElement('textarea');
                ta.value = url;
                ta.style.position = 'fixed';
                ta.style.left = '-9999px';
                document.body.appendChild(ta);
                ta.select();

                try {
                    document.execCommand('copy');
                    done();
                } catch (e) {
                    toast('复制失败，请手动复制地址');
                }

                document.body.removeChild(ta);
            }
        });
    }
})();
