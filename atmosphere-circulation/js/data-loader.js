/**
 * Real NOAA/NCEP-NCAR & OISST climate dataset loader, interpolator,
 * and physical experiment transformer (Aquaplanet / Non-Rotating Earth).
 */
import { getSolarDeclination } from './state.js';

const NLAT = 73;
const NLON = 144;
const NGRID = NLAT * NLON;
const MISSING_I16 = -32768;

export class ClimateDataEngine {
  constructor() {
    this.meta = null;
    this.monthly = null;     // { fieldName: [Float32Array x 12] }
    this.elev = null;        // Float32Array(NGRID)
    this.cases = {};         // { caseId: { meta, fields: { fieldName: Float32Array } } }
    this.crossSections = null;
    this.coastlines = null;
    this.landTopoImg = null;
    this.satImg = null;
    this.reliefMaskImg = null;
    this.normalImg = null;
    this.oceanMeta = null;
    this.oceanMonthly = null; // { u: [Float32Array x 12], v: [Float32Array x 12] }
    this.ensoMeta = null;
    this.ensoCases = {};      // { el_nino: { meta, fields }, la_nina: { meta, fields } }
    this.oceanMaskW = 720;
    this.oceanMaskH = 360;
    this.oceanMask = null; // Uint8Array(720*360): 1 = true ocean (from lossless ETOPO1), 0 = land
    this.gridOcean = null; // Uint8Array(NGRID): 1 = 2.5° grid point is ocean (for zonal SST statistics)

    // Small LRU of recent snapshots. Compare mode asks for two different states every frame,
    // so a single-entry cache missed every time and rebuilt both snapshots per frame.
    this._snapCache = new Map(); // key -> snapshot (Map keeps insertion order = recency)
    this._snapCacheMax = 8;
    this._snapSerial = 0;
  }

  async load(onProgress) {
    const step = (pct, msg) => onProgress && onProgress(pct, msg);
    step(10, '讀取真實氣候中繼資料與海岸線...');

    const [metaRes, coastRes, crossRes, oceanMetaRes, ensoMetaRes] = await Promise.all([
      fetch('./data/climate_meta.json'),
      fetch('./data/coastlines.json'),
      fetch('./data/cross_sections.json'),
      fetch('./data/ocean_currents_meta.json'),
      fetch('./data/enso_meta.json'),
    ]);
    this.meta = await metaRes.json();
    this.coastlines = await coastRes.json();
    this.crossSections = await crossRes.json();
    this.oceanMeta = await oceanMetaRes.json();
    this.ensoMeta = await ensoMetaRes.json();

    step(40, '載入 1991–2020 全球再分析、洋流、ENSO 與 NASA 2K 衛星貼圖...');
    const [monthlyBuf, casesBuf, oceanBuf, ensoBuf, satImg, reliefMaskImg, normalImg] = await Promise.all([
      fetch('./data/climate_monthly.bin').then((r) => r.arrayBuffer()),
      fetch('./data/synoptic_cases.bin').then((r) => r.arrayBuffer()),
      fetch('./data/ocean_currents.bin').then((r) => r.arrayBuffer()),
      fetch('./data/enso_cases.bin').then((r) => r.arrayBuffer()),
      this._loadImage('./data/earth_satellite.jpg'),
      this._loadImage('./data/earth_relief_mask.png'),
      this._loadImage('./data/earth_normal.jpg'),
    ]);
    this.satImg = satImg;
    this.reliefMaskImg = reliefMaskImg;
    this.normalImg = normalImg;
    this.landTopoImg = reliefMaskImg;

    step(78, '解碼多層風場、溫壓場、表層洋流、ENSO 與海陸遮罩...');
    this._decodeMonthly(new Int16Array(monthlyBuf));
    this._decodeCases(new Int16Array(casesBuf));
    this._decodeOceanCurrents(new Int16Array(oceanBuf));
    this._decodeEnso(new Int16Array(ensoBuf));
    this._buildHighResOceanMask(reliefMaskImg);

    step(100, '就緒');
    return this;
  }

