/**
 * UI bindings, HUD & Legend updates, Atmospheric Probe card, and Help Modal.
 */
import {
  store,
  defaultState,
  CITY_BOOKMARKS,
  WIND_LEVELS,
  MONTH_NAMES,
  getSeasonLabel,
} from './state.js';
import { COLORMAPS, renderColorbarGradient } from './colormaps.js';
import { formatWindDir } from './data-loader.js';
import { renderCrossSectionChart, renderProbeChart } from './charts.js';

export class UIController {
  constructor(dataEngine, { onCameraPreset, onRecenterGlobe, onResizeViews }) {
    this.dataEngine = dataEngine;
    this.onCameraPreset = onCameraPreset;
    this.onRecenterGlobe = onRecenterGlobe;
    this.onResizeViews = onResizeViews;
    this._bindAll();
    this._populateCities();
  }

  _populateCities() {
    const bar = document.getElementById('city-bar');
    if (!bar) return;
    for (const c of CITY_BOOKMARKS) {
      const btn = document.createElement('button');
      btn.className = 'city-btn';
      btn.textContent = c.name;
      btn.title = `${c.name}（${c.note}）`;
      btn.dataset.cityId = c.id;
      btn.addEventListener('click', () => {
        store.set({ probePoint: { lat: c.lat, lon: c.lon, label: c.name, note: c.note } });
        if (store.get().viewMode === '3d' && this.onCameraPreset) {
          this.onCameraPreset({ lat: c.lat, lon: c.lon, dist: 2.35 });
        }
      });
      bar.appendChild(btn);
    }
  }

