/**
 * askzi_mode_manager.js (v1.0.0)
 * 三層分流與雙模式隔離狀態管理器：
 * 1. 偵測 navigator.languages：僅 zh-TW / zh-HK / zh-MO / zh-Hant 預設高亮「幫小孩查功課」，
 *    其餘所有語系一律預設高亮「I'm learning Chinese」。
 * 2. 首次啟動顯示單題雙按鈕選擇視窗（預先高亮推薦選項），確認後寫入 'askzi_mode_v1' 永不重問。
 * 3. 頂部常駐雙語切換器標籤固定為「國語功課 ⇄ Learn Chinese」（永不翻譯防迷路）。
 * 4. 派發 'askzi:modechange' 事件通知主畫面切換視圖與隔離儲存區。
 */
(function (global) {
  'use strict';

  const MODE_STORAGE_KEY = 'askzi_mode_v1';
  const MODE_KID = 'kid';         // 台灣國語功課模式
  const MODE_LEARNER = 'learner'; // 華語學習者模式

  const listeners = new Set();

  /**
   * 偵測瀏覽器語系，決定首次高亮哪一顆按鈕
   */
  function detectRecommendedMode() {
    const langs = Array.isArray(global.navigator && global.navigator.languages) &&
      global.navigator.languages.length > 0
      ? global.navigator.languages
      : [global.navigator && global.navigator.language].filter(Boolean);

    const primary = String(langs[0] || '').toLowerCase();
    // 嚴格匹配台灣/港澳/繁體中文語系才預設國語模式
    if (
      primary === 'zh-tw' ||
      primary === 'zh-hk' ||
      primary === 'zh-mo' ||
      primary.startsWith('zh-hant')
    ) {
      return MODE_KID;
    }
    return MODE_LEARNER;
  }

  /**
   * 讀取已鎖定之模式狀態
   */
  function loadModeState() {
    try {
      const raw = global.localStorage ? global.localStorage.getItem(MODE_STORAGE_KEY) : null;
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        parsed.schemaVersion === 1 &&
        (parsed.mode === MODE_KID || parsed.mode === MODE_LEARNER)
      ) {
        return parsed;
      }
    } catch (_) {}
    return null;
  }

  function saveModeState(mode) {
    const payload = {
      schemaVersion: 1,
      mode: mode === MODE_LEARNER ? MODE_LEARNER : MODE_KID,
      confirmedAt: Date.now()
    };
    try {
      if (global.localStorage) {
        global.localStorage.setItem(MODE_STORAGE_KEY, JSON.stringify(payload));
      }
    } catch (err) {
      console.warn('[AskziModeManager] 無法寫入 localStorage:', err);
    }
    return payload;
  }

  function getCurrentMode() {
    const saved = loadModeState();
    return saved ? saved.mode : detectRecommendedMode();
  }

  function setMode(nextMode) {
    const normalized = nextMode === MODE_LEARNER ? MODE_LEARNER : MODE_KID;
    saveModeState(normalized);
    updateSwitcherUI(normalized);
    listeners.forEach((fn) => {
      try {
        fn(normalized);
      } catch (e) {
        console.error(e);
      }
    });
    if (typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function') {
      global.dispatchEvent(new global.CustomEvent('askzi:modechange', { detail: { mode: normalized } }));
    }
    return normalized;
  }

  function onModeChange(callback) {
    if (typeof callback === 'function') listeners.add(callback);
    return () => listeners.delete(callback);
  }

  /**
   * 渲染頂部常駐雙語切換器（固定標籤：國語功課 ⇄ Learn Chinese）
   */
  function renderTopSwitcher(mountEl) {
    if (!mountEl) return;
    const current = getCurrentMode();
    mountEl.innerHTML = `
      <div class="askzi-mode-bar" style="display:flex;align-items:center;justify-content:center;gap:8px;padding:8px 12px;background:#f8fafc;border-bottom:1px solid #e2e8f0;">
        <button type="button" data-mode-btn="kid"
          style="padding:6px 14px;border-radius:999px;border:1.5px solid ${current === MODE_KID ? '#2563eb' : '#cbd5e1'};background:${current === MODE_KID ? '#2563eb' : '#ffffff'};color:${current === MODE_KID ? '#ffffff' : '#334155'};font-weight:700;font-size:14px;cursor:pointer;">
          國語功課
        </button>
        <span style="color:#64748b;font-weight:700;user-select:none;">⇄</span>
        <button type="button" data-mode-btn="learner"
          style="padding:6px 14px;border-radius:999px;border:1.5px solid ${current === MODE_LEARNER ? '#059669' : '#cbd5e1'};background:${current === MODE_LEARNER ? '#059669' : '#ffffff'};color:${current === MODE_LEARNER ? '#ffffff' : '#334155'};font-weight:700;font-size:14px;cursor:pointer;">
          Learn Chinese
        </button>
      </div>
    `;

    mountEl.querySelectorAll('[data-mode-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-mode-btn');
        if (target !== getCurrentMode()) {
          setMode(target);
        }
      });
    });
  }

  function updateSwitcherUI(mode) {
    const mountEl = global.document && global.document.getElementById('askzi-mode-switcher-mount');
    if (mountEl) renderTopSwitcher(mountEl);
  }

  /**
   * 首次啟動單題確認視窗（若已確認過則直接跳過，永不重問）
   */
  function ensureOnboardingChoice(onReady) {
    const saved = loadModeState();
    const mountEl = global.document && global.document.getElementById('askzi-mode-switcher-mount');
    if (saved) {
      if (mountEl) renderTopSwitcher(mountEl);
      if (typeof onReady === 'function') onReady(saved.mode);
      return;
    }

    const recommended = detectRecommendedMode();
    const overlay = global.document.createElement('div');
    overlay.id = 'askzi-first-run-modal';
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,0.72);display:flex;align-items:center;justify-content:center;padding:20px;';

    const kidFirst = recommended === MODE_KID;
    const kidBtnHtml = `
      <button type="button" data-pick-mode="kid"
        style="width:100%;padding:18px 16px;border-radius:16px;border:${kidFirst ? '3px solid #2563eb' : '1.5px solid #cbd5e1'};background:${kidFirst ? '#eff6ff' : '#ffffff'};text-align:left;cursor:pointer;position:relative;">
        ${kidFirst ? '<span style="position:absolute;top:10px;right:12px;background:#2563eb;color:#fff;font-size:11px;padding:2px 8px;border-radius:999px;">推薦</span>' : ''}
        <div style="font-size:20px;font-weight:800;color:#1e293b;">幫小孩查功課</div>
        <div style="font-size:13px;color:#475569;margin-top:4px;">台灣國語注音、教育部筆順、生字本練習</div>
      </button>
    `;

    const learnerBtnHtml = `
      <button type="button" data-pick-mode="learner"
        style="width:100%;padding:18px 16px;border-radius:16px;border:${!kidFirst ? '3px solid #059669' : '1.5px solid #cbd5e1'};background:${!kidFirst ? '#ecfdf5' : '#ffffff'};text-align:left;cursor:pointer;position:relative;">
        ${!kidFirst ? '<span style="position:absolute;top:10px;right:12px;background:#059669;color:#fff;font-size:11px;padding:2px 8px;border-radius:999px;">Recommended</span>' : ''}
        <div style="font-size:20px;font-weight:800;color:#1e293b;">I'm learning Chinese</div>
        <div style="font-size:13px;color:#475569;margin-top:4px;">Pinyin, English meanings, stroke order &amp; flashcards</div>
      </button>
    `;

    overlay.innerHTML = `
      <div style="background:#ffffff;border-radius:24px;max-width:420px;width:100%;padding:24px;box-shadow:0 20px 40px rgba(0,0,0,0.25);">
        <div style="font-size:18px;font-weight:800;color:#0f172a;text-align:center;">請問今天怎麼使用？</div>
        <div style="font-size:13px;color:#64748b;text-align:center;margin-top:4px;margin-bottom:18px;">How would you like to use AskZi?</div>
        <div style="display:flex;flex-direction:column;gap:12px;">
          ${kidFirst ? kidBtnHtml + learnerBtnHtml : learnerBtnHtml + kidBtnHtml}
        </div>
        <div style="font-size:12px;color:#94a3b8;text-align:center;margin-top:14px;">之後隨時可在畫面上方切換 / Switch anytime at the top</div>
      </div>
    `;

    global.document.body.appendChild(overlay);
    overlay.querySelectorAll('[data-pick-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = btn.getAttribute('data-pick-mode');
        overlay.remove();
        const finalMode = setMode(chosen);
        if (typeof onReady === 'function') onReady(finalMode);
      });
    });
  }

  const AskziModeManager = {
    MODE_KID,
    MODE_LEARNER,
    detectRecommendedMode,
    getCurrentMode,
    setMode,
    onModeChange,
    renderTopSwitcher,
    ensureOnboardingChoice
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AskziModeManager;
  } else {
    global.AskziModeManager = AskziModeManager;
  }
})(typeof window !== 'undefined' ? window : globalThis);
