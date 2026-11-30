/**
 * 本地二维码工坊 — 纯前端标准 QR Code 编码器（UTF-8 Byte 模式，Versions 1-10，ECC L/M/Q/H）
 */
(function () {
    'use strict';

    /* ---- Minimal Standards-Compliant QR Encoder (GF(256) Reed-Solomon) ---- */
    var GF_EXP = new Uint8Array(512);
    var GF_LOG = new Uint8Array(256);
    (function () {
        var x = 1;
        for (var i = 0; i < 255; i++) {
            GF_EXP[i] = x;
            GF_LOG[x] = i;
            x <<= 1;
            if (x & 0x100) { x ^= 0x11d; }
        }
        for (var j = 255; j < 512; j++) { GF_EXP[j] = GF_EXP[j - 255]; }
    })();

    function gfMul(a, b) {
        return (a === 0 || b === 0) ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
    }

    function rsGenPoly(deg) {
        var poly = [1];
        for (var i = 0; i < deg; i++) {
            var next = new Array(poly.length + 1).fill(0);
            for (var j = 0; j < poly.length; j++) {
                next[j] ^= poly[j];
                next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
            }
            poly = next;
        }
        return poly;
    }

    function rsEncode(data, ecLen) {
        var gen = rsGenPoly(ecLen);
        var rem = new Array(ecLen).fill(0);
        for (var i = 0; i < data.length; i++) {
            var factor = data[i] ^ rem.shift();
            rem.push(0);
            if (factor !== 0) {
                for (var j = 0; j < ecLen; j++) {
                    rem[j] ^= gfMul(gen[j + 1], factor);
                }
            }
        }
        return rem;
    }

    // [totalCodewords, ecPerBlock, numBlocksGroup1, dataPerBlockG1, numBlocksGroup2, dataPerBlockG2]
    // Levels: L=0 (fmt 1), M=1 (fmt 0), Q=2 (fmt 3), H=3 (fmt 2)
    var ECC_TABLE = {
        L: [
            null,
            [26, 7, 1, 19, 0, 0], [44, 10, 1, 34, 0, 0], [70, 15, 1, 55, 0, 0], [100, 20, 1, 80, 0, 0],
            [134, 26, 1, 108, 0, 0], [172, 18, 2, 68, 0, 0], [196, 20, 2, 78, 0, 0], [242, 24, 2, 97, 0, 0],
            [292, 30, 2, 116, 0, 0], [346, 18, 2, 68, 2, 69]
        ],
        M: [
            null,
            [26, 10, 1, 16, 0, 0], [44, 16, 1, 28, 0, 0], [70, 26, 1, 44, 0, 0], [100, 18, 2, 32, 0, 0],
            [134, 24, 2, 43, 0, 0], [172, 16, 4, 27, 0, 0], [196, 18, 4, 31, 0, 0], [242, 22, 2, 38, 2, 39],
            [292, 22, 3, 36, 2, 37], [346, 26, 4, 43, 1, 44]
        ],
        Q: [
            null,
            [26, 13, 1, 13, 0, 0], [44, 22, 1, 22, 0, 0], [70, 18, 2, 17, 0, 0], [100, 26, 2, 24, 0, 0],
            [134, 18, 2, 15, 2, 16], [172, 24, 4, 19, 0, 0], [196, 18, 2, 14, 4, 15], [242, 22, 4, 18, 2, 19],
            [292, 20, 4, 16, 4, 17], [346, 24, 6, 19, 2, 20]
        ],
        H: [
            null,
            [26, 17, 1, 9, 0, 0], [44, 28, 1, 16, 0, 0], [70, 22, 2, 13, 0, 0], [100, 16, 4, 9, 0, 0],
            [134, 22, 2, 11, 2, 12], [172, 28, 4, 15, 0, 0], [196, 26, 4, 13, 1, 14], [242, 26, 4, 14, 2, 15],
            [292, 24, 4, 12, 4, 13], [346, 28, 6, 15, 2, 16]
        ]
    };
    var FMT_LEVEL = { L: 1, M: 0, Q: 3, H: 2 };
    var ALIGN_POS = [
        [], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
        [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]
    ];

    function utf8Bytes(str) {
        if (window.TextEncoder) { return Array.from(new TextEncoder().encode(str)); }
        var out = [];
        for (var i = 0; i < str.length; i++) {
            var c = str.charCodeAt(i);
            if (c < 128) { out.push(c); }
            else if (c < 2048) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
            else { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
        }
        return out;
    }

    function formatBits(levelBits, mask) {
        var data = (levelBits << 3) | mask;
        var rem = data;
        for (var i = 0; i < 10; i++) { rem = (rem << 1) ^ ((rem >>> 9) * 0x537); }
        return ((data << 10) | rem) ^ 0x5412;
    }

    function versionBits(ver) {
        var rem = ver;
        for (var i = 0; i < 12; i++) { rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25); }
        return (ver << 12) | rem;
    }

    function encodeQR(text, ecc) {
        ecc = ECC_TABLE[ecc] ? ecc : 'M';
        var bytes = utf8Bytes(text || ' ');
        var ver = 0;
        for (var v = 1; v <= 10; v++) {
            var row = ECC_TABLE[ecc][v];
            var capBytes = row[2] * row[3] + row[4] * row[5];
            var headerBits = 4 + (v < 10 ? 8 : 16);
            if (headerBits + bytes.length * 8 <= capBytes * 8) { ver = v; break; }
        }
        if (ver === 0) { return null; }

        var spec = ECC_TABLE[ecc][ver];
        var cap = spec[2] * spec[3] + spec[4] * spec[5];
        var bits = [];
        function pushBits(val, len) {
            for (var i = len - 1; i >= 0; i--) { bits.push((val >>> i) & 1); }
        }
        pushBits(0x4, 4); // Byte mode
        pushBits(bytes.length, ver < 10 ? 8 : 16);
        for (var bi = 0; bi < bytes.length; bi++) { pushBits(bytes[bi], 8); }
        var term = Math.min(4, cap * 8 - bits.length);
        pushBits(0, term);
        while (bits.length % 8 !== 0) { bits.push(0); }
        var padToggle = true;
        while (bits.length < cap * 8) {
            pushBits(padToggle ? 0xec : 0x11, 8);
            padToggle = !padToggle;
        }
        var dataCw = [];
        for (var ci = 0; ci < bits.length; ci += 8) {
            var b = 0;
            for (var k = 0; k < 8; k++) { b = (b << 1) | bits[ci + k]; }
            dataCw.push(b);
        }

        // Split blocks + Reed-Solomon ECC + interleave
        var blocks = [];
        var eccBlocks = [];
        var off = 0;
        var ecLen = spec[1];
        for (var g1 = 0; g1 < spec[2]; g1++) {
            var blk1 = dataCw.slice(off, off + spec[3]);
            off += spec[3];
            blocks.push(blk1);
            eccBlocks.push(rsEncode(blk1, ecLen));
        }
        for (var g2 = 0; g2 < spec[4]; g2++) {
            var blk2 = dataCw.slice(off, off + spec[5]);
            off += spec[5];
            blocks.push(blk2);
            eccBlocks.push(rsEncode(blk2, ecLen));
        }

        var codewords = [];
        var maxDataLen = Math.max(spec[3], spec[5]);
        for (var dIdx = 0; dIdx < maxDataLen; dIdx++) {
            for (var bIdx = 0; bIdx < blocks.length; bIdx++) {
                if (dIdx < blocks[bIdx].length) { codewords.push(blocks[bIdx][dIdx]); }
            }
        }
        for (var eIdx = 0; eIdx < ecLen; eIdx++) {
            for (var ebIdx = 0; ebIdx < eccBlocks.length; ebIdx++) {
                codewords.push(eccBlocks[ebIdx][eIdx]);
            }
        }

        var size = ver * 4 + 17;
        var mat = Array.from({ length: size }, function () { return new Int8Array(size); });
        var fn = Array.from({ length: size }, function () { return new Uint8Array(size); });

        function setFn(r, c, dark) {
            if (r < 0 || c < 0 || r >= size || c >= size) { return; }
            mat[r][c] = dark ? 1 : 0;
            fn[r][c] = 1;
        }

        function drawFinder(r0, c0) {
            for (var dr = -1; dr <= 7; dr++) {
                for (var dc = -1; dc <= 7; dc++) {
                    var r = r0 + dr, c = c0 + dc;
                    if (r < 0 || c < 0 || r >= size || c >= size) { continue; }
                    var dark = (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) &&
                        (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
                    setFn(r, c, dark);
                }
            }
        }

        drawFinder(0, 0);
        drawFinder(0, size - 7);
        drawFinder(size - 7, 0);

        // Timing patterns
        for (var t = 8; t < size - 8; t++) {
            setFn(6, t, t % 2 === 0);
            setFn(t, 6, t % 2 === 0);
        }

        // Alignment patterns
        var aligns = ALIGN_POS[ver];
        for (var ai = 0; ai < aligns.length; ai++) {
            for (var aj = 0; aj < aligns.length; aj++) {
                var ar = aligns[ai], ac = aligns[aj];
                if (fn[ar][ac]) { continue; }
                for (var dr = -2; dr <= 2; dr++) {
                    for (var dc = -2; dc <= 2; dc++) {
                        var dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
                        setFn(ar + dr, ac + dc, dark);
                    }
                }
            }
        }

        // Reserve format info + dark module
        for (var fi = 0; fi <= 8; fi++) {
            if (fi !== 6) { setFn(8, fi, false); setFn(fi, 8, false); }
        }
        for (var fj = 0; fj < 8; fj++) {
            setFn(8, size - 1 - fj, false);
            if (fj < 7) { setFn(size - 1 - fj, 8, false); }
        }
        setFn(size - 8, 8, true);

        // Version info (ver >= 7)
        if (ver >= 7) {
            var vb = versionBits(ver);
            for (var vi = 0; vi < 18; vi++) {
                var bit = ((vb >>> vi) & 1) === 1;
                var vr = Math.floor(vi / 3), vc = size - 11 + (vi % 3);
                setFn(vr, vc, bit);
                setFn(vc, vr, bit);
            }
        }

        // Place data bits in zig-zag
        var bitIdx = 0;
        var totalBits = codewords.length * 8;
        for (var right = size - 1; right >= 1; right -= 2) {
            if (right === 6) { right = 5; }
            var upward = (((right + 1) & 2) === 0);
            for (var vert = 0; vert < size; vert++) {
                var rowIdx = upward ? (size - 1 - vert) : vert;
                for (var dx = 0; dx < 2; dx++) {
                    var colIdx = right - dx;
                    if (!fn[rowIdx][colIdx]) {
                        var dark = false;
                        if (bitIdx < totalBits) {
                            dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
                        }
                        mat[rowIdx][colIdx] = dark ? 1 : 0;
                        bitIdx++;
                    }
                }
            }
        }

        function maskFn(m, r, c) {
            switch (m) {
                case 0: return (r + c) % 2 === 0;
                case 1: return r % 2 === 0;
                case 2: return c % 3 === 0;
                case 3: return (r + c) % 3 === 0;
                case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
                case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
                case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
                default: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
            }
        }

        function applyFormat(grid, m) {
            var fb = formatBits(FMT_LEVEL[ecc], m);
            for (var i = 0; i <= 5; i++) { grid[8][i] = (fb >>> (14 - i)) & 1; }
            grid[8][7] = (fb >>> 8) & 1;
            grid[8][8] = (fb >>> 7) & 1;
            grid[7][8] = (fb >>> 6) & 1;
            for (var j = 9; j < 15; j++) { grid[14 - j][8] = (fb >>> (14 - j)) & 1; }
            for (var k = 0; k < 8; k++) { grid[8][size - 1 - k] = (fb >>> k) & 1; }
            for (var l = 0; l < 7; l++) { grid[size - 1 - l][8] = (fb >>> (14 - l)) & 1; }
        }

        function penalty(grid) {
            var score = 0;
            var darkCount = 0;
            for (var r = 0; r < size; r++) {
                var run = 1;
                for (var c = 0; c < size; c++) {
                    if (grid[r][c]) { darkCount++; }
                    if (c > 0 && grid[r][c] === grid[r][c - 1]) { run++; if (run === 5) score += 3; else if (run > 5) score += 1; }
                    else { run = 1; }
                    if (r > 0 && c > 0 && grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) { score += 3; }
                }
            }
            for (var cc = 0; cc < size; cc++) {
                var runC = 1;
                for (var rr = 1; rr < size; rr++) {
                    if (grid[rr][cc] === grid[rr - 1][cc]) { runC++; if (runC === 5) score += 3; else if (runC > 5) score += 1; }
                    else { runC = 1; }
                }
            }
            score += Math.floor(Math.abs(darkCount * 100 / (size * size) - 50) / 5) * 10;
            return score;
        }

        var bestGrid = null;
        var bestScore = Infinity;
        for (var m = 0; m < 8; m++) {
            var cand = mat.map(function (row, r) {
                var copy = new Int8Array(row);
                for (var c = 0; c < size; c++) {
                    if (!fn[r][c] && maskFn(m, r, c)) { copy[c] ^= 1; }
                }
                return copy;
            });
            applyFormat(cand, m);
            var sc = penalty(cand);
            if (sc < bestScore) { bestScore = sc; bestGrid = cand; }
        }
        return { size: size, version: ver, modules: bestGrid };
    }

    /* ---- UI Controller ---- */
    var sheet = null;
    var mode = 'text';

    function currentPayload() {
        if (!sheet) { return ''; }
        if (mode === 'wifi') {
            var ssid = (sheet.querySelector('[data-qr-ssid]') || {}).value || '';
            var pwd = (sheet.querySelector('[data-qr-pwd]') || {}).value || '';
            var enc = (sheet.querySelector('[data-qr-enc]') || {}).value || 'WPA';
            if (!ssid.trim()) { return ''; }
            var esc = function (s) { return s.replace(/([\\;,:"])/g, '\\$1'); };
            return 'WIFI:T:' + enc + ';S:' + esc(ssid.trim()) + ';P:' + esc(pwd) + ';;';
        }
        return ((sheet.querySelector('[data-qr-text]') || {}).value || '').trim();
    }

    function render() {
        if (!sheet) { return; }
        var canvas = sheet.querySelector('[data-qr-canvas]');
        var meta = sheet.querySelector('[data-qr-meta]');
        if (!canvas) { return; }

        var payload = currentPayload() || window.location.href;
        var ecc = (sheet.querySelector('[data-qr-ecc]') || {}).value || 'M';
        var fg = (sheet.querySelector('[data-qr-fg]') || {}).value || '#111827';
        var bg = (sheet.querySelector('[data-qr-bg]') || {}).value || '#ffffff';

        var qr = encodeQR(payload, ecc);
        var ctx = canvas.getContext('2d');
        var px = 320;
        canvas.width = px;
        canvas.height = px;
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, px, px);

        if (!qr) {
            if (meta) { meta.textContent = '内容过长，请精简文本或调低容错率'; }
            return;
        }

        var quiet = 3;
        var total = qr.size + quiet * 2;
        var cell = Math.floor(px / total);
        var offset = Math.floor((px - cell * total) / 2);
        ctx.fillStyle = fg;
        for (var r = 0; r < qr.size; r++) {
            for (var c = 0; c < qr.size; c++) {
                if (qr.modules[r][c]) {
                    ctx.fillRect(offset + (c + quiet) * cell, offset + (r + quiet) * cell, cell, cell);
                }
            }
        }
        if (meta) {
            meta.textContent = '版本 V' + qr.version + ' · ' + qr.size + '×' + qr.size + ' · 容错 ' + ecc;
        }
    }

    function setTab(next) {
        mode = next;
        if (!sheet) { return; }
        sheet.querySelectorAll('[data-qr-tab]').forEach(function (b) {
            b.classList.toggle('is-active', b.getAttribute('data-qr-tab') === mode);
        });
        var textArea = sheet.querySelector('[data-qr-text]');
        var wifiBox = sheet.querySelector('[data-qr-wifi]');
        if (textArea) { textArea.hidden = mode !== 'text'; }
        if (wifiBox) { wifiBox.hidden = mode !== 'wifi'; }
        render();
    }

    function bind() {
        sheet = document.getElementById('qrcode-sheet');
        if (!sheet) { return; }

        var ta = sheet.querySelector('[data-qr-text]');
        if (ta && !ta.value) { ta.value = window.location.href; }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-qr-close]')) { sheet.hidden = true; return; }
            var tab = e.target.closest('[data-qr-tab]');
            if (tab) { setTab(tab.getAttribute('data-qr-tab')); return; }
            if (e.target.closest('[data-qr-download]')) {
                var cv = sheet.querySelector('[data-qr-canvas]');
                if (!cv) { return; }
                var a = document.createElement('a');
                a.href = cv.toDataURL('image/png');
                a.download = 'qrcode-' + Date.now() + '.png';
                a.click();
                return;
            }
            if (e.target.closest('[data-qr-copy]')) {
                var cv2 = sheet.querySelector('[data-qr-canvas]');
                if (!cv2 || !navigator.clipboard || !window.ClipboardItem) { return; }
                cv2.toBlob(function (blob) {
                    if (!blob) { return; }
                    navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(function () {
                        var btn = sheet.querySelector('[data-qr-copy]');
                        if (btn) { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制图片'; }, 1400); }
                    });
                });
            }
        });

        sheet.addEventListener('input', render);
        sheet.addEventListener('change', render);
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && sheet && !sheet.hidden) { sheet.hidden = true; }
        });
    }

    window.el9QrcodeOpen = function () {
        if (!sheet) { bind(); }
        if (!sheet) { return; }
        render();
        sheet.hidden = false;
    };
})();
