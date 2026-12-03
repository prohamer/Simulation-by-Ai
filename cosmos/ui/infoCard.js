import { PLANETS_DATA } from '../data/planets.js';
import { BRIGHT_STARS } from '../data/constellations.js';
import { CORRIDOR_SCALE_REF } from '../data/scales.js';

/**
 * InfoCardManager：管理行星三頁籤卡片、星座神話口訣與亮星跳轉卡、深空天體卡與走廊比例對照總表，
 * 並整合 TTS 語音朗讀按鈕（讀取當前卡片文字內容，支援點開自動朗讀與手動播放/停止）。
 */
export class InfoCardManager {
  constructor(cardEl, callbacks, ttsController = null) {
    this.cardEl = cardEl;
    this.cb = callbacks;
    this.tts = ttsController;
    this.userWeightKg = 50;
    this.currentNarrationText = '';
  }

  hide() {
    this.tts?.stop();
    this.cardEl?.classList.add('hidden');
  }

  syncSpeakButtonState() {
    const btn = this.cardEl?.querySelector('#btn-card-speak');
    if (!btn || !this.tts) return;
    btn.textContent = this.tts.isSpeaking ? '⏹ 停止朗讀' : '🔊 語音朗讀';
    btn.classList.toggle('active', this.tts.isSpeaking);
  }

