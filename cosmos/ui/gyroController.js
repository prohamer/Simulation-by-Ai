import * as THREE from 'three';

/**
 * GyroController：整合行動裝置與平板 `DeviceOrientationEvent` AR 陀螺儀舉起觀星
 * - 完整支援 iOS 13+ Safari `DeviceOrientationEvent.requestPermission()` 使用者點擊授權流程
 * - 支援 Android `deviceorientationabsolute` / 標準 `deviceorientation` 四元數姿態解算（含橫向/直向螢幕旋轉補償）
 * - 當裝置無實體陀螺儀（如桌機瀏覽器）或使用者拒絕授權時，自動優雅降級為觸控/滑鼠環視並提示使用者
 */
export class GyroController {
  constructor(cameraRig, onToast) {
    this.cameraRig = cameraRig;
    this.onToast = onToast;

    this.enabled = false;
    this.hasSensorData = false;
    this.sensorCheckTimer = null;

    this.alpha = 0;
    this.beta = 0;
    this.gamma = 0;
    this.webkitHeading = null;
    this.screenOrientRad = 0;

    // W3C DeviceOrientation 轉 Three.js 世界地平座標系輔助物件
    this._zee = new THREE.Vector3(0, 0, 1);
    this._euler = new THREE.Euler();
    this._q0 = new THREE.Quaternion();
    this._q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)); // -PI/2 around X
    this._targetQuat = new THREE.Quaternion();
    this._smoothQuat = new THREE.Quaternion();
    this._forwardDir = new THREE.Vector3();

    this._onDeviceOrientation = this.#handleOrientation.bind(this);
    this._onScreenOrientation = this.#updateScreenOrientation.bind(this);
  }

  /**
   * 切換 AR 陀螺儀模式（必須由使用者點擊按鈕直接觸發以符合 iOS Safari 手勢規範）
   */
  async toggle() {
    if (this.enabled) {
      this.disable();
      this.onToast?.('已關閉 AR 陀螺儀，恢復觸控／滑鼠拖曳環視');
      return false;
    }
    return await this.enable();
  }

  async enable() {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      this.disable();
      this.onToast?.('目前瀏覽器不支援方向感測器，已自動使用觸控／滑鼠環視');
      return false;
    }

    // iOS 13+ Safari 專屬權限請求流程
    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const permState = await window.DeviceOrientationEvent.requestPermission();
        if (permState !== 'granted') {
          this.disable();
          this.onToast?.('未授予陀螺儀方向權限，已自動降級為觸控環視模式');
          return false;
        }
      } catch (err) {
        this.disable();
        this.onToast?.('無法取得 iOS 陀螺儀授權（需 HTTPS 或使用者允許），已降級為觸控環視');
        return false;
      }
    }

    this.hasSensorData = false;
    this.#updateScreenOrientation();

    window.addEventListener('deviceorientationabsolute', this._onDeviceOrientation, true);
    window.addEventListener('deviceorientation', this._onDeviceOrientation, true);
    window.addEventListener('orientationchange', this._onScreenOrientation, false);
    screen.orientation?.addEventListener?.('change', this._onScreenOrientation);

    this.enabled = true;

    // 偵測 1.1 秒內是否收到有效感測器數值（桌機或無陀螺儀平板會收到 null 或完全不觸發）
    clearTimeout(this.sensorCheckTimer);
    this.sensorCheckTimer = setTimeout(() => {
      if (this.enabled && !this.hasSensorData) {
        this.disable();
        this.onToast?.('此裝置未偵測到陀螺儀訊號，已自動降級為觸控／滑鼠環視');
      }
    }, 1100);

    this.onToast?.('🧭 已啟動 AR 陀螺儀觀星：請舉起平板或手機對準天空環視！');
    return true;
  }

  disable() {
    this.enabled = false;
    this.hasSensorData = false;
    clearTimeout(this.sensorCheckTimer);

    window.removeEventListener('deviceorientationabsolute', this._onDeviceOrientation, true);
    window.removeEventListener('deviceorientation', this._onDeviceOrientation, true);
    window.removeEventListener('orientationchange', this._onScreenOrientation, false);
    screen.orientation?.removeEventListener?.('change', this._onScreenOrientation);

    if (this.cameraRig && this.cameraRig.mode === 'ground') {
      this.cameraRig.controls.enabled = true;
    }
    this.onStateSync?.(false);
  }

  #updateScreenOrientation() {
    const angle =
      (screen.orientation && typeof screen.orientation.angle === 'number'
        ? screen.orientation.angle
        : window.orientation) || 0;
    this.screenOrientRad = THREE.MathUtils.degToRad(angle);
  }

  #handleOrientation(event) {
    if (event.alpha === null && event.beta === null && event.gamma === null) {
      return;
    }
    this.hasSensorData = true;

    // 若 iOS 提供磁北羅盤方位角 webkitCompassHeading，轉換為右手系 alpha
    if (typeof event.webkitCompassHeading === 'number' && !Number.isNaN(event.webkitCompassHeading)) {
      this.alpha = THREE.MathUtils.degToRad(360 - event.webkitCompassHeading);
    } else {
      this.alpha = THREE.MathUtils.degToRad(event.alpha || 0);
    }
    this.beta = THREE.MathUtils.degToRad(event.beta || 0);
    this.gamma = THREE.MathUtils.degToRad(event.gamma || 0);
  }

  /**
   * 每幀更新：當處於地面模式且收到有效陀螺儀姿態時，平滑驅動觀測鏡頭朝向
   */
  update(dt) {
    if (!this.enabled || !this.hasSensorData || this.cameraRig.mode !== 'ground') {
      return;
    }

    // 暫停 OrbitControls 手勢干擾，改由陀螺儀平滑驅動鏡頭視線
    this.cameraRig.controls.enabled = false;

    this._euler.set(this.beta, this.alpha, -this.gamma, 'YXZ');
    this._targetQuat.setFromEuler(this._euler);
    this._targetQuat.multiply(this._q1);
    this._targetQuat.multiply(this._q0.setFromAxisAngle(this._zee, -this.screenOrientRad));

    this._smoothQuat.slerp(this._targetQuat, Math.min(1, dt * 10.0));

    // 將四元數轉為視線方向並設定在觀測者眼睛中心 (0, 2.0, 0)
    this._forwardDir.set(0, 0, -1).applyQuaternion(this._smoothQuat).normalize();
    const eyeCenter = new THREE.Vector3(0, 2.0, 0);
    this.cameraRig.camera.position.copy(eyeCenter).addScaledVector(this._forwardDir, -0.07);
    this.cameraRig.camera.lookAt(eyeCenter.clone().add(this._forwardDir));
  }
}
