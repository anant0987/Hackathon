/**
 * CivicPulse J&K — Interactive UI/UX & Performance Enhancements
 * Adds: Ctrl+K Command Palette, Dark/Light Theme toggle, Scroll Progress,
 * Sticky Header Elevation, Floating Quick Dock, KPI Count-Up & Shortcuts.
 */
(() => {
  const THEME_KEY = 'civicpulse_theme';

  // Apply persisted theme immediately to prevent white/dark flash
  const savedTheme = (() => {
    try { return localStorage.getItem(THEME_KEY); } catch { return null; }
  })();
  if (savedTheme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  }

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function setTheme(theme) {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
    const btn = document.getElementById('civic-theme-toggle');
    if (btn) {
      btn.setAttribute('aria-pressed', String(theme === 'dark'));
      btn.setAttribute('aria-label', theme === 'dark' ? 'Switch to crayon paper light mode' : 'Switch to chalkboard dark mode');
      btn.innerHTML = theme === 'dark'
        ? '<span aria-hidden="true">🖍️</span><span class="hidden sm:inline">Paper</span>'
        : '<span aria-hidden="true">🧑‍🏫</span><span class="hidden sm:inline">Chalk</span>';
    }
  }

  function toggleTheme() {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (typeof window.alertToast === 'function') {
      window.alertToast(`Switched to ${next === 'dark' ? 'Chalkboard Dark' : 'Crayon Paper'} theme.`);
    }
  }

  function injectHeaderControls() {
    const mainRow = document.querySelector('header > .max-w-7xl:not(#civic-account-strip > div)');
    const topBar = mainRow ? mainRow.querySelector(':scope > div:last-child') : null;
    if (!topBar || document.getElementById('civic-theme-toggle')) return;

    topBar.classList.add('flex-wrap', 'justify-end');

    const isLogin = window.location.pathname.endsWith('/login.html');
    if (!isLogin && !document.getElementById('civic-cmdk-trigger')) {
      const cmdBtn = document.createElement('button');
      cmdBtn.id = 'civic-cmdk-trigger';
      cmdBtn.type = 'button';
      cmdBtn.className = 'inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-800 bg-white hover:bg-amber-50 px-3 py-2 text-xs font-semibold text-slate-900 whitespace-nowrap';
      cmdBtn.style.boxShadow = '3px 3px 0 #1e293b';
      cmdBtn.title = 'Quick Jump & Commands (Ctrl+K)';
      cmdBtn.innerHTML = '<span aria-hidden="true">⌘</span><span class="hidden md:inline">Quick Jump</span><kbd class="civic-kbd hidden md:inline-flex">Ctrl+K</kbd>';
      cmdBtn.addEventListener('click', openCommandPalette);
      topBar.prepend(cmdBtn);
    }

    const themeBtn = document.createElement('button');
    themeBtn.id = 'civic-theme-toggle';
    themeBtn.type = 'button';
    themeBtn.className = 'inline-flex items-center gap-1.5 rounded-xl border-2 border-slate-800 bg-white hover:bg-amber-50 px-3 py-2 text-xs font-semibold text-slate-900 whitespace-nowrap';
    themeBtn.style.boxShadow = '3px 3px 0 #1e293b';
    topBar.appendChild(themeBtn);
    themeBtn.addEventListener('click', toggleTheme);
    setTheme(currentTheme());
  }

  // Smooth scroll progress bar & sticky header shadow (rAF-throttled, passive)
  function initScrollChrome() {
    if (document.querySelector('.civic-scroll-progress')) return;
    const progress = document.createElement('div');
    progress.className = 'civic-scroll-progress';
    progress.setAttribute('aria-hidden', 'true');
    document.body.prepend(progress);

    const header = document.querySelector('header');
    let ticking = false;

    const update = () => {
      const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pct = Math.min(100, Math.max(0, (scrollTop / maxScroll) * 100));
      progress.style.width = `${pct.toFixed(1)}%`;
      if (header) header.classList.toggle('is-scrolled', scrollTop > 90);
      const topBtn = document.getElementById('civic-back-to-top');
      if (topBtn) topBtn.classList.toggle('is-visible', scrollTop > 360);
      ticking = false;
    };

    window.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    }, { passive: true });
    update();
  }

  // Floating Quick Dock (Back-to-top + mobile quick report)
  function injectQuickDock() {
    if (document.querySelector('.civic-fab-dock')) return;
    if (window.location.pathname.endsWith('/login.html')) return;

    const dock = document.createElement('div');
    dock.className = 'civic-fab-dock';

    const backTop = document.createElement('button');
    backTop.id = 'civic-back-to-top';
    backTop.type = 'button';
    backTop.className = 'civic-fab-btn bg-slate-900 text-white hover:bg-slate-800';
    backTop.setAttribute('aria-label', 'Scroll back to top');
    backTop.innerHTML = '<span aria-hidden="true">↑</span><span class="hidden sm:inline">Top</span>';
    backTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    dock.appendChild(backTop);

    if (typeof window.openReportModal === 'function') {
      const fab = document.createElement('button');
      fab.type = 'button';
      fab.className = 'civic-fab-btn bg-emerald-600 text-white hover:bg-emerald-500 sm:hidden';
      fab.setAttribute('aria-label', 'Report road damage');
      fab.innerHTML = '<span aria-hidden="true">＋</span><span>Report</span>';
      fab.addEventListener('click', () => window.openReportModal());
      dock.appendChild(fab);
    }

    document.body.appendChild(dock);
  }

  // Command Palette (Ctrl+K / Cmd+K)
  let cmdDialog = null;
  let cmdItems = [];
  let cmdFiltered = [];
  let cmdSelectedIdx = 0;

  function buildCommandList() {
    const role = window.CIVIC_AUTH_USER?.role || 'citizen';
    const items = [
      { group: 'Navigate', label: 'Road Risk Map & Journey Planner', hint: 'map.html', action: () => { window.location.href = 'map.html'; } },
      { group: 'Navigate', label: 'Pothole Prediction & Auto Monitor', hint: 'potholes.html', action: () => { window.location.href = 'potholes.html'; } },
      { group: 'Navigate', label: 'Landslide & Mountain Roads', hint: 'landslide.html', action: () => { window.location.href = 'landslide.html'; } },
      { group: 'Navigate', label: 'Citizen Reporting & Ticket Tracker', hint: 'citizen.html', action: () => { window.location.href = 'citizen.html'; } },
      { group: 'Navigate', label: 'AI Models Lab & What-If Simulator', hint: 'architecture.html', action: () => { window.location.href = 'architecture.html'; } },
    ];
    if (role === 'employee' || role === 'admin') {
      items.push({ group: 'Navigate', label: 'Early Warning Centre', hint: 'warnings.html', action: () => { window.location.href = 'warnings.html'; } });
    }
    if (role === 'admin') {
      items.push({ group: 'Navigate', label: 'Admin Console (Users & Audit Logs)', hint: 'admin.html', action: () => { window.location.href = 'admin.html'; } });
    }

    items.push(
      { group: 'Actions', label: 'Report New Road Damage', hint: 'Shortcut: R', action: () => { if (window.openReportModal) window.openReportModal(); else window.location.href = 'citizen.html'; } },
      { group: 'Actions', label: `Switch to ${currentTheme() === 'dark' ? 'Crayon Paper (Light)' : 'Chalkboard (Dark)'} Theme`, hint: 'Shortcut: T', action: toggleTheme },
      { group: 'Actions', label: 'Export Corridors CSV Report', hint: 'All models', action: () => { window.location.href = '/api/export/corridors-csv?weather=monsoon'; } },
    );

    const modelSel = document.getElementById('global-model-select');
    if (modelSel) {
      [
        ['ensemble', 'Ensemble Consensus (All Models)'],
        ['rule_based', 'Rule-Based Heuristic'],
        ['gradient_boosting', 'Gradient Boosting (ML)'],
        ['random_forest', 'Random Forest (ML)'],
      ].forEach(([val, lbl]) => {
        items.push({
          group: 'AI Model',
          label: `Use Model: ${lbl}`,
          hint: 'Live switch',
          action: () => {
            modelSel.value = val;
            modelSel.dispatchEvent(new Event('change'));
          },
        });
      });
    }

    const weatherSel = document.getElementById('global-weather-select');
    if (weatherSel) {
      [
        ['0.45', 'Dry Season (0.45×)'],
        ['1.0', 'Monsoon / Wet (1.0×)'],
        ['1.45', 'Extreme Cloudburst (1.45×)'],
      ].forEach(([val, lbl]) => {
        items.push({
          group: 'Weather',
          label: `Scenario: ${lbl}`,
          hint: 'Live switch',
          action: () => {
            weatherSel.value = val;
            weatherSel.dispatchEvent(new Event('change'));
          },
        });
      });
    }

    const segments = window.CIVIC_DATA?.segments || [];
    segments.forEach((seg) => {
      items.push({
        group: 'Corridors',
        label: `${seg.short_name || seg.name} (${seg.district})`,
        hint: seg.highway,
        action: () => {
          if (typeof window.openFullInspectionModal === 'function') {
            window.openFullInspectionModal(seg.id);
          } else {
            window.location.href = `map.html`;
          }
        },
      });
    });

    return items;
  }

  function ensureCommandPalette() {
    if (cmdDialog) return cmdDialog;
    cmdDialog = document.createElement('dialog');
    cmdDialog.className = 'civic-cmdk';
    cmdDialog.setAttribute('aria-label', 'Quick command palette');
    cmdDialog.innerHTML = `
      <div class="civic-cmdk-panel">
        <div class="flex items-center gap-2.5 border-b border-slate-200 px-4 py-3">
          <span aria-hidden="true" class="text-slate-400">🔍</span>
          <input id="civic-cmdk-input" type="search" placeholder="Jump to a page, J&amp;K corridor, AI model, or action..." class="w-full bg-transparent text-sm outline-none placeholder:text-slate-400" autocomplete="off" spellcheck="false">
          <kbd class="civic-kbd">ESC</kbd>
        </div>
        <div id="civic-cmdk-results" class="max-h-[55vh] overflow-y-auto py-1.5" role="listbox"></div>
        <div class="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
          <div class="flex items-center gap-3">
            <span><kbd class="civic-kbd">↑</kbd> <kbd class="civic-kbd">↓</kbd> Navigate</span>
            <span><kbd class="civic-kbd">↵</kbd> Select</span>
          </div>
          <span>CivicPulse Quick Jump</span>
        </div>
      </div>
    `;
    cmdDialog.addEventListener('click', (e) => {
      if (e.target === cmdDialog) cmdDialog.close();
    });
    const input = cmdDialog.querySelector('#civic-cmdk-input');
    input.addEventListener('input', () => renderCmdResults(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        cmdSelectedIdx = Math.min(cmdFiltered.length - 1, cmdSelectedIdx + 1);
        highlightCmdItem();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        cmdSelectedIdx = Math.max(0, cmdSelectedIdx - 1);
        highlightCmdItem();
      } else if (e.key === 'Enter' && cmdFiltered[cmdSelectedIdx]) {
        e.preventDefault();
        const chosen = cmdFiltered[cmdSelectedIdx];
        cmdDialog.close();
        chosen.action();
      }
    });
    document.body.appendChild(cmdDialog);
    return cmdDialog;
  }

  function highlightCmdItem() {
    const list = cmdDialog?.querySelectorAll('.civic-cmdk-item') || [];
    list.forEach((el, idx) => {
      el.classList.toggle('is-selected', idx === cmdSelectedIdx);
      if (idx === cmdSelectedIdx) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderCmdResults(query) {
    const box = cmdDialog.querySelector('#civic-cmdk-results');
    const q = (query || '').trim().toLowerCase();
    cmdFiltered = q
      ? cmdItems.filter((it) => `${it.group} ${it.label} ${it.hint}`.toLowerCase().includes(q))
      : cmdItems;
    cmdSelectedIdx = 0;

    if (!cmdFiltered.length) {
      box.innerHTML = '<div class="px-4 py-6 text-center text-xs text-slate-500">No matching pages, corridors, or commands.</div>';
      return;
    }

    let lastGroup = '';
    box.innerHTML = cmdFiltered.map((it, idx) => {
      const header = it.group !== lastGroup
        ? `<div class="px-4 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">${it.group}</div>`
        : '';
      lastGroup = it.group;
      return `${header}<button type="button" role="option" class="civic-cmdk-item ${idx === 0 ? 'is-selected' : ''}" data-cmd-idx="${idx}"><span class="font-medium truncate">${it.label}</span><span class="shrink-0 text-[11px] text-slate-400 font-mono">${it.hint}</span></button>`;
    }).join('');

    box.querySelectorAll('.civic-cmdk-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = cmdFiltered[Number(btn.dataset.cmdIdx)];
        cmdDialog.close();
        if (chosen) chosen.action();
      });
    });
  }

  function openCommandPalette() {
    cmdItems = buildCommandList();
    const dlg = ensureCommandPalette();
    const input = dlg.querySelector('#civic-cmdk-input');
    input.value = '';
    renderCmdResults('');
    if (!dlg.open) dlg.showModal();
    requestAnimationFrame(() => input.focus());
  }

  window.openCivicCommandPalette = openCommandPalette;

  // Global keyboard shortcuts
  function initShortcuts() {
    document.addEventListener('keydown', (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCommandPalette();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '/') {
        const searchBox = document.querySelector('#map-search-input, #pothole-search, #citizen-feed-search, #ticket-search-input');
        if (searchBox) {
          e.preventDefault();
          searchBox.focus();
          searchBox.select?.();
        }
      } else if (e.key.toLowerCase() === 'r' && typeof window.openReportModal === 'function') {
        e.preventDefault();
        window.openReportModal();
      } else if (e.key.toLowerCase() === 't') {
        toggleTheme();
      }
    });
  }

  // Smooth integer count-up for hero KPIs (respects reduced motion)
  function animateKpiNumbers() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ids = ['kpi-corridors-total', 'kpi-high-corridors', 'kpi-hotspots', 'kpi-active-issues'];
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const target = parseInt(el.textContent, 10);
      if (!Number.isFinite(target) || target <= 0 || target > 999) return;
      const start = performance.now();
      const dur = 480;
      const step = (now) => {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = String(Math.round(target * eased));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    injectHeaderControls();
    initScrollChrome();
    injectQuickDock();
    initShortcuts();
    setTimeout(animateKpiNumbers, 220);
  });
})();