  #bindSpeakAndClose() {
    this.cardEl.querySelector('#btn-card-close')?.addEventListener('click', () => this.hide());
    this.cardEl.querySelector('#btn-card-speak')?.addEventListener('click', () => {
      if (this.currentNarrationText) {
        this.tts?.toggleSpeak(this.currentNarrationText);
      }
    });
    this.syncSpeakButtonState();
    if (this.tts?.autoReadCard && this.currentNarrationText) {
      this.tts.speak(this.currentNarrationText);
    }
  }

  showPlanet(body, tabKey = 'phys') {
    if (!this.cardEl || !body) return;
    this.cardEl.classList.remove('hidden');

    const isCutaway = this.cb.isCutawayActive?.(body.id) ?? false;
    const isCorridor = this.cb.isCorridorScale?.() ?? false;
    const weightOnBody = (this.userWeightKg * (body.gravityG || 1)).toFixed(1);
    const layers = body.layers || body.interiorLayers || [];

    let bodyContent = '';
    if (tabKey === 'phys') {
      const layerLegend = layers
        .map(
          (l) => `
          <div class="layer-chip">
            <span class="layer-dot" style="background:${l.color}"></span>
            <div>
              <strong>${l.name}</strong>（半徑比 ${Math.round(l.ratio * 100)}%）
              <div class="layer-desc">${l.desc}</div>
            </div>
          </div>
        `
        )
        .join('');

      bodyContent = `
        <div class="phys-grid">
          <div><span>赤道半徑</span><strong>${body.radiusKm.toLocaleString()} km</strong></div>
          <div><span>表面重力</span><strong>${body.gravityG} G</strong></div>
          <div><span>自轉週期</span><strong>${body.dayLengthText}</strong></div>
          <div><span>公轉週期</span><strong>${body.yearLengthText}</strong></div>
          <div class="span-2"><span>表面 / 雲頂溫度</span><strong>${body.tempC}</strong></div>
        </div>

        <div class="weight-calc-box">
          <label>⚖️ 重力體重換算：地球體重
            <input type="number" id="inp-earth-weight" value="${this.userWeightKg}" min="1" max="500" /> kg
          </label>
          <div class="weight-result">在<strong>${body.name}</strong>上約重：<span id="out-planet-weight">${weightOnBody}</span> kg</div>
        </div>

        <div class="cutaway-section">
          <button type="button" class="hud-btn small ${isCutaway ? 'active' : ''}" id="btn-cutaway-toggle">
            ${isCutaway ? '✓ 已開啟 3D 內部圈層剖面（點擊關閉）' : '🔪 開啟 3D 內部圈層剖面'}
          </button>
          <div class="layers-list">${layerLegend}</div>
        </div>
      `;

      const layersSpeech = layers.map((l) => `${l.name}，${l.desc}`).join('；');
      this.currentNarrationText = `${body.name}，屬於${body.category}。赤道半徑約 ${body.radiusKm} 公里，表面重力為地球的 ${body.gravityG} 倍，在地球上 ${this.userWeightKg} 公斤的人，在${body.name}上約重 ${weightOnBody} 公斤。溫度為 ${body.tempC}。內部結構由內而外包含：${layersSpeech}。`;
    } else if (tabKey === 'scale') {
      const c = body.corridorScale || { distM: 0, sizeMm: 0, analogy: '' };
      bodyContent = `
        <div class="card-highlight">
          若將<strong>太陽到地球 1 AU 縮小為教室走廊 1 公尺</strong>：
        </div>
        <div class="phys-grid">
          <div><span>走廊距離太陽</span><strong>${c.distM} 公尺</strong></div>
          <div><span>模型球體直徑</span><strong>${c.sizeMm} 公釐 (mm)</strong></div>
        </div>
        <p class="card-text"><strong>生活物品類比：</strong>${c.analogy}</p>
        <div class="card-actions">
          <button type="button" class="hud-btn small ${isCorridor ? 'active' : ''}" id="btn-card-corridor">
            ${isCorridor ? '📏 檢視全太陽系走廊總表' : '📏 切換至 1 AU = 1 m 走廊尺標'}
          </button>
        </div>
      `;
      this.currentNarrationText = `${body.name}的一天文單位等於一公尺走廊比例比喻：若把太陽到地球縮小為一公尺，${body.name}距離太陽 ${c.distM} 公尺，球體直徑約 ${c.sizeMm} 公釐，相當於${c.analogy}。`;
    } else {
      bodyContent = `
        <ul class="card-list">
          ${(body.highlights || []).map((h) => `<li>${h}</li>`).join('')}
        </ul>
        <div class="setting-subtitle" style="margin-top:8px;">🚀 代表性太空探測任務</div>
        <div class="mission-tags">
          ${(body.missions || []).map((m) => `<span class="mission-pill">${m}</span>`).join('')}
        </div>
      `;
      this.currentNarrationText = `${body.name}的天文亮點：${(body.highlights || []).join(' ')} 代表性探測任務包含：${(body.missions || []).join('、')}。`;
    }

    this.cardEl.innerHTML = `
      <div class="card-header">
        <div>
          <span class="card-tag">${body.category}</span>
          <h3>${body.name} <small>${body.nameEn}</small></h3>
        </div>
        <div class="card-head-btns">
          <button type="button" class="hud-btn small" id="btn-card-speak">🔊 語音朗讀</button>
          <button type="button" class="icon-btn" id="btn-card-close" aria-label="關閉卡片">✕</button>
        </div>
      </div>

      <div class="card-tabs">
        <button type="button" class="tab-btn ${tabKey === 'phys' ? 'active' : ''}" data-ptab="phys">物理與剖面</button>
        <button type="button" class="tab-btn ${tabKey === 'scale' ? 'active' : ''}" data-ptab="scale">1 AU=1m 比喻</button>
        <button type="button" class="tab-btn ${tabKey === 'mission' ? 'active' : ''}" data-ptab="mission">亮點與任務</button>
      </div>

      <div class="card-tab-body">${bodyContent}</div>
    `;

    this.#bindSpeakAndClose();

    this.cardEl.querySelectorAll('[data-ptab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.tts?.stop();
        this.showPlanet(body, btn.dataset.ptab);
      });
    });

    this.cardEl.querySelector('#inp-earth-weight')?.addEventListener('input', (e) => {
      const val = Math.max(0, parseFloat(e.target.value) || 0);
      this.userWeightKg = val;
      const out = this.cardEl.querySelector('#out-planet-weight');
      if (out) out.textContent = (val * (body.gravityG || 1)).toFixed(1);
    });

    this.cardEl.querySelector('#btn-cutaway-toggle')?.addEventListener('click', () => {
      const next = !(this.cb.isCutawayActive?.(body.id) ?? false);
      this.cb.onToggleCutaway?.(body.id, next);
    });

    this.cardEl.querySelector('#btn-card-corridor')?.addEventListener('click', () => {
      if (this.cb.isCorridorScale?.()) {
        this.showCorridorOverview();
      } else {
        this.cb.onToggleCorridor?.(true);
      }
    });
  }

  showConstellation(con, activeStar = null) {
    if (!this.cardEl || !con) return;
    this.cardEl.classList.remove('hidden');

    const isP = this.cb.isParallaxEnabled?.() ?? false;
    const conStars = BRIGHT_STARS.filter((s) => s.con === con.id).sort((a, b) => a.mag - b.mag);

    const activeStarHtml = activeStar
      ? `<div class="card-highlight">✦ 目前聚焦亮星：<strong>${activeStar.name}</strong>（視星等 ${activeStar.mag} · 距離地球 <strong>${activeStar.distLY} 光年</strong>）</div>`
      : '';

    const starJumpChips = conStars
      .slice(0, 8)
      .map(
        (s) => `
        <button
          type="button"
          class="star-jump-chip ${activeStar?.id === s.id ? 'active' : ''}"
          data-star-id="${s.id}"
          title="點擊將鏡頭對準 ${s.name}"
        >
          ✦ ${s.name.split(' ')[0]} <small>${s.distLY}光年</small>
        </button>
      `
      )
      .join('');

    const starPrefix = activeStar
      ? `目前聚焦亮星為${activeStar.name}，視星等 ${activeStar.mag} 等，真實距離地球約 ${activeStar.distLY} 光年。`
      : '';
    this.currentNarrationText = `${con.name}，代表季節為${con.season}。${starPrefix}神話故事：${con.myth} 觀星口訣：${con.mnemonic}`;

    this.cardEl.innerHTML = `
      <div class="card-header">
        <div>
          <span class="card-tag">${con.season}</span>
          <h3>${con.name} <small>${con.nameEn}</small></h3>
        </div>
        <div class="card-head-btns">
          <button type="button" class="hud-btn small" id="btn-card-speak">🔊 語音朗讀</button>
          <button type="button" class="icon-btn" id="btn-card-close" aria-label="關閉卡片">✕</button>
        </div>
      </div>
      ${activeStarHtml}
      <p class="card-text"><strong>神話故事：</strong>${con.myth}</p>
      <p class="card-text"><strong>觀星口訣：</strong>${con.mnemonic}</p>

      <div class="setting-subtitle" style="margin-top:8px;">🔭 點擊代表亮星一鍵對準跳轉：</div>
      <div class="star-chips-wrap">${starJumpChips}</div>

      <div class="card-actions">
        <button type="button" class="hud-btn small ${isP ? 'active' : ''}" id="btn-card-parallax">
          ${isP ? '↩ 返回天球投影' : '✨ 展開此星座 3D 真實光年視差'}
        </button>
      </div>
    `;

    this.#bindSpeakAndClose();

    this.cardEl.querySelectorAll('[data-star-id]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const star = BRIGHT_STARS.find((s) => s.id === chip.dataset.starId);
        if (star) {
          this.tts?.stop();
          this.cb.onJumpStar?.(con, star);
          this.showConstellation(con, star);
        }
      });
    });

    this.cardEl.querySelector('#btn-card-parallax')?.addEventListener('click', () => {
      this.cb.onToggleParallax?.(con.id, !(this.cb.isParallaxEnabled?.() ?? false));
    });
  }

  showDeepSky(dso) {
    if (!this.cardEl || !dso) return;
    this.cardEl.classList.remove('hidden');

    this.currentNarrationText = `${dso.id}，${dso.name}，屬於${dso.typeLabel}。距離地球約 ${dso.distLY.toLocaleString()} 光年，視星等 ${dso.mag} 等。${dso.desc}`;

    this.cardEl.innerHTML = `
      <div class="card-header">
        <div>
          <span class="card-tag">${dso.id} · ${dso.typeLabel}</span>
          <h3>${dso.name} <small>${dso.nameEn}</small></h3>
        </div>
        <div class="card-head-btns">
          <button type="button" class="hud-btn small" id="btn-card-speak">🔊 語音朗讀</button>
          <button type="button" class="icon-btn" id="btn-card-close" aria-label="關閉卡片">✕</button>
        </div>
      </div>
      <div class="card-highlight">
        距離：約 <strong>${dso.distLY.toLocaleString()} 光年</strong> ｜ 視星等：${dso.mag} ｜ 視直徑：${dso.sizeArcmin}'
      </div>
      <p class="card-text">${dso.desc}</p>
      <div class="card-actions">
        <button type="button" class="hud-btn small" id="btn-dso-aim">🔭 將鏡頭對準此深空天體</button>
      </div>
    `;

    this.#bindSpeakAndClose();
    this.cardEl.querySelector('#btn-dso-aim')?.addEventListener('click', () => {
      this.cb.onJumpDeepSky?.(dso);
    });
  }

  showCorridorOverview() {
    if (!this.cardEl) return;
    this.cardEl.classList.remove('hidden');

    const rowsHtml = PLANETS_DATA.map((b) => {
      const c = b.corridorScale;
      return `
        <div class="corridor-item" data-jump-planet="${b.id}">
          <div class="corridor-item-head">
            <strong>${b.name}</strong>
            <span class="corridor-dist">${c.distM} m</span>
          </div>
          <div class="corridor-analogy">${c.analogy}</div>
        </div>
      `;
    }).join('');

    this.currentNarrationText = `太陽系有多空曠？${CORRIDOR_SCALE_REF.corridorNote} 若將太陽縮小成起點一顆直徑 9.3 公釐的小玻璃珠，地球在 1 公尺處只是一粒 0.085 公釐的微細沙塵，木星在 5.2 公尺處像一顆 1 公釐的胡椒粒，而海王星則遠在走廊盡頭 30.1 公尺處。`;

    this.cardEl.innerHTML = `
      <div class="card-header">
        <div>
          <span class="card-tag">1 AU = 1 公尺 · 走廊真實比例實驗室</span>
          <h3>太陽系有多空曠？</h3>
        </div>
        <div class="card-head-btns">
          <button type="button" class="hud-btn small" id="btn-card-speak">🔊 語音朗讀</button>
          <button type="button" class="icon-btn" id="btn-card-close" aria-label="關閉卡片">✕</button>
        </div>
      </div>
      <div class="card-highlight">${CORRIDOR_SCALE_REF.corridorNote}</div>
      <div class="corridor-list">${rowsHtml}</div>
      <div class="card-actions">
        <button type="button" class="hud-btn small active" id="btn-exit-corridor">↩ 切回教學視覺比例</button>
      </div>
    `;

    this.#bindSpeakAndClose();
    this.cardEl.querySelector('#btn-exit-corridor')?.addEventListener('click', () => {
      this.cb.onToggleCorridor?.(false);
      this.hide();
    });
    this.cardEl.querySelectorAll('[data-jump-planet]').forEach((row) => {
      row.addEventListener('click', () => {
        this.cb.onJumpCorridorPlanet?.(row.dataset.jumpPlanet);
      });
    });
  }
}
