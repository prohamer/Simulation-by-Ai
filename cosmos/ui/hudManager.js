import * as THREE from 'three';
import { PLANETS_DATA } from '../data/planets.js';
import { CONSTELLATIONS_DATA } from '../data/constellations.js';
import { EDGE_VOICES, TONE_PRESETS } from './ttsController.js';

/**
 * HUDManager：負責頂部／底部 HUD 狀態同步、預設收合設定抽屜（含 Edge TTS / Web Speech 語音聲調設定）、
 * Toast 通知、2D 星空文字標籤投影與「一鍵匯出乾淨 PNG 快照」
 */
export class HUDManager {
  constructor({ labelOverlayEl, toastEl }) {
    this.labelOverlay = labelOverlayEl;
    this.toastEl = toastEl;
    this.labelDomPool = new Map();
    this._toastTimer = null;
    this._projVec = new THREE.Vector3();
  }

  showToast(message, durationMs = 3000) {
    if (!this.toastEl) return;
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    this.toastEl.classList.add('visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('visible');
      setTimeout(() => {
        if (!this.toastEl.classList.contains('visible')) {
          this.toastEl.classList.add('hidden');
        }
      }, 280);
    }, durationMs);
  }

  /**
   * 初始化右側設定抽屜內容（預設維持 collapsed 收合狀態，內含語音引擎與語音聲調切換）
   */
  initSettingsDrawer(settingsContentEl, handlers, ttsController) {
    if (!settingsContentEl) return;

    const voiceOptionsHtml = EDGE_VOICES.map(
      (v) =>
        `<option value="${v.id}" ${ttsController?.voiceId === v.id ? 'selected' : ''}>${v.label}</option>`
    ).join('');

    const toneOptionsHtml = [
      ...TONE_PRESETS.map(
        (t) =>
          `<option value="${t.id}" ${ttsController?.tonePreset === t.id ? 'selected' : ''}>${t.label}</option>`
      ),
      `<option value="custom" ${ttsController?.tonePreset === 'custom' ? 'selected' : ''}>自訂微調聲調</option>`,
    ].join('');

    const curPitch = ttsController?.pitchHz ?? 0;
    const curRate = ttsController?.ratePct ?? 0;

    settingsContentEl.innerHTML = `
      <div class="setting-group">
        <div class="tts-header-row">
          <span class="setting-subtitle">🔊 語音導覽與聲調設定</span>
          <span id="tts-engine-badge" class="tts-badge">Edge TTS 優先</span>
        </div>

        <label class="setting-subtitle" for="sel-tts-engine">語音合成引擎</label>
        <select id="sel-tts-engine" class="hud-select">
          <option value="auto" ${ttsController?.enginePref !== 'webspeech' ? 'selected' : ''}>
            Edge TTS 神經語音（無服務自動備援 Web Speech）
          </option>
          <option value="webspeech" ${ttsController?.enginePref === 'webspeech' ? 'selected' : ''}>
            Web Speech API（瀏覽器內建離線備用）
          </option>
        </select>

        <label class="setting-subtitle" for="sel-tts-voice">語音角色</label>
        <select id="sel-tts-voice" class="hud-select">${voiceOptionsHtml}</select>

        <label class="setting-subtitle" for="sel-tts-tone">語音聲調切換（Pitch Tone）</label>
        <select id="sel-tts-tone" class="hud-select">${toneOptionsHtml}</select>

        <div class="tts-sliders-row">
          <div class="tts-slider-col">
            <span id="lbl-tts-pitch">聲調：${curPitch >= 0 ? '+' : ''}${curPitch}Hz</span>
            <input type="range" id="rng-tts-pitch" min="-30" max="30" step="2" value="${curPitch}" />
          </div>
          <div class="tts-slider-col">
            <span id="lbl-tts-rate">語速：${curRate >= 0 ? '+' : ''}${curRate}%</span>
            <input type="range" id="rng-tts-rate" min="-30" max="40" step="5" value="${curRate}" />
          </div>
        </div>

        <label class="setting-row">
          <span>點開資訊卡時自動語音朗讀</span>
          <input type="checkbox" id="chk-tts-auto" ${ttsController?.autoReadCard ? 'checked' : ''} />
        </label>

        <div class="tts-btn-row">
          <button type="button" class="hud-btn small active" id="btn-tts-test">🔊 試聽語音聲調</button>
          <button type="button" class="hud-btn small" id="btn-tts-stop">⏹ 停止朗讀</button>
        </div>
      </div>

      <div class="setting-group">
        <div class="setting-subtitle">太陽系與星空圖層</div>
        <label class="setting-row">
          <span>真實比例 + 1 AU = 1 m 走廊尺標</span>
          <input type="checkbox" id="chk-corridor-mode" />
        </label>
        <label class="setting-row">
          <span>星座發光連線</span>
          <input type="checkbox" id="chk-con-lines" checked />
        </label>
        <label class="setting-row">
          <span>星座半透明背景彩繪與輪廓</span>
          <input type="checkbox" id="chk-con-art" checked />
        </label>
        <label class="setting-row">
          <span>深空星雲與星團 (M42/M45/M31...)</span>
          <input type="checkbox" id="chk-deepsky" checked />
        </label>
        <label class="setting-row">
          <span>畫面文字標籤</span>
          <input type="checkbox" id="chk-labels" checked />
        </label>
      </div>

      <div class="setting-group">
        <div class="setting-subtitle">地面觀星模式設定</div>
        <label class="setting-row">
          <span>黃道網格 (Ecliptic)</span>
          <input type="checkbox" id="chk-ecliptic" checked />
        </label>
        <label class="setting-row">
          <span>天赤道網格 (Celestial Equator)</span>
          <input type="checkbox" id="chk-equator" checked />
        </label>
        <label class="setting-row">
          <span>白晝大氣散射輝光</span>
          <input type="checkbox" id="chk-atmo" checked />
        </label>
        <div class="setting-subtitle">觀測者緯度（預設台灣 23.7°N）</div>
        <input type="range" id="settings-lat-slider" min="-89" max="89" step="0.5" value="23.7" />
        <div class="lat-presets-row">
          <button type="button" class="hud-btn small" data-lat-preset="23.7">台灣 23.7°N</button>
          <button type="button" class="hud-btn small" data-lat-preset="0">赤道 0°</button>
          <button type="button" class="hud-btn small" data-lat-preset="89">北極 90°N</button>
          <button type="button" class="hud-btn small" data-lat-preset="-33.9">雪梨 34°S</button>
        </div>
      </div>

      <div class="setting-group">
        <div class="setting-subtitle">快速檢視行星與 3D 剖面</div>
        <select id="sel-planet-jump" class="hud-select">
          ${PLANETS_DATA.map(
            (p) =>
              `<option value="${p.id}" ${p.id === 'earth' ? 'selected' : ''}>${p.name} (${p.nameEn})</option>`
          ).join('')}
        </select>
        <button type="button" class="hud-btn small" id="btn-jump-cutaway">🔪 飛往此行星並開啟 3D 內部剖面</button>
      </div>

      <div class="setting-group">
        <div class="setting-subtitle">快速檢視代表星座故事</div>
        <select id="sel-con-jump" class="hud-select">
          ${CONSTELLATIONS_DATA.map(
            (c) =>
              `<option value="${c.id}" ${c.id === 'Ori' ? 'selected' : ''}>${c.name} (${c.nameEn})</option>`
          ).join('')}
        </select>
        <button type="button" class="hud-btn small" id="btn-jump-con">✨ 查看此星座神話與亮星</button>
      </div>
    `;

    // 綁定 TTS 控制事件
    const selEngine = settingsContentEl.querySelector('#sel-tts-engine');
    const selVoice = settingsContentEl.querySelector('#sel-tts-voice');
    const selTone = settingsContentEl.querySelector('#sel-tts-tone');
    const rngPitch = settingsContentEl.querySelector('#rng-tts-pitch');
    const rngRate = settingsContentEl.querySelector('#rng-tts-rate');
    const lblPitch = settingsContentEl.querySelector('#lbl-tts-pitch');
    const lblRate = settingsContentEl.querySelector('#lbl-tts-rate');
    const chkAuto = settingsContentEl.querySelector('#chk-tts-auto');

    const syncSliderReadouts = () => {
      if (!ttsController) return;
      const p = ttsController.pitchHz;
      const r = ttsController.ratePct;
      if (rngPitch) rngPitch.value = String(p);
      if (rngRate) rngRate.value = String(r);
      if (lblPitch) lblPitch.textContent = `聲調：${p >= 0 ? '+' : ''}${p}Hz`;
      if (lblRate) lblRate.textContent = `語速：${r >= 0 ? '+' : ''}${r}%`;
      if (selTone) selTone.value = ttsController.tonePreset;
    };

    selEngine?.addEventListener('change', (e) => {
      if (!ttsController) return;
      ttsController.enginePref = e.target.value;
      ttsController.saveSettings();
      this.updateTTSEngineBadge(ttsController);
    });

    selVoice?.addEventListener('change', (e) => {
      if (!ttsController) return;
      ttsController.voiceId = e.target.value;
      ttsController.saveSettings();
    });

    selTone?.addEventListener('change', (e) => {
      if (!ttsController) return;
      if (e.target.value !== 'custom') {
        ttsController.setTonePreset(e.target.value);
        syncSliderReadouts();
      }
    });

    const handleManualSlider = () => {
      if (!ttsController || !rngPitch || !rngRate) return;
      ttsController.setCustomPitchAndRate(parseFloat(rngPitch.value), parseFloat(rngRate.value));
      syncSliderReadouts();
    };
    rngPitch?.addEventListener('input', handleManualSlider);
    rngRate?.addEventListener('input', handleManualSlider);

    chkAuto?.addEventListener('change', (e) => {
      if (!ttsController) return;
      ttsController.autoReadCard = e.target.checked;
      ttsController.saveSettings();
    });

    settingsContentEl.querySelector('#btn-tts-test')?.addEventListener('click', () => {
      ttsController?.speak('歡迎來到 cosmos simulator 宇宙到太陽系與地面星空互動模擬器，現在為您測試目前的語音角色與聲調設定。');
    });
    settingsContentEl.querySelector('#btn-tts-stop')?.addEventListener('click', () => {
      ttsController?.stop();
    });

    this.updateTTSEngineBadge(ttsController);

    // 原有圖層與跳轉事件
    settingsContentEl.querySelector('#chk-corridor-mode')?.addEventListener('change', (e) => {
      handlers.onCorridorChange?.(e.target.checked);
    });
    settingsContentEl.querySelector('#chk-con-lines')?.addEventListener('change', (e) => {
      handlers.onConLinesChange?.(e.target.checked);
    });
    settingsContentEl.querySelector('#chk-con-art')?.addEventListener('change', (e) => {
      handlers.onConArtChange?.(e.target.checked);
    });
    settingsContentEl.querySelector('#chk-deepsky')?.addEventListener('change', (e) => {
      handlers.onDeepSkyChange?.(e.target.checked);
    });
    settingsContentEl.querySelector('#chk-labels')?.addEventListener('change', (e) => {
      const show = e.target.checked;
      if (this.labelOverlay) {
        this.labelOverlay.style.display = show ? 'block' : 'none';
      }
      handlers.onLabelsChange?.(show);
    });
    settingsContentEl.querySelector('#chk-ecliptic')?.addEventListener('change', (e) => {
      handlers.onEclipticChange?.(e.target.checked);
    });
    settingsContentEl.querySelector('#chk-equator')?.addEventListener('change', (e) => {
      handlers.onEquatorChange?.(e.target.checked);
    });
    settingsContentEl.querySelector('#chk-atmo')?.addEventListener('change', (e) => {
      handlers.onAtmoChange?.(e.target.checked);
    });
    settingsContentEl.querySelector('#settings-lat-slider')?.addEventListener('input', (e) => {
      handlers.onLatitudeChange?.(parseFloat(e.target.value));
    });
    settingsContentEl.querySelectorAll('[data-lat-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handlers.onLatitudeChange?.(parseFloat(btn.dataset.latPreset || '23.7'));
      });
    });
    settingsContentEl.querySelector('#btn-jump-cutaway')?.addEventListener('click', () => {
      const sel = settingsContentEl.querySelector('#sel-planet-jump');
      handlers.onJumpPlanetCutaway?.(sel ? sel.value : 'earth');
    });
    settingsContentEl.querySelector('#btn-jump-con')?.addEventListener('click', () => {
      const sel = settingsContentEl.querySelector('#sel-con-jump');
      handlers.onJumpConstellation?.(sel ? sel.value : 'Ori');
    });
  }

  updateTTSEngineBadge(ttsController) {
    const badge = document.getElementById('tts-engine-badge');
    if (!badge || !ttsController) return;
    if (ttsController.isSpeaking) {
      badge.textContent = `🔊 播放中：${ttsController.activeEngineName}`;
      badge.classList.add('speaking');
    } else if (ttsController.enginePref === 'webspeech') {
      badge.textContent = 'Web Speech 備用';
      badge.classList.remove('speaking');
    } else if (ttsController.localApiAvailable) {
      badge.textContent = 'Edge TTS 就緒';
      badge.classList.remove('speaking');
    } else {
      badge.textContent = 'Edge / WebSpeech 自動';
      badge.classList.remove('speaking');
    }
  }

  exportCleanSnapshot(renderer, composer) {
    document.body.classList.add('hud-hidden');
    composer.render();

    const dataUrl = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.download = `cosmos-simulator-${stamp}.png`;
    a.click();

    setTimeout(() => {
      document.body.classList.remove('hud-hidden');
      this.showToast('📸 已匯出乾淨星空 PNG 快照（已自動隱藏所有 HUD 介面）');
    }, 200);
  }

  updateLabels(rawLabels, camera, isGroundMode) {
    if (!this.labelOverlay || this.labelOverlay.style.display === 'none') return;

    const activeIds = new Set();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const bottomMargin = isGroundMode ? 76 : 118;
    const topMargin = isGroundMode ? 148 : 64;

    for (const item of rawLabels) {
      this._projVec.copy(item.worldPos).project(camera);
      if (this._projVec.z > 1 || this._projVec.z < -1) continue;

      const x = (this._projVec.x * 0.5 + 0.5) * w;
      const y = (-this._projVec.y * 0.5 + 0.5) * h;
      if (x < 20 || x > w - 20 || y < topMargin || y > h - bottomMargin) continue;

      activeIds.add(item.id);
      let el = this.labelDomPool.get(item.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'sky-label';
        this.labelOverlay.appendChild(el);
        this.labelDomPool.set(item.id, el);
      }
      el.textContent = item.text;
      el.dataset.accent = item.accent || 'muted';
      el.style.left = `${x.toFixed(1)}px`;
      el.style.top = `${y.toFixed(1)}px`;
      el.style.opacity = String(THREE.MathUtils.clamp(item.opacity ?? 0.85, 0, 1).toFixed(2));
      el.style.display = 'block';
    }

    for (const [id, el] of this.labelDomPool.entries()) {
      if (!activeIds.has(id)) {
        el.style.display = 'none';
      }
    }
  }
}
