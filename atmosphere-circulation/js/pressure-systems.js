/**
 * Local high / low pressure circulation layer (real data).
 *
 * For every major sea-level-pressure centre this draws the textbook picture of 「氣壓與天氣型態」
 * from the real reanalysis fields instead of a schematic:
 *   - surface arrows on a ring around the centre, pointing along the real 1000 hPa wind
 *     (highs: outflow, clockwise in the NH; lows: inflow, counter-clockwise in the NH);
 *   - a lower-troposphere column in the textbook direction (high: sinking, low: rising),
 *     which the surface divergence / convergence in the data supports at almost every centre;
 *   - an upper column whose direction comes from the real 500 hPa omega at the centre.
 * When the two columns disagree the system is shallow (e.g. desert heat lows: low-level
 * convergence but sinking aloft), and it is labelled as such instead of being hidden.
 */
import * as THREE from '../vendor/three.module.min.js';
import { detectPressureCenters } from './contour.js';

function latLonToVec3(lat, lon, r = 1.0) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta)
  );
}

function disposeGroup(group) {
  while (group.children.length) {
    const c = group.children.pop();
    if (c.geometry) c.geometry.dispose();
    if (c.material) {
      if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
      else c.material.dispose();
    }
  }
}

/** Point at angular distance `distDeg` and bearing `bearingDeg` from (lat, lon) on the sphere */
function destination(lat, lon, distDeg, bearingDeg) {
  const d = (distDeg * Math.PI) / 180;
  const b = (bearingDeg * Math.PI) / 180;
  const p1 = (lat * Math.PI) / 180;
  const l1 = (lon * Math.PI) / 180;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: (p2 * 180) / Math.PI, lon: ((((l2 * 180) / Math.PI) + 540) % 360) - 180 };
}

function angularDistance(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const c = Math.sin(lat1 * r) * Math.sin(lat2 * r) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

function zonalMeanAt(arr, lat) {
  const j = Math.max(0, Math.min(72, Math.round((90 - lat) / 2.5)));
  let s = 0, n = 0;
  for (let i = 0; i < 144; i++) {
    const v = arr[j * 144 + i];
    if (Number.isFinite(v)) { s += v; n++; }
  }
  return n ? s / n : NaN;
}

const OMEGA_DEAD = 0.004; // Pa/s: weaker 500 hPa vertical motion counts as "no clear signal"

/** Label wording per system kind: [senior, junior] */
const KIND_TEXT = {
  'deep-high':    ['動力高壓：深厚下沉', '高壓：下沉、向外吹（晴）'],
  'cold-high':    ['冷高壓：淺層冷空氣堆積', '冷高壓：下沉、向外吹（晴冷）'],
  'shallow-high': ['淺層高壓：高空反而上升', '高壓：向外吹'],
  'high':         ['高壓：地面輻散', '高壓：向外吹'],
  'deep-low':     ['動力低壓：輻合上升', '低壓：輻合、上升（雨）'],
  'thermal-low':  ['熱低壓：淺層，高空下沉', '熱低壓：上升很淺（乾）'],
  'shallow-low':  ['淺層低壓：高空下沉', '低壓：向內吹'],
  'low':          ['低壓：地面輻合', '低壓：向內吹'],
};

/**
 * Pick and classify the major pressure systems of a snapshot.
 * Exported so it can be tested on its own.
 */
export function classifyPressureSystems(snap, { maxCount = 16, minAnom = 4, minSpacing = 12 } = {}) {
  const f = snap.fields;
  if (!f || !f.slp || !f.omega500) return [];
  const centers = detectPressureCenters(f.slp);
  const rows = [];
  for (const ct of centers) {
    if (Math.abs(ct.lat) > 66) continue; // circumpolar trough / ice sheets: skip
    const elev = f.elev ? snap.sample('elev', ct.lat, ct.lon) : 0;
    if (elev > 2200) continue; // plateau SLP is a reduction artefact (Tibet, Andes)
    const anom = ct.value - 1013.25;
    if (Math.abs(anom) < minAnom) continue;

    let om = 0, n = 0;
    for (let dy = -2.5; dy <= 2.5; dy += 2.5) {
      for (let dx = -2.5; dx <= 2.5; dx += 2.5) {
        const v = snap.sample('omega500', ct.lat + dy, ct.lon + dx);
        if (Number.isFinite(v)) { om += v; n++; }
      }
    }
    om = n ? om / n : 0;
    const t2 = f.t2m ? snap.sample('t2m', ct.lat, ct.lon) : NaN;
    const t2Anom = f.t2m ? t2 - zonalMeanAt(f.t2m, ct.lat) : 0;

    const isHigh = ct.type === 'H';
    const lowerDir = isHigh ? -1 : 1; // +1 = rising
    const upperDir = Math.abs(om) < OMEGA_DEAD ? 0 : (om < 0 ? 1 : -1);

    let kind;
    if (isHigh) {
      if (t2Anom <= -6) kind = 'cold-high';
      else if (upperDir < 0) kind = 'deep-high';
      else if (upperDir > 0) kind = 'shallow-high';
      else kind = 'high';
    } else if (upperDir < 0) {
      kind = Number.isFinite(t2) && t2 >= 20 ? 'thermal-low' : 'shallow-low';
    } else if (upperDir > 0) {
      kind = 'deep-low';
    } else {
      kind = 'low';
    }

    const special = kind === 'cold-high' || kind === 'thermal-low' || kind === 'shallow-low' || kind === 'shallow-high';
    rows.push({
      type: ct.type, lat: ct.lat, lon: ct.lon > 180 ? ct.lon - 360 : ct.lon, value: ct.value, name: ct.name || '',
      omega: om, t2, t2Anom, lowerDir, upperDir, kind,
      score: Math.abs(anom) + (ct.name ? 10 : 0) + (special ? 6 : 0),
    });
  }
  rows.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const r of rows) {
    if (picked.length >= maxCount) break;
    if (picked.some((p) => angularDistance(p.lat, p.lon, r.lat, r.lon) < minSpacing)) continue;
    picked.push(r);
  }
  return picked;
}