  _loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  _decodeField(i16, startIdx, offset, scale) {
    const out = new Float32Array(NGRID);
    for (let k = 0; k < NGRID; k++) {
      const q = i16[startIdx + k];
      out[k] = q === MISSING_I16 ? NaN : q * scale + offset;
    }
    return out;
  }

  _decodeMonthly(i16) {
    const fdefs = this.meta.fields;
    this.monthly = {};
    for (const fd of fdefs) {
      this.monthly[fd.name] = new Array(12);
    }
    let ptr = 0;
    for (let m = 0; m < 12; m++) {
      for (const fd of fdefs) {
        this.monthly[fd.name][m] = this._decodeField(i16, ptr, fd.offset, fd.scale);
        ptr += NGRID;
      }
    }
    this.elev = this._decodeField(i16, ptr, 0, 1);
  }

  _decodeCases(i16) {
    const cfdefs = this.meta.caseFields;
    let ptr = 0;
    for (const cMeta of this.meta.cases) {
      const fields = {};
      for (const fd of cfdefs) {
        fields[fd.name] = this._decodeField(i16, ptr, fd.offset, fd.scale);
        ptr += NGRID;
      }
      // Attach matching month SST so SST view still works during synoptic case inspection
      fields.sst = this.monthly.sst[cMeta.monthHint];
      this.cases[cMeta.id] = { meta: cMeta, fields };
    }
  }

  _decodeOceanCurrents(i16) {
    const { nLat, nLon, scale, missingInt16 } = this.oceanMeta;
    const nGrid = nLat * nLon;
    this.oceanMonthly = { u: new Array(12), v: new Array(12) };
    let ptr = 0;
    for (let m = 0; m < 12; m++) {
      for (const key of ['u', 'v']) {
        const out = new Float32Array(nGrid);
        for (let k = 0; k < nGrid; k++) {
          const q = i16[ptr + k];
          out[k] = q === missingInt16 ? NaN : q * scale;
        }
        this.oceanMonthly[key][m] = out;
        ptr += nGrid;
      }
    }
  }

  _decodeEnso(i16) {
    if (!this.ensoMeta) return;
    const fdefs = this.ensoMeta.fields;
    let ptr = 0;
    for (const ev of this.ensoMeta.events) {
      const fields = {};
      for (const fd of fdefs) {
        fields[fd.name] = this._decodeField(i16, ptr, fd.offset, fd.scale);
        ptr += NGRID;
      }
      this.ensoCases[ev.id] = { meta: ev, fields };
    }
  }

  /**
   * Build a 0.5° (720x360) high-precision land/ocean collision mask directly from
   * lossless ETOPO1 earth_relief_mask.png (R channel > 180 = strict open ocean).
   */
  _buildHighResOceanMask(img) {
    const w = this.oceanMaskW;
    const h = this.oceanMaskH;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    for (let k = 0; k < w * h; k++) {
      // Require R > 190 so shoreline coastal pixels count conservatively as land (prevents crossing peninsulas/islands)
      mask[k] = data[k * 4] > 190 ? 1 : 0;
    }
    this.oceanMask = mask;

    // OISST v2 fills land points with interpolated values, so SST must be masked by the
    // land/sea mask before it is shown or averaged. Pre-compute the mask on the 2.5° grid.
    const grid = new Uint8Array(NGRID);
    for (let j = 0; j < NLAT; j++) {
      for (let i = 0; i < NLON; i++) {
        grid[j * NLON + i] = this.isOceanPoint(90 - j * 2.5, i * 2.5) ? 1 : 0;
      }
    }
    this.gridOcean = grid;
  }

  isOceanPoint(lat, lon) {
    if (!this.oceanMask || lat > 89.5 || lat < -89.5) return false;
    let lon180 = ((lon + 180) % 360 + 360) % 360 - 180;
    const x = Math.min(this.oceanMaskW - 1, Math.max(0, Math.floor(((lon180 + 180) / 360) * this.oceanMaskW)));
    const y = Math.min(this.oceanMaskH - 1, Math.max(0, Math.floor(((90 - lat) / 180) * this.oceanMaskH)));
    return this.oceanMask[y * this.oceanMaskW + x] === 1;
  }

