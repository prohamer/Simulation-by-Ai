/**
 * TimeController：天文時間與日期引擎控制器
 * 支援完整「年 / 月 / 日 / 時 / 分」獨立調整與原生日期選擇器雙向同步、
 * 一鍵回到「現在」、單步微調（±1小時 / ±1天）與多段流速（暫停 / 1x / 60x / 3600x / 每天）
 */
export class TimeController {
  constructor({ onDateChange, onPlayStateChange, onSpeedChange }) {
    this.simDate = new Date();
    this.isPlaying = true;
    this.timeSpeed = 1; // 1 = 即時每秒1秒, 60 = 1分/秒, 3600 = 1時/秒, 86400 = 1天/秒

    this.onDateChange = onDateChange;
    this.onPlayStateChange = onPlayStateChange;
    this.onSpeedChange = onSpeedChange;

    this._uiSyncAccumulator = 0;
    this.#bindDOM();
    this.syncUI(true);
  }

  #bindDOM() {
    this.yearInp = document.getElementById('inp-year');
    this.monthInp = document.getElementById('inp-month');
    this.dayInp = document.getElementById('inp-day');
    this.hourInp = document.getElementById('inp-hour');
    this.minInp = document.getElementById('inp-minute');
    this.dtNativeInp = document.getElementById('date-time-input');

    this.btnNow = document.getElementById('btn-time-now');
    this.btnPlayPause = document.getElementById('btn-play-pause');

    const applySpinInputs = () => {
      const y = parseInt(this.yearInp?.value || '2026', 10);
      const m = parseInt(this.monthInp?.value || '1', 10) - 1;
      const d = parseInt(this.dayInp?.value || '1', 10);
      const hr = parseInt(this.hourInp?.value || '0', 10);
      const mn = parseInt(this.minInp?.value || '0', 10);
      const next = new Date(y, m, d, hr, mn, 0);
      if (!Number.isNaN(next.getTime())) {
        this.setDate(next, true);
      }
    };

    [this.yearInp, this.monthInp, this.dayInp, this.hourInp, this.minInp].forEach((el) => {
      el?.addEventListener('change', applySpinInputs);
    });

    this.dtNativeInp?.addEventListener('change', (e) => {
      const parsed = new Date(e.target.value);
      if (!Number.isNaN(parsed.getTime())) {
        this.setDate(parsed, true);
      }
    });

    this.btnNow?.addEventListener('click', () => {
      this.setDate(new Date(), true);
    });

    this.btnPlayPause?.addEventListener('click', () => {
      this.setPlaying(!this.isPlaying);
    });

    document.querySelectorAll('[data-step-hours]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hrs = parseFloat(btn.dataset.stepHours || '0');
        this.stepHours(hrs);
      });
    });

    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const spd = parseFloat(btn.dataset.speed || '1');
        this.setSpeed(spd);
        if (!this.isPlaying) {
          this.setPlaying(true);
        }
      });
    });
  }

  setDate(dateObj, forceSync = true) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return;
    this.simDate = new Date(dateObj.getTime());
    if (forceSync) this.syncUI(true);
    this.onDateChange?.(this.simDate);
  }

  stepHours(hours) {
    const next = new Date(this.simDate.getTime() + hours * 3600000);
    this.setDate(next, true);
  }

  setPlaying(playing) {
    this.isPlaying = Boolean(playing);
    if (this.btnPlayPause) {
      this.btnPlayPause.textContent = this.isPlaying ? '⏸ 暫停' : '▶ 播放';
      this.btnPlayPause.classList.toggle('active', this.isPlaying);
    }
    this.onPlayStateChange?.(this.isPlaying);
  }

  setSpeed(speed) {
    this.timeSpeed = speed;
    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.classList.toggle('active', parseFloat(btn.dataset.speed || '1') === speed);
    });
    this.onSpeedChange?.(this.timeSpeed);
  }

  update(dt) {
    if (!this.isPlaying) return;
    this.simDate = new Date(this.simDate.getTime() + dt * this.timeSpeed * 1000);
    this.onDateChange?.(this.simDate);

    this._uiSyncAccumulator += dt;
    if (this._uiSyncAccumulator >= 0.25) {
      this._uiSyncAccumulator = 0;
      this.syncUI(false);
    }
  }

  syncUI(force = false) {
    const activeEl = document.activeElement;
    const isEditing =
      activeEl === this.yearInp ||
      activeEl === this.monthInp ||
      activeEl === this.dayInp ||
      activeEl === this.hourInp ||
      activeEl === this.minInp ||
      activeEl === this.dtNativeInp;

    if (isEditing && !force) return;

    const pad = (n) => String(n).padStart(2, '0');
    const d = this.simDate;
    const yyyy = d.getFullYear();
    const mm = d.getMonth() + 1;
    const dd = d.getDate();
    const hh = d.getHours();
    const min = d.getMinutes();

    if (this.yearInp) this.yearInp.value = String(yyyy);
    if (this.monthInp) this.monthInp.value = pad(mm);
    if (this.dayInp) this.dayInp.value = pad(dd);
    if (this.hourInp) this.hourInp.value = pad(hh);
    if (this.minInp) this.minInp.value = pad(min);

    if (this.dtNativeInp) {
      this.dtNativeInp.value = `${String(yyyy).padStart(4, '0')}-${pad(mm)}-${pad(dd)}T${pad(
        hh
      )}:${pad(min)}`;
    }
  }

  getState() {
    return {
      isoDate: this.simDate.toISOString(),
      isPlaying: this.isPlaying,
      timeSpeed: this.timeSpeed,
    };
  }

  restoreState(state) {
    if (!state) return;
    if (state.isoDate) {
      const parsed = new Date(state.isoDate);
      if (!Number.isNaN(parsed.getTime())) {
        this.setDate(parsed, true);
      }
    }
    if (typeof state.timeSpeed === 'number') {
      this.setSpeed(state.timeSpeed);
    }
    if (typeof state.isPlaying === 'boolean') {
      this.setPlaying(state.isPlaying);
    }
  }
}
