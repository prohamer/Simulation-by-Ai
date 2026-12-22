/**
 * Phase D1: Mid-Latitude Extratropical Cyclone & 3D Cold / Warm / Occluded Fronts Module.
 * - Mounts an interactive 3D Bjerknes Cyclone model onto the Three.js globe (North Pacific 40°N, 152°E)
 *   with steep blue Cold Front wedge + Cumulonimbus towers, gentle red Warm Front ramp + layered Stratus deck,
 *   warm/cold air-mass airflow arrows, and lifecycle evolution (Incipient -> Mature -> Occluded).
 * - Renders a synced animated 2D meteorological vertical cross-section canvas (0-12 km) showing
 *   Cold Front vs Warm Front vs Occluded Front slopes, cloud genera (Cb / Ns / As / Ci), and precipitation zones.
 */
import * as THREE from '../vendor/three.module.min.js';

/**
 * Lifecycle stage at which the cold front catches the warm front (start of occlusion).
 * Shared by the 3D model, the 2D cross-section and the UI stage label so all three agree.
 */
export const OCCLUSION_STAGE = 0.62;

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
    const ch = group.children.pop();
    if (ch.children && ch.children.length > 0) disposeGroup(ch);
    if (ch.geometry) ch.geometry.dispose();
    if (ch.material) {
      if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
      else ch.material.dispose();
    }
  }
}

export const CYCLONE_CENTER = { lat: 41, lon: 152 };

export class Cyclone3DModel {
  constructor(globeGroup) {
    this.group = new THREE.Group();
    this.group.visible = false;
    globeGroup.add(this.group);
    this._animArrows = [];
    this._lastStage = -1;
    this._labels = [];
  }

  getLabels() {
    return this.group.visible ? this._labels : [];
  }

  /**
   * stage in [0..1]: 0 = 初生波動, 0.5 = 成熟冷暖鋒, 1.0 = 囚錮期
   */
  sync(visible, stage = 0.5) {
    this.group.visible = Boolean(visible);
    if (!visible) return;
    if (Math.abs(stage - this._lastStage) < 0.015 && this.group.children.length > 0) return;
    this._lastStage = stage;
    this._rebuild(stage);
  }

  _rebuild(stage) {
    disposeGroup(this.group);
    this._animArrows = [];
    this._labels = [];

    const cLat = CYCLONE_CENTER.lat;
    const cLon = CYCLONE_CENTER.lon;

    // 1. Concentric Low-Pressure Isobars around Cyclone Center
    for (let ring = 1; ring <= 3; ring++) {
      const rx = 5.5 * ring;
      const ry = 4.2 * ring;
      const pts = [];
      for (let a = 0; a <= 360; a += 10) {
        const rad = (a * Math.PI) / 180;
        pts.push(latLonToVec3(cLat + Math.sin(rad) * ry, cLon + Math.cos(rad) * rx, 1.013));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.72 - ring * 0.14 });
      this.group.add(new THREE.Line(geo, mat));
    }

    // Evolution geometry: as stage increases 0 -> 1, cold front swings eastward to catch warm front -> occlusion!
    const occlLen = Math.max(0, (stage - OCCLUSION_STAGE) / (1 - OCCLUSION_STAGE)); // 0..1 occluded fraction
    const tripleLat = cLat - occlLen * 5.2;
    const tripleLon = cLon + occlLen * 5.8;

    // 2. Occluded Front (Purple) once stage passes OCCLUSION_STAGE
    if (occlLen > 0.02) {
      const occPts = [
        latLonToVec3(cLat, cLon, 1.016),
        latLonToVec3((cLat + tripleLat) * 0.5 + 0.6, (cLon + tripleLon) * 0.5 + 1.2, 1.016),
        latLonToVec3(tripleLat, tripleLon, 1.016),
      ];
      const occCurve = new THREE.CatmullRomCurve3(occPts);
      this.group.add(new THREE.Mesh(
        new THREE.TubeGeometry(occCurve, 18, 0.0065, 6, false),
        new THREE.MeshBasicMaterial({ color: 0xc084fc })
      ));
      this._labels.push({
        pos: latLonToVec3((cLat + tripleLat) * 0.5 + 1.2, (cLon + tripleLon) * 0.5 + 1.2, 1.036),
        text: '▼● 囚錮鋒',
        style: 'cell',
        priority: 0,
      });
    }

