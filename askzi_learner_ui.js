/**
 * askzi_learner_ui.js (v1.0.0)
 * 《小聲查字》華語學習者模式視圖 (Learner Home + Learner Result Card)
 * 沿用 v25 既有三合一查詢與 Hanzi Writer 筆順練習元件，不重複實作底層引擎。
 *
 * 整合約定（adapters 由 93 傳入既有函式）：
 * adapters.searchUnified(query)：v25「英文 / 拼音 / 漢字三合一反查」，回傳 [{ char, word, pinyin, en }]
 * adapters.mountStrokeTrainer(containerEl, char)：現有 Hanzi Writer 筆順練習渲染函式
 * adapters.triggerVoiceLookup(callback)：既有語音辨識入口（可選）
 * adapters.tatoebaItems：tatoeba_short_pack.json 的 items 陣列
 * adapters.hskItems：hsk_1_3.json 的 items 陣列
 * index.html 需有容器 <div id="askzi-learner-root" style="display:none;"></div>
 */
(function (global) {
  'use strict';

  let currentAdapters = null;
  let rootContainer = null;

  /**
   * 離線語音朗讀 (Web Speech API zh-TW, 支援常速 1.0 與慢速 0.6)
   */
  function speakChinese(text, rate = 1.0) {
    if (!global.speechSynthesis || !text) return;
    try {
      global.speechSynthesis.cancel();
      const utter = new global.SpeechSynthesisUtterance(text);
      utter.lang = 'zh-TW';
      utter.rate = rate;
      global.speechSynthesis.speak(utter);
    } catch (err) {
      console.warn('[AskziLearnerUI] TTS 播放失敗:', err);
    }
  }

  /**
   * 從 Tatoeba 離線短句包找出包含目標字詞的最多 3 句雙語例句
   */
  function findBilingualExamples(targetText, tatoebaItems) {
    if (!targetText || !Array.isArray(tatoebaItems)) return [];
    const exact = [];
    const charMatch = [];
    const firstChar = Array.from(targetText)[0];

    for (const item of tatoebaItems) {
      if (!item || !item.zh) continue;
      if (item.zh.includes(targetText)) {
        exact.push(item);
        if (exact.length >= 3) break;
      } else if (firstChar && item.zh.includes(firstChar) && charMatch.length < 3) {
        charMatch.push(item);
      }
    }
    return exact.length > 0 ? exact : charMatch;
  }

  /**
   * 渲染學習者首頁 (Learner Home)
   */
  function renderLearnerHome() {
    if (!rootContainer || !currentAdapters) return;
    const dueCount = global.AskziFlashcards
      ? global.AskziFlashcards.getDueCards().length
      : 0;
    const totalCards = global.AskziFlashcards
      ? global.AskziFlashcards.getAllCards().length
      : 0;

    rootContainer.innerHTML = `
      <div style="max-width:560px;margin:0 auto;padding:16px;">
        <!-- 三合一搜尋框 -->
        <div style="background:#ffffff;border:2px solid #059669;border-radius:16px;padding:12px 14px;box-shadow:0 4px 12px rgba(5,150,105,0.08);">
          <label style="display:block;font-size:12px;font-weight:700;color:#059669;margin-bottom:6px;">
            Search by English, Pinyin, or Hanzi
          </label>
          <div style="display:flex;gap:8px;">
            <input id="askzi-learner-search-input" type="text"
              placeholder="e.g. water, shui, 水, thank you..."
              style="flex:1;border:none;outline:none;font-size:17px;color:#0f172a;background:transparent;" />
            <button id="askzi-learner-voice-btn" type="button" title="Voice Search"
              style="background:#ecfdf5;border:1px solid #a7f3d0;color:#059669;border-radius:10px;padding:6px 10px;font-weight:700;cursor:pointer;">
              🎤
            </button>
          </div>
        </div>

        <!-- 搜尋即時結果區 -->
        <div id="askzi-learner-search-results" style="margin-top:12px;"></div>

        <!-- 雙核心入口卡片：HSK 1-3 & 我的複習卡 -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px;">
          <button id="askzi-open-hsk-btn" type="button"
            style="background:#ffffff;border:1.5px solid #e2e8f0;border-radius:16px;padding:16px;text-align:left;cursor:pointer;">
            <div style="font-size:22px;">📚</div>
            <div style="font-size:16px;font-weight:800;color:#0f172a;margin-top:6px;">HSK 1–3 Words</div>
            <div style="font-size:12px;color:#64748b;margin-top:2px;">Core Traditional vocabulary</div>
          </button>

          <button id="askzi-open-flashcards-btn" type="button"
            style="background:#ffffff;border:1.5px solid #e2e8f0;border-radius:16px;padding:16px;text-align:left;cursor:pointer;">
            <div style="font-size:22px;">🗂️</div>
            <div style="font-size:16px;font-weight:800;color:#0f172a;margin-top:6px;">My Flashcards</div>
            <div style="font-size:12px;color:#059669;font-weight:700;margin-top:2px;">
              ${dueCount > 0 ? `${dueCount} due for review` : `${totalCards} saved cards`}
            </div>
          </button>
        </div>

        <!-- 動態內容區（結果字卡 / HSK 列表 / 閃卡複習） -->
        <div id="askzi-learner-stage" style="margin-top:18px;"></div>
      </div>
    `;

    const inputEl = rootContainer.querySelector('#askzi-learner-search-input');
    const resultsEl = rootContainer.querySelector('#askzi-learner-search-results');

    inputEl.addEventListener('input', () => {
      const q = inputEl.value.trim();
      if (!q) {
        resultsEl.innerHTML = '';
        return;
      }
      const matches = (currentAdapters.searchUnified(q) || []).slice(0, 12);
      if (!matches.length) {
        resultsEl.innerHTML = `<div style="padding:12px;color:#64748b;font-size:14px;">No matching Traditional characters found.</div>`;
        return;
      }
      resultsEl.innerHTML = matches
        .map(
          (m, idx) => `
          <button type="button" data-match-idx="${idx}"
            style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:12px 14px;margin-bottom:8px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;text-align:left;cursor:pointer;">
            <div>
              <span style="font-size:24px;font-weight:800;color:#0f172a;margin-right:10px;">${m.word || m.char}</span>
              <span style="font-size:15px;font-weight:700;color:#059669;">${m.pinyin || ''}</span>
            </div>
            <div style="font-size:13px;color:#475569;max-width:52%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              ${m.en || ''}
            </div>
          </button>
        `
        )
        .join('');

      resultsEl.querySelectorAll('[data-match-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = matches[Number(btn.getAttribute('data-match-idx'))];
          resultsEl.innerHTML = '';
          renderLearnerResultCard(item);
        });
      });
    });

    // 語音反查（呼叫既有 v25 語音入口，若無則提醒）
    rootContainer.querySelector('#askzi-learner-voice-btn').addEventListener('click', () => {
      if (typeof currentAdapters.triggerVoiceLookup === 'function') {
        currentAdapters.triggerVoiceLookup((transcript) => {
          inputEl.value = transcript;
          inputEl.dispatchEvent(new Event('input'));
        });
      }
    });

    // HSK 1-3 瀏覽入口
    rootContainer.querySelector('#askzi-open-hsk-btn').addEventListener('click', () => {
      renderHskBrowser(1);
    });

    // 我的閃卡複習入口
    rootContainer.querySelector('#askzi-open-flashcards-btn').addEventListener('click', () => {
      const stageEl = rootContainer.querySelector('#askzi-learner-stage');
      if (global.AskziFlashcards && stageEl) {
        global.AskziFlashcards.renderReviewUI(stageEl, {
          mountStrokeTrainer: currentAdapters.mountStrokeTrainer,
          speakChinese
        });
      }
    });
  }

  /**
   * 渲染學習者查字結果頁 (Learner Result Card)
   * 欄位優先級：拼音聲調置頂 -> TTS 常速/慢速 -> 英文義 -> 共用筆順練習 -> Tatoeba 雙語例句
   */
  function renderLearnerResultCard(entry) {
    const stageEl = rootContainer.querySelector('#askzi-learner-stage');
    if (!stageEl || !entry) return;

    const displayWord = entry.word || entry.char;
    const chars = Array.from(displayWord).filter((c) => /[\u4e00-\u9fff]/.test(c));
    const activeChar = chars[0] || displayWord;
    const isSaved = global.AskziFlashcards ? global.AskziFlashcards.hasCard(displayWord) : false;
    const examples = findBilingualExamples(displayWord, currentAdapters.tatoebaItems);

    stageEl.innerHTML = `
      <div style="background:#ffffff;border:1.5px solid #cbd5e1;border-radius:20px;padding:20px;box-shadow:0 6px 18px rgba(15,23,42,0.06);">
        <!-- 第一層：拼音與聲調置頂 + 大字形 + TTS + 收藏鈕 -->
        <div style="display:flex;justify-content:space-between;align-items:flex-start;">
          <div>
            <div style="font-size:22px;font-weight:800;color:#059669;letter-spacing:0.5px;">${entry.pinyin || ''}</div>
            <div style="font-size:52px;font-weight:900;color:#0f172a;line-height:1.15;margin:4px 0;">${displayWord}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;align-items:flex-end;">
            <button id="askzi-save-card-btn" type="button"
              style="padding:8px 14px;border-radius:999px;border:1.5px solid #059669;background:${isSaved ? '#059669' : '#ffffff'};color:${isSaved ? '#ffffff' : '#059669'};font-weight:700;font-size:13px;cursor:pointer;">
              ${isSaved ? '✓ Saved' : '+ Save Card'}
            </button>
            <div style="display:flex;gap:6px;">
              <button id="askzi-tts-normal" type="button"
                style="padding:6px 10px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;font-size:13px;font-weight:700;cursor:pointer;">
                🔊 Normal
              </button>
              <button id="askzi-tts-slow" type="button"
                style="padding:6px 10px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;font-size:13px;font-weight:700;cursor:pointer;">
                🐢 Slow
              </button>
            </div>
          </div>
        </div>

        <!-- 英文釋義 -->
        <div style="margin-top:12px;padding:12px;background:#f8fafc;border-radius:12px;">
          <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">English Meaning</div>
          <div style="font-size:16px;color:#1e293b;font-weight:600;margin-top:4px;">${entry.en || 'No definition available'}</div>
        </div>

        <!-- 第二層：共用現有 Hanzi Writer 筆順練習區 -->
        <div style="margin-top:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span style="font-size:13px;font-weight:800;color:#334155;">Stroke Order Practice</span>
            ${chars.length > 1
              ? `<div style="display:flex;gap:6px;">${chars
                  .map(
                    (c, i) =>
                      `<button type="button" data-stroke-char="${c}" style="padding:4px 10px;border-radius:8px;border:1px solid #cbd5e1;background:${i === 0 ? '#0f172a' : '#fff'};color:${i === 0 ? '#fff' : '#0f172a'};font-weight:700;cursor:pointer;">${c}</button>`
                  )
                  .join('')}</div>`
              : ''}
          </div>
          <div id="askzi-learner-stroke-mount" style="min-height:220px;display:flex;align-items:center;justify-content:center;background:#fafafa;border-radius:14px;border:1px dashed #cbd5e1;"></div>
        </div>

        <!-- 第三層：Tatoeba 雙語例句（漢字 + 拼音 + 英文） -->
        <div style="margin-top:18px;">
          <div style="font-size:13px;font-weight:800;color:#334155;margin-bottom:8px;">Example Sentences</div>
          ${
            examples.length === 0
              ? '<div style="font-size:13px;color:#94a3b8;">No short example sentences for this word yet.</div>'
              : examples
                  .map(
                    (ex) => `
                  <div style="padding:10px 12px;border-left:3px solid #059669;background:#f8fafc;border-radius:0 10px 10px 0;margin-bottom:8px;">
                    <div style="font-size:12px;color:#059669;font-weight:700;">${ex.pinyin}</div>
                    <div style="font-size:17px;color:#0f172a;font-weight:700;margin:2px 0;">${ex.zh}</div>
                    <div style="font-size:13px;color:#475569;">${ex.en}</div>
                  </div>
                `
                  )
                  .join('')
          }
        </div>
      </div>
    `;

    // 綁定 TTS 發音
    stageEl.querySelector('#askzi-tts-normal').addEventListener('click', () => speakChinese(displayWord, 1.0));
    stageEl.querySelector('#askzi-tts-slow').addEventListener('click', () => speakChinese(displayWord, 0.55));

    // 綁定收藏閃卡
    const saveBtn = stageEl.querySelector('#askzi-save-card-btn');
    saveBtn.addEventListener('click', () => {
      if (!global.AskziFlashcards) return;
      if (global.AskziFlashcards.hasCard(displayWord)) {
        global.AskziFlashcards.removeCard(displayWord);
        saveBtn.textContent = '+ Save Card';
        saveBtn.style.background = '#ffffff';
        saveBtn.style.color = '#059669';
      } else {
        global.AskziFlashcards.saveCard({
          word: displayWord,
          pinyin: entry.pinyin || '',
          en: entry.en || '',
          example: examples[0] || null
        });
        saveBtn.textContent = '✓ Saved';
        saveBtn.style.background = '#059669';
        saveBtn.style.color = '#ffffff';
      }
    });

    // 掛載現有 Hanzi Writer 筆順練習元件
    const strokeMount = stageEl.querySelector('#askzi-learner-stroke-mount');
    if (typeof currentAdapters.mountStrokeTrainer === 'function') {
      currentAdapters.mountStrokeTrainer(strokeMount, activeChar);
    }

    stageEl.querySelectorAll('[data-stroke-char]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = btn.getAttribute('data-stroke-char');
        stageEl.querySelectorAll('[data-stroke-char]').forEach((b) => {
          b.style.background = '#fff';
          b.style.color = '#0f172a';
        });
        btn.style.background = '#0f172a';
        btn.style.color = '#fff';
        currentAdapters.mountStrokeTrainer(strokeMount, ch);
      });
    });
  }

  /**
   * 渲染 HSK 1-3 核心詞表瀏覽器
   */
  function renderHskBrowser(activeLevel = 1) {
    const stageEl = rootContainer.querySelector('#askzi-learner-stage');
    if (!stageEl) return;
    const allHsk = Array.isArray(currentAdapters.hskItems) ? currentAdapters.hskItems : [];
    const filtered = allHsk.filter((item) => item.level === activeLevel);

    stageEl.innerHTML = `
      <div style="background:#ffffff;border:1.5px solid #e2e8f0;border-radius:18px;padding:16px;">
        <div style="display:flex;gap:8px;margin-bottom:14px;">
          ${[1, 2, 3]
            .map(
              (lv) => `
              <button type="button" data-hsk-tab="${lv}"
                style="flex:1;padding:8px;border-radius:10px;border:1.5px solid ${lv === activeLevel ? '#059669' : '#cbd5e1'};background:${lv === activeLevel ? '#059669' : '#ffffff'};color:${lv === activeLevel ? '#ffffff' : '#334155'};font-weight:800;cursor:pointer;">
                HSK ${lv}
              </button>
            `
            )
            .join('')}
        </div>
        <div style="max-height:420px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
          ${filtered
            .map(
              (item, idx) => `
              <button type="button" data-hsk-item="${idx}"
                style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border:1px solid #f1f5f9;border-radius:10px;background:#f8fafc;text-align:left;cursor:pointer;">
                <div>
                  <span style="font-size:20px;font-weight:800;color:#0f172a;margin-right:8px;">${item.word}</span>
                  <span style="font-size:14px;color:#059669;font-weight:700;">${item.pinyin}</span>
                </div>
                <span style="font-size:13px;color:#475569;max-width:48%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${item.en}</span>
              </button>
            `
            )
            .join('')}
        </div>
      </div>
    `;

    stageEl.querySelectorAll('[data-hsk-tab]').forEach((btn) => {
      btn.addEventListener('click', () => renderHskBrowser(Number(btn.getAttribute('data-hsk-tab'))));
    });

    stageEl.querySelectorAll('[data-hsk-item]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chosen = filtered[Number(btn.getAttribute('data-hsk-item'))];
        renderLearnerResultCard(chosen);
      });
    });
  }

  function mount(containerEl, adapters) {
    rootContainer = containerEl;
    currentAdapters = adapters;
    renderLearnerHome();
  }

  const AskziLearnerUI = {
    mount,
    renderLearnerHome,
    renderLearnerResultCard,
    renderHskBrowser,
    speakChinese
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AskziLearnerUI;
  } else {
    global.AskziLearnerUI = AskziLearnerUI;
  }
})(typeof window !== 'undefined' ? window : globalThis);
