class App {
  constructor() {
    this.currentTab = 'review';
    this.currentSubjectFilter = null;
    this.currentMondayFilter = null;
    this.init();
  }

  init() {
    try {
      this.importPendingNoteMistakes();
    } catch (e) {
      console.warn('Import pending note mistakes warning:', e);
    }

    try {
      this.lastCheckedDate = window.dataManager ? window.dataManager.getTodayDateStr() : '';
      this.currentMondayFilter = null;

      this.bindNavigation();
      this.bindSidebarToggle();
      this.initSidebarResizer();
      this.bindTopbarToggle();
      this.bindSidebarSubjectFilter();
      this.bindBrandHomeClick();
      this.renderWeeklyMondayBar();
      this.bindThemeToggle();
      this.bindFontSizeControls();
      this.bindResetData();
      this.updateSidebarCounts();
      this.startDailyUpdateTimer();
    } catch (e) {
      console.warn('App core init warning:', e);
    }

    // Initialize Sub-modules safely
    try { if (window.UploadModule) window.UploadModule.init(); } catch (e) { console.error(e); }
    try { if (window.ArchiveModule) window.ArchiveModule.init(); } catch (e) { console.error(e); }
    try { if (window.ReviewModule) window.ReviewModule.init(); } catch (e) { console.error(e); }
    try { if (window.SprintModule) window.SprintModule.init(); } catch (e) { console.error(e); }
    try { if (window.AnalyticsModule) window.AnalyticsModule.init(); } catch (e) { console.error(e); }
    try { if (window.CalendarModule) window.CalendarModule.init(); } catch (e) { console.error(e); }
    try { if (window.WisdomModule) window.WisdomModule.init(); } catch (e) { console.error(e); }

    // Load monster battle home page on launch
    try {
      if (window.ReviewModule) {
        window.ReviewModule.loadReviewQueue(null, null);
      }
    } catch (e) {
      console.error(e);
    }
  }

  importPendingNoteMistakes() {
    if (!window.dataManager) return 0;
    const PENDING_KEY = 'miley_notes_pending_mistakes_v1';
    const itemsToImport = [];

    // 1. 讀取同源 localStorage 佇列
    try {
      const raw = localStorage.getItem(PENDING_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach(item => { if (item && item.stem) itemsToImport.push(item); });
        }
        localStorage.removeItem(PENDING_KEY);
      }
    } catch (e) {
      console.warn('讀取待匯入筆記錯題失敗:', e);
    }

    // 2. 讀取 URL 參數 ?importNoteQuiz=
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const encoded = urlParams.get('importNoteQuiz');
      if (encoded) {
        const item = JSON.parse(encoded);
        if (item && item.stem) {
          itemsToImport.push(item);
        }
        urlParams.delete('importNoteQuiz');
        const cleanQuery = urlParams.toString();
        const cleanUrl = window.location.pathname + (cleanQuery ? '?' + cleanQuery : '') + window.location.hash;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } catch (e) {
      console.warn('解析 URL 匯入錯題失敗:', e);
    }

    if (itemsToImport.length === 0) return 0;

    let addedCount = 0;
    const existingList = window.dataManager.getAll ? window.dataManager.getAll() : (window.dataManager.questions || []);

    itemsToImport.forEach(item => {
      const dup = item.sourceNoteQuizId
        ? existingList.some(q => q && q.sourceNoteQuizId === item.sourceNoteQuizId)
        : existingList.some(q => q && q.stem === item.stem);
      if (!dup) {
        const created = window.dataManager.addQuestion({
          subject: item.subject || '社會',
          examPeriod: item.examPeriod || '筆記測驗',
          errorReason: item.errorReason || '觀念不懂',
          concept: item.concept || '筆記測驗',
          stem: item.stem || '',
          answer: item.answer || '',
          solution: item.solution || '',
          mistakeNote: item.mistakeNote || ''
        });
        if (created && item.sourceNoteQuizId) {
          created.sourceNoteQuizId = item.sourceNoteQuizId;
          window.dataManager.save();
        }
        addedCount++;
      }
    });