  /**
   * Build a snapshot of all 2D atmospheric fields for given parameters.
   * Supports continuous month interpolation, synoptic cases, aquaplanet (zonal mean),
   * and non-rotating Earth (1-cell thermally direct circulation).
   */
  getSnapshot({ dataMode = 'monthly', monthFloat = 6, activeCaseId = null, ensoMode = 'off', earthRotation = true, aquaplanet = false }) {
    const ensoKey = ensoMode && ensoMode !== 'off' ? `enso:${ensoMode}` : '';
    const mKey = ensoKey || (dataMode === 'case' && activeCaseId ? `case:${activeCaseId}` : `m:${monthFloat.toFixed(2)}`);
    const key = `${mKey}|rot:${earthRotation ? 1 : 0}|aqua:${aquaplanet ? 1 : 0}`;
    const cached = this._snapCache.get(key);
    if (cached) {
      // refresh recency
      this._snapCache.delete(key);
      this._snapCache.set(key, cached);
      return cached;
    }

    let raw = {};
    let decl = 0;
    let activeCaseMeta = null;

    if ((ensoMode === 'el_nino' || ensoMode === 'la_nina') && this.ensoCases[ensoMode]) {
      const ev = this.ensoCases[ensoMode];
      activeCaseMeta = ev.meta;
      decl = getSolarDeclination(11); // December peak ENSO!
      for (const [k, arr] of Object.entries(ev.fields)) {
        raw[k] = arr;
      }
    } else if (ensoMode === 'normal') {
      // December 1991-2020 climatology baseline for direct apples-to-apples ENSO comparison!
      decl = getSolarDeclination(11);
      for (const fd of this.meta.fields) {
        raw[fd.name] = this.monthly[fd.name][11];
      }
    } else if (dataMode === 'case' && activeCaseId && this.cases[activeCaseId]) {
      const c = this.cases[activeCaseId];
      activeCaseMeta = c.meta;
      decl = getSolarDeclination(c.meta.monthHint);
      for (const [k, arr] of Object.entries(c.fields)) {
        raw[k] = arr;
      }
    } else {
      const mf = ((monthFloat % 12) + 12) % 12;
      const m0 = Math.floor(mf) % 12;
      const m1 = (m0 + 1) % 12;
      const frac = mf - Math.floor(mf);
      decl = getSolarDeclination(mf);

      for (const fd of this.meta.fields) {
        const a0 = this.monthly[fd.name][m0];
        if (frac < 0.005) {
          raw[fd.name] = a0;
        } else {
          const a1 = this.monthly[fd.name][m1];
          const out = new Float32Array(NGRID);
          const f0 = 1 - frac;
          for (let k = 0; k < NGRID; k++) {
            const v0 = a0[k];
            const v1 = a1[k];
            if (Number.isNaN(v0) && Number.isNaN(v1)) out[k] = NaN;
            else if (Number.isNaN(v0)) out[k] = v1;
            else if (Number.isNaN(v1)) out[k] = v0;
            else out[k] = v0 * f0 + v1 * frac;
          }
          raw[fd.name] = out;
        }
      }
    }

    // Compute zonal-mean land-sea temperature anomaly before aquaplanet transform
    const t2m = raw.t2m;
    const anomaly = new Float32Array(NGRID);
    const zonalT2m = new Float32Array(NLAT);
    for (let j = 0; j < NLAT; j++) {
      let sum = 0;
      const row = j * NLON;
      for (let i = 0; i < NLON; i++) sum += t2m[row + i];
      const mean = sum / NLON;
      zonalT2m[j] = mean;
      for (let i = 0; i < NLON; i++) {
        anomaly[row + i] = t2m[row + i] - mean;
      }
    }

    let fields = { ...raw, anomaly, elev: this.elev };

    // Experiment 1: Aquaplanet (pure zonal mean removes continent-ocean asymmetry)
    if (aquaplanet) {
      const aquaFields = { elev: new Float32Array(NGRID) };
      for (const [name, arr] of Object.entries(fields)) {
        if (name === 'elev') continue;
        if (name === 'anomaly') {
          aquaFields.anomaly = new Float32Array(NGRID);
          continue;
        }
        const out = new Float32Array(NGRID);
        for (let j = 0; j < NLAT; j++) {
          const row = j * NLON;
          let sum = 0;
          let cnt = 0;
          for (let i = 0; i < NLON; i++) {
            const v = arr[row + i];
            if (!Number.isNaN(v)) {
              sum += v;
              cnt++;
            }
          }
          const mean = cnt > 0 ? sum / cnt : NaN;
          for (let i = 0; i < NLON; i++) out[row + i] = mean;
        }
        aquaFields[name] = out;
      }
      fields = aquaFields;
    }

    // Experiment 2: Non-Rotating Earth (Zero Coriolis -> 1-Cell Thermally Direct Circulation!)
    if (!earthRotation) {
      const latEq = decl * 0.65; // seasonal thermal equator shift
      const u1000 = new Float32Array(NGRID);
      const v1000 = new Float32Array(NGRID);
      const u850 = new Float32Array(NGRID);
      const v850 = new Float32Array(NGRID);
      const u500 = new Float32Array(NGRID);
      const v500 = new Float32Array(NGRID);
      const u250 = new Float32Array(NGRID);
      const v250 = new Float32Array(NGRID);
      const omega500 = new Float32Array(NGRID);
      const slp = new Float32Array(NGRID);
      const hgt500 = new Float32Array(NGRID);
      const cloud = new Float32Array(NGRID);
      const precip = new Float32Array(NGRID);

      for (let j = 0; j < NLAT; j++) {
        const lat = 90 - 2.5 * j;
        const dLat = lat - latEq; // >0 in north of thermal eq, <0 in south
        // Normalized hemisphere coordinate in [-1, 1]
        const span = dLat >= 0 ? (90 - latEq) : (90 + latEq);
        const xi = Math.max(-1, Math.min(1, dLat / Math.max(10, span)));
        // Surface wind flows directly toward thermal equator (zero zonal component!)
        const sfcMerid = -Math.sign(xi) * Math.sin(Math.abs(xi) * Math.PI) * 11.5;
        // Upper 250 hPa return flow directly poleward
        const uppMerid = Math.sign(xi) * Math.sin(Math.abs(xi) * Math.PI) * 24.0;
        // Rising at thermal equator (omega < 0), sinking in mid-high latitudes & poles (omega > 0)
        const om = -0.075 * Math.exp(-(dLat * dLat) / (18 * 18)) + 0.032 * Math.pow(Math.abs(xi), 1.4);
        const slpVal = 1004 + 22 * Math.pow(Math.abs(xi), 1.6);
        const hgtVal = 5900 - 650 * Math.pow(Math.abs(xi), 1.7);
        const cldVal = Math.max(12, Math.min(92, 22 + 68 * Math.exp(-(dLat * dLat) / (16 * 16))));
        const prcVal = Math.max(0.2, 11.5 * Math.exp(-(dLat * dLat) / (12 * 12)));

        const row = j * NLON;
        for (let i = 0; i < NLON; i++) {
          const k = row + i;
          u1000[k] = 0;
          v1000[k] = sfcMerid;
          u850[k] = 0;
          v850[k] = sfcMerid * 0.65;
          u500[k] = 0;
          v500[k] = uppMerid * 0.15;
          u250[k] = 0;
          v250[k] = uppMerid;
          omega500[k] = om;
          slp[k] = slpVal;
          hgt500[k] = hgtVal;
          cloud[k] = cldVal;
          precip[k] = prcVal;
        }
      }

      fields = {
        ...fields,
        u1000, v1000, u850, v850, u500, v500, u250, v250,
        omega500, slp, hgt500, cloud, precip,
      };
    }

    // Compute zonal mean SST for warm/cold ocean current thermal classification
    const zonalSST = new Float32Array(NLAT);
    const sstArr = raw.sst;
    for (let j = 0; j < NLAT; j++) {
      let s = 0, c = 0;
      const row = j * NLON;
      for (let i = 0; i < NLON; i++) {
        // Ocean points only: OISST land values are interpolated fill, not sea temperature
        if (!aquaplanet && this.gridOcean && !this.gridOcean[row + i]) continue;
        const v = sstArr[row + i];
        if (!Number.isNaN(v)) { s += v; c++; }
      }
      zonalSST[j] = c > 0 ? s / c : 15;
    }

    // Interpolate monthly surface ocean currents (2°x2° grid)
    // ENSO snapshots are December fields, so pair them with December ocean currents
    const oceanMonth = ensoKey ? 11 : (dataMode === 'case' && activeCaseMeta ? activeCaseMeta.monthHint : monthFloat);
    const omf = ((oceanMonth % 12) + 12) % 12;
    const om0 = Math.floor(omf) % 12;
    const om1 = (om0 + 1) % 12;
    const ofrac = omf - Math.floor(omf);
    const oMeta = this.oceanMeta;
    const oNLat = oMeta.nLat;
    const oNLon = oMeta.nLon;
    const oNGrid = oNLat * oNLon;

    let oceanU, oceanV;
    if (ofrac < 0.005) {
      oceanU = this.oceanMonthly.u[om0];
      oceanV = this.oceanMonthly.v[om0];
    } else {
      oceanU = new Float32Array(oNGrid);
      oceanV = new Float32Array(oNGrid);
      const u0 = this.oceanMonthly.u[om0], u1 = this.oceanMonthly.u[om1];
      const v0 = this.oceanMonthly.v[om0], v1 = this.oceanMonthly.v[om1];
      const f0 = 1 - ofrac;
      for (let k = 0; k < oNGrid; k++) {
        const a = u0[k], b = u1[k];
        oceanU[k] = Number.isNaN(a) || Number.isNaN(b) ? (Number.isNaN(a) ? b : a) : a * f0 + b * ofrac;
        const c = v0[k], d = v1[k];
        oceanV[k] = Number.isNaN(c) || Number.isNaN(d) ? (Number.isNaN(c) ? d : c) : c * f0 + d * ofrac;
      }
    }

    const sampleOceanArr = (arr, lat, lon) => {
      if (lat > 65 || lat < -74) return NaN;
      const lon360 = ((lon % 360) + 360) % 360;
      const fj = (90 - lat) / 2.0;
      const j0 = Math.max(0, Math.min(oNLat - 1, Math.floor(fj)));
      const j1 = Math.min(oNLat - 1, j0 + 1);
      const fy = fj - j0;
      const fi = lon360 / 2.0;
      const i0 = Math.floor(fi) % oNLon;
      const i1 = (i0 + 1) % oNLon;
      const fx = fi - Math.floor(fi);
      const v00 = arr[j0 * oNLon + i0];
      const v10 = arr[j0 * oNLon + i1];
      const v01 = arr[j1 * oNLon + i0];
      const v11 = arr[j1 * oNLon + i1];
      if (Number.isNaN(v00) || Number.isNaN(v10) || Number.isNaN(v01) || Number.isNaN(v11)) {
        let s = 0, w = 0;
        for (const [val, wt] of [[v00, (1 - fx) * (1 - fy)], [v10, fx * (1 - fy)], [v01, (1 - fx) * fy], [v11, fx * fy]]) {
          if (!Number.isNaN(val)) { s += val * wt; w += wt; }
        }
        return w > 0.45 ? s / w : NaN;
      }
      return v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy;
    };

    const snap = {
      id: ++this._snapSerial, // unique per snapshot: views use it to know when data really changed
      nLat: NLAT,
      nLon: NLON,
      solarDeclination: decl,
      caseMeta: activeCaseMeta,
      earthRotation,
      aquaplanet,
      fields,
      zonalSST,
      namedCurrents: oMeta.namedCurrents || [],
      sample: (fieldName, lat, lon) => this.sampleArray(fields[fieldName], lat, lon),
      isOcean: (lat, lon) => aquaplanet || this.isOceanPoint(lat, lon),
      /** SST at a point, NaN over land (OISST land values are fill, not real SST) */
      sampleSST: (lat, lon) => (aquaplanet || this.isOceanPoint(lat, lon))
        ? this.sampleArray(fields.sst, lat, lon) : NaN,
      sampleCurrent: (lat, lon) => {
        if (aquaplanet) {
          // Pure zonal wind-driven drift on aquaplanet
          const uW = this.sampleArray(fields.u1000, lat, lon);
          return { u: Number.isFinite(uW) ? uW * 0.032 : 0, v: 0 };
        }
        if (!this.isOceanPoint(lat, lon)) {
          return { u: NaN, v: NaN };
        }
        const u = sampleOceanArr(oceanU, lat, lon);
        const v = sampleOceanArr(oceanV, lat, lon);
        return { u, v };
      },
      getZonalSST: (lat) => {
        const j = Math.max(0, Math.min(NLAT - 1, Math.round((90 - lat) / 2.5)));
        return zonalSST[j];
      },
    };

    this._snapCache.set(key, snap);
    if (this._snapCache.size > this._snapCacheMax) {
      this._snapCache.delete(this._snapCache.keys().next().value);
    }
    return snap;
  }

