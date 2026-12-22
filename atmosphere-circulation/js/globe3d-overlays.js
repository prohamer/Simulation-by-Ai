/**
 * 3D Scientific Overlays mounted on the Three.js Globe:
 * 1) 3D Three-Cell Circulation Arches (Hadley / Ferrel / Polar or 1-Cell when rotation OFF)
 * 2) Global 3D Vertical Air Motion Columns (500 hPa omega rising/sinking)
 * 3) Trade Winds & Seasonal Monsoon Highlight Ribbons
 * 4) 3D Synoptic Weather Charts (MSLP Isobars, 500 hPa Geopotential Contours w/ 5880 gpm gold,
 *    500 hPa Isotherms, Weather Fronts, H/L & Trough/Ridge screen-projected crisp labels)
 */
import * as THREE from '../vendor/three.module.min.js';
import { extractContours, detectPressureCenters, detectTroughsAndRidges } from './contour.js';
import { Cyclone3DModel } from './cyclone-fronts.js';
import { Walker3DModel } from './enso-walker.js';
import { PressureSystemsLayer } from './pressure-systems.js';

function latLonToVec3(lat, lon, r = 1.0) {
  const theta = ((90 - lat) * Math.PI) / 180;
  const phi = ((lon + 180) * Math.PI) / 180;
  const sinT = Math.sin(theta);
  return new THREE.Vector3(
    -r * Math.cos(phi) * sinT,
    r * Math.cos(theta),
    r * Math.sin(phi) * sinT
  );
}

function disposeGroup(group) {
  while (group.children.length > 0) {
    const child = group.children.pop();
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  }
}

/**
 * Build seasonal East Asia / Taiwan secondary ocean currents paths
 * (China Coastal Current, South China Sea Warm Current, Kuroshio Main & Branch, Tsushima, Oyashio).
 */
export function getEastAsiaSecondaryCurrents(solarDeclination) {
  const isWinter = solarDeclination < -4;
  const isSummer = solarDeclination > 4;

  const list = [
    // Year-round Kuroshio Main Stream (east of Taiwan -> Ryukyu -> south of Japan)
    {
      name: '黑潮主流（暖）',
      type: 'warm',
      radiusScale: 1.15,
      coords: [[18.5, 123.2], [21.3, 122.3], [24.2, 122.4], [26.8, 125.2], [30.0, 129.8], [33.4, 136.5]],
      labelIdx: 2,
    },
    // Year-round Tsushima Warm Current (into Sea of Japan)
    {
      name: '對馬暖流（暖）',
      type: 'warm',
      radiusScale: 0.85,
      coords: [[29.2, 127.6], [32.3, 128.5], [35.1, 129.8], [38.2, 133.2], [40.8, 137.5]],
      labelIdx: 2,
    },
  ];

  if (isWinter) {
    // Strong cold China Coastal Current pushed south through Taiwan Strait by NE Monsoon
    list.push({
      name: '↙ 中國大陸沿岸流（冷）',
      type: 'cold',
      radiusScale: 1.05,
      coords: [[32.4, 122.6], [29.2, 122.2], [26.4, 120.6], [24.2, 119.3], [22.2, 117.0]],
      labelIdx: 2,
    });
    // Winter Kuroshio Branch entering SW Taiwan (meets China Coastal Current near Penghu/Yunlin!)
    list.push({
      name: '黑潮支流（暖）',
      type: 'warm',
      radiusScale: 0.78,
      coords: [[20.4, 121.3], [21.6, 120.3], [22.9, 119.8]],
      labelIdx: 1,
    });
    // Strong winter Oyashio pushing south off Hokkaido/Tohoku
    list.push({
      name: '↙ 親潮南伸（冷）',
      type: 'cold',
      radiusScale: 0.95,
      coords: [[46.0, 151.8], [42.6, 146.2], [38.4, 142.8]],
      labelIdx: 1,
    });
  } else if (isSummer) {
    // Strong warm South China Sea / Kuroshio Branch Current pushed north through Taiwan Strait by SW Monsoon
    list.push({
      name: '↗ 南海海流／黑潮支流（暖）',
      type: 'warm',
      radiusScale: 1.05,
      coords: [[18.8, 115.2], [21.4, 117.8], [23.6, 119.5], [25.8, 121.0], [28.8, 123.4]],
      labelIdx: 2,
    });
    // Milder northern Oyashio in summer
    list.push({
      name: '親潮（冷）',
      type: 'cold',
      radiusScale: 0.75,
      coords: [[46.2, 152.2], [43.2, 147.2], [40.8, 144.2]],
      labelIdx: 1,
    });
  } else {
    // Spring / Autumn monsoon transition in Taiwan Strait
    list.push({
      name: '中國沿岸流（弱冷）',
      type: 'cold',
      radiusScale: 0.75,
      coords: [[31.8, 122.5], [28.8, 122.0], [26.2, 120.7]],
      labelIdx: 1,
    });
    list.push({
      name: '黑潮支流（暖・轉換期）',
      type: 'warm',
      radiusScale: 0.8,
      coords: [[20.5, 120.8], [22.4, 119.9], [24.2, 119.8]],
      labelIdx: 1,
    });
  }

  return list;
}

export class GlobeOverlays {
  constructor(globeGroup, labelsCanvas) {
    this.globeGroup = globeGroup;
    this.labelsCanvas = labelsCanvas;
    this.lctx = labelsCanvas.getContext('2d');

    this.cellsGroup = new THREE.Group();
    this.shellsGroup = new THREE.Group();
    this.verticalGroup = new THREE.Group();
    this.monsoonGroup = new THREE.Group();
    this.secondaryCurrentsGroup = new THREE.Group();
    this.synopticGroup = new THREE.Group();
    this.pressureGroup = new THREE.Group(); // local high/low circulation (real data)

    globeGroup.add(this.cellsGroup, this.shellsGroup, this.verticalGroup, this.monsoonGroup, this.secondaryCurrentsGroup, this.synopticGroup, this.pressureGroup);
    this.pressureSystems = new PressureSystemsLayer(this.pressureGroup);

    // Phase D1 & D2 Dedicated 3D Models
    this.cyclone3d = new Cyclone3DModel(globeGroup);
    this.walker3d = new Walker3DModel(globeGroup);

    // Animated arrowheads moving along each 3D cell loop & secondary current ribbon
    this._cellAnimItems = []; // { curve, mesh, phase, speed }
    this._secCurAnimItems = []; // { curve, mesh, phase, speed }
    // Shared time uniform for 360° translucent three-cell shell flow animation
    // uAgreeOn: advanced "agreement" mode (shell opacity follows real 500 hPa vertical motion)
    this._shellUniforms = { uTime: { value: 0.0 }, uAgreeOn: { value: 0.0 } };
    this._shellBuildSerial = 0; // bumps on every shell rebuild, so agreement values are recomputed
    this._agreeKey = '';
    this._omegaSmooth = null; // { id, grid } smoothed omega500 for the agreement mode
    // Projected 2D screen labels list
    this._labels = []; // { pos: Vector3, text, subtext?, style, priority }
    // Per-layer rebuild cache: { [layer]: { key, labels } }. A layer is rebuilt only when its key changes.
    this._layerCache = {};
  }