    return addedCount;
  }

  startDailyUpdateTimer() {
    // Check every 30 seconds for date changes (midnight cross or date sync)
    setInterval(() => {
      this.checkAndUpdateDailyState();
    }, 30000);

    // 跨分頁即時同步來自「麥麥筆記」的待匯入錯題
    const syncNoteMistakesLive = () => {
      try {
        const added = this.importPendingNoteMistakes();
        if (added > 0) {
          this.renderWeeklyMondayBar();
          this.updateSidebarCounts();
          if (window.ReviewModule && this.currentTab === 'review') {
            window.ReviewModule.loadReviewQueue(this.currentSubjectFilter, this.currentMondayFilter);
          }
        }
      } catch (e) {}
    };
    window.addEventListener('focus', syncNoteMistakesLive);
    window.addEventListener('storage', (e) => {
      if (e.key === 'miley_notes_pending_mistakes_v1') syncNoteMistakesLive();
    });

    // Check on tab visibility change or focus
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') syncNoteMistakesLive();
      if (document.visibilityState === 'visible') {
        this.checkAndUpdateDailyState();
      }
    });

    window.addEventListener('focus', () => {
      this.checkAndUpdateDailyState();
    });
  }

  checkAndUpdateDailyState() {
    if (!window.dataManager) return;
    const todayStr = window.dataManager.getTodayDateStr();
    if (this.lastCheckedDate !== todayStr) {
      this.lastCheckedDate = todayStr;
      
      // Update calendar header & countdown
      if (window.CalendarModule) {
        window.CalendarModule.updateTopDateDisplay();
        window.CalendarModule.renderCalendar();
      }

      // Re-render weekly Monday chips bar
      const newCurrentMonday = window.dataManager.getCurrentMondayDate();
      if (this.currentMondayFilter && this.currentMondayFilter !== 'ALL') {
        this.currentMondayFilter = newCurrentMonday;
      }

      // Auto carryover unreviewed questions to current week queue
      if (window.dataManager && typeof window.dataManager.carryOverUnreviewedQuestionsToCurrentWeek === 'function') {
        window.dataManager.carryOverUnreviewedQuestionsToCurrentWeek();
      }

      this.renderWeeklyMondayBar();
      this.refreshAllViews();
    }
  }

  bindNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      item.addEventListener('click', () => {
        const tab = item.dataset.tab;
        this.switchTab(tab);
      });
    });
  }

  bindSidebarToggle() {
    const sidebar = document.getElementById('sidebar');
    const toggleBtn = document.getElementById('sidebar-toggle-btn');
    const topbarTriggerBtn = document.getElementById('topbar-sidebar-trigger');

    const updateToggleIcon = () => {
      if (!toggleBtn || !sidebar) return;
      const icon = toggleBtn.querySelector('i');
      if (!icon) return;
      const isMobile = window.innerWidth <= 768;
      if (isMobile) {
        const isCollapsed = sidebar.classList.contains('collapsed-mobile');
        icon.className = isCollapsed 
          ? 'fa-solid fa-chevron-down sidebar-toggle-icon' 
          : 'fa-solid fa-chevron-up sidebar-toggle-icon';
        toggleBtn.setAttribute('title', isCollapsed ? '展開科目分類' : '收合科目分類');
      } else {
        const isCollapsed = sidebar.classList.contains('collapsed');
        icon.className = isCollapsed 
          ? 'fa-solid fa-bars sidebar-toggle-icon' 
          : 'fa-solid fa-bars-staggered sidebar-toggle-icon';
        toggleBtn.setAttribute('title', isCollapsed ? '展開側邊欄' : '收合側邊欄');
      }
    };

    if (toggleBtn && sidebar) {
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isMobile = window.innerWidth <= 768;
        if (isMobile) {
          sidebar.classList.toggle('collapsed-mobile');
        } else {
          sidebar.classList.toggle('collapsed');
        }
        updateToggleIcon();
      });

      window.addEventListener('resize', updateToggleIcon);
      updateToggleIcon();
    }

    if (topbarTriggerBtn && sidebar) {
      topbarTriggerBtn.addEventListener('click', () => {
        sidebar.classList.toggle('collapsed');
        updateToggleIcon();
      });
    }
  }

  initSidebarResizer() {
    const resizer = document.getElementById('sidebar-resizer');
    const sidebar = document.getElementById('sidebar');
    if (!resizer || !sidebar) return;

    // Helper: obtain current document zoom scale (defaults to 1.25 as set in styles.css)
    const getZoomRatio = () => {
      try {
        const z = parseFloat(getComputedStyle(document.documentElement).zoom);
        return (!isNaN(z) && z > 0) ? z : 1.25;
      } catch (e) {
        return 1.25;
      }
    };

    // Target on-screen rendered width: exactly 196px (matches Miley's screenshot)
    // In CSS pixels with 1.25 zoom: 196 / 1.25 = 157px
    const TARGET_SCREEN_WIDTH = 196;
    const DEFAULT_CSS_WIDTH = Math.round(TARGET_SCREEN_WIDTH / getZoomRatio()); // 157px

    // Restore saved width from localStorage if on desktop, default strictly to 157px
    try {
      const savedWidth = localStorage.getItem('miley_sidebar_width_v4');
      if (savedWidth && window.innerWidth > 1024) {
        const parsed = parseInt(savedWidth, 10);
        if (!isNaN(parsed) && parsed >= 145 && parsed <= 400) {
          document.documentElement.style.setProperty('--sidebar-width', `${parsed}px`);
        } else {
          document.documentElement.style.setProperty('--sidebar-width', `${DEFAULT_CSS_WIDTH}px`);
        }
      } else if (window.innerWidth > 1024) {
        document.documentElement.style.setProperty('--sidebar-width', `${DEFAULT_CSS_WIDTH}px`);
        try { localStorage.setItem('miley_sidebar_width_v4', DEFAULT_CSS_WIDTH); } catch (e) {}
      }
    } catch (e) {
      console.warn('Could not read sidebar width from localStorage:', e);
    }

    let isResizing = false;
    let startX = 0;
    let startWidth = DEFAULT_CSS_WIDTH;

    const onPointerMove = (e) => {
      if (!isResizing) return;
      e.preventDefault();

      const clientX = (e.clientX !== undefined) ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
      const zoom = getZoomRatio();
      const deltaX = (clientX - startX) / zoom;
      let newWidth = Math.round(startWidth + deltaX);

      const minWidth = 145; // ~181px on screen
      const maxWidth = Math.min(400, Math.floor((window.innerWidth / zoom) * 0.45));
      newWidth = Math.max(minWidth, Math.min(newWidth, maxWidth));

      document.documentElement.style.setProperty('--sidebar-width', `${newWidth}px`);
    };

    const onPointerUp = () => {
      if (!isResizing) return;
      isResizing = false;
      document.body.classList.remove('sidebar-resizing');

      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('mouseup', onPointerUp);
      window.removeEventListener('touchmove', onPointerMove);
      window.removeEventListener('touchend', onPointerUp);

      const zoom = getZoomRatio();
      const finalScreenW = sidebar.getBoundingClientRect().width;
      const finalCssW = Math.round(finalScreenW / zoom);

      if (finalCssW >= 145 && finalCssW <= 400) {
        try {
          localStorage.setItem('miley_sidebar_width_v4', finalCssW);
        } catch (e) {
          console.warn('Could not save sidebar width:', e);
        }
      }
    };

    const onPointerDown = (e) => {
      // Only trigger on primary mouse button (0) or touch
      if (e.type === 'mousedown' && e.button !== 0) return;
      if (sidebar.classList.contains('collapsed')) return;
      if (window.innerWidth <= 1024) return;

      isResizing = true;
      startX = (e.clientX !== undefined) ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
      
      const zoom = getZoomRatio();
      startWidth = Math.round(sidebar.getBoundingClientRect().width / zoom);

      document.body.classList.add('sidebar-resizing');

      window.addEventListener('mousemove', onPointerMove, { passive: false });
      window.addEventListener('mouseup', onPointerUp);
      window.addEventListener('touchmove', onPointerMove, { passive: false });
      window.addEventListener('touchend', onPointerUp);
      e.preventDefault();
    };

    resizer.addEventListener('mousedown', onPointerDown);
    resizer.addEventListener('touchstart', onPointerDown, { passive: false });

    // Double click to restore Miley's default compact width (196px on screen / 157px CSS)
    resizer.addEventListener('dblclick', () => {
      const zoom = getZoomRatio();
      const defaultW = Math.round(TARGET_SCREEN_WIDTH / zoom);
      document.documentElement.style.setProperty('--sidebar-width', `${defaultW}px`);
      try {
        localStorage.setItem('miley_sidebar_width_v4', defaultW);
      } catch (e) {}
    });
  }

  bindTopbarToggle() {
    const topHeader = document.getElementById('top-header');
    const toggleBtn = document.getElementById('topbar-toggle-btn');

    if (toggleBtn && topHeader) {
      toggleBtn.addEventListener('click', () => {
        topHeader.classList.toggle('collapsed');
        const isCollapsed = topHeader.classList.contains('collapsed');
        toggleBtn.setAttribute('title', isCollapsed ? '展開頂部欄' : '收合頂部欄');
      });
    }
  }

  startReviewWithFilter(subject = null, monday = null, enableFullscreen = false, targetIndex = null) {
    this.currentSubjectFilter = subject;
    this.currentMondayFilter = monday;

    // Switch to review tab directly
    this.switchTab('review');

    // Update sidebar counts so subject badges reflect the filter state
    this.updateSidebarCounts();

    // Load review queue with filter
    if (window.ReviewModule) {
      window.ReviewModule.loadReviewQueue(this.currentSubjectFilter, this.currentMondayFilter, targetIndex);
    }

    // Enter fullscreen review mode only if explicitly requested
    if (enableFullscreen) {
      document.body.classList.add('fullscreen-review-mode');
      const btn = document.getElementById('btn-toggle-fullscreen');
      if (btn) btn.innerHTML = '<i class="fa-solid fa-compress"></i> 退出全螢幕';
    } else {
      document.body.classList.remove('fullscreen-review-mode');
      const btn = document.getElementById('btn-toggle-fullscreen');
      if (btn) btn.innerHTML = '<i class="fa-solid fa-expand"></i> 全螢幕';
    }
  }

  bindSidebarSubjectFilter() {
    const subjectBtns = document.querySelectorAll('.sidebar-subject-btn');
    subjectBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        subjectBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        const subject = btn.dataset.subject;
        this.currentSubjectFilter = subject;

        // Sync with ArchiveModule subject filter chip if present
        if (window.ArchiveModule) {
          window.ArchiveModule.currentSubject = subject;
        }

        // 麥麥防呆優化：點選科目時，若未手動選定週次，優先鎖定目前選中之週次或最新週，避免一口氣倒灌全學期所有舊題目
        const activeChip = document.querySelector('.monday-chip.active');
        const defaultMonday = activeChip ? activeChip.dataset.monday : (window.dataManager ? window.dataManager.getCurrentMondayDate() : '2026-10-05');
        const targetMonday = this.currentMondayFilter || defaultMonday;
        this.currentMondayFilter = targetMonday;

        // 同步點亮週次 Chip
        document.querySelectorAll('.monday-chip').forEach(c => {
          c.classList.toggle('active', c.dataset.monday === targetMonday);
        });

        // Direct jump into Review Mode (Standard view first, let user choose fullscreen)
        this.startReviewWithFilter(subject, targetMonday, false);
      });
    });

    const ebbBox = document.querySelector('.ebbinghaus-summary-box');
    if (ebbBox) {
      ebbBox.addEventListener('click', () => {
        const thisWeekMonday = window.dataManager ? window.dataManager.getCurrentMondayDate() : '2026-09-14';
        subjectBtns.forEach(b => b.classList.remove('active'));
        this.currentSubjectFilter = 'ALL';
        this.currentMondayFilter = thisWeekMonday;
        if (window.ArchiveModule) {
          window.ArchiveModule.currentSubject = 'ALL';
          window.ArchiveModule.currentMonday = thisWeekMonday;
        }
        document.querySelectorAll('.monday-chip').forEach(c => {
          c.classList.toggle('active', c.dataset.monday === thisWeekMonday);
        });
        this.startReviewWithFilter('ALL', thisWeekMonday, false);
      });
    }
  }

  bindBrandHomeClick() {
    const brandBtn = document.getElementById('brand-logo-btn');
    if (!brandBtn) return;

    brandBtn.addEventListener('click', (e) => {
      // Prevent sidebar toggle button from triggering page reload if toggle button clicked
      if (e.target.closest('#sidebar-toggle-btn')) return;

      this.currentSubjectFilter = null;
      this.currentMondayFilter = null;
      if (window.ReviewModule) {
        window.ReviewModule.currentScopeFilter = 'ALL';
      }

      document.querySelectorAll('.sidebar-subject-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.monday-chip').forEach(c => c.classList.remove('active'));
      
      this.switchTab('review');
      this.renderWeeklyMondayBar();
      this.updateSidebarCounts(); // Ensure subject badges are hidden when returning home
      if (window.ReviewModule) {
        window.ReviewModule.loadReviewQueue(null, null);
      }
    });
  }

  renderWeeklyMondayBar() {
    try {
      const chipsContainer = document.getElementById('weekly-monday-chips');
      if (!chipsContainer || !window.dataManager) return;

      const mondayDates = typeof window.dataManager.getAllMondayDates === 'function'
        ? window.dataManager.getAllMondayDates()
        : [];
      if (!Array.isArray(mondayDates)) return;

      const currentMonday = typeof window.dataManager.getCurrentMondayDate === 'function'
        ? window.dataManager.getCurrentMondayDate()
        : '';
      const nextMonday = typeof window.dataManager.getNextMondayDate === 'function'
        ? window.dataManager.getNextMondayDate(currentMonday)
        : '';
      const prevMonday = typeof window.dataManager.getPreviousMondayDate === 'function'
        ? window.dataManager.getPreviousMondayDate(currentMonday)
        : '';

      // 讓最新週次（本週／下週／前週）排在最左側，一進網站即可直接看到本週日期，無須往右滑動
      const sortedMondayDates = [...mondayDates].sort((a, b) => b.localeCompare(a));
      let html = '';

      sortedMondayDates.forEach((dateStr) => {
        if (!dateStr || typeof dateStr !== 'string' || !dateStr.includes('-')) return;

        const parts = dateStr.split('-');
        let formattedDate = dateStr;
        if (parts.length === 3) {
          const month = String(parseInt(parts[1], 10)).padStart(2, '0');
          const day = String(parseInt(parts[2], 10)).padStart(2, '0');
          formattedDate = `${month}/${day}`;
        }

        let weekTitle = '';
        if (dateStr === currentMonday) {
          weekTitle = '本週';
        } else if (dateStr === nextMonday) {
          weekTitle = '下週';
        } else if (dateStr === prevMonday) {
          weekTitle = '前週';
        } else {
          weekTitle = '';
        }

        const isActive = dateStr === this.currentMondayFilter ? 'active' : '';
        const titleAttr = weekTitle ? `${weekTitle} (${dateStr})` : dateStr;
        const titleSpan = weekTitle ? `<span class="chip-week-title">${weekTitle}</span>` : '';

        html += `
          <button class="monday-chip ${isActive}" data-monday="${dateStr}" title="${titleAttr}">
            ${titleSpan}
            <span class="chip-week-date">${formattedDate}</span>
          </button>
        `;
      });

      chipsContainer.innerHTML = html;
      chipsContainer.scrollLeft = 0;
      const barContainer = document.getElementById('weekly-monday-bar');
      if (barContainer) barContainer.scrollLeft = 0;

      // Bind Monday Chips click events -> Direct Jump to Review Mode!
      chipsContainer.querySelectorAll('.monday-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          chipsContainer.querySelectorAll('.monday-chip').forEach(c => c.classList.remove('active'));
          chip.classList.add('active');

          const monday = chip.dataset.monday;
          this.currentMondayFilter = monday;

          if (window.ArchiveModule) {
            window.ArchiveModule.currentMonday = monday;
          }

          // Direct jump into Review Mode (Standard view first, let user choose fullscreen)
          this.startReviewWithFilter(this.currentSubjectFilter || 'ALL', monday, false);
        });
      });
    } catch (err) {
      console.error('Error rendering weekly monday bar:', err);
    }
  }

  switchTab(tabId) {
    this.currentTab = tabId;

    // Close scratchpad cleanly if navigating away from review
    if (tabId !== 'review' && window.ReviewModule?.closeScratchpad) {
      const overlay = document.getElementById('scratchpad-overlay');
      if (overlay && !overlay.classList.contains('hidden')) {
        window.ReviewModule.closeScratchpad();
      }
    }
    if (tabId !== 'review' && window.ReviewModule?.hideFloatingDiagramPip) {
      window.ReviewModule.hideFloatingDiagramPip();
    }

    // Update Nav Buttons Active State
    document.querySelectorAll('.nav-item').forEach(item => {
      if (item.dataset.tab === tabId) {
        item.classList.add('active');
      } else {
        item.classList.remove('active');
      }
    });

    // Update Tab Views Visibility
    document.querySelectorAll('.tab-view').forEach(view => {
      if (view.id === `view-${tabId}`) {
        view.classList.add('active');
      } else {
        view.classList.remove('active');
      }
    });

    // Page Titles Update
    const titles = {
      review: { title: '麥麥錯題本', sub: '' },
      upload: { title: '錯題上傳與處理', sub: '' },
      archive: { title: '階層分類與樹狀目錄管理', sub: '段考 ➔ 週一日期樹狀歸檔、標籤與 AI 概念聚類' },
      sprint: { title: '段考高頻衝刺與隨身卡', sub: '錯誤≥2次高頻題篩選、15分鐘 Swipe UI 隨身卡、AI 變形題驗收' },
      analytics: { title: '學習數據與盲點分析', sub: '失分原因佔比統計與 Top 3 核心概念弱點排行榜' }
    };

    if (titles[tabId]) {
      const pageTitleEl = document.getElementById('page-title');
      const pageSubEl = document.getElementById('page-subtitle');
      if (pageTitleEl) pageTitleEl.innerText = titles[tabId].title;
      if (pageSubEl) {
        pageSubEl.innerText = titles[tabId].sub;
        pageSubEl.style.display = titles[tabId].sub ? 'block' : 'none';
      }
    }

    // Refresh specific module data when switching to it
    if (tabId === 'archive' && window.ArchiveModule) {
      window.ArchiveModule.renderTree();
      window.ArchiveModule.renderConceptCloud();
      window.ArchiveModule.renderCards();
    } else if (tabId === 'review' && window.ReviewModule) {
      window.ReviewModule.loadReviewQueue(this.currentSubjectFilter, this.currentMondayFilter);
    } else if (tabId === 'sprint' && window.SprintModule) {
      window.SprintModule.loadSprintQuestions();
    } else if (tabId === 'analytics' && window.AnalyticsModule) {
      window.AnalyticsModule.renderChart();
      window.AnalyticsModule.renderTopWeaknesses();
    }

    this.updateSidebarCounts();
  }

  bindThemeToggle() {
    const toggleBtn = document.getElementById('theme-toggle-btn');
    if (!toggleBtn) return;

    // Apply stored theme if present
    const savedTheme = localStorage.getItem('miley_theme_mode');
    if (savedTheme === 'light') {
      document.body.classList.add('light-theme');
      document.documentElement.classList.add('light-theme');
      toggleBtn.innerHTML = '<i class="fa-solid fa-sun" style="color: #f59e0b;"></i>';
      toggleBtn.title = '目前為白底模式，點擊切換為黑底深色模式';
    } else {
      document.body.classList.remove('light-theme');
      document.documentElement.classList.remove('light-theme');
      toggleBtn.innerHTML = '<i class="fa-solid fa-moon"></i>';
      toggleBtn.title = '目前為黑底模式，點擊切換為白底淺色模式';
    }

    toggleBtn.addEventListener('click', () => {
      document.body.classList.toggle('light-theme');
      document.documentElement.classList.toggle('light-theme');
      const isLight = document.body.classList.contains('light-theme');
      localStorage.setItem('miley_theme_mode', isLight ? 'light' : 'dark');
      toggleBtn.innerHTML = isLight ? '<i class="fa-solid fa-sun" style="color: #f59e0b;"></i>' : '<i class="fa-solid fa-moon"></i>';
      toggleBtn.title = isLight ? '目前為白底模式，點擊切換為黑底深色模式' : '目前為黑底模式，點擊切換為白底淺色模式';
    });
  }

  bindFontSizeControls() {
    const FONT_STORAGE_KEY = 'miley_font_scale_level';
    // Font scale levels: 100% (標準), 115% (舒適中大), 130% (清晰大字), 145% (特大), 160% (超大)
    const levels = [
      { scale: 1.0, label: '100%' },
      { scale: 1.15, label: '115%' },
      { scale: 1.30, label: '130%' },
      { scale: 1.45, label: '145%' },
      { scale: 1.60, label: '160%' }
    ];

    let currentIdx = 0;
    const savedLevel = localStorage.getItem(FONT_STORAGE_KEY);
    if (savedLevel !== null && !isNaN(parseInt(savedLevel, 10))) {
      currentIdx = Math.max(0, Math.min(levels.length - 1, parseInt(savedLevel, 10)));
    }

    const applyFontScale = (idx) => {
      currentIdx = Math.max(0, Math.min(levels.length - 1, idx));
      const lvl = levels[currentIdx];
      document.documentElement.style.setProperty('--content-font-scale', lvl.scale);
      localStorage.setItem(FONT_STORAGE_KEY, currentIdx.toString());

      // Update review UI indicator
      const reviewIndicator = document.getElementById('review-font-indicator');
      if (reviewIndicator) reviewIndicator.innerText = lvl.label;
    };

    // Apply initial font scale immediately
    applyFontScale(currentIdx);

    // Review Toolbar Inline Buttons
    const btnReviewInc = document.getElementById('btn-review-font-inc');
    const btnReviewDec = document.getElementById('btn-review-font-dec');
    if (btnReviewInc) {
      btnReviewInc.addEventListener('click', (e) => {
        e.stopPropagation();
        applyFontScale(currentIdx + 1);
      });
    }
    if (btnReviewDec) {
      btnReviewDec.addEventListener('click', (e) => {
        e.stopPropagation();
        applyFontScale(currentIdx - 1);
      });
    }
  }

  bindResetData() {
    const resetBtn = document.getElementById('reset-data-btn');
    if (!resetBtn) return;

    resetBtn.addEventListener('click', () => {
      if (confirm('確定要重置為預設示範錯題資料嗎？現有修改將會被覆蓋。')) {
        window.dataManager.resetToSeed();
        this.renderWeeklyMondayBar();
        this.refreshAllViews();
        alert('已成功重置種子錯題資料！');
      }
    });
  }

  updateSidebarCounts() {
    // 1. 本週待複習 (Due Review Count):
    // 依麥麥指示，「本週待複習」應嚴格僅統計「本週」（當週週一，即 2026-09-14）的所有待複習題目，不跨週加總！
    const currentMonday = window.dataManager ? window.dataManager.getCurrentMondayDate() : '2026-09-14';
    let pendingQuestions = window.dataManager ? window.dataManager.getPendingReviewQuestions(currentMonday) : [];
    const thisWeekPending = pendingQuestions.filter(q => window.dataManager && window.dataManager.isQuestionInMonday(q, currentMonday));

    const dueCountEl = document.getElementById('due-review-count');
    const dueDescEl = document.querySelector('.ebbinghaus-summary-box .ebb-desc');

    if (dueCountEl) {
      const oldCount = parseInt(dueCountEl.innerText, 10);
      const newCount = thisWeekPending.length;
      dueCountEl.innerText = newCount;
      if (!isNaN(oldCount) && oldCount !== newCount) {
        dueCountEl.classList.remove('count-updated-bump');
        void dueCountEl.offsetWidth; // trigger reflow
        dueCountEl.classList.add('count-updated-bump');
      }
    }

    if (dueDescEl) {
      if (thisWeekPending.length === 0) {
        dueDescEl.innerText = '🎉 本週已全數複習完畢！';
        dueDescEl.style.color = '#10b981';
      } else {
        dueDescEl.innerText = '艾賓浩斯週期追蹤中';
        dueDescEl.style.color = '';
      }
    }

    const sprintQuestions = window.dataManager ? window.dataManager.getHighFrequencyQuestions('ALL') : [];
    const sprintBadge = document.getElementById('sprint-badge');
    if (sprintBadge) sprintBadge.innerText = sprintQuestions.length;

    // 2. 科目題數顯示規則：
    // 依麥麥指示：一進來首頁時，尚未選好特定週次，不應該顯示全部加總的科目題數！
    // 必須等到麥麥選好週次之後（例如點選 9/7 或本週 9/14），才顯示該週每一科的題數。
    const hasSelectedWeek = Boolean(this.currentMondayFilter && this.currentMondayFilter !== 'ALL');

    document.querySelectorAll('.sidebar-subject-btn').forEach(btn => {
      let badge = btn.querySelector('.subj-count-badge');
      if (!hasSelectedWeek) {
        if (badge) {
          badge.style.display = 'none';
          badge.innerText = '';
        }
      } else {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'subj-count-badge';
          btn.appendChild(badge);
        }
        badge.style.display = '';
      }
    });

    if (hasSelectedWeek) {
      let targetQuestions = window.dataManager.getAll();
      targetQuestions = targetQuestions.filter(q => window.dataManager.isQuestionInMonday(q, this.currentMondayFilter));

      const activeScope = window.ReviewModule?.currentScopeFilter || 'ALL';
      if ((activeScope === '9a' || activeScope === 'review') && window.dataManager?.getQuestionScope) {
        targetQuestions = targetQuestions.filter(q => window.dataManager.getQuestionScope(q) === activeScope);
      }

      const isSubjMatch = (qSubj, targetSubj) => {
        if (!targetSubj || targetSubj === 'ALL') return true;
        if (!qSubj) return false;
        const q = String(qSubj).trim();
        const t = String(targetSubj).trim();
        if (q === t) return true;
        if (t === '國文') return q === '國文' || q.includes('國文');
        if (t === '英文') return q === '英文' || q.includes('英文');
        if (t === '數學') return q === '數學' || q.includes('數學');
        if (t === '社會') return q.includes('社會') || q.includes('公民') || q.includes('地理') || q.includes('歷史');
        if (t === '自然/理化' || t === '自然') return q.includes('自然') || q.includes('理化') || q.includes('生物') || q.includes('地科');
        return q === t;
      };

      const sciCount = targetQuestions.filter(q => isSubjMatch(q.subject, '自然/理化') || isSubjMatch(q.subject, '自然')).length;
      const subjectCounts = {
        'ALL': targetQuestions.length,
        '國文': targetQuestions.filter(q => isSubjMatch(q.subject, '國文')).length,
        '英文': targetQuestions.filter(q => isSubjMatch(q.subject, '英文')).length,
        '數學': targetQuestions.filter(q => isSubjMatch(q.subject, '數學')).length,
        '自然': sciCount,
        '自然/理化': sciCount,
        '社會': targetQuestions.filter(q => isSubjMatch(q.subject, '社會')).length
      };

      document.querySelectorAll('.sidebar-subject-btn').forEach(btn => {
        const subj = btn.dataset.subject;
        let badge = btn.querySelector('.subj-count-badge');
        if (badge) {
          badge.innerText = `${subjectCounts[subj] || 0}題`;
        }
      });
    }

    if (window.WisdomModule) {
      window.WisdomModule.updateHeaderBadge();
    }
  }

  refreshAllViews() {
    if (window.ArchiveModule) {
      window.ArchiveModule.renderTree();
      window.ArchiveModule.renderConceptCloud();
      window.ArchiveModule.renderCards();
    }
    if (window.ReviewModule) window.ReviewModule.loadReviewQueue(this.currentSubjectFilter, this.currentMondayFilter);
    if (window.SprintModule) window.SprintModule.loadSprintQuestions();
    if (window.AnalyticsModule) {
      window.AnalyticsModule.renderChart();
      window.AnalyticsModule.renderTopWeaknesses();
    }
    this.updateSidebarCounts();
  }
}