  sampleArray(arr, lat, lon) {
    if (!arr) return NaN;
    const clampedLat = Math.max(-90, Math.min(90, lat));
    const lon360 = ((lon % 360) + 360) % 360;
    const fj = (90 - clampedLat) / 2.5;
    const j0 = Math.min(NLAT - 1, Math.floor(fj));
    const j1 = Math.min(NLAT - 1, j0 + 1);
    const fy = fj - j0;

    const fi = lon360 / 2.5;
    const i0 = Math.floor(fi) % NLON;
    const i1 = (i0 + 1) % NLON;
    const fx = fi - Math.floor(fi);

    const v00 = arr[j0 * NLON + i0];
    const v10 = arr[j0 * NLON + i1];
    const v01 = arr[j1 * NLON + i0];
    const v11 = arr[j1 * NLON + i1];

    if (Number.isNaN(v00) || Number.isNaN(v10) || Number.isNaN(v01) || Number.isNaN(v11)) {
      let s = 0, w = 0;
      const pts = [
        [v00, (1 - fx) * (1 - fy)],
        [v10, fx * (1 - fy)],
        [v01, (1 - fx) * fy],
        [v11, fx * fy],
      ];
      for (const [v, wt] of pts) {
        if (!Number.isNaN(v)) {
          s += v * wt;
          w += wt;
        }
      }
      return w > 0.3 ? s / w : NaN;
    }

    return (
      v00 * (1 - fx) * (1 - fy) +
      v10 * fx * (1 - fy) +
      v01 * (1 - fx) * fy +
      v11 * fx * fy
    );
  }

