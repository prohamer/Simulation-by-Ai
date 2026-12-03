import { SCALES, getScaleByLog } from '../data/scales.js';

/**
 * 對數尺度控制器（L1 ~ L6 六層尺度滑桿平滑過渡與分層透明度混合）
 * logScale 範圍：0.00 (L1 宇宙網) ~ 5.99 (L6 行星特寫)
 */
export class ScaleController {
  constructor(initialLog = 3.5) {
    this.minLog = 0.0;
    this.maxLog = 5.99;
    this.logScale = this.#clamp(initialLog);
    this.targetLogScale = this.logScale;
    this.currentScale = getScaleByLog(this.logScale);
    this.damping = 5.5;
    this.listeners = new Set();
    this.levelListeners = new Set();
  }

  #clamp(v) {
    return Math.max(this.minLog, Math.min(this.maxLog, Number.isFinite(v) ? v : 3.5));
  }

  /**
   * 設定目標對數尺度
   * @param {number} val 0.0 ~ 5.99
   * @param {boolean} immediate 是否立即跳轉不經阻尼平滑
   */
  setLogScale(val, immediate = false) {
    const clamped = this.#clamp(val);
    this.targetLogScale = clamped;
    if (immediate) {
      const prevLevel = this.currentScale.level;
      this.logScale = clamped;
      this.currentScale = getScaleByLog(clamped);
      this.emit();
      if (prevLevel !== this.currentScale.level) {
        this.#emitLevelChange(prevLevel, this.currentScale.level);
      }
    }
  }

  /**
   * 依增量微調對數尺度（例如滾輪縮放跨層級）
   */
  nudgeLogScale(delta) {
    this.setLogScale(this.targetLogScale + delta, false);
  }

  /**
   * 跳轉至指定層級 L1 ~ L6 (level = 1..6)
   */
  jumpToLevel(level) {
    const target = SCALES.find((s) => s.level === level);
    if (target) {
      this.setLogScale(target.defaultLog, false);
    }
    return target || null;
  }

  /**
   * 每幀平滑插值更新
   */
  update(dt) {
    const diff = this.targetLogScale - this.logScale;
    if (Math.abs(diff) > 0.0004) {
      const prevLevel = this.currentScale.level;
      const alpha = 1 - Math.exp(-this.damping * dt);
      this.logScale += diff * alpha;
      if (Math.abs(this.targetLogScale - this.logScale) <= 0.0005) {
        this.logScale = this.targetLogScale;
      }
      this.currentScale = getScaleByLog(this.logScale);
      this.emit();
      if (prevLevel !== this.currentScale.level) {
        this.#emitLevelChange(prevLevel, this.currentScale.level);
      }
    }
  }

  /**
   * 計算特定層級範圍 [minLog, maxLog] 的平滑餘弦混合權重 (0 ~ 1)，避免深度閃爍與突兀跳變
   */
  getLayerWeight(minLog, maxLog, fadeIn = 0.45, fadeOut = fadeIn) {
    const x = this.logScale;
    if (x <= minLog - fadeIn || x >= maxLog + fadeOut) {
      return 0;
    }
    if (x < minLog) {
      const t = (x - (minLog - fadeIn)) / Math.max(0.0001, fadeIn);
      return 0.5 - 0.5 * Math.cos(Math.PI * t);
    }
    if (x > maxLog) {
      const t = 1 - (x - maxLog) / Math.max(0.0001, fadeOut);
      return 0.5 - 0.5 * Math.cos(Math.PI * t);
    }
    return 1;
  }

  /**
   * 取得對數縮放倍率（讓外層結構在拉近時自然向外膨脹退場、內層由小放大登場）
   */
  getZoomExpansion(anchorLog, base = 2.0, minScale = 0.02, maxScale = 18.0) {
    const raw = Math.pow(base, this.logScale - anchorLog);
    return Math.max(minScale, Math.min(maxScale, raw));
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  onLevelChange(fn) {
    this.levelListeners.add(fn);
    return () => this.levelListeners.delete(fn);
  }

  emit() {
    const payload = {
      logScale: this.logScale,
      targetLogScale: this.targetLogScale,
      scale: this.currentScale,
    };
    for (const fn of this.listeners) {
      fn(payload);
    }
  }

  #emitLevelChange(prevLevel, nextLevel) {
    const scale = this.currentScale;
    for (const fn of this.levelListeners) {
      fn({ prevLevel, nextLevel, scale, logScale: this.logScale });
    }
  }
}