// Global App Initialization on DOM Ready
document.addEventListener('DOMContentLoaded', () => {
  window.app = new App();
});

// ==========================================
// PWA 一鍵安裝機制 (頂端列「📲 安裝App」專用)
// ==========================================
window.deferredPrompt = null;

function updatePWAInstallVisibility() {
  const isPWA = (window.matchMedia && (
                  window.matchMedia('(display-mode: standalone)').matches ||
                  window.matchMedia('(display-mode: fullscreen)').matches ||
                  window.matchMedia('(display-mode: minimal-ui)').matches
              )) ||
              window.navigator.standalone === true ||
              window.location.search.indexOf('source=pwa') !== -1 ||
              (document.referrer && document.referrer.indexOf('android-app://') === 0) ||
              localStorage.getItem('miley_pwa_installed') === 'true';

  const installEls = document.querySelectorAll('#btn-bottom-install, #btn-sidebar-install, #app-bottom-bar');
  if (isPWA) {
    document.documentElement.classList.add('is-pwa-standalone');
    installEls.forEach(el => el.classList.add('hidden'));
  }
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.deferredPrompt = e;
  if (!window.matchMedia('(display-mode: standalone)').matches && !window.navigator.standalone) {
    localStorage.removeItem('miley_pwa_installed');
    document.documentElement.classList.remove('is-pwa-standalone');
    const installEls = document.querySelectorAll('#btn-bottom-install, #btn-sidebar-install, #app-bottom-bar');
    installEls.forEach(el => el.classList.remove('hidden'));
  }
});

