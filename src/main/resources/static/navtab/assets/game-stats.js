/**
 * 游戏战绩（1.6.48）
 *
 * 扫雷 / 2048 共用一份存储和一套面板。localStorage 是主存储（游客也能记），
 * 登录用户额外把每局推一份到 navtab_game_stats，换设备能接着看，
 * 也为以后跟博客联动留了结构化数据。
 *
 * 安全口径沿用 1.6.47 的审计结论：localStorage 同源可写，所有从里面读出来的
 * 字段一律先 normalize 再 esc，绝不把原始值拼进 innerHTML。
 */
(function () {
    'use strict';

    var KEY       = 'navtab:game-stats:v1';
    var QUEUE_KEY = 'navtab:game-stats:pending';
    var MAX       = 500;

    var body   = document.body;
    var api    = body.getAttribute('data-sort-url') || '';
    var token  = body.getAttribute('data-sort-token') || '';
    var logged = '' !== token;

    var GAMES = {
        sweeper:  { name: '扫雷', modes: ['初级', '中级', '高级'], metric: '用时' },
        game2048: { name: '2048', modes: [], metric: '得分' },
        /* 打砖块是无限关卡，没有「通关」这回事，所以不显示胜负 */
        breakout: { name: '打砖块', modes: [], metric: '得分', noWin: true },
    };

    /* ---------------- 存储 ---------------- */

    function rawRead(key) {
        try {
            var v = JSON.parse(localStorage.getItem(key) || '[]');
            return Array.isArray(v) ? v : [];
        } catch (e) {
            return [];
        }
    }

    function rawWrite(key, rows) {
        try {
            localStorage.setItem(key, JSON.stringify(rows));
        } catch (e) {
            /* 隐私模式 / 配额满：本机记不上就算了，不能把游戏本身弄崩 */
        }
    }

    /** 所有外部数据（本地缓存 + 服务端返回）都过这一层，别信任何字段 */
    function normalize(r) {
        if (!r || 'object' !== typeof r) {
            return null;
        }

        var game = String(r.game || '');

        if (!GAMES[game] || !/^[A-Za-z0-9_-]{1,40}$/.test(String(r.rid || ''))) {
            return null;
        }

        return {
            rid:      String(r.rid),
            game:     game,
            mode:     String(r.mode || '').slice(0, 24),
            win:      r.win ? 1 : 0,
            duration: Math.max(0, Math.min(86400, parseInt(r.duration, 10) || 0)),
            score:    Math.max(0, Math.min(99999999, parseInt(r.score, 10) || 0)),
            extra:    String(r.extra || '').slice(0, 500),
            at:       Math.max(0, parseInt(r.at, 10) || 0)
        };
    }

    function read() {
        var out = [];

        rawRead(KEY).forEach(function (r) {
            var n = normalize(r);
            if (n) { out.push(n); }
        });

        return out;
    }

    function esc(s) {
        return String(null === s || undefined === s ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    /* ---------------- 服务端同步 ---------------- */

    function queue(row) {
        var q = rawRead(QUEUE_KEY);
        q.push(row);

        if (q.length > 200) {
            q = q.slice(-200);
        }

        rawWrite(QUEUE_KEY, q);
    }

    var flushing = false;

    function flush() {
        if (!logged || flushing || '' === api) {
            return;
        }

        var q = rawRead(QUEUE_KEY);

        if (!q.length) {
            return;
        }

        flushing = true;

        var batch = q.slice(0, 20);
        var data  = new FormData();

        data.append('action', 'game-stats-save');
        data.append('token', token);
        data.append('rows', JSON.stringify(batch));

        fetch(api, { method: 'POST', body: data, credentials: 'same-origin' })
            .then(function (r) { return r.json(); })
            .then(function (res) {
                flushing = false;

                /* 后端「令牌无效」也是 HTTP 200，只看网络成功会把没存当成存了 */
                if (!res || 1 !== res.code) {
                    return;
                }

                var sent = Object.create(null);
                batch.forEach(function (b) { sent[b.rid] = 1; });

                var left = rawRead(QUEUE_KEY).filter(function (x) {
                    return !sent[x.rid];
                });

                rawWrite(QUEUE_KEY, left);

                if (left.length) {
                    flush();
                }
            })
            .catch(function () { flushing = false; });
    }

    /** 打开面板时拉一次服务端，按 rid 合并进本机（双方都没有的才补） */
    function sync(done) {
        if (!logged || '' === api) {
            if (done) { done(); }
            return;
        }

        var data = new FormData();
        data.append('action', 'game-stats-list');
        data.append('token', token);

        fetch(api, { method: 'POST', body: data, credentials: 'same-origin' })
            .then(function (r) { return r.json(); })
            .then(function (res) {
                if (res && 1 === res.code && Array.isArray(res.items)) {
                    var rows = read();
                    var seen = Object.create(null);

                    rows.forEach(function (r) { seen[r.rid] = 1; });

                    res.items.forEach(function (r) {
                        var n = normalize(r);
                        if (n && !seen[n.rid]) {
                            rows.push(n);
                            seen[n.rid] = 1;
                        }
                    });

                    rows.sort(function (a, b) { return a.at - b.at; });
                    rawWrite(KEY, rows.slice(-MAX));
                }

                if (done) { done(); }
            })
            .catch(function () { if (done) { done(); } });
    }

    /* ---------------- 记一局 ---------------- */

    function record(game, payload) {
        if (!GAMES[game]) {
            return null;
        }

        var p = payload || {};
        var row = {
            rid:      'g' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
            game:     game,
            mode:     String(p.mode || '').slice(0, 24),
            win:      p.win ? 1 : 0,
            duration: Math.max(0, Math.min(86400, parseInt(p.duration, 10) || 0)),
            score:    Math.max(0, Math.min(99999999, parseInt(p.score, 10) || 0)),
            extra:    String(p.extra || '').slice(0, 500),
            at:       Math.floor(Date.now() / 1000)
        };

        var rows = read();
        rows.push(row);
        rawWrite(KEY, rows.slice(-MAX));

        if (logged) {
            queue(row);
            flush();
        }

        return row;
    }

    /* ---------------- 汇总 ---------------- */

    function summary(game) {
        var list  = read().filter(function (r) { return r.game === game; });
        var total = list.length;
        var wins  = list.filter(function (r) { return r.win; }).length;
        var modes = [];
        var bestScore = 0;
        var maxTile   = 0;
        var reached   = 0;
        var sumScore  = 0;
        var bestLevel = 0;

        GAMES[game].modes.forEach(function (name) {
            var sub = list.filter(function (r) { return r.mode === name; });
            var w   = sub.filter(function (r) { return r.win; }).length;
            var times = sub.filter(function (r) { return r.win && r.duration > 0; })
                .map(function (r) { return r.duration; });

            modes.push({
                name: name,
                total: sub.length,
                wins: w,
                rate: sub.length ? Math.round(w * 100 / sub.length) : 0,
                best: times.length ? Math.min.apply(null, times) : null
            });
        });

        list.forEach(function (r) {
            /* 每个游戏都有「分」这个概念，最高分和累计分统一算 */
            bestScore = Math.max(bestScore, r.score);
            sumScore += r.score;

            if ('game2048' === game && r.win) {
                reached++;
            }

            try {
                var ex = JSON.parse(r.extra || '{}');
                maxTile = Math.max(maxTile, parseInt(ex.maxTile || ex.bv3, 10) || 0);
                /* 打砖块把过关数记在 extra.level */
                bestLevel = Math.max(bestLevel, parseInt(ex.level, 10) || 0);
            } catch (e) {
                /* extra 是可选的附加信息，坏掉不影响主统计 */
            }
        });

        return {
            total: total,
            wins: wins,
            rate: total ? Math.round(wins * 100 / total) : 0,
            modes: modes,
            bestScore: bestScore,
            sumScore: sumScore,
            bestLevel: bestLevel,
            maxTile: maxTile,
            reached: reached,
            recent: list.slice(-10).reverse()
        };
    }

    /* ---------------- 面板 ---------------- */

    function fmtTime(at) {
        if (!at) { return '—'; }

        var d = new Date(at * 1000);
        var p = function (n) { return n < 10 ? '0' + n : String(n); };

        return (d.getMonth() + 1) + '/' + d.getDate() + ' '
            + p(d.getHours()) + ':' + p(d.getMinutes());
    }

    function kpi(label, value) {
        return '<div class="gs-kpi"><span class="gs-kpi-v">' + esc(value)
            + '</span><span class="gs-kpi-l">' + esc(label) + '</span></div>';
    }

    /* 累计区按游戏分派：2048 看方块，打砖块看关卡 */
    function totalsHtml(game, s) {
        if ('game2048' === game) {
            return kpi('最高得分', s.bestScore) + kpi('达成 2048', s.reached + ' 次')
                + kpi('最大方块', s.maxTile || '—');
        }

        if ('breakout' === game) {
            return kpi('最高得分', s.bestScore) + kpi('累计得分', s.sumScore)
                + kpi('最高关卡', s.bestLevel || '—');
        }

        return kpi('最高得分', s.bestScore);
    }

    function bodyHtml(game, s) {
        var cfg  = GAMES[game];
        var unit = cfg.unit || '分';
        var html = '<div class="gs-kpis">';

        /*
         * 没有胜负概念的游戏（打砖块）别摆「胜利 / 胜率」——
         * 胜率恒为 0% 只会让人以为自己从没玩好。
         */
        if (cfg.noWin) {
            var avgAll = s.total ? Math.round(s.sumScore / s.total) : 0;

            html += kpi('总场次', s.total) + kpi('最高', s.bestScore + ' ' + unit)
                + kpi('平均', avgAll + ' ' + unit);
        } else {
            html += kpi('总场次', s.total) + kpi('胜利', s.wins) + kpi('胜率', s.rate + '%');
        }

        html += '</div>';

        if (s.modes.length) {
            html += '<section class="gs-sec"><h3>按模式</h3>'
                + '<table class="gs-table"><thead><tr><th>模式</th><th>场次</th><th>胜场</th><th>胜率</th><th>最快</th></tr></thead><tbody>';

            s.modes.forEach(function (m) {
                html += '<tr><td>' + esc(m.name) + '</td><td>' + m.total + '</td><td>'
                    + m.wins + '</td><td>' + m.rate + '%</td><td>'
                    + (null === m.best ? '—' : m.best + ' 秒') + '</td></tr>';
            });

            html += '</tbody></table></section>';
        } else {
            html += '<section class="gs-sec"><h3>累计</h3><div class="gs-cards">'
                + totalsHtml(game, s)
                + '</div></section>';
        }

        html += '<section class="gs-sec"><h3>最近 10 局</h3>';

        if (!s.recent.length) {
            html += '<p class="gs-empty">还没有记录，玩一局就有了。</p>';
        } else {
            html += '<table class="gs-table"><thead><tr><th>时间</th>'
                + (s.modes.length ? '<th>模式</th>' : '')
                + (cfg.noWin ? '' : '<th>结果</th>')
                + '<th>' + esc(cfg.metric) + '</th></tr></thead><tbody>';

            s.recent.forEach(function (r) {
                html += '<tr><td>' + esc(fmtTime(r.at)) + '</td>'
                    + (s.modes.length ? '<td>' + esc(r.mode || '—') + '</td>' : '')
                    + (cfg.noWin
                        ? ''
                        : '<td class="' + (r.win ? 'is-win' : 'is-lose') + '">'
                            + (r.win ? '胜' : '负') + '</td>')
                    + '<td>'
                    + (s.modes.length
                        ? (r.win ? r.duration + ' 秒' : '—')
                        : r.score + ' ' + unit)
                    + '</td></tr>';
            });

            html += '</tbody></table>';
        }

        return html + '</section>';
    }

    function paint(game) {
        var cfg = GAMES[game];
        var ov  = document.getElementById('el9-gs-overlay');

        if (!ov) {
            ov = document.createElement('div');
            ov.className = 'gs-overlay';
            ov.id = 'el9-gs-overlay';
            ov.innerHTML =
                '<div class="gs-mask" data-gs-close></div>' +
                '<div class="gs-panel" role="dialog" aria-modal="true">' +
                    '<header class="gs-head">' +
                        '<h2 class="gs-title" data-gs-title></h2>' +
                        '<button class="cs-x gs-x" type="button" data-gs-close aria-label="关闭">' +
                            '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" ' +
                                'stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
                                '<path d="M6 6l12 12M18 6L6 18"></path></svg>' +
                        '</button>' +
                    '</header>' +
                    '<div class="gs-body" data-gs-body></div>' +
                    '<footer class="gs-foot">战绩记在这台设备'
                        + (logged ? '，登录后额外同步一份到服务器' : '') +
                    '</footer>' +
                '</div>';

            document.body.appendChild(ov);

            ov.addEventListener('click', function (e) {
                if (e.target.closest && e.target.closest('[data-gs-close]')) {
                    close();
                }
            });
        }

        ov.querySelector('[data-gs-title]').textContent = cfg.name + '战绩';
        ov.querySelector('.gs-panel').setAttribute('aria-label', cfg.name + '战绩');
        ov.querySelector('[data-gs-body]').innerHTML = bodyHtml(game, summary(game));
        ov.hidden = false;
    }

    function close() {
        var ov = document.getElementById('el9-gs-overlay');
        if (ov) { ov.hidden = true; }
    }

    function open(game) {
        if (!GAMES[game]) {
            return;
        }

        /* 先拿本机数据画出来，别让面板等网络；服务端回来再补一次 */
        paint(game);
        flush();
        sync(function () { paint(game); });
    }

    /*
     * 捕获阶段吃掉 Escape：下面游戏弹层自己也监听 Escape，
     * 不加 stopPropagation 的话按一下会把两层一起关掉。
     */
    document.addEventListener('keydown', function (e) {
        var ov = document.getElementById('el9-gs-overlay');

        if (ov && !ov.hidden && 'Escape' === e.key) {
            e.preventDefault();
            e.stopPropagation();
            close();
        }
    }, true);

    window.el9GameStats = {
        record: record,
        open: open,
        close: close,
        summary: summary,
        flush: flush
    };
})();
