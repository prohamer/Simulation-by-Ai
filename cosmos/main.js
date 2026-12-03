import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

import { SCALES } from './data/scales.js';
import { CONSTELLATIONS_DATA } from './data/constellations.js';
import { ScaleController } from './core/scaleController.js';
import { CameraRig } from './core/cameraRig.js';
import { CosmicEngine } from './engine/cosmicEngine.js';
import { ConstellationEngine } from './engine/constellationEngine.js';
import { DeepSkyEngine } from './engine/deepSkyEngine.js';
import { SolarEngine } from './engine/solarEngine.js';
import { GroundEngine } from './engine/groundEngine.js';

import { TimeController } from './ui/timeController.js';
import { InfoCardManager } from './ui/infoCard.js';
import { BookmarksManager } from './ui/bookmarksManager.js';
import { GyroController } from './ui/gyroController.js';
import { HUDManager } from './ui/hudManager.js';
import { TTSController } from './ui/ttsController.js';

/**
 * Cosmos Walk — Star Walk 風格「宇宙到太陽系與地面星空 3D 互動模擬器」主程式
 */
class CosmosApp {
  constructor() {
    this.container = document.getElementById('canvas-container');

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#030612');

    this.camera = new THREE.PerspectiveCamera(
      54,
      window.innerWidth / window.innerHeight,
      0.03,
      2500
    );
    this.camera.position.set(0, 38, 78);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true, // 支援乾淨無 HUD PNG 畫面快照
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.container.appendChild(this.renderer.domElement);

    // Star Walk 星芒輝光後製
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.58,
      0.46,
      0.72
    );
    this.composer.addPass(this.bloomPass);

    // 照明配置
    this.scene.add(new THREE.AmbientLight(0x526da3, 0.95));
    this.sunLight = new THREE.PointLight(0xfff3d6, 3.2, 550, 0.15);
    this.scene.add(this.sunLight);

    // 天球旋轉根容器
    this.skyRootGroup = new THREE.Group();
    this.skyRootGroup.name = 'SkyRootGroup';
    this.scene.add(this.skyRootGroup);

    // 核心與五大天文引擎
    this.scaleController = new ScaleController(3.5);
    this.cameraRig = new CameraRig(this.camera, this.renderer.domElement, this.scaleController);
    this.cosmicEngine = new CosmicEngine(this.scene);
    this.constellationEngine = new ConstellationEngine(this.skyRootGroup);
    this.deepSkyEngine = new DeepSkyEngine(this.skyRootGroup);
    this.solarEngine = new SolarEngine(this.scene);
    this.groundEngine = new GroundEngine(this.scene, this.skyRootGroup);

    this.selectedBodyId = 'earth';
    this.raycaster = new THREE.Raycaster();
    this.pointerDownPos = new THREE.Vector2();
    this.clock = new THREE.Clock();

    // UI 模組化控制器
    this.hudManager = new HUDManager({
      labelOverlayEl: document.getElementById('label-overlay'),
      toastEl: document.getElementById('toast-banner'),
    });

    this.ttsController = new TTSController({
      onToast: (msg) => this.hudManager.showToast(msg),
      onStateChange: ({ isSpeaking }) => {
        this.hudManager.updateTTSEngineBadge(this.ttsController);
        this.infoCard?.syncSpeakButtonState();
        const btnScaleSpeak = document.getElementById('btn-speak-scale');
        if (btnScaleSpeak) {
          btnScaleSpeak.textContent = isSpeaking ? '⏹ 停止' : '🔊 尺度解說';
          btnScaleSpeak.classList.toggle('active', isSpeaking);
        }
      },
    });

    this.timeController = new TimeController({
      onDateChange: (date) => {
        this.solarEngine.updateByDate(date);
      },
    });

    this.gyroController = new GyroController(this.cameraRig, (msg) =>
      this.hudManager.showToast(msg)
    );
    this.gyroController.onStateSync = (active) => this.#syncGyroButtons(active);

    this.infoCard = new InfoCardManager(
      document.getElementById('info-card'),
      {
        isCutawayActive: (id) => this.solarEngine.isCutawayActive(id),
        onToggleCutaway: (id, enable) => this.focusPlanetWithCutaway(id, enable),
        isCorridorScale: () => this.solarEngine.isCorridorScale(),
        onToggleCorridor: (enable) => this.toggleCorridorScale(enable, true),
        onJumpCorridorPlanet: (pid) => this.#jumpToCorridorPlanet(pid),
        isParallaxEnabled: () => this.constellationEngine.isParallaxEnabled(),
        onToggleParallax: (conId, enable) => {
          this.constellationEngine.setFocusedConstellation(conId);
          this.toggleParallax(enable, true);
        },
        onJumpStar: (con, star) => this.#aimAtStar(con, star),
        onJumpDeepSky: (dso) => this.#aimAtDeepSky(dso),
      },
      this.ttsController
    );