window.triggerPWAInstall = function triggerPWAInstall() {
  const ua = (navigator.userAgent || '').toLowerCase();
  const isIOS = /ipad|iphone|ipod/.test(ua) && !window.MSStream;

  // 1. 若瀏覽器已捕獲原生 PWA 安裝事件 (Chrome / Edge / Android)
  if (window.deferredPrompt) {
    window.deferredPrompt.prompt();
    window.deferredPrompt.userChoice.then((choiceResult) => {
      if (choiceResult && choiceResult.outcome === 'accepted') {
        localStorage.setItem('miley_pwa_installed', 'true');
        document.documentElement.classList.add('is-pwa-standalone');
        const installEls = document.querySelectorAll('#btn-bottom-install, #btn-sidebar-install, #app-bottom-bar');
        installEls.forEach(el => el.classList.add('hidden'));
      }
      window.deferredPrompt = null;
    });
    return;
  }

  // 2. 若為 iOS 裝置 (Safari 分享引導)
  if (isIOS) {
    const iosModal = document.getElementById('iosInstallModal');
    if (iosModal) iosModal.classList.remove('hidden');
    return;
  }

  // 3. Android / 其他瀏覽器備援引導
  const androidModal = document.getElementById('androidInstallGuideModal');
  if (androidModal) {
    androidModal.classList.remove('hidden');
  } else {
    alert('📲 請點擊瀏覽器右上角「⋮」➜ 選擇「安裝應用程式」或「加到主畫面」即可安裝到桌面！');
  }
};

window.addEventListener('appinstalled', () => {
  localStorage.setItem('miley_pwa_installed', 'true');
  document.documentElement.classList.add('is-pwa-standalone');
  const installEls = document.querySelectorAll('#btn-bottom-install, #btn-sidebar-install, #app-bottom-bar');
  installEls.forEach(el => el.classList.add('hidden'));
  window.deferredPrompt = null;
});

// 初始化即刻檢測
updatePWAInstallVisibility();
window.addEventListener('DOMContentLoaded', updatePWAInstallVisibility);


