/**
 * Phase D2: ENSO (Normal / El Nino 2015-12 / La Nina 2010-12) 3D Pacific Walker Circulation
 * & Animated Equatorial Pacific Ocean-Atmosphere Thermocline / Upwelling Cross-Section!
 */
import * as THREE from '../vendor/three.module.min.js';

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
    if (ch.geometry) ch.geometry.dispose();
    if (ch.material) {
      if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
      else ch.material.dispose();
    }
  }
}

export class Walker3DModel {
  constructor(globeGroup) {
    this.group = new THREE.Group();
    this.group.visible = false;
    globeGroup.add(this.group);
    this._animCones = [];
    this._lastMode = '';
    this._labels = [];
  }

  getLabels() {
    return this.group.visible ? this._labels : [];
  }

  /**
   * ensoMode: 'off' | 'normal' | 'el_nino' | 'la_nina'
   */
  sync(ensoMode) {
    const vis = ensoMode && ensoMode !== 'off';
    this.group.visible = vis;
    if (!vis) return;
    if (ensoMode === this._lastMode && this.group.children.length > 0) return;
    this._lastMode = ensoMode;
    this._rebuild(ensoMode);
  }

  _rebuild(mode) {
    disposeGroup(this.group);
    this._animCones = [];
    this._labels = [];

    const rLow = 1.032;
    const rHigh = 1.205;
    const cHot = new THREE.Color('#fb7185');
    const cWarm = new THREE.Color('#fbbf24');
    const cCool = new THREE.Color('#38bdf8');

    const arrowGeo = new THREE.ConeGeometry(0.014, 0.036, 10);
    arrowGeo.rotateX(Math.PI / 2);

    // Helper: build an east-west equatorial zonal overturning cell between lonRise and lonSink (in 0..360 degE)
    const addZonalCell = (lonRise, lonSink, speedMult = 1.0) => {
      const dir = Math.sign(lonSink - lonRise) || 1;
      const span = Math.abs(lonSink - lonRise);
      const cLon = Math.min(8, span * 0.16);
      const cR = 0.035;

      const pts = [];
      const cols = [];
      const pushLonR = (lon360, r, col) => {
        const lon180 = lon360 > 180 ? lon360 - 360 : lon360;
        pts.push(latLonToVec3(0, lon180, r));
        cols.push(col);
      };

      // 1. Rising shaft at lonRise
      for (let k = 0; k < 6; k++) {
        const f = k / 6;
        pushLonR(lonRise, (rLow + cR) + ((rHigh - cR) - (rLow + cR)) * f, cHot.clone().lerp(cWarm, f * 0.6));
      }
      // 2. Top-rise fillet
      for (let k = 0; k < 5; k++) {
        const f = k / 5;
        const a = Math.PI - f * Math.PI * 0.5;
        pushLonR(lonRise + dir * cLon * (1 + Math.cos(a)), (rHigh - cR) + cR * Math.sin(a), cWarm);
      }
      // 3. Upper branch
      for (let k = 0; k < 14; k++) {
        const f = k / 14;
        pushLonR((lonRise + dir * cLon) + ((lonSink - dir * cLon) - (lonRise + dir * cLon)) * f, rHigh, cWarm.clone().lerp(cCool, f));
      }
      // 4. Top-sink fillet
      for (let k = 0; k < 5; k++) {
        const f = k / 5;
        const a = Math.PI * 0.5 - f * Math.PI * 0.5;
        pushLonR(lonSink - dir * cLon * (1 - Math.cos(a)), (rHigh - cR) + cR * Math.sin(a), cCool);
      }
      // 5. Sinking shaft at lonSink
      for (let k = 0; k < 6; k++) {
        const f = k / 6;
        pushLonR(lonSink, (rHigh - cR) - ((rHigh - cR) - (rLow + cR)) * f, cCool);
      }
      // 6. Bottom-sink fillet
      for (let k = 0; k < 5; k++) {
        const f = k / 5;
        const a = -f * Math.PI * 0.5;
        pushLonR(lonSink - dir * cLon * (1 - Math.cos(a)), (rLow + cR) + cR * Math.sin(a), cCool.clone().lerp(cWarm, f * 0.4));
      }
      // 7. Surface return branch
      for (let k = 0; k < 14; k++) {
        const f = k / 14;
        pushLonR((lonSink - dir * cLon) + ((lonRise + dir * cLon) - (lonSink - dir * cLon)) * f, rLow, cCool.clone().lerp(cHot, f));
      }
      // 8. Bottom-rise fillet
      for (let k = 0; k < 5; k++) {
        const f = k / 5;
        const a = -Math.PI * 0.5 - f * Math.PI * 0.5;
        pushLonR(lonRise + dir * cLon * (1 + Math.cos(a)), (rLow + cR) + cR * Math.sin(a), cHot);
      }

      const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.5);
      const tubularSegs = 84;
      const radialSegs = 8;
      const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, 0.0085, radialSegs, true);
      const posAttr = tubeGeo.attributes.position;
      const vCols = new Float32Array(posAttr.count * 3);
      for (let seg = 0; seg <= tubularSegs; seg++) {
        const frac = ((seg % tubularSegs) / tubularSegs) * cols.length;
        const i0 = Math.floor(frac) % cols.length;
        const i1 = (i0 + 1) % cols.length;
        const col = cols[i0].clone().lerp(cols[i1], frac - Math.floor(frac));
        for (let k = 0; k <= radialSegs; k++) {
          const vi = seg * (radialSegs + 1) + k;
          if (vi < posAttr.count) {
            vCols[vi * 3] = col.r; vCols[vi * 3 + 1] = col.g; vCols[vi * 3 + 2] = col.b;
          }
        }
      }
      tubeGeo.setAttribute('color', new THREE.BufferAttribute(vCols, 3));
      this.group.add(new THREE.Mesh(tubeGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 })));

      for (let a = 0; a < 4; a++) {
        const cone = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: 0xfef08a }));
        this.group.add(cone);
        this._animCones.push({ curve, mesh: cone, phase: a / 4, speed: 0.14 * speedMult });
      }
    };

    if (mode === 'el_nino') {
      // El Nino: Warm pool shifts to Central-East Pacific (~205E / 155W)! Dual cells sinking over Indonesia & far East
      addZonalCell(208, 126, 0.95); // Central Pacific rising -> sinking over Indonesia (drought!)
      addZonalCell(216, 276, 0.85); // Central-East Pacific rising -> weak descent over S. America
      this._labels.push(
        { pos: latLonToVec3(2, -148, rHigh + 0.045), text: '▲ 聖嬰：暖池東移・中東太平洋強烈上升豪雨', style: 'rise', priority: 0 },
        { pos: latLonToVec3(-2, 126, rLow + 0.04), text: '▼ 印尼／澳洲下沉乾旱', style: 'sink', priority: 0 },
        { pos: latLonToVec3(-8, -84, rLow + 0.04), text: '秘魯湧升減弱・異常偏暖多雨', style: 'monsoon-warm', priority: 1 }
      );
    } else if (mode === 'la_nina') {
      // La Nina: Intensified normal Walker Cell! Rising further west (~122E), strong sinking over Peru (~278E / 82W)
      addZonalCell(122, 276, 1.45);
      this._labels.push(
        { pos: latLonToVec3(2, 124, rHigh + 0.045), text: '▲ 反聖嬰：西太平洋劇烈上升豪雨', style: 'rise', priority: 0 },
        { pos: latLonToVec3(0, -160, rLow + 0.045), text: '← 東風信風異常增強', style: 'trade', priority: 0 },
        { pos: latLonToVec3(-6, -84, rLow + 0.04), text: '▼ 東太平洋強冷湧升乾燥', style: 'sink', priority: 0 }
      );
    } else {
      // Normal Walker Cell: Rising over Western Pacific Warm Pool (~132E), Sinking over Eastern Pacific (~276E / 84W)
      addZonalCell(132, 276, 1.0);
      this._labels.push(
        { pos: latLonToVec3(2, 134, rHigh + 0.045), text: '▲ 西太平洋暖池上升多雨', style: 'rise', priority: 0 },
        { pos: latLonToVec3(0, -155, rHigh + 0.04), text: '正常年沃克環流 (Walker Cell)', style: 'cell', priority: 0 },
        { pos: latLonToVec3(-6, -84, rLow + 0.04), text: '▼ 秘魯冷湧升下沉晴朗', style: 'sink', priority: 0 }
      );
    }
  }

  animate(dt) {
    if (!this.group.visible) return;
    const safeDt = Math.max(0, dt);
    for (const item of this._animCones) {
      item.phase = ((item.phase + safeDt * item.speed) % 1 + 1) % 1;
      const p0 = item.curve.getPointAt(item.phase);
      const p1 = item.curve.getPointAt((item.phase + 0.015) % 1);
      if (p0 && p1) {
        item.mesh.position.copy(p0);
        item.mesh.lookAt(p1);
      }
    }
  }
}

