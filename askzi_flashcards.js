/**
 * askzi_flashcards.js (v1.0.0)
 * 《小聲查字》學習者獨立閃卡複習模組
 * - 獨立儲存 Key: 'askzi_learner_cards_v1'（與台灣生字本完全隔離，含損壞備份防呆）
 * - 支援翻卡方向切換（漢字正面 / 英文義正面）、翻面顯示拼音＋筆順＋例句
 * - 自評「不熟 (Again)」立即放回本輪隊列末尾重現；「已掌握 (Good)」依間隔重複拉長下次複習時間
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'askzi_learner_cards_v1';
  const INTERVAL_DAYS = [0, 1, 3, 7, 14, 30];

  function loadCardsState() {
    const defaultState = {
      schemaVersion: 1,
      updatedAt: Date.now(),
      cards: {} // { [word]: { word, pinyin, en, example, box, nextReviewAt, savedAt } }
    };
    try {
      const raw = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return defaultState;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== 1) {
        throw new Error('INVALID_FLASHCARD_SCHEMA');
      }
      return {
        schemaVersion: 1,
        updatedAt: parsed.updatedAt || Date.now(),
        cards: parsed.cards && typeof parsed.cards === 'object' ? parsed.cards : {}
      };
    } catch (_) {
      try {
        if (global.localStorage) {
          const corrupt = global.localStorage.getItem(STORAGE_KEY);
          if (corrupt) {
            global.localStorage.setItem(`${STORAGE_KEY}_corrupt_${Date.now()}`, corrupt);
          }
          global.localStorage.setItem(STORAGE_KEY, JSON.stringify(defaultState));
        }
      } catch (_) {}
      return defaultState;
    }
  }

  function saveCardsState(state) {
    state.updatedAt = Date.now();
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      }
    } catch (err) {
      console.warn('[AskziFlashcards] 寫入失敗:', err);
    }
    return state;
  }

  function hasCard(word) {
    const state = loadCardsState();
    return Boolean(state.cards[word]);
  }

  function saveCard(cardData) {
    if (!cardData || !cardData.word) return;
    const state = loadCardsState();
    const existing = state.cards[cardData.word];
    state.cards[cardData.word] = {
      word: cardData.word,
      pinyin: cardData.pinyin || (existing && existing.pinyin) || '',
      en: cardData.en || (existing && existing.en) || '',
      example: cardData.example || (existing && existing.example) || null,
      box: existing ? existing.box : 0,
      nextReviewAt: existing ? existing.nextReviewAt : Date.now(),
      savedAt: existing ? existing.savedAt : Date.now()
    };
    saveCardsState(state);
  }

  function removeCard(word) {
    const state = loadCardsState();
    if (state.cards[word]) {
      delete state.cards[word];
      saveCardsState(state);
    }
  }

  function getAllCards() {
    const state = loadCardsState();
    return Object.values(state.cards).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  }

  function getDueCards() {
    const now = Date.now();
    return getAllCards().filter((c) => (c.nextReviewAt || 0) <= now);
  }

  /**
   * 評分更新記憶盒進度
   * @param {string} word
   * @param {'again' | 'good'} rating
   */
  function rateCard(word, rating) {
    const state = loadCardsState();
    const card = state.cards[word];
    if (!card) return;

    if (rating === 'again') {
      card.box = 0;
      card.nextReviewAt = Date.now(); // 維持到期狀態
    } else {
      const nextBox = Math.min(INTERVAL_DAYS.length - 1, (card.box || 0) + 1);
      card.box = nextBox;
      const days = INTERVAL_DAYS[nextBox] || 1;
      card.nextReviewAt = Date.now() + days * 24 * 60 * 60 * 1000;
    }
    saveCardsState(state);
  }

  /**
   * 渲染翻卡複習互動介面
   */
  function renderReviewUI(containerEl, helpers = {}) {
    if (!containerEl) return;
    const all = getAllCards();
    if (all.length === 0) {
      containerEl.innerHTML = `
        <div style="background:#ffffff;border:1.5px solid #e2e8f0;border-radius:18px;padding:24px;text-align:center;">
          <div style="font-size:32px;">🗂️</div>
          <div style="font-size:16px;font-weight:800;color:#0f172a;margin-top:8px;">No Flashcards Saved Yet</div>
          <div style="font-size:13px;color:#64748b;margin-top:4px;">Search any character or browse HSK 1–3, then tap "+ Save Card" to build your review deck.</div>
        </div>
      `;
      return;
    }

    // 優先複習到期卡片，若全部複習完則允許自由複習全部收藏卡
    const due = getDueCards();
    let queue = due.length > 0 ? due.slice() : all.slice();
    let frontMode = 'hanzi'; // 'hanzi' | 'english'
    let isFlipped = false;

    function renderCurrentCard() {
      if (queue.length === 0) {
        containerEl.innerHTML = `
          <div style="background:#ecfdf5;border:1.5px solid #a7f3d0;border-radius:18px;padding:24px;text-align:center;">
            <div style="font-size:36px;">🎉</div>
            <div style="font-size:18px;font-weight:800;color:#065f46;margin-top:8px;">All Caught Up!</div>
            <div style="font-size:13px;color:#047857;margin-top:4px;">You've reviewed all due cards in your deck.</div>
            <button id="askzi-fc-restart" type="button"
              style="margin-top:14px;padding:10px 18px;border-radius:999px;border:none;background:#059669;color:#ffffff;font-weight:700;cursor:pointer;">
              Practice All (${all.length}) Again
            </button>
          </div>
        `;
        containerEl.querySelector('#askzi-fc-restart').addEventListener('click', () => {
          queue = all.slice();
          isFlipped = false;
          renderCurrentCard();
        });
        return;
      }

      const card = queue[0];
      const firstChar = Array.from(card.word).find((c) => /[\u4e00-\u9fff]/.test(c)) || card.word;

      containerEl.innerHTML = `
        <div style="background:#ffffff;border:1.5px solid #cbd5e1;border-radius:20px;padding:18px;">
          <!-- 頂部控制列：剩餘張數 & 正面題型切換 -->
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <span style="font-size:12px;font-weight:700;color:#64748b;">Remaining: ${queue.length}</span>
            <button id="askzi-fc-toggle-front" type="button"
              style="font-size:12px;padding:4px 10px;border-radius:999px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-weight:700;cursor:pointer;">
              Front: ${frontMode === 'hanzi' ? 'Hanzi → English' : 'English → Hanzi'}
            </button>
          </div>

          <!-- 卡片正面 -->
          <div id="askzi-fc-card-body" style="min-height:170px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;background:#f8fafc;border-radius:16px;text-align:center;cursor:pointer;">
            ${
              frontMode === 'hanzi'
                ? `<div style="font-size:56px;font-weight:900;color:#0f172a;">${card.word}</div>`
                : `<div style="font-size:22px;font-weight:800;color:#0f172a;">${card.en}</div>`
            }
            ${
              !isFlipped
                ? `<div style="font-size:12px;color:#94a3b8;margin-top:14px;">Tap card to flip / 點擊翻面</div>`
                : ''
            }
          </div>

          <!-- 翻面詳細解答區（拼音 + 發音 + 英文義 + 筆順 + 例句） -->
          ${
            isFlipped
              ? `
              <div style="margin-top:14px;padding-top:14px;border-top:1px dashed #cbd5e1;">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <div>
                    <div style="font-size:20px;font-weight:800;color:#059669;">${card.pinyin}</div>
                    <div style="font-size:16px;font-weight:700;color:#1e293b;margin-top:2px;">
                      ${frontMode === 'hanzi' ? card.en : card.word}
                    </div>
                  </div>
                  <button id="askzi-fc-speak" type="button"
                    style="padding:8px 12px;border-radius:10px;border:1px solid #cbd5e1;background:#ffffff;font-weight:700;cursor:pointer;">
                    🔊 Listen
                  </button>
                </div>

                <!-- 筆順動畫預覽區 -->
                <div id="askzi-fc-stroke-box" style="margin-top:12px;min-height:180px;display:flex;align-items:center;justify-content:center;background:#fafafa;border-radius:12px;"></div>

                <!-- 雙語例句 -->
                ${
                  card.example
                    ? `
                    <div style="margin-top:12px;padding:10px;background:#f8fafc;border-left:3px solid #059669;border-radius:0 8px 8px 0;">
                      <div style="font-size:12px;color:#059669;font-weight:700;">${card.example.pinyin}</div>
                      <div style="font-size:15px;color:#0f172a;font-weight:700;">${card.example.zh}</div>
                      <div style="font-size:12px;color:#475569;">${card.example.en}</div>
                    </div>
                  `
                    : ''
                }

                <!-- 自評按鈕：不熟 vs 已掌握 -->
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px;">
                  <button id="askzi-fc-again" type="button"
                    style="padding:12px;border-radius:12px;border:1.5px solid #f43f5e;background:#fff1f2;color:#e11d48;font-weight:800;cursor:pointer;">
                    不熟 / Again
                  </button>
                  <button id="askzi-fc-good" type="button"
                    style="padding:12px;border-radius:12px;border:none;background:#059669;color:#ffffff;font-weight:800;cursor:pointer;">
                    已掌握 / Good
                  </button>
                </div>
              </div>
            `
              : `
              <button id="askzi-fc-flip-btn" type="button"
                style="width:100%;margin-top:12px;padding:12px;border-radius:12px;border:none;background:#0f172a;color:#ffffff;font-weight:700;cursor:pointer;">
                Show Answer / 翻看解答
              </button>
            `
          }
        </div>
      `;

      // 切換正面模式
      containerEl.querySelector('#askzi-fc-toggle-front').addEventListener('click', () => {
        frontMode = frontMode === 'hanzi' ? 'english' : 'hanzi';
        isFlipped = false;
        renderCurrentCard();
      });

      const doFlip = () => {
        if (!isFlipped) {
          isFlipped = true;
          renderCurrentCard();
        }
      };

      containerEl.querySelector('#askzi-fc-card-body').addEventListener('click', doFlip);
      const flipBtn = containerEl.querySelector('#askzi-fc-flip-btn');
      if (flipBtn) flipBtn.addEventListener('click', doFlip);

      if (isFlipped) {
        const speakBtn = containerEl.querySelector('#askzi-fc-speak');
        if (speakBtn && typeof helpers.speakChinese === 'function') {
          speakBtn.addEventListener('click', () => helpers.speakChinese(card.word, 0.9));
        }

        const strokeBox = containerEl.querySelector('#askzi-fc-stroke-box');
        if (strokeBox && typeof helpers.mountStrokeTrainer === 'function') {
          helpers.mountStrokeTrainer(strokeBox, firstChar);
        }

        // 不熟：重設記憶盒並排回隊列末尾，本輪稍後再考一次
        containerEl.querySelector('#askzi-fc-again').addEventListener('click', () => {
          rateCard(card.word, 'again');
          const repeatCard = queue.shift();
          queue.push(repeatCard);
          isFlipped = false;
          renderCurrentCard();
        });

        // 已掌握：升級記憶盒並移出本輪隊列
        containerEl.querySelector('#askzi-fc-good').addEventListener('click', () => {
          rateCard(card.word, 'good');
          queue.shift();
          isFlipped = false;
          renderCurrentCard();
        });
      }
    }

    renderCurrentCard();
  }

  const AskziFlashcards = {
    STORAGE_KEY,
    hasCard,
    saveCard,
    removeCard,
    getAllCards,
    getDueCards,
    rateCard,
    renderReviewUI
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AskziFlashcards;
  } else {
    global.AskziFlashcards = AskziFlashcards;
  }
})(typeof window !== 'undefined' ? window : globalThis);
