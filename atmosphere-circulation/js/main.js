/**
 * Application entry point: loads real NOAA climate data, mounts 3D Globe,
 * 2D Synoptic Map, Split Compare views, UI controller, and drives animation loop.
 */
import { store } from './state.js';
import { ClimateDataEngine } from './data-loader.js';
import { Globe3D } from './globe3d.js';
import { Map2DView } from './map2d.js';
import { UIController } from './ui.js';
import { renderFrontCrossSection } from './cyclone-fronts.js';
import { renderWalkerOceanSection } from './enso-walker.js';

async function bootstrap() {
  const loadOverlay = document.getElementById('loading-overlay');
  const loadMsg = document.getElementById('loading-msg');
  const loadBar = document.getElementById('loading-bar-fill');

  const engine = new ClimateDataEngine();
  try {
    await engine.load((pct, msg) => {
      if (loadBar) loadBar.style.width = `${pct}%`;
      if (loadMsg) loadMsg.textContent = msg;
    });
  } catch (err) {
    if (loadMsg) {
      loadMsg.textContent = `載入氣候資料失敗：${err.message}（請確認透過本機網頁伺服器或 GitHub Pages 開啟）`;
    }
    console.error(err);
    return;
  }

  const onPickPoint = (pt) => {
    store.set({ probePoint: pt });
  };

  // Mount 3D Globe
  const globe3d = new Globe3D(
    document.getElementById('globe-canvas'),
    document.getElementById('globe-labels-canvas'),
    engine,
    onPickPoint
  );

  // Mount 2D Synoptic Map
  const map2d = new Map2DView(
    document.getElementById('map2d-canvas'),
    engine,
    onPickPoint
  );

  // Mount Split Compare Left & Right 2D Maps
  const compareLeft = new Map2DView(document.getElementById('compare-canvas-left'), engine);
  const compareRight = new Map2DView(document.getElementById('compare-canvas-right'), engine);

  const resizeAll = () => {
    globe3d.resize();
    map2d.resize();
    compareLeft.resize();
    compareRight.resize();
  };

  const ui = new UIController(engine, {
    onCameraPreset: (preset) => globe3d.flyTo(preset),
    onRecenterGlobe: () => globe3d.recenter(),
    onGetCameraView: () => globe3d.getCameraView(),
    onSetCameraView: (view) => globe3d.setCameraView(view),
    onResizeViews: resizeAll,
  });

  // Sync pipeline
  let activeSnap = null;
  let lastDataSyncTime = 0;
  // The 3D overlays are only rebuilt while the globe is on screen; other views mark them stale
  let globeStale = true;
  // Compare-view snapshots are recomputed only when state changes or on the playback data tick
  let compareSnaps = null;

  const syncGlobe = (state) => {
    if (state.viewMode === '3d') {
      globe3d.syncData(activeSnap, state);
      globeStale = false;
    } else {
      globeStale = true;
    }
  };

  const syncAll = (state, changedKeys = null) => {
    activeSnap = engine.getSnapshot(state);
    map2d.setRegion(state.map2dRegion);
    syncGlobe(state);
    compareSnaps = null;
    ui.syncUI(state, activeSnap);

    if (changedKeys && (changedKeys.includes('viewMode') || changedKeys.includes('sidebarOpen'))) {
      requestAnimationFrame(resizeAll);
    }
  };

  store.subscribe((state, changed) => {
    syncAll(state, changed);
  });

  const handleViewportChange = () => {
    resizeAll();
    if (activeSnap) ui.syncUI(store.get(), activeSnap);
  };
  window.addEventListener('resize', handleViewportChange);
  window.addEventListener('orientationchange', () => setTimeout(handleViewportChange, 150));

  // Initial sync
  syncAll(store.get(), ['init']);
  resizeAll();

  // Mount Classroom Whiteboard SketchLayer (collapsed by default, zero interference with 3D orbit when collapsed!)
  let sketch = null;
  if (window.SketchLayer) {
    const stageHost = document.getElementById('stage-area');
    const sketchHostCanvas = document.getElementById('globe-canvas');
    if (stageHost && sketchHostCanvas) {
      sketch = window.SketchLayer.create(sketchHostCanvas, {
        toWorld: (sx, sy) => ({ x: sx, y: sy }),
        toScreen: (x, y) => ({ x, y }),
        zoom: () => 1,
      }, {
        collapsed: true,
        position: 'top-right',
        theme: store.get().theme,
        tools: ['select', 'pen', 'highlighter', 'arrow', 'line', 'ellipse', 'text', 'laser', 'eraser'],
        scaleWithZoom: false,
      });
      // Sync sketch theme when user toggles dark/light
      store.subscribe((s, changed) => {
        if (changed.includes('theme') && sketch) {
          // SketchLayer has no theme setter: switch its toolbar palette class directly
          document.querySelector('.sk-root')?.classList.toggle('sk-light', s.theme === 'light');
          sketch.redraw();
        }
      });
    }
  }

  // Fade out loading screen
  if (loadOverlay) {
    loadOverlay.classList.add('fade-out');
    setTimeout(() => loadOverlay.classList.add('hidden'), 420);
  }

  // Main Animation Loop
  let prevTime = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.max(0.001, Math.min(0.05, (now - prevTime) / 1000));
    prevTime = now;
    const elapsed = now * 0.001;

    const state = store.get();

    // Advance continuous seasonal animation if playing
    if (state.playing && state.dataMode === 'monthly') {
      const nextMonth = (state.monthFloat + dt * state.playSpeed * (state.simSpeedMult || 1.0)) % 12;
      state.monthFloat = nextMonth;
      // Throttle heavy texture/contour re-sync to ~15 Hz while wind particles stay 60 FPS!
      if (now - lastDataSyncTime > 65) {
        lastDataSyncTime = now;
        activeSnap = engine.getSnapshot(state);
        syncGlobe(state);
        compareSnaps = null;
        ui.syncUI(state, activeSnap);
      }
    }

    if (state.viewMode === '3d') {
      if (globeStale) syncGlobe(state);
      globe3d.renderFrame(activeSnap, state, dt, elapsed);
    } else if (state.viewMode === '2d') {
      map2d.renderFrame(activeSnap, state, dt);
    } else if (state.viewMode === 'compare') {
      if (!compareSnaps) {
        const { leftState, rightState } = buildCompareStates(state);
        compareSnaps = {
          leftState, rightState,
          snapL: engine.getSnapshot(leftState),
          snapR: engine.getSnapshot(rightState),
        };
      }
      compareLeft.renderFrame(compareSnaps.snapL, compareSnaps.leftState, dt);
      compareRight.renderFrame(compareSnaps.snapR, compareSnaps.rightState, dt);
    }

    // Animate D1 Front Cross-Section or D2 Walker/Thermocline Section when open
    if (state.showCyclone3D && state.viewMode !== 'compare') {
      renderFrontCrossSection(
        document.getElementById('front-section-canvas'),
        state.frontSectionMode,
        state.cycloneStage,
        elapsed * (state.simSpeedMult || 1.0)
      );
    }
    if (state.ensoMode !== 'off' && state.viewMode !== 'compare') {
      renderWalkerOceanSection(
        document.getElementById('walker-section-canvas'),
        state.ensoMode,
        elapsed * (state.simSpeedMult || 1.0)
      );
    }

    // (The whiteboard schedules its own repaints on input, resize and laser fade; no per-frame redraw.)
  }

  requestAnimationFrame(frame);
}