    this.bookmarksManager = new BookmarksManager(document.getElementById('presets-content'), {
      presets: this.#getQuickPresets(),
      captureSceneState: () => this.captureSceneState(),
      applySceneState: (state) => this.applySceneState(state),
      onToast: (msg) => this.hudManager.showToast(msg),
    });

    this.#bindMainHUD();
    this.#initPointerPicking();
    window.addEventListener('resize', () => this.#onResize());
    this.#animate();
  }

  #getQuickPresets() {
    return [
      { id: 'p_web', label: '🕸️ L1 · 宇宙大尺度絲狀網', action: () => this.applyPreset('web') },
      { id: 'p_mw', label: '🌌 L2 · 銀河系全貌與太陽系位置', action: () => this.applyPreset('mw') },
      { id: 'p_corridor', label: '📏 1 AU = 1 m 走廊真實比例對照', action: () => this.applyPreset('corridor') },
      { id: 'p_tonight', label: '🔭 今晚台灣地面星空（北緯 23.7°）', action: () => this.applyPreset('tonight') },
      { id: 'p_ori3d', label: '✨ 獵戶座 3D 真實光年視差展開', action: () => this.applyPreset('ori3d') },
      { id: 'p_earth_cut', label: '🌍 地球 3D 內部圈層剖面特寫', action: () => this.applyPreset('earth_cut') },
      { id: 'p_saturn', label: '🪐 土星光環與卡西尼縫特寫', action: () => this.applyPreset('saturn') },
    ];
  }

  #bindMainHUD() {
    const scaleButtonsEl = document.getElementById('scale-buttons');
    const scaleReadoutEl = document.getElementById('scale-readout');
    const scaleSpanHintEl = document.getElementById('scale-span-hint');
    const scaleSliderEl = document.getElementById('scale-slider');

    const btnSpace = document.getElementById('btn-mode-space');
    const btnGround = document.getElementById('btn-mode-ground');
    const btnFlyToSpace = document.getElementById('btn-fly-to-space');
    const btnCorridor = document.getElementById('btn-corridor-toggle');
    const btnParallax = document.getElementById('btn-parallax-toggle');
    const btnGyroTop = document.getElementById('btn-gyro-toggle');
    const btnGyroGround = document.getElementById('btn-ground-gyro');

    const btnSettingsToggle = document.getElementById('btn-settings-toggle');
    const btnSettingsClose = document.getElementById('btn-settings-close');
    const settingsDrawer = document.getElementById('settings-drawer');
    const btnPresetsToggle = document.getElementById('btn-presets-toggle');
    const btnPresetsClose = document.getElementById('btn-presets-close');
    const presetsPanel = document.getElementById('presets-panel');
    const btnSnapshot = document.getElementById('btn-snapshot');

    // 底部 L1~L6 尺度按鈕與滑桿
    if (scaleButtonsEl) {
      scaleButtonsEl.innerHTML = '';
      SCALES.forEach((s) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'scale-step-btn' + (s.level === 4 ? ' active' : '');
        btn.textContent = s.id;
        btn.title = `${s.name} (${s.nameEn})`;
        btn.addEventListener('click', () => {
          if (this.cameraRig.mode === 'ground') {
            this.switchObservatoryMode('space');
          }
          if (this.constellationEngine.isParallaxEnabled()) {
            this.toggleParallax(false, false);
          }
          this.scaleController.jumpToLevel(s.level);
          const focusObj = this.solarEngine.getBodyObject(this.selectedBodyId);
          const focusData = this.solarEngine.getBodyData(this.selectedBodyId);
          this.cameraRig.flyToLevel(s.level, {
            focusPlanetObj: focusObj,
            focusPlanetRadius: focusData ? focusData.visualRadius : 1.0,
          });
          if (s.level === 6 && focusData) {
            this.infoCard.showPlanet(focusData, 'phys');
          }
        });
        scaleButtonsEl.appendChild(btn);
      });
    }

    scaleSliderEl?.addEventListener('input', (e) => {
      this.scaleController.setLogScale(parseFloat(e.target.value), false);
    });

    this.scaleController.onChange(({ logScale, scale }) => {
      if (scaleReadoutEl && this.cameraRig.mode !== 'ground') {
        scaleReadoutEl.textContent = `${scale.id} · ${scale.name}`;
      }
      if (scaleSpanHintEl) {
        scaleSpanHintEl.textContent = scale.spanText;
      }
      if (scaleSliderEl && document.activeElement !== scaleSliderEl) {
        scaleSliderEl.value = logScale.toFixed(2);
      }
      if (scaleButtonsEl) {
        [...scaleButtonsEl.children].forEach((btn, idx) => {
          btn.classList.toggle('active', idx + 1 === scale.level);
        });
      }
    });

    // 視角與模式切換
    btnSpace?.addEventListener('click', () => this.switchObservatoryMode('space'));
    btnFlyToSpace?.addEventListener('click', () => this.switchObservatoryMode('space'));
    btnGround?.addEventListener('click', () => this.switchObservatoryMode('ground'));

    btnCorridor?.addEventListener('click', () => {
      this.toggleCorridorScale(!this.solarEngine.isCorridorScale(), true);
    });

    btnParallax?.addEventListener('click', () => {
      this.toggleParallax(!this.constellationEngine.isParallaxEnabled(), true);
    });

    // AR 陀螺儀舉起觀星（使用者點擊手勢觸發 iOS requestPermission）
    const handleGyroClick = async () => {
      if (this.cameraRig.mode !== 'ground') {
        this.switchObservatoryMode('ground');
      }
      const active = await this.gyroController.toggle();
      this.#syncGyroButtons(active);
    };
    btnGyroTop?.addEventListener('click', handleGyroClick);
    btnGyroGround?.addEventListener('click', handleGyroClick);

    // 地面觀星緯度與快速方位
    document.getElementById('lat-slider')?.addEventListener('input', (e) => {
      this.setObserverLatitude(parseFloat(e.target.value));
    });
    document.querySelectorAll('[data-look-az]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.gyroController.enabled) {
          this.gyroController.disable();
        }
        const az = parseFloat(btn.dataset.lookAz || '0');
        const alt = parseFloat(btn.dataset.lookAlt || '25');
        this.cameraRig.lookAtAzAlt(az, alt);
      });
    });

    // 設定抽屜（預設收合）與快速視景/書籤面板
    const toggleSettings = (forceClose = false) => {
      if (!settingsDrawer) return;
      const willCollapse = forceClose ? true : !settingsDrawer.classList.contains('collapsed');
      settingsDrawer.classList.toggle('collapsed', willCollapse);
      btnSettingsToggle?.setAttribute('aria-expanded', String(!willCollapse));
      btnSettingsToggle?.classList.toggle('active', !willCollapse);
    };
    btnSettingsToggle?.addEventListener('click', () => toggleSettings(false));
    btnSettingsClose?.addEventListener('click', () => toggleSettings(true));

    btnPresetsToggle?.addEventListener('click', () => {
      presetsPanel?.classList.toggle('hidden');
      btnPresetsToggle.classList.toggle('active', !presetsPanel?.classList.contains('hidden'));
    });
    btnPresetsClose?.addEventListener('click', () => {
      presetsPanel?.classList.add('hidden');
      btnPresetsToggle?.classList.remove('active');
    });

    btnSnapshot?.addEventListener('click', () => {
      this.hudManager.exportCleanSnapshot(this.renderer, this.composer);
    });

    // 頂部「🔊 尺度解說」按鈕：朗讀當前宇宙尺度層級（或地面觀星狀態）天文科普解說
    document.getElementById('btn-speak-scale')?.addEventListener('click', () => {
      if (this.ttsController.isSpeaking) {
        this.ttsController.stop();
        return;
      }
      if (this.cameraRig.mode === 'ground') {
        const ns = this.groundEngine.latitudeDeg >= 0 ? '北緯' : '南緯';
        const lat = Math.abs(this.groundEngine.latitudeDeg).toFixed(1);
        const ms = this.solarEngine.moonState;
        this.ttsController.speak(
          `目前位於地面觀星模式，觀測位置為${ns} ${lat} 度。北極星仰角約等於當地緯度，天體隨地球自轉呈現東升西落；目前月相為${ms.phaseName}，受光亮面約百分之 ${Math.round(ms.illumination * 100)}。`
        );
      } else {
        const sc = this.scaleController.currentScale;
        this.ttsController.speak(`${sc.id}，${sc.name}，尺度範圍${sc.spanText}。${sc.description}`);
      }
    });

    // 初始化設定抽屜內控制項（含 Edge TTS 語音與聲調切換）
    this.hudManager.initSettingsDrawer(
      document.getElementById('settings-content'),
      {
        onCorridorChange: (v) => this.toggleCorridorScale(v, true),
        onConLinesChange: (v) => {
          this.constellationEngine.showLines = v;
        },
        onConArtChange: (v) => {
          this.constellationEngine.showArt = v;
        },
        onDeepSkyChange: (v) => {
          this.deepSkyEngine.showDeepSky = v;
        },
        onLabelsChange: (v) => {
          this.constellationEngine.showLabels = v;
        },
        onEclipticChange: (v) => {
          this.groundEngine.showEclipticGrid = v;
        },
        onEquatorChange: (v) => {
          this.groundEngine.showEquatorialGrid = v;
        },
        onAtmoChange: (v) => {
          this.groundEngine.showAtmosphere = v;
        },
        onLatitudeChange: (lat) => this.setObserverLatitude(lat),
        onJumpPlanetCutaway: (pid) => {
          toggleSettings(true);
          this.focusPlanetWithCutaway(pid, true);
        },
        onJumpConstellation: (conId) => {
          toggleSettings(true);
          const con = CONSTELLATIONS_DATA.find((c) => c.id === conId);
          if (con) {
            this.constellationEngine.setFocusedConstellation(conId);
            this.#aimAtConstellation(con);
            this.infoCard.showConstellation(con, null);
          }
        },
      },
      this.ttsController
    );
  }

  #syncGyroButtons(active) {
    document.getElementById('btn-gyro-toggle')?.classList.toggle('active', active);
    document.getElementById('btn-ground-gyro')?.classList.toggle('active', active);
  }

  #syncGroundBarOffset() {
    const topHud = document.getElementById('top-hud');
    const groundBar = document.getElementById('ground-bar');
    if (topHud && groundBar && !groundBar.classList.contains('hidden')) {
      const rect = topHud.getBoundingClientRect();
      groundBar.style.top = `${Math.round(rect.bottom + 8)}px`;
    }
  }

  setObserverLatitude(latDeg) {
    this.groundEngine.setLatitude(latDeg);
    const latReadout = document.getElementById('lat-readout');
    const latSlider = document.getElementById('lat-slider');
    const settingsLatSlider = document.getElementById('settings-lat-slider');
    const scaleReadoutEl = document.getElementById('scale-readout');

    const ns = latDeg >= 0 ? '北緯' : '南緯';
    const absLat = Math.abs(latDeg).toFixed(1);
    let locHint = '';
    if (Math.abs(latDeg - 23.7) < 2.2) locHint = '（台灣）';
    else if (Math.abs(latDeg) < 1.5) locHint = '（赤道）';
    else if (latDeg > 85) locHint = '（北極點）';
    else if (latDeg < -85) locHint = '（南極點）';

    if (latReadout) latReadout.textContent = `📍 ${ns} ${absLat}°${locHint}`;
    if (this.cameraRig.mode === 'ground' && scaleReadoutEl) {
      scaleReadoutEl.textContent = `地面觀星 · ${ns} ${absLat}°`;
    }
    if (latSlider && document.activeElement !== latSlider) latSlider.value = String(latDeg);
    if (settingsLatSlider && document.activeElement !== settingsLatSlider) {
      settingsLatSlider.value = String(latDeg);
    }
  }

  switchObservatoryMode(targetMode) {
    const btnSpace = document.getElementById('btn-mode-space');
    const btnGround = document.getElementById('btn-mode-ground');
    const btnGyroTop = document.getElementById('btn-gyro-toggle');
    const groundBar = document.getElementById('ground-bar');
    const scaleDockRow = document.getElementById('scale-dock-row');
    const scaleReadoutEl = document.getElementById('scale-readout');

    const earthObj = this.solarEngine.getBodyObject('earth');
    const earthWorldPos = new THREE.Vector3();
    if (earthObj) earthObj.getWorldPosition(earthWorldPos);

    if (targetMode === 'ground') {
      if (this.constellationEngine.isParallaxEnabled()) {
        this.toggleParallax(false, false);
      }
      if (this.solarEngine.isCorridorScale()) {
        this.toggleCorridorScale(false, false);
      }
      this.solarEngine.setCutaway(null, false);
      this.infoCard.hide();

      btnGround?.classList.add('active');
      btnSpace?.classList.remove('active');
      btnGyroTop?.classList.remove('hidden');
      scaleDockRow?.classList.add('hidden');

      const ns = this.groundEngine.latitudeDeg >= 0 ? '北緯' : '南緯';
      if (scaleReadoutEl) {
        scaleReadoutEl.textContent = `地面觀星 · ${ns} ${Math.abs(this.groundEngine.latitudeDeg).toFixed(1)}°`;
      }

      this.cameraRig.setMode('ground', {
        earthWorldPos,
        onArriveGround: () => {
          this.groundEngine.setActive(true);
          groundBar?.classList.remove('hidden');
          this.#syncGroundBarOffset();
        },
      });
    } else {
      if (this.gyroController.enabled) {
        this.gyroController.disable();
      }
      this.groundEngine.setActive(false);
      groundBar?.classList.add('hidden');
      btnGyroTop?.classList.add('hidden');
      scaleDockRow?.classList.remove('hidden');
      btnSpace?.classList.add('active');
      btnGround?.classList.remove('active');

      if (this.timeController.timeSpeed > 3600) {
        this.timeController.setSpeed(1);
      }

      this.scaleController.setLogScale(3.5, false);
      if (scaleReadoutEl) {
        scaleReadoutEl.textContent = `${this.scaleController.currentScale.id} · ${this.scaleController.currentScale.name}`;
      }
      this.cameraRig.setMode('space', {
        earthWorldPos,
        position: new THREE.Vector3(0, 36, 76),
        target: new THREE.Vector3(0, 0, 0),
      });
    }
  }

  toggleCorridorScale(enable, flyCamera = true) {
    const btnCorridor = document.getElementById('btn-corridor-toggle');
    if (enable && this.cameraRig.mode === 'ground') {
      this.switchObservatoryMode('space');
    }
    if (enable && this.constellationEngine.isParallaxEnabled()) {
      this.toggleParallax(false, false);
    }

    this.solarEngine.setScaleMode(enable ? 'corridor' : 'educational');
    btnCorridor?.classList.toggle('active', enable);

    const chk = document.getElementById('chk-corridor-mode');
    if (chk) chk.checked = enable;

    if (enable) {
      this.solarEngine.setCutaway(null, false);
      this.scaleController.setLogScale(3.65, false);
      if (flyCamera) {
        this.cameraRig.flyTo(new THREE.Vector3(18, 16, 36), new THREE.Vector3(16, 0, 0), {
          durationSec: 1.2,
          fov: 52,
          trackObject: null,
        });
      }
      this.infoCard.showCorridorOverview();
    } else if (flyCamera) {
      this.scaleController.setLogScale(3.5, false);
      this.cameraRig.flyToLevel(4);
    }
  }

  toggleParallax(enable, flyCamera = true) {
    const btnParallax = document.getElementById('btn-parallax-toggle');
    if (enable && this.cameraRig.mode === 'ground') {
      this.switchObservatoryMode('space');
    }
    if (enable && this.solarEngine.isCorridorScale()) {
      this.toggleCorridorScale(false, false);
    }

    this.constellationEngine.setParallax(enable);
    btnParallax?.classList.toggle('active', enable);

    if (enable) {
      this.scaleController.setLogScale(2.85, false);
      if (flyCamera) {
        const pose = this.constellationEngine.getParallaxCameraPose(
          this.constellationEngine.focusedConId
        );
        this.cameraRig.flyTo(pose.position, pose.target, {
          durationSec: 1.35,
          fov: 52,
          trackObject: null,
        });
      }
      const conData = CONSTELLATIONS_DATA.find(
        (c) => c.id === this.constellationEngine.focusedConId
      );
      if (conData) {
        this.infoCard.showConstellation(conData, null);
      }
    } else if (flyCamera) {
      this.scaleController.setLogScale(3.5, false);
      this.cameraRig.flyToLevel(4);
    }
  }

  focusPlanetWithCutaway(bodyId, enableCutaway = true) {
    if (this.cameraRig.mode === 'ground') {
      this.switchObservatoryMode('space');
    }
    if (this.solarEngine.isCorridorScale()) {
      this.toggleCorridorScale(false, false);
    }
    if (this.constellationEngine.isParallaxEnabled()) {
      this.toggleParallax(false, false);
    }

    this.selectedBodyId = bodyId;
    const obj = this.solarEngine.getBodyObject(bodyId);
    const data = this.solarEngine.getBodyData(bodyId);
    if (!obj || !data) return;

    this.solarEngine.setCutaway(bodyId, enableCutaway);
    this.scaleController.setLogScale(5.55, false);

    const wp = new THREE.Vector3();
    obj.getWorldPosition(wp);
    const dist = Math.max(1.65, data.visualRadius * 3.5);
    const camPos = wp.clone().add(new THREE.Vector3(-dist * 0.62, dist * 0.36, dist * 0.72));
    this.cameraRig.controls.minDistance = Math.max(0.45, data.visualRadius * 1.35);
    this.cameraRig.flyTo(camPos, wp, {
      durationSec: 1.2,
      fov: 46,
      trackObject: obj,
    });

    this.infoCard.showPlanet(data, 'phys');
  }

  #jumpToCorridorPlanet(pid) {
    const obj = this.solarEngine.getBodyObject(pid);
    if (!obj) return;
    const wp = new THREE.Vector3();
    obj.getWorldPosition(wp);
    this.cameraRig.flyTo(wp.clone().add(new THREE.Vector3(0, 3.2, 8.2)), wp, {
      durationSec: 1.0,
      trackObject: obj,
    });
  }

  #aimAtStar(con, star) {
    this.constellationEngine.setFocusedConstellation(con.id);
    const rec = this.constellationEngine.starMap.get(star.id);
    if (!rec) return;
    const starWorld = rec.currentPos.clone().applyMatrix4(this.constellationEngine.group.matrixWorld);
    this.#aimCameraAtSkyPoint(starWorld);
  }

  #aimAtConstellation(con) {
    const entry = this.constellationEngine.constellationMap.get(con.id);
    if (!entry) return;
    const worldPos = entry.sphereCenter.clone().applyMatrix4(this.constellationEngine.group.matrixWorld);
    this.#aimCameraAtSkyPoint(worldPos);
  }

  #aimAtDeepSky(dso) {
    const rec = this.deepSkyEngine.dsoRecords.find((r) => r.dso.id === dso.id);
    if (!rec) return;
    const wp = new THREE.Vector3();
    rec.sprite.getWorldPosition(wp);
    this.#aimCameraAtSkyPoint(wp);
  }

  #aimCameraAtSkyPoint(worldPoint) {
    if (this.cameraRig.mode === 'ground') {
      if (this.gyroController.enabled) this.gyroController.disable();
      const eye = new THREE.Vector3(0, 2.0, 0);
      const dir = worldPoint.clone().sub(eye).normalize();
      const camPos = eye.clone().addScaledVector(dir, -0.07);
      this.cameraRig.flyTo(camPos, eye, { durationSec: 0.85, fov: 50 });
    } else if (this.constellationEngine.isParallaxEnabled()) {
      const camPos = worldPoint.clone().add(new THREE.Vector3(35, 18, 45));
      this.cameraRig.flyTo(camPos, worldPoint, { durationSec: 1.05, trackObject: null });
    } else {
      // 太空模式下由內向外仰望該天區方向
      const dir = worldPoint.clone().normalize();
      const camPos = dir.clone().multiplyScalar(-52).add(new THREE.Vector3(0, 14, 0));
      this.cameraRig.flyTo(camPos, dir.clone().multiplyScalar(120), {
        durationSec: 1.05,
        fov: 52,
        trackObject: null,
      });
    }
  }

  applyPreset(key) {
    document.getElementById('presets-panel')?.classList.add('hidden');
    document.getElementById('btn-presets-toggle')?.classList.remove('active');

    if (key === 'web') {
      if (this.cameraRig.mode === 'ground') this.switchObservatoryMode('space');
      this.toggleParallax(false, false);
      this.toggleCorridorScale(false, false);
      this.scaleController.jumpToLevel(1);
      this.cameraRig.flyToLevel(1);
    } else if (key === 'mw') {
      if (this.cameraRig.mode === 'ground') this.switchObservatoryMode('space');
      this.toggleParallax(false, false);
      this.toggleCorridorScale(false, false);
      this.scaleController.jumpToLevel(2);
      this.cameraRig.flyToLevel(2);
    } else if (key === 'corridor') {
      this.toggleCorridorScale(true, true);
    } else if (key === 'tonight') {
      const tonight = new Date(this.timeController.simDate);
      tonight.setHours(20, 30, 0, 0);
      this.timeController.setDate(tonight, true);
      this.setObserverLatitude(23.7);
      this.switchObservatoryMode('ground');
    } else if (key === 'ori3d') {
      this.constellationEngine.setFocusedConstellation('Ori');
      this.toggleParallax(true, true);
    } else if (key === 'earth_cut') {
      this.focusPlanetWithCutaway('earth', true);
    } else if (key === 'saturn') {
      this.focusPlanetWithCutaway('saturn', false);
    }
  }

  /**
   * 擷取完整場景書籤狀態（供 localStorage 與匯出 JSON 使用）
   */
  captureSceneState() {
    return {
      mode: this.cameraRig.mode,
      cameraPos: this.camera.position.toArray(),
      cameraTarget: this.cameraRig.controls.target.toArray(),
      fov: this.camera.fov,
      logScale: this.scaleController.logScale,
      scaleMode: this.solarEngine.scaleMode,
      parallax: this.constellationEngine.isParallaxEnabled(),
      focusedConId: this.constellationEngine.focusedConId,
      cutawayBodyId: this.solarEngine.cutawayBodyId,
      selectedBodyId: this.selectedBodyId,
      latitudeDeg: this.groundEngine.latitudeDeg,
      time: this.timeController.getState(),
      layers: {
        conLines: this.constellationEngine.showLines,
        conArt: this.constellationEngine.showArt,
        deepSky: this.deepSkyEngine.showDeepSky,
        labels: this.constellationEngine.showLabels,
        ecliptic: this.groundEngine.showEclipticGrid,
        equator: this.groundEngine.showEquatorialGrid,
        atmosphere: this.groundEngine.showAtmosphere,
      },
    };
  }

  /**
   * 還原完整場景書籤狀態
   */
  applySceneState(state) {
    if (!state) return;

    this.timeController.restoreState(state.time);
    if (typeof state.latitudeDeg === 'number') {
      this.setObserverLatitude(state.latitudeDeg);
    }
    if (state.focusedConId) {
      this.constellationEngine.setFocusedConstellation(state.focusedConId);
    }
    if (state.selectedBodyId) {
      this.selectedBodyId = state.selectedBodyId;
    }

    if (state.layers) {
      this.constellationEngine.showLines = state.layers.conLines ?? true;
      this.constellationEngine.showArt = state.layers.conArt ?? true;
      this.deepSkyEngine.showDeepSky = state.layers.deepSky ?? true;
      this.constellationEngine.showLabels = state.layers.labels ?? true;
      this.groundEngine.showEclipticGrid = state.layers.ecliptic ?? true;
      this.groundEngine.showEquatorialGrid = state.layers.equator ?? true;
      this.groundEngine.showAtmosphere = state.layers.atmosphere ?? true;
    }

    if (state.mode === 'ground') {
      this.groundEngine.setActive(true);
      this.cameraRig.mode = 'ground';
      this.cameraRig.controls.enablePan = false;
      this.cameraRig.controls.enableZoom = false;
      this.cameraRig.controls.minDistance = 0.06;
      this.cameraRig.controls.maxDistance = 0.08;
      this.cameraRig.controls.rotateSpeed = -0.45;
      document.getElementById('btn-mode-ground')?.classList.add('active');
      document.getElementById('btn-mode-space')?.classList.remove('active');
      document.getElementById('btn-gyro-toggle')?.classList.remove('hidden');
      document.getElementById('ground-bar')?.classList.remove('hidden');
      document.getElementById('scale-dock-row')?.classList.add('hidden');
      this.#syncGroundBarOffset();
    } else {
      if (this.gyroController.enabled) this.gyroController.disable();
      this.groundEngine.setActive(false);
      this.cameraRig.mode = 'space';
      this.cameraRig.controls.enablePan = true;
      this.cameraRig.controls.enableZoom = true;
      this.cameraRig.controls.minDistance = 0.45;
      this.cameraRig.controls.maxDistance = 680;
      this.cameraRig.controls.rotateSpeed = 0.72;
      document.getElementById('btn-mode-space')?.classList.add('active');
      document.getElementById('btn-mode-ground')?.classList.remove('active');
      document.getElementById('btn-gyro-toggle')?.classList.add('hidden');
      document.getElementById('ground-bar')?.classList.add('hidden');
      document.getElementById('scale-dock-row')?.classList.remove('hidden');
    }

    this.solarEngine.setScaleMode(state.scaleMode || 'educational');
    document.getElementById('btn-corridor-toggle')?.classList.toggle('active', state.scaleMode === 'corridor');

    this.constellationEngine.setParallax(Boolean(state.parallax));
    document.getElementById('btn-parallax-toggle')?.classList.toggle('active', Boolean(state.parallax));

    this.solarEngine.setCutaway(state.cutawayBodyId || null, Boolean(state.cutawayBodyId));

    if (typeof state.logScale === 'number') {
      this.scaleController.setLogScale(state.logScale, true);
    }

    if (Array.isArray(state.cameraPos) && Array.isArray(state.cameraTarget)) {
      this.cameraRig.flyTo(
        new THREE.Vector3().fromArray(state.cameraPos),
        new THREE.Vector3().fromArray(state.cameraTarget),
        {
          durationSec: 0.95,
          fov: state.fov || 54,
          trackObject: state.cutawayBodyId ? this.solarEngine.getBodyObject(state.cutawayBodyId) : null,
        }
      );
    }
  }

  #initPointerPicking() {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      this.pointerDownPos.set(e.clientX, e.clientY);
    });

    dom.addEventListener('pointerup', (e) => {
      const moveDist = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y
      );
      if (moveDist > 6) return;

      const ndc = new THREE.Vector2(
        (e.clientX / window.innerWidth) * 2 - 1,
        -(e.clientY / window.innerHeight) * 2 + 1
      );
      this.raycaster.setFromCamera(ndc, this.camera);

      // 1. 太空模式下優先檢查行星點選
      if (this.cameraRig.mode === 'space') {
        const planetHit = this.solarEngine.pick(this.raycaster);
        if (planetHit) {
          this.selectedBodyId = planetHit.body.id;
          if (!this.solarEngine.isCorridorScale()) {
            this.scaleController.setLogScale(5.5, false);
            this.cameraRig.focusOnObject(planetHit.mesh, planetHit.body.visualRadius, 1.15);
          }
          this.infoCard.showPlanet(
            planetHit.body,
            this.solarEngine.isCorridorScale() ? 'scale' : 'phys'
          );
          return;
        }
      }

      // 2. 深空星雲與星團
      const dsoHit = this.deepSkyEngine.pick(this.raycaster);
      if (dsoHit) {
        this.infoCard.showDeepSky(dsoHit.dso);
        return;
      }

      // 3. 亮星與星座
      const starHit = this.constellationEngine.pick(this.raycaster);
      if (starHit && starHit.constellation) {
        this.constellationEngine.setFocusedConstellation(starHit.constellation.id);
        this.infoCard.showConstellation(starHit.constellation, starHit.star);
      }
    });
  }

  #onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.#syncGroundBarOffset();
  }

  #animate() {
    requestAnimationFrame(() => this.#animate());
    const dt = Math.min(0.05, this.clock.getDelta());

    this.timeController.update(dt);

    const isGround = this.cameraRig.mode === 'ground';
    this.scaleController.update(dt);
    this.gyroController.update(dt);
    this.cameraRig.update(dt);

    this.cosmicEngine.update(this.scaleController, dt, isGround);
    this.solarEngine.update(this.scaleController, dt, isGround);
    this.groundEngine.updateSky(this.timeController.simDate, this.solarEngine, dt);
    this.constellationEngine.update(dt, this.scaleController, isGround);
    this.deepSkyEngine.update(dt, this.scaleController, isGround);

    if (isGround && this.solarEngine.moonState) {
      const moonEl = document.getElementById('moon-readout');
      if (moonEl) {
        const ms = this.solarEngine.moonState;
        moonEl.textContent = `🌙 ${ms.phaseName}（亮面 ${Math.round(ms.illumination * 100)}%）`;
      }
    }

    const rawLabels = isGround
      ? [
          ...this.groundEngine.getActiveLabels(),
          ...this.constellationEngine.getActiveLabels().filter((l) => l.worldPos.y > -2),
          ...this.deepSkyEngine.getActiveLabels().filter((l) => l.worldPos.y > 0),
        ]
      : [
          ...this.cosmicEngine.getActiveLabels(this.scaleController),
          ...this.solarEngine.getActiveLabels(this.scaleController),
          ...this.constellationEngine.getActiveLabels(),
          ...this.deepSkyEngine.getActiveLabels(),
        ];

    this.hudManager.updateLabels(rawLabels, this.camera, isGround);
    this.composer.render();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.cosmosApp = new CosmosApp();
});