export class PressureSystemsLayer {
  constructor(group) {
    this.group = group;
    this._anim = []; // { mesh, a, b, phase, speed, size }
    this.systems = [];
  }

  /** Rebuild for a snapshot; pushes screen labels into `labelsOut` (the overlay label list). */
  rebuild(snap, state, labelsOut) {
    disposeGroup(this.group);
    this._anim = [];
    this.systems = [];
    if (!state.showPressureSystems) return;

    const systems = classifyPressureSystems(snap);
    this.systems = systems;
    const senior = state.eduLevel !== 'junior';

    const colHigh = 0x38bdf8;
    const colLow = 0xfb7185;
    const colRise = 0xfb7185;
    const colSink = 0x38bdf8;
    const matRing = { [colHigh]: new THREE.LineBasicMaterial({ color: colHigh, transparent: true, opacity: 0.5, depthWrite: false }),
                      [colLow]: new THREE.LineBasicMaterial({ color: colLow, transparent: true, opacity: 0.5, depthWrite: false }) };
    const matArrow = { [colHigh]: new THREE.MeshBasicMaterial({ color: colHigh, transparent: true, opacity: 0.95 }),
                       [colLow]: new THREE.MeshBasicMaterial({ color: colLow, transparent: true, opacity: 0.95 }) };
    const matShaft = { [colRise]: new THREE.MeshBasicMaterial({ color: colRise, transparent: true, opacity: 0.45, depthWrite: false }),
                       [colSink]: new THREE.MeshBasicMaterial({ color: colSink, transparent: true, opacity: 0.45, depthWrite: false }) };
    const matHead = { [colRise]: new THREE.MeshBasicMaterial({ color: colRise }),
                      [colSink]: new THREE.MeshBasicMaterial({ color: colSink }) };
    const upAxis = new THREE.Vector3(0, 1, 0);
    const surfArrowGeo = new THREE.ConeGeometry(0.011, 0.034, 8);

    const RING = 5.5;       // degrees from the centre
    const R_SURF = 1.022;   // surface arrows
    const R_LOW0 = 1.016, R_LOW1 = 1.074; // lower troposphere (textbook direction)
    const R_UP0 = 1.084, R_UP1 = 1.17;    // upper troposphere (real 500 hPa omega)

    const addColumn = (sys, r0, r1, dir, strength) => {
      if (!dir) return;
      const col = dir > 0 ? colRise : colSink;
      const base = latLonToVec3(sys.lat, sys.lon, r0);
      const top = latLonToVec3(sys.lat, sys.lon, r1);
      const len = base.distanceTo(top);
      const radius = 0.006 + 0.007 * strength;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10, 1, true), matShaft[col]);
      shaft.position.copy(base.clone().add(top).multiplyScalar(0.5));
      shaft.quaternion.setFromUnitVectors(upAxis, top.clone().sub(base).normalize());
      this.group.add(shaft);
      // Moving arrowhead along the column in the flow direction
      const headGeo = new THREE.ConeGeometry(radius * 2.4, 0.04, 10);
      const head = new THREE.Mesh(headGeo, matHead[col]);
      const from = dir > 0 ? base : top;
      const to = dir > 0 ? top : base;
      head.quaternion.setFromUnitVectors(upAxis, to.clone().sub(from).normalize());
      this.group.add(head);
      this._anim.push({ mesh: head, a: from, b: to, phase: Math.random(), speed: 0.35 + 0.35 * strength });
    };

    for (const sys of systems) {
      const isHigh = sys.type === 'H';
      const typeCol = isHigh ? colHigh : colLow;

      // 1) Ring outline marking the system
      const ringPts = [];
      for (let b = 0; b <= 360; b += 8) {
        const p = destination(sys.lat, sys.lon, RING, b);
        ringPts.push(latLonToVec3(p.lat, p.lon, R_SURF - 0.003));
      }
      this.group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), matRing[typeCol]));

      // 2) Surface arrows along the real 1000 hPa wind
      for (let b = 0; b < 360; b += 45) {
        const p = destination(sys.lat, sys.lon, RING, b);
        const u = snap.sample('u1000', p.lat, p.lon);
        const v = snap.sample('v1000', p.lat, p.lon);
        const spd = Math.hypot(u, v);
        if (!Number.isFinite(spd) || spd < 0.6) continue;
        const pos = latLonToVec3(p.lat, p.lon, R_SURF);
        const east = latLonToVec3(p.lat, p.lon + 0.05, R_SURF).sub(pos).normalize();
        const north = latLonToVec3(p.lat + 0.05, p.lon, R_SURF).sub(pos).normalize();
        const dir = east.multiplyScalar(u).add(north.multiplyScalar(v)).normalize();
        const travel = 0.016 + 0.022 * Math.min(1, spd / 10);
        const cone = new THREE.Mesh(surfArrowGeo, matArrow[typeCol]);
        cone.quaternion.setFromUnitVectors(upAxis, dir);
        this.group.add(cone);
        this._anim.push({
          mesh: cone,
          a: pos.clone().addScaledVector(dir, -travel),
          b: pos.clone().addScaledVector(dir, travel),
          phase: (b / 360),
          speed: 0.45,
        });
      }

      // 3) Lower column: textbook direction. 4) Upper column: real 500 hPa omega
      addColumn(sys, R_LOW0, R_LOW1, sys.lowerDir, 0.6);
      const upStrength = Math.min(1, Math.abs(sys.omega) / 0.05);
      addColumn(sys, R_UP0, R_UP1, sys.upperDir, upStrength);

      // 5) Label above the column
      const [seniorText, juniorText] = KIND_TEXT[sys.kind];
      // Placed just outside the ring on its poleward side, so it never hides the column itself
      const lp = destination(sys.lat, sys.lon, RING + 2.5, sys.lat >= 0 ? 0 : 180);
      labelsOut.push({
        pos: latLonToVec3(lp.lat, lp.lon, R_SURF),
        text: senior ? seniorText : juniorText,
        style: isHigh ? 'sink' : 'rise',
        priority: 1,
      });
    }
  }

  animate(dt) {
    const step = Math.max(0, Math.min(dt, 0.1));
    for (const it of this._anim) {
      it.phase = (it.phase + step * it.speed) % 1;
      it.mesh.position.lerpVectors(it.a, it.b, it.phase);
      // fade in/out by size so the loop restart is invisible
      const s = Math.sin(Math.PI * it.phase);
      it.mesh.scale.setScalar(0.25 + 0.75 * s);
    }
  }
}
