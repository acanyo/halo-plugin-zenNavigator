/*
 * 2048
 *
 * 规则移植自 gabrielecirulli/2048（MIT，© Gabriele Cirulli）：
 * 整盘一起挪 → 同值相撞翻倍（每块一步只合一次）→ 随机空位补新格。
 * 界面按我们的弹窗外壳重写，配色仍用原作那套米灰 + 橙红 + 金黄。
 */
(function () {
    'use strict';

    var SIZE = 4;
    var BEST_KEY = 'el9:2048:best';
    /* 滑动动画 100ms，合并处理等它走完 */
    var ANIM = 100;

    var sheet = null;
    var boardEl = null;
    var scoreEl = null;
    var bestEl = null;
    var hudEl = null;
    var overEl = null;
    var overTextEl = null;
    var overSubEl = null;

    var grid = [];
    var tiles = [];
    var score = 0;
    var best = 0;
    var over = false;
    var won = false;
    /* 到过 2048 之后玩家选了「继续挑战」，就别再弹胜利层 */
    var keepGoing = false;
    /* 一局只记一次战绩：达成 2048 记过之后，继续玩到没路走不再重复记 */
    var recorded = false;
    var busy = false;
    var pendingDir = null;

    var VECTORS = {
        up: { x: 0, y: -1 },
        down: { x: 0, y: 1 },
        left: { x: -1, y: 0 },
        right: { x: 1, y: 0 }
    };

    /* ---------------- 基础 ---------------- */

    function inBounds(x, y) {
        return x >= 0 && x < SIZE && y >= 0 && y < SIZE;
    }

    /* 位置一律用 calc 引用 CSS 变量，窗口缩放/手机上都不用重算像素 */
    function posText(x, y) {
        return 'translate(calc(var(--g2-cell) * ' + x + ' + var(--g2-gap) * ' + (x + 1) + '),'
            + ' calc(var(--g2-cell) * ' + y + ' + var(--g2-gap) * ' + (y + 1) + '))';
    }

    function paintTile(el, value) {
        el.setAttribute('data-v', value);
        el.setAttribute('data-len', String(value).length);
        el.setAttribute('data-big', value > 2048 ? '1' : '0');
        el.firstChild.textContent = value;
    }

    function makeTile(x, y, value, isNew) {
        var el = document.createElement('div');
        var inner = document.createElement('div');

        el.className = 'g2-tile';
        el.style.transform = posText(x, y);

        inner.className = 'g2-tile-in';
        el.appendChild(inner);
        paintTile(el, value);

        if (isNew) {
            el.classList.add('is-new');
        }

        boardEl.appendChild(el);

        var tile = { value: value, x: x, y: y, el: el, merged: false };

        tiles.push(tile);
        grid[x][y] = tile;

        return tile;
    }

    function emptyCells() {
        var out = [];

        for (var x = 0; x < SIZE; x++) {
            for (var y = 0; y < SIZE; y++) {
                if (!grid[x][y]) {
                    out.push({ x: x, y: y });
                }
            }
        }

        return out;
    }

    /* 九成 2、一成 4，跟原作一样 */
    function addRandomTile() {
        var cells = emptyCells();

        if (!cells.length) {
            return null;
        }

        var cell = cells[Math.floor(Math.random() * cells.length)];

        return makeTile(cell.x, cell.y, Math.random() < 0.9 ? 2 : 4, true);
    }

    /* ---------------- 移动 ---------------- */

    function traversals(vec) {
        var xs = [];
        var ys = [];

        for (var i = 0; i < SIZE; i++) {
            xs.push(i);
            ys.push(i);
        }

        /* 往右/往下走的时候要反着遍历，否则同一行里后块的合并会把前块堵死 */
        if (1 === vec.x) {
            xs.reverse();
        }

        if (1 === vec.y) {
            ys.reverse();
        }

        return { x: xs, y: ys };
    }

    function farthest(x, y, vec) {
        var px;
        var py;

        do {
            px = x;
            py = y;
            x += vec.x;
            y += vec.y;
        } while (inBounds(x, y) && !grid[x][y]);

        return { far: { x: px, y: py }, next: inBounds(x, y) ? grid[x][y] : null };
    }

    function movesAvailable() {
        if (emptyCells().length) {
            return true;
        }

        for (var x = 0; x < SIZE; x++) {
            for (var y = 0; y < SIZE; y++) {
                var v = grid[x][y].value;

                if ((x + 1 < SIZE && grid[x + 1][y].value === v)
                    || (y + 1 < SIZE && grid[x][y + 1].value === v)) {
                    return true;
                }
            }
        }

        return false;
    }

    function doMove(dir) {
        if (over || busy || !VECTORS[dir]) {
            return;
        }

        var vec = VECTORS[dir];
        var tr = traversals(vec);
        var merges = [];
        var moved = false;

        tiles.forEach(function (t) {
            t.merged = false;
        });

        tr.x.forEach(function (x) {
            tr.y.forEach(function (y) {
                var t = grid[x][y];

                if (!t) {
                    return;
                }

                var r = farthest(x, y, vec);
                var next = r.next;

                if (next && next.value === t.value && !next.merged && !t.merged) {
                    /* 合并：这块滑到目标位置后消失，值算到目标块上 */
                    grid[x][y] = null;
                    t.dead = true;
                    t.x = next.x;
                    t.y = next.y;
                    t.el.style.transform = posText(next.x, next.y);
                    next.merged = true;
                    merges.push({ from: t, to: next });
                    moved = true;
                } else if (r.far.x !== x || r.far.y !== y) {
                    grid[x][y] = null;
                    grid[r.far.x][r.far.y] = t;
                    t.x = r.far.x;
                    t.y = r.far.y;
                    t.el.style.transform = posText(t.x, t.y);
                    moved = true;
                }
            });
        });

        if (!moved) {
            return;
        }

        busy = true;

        window.setTimeout(function () {
            var gained = 0;

            merges.forEach(function (m) {
                if (m.from.el.parentNode) {
                    m.from.el.parentNode.removeChild(m.from.el);
                }

                var idx = tiles.indexOf(m.from);

                if (idx >= 0) {
                    tiles.splice(idx, 1);
                }

                m.to.value *= 2;
                paintTile(m.to.el, m.to.value);

                /* 先摘掉再加回，动画才能重放 */
                m.to.el.classList.remove('is-merged');
                void m.to.el.offsetWidth;
                m.to.el.classList.add('is-merged');

                gained += m.to.value;
            });

            if (gained) {
                score += gained;
                paintScore(gained);
            }

            addRandomTile();
            busy = false;
            checkState();

            if (pendingDir) {
                var d = pendingDir;

                pendingDir = null;
                doMove(d);
            }
        }, ANIM);
    }

    function requestMove(dir) {
        /* 动画中间按的键先存着，等这一手走完立刻接上，别把连按吞掉 */
        if (busy) {
            pendingDir = dir;
            return;
        }

        doMove(dir);
    }

    /* ---------------- 分数 ---------------- */

    function loadBest() {
        try {
            var v = parseInt(window.localStorage.getItem(BEST_KEY), 10);

            return isNaN(v) ? 0 : v;
        } catch (e) {
            return 0;
        }
    }

    function saveBest() {
        try {
            window.localStorage.setItem(BEST_KEY, String(best));
        } catch (e) {
            /* 隐私模式下写不进去，不影响玩 */
        }
    }

    function paintScore(gained) {
        scoreEl.textContent = score;

        if (score > best) {
            best = score;
            saveBest();
        }

        bestEl.textContent = best;

        if (!gained || !hudEl) {
            return;
        }

        var tip = document.createElement('span');

        tip.className = 'g2-gain';
        tip.textContent = '+' + gained;
        hudEl.appendChild(tip);
        window.setTimeout(function () {
            if (tip.parentNode) {
                tip.parentNode.removeChild(tip);
            }
        }, 720);
    }

    /* ---------------- 结束 / 胜利 ---------------- */

    function showOver(title, sub, keepable) {
        overTextEl.textContent = title;
        overSubEl.textContent = sub;

        var keep = overEl.querySelector('[data-g2-keep]');

        if (keep) {
            keep.hidden = !keepable;
        }

        overEl.hidden = false;
    }

    function hideOver() {
        overEl.hidden = true;
    }

    /* 一局收口：胜负、得分、本局最大方块一起记下来 */
    function recordOnce(isWin) {
        if (recorded) {
            return;
        }

        recorded = true;

        if (!window.el9GameStats) {
            return;
        }

        var top = 0;

        tiles.forEach(function (t) {
            top = Math.max(top, t.value || 0);
        });

        window.el9GameStats.record('game2048', {
            win: isWin,
            score: score,
            extra: JSON.stringify({ maxTile: top })
        });
    }

    function checkState() {
        if (!won && tiles.some(function (t) { return t.value >= 2048; })) {
            won = true;

            if (!keepGoing) {
                showOver('2048 到手！', '还能继续往上加', true);
            }

            recordOnce(true);
        }

        if (!movesAvailable()) {
            over = true;
            showOver('没有可走的了', '本局 ' + score + ' 分', false);
            recordOnce(false);
        }
    }

    /* ---------------- 开局 ---------------- */

    function newGame() {
        tiles.forEach(function (t) {
            if (t.el.parentNode) {
                t.el.parentNode.removeChild(t.el);
            }
        });

        grid = [];
        tiles = [];
        score = 0;
        over = false;
        won = false;
        keepGoing = false;
        recorded = false;
        busy = false;
        pendingDir = null;

        for (var x = 0; x < SIZE; x++) {
            grid.push([]);

            for (var y = 0; y < SIZE; y++) {
                grid[x].push(null);
            }
        }

        boardEl.querySelectorAll('.g2-tile').forEach(function (el) {
            el.remove();
        });

        hideOver();
        scoreEl.textContent = '0';
        bestEl.textContent = best;

        addRandomTile();
        addRandomTile();
    }

    /* ---------------- 输入 ---------------- */

    function onKey(e) {
        if (!sheet || sheet.hidden) {
            return;
        }

        var map = {
            ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
            w: 'up', s: 'down', a: 'left', d: 'right',
            W: 'up', S: 'down', A: 'left', D: 'right'
        };
        var dir = map[e.key];

        if (dir) {
            e.preventDefault();
            requestMove(dir);
        } else if ('Escape' === e.key) {
            e.preventDefault();
            closeSheet();
        }
    }

    function closeSheet() {
        if (sheet) {
            sheet.hidden = true;
        }
    }

    /* 手机/触控板：滑动方向就是移动方向 */
    function bindSwipe(el) {
        var sx = 0;
        var sy = 0;
        var tracking = false;

        el.addEventListener('pointerdown', function (e) {
            if (e.pointerType === 'mouse' && e.button !== 0) {
                return;
            }

            tracking = true;
            sx = e.clientX;
            sy = e.clientY;
        });

        /*
         * 松手监听挂在 window 上：鼠标按住拖出棋盘再松，pointerup 不会派发到 board，
         * 挂元素上就永远收不到（触控有隐式捕获，鼠标没有）。
         */
        window.addEventListener('pointerup', function (e) {
            if (!tracking) {
                return;
            }

            tracking = false;

            var dx = e.clientX - sx;
            var dy = e.clientY - sy;
            var ax = Math.abs(dx);
            var ay = Math.abs(dy);

            /* 太短当误触，别一碰就动 */
            if (Math.max(ax, ay) < 24) {
                return;
            }

            requestMove(ax > ay ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
        });

        window.addEventListener('pointercancel', function () {
            tracking = false;
        });
    }

    /* ---------------- 初始化 ---------------- */

    function init() {
        sheet = document.getElementById('game2048-sheet');

        if (!sheet) {
            return;
        }

        boardEl = sheet.querySelector('[data-g2-board]');
        scoreEl = sheet.querySelector('[data-g2-score]');
        bestEl = sheet.querySelector('[data-g2-best]');
        hudEl = sheet.querySelector('.g2-hud');
        overEl = sheet.querySelector('[data-g2-over]');
        overTextEl = sheet.querySelector('[data-g2-over-text]');
        overSubEl = sheet.querySelector('[data-g2-over-sub]');

        best = loadBest();

        /* 16 个凹槽，纯装饰 */
        for (var x = 0; x < SIZE; x++) {
            for (var y = 0; y < SIZE; y++) {
                var bg = document.createElement('div');

                bg.className = 'g2-cellbg';
                bg.style.transform = posText(x, y);
                boardEl.appendChild(bg);
            }
        }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-game2048-close]')) {
                e.preventDefault();
                closeSheet();
            }

            if (e.target.closest('[data-g2-new]')) {
                e.preventDefault();
                newGame();
            }

            if (e.target.closest('[data-g2-stats]')) {
                e.preventDefault();
                if (window.el9GameStats) {
                    window.el9GameStats.open('game2048');
                }
            }

            if (e.target.closest('[data-g2-keep]')) {
                e.preventDefault();
                keepGoing = true;
                hideOver();
            }

            if (e.target.closest('[data-g2-restart]')) {
                e.preventDefault();
                newGame();
            }
        });

        bindSwipe(boardEl);
        document.addEventListener('keydown', onKey);

        window.el9Game2048Open = function () {
            sheet.hidden = false;
            /* 第一次打开才发牌；关掉再进来接着上一局 */
            if (!tiles.length) {
                newGame();
            }
        };

        newGame();
    }

    if ('loading' === document.readyState) {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