/**
 * Render Equatorial Pacific West (120°E Indonesia) -> East (80°W Peru)
 * Coupled Ocean-Atmosphere Cross-Section:
 *   Top half: Walker Circulation clouds, surface trade winds & upper return flow
 *   Bottom half: Warm Pool, Thermocline tilt (斜溫層傾斜), and Cold Upwelling (秘魯湧升流)!
 */
export function renderWalkerOceanSection(canvas, mode = 'normal', elapsed = 0) {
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

  const padL = 34;
  const padR = 14;
  const pw = W - padL - padR;
  const seaY = Math.round(H * 0.52);
  const botY = H - 20;
  const topY = 16;

  // Atmosphere background
  const sky = ctx.createLinearGradient(0, 0, 0, seaY);
  sky.addColorStop(0, '#071022');
  sky.addColorStop(1, '#122645');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, seaY);

  // Deep cold ocean background
  const deep = ctx.createLinearGradient(0, seaY, 0, botY);
  deep.addColorStop(0, '#0c3056');
  deep.addColorStop(1, '#061529');
  ctx.fillStyle = deep;
  ctx.fillRect(0, seaY, W, botY - seaY);

  // Thermocline depth curve (y from seaY to botY)
  const depthH = botY - seaY;
  let thermoWest, thermoEast, warmEnd;
  if (mode === 'el_nino') {
    // El Niño: the thermocline flattens (shoals in the west, deepens in the east) but does not
    // reverse its tilt, so keep the west marginally deeper than the east
    thermoWest = seaY + depthH * 0.52;
    thermoEast = seaY + depthH * 0.47;
    warmEnd = 0.96;
  } else if (mode === 'la_nina') {
    thermoWest = seaY + depthH * 0.80; // Very deep warm pool in West
    thermoEast = seaY + depthH * 0.14; // Very shallow cold thermocline in East!
    warmEnd = 0.55;
  } else {
    thermoWest = seaY + depthH * 0.68;
    thermoEast = seaY + depthH * 0.24;
    warmEnd = 0.72;
  }

  // Warm upper ocean layer above thermocline
  const warmGrad = ctx.createLinearGradient(padL, seaY, padL + pw, seaY);
  if (mode === 'el_nino') {
    warmGrad.addColorStop(0, '#f59e0b');
    warmGrad.addColorStop(0.55, '#ef4444');
    warmGrad.addColorStop(1, '#fb7185');
  } else if (mode === 'la_nina') {
    warmGrad.addColorStop(0, '#ef4444');
    warmGrad.addColorStop(0.42, '#f97316');
    warmGrad.addColorStop(0.75, '#38bdf8');
    warmGrad.addColorStop(1, '#0284c7');
  } else {
    warmGrad.addColorStop(0, '#ef4444');
    warmGrad.addColorStop(0.45, '#f59e0b');
    warmGrad.addColorStop(0.85, '#38bdf8');
    warmGrad.addColorStop(1, '#0369a1');
  }

  ctx.fillStyle = warmGrad;
  ctx.globalAlpha = 0.86;
  ctx.beginPath();
  ctx.moveTo(padL, seaY);
  ctx.lineTo(padL + pw, seaY);
  ctx.lineTo(padL + pw, thermoEast);
  ctx.quadraticCurveTo(padL + pw * 0.5, (thermoWest + thermoEast) * 0.5, padL, thermoWest);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Thermocline dashed line
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  ctx.moveTo(padL, thermoWest);
  ctx.quadraticCurveTo(padL + pw * 0.5, (thermoWest + thermoEast) * 0.5, padL + pw, thermoEast);
  ctx.stroke();
  ctx.setLineDash([]);

  // Sea surface line
  ctx.strokeStyle = 'rgba(186,230,253,0.6)';
  ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(padL, seaY); ctx.lineTo(padL + pw, seaY); ctx.stroke();

  // Cold Upwelling arrows off Peru (East side!)
  const upStrength = mode === 'la_nina' ? 1.3 : mode === 'el_nino' ? 0.25 : 0.85;
  if (upStrength > 0.3) {
    const upX = padL + pw - 22;
    const shift = (elapsed * 20 * upStrength) % 18;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = mode === 'la_nina' ? 2.6 : 1.8;
    for (let k = 0; k < 2; k++) {
      const x = upX - k * 14;
      ctx.beginPath();
      ctx.moveTo(x, botY - 8);
      ctx.lineTo(x, seaY + 10);
      ctx.stroke();
      const ay = botY - 12 - ((shift + k * 9) % (depthH - 18));
      ctx.fillStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.moveTo(x, ay - 5); ctx.lineTo(x - 4, ay + 3); ctx.lineTo(x + 4, ay + 3); ctx.closePath();
      ctx.fill();
    }
  }

  // Rising Convection Clouds & Animated Walker Loop in Atmosphere
  const convX = mode === 'el_nino' ? padL + pw * 0.60 : mode === 'la_nina' ? padL + pw * 0.14 : padL + pw * 0.22;
  ctx.fillStyle = 'rgba(241, 245, 249, 0.86)';
  ctx.beginPath();
  ctx.ellipse(convX, seaY - 30, 32, 22, 0, 0, Math.PI * 2);
  ctx.ellipse(convX, topY + 14, 46, 11, 0, 0, Math.PI * 2);
  ctx.fill();

  // Rain under convective cloud
  const rShift = (elapsed * 42) % 12;
  ctx.strokeStyle = 'rgba(96,165,250,0.8)';
  ctx.lineWidth = 1.2;
  for (let rx = convX - 24; rx <= convX + 24; rx += 8) {
    for (let ry = seaY - 18 + rShift; ry < seaY - 1; ry += 12) {
      ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - 1, Math.min(seaY, ry + 6)); ctx.stroke();
    }
  }

  // Draw Walker loop arrows
  const drawLoop = (xRise, xSink, col) => {
    const yLo = seaY - 12;
    const yHi = topY + 12;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(Math.min(xRise, xSink), yHi, Math.abs(xSink - xRise), yLo - yHi, 12);
    ctx.stroke();

    // Animated arrowhead on surface branch (flowing from xSink -> xRise)
    const f = (elapsed * 0.4) % 1;
    const ax = xSink + (xRise - xSink) * f;
    const dir = Math.sign(xRise - xSink);
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(ax + dir * 6, yLo);
    ctx.lineTo(ax - dir * 4, yLo - 4);
    ctx.lineTo(ax - dir * 4, yLo + 4);
    ctx.closePath();
    ctx.fill();
  };

  if (mode === 'el_nino') {
    drawLoop(convX - 8, padL + 22, 'rgba(251, 146, 60, 0.85)');
    drawLoop(convX + 8, padL + pw - 20, 'rgba(251, 191, 36, 0.72)');
  } else {
    drawLoop(convX, padL + pw - 22, mode === 'la_nina' ? 'rgba(56, 189, 248, 0.95)' : 'rgba(251, 191, 36, 0.85)');
  }

  // Annotations & Landmarks
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, botY, W, H - botY);
  ctx.font = '700 10px "Noto Sans TC", sans-serif';
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.fillStyle = '#e2e8f0'; ctx.fillText('西太平洋 (120°E 印尼/台灣南)', padL, botY + 10);
  ctx.textAlign = 'right';
  ctx.fillText('東太平洋 (80°W 秘魯外海)', W - padR, botY + 10);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef08a';
  ctx.fillText('斜溫層 Thermocline', padL + pw * 0.45, (thermoWest + thermoEast) * 0.5 - 8);
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText(mode === 'el_nino' ? '秘魯湧升流大幅減弱' : mode === 'la_nina' ? '▲ 強烈冷湧升流' : '▲ 秘魯冷湧升流', padL + pw - 58, botY - 12);

  // Left axis labels
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 9px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('大氣', padL - 5, topY + 28);
  ctx.fillText('海面', padL - 5, seaY);
  ctx.fillText('深海', padL - 5, botY - 14);

  ctx.restore();
}
