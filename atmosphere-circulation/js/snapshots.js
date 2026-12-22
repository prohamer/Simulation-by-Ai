/**
 * Classroom Teaching Snapshots Manager:
 * - Captures full simulation state + 3D camera position/pan target
 * - Persists locally in localStorage
 * - Supports safe JSON export & import (single snapshot or full teaching deck)
 */
import { defaultState } from './state.js';

const STORAGE_KEY = 'atmo_sim_snapshots_v1';
const ALLOWED_STATE_KEYS = Object.keys(defaultState).filter(
  (k) => k !== 'playing' && k !== 'sidebarOpen'
);

// Allowed values for enumerated settings (checked on snapshot import)
const ENUM_VALUES = {
  eduLevel: ['junior', 'senior'],
  viewMode: ['3d', '2d', 'compare'],
  map2dRegion: ['global', 'eastAsia'],
  compareMode: ['jan_jul', 'rot_on_off', 'real_aqua', 'enso_compare'],
  dataMode: ['monthly', 'case'],
  activeCaseId: ['cold_surge', 'meiyu', 'pacific_high', 'typhoon'],
  surfaceLayer: ['natural', 't2m', 'sst', 'anomaly', 'precip'],
  oceanMode: ['water', 'bathymetry', 'dark'],
  windLevel: [1000, 850, 500, 250],
  cellMeridianMode: ['pacWest', 'eastAsia', 'pacific', 'atlantic', 'quad', 'custom'],
  crossSectionMode: ['zonal', 'sector'],
  frontSectionMode: ['both', 'cold', 'warm', 'occluded'],
  ensoMode: ['off', 'normal', 'el_nino', 'la_nina'],
  theme: ['dark', 'light'],
  probeChartTab: ['annual', 'sounding'],
};

export class SnapshotManager {
  constructor() {
    this.snapshots = this._loadFromStorage();
  }

  _loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((s) => s && s.id && s.state) : [];
    } catch {
      return [];
    }
  }

  _saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.snapshots));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }

  _sanitizeState(rawState) {
    const clean = {};
    if (!rawState || typeof rawState !== 'object') return clean;
    for (const key of ALLOWED_STATE_KEYS) {
      if (key in rawState) {
        const val = rawState[key];
        const def = defaultState[key];
        // null is only valid where the default itself is null (e.g. activeCaseId, probePoint)
        if (val === null) {
          if (def === null) clean[key] = val;
          continue;
        }
        if (def !== null && typeof val !== typeof def) continue;
        if (typeof val === 'number' && !Number.isFinite(val)) continue;
        // Enumerated settings must be one of the known values, or the UI would crash on lookup
        if (ENUM_VALUES[key] && !ENUM_VALUES[key].includes(val)) continue;
        clean[key] = val;
      }
    }
    return clean;
  }

  createSnapshot({ title, note = '', state, camera }) {
    const snap = {
      id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: (title || '').trim() || this._defaultTitle(state),
      note: (note || '').trim(),
      createdAt: new Date().toISOString(),
      camera: camera || null,
      state: this._sanitizeState(state),
    };
    this.snapshots.unshift(snap);
    this._saveToStorage();
    return snap;
  }

  _defaultTitle(state) {
    const m = Math.floor(((state.monthFloat % 12) + 12) % 12) + 1;
    const mode = state.viewMode === '2d' ? '2D天氣圖' : state.viewMode === 'compare' ? '雙視窗比對' : '3D地球';
    const timePart = state.dataMode === 'case' && state.activeCaseId ? `個案 ${state.activeCaseId}` : `${m}月`;
    return `${timePart}・${mode}`;
  }

  deleteSnapshot(id) {
    this.snapshots = this.snapshots.filter((s) => s.id !== id);
    this._saveToStorage();
  }

  getById(id) {
    return this.snapshots.find((s) => s.id === id) || null;
  }

  exportJSON(singleId = null) {
    const list = singleId ? this.snapshots.filter((s) => s.id === singleId) : this.snapshots;
    const payload = {
      schema: 'atmosphere-circulation-snapshots',
      version: 1,
      exportedAt: new Date().toISOString(),
      snapshots: list,
    };
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    a.href = url;
    a.download = singleId ? `atmosphere-snapshot-${dateTag}.json` : `atmosphere-snapshots-${dateTag}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return list.length;
  }

  importJSONText(text) {
    const parsed = JSON.parse(text);
    let rawList = [];
    if (Array.isArray(parsed)) {
      rawList = parsed;
    } else if (parsed && Array.isArray(parsed.snapshots)) {
      rawList = parsed.snapshots;
    } else if (parsed && parsed.state && typeof parsed.state === 'object') {
      rawList = [parsed];
    } else {
      throw new Error('JSON 格式不符（找不到 snapshots 或 state 欄位）');
    }

    const imported = [];
    for (const item of rawList) {
      if (!item || typeof item.state !== 'object') continue;
      const cleanState = this._sanitizeState(item.state);
      const snap = {
        id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : this._defaultTitle({ ...defaultState, ...cleanState }),
        note: typeof item.note === 'string' ? item.note.trim() : '',
        createdAt: item.createdAt || new Date().toISOString(),
        camera: item.camera && Array.isArray(item.camera.pos) ? item.camera : null,
        state: cleanState,
      };
      imported.push(snap);
    }

    if (imported.length === 0) {
      throw new Error('檔案中沒有有效的快照資料');
    }

    this.snapshots = [...imported, ...this.snapshots];
    this._saveToStorage();
    return imported;
  }
}