  /**
   * Meridional 2D cross-section data (8 levels x 37 lats) for the current month & meridian.
   */
  getCrossSection({ monthFloat = 6, crossSectionMode = 'zonal', meridianLon = 120, earthRotation = true, aquaplanet = false }) {
    const cs = this.crossSections;
    const levels = cs.levels;
    const lats = cs.lats;
    const nLev = levels.length;
    const nLat = lats.length;

    if (!earthRotation) {
      const decl = getSolarDeclination(monthFloat);
      const latEq = decl * 0.65;
      const u = [], v = [], w = [], t = [];
      for (let li = 0; li < nLev; li++) {
        const p = levels[li]; // 1000..150
        // Height fraction 0 (1000) to 1 (150)
        const z = (1000 - p) / 850;
        const rowU = [], rowV = [], rowW = [], rowT = [];
        for (let j = 0; j < nLat; j++) {
          const lat = lats[j];
          const dLat = lat - latEq;
          const span = dLat >= 0 ? (90 - latEq) : (90 + latEq);
          const xi = Math.max(-1, Math.min(1, dLat / Math.max(10, span)));
          rowU.push(0);
          // Lower branch flows toward thermal equator, upper branch flows poleward
          const vProf = Math.cos(z * Math.PI); // +1 near surface, -1 near top
          rowV.push(-Math.sign(xi) * Math.sin(Math.abs(xi) * Math.PI) * 14 * vProf);
          const wProf = Math.sin(z * Math.PI); // peaks mid-troposphere
          const om = (-0.08 * Math.exp(-(dLat * dLat) / (18 * 18)) + 0.032 * Math.pow(Math.abs(xi), 1.4)) * wProf;
          rowW.push(om);
          rowT.push(28 - 55 * Math.pow(Math.abs(xi), 1.4) - z * 72);
        }
        u.push(rowU); v.push(rowV); w.push(rowW); t.push(rowT);
      }
      return { levels, lats, u, v, w, t, label: '無自轉理想單胞（全球對稱）' };
    }

    const mf = ((monthFloat % 12) + 12) % 12;
    const m0 = Math.floor(mf) % 12;
    const m1 = (m0 + 1) % 12;
    const frac = mf - Math.floor(mf);

    const useZonal = aquaplanet || crossSectionMode === 'zonal';
    const lon360 = ((meridianLon % 360) + 360) % 360;
    const secIdx = Math.round(lon360 / 30) % 12;

    const blend = (varKey) => {
      const src0 = useZonal ? cs.zonal[varKey][m0] : cs.sectors[varKey][secIdx][m0];
      const src1 = useZonal ? cs.zonal[varKey][m1] : cs.sectors[varKey][secIdx][m1];
      const out = [];
      for (let li = 0; li < nLev; li++) {
        const row = new Array(nLat);
        for (let j = 0; j < nLat; j++) {
          row[j] = src0[li][j] * (1 - frac) + src1[li][j] * frac;
        }
        out.push(row);
      }
      return out;
    };

    const lonLabel = secIdx === 0 ? '0° 本初經線' : secIdx <= 6 ? `${secIdx * 30}°E` : `${360 - secIdx * 30}°W`;
    return {
      levels,
      lats,
      u: blend('u'),
      v: blend('v'),
      w: blend('w'),
      t: blend('t'),
      label: useZonal ? '全球緯向平均 (Zonal Mean)' : `${lonLabel} 經向垂直剖面`,
    };
  }

