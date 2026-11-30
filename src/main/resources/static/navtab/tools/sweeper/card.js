/**
 * 扫雷
 *
 * 棋盘规则移植自 sheepzh/minesweeper（MIT，https://github.com/sheepzh/minesweeper）：
 * 第一次点的那格不下雷、数字是周围 8 格的地雷数、点到 0 自动展开一圈、
 * 右键插旗、数字周围旗数够了再点它（双击）一次展开。
 * 界面是这边重写的（弹窗外壳跟计算器/单位换算一套，棋盘用经典灰格子）。
 *
 * MIT 的部分：布雷与展开逻辑；其余（计时、最佳成绩、标记模式、3BV）是自己加的。
 */
(function () {
    'use strict';

    var BEST_KEY = 'el9:sweeper:best';

    var LEVELS = {
        beginner: { w: 9, h: 9, m: 10, tile: 32, label: '初级' },
        intermediate: { w: 16, h: 16, m: 40, tile: 28, label: '中级' },
        expert: { w: 30, h: 16, m: 99, tile: 22, label: '高级' }
    };

    var sheet = null;
    var boardEl = null;
    var minesEl = null;
    var timeEl = null;
    var faceEl = null;
    var tipEl = null;
    var flagModeEl = null;
    var levelBox = null;
    var overEl = null;
    var overTextEl = null;
    var overSubEl = null;

    var level = 'beginner';
    var cols = 9;
    var rows = 9;
    var mineTotal = 10;

    var tiles = [];        // { mine, around, open, flag, boom, wrong }
    var cells = [];        // 对应的 DOM 节点
    var state = 'initial'; // initial | running | dead | win
    var flags = 0;
    var opened = 0;
    var seconds = 0;
    var timer = null;
    var bv3 = 0;

    var flagMode = false;
    var zoomEl = null;
    var wrapEl = null;

    /*
     * 手机上的「视图」：scale + translate。
     *
     * 不再用原生滚动 —— 弹窗是 fixed 全屏层，里面套 overflow:auto 的滚动容器，
     * iOS/部分安卓上 `touch-action` 和长按手势一叠加就滚不动（用户反馈「拖不动」）。
     * 干脆自己接管：单指拖动 = 平移，双指 = 缩放，点按/长按的逻辑原样保留。
     */
    var view = { s: 1, x: 0, y: 0 };

    var ptrs = {};          // pointerId -> {x, y}
    var gest = null;        // 当前手势
    var suppressClick = false;

    var longTimer = null;
    var longFired = false;
    var pressAt = -1;

    /* ---------------- 工具 ---------------- */

    function pad3(n) {
        var v = Math.max(-99, Math.min(999, n));

        if (v < 0) {
            return '-' + ('0' + Math.abs(v)).slice(-2);
        }

        return ('00' + v).slice(-3);
    }

    function neighbors(i, fn) {
        var x = i % cols;
        var y = Math.floor(i / cols);

        for (var dy = -1; dy <= 1; dy++) {
            for (var dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) {
                    continue;
                }

                var nx = x + dx;
                var ny = y + dy;

                if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) {
                    continue;
                }

                fn(ny * cols + nx);
            }
        }
    }

    function blank() {
        return { mine: false, around: 0, open: false, flag: false, boom: false, wrong: false };
    }

    /* ---------------- 开局 ---------------- */

    function reset(nextLevel) {
        if (nextLevel && LEVELS[nextLevel]) {
            level = nextLevel;
        }

        var cfg = LEVELS[level];

        cols = cfg.w;
        rows = cfg.h;
        mineTotal = cfg.m;
        tiles = [];
        cells = [];
        flags = 0;
        opened = 0;
        seconds = 0;
        state = 'initial';
        bv3 = 0;

        stopTimer();
        hideOver();
        paintHud();
        setFace('🙂');
        paintLevels();
        buildBoard(pickTile(cfg));
        /* 先给个基准文案，再由 paintScrollHint 按「放不放得下」改成滑动提示 */
        tipEl.textContent = '点按挖开 · 长按插旗 · 点数字展开';
        paintScrollHint();
    }

    /*
     * 格子尺寸。
     *
     * 桌面：用模板里定好的 32 / 28 / 22。
     * 手机：只按「放得下就撑满，放不下就保底 28px」算一次，**不再缩小到点不准**。
     *      装不下的部分交给视图去拖 / 双指缩放，格子始终是能点的尺寸。
     */
    function pickTile(cfg) {
        if (window.innerWidth > 720) {
            return cfg.tile;
        }

        /* 56 = 面板左右内距 32 + 棋盘自身内距 16 + 余量；还要扣掉格子间隙 */
        var gap = 2;
        var avail = window.innerWidth - 56 - (cfg.w - 1) * gap;

        return Math.max(28, Math.min(44, Math.floor(avail / cfg.w)));
    }

    /* ---------------- 视图：平移 + 缩放 ---------------- */

    /* 视图缩放只服务手机；桌面棋盘本来就放得下，交给正常布局 */
    function isPhone() {
        return window.innerWidth <= 720;
    }

    function viewSize() {
        return { w: boardEl ? boardEl.offsetWidth : 0, h: boardEl ? boardEl.offsetHeight : 0 };
    }

    /* 边界：内容比容器小就居中，大就把边缘卡住，不让棋盘被拖丢 */
    function clampView() {
        if (!wrapEl || !boardEl) {
            return;
        }

        var box = viewSize();
        var w = box.w * view.s;
        var h = box.h * view.s;
        var cw = wrapEl.clientWidth;
        var ch = wrapEl.clientHeight;

        view.x = w <= cw ? (cw - w) / 2 : Math.min(0, Math.max(cw - w, view.x));

        /*
         * 纵向不居中：居中会让初级棋盘浮在半空，上面一大片空。
         * 贴顶更像正常 App —— 棋盘从上往下长，空白留在下面。
         */
        view.y = h <= ch ? 0 : Math.min(0, Math.max(ch - h, view.y));
    }

    function applyView() {
        if (!boardEl) {
            return;
        }

        /* 桌面不套 transform：那边棋盘在正常流里居中，加了反而错位 */
        if (!isPhone()) {
            boardEl.style.transform = '';
            return;
        }

        clampView();
        boardEl.style.transform =
            'translate3d(' + Math.round(view.x) + 'px,' + Math.round(view.y) + 'px,0) scale(' + view.s + ')';
    }

    /* 回到 1x；放得下就居中，放不下也居中（两边对称被裁，一眼看出能拖） */
    function resetView() {
        view.s = 1;
        view.x = 0;
        view.y = 0;

        if (boardEl && wrapEl) {
            var w = boardEl.offsetWidth;
            var cw = wrapEl.clientWidth;

            if (w > cw) {
                view.x = (cw - w) / 2;
            }
        }

        applyView();
    }

    /* 整盘塞进可视区需要的缩放比（永远 ≤ 1，不放大） */
    function fitScale() {
        if (!wrapEl || !boardEl) {
            return 1;
        }

        var box = viewSize();

        if (!box.w || !box.h) {
            return 1;
        }

        return Math.min(1, wrapEl.clientWidth / box.w, wrapEl.clientHeight / box.h);
    }

    function toggleFit() {
        if (!boardEl || !wrapEl) {
            return;
        }

        /* 已经是整盘视图（缩放过）→ 回 1x；否则缩到装得下 */
        if (view.s < 0.99) {
            resetView();
        } else {
            view.s = fitScale();
            view.x = 0;
            view.y = 0;

            var w = boardEl.offsetWidth * view.s;

            if (w > wrapEl.clientWidth) {
                view.x = (wrapEl.clientWidth - w) / 2;
            }

            applyView();
        }

        paintZoom();
        paintScrollHint();
    }

    /* 只换格子尺寸，不动局面：布局全靠 --sw-tile 这个变量 */
    function relayout() {
        if (!boardEl) {
            return;
        }

        boardEl.style.setProperty('--sw-cols', cols);
        boardEl.style.setProperty('--sw-tile', pickTile(LEVELS[level]) + 'px');
        resetView();
        paintScrollHint();
    }

    /*
     * 中级 16 列、高级 30 列在手机上放不下，棋盘是能左右拖的。
     * 不给提示的话，右边被切掉一截会让人以为「坏了」。
     */
    function paintScrollHint() {
        var wrap = sheet && sheet.querySelector('.sw-board-wrap');

        if (!wrap || !tipEl) {
            return;
        }

        if (flagMode) {
            return;
        }

        var box = viewSize();
        var overX = !!boardEl && box.w * view.s > wrap.clientWidth + 4;
        var overY = !!boardEl && box.h * view.s > wrap.clientHeight + 4;

        /* 给画布挂个标记，CSS 用它在被裁的那一侧画一道浅阴影，暗示「还能拖」 */
        wrap.classList.toggle('can-pan-x', overX);
        wrap.classList.toggle('can-pan-y', overY);

        /* 已经分出胜负就别拿操作提示盖掉结果文案 —— 这正是「赢了没提示」的老毛病 */
        if ('win' !== state && 'dead' !== state) {
            tipEl.textContent = (overX || overY)
                ? '点按挖开 · 长按插旗 · 拖动看更多'
                : '点按挖开 · 长按插旗 · 点数字展开';
        }
    }

    function buildBoard(tile) {
        boardEl.style.setProperty('--sw-cols', cols);
        boardEl.style.setProperty('--sw-tile', tile + 'px');
        boardEl.textContent = '';

        var frag = document.createDocumentFragment();

        for (var i = 0; i < cols * rows; i++) {
            tiles.push(blank());

            var b = document.createElement('button');

            b.type = 'button';
            b.className = 'sw-tile';
            b.setAttribute('data-i', String(i));
            frag.appendChild(b);
            cells.push(b);
        }

        boardEl.appendChild(frag);

        /* 新建棋盘后按 1x 重新摆位（尺寸变了，x/y 得重算；放不下就居中） */
        resetView();
    }

    /* 第一次点击之后才布雷：点的那格一定不是雷（跟经典扫雷一致） */
    function placeMines(safe) {
        var total = cols * rows;
        var left = mineTotal;

        while (left > 0) {
            var i = Math.floor(Math.random() * total);

            if (i === safe || tiles[i].mine) {
                continue;
            }

            tiles[i].mine = true;
            left--;
        }

        for (var k = 0; k < total; k++) {
            var n = 0;

            neighbors(k, function (j) {
                if (tiles[j].mine) {
                    n++;
                }
            });

            tiles[k].around = n;
        }

        bv3 = calcBv3();
    }

    /* ---------------- 3BV（最少点击次数，衡量盘面难度） ---------------- */

    function calcBv3() {
        var total = cols * rows;
        var seen = [];
        var sum = 0;

        for (var i = 0; i < total; i++) {
            if (tiles[i].mine || tiles[i].around !== 0 || seen[i]) {
                continue;
            }

            /* 8 连通的一片 0，算一次点击 */
            sum++;
            var stack = [i];
            seen[i] = true;

            while (stack.length) {
                var cur = stack.pop();

                neighbors(cur, function (j) {
                    if (!seen[j] && !tiles[j].mine && tiles[j].around === 0) {
                        seen[j] = true;
                        stack.push(j);
                    }
                });
            }
        }

        /* 周围没有 0 的数字格，各自要单独点一下 */
        for (var k = 0; k < total; k++) {
            if (tiles[k].mine || tiles[k].around === 0) {
                continue;
            }

            var nearZero = false;

            neighbors(k, function (j) {
                if (!tiles[j].mine && tiles[j].around === 0) {
                    nearZero = true;
                }
            });

            if (!nearZero) {
                sum++;
            }
        }

        return sum;
    }

    /* ---------------- 开格子 ---------------- */

    function openAt(i) {
        if (state !== 'initial' && state !== 'running') {
            return;
        }

        var t = tiles[i];

        if (t.open || t.flag) {
            return;
        }

        if (state === 'initial') {
            placeMines(i);
            startTimer();
        }

        if (t.mine) {
            t.boom = true;
            t.open = true;
            lose();
            return;
        }

        /* 0 就一圈圈摊开，用栈别用递归（高级 480 格递归会爆） */
        var stack = [i];

        while (stack.length) {
            var cur = stack.pop();
            var c = tiles[cur];

            if (c.open || c.flag || c.mine) {
                continue;
            }

            c.open = true;
            opened++;
            paint(cur);

            if (c.around === 0) {
                neighbors(cur, function (j) {
                    if (!tiles[j].open && !tiles[j].flag && !tiles[j].mine) {
                        stack.push(j);
                    }
                });
            }
        }

        state = 'running';
        checkWin();
    }

    /* 数字周围的旗插满了，点数字一次展开一圈 */
    function chordAt(i) {
        var t = tiles[i];

        if (!t.open || t.around === 0 || state !== 'running') {
            return;
        }

        var flagged = 0;

        neighbors(i, function (j) {
            if (tiles[j].flag) {
                flagged++;
            }
        });

        if (flagged !== t.around) {
            return;
        }

        neighbors(i, function (j) {
            if (!tiles[j].flag && !tiles[j].open) {
                openAt(j);
            }
        });
    }

    function toggleFlag(i) {
        var t = tiles[i];

        if (state !== 'running' || t.open) {
            return;
        }

        t.flag = !t.flag;
        flags += t.flag ? 1 : -1;
        paint(i);
        paintHud();
    }

    /* ---------------- 结束 ---------------- */

    function hideOver() {
        if (overEl) {
            overEl.hidden = true;
        }
    }

    /*
     * 一局结束统一走这儿：弹层给结果、底部留一句、顺手记一笔战绩。
     *
     * 以前只写 tipEl（11px 灰字），而且会被 paintScrollHint / 切标记模式
     * 无条件冲掉，赢了跟卡住了一样。浮层是独立 DOM，谁也盖不掉它。
     */
    function finishGame(isWin, sub) {
        if (overEl && overTextEl && overSubEl) {
            overTextEl.textContent = isWin ? '扫雷成功 😎' : '踩到雷了 😵';
            overSubEl.textContent = sub;
            overEl.hidden = false;
        }

        tipEl.textContent = sub;

        if (window.el9GameStats) {
            window.el9GameStats.record('sweeper', {
                mode: LEVELS[level].label,
                win: isWin,
                duration: seconds,
                extra: JSON.stringify({ bv3: bv3, level: level })
            });
        }
    }

    function checkWin() {
        if (opened !== cols * rows - mineTotal) {
            return;
        }

        state = 'win';

        /* 经典扫雷赢了会把剩下的雷自动插旗 */
        for (var i = 0; i < tiles.length; i++) {
            if (tiles[i].mine && !tiles[i].flag) {
                tiles[i].flag = true;
                flags++;
                paint(i);
            }
        }

        stopTimer();
        setFace('😎');
        paintHud();

        var best = saveBest();

        finishGame(true, (best ? '新纪录 ' : '用时 ') + seconds + ' 秒 · 3BV ' + bv3
            + ' · ' + LEVELS[level].label);
        paintBest();
    }

    function lose() {
        state = 'dead';
        stopTimer();

        for (var i = 0; i < tiles.length; i++) {
            var t = tiles[i];

            if (t.mine && !t.flag) {
                t.open = true;
                paint(i);
            }

            if (!t.mine && t.flag) {
                t.wrong = true;
                paint(i);
            }
        }

        setFace('😵');
        finishGame(false, '用时 ' + seconds + ' 秒 · 3BV ' + bv3
            + ' · ' + LEVELS[level].label);
        paintBest();
    }

    /* ---------------- 计时 ---------------- */

    function startTimer() {
        stopTimer();
        seconds = 0;
        paintHud();
        timer = setInterval(function () {
            seconds = Math.min(999, seconds + 1);
            paintHud();
        }, 1000);
    }

    function stopTimer() {
        if (timer) {
            clearInterval(timer);
            timer = null;
        }
    }

    /* ---------------- 渲染 ---------------- */

    function paint(i) {
        var t = tiles[i];
        var el = cells[i];

        if (!el) {
            return;
        }

        el.className = 'sw-tile';
        el.textContent = '';

        if (t.open && t.mine) {
            el.classList.add('is-open');

            if (t.boom) {
                el.classList.add('is-boom');
            }

            el.textContent = '💣';
            return;
        }

        if (t.open) {
            el.classList.add('is-open');

            if (t.around > 0) {
                el.setAttribute('data-n', String(t.around));
                el.textContent = String(t.around);
            } else {
                el.removeAttribute('data-n');
            }

            return;
        }

        el.removeAttribute('data-n');

        if (t.flag) {
            el.classList.add('is-flag');
            el.textContent = t.wrong ? '❌' : '🚩';
            return;
        }

        if (t.wrong) {
            el.classList.add('is-wrong');
        }
    }

    function paintHud() {
        if (minesEl) {
            minesEl.textContent = pad3(mineTotal - flags);
        }

        if (timeEl) {
            timeEl.textContent = pad3(seconds);
        }
    }

    function setFace(emoji) {
        if (faceEl) {
            faceEl.textContent = emoji;
        }
    }

    function paintZoom() {
        if (!zoomEl) {
            return;
        }

        var fit = view.s < 0.99;
        zoomEl.classList.toggle('is-on', fit);
        zoomEl.title = fit ? '当前：整盘视图，点一下回到 1x' : '放大视图，点一下看整盘';
    }

    function paintLevels() {
        if (!levelBox) {
            return;
        }

        Array.prototype.forEach.call(levelBox.querySelectorAll('[data-level]'), function (btn) {
            btn.classList.toggle('is-on', btn.getAttribute('data-level') === level);
        });
    }

    /* ---------------- 最佳成绩 ---------------- */

    function loadBest() {
        try {
            return JSON.parse(window.localStorage.getItem(BEST_KEY) || '{}') || {};
        } catch (e) {
            return {};
        }
    }

    function saveBest() {
        var all = loadBest();
        var old = all[level];

        if (!old || seconds < old) {
            all[level] = seconds;

            try {
                window.localStorage.setItem(BEST_KEY, JSON.stringify(all));
            } catch (e) {
                /* 存不了就算了 */
            }

            return true;
        }

        return false;
    }

    function paintBest() {
        var el = sheet && sheet.querySelector('[data-sw-best]');

        if (!el) {
            return;
        }

        var all = loadBest();
        var v = all[level];

        el.textContent = 'number' === typeof v ? '最佳 ' + v + ' 秒' : '';
    }

    /* ---------------- 事件 ---------------- */

    function cellIndex(node) {
        var el = node && node.closest ? node.closest('.sw-tile') : null;

        return el ? parseInt(el.getAttribute('data-i'), 10) : -1;
    }

    function onBoardClick(e) {
        /*
         * 刚才那一下是拖动/缩放，不是点按。浏览器在拖动后有时还会补一个 click，
         * 不拦住的话「想拖一下」会顺手挖开一格。
         */
        if (suppressClick) {
            suppressClick = false;
            return;
        }

        var i = cellIndex(e.target);

        if (i < 0) {
            return;
        }

        e.preventDefault();

        /* 长按已经插过旗了，这次点击别再挖开 */
        if (longFired) {
            longFired = false;
            return;
        }

        if (flagMode || e.shiftKey) {
            toggleFlag(i);
            return;
        }

        if (tiles[i].open && tiles[i].around > 0) {
            chordAt(i);
            return;
        }

        openAt(i);
    }

    function onContextMenu(e) {
        /*
         * 右键一律留在弹层内：document 上还挂着书签页的「新建文件夹 /
         * 添加书签」菜单。preventDefault 只挡浏览器原生菜单，挡不住冒泡，
         * 必须 stopPropagation。连落在棋盘空白处（i < 0）也要拦 ——
         * 那种情况以前既不 preventDefault 也不拦截，冒泡最干净。
         */
        e.stopPropagation();
        e.preventDefault();

        var i = cellIndex(e.target);

        if (i < 0) {
            return;
        }

        if (flagMode) {
            /* 标记模式下右键反过来就是挖开 */
            if (tiles[i].open) {
                chordAt(i);
            } else {
                openAt(i);
            }

            return;
        }

        toggleFlag(i);
    }

    /* 手机：长按 = 插旗 */
    function onPointerDown(e) {
        var i = cellIndex(e.target);

        if (i < 0 || 'mouse' === e.pointerType) {
            return;
        }

        longFired = false;
        pressAt = i;
        cells[i].classList.add('is-press');

        longTimer = setTimeout(function () {
            longFired = true;
            toggleFlag(pressAt);
            cells[pressAt] && cells[pressAt].classList.remove('is-press');
        }, 420);
    }

    function onPointerUp() {
        if (longTimer) {
            clearTimeout(longTimer);
            longTimer = null;
        }

        if (pressAt >= 0 && cells[pressAt]) {
            cells[pressAt].classList.remove('is-press');
        }

        pressAt = -1;
    }

    function onMouseDown(e) {
        var i = cellIndex(e.target);

        if (i < 0 || 0 !== e.button) {
            return;
        }

        if (!tiles[i].open) {
            cells[i].classList.add('is-press');
        }
    }

    function onMouseUp() {
        for (var i = 0; i < cells.length; i++) {
            if (cells[i].classList.contains('is-press')) {
                cells[i].classList.remove('is-press');
            }
        }
    }

    /* ---------------- 手势：单指平移 / 双指缩放 ---------------- */

    function ptrList() {
        var out = [];

        for (var id in ptrs) {
            if (Object.prototype.hasOwnProperty.call(ptrs, id)) {
                out.push(ptrs[id]);
            }
        }

        return out;
    }

    function dist(a, b) {
        var dx = a.x - b.x;
        var dy = a.y - b.y;

        return Math.sqrt(dx * dx + dy * dy) || 1;
    }

    function cancelLongPress() {
        if (longTimer) {
            clearTimeout(longTimer);
            longTimer = null;
        }

        if (pressAt >= 0 && cells[pressAt]) {
            cells[pressAt].classList.remove('is-press');
        }

        pressAt = -1;
    }

    function onWrapDown(e) {
        if ('mouse' === e.pointerType || !wrapEl) {
            return;
        }

        ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };

        var list = ptrList();

        if (1 === list.length) {
            /* 新手势开始，清掉上一次的「抑制点击」标记 */
            suppressClick = false;
            gest = { mode: 'maybe', x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
        } else if (2 === list.length) {
            /* 双指：这一下不是插旗，长按计时撤掉 */
            cancelLongPress();
            longFired = false;
            gest = {
                mode: 'pinch',
                dist: dist(list[0], list[1]),
                s0: view.s,
                cx: (list[0].x + list[1].x) / 2,
                cy: (list[0].y + list[1].y) / 2,
                vx: view.x,
                vy: view.y
            };
        }
    }

    function onWrapMove(e) {
        if (!wrapEl || !ptrs[e.pointerId]) {
            return;
        }

        ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };

        var list = ptrList();

        if (gest && 'pinch' === gest.mode && list.length >= 2) {
            var ratio = dist(list[0], list[1]) / gest.dist;
            var next = Math.min(3.2, Math.max(fitScale() * 0.98, gest.s0 * ratio));
            var rect = wrapEl.getBoundingClientRect();

            /* 以两指中点为锚点缩放：先把中点换算成棋盘坐标，再反推平移 */
            var ax = (gest.cx - rect.left - gest.vx) / gest.s0;
            var ay = (gest.cy - rect.top - gest.vy) / gest.s0;

            view.s = next;
            view.x = (list[0].x + list[1].x) / 2 - rect.left - ax * next;
            view.y = (list[0].y + list[1].y) / 2 - rect.top - ay * next;
            applyView();
            return;
        }

        if (!gest) {
            return;
        }

        if ('maybe' === gest.mode) {
            if (Math.abs(e.clientX - gest.x) > 8 || Math.abs(e.clientY - gest.y) > 8) {
                gest.mode = 'pan';
                /* 手指动了就不算长按，别一边拖一边插旗 */
                cancelLongPress();
                longFired = false;
            }
        }

        if ('pan' === gest.mode) {
            view.x = gest.vx + (e.clientX - gest.x);
            view.y = gest.vy + (e.clientY - gest.y);
            applyView();
        }
    }

    function onWrapUp(e) {
        if (!ptrs[e.pointerId]) {
            return;
        }

        delete ptrs[e.pointerId];

        if (gest && 'pan' === gest.mode) {
            suppressClick = true;
        }

        var list = ptrList();

        if (!list.length) {
            gest = null;
            return;
        }

        /* 双指松开一指：用剩下那根手指重新起手，避免突然跳到旧基准 */
        gest = { mode: 'maybe', x: list[0].x, y: list[0].y, vx: view.x, vy: view.y };
    }

    /* ---------------- 面板 ---------------- */

    function closeSheet() {
        stopTimer();

        if (sheet) {
            sheet.hidden = true;
        }
    }

    window.el9SweeperOpen = function () {
        if (!sheet) {
            return;
        }

        reset(level);
        sheet.hidden = false;
        /* 隐藏时量不到宽高，显示出来再按真实尺寸居中一次 */
        resetView();
        paintZoom();
        paintScrollHint();
        paintBest();
    };

    function init() {
        sheet = document.getElementById('sweeper-sheet');

        if (!sheet) {
            return;
        }

        boardEl = sheet.querySelector('[data-sw-board]');
        minesEl = sheet.querySelector('[data-sw-mines]');
        timeEl = sheet.querySelector('[data-sw-time]');
        faceEl = sheet.querySelector('[data-sw-face]');
        tipEl = sheet.querySelector('[data-sw-tip]');
        overEl = sheet.querySelector('[data-sw-over]');
        overTextEl = sheet.querySelector('[data-sw-over-text]');
        overSubEl = sheet.querySelector('[data-sw-over-sub]');
        flagModeEl = sheet.querySelector('[data-sw-flagmode]');
        zoomEl = sheet.querySelector('[data-sw-zoom]');
        levelBox = sheet.querySelector('[data-sw-levels]');
        wrapEl = sheet.querySelector('.sw-board-wrap');

        paintZoom();

        if (levelBox) {
            levelBox.addEventListener('click', function (e) {
                var btn = e.target.closest('[data-level]');

                if (!btn) {
                    return;
                }

                e.preventDefault();
                reset(btn.getAttribute('data-level'));
                paintBest();
            });
        }

        if (flagModeEl) {
            flagModeEl.addEventListener('click', function (e) {
                e.preventDefault();
                flagMode = !flagMode;
                flagModeEl.classList.toggle('is-on', flagMode);
                /* 手机上没有右键，文案写成「点按 / 长按」两种设备都说得通；
                   已经分出胜负时别把结果文案冲掉 */
                if ('win' !== state && 'dead' !== state) {
                    tipEl.textContent = flagMode
                        ? '标记模式：点一下插旗，再点取消'
                        : '点按挖开 · 长按插旗 · 点数字展开';
                }
                paintScrollHint();
            });
        }

        if (zoomEl) {
            zoomEl.addEventListener('click', function (e) {
                e.preventDefault();
                toggleFit();
            });
        }

        if (wrapEl) {
            wrapEl.addEventListener('pointerdown', onWrapDown);
            wrapEl.addEventListener('pointermove', onWrapMove);
            wrapEl.addEventListener('pointerup', onWrapUp);
            wrapEl.addEventListener('pointercancel', onWrapUp);
            wrapEl.addEventListener('pointerleave', onWrapUp);
        }

        /*
         * 转屏 / 窗口尺寸变了要重算格子。
         * 只改 CSS 变量，局面和计时都不动。
         */
        window.addEventListener('resize', function () {
            if (!sheet.hidden) {
                relayout();
                paintZoom();
            }
        });

        if (faceEl) {
            faceEl.addEventListener('click', function (e) {
                e.preventDefault();
                reset(null);
                paintBest();
            });
        }

        if (boardEl) {
            boardEl.addEventListener('click', onBoardClick);
            boardEl.addEventListener('contextmenu', onContextMenu);
            boardEl.addEventListener('dblclick', function (e) {
                var i = cellIndex(e.target);

                if (i >= 0 && tiles[i].open && tiles[i].around > 0) {
                    e.preventDefault();
                    chordAt(i);
                }
            });
            boardEl.addEventListener('mousedown', onMouseDown);
            boardEl.addEventListener('mouseup', onMouseUp);
            boardEl.addEventListener('pointerdown', onPointerDown);
            boardEl.addEventListener('pointerup', onPointerUp);
            boardEl.addEventListener('pointercancel', onPointerUp);
            boardEl.addEventListener('pointerleave', onPointerUp);
        }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-sweeper-close]')) {
                e.preventDefault();
                closeSheet();
                return;
            }

            if (e.target.closest('[data-sw-stats]')) {
                e.preventDefault();
                if (window.el9GameStats) {
                    window.el9GameStats.open('sweeper');
                }
                return;
            }

            if (e.target.closest('[data-sw-restart]')) {
                e.preventDefault();
                reset(null);
                paintBest();
            }
        });

        document.addEventListener('keydown', function (e) {
            if (!sheet.hidden && 'Escape' === e.key) {
                e.preventDefault();
                closeSheet();
            }
        });

        reset(level);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
