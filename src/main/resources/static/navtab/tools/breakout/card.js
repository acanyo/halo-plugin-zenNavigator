/*
 * 打砖块
 *
 * 玩法照 1976 年 Atari 的 Breakout / 1986 年 Taito 的 Arkanoid：
 * 挡板接球、球撞碎砖块、掉球扣命、清空一屏进下一关（球速按关递增）。
 * 画面按复古街机重画（黑底 + 扫描线 + 8-bit 纯色块 + 等宽字），
 * 代码全部本仓实现，不依赖任何库、不加载任何外部素材。
 *
 * 尺寸口径：物理量一律用 480×600 的「逻辑坐标」算，canvas 按容器等比缩放。
 * 这样手机和桌面上手感完全一致，改屏幕尺寸不用重算任何常量。
 */
(function () {
    'use strict';

    /* ---------------- 常量 ---------------- */

    var W = 480;
    var H = 600;

    var COLS = 8;
    var ROWS = 6;
    var BRICK_TOP = 52;
    var BRICK_H = 20;
    var BRICK_GAP = 5;
    var BRICK_PAD = 20;
    var BRICK_W = (W - BRICK_PAD * 2 - BRICK_GAP * (COLS - 1)) / COLS;

    var PADDLE_W = 84;
    var PADDLE_H = 12;
    var PADDLE_Y = H - 34;
    var PADDLE_SPEED = 430;

    var BALL_R = 7;
    var BALL_SPEED = 258;
    /* 每过一关速度乘这个数 —— 1.055 到第 8 关大概是 1.5 倍，再高手指跟不上 */
    var SPEED_STEP = 1.055;

    var LIVES = 3;

    /* 砖块按行配色与分值，沿用街机的「上贵下贱」 */
    var ROW_STYLE = [
        { color: '#ff4d5e', light: '#ff8a95', score: 7 },
        { color: '#ff9f43', light: '#ffc48a', score: 6 },
        { color: '#ffe066', light: '#fff0a3', score: 5 },
        { color: '#5cd85c', light: '#9ae89a', score: 4 },
        { color: '#4bb8ff', light: '#94d6ff', score: 3 },
        { color: '#c86bff', light: '#e3b0ff', score: 2 }
    ];

    var BEST_KEY = 'el9:breakout:best';

    /* ---------------- 状态 ---------------- */

    var sheet = null;
    var stage = null;
    var canvas = null;
    var ctx = null;

    var elScore = null;
    var elBest = null;
    var elLevel = null;
    var elLives = null;
    var overlay = null;
    var ovTitle = null;
    var ovSub = null;

    var state = 'ready';          /* ready 等发射 / run 进行中 / over 结束 */
    var bricks = [];

    /* 纯表现层的东西：碎块、飘字、关卡横幅。不参与碰撞，纯视觉 */
    var shards = [];
    var floats = [];
    var banner = null;
    var paddle = { x: W / 2 };
    var ball = { x: W / 2, y: 0, vx: 0, vy: 0 };
    var score = 0;
    var best = 0;
    var level = 1;
    var lives = LIVES;
    var keys = { left: false, right: false };

    var raf = 0;
    var lastTime = 0;
    var scale = 1;
    /* 一局只上报一次战绩 */
    var recorded = false;

    /* ---------------- 工具 ---------------- */

    function clamp(v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function readBest() {
        try {
            return parseInt(localStorage.getItem(BEST_KEY), 10) || 0;
        } catch (e) {
            /* 隐私模式下读不到就当没有 */
            return 0;
        }
    }

    function writeBest(v) {
        try {
            localStorage.setItem(BEST_KEY, String(v));
        } catch (e) {
            /* 写不进就算了，不能把游戏弄崩 */
        }
    }

    function rand(a, b) {
        return a + Math.random() * (b - a);
    }

    /* ---------------- 尺寸自适应 ---------------- */

    /*
     * 只在这里碰真实像素：把逻辑画布等比塞进 stage，多出来的留黑边（街机机台那圈）。
     * DPR 最多取 2 —— 3 倍屏上再往上堆只会白烧 GPU，像素画也看不出区别。
     */
    function fit() {
        if (!stage || !canvas || !ctx) {
            return;
        }

        var cs = window.getComputedStyle(stage);
        var availW = stage.clientWidth
            - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
        var availH = stage.clientHeight
            - parseFloat(cs.paddingTop || 0) - parseFloat(cs.paddingBottom || 0);

        /* 弹窗刚显示时可能还没布局，下一帧再量 */
        if (!(availW > 40) || !(availH > 40)) {
            window.requestAnimationFrame(fit);
            return;
        }

        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        /* 1.6 倍是上限：再大就是一格砖占满半个屏幕，反而难看 */
        scale = Math.min(availW / W, availH / H, 1.6);

        canvas.style.width = Math.round(W * scale) + 'px';
        canvas.style.height = Math.round(H * scale) + 'px';

        /* 改 width/height 会重置 2d 上下文状态，所以 setTransform 必须放在后面 */
        canvas.width = Math.round(W * scale * dpr);
        canvas.height = Math.round(H * scale * dpr);

        ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
        ctx.imageSmoothingEnabled = false;

        draw();
    }

    /* ---------------- 开局 / 关卡 ---------------- */

    function buildBricks() {
        bricks = [];

        for (var r = 0; r < ROWS; r++) {
            for (var c = 0; c < COLS; c++) {
                /*
                 * 第 3 关起，四分之一的砖变成「硬砖」，要敲两下。
                 * 这是 Arkanoid 那套经典机制里最省事也最能改节奏的一个：
                 * 不用加新控件，只是让后半程不能一路平推。
                 */
                var hard = level >= 3 && Math.random() < 0.25;

                bricks.push({
                    x: BRICK_PAD + c * (BRICK_W + BRICK_GAP),
                    y: BRICK_TOP + r * (BRICK_H + BRICK_GAP),
                    w: BRICK_W,
                    h: BRICK_H,
                    color: ROW_STYLE[r].color,
                    light: ROW_STYLE[r].light,
                    score: ROW_STYLE[r].score,
                    /* hp = 0 才算碎；硬砖先挨一下 */
                    hp: hard ? 2 : 1,
                    max: hard ? 2 : 1
                });
            }
        }
    }

    function ballSpeed() {
        return BALL_SPEED * Math.pow(SPEED_STEP, level - 1);
    }

    /* 球回挡板上待发射 */
    function resetBall() {
        ball.x = paddle.x;
        ball.y = PADDLE_Y - BALL_R - 2;
        ball.vx = 0;
        ball.vy = 0;
        state = 'ready';
    }

    /* 发射：与竖直方向偏 30~55 度，左右随机，别每一把都一个角度 */
    function launch() {
        if ('ready' !== state) {
            return;
        }

        var speed = ballSpeed();
        var ang = rand(30, 55) * Math.PI / 180;
        var dir = Math.random() < 0.5 ? -1 : 1;

        ball.vx = dir * Math.sin(ang) * speed;
        ball.vy = -Math.cos(ang) * speed;
        state = 'run';
    }

    function newGame() {
        score = 0;
        level = 1;
        lives = LIVES;
        recorded = false;
        paddle.x = W / 2;

        /* 上一局残留的碎块 / 飘字别带进新局 */
        shards = [];
        floats = [];
        banner = null;

        buildBricks();
        resetBall();
        hideOverlay();
        updateHud();
        startLoop();
    }

    function nextLevel() {
        /* 清屏奖励：剩下几条命就按命数给，鼓励稳着打而不是抢分 */
        var bonus = lives * 20;

        score += bonus;

        floats.push({
            x: W / 2,
            y: H / 2 - 50,
            text: '通关 +' + bonus,
            color: '#7fe3c8',
            t: 0,
            big: true
        });

        level++;
        banner = { text: '第 ' + level + ' 关', t: 0 };

        paddle.x = W / 2;
        buildBricks();
        resetBall();
        updateHud();
    }

    /* ---------------- HUD ---------------- */

    function updateHud() {
        if (elScore) { elScore.textContent = String(score); }
        if (elLevel) { elLevel.textContent = String(level); }
        if (elLives) { elLives.textContent = String(lives); }

        if (score > best) {
            best = score;
            writeBest(best);
        }

        if (elBest) { elBest.textContent = String(best); }
    }

    function showOverlay(title, sub) {
        if (!overlay) {
            return;
        }

        ovTitle.textContent = title;
        ovSub.textContent = sub;
        overlay.hidden = false;
    }

    function hideOverlay() {
        if (overlay) {
            overlay.hidden = true;
        }
    }

    /* ---------------- 战绩 ---------------- */

    function recordGame() {
        if (recorded) {
            return;
        }

        recorded = true;

        if (!window.el9GameStats) {
            return;
        }

        window.el9GameStats.record('breakout', {
            win: 0,
            score: score,
            extra: JSON.stringify({ level: level })
        });
    }

    /* ---------------- 判定 ---------------- */

    function circleHitsRect(cx, cy, r, b) {
        var nx = clamp(cx, b.x, b.x + b.w);
        var ny = clamp(cy, b.y, b.y + b.h);
        var dx = cx - nx;
        var dy = cy - ny;

        return dx * dx + dy * dy < r * r;
    }

    /*
     * 按移动轴分开判定：先在 X 轴上走、撞了就把 vx 反向，再在 Y 轴上走。
     * 一次只碎一块并立刻 return —— 经典 Breakout 就是一球一块，
     * 顺带避免「一帧连穿三块」把球卡在砖堆里。
     */
    function hitBricks(onXAxis) {
        for (var i = 0; i < bricks.length; i++) {
            var b = bricks[i];

            if (b.hp <= 0 || !circleHitsRect(ball.x, ball.y, BALL_R, b)) {
                continue;
            }

            /* 先反弹：硬砖没碎也要弹回来，不然球会从砖里穿过去 */
            if (onXAxis) {
                ball.vx = -ball.vx;
            } else {
                ball.vy = -ball.vy;
            }

            b.hp--;

            /* 硬砖第一下：只闪一下，不给分 */
            if (b.hp > 0) {
                b.shake = 0.14;
                return;
            }

            score += b.score;
            updateHud();

            addShards(b);
            floats.push({
                x: b.x + b.w / 2,
                y: b.y + b.h / 2,
                text: '+' + b.score,
                color: '#ffe066',
                t: 0
            });

            if (!bricks.some(function (x) { return x.hp > 0; })) {
                nextLevel();
            }

            return;
        }
    }

    /* 一块砖碎成 6 个小方块往外飞，纯装饰，不参与任何判定 */
    function addShards(b) {
        for (var i = 0; i < 6; i++) {
            shards.push({
                x: b.x + (i % 3) * (b.w / 3),
                y: b.y + Math.floor(i / 3) * (b.h / 2),
                w: b.w / 3 - 2,
                h: b.h / 2 - 2,
                vx: (Math.random() - 0.5) * 210,
                vy: -60 - Math.random() * 150,
                color: b.color,
                t: 0
            });
        }
    }

    function bounceOffPaddle() {
        /* 打板的位置决定反射角：正中竖直向上，越靠边越斜，最大 60 度 */
        var rel = clamp((ball.x - paddle.x) / (PADDLE_W / 2), -1, 1);
        var speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy) || ballSpeed();
        var ang = rel * (Math.PI / 3);

        ball.vx = Math.sin(ang) * speed;
        ball.vy = -Math.abs(Math.cos(ang) * speed);
    }

    function loseLife() {
        lives--;
        updateHud();

        if (lives <= 0) {
            state = 'over';
            recordGame();
            showOverlay('游戏结束', '本局 ' + score + ' 分 · 第 ' + level + ' 关');
            return;
        }

        resetBall();
    }

    /* ---------------- 每帧更新 ---------------- */

    /* 纯视觉动画的计时：跟游戏状态无关，ready / over 时也要继续走 */
    function tickFx(dt) {
        var i;

        for (i = shards.length - 1; i >= 0; i--) {
            shards[i].t += dt;

            if (shards[i].t > 0.36) {
                shards.splice(i, 1);
            }
        }

        for (i = floats.length - 1; i >= 0; i--) {
            floats[i].t += dt;

            if (floats[i].t > 0.8) {
                floats.splice(i, 1);
            }
        }

        if (banner) {
            banner.t += dt;

            if (banner.t > 1.2) {
                banner = null;
            }
        }

        for (i = 0; i < bricks.length; i++) {
            if (bricks[i].shake > 0) {
                bricks[i].shake = Math.max(0, bricks[i].shake - dt);
            }
        }
    }

    function update(dt) {
        tickFx(dt);

        /* 键盘左右移挡板；指针控制走 pointermove，两者互不冲突 */
        var move = 0;

        if (keys.left) { move -= 1; }
        if (keys.right) { move += 1; }

        if (move) {
            paddle.x = clamp(
                paddle.x + move * PADDLE_SPEED * dt,
                PADDLE_W / 2,
                W - PADDLE_W / 2
            );
        }

        if ('ready' === state) {
            ball.x = paddle.x;
            ball.y = PADDLE_Y - BALL_R - 2;
            return;
        }

        if ('run' !== state) {
            return;
        }

        /* --- X 轴 --- */
        ball.x += ball.vx * dt;

        if (ball.x - BALL_R < 0) {
            ball.x = BALL_R;
            ball.vx = Math.abs(ball.vx);
        } else if (ball.x + BALL_R > W) {
            ball.x = W - BALL_R;
            ball.vx = -Math.abs(ball.vx);
        }

        hitBricks(true);

        /* 碎完最后一块会立刻 nextLevel()，这一帧的 Y 轴就别再算了 */
        if ('run' !== state) {
            return;
        }

        /* --- Y 轴 --- */
        ball.y += ball.vy * dt;

        if (ball.y - BALL_R < 0) {
            ball.y = BALL_R;
            ball.vy = Math.abs(ball.vy);
        }

        hitBricks(false);

        if ('run' !== state) {
            return;
        }

        /* --- 挡板 --- */
        if (ball.vy > 0
            && ball.y + BALL_R >= PADDLE_Y
            && ball.y - BALL_R <= PADDLE_Y + PADDLE_H
            && ball.x >= paddle.x - PADDLE_W / 2 - BALL_R
            && ball.x <= paddle.x + PADDLE_W / 2 + BALL_R) {
            ball.y = PADDLE_Y - BALL_R;
            bounceOffPaddle();
        }

        /* --- 掉出底边 --- */
        if (ball.y - BALL_R > H) {
            loseLife();
        }
    }

    /* ---------------- 绘制 ---------------- */

    function drawScanlines() {
        /* 每 3px 一条极淡的横线，凑出老 CRT 的味道；不压在文字上，只铺台面 */
        ctx.fillStyle = 'rgba(255, 255, 255, .022)';

        for (var y = 0; y < H; y += 3) {
            ctx.fillRect(0, y, W, 1);
        }
    }

    function drawBricks() {
        for (var i = 0; i < bricks.length; i++) {
            var b = bricks[i];

            if (b.hp <= 0) {
                continue;
            }

            /* 挨了打还没碎的硬砖左右抖一下，让人知道「这一块得再来一下」 */
            var dx = 0;

            if (b.shake > 0) {
                dx = Math.sin(b.shake * 90) * 1.6;
            }

            var x = b.x + dx;

            /* 主体 + 顶部一道亮边 + 底部一道暗边，纯色块做出「厚度」 */
            ctx.fillStyle = b.color;
            ctx.fillRect(x, b.y, b.w, b.h);

            ctx.fillStyle = b.light;
            ctx.fillRect(x, b.y, b.w, 2);

            ctx.fillStyle = 'rgba(0, 0, 0, .28)';
            ctx.fillRect(x, b.y + b.h - 2, b.w, 2);

            /* 硬砖再压一圈内框，颜色不变但一眼能认出「这块厚」 */
            if (b.max > 1) {
                ctx.strokeStyle = 'rgba(255, 255, 255, .55)';
                ctx.lineWidth = 1;
                ctx.strokeRect(x + 2.5, b.y + 2.5, b.w - 5, b.h - 5);
            }
        }
    }

    function drawShards() {
        for (var i = 0; i < shards.length; i++) {
            var s = shards[i];
            var k = s.t / 0.36;

            ctx.globalAlpha = Math.max(0, 1 - k);
            ctx.fillStyle = s.color;
            ctx.fillRect(s.x + s.vx * s.t, s.y + s.vy * s.t + 520 * s.t * s.t, s.w, s.h);
        }

        ctx.globalAlpha = 1;
    }

    function drawFloats() {
        ctx.textAlign = 'center';

        for (var i = 0; i < floats.length; i++) {
            var f = floats[i];
            var k = f.t / 0.8;

            ctx.globalAlpha = Math.max(0, 1 - k);
            ctx.fillStyle = f.color;
            ctx.font = (f.big ? 'bold 18px ' : 'bold 13px ')
                + 'ui-monospace, Menlo, Consolas, monospace';
            ctx.fillText(f.text, f.x, f.y - f.t * 42);
        }

        ctx.globalAlpha = 1;
    }

    function drawBanner() {
        if (!banner) {
            return;
        }

        /* 0.2s 淡入，之后淡出，总共 1.2s */
        var k = banner.t;
        var alpha = k < 0.2 ? k / 0.2 : Math.max(0, 1 - (k - 0.2) / 1);

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#7fe3c8';
        ctx.font = 'bold 24px ui-monospace, Menlo, Consolas, monospace';
        ctx.fillText(banner.text, W / 2, H / 2 - 20);
        ctx.restore();
    }

    function drawPaddle() {
        var x = paddle.x - PADDLE_W / 2;

        ctx.fillStyle = '#7fe3c8';
        ctx.fillRect(x, PADDLE_Y, PADDLE_W, PADDLE_H);

        /* 顶面高光，像素风的「立体」就靠这一条 */
        ctx.fillStyle = '#c8fff0';
        ctx.fillRect(x, PADDLE_Y, PADDLE_W, 3);

        ctx.fillStyle = 'rgba(0, 0, 0, .3)';
        ctx.fillRect(x, PADDLE_Y + PADDLE_H - 2, PADDLE_W, 2);
    }

    function drawBall() {
        var s = BALL_R * 2;

        /* 方块球（不是圆）—— 像素风里圆球会显得很突兀 */
        ctx.fillStyle = '#f2f7ff';
        ctx.fillRect(Math.round(ball.x - BALL_R), Math.round(ball.y - BALL_R), s, s);

        /* 待发射时闪一下，提示可以点了 */
        if ('ready' === state) {
            var blink = 0.45 + 0.55 * Math.abs(Math.sin(performance.now() / 260));
            ctx.fillStyle = 'rgba(127, 227, 200, ' + blink.toFixed(3) + ')';
            ctx.fillRect(Math.round(ball.x - BALL_R) - 2, Math.round(ball.y - BALL_R) - 2, s + 4, s + 4);
            ctx.fillStyle = '#f2f7ff';
            ctx.fillRect(Math.round(ball.x - BALL_R), Math.round(ball.y - BALL_R), s, s);
        }
    }

    function drawHint() {
        if ('ready' !== state) {
            return;
        }

        ctx.save();
        ctx.fillStyle = 'rgba(147, 164, 186, .9)';
        ctx.font = '11px ui-monospace, Menlo, Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.letterSpacing = '0.12em';
        ctx.fillText('点击 / 空格 发射', W / 2, PADDLE_Y - 44);
        ctx.restore();
    }

    function draw() {
        if (!ctx) {
            return;
        }

        ctx.fillStyle = '#070a10';
        ctx.fillRect(0, 0, W, H);

        /* 台面比外框亮一点点，看着像「屏幕」 */
        ctx.fillStyle = '#0b1018';
        ctx.fillRect(6, 6, W - 12, H - 12);

        drawScanlines();
        drawBricks();
        drawShards();
        drawPaddle();
        drawBall();
        drawHint();
        drawFloats();
        drawBanner();

        /* 左右墙线，给球一个可预期的边界 */
        ctx.fillStyle = 'rgba(127, 227, 200, .18)';
        ctx.fillRect(6, 6, 1, H - 12);
        ctx.fillRect(W - 7, 6, 1, H - 12);
    }

    /* ---------------- 主循环 ---------------- */

    function loop(t) {
        raf = 0;

        if (!sheet || sheet.hidden) {
            return;
        }

        if (!lastTime) {
            lastTime = t;
        }

        /* 切标签页回来 dt 会很大，夹一下，别让球一帧跳出屏幕 */
        var dt = Math.min((t - lastTime) / 1000, 0.034);
        lastTime = t;

        update(dt);
        draw();

        raf = window.requestAnimationFrame(loop);
    }

    function startLoop() {
        if (!raf) {
            lastTime = 0;
            raf = window.requestAnimationFrame(loop);
        }
    }

    function stopLoop() {
        if (raf) {
            window.cancelAnimationFrame(raf);
            raf = 0;
        }
    }

    /* ---------------- 输入 ---------------- */

    function movePaddleTo(clientX) {
        var rect = canvas.getBoundingClientRect();

        if (!rect.width) {
            return;
        }

        var x = (clientX - rect.left) * (W / rect.width);
        paddle.x = clamp(x, PADDLE_W / 2, W - PADDLE_W / 2);
    }

    /*
     * 方向键必须抢在页面之前处理。
     *
     * 监听挂在 document 的「捕获阶段」：/nav 本身是个可滚动的网格，
     * 冒泡阶段拦的话，有的路径上浏览器已经先滚了一段，画面跟着上下窜。
     * 捕获 + preventDefault + stopPropagation 三件套才算按死。
     *
     * 唯一的例外是正在输入框里（搜索框、备注）：那时 ←→ 是移光标，
     * 不能抢 —— 这条跟弹层「不抢快捷键」的老口径一致。
     */
    function onKeyDown(e) {
        if (!sheet || sheet.hidden) {
            return;
        }

        var el = document.activeElement;

        if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) {
            return;
        }

        var k = e.key;

        if ('ArrowLeft' === k || 'a' === k || 'A' === k) {
            keys.left = true;
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        if ('ArrowRight' === k || 'd' === k || 'D' === k) {
            keys.right = true;
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        /* 上下键对打砖块没用，但也不能让背景页面滚起来 */
        if ('ArrowUp' === k || 'ArrowDown' === k) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        if (' ' === k || 'Spacebar' === k) {
            e.preventDefault();
            e.stopPropagation();

            if ('ready' === state) {
                launch();
            } else if ('over' === state) {
                newGame();
            }

            return;
        }

        if ('Escape' === k) {
            close();
        }
    }

    function onKeyUp(e) {
        var k = e.key;

        if ('ArrowLeft' === k || 'a' === k || 'A' === k) {
            keys.left = false;
        } else if ('ArrowRight' === k || 'd' === k || 'D' === k) {
            keys.right = false;
        }
    }

    /* ---------------- 打开 / 关闭 ---------------- */

    function close() {
        if (!sheet) {
            return;
        }

        sheet.hidden = true;
        keys.left = false;
        keys.right = false;
        stopLoop();

        if (canvas && canvas.blur) {
            canvas.blur();
        }
    }

    /* ---------------- 初始化 ---------------- */

    function init() {
        sheet = document.getElementById('breakout-sheet');

        if (!sheet) {
            return;
        }

        stage = sheet.querySelector('[data-bk-stage]');
        canvas = sheet.querySelector('[data-bk-canvas]');
        overlay = sheet.querySelector('[data-bk-overlay]');
        ovTitle = sheet.querySelector('[data-bk-ov-title]');
        ovSub = sheet.querySelector('[data-bk-ov-sub]');
        elScore = sheet.querySelector('[data-bk-score]');
        elBest = sheet.querySelector('[data-bk-best]');
        elLevel = sheet.querySelector('[data-bk-level]');
        elLives = sheet.querySelector('[data-bk-lives]');

        if (!canvas || !canvas.getContext) {
            return;
        }

        ctx = canvas.getContext('2d');

        best = readBest();

        if (elBest) {
            elBest.textContent = String(best);
        }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-breakout-close]')) {
                e.preventDefault();
                close();
                return;
            }

            if (e.target.closest('[data-bk-new]')) {
                e.preventDefault();
                newGame();
                return;
            }

            if (e.target.closest('[data-bk-restart]')) {
                e.preventDefault();
                newGame();
                return;
            }

            if (e.target.closest('[data-bk-stats]')) {
                e.preventDefault();
                if (window.el9GameStats) {
                    window.el9GameStats.open('breakout');
                }
            }
        });

        canvas.addEventListener('pointermove', function (e) {
            movePaddleTo(e.clientX);
        });

        canvas.addEventListener('pointerdown', function (e) {
            e.preventDefault();
            movePaddleTo(e.clientX);

            if ('ready' === state) {
                launch();
            } else if ('over' === state) {
                newGame();
            }
        });

        /* true = 捕获阶段，见 onKeyDown 上面那段注释 */
        document.addEventListener('keydown', onKeyDown, true);
        document.addEventListener('keyup', onKeyUp);

        /* 弹窗尺寸变了（旋转屏幕 / 拉伸窗口 / 手机上收起地址栏）就重新量 */
        if (window.ResizeObserver) {
            new ResizeObserver(function () {
                if (!sheet.hidden) {
                    fit();
                }
            }).observe(stage);
        } else {
            window.addEventListener('resize', function () {
                if (!sheet.hidden) {
                    fit();
                }
            });
        }

        buildBricks();
        resetBall();

        window.el9BreakoutOpen = function () {
            sheet.hidden = false;
            fit();
            startLoop();

            /* 焦点收进 canvas：键盘事件的作用域就落在弹窗里，不跟页面抢 */
            if (canvas.focus) {
                canvas.focus({ preventScroll: true });
            }
        };

        window.el9BreakoutClose = close;
    }

    if ('loading' === document.readyState) {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