function buildCompareStates(base) {
  // Keep split comparison crisp & legible: clear daily case fronts and heavy 500 hPa contours
  const cleanBase = {
    ...base,
    dataMode: 'monthly',
    activeCaseId: null,
    ensoMode: 'off',
    showFronts: false,
    showHgt500: false,
    showTemp500: false,
    showWindBarbs: false,
    probePoint: null,
  };
  if (base.compareMode === 'enso_compare') {
    return {
      leftState: { ...cleanBase, surfaceLayer: 'sst', ensoMode: 'el_nino', earthRotation: true, aquaplanet: false },
      rightState: { ...cleanBase, surfaceLayer: 'sst', ensoMode: 'la_nina', earthRotation: true, aquaplanet: false },
    };
  }
  if (base.compareMode === 'jan_jul') {
    return {
      leftState: { ...cleanBase, monthFloat: 0, earthRotation: true, aquaplanet: false },
      rightState: { ...cleanBase, monthFloat: 6, earthRotation: true, aquaplanet: false },
    };
  }
  if (base.compareMode === 'rot_on_off') {
    return {
      leftState: { ...cleanBase, earthRotation: true },
      rightState: { ...cleanBase, earthRotation: false },
    };
  }
  return {
    leftState: { ...cleanBase, aquaplanet: false },
    rightState: { ...cleanBase, aquaplanet: true },
  };
}

bootstrap();