  /**
   * Rebuild one overlay layer only if its inputs changed. Labels the layer pushed last time are reused.
   * `key` must cover every state/snapshot value that the rebuild function reads.
   */
  _syncLayer(name, key, rebuild) {
    const c = this._layerCache[name];
    if (c && c.key === key) {
      for (const lb of c.labels) this._labels.push(lb);
      return;
    }
    const start = this._labels.length;
    rebuild();
    this._layerCache[name] = { key, labels: this._labels.slice(start) };
  }

  getActiveMeridians(state) {
    const wrapLon = (deg) => {
      let l = ((deg + 180) % 360 + 360) % 360 - 180;
      return l === -180 ? 180 : l;
    };
    switch (state.cellMeridianMode) {
      case 'pacWest':  return [150];
      case 'eastAsia': return [120];
      case 'pacific':  return [180];
      case 'atlantic': return [-30];
      case 'quad': {
        const b = Number.isFinite(state.quadBaseLon) ? state.quadBaseLon : 150;
        return [wrapLon(b), wrapLon(b + 90), wrapLon(b + 180), wrapLon(b + 270)];
      }
      case 'custom':   return [state.cellCustomLon];
      default:         return [150];
    }
  }

  syncData(snap, state) {
    this._labels = [];
    const decl = snap.solarDeclination;
    const f = (b) => (b ? 1 : 0);

    // Geometry depends on the seasonal ITCZ (0.55 × declination). Quantising to ~1° of ITCZ keeps
    // playback smooth without rebuilding ~30 tube meshes on every 15 Hz data tick.
    const cellsOn = state.showThreeCells || state.showCellShells;
    this._syncLayer('cells', cellsOn ? [
      f(state.showThreeCells), f(state.showCellShells), this.getActiveMeridians(state).join(','),
      Math.round(decl * 0.55), f(state.earthRotation), f(state.aquaplanet), state.cellTubeScale || 1,
    ].join('|') : 'off', () => this._rebuildThreeCells(snap, state));

    // Advanced shell "agreement" mode: recompute per-vertex agreement when data or shells change
    const agreeOn = !!(state.showCellShells && state.shellAgreement);
    this._shellUniforms.uAgreeOn.value = agreeOn ? 1.0 : 0.0;
    if (agreeOn) {
      const key = `${snap.id}|${this._shellBuildSerial}`;
      if (key !== this._agreeKey) {
        this._updateShellAgreement(snap);
        this._agreeKey = key;
      }
    }

    this._syncLayer('vertical', state.showVerticalFlow ? `on|${snap.id}` : 'off',
      () => this._rebuildVerticalColumns(snap, state));

    // Local high/low circulation: labels differ between junior and senior wording
    this._syncLayer('pressure', state.showPressureSystems ? `on|${snap.id}|${state.eduLevel}` : 'off',
      () => this.pressureSystems.rebuild(snap, state, this._labels));

    this._syncLayer('monsoon', state.showMonsoonOverlay
      ? [f(state.aquaplanet), f(state.earthRotation), decl.toFixed(1)].join('|') : 'off',
      () => this._rebuildMonsoonOverlay(snap, state));

    // Labels only (no geometry): cheap, always rebuilt
    this._rebuildOceanCurrentLabels(snap, state);

    this._syncLayer('secondary', state.showSecondaryCurrents
      ? [f(state.aquaplanet), f(state.showCurrentLabels), decl.toFixed(1)].join('|') : 'off',
      () => this._rebuildSecondaryCurrents(snap, state));

    const synOn = state.showFronts || state.showHgt500 || state.showSurfaceIsobars || state.showTemp500;
    this._syncLayer('synoptic', synOn ? [
      f(state.showFronts), f(state.showHgt500), f(state.showSurfaceIsobars), f(state.showTemp500), snap.id,
    ].join('|') : 'off', () => this._rebuildSynopticOverlay(snap, state));

    // Phase D1 & D2 3D overlays & labels
    this.cyclone3d.sync(state.showCyclone3D, state.cycloneStage);
    this.walker3d.sync(state.ensoMode);
    for (const lb of this.cyclone3d.getLabels()) this._labels.push(lb);
    for (const lb of this.walker3d.getLabels()) this._labels.push(lb);
  }