  /**
   * Annual 12-month climatology series at (lat, lon) for the Probe chart.
   */
  getAnnualSeries(lat, lon) {
    const out = [];
    for (let m = 0; m < 12; m++) {
      const u1000 = this.sampleArray(this.monthly.u1000[m], lat, lon);
      const v1000 = this.sampleArray(this.monthly.v1000[m], lat, lon);
      out.push({
        month: m,
        t2m: this.sampleArray(this.monthly.t2m[m], lat, lon),
        sst: this.isOceanPoint(lat, lon) ? this.sampleArray(this.monthly.sst[m], lat, lon) : NaN,
        slp: this.sampleArray(this.monthly.slp[m], lat, lon),
        precip: this.sampleArray(this.monthly.precip[m], lat, lon),
        u1000,
        v1000,
        windSpd: Math.hypot(u1000, v1000),
      });
    }
    return out;
  }

  /**
   * 4-level vertical wind/temp sounding at (lat, lon) for current snapshot.
   */
  getVerticalProfile(lat, lon, snap) {
    const levels = [1000, 850, 500, 250];
    return levels.map((lv) => {
      const u = snap.sample(`u${lv}`, lat, lon);
      const v = snap.sample(`v${lv}`, lat, lon);
      const spd = Math.hypot(u, v);
      // Meteorological wind direction (degrees FROM which wind blows: 0=N, 90=E, 180=S, 270=W)
      const dirFrom = ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;
      return { level: lv, u, v, spd, dirFrom };
    });
  }
}

export function formatWindDir(dirFrom) {
  const dirs = ['北風', '東北偏北', '東北風', '東北偏東', '東風', '東南偏東', '東南風', '東南偏南',
    '南風', '西南偏南', '西南風', '西南偏西', '西風', '西北偏西', '西北風', '西北偏北'];
  const idx = Math.round(((dirFrom % 360) / 22.5)) % 16;
  return dirs[idx];
}