  _bindAll() {
    // View mode tabs (3D / 2D / Compare)
    document.querySelectorAll('.mode-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ viewMode: btn.dataset.view });
      });
    });

    // 2D region toggle
    document.querySelectorAll('.map2d-region-pills .pill-mini').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ map2dRegion: btn.dataset.region });
      });
    });

    // Compare mode toggle
    document.querySelectorAll('.compare-toolbar .pill-mini').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ compareMode: btn.dataset.compare });
      });
    });

    // Pedagogy Junior / Senior toggle
    document.querySelectorAll('.edu-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.applyEduPreset(btn.dataset.edu);
      });
    });

    // Camera presets (topbar select + sidebar quick-tap chips)
    const camSel = document.getElementById('select-camera');
    const applyCameraPreset = (key) => {
      if (store.get().viewMode !== '3d') store.set({ viewMode: '3d' });
      if (camSel) camSel.value = key;
      document.querySelectorAll('#camera-preset-group .chip-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.cam === key);
      });
      if (this.onCameraPreset) this.onCameraPreset(key);
    };

    camSel?.addEventListener('change', () => {
      applyCameraPreset(camSel.value);
    });

    document.querySelectorAll('#camera-preset-group .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyCameraPreset(btn.dataset.cam);
      });
    });

    document.getElementById('btn-recenter')?.addEventListener('click', () => {
      if (store.get().viewMode !== '3d') store.set({ viewMode: '3d' });
      if (this.onRecenterGlobe) this.onRecenterGlobe();
    });
    document.getElementById('btn-recenter-side')?.addEventListener('click', () => {
      if (store.get().viewMode !== '3d') store.set({ viewMode: '3d' });
      if (this.onRecenterGlobe) this.onRecenterGlobe();
    });

    // Topbar icons
    document.getElementById('btn-autorotate')?.addEventListener('click', () => {
      store.set({ autoRotateGlobe: !store.get().autoRotateGlobe });
    });

    document.getElementById('btn-reset')?.addEventListener('click', () => {
      const keepTheme = store.get().theme;
      store.set({ ...defaultState, theme: keepTheme });
      if (this.onCameraPreset) this.onCameraPreset('global');
    });

    document.getElementById('btn-theme')?.addEventListener('click', () => {
      const next = store.get().theme === 'dark' ? 'light' : 'dark';
      store.set({ theme: next });
    });

    document.getElementById('btn-fullscreen')?.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
      store.set({ sidebarOpen: !store.get().sidebarOpen });
    });

    // Help Modal
    const modal = document.getElementById('help-modal');
    document.getElementById('btn-help')?.addEventListener('click', () => modal?.classList.remove('hidden'));
    document.getElementById('btn-close-help')?.addEventListener('click', () => modal?.classList.add('hidden'));
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });

    // Timeline Controls
    document.getElementById('btn-play-season')?.addEventListener('click', () => {
      const s = store.get();
      store.set({ dataMode: 'monthly', activeCaseId: null, playing: !s.playing });
    });

    const sliderMonth = document.getElementById('slider-month');
    sliderMonth?.addEventListener('input', () => {
      store.set({
        dataMode: 'monthly',
        activeCaseId: null,
        playing: false,
        monthFloat: parseFloat(sliderMonth.value),
      });
    });

    document.querySelectorAll('.season-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({
          dataMode: 'monthly',
          activeCaseId: null,
          playing: false,
          monthFloat: parseFloat(btn.dataset.month),
        });
      });
    });

    // Synoptic Case Buttons
    document.querySelectorAll('.case-btn[data-case]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.case;
        const cObj = this.dataEngine.cases[cid];
        store.set({
          dataMode: 'case',
          activeCaseId: cid,
          playing: false,
          showSurfaceIsobars: true,
          showHgt500: true,
          showFronts: true,
          map2dRegion: 'eastAsia',
        });
        if (store.get().viewMode === '3d' && cObj && this.onCameraPreset) {
          this.onCameraPreset({ lat: cObj.meta.focus.lat, lon: cObj.meta.focus.lon, dist: 1.95 });
        }
      });
    });

    document.getElementById('btn-exit-case')?.addEventListener('click', () => {
      store.set({ dataMode: 'monthly', activeCaseId: null });
    });

    // Surface layer chips
    document.querySelectorAll('#surface-layer-group .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ surfaceLayer: btn.dataset.surface });
      });
    });

    document.getElementById('slider-terrain')?.addEventListener('input', (e) => {
      store.set({ terrainExaggeration: parseFloat(e.target.value) });
    });
    document.getElementById('chk-subsolar')?.addEventListener('change', (e) => {
      store.set({ showSubsolar: e.target.checked });
    });
    document.getElementById('chk-grid')?.addEventListener('change', (e) => {
      store.set({ showGridLines: e.target.checked });
    });

    // Wind Controls
    document.getElementById('chk-wind')?.addEventListener('change', (e) => {
      store.set({ showWind: e.target.checked });
    });
    document.querySelectorAll('#wind-level-group .level-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ windLevel: parseInt(btn.dataset.level, 10), showWind: true, showDualWind: false });
      });
    });
    document.getElementById('chk-dual-wind')?.addEventListener('change', (e) => {
      store.set({ showDualWind: e.target.checked, showWind: e.target.checked ? true : store.get().showWind });
    });
    document.getElementById('chk-monsoon')?.addEventListener('change', (e) => {
      store.set({ showMonsoonOverlay: e.target.checked });
    });

    // Three-cell & Vertical Flow Controls
    document.getElementById('chk-cells')?.addEventListener('change', (e) => {
      store.set({ showThreeCells: e.target.checked });
    });
    document.getElementById('chk-cell-shells')?.addEventListener('change', (e) => {
      store.set({ showCellShells: e.target.checked });
    });
    document.querySelectorAll('#cell-meridian-group .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.meridian;
        const lonMap = { eastAsia: 120, pacific: 180, atlantic: -30, quad: 120 };
        store.set({ cellMeridianMode: mode, cellCustomLon: lonMap[mode] ?? 120 });
      });
    });
    document.getElementById('slider-meridian')?.addEventListener('input', (e) => {
      store.set({ cellMeridianMode: 'custom', cellCustomLon: parseInt(e.target.value, 10) });
    });
    document.getElementById('chk-vertical')?.addEventListener('change', (e) => {
      store.set({ showVerticalFlow: e.target.checked });
    });
    document.getElementById('chk-cross-section')?.addEventListener('change', (e) => {
      store.set({ showCrossSection: e.target.checked });
    });

    // Cross-section panel actions
    document.querySelectorAll('.cross-section-panel [data-csmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ crossSectionMode: btn.dataset.csmode });
      });
    });
    document.getElementById('btn-close-cs')?.addEventListener('click', () => {
      store.set({ showCrossSection: false });
    });

    // Clouds & Precip
    document.getElementById('chk-clouds')?.addEventListener('change', (e) => {
      store.set({ showClouds: e.target.checked });
    });
    document.getElementById('slider-cloud-opacity')?.addEventListener('input', (e) => {
      store.set({ cloudOpacity: parseFloat(e.target.value) });
    });
    document.getElementById('chk-precip-overlay')?.addEventListener('change', (e) => {
      store.set({ showPrecipOverlay: e.target.checked });
    });

    // Synoptic Charts
    document.getElementById('chk-isobars')?.addEventListener('change', (e) => {
      store.set({ showSurfaceIsobars: e.target.checked });
    });
    document.getElementById('chk-hgt500')?.addEventListener('change', (e) => {
      store.set({ showHgt500: e.target.checked });
    });
    document.getElementById('chk-temp500')?.addEventListener('change', (e) => {
      store.set({ showTemp500: e.target.checked });
    });
    document.getElementById('chk-barbs')?.addEventListener('change', (e) => {
      store.set({ showWindBarbs: e.target.checked });
    });
    document.getElementById('btn-quick-eastasia-synoptic')?.addEventListener('click', () => {
      const isSenior = store.get().eduLevel === 'senior';
      store.set({
        viewMode: '2d',
        map2dRegion: 'eastAsia',
        showSurfaceIsobars: true,
        showHgt500: isSenior,
        showWindBarbs: isSenior,
        showClouds: false,
      });
    });

    // Physics Experiments
    document.getElementById('chk-rotation')?.addEventListener('change', (e) => {
      store.set({ earthRotation: e.target.checked });
    });
    document.getElementById('chk-aquaplanet')?.addEventListener('change', (e) => {
      store.set({ aquaplanet: e.target.checked });
    });
    document.getElementById('btn-open-compare')?.addEventListener('click', () => {
      store.set({ viewMode: 'compare', compareMode: 'jan_jul' });
    });

    // Probe Card
    document.getElementById('btn-close-probe')?.addEventListener('click', () => {
      store.set({ probePoint: null });
    });
    document.querySelectorAll('.probe-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ probeChartTab: btn.dataset.ptab });
      });
    });
  }

  syncUI(state, snap) {
    // Theme & Pedagogy body classes
    document.documentElement.setAttribute('data-theme', state.theme);
    const themeIcon = document.getElementById('theme-icon');
    if (themeIcon) themeIcon.textContent = state.theme === 'dark' ? '☀️' : '🌙';

    document.body.classList.toggle('edu-junior', state.eduLevel === 'junior');
    document.body.classList.toggle('view-compare', state.viewMode === 'compare');
    document.querySelectorAll('.edu-btn').forEach((b) => b.classList.toggle('active', b.dataset.edu === state.eduLevel));

    // Sidebar collapse
    const sidebar = document.getElementById('sidebar');
    const wasCollapsed = sidebar.classList.contains('collapsed');
    sidebar.classList.toggle('collapsed', !state.sidebarOpen);
    document.getElementById('btn-toggle-sidebar')?.setAttribute('aria-expanded', String(state.sidebarOpen));
    if (wasCollapsed !== !state.sidebarOpen && this.onResizeViews) {
      setTimeout(() => this.onResizeViews(), 240);
    }

    // View mode panels
    document.querySelectorAll('.mode-tabs .tab-btn').forEach((b) => {
      const act = b.dataset.view === state.viewMode;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', String(act));
    });
    document.getElementById('view-3d-wrap')?.classList.toggle('active', state.viewMode === '3d');
    document.getElementById('view-2d-wrap')?.classList.toggle('active', state.viewMode === '2d');
    document.getElementById('view-compare-wrap')?.classList.toggle('active', state.viewMode === 'compare');

    document.querySelectorAll('.map2d-region-pills .pill-mini').forEach((b) => {
      b.classList.toggle('active', b.dataset.region === state.map2dRegion);
    });
    document.querySelectorAll('.compare-toolbar .pill-mini').forEach((b) => {
      b.classList.toggle('active', b.dataset.compare === state.compareMode);
    });

    // Compare labels
    const cl = document.getElementById('compare-label-left');
    const cr = document.getElementById('compare-label-right');
    if (cl && cr) {
      if (state.compareMode === 'jan_jul') {
        cl.textContent = '1 月嚴冬（蒙古冷高壓・東亞東北季風）';
        cr.textContent = '7 月盛夏（亞洲熱低壓・東亞西南季風）';
      } else if (state.compareMode === 'rot_on_off') {
        cl.textContent = '地球自轉 ON（科氏力偏轉・真實三胞環流）';
        cr.textContent = '地球自轉 OFF（無科氏力・理想單胞環流）';
      } else {
        cl.textContent = '真實海陸分布（季風反轉・單體高低壓）';
        cr.textContent = '均質水球地球（純緯向對稱行星風帶）';
      }
    }

    // Auto-rotate button
    document.getElementById('btn-autorotate')?.classList.toggle('active', state.autoRotateGlobe);

    // Timeline & Case buttons
    const playBtn = document.getElementById('btn-play-season');
    if (playBtn) playBtn.textContent = state.playing ? '❚❚' : '▶';
    const sliderMonth = document.getElementById('slider-month');
    if (sliderMonth) sliderMonth.value = String(state.monthFloat);

    const activeMonthInt = Math.floor(((state.monthFloat % 12) + 12) % 12);
    document.querySelectorAll('.season-btn').forEach((b) => {
      b.classList.toggle('active', state.dataMode === 'monthly' && parseInt(b.dataset.month, 10) === activeMonthInt);
    });
    document.querySelectorAll('.case-btn[data-case]').forEach((b) => {
      b.classList.toggle('active', state.dataMode === 'case' && b.dataset.case === state.activeCaseId);
    });
    document.getElementById('btn-exit-case')?.classList.toggle('hidden', state.dataMode !== 'case');

    // Sync checkboxes & chips
    document.querySelectorAll('#surface-layer-group .chip-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.surface === state.surfaceLayer);
    });
    this._setChecked('chk-subsolar', state.showSubsolar);
    this._setChecked('chk-grid', state.showGridLines);
    this._setChecked('chk-wind', state.showWind);
    this._setChecked('chk-dual-wind', state.showDualWind);
    this._setChecked('chk-monsoon', state.showMonsoonOverlay);
    this._setChecked('chk-cells', state.showThreeCells);
    this._setChecked('chk-cell-shells', state.showCellShells);
    this._setChecked('chk-vertical', state.showVerticalFlow);
    this._setChecked('chk-cross-section', state.showCrossSection);
    this._setChecked('chk-clouds', state.showClouds);
    this._setChecked('chk-precip-overlay', state.showPrecipOverlay);
    this._setChecked('chk-isobars', state.showSurfaceIsobars);
    this._setChecked('chk-hgt500', state.showHgt500);
    this._setChecked('chk-temp500', state.showTemp500);
    this._setChecked('chk-barbs', state.showWindBarbs);
    this._setChecked('chk-rotation', state.earthRotation);
    this._setChecked('chk-aquaplanet', state.aquaplanet);

    // Wind level buttons & description
    document.querySelectorAll('#wind-level-group .level-btn').forEach((b) => {
      b.classList.toggle('active', !state.showDualWind && parseInt(b.dataset.level, 10) === state.windLevel);
    });
    const lvInfo = WIND_LEVELS[state.windLevel] || WIND_LEVELS[1000];
    const descEl = document.getElementById('wind-level-desc');
    if (descEl) {
      descEl.textContent = state.showDualWind
        ? '同時顯示地面 1000 hPa（彩色流線）與高空 250 hPa（粉紫噴流殼層），可直覺對照上下層相反風向！'
        : `${lvInfo.label}（${lvInfo.alt}）：${lvInfo.desc}`;
    }

    // Meridian chips & slider
    document.querySelectorAll('#cell-meridian-group .chip-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.meridian === state.cellMeridianMode);
    });
    const lonVal = state.cellCustomLon;
    const valM = document.getElementById('val-meridian');
    if (valM) valM.textContent = lonVal === 0 ? '0°' : lonVal > 0 ? `${lonVal}°E` : `${-lonVal}°W`;

    // Update Top-Left Status HUD
    this._updateStatusHUD(state, snap);

    // Update Bottom-Left Legend
    this._updateLegend(state);

    // Update 2D Cross-Section Panel
    const csPanel = document.getElementById('cross-section-panel');
    const showCS = state.showCrossSection && state.viewMode !== 'compare';
    csPanel?.classList.toggle('hidden', !showCS);
    if (showCS) {
      document.querySelectorAll('.cross-section-panel [data-csmode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.csmode === state.crossSectionMode);
      });
      const csData = this.dataEngine.getCrossSection({
        monthFloat: state.dataMode === 'case' && snap.caseMeta ? snap.caseMeta.monthHint : state.monthFloat,
        crossSectionMode: state.crossSectionMode,
        meridianLon: state.cellCustomLon,
        earthRotation: state.earthRotation,
        aquaplanet: state.aquaplanet,
      });
      const csSub = document.getElementById('cs-subtitle');
      if (csSub) csSub.textContent = `${csData.label}・背景：東西風速 u（暖＝西風噴流，藍＝東風）`;
      renderCrossSectionChart(document.getElementById('cross-section-canvas'), csData, state);
    }

    // Update Probe Card
    this._updateProbeCard(state, snap);
  }

  _setChecked(id, val) {
    const el = document.getElementById(id);
    if (el) el.checked = Boolean(val);
  }

  _updateStatusHUD(state, snap) {
    const badge = document.getElementById('hud-month-badge');
    const season = document.getElementById('hud-season-text');
    const sub = document.getElementById('hud-subsolar-text');
    const badgesEl = document.getElementById('hud-badges');
    const caseSum = document.getElementById('hud-case-summary');

    const decl = snap.solarDeclination;
    const declStr = Math.abs(decl) < 0.4 ? '0° 赤道' : decl > 0 ? `${decl.toFixed(1)}°N` : `${(-decl).toFixed(1)}°S`;

    if (state.dataMode === 'case' && snap.caseMeta) {
      badge.textContent = snap.caseMeta.date;
      season.textContent = snap.caseMeta.title;
      sub.textContent = `歷史真實天氣個案（NOAA/NCEP Daily）・太陽直射 ${declStr}`;
      caseSum.textContent = snap.caseMeta.summary;
      caseSum.classList.remove('hidden');
    } else {
      const mIdx = Math.floor(((state.monthFloat % 12) + 12) % 12);
      badge.textContent = MONTH_NAMES[mIdx];
      season.textContent = getSeasonLabel(state.monthFloat);
      sub.textContent = `太陽直射緯度：${declStr}・NOAA 1991–2020 真實氣候態`;
      caseSum.classList.add('hidden');
    }

    const pills = [];
    if (state.showWind) {
      pills.push(`<span class="hud-pill accent">${state.showDualWind ? '雙層風場 1000+250 hPa' : WIND_LEVELS[state.windLevel].label}</span>`);
    }
    if (!state.earthRotation) {
      pills.push('<span class="hud-pill warn">實驗：地球自轉 OFF（單胞環流）</span>');
    }
    if (state.aquaplanet) {
      pills.push('<span class="hud-pill warn">實驗：均質水球地球</span>');
    }
    if (state.showCellShells) {
      pills.push('<span class="hud-pill accent">360° 半透明三胞環流殼</span>');
    }
    if (state.showSurfaceIsobars) pills.push('<span class="hud-pill">地面等壓線</span>');
    if (state.showHgt500) pills.push('<span class="hud-pill">500 hPa 高空圖</span>');
    badgesEl.innerHTML = pills.join('');
  }

  _updateLegend(state) {
    const legendKey = state.surfaceLayer === 'natural' ? 'wind' : state.surfaceLayer;
    const cm = COLORMAPS[legendKey] || COLORMAPS.t2m;
    const titleEl = document.getElementById('legend-title');
    if (titleEl) titleEl.textContent = `${cm.label} (${cm.unit})`;
    renderColorbarGradient(document.getElementById('legend-canvas'), legendKey);

    const ticksEl = document.getElementById('legend-ticks');
    if (ticksEl) {
      ticksEl.innerHTML = cm.ticks.map((t) => `<span>${t}</span>`).join('');
    }

    const symEl = document.getElementById('legend-symbols');
    if (symEl) {
      const items = [];
      if (state.showThreeCells || state.showVerticalFlow) {
        items.push('<span class="leg-item"><i class="leg-swatch" style="background:#fb7185"></i>暖上升</span>');
        items.push('<span class="leg-item"><i class="leg-swatch" style="background:#38bdf8"></i>冷下沉</span>');
      }
      if (state.showDualWind) {
        items.push('<span class="leg-item"><i class="leg-swatch" style="background:#f472b6"></i>250 hPa 高空噴流</span>');
      }
      if (state.showSurfaceIsobars) {
        items.push('<span class="leg-item"><i class="leg-swatch" style="background:#ffffff"></i>等壓線 4 hPa</span>');
      }
      if (state.showHgt500) {
        items.push('<span class="leg-item"><i class="leg-swatch" style="background:#f59e0b"></i>5880 gpm 副高線</span>');
      }
      if (state.showTemp500) {
        items.push('<span class="leg-item"><i class="leg-swatch" style="background:#f472b6"></i>500 hPa 等溫線</span>');
      }
      symEl.innerHTML = items.join('');
    }
  }

  _updateProbeCard(state, snap) {
    const card = document.getElementById('probe-card');
    if (!state.probePoint || state.viewMode === 'compare') {
      card?.classList.add('hidden');
      return;
    }
    card?.classList.remove('hidden');

    const { lat, lon, label } = state.probePoint;
    const latStr = lat >= 0 ? `${lat.toFixed(1)}°N` : `${(-lat).toFixed(1)}°S`;
    const lonStr = lon >= 0 ? `${lon.toFixed(1)}°E` : `${(-lon).toFixed(1)}°W`;
    const elev = Math.max(0, Math.round(snap.sample('elev', lat, lon) || 0));

    document.getElementById('probe-title').textContent = label ? `📍 ${label} 大氣探測` : '📍 全球大氣探測儀';
    document.getElementById('probe-coords').textContent = `${latStr}, ${lonStr}・約海拔 ${elev} m`;

    const t2m = snap.sample('t2m', lat, lon);
    const sst = snap.sample('sst', lat, lon);
    const slp = snap.sample('slp', lat, lon);
    const h500 = snap.sample('hgt500', lat, lon);
    const om = snap.sample('omega500', lat, lon);
    const lv = state.windLevel;
    const u = snap.sample(`u${lv}`, lat, lon);
    const v = snap.sample(`v${lv}`, lat, lon);
    const spd = Math.hypot(u, v);
    const dir = ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;

    const vertText = om < -0.015 ? '▲ 上升對流' : om > 0.015 ? '▼ 下沉晴朗' : '─ 氣流平穩';
    const vertCol = om < -0.015 ? 'var(--rose)' : om > 0.015 ? 'var(--accent)' : 'var(--text-secondary)';

    const metricsEl = document.getElementById('probe-metrics');
    metricsEl.innerHTML = `
      <div class="metric-box"><label>地表氣溫 T2m</label><strong>${t2m.toFixed(1)} °C</strong></div>
      <div class="metric-box"><label>海表溫度 SST</label><strong>${Number.isNaN(sst) ? '陸地' : sst.toFixed(1) + ' °C'}</strong></div>
      <div class="metric-box"><label>海平面氣壓</label><strong>${slp.toFixed(1)} hPa</strong></div>
      <div class="metric-box"><label>${lv} hPa 風場</label><strong>${spd.toFixed(1)} m/s ${formatWindDir(dir)}</strong></div>
      <div class="metric-box"><label>500 hPa 高度</label><strong>${Math.round(h500)} gpm</strong></div>
      <div class="metric-box"><label>500 hPa 垂直氣流</label><strong style="color:${vertCol}">${vertText}</strong></div>
    `;

    // Highlight active city bookmark
    document.querySelectorAll('.city-btn').forEach((b) => {
      b.classList.toggle('active', Boolean(label) && b.textContent === label);
    });

    // Render Probe Chart
    document.querySelectorAll('.probe-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.ptab === state.probeChartTab);
    });
    const annual = this.dataEngine.getAnnualSeries(lat, lon);
    const profile = this.dataEngine.getVerticalProfile(lat, lon, snap);
    renderProbeChart(
      document.getElementById('probe-chart-canvas'),
      state.probeChartTab,
      annual,
      profile,
      state.monthFloat
    );
  }
}
