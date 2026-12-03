/**
 * BookmarksManager：管理「快速視景（Quick Presets）」與「場景書籤（Scene Bookmarks）」
 * - 支援儲存當前完整場景狀態（鏡頭座標/目標/FOV、時間、尺度、比例模式、3D 視差、內部剖面、觀測緯度、圖層開關）至 localStorage
 * - 支援一鍵還原書籤、刪除書籤、匯出 JSON 檔案與匯入 JSON 檔案
 */
const STORAGE_KEY = 'cosmos_walk_bookmarks_v1';

export class BookmarksManager {
  constructor(containerEl, callbacks) {
    this.containerEl = containerEl;
    this.cb = callbacks; // { presets, captureSceneState, applySceneState, onToast }
    this.bookmarks = this.#loadFromStorage();
    this.render();
  }

  #loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  #saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bookmarks));
    } catch {
      this.cb.onToast?.('瀏覽器儲存空間不足或受限，無法寫入 localStorage');
    }
  }

  addBookmark(title) {
    const cleanTitle = (title || '').trim() || `觀測書籤 #${this.bookmarks.length + 1}`;
    const state = this.cb.captureSceneState?.();
    if (!state) return null;

    const entry = {
      id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      createdAt: new Date().toISOString(),
      state,
    };
    this.bookmarks.unshift(entry);
    this.#saveToStorage();
    this.render();
    this.cb.onToast?.(`🔖 已儲存場景書籤：「${cleanTitle}」`);
    return entry;
  }

  applyBookmark(id) {
    const found = this.bookmarks.find((b) => b.id === id);
    if (!found) return;
    this.cb.applySceneState?.(found.state);
    this.cb.onToast?.(`✨ 已還原場景書籤：「${found.title}」`);
  }

  deleteBookmark(id) {
    const idx = this.bookmarks.findIndex((b) => b.id === id);
    if (idx === -1) return;
    const removed = this.bookmarks.splice(idx, 1)[0];
    this.#saveToStorage();
    this.render();
    this.cb.onToast?.(`已刪除書籤：「${removed.title}」`);
  }

  exportJSON() {
    const payload = {
      app: 'cosmos-simulator',
      version: 1,
      exportedAt: new Date().toISOString(),
      bookmarks: this.bookmarks,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cosmos-bookmarks-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.cb.onToast?.(`📤 已匯出 ${this.bookmarks.length} 筆書籤 JSON`);
  }

  importJSONText(jsonText) {
    try {
      const parsed = JSON.parse(jsonText);
      const list = Array.isArray(parsed) ? parsed : parsed?.bookmarks;
      if (!Array.isArray(list)) {
        throw new Error('Invalid format');
      }
      let added = 0;
      for (const item of list) {
        if (item && item.state && typeof item.state === 'object') {
          this.bookmarks.push({
            id: item.id || `bm_${Date.now()}_${added}`,
            title: String(item.title || `匯入書籤 ${added + 1}`),
            createdAt: item.createdAt || new Date().toISOString(),
            state: item.state,
          });
          added++;
        }
      }
      this.#saveToStorage();
      this.render();
      this.cb.onToast?.(`📥 成功匯入 ${added} 筆場景書籤！`);
      return added;
    } catch {
      this.cb.onToast?.('⚠️ 書籤 JSON 格式錯誤，請確認檔案內容');
      return 0;
    }
  }

  render() {
    if (!this.containerEl) return;

    const presets = this.cb.presets || [];
    const presetsHtml = presets
      .map(
        (p) =>
          `<button type="button" class="hud-btn preset-item-btn" data-pid="${p.id}">${p.label}</button>`
      )
      .join('');

    const bmListHtml =
      this.bookmarks.length === 0
        ? `<div class="empty-bm-hint">尚無自訂書籤。調整好喜愛的宇宙視角或日期後，輸入名稱即可一鍵儲存！</div>`
        : this.bookmarks
            .map(
              (b) => `
              <div class="bm-item">
                <button type="button" class="bm-apply-btn" data-bm-apply="${b.id}" title="點擊還原此場景">
                  <span class="bm-title">🔖 ${this.#escapeHtml(b.title)}</span>
                  <span class="bm-meta">${b.state.mode === 'ground' ? '地面觀星' : `太空 · L${Math.floor(b.state.logScale || 3) + 1}`}</span>
                </button>
                <button type="button" class="bm-del-btn" data-bm-del="${b.id}" aria-label="刪除書籤">✕</button>
              </div>
            `
            )
            .join('');

    this.containerEl.innerHTML = `
      <div class="bm-section">
        <div class="setting-subtitle">⚡ 教學快速視景（一鍵飛往經典場景）</div>
        <div class="presets-grid">${presetsHtml}</div>
      </div>

      <div class="bm-section">
        <div class="setting-subtitle">🔖 儲存 / 還原自訂場景書籤（自動保存至 localStorage）</div>
        <div class="bm-save-row">
          <input
            type="text"
            id="inp-bookmark-title"
            class="bm-input"
            placeholder="輸入書籤名稱（如：夏至正午太陽、獵戶視差）"
            maxlength="36"
          />
          <button type="button" class="hud-btn small active" id="btn-save-bookmark">儲存當前</button>
        </div>

        <div id="bookmarks-list" class="bm-list">${bmListHtml}</div>

        <div class="bm-io-row">
          <button type="button" class="hud-btn small" id="btn-export-bm">📤 匯出 JSON</button>
          <button type="button" class="hud-btn small" id="btn-import-bm">📥 匯入 JSON</button>
          <input type="file" id="inp-import-bm-file" accept=".json,application/json" class="hidden" />
        </div>
      </div>
    `;

    this.containerEl.querySelectorAll('.preset-item-btn').forEach((btn) => {
      const found = presets.find((p) => p.id === btn.dataset.pid);
      if (found) btn.addEventListener('click', found.action);
    });

    const titleInp = this.containerEl.querySelector('#inp-bookmark-title');
    this.containerEl.querySelector('#btn-save-bookmark')?.addEventListener('click', () => {
      this.addBookmark(titleInp?.value || '');
      if (titleInp) titleInp.value = '';
    });
    titleInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.addBookmark(titleInp.value);
        titleInp.value = '';
      }
    });

    this.containerEl.querySelectorAll('[data-bm-apply]').forEach((btn) => {
      btn.addEventListener('click', () => this.applyBookmark(btn.dataset.bmApply));
    });

    this.containerEl.querySelectorAll('[data-bm-del]').forEach((btn) => {
      btn.addEventListener('click', () => this.deleteBookmark(btn.dataset.bmDel));
    });

    this.containerEl.querySelector('#btn-export-bm')?.addEventListener('click', () => {
      this.exportJSON();
    });

    const fileInp = this.containerEl.querySelector('#inp-import-bm-file');
    this.containerEl.querySelector('#btn-import-bm')?.addEventListener('click', () => {
      fileInp?.click();
    });
    fileInp?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        this.importJSONText(String(reader.result || ''));
        fileInp.value = '';
      };
      reader.readAsText(file);
    });
  }

  #escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