    // 3. Cold Front Line + 3D Steep Blue Wedge + Tall Cumulonimbus Towers
    const coldAngle = -142 + stage * 42; // swings from SW toward S/SSE
    const coldPts = [];
    const coldCoords = [];
    for (let k = 0; k <= 6; k++) {
      const f = k / 6;
      const dist = f * 14.5;
      const rad = ((coldAngle - f * 12) * Math.PI) / 180;
      const lat = tripleLat + Math.sin(rad) * dist * 0.85;
      const lon = tripleLon + Math.cos(rad) * dist * 1.15;
      coldCoords.push([lat, lon]);
      coldPts.push(latLonToVec3(lat, lon, 1.016));
    }
    const coldCurve = new THREE.CatmullRomCurve3(coldPts);
    this.group.add(new THREE.Mesh(
      new THREE.TubeGeometry(coldCurve, 28, 0.007, 6, false),
      new THREE.MeshBasicMaterial({ color: 0x3b82f6 })
    ));

    // Build 3D translucent steep cold-front wedge curtain behind cold front
    const wedgeVerts = [];
    const wedgeIdx = [];
    const nC = coldCoords.length;
    for (let k = 0; k < nC; k++) {
      const [lat, lon] = coldCoords[k];
      // Leading edge on ground (r=1.016) and steep upper rear edge 3° NW aloft (r=1.088)
      const pFront = latLonToVec3(lat, lon, 1.016);
      const pTop = latLonToVec3(lat + 1.8, lon - 3.6, 1.086);
      wedgeVerts.push(pFront.x, pFront.y, pFront.z, pTop.x, pTop.y, pTop.z);
    }
    for (let k = 0; k < nC - 1; k++) {
      const a = k * 2, b = a + 1, c = a + 2, d = a + 3;
      wedgeIdx.push(a, c, b, b, c, d);
    }
    const wedgeGeo = new THREE.BufferGeometry();
    wedgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(wedgeVerts, 3));
    wedgeGeo.setIndex(wedgeIdx);
    wedgeGeo.computeVertexNormals();
    this.group.add(new THREE.Mesh(
      wedgeGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false })
    ));

    // Tall Cumulonimbus (Cb) convective cloud towers hugging the Cold Front!
    const cbMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.84 });
    const cbTopMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.72 });
    for (let k = 1; k < nC - 1; k++) {
      const [lat, lon] = coldCoords[k];
      const basePos = latLonToVec3(lat + 0.4, lon - 0.8, 1.045);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.056, 8), cbMat);
      tower.position.copy(basePos);
      tower.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), basePos.clone().normalize());
      this.group.add(tower);

      const anvilPos = latLonToVec3(lat + 0.5, lon - 0.9, 1.076);
      const anvil = new THREE.Mesh(new THREE.SphereGeometry(0.021, 10, 8), cbTopMat);
      anvil.scale.set(1.3, 0.45, 1.0);
      anvil.position.copy(anvilPos);
      anvil.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), anvilPos.clone().normalize());
      this.group.add(anvil);
    }

    // 4. Warm Front Line + 3D Gentle Coral Ramp + Broad Layered Stratus Deck
    const warmAngle = -24 - stage * 18; // extends E to ESE
    const warmCoords = [];
    const warmPts = [];
    for (let k = 0; k <= 6; k++) {
      const f = k / 6;
      const dist = f * 12.5;
      const rad = ((warmAngle - f * 10) * Math.PI) / 180;
      const lat = tripleLat + Math.sin(rad) * dist * 0.85;
      const lon = tripleLon + Math.cos(rad) * dist * 1.15;
      warmCoords.push([lat, lon]);
      warmPts.push(latLonToVec3(lat, lon, 1.016));
    }
    const warmCurve = new THREE.CatmullRomCurve3(warmPts);
    this.group.add(new THREE.Mesh(
      new THREE.TubeGeometry(warmCurve, 24, 0.007, 6, false),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    ));

    // Gentle sloping Warm Front ramp extending ~8° ahead (NE) of the warm front
    const rampVerts = [];
    const rampIdx = [];
    const nW = warmCoords.length;
    for (let k = 0; k < nW; k++) {
      const [lat, lon] = warmCoords[k];
      const pFront = latLonToVec3(lat, lon, 1.016);
      const pAhead = latLonToVec3(lat + 6.5, lon + 4.5, 1.072);
      rampVerts.push(pFront.x, pFront.y, pFront.z, pAhead.x, pAhead.y, pAhead.z);
    }
    for (let k = 0; k < nW - 1; k++) {
      const a = k * 2, b = a + 1, c = a + 2, d = a + 3;
      rampIdx.push(a, c, b, b, c, d);
    }
    const rampGeo = new THREE.BufferGeometry();
    rampGeo.setAttribute('position', new THREE.Float32BufferAttribute(rampVerts, 3));
    rampGeo.setIndex(rampIdx);
    rampGeo.computeVertexNormals();
    this.group.add(new THREE.Mesh(
      rampGeo,
      new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.36, side: THREE.DoubleSide, depthWrite: false })
    ));

    // Broad layered Stratus/Nimbostratus cloud sheet over the warm front slope
    const stratVerts = [];
    for (let k = 0; k < nW; k++) {
      const [lat, lon] = warmCoords[k];
      const p0 = latLonToVec3(lat + 1.0, lon + 0.8, 1.032);
      const p1 = latLonToVec3(lat + 6.8, lon + 4.8, 1.078);
      stratVerts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
    const stratGeo = new THREE.BufferGeometry();
    stratGeo.setAttribute('position', new THREE.Float32BufferAttribute(stratVerts, 3));
    stratGeo.setIndex(rampIdx);
    stratGeo.computeVertexNormals();
    this.group.add(new THREE.Mesh(
      stratGeo,
      new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.44, side: THREE.DoubleSide, depthWrite: false })
    ));

    // 5. Animated 3D Airflow Arrows (Cold NW Surge + Warm SW Sector Climbing Warm Front)
    const addFlowPath = (coords3d, colorHex, speed) => {
      const pts = coords3d.map(([lat, lon, r]) => latLonToVec3(lat, lon, r));
      const curve = new THREE.CatmullRomCurve3(pts);
      this.group.add(new THREE.Mesh(
        new THREE.TubeGeometry(curve, 24, 0.0042, 6, false),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.85 })
      ));
      const coneGeo = new THREE.ConeGeometry(0.011, 0.028, 8);
      coneGeo.rotateX(Math.PI / 2);
      for (let k = 0; k < 2; k++) {
        const m = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: colorHex }));
        this.group.add(m);
        this._animArrows.push({ curve, mesh: m, phase: k * 0.5, speed });
      }
    };

    // Cold air sweeping behind cold front (NW -> SE)
    addFlowPath([[cLat + 6, cLon - 14, 1.022], [cLat - 2, cLon - 10, 1.020], [cLat - 9, cLon - 5, 1.018]], 0x38bdf8, 0.34);
    // Warm moist sector flowing north then gliding gently up the warm front ramp!
    addFlowPath([[cLat - 12, cLon + 4, 1.020], [tripleLat - 3, tripleLon + 4, 1.024], [tripleLat + 3, tripleLon + 7, 1.058], [tripleLat + 7, tripleLon + 10, 1.080]], 0xfb7185, 0.30);

    // 6. Crisp Screen-Projected Labels
    const midCold = coldCoords[3];
    const midWarm = warmCoords[3];
    this._labels.push(
      { pos: latLonToVec3(cLat, cLon, 1.032), text: 'L', subtext: '溫帶氣旋低壓 992', style: 'low', priority: 0 },
      { pos: latLonToVec3(midCold[0] - 1.5, midCold[1] - 1.5, 1.055), text: '▼ 冷鋒（積雨雲・強陣雨）', style: 'monsoon-cool', priority: 0 },
      { pos: latLonToVec3(midWarm[0] + 1.5, midWarm[1] + 2.0, 1.055), text: '● 暖鋒（層狀雲・連續雨）', style: 'monsoon-warm', priority: 0 },
      { pos: latLonToVec3(tripleLat - 7.5, tripleLon + 2.5, 1.028), text: '暖氣團區', style: 'rise', priority: 2 },
      { pos: latLonToVec3(cLat + 3, cLon - 12, 1.028), text: '乾冷氣團', style: 'sink', priority: 2 }
    );
  }

  animate(dt) {
    if (!this.group.visible) return;
    const safeDt = Math.max(0, dt);
    for (const item of this._animArrows) {
      item.phase = ((item.phase + safeDt * item.speed) % 0.94 + 0.94) % 0.94;
      const p0 = item.curve.getPointAt(item.phase);
      const p1 = item.curve.getPointAt(Math.min(0.99, item.phase + 0.03));
      if (p0 && p1) {
        item.mesh.position.copy(p0);
        item.mesh.lookAt(p1);
      }
    }
  }
}