  _rebuildSecondaryCurrents(snap, state) {
    disposeGroup(this.secondaryCurrentsGroup);
    this._secCurAnimItems = [];
    if (!state.showSecondaryCurrents || state.aquaplanet) return;

    const currents = getEastAsiaSecondaryCurrents(snap.solarDeclination);
    const coneGeo = new THREE.ConeGeometry(0.011, 0.030, 8);
    coneGeo.rotateX(Math.PI / 2);

    for (const cur of currents) {
      const pts = cur.coords.map(([lat, lon]) => latLonToVec3(lat, lon, 1.012));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
      const isWarm = cur.type === 'warm';
      const colorHex = isWarm ? 0xff6b3d : 0x22c3ff;

      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 36, 0.0046 * (cur.radiusScale || 1), 6, false),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 })
      );
      tube.renderOrder = 3;
      this.secondaryCurrentsGroup.add(tube);

      // Fixed arrowhead at end of ribbon
      const endPt = curve.getPoint(1);
      const endTan = curve.getTangent(1);
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.0125 * (cur.radiusScale || 1), 0.032, 8),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      tip.position.copy(endPt);
      tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), endTan);
      tip.renderOrder = 3;
      this.secondaryCurrentsGroup.add(tip);

      // 2 animated flow cones gliding continuously along the current path
      for (let k = 0; k < 2; k++) {
        const marker = new THREE.Mesh(
          coneGeo,
          new THREE.MeshBasicMaterial({ color: isWarm ? 0xfef08a : 0xe0f2fe })
        );
        marker.renderOrder = 4;
        this.secondaryCurrentsGroup.add(marker);
        this._secCurAnimItems.push({
          curve,
          mesh: marker,
          phase: (k * 0.5 + 0.1) % 1,
          speed: 0.28,
        });
      }

      if (state.showCurrentLabels) {
        const [llat, llon] = cur.coords[Math.min(cur.coords.length - 1, cur.labelIdx || 1)];
        this._labels.push({
          pos: latLonToVec3(llat, llon, 1.028),
          text: cur.name,
          style: isWarm ? 'monsoon-warm' : 'monsoon-cool',
          priority: 0,
        });
      }
    }
  }

  _rebuildOceanCurrentLabels(snap, state) {
    if (!state.showOceanCurrents || !state.showCurrentLabels || state.aquaplanet) return;
    const list = snap.namedCurrents || [];
    const decl = snap.solarDeclination;
    for (const c of list) {
      let text = c.name;
      let style = c.type === 'warm' ? 'monsoon-warm' : c.type === 'cold' ? 'monsoon-cool' : 'cell';
      if (c.type === 'seasonal') {
        text = decl > 3 ? '↗ 印度洋夏季季風洋流' : decl < -3 ? '↙ 印度洋冬季季風洋流' : '⇄ 印度洋季風洋流';
        style = decl > 3 ? 'monsoon-warm' : 'monsoon-cool';
      } else {
        text = (c.type === 'warm' ? '● ' : '● ') + c.name;
      }
      this._labels.push({
        pos: latLonToVec3(c.lat, c.lon, 1.018),
        text,
        style,
        priority: (c.name.includes('黑潮') || c.name.includes('灣流') || c.name.includes('秘魯')) ? 1 : 3,
      });
    }
  }

  /**
   * Advanced shell mode: per-vertex agreement between the three-cell model and real 500 hPa vertical motion.
   * Model direction exists only near each cell's rising branch (+1, up) and sinking branch (−1, down),
   * weighted by a 5°-wide Gaussian in latitude; the cell interiors (horizontal flow) stay neutral (0).
   * Real motion: omega500 smoothed over 3×3 grid points (7.5°), dead zone |ω| < 0.006 Pa/s, saturating
   * at 0.03 Pa/s; neutral over terrain above 2500 m, where 500 hPa is close to the ground.
   * aAgree = model × real ∈ [−1, 1]: > 0 same direction, < 0 opposite.
   */
  _updateShellAgreement(snap) {
    const NLAT = 73, NLON = 144;
    if (!this._omegaSmooth || this._omegaSmooth.id !== snap.id) {
      const src = snap.fields.omega500;
      const elev = snap.fields.elev;
      const grid = new Float32Array(NLAT * NLON);
      for (let j = 0; j < NLAT; j++) {
        for (let i = 0; i < NLON; i++) {
          if (elev && elev[j * NLON + i] > 2500) { grid[j * NLON + i] = 0; continue; }
          let sum = 0, n = 0;
          for (let dj = -1; dj <= 1; dj++) {
            const jj = j + dj;
            if (jj < 0 || jj >= NLAT) continue;
            for (let di = -1; di <= 1; di++) {
              const v = src[jj * NLON + ((i + di + NLON) % NLON)];
              if (Number.isFinite(v)) { sum += v; n++; }
            }
          }
          grid[j * NLON + i] = n ? sum / n : 0;
        }
      }
      this._omegaSmooth = { id: snap.id, grid };
    }
    const g = this._omegaSmooth.grid;
    const sampleOmega = (lat, lon) => {
      const fy = Math.max(0, Math.min(NLAT - 1.0001, (90 - lat) / 2.5));
      const fx = ((((lon % 360) + 360) % 360) / 2.5);
      const j0 = Math.floor(fy), i0 = Math.floor(fx) % NLON, i1 = (i0 + 1) % NLON;
      const ty = fy - j0, tx = fx - Math.floor(fx);
      const a = g[j0 * NLON + i0] * (1 - tx) + g[j0 * NLON + i1] * tx;
      const b = g[(j0 + 1) * NLON + i0] * (1 - tx) + g[(j0 + 1) * NLON + i1] * tx;
      return a * (1 - ty) + b * ty;
    };
    const W = 5; // degrees: half-width of the branch zone
    for (const mesh of this.shellsGroup.children) {
      const info = mesh.userData.agree;
      if (!info) continue;
      const attr = mesh.geometry.getAttribute('aAgree');
      const arr = attr.array;
      for (let k = 0; k < arr.length; k++) {
        const lat = info.vLat[k];
        const dr = (lat - info.latRise) / W;
        const ds = (lat - info.latSink) / W;
        const model = Math.exp(-dr * dr) - Math.exp(-ds * ds); // +1 rising branch, −1 sinking branch
        if (Math.abs(model) < 0.02) { arr[k] = 0; continue; }
        const om = sampleOmega(lat, info.vLon[k]);
        const mag = Math.abs(om);
        const real = mag < 0.006 ? 0 : -Math.sign(om) * Math.min(1, (mag - 0.006) / 0.024); // + = rising
        arr[k] = Math.max(-1, Math.min(1, model * real));
      }
      attr.needsUpdate = true;
    }
  }

  /**
   * 1) 3D Three-Cell (or 1-Cell when earthRotation=false) Circulation Arches
   * - Follows continuous sloping tropopause height from equator (~17 km) to poles (~9 km)
   * - Strictly radial vertical rising/sinking shafts with smooth quarter-arc corner fillets
   * - Clean ~4.4° latitude calm-belt gaps (ITCZ, Horse Latitudes ±30°, Subpolar ±60°, Poles)
   */
  _rebuildThreeCells(snap, state) {
    disposeGroup(this.cellsGroup);
    disposeGroup(this.shellsGroup);
    // Keep arrow positions across rebuilds (e.g. seasonal playback) so they keep gliding instead of resetting
    const prevPhases = this._cellAnimItems.map((it) => it.phase);
    this._cellAnimItems = [];
    this._restoreCellPhases = prevPhases;
    if (!state.showThreeCells && !state.showCellShells) return;

    const meridians = this.getActiveMeridians(state);
    // Real seasonal ITCZ migration (~0.55 * solarDeclination, slightly biased north by ~2°)
    const itcz = snap.solarDeclination * 0.55 + (state.aquaplanet ? 0 : 2.0);
    const rLow = 1.032;
    const rEq = 1.215;   // Equatorial tropopause (~17-18 km)
    const rPole = 1.115; // Polar tropopause (~8-9 km)
    const halfGap = 2.2; // 4.4° calm-belt spacing between adjacent vertical convection columns

    // Continuous equator-to-pole sloping tropopause curve so adjacent cells align cleanly
    const rTopAt = (lat) => {
      const d = lat >= itcz
        ? (lat - itcz) / Math.max(20, 90 - itcz)
        : (itcz - lat) / Math.max(20, 90 + itcz);
      const u = Math.max(0, Math.min(1, d));
      const h = Math.pow(Math.cos(u * Math.PI * 0.5), 1.35);
      return rPole + (rEq - rPole) * h;
    };

    let cellDefs;
    if (!state.earthRotation) {
      cellDefs = [
        { latRise: itcz + halfGap, latSink: 87.2,  name: '北半球單胞環流', kind: 'single' },
        { latRise: itcz - halfGap, latSink: -87.2, name: '南半球單胞環流', kind: 'single' },
      ];
    } else {
      const subN = Math.min(42, Math.max(22, 30 + itcz * 0.55));
      const subS = Math.max(-42, Math.min(-22, -30 + itcz * 0.55));
      const polN = Math.min(68, Math.max(54, 60 + itcz * 0.35));
      const polS = Math.max(-68, Math.min(-54, -60 + itcz * 0.35));

      cellDefs = [
        // Hadley cells: rise at ITCZ, sink at ±30°
        { latRise: itcz + halfGap, latSink: subN - halfGap, name: '哈德里胞 (Hadley)', kind: 'hadley' },
        { latRise: itcz - halfGap, latSink: subS + halfGap, name: '哈德里胞 (Hadley)', kind: 'hadley' },
        // Ferrel cells: thermally indirect (sink at ±30°, rise at ±60°)
        { latRise: polN - halfGap, latSink: subN + halfGap, name: '費雷爾胞 (Ferrel)', kind: 'ferrel' },
        { latRise: polS + halfGap, latSink: subS - halfGap, name: '費雷爾胞 (Ferrel)', kind: 'ferrel' },
        // Polar cells: rise at ±60°, sink at ±90°
        { latRise: polN + halfGap, latSink: 87.2,           name: '極胞 (Polar)',      kind: 'polar' },
        { latRise: polS - halfGap, latSink: -87.2,          name: '極胞 (Polar)',      kind: 'polar' },
      ];
    }

    // Physical thermal palette
    const cHot      = new THREE.Color('#fb7185'); // tropical warm rising
    const cWarm     = new THREE.Color('#fb923c'); // warm mid-level / ascending front
    const cDryWarm  = new THREE.Color('#fbbf24'); // adiabatic-warmed 30° dry surface air
    const cCoolSky  = new THREE.Color('#7dd3fc'); // cool upper-mid air
    const cCold     = new THREE.Color('#38bdf8'); // cold upper radiative / polar surface
    const cPolar    = new THREE.Color('#3b82f6'); // deep polar cold sinking

    const colorAlongBranch = (kind, branch, f) => {
      if (kind === 'hadley') {
        if (branch === 'rise') return cHot.clone().lerp(cWarm, f);
        if (branch === 'top')  return cWarm.clone().lerp(cCold, f);
        if (branch === 'sink') return cCold.clone().lerp(cDryWarm, f); // adiabatic warming on descent
        return cDryWarm.clone().lerp(cHot, f);                          // warms moving toward equator
      }
      if (kind === 'ferrel') {
        if (branch === 'rise') return cWarm.clone().lerp(cCoolSky, f);
        if (branch === 'top')  return cCoolSky.clone().lerp(cCold, f);
        if (branch === 'sink') return cCold.clone().lerp(cDryWarm, f);
        return cDryWarm.clone().lerp(cWarm, f);
      }
      if (kind === 'polar') {
        if (branch === 'rise') return cCoolSky.clone().lerp(cCold, f);
        if (branch === 'top')  return cCold.clone().lerp(cPolar, f);
        if (branch === 'sink') return cPolar.clone().lerp(cCold, f);
        return cCold.clone().lerp(cCoolSky, f);
      }
      // single non-rotating cell
      if (branch === 'rise') return cHot.clone().lerp(cWarm, f);
      if (branch === 'top')  return cWarm.clone().lerp(cPolar, f);
      if (branch === 'sink') return cPolar.clone().lerp(cCold, f);
      return cCold.clone().lerp(cHot, f);
    };

    const tubeScale = state.cellTubeScale || 1.0;
    const arrowGeo = new THREE.ConeGeometry(0.0135 * tubeScale, 0.035 * tubeScale, 10);
    arrowGeo.rotateX(Math.PI / 2);

    // Helper: build smooth closed 2D (lat, r, color) cross-section loop for a cell
    const buildCellProfile = (cell) => {
      const { latRise, latSink, kind } = cell;
      const dir = Math.sign(latSink - latRise) || 1;
      const latSpan = Math.abs(latSink - latRise);

      const rTopR = rTopAt(latRise);
      const rTopS = rTopAt(latSink);
      const cLat = Math.min(4.0, latSpan * 0.22);
      const cRR = Math.min(0.036, (rTopR - rLow) * 0.30);
      const cRS = Math.min(0.036, (rTopS - rLow) * 0.30);

      const prof = []; // { lat, r, col }
      const pushP = (lat, r, col) => prof.push({ lat, r, col });

      const nVert = 6;
      const nCorner = 5;
      const nHoriz = 12;
      const latTopStart = latRise + dir * cLat;
      const latTopEnd = latSink - dir * cLat;

      // 1. Rising vertical shaft
      for (let k = 0; k < nVert; k++) {
        const f = k / nVert;
        const r = (rLow + cRR) + ((rTopR - cRR) - (rLow + cRR)) * f;
        pushP(latRise, r, colorAlongBranch(kind, 'rise', 0.15 + f * 0.7));
      }
      // 2. Top-rise corner fillet
      for (let k = 0; k < nCorner; k++) {
        const f = k / nCorner;
        const a = Math.PI - f * (Math.PI * 0.5);
        const lat = latRise + dir * cLat * (1 + Math.cos(a));
        const r = (rTopAt(lat) - cRR) + cRR * Math.sin(a);
        pushP(lat, r, colorAlongBranch(kind, 'rise', 0.85 + f * 0.15));
      }
      // 3. Sloping upper tropopause branch
      for (let k = 0; k < nHoriz; k++) {
        const f = k / nHoriz;
        const lat = latTopStart + (latTopEnd - latTopStart) * f;
        pushP(lat, rTopAt(lat), colorAlongBranch(kind, 'top', f));
      }
      // 4. Top-sink corner fillet
      for (let k = 0; k < nCorner; k++) {
        const f = k / nCorner;
        const a = Math.PI * 0.5 - f * (Math.PI * 0.5);
        const lat = latSink - dir * cLat * (1 - Math.cos(a));
        const r = (rTopAt(lat) - cRS) + cRS * Math.sin(a);
        pushP(lat, r, colorAlongBranch(kind, 'sink', f * 0.15));
      }
      // 5. Sinking vertical shaft
      for (let k = 0; k < nVert; k++) {
        const f = k / nVert;
        const r = (rTopS - cRS) - ((rTopS - cRS) - (rLow + cRS)) * f;
        pushP(latSink, r, colorAlongBranch(kind, 'sink', 0.15 + f * 0.7));
      }
      // 6. Bottom-sink corner fillet
      for (let k = 0; k < nCorner; k++) {
        const f = k / nCorner;
        const a = -f * (Math.PI * 0.5);
        const lat = latSink - dir * cLat * (1 - Math.cos(a));
        const r = (rLow + cRS) + cRS * Math.sin(a);
        pushP(lat, r, colorAlongBranch(kind, 'sink', 0.85 + f * 0.15));
      }
      // 7. Concentric surface return branch
      for (let k = 0; k < nHoriz; k++) {
        const f = k / nHoriz;
        const lat = latTopEnd + (latTopStart - latTopEnd) * f;
        pushP(lat, rLow, colorAlongBranch(kind, 'bottom', f));
      }
      // 8. Bottom-rise corner fillet
      for (let k = 0; k < nCorner; k++) {
        const f = k / nCorner;
        const a = -Math.PI * 0.5 - f * (Math.PI * 0.5);
        const lat = latRise + dir * cLat * (1 + Math.cos(a));
        const r = (rLow + cRR) + cRR * Math.sin(a);
        pushP(lat, r, colorAlongBranch(kind, 'rise', f * 0.15));
      }
      return { prof, dir };
    };

    const cellProfiles = cellDefs.map((cell) => ({ cell, ...buildCellProfile(cell) }));

    // A) Optional 360° Full-Globe Translucent Three-Cell Shells enveloping Earth
    if (state.showCellShells) {
      const shellMat = new THREE.ShaderMaterial({
        uniforms: this._shellUniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        vertexShader: `
          attribute vec3 aColor;
          attribute float aAgree;
          varying vec3 vColor;
          varying float vAgree;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vPosW;
          void main() {
            vColor = aColor;
            vAgree = aAgree;
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vPosW = wp.xyz;
            vNormalW = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uAgreeOn;
          varying vec3 vColor;
          varying float vAgree;
          varying vec2 vUv;
          varying vec3 vNormalW;
          varying vec3 vPosW;
          void main() {
            vec3 viewDir = normalize(cameraPosition - vPosW);
            float ndv = abs(dot(normalize(vNormalW), viewDir));
            float fres = pow(1.0 - ndv, 1.85);

            // Animated luminous flow bands traveling in the exact circulation direction (vUv.y)
            float phase = fract(vUv.y * 8.0 - uTime * 0.95);
            float band = smoothstep(0.0, 0.25, phase) * smoothstep(0.82, 0.28, phase);

            // Subtle longitudinal structural ribs (every 30 deg) so 3D shell curvature pops
            float lonLine = fract(vUv.x * 12.0);
            float rib = smoothstep(0.04, 0.0, lonLine) + smoothstep(0.96, 1.0, lonLine);

            // Translucent glass center + vivid Fresnel outer silhouette & vertical walls
            float alpha = clamp(0.11 + fres * 0.44 + band * 0.16 + rib * 0.09, 0.08, 0.72);
            vec3 col = vColor * (0.92 + band * 0.45 + fres * 0.35) + vec3(0.12, 0.16, 0.22) * rib;

            // Advanced agreement mode (off = untouched): near a rising/sinking branch, real 500 hPa
            // vertical motion in the same direction makes the shell denser and brighter; the opposite
            // direction fades it and tints it violet so the conflict stands out instead of vanishing.
            if (uAgreeOn > 0.5) {
              float agree = clamp(vAgree, 0.0, 1.0);
              float clash = clamp(-vAgree, 0.0, 1.0);
              // Additive alpha so the effect also shows where the shell faces the camera (glass centre),
              // not only on the bright Fresnel rims. Conflict: rims fade, colour turns violet but stays visible.
              alpha = alpha + 0.30 * agree;
              alpha = alpha * (1.0 - 0.40 * clash) + 0.10 * clash;
              alpha = min(0.9, alpha);
              col = col * (1.0 + 0.45 * agree);
              col = mix(col, vec3(0.62, 0.38, 1.0) * (0.95 + band * 0.35), clash); // blue-violet: distinct from the warm pinks
            }
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

      const nLonSeg = 72;
      this._shellBuildSerial++;
      for (const { cell, prof, dir } of cellProfiles) {
        const nP = prof.length;
        const rows = nP + 1;
        const colsLon = nLonSeg + 1;
        const positions = new Float32Array(rows * colsLon * 3);
        const colors = new Float32Array(rows * colsLon * 3);
        const uvs = new Float32Array(rows * colsLon * 2);
        const agree = new Float32Array(rows * colsLon); // filled by _updateShellAgreement
        const vLat = new Float32Array(rows * colsLon);
        const vLon = new Float32Array(rows * colsLon);
        const indices = [];

        for (let vi = 0; vi < rows; vi++) {
          const p = prof[vi % nP];
          const vFrac = vi / nP;
          for (let ui = 0; ui < colsLon; ui++) {
            const uFrac = ui / nLonSeg;
            const lon = -180 + uFrac * 360;
            const pos = latLonToVec3(p.lat, lon, p.r);
            const idx = vi * colsLon + ui;
            positions[idx * 3] = pos.x;
            positions[idx * 3 + 1] = pos.y;
            positions[idx * 3 + 2] = pos.z;
            colors[idx * 3] = p.col.r;
            colors[idx * 3 + 1] = p.col.g;
            colors[idx * 3 + 2] = p.col.b;
            uvs[idx * 2] = uFrac;
            uvs[idx * 2 + 1] = vFrac;
            vLat[idx] = p.lat;
            vLon[idx] = lon;
          }
        }

        for (let vi = 0; vi < nP; vi++) {
          for (let ui = 0; ui < nLonSeg; ui++) {
            const a = vi * colsLon + ui;
            const b = a + 1;
            const c = (vi + 1) * colsLon + ui;
            const d = c + 1;
            if (dir > 0) {
              indices.push(a, b, d, a, d, c);
            } else {
              indices.push(a, d, b, a, c, d);
            }
          }
        }

        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geo.setAttribute('aAgree', new THREE.BufferAttribute(agree, 1));
        geo.setIndex(indices);
        geo.computeVertexNormals();

        const mesh = new THREE.Mesh(geo, shellMat);
        mesh.renderOrder = 5;
        // Kept for the agreement mode: vertex positions in lat/lon and this cell's branch latitudes
        mesh.userData.agree = { vLat, vLon, latRise: cell.latRise, latSink: cell.latSink };
        this.shellsGroup.add(mesh);
      }
    }

    // B) Crisp Meridian Cross-Section Arches & Animated Cones
    if (state.showThreeCells) {
      meridians.forEach((lon, mIdx) => {
        const arcPts = [];
        for (let lat = -88; lat <= 88; lat += 4) arcPts.push(latLonToVec3(lat, lon, 1.012));
        const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
        const arcMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.28 });
        this.cellsGroup.add(new THREE.Line(arcGeo, arcMat));

        for (const { cell, prof } of cellProfiles) {
          const pts = prof.map((p) => latLonToVec3(p.lat, lon, p.r));
          const cols = prof.map((p) => p.col);

          const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
          const tubularSegs = 80;
          const radialSegs = 8;
          const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, 0.0068 * tubeScale, radialSegs, true);

          const posAttr = tubeGeo.attributes.position;
          const vColors = new Float32Array(posAttr.count * 3);
          const nCol = cols.length;
          for (let seg = 0; seg <= tubularSegs; seg++) {
            const frac = ((seg % tubularSegs) / tubularSegs) * nCol;
            const idx0 = Math.floor(frac) % nCol;
            const idx1 = (idx0 + 1) % nCol;
            const col = cols[idx0].clone().lerp(cols[idx1], frac - Math.floor(frac));
            for (let k = 0; k <= radialSegs; k++) {
              const vi = seg * (radialSegs + 1) + k;
              if (vi < posAttr.count) {
                vColors[vi * 3] = col.r;
                vColors[vi * 3 + 1] = col.g;
                vColors[vi * 3 + 2] = col.b;
              }
            }
          }
          tubeGeo.setAttribute('color', new THREE.BufferAttribute(vColors, 3));

          const tubeMat = new THREE.MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.85,
            depthWrite: true,
          });
          const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
          tubeMesh.renderOrder = 2;
          this.cellsGroup.add(tubeMesh);

          for (let a = 0; a < 3; a++) {
            const coneMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
            const cone = new THREE.Mesh(arrowGeo, coneMat);
            cone.renderOrder = 2;
            this.cellsGroup.add(cone);
            const prev = this._restoreCellPhases ? this._restoreCellPhases[this._cellAnimItems.length] : undefined;
            this._cellAnimItems.push({
              curve,
              mesh: cone,
              phase: Number.isFinite(prev) ? prev : a / 3,
              speed: 0.13,
            });
          }

          if (mIdx === 0) {
            const midLat = (cell.latRise + cell.latSink) * 0.5;
            this._labels.push({
              pos: latLonToVec3(midLat, lon, rTopAt(midLat) + 0.042),
              text: cell.name,
              style: 'cell',
              priority: 2,
            });
          }
        }

        if (mIdx === 0) {
          this._labels.push({
            pos: latLonToVec3(itcz, lon, rLow + 0.025),
            text: '▲ ITCZ 赤道無風帶上升',
            style: 'rise',
            priority: 1,
          });
          if (state.earthRotation) {
            const subN = Math.min(42, Math.max(22, 30 + itcz * 0.55));
            const subS = Math.max(-42, Math.min(-22, -30 + itcz * 0.55));
            this._labels.push({
              pos: latLonToVec3(subN, lon, rLow + 0.025),
              text: '▼ 副熱帶高壓下沉（馬緯度）',
              style: 'sink',
              priority: 1,
            });
            this._labels.push({
              pos: latLonToVec3(subS, lon, rLow + 0.025),
              text: '▼ 副熱帶高壓下沉',
              style: 'sink',
              priority: 2,
            });
          }
        }
      });
    } else if (state.showCellShells) {
      // Labels still appear cleanly even when only 360° shells are enabled
      const labelLon = meridians[0] ?? 120;
      for (const { cell } of cellProfiles) {
        const midLat = (cell.latRise + cell.latSink) * 0.5;
        this._labels.push({
          pos: latLonToVec3(midLat, labelLon, rTopAt(midLat) + 0.042),
          text: cell.name,
          style: 'cell',
          priority: 2,
        });
      }
    }
  }

  /**
   * 2) Global 3D Vertical Velocity Columns (500 hPa omega)
   * Negative omega = rising warm air (coral/red arrows pointing up)
   * Positive omega = sinking cool air (cyan/blue arrows pointing down)
   */
  _rebuildVerticalColumns(snap, state) {
    disposeGroup(this.verticalGroup);
    if (!state.showVerticalFlow) return;

    const riseMat = new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.72 });
    const sinkMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.68 });
    const upAxis = new THREE.Vector3(0, 1, 0);

    for (let lat = -65; lat <= 65; lat += 12) {
      const lonStep = Math.abs(lat) > 45 ? 24 : 18;
      for (let lon = -180; lon < 180; lon += lonStep) {
        const w = snap.sample('omega500', lat, lon);
        if (!Number.isFinite(w) || Math.abs(w) < 0.018) continue;

        const isRising = w < 0;
        const mag = Math.min(1.0, (Math.abs(w) - 0.018) / 0.065);
        const h = 0.032 + mag * 0.075;

        const geo = new THREE.ConeGeometry(0.013, h, 6);
        const mesh = new THREE.Mesh(geo, isRising ? riseMat : sinkMat);

        const surfacePos = latLonToVec3(lat, lon, 1.015 + h * 0.5);
        const normal = surfacePos.clone().normalize();
        mesh.position.copy(surfacePos);
        // Rising points outward (+normal), sinking points inward (-normal)
        mesh.quaternion.setFromUnitVectors(upAxis, isRising ? normal : normal.clone().negate());
        this.verticalGroup.add(mesh);
      }
    }
  }

  /**
   * 3) Trade Winds & Seasonal Monsoon Thematic Highlight Overlay
   */
  _rebuildMonsoonOverlay(snap, state) {
    disposeGroup(this.monsoonGroup);
    if (!state.showMonsoonOverlay || !state.earthRotation) return;

    const decl = snap.solarDeclination;
    const isNHWinter = decl < -4;
    const isNHSummer = decl > 4;
    const itcz = decl * 0.55 + (state.aquaplanet ? 0 : 2.0);

    // Draw glowing dashed/solid ITCZ line around the globe
    const itczPts = [];
    for (let lon = -180; lon <= 180; lon += 4) {
      // Real ITCZ bends slightly farther north over Asian/Indian landmass in NH summer
      let localItcz = itcz;
      if (!state.aquaplanet && isNHSummer && lon > 55 && lon < 125) {
        localItcz += 9 * Math.sin(((lon - 55) / 70) * Math.PI);
      }
      itczPts.push(latLonToVec3(localItcz, lon, 1.013));
    }
    const itczGeo = new THREE.BufferGeometry().setFromPoints(itczPts);
    const itczMat = new THREE.LineBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.72 });
    this.monsoonGroup.add(new THREE.Line(itczGeo, itczMat));

    // Trade wind & Westerly labels (always valid when Earth rotates)
    this._labels.push(
      { pos: latLonToVec3(16 + itcz * 0.3, -155, 1.03), text: '↙ 東北信風帶', style: 'trade', priority: 2 },
      { pos: latLonToVec3(-16 + itcz * 0.3, -145, 1.03), text: '↖ 東南信風帶', style: 'trade', priority: 2 },
      { pos: latLonToVec3(45, -165, 1.03), text: '→ 盛行西風帶', style: 'trade', priority: 3 },
      { pos: latLonToVec3(-48, 150, 1.03), text: '→ 南半球盛行西風', style: 'trade', priority: 3 }
    );

    if (state.aquaplanet) return;

    // Seasonal East Asian & South Asian (Indian) Monsoon Arrows & Labels
    const addRibbonArrow = (coords, colorHex) => {
      const pts = coords.map(([lat, lon]) => latLonToVec3(lat, lon, 1.02));
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, 0.0065, 6, false),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 })
      );
      this.monsoonGroup.add(tube);
      const endPt = curve.getPoint(1);
      const tangent = curve.getTangent(1);
      const head = new THREE.Mesh(
        new THREE.ConeGeometry(0.017, 0.042, 8),
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      head.position.copy(endPt);
      head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
      this.monsoonGroup.add(head);
    };

    if (isNHSummer) {
      // East Asian Summer SW/SE Monsoon
      addRibbonArrow([[10, 108], [18, 115], [25, 121], [32, 125]], 0xfb923c);
      addRibbonArrow([[16, 138], [24, 130], [32, 122]], 0xfbbf24);
      // South Asian / Somali Cross-Equatorial SW Monsoon
      addRibbonArrow([[-8, 52], [4, 56], [14, 68], [20, 78]], 0xfb923c);
      this._labels.push(
        { pos: latLonToVec3(23, 118, 1.045), text: '↗ 東亞夏季西南季風', style: 'monsoon-warm', priority: 1 },
        { pos: latLonToVec3(14, 68, 1.045), text: '↗ 印度夏季西南季風', style: 'monsoon-warm', priority: 1 }
      );
    } else if (isNHWinter) {
      // East Asian Winter NE Monsoon from Siberian High
      addRibbonArrow([[44, 115], [34, 121], [25, 121], [15, 114]], 0x38bdf8);
      // South Asian Winter NE Monsoon
      addRibbonArrow([[26, 82], [18, 76], [8, 68]], 0x38bdf8);
      this._labels.push(
        { pos: latLonToVec3(27, 122, 1.045), text: '↙ 東亞冬季東北季風', style: 'monsoon-cool', priority: 1 },
        { pos: latLonToVec3(16, 75, 1.045), text: '↙ 印度冬季東北季風', style: 'monsoon-cool', priority: 2 }
      );
    } else {
      this._labels.push(
        { pos: latLonToVec3(24, 121, 1.04), text: '⇄ 東亞季風轉換期', style: 'trade', priority: 2 }
      );
    }
  }

  /**
   * 4) 3D Synoptic Weather Charts (Surface MSLP Isobars + 500 hPa Geopotential + Fronts + H/L)
   */
  _rebuildSynopticOverlay(snap, state) {
    disposeGroup(this.synopticGroup);

    // Surface MSLP Isobars (every 4 hPa)
    if (state.showSurfaceIsobars) {
      const slpLevels = [];
      for (let p = 972; p <= 1052; p += 4) slpLevels.push(p);
      const contours = extractContours(snap.fields.slp, slpLevels, 1);

      const normalPts = [];
      const boldPts = [];
      for (const c of contours) {
        const isBold = c.level % 8 === 0;
        const target = isBold ? boldPts : normalPts;
        for (const [lon1, lat1, lon2, lat2] of c.segments) {
          const p1 = latLonToVec3(lat1, lon1 > 180 ? lon1 - 360 : lon1, 1.012);
          const p2 = latLonToVec3(lat2, lon2 > 180 ? lon2 - 360 : lon2, 1.012);
          target.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
        }
        if (isBold) {
          for (const [lon, lat] of c.labels) {
            this._labels.push({
              pos: latLonToVec3(lat, lon > 180 ? lon - 360 : lon, 1.015),
              text: `${c.level}`,
              style: 'isobar',
              priority: 4,
            });
          }
        }
      }

      if (normalPts.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(normalPts, 3));
        this.synopticGroup.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({
          color: 0xf8fafc, transparent: true, opacity: 0.45,
        })));
      }
      if (boldPts.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(boldPts, 3));
        this.synopticGroup.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({
          color: 0xffffff, transparent: true, opacity: 0.78,
        })));
      }

      // Detect High / Low centers
      const centers = detectPressureCenters(snap.fields.slp);
      for (const ct of centers) {
        const lon180 = ct.lon > 180 ? ct.lon - 360 : ct.lon;
        this._labels.push({
          pos: latLonToVec3(ct.lat, lon180, 1.022),
          text: ct.type,
          subtext: `${ct.name ? ct.name + ' ' : ''}${Math.round(ct.value)}`,
          style: ct.type === 'H' ? 'high' : 'low',
          priority: 0,
        });
      }
    }

    // 500 hPa Geopotential Height Contours (60 gpm intervals, 5880 gpm highlighted in bright gold!)
    if (state.showHgt500) {
      const hLevels = [];
      for (let h = 5040; h <= 5940; h += 60) hLevels.push(h);
      const contours = extractContours(snap.fields.hgt500, hLevels, 1);

      const regularPts = [];
      const line5880Pts = [];
      for (const c of contours) {
        const is5880 = c.level === 5880;
        const target = is5880 ? line5880Pts : regularPts;
        for (const [lon1, lat1, lon2, lat2] of c.segments) {
          const p1 = latLonToVec3(lat1, lon1 > 180 ? lon1 - 360 : lon1, is5880 ? 1.048 : 1.045);
          const p2 = latLonToVec3(lat2, lon2 > 180 ? lon2 - 360 : lon2, is5880 ? 1.048 : 1.045);
          target.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
        }
        if (is5880 || c.level % 120 === 0) {
          for (const [lon, lat] of c.labels) {
            this._labels.push({
              pos: latLonToVec3(lat, lon > 180 ? lon - 360 : lon, 1.050),
              text: is5880 ? '5880 副高線' : `${c.level}`,
              style: is5880 ? 'h5880' : 'h500',
              priority: is5880 ? 1 : 4,
            });
          }
        }
      }

      if (regularPts.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(regularPts, 3));
        this.synopticGroup.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({
          color: 0xfef08a, transparent: true, opacity: 0.55,
        })));
      }
      if (line5880Pts.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(line5880Pts, 3));
        this.synopticGroup.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({
          color: 0xf59e0b, transparent: true, opacity: 0.98,
        })));
      }

      // Troughs & Ridges
      const trs = detectTroughsAndRidges(snap.fields.hgt500);
      for (const m of trs) {
        const lon180 = m.lon > 180 ? m.lon - 360 : m.lon;
        this._labels.push({
          pos: latLonToVec3(m.lat, lon180, 1.055),
          text: m.type === 'R' ? '脊 Ridge' : '槽 Trough',
          style: m.type === 'R' ? 'ridge' : 'trough',
          priority: 2,
        });
      }
    }

    // 500 hPa Isotherms (every 6°C in magenta)
    if (state.showTemp500) {
      const tLevels = [-42, -36, -30, -24, -18, -12, -6, 0];
      const contours = extractContours(snap.fields.t500, tLevels, 1);
      const pts = [];
      for (const c of contours) {
        for (const [lon1, lat1, lon2, lat2] of c.segments) {
          const p1 = latLonToVec3(lat1, lon1 > 180 ? lon1 - 360 : lon1, 1.044);
          const p2 = latLonToVec3(lat2, lon2 > 180 ? lon2 - 360 : lon2, 1.044);
          pts.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
        }
      }
      if (pts.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        this.synopticGroup.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({
          color: 0xf472b6, transparent: true, opacity: 0.52,
        })));
      }
    }

    // Weather Fronts for historical East Asian synoptic cases
    if (state.showFronts && snap.caseMeta && snap.caseMeta.fronts && snap.caseMeta.fronts.length > 0) {
      for (const fr of snap.caseMeta.fronts) {
        const pts = fr.coords.map(([lat, lon]) => latLonToVec3(lat, lon, 1.016));
        const curve = new THREE.CatmullRomCurve3(pts);
        const col = fr.type === 'cold' ? 0x3b82f6 : fr.type === 'warm' ? 0xef4444 : 0xa855f7;
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 32, 0.006, 6, false),
          new THREE.MeshBasicMaterial({ color: col })
        );
        this.synopticGroup.add(tube);

        const mid = curve.getPoint(0.5);
        this._labels.push({
          pos: mid.clone().multiplyScalar(1.018),
          text: fr.type === 'cold' ? '▼ 冷鋒' : fr.type === 'warm' ? '● 暖鋒' : '▼● 梅雨滯留鋒',
          style: fr.type === 'cold' ? 'low' : 'monsoon-warm',
          priority: 0,
        });
      }
    }
  }

  animate(dt, elapsed = 0) {
    this._shellUniforms.uTime.value = elapsed;
    const safeDt = Math.max(0, dt);
    for (const item of this._cellAnimItems) {
      item.phase = ((item.phase + safeDt * item.speed) % 1 + 1) % 1;
      const nextPhase = (item.phase + 0.015) % 1;
      const pos = item.curve.getPointAt(item.phase);
      const next = item.curve.getPointAt(nextPhase);
      if (pos && next) {
        item.mesh.position.copy(pos);
        item.mesh.lookAt(next);
      }
    }
    for (const item of this._secCurAnimItems) {
      item.phase = ((item.phase + safeDt * item.speed) % 0.92 + 0.92) % 0.92;
      const pos = item.curve.getPointAt(item.phase);
      const next = item.curve.getPointAt(Math.min(0.99, item.phase + 0.03));
      if (pos && next) {
        item.mesh.position.copy(pos);
        item.mesh.lookAt(next);
      }
    }
    this.pressureSystems.animate(safeDt);
    this.cyclone3d.animate(safeDt);
    this.walker3d.animate(safeDt);
  }

  /**
   * Project 3D anchor coordinates to crisp 2D canvas labels (auto-occluded behind globe).
   */
  renderScreenLabels(camera, state) {
    const ctx = this.lctx;
    const w = this.labelsCanvas.width;
    const h = this.labelsCanvas.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.clearRect(0, 0, w, h);
    if (!state.showLabels || this._labels.length === 0) return;

    const camPos = camera.position;
    const camDir = camPos.clone().normalize();
    const placedBoxes = [];

    // Sort by priority (0 = highest like H/L centers)
    const sorted = [...this._labels].sort((a, b) => a.priority - b.priority);

    ctx.save();
    ctx.scale(dpr, dpr);
    const cssW = w / dpr;
    const cssH = h / dpr;

    for (const lb of sorted) {
      // Horizon occlusion check: dot(anchorNormal, camDir) > 0.14
      const anchorNorm = lb.pos.clone().normalize();
      if (anchorNorm.dot(camDir) < 0.15) continue;

      const proj = lb.pos.clone().project(camera);
      if (proj.z > 1) continue;
      const sx = (proj.x * 0.5 + 0.5) * cssW;
      const sy = (-proj.y * 0.5 + 0.5) * cssH;
      const boxW = lb.style === 'high' || lb.style === 'low' ? 68 : lb.text.length * 10 + 20;
      const boxH = lb.subtext ? 34 : 20;
      if (sx < boxW * 0.5 + 10 || sx > cssW - boxW * 0.5 - 10 || sy < 56 || sy > cssH - 100) continue;
      let overlaps = false;
      for (const b of placedBoxes) {
        if (Math.abs(sx - b.x) < (boxW + b.w) * 0.48 && Math.abs(sy - b.y) < (boxH + b.h) * 0.48) {
          overlaps = true;
          break;
        }
      }
      if (overlaps && lb.priority > 0) continue;
      placedBoxes.push({ x: sx, y: sy, w: boxW, h: boxH });

      this._drawStyledLabel(ctx, sx, sy, lb);
    }

    ctx.restore();
  }

  _drawStyledLabel(ctx, x, y, lb) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (lb.style === 'high' || lb.style === 'low') {
      const col = lb.style === 'high' ? '#38bdf8' : '#fb7185';
      ctx.font = '900 20px system-ui, sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(4, 10, 22, 0.85)';
      ctx.strokeText(lb.text, x, y - 4);
      ctx.fillStyle = col;
      ctx.fillText(lb.text, x, y - 4);
      if (lb.subtext) {
        ctx.font = '700 10.5px "Noto Sans TC", sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeText(lb.subtext, x, y + 12);
        ctx.fillStyle = '#f1f5f9';
        ctx.fillText(lb.subtext, x, y + 12);
      }
      return;
    }

    if (lb.style === 'isobar' || lb.style === 'h500') {
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(4, 10, 22, 0.82)';
      ctx.strokeText(lb.text, x, y);
      ctx.fillStyle = lb.style === 'h500' ? '#fde047' : '#e2e8f0';
      ctx.fillText(lb.text, x, y);
      return;
    }

    // Pill badge style for cells, monsoons, 5880 line, troughs/ridges
    ctx.font = '700 11px "Noto Sans TC", sans-serif';
    const tw = ctx.measureText(lb.text).width;
    const pw = tw + 14;
    const ph = 20;

    let bg = 'rgba(10, 18, 35, 0.82)';
    let border = 'rgba(148, 163, 184, 0.45)';
    let fg = '#f8fafc';

    if (lb.style === 'rise' || lb.style === 'monsoon-warm') {
      border = '#fb7185'; fg = '#fecdd3';
    } else if (lb.style === 'sink' || lb.style === 'monsoon-cool') {
      border = '#38bdf8'; fg = '#bae6fd';
    } else if (lb.style === 'h5880' || lb.style === 'ridge') {
      bg = 'rgba(120, 53, 15, 0.88)'; border = '#fbbf24'; fg = '#fef08a';
    } else if (lb.style === 'trough') {
      bg = 'rgba(30, 58, 138, 0.85)'; border = '#60a5fa'; fg = '#dbeafe';
    } else if (lb.style === 'cell') {
      border = '#fbbf24'; fg = '#fef3c7';
    } else if (lb.style === 'trade') {
      border = '#34d399'; fg = '#d1fae5';
    }

    ctx.beginPath();
    ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, 10);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = border;
    ctx.stroke();

    ctx.fillStyle = fg;
    ctx.fillText(lb.text, x, y + 0.5);
  }
}
