(function () {
    'use strict';

    var STORE_KEY = 'el9-md-draft-v1';
    var DEFAULT_MD = '# 欢迎使用 Markdown 工坊\n\n支持 **粗体**、*斜体*、`行内代码`、表格与代码块，纯本地自动保存。\n\n> 按下工具栏快捷按钮可快速插入格式。\n\n## 示例清单\n- 编写技术笔记或周报\n- 实时预览渲染效果\n- 一键复制 HTML 或导出 `.md` 文件\n\n```js\nconsole.log("Hello ZenNavigator!");\n```\n';

    var sheet = null;

    function esc(s) {
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function inline(s) {
        return s
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>')
            .replace(/~~([^~]+)~~/g, '<del>$1</del>')
            .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    }

    function renderMd(raw) {
        var lines = (raw || '').replace(/\r\n/g, '\n').split('\n');
        var out = [];
        var inCode = false, codeBuf = [];
        var inUl = false, inOl = false;

        function closeLists() {
            if (inUl) { out.push('</ul>'); inUl = false; }
            if (inOl) { out.push('</ol>'); inOl = false; }
        }

        for (var i = 0; i < lines.length; i++) {
            var line = lines[i];
            if (/^```/.test(line.trim())) {
                closeLists();
                if (!inCode) { inCode = true; codeBuf = []; }
                else { out.push('<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>'); inCode = false; }
                continue;
            }
            if (inCode) { codeBuf.push(line); continue; }

            var trimmed = line.trim();
            if (!trimmed) { closeLists(); continue; }
            if (/^---+$/.test(trimmed)) { closeLists(); out.push('<hr>'); continue; }

            var h = /^(#{1,4})\s+(.+)$/.exec(trimmed);
            if (h) {
                closeLists();
                var lvl = h[1].length;
                out.push('<h' + lvl + '>' + inline(esc(h[2])) + '</h' + lvl + '>');
                continue;
            }

            if (/^>\s?/.test(trimmed)) {
                closeLists();
                out.push('<blockquote>' + inline(esc(trimmed.replace(/^>\s?/, ''))) + '</blockquote>');
                continue;
            }

            // Simple pipe table
            if (trimmed.indexOf('|') !== -1 && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]+\s*$/.test(lines[i + 1])) {
                closeLists();
                var splitRow = function (r) { return r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return inline(esc(c.trim())); }); };
                var headers = splitRow(trimmed);
                var tbl = '<table><thead><tr>' + headers.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr></thead><tbody>';
                i += 2;
                while (i < lines.length && lines[i].indexOf('|') !== -1 && lines[i].trim()) {
                    var cells = splitRow(lines[i]);
                    tbl += '<tr>' + cells.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>';
                    i++;
                }
                i--;
                tbl += '</tbody></table>';
                out.push(tbl);
                continue;
            }

            var ul = /^[-*+]\s+(.+)$/.exec(trimmed);
            if (ul) {
                if (inOl) { out.push('</ol>'); inOl = false; }
                if (!inUl) { out.push('<ul>'); inUl = true; }
                out.push('<li>' + inline(esc(ul[1])) + '</li>');
                continue;
            }

            var ol = /^\d+\.\s+(.+)$/.exec(trimmed);
            if (ol) {
                if (inUl) { out.push('</ul>'); inUl = false; }
                if (!inOl) { out.push('<ol>'); inOl = true; }
                out.push('<li>' + inline(esc(ol[1])) + '</li>');
                continue;
            }

            closeLists();
            out.push('<p>' + inline(esc(trimmed)) + '</p>');
        }
        if (inCode) { out.push('<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>'); }
        closeLists();
        return out.join('\n');
    }

    function sync() {
        if (!sheet) { return; }
        var ed = sheet.querySelector('[data-md-editor]');
        var pv = sheet.querySelector('[data-md-preview]');
        var st = sheet.querySelector('[data-md-stats]');
        if (!ed || !pv) { return; }
        var val = ed.value;
        pv.innerHTML = renderMd(val);
        try { localStorage.setItem(STORE_KEY, val); } catch (e) {}
        if (st) {
            var chars = val.replace(/\s/g, '').length;
            var lines = val ? val.split('\n').length : 0;
            st.textContent = chars + ' 字 · ' + lines + ' 行 · 已自动保存';
        }
    }

    function insertSnippet(before, after) {
        var ed = sheet && sheet.querySelector('[data-md-editor]');
        if (!ed) { return; }
        var s = ed.selectionStart, e = ed.selectionEnd;
        var sel = ed.value.slice(s, e) || '文本';
        ed.value = ed.value.slice(0, s) + before + sel + after + ed.value.slice(e);
        ed.focus();
        ed.setSelectionRange(s + before.length, s + before.length + sel.length);
        sync();
    }

    function download(name, content, type) {
        var blob = new Blob([content], { type: type });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }

    function bind() {
        sheet = document.getElementById('markdown-sheet');
        if (!sheet) { return; }

        var ed = sheet.querySelector('[data-md-editor]');
        if (ed) {
            var saved = null;
            try { saved = localStorage.getItem(STORE_KEY); } catch (e) {}
            ed.value = saved !== null ? saved : DEFAULT_MD;
            ed.addEventListener('input', sync);
        }

        sheet.addEventListener('click', function (e) {
            if (e.target.closest('[data-md-close]')) { sheet.hidden = true; return; }
            var ins = e.target.closest('[data-md-ins]');
            if (ins) {
                var k = ins.getAttribute('data-md-ins');
                if (k === 'h2') insertSnippet('## ', '');
                else if (k === 'bold') insertSnippet('**', '**');
                else if (k === 'italic') insertSnippet('*', '*');
                else if (k === 'code') insertSnippet('`', '`');
                else if (k === 'quote') insertSnippet('> ', '');
                else if (k === 'list') insertSnippet('- ', '');
                else if (k === 'table') insertSnippet('\n| 列1 | 列2 |\n| --- | --- |\n| 内容 | 内容 |\n', '');
                return;
            }
            if (e.target.closest('[data-md-copy-html]')) {
                var html = renderMd(ed ? ed.value : '');
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(html).then(function () {
                        var btn = sheet.querySelector('[data-md-copy-html]');
                        if (btn) { btn.textContent = '已复制 HTML'; setTimeout(function () { btn.textContent = '复制 HTML'; }, 1200); }
                    });
                }
                return;
            }
            if (e.target.closest('[data-md-export-md]')) {
                download('note-' + Date.now() + '.md', ed ? ed.value : '', 'text/markdown;charset=utf-8');
                return;
            }
            if (e.target.closest('[data-md-export-html]')) {
                var doc = '<!DOCTYPE html><meta charset="utf-8"><style>body{max-width:760px;margin:40px auto;font-family:system-ui,sans-serif;line-height:1.7;padding:0 20px;color:#1e293b}pre{background:#0f172a;color:#e2e8f0;padding:14px;border-radius:10px;overflow:auto}</style>' + renderMd(ed ? ed.value : '');
                download('note-' + Date.now() + '.html', doc, 'text/html;charset=utf-8');
            }
        });

        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && sheet && !sheet.hidden) { sheet.hidden = true; }
        });
    }

    window.el9MarkdownOpen = function () {
        if (!sheet) { bind(); }
        if (!sheet) { return; }
        sync();
        sheet.hidden = false;
    };
})();
