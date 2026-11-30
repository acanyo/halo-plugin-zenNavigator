/**
 * ZenNavigator (禅导航) - el9-Inspired Elevated Launchpad Interactions
 */

console.log(
  '%c禅导航 ZenNavigator %chttps://lik.cc/',
  'background:#1e293b; color:#f8fafc; border-radius:4px 0 0 4px; padding:3px 9px; font-weight:600;',
  'background:#4f6ef7; color:#fff; border-radius:0 4px 4px 0; padding:3px 9px;'
);

(function () {
  'use strict';

  const STORAGE_KEYS = {
    theme: 'zen-nav-theme-v2',
    engine: 'zen-nav-engine',
    view: 'zen-nav-view',
    seconds: 'zen-nav-clock-seconds',
    minimal: 'zen-nav-minimal',
    memoVisible: 'zen-nav-memo-visible',
    memoText: 'zen-nav-memo-text',
    memoPrivate: 'zen-nav-memo-private'
  };

  const SEARCH_ENGINES = [
    {
      id: 'baidu',
      name: '百度',
      placeholder: '搜索网页，回车直达',
      url: 'https://www.baidu.com/s?wd=',
      icon: '<svg viewBox="0 0 24 24" fill="none"><circle cx="8.2" cy="7.5" r="2.2" fill="#2932E1"/><circle cx="15.8" cy="7.5" r="2.2" fill="#2932E1"/><circle cx="5.2" cy="12.2" r="2" fill="#2932E1"/><circle cx="18.8" cy="12.2" r="2" fill="#2932E1"/><path d="M12 10.2c-2.9 0-5.4 2.4-5.4 5.2 0 1.8 1.3 3.1 3.2 3.1 1 0 1.7-.3 2.2-.3s1.2.3 2.2.3c1.9 0 3.2-1.3 3.2-3.1 0-2.8-2.5-5.2-5.4-5.2z" fill="#2932E1"/></svg>'
    },
    {
      id: 'bing',
      name: '必应',
      placeholder: '必应搜索，回车直达',
      url: 'https://www.bing.com/search?q=',
      icon: '<svg viewBox="0 0 24 24" fill="none"><path d="M6.5 3.5l3.6 1.3v11.1l5.2-3-2.5-1.2-1.5-3.8 7.2 2.5v3.7L10.1 20.5 6.5 18.4V3.5z" fill="#008373"/></svg>'
    },
    {
      id: 'google',
      name: 'Google',
      placeholder: 'Google 搜索，回车直达',
      url: 'https://www.google.com/search?q=',
      icon: '<svg viewBox="0 0 24 24" fill="none"><path d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.5c-.2 1.3-1 2.4-2.1 3.1v2.6h3.4c2-1.8 3-4.6 3-7.6z" fill="#4285F4"/><path d="M12 22c2.8 0 5.1-.9 6.8-2.5l-3.4-2.6c-.9.6-2.1 1-3.4 1-2.6 0-4.9-1.8-5.7-4.2H2.8v2.7C4.5 19.7 8 22 12 22z" fill="#34A853"/><path d="M6.3 13.7c-.2-.6-.3-1.1-.3-1.7s.1-1.2.3-1.7V7.6H2.8C2.1 9 1.8 10.4 1.8 12s.3 3 1 4.4l3.5-2.7z" fill="#FBBC05"/><path d="M12 6.1c1.5 0 2.9.5 3.9 1.5l2.9-2.9C17.1 3 14.8 2 12 2 8 2 4.5 4.3 2.8 7.6l3.5 2.7c.8-2.4 3.1-4.2 5.7-4.2z" fill="#EA4335"/></svg>'
    },
    {
      id: 'github',
      name: 'GitHub',
      placeholder: '搜索 GitHub 仓库...',
      url: 'https://github.com/search?q=',
      icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path fill="#1e293b" fill-rule="evenodd" clip-rule="evenodd" d="M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49 0-.24-.01-.88-.01-1.72-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.49-1.11-1.49-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.57 2.34 1.12 2.91.85.09-.66.35-1.12.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.38 9.38 0 0 1 12 6.84c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.81-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.81 0 .27.18.6.69.49A10.27 10.27 0 0 0 22 12.25C22 6.58 17.52 2 12 2z"/></svg>'
    },
    {
      id: 'local',
      name: '站内筛选',
      placeholder: '输入关键词实时筛选站点...',
      url: '',
      icon: '<svg viewBox="0 0 24 24" fill="none"><circle cx="11" cy="11" r="6.5" stroke="#4f6ef7" stroke-width="2.2"/><path d="M16 16l4.2 4.2" stroke="#4f6ef7" stroke-width="2.2" stroke-linecap="round"/></svg>'
    }
  ];

  const state = {
    activeGroup: 'all',
    activeEngineId: 'baidu',
    allSites: [],
    selectedSuggestionIndex: -1,
    showSeconds: true,
    memoVisible: true,
    islandOpen: false,
    islandTimer: null
  };

  document.addEventListener('DOMContentLoaded', () => {
    collectSiteIndex();
    setupClock();
    setupThemeToggle();
    setupBackground();
    setupMemoWidget();
    setupViewToggle();
    setupPureMode();
    setupCategories();
    setupSearch();
    setupHoverCard();
    setupDynamicIsland();
    setupBackToTop();
    setupGlobalShortcuts();
    applyGridLayout();
  });

  function safeStorageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function safeStorageSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch (e) {}
  }

  function extractHostname(url) {
    if (!url) return '';
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch (e) {
      return url.replace(/^https?:\/\//, '').split('/')[0];
    }
  }

  function getSwatchClass(seed) {
    let hash = 0;
    const str = String(seed || 'Z');
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) | 0;
    }
    return `zen-swatch-${Math.abs(hash) % 6}`;
  }

  function getGreetingInfo() {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 11) return '早上好，开启元气满满的一天';
    if (hour >= 11 && hour < 14) return '中午好，记得劳逸结合小憩片刻';
    if (hour >= 14 && hour < 18) return '下午好，保持专注与松弛感';
    if (hour >= 18 && hour < 22) return '晚上好，放慢节奏享受此刻';
    return '夜深了，早点休息照顾好自己';
  }

  function collectSiteIndex() {
    const tiles = document.querySelectorAll('.zen-app-tile');
    state.allSites = Array.from(tiles).map((el) => {
      const name = (el.getAttribute('data-name') || '').trim();
      const desc = (el.getAttribute('data-desc') || '').trim();
      const url = (el.getAttribute('data-url') || el.getAttribute('href') || '').trim();
      const group = (el.getAttribute('data-group') || '').trim();
      const groupLabel = (el.getAttribute('data-group-label') || '').trim();
      const icon = (el.getAttribute('data-icon') || '').trim();
      const host = extractHostname(url);
      const swatch = getSwatchClass(name || host);

      const hostEl = el.querySelector('.zen-app-host');
      if (hostEl) hostEl.textContent = host;

      const fallbackEl = el.querySelector('.zen-app-fallback');
      if (fallbackEl) fallbackEl.classList.add(swatch);

      return {
        el,
        name,
        desc,
        url,
        host,
        group,
        groupLabel,
        icon,
        swatch,
        searchBlob: `${name} ${desc} ${host} ${groupLabel}`.toLowerCase()
      };
    });
  }

  /* ------------------------------------------------------------------------
     1. Live Clock & Date (el9 format: 14:56:04 / 11 月 30 日 周一)
     ------------------------------------------------------------------------ */

  function setupClock() {
    const clockEl = document.getElementById('zen-clock');
    const dateEl = document.getElementById('zen-date');
    if (!clockEl) return;

    if (safeStorageGet(STORAGE_KEYS.seconds) === 'false') {
      state.showSeconds = false;
    }

    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

    function renderClock() {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');

      clockEl.textContent = state.showSeconds ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
      clockEl.setAttribute('datetime', now.toISOString());

      if (dateEl) {
        dateEl.textContent = `${now.getMonth() + 1} 月 ${now.getDate()} 日 ${weekdays[now.getDay()]}`;
      }
    }

    renderClock();
    setInterval(renderClock, 1000);

    clockEl.addEventListener('click', () => {
      state.showSeconds = !state.showSeconds;
      safeStorageSet(STORAGE_KEYS.seconds, String(state.showSeconds));
      renderClock();
    });
  }

  /* ------------------------------------------------------------------------
     2. Theme Toggle & Adaptive Wallpaper Scrim
     ------------------------------------------------------------------------ */

  function setupThemeToggle() {
    const themeToggle = document.getElementById('theme-toggle');
    const saved = safeStorageGet(STORAGE_KEYS.theme);
    const serverDefault = window.navigationData?.theme === 'light' ? 'light' : 'dark';
    const initialTheme = saved || serverDefault;

    applyTheme(initialTheme);

    if (themeToggle) {
      themeToggle.addEventListener('click', () => {
        const nextTheme = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
        applyTheme(nextTheme);
        safeStorageSet(STORAGE_KEYS.theme, nextTheme);
      });
    }
  }

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.setAttribute('data-theme', theme);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0d1526' : '#e9eff7');
    }

    const themeIcon = document.getElementById('theme-icon');
    const themeToggle = document.getElementById('theme-toggle');
    if (themeIcon) {
      themeIcon.innerHTML = isDark
        ? '<i class="ri-sun-line"></i>'
        : '<i class="ri-moon-clear-line"></i>';
    }
    if (themeToggle) {
      themeToggle.setAttribute('data-tip', isDark ? '切换浅色模式' : '切换深色模式');
    }

    updateScrimOpacity(isDark);
  }

  function updateScrimOpacity(isDark) {
    const rawVal = Number(window.navigationData?.transparency);
    const normalized = Number.isFinite(rawVal) ? Math.min(100, Math.max(0, rawVal)) / 100 : 0.3;

    // 保证任意壁纸上文字与图标都具有 el9 级别的高对比度通透感
    const opacity = isDark
      ? 0.28 + normalized * 0.56
      : 0.44 + normalized * 0.44;

    document.documentElement.style.setProperty('--zen-scrim-opacity', opacity.toFixed(2));
  }

  /* ------------------------------------------------------------------------
     3. Background Image / Video Wallpaper
     ------------------------------------------------------------------------ */

  function setupBackground() {
    const container = document.getElementById('bg-container');
    if (!container) return;

    const raw = window.navigationData?.bgImages;
    let list = [];
    if (Array.isArray(raw)) {
      list = raw.filter((item) => typeof item === 'string' && item.trim() !== '');
    } else if (typeof raw === 'string' && raw.trim() !== '') {
      list = [raw.trim()];
    }

    if (list.length === 0) return;

    const chosen = list[Math.floor(Math.random() * list.length)];
    const lower = chosen.toLowerCase().split('?')[0];
    const isVideo = lower.endsWith('.mp4') || lower.endsWith('.webm') || lower.endsWith('.ogg');

    if (isVideo) {
      const video = document.createElement('video');
      video.className = 'zen-bg-media-el';
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');

      const source = document.createElement('source');
      source.src = chosen;
      source.type = `video/${lower.split('.').pop()}`;
      video.appendChild(source);

      video.addEventListener('loadeddata', () => {
        requestAnimationFrame(() => video.classList.add('is-ready'));
      });

      video.addEventListener('error', () => {
        if (!chosen.startsWith('http') && !chosen.startsWith('/')) {
          source.src = '/' + chosen;
          video.load();
        }
      });

      container.appendChild(video);
    } else {
      const layer = document.createElement('div');
      layer.className = 'zen-bg-media-el';
      container.appendChild(layer);

      const loadImage = (src, allowRetry) => {
        const img = new Image();
        img.onload = () => {
          layer.style.backgroundImage = `url("${src.replace(/"/g, '\\"')}")`;
          requestAnimationFrame(() => layer.classList.add('is-ready'));
        };
        img.onerror = () => {
          if (allowRetry && !src.startsWith('http') && !src.startsWith('/')) {
            loadImage('/' + src, false);
          }
        };
        img.src = src;
      };

      loadImage(chosen, true);
    }
  }

  /* ------------------------------------------------------------------------
     4. 2x2 Memo Widget (localStorage persisted + privacy eye toggle)
     ------------------------------------------------------------------------ */

  function setupMemoWidget() {
    const cell = document.getElementById('zen-memo-cell');
    const card = document.getElementById('zen-memo-card');
    const textarea = document.getElementById('zen-memo-input');
    const privacyBtn = document.getElementById('memo-privacy-btn');
    const privacyIcon = document.getElementById('memo-privacy-icon');
    const toggleBtn = document.getElementById('memo-toggle');

    if (!cell || !card || !textarea) {
      if (toggleBtn) toggleBtn.style.display = 'none';
      return;
    }

    if (window.navigationData?.enableMemo === false) {
      state.memoVisible = false;
      cell.hidden = true;
      if (toggleBtn) toggleBtn.style.display = 'none';
      return;
    }

    state.memoVisible = safeStorageGet(STORAGE_KEYS.memoVisible) !== 'false';
    const savedText = safeStorageGet(STORAGE_KEYS.memoText);
    if (savedText) textarea.value = savedText;

    const isPrivate = safeStorageGet(STORAGE_KEYS.memoPrivate) === 'true';
    card.classList.toggle('is-private', isPrivate);
    if (privacyIcon) {
      privacyIcon.className = isPrivate ? 'ri-eye-off-line' : 'ri-eye-line';
    }

    function syncMemoToggleUI() {
      if (toggleBtn) {
        toggleBtn.classList.toggle('is-active', state.memoVisible);
        toggleBtn.setAttribute('aria-pressed', String(state.memoVisible));
        toggleBtn.setAttribute('data-tip', state.memoVisible ? '隐藏备忘录' : '显示备忘录');
      }
      applyGridLayout();
    }

    textarea.addEventListener('input', () => {
      safeStorageSet(STORAGE_KEYS.memoText, textarea.value);
    });

    if (privacyBtn) {
      privacyBtn.addEventListener('click', () => {
        const next = !card.classList.contains('is-private');
        card.classList.toggle('is-private', next);
        if (privacyIcon) {
          privacyIcon.className = next ? 'ri-eye-off-line' : 'ri-eye-line';
        }
        safeStorageSet(STORAGE_KEYS.memoPrivate, String(next));
      });
    }

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        state.memoVisible = !state.memoVisible;
        safeStorageSet(STORAGE_KEYS.memoVisible, String(state.memoVisible));
        syncMemoToggleUI();
      });
    }

    syncMemoToggleUI();
  }

  /* ------------------------------------------------------------------------
     5. View Toggle (Launchpad Icon View vs Card View)
     ------------------------------------------------------------------------ */

  function setupViewToggle() {
    const toggleBtn = document.getElementById('view-toggle');
    const iconEl = document.getElementById('view-icon');
    const saved = safeStorageGet(STORAGE_KEYS.view);
    const initialView = saved === 'card' ? 'card' : 'icon';

    function applyView(view) {
      document.body.setAttribute('data-view', view);
      if (iconEl) {
        iconEl.className = view === 'icon' ? 'ri-layout-grid-line' : 'ri-list-check-2';
      }
      if (toggleBtn) {
        toggleBtn.setAttribute('data-tip', view === 'icon' ? '切换卡片视图' : '切换启动台图标');
      }
      hideHoverCard();
    }

    applyView(initialView);

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const next = document.body.getAttribute('data-view') === 'card' ? 'icon' : 'card';
        applyView(next);
        safeStorageSet(STORAGE_KEYS.view, next);
      });
    }
  }

  /* ------------------------------------------------------------------------
     6. Pure Mode (纯净模式)
     ------------------------------------------------------------------------ */

  function setupPureMode() {
    const btn = document.getElementById('minimal-toggle');

    function setMinimal(active) {
      document.body.classList.toggle('is-minimal', active);
      if (btn) {
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
        btn.setAttribute('data-tip', active ? '退出纯净模式' : '纯净模式');
      }
      safeStorageSet(STORAGE_KEYS.minimal, String(active));
      if (active) hideHoverCard();
    }

    if (safeStorageGet(STORAGE_KEYS.minimal) === 'true') {
      setMinimal(true);
    }

    if (btn) {
      btn.addEventListener('click', () => {
        setMinimal(!document.body.classList.contains('is-minimal'));
      });
    }

    document.addEventListener('dblclick', (e) => {
      if (
        e.target.closest('a, button, input, textarea, select, .zen-search-wrap, .zen-cat-bar, .zen-app-tile, .zen-memo-card, .zen-island, .zen-clock')
      ) {
        return;
      }
      setMinimal(!document.body.classList.contains('is-minimal'));
    });
  }

  /* ------------------------------------------------------------------------
     7. Category Filtering & Smart Grid Column Balance
     ------------------------------------------------------------------------ */

  function setupCategories() {
    const dock = document.getElementById('category-dock');
    if (!dock) return;

    const tabs = Array.from(dock.querySelectorAll('.zen-cat-tab'));

    function activateGroup(groupId, updateHash) {
      const exists = groupId === 'all' || tabs.some((t) => t.dataset.group === groupId);
      const target = exists ? groupId : 'all';
      state.activeGroup = target;

      tabs.forEach((tab) => {
        const isActive = tab.dataset.group === target;
        tab.classList.toggle('is-active', isActive);
        tab.setAttribute('aria-selected', String(isActive));
      });

      applyGridLayout();

      if (updateHash) {
        try {
          const url = new URL(window.location.href);
          if (target === 'all') {
            url.hash = '';
            url.searchParams.delete('group');
          } else {
            url.hash = target;
          }
          history.replaceState(null, '', url.toString());
        } catch (e) {}
      }
    }

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        activateGroup(tab.dataset.group || 'all', true);
      });
    });

    const fromServer = (window.navigationData?.currentGroup || '').trim();
    const fromHash = decodeURIComponent(window.location.hash.replace(/^#/, '')).trim();
    activateGroup(fromServer || fromHash || 'all', false);

    window.addEventListener('hashchange', () => {
      const hashGroup = decodeURIComponent(window.location.hash.replace(/^#/, '')).trim();
      activateGroup(hashGroup || 'all', false);
    });
  }

  function applyGridLayout() {
    const grid = document.getElementById('apps-grid');
    if (!grid) return;

    const searchInput = document.getElementById('search-input');
    const query =
      state.activeEngineId === 'local' && searchInput
        ? searchInput.value.trim().toLowerCase()
        : '';

    const memoCell = document.getElementById('zen-memo-cell');
    const emptyEl = document.getElementById('search-empty-state');

    let visibleSites = 0;
    state.allSites.forEach((site) => {
      const inGroup = state.activeGroup === 'all' || site.group === state.activeGroup;
      const inQuery = !query || site.searchBlob.includes(query);
      const show = inGroup && inQuery;
      site.el.hidden = !show;
      if (show) visibleSites++;
    });

    const showMemo = state.memoVisible && !query && state.activeGroup === 'all';
    if (memoCell) {
      memoCell.hidden = !showMemo;
    }

    if (emptyEl) {
      emptyEl.hidden = !(Boolean(query) && visibleSites === 0);
    }

    // 自适应列数：站点较少时自动居中收拢，站点丰富时展开为 el9 经典 10 列启动台
    grid.classList.remove('cols-4', 'cols-6', 'cols-8', 'cols-auto');
    if (showMemo) {
      if (visibleSites <= 4) {
        grid.classList.add('cols-4');
      } else if (visibleSites <= 8) {
        grid.classList.add('cols-6');
      } else if (visibleSites <= 12) {
        grid.classList.add('cols-8');
      }
      // 13+ sites -> full 10-column el9 grid
    } else {
      if (visibleSites <= 8) {
        grid.classList.add('cols-auto');
      }
      // 9+ sites -> full 10-column grid
    }
  }

  /* ------------------------------------------------------------------------
     8. Search Bar + Engine Switcher + Instant Bookmark Suggestions
     ------------------------------------------------------------------------ */

  function setupSearch() {
    const form = document.getElementById('search-form');
    const input = document.getElementById('search-input');
    const clearBtn = document.getElementById('search-clear');
    const engineBtn = document.getElementById('engine-btn');
    const engineIconEl = document.getElementById('engine-icon');
    const engineMenu = document.getElementById('engine-menu');
    const suggestionsEl = document.getElementById('search-suggestions');
    const resetSearchBtn = document.getElementById('reset-search-btn');

    if (!form || !input || !engineBtn || !engineMenu) return;

    const savedEngine = safeStorageGet(STORAGE_KEYS.engine);
    const serverEngine = window.navigationData?.defaultEngine;
    const preferredEngine = savedEngine || serverEngine;
    if (preferredEngine && SEARCH_ENGINES.some((e) => e.id === preferredEngine)) {
      state.activeEngineId = preferredEngine;
    }

    function getEngine() {
      return SEARCH_ENGINES.find((e) => e.id === state.activeEngineId) || SEARCH_ENGINES[0];
    }

    function renderEngineMenu() {
      engineMenu.innerHTML = SEARCH_ENGINES.map((engine) => {
        const active = engine.id === state.activeEngineId ? ' is-active' : '';
        return `
          <button type="button" class="zen-engine-option${active}" role="option" aria-selected="${engine.id === state.activeEngineId}" data-engine-id="${engine.id}">
            <span class="zen-engine-option-icon">${engine.icon}</span>
            <span>${engine.name}</span>
            <i class="ri-check-line zen-engine-check"></i>
          </button>
        `;
      }).join('');
    }

    function syncEngineUI() {
      const engine = getEngine();
      engineIconEl.innerHTML = engine.icon;
      input.placeholder = engine.placeholder;
      renderEngineMenu();
    }

    function closeEngineMenu() {
      engineMenu.hidden = true;
      engineBtn.setAttribute('aria-expanded', 'false');
    }

    function openEngineMenu() {
      hideSuggestions();
      engineMenu.hidden = false;
      engineBtn.setAttribute('aria-expanded', 'true');
    }

    function hideSuggestions() {
      if (!suggestionsEl) return;
      suggestionsEl.hidden = true;
      suggestionsEl.innerHTML = '';
      state.selectedSuggestionIndex = -1;
    }

    function renderSuggestions(query) {
      if (!suggestionsEl || state.activeEngineId === 'local') {
        hideSuggestions();
        return;
      }

      const trimmed = query.trim().toLowerCase();
      if (!trimmed) {
        hideSuggestions();
        return;
      }

      const matches = state.allSites
        .filter((s) => s.searchBlob.includes(trimmed))
        .slice(0, 6);

      if (matches.length === 0) {
        hideSuggestions();
        return;
      }

      state.selectedSuggestionIndex = -1;
      const head = `<div class="zen-suggestions-head"><span>站内直达 (${matches.length})</span><span>↑↓ 选择 · Enter 打开</span></div>`;
      const items = matches
        .map((site, idx) => {
          const initial = escapeHtml((site.name || 'Z').charAt(0).toUpperCase());
          const fallbackSpan = `<span class="zen-suggestion-fallback ${site.swatch}">${initial}</span>`;
          let iconHtml = fallbackSpan;
          if (site.icon) {
            if (site.icon.startsWith('ri-')) {
              iconHtml = `<i class="${escapeHtml(site.icon)}"></i>`;
            } else {
              iconHtml = `<img src="${escapeHtml(site.icon)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';"><span class="zen-suggestion-fallback ${site.swatch}" style="display:none;">${initial}</span>`;
            }
          }

          const subText = site.desc || site.host;
          return `
            <a href="${escapeHtml(site.url)}"
               target="_blank"
               rel="noopener noreferrer"
               class="zen-suggestion-item"
               role="option"
               data-suggestion-idx="${idx}">
              <span class="zen-suggestion-icon">${iconHtml}</span>
              <div class="zen-suggestion-text">
                <div class="zen-suggestion-name">${escapeHtml(site.name)}</div>
                <div class="zen-suggestion-desc">${escapeHtml(subText)}</div>
              </div>
              <span class="zen-suggestion-group">${escapeHtml(site.groupLabel)}</span>
            </a>
          `;
        })
        .join('');

      suggestionsEl.innerHTML = head + items;
      suggestionsEl.hidden = false;
    }

    function updateSelectedSuggestion(nextIdx) {
      if (!suggestionsEl || suggestionsEl.hidden) return;
      const items = suggestionsEl.querySelectorAll('.zen-suggestion-item');
      if (items.length === 0) return;

      if (nextIdx < -1) nextIdx = items.length - 1;
      if (nextIdx >= items.length) nextIdx = -1;
      state.selectedSuggestionIndex = nextIdx;

      items.forEach((item, i) => {
        item.classList.toggle('is-selected', i === nextIdx);
      });
    }

    syncEngineUI();

    engineBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (engineMenu.hidden) openEngineMenu();
      else closeEngineMenu();
    });

    engineMenu.addEventListener('click', (e) => {
      const option = e.target.closest('.zen-engine-option');
      if (!option) return;
      const nextId = option.dataset.engineId;
      if (!nextId) return;

      state.activeEngineId = nextId;
      safeStorageSet(STORAGE_KEYS.engine, nextId);
      syncEngineUI();
      closeEngineMenu();
      applyGridLayout();
      renderSuggestions(input.value);
      input.focus();
    });

    input.addEventListener('input', () => {
      if (clearBtn) clearBtn.hidden = input.value.length === 0;
      if (state.activeEngineId === 'local') {
        hideSuggestions();
        applyGridLayout();
      } else {
        renderSuggestions(input.value);
      }
    });

    input.addEventListener('focus', () => {
      if (input.value.trim() && state.activeEngineId !== 'local') {
        renderSuggestions(input.value);
      }
    });

    input.addEventListener('keydown', (e) => {
      if (!suggestionsEl || suggestionsEl.hidden) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        updateSelectedSuggestion(state.selectedSuggestionIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        updateSelectedSuggestion(state.selectedSuggestionIndex - 1);
      } else if (e.key === 'Enter' && state.selectedSuggestionIndex >= 0) {
        const selected = suggestionsEl.querySelector(
          `.zen-suggestion-item[data-suggestion-idx="${state.selectedSuggestionIndex}"]`
        );
        if (selected) {
          e.preventDefault();
          window.open(selected.href, '_blank', 'noopener,noreferrer');
          hideSuggestions();
        }
      }
    });

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        input.value = '';
        clearBtn.hidden = true;
        hideSuggestions();
        applyGridLayout();
        input.focus();
      });
    }

    if (resetSearchBtn) {
      resetSearchBtn.addEventListener('click', () => {
        input.value = '';
        if (clearBtn) clearBtn.hidden = true;
        applyGridLayout();
        input.focus();
      });
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const keyword = input.value.trim();
      const engine = getEngine();

      if (engine.id === 'local') {
        applyGridLayout();
        return;
      }

      if (!keyword) {
        input.focus();
        return;
      }

      if (/^https?:\/\//i.test(keyword)) {
        window.open(keyword, '_blank', 'noopener,noreferrer');
      } else {
        window.open(engine.url + encodeURIComponent(keyword), '_blank', 'noopener,noreferrer');
      }
      hideSuggestions();
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#search-wrap')) {
        closeEngineMenu();
        hideSuggestions();
      }
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ------------------------------------------------------------------------
     9. Hover Detail Tooltip (for Icon Mode)
     ------------------------------------------------------------------------ */

  let hoverTimer = null;

  function hideHoverCard() {
    clearTimeout(hoverTimer);
    const card = document.getElementById('zen-hover-card');
    if (card) {
      card.classList.remove('is-visible');
      card.setAttribute('aria-hidden', 'true');
    }
  }

  function setupHoverCard() {
    const card = document.getElementById('zen-hover-card');
    if (!card || window.matchMedia('(hover: none)').matches) return;

    const titleEl = card.querySelector('.zen-hover-title');
    const descEl = card.querySelector('.zen-hover-desc');
    const hostEl = card.querySelector('.zen-hover-host');

    const showForTile = (tile) => {
      if (document.body.getAttribute('data-view') !== 'icon') return;
      const name = (tile.getAttribute('data-name') || '').trim();
      const desc = (tile.getAttribute('data-desc') || '').trim();
      const url = (tile.getAttribute('data-url') || '').trim();
      const host = extractHostname(url);
      if (!desc && !host) return;

      titleEl.textContent = name;
      descEl.textContent = desc;
      descEl.style.display = desc ? '' : 'none';
      hostEl.textContent = host;
      hostEl.style.display = host ? '' : 'none';

      card.style.left = '-9999px';
      card.style.top = '-9999px';
      card.classList.add('is-visible');
      card.setAttribute('aria-hidden', 'false');

      const rect = tile.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const margin = 12;

      let left = rect.left + rect.width / 2 - cardRect.width / 2;
      left = Math.max(margin, Math.min(left, window.innerWidth - cardRect.width - margin));

      let top = rect.top - cardRect.height - 10;
      if (top < margin) top = rect.bottom + 10;

      card.style.left = `${Math.round(left)}px`;
      card.style.top = `${Math.round(top)}px`;
    };

    document.addEventListener(
      'mouseenter',
      (e) => {
        const tile = e.target.closest?.('.zen-app-tile');
        if (!tile) return;
        clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => showForTile(tile), 240);
      },
      true
    );

    document.addEventListener(
      'mouseleave',
      (e) => {
        if (e.target.closest?.('.zen-app-tile')) hideHoverCard();
      },
      true
    );

    window.addEventListener('scroll', hideHoverCard, { passive: true });
  }

  /* ------------------------------------------------------------------------
     10. Dynamic Island Notification Pill
     ------------------------------------------------------------------------ */

  function setupDynamicIsland() {
    const islandBtn = document.getElementById('dynamic-island');
    const area = document.getElementById('notification-area');
    const closeBtn = document.getElementById('close-notification');

    if (!islandBtn || !area || !closeBtn) return;
    if (window.navigationData?.enableSmart === false) {
      islandBtn.style.display = 'none';
      return;
    }

    const titleEl = area.querySelector('.zen-island-title');
    const contentEl = area.querySelector('.zen-island-content');
    const iconEl = area.querySelector('.zen-island-icon i');

    function showNotification(title, message, icon = 'ri-magic-line', useHtml = false) {
      clearTimeout(state.islandTimer);
      if (titleEl) titleEl.textContent = title;
      if (contentEl) {
        if (useHtml) contentEl.innerHTML = message;
        else contentEl.textContent = message;
      }
      if (iconEl) iconEl.className = icon;

      area.classList.add('is-open');
      area.setAttribute('aria-hidden', 'false');
      islandBtn.classList.add('is-active');
      state.islandOpen = true;

      if (!useHtml) {
        state.islandTimer = setTimeout(closeNotification, 4500);
      }
    }

    function closeNotification() {
      clearTimeout(state.islandTimer);
      area.classList.remove('is-open');
      area.setAttribute('aria-hidden', 'true');
      islandBtn.classList.remove('is-active');
      state.islandOpen = false;
    }

    function triggerDefault() {
      const customContent = (window.navigationData?.content || '').trim();
      if (customContent) {
        showNotification('站点公告', customContent, 'ri-message-3-line', true);
      } else {
        showNotification('禅导航', getGreetingInfo(), 'ri-magic-line', false);
      }
    }

    // 仅在配置了自定义公告内容时自动弹出，保持首屏如 el9 般纯粹干净
    if ((window.navigationData?.content || '').trim()) {
      setTimeout(triggerDefault, 900);
    }

    islandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (state.islandOpen) closeNotification();
      else triggerDefault();
    });

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeNotification();
    });

    document.addEventListener('click', (e) => {
      if (state.islandOpen && !area.contains(e.target) && !islandBtn.contains(e.target)) {
        closeNotification();
      }
    });

    window.showNotification = showNotification;
  }

  /* ------------------------------------------------------------------------
     11. Back to Top & Global Shortcuts
     ------------------------------------------------------------------------ */

  function setupBackToTop() {
    const btn = document.getElementById('back-to-top');
    if (!btn) return;

    const onScroll = () => {
      btn.classList.toggle('is-visible', window.scrollY > 280);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    btn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  function setupGlobalShortcuts() {
    document.addEventListener('keydown', (e) => {
      const input = document.getElementById('search-input');
      const isEditing =
        document.activeElement &&
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);

      if ((e.key === '/' && !isEditing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        if (input) {
          e.preventDefault();
          input.focus();
          input.select();
        }
        return;
      }

      if (e.key === 'Escape') {
        const engineMenu = document.getElementById('engine-menu');
        const suggestionsEl = document.getElementById('search-suggestions');
        const engineBtn = document.getElementById('engine-btn');

        if (engineMenu && !engineMenu.hidden) {
          engineMenu.hidden = true;
          engineBtn?.setAttribute('aria-expanded', 'false');
          return;
        }
        if (suggestionsEl && !suggestionsEl.hidden) {
          suggestionsEl.hidden = true;
          return;
        }
        if (isEditing && input && document.activeElement === input) {
          if (input.value) {
            input.value = '';
            const clearBtn = document.getElementById('search-clear');
            if (clearBtn) clearBtn.hidden = true;
            applyGridLayout();
          } else {
            input.blur();
          }
          return;
        }
        if (document.body.classList.contains('is-minimal')) {
          document.getElementById('minimal-toggle')?.click();
        }
      }
    });
  }
})();
