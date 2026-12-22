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
import { SnapshotManager } from './snapshots.js';
import { OCCLUSION_STAGE } from './cyclone-fronts.js';

export class UIController {
  constructor(dataEngine, { onCameraPreset, onRecenterGlobe, onGetCameraView, onSetCameraView, onResizeViews }) {
    this.dataEngine = dataEngine;
    this.onCameraPreset = onCameraPreset;
    this.onRecenterGlobe = onRecenterGlobe;
    this.onGetCameraView = onGetCameraView;
    this.onSetCameraView = onSetCameraView;
    this.onResizeViews = onResizeViews;
    this.snapMgr = new SnapshotManager();
    this._bindAll();
    this._populateCities();
    this._renderSnapshotList();
  }

  _populateCities() {
    const bar = document.getElementById('city-bar');
    const mobileGrid = document.getElementById('mobile-city-grid');
    const popover = document.getElementById('city-popover');
    const pinBtn = document.getElementById('btn-pin-menu');

    const closePinPopover = () => {
      popover?.classList.add('hidden');
      pinBtn?.setAttribute('aria-expanded', 'false');
      pinBtn?.classList.remove('active');
    };

    const pickCity = (c) => {
      closePinPopover();
      const isCompact = window.innerWidth <= 1080;
      store.set({
        probePoint: { lat: c.lat, lon: c.lon, label: c.name, note: c.note },
        ...(isCompact ? { sidebarOpen: false } : {}),
      });
      if (store.get().viewMode === '3d' && this.onCameraPreset) {
        this.onCameraPreset({ lat: c.lat, lon: c.lon, dist: 2.35 });
      }
    };

    pinBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = !popover?.classList.contains('hidden');
      if (isOpen) closePinPopover();
      else {
        popover?.classList.remove('hidden');
        pinBtn.setAttribute('aria-expanded', 'true');
        pinBtn.classList.add('active');
      }
    });
    document.addEventListener('click', (e) => {
      const wrap = document.getElementById('pin-probe-wrap');
      if (wrap && !wrap.contains(e.target)) closePinPopover();
    });

    for (const c of CITY_BOOKMARKS) {
      if (bar) {
        const btn = document.createElement('button');
        btn.className = 'city-item-btn';
        btn.innerHTML = `<strong>${c.name}</strong><small>${c.note}</small>`;
        btn.dataset.cityId = c.id;
        btn.addEventListener('click', () => pickCity(c));
        bar.appendChild(btn);
      }
      if (mobileGrid) {
        const mbtn = document.createElement('button');
        mbtn.className = 'chip-btn';
        mbtn.textContent = `📍 ${c.name}`;
        mbtn.title = c.note;
        mbtn.addEventListener('click', () => pickCity(c));
        mobileGrid.appendChild(mbtn);
      }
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
    const applyCameraPreset = (key, autoCloseMobile = false) => {
      const patch = {};
      if (store.get().viewMode !== '3d') patch.viewMode = '3d';
      if (autoCloseMobile && window.innerWidth <= 1080) patch.sidebarOpen = false;
      if (Object.keys(patch).length) store.set(patch);
      if (camSel) camSel.value = key;
      document.querySelectorAll('#camera-preset-group .chip-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.cam === key);
      });
      if (this.onCameraPreset) this.onCameraPreset(key);
    };

    camSel?.addEventListener('change', () => {
      applyCameraPreset(camSel.value, false);
    });

    document.querySelectorAll('#camera-preset-group .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyCameraPreset(btn.dataset.cam, true);
      });
    });

    document.getElementById('btn-recenter')?.addEventListener('click', () => {
      if (store.get().viewMode !== '3d') store.set({ viewMode: '3d' });
      if (this.onRecenterGlobe) this.onRecenterGlobe();
    });
    document.getElementById('btn-recenter-side')?.addEventListener('click', () => {
      const patch = {};
      if (store.get().viewMode !== '3d') patch.viewMode = '3d';
      if (window.innerWidth <= 1080) patch.sidebarOpen = false;
      if (Object.keys(patch).length) store.set(patch);
      if (this.onRecenterGlobe) this.onRecenterGlobe();
    });

    // Mobile drawer backdrop & sheet buttons
    document.getElementById('sidebar-backdrop')?.addEventListener('click', () => {
      store.set({ sidebarOpen: false });
    });
    document.getElementById('btn-close-sidebar')?.addEventListener('click', () => {
      store.set({ sidebarOpen: false });
    });
    document.getElementById('btn-theme-mobile')?.addEventListener('click', () => {
      const next = store.get().theme === 'dark' ? 'light' : 'dark';
      store.set({ theme: next });
    });
    document.getElementById('btn-autorotate-mobile')?.addEventListener('click', () => {
      store.set({ autoRotateGlobe: !store.get().autoRotateGlobe });
    });

    // Topbar icons & Global Shortcuts ('L' Labels, 'W' Wind particles)
    const toggleLabels = () => {
      store.set({ showLabels: !store.get().showLabels });
    };
    const toggleWind = () => {
      store.set({ showWind: !store.get().showWind });
    };
    document.getElementById('btn-toggle-labels')?.addEventListener('click', toggleLabels);
    document.getElementById('btn-toggle-wind')?.addEventListener('click', toggleWind);
    document.getElementById('chk-labels-adv')?.addEventListener('change', (e) => {
      store.set({ showLabels: e.target.checked });
    });
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
      // Do not steal single-letter shortcuts while SketchLayer whiteboard toolbar is expanded
      if (document.querySelector('.sk-root.sk-open')) return;
      if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        toggleLabels();
      } else if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        toggleWind();
      }
    });

    document.getElementById('btn-autorotate')?.addEventListener('click', () => {
      store.set({ autoRotateGlobe: !store.get().autoRotateGlobe });
    });

    const resetAllDefaults = () => {
      const keepTheme = store.get().theme;
      const keepSidebar = store.get().sidebarOpen;
      store.set({ ...defaultState, theme: keepTheme, sidebarOpen: keepSidebar });
      if (camSel) camSel.value = 'global';
      document.querySelectorAll('#camera-preset-group .chip-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.cam === 'global');
      });
      if (this.onCameraPreset) this.onCameraPreset('global');
    };
    document.getElementById('btn-reset')?.addEventListener('click', resetAllDefaults);
    document.getElementById('btn-reset-all')?.addEventListener('click', resetAllDefaults);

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
      // Timeline controls always leave ENSO mode, otherwise the December ENSO snapshot hides the month change
      store.set({ dataMode: 'monthly', activeCaseId: null, ensoMode: 'off', playing: !s.playing });
    });

    const sliderMonth = document.getElementById('slider-month');
    sliderMonth?.addEventListener('input', () => {
      store.set({
        dataMode: 'monthly',
        activeCaseId: null,
        ensoMode: 'off',
        playing: false,
        monthFloat: parseFloat(sliderMonth.value),
      });
    });

    document.querySelectorAll('.season-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({
          dataMode: 'monthly',
          activeCaseId: null,
          ensoMode: 'off',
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
          ensoMode: 'off',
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

    // Quick Simulation Speed Pills & Advanced Speed Sliders
    document.querySelectorAll('.speed-btn[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ simSpeedMult: parseFloat(btn.dataset.speed) });
      });
    });
    document.getElementById('slider-sim-speed')?.addEventListener('input', (e) => {
      store.set({ simSpeedMult: parseFloat(e.target.value) });
    });
    document.getElementById('slider-flow-speed')?.addEventListener('input', (e) => {
      store.set({ windSpeedScale: parseFloat(e.target.value) });
    });

    // Surface layer & Ocean Display Mode chips
    document.querySelectorAll('#surface-layer-group .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ surfaceLayer: btn.dataset.surface });
      });
    });
    document.querySelectorAll('#ocean-mode-group .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ oceanMode: btn.dataset.ocean });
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
    document.getElementById('chk-shell-agree')?.addEventListener('change', (e) => {
      // The agreement mode works on the shells, so turning it on also shows them
      store.set(e.target.checked ? { shellAgreement: true, showCellShells: true } : { shellAgreement: false });
    });
    document.querySelectorAll('#cell-meridian-group .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.meridian;
        const lonMap = { pacWest: 150, eastAsia: 120, pacific: 180, atlantic: -30, quad: store.get().quadBaseLon };
        store.set({ cellMeridianMode: mode, cellCustomLon: lonMap[mode] ?? 150 });
      });
    });
    document.getElementById('slider-meridian')?.addEventListener('input', (e) => {
      store.set({ cellMeridianMode: 'custom', cellCustomLon: parseInt(e.target.value, 10) });
    });
    document.getElementById('chk-pressure-systems')?.addEventListener('change', (e) => {
      store.set({ showPressureSystems: e.target.checked });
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

    // Ocean Currents Controls
    document.getElementById('chk-ocean-currents')?.addEventListener('change', (e) => {
      store.set({ showOceanCurrents: e.target.checked });
    });
    document.getElementById('chk-secondary-currents')?.addEventListener('change', (e) => {
      store.set({ showSecondaryCurrents: e.target.checked });
      if (e.target.checked && store.get().viewMode === '3d' && this.onCameraPreset) {
        this.onCameraPreset('eastAsia');
      }
    });
    document.getElementById('chk-current-labels')?.addEventListener('change', (e) => {
      store.set({ showCurrentLabels: e.target.checked });
    });
    document.getElementById('btn-gyre-preset')?.addEventListener('click', () => {
      store.set({
        surfaceLayer: 'sst',
        oceanMode: 'dark',
        showWind: true,
        windLevel: 1000,
        showDualWind: false,
        showOceanCurrents: true,
        showCurrentLabels: true,
        showClouds: false,
        showThreeCells: false,
        showCellShells: false,
        showMonsoonOverlay: false,
        earthRotation: true,
        aquaplanet: false,
      });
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

    // Phase D1: Extratropical Cyclone & 3D Cold/Warm/Occluded Fronts
    document.getElementById('chk-cyclone-3d')?.addEventListener('change', (e) => {
      const on = e.target.checked;
      store.set({
        showCyclone3D: on,
        ...(on ? { ensoMode: 'off', showCrossSection: false } : {}),
      });
      if (on && store.get().viewMode === '3d' && this.onCameraPreset) {
        this.onCameraPreset({ lat: 39, lon: 152, dist: 1.95 });
      }
    });
    const setStage = (v) => store.set({ cycloneStage: parseFloat(v), showCyclone3D: true });
    document.getElementById('slider-cyclone-stage')?.addEventListener('input', (e) => setStage(e.target.value));
    document.getElementById('slider-cyclone-stage-panel')?.addEventListener('input', (e) => setStage(e.target.value));
    document.querySelectorAll('#front-panel [data-fmode]').forEach((btn) => {
      btn.addEventListener('click', () => store.set({ frontSectionMode: btn.dataset.fmode }));
    });
    document.getElementById('btn-close-front')?.addEventListener('click', () => {
      store.set({ showCyclone3D: false });
    });

    // Phase D2: ENSO & Pacific Walker Circulation
    const setEnsoMode = (mode) => {
      const active = mode !== 'off';
      store.set({
        ensoMode: mode,
        playing: false,
        ...(active ? {
          dataMode: 'monthly',
          activeCaseId: null,
          surfaceLayer: 'sst',
          showWind: true,
          windLevel: 1000,
          showCyclone3D: false,
          showCrossSection: false,
          earthRotation: true,
          aquaplanet: false,
        } : {}),
      });
      if (active && store.get().viewMode === '3d' && this.onCameraPreset) {
        this.onCameraPreset({ lat: 2, lon: -165, dist: 2.75 });
      }
    };
    document.querySelectorAll('[data-enso]').forEach((btn) => {
      btn.addEventListener('click', () => setEnsoMode(btn.dataset.enso));
    });
    document.getElementById('btn-close-walker')?.addEventListener('click', () => setEnsoMode('off'));
    document.getElementById('btn-enso-compare')?.addEventListener('click', () => {
      store.set({ viewMode: 'compare', compareMode: 'enso_compare' });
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

    // Teaching Snapshots (Save / Load / JSON Import-Export)
    const setSnapStatus = (msg, isError = false) => {
      const el = document.getElementById('snap-status');
      if (!el) return;
      el.textContent = msg;
      el.style.color = isError ? 'var(--rose)' : 'var(--emerald)';
      if (msg) setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 3600);
    };

    document.getElementById('btn-save-snapshot')?.addEventListener('click', () => {
      const titleEl = document.getElementById('input-snap-title');
      const noteEl = document.getElementById('input-snap-note');
      const cam = this.onGetCameraView ? this.onGetCameraView() : null;
      const created = this.snapMgr.createSnapshot({
        title: titleEl?.value || '',
        note: noteEl?.value || '',
        state: store.get(),
        camera: cam,
      });
      if (titleEl) titleEl.value = '';
      if (noteEl) noteEl.value = '';
      this._renderSnapshotList();
      setSnapStatus(`已儲存快照「${created.title}」`);
    });

    document.getElementById('btn-export-snapshots')?.addEventListener('click', () => {
      if (this.snapMgr.snapshots.length === 0) {
        // Export current state as a 1-item snapshot automatically if list is empty
        const cam = this.onGetCameraView ? this.onGetCameraView() : null;
        this.snapMgr.createSnapshot({ title: '', note: '', state: store.get(), camera: cam });
        this._renderSnapshotList();
      }
      const n = this.snapMgr.exportJSON();
      setSnapStatus(`已匯出 ${n} 筆快照至 JSON`);
    });

    const fileInput = document.getElementById('file-import-snapshots');
    document.getElementById('btn-import-snapshots')?.addEventListener('click', () => {
      fileInput?.click();
    });
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const imported = this.snapMgr.importJSONText(text);
        this._renderSnapshotList();
        // Automatically apply the first imported snapshot!
        this._applySnapshot(imported[0]);
        setSnapStatus(`已匯入並載入 ${imported.length} 筆快照`);
      } catch (err) {
        setSnapStatus(`匯入失敗：${err.message}`, true);
      } finally {
        fileInput.value = '';
      }
    });

    // Advanced Customizable Settings
    document.querySelectorAll('.swatch-dot[data-gcol]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.set({ gridColor: btn.dataset.gcol, showGridLines: true });
      });
    });
    document.getElementById('input-grid-color')?.addEventListener('input', (e) => {
      store.set({ gridColor: e.target.value, showGridLines: true });
    });
    document.getElementById('chk-grid-bold')?.addEventListener('change', (e) => {
      store.set({ gridBoldMode: e.target.checked, showGridLines: true });
    });
    document.getElementById('chk-grid-dense')?.addEventListener('change', (e) => {
      store.set({ gridDenseMode: e.target.checked, showGridLines: true });
    });
    document.getElementById('slider-grid-opacity')?.addEventListener('input', (e) => {
      store.set({ gridOpacity: parseFloat(e.target.value), showGridLines: true });
    });
    document.getElementById('slider-quad-lon')?.addEventListener('input', (e) => {
      const lon = parseInt(e.target.value, 10);
      store.set({ quadBaseLon: lon, cellMeridianMode: 'quad', showThreeCells: true });
    });
    document.getElementById('slider-cell-scale')?.addEventListener('input', (e) => {
      store.set({ cellTubeScale: parseFloat(e.target.value), showThreeCells: true });
    });
  }

  _applySnapshot(snap) {
    if (!snap) return;
    store.set({ ...snap.state, playing: false });
    if (snap.camera && this.onSetCameraView) {
      this.onSetCameraView(snap.camera);
    }
    if (window.innerWidth <= 1080) {
      store.set({ sidebarOpen: false });
    }
  }

  _renderSnapshotList() {
    const listEl = document.getElementById('snapshot-list');
    if (!listEl) return;
    if (this.snapMgr.snapshots.length === 0) {
      listEl.innerHTML = '<div class="snap-empty">尚未儲存快照。調整好視角與圖層後，點上方按鈕即可保存，並可匯出 JSON 備課共用。</div>';
      return;
    }
    listEl.innerHTML = '';
    for (const s of this.snapMgr.snapshots) {
      const row = document.createElement('div');
      row.className = 'snap-item';

      const mainBtn = document.createElement('button');
      mainBtn.className = 'snap-item-load';
      mainBtn.innerHTML = `<strong>${this._escapeHtml(s.title)}</strong>${s.note ? `<small>${this._escapeHtml(s.note)}</small>` : ''}`;
      mainBtn.title = '點擊立即還原此快照視角與圖層';
      mainBtn.addEventListener('click', () => this._applySnapshot(s));

      const delBtn = document.createElement('button');
      delBtn.className = 'icon-btn-sm';
      delBtn.textContent = '✕';
      delBtn.title = '刪除此快照';
      delBtn.addEventListener('click', () => {
        this.snapMgr.deleteSnapshot(s.id);
        this._renderSnapshotList();
      });

      row.append(mainBtn, delBtn);
      listEl.appendChild(row);
    }
  }

  _escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  syncUI(state, snap) {
    // Theme & Pedagogy body classes
    document.documentElement.setAttribute('data-theme', state.theme);
    const themeIcon = document.getElementById('theme-icon');
    const themeMob = document.getElementById('btn-theme-mobile');
    const tChar = state.theme === 'dark' ? '☀️' : '🌙';
    if (themeIcon) themeIcon.textContent = tChar;
    if (themeMob) themeMob.textContent = tChar;

    document.body.classList.toggle('edu-junior', state.eduLevel === 'junior');
    document.body.classList.toggle('view-compare', state.viewMode === 'compare');
    document.body.classList.toggle('view-2d', state.viewMode === '2d');
    document.body.classList.toggle('has-probe', Boolean(state.probePoint) && state.viewMode !== 'compare');
    document.body.classList.toggle('has-cs', Boolean(state.showCrossSection) && state.viewMode !== 'compare');
    document.querySelectorAll('.edu-btn').forEach((b) => b.classList.toggle('active', b.dataset.edu === state.eduLevel));

    // Sidebar collapse & mobile backdrop
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const wasCollapsed = sidebar.classList.contains('collapsed');
    sidebar.classList.toggle('collapsed', !state.sidebarOpen);
    const showBackdrop = state.sidebarOpen && window.innerWidth <= 1080;
    backdrop?.classList.toggle('hidden', !showBackdrop);
    document.getElementById('btn-toggle-sidebar')?.setAttribute('aria-expanded', String(state.sidebarOpen));
    document.getElementById('btn-toggle-sidebar')?.classList.toggle('active', state.sidebarOpen && window.innerWidth <= 1080);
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
      } else if (state.compareMode === 'enso_compare') {
        cl.textContent = '🔥 強聖嬰 2015/12（中東太平洋異常暖海溫・信風減弱）';
        cr.textContent = '❄️ 強反聖嬰 2010/12（西太暖池增強・秘魯強冷湧升）';
      } else if (state.compareMode === 'rot_on_off') {
        cl.textContent = '地球自轉 ON（科氏力偏轉・真實三胞環流）';
        cr.textContent = '地球自轉 OFF（無科氏力・理想單胞環流）';
      } else {
        cl.textContent = '真實海陸分布（季風反轉・單體高低壓）';
        cr.textContent = '均質水球地球（純緯向對稱行星風帶）';
      }
    }

    // Auto-rotate, Wind & Labels toggle buttons
    document.getElementById('btn-autorotate')?.classList.toggle('active', state.autoRotateGlobe);
    document.getElementById('btn-autorotate-mobile')?.classList.toggle('active', state.autoRotateGlobe);
    const windBtn = document.getElementById('btn-toggle-wind');
    if (windBtn) {
      windBtn.classList.toggle('active', state.showWind);
      windBtn.setAttribute('aria-pressed', String(state.showWind));
    }
    const lblBtn = document.getElementById('btn-toggle-labels');
    if (lblBtn) {
      lblBtn.classList.toggle('active', state.showLabels);
      lblBtn.setAttribute('aria-pressed', String(state.showLabels));
    }

    // Timeline & Case buttons
    const playBtn = document.getElementById('btn-play-season');
    if (playBtn) playBtn.textContent = state.playing ? '❚❚' : '▶';
    const sliderMonth = document.getElementById('slider-month');
    const ensoOn = state.ensoMode && state.ensoMode !== 'off';
    if (sliderMonth) {
      sliderMonth.value = String(state.monthFloat);
      // ENSO shows fixed December fields: dim the month slider so it doesn't look active
      sliderMonth.style.opacity = ensoOn ? '0.4' : '';
      sliderMonth.title = ensoOn ? 'ENSO 專題固定顯示 12 月資料；拖曳月份會離開 ENSO 專題' : '';
    }

    const activeMonthInt = Math.floor(((state.monthFloat % 12) + 12) % 12);
    document.querySelectorAll('.season-btn').forEach((b) => {
      b.classList.toggle('active', !ensoOn && state.dataMode === 'monthly' && parseInt(b.dataset.month, 10) === activeMonthInt);
    });
    document.querySelectorAll('.case-btn[data-case]').forEach((b) => {
      b.classList.toggle('active', state.dataMode === 'case' && b.dataset.case === state.activeCaseId);
    });
    document.getElementById('btn-exit-case')?.classList.toggle('hidden', state.dataMode !== 'case');

    // Sync checkboxes & chips
    document.querySelectorAll('#surface-layer-group .chip-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.surface === state.surfaceLayer);
    });
    document.querySelectorAll('#ocean-mode-group .chip-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.ocean === state.oceanMode);
    });
    this._setChecked('chk-subsolar', state.showSubsolar);
    this._setChecked('chk-grid', state.showGridLines);
    this._setChecked('chk-wind', state.showWind);
    this._setChecked('chk-dual-wind', state.showDualWind);
    this._setChecked('chk-monsoon', state.showMonsoonOverlay);
    this._setChecked('chk-cells', state.showThreeCells);
    this._setChecked('chk-cell-shells', state.showCellShells);
    this._setChecked('chk-shell-agree', state.shellAgreement);
    document.getElementById('shell-agree-legend')?.classList.toggle('hidden', !(state.shellAgreement && state.showCellShells));
    this._setChecked('chk-vertical', state.showVerticalFlow);
    this._setChecked('chk-pressure-systems', state.showPressureSystems);
    document.getElementById('pressure-systems-legend')?.classList.toggle('hidden', !state.showPressureSystems);
    this._setChecked('chk-cross-section', state.showCrossSection);
    this._setChecked('chk-clouds', state.showClouds);
    this._setChecked('chk-precip-overlay', state.showPrecipOverlay);
    this._setChecked('chk-ocean-currents', state.showOceanCurrents);
    this._setChecked('chk-secondary-currents', state.showSecondaryCurrents);
    this._setChecked('chk-current-labels', state.showCurrentLabels);
    this._setChecked('chk-isobars', state.showSurfaceIsobars);
    this._setChecked('chk-hgt500', state.showHgt500);
    this._setChecked('chk-temp500', state.showTemp500);
    this._setChecked('chk-barbs', state.showWindBarbs);
    this._setChecked('chk-rotation', state.earthRotation);
    this._setChecked('chk-aquaplanet', state.aquaplanet);
    this._setChecked('chk-cyclone-3d', state.showCyclone3D);
    this._setChecked('chk-grid-bold', state.gridBoldMode);
    this._setChecked('chk-grid-dense', state.gridDenseMode);
    this._setChecked('chk-labels-adv', state.showLabels);

    // Sync sliders cleanly (so factory reset updates every slider thumb!)
    const sTerrain = document.getElementById('slider-terrain');
    if (sTerrain) sTerrain.value = String(state.terrainExaggeration);
    const sCloudOp = document.getElementById('slider-cloud-opacity');
    if (sCloudOp) sCloudOp.value = String(state.cloudOpacity);
    const sMerid = document.getElementById('slider-meridian');
    if (sMerid) sMerid.value = String(state.cellCustomLon);

    // Advanced Settings value readouts
    const gridColInput = document.getElementById('input-grid-color');
    if (gridColInput && gridColInput.value !== state.gridColor) gridColInput.value = state.gridColor;
    const gOpSlider = document.getElementById('slider-grid-opacity');
    if (gOpSlider) gOpSlider.value = String(state.gridOpacity ?? 0.32);
    const gOpVal = document.getElementById('val-grid-opacity');
    if (gOpVal) gOpVal.textContent = `${Math.round((state.gridOpacity ?? 0.32) * 100)}%`;

    const qLon = Number.isFinite(state.quadBaseLon) ? state.quadBaseLon : 150;
    const qSlider = document.getElementById('slider-quad-lon');
    if (qSlider) qSlider.value = String(qLon);
    const fmtLon = (d) => {
      let l = ((d + 180) % 360 + 360) % 360 - 180;
      if (l === -180) l = 180;
      return l === 0 ? '0°' : l === 180 ? '180°' : l > 0 ? `${l}°E` : `${-l}°W`;
    };
    const qVal = document.getElementById('val-quad-lon');
    if (qVal) qVal.textContent = fmtLon(qLon);
    const qList = document.getElementById('val-quad-list');
    if (qList) qList.textContent = `目前四經線：${[0, 90, 180, 270].map((o) => fmtLon(qLon + o)).join('・')}`;

    const cScaleSlider = document.getElementById('slider-cell-scale');
    if (cScaleSlider) cScaleSlider.value = String(state.cellTubeScale ?? 1.0);
    const cScaleVal = document.getElementById('val-cell-scale');
    if (cScaleVal) cScaleVal.textContent = `${(state.cellTubeScale ?? 1.0).toFixed(1)}x`;

    const simSpd = state.simSpeedMult ?? 1.0;
    document.querySelectorAll('.speed-btn[data-speed]').forEach((b) => {
      b.classList.toggle('active', Math.abs(parseFloat(b.dataset.speed) - simSpd) < 0.05);
    });
    const sSimSpd = document.getElementById('slider-sim-speed');
    if (sSimSpd) sSimSpd.value = String(simSpd);
    const vSimSpd = document.getElementById('val-sim-speed');
    if (vSimSpd) vSimSpd.textContent = `${simSpd.toFixed(simSpd % 1 === 0 ? 0 : 2)}×`;

    const flowSpd = state.windSpeedScale ?? 1.0;
    const sFlowSpd = document.getElementById('slider-flow-speed');
    if (sFlowSpd) sFlowSpd.value = String(flowSpd);
    const vFlowSpd = document.getElementById('val-flow-speed');
    if (vFlowSpd) vFlowSpd.textContent = `${flowSpd.toFixed(1)}×`;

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

    // Phase D1 Front Panel sync
    const frontPanel = document.getElementById('front-panel');
    const showFrontPanel = state.showCyclone3D && state.viewMode !== 'compare';
    frontPanel?.classList.toggle('hidden', !showFrontPanel);
    const stageVal = state.cycloneStage ?? 0.5;
    const stageLbl = stageVal < 0.25 ? '初生波動期' : stageVal < OCCLUSION_STAGE ? '成熟期（冷暖鋒分明）' : '囚錮期（冷鋒追上暖鋒）';
    const vSt1 = document.getElementById('val-cyclone-stage');
    const vSt2 = document.getElementById('val-cyclone-stage-side');
    if (vSt1) vSt1.textContent = stageLbl;
    if (vSt2) vSt2.textContent = stageLbl;
    const sl1 = document.getElementById('slider-cyclone-stage');
    const sl2 = document.getElementById('slider-cyclone-stage-panel');
    if (sl1) sl1.value = String(stageVal);
    if (sl2) sl2.value = String(stageVal);
    document.querySelectorAll('#front-panel [data-fmode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.fmode === state.frontSectionMode);
    });

    // Phase D2 ENSO & Walker Panel sync
    const walkerPanel = document.getElementById('walker-panel');
    const showWalker = state.ensoMode !== 'off' && state.viewMode !== 'compare';
    walkerPanel?.classList.toggle('hidden', !showWalker);
    document.querySelectorAll('[data-enso]').forEach((b) => {
      b.classList.toggle('active', b.dataset.enso === state.ensoMode);
    });
    const wTitle = document.getElementById('walker-title');
    if (wTitle) {
      wTitle.textContent = state.ensoMode === 'el_nino'
        ? '🔥 強聖嬰（2015/12）：暖池東移・斜溫層變平・湧升減弱'
        : state.ensoMode === 'la_nina'
        ? '❄️ 強反聖嬰（2010/12）：東風劇增・西太暖池加深・強冷湧升'
        : '🌊 正常年（12月氣候平均）：太平洋沃克環流與斜溫層';
    }
    document.body.classList.toggle('has-cs', Boolean(state.showCrossSection || showFrontPanel || showWalker) && state.viewMode !== 'compare');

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

    if (state.ensoMode === 'el_nino' || state.ensoMode === 'la_nina') {
      const ev = snap.caseMeta;
      badge.textContent = ev ? ev.date : state.ensoMode;
      season.textContent = ev ? ev.title : 'ENSO 專題';
      sub.textContent = 'NOAA/NCEP 月實測再分析＋OISST v2 海溫・太平洋沃克環流對照';
      if (ev) {
        caseSum.textContent = ev.summary;
        caseSum.classList.remove('hidden');
      }
    } else if (state.ensoMode === 'normal') {
      badge.textContent = '12月基準';
      season.textContent = '正常年（1991–2020 氣候平均）';
      sub.textContent = '太平洋正常沃克環流基準・與聖嬰／反聖嬰直接對比';
      caseSum.classList.add('hidden');
    } else if (state.dataMode === 'case' && snap.caseMeta) {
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
      pills.push(state.shellAgreement
        ? '<span class="hud-pill accent">三胞環流殼・對照真實垂直氣流</span>'
        : '<span class="hud-pill accent">360° 半透明三胞環流殼</span>');
    }
    if (state.showPressureSystems) {
      pills.push('<span class="hud-pill accent">高低壓局部環流（真實資料）</span>');
    }
    if (state.showOceanCurrents) {
      pills.push('<span class="hud-pill accent">表層洋流（NOAA GODAS）</span>');
    }
    if (state.showSecondaryCurrents) {
      const sTxt = snap.solarDeclination < -4 ? '東亞次級洋流（冬：中國沿岸流南下）' : snap.solarDeclination > 4 ? '東亞次級洋流（夏：南海暖流北上）' : '東亞次級洋流（季風轉換期）';
      pills.push(`<span class="hud-pill accent">${sTxt}</span>`);
    }
    if (state.oceanMode === 'bathymetry') {
      pills.push('<span class="hud-pill warn">海底地形（已退去海水）</span>');
    } else if (state.oceanMode === 'dark') {
      pills.push('<span class="hud-pill">簡約暗海模式</span>');
    }
    if (!state.showLabels) {
      pills.push('<span class="hud-pill">標籤已隱藏（按 L 開啟）</span>');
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
      if (state.showOceanCurrents || state.showSecondaryCurrents) {
        items.push('<span class="leg-item"><i class="leg-swatch" style="background:#ff5d38"></i>暖流</span>');
        items.push('<span class="leg-item"><i class="leg-swatch" style="background:#22b8ff"></i>寒流</span>');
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
    // Experiments (no rotation / aquaplanet) are idealised models, not observations: say so on the card
    const isExperiment = !state.earthRotation || state.aquaplanet;
    document.getElementById('probe-coords').textContent = `${latStr}, ${lonStr}・約海拔 ${elev} m`
      + (isExperiment ? '・⚗️ 理想化實驗模型數值（全年曲線仍為真實地球資料）' : '');

    const t2m = snap.sample('t2m', lat, lon);
    const sst = snap.sampleSST(lat, lon);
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

    const cur = snap.sampleCurrent ? snap.sampleCurrent(lat, lon) : { u: NaN, v: NaN };
    const curSpd = Number.isFinite(cur.u) && Number.isFinite(cur.v) ? Math.hypot(cur.u, cur.v) : NaN;
    // Ocean current direction is where water flows TOWARD (standard oceanographic convention)
    const curToward = Number.isFinite(curSpd) ? ((Math.atan2(cur.u, cur.v) * 180) / Math.PI + 360) % 360 : NaN;
    const towardDirs = ['北向', '東北向', '東向', '東南向', '南向', '西南向', '西向', '西北向'];
    const curDirTxt = Number.isFinite(curToward) ? towardDirs[Math.round(curToward / 45) % 8] : '';

    const metricsEl = document.getElementById('probe-metrics');
    metricsEl.innerHTML = `
      <div class="metric-box"><label>近地面氣溫</label><strong>${t2m.toFixed(1)} °C</strong></div>
      <div class="metric-box"><label>海表溫度 SST</label><strong>${Number.isNaN(sst) ? '陸地' : sst.toFixed(1) + ' °C'}</strong></div>
      <div class="metric-box"><label>海平面氣壓</label><strong>${slp.toFixed(1)} hPa</strong></div>
      <div class="metric-box"><label>${lv} hPa 風場</label><strong>${spd.toFixed(1)} m/s ${formatWindDir(dir)}</strong></div>
      <div class="metric-box"><label>${state.showOceanCurrents && Number.isFinite(curSpd) ? '表層洋流 (5m)' : '500 hPa 高度'}</label><strong>${state.showOceanCurrents && Number.isFinite(curSpd) ? `${curSpd.toFixed(2)} m/s ${curDirTxt}` : `${Math.round(h500)} gpm`}</strong></div>
      <div class="metric-box"><label>500 hPa 垂直氣流</label><strong style="color:${vertCol}">${vertText}</strong></div>
    `;

    // Highlight active city bookmark
    document.querySelectorAll('.city-item-btn').forEach((b) => {
      b.classList.toggle('active', Boolean(label) && b.querySelector('strong')?.textContent === label);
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
