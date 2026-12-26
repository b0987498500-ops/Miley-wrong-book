/**
 * Module 3: 週末日常複習 (Weekend Routine Review & Flashcard Mode)
 * Fullscreen Flashcard Test UI, Screen Calculation Scratchpad, Fluorescent Yellow Top Note,
 * Ebbinghaus spaced repetition mechanism (1W, 2W, 4W & 2x Mastered Archive Rule), A4 Dual PDF Export.
 */

window.ReviewModule = {
  activeQuestions: [],
  currentIndex: 0,
  isAnswerRevealed: false,
  selectedChoice: null,
  eliminatedChoices: new Set(),
  hasInteractiveOptions: false,
  currentOptionsMap: null,
  scratchCanvas: null,
  scratchCtx: null,
  isScratchDrawing: false,
  scratchHistory: [],
  scratchRedoHistory: [],
  savedScratchMap: {},
  sessionReviewedIds: new Set(),
  SKIPPED_STORAGE_KEY: 'miley_skipped_questions_order',
  skippedQuestionIds: new Set(),
  skippedOrderList: [],

  loadSkippedQuestionIds: function() {
    try {
      const raw = localStorage.getItem(this.SKIPPED_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.skippedOrderList = parsed.filter(id => typeof id === 'string' && id.trim());
          this.skippedQuestionIds = new Set(this.skippedOrderList);
          return;
        }
      }
    } catch (e) {
      console.warn('Failed to load skipped questions from storage:', e);
    }
    this.skippedOrderList = [];
    this.skippedQuestionIds = new Set();
  },

  persistSkippedQuestionIds: function() {
    try {
      localStorage.setItem(this.SKIPPED_STORAGE_KEY, JSON.stringify(this.skippedOrderList || []));
    } catch (e) {
      console.warn('Failed to persist skipped questions to storage:', e);
    }
  },

  addSkippedQuestionId: function(id) {
    if (!id) return;
    if (!this.skippedQuestionIds) this.skippedQuestionIds = new Set();
    if (!Array.isArray(this.skippedOrderList)) this.skippedOrderList = [];

    const existingIdx = this.skippedOrderList.indexOf(id);
    if (existingIdx !== -1) {
      this.skippedOrderList.splice(existingIdx, 1);
    }
    this.skippedOrderList.push(id);
    this.skippedQuestionIds.add(id);
    this.persistSkippedQuestionIds();
  },

  removeSkippedQuestionId: function(id) {
    if (!id) return;
    if (this.skippedQuestionIds) {
      this.skippedQuestionIds.delete(id);
    }
    if (Array.isArray(this.skippedOrderList)) {
      const idx = this.skippedOrderList.indexOf(id);
      if (idx !== -1) {
        this.skippedOrderList.splice(idx, 1);
      }
    }
    this.persistSkippedQuestionIds();
  },

  cleanUpCompletedSkippedQuestions: function() {
    if (!this.skippedOrderList || this.skippedOrderList.length === 0) return;
    const beforeLen = this.skippedOrderList.length;
    this.skippedOrderList = this.skippedOrderList.filter(id => {
      const q = window.dataManager?.getById(id);
      if (!q) return true;
      return !this.isQuestionReviewed(q);
    });
    this.skippedQuestionIds = new Set(this.skippedOrderList);
    if (this.skippedOrderList.length !== beforeLen) {
      this.persistSkippedQuestionIds();
    }
  },

  init: function() {
    this.loadSkippedQuestionIds();
    this.cleanUpCompletedSkippedQuestions();
    this.bindEvents();
    this.bindProgressScrubberEvents();
    this.bindWelcomeEvents();
    this.initScratchpad();
    this.bindBookmarkEvents();
    this.bindStudyControlsEvents();
    this.initFloatingDiagramPip();
    this.loadReviewQueue(null, null);
  },

  // ========================================================
  // ⭐ 標記這頁（重點題標記與短註記）
  // ========================================================
  MARKED_PAGES_KEY: 'miley_wrong_marked_pages_v1',
  PAGE_MEMOS_KEY: 'miley_wrong_page_memos_v1',

  getMarkedPages: function() {
    try {
      const raw = localStorage.getItem(this.MARKED_PAGES_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  },

  isPageMarked: function(qId) {
    if (!qId) return false;
    return this.getMarkedPages().includes(qId);
  },

  getPageMemos: function() {
    try {
      const raw = localStorage.getItem(this.PAGE_MEMOS_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    } catch (e) { return {}; }
  },

  getPageMemo: function(qId) {
    if (!qId) return '';
    const memos = this.getPageMemos();
    return typeof memos[qId] === 'string' ? memos[qId].trim() : '';
  },

  savePageMarkAndMemo: function(qId, marked, memoText) {
    if (!qId) return;
    const list = this.getMarkedPages();
    const idx = list.indexOf(qId);
    if (marked && idx === -1) list.push(qId);
    if (!marked && idx !== -1) list.splice(idx, 1);
    try { localStorage.setItem(this.MARKED_PAGES_KEY, JSON.stringify(list)); } catch (e) {}

    const memos = this.getPageMemos();
    const cleanMemo = (memoText || '').trim();
    if (marked && cleanMemo) {
      memos[qId] = cleanMemo;
    } else if (!marked || !cleanMemo) {
      delete memos[qId];
    }
    try { localStorage.setItem(this.PAGE_MEMOS_KEY, JSON.stringify(memos)); } catch (e) {}
    this.renderStudyControlsAndBanner();
  },

  escapeHtmlSafe: function(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  closePageMarkModal: function() {
    const modal = document.getElementById('page-mark-modal');
    if (modal) modal.remove();
  },

  openPageMarkModal: function(qId) {
    if (!qId) return;
    this.closePageMarkModal();
    const q = (this.activeQuestions || []).find(item => item.id === qId) || window.dataManager?.getById?.(qId);
    const marked = this.isPageMarked(qId);
    const currentMemo = this.getPageMemo(qId);
    const rawTitle = q ? (q.concept || String(q.stem || q.question || '').slice(0, 40)) : '這道錯題';
    const self = this;

    const modalHtml = `
      <div id="page-mark-modal" class="page-mark-modal-backdrop">
        <div class="page-mark-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="page-mark-modal-title">
          <div class="page-mark-modal-header">
            <h3 id="page-mark-modal-title"><i class="fa-solid fa-star"></i> 標記這頁＆寫個小註記</h3>
            <button type="button" class="page-mark-close-btn" id="btn-close-page-mark-modal" aria-label="關閉"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <div class="page-mark-modal-subtitle">${this.escapeHtmlSafe(rawTitle)}</div>
          <label class="page-mark-input-label" for="page-mark-memo-input">📝 這一題大概在考什麼？（選填，最多 24 字，會顯示在上方重點快捷列）</label>
          <input id="page-mark-memo-input" type="text" maxlength="24" class="page-mark-memo-input"
            value="${this.escapeHtmlSafe(currentMemo)}"
            placeholder="例如：牛頓定律易錯、這題考倒裝句..." />
          <div class="page-mark-modal-actions">
            ${marked ? `
              <button type="button" class="page-mark-btn-remove" id="btn-remove-page-mark">
                <i class="fa-solid fa-trash-can"></i> 取消標記
              </button>
            ` : ''}
            <button type="button" class="page-mark-btn-cancel" id="btn-cancel-page-mark">關閉</button>
            <button type="button" class="page-mark-btn-save" id="btn-save-page-mark">
              <i class="fa-solid fa-check"></i> 儲存標記
            </button>
          </div>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHtml);

    const modal = document.getElementById('page-mark-modal');
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) self.closePageMarkModal();
    });
    document.getElementById('btn-close-page-mark-modal')?.addEventListener('click', () => self.closePageMarkModal());
    document.getElementById('btn-cancel-page-mark')?.addEventListener('click', () => self.closePageMarkModal());
    document.getElementById('btn-remove-page-mark')?.addEventListener('click', () => {
      self.savePageMarkAndMemo(qId, false, '');
      self.closePageMarkModal();
      self.showToast('已取消本題標記');
    });
    const doSave = () => {
      const input = document.getElementById('page-mark-memo-input');
      const memoText = input ? input.value : '';
      self.savePageMarkAndMemo(qId, true, memoText);
      self.closePageMarkModal();
      self.showToast('⭐ 已標記這題重點！');
    };
    document.getElementById('btn-save-page-mark')?.addEventListener('click', doSave);

    const input = document.getElementById('page-mark-memo-input');
    if (input) {
      input.focus();
      input.select();
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); doSave(); }
        else if (e.key === 'Escape') { e.preventDefault(); self.closePageMarkModal(); }
      });
    }
  },

  jumpToQuestionIndex: function(targetIdx) {
    if (!Array.isArray(this.activeQuestions) || this.activeQuestions.length === 0) return;
    const clamped = Math.min(Math.max(0, targetIdx), this.activeQuestions.length - 1);
    if (clamped !== this.currentIndex) {
      this.saveCurrentQuestionScratchState();
      this.currentIndex = clamped;
    }
    this.renderCurrentCard();
    this.scrollToCardTop();
  },

  renderStudyControlsAndBanner: function() {
    const hasQuestions = Array.isArray(this.activeQuestions) && this.activeQuestions.length > 0;
    const bannerEl = document.getElementById('fc-reading-progress-banner');
    const memoBanner = document.getElementById('fc-page-memo-banner');

    if (!hasQuestions) {
      bannerEl?.classList.add('hidden');
      memoBanner?.classList.add('hidden');
      return;
    }
    const q = this.activeQuestions[this.currentIndex];
    if (!q) return;

    const currentMarked = this.isPageMarked(q.id);
    const currentMemo = this.getPageMemo(q.id);

    // 1. 更新標記這頁按鈕狀態
    const markBtn = document.getElementById('btn-card-mark-page');
    if (markBtn) {
      markBtn.classList.toggle('is-marked', currentMarked);
      markBtn.setAttribute('aria-pressed', currentMarked ? 'true' : 'false');
      markBtn.innerHTML = `<i class="${currentMarked ? 'fa-solid' : 'fa-regular'} fa-star"></i> ${currentMarked ? '已標記' : '標記'}`;
      markBtn.title = currentMemo ? `已標記：${currentMemo}（點擊編輯）` : '標記這題並寫下簡短註記';
    }

    // 2. 更新題卡上的註記橫條
    if (memoBanner) {
      if (currentMemo) {
        memoBanner.classList.remove('hidden');
        memoBanner.innerHTML = `<span>📝</span> <span>本題註記：<b>${this.escapeHtmlSafe(currentMemo)}</b></span> <span class="memo-banner-edit"><i class="fa-solid fa-pen"></i> 編輯</span>`;
      } else {
        memoBanner.classList.add('hidden');
        memoBanner.innerHTML = '';
      }
    }

    // 3. 更新重點題快捷跳轉列
    if (bannerEl) {
      const markedItems = [];
      this.activeQuestions.forEach((item, idx) => {
        if (item && this.isPageMarked(item.id)) {
          markedItems.push({ idx, item, memo: this.getPageMemo(item.id) });
        }
      });

      if (markedItems.length === 0) {
        bannerEl.classList.add('hidden');
        bannerEl.innerHTML = '';
      } else {
        bannerEl.innerHTML = `
          <div class="marked-quick-strip">
            <span class="marked-strip-label">⭐ 重點題：</span>
            ${markedItems.map(({ idx, memo }) => `
              <button type="button" class="marked-quick-chip ${idx === this.currentIndex ? 'active' : ''}" data-jump-idx="${idx}">
                第 ${idx + 1} 題${memo ? ` · ${this.escapeHtmlSafe(memo)}` : ''}
              </button>
            `).join('')}
          </div>
        `;
        bannerEl.classList.remove('hidden');

        const self = this;
        bannerEl.querySelectorAll('[data-jump-idx]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const tIdx = parseInt(btn.getAttribute('data-jump-idx'), 10);
            if (!isNaN(tIdx)) self.jumpToQuestionIndex(tIdx);
          });
        });
      }
    }
  },

  bindStudyControlsEvents: function() {
    const self = this;
    document.getElementById('btn-card-mark-page')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const q = self.activeQuestions && self.activeQuestions[self.currentIndex];
      if (q) self.openPageMarkModal(q.id);
    });
    document.getElementById('fc-page-memo-banner')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const q = self.activeQuestions && self.activeQuestions[self.currentIndex];
      if (q) self.openPageMarkModal(q.id);
    });
  },

  bindEvents: function() {
    const self = this;

    // Prev / Next Navigation Arrows
    document.getElementById('fc-prev-btn')?.addEventListener('click', () => self.prevQuestion());
    document.getElementById('fc-next-btn')?.addEventListener('click', () => self.nextQuestion());

    // 九上 / 複習 (七上～八下模擬考) 範圍篩選按鈕與單題歸類切換
    document.getElementById('btn-scope-9a')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      self.toggleScopeFilter('9a');
    });
    document.getElementById('btn-scope-review')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      self.toggleScopeFilter('review');
    });

    // See Explanation Yellow Button & Card Body Click
    const revealBtn = document.getElementById('fc-reveal-btn');
    if (revealBtn) {
      revealBtn.onclick = (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        self.revealAnswer();
      };
      revealBtn.addEventListener('click', (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        self.revealAnswer();
      });
    }

    const diagContainer = document.getElementById('fc-diagram-container');
    const diagImg = document.getElementById('fc-diagram-img');
    if (diagContainer && diagImg) {
      diagContainer.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (diagImg.src) {
          window.UploadModule?.openLightbox('題目附圖高清全螢幕放大檢視', diagImg.src);
        }
      });
    }

    const mainCard = document.getElementById('main-flashcard');
    if (mainCard) {
      mainCard.addEventListener('click', (e) => {
        if (mainCard.classList.contains('scratchpad-active') ||
            e.target.closest('#scratchpad-canvas') ||
            e.target.closest('#fc-diagram-container') || 
            e.target.closest('.fc-interactive-options') || 
            e.target.closest('.fc-option-card') || 
            e.target.closest('.card-action-bar') || 
            e.target.closest('button') || 
            e.target.closest('input') || 
            e.target.closest('textarea')) return;
        if (!self.hasInteractiveOptions && !self.isAnswerRevealed) {
          self.revealAnswer();
        }
      });
    }

    // Interactive Choice Button & Retry Button
    document.getElementById('fc-check-answer-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      self.checkAnswer();
    });

    document.getElementById('btn-retry-question')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      self.retryQuestion();
    });

    // Skip For Later Button (先跳過，晚點做)
    document.getElementById('fc-skip-later-btn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const currentQ = self.activeQuestions[self.currentIndex];
      if (currentQ && self.isQuestionReviewed(currentQ)) {
        self.nextQuestion();
      } else {
        self.skipCurrentQuestion();
      }
    });

    // Feedback Buttons (Mastered / Unmastered)
    document.getElementById('btn-mark-unmastered')?.addEventListener('click', () => self.handleFeedback(false));
    document.getElementById('btn-mark-mastered')?.addEventListener('click', () => self.handleFeedback(true));

    // Note Portal Button (筆記傳送門)
    document.getElementById('btn-note-portal')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      self.openNotePortal();
    });

    // Delete Question From Current Week Only
    document.getElementById('btn-delete-this-week')?.addEventListener('click', (e) => {
      e.stopPropagation();
      self.deleteCurrentQuestionFromWeek();
    });

    // PDF Export Dropdown Actions
    const pdfMainBtn = document.getElementById('export-pdf-main-btn');
    const pdfMenu = document.getElementById('pdf-dropdown-menu');

    if (pdfMainBtn && pdfMenu) {
      pdfMainBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        pdfMenu.classList.toggle('show');
      });

      document.addEventListener('click', () => pdfMenu.classList.remove('show'));
    }

    document.getElementById('export-pdf-test-paper')?.addEventListener('click', () => {
      window.pdfExportUtils.exportTestPaper(self.activeQuestions);
    });

    document.getElementById('export-pdf-answer-paper')?.addEventListener('click', () => {
      window.pdfExportUtils.exportAnswerPaper(self.activeQuestions);
    });

    // Fullscreen Toggle Button Action
    document.getElementById('btn-toggle-fullscreen')?.addEventListener('click', () => {
      document.body.classList.toggle('fullscreen-review-mode');
      const isFullscreen = document.body.classList.contains('fullscreen-review-mode');
      
      if (isFullscreen) {
        if (document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen().catch(() => {});
        }
      } else {
        if (document.exitFullscreen && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }

      const btn = document.getElementById('btn-toggle-fullscreen');
      if (btn) {
        btn.innerHTML = isFullscreen ? '<i class="fa-solid fa-compress"></i> 退出全螢幕' : '<i class="fa-solid fa-expand"></i> 全螢幕';
      }
    });

    // 平板/行動端防誤退出：平板觸控上下滑動絕不自動退出全螢幕複習模式！
    // 嚴格遵守使用者要求：必須等使用者親自點擊「退出全螢幕」按鈕（或桌機按 ESC 鍵）才退出。
    // 監聽原生全螢幕變化事件（如桌機使用者按下 ESC 鍵原生退出時）：即時同步退出全螢幕 UI 狀態，絕不殘留全螢幕滿版樣式！
    const syncFullscreenState = () => {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        document.body.classList.remove('fullscreen-review-mode');
        const btn = document.getElementById('btn-toggle-fullscreen');
        if (btn) {
          btn.innerHTML = '<i class="fa-solid fa-expand"></i> 全螢幕';
        }
      }
    };
    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState);

    // 頂層全域 ESC 鍵監聽（捕獲階段）：確保無論游標焦點在哪，只要按下 ESC 鍵，必定 100% 徹底退出全螢幕、照片放大燈箱、草稿計算板及各類彈窗！
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.code === 'Escape') {
        // 1. 若有照片放大檢視燈箱，優先徹底關閉
        const lightboxModal = document.getElementById('image-lightbox-modal');
        if (lightboxModal && !lightboxModal.classList.contains('hidden')) {
          e.preventDefault();
          document.getElementById('lightbox-close-btn')?.click();
          return;
        }

        // 2. 若有草稿計算板，優先關閉
        const scratchOverlay = document.getElementById('scratchpad-overlay');
        if (scratchOverlay && !scratchOverlay.classList.contains('hidden')) {
          e.preventDefault();
          self.closeScratchpad();
          return;
        }

        // 3. 若有各類提示彈窗或對話框，關閉之
        const openModals = document.querySelectorAll('.modal-overlay:not(.hidden), .guide-modal:not(.hidden)');
        if (openModals.length > 0) {
          e.preventDefault();
          openModals.forEach(m => {
            const closeBtn = m.querySelector('.modal-close-btn, .close-btn, [id*="close"]');
            if (closeBtn) closeBtn.click();
            else m.classList.add('hidden');
          });
          return;
        }

        // 4. 徹底退出全螢幕複習模式與瀏覽器全螢幕
        if (document.body.classList.contains('fullscreen-review-mode') || document.fullscreenElement || document.webkitFullscreenElement) {
          e.preventDefault();
          document.body.classList.remove('fullscreen-review-mode');
          const btn = document.getElementById('btn-toggle-fullscreen');
          if (btn) {
            btn.innerHTML = '<i class="fa-solid fa-expand"></i> 全螢幕';
          }
          if (document.exitFullscreen && document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          } else if (document.webkitExitFullscreen && document.webkitFullscreenElement) {
            document.webkitExitFullscreen().catch(() => {});
          }
        }
      }
    }, true);

    // Global Keyboard Shortcuts for Fullscreen Flashcard Review
    document.addEventListener('keydown', (e) => {
      // Ignore if typing in text inputs or textareas
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;

      // Only handle if in review tab
      if (!document.getElementById('view-review')?.classList.contains('active')) return;
      if (self.activeQuestions.length === 0) return;

      if (['a', 'b', 'c', 'd', 'A', 'B', 'C', 'D'].includes(e.key) && !self.isAnswerRevealed && self.hasInteractiveOptions) {
        self.selectChoice(e.key.toUpperCase());
      } else if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (!self.isAnswerRevealed) {
          if (self.hasInteractiveOptions) {
            self.checkAnswer();
          } else {
            self.revealAnswer();
          }
        }
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        self.prevQuestion();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        self.nextQuestion();
      } else if (e.key === '1') {
        if (self.isAnswerRevealed) self.handleFeedback(false);
      } else if (e.key === '2') {
        if (self.isAnswerRevealed) self.handleFeedback(true);
      } else if (e.key === 'x' || e.key === 'X' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        self.skipCurrentQuestion();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        const scratchOverlay = document.getElementById('scratchpad-overlay');
        if (scratchOverlay?.classList.contains('hidden')) {
          self.openScratchpad();
        } else {
          self.closeScratchpad();
        }
      } else if (e.key === 'Escape') {
        const scratchOverlay = document.getElementById('scratchpad-overlay');
        if (scratchOverlay && !scratchOverlay.classList.contains('hidden')) {
          e.preventDefault();
          self.closeScratchpad();
        } else if (document.body.classList.contains('fullscreen-review-mode')) {
          e.preventDefault();
          document.getElementById('btn-toggle-fullscreen')?.click();
        }
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        document.getElementById('btn-toggle-fullscreen')?.click();
      }
    });

    // Scratchpad Modal Toggle
    document.getElementById('toggle-scratchpad-btn')?.addEventListener('click', () => {
      const scratchOverlay = document.getElementById('scratchpad-overlay');
      if (scratchOverlay && !scratchOverlay.classList.contains('hidden')) {
        self.closeScratchpad();
      } else {
        self.openScratchpad();
      }
    });
    document.getElementById('scratch-close-btn')?.addEventListener('click', () => self.closeScratchpad());
    document.getElementById('scratch-clear-btn')?.addEventListener('click', () => self.clearScratchpad());
    document.getElementById('scratch-undo-btn')?.addEventListener('click', () => self.undoScratchpad());
    document.getElementById('scratch-redo-btn')?.addEventListener('click', () => self.redoScratchpad());

    // Similar Question Interactive Challenge Modal Actions
    document.getElementById('btn-generate-similar-q')?.addEventListener('click', () => self.openSimilarQuestionModal());
    document.getElementById('btn-close-similar-modal')?.addEventListener('click', () => self.closeSimilarQuestionModal());
    document.getElementById('btn-dismiss-similar-question')?.addEventListener('click', () => self.dismissSimilarQuestion());
    document.getElementById('btn-refresh-similar-question')?.addEventListener('click', () => self.refreshSimilarQuestion());
    document.getElementById('btn-add-similar-to-wrong-book')?.addEventListener('click', () => self.addSimilarQuestionToWrongBook());
  },

  BOOKMARK_STORAGE_KEY: 'miley_user_bookmarks_v3',

  getBookmarks: function() {
    try {
      const raw = localStorage.getItem(this.BOOKMARK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          if (!parsed.subjects) parsed.subjects = {};
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Failed to parse bookmarks', e);
    }
    return { subjects: {} };
  },

  saveBookmarkData: function(data) {
    try {
      localStorage.setItem(this.BOOKMARK_STORAGE_KEY, JSON.stringify(data));
    } catch (e) {}
  },

  updateBookmarkHubUI: function() {
    const data = this.getBookmarks();
    const currentSubj = (this.currentSubjectFilter && this.currentSubjectFilter !== 'ALL')
      ? this.currentSubjectFilter
      : ((this.activeQuestions && this.activeQuestions[this.currentIndex]?.subject) || '全科');

    const bm = data.subjects[currentSubj];

    // Top hub button visual state
    const hubBtn = document.getElementById('btn-review-bookmark-hub');
    if (hubBtn) {
      if (bm) {
        hubBtn.classList.add('has-active-bookmark');
        hubBtn.setAttribute('title', `【${currentSubj}】已標籤第 ${bm.displayNum || (bm.index + 1)} 題（點擊跳轉或查看各科）`);
      } else {
        hubBtn.classList.remove('has-active-bookmark');
        hubBtn.setAttribute('title', '標籤：查看與跳轉各科標籤題目');
      }
    }

    // Card pin button on current question
    const pinBtn = document.getElementById('btn-card-pin-bookmark');
    if (pinBtn) {
      if (this.activeQuestions && this.activeQuestions[this.currentIndex]) {
        pinBtn.style.display = 'inline-flex';
        const q = this.activeQuestions[this.currentIndex];
        const isThisQuestionBookmarked = bm && (bm.questionId === q.id || bm.index === this.currentIndex);

        if (isThisQuestionBookmarked) {
          pinBtn.classList.add('pinned');
          pinBtn.innerHTML = '<i class="fa-solid fa-bookmark"></i> <span class="card-pin-label">已標籤此題</span>';
          pinBtn.setAttribute('title', `此題目前已設定為【${currentSubj}】的研讀標籤（點擊取消）`);
        } else {
          pinBtn.classList.remove('pinned');
          pinBtn.innerHTML = '<i class="fa-regular fa-bookmark"></i> <span class="card-pin-label">標籤此題</span>';
          pinBtn.setAttribute('title', `點擊將此題設為【${currentSubj}】的研讀標籤`);
        }
      } else {
        pinBtn.style.display = 'none';
      }
    }

    // Check resume prompt chip
    this.checkResumePrompt();
  },

  togglePinCurrentQuestion: function() {
    if (!this.activeQuestions || !this.activeQuestions[this.currentIndex]) return;
    const q = this.activeQuestions[this.currentIndex];
    const data = this.getBookmarks();
    const currentSubj = (this.currentSubjectFilter && this.currentSubjectFilter !== 'ALL')
      ? this.currentSubjectFilter
      : (q.subject || '全科');

    const existing = data.subjects[currentSubj];

    if (existing && (existing.questionId === q.id || existing.index === this.currentIndex)) {
      // Toggle off
      delete data.subjects[currentSubj];
      this.saveBookmarkData(data);
      this.updateBookmarkHubUI();
      window.UploadModule?.showToast?.(`已取消【${currentSubj}】第 ${this.currentIndex + 1} 題的標籤`);
    } else {
      // Set/update bookmark to this question
      data.subjects[currentSubj] = {
        subject: currentSubj,
        questionId: q.id,
        index: this.currentIndex,
        displayNum: this.currentIndex + 1,
        total: this.activeQuestions.length,
        concept: q.concept || '',
        monday: this.currentMondayFilter || 'ALL',
        timestamp: Date.now()
      };
      this.saveBookmarkData(data);
      this.updateBookmarkHubUI();
      window.UploadModule?.showToast?.(`已將【${currentSubj}】標籤設在「第 ${this.currentIndex + 1} 題」！`, 'success');
    }
  },

  deleteBookmark: function(subj) {
    const data = this.getBookmarks();
    if (data.subjects[subj]) {
      delete data.subjects[subj];
      this.saveBookmarkData(data);
      this.updateBookmarkHubUI();
      this.renderBookmarkPopover();
      window.UploadModule?.showToast?.(`已移除【${subj}】的標籤記錄`);
    }
  },

  toggleBookmarkPopover: function(forceState = null) {
    const popover = document.getElementById('review-bookmark-popover');
    if (!popover) return;
    const isHidden = popover.classList.contains('hidden');
    const shouldShow = forceState !== null ? forceState : isHidden;

    if (shouldShow) {
      this.renderBookmarkPopover();
      popover.classList.remove('hidden');
    } else {
      popover.classList.add('hidden');
    }
  },

  renderBookmarkPopover: function() {
    const container = document.getElementById('bookmark-popover-content');
    if (!container) return;

    const data = this.getBookmarks();
    const currentSubj = (this.currentSubjectFilter && this.currentSubjectFilter !== 'ALL')
      ? this.currentSubjectFilter
      : ((this.activeQuestions && this.activeQuestions[this.currentIndex]?.subject) || '全科');

    const bm = data.subjects[currentSubj];

    let html = '';

    // 1. Current Subject Bookmark Card
    if (bm) {
      const isCurrentlyOnBookmark = (bm.index === this.currentIndex);
      html += `
        <div class="bm-current-subject-card">
          <div class="bm-card-head">
            <span class="bm-subj-pill ${currentSubj}">${currentSubj}</span>
            <span class="bm-progress-text">已標籤題目：第 ${bm.displayNum || (bm.index + 1)} / ${bm.total || this.activeQuestions.length} 題</span>
          </div>
          <div class="bm-concept-snippet" title="${bm.concept || ''}">
            <i class="fa-solid fa-bookmark" style="color: #fbbf24; margin-right: 4px;"></i>${bm.concept ? '#' + bm.concept : '標籤題目'}
          </div>
          ${isCurrentlyOnBookmark ? `
            <button type="button" class="bm-jump-btn active-stay" id="btn-bm-stay-current">
              <i class="fa-solid fa-circle-check"></i> 目前正在此標籤題目（第 ${bm.displayNum || (bm.index + 1)} 題）
            </button>
          ` : `
            <button type="button" class="bm-jump-btn" data-jump-subject="${currentSubj}">
              <i class="fa-solid fa-location-arrow"></i> 立即跳轉至【${currentSubj}】標籤（第 ${bm.displayNum || (bm.index + 1)} 題）➔
            </button>
          `}
        </div>
      `;
    } else {
      html += `
        <div class="bm-current-subject-card bm-unbookmarked">
          <div class="bm-card-head">
            <span class="bm-subj-pill ${currentSubj}">${currentSubj}</span>
            <span class="bm-progress-text" style="color: var(--text-muted); font-weight: normal;">尚未設定標籤</span>
          </div>
          <div class="bm-concept-snippet">
            <i class="fa-regular fa-bookmark" style="margin-right: 4px; opacity: 0.7;"></i>遇到想記錄的題目時，點擊卡片右上角「標籤此題」即可標記！
          </div>
          ${this.activeQuestions && this.activeQuestions.length > 0 ? `
            <button type="button" class="bm-jump-btn" id="btn-bm-set-now" style="background: rgba(245, 158, 11, 0.18); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.4);">
              <i class="fa-solid fa-bookmark"></i> 將目前這題（第 ${this.currentIndex + 1} 題）設為標籤
            </button>
          ` : ''}
        </div>
      `;
    }

    // 2. All Bookmarked Subjects List
    const allBookmarkedSubjs = Object.keys(data.subjects).filter(s => s !== currentSubj);

    if (allBookmarkedSubjs.length > 0) {
      html += `
        <div class="bm-section-title">
          <i class="fa-solid fa-layer-group"></i> 其他科目已標籤題目
        </div>
      `;

      allBookmarkedSubjs.forEach(subj => {
        const otherBm = data.subjects[subj];
        if (!otherBm) return;
        const timeAgo = this.formatRelativeTime(otherBm.timestamp);
        html += `
          <div class="bm-subject-row">
            <div class="bm-row-left">
              <span class="bm-subj-pill ${subj}">${subj}</span>
              <div class="bm-row-info">
                <div class="bm-row-progress">第 ${otherBm.displayNum || (otherBm.index + 1)} 題 <span style="font-size: 0.74rem; font-weight: normal; color: var(--text-muted);">/ 共 ${otherBm.total} 題</span></div>
                <div class="bm-row-concept" title="${otherBm.concept || ''}">${otherBm.concept ? '#' + otherBm.concept : timeAgo}</div>
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
              <button type="button" class="bm-row-jump-btn" data-jump-subject="${subj}">
                跳轉 <i class="fa-solid fa-arrow-right"></i>
              </button>
              <button type="button" class="bm-delete-btn" data-delete-subject="${subj}" title="刪除此科標籤">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>
          </div>
        `;
      });
    }

    container.innerHTML = html;

    // Bind jumps
    container.querySelectorAll('[data-jump-subject]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetSubj = btn.getAttribute('data-jump-subject');
        this.jumpToSubjectBookmark(targetSubj);
      });
    });

    // Bind deletes
    container.querySelectorAll('[data-delete-subject]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetSubj = btn.getAttribute('data-delete-subject');
        this.deleteBookmark(targetSubj);
      });
    });

    // Bind set now
    const setNowBtn = container.querySelector('#btn-bm-set-now');
    if (setNowBtn) {
      setNowBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.togglePinCurrentQuestion();
        this.renderBookmarkPopover();
      });
    }

    const stayBtn = container.querySelector('#btn-bm-stay-current');
    if (stayBtn) {
      stayBtn.addEventListener('click', () => {
        this.toggleBookmarkPopover(false);
      });
    }
  },

  jumpToSubjectBookmark: function(targetSubj) {
    const data = this.getBookmarks();
    const bm = data.subjects[targetSubj];
    this.toggleBookmarkPopover(false);

    if (!bm) return;

    const currentSubj = this.currentSubjectFilter || 'ALL';
    const isSameSubj = (currentSubj === targetSubj) || (targetSubj === '全科' && currentSubj === 'ALL');

    if (isSameSubj && this.activeQuestions.length > 0) {
      this.currentIndex = Math.min(Math.max(0, bm.index || 0), this.activeQuestions.length - 1);
      this.renderCurrentCard();
      this.scrollToCardTop();
      window.UploadModule?.showToast?.(`已跳轉至【${targetSubj}】標籤（第 ${this.currentIndex + 1} 題）！`, 'success');
    } else {
      if (window.app) {
        window.app.startReviewWithFilter(targetSubj, bm.monday || 'ALL', false, bm.index || 0);
        window.UploadModule?.showToast?.(`已切換至【${targetSubj}】並跳轉至標籤（第 ${(bm.index || 0) + 1} 題）！`, 'success');
      }
    }
  },

  checkResumePrompt: function() {
    const chip = document.getElementById('bookmark-resume-chip');
    if (!chip) return;

    if (!this.activeQuestions || this.activeQuestions.length === 0) {
      chip.classList.add('hidden');
      return;
    }

    const data = this.getBookmarks();
    const currentSubj = (this.currentSubjectFilter && this.currentSubjectFilter !== 'ALL')
      ? this.currentSubjectFilter
      : ((this.activeQuestions && this.activeQuestions[this.currentIndex]?.subject) || '全科');

    const bm = data.subjects[currentSubj];
    if (bm && bm.index !== this.currentIndex) {
      const textEl = document.getElementById('bookmark-resume-text');
      if (textEl) {
        textEl.innerText = `標籤記在第 ${bm.displayNum || (bm.index + 1)} 題`;
      }
      chip.classList.remove('hidden');

      const jumpBtn = document.getElementById('btn-resume-jump');
      if (jumpBtn) {
        jumpBtn.onclick = (e) => {
          e.stopPropagation();
          this.jumpToSubjectBookmark(currentSubj);
          chip.classList.add('hidden');
        };
      }
    } else {
      chip.classList.add('hidden');
    }
  },

  formatRelativeTime: function(timestamp) {
    if (!timestamp) return '';
    const diffMs = Date.now() - timestamp;
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return '剛剛';
    if (diffMin < 60) return `${diffMin} 分鐘前`;
    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours} 小時前`;
    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays} 天前`;
  },

  bindBookmarkEvents: function() {
    const self = this;

    // Hub button toggle
    const hubBtn = document.getElementById('btn-review-bookmark-hub');
    const popover = document.getElementById('review-bookmark-popover');
    if (hubBtn && popover) {
      hubBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        self.toggleBookmarkPopover();
      });

      document.getElementById('btn-close-bookmark-popover')?.addEventListener('click', (e) => {
        e.stopPropagation();
        self.toggleBookmarkPopover(false);
      });

      document.addEventListener('click', (e) => {
        if (!e.target.closest('.review-bookmark-dropdown-wrap')) {
          self.toggleBookmarkPopover(false);
        }
      });
    }

    // Card Pin Bookmark
    document.getElementById('btn-card-pin-bookmark')?.addEventListener('click', (e) => {
      e.stopPropagation();
      self.togglePinCurrentQuestion();
    });
  },

  motivationalQuotes: [
    '✨ 每一道弄懂的錯題，都是離滿分更近一步的勳章！戰勝盲點，未來的你會感謝現在堅持的自己 🚀',
    '🔥 錯題是最好的老師！今天搞懂一個觀念，明天考試就多拿幾分 💪',
    '🌟 勇敢面對盲點，把不懂變精通！你的每一次複習，都在為夢想積蓄能量 💡',
    '🚀 堅持是世界上最棒的超能力！把錯題變成得分點，你遠比想像中更優秀 ✨',
    '🎯 弄懂一道錯題，勝過盲目做十題！專注當下，每一刻進步都算數 🔥'
  ],

  updateMotivationalQuote: function() {
    const mottoEl = document.getElementById('review-motto-text');
    if (mottoEl) {
      const idx = Math.floor(Math.random() * this.motivationalQuotes.length);
      mottoEl.innerHTML = `<i class="fa-solid fa-quote-left" style="font-size: 0.75rem; margin-right: 4px; opacity: 0.6;"></i> ${this.motivationalQuotes[idx]}`;
    }
  },

  currentSubjectFilter: null,
  currentMondayFilter: null,
  currentScopeFilter: 'ALL',

  toggleScopeFilter: function(scope) {
    if (this.currentScopeFilter === scope) {
      this.currentScopeFilter = 'ALL';
    } else {
      this.currentScopeFilter = scope;
    }
    this.saveCurrentQuestionScratchState();
    if (window.app && typeof window.app.updateSidebarCounts === 'function') {
      window.app.updateSidebarCounts();
    }
    this.loadReviewQueue(this.currentSubjectFilter, this.currentMondayFilter);
  },

  updateScopeFilterButtonsUI: function(count9a = 0, countReview = 0) {
    const btn9a = document.getElementById('btn-scope-9a');
    const btnReview = document.getElementById('btn-scope-review');
    const count9aEl = document.getElementById('scope-count-9a');
    const countRevEl = document.getElementById('scope-count-review');

    if (count9aEl) count9aEl.innerText = String(count9a);
    if (countRevEl) countRevEl.innerText = String(countReview);
    if (btn9a) btn9a.classList.toggle('active', this.currentScopeFilter === '9a');
    if (btnReview) btnReview.classList.toggle('active', this.currentScopeFilter === 'review');
  },

  handleToggleCurrentQuestionScope: function() {
    if (!this.activeQuestions || this.activeQuestions.length === 0) return;
    const q = this.activeQuestions[this.currentIndex];
    if (!q || !window.dataManager?.toggleQuestionScope) return;

    this.saveCurrentQuestionScratchState();
    const newScope = window.dataManager.toggleQuestionScope(q.id);
    const labelText = (newScope === '9a') ? '九上（本學期段考進度）' : '複習（七上～八下模擬考範圍）';
    this.showToast(`📌 已將此題手動歸類為【${labelText}】！`);

    if (window.app && typeof window.app.updateSidebarCounts === 'function') {
      window.app.updateSidebarCounts();
    }
    const keepIdx = this.currentIndex;
    this.loadReviewQueue(this.currentSubjectFilter, this.currentMondayFilter, keepIdx);
  },

  loadReviewQueue: function(subjectFilter = null, mondayFilter = null, targetIndex = null) {
    if (subjectFilter !== undefined) this.currentSubjectFilter = subjectFilter;
    if (mondayFilter !== undefined) {
      this.currentMondayFilter = mondayFilter;
    }
    this.loadSkippedQuestionIds();
    this.cleanUpCompletedSkippedQuestions();

    const welcomeStage = document.getElementById('review-welcome-stage');
    const cardContainer = document.getElementById('review-card-container');
    const reviewHeader = document.querySelector('.review-header');

    if (reviewHeader) reviewHeader.classList.remove('hidden');

    const isUnselected = !this.currentSubjectFilter && !this.currentMondayFilter;
    if (isUnselected) {
      if (welcomeStage) welcomeStage.classList.remove('hidden');
      if (cardContainer) cardContainer.classList.add('hidden');
      this.renderWelcomeHero();
      return;
    }

    // Filters are selected -> show flashcard review container!
    if (welcomeStage) welcomeStage.classList.add('hidden');
    if (cardContainer) cardContainer.classList.remove('hidden');

    const targetSubject = this.currentSubjectFilter || 'ALL';
    const targetMonday = this.currentMondayFilter || 'ALL';

    let list = window.dataManager.getAll();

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

    if (targetSubject && targetSubject !== 'ALL') {
      list = list.filter(q => isSubjMatch(q.subject, targetSubject));
    }

    if (targetMonday && targetMonday !== 'ALL' && targetMonday !== 'undefined') {
      list = list.filter(q => window.dataManager.isQuestionInMonday(q, targetMonday));
    }

    // 統計當前週次與科目下「九上」與「複習」各自題數，並套用範圍篩選
    let count9a = 0;
    let countReview = 0;
    list.forEach(q => {
      const sc = window.dataManager?.getQuestionScope ? window.dataManager.getQuestionScope(q) : '9a';
      if (sc === '9a') count9a++;
      else countReview++;
    });
    this.updateScopeFilterButtonsUI(count9a, countReview);

    if (this.currentScopeFilter === '9a' || this.currentScopeFilter === 'review') {
      list = list.filter(q => {
        const sc = window.dataManager?.getQuestionScope ? window.dataManager.getQuestionScope(q) : '9a';
        return sc === this.currentScopeFilter;
      });
    }

    // Miley's sorting rule:
    // 1. Sort all matched questions deterministically by insertion order (先放的排前面，後放的排後面；跨裝置 100% 一致對齊)
    list.sort((a, b) => {
      const keyA = window.dataManager.getQuestionSortKey(a);
      const keyB = window.dataManager.getQuestionSortKey(b);
      return keyA.localeCompare(keyB);
    });

    // 2. Reviewed questions in front, unreviewed questions after
    const reviewed = list.filter(q => this.isQuestionReviewed(q));
    const unreviewed = list.filter(q => !this.isQuestionReviewed(q));

    // 3. Unreviewed sorting: skipped questions ("先跳過，晚點做") are permanently deferred to the very end
    unreviewed.sort((a, b) => {
      const isSkipA = this.skippedQuestionIds && this.skippedQuestionIds.has(a.id);
      const isSkipB = this.skippedQuestionIds && this.skippedQuestionIds.has(b.id);
      if (!isSkipA && isSkipB) return -1;
      if (isSkipA && !isSkipB) return 1;
      if (isSkipA && isSkipB) {
        const idxA = this.skippedOrderList.indexOf(a.id);
        const idxB = this.skippedOrderList.indexOf(b.id);
        if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      }
      const keyA = window.dataManager.getQuestionSortKey(a);
      const keyB = window.dataManager.getQuestionSortKey(b);
      return keyA.localeCompare(keyB);
    });

    this.activeQuestions = [...reviewed, ...unreviewed];

    if (targetIndex !== null && typeof targetIndex === 'number' && this.activeQuestions.length > 0) {
      this.currentIndex = Math.min(Math.max(0, targetIndex), this.activeQuestions.length - 1);
    } else {
      // Direct focus onto the first unreviewed question
      this.currentIndex = (reviewed.length < this.activeQuestions.length) ? reviewed.length : 0;
    }
    this.updateMotivationalQuote();
    this.renderCurrentCard();
    this.checkResumePrompt();
  },

  renderWelcomeHero: function() {
    const allQuestions = window.dataManager.getAll();
    const defeatedCount = allQuestions.filter(q => q.isArchived || (q.consecutiveMastered || 0) > 0).length;

    const welcomeTitleEl = document.getElementById('hero-welcome-title-text');
    if (welcomeTitleEl) {
      welcomeTitleEl.innerText = '🐾 歡迎回到麥麥錯題複習特訓營 · 點選科目或週次開始挑戰！';
    }

    const countEl = document.getElementById('defeated-monsters-count');
    if (countEl) countEl.innerText = defeatedCount;

    const rateEl = document.getElementById('mastery-rate-badge');
    if (rateEl) {
      const total = allQuestions.length || 1;
      const pct = Math.round((defeatedCount / total) * 100);
      rateEl.innerHTML = `<i class="fa-solid fa-shield-halved"></i> 討伐率 ${pct}% (${defeatedCount}/${allQuestions.length}題)`;
    }
  },

  bindWelcomeEvents: function() {
    const attackBtn = document.getElementById('btn-attack-monster');
    const monsterChar = document.getElementById('monster-character');
    
    const doAttack = () => {
      const slashFx = document.getElementById('battle-slash-fx');
      const dmgPopup = document.getElementById('damage-popup');
      const hpFill = document.getElementById('monster-hp-fill');

      if (monsterChar) {
        monsterChar.classList.remove('hit-shake');
        void monsterChar.offsetWidth;
        monsterChar.classList.add('hit-shake');
      }

      if (slashFx) {
        slashFx.classList.remove('active');
        void slashFx.offsetWidth;
        slashFx.classList.add('active');
      }

      if (dmgPopup) {
        const damages = ['CRITICAL -9999!', 'SWORD SLASH -5800!', 'CONCEPT HIT -8888!', 'PERFECT! -12000!'];
        const randomDmg = damages[Math.floor(Math.random() * damages.length)];
        dmgPopup.innerText = randomDmg;
      }

      if (hpFill) {
        const currentHp = Math.max(10, Math.floor(Math.random() * 60) + 20);
        hpFill.style.width = `${currentHp}%`;
      }
    };

    if (attackBtn) attackBtn.addEventListener('click', doAttack);
    if (monsterChar) monsterChar.addEventListener('click', doAttack);
  },

  prevQuestion: function() {
    if (this.activeQuestions.length === 0) return;
    this.saveCurrentQuestionScratchState();
    this.currentIndex = (this.currentIndex - 1 + this.activeQuestions.length) % this.activeQuestions.length;
    this.renderCurrentCard();
    this.scrollToCardTop();
  },

  nextQuestion: function() {
    if (this.activeQuestions.length === 0) return;
    this.saveCurrentQuestionScratchState();
    this.currentIndex = (this.currentIndex + 1) % this.activeQuestions.length;
    this.renderCurrentCard();
    this.scrollToCardTop();
  },

  isQuestionReviewed: function(q) {
    if (!q) return false;
    const currentMonday = this.currentMondayFilter || window.app?.currentMondayFilter;
    const sessionKey = (currentMonday && currentMonday !== 'ALL') ? `${currentMonday}::${q.id}` : q.id;
    if (this.sessionReviewedIds && this.sessionReviewedIds.has(sessionKey)) return true;
    if (window.dataManager && typeof window.dataManager.isQuestionReviewed === 'function') {
      return window.dataManager.isQuestionReviewed(q, currentMonday);
    }
    if (currentMonday && currentMonday !== 'ALL') {
      if (Array.isArray(q.reviewedMondays) && q.reviewedMondays.includes(currentMonday)) return true;
      if (q.isArchived === true || (q.consecutiveMastered || 0) >= 2) return true;
      return false;
    }
    if (q.lastReviewDecision === 'unmastered' && q.mondayDate && (!Array.isArray(q.reviewedMondays) || !q.reviewedMondays.includes(q.mondayDate))) {
      return false;
    }
    return q.isReviewed === true || q.reviewStatus === 'reviewed' || (Array.isArray(q.reviewedMondays) && q.reviewedMondays.length > 0) || !!q.lastReviewDecision;
  },

  reorderQueueReviewedFirst: function() {
    if (!this.activeQuestions || this.activeQuestions.length <= 1) return;
    this.cleanUpCompletedSkippedQuestions();
    const reviewed = [];
    const unreviewed = [];

    for (let i = 0; i < this.activeQuestions.length; i++) {
      const q = this.activeQuestions[i];
      if (this.isQuestionReviewed(q)) {
        reviewed.push(q);
      } else {
        unreviewed.push(q);
      }
    }

    // Preserve natural chronological sort key within each group (先放的在前，後放的在後)
    if (window.dataManager && typeof window.dataManager.getQuestionSortKey === 'function') {
      reviewed.sort((a, b) => {
        const keyA = window.dataManager.getQuestionSortKey(a);
        const keyB = window.dataManager.getQuestionSortKey(b);
        return keyA.localeCompare(keyB);
      });
      unreviewed.sort((a, b) => {
        const isSkipA = this.skippedQuestionIds && this.skippedQuestionIds.has(a.id);
        const isSkipB = this.skippedQuestionIds && this.skippedQuestionIds.has(b.id);
        // 被跳過的難題永久堅定留在未複習隊列的最末尾（直到所有其他未跳過題目都完成）
        if (!isSkipA && isSkipB) return -1;
        if (isSkipA && !isSkipB) return 1;
        if (isSkipA && isSkipB) {
          const idxA = this.skippedOrderList.indexOf(a.id);
          const idxB = this.skippedOrderList.indexOf(b.id);
          if (idxA !== -1 && idxB !== -1) return idxA - idxB;
        }
        const keyA = window.dataManager.getQuestionSortKey(a);
        const keyB = window.dataManager.getQuestionSortKey(b);
        return keyA.localeCompare(keyB);
      });
    }

    this.activeQuestions = [...reviewed, ...unreviewed];
  },

  skipCurrentQuestion: function() {
    if (!this.activeQuestions || this.activeQuestions.length <= 1) {
      this.showToast('ℹ️ 目前只有 1 道題目，無法再往後排囉！');
      return;
    }

    const currentQ = this.activeQuestions[this.currentIndex];
    if (!currentQ) return;

    const isReviewed = this.isQuestionReviewed(currentQ);
    if (isReviewed) {
      this.showToast('ℹ️ 本題已是【已複習】狀態，直接前往下一題！');
      this.nextQuestion();
      return;
    }

    this.saveCurrentQuestionScratchState();

    this.addSkippedQuestionId(currentQ.id);

    // 移至隊列最後一題
    const [item] = this.activeQuestions.splice(this.currentIndex, 1);
    this.activeQuestions.push(item);
    this.showToast('⏭️ 已將本題移至【隊列最後一題】並永久記憶，先做其它題目再來挑戰！');

    // 重新排序 unreviewed 隊列，確保被跳過題目堅定排列在所有未複習題目之後
    this.reorderQueueReviewedFirst();

    const reviewedCount = this.activeQuestions.filter(q => this.isQuestionReviewed(q)).length;
    // 下一題為目前第一個未被複習的題目（絕非被跳過的題目）
    if (this.currentIndex >= this.activeQuestions.length || this.currentIndex < reviewedCount) {
      this.currentIndex = reviewedCount;
    }

    this.renderCurrentCard();
    this.scrollToCardTop();
  },

  scrollToCardTop: function() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    const mainContent = document.querySelector('.main-content');
    if (mainContent) mainContent.scrollTo({ top: 0, behavior: 'smooth' });
    const mainCard = document.getElementById('main-flashcard');
    if (mainCard) {
      mainCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  },

  updateProgressDisplay: function() {
    const total = this.activeQuestions ? this.activeQuestions.length : 0;
    const currentIndexEl = document.getElementById('review-current-index');
    const fillEl = document.getElementById('review-progress-fill');
    const thumbEl = document.getElementById('review-progress-thumb');

    if (total === 0) {
      if (currentIndexEl) currentIndexEl.innerText = `題目 0 / 0`;
      if (fillEl) fillEl.style.width = `0%`;
      if (thumbEl) thumbEl.style.left = `0%`;
      this.renderProgressTicks();
      return;
    }

    const reviewedCount = this.activeQuestions.filter(q => this.isQuestionReviewed(q)).length;
    const unreviewedCount = total - reviewedCount;
    const currentNum = Math.min(this.currentIndex + 1, total);

    if (currentIndexEl) {
      currentIndexEl.innerHTML = `
        <span class="idx-text" title="目前第 ${currentNum} 題／共 ${total} 題">${currentNum}/${total}</span>
        <span class="review-status-counter-chips">
          <span class="chip-reviewed" title="已複習 ${reviewedCount} 題"><i class="fa-solid fa-circle-check"></i> 已複習 ${reviewedCount}</span>
          <span class="chip-unreviewed" title="待複習 ${unreviewedCount} 題"><i class="fa-solid fa-hourglass-half"></i> 待複習 ${unreviewedCount}</span>
        </span>
      `;
    }

    // Train progress: Miley requested:
    // "你應該要把做完的題目往前排，然後把還沒有做完的往後排，這樣你也可以符合你的那一條進度條。"
    let trackFillPercent = 0;
    if (total > 1) {
      if (reviewedCount >= total) {
        trackFillPercent = 100;
      } else {
        const frontierIndex = Math.max(reviewedCount, this.currentIndex);
        trackFillPercent = Math.min(100, Math.max(0, (frontierIndex / (total - 1)) * 100));
      }
    } else {
      trackFillPercent = reviewedCount > 0 ? 100 : 0;
    }

    const currentPercent = total > 1 ? (this.currentIndex / (total - 1)) * 100 : 0;

    if (fillEl) {
      fillEl.style.width = `${trackFillPercent}%`;
    }
    if (thumbEl) {
      thumbEl.style.left = `${currentPercent}%`;
    }

    this.renderProgressTicks();
  },

  renderProgressTicks: function() {
    const ticksContainer = document.getElementById('review-progress-ticks');
    if (!ticksContainer) return;
    
    const total = this.activeQuestions ? this.activeQuestions.length : 0;
    if (total <= 1) {
      ticksContainer.innerHTML = '';
      return;
    }

    ticksContainer.classList.toggle('compact-ticks', total > 16);
    ticksContainer.classList.toggle('ultra-compact-ticks', total > 32);

    // Rebuild DOM if tick count changed
    if (ticksContainer.children.length !== total) {
      ticksContainer.innerHTML = '';
      for (let i = 0; i < total; i++) {
        const dot = document.createElement('div');
        dot.className = 'progress-tick-dot';
        const percent = (i / (total - 1)) * 100;
        dot.style.left = `${percent}%`;
        dot.dataset.index = i;

        const label = document.createElement('span');
        label.className = 'station-num-label';
        label.textContent = (i + 1).toString();
        dot.appendChild(label);

        // Direct click event to jump to question card immediately
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          const targetIndex = parseInt(dot.dataset.index, 10);
          if (!isNaN(targetIndex) && targetIndex !== this.currentIndex) {
            this.saveCurrentQuestionScratchState();
            this.currentIndex = targetIndex;
            this.renderCurrentCard();
            this.scrollToCardTop();
            
            const thumb = document.getElementById('review-progress-thumb');
            if (thumb) {
              thumb.classList.remove('snap-bounce');
              void thumb.offsetWidth;
              thumb.classList.add('snap-bounce');
            }
          }
        });

        ticksContainer.appendChild(dot);
      }
    }

    // Update active / passed / reviewed classes on dots
    const dots = ticksContainer.querySelectorAll('.progress-tick-dot');
    dots.forEach((dot, idx) => {
      const q = this.activeQuestions[idx];
      const isRev = q ? this.isQuestionReviewed(q) : false;
      dot.classList.toggle('tick-reviewed', isRev);
      dot.classList.toggle('tick-unreviewed', !isRev);
      dot.classList.toggle('passed', idx <= this.currentIndex);
      dot.classList.toggle('current', idx === this.currentIndex);
      dot.title = `第 ${idx + 1} 題：${isRev ? '已複習 (點擊直接跳轉做題)' : '未複習 (點擊直接跳轉做題)'}`;
    });
  },

  bindProgressScrubberEvents: function() {
    const self = this;
    const wrapper = document.getElementById('review-progress-wrapper');
    const track = document.getElementById('review-progress-track');
    const thumb = document.getElementById('review-progress-thumb');
    const tooltip = document.getElementById('review-scrub-tooltip');
    if (!wrapper || !track) return;

    let isDragging = false;

    function getIndexFromPointer(clientX) {
      const rect = track.getBoundingClientRect();
      const total = self.activeQuestions ? self.activeQuestions.length : 0;
      if (total <= 1 || rect.width === 0) return 0;

      const offsetX = Math.max(0, Math.min(clientX - rect.left, rect.width));
      const fraction = offsetX / rect.width;
      // Snap to nearest discrete question index (0 to total - 1)
      const nearest = Math.round(fraction * (total - 1));
      return Math.max(0, Math.min(total - 1, nearest));
    }

    function updateTooltip(targetIndex) {
      if (!tooltip) return;
      const total = self.activeQuestions ? self.activeQuestions.length : 0;
      if (total === 0) return;

      tooltip.innerHTML = `🚂 <strong>學習號列車</strong>`;
      
      const targetPercent = total > 1 ? (targetIndex / (total - 1)) * 100 : 100;
      tooltip.style.left = `${targetPercent}%`;
      tooltip.classList.remove('hidden');
    }

    function handleScrub(e, isFinal = false) {
      const total = self.activeQuestions ? self.activeQuestions.length : 0;
      if (total <= 1) return;

      const targetIndex = getIndexFromPointer(e.clientX);
      updateTooltip(targetIndex);

      if (targetIndex !== self.currentIndex) {
        self.currentIndex = targetIndex;
        self.renderCurrentCard();
        
        // Trigger magnetic snap visual bump on thumb
        if (thumb) {
          thumb.classList.remove('snap-bounce');
          void thumb.offsetWidth; // trigger reflow
          thumb.classList.add('snap-bounce');
        }
      } else {
        self.updateProgressDisplay();
      }

      if (isFinal) {
        self.scrollToCardTop();
      }
    }

    wrapper.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      isDragging = true;
      wrapper.classList.add('dragging');
      wrapper.setPointerCapture(e.pointerId);
      handleScrub(e, false);
    });

    wrapper.addEventListener('pointermove', (e) => {
      if (isDragging) {
        e.preventDefault();
        handleScrub(e, false);
      } else {
        const total = self.activeQuestions ? self.activeQuestions.length : 0;
        if (total > 1) {
          const targetIndex = getIndexFromPointer(e.clientX);
          updateTooltip(targetIndex);
        }
      }
    });

    wrapper.addEventListener('pointerup', (e) => {
      if (isDragging) {
        isDragging = false;
        wrapper.classList.remove('dragging');
        try { wrapper.releasePointerCapture(e.pointerId); } catch(err) {}
        handleScrub(e, true);
        setTimeout(() => {
          if (!isDragging) tooltip?.classList.add('hidden');
        }, 800);
      }
    });

    wrapper.addEventListener('pointercancel', (e) => {
      isDragging = false;
      wrapper.classList.remove('dragging');
      tooltip?.classList.add('hidden');
    });

    wrapper.addEventListener('mouseleave', () => {
      if (!isDragging) {
        tooltip?.classList.add('hidden');
      }
    });
  },

  extractOptions: function(stem) {
    if (!stem || typeof stem !== 'string') return { hasOptions: false, stemMain: stem, options: null };

    // Strict Option Delimiter:
    // Matches option markers like '○ (A)', '(A)', '○ A.', 'A.' preceded by start of string, newline, or bullets (○, ◉, ●, etc.)
    // It MUST NOT match capital letters inside formulas, words or LaTeX commands (e.g. \overline{AB})
    const optDelimRegex = /(?:^|\n|\r)\s*(?:(?:[○●◉◎◈◆◇■□※★☆▲△▼▽✔✓✘✗✕☑]\s*\(?([A-E])\)?)|(?:\(([A-E])\))|(?:([A-E])[\.、]))\s*/g;
    const matches = [...stem.matchAll(optDelimRegex)];

    if (matches && matches.length >= 2) {
      const stemMain = stem.substring(0, matches[0].index).trim();
      const opts = {};
      for (let i = 0; i < matches.length; i++) {
        const m = matches[i];
        const letter = (m[1] || m[2] || m[3]).toUpperCase();
        const start = m.index + m[0].length;
        const end = (i + 1 < matches.length) ? matches[i + 1].index : stem.length;
        const text = stem.substring(start, end).trim();
        if (letter && text) {
          opts[letter] = text;
        }
      }

      if (Object.keys(opts).length >= 2) {
        return { hasOptions: true, stemMain: stemMain, options: opts };
      }
    }

    return { hasOptions: false, stemMain: stem, options: null };
  },

  selectChoice: function(choice) {
    if (this.isAnswerRevealed) return;
    if (this.eliminatedChoices && this.eliminatedChoices.has(choice)) {
      // Subtle hint shake that this option is eliminated, tap ✖ to restore
      const card = document.querySelector(`.fc-option-card[data-choice="${choice}"]`);
      if (card) {
        card.classList.add('shake-eliminated');
        setTimeout(() => card.classList.remove('shake-eliminated'), 350);
      }
      return;
    }
    this.selectedChoice = choice;

    const cards = document.querySelectorAll('.fc-option-card');
    cards.forEach(card => {
      const c = card.getAttribute('data-choice');
      if (c === choice) {
        card.classList.add('selected');
        card.setAttribute('aria-checked', 'true');
      } else {
        card.classList.remove('selected');
        card.setAttribute('aria-checked', 'false');
      }
    });

    // Hide any previous warning banner
    const banner = document.getElementById('fc-check-result-banner');
    if (banner && banner.classList.contains('banner-warning')) {
      banner.classList.add('hidden');
    }

    // Dynamic button update
    const checkBtn = document.getElementById('fc-check-answer-btn');
    if (checkBtn) {
      checkBtn.classList.add('ready-to-check');
      checkBtn.innerHTML = `<i class="fa-solid fa-circle-check"></i> 對答案 (已選 ${choice})`;
    }
  },

  toggleElimination: function(choice) {
    if (this.isAnswerRevealed) return;
    if (!choice) return;
    if (!this.eliminatedChoices) this.eliminatedChoices = new Set();

    const card = document.querySelector(`.fc-option-card[data-choice="${choice}"]`);
    const btn = document.querySelector(`.fc-eliminate-btn[data-eliminate="${choice}"]`);
    if (!card) return;

    if (this.eliminatedChoices.has(choice)) {
      // Restore option (取消劃掉)
      this.eliminatedChoices.delete(choice);
      card.classList.remove('is-eliminated');
      if (btn) {
        btn.classList.remove('active');
        btn.setAttribute('title', '刪去法：劃掉此選項（再次點擊恢復）');
      }
    } else {
      // Eliminate option (劃掉選項)
      this.eliminatedChoices.add(choice);
      card.classList.add('is-eliminated');
      if (btn) {
        btn.classList.add('active');
        btn.setAttribute('title', '已劃掉（點擊恢復此選項）');
      }

      // If this option was selected, unselect it
      if (this.selectedChoice === choice) {
        this.selectedChoice = null;
        card.classList.remove('selected');
        card.setAttribute('aria-checked', 'false');
        const checkBtn = document.getElementById('fc-check-answer-btn');
        if (checkBtn) {
          checkBtn.classList.remove('ready-to-check');
          checkBtn.innerHTML = '<i class="fa-solid fa-circle-check"></i> 對答案';
        }
      }
    }
  },

  checkAnswer: function() {
    if (this.isAnswerRevealed) return;

    const q = this.activeQuestions[this.currentIndex];
    if (!q) return;

    // Check if fill-in question without multiple choice options
    if (!this.hasInteractiveOptions) {
      this.revealAnswer();
      return;
    }

    if (!this.selectedChoice) {
      const banner = document.getElementById('fc-check-result-banner');
      if (banner) {
        banner.className = 'fc-check-result-banner banner-warning';
        banner.innerHTML = '<i class="fa-solid fa-circle-exclamation"></i> <span>請先點選一個選項 (A / B / C / D) 再對答案喔！</span>';
        banner.classList.remove('hidden');
      }
      const optsContainer = document.getElementById('fc-interactive-options');
      if (optsContainer) {
        optsContainer.classList.add('shake-animation');
        setTimeout(() => optsContainer.classList.remove('shake-animation'), 600);
      }
      return;
    }

    // Extract target letter from standard answer
    const ansMatch = (q.answer || '').match(/\(([A-D])\)/i) || (q.answer || '').match(/^([A-D])(?:\b|[^\w])/i);
    const targetLetter = ansMatch ? ansMatch[1].toUpperCase() : null;

    const userChoice = this.selectedChoice.toUpperCase();
    const isCorrect = (targetLetter && userChoice === targetLetter);

    // Style option cards
    const cards = document.querySelectorAll('.fc-option-card');
    cards.forEach(card => {
      const choice = card.getAttribute('data-choice');
      const badgeSlot = card.querySelector('.fc-option-badge-slot');

      if (choice === targetLetter) {
        card.classList.remove('is-eliminated');
      }

      if (choice === userChoice) {
        if (isCorrect) {
          card.classList.add('is-correct');
          if (badgeSlot) badgeSlot.innerHTML = '<span class="fc-status-pill pill-correct"><i class="fa-solid fa-check"></i> 答對了！</span>';
        } else {
          card.classList.add('is-wrong');
          if (badgeSlot) badgeSlot.innerHTML = '<span class="fc-status-pill pill-wrong"><i class="fa-solid fa-xmark"></i> 妳選的</span>';
        }
      }

      if (!isCorrect && choice === targetLetter) {
        card.classList.add('is-actual-target');
        if (badgeSlot) badgeSlot.innerHTML = '<span class="fc-status-pill pill-target"><i class="fa-solid fa-check"></i> 正確答案</span>';
      }
    });

    // Disable and hide eliminate buttons once answer is checked
    document.querySelectorAll('.fc-eliminate-btn').forEach(btn => {
      btn.style.display = 'none';
    });

    // Show result banner
    const banner = document.getElementById('fc-check-result-banner');
    if (banner) {
      if (isCorrect) {
        banner.className = 'fc-check-result-banner banner-correct';
        banner.innerHTML = `<i class="fa-solid fa-circle-check"></i> <span>太棒了，答對了！🎉 正確答案是 <strong>(${targetLetter})</strong></span>`;
      } else {
        banner.className = 'fc-check-result-banner banner-wrong';
        banner.innerHTML = `<i class="fa-solid fa-circle-xmark"></i> <span>這題答錯囉！妳選擇了 <strong>(${userChoice})</strong>，正確答案是 <strong>(${targetLetter || q.answer})</strong></span>`;
      }
      banner.classList.remove('hidden');
    }

    // Reveal answer and solutions
    this.revealAnswer(isCorrect);
  },

  retryQuestion: function() {
    this.isAnswerRevealed = false;
    this.selectedChoice = null;
    this.eliminatedChoices = new Set();

    // Reset banner
    const banner = document.getElementById('fc-check-result-banner');
    if (banner) {
      banner.className = 'fc-check-result-banner hidden';
      banner.innerHTML = '';
    }

    // Reset option cards
    const cards = document.querySelectorAll('.fc-option-card');
    cards.forEach(card => {
      card.classList.remove('selected', 'is-correct', 'is-wrong', 'is-actual-target', 'is-eliminated');
      card.setAttribute('aria-checked', 'false');
      const badgeSlot = card.querySelector('.fc-option-badge-slot');
      if (badgeSlot) badgeSlot.innerHTML = '';
      const elimBtn = card.querySelector('.fc-eliminate-btn');
      if (elimBtn) {
        elimBtn.classList.remove('active');
        elimBtn.style.display = 'flex';
        elimBtn.style.pointerEvents = 'auto';
        elimBtn.style.opacity = '1';
        elimBtn.setAttribute('title', '刪去法：劃掉此選項（再次點擊恢復）');
      }
    });

    // Reset split container & hide answer
    document.querySelector('.card-grid-split')?.classList.remove('has-answer');
    document.getElementById('fc-answer-container')?.classList.add('hidden');

    // Reset buttons
    if (this.hasInteractiveOptions) {
      const checkBtn = document.getElementById('fc-check-answer-btn');
      if (checkBtn) {
        checkBtn.classList.remove('hidden', 'ready-to-check');
        checkBtn.innerHTML = '<i class="fa-solid fa-circle-check"></i> 對答案';
      }
      const revealBtn = document.getElementById('fc-reveal-btn');
      if (revealBtn) {
        revealBtn.classList.remove('hidden');
        revealBtn.classList.add('btn-reveal-secondary');
        revealBtn.innerHTML = '<i class="fa-solid fa-eye"></i> 直接看解析';
      }
    } else {
      document.getElementById('fc-check-answer-btn')?.classList.add('hidden');
      const revealBtn = document.getElementById('fc-reveal-btn');
      if (revealBtn) {
        revealBtn.classList.remove('hidden', 'btn-reveal-secondary');
        revealBtn.innerHTML = '<i class="fa-solid fa-eye"></i> 查看解析';
      }
    }
    document.getElementById('fc-feedback-btns')?.classList.add('hidden');

    // Reset fill-in inputs if any
    const fillInputs = document.querySelectorAll('.fc-fill-in-input');
    fillInputs.forEach(inp => {
      inp.disabled = false;
      inp.classList.remove('input-correct', 'input-wrong', 'input-revealed');
      inp.value = '';
    });
  },

  renderCurrentCard: function() {
    const mainCard = document.getElementById('main-flashcard');
    if (!mainCard) return;

    if (this.activeQuestions.length === 0) {
      const activeSubj = (this.currentSubjectFilter && this.currentSubjectFilter !== 'ALL') ? this.currentSubjectFilter : '全部科目';

      // 1. Hide navigation arrows
      document.getElementById('fc-prev-btn')?.classList.add('hidden');
      document.getElementById('fc-next-btn')?.classList.add('hidden');

      // 2. Hide card top meta bar (subject tag, reason, concept, mastery status, delete button)
      document.querySelector('.card-top-bar')?.classList.add('hidden');

      // 3. Hide progress bar tracker
      document.querySelector('.review-progress-bar-container')?.classList.add('hidden');

      // 4. Hide all interactive controls, diagrams, answers, action buttons
      document.getElementById('fc-diagram-container')?.classList.add('hidden');
      document.getElementById('fc-answer-container')?.classList.add('hidden');
      document.getElementById('fc-reveal-btn')?.classList.add('hidden');
      document.getElementById('fc-feedback-btns')?.classList.add('hidden');
      document.getElementById('fc-check-answer-btn')?.classList.add('hidden');
      document.getElementById('fc-check-result-banner')?.classList.add('hidden');
      document.getElementById('fc-action-buttons-wrap')?.classList.add('hidden');
      document.getElementById('btn-retry-question')?.classList.add('hidden');

      const optionsTextEl = document.getElementById('fc-options-text');
      if (optionsTextEl) optionsTextEl.innerHTML = '';

      const stemTextEl = document.getElementById('fc-stem-text');
      if (stemTextEl) {
        const scopeTitleSuffix = this.currentScopeFilter === '9a'
          ? '【九上（段考範圍）】'
          : (this.currentScopeFilter === 'review' ? '【複習（七上～八下模擬考）】' : '');
        const resetScopeBtnHtml = (this.currentScopeFilter !== 'ALL')
          ? `<div style="margin-top: 16px;">
               <button type="button" id="btn-empty-reset-scope" class="btn-secondary" style="padding: 7px 16px; border-radius: 999px; font-weight: 700;">
                 <i class="fa-solid fa-rotate-left"></i> 顯示全部範圍題目
               </button>
             </div>`
          : '';
        stemTextEl.innerHTML = `
          <div class="empty-subject-box" style="text-align: center; padding: 60px 20px; color: var(--text-muted);">
            <div style="width: 76px; height: 76px; margin: 0 auto 18px; border-radius: 50%; background: rgba(255, 255, 255, 0.05); display: flex; align-items: center; justify-content: center;">
              <i class="fa-solid fa-folder-open" style="font-size: 2.3rem; color: var(--accent-purple, #8b5cf6); opacity: 0.85;"></i>
            </div>
            <h3 style="font-size: 1.25rem; font-weight: 700; color: var(--text-main, #f1f5f9); margin-bottom: 8px;">此科目 (${activeSubj}) 目前尚無${scopeTitleSuffix}錯題</h3>
            <p style="font-size: 0.95rem; color: var(--text-muted, #94a3b8); max-width: 420px; margin: 0 auto; line-height: 1.6;">
              太棒了！這個分類目前沒有需要複習的題目。<br>您可以切換上方「九上／複習」範圍、切換其它科目，或在左側選單上傳新錯題！
            </p>
            ${resetScopeBtnHtml}
          </div>
        `;
        document.getElementById('btn-empty-reset-scope')?.addEventListener('click', () => {
          this.toggleScopeFilter(this.currentScopeFilter);
        });
      }

      this.selectedChoice = null;
      this.hasInteractiveOptions = false;
      this.isAnswerRevealed = false;
      this.hideFloatingDiagramPip();
      this.updateBookmarkHubUI();
      this.renderStudyControlsAndBanner();

      return;
    }

    // Restore navigation arrows, card top bar, progress tracker, action wrap when questions exist
    document.getElementById('fc-prev-btn')?.classList.remove('hidden');
    document.getElementById('fc-next-btn')?.classList.remove('hidden');
    document.querySelector('.card-top-bar')?.classList.remove('hidden');
    document.querySelector('.review-progress-bar-container')?.classList.remove('hidden');
    document.getElementById('fc-action-buttons-wrap')?.classList.remove('hidden');

    const q = this.activeQuestions[this.currentIndex];
    this.isAnswerRevealed = false;
    this.restoreQuestionScratchState(q ? q.id : null);

    // Update Progress Bar & Counter (0 / Total before answer reveal)
    this.updateProgressDisplay();
    this.updateBookmarkHubUI();
    this.renderStudyControlsAndBanner();
    const stEl = document.getElementById('review-ebbinghaus-stage');
    if (stEl) { stEl.innerText = `第${q.ebbinghausStage || 1}週`; stEl.title = `艾賓浩斯週期: 第 ${q.ebbinghausStage || 1} 週次`; }

    // Meta Tags & Mastery
    document.getElementById('fc-subject').innerText = q.subject;
    document.getElementById('fc-reason').innerText = q.errorReason;
    document.getElementById('fc-concept').innerText = `# ${q.concept}`;

    // 同步更新卡片頂部「九上 / 複習」歸類徽章
    const scopeBtn = document.getElementById('btn-card-scope-toggle');
    const scopeIcon = document.getElementById('fc-scope-icon');
    const scopeLabel = document.getElementById('fc-scope-label');
    if (scopeBtn && scopeLabel) {
      const qScope = window.dataManager?.getQuestionScope ? window.dataManager.getQuestionScope(q) : '9a';
      if (qScope === '9a') {
        scopeBtn.className = 'btn-card-scope-badge scope-9a';
        if (scopeIcon) scopeIcon.className = 'fa-solid fa-book-open';
        scopeLabel.innerText = '九上';
        scopeBtn.title = '目前歸類：九上（段考進度）';
      } else {
        scopeBtn.className = 'btn-card-scope-badge scope-review';
        if (scopeIcon) scopeIcon.className = 'fa-solid fa-layer-group';
        scopeLabel.innerText = '複習';
        scopeBtn.title = '目前歸類：複習（七上～八下模擬考）';
      }
    }
    
    // Miley's Review Status Badge (已複習 / 未複習)
    const reviewStatusBadgeEl = document.getElementById('fc-review-status-badge');
    if (reviewStatusBadgeEl) {
      const isReviewed = this.isQuestionReviewed(q);
      if (isReviewed) {
        reviewStatusBadgeEl.className = 'review-status-badge reviewed';
        reviewStatusBadgeEl.innerHTML = `<i class="fa-solid fa-circle-check"></i> 已複習`;
        reviewStatusBadgeEl.title = '此題已經在此輪/本週複習過';
      } else {
        const isSkipped = this.skippedQuestionIds && this.skippedQuestionIds.has(q.id);
        if (isSkipped) {
          reviewStatusBadgeEl.className = 'review-status-badge unreviewed is-skipped-later';
          reviewStatusBadgeEl.innerHTML = `<i class="fa-solid fa-clock-rotate-left"></i> 稍後再戰（已排最後）`;
          reviewStatusBadgeEl.title = '您已將此題先跳過排至最後一題，做完其他題目後挑戰';
        } else {
          reviewStatusBadgeEl.className = 'review-status-badge unreviewed';
          reviewStatusBadgeEl.innerHTML = `<i class="fa-solid fa-hourglass-half"></i> 未複習`;
          reviewStatusBadgeEl.title = '此題尚未作答複習（可先跳過往後排）';
        }
      }
    }

    const badgeEl = document.getElementById('fc-mastery-badge');
    if (badgeEl) {
      const isMastered = (q.consecutiveMastered || 0) > 0 || q.isArchived;
      if (isMastered) {
        badgeEl.className = 'mastery-status mastered';
        badgeEl.innerHTML = `<i class="fa-solid fa-check"></i> 已擊敗`;
      } else {
        const times = q.errorCount || 1;
        badgeEl.className = 'mastery-status unmastered';
        badgeEl.innerHTML = `<i class="fa-solid fa-circle-exclamation"></i> 未擊敗(${times})`;
      }
    }

    // Reset state & result banner
    this.selectedChoice = null;
    this.isAnswerRevealed = false;
    this.currentOptionsMap = null;
    this.eliminatedChoices = new Set();

    const banner = document.getElementById('fc-check-result-banner');
    if (banner) {
      banner.className = 'fc-check-result-banner hidden';
      banner.innerHTML = '';
    }

    // Separate Stem Text & Options
    const rawStem = String(q.stem || q.question || '');
    const optExtraction = this.extractOptions(rawStem);
    this.hasInteractiveOptions = optExtraction.hasOptions;
    let stemMain = optExtraction.stemMain;

    // Interactive Fill-in-the-Blank Slot Converter (Line-by-line & Question-Number Aware)
    let slotIndex = 0;
    const stemLines = stemMain.split('\n');
    const processedLines = stemLines.map(line => {
      // Never convert instruction / header lines into fill-in inputs
      const isInstruction = /^\s*(【|請依|請在|請寫出|說明|注意事項)/.test(line);
      if (isInstruction) return line;

      // Extract item number if present (e.g. "2.", "8.", "10.")
      const numMatch = line.match(/^\s*(\d+)[\.。、\s]/);
      const qNum = numMatch ? numMatch[1] : '';

      return line.replace(/【[　\s]*】/g, function() {
        slotIndex++;
        const qAttr = qNum ? `data-qnum="${qNum}"` : '';
        return `<span class="fill-in-box-wrapper">【<input type="text" class="fc-fill-in-input" data-slot="${slotIndex}" ${qAttr} maxlength="4" placeholder="寫字" autocomplete="off" autocorrect="off">】</span>`;
      });
    });
    const interactiveStem = processedLines.join('\n');

    // 1. Render Top Stem Text
    window.katexUtils.renderText('fc-stem-text', interactiveStem);

    // 2. Render Middle Diagram Image (Moved UP right below stem text, ABOVE options!)
    const diagContainer = document.getElementById('fc-diagram-container');
    const diagImg = document.getElementById('fc-diagram-img');
    if (q.diagramUrl && diagContainer && diagImg) {
      diagImg.src = q.diagramUrl;
      diagContainer.classList.remove('hidden');
    } else if (diagContainer) {
      diagContainer.classList.add('hidden');
    }

    // 3. Render Interactive Options (or fallback)
    const optionsTextEl = document.getElementById('fc-options-text');
    if (this.hasInteractiveOptions && optionsTextEl) {
      this.currentOptionsMap = optExtraction.options;
      const letters = Object.keys(optExtraction.options).sort();
      let html = '<div class="fc-interactive-options" id="fc-interactive-options" role="radiogroup" aria-label="選擇題選項">';
      letters.forEach(letter => {
        html += `
          <div class="fc-option-card" data-choice="${letter}" tabindex="0" role="radio" aria-checked="false">
            <div class="fc-option-indicator">
              <span class="fc-option-pill">${letter}</span>
            </div>
            <div class="fc-option-content" id="fc-opt-text-${letter}"></div>
            <div class="fc-option-badge-slot"></div>
            <button type="button" class="fc-eliminate-btn" data-eliminate="${letter}" title="刪去法：劃掉此選項（再次點擊恢復）" aria-label="刪去選項 ${letter}">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>
        `;
      });
      html += '</div>';
      optionsTextEl.innerHTML = html;

      // Render KaTeX for each option
      letters.forEach(letter => {
        window.katexUtils.renderText(`fc-opt-text-${letter}`, optExtraction.options[letter]);
      });

      // Bind click on option cards
      const self = this;
      optionsTextEl.querySelectorAll('.fc-option-card').forEach(card => {
        card.addEventListener('click', (e) => {
          if (e.target.closest('.fc-eliminate-btn')) return;
          e.stopPropagation();
          const choice = card.getAttribute('data-choice');
          self.selectChoice(choice);
        });
      });

      // Bind click on eliminate buttons
      optionsTextEl.querySelectorAll('.fc-eliminate-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const choice = btn.getAttribute('data-eliminate');
          self.toggleElimination(choice);
        });
      });

      // Show "對答案" button and secondary "直接看解析"
      const checkBtn = document.getElementById('fc-check-answer-btn');
      if (checkBtn) {
        checkBtn.classList.remove('hidden', 'ready-to-check');
        checkBtn.innerHTML = '<i class="fa-solid fa-circle-check"></i> 對答案';
      }
      const revealBtn = document.getElementById('fc-reveal-btn');
      if (revealBtn) {
        revealBtn.classList.remove('hidden');
        revealBtn.classList.add('btn-reveal-secondary');
        revealBtn.innerHTML = '<i class="fa-solid fa-eye"></i> 直接看解析';
      }
    } else if (optionsTextEl) {
      optionsTextEl.innerHTML = '';
      
      const checkBtn = document.getElementById('fc-check-answer-btn');
      if (checkBtn) {
        const hasFillIn = stemMain.includes('fc-fill-in-input') || rawStem.includes('【');
        if (hasFillIn) {
          checkBtn.classList.remove('hidden', 'ready-to-check');
          checkBtn.innerHTML = '<i class="fa-solid fa-circle-check"></i> 對答案';
        } else {
          checkBtn.classList.add('hidden');
        }
      }
      const revealBtn = document.getElementById('fc-reveal-btn');
      if (revealBtn) {
        revealBtn.classList.remove('hidden', 'btn-reveal-secondary');
        revealBtn.innerHTML = '<i class="fa-solid fa-eye"></i> 查看解析';
      }
    }

    // Update skip button in action bar
    const skipBtn = document.getElementById('fc-skip-later-btn');
    if (skipBtn) {
      skipBtn.classList.remove('hidden');
      const isReviewed = this.isQuestionReviewed(q);
      if (isReviewed) {
        skipBtn.title = '本題已是【已複習】狀態，點擊前往下一題';
        skipBtn.innerHTML = '<i class="fa-solid fa-chevron-right"></i> 下一題';
      } else {
        skipBtn.title = '這題較複雜，先跳過排到最後一題，等做完其它題目再回來挑戰';
        skipBtn.innerHTML = '<i class="fa-solid fa-forward-step"></i> 先跳過，晚點做';
      }
    }

    // Reset Split Container Class
    document.querySelector('.card-grid-split')?.classList.remove('has-answer');

    // Hide Answer Container initially
    document.getElementById('fc-answer-container').classList.add('hidden');
    document.getElementById('fc-feedback-btns').classList.add('hidden');

    // Set Fluorescent Yellow Mistake Note (AT THE VERY TOP)
    const noteTextEl = document.getElementById('fc-mistake-note-text');
    if (noteTextEl) {
      noteTextEl.innerText = q.mistakeNote || '無自訂防錯筆記（建議在上傳錯題時錄入防錯口訣）';
    }

    // Render Answer & Steps
    document.getElementById('fc-std-answer').innerText = q.answer || '';
    const solutionText = (q.explanation || q.solution || '').trim();
    window.katexUtils.renderText('fc-solution-steps', solutionText || '本題暫無解析');

    // Sync Floating Diagram PiP state for current question
    this.syncFloatingDiagramCard(q);
  },

  revealAnswer: function(isCorrect) {
    this.isAnswerRevealed = true;
    this.updateProgressDisplay();
    
    const splitGrid = document.querySelector('.card-grid-split');
    if (splitGrid) splitGrid.classList.add('has-answer');

    const ansContainer = document.getElementById('fc-answer-container');
    if (ansContainer) ansContainer.classList.remove('hidden');

    // If opened via "直接看解析" without answering, highlight target option
    if (this.hasInteractiveOptions && isCorrect === undefined) {
      const q = this.activeQuestions[this.currentIndex];
      const ansMatch = (q.answer || '').match(/\(([A-D])\)/i) || (q.answer || '').match(/^([A-D])(?:\b|[^\w])/i);
      const targetLetter = ansMatch ? ansMatch[1].toUpperCase() : null;
      if (targetLetter) {
        const cards = document.querySelectorAll('.fc-option-card');
        cards.forEach(card => {
          if (card.getAttribute('data-choice') === targetLetter) {
            card.classList.remove('is-eliminated');
            card.classList.add('is-actual-target');
            const badgeSlot = card.querySelector('.fc-option-badge-slot');
            if (badgeSlot) badgeSlot.innerHTML = '<span class="fc-status-pill pill-target"><i class="fa-solid fa-check"></i> 正確答案</span>';
          }
        });
      }
    }

    // Hide eliminate buttons once answer is revealed
    document.querySelectorAll('.fc-eliminate-btn').forEach(btn => {
      btn.style.display = 'none';
    });

    // Auto-check and reveal fill-in inputs against target characters
    const q = this.activeQuestions[this.currentIndex];
    const fillInputs = document.querySelectorAll('.fc-fill-in-input');
    if (fillInputs.length > 0 && q && q.answer) {
      // Build question number mapping (e.g. { '2': '鍪', '8': '悠', '9': '休', '10': '闋' })
      const answerLines = q.answer.split('\n');
      const numToCharMap = {};
      answerLines.forEach(aLine => {
        const nMatch = aLine.match(/^\s*(\d+)[\.。、\s]/);
        const charMatch = aLine.match(/【([^】]+)】/);
        if (nMatch && charMatch) {
          numToCharMap[nMatch[1]] = charMatch[1].trim();
        }
      });

      const fallbackChars = (q.answer.match(/【([^】]+)】/g) || []).map(s => s.replace(/【|】/g, '').trim());

      fillInputs.forEach((inp, idx) => {
        inp.disabled = true;
        const val = inp.value.trim();
        const qNum = inp.getAttribute('data-qnum');
        const expected = (qNum && numToCharMap[qNum]) ? numToCharMap[qNum] : fallbackChars[idx];

        if (expected) {
          if (val && val === expected) {
            inp.classList.add('input-correct');
          } else if (val) {
            inp.classList.add('input-wrong');
            inp.title = `您的作答：${val}，正確答案：${expected}`;
          } else {
            inp.value = expected;
            inp.classList.add('input-revealed');
          }
        }
      });
    }

    // Hide buttons
    document.getElementById('fc-check-answer-btn')?.classList.add('hidden');
    document.getElementById('fc-reveal-btn')?.classList.add('hidden');
    document.getElementById('fc-skip-later-btn')?.classList.add('hidden');

    // Show feedback buttons
    const fbBtns = document.getElementById('fc-feedback-btns');
    if (fbBtns) {
      fbBtns.classList.remove('hidden');
      const btnMastered = document.getElementById('btn-mark-mastered');
      const btnUnmastered = document.getElementById('btn-mark-unmastered');
      if (btnMastered && btnUnmastered) {
        btnMastered.classList.remove('pulse-recommend');
        btnUnmastered.classList.remove('pulse-recommend');
        if (isCorrect === true) {
          btnMastered.classList.add('pulse-recommend');
        } else if (isCorrect === false) {
          btnUnmastered.classList.add('pulse-recommend');
        }
      }
    }

    setTimeout(() => this.updateFloatingDiagramVisibility(), 60);
  },

  handleFeedback: function(isMastered) {
    const q = this.activeQuestions[this.currentIndex];
    if (!q) return;

    const currentMonday = (this.currentMondayFilter && this.currentMondayFilter !== 'ALL')
      ? this.currentMondayFilter
      : (window.app?.currentMondayFilter && window.app.currentMondayFilter !== 'ALL'
        ? window.app.currentMondayFilter
        : (window.dataManager?.getCurrentMondayDate() || '2026-09-14'));

    // 1. Mark as reviewed for THIS week only (so carryover to next week stays【未複習】)
    const hasSpecificWeek = (this.currentMondayFilter && this.currentMondayFilter !== 'ALL') ||
      (window.app?.currentMondayFilter && window.app.currentMondayFilter !== 'ALL');
    const sessionKey = hasSpecificWeek ? `${currentMonday}::${q.id}` : q.id;
    if (isMastered || hasSpecificWeek) {
      this.sessionReviewedIds.add(sessionKey);
    } else {
      this.sessionReviewedIds.delete(q.id);
    }
    this.removeSkippedQuestionId(q.id);
    q.isReviewed = !!isMastered;
    q.reviewStatus = isMastered ? 'reviewed' : 'unreviewed';

    const updatedQ = window.dataManager.updateQuestionMastery(q.id, isMastered, currentMonday);

    if (!isMastered && updatedQ) {
      const nextDate = updatedQ.mondayDate;
      const parts = nextDate.split('-');
      const formatted = parts.length === 3 ? `${parseInt(parts[1], 10)}/${parseInt(parts[2], 10)}` : nextDate;
      this.showToast(`📌 已標為【已複習】，並排至下週 (${formatted}) 重新複習！`);
    } else {
      this.showToast(`✨ 本題已標為【已複習】！`);
    }

    if (window.app && window.app.renderWeeklyMondayBar) {
      window.app.renderWeeklyMondayBar();
    }

    // 2. Dynamic Queue Reordering: Miley's Rule
    // 做完的題目往前排（前半部），還沒有做完的往後排（後半部），符合火車軌道進度條！
    this.reorderQueueReviewedFirst();

    const reviewedCount = this.activeQuestions.filter(item => this.isQuestionReviewed(item)).length;
    if (reviewedCount >= this.activeQuestions.length) {
      // All questions in queue have been reviewed!
      this.currentIndex = this.activeQuestions.length - 1;
      this.renderCurrentCard();
      this.scrollToCardTop();
      alert('🎉 恭喜麥麥！本輪所有題目已全部複習完成！');
    } else {
      // Next unreviewed question is automatically at reviewedCount index!
      this.currentIndex = reviewedCount;
      this.renderCurrentCard();
      this.scrollToCardTop();
    }

    // Update global sidebar badge
    if (window.app) window.app.updateSidebarCounts();
  },

  deleteCurrentQuestionFromWeek: function() {
    if (this.activeQuestions.length === 0) return;
    const q = this.activeQuestions[this.currentIndex];
    if (!q) return;

    const currentMonday = window.app?.currentMondayFilter || q.mondayDate || (window.dataManager?.getCurrentMondayDate() || '2026-08-31');
    const parts = currentMonday.split('-');
    const formattedWeek = parts.length === 3 ? `${parseInt(parts[1], 10)}/${parseInt(parts[2], 10)}` : currentMonday;
    const isMastered = q.isArchived || (q.consecutiveMastered > 0);

    const choice = prompt(
      `【刪除錯題處置方式確認】\n` +
      `當前題目：[${q.subject}] ${q.concept || '錯題'}\n` +
      `題目狀態：${isMastered ? '已擊敗' : '未擊敗'}\n\n` +
      `請選擇處置方式（輸入數字）：\n` +
      `1 ＝ 僅從 ${formattedWeek} 週次隊列移除（保留在歷史庫與其他週次）\n` +
      `2 ＝ 永久從全站題庫徹底刪除（全域刪除，不可復原）\n\n` +
      `（按「確定」執行，按「取消」放棄操作）`,
      "1"
    );

    if (choice === "1") {
      const oldIndex = this.currentIndex;
      this.removeSkippedQuestionId(q.id);
      window.dataManager.removeQuestionFromWeek(q.id, currentMonday);
      this.showToast(`🗑️ 已從 ${formattedWeek} 週次清單中移除此題！`);

      if (window.app) {
        if (window.app.renderWeeklyMondayBar) window.app.renderWeeklyMondayBar();
        if (window.app.updateSidebarCounts) window.app.updateSidebarCounts();
      }

      const activeSubj = this.currentSubjectFilter || window.app?.currentSubjectFilter;
      const activeMonday = this.currentMondayFilter || currentMonday;
      this.loadReviewQueue(activeSubj, activeMonday, oldIndex);
    } else if (choice === "2") {
      const oldIndex = this.currentIndex;
      this.removeSkippedQuestionId(q.id);
      window.dataManager.deleteQuestion(q.id);
      this.showToast(`💥 已永久全域徹底刪除此題！`);

      if (window.app) {
        if (window.app.renderWeeklyMondayBar) window.app.renderWeeklyMondayBar();
        if (window.app.updateSidebarCounts) window.app.updateSidebarCounts();
      }

      const activeSubj = this.currentSubjectFilter || window.app?.currentSubjectFilter;
      const activeMonday = this.currentMondayFilter || currentMonday;
      this.loadReviewQueue(activeSubj, activeMonday, oldIndex);
    }
  },

  showToast: function(message) {
    let toast = document.getElementById('ux-toast-message');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'ux-toast-message';
      toast.className = 'ux-toast';
      document.body.appendChild(toast);
    }
    toast.innerHTML = `<i class="fa-solid fa-calendar-plus" style="color: #f59e0b;"></i> ${message}`;
    toast.classList.add('show');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 2500);
  },

  scratchColor: '#ef4444',
  scratchSize: 3,

  saveCurrentQuestionScratchState: function() {
    const overlay = document.getElementById('scratchpad-overlay');
    if (!overlay || overlay.classList.contains('hidden')) return;
    if (!this.scratchCanvas || !this.scratchCtx) return;
    const q = this.activeQuestions && this.activeQuestions[this.currentIndex];
    if (!q || !q.id) return;

    try {
      const dataUrl = this.scratchCanvas.toDataURL();
      if (!this.savedScratchMap) this.savedScratchMap = {};
      this.savedScratchMap[q.id] = dataUrl;
    } catch(e) {}
  },

  restoreQuestionScratchState: function(questionId) {
    if (!this.scratchCanvas || !this.scratchCtx) return;

    this.resizeCanvas();
    this.scratchCtx.clearRect(0, 0, this.scratchCanvas.width, this.scratchCanvas.height);

    if (!questionId) {
      this.scratchHistory = [];
    this.scratchRedoHistory = [];
      return;
    }

    const savedDataUrl = this.savedScratchMap ? this.savedScratchMap[questionId] : null;
    if (savedDataUrl) {
      const img = new Image();
      img.onload = () => {
        if (this.scratchCtx && this.scratchCanvas) {
          try {
            this.scratchCtx.drawImage(img, 0, 0, this.scratchCanvas.width, this.scratchCanvas.height);
          } catch(e) {}
          this.scratchHistory = [];
          this.scratchRedoHistory = [];
        }
      };
      img.src = savedDataUrl;
    } else {
      this.scratchHistory = [];
    this.scratchRedoHistory = [];
    }
  },

  /* Screen Calculation Scratchpad (Transparent Overlay Canvas) */
  initScratchpad: function() {
    const overlay = document.getElementById('scratchpad-overlay');
    const canvas = document.getElementById('scratchpad-canvas');
    if (!canvas || !overlay) return;

    // Make scratchpad floating toolbar draggable (mouse & touch)
    const toolbar = document.getElementById('scratchpad-floating-toolbar') || overlay.querySelector('.scratchpad-floating-toolbar');
    if (toolbar && !toolbar._dragBound) {
      toolbar._dragBound = true;
      let isDragging = false;
      let startX = 0, startY = 0, origLeft = 0, origTop = 0;

      const getPageZoom = () => {
        return parseFloat(getComputedStyle(document.documentElement).zoom)
          || parseFloat(getComputedStyle(document.body).zoom)
          || 1;
      };

      const clampToolbarPos = (cssLeft, cssTop, zoom) => {
        const z = zoom || getPageZoom();
        const rect = toolbar.getBoundingClientRect();
        const pad = 8 / z;
        const maxL = Math.max(pad, (window.innerWidth - rect.width - 8) / z);
        const maxT = Math.max(pad, (window.innerHeight - rect.height - 8) / z);
        return {
          left: Math.min(Math.max(pad, cssLeft), maxL),
          top: Math.min(Math.max(pad, cssTop), maxT)
        };
      };

      toolbar.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button, input, a, select')) return;
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        e.stopPropagation();
        const z = getPageZoom();
        const rect = toolbar.getBoundingClientRect();
        const pos = clampToolbarPos(rect.left / z, rect.top / z, z);
        toolbar.classList.add('is-custom-pos', 'is-dragging');
        toolbar.style.right = 'auto';
        toolbar.style.bottom = 'auto';
        toolbar.style.transform = 'none';
        toolbar.style.left = pos.left + 'px';
        toolbar.style.top = pos.top + 'px';
        if (typeof toolbar.setPointerCapture === 'function' && e.pointerId !== undefined) {
          try { toolbar.setPointerCapture(e.pointerId); } catch (err) {}
        }
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        origLeft = pos.left;
        origTop = pos.top;
      });

      document.addEventListener('pointermove', (e) => {
        if (!isDragging) return;
        const z = getPageZoom();
        const dx = (e.clientX - startX) / z;
        const dy = (e.clientY - startY) / z;
        const pos = clampToolbarPos(origLeft + dx, origTop + dy, z);
        toolbar.style.left = pos.left + 'px';
        toolbar.style.top = pos.top + 'px';
      });

      const stopDrag = () => {
        if (!isDragging) return;
        isDragging = false;
        toolbar.classList.remove('is-dragging');
      };
      document.addEventListener('pointerup', stopDrag);
      document.addEventListener('pointercancel', stopDrag);

      window.addEventListener('resize', () => {
        if (!toolbar.classList.contains('is-custom-pos')) return;
        const z = getPageZoom();
        const rect = toolbar.getBoundingClientRect();
        const pos = clampToolbarPos(rect.left / z, rect.top / z, z);
        toolbar.style.left = pos.left + 'px';
        toolbar.style.top = pos.top + 'px';
      });
    }

    this.scratchCanvas = canvas;
    this.scratchCtx = canvas.getContext('2d', { willReadFrequently: true });
    const pipCanvas = document.getElementById('pip-scratch-canvas');
    this.pipScratchCanvas = pipCanvas || null;
    this.pipScratchCtx = pipCanvas ? pipCanvas.getContext('2d', { willReadFrequently: true }) : null;
    this.scratchMode = 'pen'; // 'pen' | 'eraser' | 'cursor'

    const self = this;
    let drawing = false;

    // Wheel Scroll Event Passthrough: Allow user to scroll page freely while hovering canvas!
    canvas.addEventListener('wheel', (e) => {
      window.scrollBy({ top: e.deltaY, behavior: 'instant' });
    }, { passive: true });

    const cursorBtn = document.getElementById('scratch-cursor-btn');
    const eraserBtn = document.getElementById('scratch-eraser-btn');
    const flashcard = document.getElementById('main-flashcard');
    const colorDots = overlay.querySelectorAll('.color-dot');
    const customColorInput = document.getElementById('scratch-color-custom');

    const activatePenMode = () => {
      if (cursorBtn) cursorBtn.classList.remove('active');
      if (eraserBtn) eraserBtn.classList.remove('active');
      if (flashcard) flashcard.classList.remove('scratchpad-cursor-mode');
      canvas.classList.remove('scratchpad-erasing-active');
      document.body.classList.remove('scratchpad-erasing-active');
      if (flashcard && flashcard.classList.contains('scratchpad-active')) {
        document.body.classList.add('scratchpad-drawing-active');
      }
      self.scratchMode = 'pen';
    };

    // Cursor / Pointer Mode Button handler (pauses drawing, keeps all strokes visible)
    if (cursorBtn) {
      cursorBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (self.scratchMode === 'cursor') {
          activatePenMode();
          const matchDot = Array.from(colorDots).find(d => d.dataset.color === self.scratchColor);
          (matchDot || colorDots[0])?.classList.add('active');
          self.showToast('✏️ 已切換回畫筆模式');
        } else {
          colorDots.forEach(d => d.classList.remove('active'));
          if (eraserBtn) eraserBtn.classList.remove('active');
          canvas.classList.remove('scratchpad-erasing-active');
          document.body.classList.remove('scratchpad-drawing-active', 'scratchpad-erasing-active');
          cursorBtn.classList.add('active');
          if (flashcard) flashcard.classList.add('scratchpad-cursor-mode');
          self.scratchMode = 'cursor';
          self.showToast('🖱️ 滑鼠模式：可點擊按鈕、拖曳或縮放題目附圖');
        }
      });
    }

    // Eraser Button handler
    if (eraserBtn) {
      eraserBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        colorDots.forEach(d => d.classList.remove('active'));
        if (cursorBtn) cursorBtn.classList.remove('active');
        if (flashcard) flashcard.classList.remove('scratchpad-cursor-mode');
        if (customColorInput) customColorInput.value = '#ffffff';
        eraserBtn.classList.add('active');
        self.scratchMode = 'eraser';
        canvas.classList.add('scratchpad-erasing-active');
        document.body.classList.add('scratchpad-drawing-active', 'scratchpad-erasing-active');
      });
    }

    // Color Pickers (switches back to pen mode)
    colorDots.forEach(dot => {
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        colorDots.forEach(d => d.classList.remove('active'));
        activatePenMode();
        dot.classList.add('active');
        self.scratchColor = dot.dataset.color;
      });
    });

    if (customColorInput) {
      customColorInput.addEventListener('input', (e) => {
        self.scratchColor = e.target.value;
        colorDots.forEach(d => d.classList.remove('active'));
        activatePenMode();
      });
    }

    // Size Pickers
    const sizeDots = overlay.querySelectorAll('.size-dot');
    sizeDots.forEach(dot => {
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        sizeDots.forEach(d => d.classList.remove('active'));
        dot.classList.add('active');
        self.scratchSize = parseInt(dot.dataset.size, 10);
      });
    });

    const getCanvasCoords = (e) => {
      const rect = canvas.getBoundingClientRect();
      let clientX = 0;
      let clientY = 0;

      if (e.touches && e.touches.length > 0) {
        clientX = e.touches[0].clientX;
        clientY = e.touches[0].clientY;
      } else if (e.changedTouches && e.changedTouches.length > 0) {
        clientX = e.changedTouches[0].clientX;
        clientY = e.changedTouches[0].clientY;
      } else if (e.clientX !== undefined) {
        clientX = e.clientX;
        clientY = e.clientY;
      }

      const scaleX = rect.width ? (canvas.width / rect.width) : 1;
      const scaleY = rect.height ? (canvas.height / rect.height) : 1;

      return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY
      };
    };

    const applyDrawStyle = () => {
      if (self.scratchMode === 'eraser') {
        self.scratchCtx.globalCompositeOperation = 'destination-out';
        self.scratchCtx.lineWidth = Math.max(20, self.scratchSize * 4);
      } else {
        self.scratchCtx.globalCompositeOperation = 'source-over';
        self.scratchCtx.lineWidth = self.scratchSize;
        self.scratchCtx.strokeStyle = self.scratchColor;
      }
      self.scratchCtx.lineCap = 'round';
      self.scratchCtx.lineJoin = 'round';
    };

    const startDraw = (e) => {
      if (self.scratchMode === 'cursor') return;
      // Allow 2-finger touch scroll or non-primary touches
      if (e.touches && e.touches.length > 1) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (canvas.width === 0 || canvas.height === 0) {
        self.resizeCanvas();
      }
      drawing = true;
      self.saveScratchState();
      const pos = getCanvasCoords(e);
      applyDrawStyle();
      self.scratchCtx.beginPath();
      self.scratchCtx.moveTo(pos.x, pos.y);
      // Render a dot immediately so single taps/short marks always stay visible
      self.scratchCtx.lineTo(pos.x + 0.01, pos.y + 0.01);
      self.scratchCtx.stroke();
      self.scratchCtx.beginPath();
      self.scratchCtx.moveTo(pos.x, pos.y);
    };

    const stopDraw = (e) => {
      if (e) e.stopPropagation();
      if (drawing) {
        drawing = false;
        self.scratchCtx.beginPath();
        self.saveCurrentQuestionScratchState();
        self.syncMainDiagramToPip();
      }
    };

    const draw = (e) => {
      if (!drawing) return;
      if (e.touches && e.touches.length > 1) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      const pos = getCanvasCoords(e);

      applyDrawStyle();

      self.scratchCtx.lineTo(pos.x, pos.y);
      self.scratchCtx.stroke();
      self.scratchCtx.beginPath();
      self.scratchCtx.moveTo(pos.x, pos.y);
    };

    canvas.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    canvas.onmousedown = startDraw;
    canvas.onmouseup = stopDraw;
    canvas.onmousemove = draw;
    canvas.onmouseleave = stopDraw;

    canvas.ontouchstart = startDraw;
    canvas.ontouchend = stopDraw;
    canvas.ontouchmove = draw;

    // Bind drawing events for Floating Diagram PiP Canvas (#pip-scratch-canvas)
    if (pipCanvas && this.pipScratchCtx && !pipCanvas._drawBound) {
      pipCanvas._drawBound = true;
      let pipDrawing = false;

      const getPipCoords = (e) => {
        const rect = pipCanvas.getBoundingClientRect();
        const scaleX = rect.width ? (pipCanvas.width / rect.width) : 1;
        const scaleY = rect.height ? (pipCanvas.height / rect.height) : 1;
        return {
          x: (e.clientX - rect.left) * scaleX,
          y: (e.clientY - rect.top) * scaleY
        };
      };

      const applyPipStyle = () => {
        const ctx = self.pipScratchCtx;
        if (self.scratchMode === 'eraser') {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.lineWidth = Math.max(16, self.scratchSize * 3.5);
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.lineWidth = self.scratchSize;
          ctx.strokeStyle = self.scratchColor;
        }
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
      };

      pipCanvas.addEventListener('pointerdown', (e) => {
        if (self.scratchMode === 'cursor') return;
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        if (pipCanvas.width === 0 || pipCanvas.height === 0) {
          self.resizePipCanvas();
        }
        pipDrawing = true;
        self.saveScratchState('pip');
        if (typeof pipCanvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
          try { pipCanvas.setPointerCapture(e.pointerId); } catch (err) {}
        }
        const pos = getPipCoords(e);
        applyPipStyle();
        self.pipScratchCtx.beginPath();
        self.pipScratchCtx.moveTo(pos.x, pos.y);
        self.pipScratchCtx.lineTo(pos.x + 0.01, pos.y + 0.01);
        self.pipScratchCtx.stroke();
        self.pipScratchCtx.beginPath();
        self.pipScratchCtx.moveTo(pos.x, pos.y);
      });

      pipCanvas.addEventListener('pointermove', (e) => {
        if (!pipDrawing) return;
        if (e.cancelable) e.preventDefault();
        e.stopPropagation();
        const pos = getPipCoords(e);
        applyPipStyle();
        self.pipScratchCtx.lineTo(pos.x, pos.y);
        self.pipScratchCtx.stroke();
        self.pipScratchCtx.beginPath();
        self.pipScratchCtx.moveTo(pos.x, pos.y);
      });

      const stopPipDraw = (e) => {
        if (!pipDrawing) return;
        if (e) e.stopPropagation();
        pipDrawing = false;
        self.pipScratchCtx.beginPath();
        self.syncPipDiagramToMain();
      };
      pipCanvas.addEventListener('pointerup', stopPipDraw);
      pipCanvas.addEventListener('pointercancel', stopPipDraw);
    }
  },

  resizeCanvas: function() {
    if (!this.scratchCanvas) return;
    const rect = this.scratchCanvas.getBoundingClientRect();
    const w = Math.round(rect.width || (this.scratchCanvas.parentElement ? this.scratchCanvas.parentElement.clientWidth : window.innerWidth));
    const h = Math.round(rect.height || (this.scratchCanvas.parentElement ? this.scratchCanvas.parentElement.clientHeight : window.innerHeight));

    if (w > 0 && h > 0 && (this.scratchCanvas.width !== w || this.scratchCanvas.height !== h)) {
      let tempImage = null;
      if (this.scratchCtx && this.scratchCanvas.width > 0 && this.scratchCanvas.height > 0) {
        try {
          tempImage = this.scratchCtx.getImageData(0, 0, this.scratchCanvas.width, this.scratchCanvas.height);
        } catch(e) {}
      }

      this.scratchCanvas.width = w;
      this.scratchCanvas.height = h;

      if (tempImage && this.scratchCtx) {
        try {
          this.scratchCtx.putImageData(tempImage, 0, 0);
        } catch(e) {}
      }
    }
  },

  resizePipCanvas: function() {
    const pipCanvas = this.pipScratchCanvas || document.getElementById('pip-scratch-canvas');
    const pipBody = document.getElementById('pip-diagram-body');
    if (!pipCanvas || !pipBody) return;
    const w = Math.round(pipBody.clientWidth || 0);
    const h = Math.round(pipBody.clientHeight || 0);
    if (w <= 0 || h <= 0) return;
    if (pipCanvas.width !== w || pipCanvas.height !== h) {
      let offscreen = null;
      if (pipCanvas.width > 0 && pipCanvas.height > 0) {
        offscreen = document.createElement('canvas');
        offscreen.width = pipCanvas.width;
        offscreen.height = pipCanvas.height;
        const octx = offscreen.getContext('2d');
        if (octx) octx.drawImage(pipCanvas, 0, 0);
      }
      pipCanvas.width = w;
      pipCanvas.height = h;
      if (offscreen && this.pipScratchCtx) {
        this.pipScratchCtx.drawImage(offscreen, 0, 0, w, h);
      }
    }
    this.syncMainDiagramToPip();
  },

  _getMainAndPipDiagramRects: function() {
    const mainCanvas = this.scratchCanvas || document.getElementById('scratchpad-canvas');
    const mainImg = document.getElementById('fc-diagram-img');
    const mainContainer = document.getElementById('fc-diagram-container');
    const pipCanvas = this.pipScratchCanvas || document.getElementById('pip-scratch-canvas');
    const pipImg = document.getElementById('pip-diagram-img');
    const pipEl = document.getElementById('floating-diagram-pip');

    if (!mainCanvas || !mainImg || !mainContainer || mainContainer.classList.contains('hidden')) return null;
    if (!pipCanvas || !pipImg || !pipEl || pipEl.classList.contains('hidden')) return null;
    if (mainCanvas.width === 0 || mainCanvas.height === 0 || pipCanvas.width === 0 || pipCanvas.height === 0) return null;

    const mainRect = mainCanvas.getBoundingClientRect();
    const imgRect = mainImg.getBoundingClientRect();
    const bodyRect = pipCanvas.getBoundingClientRect();
    const pImgRect = pipImg.getBoundingClientRect();
    if (!mainRect.width || !mainRect.height || !imgRect.width || !imgRect.height || !bodyRect.width || !bodyRect.height || !pImgRect.width || !pImgRect.height) {
      return null;
    }

    const mScaleX = mainCanvas.width / mainRect.width;
    const mScaleY = mainCanvas.height / mainRect.height;
    const sx = (imgRect.left - mainRect.left) * mScaleX;
    const sy = (imgRect.top - mainRect.top) * mScaleY;
    const sw = imgRect.width * mScaleX;
    const sh = imgRect.height * mScaleY;

    let dx = pImgRect.left - bodyRect.left;
    let dy = pImgRect.top - bodyRect.top;
    let dw = pImgRect.width;
    let dh = pImgRect.height;
    if (pipImg.naturalWidth && pipImg.naturalHeight) {
      const boxRatio = pImgRect.width / pImgRect.height;
      const natRatio = pipImg.naturalWidth / pipImg.naturalHeight;
      if (natRatio > boxRatio) {
        dh = pImgRect.width / natRatio;
        dy += (pImgRect.height - dh) / 2;
      } else {
        dw = pImgRect.height * natRatio;
        dx += (pImgRect.width - dw) / 2;
      }
    }

    const pScaleX = pipCanvas.width / bodyRect.width;
    const pScaleY = pipCanvas.height / bodyRect.height;
    return {
      mainCanvas,
      pipCanvas,
      sx, sy, sw, sh,
      dx: dx * pScaleX,
      dy: dy * pScaleY,
      dw: dw * pScaleX,
      dh: dh * pScaleY
    };
  },

  syncMainDiagramToPip: function() {
    if (!this.pipScratchCtx) return;
    const r = this._getMainAndPipDiagramRects();
    if (!r || r.sw <= 0 || r.sh <= 0 || r.dw <= 0 || r.dh <= 0) return;
    this.pipScratchCtx.clearRect(0, 0, r.pipCanvas.width, r.pipCanvas.height);
    try {
      this.pipScratchCtx.save();
      this.pipScratchCtx.globalCompositeOperation = 'source-over';
      this.pipScratchCtx.drawImage(r.mainCanvas, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
      this.pipScratchCtx.restore();
    } catch (e) {}
  },

  syncPipDiagramToMain: function() {
    if (!this.scratchCtx) return;
    const r = this._getMainAndPipDiagramRects();
    if (!r || r.sw <= 0 || r.sh <= 0 || r.dw <= 0 || r.dh <= 0) return;
    try {
      this.scratchCtx.save();
      this.scratchCtx.globalCompositeOperation = 'source-over';
      this.scratchCtx.clearRect(r.sx, r.sy, r.sw, r.sh);
      this.scratchCtx.drawImage(r.pipCanvas, r.dx, r.dy, r.dw, r.dh, r.sx, r.sy, r.sw, r.sh);
      this.scratchCtx.restore();
      this.saveCurrentQuestionScratchState();
    } catch (e) {}
  },

  openScratchpad: function() {
    const overlay = document.getElementById('scratchpad-overlay');
    const flashcard = document.getElementById('main-flashcard');
    if (!overlay || !flashcard) return;

    overlay.classList.remove('hidden');
    flashcard.classList.add('scratchpad-active');
    flashcard.classList.remove('scratchpad-cursor-mode');
    document.body.classList.add('scratchpad-drawing-active');
    document.body.classList.remove('scratchpad-erasing-active');
    this.scratchMode = 'pen';
    document.getElementById('scratch-cursor-btn')?.classList.remove('active');
    document.getElementById('scratch-eraser-btn')?.classList.remove('active');
    this.resizeCanvas();
    this.resizePipCanvas();

    if (!this._hasResizeListener) {
      this._hasResizeListener = true;
      window.addEventListener('resize', () => {
        this.resizeCanvas();
      });
      if (typeof ResizeObserver !== 'undefined') {
        const self = this;
        this._flashcardResizeObserver = new ResizeObserver(() => {
          if (flashcard.classList.contains('scratchpad-active')) {
            self.resizeCanvas();
          }
        });
        this._flashcardResizeObserver.observe(flashcard);
        const pipBody = document.getElementById('pip-diagram-body');
        if (pipBody) {
          this._pipBodyResizeObserver = new ResizeObserver(() => {
            self.resizePipCanvas();
          });
          this._pipBodyResizeObserver.observe(pipBody);
        }
      }
    }

    if (document.body.classList.contains('light-theme')) {
      this.scratchColor = '#ef4444';
    } else {
      this.scratchColor = '#3b82f6';
    }

    const q = this.activeQuestions && this.activeQuestions[this.currentIndex];
    if (q && q.id && this.savedScratchMap && this.savedScratchMap[q.id]) {
      this.restoreQuestionScratchState(q.id);
    }
  },

  closeScratchpad: function() {
    const overlay = document.getElementById('scratchpad-overlay');
    const flashcard = document.getElementById('main-flashcard');
    const canvas = this.scratchCanvas || document.getElementById('scratchpad-canvas');

    // 1. 完全清除當前畫布（含題目附圖畫布）上的所有草稿筆劃與繪圖步驟，還原乾淨原始畫面
    if (canvas && this.scratchCtx) {
      this.scratchCtx.clearRect(0, 0, canvas.width, canvas.height);
    }
    if (this.pipScratchCanvas && this.pipScratchCtx) {
      this.pipScratchCtx.clearRect(0, 0, this.pipScratchCanvas.width, this.pipScratchCanvas.height);
    }
    this.scratchHistory = [];
    this.scratchRedoHistory = [];

    // 2. 清除所有題目暫存的草稿記錄，回歸純淨無筆跡狀態
    const q = this.activeQuestions && this.activeQuestions[this.currentIndex];
    if (q && q.id && this.savedScratchMap) {
      delete this.savedScratchMap[q.id];
    }
    this.savedScratchMap = {};

    // 3. 隱藏懸浮工具列與關閉畫布互動啟用狀態
    if (overlay) overlay.classList.add('hidden');
    if (flashcard) flashcard.classList.remove('scratchpad-active');

    // 4. 重設橡皮擦與滑鼠模式狀態
    if (flashcard) flashcard.classList.remove('scratchpad-cursor-mode');
    if (canvas) canvas.classList.remove('scratchpad-erasing-active');
    document.body.classList.remove('scratchpad-drawing-active', 'scratchpad-erasing-active');
    document.getElementById('scratch-eraser-btn')?.classList.remove('active');
    document.getElementById('scratch-cursor-btn')?.classList.remove('active');
    this.scratchMode = 'pen';

    this.showToast('🧹 已關閉草稿並清除所有筆劃！');
  },

  clearScratchpad: function() {
    if (this.scratchCanvas && this.scratchCtx) {
      this.scratchCtx.clearRect(0, 0, this.scratchCanvas.width, this.scratchCanvas.height);
    }
    if (this.pipScratchCanvas && this.pipScratchCtx) {
      this.pipScratchCtx.clearRect(0, 0, this.pipScratchCanvas.width, this.pipScratchCanvas.height);
    }
    const q = this.activeQuestions && this.activeQuestions[this.currentIndex];
    if (q && q.id && this.savedScratchMap) {
      delete this.savedScratchMap[q.id];
    }
    this.scratchHistory = [];
    this.scratchRedoHistory = [];
  },

  saveScratchState: function(target = 'main') {
    const isPip = target === 'pip';
    const c = isPip ? this.pipScratchCanvas : this.scratchCanvas;
    const ctx = isPip ? this.pipScratchCtx : this.scratchCtx;
    if (!ctx || !c || c.width === 0 || c.height === 0) return;
    try {
      this.scratchHistory.push({ target: isPip ? 'pip' : 'main', data: ctx.getImageData(0, 0, c.width, c.height) });
      if (this.scratchHistory.length > 20) this.scratchHistory.shift();
      this.scratchRedoHistory = [];
    } catch(e) {
      console.warn('Scratch state save note:', e);
    }
  },

  undoScratchpad: function() {
    if (!this.scratchHistory || this.scratchHistory.length === 0) return;
    const entry = this.scratchHistory.pop();
    if (!entry) return;
    const isPip = entry.target === 'pip';
    const c = isPip ? this.pipScratchCanvas : this.scratchCanvas;
    const ctx = isPip ? this.pipScratchCtx : this.scratchCtx;
    if (!c || !ctx) return;
    try {
      this.scratchRedoHistory.push({ target: entry.target, data: ctx.getImageData(0, 0, c.width, c.height) });
      if (this.scratchRedoHistory.length > 20) this.scratchRedoHistory.shift();
    } catch(e) {}
    ctx.clearRect(0, 0, c.width, c.height);
    if (entry.data) ctx.putImageData(entry.data, 0, 0);
    if (!isPip) { this.saveCurrentQuestionScratchState(); this.syncMainDiagramToPip(); } else { this.syncPipDiagramToMain(); }
  },

  redoScratchpad: function() {
    if (!this.scratchRedoHistory || this.scratchRedoHistory.length === 0) return;
    const entry = this.scratchRedoHistory.pop();
    if (!entry) return;
    const isPip = entry.target === 'pip';
    const c = isPip ? this.pipScratchCanvas : this.scratchCanvas;
    const ctx = isPip ? this.pipScratchCtx : this.scratchCtx;
    if (!c || !ctx) return;
    try {
      this.scratchHistory.push({ target: entry.target, data: ctx.getImageData(0, 0, c.width, c.height) });
      if (this.scratchHistory.length > 20) this.scratchHistory.shift();
    } catch(e) {}
    ctx.clearRect(0, 0, c.width, c.height);
    if (entry.data) ctx.putImageData(entry.data, 0, 0);
    if (!isPip) { this.saveCurrentQuestionScratchState(); this.syncMainDiagramToPip(); } else { this.syncPipDiagramToMain(); }
  },

  /* ==================== SIMILAR QUESTION INTERACTIVE CHALLENGE MODULE ==================== */
  currentSimilarQuestion: null,
  similarQuestionAnswered: false,
  similarQuestionAdded: false,
  similarQuestionOffset: 0,

  openSimilarQuestionModal: function() {
    const q = this.activeQuestions[this.currentIndex];
    if (!q) {
      this.showToast('⚠️ 請先選擇上方科目或週次進入錯題卡片！');
      return;
    }

    this.similarQuestionOffset = 0;
    this.generateAndShowSimilarQuestion(q);
    
    const modal = document.getElementById('modal-similar-question');
    if (modal) {
      modal.classList.remove('hidden');
    }
  },

  closeSimilarQuestionModal: function() {
    document.getElementById('modal-similar-question')?.classList.add('hidden');
  },

  dismissSimilarQuestion: function() {
    this.closeSimilarQuestionModal();
    this.showToast('✨ 太棒了！本題觀念練習完畢，繼續衝刺！');
  },

  refreshSimilarQuestion: function() {
    const q = this.activeQuestions[this.currentIndex];
    if (!q) return;
    this.similarQuestionOffset++;
    this.generateAndShowSimilarQuestion(q);
    this.showToast('🔄 已為您更換另一題同觀念類似題！');
  },

  generateAndShowSimilarQuestion: function(q) {
    this.similarQuestionAnswered = false;
    this.similarQuestionAdded = false;

    const sq = this.getSimilarQuestionData(q, this.similarQuestionOffset);
    this.currentSimilarQuestion = sq;
    this.renderSimilarQuestionUI(sq);
  },

  renderSimilarQuestionUI: function(sq) {
    // 1. Concept Tag
    const conceptEl = document.getElementById('sq-modal-concept');
    if (conceptEl) conceptEl.innerText = sq.concept || '核心觀念自我強化';

    // 2. Question Stem
    window.katexUtils.renderText('sq-stem-text', sq.stem);

    // 3. Reset Options Grid
    const optGrid = document.getElementById('sq-options-grid');
    if (optGrid) {
      optGrid.innerHTML = '';
      sq.options.forEach((optText, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'similar-opt-btn';
        btn.innerHTML = `<span style="font-weight: 700; color: var(--accent-warning); min-width: 28px;">${['(A)', '(B)', '(C)', '(D)'][idx]}</span> <span>${optText}</span>`;
        btn.addEventListener('click', () => this.handleSimilarOptionClick(idx));
        optGrid.appendChild(btn);
      });
    }

    // 4. Reset Solution Box
    const solBox = document.getElementById('sq-solution-box');
    if (solBox) solBox.classList.add('hidden');

    const resultBanner = document.getElementById('sq-result-banner');
    if (resultBanner) {
      resultBanner.className = 'sq-result-banner';
      resultBanner.innerHTML = '';
    }

    // 5. Reset Footer Buttons
    const addBtn = document.getElementById('btn-add-similar-to-wrong-book');
    if (addBtn) {
      addBtn.innerHTML = '<i class="fa-solid fa-bookmark"></i> 加入錯題本';
      addBtn.classList.remove('btn-secondary');
      addBtn.classList.add('btn-primary', 'btn-accent-glow');
    }
  },

  handleSimilarOptionClick: function(chosenIdx) {
    if (this.similarQuestionAnswered) return;
    this.similarQuestionAnswered = true;

    const sq = this.currentSimilarQuestion;
    if (!sq) return;

    const optButtons = document.querySelectorAll('#sq-options-grid .similar-opt-btn');
    optButtons.forEach(btn => btn.disabled = true);

    const isCorrect = (chosenIdx === sq.correctIndex);

    // Style the chosen option
    if (optButtons[chosenIdx]) {
      optButtons[chosenIdx].classList.add(isCorrect ? 'opt-correct' : 'opt-incorrect');
    }

    // Always highlight the correct option
    if (!isCorrect && optButtons[sq.correctIndex]) {
      optButtons[sq.correctIndex].classList.add('opt-correct');
    }

    // Result banner
    const resultBanner = document.getElementById('sq-result-banner');
    if (resultBanner) {
      if (isCorrect) {
        resultBanner.className = 'sq-result-banner banner-correct';
        resultBanner.innerHTML = '<i class="fa-solid fa-circle-check" style="font-size: 1.2rem;"></i> 🎉 太棒了，完全答對！核心觀念已透徹掌握！';
        if (typeof confetti === 'function') {
          confetti({
            particleCount: 50,
            spread: 60,
            origin: { y: 0.6 }
          });
        }
      } else {
        resultBanner.className = 'sq-result-banner banner-incorrect';
        resultBanner.innerHTML = '<i class="fa-solid fa-circle-xmark" style="font-size: 1.2rem;"></i> 💡 差一點點！這題有小陷阱，別灰心，快看下方詳解！';
      }
    }

    // Reveal Solution
    const solBox = document.getElementById('sq-solution-box');
    if (solBox) solBox.classList.remove('hidden');

    const ansEl = document.getElementById('sq-correct-answer');
    if (ansEl) ansEl.innerText = sq.correctAnswer;

    window.katexUtils.renderText('sq-explanation-text', sq.explanation);

    // Scroll to solution smoothly
    solBox?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },

  addSimilarQuestionToWrongBook: function() {
    if (this.similarQuestionAdded) {
      this.showToast('ℹ️ 此類似題剛才已成功加入錯題本囉！');
      return;
    }

    const sq = this.currentSimilarQuestion;
    if (!sq) return;

    const currentQ = this.activeQuestions[this.currentIndex] || {};

    const fullStem = sq.stem + '\n\n' + sq.options.map((opt, i) => `${['(A)', '(B)', '(C)', '(D)'][i]} ${opt}`).join('\n');

    window.dataManager.addQuestion({
      examPeriod: currentQ.examPeriod || '一段',
      subject: sq.subject || currentQ.subject || '國文',
      errorReason: '觀念不懂',
      concept: sq.concept || currentQ.concept || '核心觀念強化',
      stem: fullStem,
      answer: sq.correctAnswer,
      solution: sq.explanation,
      mistakeNote: sq.mistakeNote || (`【類似題自主練習】${sq.concept}：${sq.correctAnswer}`),
      isGuessedOrUnstable: true,
      uploadDate: window.dataManager.getTodayDateStr()
    });

    this.similarQuestionAdded = true;

    // Refresh app views
    if (window.app) {
      if (typeof window.app.renderWeeklyMondayBar === 'function') window.app.renderWeeklyMondayBar();
      if (typeof window.app.updateSidebarCounts === 'function') window.app.updateSidebarCounts();
      if (typeof window.app.renderDashboardStats === 'function') window.app.renderDashboardStats();
    }

    const addBtn = document.getElementById('btn-add-similar-to-wrong-book');
    if (addBtn) {
      addBtn.innerHTML = '<i class="fa-solid fa-check"></i> 已加入錯題本';
      addBtn.classList.remove('btn-accent-glow');
    }

    this.showToast('🎉 已成功將此類似題加入本週錯題本！可在清單中進行複習。');
    setTimeout(() => {
      this.closeSimilarQuestionModal();
    }, 1200);
  },

  /* Curated Similar Question Generator Pool */
  getSimilarQuestionData: function(q, offset = 0) {
    const concept = (q.concept || '').toLowerCase();
    const stem = (q.stem || '').toLowerCase();
    const subject = q.subject || '國文';

    // 1. 闋與闕 / 詞的體制
    if (concept.includes('闋') || concept.includes('闕') || concept.includes('體制') || stem.includes('闋') || stem.includes('闕')) {
      const bank = [
        {
          concept: '國文 - 詞的體制、闋與闕的形音義分辨、詞牌與詞題',
          subject: '國文',
          stem: '關於宋詞體制與文字用詞，下列敘述何者完全正確？',
          options: [
            '詞以「闕」為計算篇數或片數的單位，例如「一闕詞」為最正統寫法',
            '「闋」本義為樂曲終止，引申為歌曲一首或詞的一篇、上半闋或下半闋',
            '詞牌名必須與詞的內容題材完全相符，不可偏離',
            '詞的押韻規則比律詩更嚴格，全首詞絕對不能換韻'
          ],
          correctIndex: 1,
          correctAnswer: '(B) 「闋」本義為樂曲終止，引申為歌曲一首或詞的一篇、上半闋或下半闋',
          explanation: '1. **正字與量詞分辨**：\n計算詞的篇數與段落，正字為「**闋**」（門部，音ㄑㄩㄝˋ），例如「一闋詞」、「上闋」、「下闋」。「一闕詞」為常見訛誤通假字（「闕」本指宮殿門樓或缺漏）。\n2. **詞牌與詞題**：\n「詞牌」是曲調與格律格式（如《念奴嬌》），「詞題」才是具體內容（如《赤壁懷古》），兩者不一定相關。\n3. **押韻規定**：\n律詩多一韻到底，詞則依詞牌曲調允許平仄互換押韻（如《菩薩蠻》）。故選 **(B)**。',
          mistakeNote: '正字為「闋」（門部，樂終），「闕」是宮闕或缺漏！'
        },
        {
          concept: '國文 - 「闋」與「闕」字義精準辨析',
          subject: '國文',
          stem: '下列文句中的「闋」與「闕」字，何者使用完全正確？',
          options: [
            '他在台上深情朗誦了一闕辛棄疾的詞作',
            '紫禁城宮闋巍峨，氣勢磅礡壯麗',
            '《水調歌頭》上闋寫中秋飲酒賞月，下闋抒發思親懷抱',
            '古代臣子入朝晉見，須於宮闋外肅立恭候'
          ],
          correctIndex: 2,
          correctAnswer: '(C) 《水調歌頭》上闋寫中秋飲酒賞月，下闋抒發思親懷抱',
          explanation: '1. (A) 詞的計量單位應作「一**闋**」。\n2. (B)、(D) 宮殿門樓城牆應作「宮**闕**」（門部闕）。\n3. (C) 詞的上下分段正字作「上**闋**」、「下**闋**」（或稱上片、下片），使用完全正確！選 **(C)**。',
          mistakeNote: '「上闋/下闋」、「一闋詞」用「闋」；「宮闕」、「城闕」、「付之闕如」用「闕」！'
        }
      ];
      return bank[offset % bank.length];
    }

    // 2. 李煜與辛棄疾 / 詞風
    if (concept.includes('李煜') || concept.includes('辛棄疾') || concept.includes('詞風') || stem.includes('李煜') || stem.includes('辛棄疾')) {
      const bank = [
        {
          concept: '國文 - 南唐李煜與南宋辛棄疾詞風及境遇差異',
          subject: '國文',
          stem: '南唐後主李煜與南宋辛棄疾皆為詞壇名家，關於兩人詞風與身世境遇之比較，下列何者正確？',
          options: [
            '李煜詞風始終蒼涼悲壯，充滿抗敵報國之壯志',
            '辛棄疾為豪放派代表，詞中常抒發抗金救國之抱負與壯志難酬的悲憤',
            '辛棄疾詞風以柔美婉約著稱，從不提及軍旅兵戈',
            '李煜因亡國入宋後，詞作題材更加偏向宮廷享樂生活'
          ],
          correctIndex: 1,
          correctAnswer: '(B) 辛棄疾為豪放派代表，詞中常抒發抗金救國之抱負與壯志難酬的悲憤',
          explanation: '1. **李煜**：前後期風格截然不同。亡國前描寫江南宮廷奢靡生活，風格柔靡綺麗；亡國降宋後身為階下囚，詞風轉為深沉悲愴，血淚交織（如「剪不斷，理還亂」）。\n2. **辛棄疾**：南宋豪放派巨擘，力主抗金北伐，作品題材廣泛，豪邁悲壯，常用軍事典故（如「醉裡挑燈看劍，夢回吹角連營」）。故選 **(B)**。',
          mistakeNote: '李煜由奢入悲，辛棄疾豪放報國、壯志難酬！'
        },
        {
          concept: '國文 - 豪放派與婉約派詞風辨析',
          subject: '國文',
          stem: '宋代詞風分為「豪放派」與「婉約派」，下列詞人配對與代表風格何者完全正確？',
          options: [
            '蘇軾、辛棄疾 —— 婉約派代表，擅長書寫深閨離愁',
            '柳永、李清照 —— 豪放派代表，常以北伐抗戰入詞',
            '辛棄疾 —— 豪放派，詞風激昂慷慨，氣勢磅礡',
            '周邦彥 —— 豪放派，詞風縱放不羈'
          ],
          correctIndex: 2,
          correctAnswer: '(C) 辛棄疾 —— 豪放派，詞風激昂慷慨，氣勢磅礡',
          explanation: '1. 蘇軾、辛棄疾並稱「蘇辛」，為**豪放派**代表。\n2. 柳永、李清照、周邦彥、晏殊為**婉約派**代表。\n3. 故正確者為 **(C)**。',
          mistakeNote: '豪放派：蘇軾、辛棄疾；婉約派：柳永、李清照、周邦彥！'
        }
      ];
      return bank[offset % bank.length];
    }

    // 3. 近體詩與詞比較
    if (concept.includes('近體詩') || concept.includes('律詩') || concept.includes('絕句') || concept.includes('長短句')) {
      const bank = [
        {
          concept: '國文 - 近體詩（律詩、絕句）與詞之韻律、句數與體制綜合比較',
          subject: '國文',
          stem: '比較近體詩（唐詩）與宋詞的文學體制，下列何者說明完全正確？',
          options: [
            '律詩與詞每句字數皆必須完全整齊一致',
            '詞又稱「長短句」或「詩餘」，依詞牌規定字數與平仄，可視詞調換韻',
            '律詩首聯與尾聯必須強制嚴格對仗',
            '詞調名稱（詞牌）即為本首詞唯一不可變更的抒情主題'
          ],
          correctIndex: 1,
          correctAnswer: '(B) 詞又稱「長短句」或「詩餘」，依詞牌規定字數與平仄，可視詞調換韻',
          explanation: '1. (A) 律詩字數整齊（五言或七言），詞每句字數依詞牌長短不齊，故名長短句。\n2. (B) 正確！詞依詞牌填詞，可依調換韻。\n3. (C) 律詩必須對仗的是「頷聯（三四句）」與「頸聯（五六句）」，首聯與尾聯通常不對仗。\n4. (D) 詞牌僅規定曲調格式，內容由詞題或作者自定。故選 **(B)**。',
          mistakeNote: '律詩字數整齊＋頷頸對仗＋一韻到底；詞長短句＋依調填詞＋可換韻！'
        }
      ];
      return bank[offset % bank.length];
    }

    // 4. 三角形重心與內心
    if (concept.includes('重心') || concept.includes('內心') || concept.includes('外心') || stem.includes('重心') || stem.includes('內心')) {
      const bank = [
        {
          concept: '數學 - 三角形重心與內心之面積性質與比值計算',
          subject: '數學',
          stem: '$\\triangle ABC$ 中，$\\overline{AB} = 6$、$\\overline{BC} = 8$、$\\overline{AC} = 10$。若 $G$ 為重心，$I$ 為內心，則 $\\triangle BCG$ 與 $\\triangle ACI$ 的面積比為何？',
          options: [
            '4 : 5',
            '1 : 1',
            '5 : 4',
            '3 : 5'
          ],
          correctIndex: 0,
          correctAnswer: '(A) 4 : 5',
          explanation: '1. **重心面積性質**：\n重心 $G$ 將三角形三等分，故 $\\triangle BCG = \\frac{1}{3} \\triangle ABC$。\n2. **內心面積性質**：\n內心到三邊垂直距離均為內切圓半徑 $r$。周長 $= 6 + 8 + 10 = 24$。\n小三角形面積與對應底邊長成正比：\n$$\\triangle ACI = \\frac{\\overline{AC}}{\\text{周長}} \\times \\triangle ABC = \\frac{10}{24} \\triangle ABC = \\frac{5}{12} \\triangle ABC$$\n3. **比值計算**：\n$$\\triangle BCG : \\triangle ACI = \\frac{1}{3} : \\frac{5}{12} = \\frac{4}{12} : \\frac{5}{12} = 4 : 5$$\n故選 **(A)**。',
          mistakeNote: '重心面積均分為 1/3；內心小三角形面積與底邊長成正比！'
        },
        {
          concept: '數學 - 三角形重心與三中線面積分割性質',
          subject: '數學',
          stem: '若 $\\triangle ABC$ 之面積為 36，$G$ 為重心，$D, E, F$ 分別為三邊中點，則四邊形 $AFGE$ 的面積為何？',
          options: [
            '9',
            '12',
            '18',
            '6'
          ],
          correctIndex: 1,
          correctAnswer: '(B) 12',
          explanation: '1. 重心 $G$ 與三頂點及三邊中點連線，將原三角形等分為 6 個面積相等的小三角形：\n   $$\\text{每一小塊面積} = \\frac{36}{6} = 6$$\n2. 四邊形 $AFGE$ 由 $\\triangle AFG$ 與 $\\triangle AEG$ 兩個小三角形組成：\n   $$\\text{面積} = 6 + 6 = 12$$\n故正確答案選 **(B) 12**。',
          mistakeNote: '三中線交於重心，將三角形面積六等分！四邊形佔其中兩小塊（1/3）！'
        }
      ];
      return bank[offset % bank.length];
    }

    // 5. 不等式當選門檻
    if (concept.includes('不等式') || concept.includes('當選') || concept.includes('門檻') || stem.includes('當選')) {
      const bank = [
        {
          concept: '數學 - 一元一次不等式應用：複數候選人確定當選之最低得票數門檻',
          subject: '數學',
          stem: '某校舉辦學生自治會代表選舉，共有 6 位候選人角逐 3 個當選名額。本次開出的有效票共計 16000 張，若不考慮廢票，候選人至少需獲得多少票才能「確定當選」？',
          options: [
            '4000 票',
            '4001 票',
            '5334 票',
            '2667 票'
          ],
          correctIndex: 1,
          correctAnswer: '(B) 4001 票',
          explanation: '1. **核心公式**：\n最低確定當選門檻票數：\n$$x > \\frac{\\text{總有效票數}}{\\text{應選名額 } N + 1}$$\n2. 本題應選 3 人，最激烈平手情境為 4 人平分選票：\n$$\\frac{16000}{3 + 1} = \\frac{16000}{4} = 4000 \\text{ 票}$$\n3. 若得 4000 票，可能 4 人同票而無法保證在前 3 名，因此必須嚴格大於 4000 票，正整數 $x \\ge 4001$ 票！故選 **(B)**。',
          mistakeNote: '確定當選門檻分母是「應選名額 + 1」，算出來要嚴格大於（整數 + 1 票）！'
        },
        {
          concept: '數學 - 不等式當選門檻之應用速算',
          subject: '數學',
          stem: '某社團要選出 2 位幹部，共有 4 位候選人。若有效票共有 15000 張，則候選人至少應得幾票才必定當選？',
          options: [
            '5000 票',
            '5001 票',
            '7501 票',
            '3751 票'
          ],
          correctIndex: 1,
          correctAnswer: '(B) 5001 票',
          explanation: '1. 應選 2 人，最不利情境為有 3 人平分所有票數：\n   $$\\frac{15000}{2 + 1} = 5000 \\text{ 票}$$\n2. 票數必須嚴格大於 5000 票才能保證當選，故至少需 **5001 票**。選 **(B)**。',
          mistakeNote: '門檻公式：總票數 / (應選名額 + 1)，整數嚴格大於故加 1！'
        }
      ];
      return bank[offset % bank.length];
    }

    // 6. 算術平均數與中位數
    if (concept.includes('平均數') || concept.includes('中位數') || stem.includes('中位數')) {
      const bank = [
        {
          concept: '數學 - 算術平均數、中位數與未知數反推計算',
          subject: '數學',
          stem: '有一組由小到大排列的 7 個整數：$2, 4, 6, x, 12, 16, 20$。若這組資料的中位數等於算術平均數，則整數 $x$ 之值為何？',
          options: [
            '8',
            '9',
            '10',
            '11'
          ],
          correctIndex: 2,
          correctAnswer: '(C) 10',
          explanation: '1. 7 個由小到大排列的整數，中位數為第 4 個數，即中位數 $= x$。\n2. 7 個數之總和 $= 2 + 4 + 6 + x + 12 + 16 + 20 = 60 + x$。\n3. 算術平均數 $= \\frac{60 + x}{7}$。\n4. 依題意中位數等於平均數：\n$$x = \\frac{60 + x}{7} \\implies 7x = 60 + x \\implies 6x = 60 \\implies x = 10$$\n檢查：$x=10$ 介於 6 與 12 之間，符合遞增順序！故選 **(C)**。',
          mistakeNote: '由小到大排好找中位數，再依平均數定義列方程式求解！'
        }
      ];
      return bank[offset % bank.length];
    }

    // 7. 浮力與阿基米德原理
    if (concept.includes('浮力') || concept.includes('阿基米德') || concept.includes('沉浮') || stem.includes('浮力')) {
      const bank = [
        {
          concept: '自然/理化 - 浮力原理（阿基米德原理）、物體沉浮條件與液體密度',
          subject: '自然/理化',
          stem: '將一質量為 300 g、體積為 $400\\text{ cm}^3$ 的木塊投入水中，木塊靜止浮在水面上。若改將此木塊投入密度為 $0.8\\text{ g/cm}^3$ 的油中，則木塊在油中所受的浮力為多少 gw？',
          options: [
            '240 gw',
            '300 gw',
            '320 gw',
            '400 gw'
          ],
          correctIndex: 1,
          correctAnswer: '(B) 300 gw',
          explanation: '1. 木塊密度 $D = \\frac{M}{V} = \\frac{300\\text{ g}}{400\\text{ cm}^3} = 0.75\\text{ g/cm}^3$。\n2. 油的密度為 $0.8\\text{ g/cm}^3$。因木塊密度 $0.75 < 0.8$，木塊在油中依然為**浮體**！\n3. **浮體定律**：浮體所受之浮力必等於物體自身重量（$B = W$）！\n$$\\text{浮力 } B = 300\\text{ gw}$$\n故選 **(B) 300 gw**（切勿直接拿排開體積公式盲目計算，浮體直接看物重！）。',
          mistakeNote: '只要是浮體，浮力就等於物重！沉體才看排開液體重！'
        }
      ];
      return bank[offset % bank.length];
    }

    // 8. 牛頓第二運動定律與摩擦力
    if (concept.includes('牛頓') || concept.includes('加速度') || concept.includes('摩擦力') || stem.includes('牛頓')) {
      const bank = [
        {
          concept: '自然/理化 - 牛頓第二運動定律與摩擦力計算',
          subject: '自然/理化',
          stem: '一質量為 5 kg 的物體靜置於水平粗糙地面上，物體與地面間的動摩擦力為 10 N。若施加一水平向右外力 30 N 持續推動該物體，則該物體產生的加速度大小為多少 $\\text{m/s}^2$？',
          options: [
            '2 m/s²',
            '4 m/s²',
            '6 m/s²',
            '8 m/s²'
          ],
          correctIndex: 1,
          correctAnswer: '(B) 4 m/s²',
          explanation: '1. **求水平方向合力**：\n水平向右推力 30 N，向左動摩擦力 10 N：\n$$F_{\\text{合力}} = 30\\text{ N} - 10\\text{ N} = 20\\text{ N}$$\n2. **套用牛頓第二運動定律 $F = ma$**：\n$$a = \\frac{F_{\\text{合力}}}{m} = \\frac{20\\text{ N}}{5\\text{ kg}} = 4\\text{ m/s}^2$$\n故正確答案選 **(B) 4 m/s²**。',
          mistakeNote: '先求合力（扣除動摩擦力），再代入 F = ma！'
        }
      ];
      return bank[offset % bank.length];
    }

    // Default Dynamic Concept Question Generator
    return {
      concept: q.concept || '核心概念綜合理解與陷阱辨析',
      subject: subject,
      stem: `【觀念變通延伸檢測】\n針對題目涉及之核心重點「${q.concept || '本題考點'}」，下列對於題意觀念之推論與分析，何者最為正確且能避免常見解題陷阱？`,
      options: [
        `只須死記公式數值，不須理會題目給予之邊界條件與題意定義`,
        `應先判斷核心定義與關鍵條件（如正負符號、單位換算或正字用法），方可準確推導`,
        `看到類似選項就直接依直覺猜測最常見的答案`,
        `題目給予的輔助條件通常是多餘的，直接套用簡化公式即可`
      ],
      correctIndex: 1,
      correctAnswer: '(B) 應先判斷核心定義與關鍵條件，方可準確推導',
      explanation: `1. **核心概念解析**：\n本題核心為「${q.concept || '觀念釐清'}」。\n2. **原題關鍵盲點剖析**：\n${q.mistakeNote || '解題時務必確認定義細節，避免落入常見粗心陷阱！'}\n3. **結論**：解題首重先審清關鍵定義與限制條件，故選 **(B)**。`,
      mistakeNote: `記住：審題時抓住核心定義與限制條件，是破解陷阱題的關鍵！`
    };
  },

  /* ==================== NOTE PORTAL (筆記傳送門 - 極簡純淨版) IMPLEMENTATION ==================== */
  _portalActiveQuestion: null,
  _portalDetectedInfo: null,

  /**
   * 智慧全自動辨析科目與手帳冊數（無需使用者動手設定）
   */
  _detectPortalSubjectAndStage: function(q) {
    if (!q) {
      return {
        subject: 'science',
        subjectName: '自然',
        stage: 'review',
        stageName: '複習手帳 (第 1～4 冊)',
        volume: '第 1～4 冊'
      };
    }

    // 1. 科目辨識
    let subject = 'science';
    let subjectName = '自然';
    const rawSubj = String(q.subject || '');
    if (rawSubj.includes('社會') || rawSubj.includes('歷史') || rawSubj.includes('地理') || rawSubj.includes('公民')) {
      subject = 'social';
      subjectName = '社會';
    } else if (rawSubj.includes('數學')) {
      subject = 'math';
      subjectName = '數學';
    } else if (rawSubj.includes('國文')) {
      subject = 'chinese';
      subjectName = '國文';
    } else if (rawSubj.includes('英文')) {
      subject = 'english';
      subjectName = '英文';
    } else {
      subject = 'science';
      subjectName = '自然';
    }

    // 2. 冊數與手帳辨識 (與全站 九上 vs 複習 智慧分類引擎 100% 同步)
    const isProgress = window.dataManager?.getQuestionScope
      ? (window.dataManager.getQuestionScope(q) === '9a')
      : true;

    const stage = isProgress ? 'progress' : 'review';
    const stageName = isProgress ? '進度手帳 (第 5 冊)' : '複習手帳 (第 1～4 冊)';
    const volume = isProgress ? '第 5 冊' : '第 1～4 冊';

    return { subject, subjectName, stage, stageName, volume };
  },

  /**
   * 智慧全自動提煉筆記標題（無需使用者動手輸入）
   */
  _autoGeneratePortalTitle: function(q, content) {
    const trimmed = (content || '').trim();
    const firstLine = trimmed.split('\n')[0].replace(/^[-*•1-9.、\s]+/, '').trim();

    // 1. 若使用者輸入的是簡短一句話（<= 25 字，例如「石灰岩是沉積岩」），直接作為最傳神的主旨標題！
    if (firstLine && firstLine.length <= 25 && !trimmed.includes('\n')) {
      return firstLine;
    }

    // 2. 依題目核心考點提煉乾淨主旨（過濾特殊符號與前綴學科分類）
    if (q && q.concept) {
      let t = q.concept
        .replace(/^[#＃]\s*/, '')
        .replace(/【.*?】/g, '');

      // 若包含冒號（例如「#公民與社會：機會成本計算...」），取冒號後真正的主考點
      if (t.includes('：')) {
        const parts = t.split('：');
        t = (parts[1] || parts[0]).trim();
      } else if (t.includes(':')) {
        const parts = t.split(':');
        t = (parts[1] || parts[0]).trim();
      }

      t = t.split('(')[0].split('（')[0].trim();
      if (t.length > 25) t = t.substring(0, 25);
      if (t) return t;
    }

    // 3. 依題目單元名稱提煉
    if (q && q.unit) {
      let t = q.unit.replace(/^第\s*\d+\s*章\s*/, '').trim();
      if (t.length > 25) t = t.substring(0, 25);
      if (t) return t;
    }

    if (firstLine && firstLine.length <= 30) {
      return firstLine;
    }

    return '錯題精華手帳速記';
  },

  openNotePortal: function(customQuestion) {
    const q = customQuestion || this.activeQuestions[this.currentIndex];
    if (!q) {
      this.showToast('⚠️ 尚未選擇題目，無法開啟傳送門！');
      return;
    }

    const modal = document.getElementById('modal-note-portal');
    if (!modal) return;

    this._portalActiveQuestion = q;

    // 自動偵測科目與手帳冊數（系統全自動歸納）
    const detected = this._detectPortalSubjectAndStage(q);
    this._portalDetectedInfo = detected;

    const destText = document.getElementById('portal-auto-dest-text');
    if (destText) {
      destText.innerText = `自動歸入：${detected.subjectName} · ${detected.stageName}`;
    }

    // 單一核心重點輸入框
    const contentInput = document.getElementById('portal-note-content');
    if (contentInput) {
      // 預設帶入易錯盲點筆記（若有），方便 Miley 直接查閱或修改；若無則留空
      let defaultContent = '';
      if (q.mistakeNote) {
        defaultContent = q.mistakeNote.replace(/^💡\s*\*\*易錯警示筆記\*\*：?/g, '').trim();
      }
      contentInput.value = defaultContent;
    }

    // 綁定智慧快捷 Chip
    const btnMistake = document.getElementById('btn-portal-fill-mistake');
    if (btnMistake) {
      btnMistake.onclick = () => {
        if (contentInput) {
          const noteText = q.mistakeNote 
            ? q.mistakeNote.replace(/^💡\s*\*\*易錯警示筆記\*\*：?/g, '').trim()
            : (q.concept || '核心觀念');
          contentInput.value = noteText;
          contentInput.focus();
        }
      };
    }

    const btnConcept = document.getElementById('btn-portal-fill-concept');
    if (btnConcept) {
      btnConcept.onclick = () => {
        if (contentInput) {
          contentInput.value = q.concept || '';
          contentInput.focus();
        }
      };
    }

    const btnClean = document.getElementById('btn-portal-fill-clean');
    if (btnClean) {
      btnClean.onclick = () => {
        if (contentInput) {
          contentInput.value = '';
          contentInput.focus();
        }
      };
    }

    // 關閉事件
    const closeModal = () => modal.classList.add('hidden');
    const btnClose = document.getElementById('btn-close-note-portal');
    if (btnClose) btnClose.onclick = closeModal;
    const btnCancel = document.getElementById('btn-cancel-note-portal');
    if (btnCancel) btnCancel.onclick = closeModal;

    // 點擊背景遮罩亦可快速關閉
    modal.onclick = (e) => {
      if (e.target === modal) closeModal();
    };

    // 傳送按鈕
    const sendBtn = document.getElementById('btn-do-send-portal-note');
    if (sendBtn) {
      sendBtn.onclick = () => {
        this.sendPortalNote();
      };
    }

    modal.classList.remove('hidden');
    if (contentInput) {
      setTimeout(() => {
        contentInput.focus();
        // 將游標置於最後
        contentInput.selectionStart = contentInput.selectionEnd = contentInput.value.length;
      }, 100);
    }
  },

  _buildPortalQuizFromQuestion: function(q) {
    if (!q) return null;
    const rawStem = String(q.stem || q.question || '').trim();
    const rawAns = String(q.answer || '').trim();
    const rawExp = String(q.explanation || q.solution || q.mistakeNote || '').trim();
    if (!rawStem) return null;

    const optRegex = /(?:^|\n)\s*[○●]?\s*\(([A-D])\)\s*([^\n]+)/g;
    const matches = [...rawStem.matchAll(optRegex)];
    if (matches.length >= 2) {
      const firstOptIdx = matches[0].index;
      const questionText = rawStem.slice(0, firstOptIdx).trim();
      const ansMatch = rawAns.match(/\(?([A-D])\)?/);
      const ansLetter = ansMatch ? ansMatch[1] : '';
      const options = matches.map(m => {
        const prefix = m[1];
        const optText = m[2].trim();
        const isCorrect = (prefix === ansLetter) || (rawAns && optText && rawAns.includes(optText));
        return {
          prefix,
          text: optText,
          correct: isCorrect,
          explanation: isCorrect
            ? (rawExp || '此選項為本題正確答案。')
            : `此選項非正確答案（正解為 ${ansLetter ? '(' + ansLetter + ')' : rawAns}）。`
        };
      });
      if (questionText && options.some(o => o.correct)) {
        return [{ question: questionText, options }];
      }
    }
    return null;
  },

  sendPortalNote: function() {
    const q = this._portalActiveQuestion;
    const contentInput = document.getElementById('portal-note-content');
    const userContent = contentInput ? contentInput.value.trim() : '';

    // 自動偵測或取用快取的歸屬設定（科目 + 冊數）
    const detected = this._portalDetectedInfo || this._detectPortalSubjectAndStage(q);
    const stage = detected.stage;
    const subject = detected.subject;

    // 內容防呆：若使用者未輸入，自動以題目易錯盲點或考點為內容
    let finalContent = userContent;
    if (!finalContent) {
      if (q && q.mistakeNote) {
        finalContent = q.mistakeNote.replace(/^💡\s*\*\*易錯警示筆記\*\*：?/g, '').trim();
      } else if (q && q.concept) {
        finalContent = q.concept;
      } else {
        alert('請先輸入重點筆記內容唷！');
        if (contentInput) contentInput.focus();
        return;
      }
    }

    // 系統全自動提煉精準筆記標題（無需使用者手動想標題）
    const finalTitle = this._autoGeneratePortalTitle(q, finalContent);

    // 儲存至本地歷史紀錄
    try {
      let sentHistory = JSON.parse(localStorage.getItem('miley_portal_sent_notes') || '[]');
      sentHistory.unshift({
        id: 'portal_' + Date.now(),
        qid: q ? q.id : null,
        title: finalTitle,
        content: finalContent,
        stage: stage,
        subject: subject,
        concept: q ? q.concept : '',
        timestamp: new Date().toISOString()
      });
      localStorage.setItem('miley_portal_sent_notes', JSON.stringify(sentHistory.slice(0, 100)));
    } catch(e) {}

    // 目標網址：線上 GitHub Pages 或本機相對路徑
    const isOnline = window.location.hostname.includes('github.io');
    let targetBase = isOnline 
      ? 'https://b0987498500-ops.github.io/Miley-notes/' 
      : '../麥麥筆記/index.html';

    const portalQuiz = this._buildPortalQuizFromQuestion(q);
    const paramsObj = {
      action: 'add_note',
      stage: stage,
      subject: subject,
      title: finalTitle,
      content: finalContent,
      concept: q ? q.concept : '',
      unit: q ? (q.unit || '錯題精華速記') : '錯題精華速記',
      qid: q ? q.id : '',
      source: 'wrong_book',
      t: Date.now()
    };
    if (portalQuiz) {
      paramsObj.quiz = JSON.stringify(portalQuiz);
    }
    const params = new URLSearchParams(paramsObj);

    const targetUrl = targetBase + (targetBase.includes('?') ? '&' : '?') + params.toString();

    // 1. 同源同步：直接寫入 localStorage (線上 GitHub Pages 兩站同屬 https://b0987498500-ops.github.io，共享同一儲存空間)
    const SUBJECT_NAMES = {
      science: '自然',
      math: '數學',
      social: '社會',
      chinese: '國文',
      english: '英文'
    };
    const SUBJECT_ICONS = {
      science: '🔬',
      math: '📐',
      social: '🌍',
      chinese: '📜',
      english: '🔤'
    };

    const stageName = stage === 'progress' ? '進度手帳' : '複習手帳';
    const volume = stage === 'progress' ? '第 5～6 冊' : '第 1～4 冊';
    const subjectName = SUBJECT_NAMES[subject] || '自然';
    const subjectIcon = SUBJECT_ICONS[subject] || '🔬';

    const coreConcepts = finalContent
      ? finalContent.split('\n').map(s => s.trim()).filter(Boolean)
      : [finalTitle];

    const newNote = {
      id: 'portal-' + Date.now(),
      stage: stage,
      volume: volume,
      stageName: stageName,
      subject: subject,
      subjectName: subjectName,
      subjectIcon: subjectIcon,
      gradeVersion: '錯題傳送門 · 重點速記',
      unit: q ? (q.unit || '錯題精華速記') : '錯題精華速記',
      title: finalTitle,
      concept: (q && q.concept) ? q.concept : finalTitle,
      coreConcepts: coreConcepts,
      isPortalNote: true,
      createdTime: new Date().toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
      sourceQuestionId: q ? (q.id || '') : '',
      quiz: portalQuiz || undefined
    };

    try {
      let customList = JSON.parse(localStorage.getItem('maimai_custom_notes') || '[]');
      const isDupe = customList.some(n => n.title === newNote.title && JSON.stringify(n.coreConcepts) === JSON.stringify(newNote.coreConcepts));
      if (!isDupe) {
        customList.push(newNote);
        localStorage.setItem('maimai_custom_notes', JSON.stringify(customList));
      }
    } catch(e) {
      console.warn('localStorage sync warning:', e);
    }

    // 2. 跨環境/本機雙保險：透過不可見的背景 iframe 靜默觸發麥麥筆記接收機制，絕不開新分頁、絕不跳轉中斷刷題
    try {
      const silentIframe = document.createElement('iframe');
      silentIframe.style.display = 'none';
      silentIframe.style.width = '0px';
      silentIframe.style.height = '0px';
      silentIframe.style.border = 'none';
      silentIframe.src = targetUrl;
      document.body.appendChild(silentIframe);
      setTimeout(() => {
        try { silentIframe.remove(); } catch(err) {}
      }, 3000);
    } catch(e) {
      console.warn('Silent iframe sync warning:', e);
    }

    // 慶祝五彩碎紙
    if (typeof confetti === 'function') {
      confetti({
        particleCount: 80,
        spread: 70,
        origin: { y: 0.55 }
      });
    }

    // 關閉 Modal
    document.getElementById('modal-note-portal')?.classList.add('hidden');

    // 溫馨提示：筆記已在背景成功傳送，無需跳出網頁，直接專注做下一題！
    this.showToast('✨ 筆記已成功傳送至手帳！繼續下一題 🚀');
  },

  /* ==================== SMART FLOATING DIAGRAM PiP (智慧懸浮子母附圖窗 + 八向無段縮放 + 捲簾收折橫列) ==================== */
  PIP_POS_STORAGE_KEY: 'miley_pip_pos_v1',
  PIP_WIDTH_STORAGE_KEY: 'miley_pip_custom_width_v2',
  _pipCurrentQuestionId: null,
  _pipIsCollapsed: false,
  _pipIsVisible: false,
  _pipCustomWidth: null,
  _pipCustomPos: null,
  _pipExpandedAnchor: null,
  _suppressNextPipClick: false,
  _pipScrollRaf: null,

  initFloatingDiagramPip: function() {
    const self = this;
    const pipEl = document.getElementById('floating-diagram-pip');
    if (!pipEl) return;

    // 載入儲存的自訂視窗寬度與懸浮位置偏好
    try {
      const savedW = parseFloat(localStorage.getItem(this.PIP_WIDTH_STORAGE_KEY));
      if (!isNaN(savedW) && savedW >= 120 && savedW <= 1400) {
        this._pipCustomWidth = savedW;
      }
      const rawPos = localStorage.getItem(this.PIP_POS_STORAGE_KEY);
      if (rawPos) {
        const parsed = JSON.parse(rawPos);
        if (parsed && typeof parsed.xRatio === 'number' && typeof parsed.yRatio === 'number') {
          this._pipCustomPos = {
            xRatio: Math.max(0, Math.min(1, parsed.xRatio)),
            yRatio: Math.max(0, Math.min(1, parsed.yRatio))
          };
        }
      }
    } catch (e) {}

    const btnCollapseUp = document.getElementById('pip-collapse-up-btn');
    const collapsedBar = document.getElementById('pip-collapsed-bar');
    const pipImg = document.getElementById('pip-diagram-img');
    const origDiagImg = document.getElementById('fc-diagram-img');

    if (btnCollapseUp) {
      btnCollapseUp.addEventListener('click', (e) => {
        e.stopPropagation();
        if (self._suppressNextPipClick) return;
        self.setPipCollapsed(true);
      });
    }

    if (collapsedBar) {
      collapsedBar.addEventListener('click', (e) => {
        e.stopPropagation();
        if (self._suppressNextPipClick) return;
        self.setPipCollapsed(false);
      });
    }

    // 統一指標互動引擎：支援「八方向邊框/四角動態縮放視窗」與「按住視窗自由拖曳移動」
    let mode = null; // 'drag' | 'resize' | null
    let resizeDir = '';
    let hasMoved = false;
    let startClientX = 0;
    let startClientY = 0;
    let startLeft = 0;
    let startTop = 0;
    let startW = 0;
    let startH = 0;
    let fixedExtraW = 19;
    let fixedExtraH = 68;
    let imgAspect = 1.5;

    pipEl.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target.closest('#pip-scratch-canvas') && document.body.classList.contains('scratchpad-drawing-active')) return;

      const handleEl = e.target.closest('.pip-resize-handle');
      startClientX = e.clientX;
      startClientY = e.clientY;
      startLeft = pipEl.offsetLeft;
      startTop = pipEl.offsetTop;
      startW = pipEl.offsetWidth;
      startH = pipEl.offsetHeight;

      pipEl.style.right = 'auto';
      pipEl.style.bottom = 'auto';
      pipEl.style.left = startLeft + 'px';
      pipEl.style.top = startTop + 'px';

      if (handleEl && !self._pipIsCollapsed) {
        e.preventDefault();
        e.stopPropagation();
        mode = 'resize';
        resizeDir = handleEl.getAttribute('data-resize') || 'se';
        hasMoved = false;

        const chrome = self.getPipChromeAndAspect();
        fixedExtraW = chrome.extraW;
        fixedExtraH = chrome.extraH;
        imgAspect = chrome.aspect;

        pipEl.classList.add('is-resizing');
        self._pipExpandedAnchor = null;
        return;
      }

      mode = 'drag';
      hasMoved = false;
    });

    window.addEventListener('pointermove', (e) => {
      if (!mode) return;
      const dxScreen = e.clientX - startClientX;
      const dyScreen = e.clientY - startClientY;

      if (mode === 'resize') {
        if (e.cancelable) e.preventDefault();
        hasMoved = true;

        const metrics = self.getPipViewportMetrics(pipEl);
        const dx = dxScreen / metrics.zoom;
        const dy = dyScreen / metrics.zoom;
        const MARGIN = 6;
        const MIN_W = window.innerWidth <= 768 ? 125 : 140;

        const startRight = startLeft + startW;
        const startBottom = startTop + startH;
        const isRightHalf = (startLeft + startW / 2) > (metrics.vw / 2);
        const isBottomHalf = (startTop + startH / 2) > (metrics.vh / 2);

        const wFromH = (h) => (h - fixedExtraH) * imgAspect + fixedExtraW;
        const hFromW = (w) => (w - fixedExtraW) / imgAspect + fixedExtraH;

        let desiredW = startW;
        let maxW = metrics.vw - MARGIN * 2;

        if (resizeDir === 'e') {
          desiredW = startW + dx;
          const maxByRight = metrics.vw - startLeft - MARGIN;
          const maxByScreenH = wFromH(metrics.vh - MARGIN * 2);
          maxW = Math.min(maxByRight, maxByScreenH);
        } else if (resizeDir === 'w') {
          desiredW = startW - dx;
          const maxByLeft = startRight - MARGIN;
          const maxByScreenH = wFromH(metrics.vh - MARGIN * 2);
          maxW = Math.min(maxByLeft, maxByScreenH);
        } else if (resizeDir === 's') {
          desiredW = wFromH(startH + dy);
          const maxByBottom = wFromH(metrics.vh - startTop - MARGIN);
          const maxByScreenW = metrics.vw - MARGIN * 2;
          maxW = Math.min(maxByBottom, maxByScreenW);
        } else if (resizeDir === 'n') {
          desiredW = wFromH(startH - dy);
          const maxByTop = wFromH(startBottom - MARGIN);
          const maxByScreenW = metrics.vw - MARGIN * 2;
          maxW = Math.min(maxByTop, maxByScreenW);
        } else if (resizeDir === 'se') {
          const wx = startW + dx;
          const wy = wFromH(startH + dy);
          desiredW = Math.abs(dx) >= Math.abs(dy) * imgAspect ? wx : wy;
          maxW = Math.min(metrics.vw - startLeft - MARGIN, wFromH(metrics.vh - startTop - MARGIN));
        } else if (resizeDir === 'sw') {
          const wx = startW - dx;
          const wy = wFromH(startH + dy);
          desiredW = Math.abs(dx) >= Math.abs(dy) * imgAspect ? wx : wy;
          maxW = Math.min(startRight - MARGIN, wFromH(metrics.vh - startTop - MARGIN));
        } else if (resizeDir === 'ne') {
          const wx = startW + dx;
          const wy = wFromH(startH - dy);
          desiredW = Math.abs(dx) >= Math.abs(dy) * imgAspect ? wx : wy;
          maxW = Math.min(metrics.vw - startLeft - MARGIN, wFromH(startBottom - MARGIN));
        } else if (resizeDir === 'nw') {
          const wx = startW - dx;
          const wy = wFromH(startH - dy);
          desiredW = Math.abs(dx) >= Math.abs(dy) * imgAspect ? wx : wy;
          maxW = Math.min(startRight - MARGIN, wFromH(startBottom - MARGIN));
        }

        const minAllowedW = Math.max(MIN_W, wFromH(fixedExtraH + 55));
        const finalW = Math.max(minAllowedW, Math.min(Math.max(minAllowedW, maxW), desiredW));
        const finalH = hFromW(finalW);

        let nextLeft = startLeft;
        let nextTop = startTop;

        if (resizeDir === 'e') {
          nextLeft = startLeft;
          nextTop = isBottomHalf ? (startBottom - finalH) : startTop;
        } else if (resizeDir === 'w') {
          nextLeft = startRight - finalW;
          nextTop = isBottomHalf ? (startBottom - finalH) : startTop;
        } else if (resizeDir === 's') {
          nextTop = startTop;
          nextLeft = isRightHalf ? (startRight - finalW) : startLeft;
        } else if (resizeDir === 'n') {
          nextTop = startBottom - finalH;
          nextLeft = isRightHalf ? (startRight - finalW) : startLeft;
        } else if (resizeDir === 'se') {
          nextLeft = startLeft;
          nextTop = startTop;
        } else if (resizeDir === 'sw') {
          nextLeft = startRight - finalW;
          nextTop = startTop;
        } else if (resizeDir === 'ne') {
          nextLeft = startLeft;
          nextTop = startBottom - finalH;
        } else if (resizeDir === 'nw') {
          nextLeft = startRight - finalW;
          nextTop = startBottom - finalH;
        }

        nextLeft = Math.max(MARGIN, Math.min(metrics.vw - finalW - MARGIN, nextLeft));
        nextTop = Math.max(MARGIN, Math.min(metrics.vh - finalH - MARGIN, nextTop));

        pipEl.style.width = Math.round(finalW) + 'px';
        pipEl.style.height = Math.round(finalH) + 'px';
        pipEl.style.left = Math.round(nextLeft) + 'px';
        pipEl.style.top = Math.round(nextTop) + 'px';

        self._pipCustomWidth = Math.round(finalW);
        return;
      }

      if (mode === 'drag') {
        if (!hasMoved && Math.hypot(dxScreen, dyScreen) > 5) {
          hasMoved = true;
          pipEl.classList.add('is-dragging');
          self._pipExpandedAnchor = null;
        }

        if (hasMoved) {
          if (e.cancelable) e.preventDefault();
          const metrics = self.getPipViewportMetrics(pipEl);
          const maxLeft = Math.max(6, metrics.vw - pipEl.offsetWidth - 6);
          const maxTop = Math.max(6, metrics.vh - pipEl.offsetHeight - 6);
          const nextLeft = Math.max(6, Math.min(maxLeft, startLeft + dxScreen / metrics.zoom));
          const nextTop = Math.max(6, Math.min(maxTop, startTop + dyScreen / metrics.zoom));

          pipEl.style.left = Math.round(nextLeft) + 'px';
          pipEl.style.top = Math.round(nextTop) + 'px';
        }
      }
    }, { passive: false });

    const finishPointer = () => {
      if (!mode) return;
      const prevMode = mode;
      mode = null;

      if (prevMode === 'resize') {
        pipEl.classList.remove('is-resizing');
        if (hasMoved) {
          if (self._pipCustomWidth) {
            try { localStorage.setItem(self.PIP_WIDTH_STORAGE_KEY, String(self._pipCustomWidth)); } catch (err) {}
          }
          self.savePipCustomPosition(pipEl);
          self._suppressNextPipClick = true;
          setTimeout(() => { self._suppressNextPipClick = false; }, 90);
        }
      } else if (prevMode === 'drag') {
        if (hasMoved) {
          pipEl.classList.remove('is-dragging');
          self.savePipCustomPosition(pipEl);
          self._suppressNextPipClick = true;
          setTimeout(() => { self._suppressNextPipClick = false; }, 90);
        }
      }
    };

    window.addEventListener('pointerup', finishPointer);
    window.addEventListener('pointercancel', finishPointer);

    // 全域捲動與視窗縮放即時偵測（Capture 捕捉 .main-content 與全螢幕捲動）
    const onScrollOrResize = () => {
      if (self._pipScrollRaf) return;
      self._pipScrollRaf = requestAnimationFrame(() => {
        self._pipScrollRaf = null;
        self.updateFloatingDiagramVisibility();
      });
    };

    document.addEventListener('scroll', onScrollOrResize, { capture: true, passive: true });
    window.addEventListener('resize', () => {
      if (self._pipIsVisible) {
        self.applyPipSize();
        self.clampPipToViewport();
      }
      self.updateFloatingDiagramVisibility();
    });

    if (origDiagImg) {
      origDiagImg.addEventListener('load', onScrollOrResize);
    }
    if (pipImg) {
      pipImg.addEventListener('load', () => {
        if (self._pipIsVisible && !self._pipIsCollapsed) {
          const metrics = self.getPipViewportMetrics(pipEl);
          const isRightHalf = (pipEl.offsetLeft + pipEl.offsetWidth / 2) > (metrics.vw / 2);
          const rightEdge = pipEl.offsetLeft + pipEl.offsetWidth;
          self.applyPipSize();
          if (isRightHalf) {
            pipEl.style.left = Math.round(rightEdge - pipEl.offsetWidth) + 'px';
          }
          self.clampPipToViewport();
        }
      });
    }
  },

  getPipChromeAndAspect: function() {
    const pipEl = document.getElementById('floating-diagram-pip');
    const headerEl = document.getElementById('pip-drag-header');
    const collapseBtn = document.getElementById('pip-collapse-up-btn');
    const pipImg = document.getElementById('pip-diagram-img');

    const headerH = (headerEl && headerEl.offsetHeight > 0) ? headerEl.offsetHeight : 27;
    const footerH = (collapseBtn && collapseBtn.offsetHeight > 0) ? collapseBtn.offsetHeight : 26;
    const extraW = 19; // 左右 padding (8*2) + 邊框 (1.5*2)
    const extraH = headerH + footerH + 15; // 頂列 + 底列 + 上下 padding (6*2) + 邊框 (1.5*2)

    let aspect = 1.45;
    if (pipImg && pipImg.naturalWidth > 0 && pipImg.naturalHeight > 0) {
      aspect = pipImg.naturalWidth / pipImg.naturalHeight;
    } else if (pipEl && pipEl.offsetWidth > extraW && pipEl.offsetHeight > extraH) {
      aspect = (pipEl.offsetWidth - extraW) / (pipEl.offsetHeight - extraH);
    }
    aspect = Math.max(0.25, Math.min(5.0, aspect));
    return { extraW, extraH, aspect };
  },

  getPipViewportMetrics: function(pipEl) {
    let zoom = 1;
    if (pipEl && pipEl.offsetWidth > 0) {
      const rectW = pipEl.getBoundingClientRect().width;
      if (rectW > 0) {
        zoom = rectW / pipEl.offsetWidth;
      }
    } else {
      try {
        const z = parseFloat(getComputedStyle(document.documentElement).zoom);
        if (!isNaN(z) && z > 0) zoom = z;
      } catch (e) {}
    }
    return {
      zoom: zoom || 1,
      vw: window.innerWidth / (zoom || 1),
      vh: window.innerHeight / (zoom || 1)
    };
  },

  applyPipSize: function() {
    const pipEl = document.getElementById('floating-diagram-pip');
    if (!pipEl || this._pipIsCollapsed) return;

    const metrics = this.getPipViewportMetrics(pipEl);
    const chrome = this.getPipChromeAndAspect();
    const isMobile = window.innerWidth <= 768;
    const defaultW = isMobile ? 196 : 285;
    const minW = isMobile ? 125 : 140;
    const maxWByScreen = Math.max(minW, metrics.vw - 16);
    const maxHByScreen = Math.max(chrome.extraH + 60, metrics.vh - 16);
    const maxWByHeight = (maxHByScreen - chrome.extraH) * chrome.aspect + chrome.extraW;

    let targetW = this._pipCustomWidth || defaultW;
    targetW = Math.max(minW, Math.min(Math.min(maxWByScreen, maxWByHeight), targetW));
    const targetH = (targetW - chrome.extraW) / chrome.aspect + chrome.extraH;

    pipEl.style.width = Math.round(targetW) + 'px';
    pipEl.style.height = Math.round(targetH) + 'px';
  },

  setPipCollapsed: function(collapsed) {
    const pipEl = document.getElementById('floating-diagram-pip');
    if (!pipEl) return;

    const metrics = this.getPipViewportMetrics(pipEl);
    const prevLeft = pipEl.offsetLeft;
    const prevTop = pipEl.offsetTop;
    const prevWidth = pipEl.offsetWidth;
    const prevRight = prevLeft + prevWidth;
    const isRightHalf = (prevLeft + prevWidth / 2) > (metrics.vw / 2);

    this._pipIsCollapsed = !!collapsed;

    if (this._pipIsCollapsed) {
      this._pipExpandedAnchor = {
        isRightHalf: isRightHalf,
        leftEdge: prevLeft,
        rightEdge: prevRight,
        top: prevTop
      };
      pipEl.classList.add('is-collapsed');
      pipEl.style.right = 'auto';
      pipEl.style.bottom = 'auto';
      const newW = pipEl.offsetWidth;
      const targetLeft = isRightHalf ? (prevRight - newW) : prevLeft;
      pipEl.style.left = Math.round(targetLeft) + 'px';
      pipEl.style.top = Math.round(prevTop) + 'px';
      this.clampPipToViewport();
    } else {
      pipEl.classList.remove('is-collapsed');
      this.applyPipSize();
      pipEl.style.right = 'auto';
      pipEl.style.bottom = 'auto';
      const newW = pipEl.offsetWidth;

      if (this._pipExpandedAnchor) {
        const anchor = this._pipExpandedAnchor;
        const targetLeft = anchor.isRightHalf ? (anchor.rightEdge - newW) : anchor.leftEdge;
        pipEl.style.left = Math.round(targetLeft) + 'px';
        pipEl.style.top = Math.round(anchor.top) + 'px';
      } else {
        const targetLeft = isRightHalf ? (prevRight - newW) : prevLeft;
        pipEl.style.left = Math.round(targetLeft) + 'px';
        pipEl.style.top = Math.round(prevTop) + 'px';
      }
      this.clampPipToViewport();
    }
  },

  clampPipToViewport: function() {
    const pipEl = document.getElementById('floating-diagram-pip');
    if (!pipEl || pipEl.classList.contains('hidden')) return;

    const metrics = this.getPipViewportMetrics(pipEl);
    const maxLeft = Math.max(6, metrics.vw - pipEl.offsetWidth - 6);
    const maxTop = Math.max(6, metrics.vh - pipEl.offsetHeight - 6);

    const curLeft = Math.max(6, Math.min(maxLeft, pipEl.offsetLeft));
    const curTop = Math.max(6, Math.min(maxTop, pipEl.offsetTop));

    pipEl.style.right = 'auto';
    pipEl.style.bottom = 'auto';
    pipEl.style.left = Math.round(curLeft) + 'px';
    pipEl.style.top = Math.round(curTop) + 'px';
  },

  savePipCustomPosition: function(pipEl) {
    if (!pipEl) return;
    const metrics = this.getPipViewportMetrics(pipEl);
    const maxLeft = Math.max(1, metrics.vw - pipEl.offsetWidth - 6);
    const maxTop = Math.max(1, metrics.vh - pipEl.offsetHeight - 6);
    const xRatio = Math.max(0, Math.min(1, (pipEl.offsetLeft - 6) / Math.max(1, maxLeft - 6)));
    const yRatio = Math.max(0, Math.min(1, (pipEl.offsetTop - 6) / Math.max(1, maxTop - 6)));
    this._pipCustomPos = { xRatio, yRatio };
    try {
      localStorage.setItem(this.PIP_POS_STORAGE_KEY, JSON.stringify(this._pipCustomPos));
    } catch (e) {}
  },

  applySavedOrDefaultPipPosition: function() {
    const pipEl = document.getElementById('floating-diagram-pip');
    if (!pipEl) return;

    const metrics = this.getPipViewportMetrics(pipEl);
    const maxLeft = Math.max(6, metrics.vw - pipEl.offsetWidth - 6);
    const maxTop = Math.max(6, metrics.vh - pipEl.offsetHeight - 6);

    pipEl.style.right = 'auto';
    pipEl.style.bottom = 'auto';

    if (this._pipCustomPos) {
      const targetLeft = 6 + this._pipCustomPos.xRatio * Math.max(0, maxLeft - 6);
      const targetTop = 6 + this._pipCustomPos.yRatio * Math.max(0, maxTop - 6);
      pipEl.style.left = Math.round(Math.max(6, Math.min(maxLeft, targetLeft))) + 'px';
      pipEl.style.top = Math.round(Math.max(6, Math.min(maxTop, targetTop))) + 'px';
    } else {
      const topHeader = document.querySelector('.top-header');
      let defaultTop = window.innerWidth <= 768 ? 64 : 88;
      if (topHeader && topHeader.offsetHeight > 0 && getComputedStyle(topHeader).display !== 'none') {
        const headerBottomCss = topHeader.getBoundingClientRect().bottom / metrics.zoom;
        defaultTop = Math.max(defaultTop, Math.round(headerBottomCss + 10));
      }
      const rightMargin = window.innerWidth <= 768 ? 10 : 24;
      const defaultLeft = Math.max(6, metrics.vw - pipEl.offsetWidth - rightMargin);
      pipEl.style.left = Math.round(defaultLeft) + 'px';
      pipEl.style.top = Math.round(Math.min(maxTop, defaultTop)) + 'px';
    }
  },

  syncFloatingDiagramCard: function(q) {
    const pipEl = document.getElementById('floating-diagram-pip');
    const pipImg = document.getElementById('pip-diagram-img');
    if (!pipEl || !pipImg) return;

    if (!q || !q.diagramUrl) {
      this._pipCurrentQuestionId = q ? q.id : null;
      this.hideFloatingDiagramPip();
      return;
    }

    const isNewQuestion = (this._pipCurrentQuestionId !== q.id);
    if (isNewQuestion) {
      if (this.pipScratchCanvas && this.pipScratchCtx) {
        this.pipScratchCtx.clearRect(0, 0, this.pipScratchCanvas.width, this.pipScratchCanvas.height);
      }
      this._pipCurrentQuestionId = q.id;
      this._pipIsCollapsed = false;
      this._pipExpandedAnchor = null;
      pipEl.classList.remove('is-collapsed');
    }

    if (pipImg.getAttribute('src') !== q.diagramUrl) {
      pipImg.src = q.diagramUrl;
    }

    if (this._pipIsVisible && !this._pipIsCollapsed) {
      this.applyPipSize();
      this.clampPipToViewport();
      requestAnimationFrame(() => {
        this.resizePipCanvas();
      });
    }

    this.updateFloatingDiagramVisibility();
  },

  hideFloatingDiagramPip: function() {
    const pipEl = document.getElementById('floating-diagram-pip');
    if (!pipEl) return;
    this._pipIsVisible = false;
    pipEl.classList.add('hidden');
    pipEl.classList.remove('is-dragging', 'is-resizing');
  },

  updateFloatingDiagramVisibility: function() {
    const pipEl = document.getElementById('floating-diagram-pip');
    const diagContainer = document.getElementById('fc-diagram-container');
    const reviewView = document.getElementById('view-review');
    if (!pipEl || !diagContainer) return;

    const isReviewActive = reviewView ? reviewView.classList.contains('active') : true;
    const q = (this.activeQuestions && this.activeQuestions.length > 0) ? this.activeQuestions[this.currentIndex] : null;
    if (!isReviewActive || !q || !q.diagramUrl || diagContainer.classList.contains('hidden')) {
      if (this._pipIsVisible || !pipEl.classList.contains('hidden')) {
        this.hideFloatingDiagramPip();
      }
      return;
    }

    const diagRect = diagContainer.getBoundingClientRect();
    if (diagRect.height <= 0) return;

    const topHeader = document.querySelector('.top-header');
    let headerBottom = 0;
    if (topHeader && topHeader.offsetHeight > 0 && getComputedStyle(topHeader).display !== 'none') {
      const pos = getComputedStyle(topHeader).position;
      if (pos === 'sticky' || pos === 'fixed') {
        headerBottom = Math.max(0, topHeader.getBoundingClientRect().bottom);
      }
    }

    const visibleHeightBelowHeader = diagRect.bottom - headerBottom;
    const showThreshold = diagRect.height * 0.52;
    const hideThreshold = diagRect.height * 0.64;

    if (!this._pipIsVisible && visibleHeightBelowHeader < showThreshold) {
      this._pipIsVisible = true;
      pipEl.classList.remove('hidden');
      this.applyPipSize();
      this.applySavedOrDefaultPipPosition();
      this.clampPipToViewport();
    } else if (this._pipIsVisible && visibleHeightBelowHeader > hideThreshold) {
      this.hideFloatingDiagramPip();
    }
  }
};