/**
 * Render animated 2D Front Vertical Cross-Section (Cold Front / Warm Front / Occluded Front)
 * Height 0-12 km x Distance 1200 km, showing slope angle, cloud types, rain & animated airflow.
 */
export function renderFrontCrossSection(canvas, mode = 'both', stage = 0.5, elapsed = 0) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 500;
  const cssH = canvas.clientHeight || 190;
  if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  const W = cssW;
  const H = cssH;

  // Sky gradient background
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#09142a');
  sky.addColorStop(0.75, '#132645');
  sky.addColorStop(1, '#1e293b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  const groundY = H - 22;
  const topY = 16;
  const padL = 34;
  const padR = 12;
  const pw = W - padL - padR;
  const ph = groundY - topY;

  // Ground bar
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, groundY, W, H - groundY);
  ctx.strokeStyle = 'rgba(148,163,184,0.35)';
  ctx.beginPath(); ctx.moveTo(0, groundY); ctx.lineTo(W, groundY); ctx.stroke();

  // Altitude ticks (0..12 km)
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 9px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const km of [0, 4, 8, 12]) {
    const y = groundY - (km / 12) * ph;
    ctx.fillText(`${km}km`, padL - 4, y);
    if (km > 0) {
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
    }
  }

  // Helper to draw rain streaks
  const drawRain = (x0, x1, yTop, heavy = false) => {
    ctx.save();
    ctx.strokeStyle = heavy ? 'rgba(96, 165, 250, 0.85)' : 'rgba(147, 197, 253, 0.55)';
    ctx.lineWidth = heavy ? 1.5 : 1.0;
    const step = heavy ? 6 : 11;
    const dropShift = (elapsed * (heavy ? 58 : 30)) % 14;
    for (let x = x0; x <= x1; x += step) {
      for (let y = yTop + dropShift; y < groundY - 2; y += 14) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - (heavy ? 2 : 1), Math.min(groundY, y + (heavy ? 8 : 6)));
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  // Helper to draw moving arrow along polyline
  const drawMovingArrow = (pts, color, phaseOff = 0) => {
    const t = ((elapsed * 0.35 + phaseOff) % 1 + 1) % 1;
    const segF = t * (pts.length - 1);
    const i = Math.min(pts.length - 2, Math.floor(segF));
    const f = segF - i;
    const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f;
    const y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f;
    const ang = Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pts.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.stroke();

    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(6, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.closePath();
    ctx.fill();
    ctx.restore();
  };

  const isOccluded = mode === 'occluded' || (mode === 'both' && stage >= OCCLUSION_STAGE);

  if (mode === 'cold') {
    // Detailed Cold Front cross-section (Cold air wedge advancing left -> right)
    const fx = padL + pw * 0.52;
    // Cold air wedge (steep nose!)
    ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.beginPath();
    ctx.moveTo(padL, groundY);
    ctx.lineTo(fx, groundY);
    ctx.quadraticCurveTo(fx - pw * 0.04, groundY - ph * 0.45, padL + pw * 0.12, topY + ph * 0.18);
    ctx.lineTo(padL, topY + ph * 0.14);
    ctx.closePath();
    ctx.fill();

    // Bold blue front boundary
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, groundY);
    ctx.quadraticCurveTo(fx - pw * 0.04, groundY - ph * 0.45, padL + pw * 0.12, topY + ph * 0.18);
    ctx.stroke();

    // Towering Cumulonimbus (Cb) with anvil
    ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
    ctx.beginPath();
    ctx.ellipse(fx - 10, groundY - ph * 0.46, 26, ph * 0.34, 0, 0, Math.PI * 2);
    ctx.ellipse(fx + 14, topY + ph * 0.16, 46, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    drawRain(fx - 34, fx + 6, groundY - ph * 0.28, true);

    drawMovingArrow([[padL + 16, groundY - 14], [fx - 26, groundY - 14]], '#38bdf8', 0);
    drawMovingArrow([[fx + 65, groundY - 18], [fx + 12, groundY - 36], [fx - 4, topY + 26]], '#fb7185', 0.25);

    ctx.font = '700 10.5px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7dd3fc'; ctx.fillText('乾冷氣團（陡峭楔入）', padL + pw * 0.2, groundY - 34);
    ctx.fillStyle = '#fda4af'; ctx.fillText('暖濕氣團（劇烈抬升）', padL + pw * 0.78, groundY - 40);
    ctx.fillStyle = '#0f172a'; ctx.fillText('積雨雲 Cb', fx - 6, groundY - ph * 0.5);
    ctx.fillStyle = '#93c5fd'; ctx.fillText('窄帶強陣雨／雷雨', fx - 14, groundY + 12);
  } else if (mode === 'warm') {
    // Detailed Warm Front cross-section (Warm air gliding gently up cold wedge left -> right)
    const fx = padL + pw * 0.34;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.beginPath();
    ctx.moveTo(fx, groundY);
    ctx.lineTo(W - padR, groundY);
    ctx.lineTo(W - padR, topY + ph * 0.25);
    ctx.quadraticCurveTo(padL + pw * 0.65, groundY - ph * 0.32, fx, groundY);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(fx, groundY);
    ctx.quadraticCurveTo(padL + pw * 0.65, groundY - ph * 0.32, W - padR, topY + ph * 0.25);
    ctx.stroke();

    // Layered cloud sequence: Ns -> As -> Ci
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.beginPath();
    ctx.ellipse(fx + pw * 0.16, groundY - ph * 0.26, pw * 0.14, 15, -0.22, 0, Math.PI * 2);
    ctx.ellipse(fx + pw * 0.36, groundY - ph * 0.48, pw * 0.15, 11, -0.22, 0, Math.PI * 2);
    ctx.ellipse(fx + pw * 0.54, topY + ph * 0.18, pw * 0.11, 6, -0.1, 0, Math.PI * 2);
    ctx.fill();

    drawRain(fx + 10, fx + pw * 0.34, groundY - ph * 0.22, false);

    drawMovingArrow([[padL + 16, groundY - 16], [fx + 10, groundY - 22], [fx + pw * 0.48, topY + ph * 0.22]], '#fb7185', 0);
    drawMovingArrow([[W - padR - 22, groundY - 12], [fx + pw * 0.45, groundY - 12]], '#38bdf8', 0.4);

    ctx.font = '700 10.5px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fda4af'; ctx.fillText('暖濕氣團（緩斜爬升）', padL + pw * 0.17, groundY - 46);
    ctx.fillStyle = '#7dd3fc'; ctx.fillText('冷空氣（緩退）', padL + pw * 0.76, groundY - 24);
    ctx.fillStyle = '#0f172a';
    ctx.fillText('雨層雲 Ns', fx + pw * 0.16, groundY - ph * 0.26);
    ctx.fillText('高層雲 As', fx + pw * 0.36, groundY - ph * 0.48);
    ctx.fillStyle = '#e2e8f0'; ctx.fillText('卷雲 Ci', fx + pw * 0.54, topY + ph * 0.10);
    ctx.fillStyle = '#93c5fd'; ctx.fillText('鋒前寬廣連續性降雨', fx + pw * 0.22, groundY + 12);
  } else {
    // Full Extratropical Cyclone West->East Cross-Section (Cold Front catching Warm Front as stage evolves!)
    // Cold front closes the gap to the warm front exactly at OCCLUSION_STAGE (independent of panel width),
    // then the occlusion point drifts slightly east while the warm sector is lifted off the ground.
    const MEET = 0.58;
    const approach = Math.min(1, stage / OCCLUSION_STAGE);
    const occFrac = Math.max(0, (stage - OCCLUSION_STAGE) / (1 - OCCLUSION_STAGE));
    const closed = stage >= OCCLUSION_STAGE;
    const coldX = padL + pw * (closed ? MEET + occFrac * 0.05 : 0.24 + (MEET - 0.24) * approach);
    const warmX = padL + pw * (closed ? MEET + occFrac * 0.05 : 0.68 - (0.68 - MEET) * approach);

    // Western Cold Air
    ctx.fillStyle = 'rgba(56, 189, 248, 0.30)';
    ctx.beginPath();
    ctx.moveTo(padL, groundY);
    ctx.lineTo(coldX, groundY);
    ctx.quadraticCurveTo(coldX - 18, groundY - ph * 0.45, padL + 18, topY + ph * 0.22);
    ctx.lineTo(padL, topY + ph * 0.20);
    ctx.closePath();
    ctx.fill();

    // Eastern Cool Air ahead of Warm Front
    ctx.fillStyle = 'rgba(96, 165, 250, 0.20)';
    ctx.beginPath();
    ctx.moveTo(warmX, groundY);
    ctx.lineTo(W - padR, groundY);
    ctx.lineTo(W - padR, topY + ph * 0.24);
    ctx.quadraticCurveTo((warmX + W - padR) * 0.5, groundY - ph * 0.34, warmX, groundY);
    ctx.closePath();
    ctx.fill();

    // Warm Sector (lifted completely off ground when occluded!)
    const liftY = closed ? groundY - (0.06 + 0.26 * occFrac) * ph : groundY;
    ctx.fillStyle = 'rgba(251, 113, 133, 0.22)';
    ctx.beginPath();
    ctx.moveTo(coldX, liftY);
    ctx.lineTo(Math.max(coldX, warmX), liftY);
    ctx.lineTo(W - padR, topY + ph * 0.22);
    ctx.lineTo(padL + 18, topY + ph * 0.20);
    ctx.closePath();
    ctx.fill();

    // Front lines
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = isOccluded ? '#c084fc' : '#3b82f6';
    ctx.beginPath(); ctx.moveTo(coldX, groundY); ctx.quadraticCurveTo(coldX - 18, groundY - ph * 0.45, padL + 18, topY + ph * 0.22); ctx.stroke();

    ctx.strokeStyle = '#ef4444';
    ctx.beginPath(); ctx.moveTo(closed ? coldX : warmX, liftY); ctx.quadraticCurveTo((warmX + W - padR) * 0.5, groundY - ph * 0.34, W - padR, topY + ph * 0.24); ctx.stroke();

    // Clouds & Rain
    ctx.fillStyle = 'rgba(241, 245, 249, 0.84)';
    ctx.beginPath();
    ctx.ellipse(coldX - 8, groundY - ph * 0.52, 20, ph * 0.30, 0, 0, Math.PI * 2);
    ctx.ellipse(warmX + 44, groundY - ph * 0.36, 48, 14, -0.22, 0, Math.PI * 2);
    ctx.fill();

    drawRain(coldX - 24, coldX + 4, groundY - ph * 0.3, true);
    drawRain(warmX + 10, Math.min(W - padR - 8, warmX + 86), groundY - ph * 0.26, false);

    drawMovingArrow([[padL + 12, groundY - 12], [coldX - 16, groundY - 12]], '#38bdf8', 0);
    drawMovingArrow([[(coldX + warmX) * 0.5, liftY - 16], [warmX + 34, groundY - ph * 0.44]], '#fb7185', 0.3);

    ctx.font = '700 10px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#38bdf8'; ctx.fillText(isOccluded ? '囚錮鋒（暖氣團離地）' : '冷鋒', coldX, groundY + 12);
    if (!closed) {
      ctx.fillStyle = '#fb7185'; ctx.fillText('暖鋒', warmX, groundY + 12);
      ctx.fillStyle = '#fda4af'; ctx.fillText('暖區', (coldX + warmX) * 0.5, groundY - 18);
    } else {
      ctx.fillStyle = '#fda4af'; ctx.fillText('被抬離地面的暖氣團', (coldX + warmX) * 0.5 + 10, liftY - 26);
    }
  }

  ctx.restore();
}
