import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SCALES } from '../data/scales.js';

/**
 * 攝影機控制系統（CameraRig）
 * 支援：
 * 1. 鏡頭平滑飛躍（Fly-to，含三次方緩動與視場角 FOV 插值）
 * 2. 動態目標追蹤（Target Tracking：持續跟隨移動中的行星，保留使用者自由環繞旋轉）
 * 3. 太空自由視角 <-> 地面觀星視角平滑飛入地球／飛出地球過渡，地面模式支援 FOV 望遠鏡縮放
 */
export class CameraRig {
  constructor(camera, domElement, scaleController = null) {
    this.camera = camera;
    this.domElement = domElement;
    this.scaleController = scaleController;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.9;
    this.controls.panSpeed = 0.65;
    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 680;

    this.mode = 'space'; // 'space' | 'ground'
    this.transition = null;

    this.trackedObject = null;
    this.trackedLastPos = new THREE.Vector3();
    this.hasTrackedPos = false;

    this._tmpVec = new THREE.Vector3();
    this._deltaVec = new THREE.Vector3();

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        if (this.mode === 'ground') {
          // 地面觀星模式下滾輪模擬雙筒望遠鏡視場縮放 (FOV 22° ~ 85°)
          e.preventDefault();
          this.camera.fov = THREE.MathUtils.clamp(
            this.camera.fov + (e.deltaY > 0 ? 3.2 : -3.2),
            22,
            85
          );
          this.camera.updateProjectionMatrix();
          return;
        }
        if (!this.scaleController || this.trackedObject) return;
        const dist = this.camera.position.distanceTo(this.controls.target);
        if (e.deltaY > 0 && dist > 115) {
          this.scaleController.nudgeLogScale(-0.18);
        } else if (e.deltaY < 0 && dist < 24) {
          this.scaleController.nudgeLogScale(0.18);
        }
      },
      { passive: false }
    );
  }

  setTrackedObject(object3D) {
    this.trackedObject = object3D || null;
    if (this.trackedObject) {
      this.trackedObject.getWorldPosition(this.trackedLastPos);
      this.hasTrackedPos = true;
    } else {
      this.hasTrackedPos = false;
    }
  }

  flyTo(position, target, options = {}) {
    const {
      durationSec = 1.25,
      fov = this.camera.fov,
      trackObject = undefined,
      onComplete = null,
    } = typeof options === 'number' ? { durationSec: options } : options;

    if (trackObject !== undefined) {
      this.setTrackedObject(trackObject);
    }

    const endTarget = target.clone();
    const endPos = position.clone();

    this.transition = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      offsetFromTarget: endPos.clone().sub(endTarget),
      startFov: this.camera.fov,
      endFov: fov,
      elapsed: 0,
      duration: Math.max(0.15, durationSec),
      onComplete,
    };
  }

  focusOnObject(object3D, radius = 1.0, durationSec = 1.2) {
    if (!object3D) return;
    const worldTarget = new THREE.Vector3();
    object3D.getWorldPosition(worldTarget);

    const viewDir = this.camera.position.clone().sub(this.controls.target);
    if (viewDir.lengthSq() < 0.001) {
      viewDir.set(0.45, 0.35, 0.85);
    }
    viewDir.normalize();
    viewDir.y = THREE.MathUtils.clamp(viewDir.y, 0.18, 0.52);
    viewDir.normalize();

    const idealDist = Math.max(1.5, radius * 3.8);
    const destPos = worldTarget.clone().addScaledVector(viewDir, idealDist);

    this.controls.minDistance = Math.max(0.45, radius * 1.4);
    this.controls.maxDistance = 680;
    this.flyTo(destPos, worldTarget, {
      durationSec,
      fov: 48,
      trackObject: object3D,
    });
  }

  flyToLevel(level, helpers = {}) {
    const scaleInfo = SCALES.find((s) => s.level === level) || SCALES[3];
    if (this.mode === 'ground') return;

    if (level === 6 && helpers.focusPlanetObj) {
      this.focusOnObject(helpers.focusPlanetObj, helpers.focusPlanetRadius || 1.0, 1.25);
      return;
    }

    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 680;

    const presets = {
      1: { pos: new THREE.Vector3(0, 78, 175), target: new THREE.Vector3(0, 0, 0), fov: 56 },
      2: { pos: new THREE.Vector3(18, 72, 112), target: new THREE.Vector3(0, 0, 0), fov: 54 },
      3: { pos: new THREE.Vector3(-24, 52, 98), target: new THREE.Vector3(0, 0, 0), fov: 54 },
      4: { pos: new THREE.Vector3(0, 38, 78), target: new THREE.Vector3(0, 0, 0), fov: 52 },
      5: { pos: new THREE.Vector3(0, 18, 34), target: new THREE.Vector3(0, 0, 0), fov: 50 },
    };

    const p = presets[level] || {
      pos: new THREE.Vector3(0, scaleInfo.cameraDist * 0.45, scaleInfo.cameraDist),
      target: new THREE.Vector3(0, 0, 0),
      fov: 54,
    };

    this.flyTo(p.pos, p.target, {
      durationSec: 1.15,
      fov: p.fov,
      trackObject: null,
    });
  }

  /**
   * 在「太空自由視角」與「地面觀星模式」間平滑飛躍切換
   * @param {'space'|'ground'} mode
   * @param {object} options { earthWorldPos, onArriveGround }
   */
  setMode(mode, options = {}) {
    if (mode === 'ground') {
      this.setTrackedObject(null);
      // 先平滑飛向地球位置（若有提供），抵達後切入第一人稱地面觀星穹頂！
      const earthPos = options.earthWorldPos ? options.earthWorldPos.clone() : new THREE.Vector3(0, 0, 0);
      const approachPos = earthPos.clone().add(new THREE.Vector3(0, 1.2, 2.6));

      this.flyTo(approachPos, earthPos, {
        durationSec: 0.72,
        fov: 62,
        trackObject: null,
        onComplete: () => {
          this.mode = 'ground';
          this.controls.enablePan = false;
          this.controls.enableZoom = false; // 改由 wheel 事件無段調整 FOV
          this.controls.minDistance = 0.06;
          this.controls.maxDistance = 0.08;
          this.controls.rotateSpeed = -0.45; // 內部仰望天球直覺環視

          // 觀測者站立於地心天球中心 (0, 2.0, 0)，預設朝向北方偏高仰望北極星與拱極星空（或可自由環視 360°）
          const eyeCenter = new THREE.Vector3(0, 2.0, 0);
          const camBehind = new THREE.Vector3(0, 1.97, 0.07); // 看向 (0, +0.03, -0.07) => 北方仰角 ~23°！
          this.camera.position.copy(camBehind);
          this.controls.target.copy(eyeCenter);
          this.camera.fov = 66;
          this.camera.updateProjectionMatrix();
          this.controls.update();
          if (typeof options.onArriveGround === 'function') {
            options.onArriveGround();
          }
        },
      });
    } else {
      // 從地球表面一鍵飛出回到太空自由視角！
      const wasGround = this.mode === 'ground';
      this.mode = 'space';
      this.controls.enablePan = true;
      this.controls.enableZoom = true;
      this.controls.minDistance = 0.8;
      this.controls.maxDistance = 680;
      this.controls.rotateSpeed = 0.72;

      if (wasGround && options.earthWorldPos) {
        this.camera.position.copy(options.earthWorldPos).add(new THREE.Vector3(0, 1.2, 2.2));
        this.controls.target.copy(options.earthWorldPos);
      }

      const destPos = options.position || new THREE.Vector3(0, 36, 76);
      const destTarget = options.target || new THREE.Vector3(0, 0, 0);
      this.flyTo(destPos, destTarget, {
        durationSec: 1.2,
        fov: 54,
        trackObject: null,
      });
    }
  }

  /**
   * 地面觀星模式下快速轉向指定方位角 (azDeg: 0=北, 90=東, 180=南, 270=西) 與仰角 (altDeg)
   */
  lookAtAzAlt(azDeg, altDeg = 25) {
    if (this.mode !== 'ground') return;
    const az = THREE.MathUtils.degToRad(azDeg);
    const alt = THREE.MathUtils.degToRad(altDeg);
    const dir = new THREE.Vector3(
      Math.cos(alt) * Math.sin(az),
      Math.sin(alt),
      -Math.cos(alt) * Math.cos(az)
    ).normalize();
    const eyeCenter = new THREE.Vector3(0, 2.0, 0);
    // OrbitControls 鏡頭朝向 = target - position，故 position = target - dir * 0.07
    const camPos = eyeCenter.clone().addScaledVector(dir, -0.07);
    this.flyTo(camPos, eyeCenter, { durationSec: 0.75, fov: this.camera.fov });
  }

  update(dt) {
    if (this.trackedObject && this.mode === 'space') {
      this.trackedObject.getWorldPosition(this._tmpVec);
      if (this.hasTrackedPos) {
        this._deltaVec.subVectors(this._tmpVec, this.trackedLastPos);
        if (!this.transition) {
          this.camera.position.add(this._deltaVec);
          this.controls.target.add(this._deltaVec);
        } else {
          this.transition.endTarget.copy(this._tmpVec);
          this.transition.endPos.copy(this._tmpVec).add(this.transition.offsetFromTarget);
        }
      }
      this.trackedLastPos.copy(this._tmpVec);
      this.hasTrackedPos = true;
    }

    if (this.transition) {
      this.transition.elapsed += dt;
      const t = Math.min(1, this.transition.elapsed / this.transition.duration);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      this.camera.position.lerpVectors(this.transition.startPos, this.transition.endPos, ease);
      this.controls.target.lerpVectors(this.transition.startTarget, this.transition.endTarget, ease);

      if (Math.abs(this.transition.endFov - this.transition.startFov) > 0.05) {
        this.camera.fov = THREE.MathUtils.lerp(this.transition.startFov, this.transition.endFov, ease);
        this.camera.updateProjectionMatrix();
      }

      if (t >= 1) {
        const doneCb = this.transition.onComplete;
        this.transition = null;
        if (typeof doneCb === 'function') doneCb();
      }
    }

    this.controls.update();
  }
}
