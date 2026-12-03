import * as THREE from 'three';
import { ConstellationEngine } from './constellationEngine.js';

/**
 * GroundEngine：地面觀星互動模式（Ground Observatory Mode）
 * 負責：
 * 1. 360° 方位地平線山稜剪影、半透明地平遮罩盤與 8 方位羅盤標記（N/NE/E/SE/S/SW/W/NW）
 * 2. 天頂（Zenith）十字標記與本地子午線（Meridian）
 * 3. 天赤道網格（Celestial Equator）與黃道網格（Ecliptic，傾角 23.44°）
 * 4. 依觀測者緯度（預設台灣北緯 23.7°、東經 121.0°）與模擬時間即時旋轉天球，
 *    真實呈現北極星高度角 = 觀測者緯度、以及日月行星星辰的周日東升西落！
 * 5. 程序化動態月相貼圖（朔、眉月、上弦、盈凸、望、虧凸、下弦、殘月）與地心太陽／行星天球投影
 */
export class GroundEngine {
  constructor(scene, skyRootGroup) {
    this.scene = scene;
    this.skyRootGroup = skyRootGroup; // 包覆星座、深空、黃道/天赤道網格與地心日月行星

    this.latitudeDeg = 23.7; // 預設台灣北緯 23.7°
    this.longitudeDeg = 121.0; // 台灣東經 121.0°
    this.active = false;

    this.showEquatorialGrid = true;
    this.showEclipticGrid = true;
    this.showAtmosphere = true;

    this.domeRadius = 216;

    // 固定於地平座標系的群組（地平線、方位、山稜、天頂、大氣輝光）
    this.horizonGroup = new THREE.Group();
    this.horizonGroup.name = 'GroundHorizonGroup';
    this.horizonGroup.visible = false;
    this.scene.add(this.horizonGroup);

    // 隨天球周日運動旋轉的網格與地心日月行星群組（掛載於 skyRootGroup 內）
    this.celestialOverlayGroup = new THREE.Group();
    this.celestialOverlayGroup.name = 'CelestialGridsAndSkyBodies';
    this.celestialOverlayGroup.visible = false;
    this.skyRootGroup.add(this.celestialOverlayGroup);

    this.targetSkyQuat = new THREE.Quaternion();
    this.identityQuat = new THREE.Quaternion();

    this.skyBodySprites = new Map();
    this.lastRenderedMoonElong = -999;
    this.sunAltitudeDeg = -30;

    this.#buildHorizonAndZenith();
    this.#buildEquatorialAndEclipticGrids();
    this.#buildGeocentricSkySprites();
  }

  /**
   * 建立 360° 地平線山脈剪影、半透明地平盤、度數刻度與天頂子午線
   */
  #buildHorizonAndZenith() {
    const R = 212;

    // 1. 半透明深藍黑地面遮罩圓盤（壓暗地平線以下星空，同時保留微弱 Star Walk 透視感）
    const groundSphereGeom = new THREE.SphereGeometry(
      R + 28,
      48,
      24,
      0,
      Math.PI * 2,
      Math.PI * 0.5,
      Math.PI * 0.5
    );
    const groundMat = new THREE.MeshBasicMaterial({
      color: 0x040814,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    this.horizonGroup.add(new THREE.Mesh(groundSphereGeom, groundMat));

    // 2. 大氣暮光穹頂（隨太陽仰角微調地平線色溫）
    const atmoGeom = new THREE.SphereGeometry(R + 26, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.52);
    this.atmoMat = new THREE.MeshBasicMaterial({
      color: 0x163870,
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.atmoDome = new THREE.Mesh(atmoGeom, this.atmoMat);
    this.horizonGroup.add(this.atmoDome);

    // 3. 程序化 360° 遠山剪影環帶
    const segs = 240;
    const ridgePositions = [];
    const ridgeColors = [];
    const topCol = new THREE.Color('#13284c');
    const botCol = new THREE.Color('#040814');

    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const h0 =
        3.5 +
        Math.sin(a0 * 5) * 2.8 +
        Math.cos(a0 * 13) * 1.6 +
        Math.sin(a0 * 29) * 0.7;
      const h1 =
        3.5 +
        Math.sin(a1 * 5) * 2.8 +
        Math.cos(a1 * 13) * 1.6 +
        Math.sin(a1 * 29) * 0.7;

      const x0 = Math.sin(a0) * R;
      const z0 = -Math.cos(a0) * R;
      const x1 = Math.sin(a1) * R;
      const z1 = -Math.cos(a1) * R;

      // 兩個三角形構成一段山稜
      ridgePositions.push(x0, -3, z0, x1, -3, z1, x0, h0, z0);
      ridgeColors.push(botCol.r, botCol.g, botCol.b, botCol.r, botCol.g, botCol.b, topCol.r, topCol.g, topCol.b);

      ridgePositions.push(x1, -3, z1, x1, h1, z1, x0, h0, z0);
      ridgeColors.push(botCol.r, botCol.g, botCol.b, topCol.r, topCol.g, topCol.b, topCol.r, topCol.g, topCol.b);
    }

    const ridgeGeom = new THREE.BufferGeometry();
    ridgeGeom.setAttribute('position', new THREE.Float32BufferAttribute(ridgePositions, 3));
    ridgeGeom.setAttribute('color', new THREE.Float32BufferAttribute(ridgeColors, 3));
    const ridgeMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });
    this.horizonGroup.add(new THREE.Mesh(ridgeGeom, ridgeMat));

    // 4. 360° 發光地平線圓環與每 10° 方位角刻度
    const horizonLinePts = [];
    for (let s = 0; s <= 180; s++) {
      const a = (s / 180) * Math.PI * 2;
      horizonLinePts.push(new THREE.Vector3(Math.sin(a) * R, 0, -Math.cos(a) * R));
    }
    const hRingGeom = new THREE.BufferGeometry().setFromPoints(horizonLinePts);
    const hRingMat = new THREE.LineBasicMaterial({
      color: 0x5ce1e6,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.horizonGroup.add(new THREE.Line(hRingGeom, hRingMat));

    const tickPts = [];
    for (let deg = 0; deg < 360; deg += 10) {
      const a = THREE.MathUtils.degToRad(deg);
      const tickH = deg % 90 === 0 ? 7.5 : deg % 30 === 0 ? 4.5 : 2.2;
      const x = Math.sin(a) * R;
      const z = -Math.cos(a) * R;
      tickPts.push(x, 0, z, x, tickH, z);
    }
    const tickGeom = new THREE.BufferGeometry();
    tickGeom.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
    this.horizonGroup.add(
      new THREE.LineSegments(
        tickGeom,
        new THREE.LineBasicMaterial({
          color: 0x7dd3fc,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        })
      )
    );

    // 5. 本地子午線（北 N -> 天頂 Zenith -> 南 S）與天頂十字環
    const meridianPts = [];
    for (let alt = 0; alt <= 180; alt += 3) {
      const rad = THREE.MathUtils.degToRad(alt);
      meridianPts.push(new THREE.Vector3(0, Math.sin(rad) * R, -Math.cos(rad) * R));
    }
    const merGeom = new THREE.BufferGeometry().setFromPoints(meridianPts);
    const merMat = new THREE.LineDashedMaterial({
      color: 0x93c5fd,
      dashSize: 3.0,
      gapSize: 2.5,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const merLine = new THREE.Line(merGeom, merMat);
    merLine.computeLineDistances();
    this.horizonGroup.add(merLine);

    // 天頂十字準星
    const zCrossPts = [
      -6, R, 0, 6, R, 0,
      0, R, -6, 0, R, 6,
    ];
    const zCrossGeom = new THREE.BufferGeometry();
    zCrossGeom.setAttribute('position', new THREE.Float32BufferAttribute(zCrossPts, 3));
    this.horizonGroup.add(
      new THREE.LineSegments(
        zCrossGeom,
        new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.7, depthWrite: false })
      )
    );

    // 8 方位羅盤標籤世界座標（Azimuth: 0=北 -Z, 90=東 +X, 180=南 +Z, 270=西 -X）
    this.cardinalPoints = [
      { id: 'dir_N', text: '北 N · 0°', az: 0, accent: 'gold' },
      { id: 'dir_NE', text: '東北 NE', az: 45, accent: 'muted' },
      { id: 'dir_E', text: '東 E · 90°（日出/星升）', az: 90, accent: 'cyan' },
      { id: 'dir_SE', text: '東南 SE', az: 135, accent: 'muted' },
      { id: 'dir_S', text: '南 S · 180°', az: 180, accent: 'gold' },
      { id: 'dir_SW', text: '西南 SW', az: 225, accent: 'muted' },
      { id: 'dir_W', text: '西 W · 270°（日落/星落）', az: 270, accent: 'cyan' },
      { id: 'dir_NW', text: '西北 NW', az: 315, accent: 'muted' },
    ].map((d) => {
      const rad = THREE.MathUtils.degToRad(d.az);
      return {
        ...d,
        pos: new THREE.Vector3(Math.sin(rad) * R, 9.5, -Math.cos(rad) * R),
      };
    });
  }

  /**
   * 建立天赤道網格（Celestial Equator Grid）與黃道圈（Ecliptic Circle，傾角 23.44°）
   */
  #buildEquatorialAndEclipticGrids() {
    const R = this.domeRadius + 2;

    // 1. 天赤道網格群組
    this.equatorialGridGroup = new THREE.Group();
    const eqSegs = [];

    // 赤緯緯線圈：-60°, -30°, 0°(天赤道加亮), +30°, +60°
    for (const dec of [-60, -30, 0, 30, 60]) {
      const pts = [];
      for (let h = 0; h <= 144; h++) {
        pts.push(ConstellationEngine.raDecToVec3((h / 144) * 24, dec, R));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({
        color: dec === 0 ? 0x38bdf8 : 0x3b82f6,
        transparent: true,
        opacity: dec === 0 ? 0.52 : 0.16,
        depthWrite: false,
      });
      this.equatorialGridGroup.add(new THREE.Line(g, m));
    }

    // 赤經時圈：每 2 小時一條（共 12 條經圈，從南緯 80° 至北緯 80°）
    for (let ra = 0; ra < 24; ra += 2) {
      for (let dec = -80; dec < 80; dec += 5) {
        const p0 = ConstellationEngine.raDecToVec3(ra, dec, R);
        const p1 = ConstellationEngine.raDecToVec3(ra, dec + 5, R);
        eqSegs.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      }
    }
    const eqMerGeom = new THREE.BufferGeometry();
    eqMerGeom.setAttribute('position', new THREE.Float32BufferAttribute(eqSegs, 3));
    this.equatorialGridGroup.add(
      new THREE.LineSegments(
        eqMerGeom,
        new THREE.LineBasicMaterial({
          color: 0x3b82f6,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        })
      )
    );
    this.celestialOverlayGroup.add(this.equatorialGridGroup);

    // 2. 黃道圈群組（Ecliptic：太陽周年視運動軌跡，與天赤道交角 23.439°）
    this.eclipticGridGroup = new THREE.Group();
    const eps = THREE.MathUtils.degToRad(23.43928);
    const eclPts = [];
    const eclTickPts = [];

    for (let deg = 0; deg <= 360; deg += 2) {
      const lam = THREE.MathUtils.degToRad(deg);
      const xeq = Math.cos(lam);
      const yeq = Math.sin(lam) * Math.cos(eps);
      const zeq = Math.sin(lam) * Math.sin(eps);
      // 對齊 ConstellationEngine 座標系：(x = xeq, y = zeq, z = -yeq)
      eclPts.push(new THREE.Vector3(xeq * R, zeq * R, -yeq * R));

      if (deg < 360 && deg % 15 === 0) {
        const tickSpan = deg % 30 === 0 ? 0.032 : 0.015;
        const zA = Math.sin(lam) * Math.sin(eps - tickSpan);
        const yA = Math.sin(lam) * Math.cos(eps - tickSpan);
        const zB = Math.sin(lam) * Math.sin(eps + tickSpan);
        const yB = Math.sin(lam) * Math.cos(eps + tickSpan);
        eclTickPts.push(xeq * R, zA * R, -yA * R, xeq * R, zB * R, -yB * R);
      }
    }

    const eclGeom = new THREE.BufferGeometry().setFromPoints(eclPts);
    const eclMat = new THREE.LineDashedMaterial({
      color: 0xffd166,
      dashSize: 3.2,
      gapSize: 1.6,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    const eclLine = new THREE.Line(eclGeom, eclMat);
    eclLine.computeLineDistances();
    this.eclipticGridGroup.add(eclLine);

    const eclTickGeom = new THREE.BufferGeometry();
    eclTickGeom.setAttribute('position', new THREE.Float32BufferAttribute(eclTickPts, 3));
    this.eclipticGridGroup.add(
      new THREE.LineSegments(
        eclTickGeom,
        new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.55, depthWrite: false })
      )
    );
    this.celestialOverlayGroup.add(this.eclipticGridGroup);
  }

  /**
   * 建立地面觀星模式下的太陽、動態盈虧月球與七大行星天球發光圖示
   */
  #buildGeocentricSkySprites() {
    // 太陽高光貼圖
    const sunCanvas = document.createElement('canvas');
    sunCanvas.width = 128;
    sunCanvas.height = 128;
    const sctx = sunCanvas.getContext('2d');
    const sg = sctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    sg.addColorStop(0.0, 'rgba(255,255,240,1)');
    sg.addColorStop(0.22, 'rgba(255,220,110,0.95)');
    sg.addColorStop(0.55, 'rgba(255,150,40,0.35)');
    sg.addColorStop(1.0, 'rgba(255,120,0,0)');
    sctx.fillStyle = sg;
    sctx.fillRect(0, 0, 128, 128);
    this.sunSkyTex = new THREE.CanvasTexture(sunCanvas);

    // 月球動態盈虧畫布
    this.moonCanvas = document.createElement('canvas');
    this.moonCanvas.width = 128;
    this.moonCanvas.height = 128;
    this.moonSkyTex = new THREE.CanvasTexture(this.moonCanvas);
    this.#redrawMoonPhaseCanvas(90);

    // 行星光點貼圖
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 64;
    pCanvas.height = 64;
    const pctx = pCanvas.getContext('2d');
    const pg = pctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    pg.addColorStop(0.0, 'rgba(255,255,255,1)');
    pg.addColorStop(0.32, 'rgba(255,255,255,0.85)');
    pg.addColorStop(0.7, 'rgba(255,255,255,0.18)');
    pg.addColorStop(1.0, 'rgba(0,0,0,0)');
    pctx.fillStyle = pg;
    pctx.fillRect(0, 0, 64, 64);
    this.planetSkyTex = new THREE.CanvasTexture(pCanvas);

    const ids = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
    for (const id of ids) {
      let mat;
      let scale = 6.5;
      if (id === 'sun') {
        mat = new THREE.SpriteMaterial({
          map: this.sunSkyTex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        scale = 18;
      } else if (id === 'moon') {
        mat = new THREE.SpriteMaterial({
          map: this.moonSkyTex,
          transparent: true,
          depthWrite: false,
        });
        scale = 12.5;
      } else {
        mat = new THREE.SpriteMaterial({
          map: this.planetSkyTex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        scale = id === 'venus' || id === 'jupiter' ? 7.5 : 5.5;
      }

      const sp = new THREE.Sprite(mat);
      sp.scale.set(scale, scale, 1);
      this.celestialOverlayGroup.add(sp);
      this.skyBodySprites.set(id, { sprite: sp, mat, label: id });
    }
  }

  /**
   * 依朔望角 (0°=朔, 90°=上弦, 180°=望, 270°=下弦) 即時繪製真實月相盈虧貼圖
   */
  #redrawMoonPhaseCanvas(elongationDeg) {
    const size = 128;
    const c = size / 2;
    const R = 46;
    const ctx = this.moonCanvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);

    // 外圍柔和月暈
    const halo = ctx.createRadialGradient(c, c, R * 0.85, c, c, c);
    halo.addColorStop(0, 'rgba(220, 232, 255, 0.28)');
    halo.addColorStop(1, 'rgba(220, 232, 255, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(c, c, c, 0, Math.PI * 2);
    ctx.fill();

    // 地球反照暗面基底（讓新月與眉月暗部仍隱約可見輪廓）
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, R, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#1b2234';
    ctx.fillRect(c - R, c - R, R * 2, R * 2);

    // 繪製受光亮面區域
    const rad = THREE.MathUtils.degToRad(((elongationDeg % 360) + 360) % 360);
    // waxing (0..180): 右側亮；waning (180..360): 左側亮
    const isWaxing = rad <= Math.PI;
    const k = Math.cos(rad); // +1(朔) -> 0(弦) -> -1(望)

    ctx.fillStyle = '#f5f2e8';
    ctx.beginPath();
    if (isWaxing) {
      // 右半圓弧 (-π/2 -> +π/2)
      ctx.arc(c, c, R, -Math.PI / 2, Math.PI / 2, false);
      // 晨昏線橢圓弧返回頂部
      ctx.ellipse(c, c, Math.abs(k) * R, R, 0, Math.PI / 2, -Math.PI / 2, k > 0);
    } else {
      // 左半圓弧 (π/2 -> 3π/2)
      ctx.arc(c, c, R, Math.PI / 2, (Math.PI * 3) / 2, false);
      ctx.ellipse(c, c, Math.abs(k) * R, R, 0, -Math.PI / 2, Math.PI / 2, k > 0);
    }
    ctx.closePath();
    ctx.fill();

    // 疊加淡淡月海暗斑質感
    ctx.fillStyle = 'rgba(130, 128, 120, 0.22)';
    const maria = [
      [-12, -10, 13],
      [10, -8, 11],
      [16, 8, 9],
      [-8, 14, 10],
    ];
    for (const [mx, my, mr] of maria) {
      ctx.beginPath();
      ctx.arc(c + mx, c + my, mr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    this.moonSkyTex.needsUpdate = true;
  }

  setLatitude(latDeg) {
    this.latitudeDeg = THREE.MathUtils.clamp(latDeg, -89.9, 89.9);
  }

  setActive(enabled) {
    this.active = enabled;
    this.horizonGroup.visible = enabled;
    this.celestialOverlayGroup.visible = enabled;
    if (!enabled) {
      this.targetSkyQuat.copy(this.identityQuat);
    }
  }

  /**
   * 依當前日期、經緯度計算精確天球旋轉四元數，並更新地心日月行星天球座標
   */
  updateSky(date, solarEngine, dt) {
    if (!this.active) {
      // 太空模式下平滑歸零天球旋轉四元數
      if (this.skyRootGroup.quaternion.angleTo(this.identityQuat) > 0.0005) {
        this.skyRootGroup.quaternion.slerp(this.identityQuat, Math.min(1, dt * 6.0));
      } else {
        this.skyRootGroup.quaternion.copy(this.identityQuat);
      }
      return;
    }

    this.equatorialGridGroup.visible = this.showEquatorialGrid;
    this.eclipticGridGroup.visible = this.showEclipticGrid;

    // 1. 計算格林威治平恆星時 GMST 與觀測地地方恆星時 LST
    const j2000Ms = Date.UTC(2000, 0, 1, 12, 0, 0);
    const d = (date.getTime() - j2000Ms) / 86400000;
    const gmstDeg = (280.46061837 + 360.98564736629 * d) % 360;
    const lstRad = THREE.MathUtils.degToRad(gmstDeg + this.longitudeDeg);
    const phiRad = THREE.MathUtils.degToRad(this.latitudeDeg);

    const sinLST = Math.sin(lstRad);
    const cosLST = Math.cos(lstRad);
    const sinPhi = Math.sin(phiRad);
    const cosPhi = Math.cos(phiRad);

    // 嚴謹正交右手座標變換矩陣（Equatorial -> Topocentric Horizon: +X=東, +Y=天頂, +Z=南, -Z=北）
    const rotMat = new THREE.Matrix4().set(
      -sinLST, 0, -cosLST, 0,
      cosPhi * cosLST, sinPhi, -cosPhi * sinLST, 0,
      sinPhi * cosLST, -cosPhi, -sinPhi * sinLST, 0,
      0, 0, 0, 1
    );
    this.targetSkyQuat.setFromRotationMatrix(rotMat);
    this.skyRootGroup.quaternion.slerp(this.targetSkyQuat, Math.min(1, dt * 12.0));

    // 2. 更新太陽、月球與七大行星在地心天球上的即時視座標與月相貼圖
    if (solarEngine) {
      const skyBodies = solarEngine.getGeocentricSkyBodies();
      this.currentSkyBodyList = skyBodies;

      for (const b of skyBodies) {
        const entry = this.skyBodySprites.get(b.id);
        if (!entry) continue;
        const pos = ConstellationEngine.raDecToVec3(b.ra, b.dec, this.domeRadius);
        entry.sprite.position.copy(pos);
        entry.name = b.name;

        if (b.isPlanet) {
          entry.mat.color.set(b.color);
        } else if (b.isMoon && b.moonState) {
          if (Math.abs(b.moonState.elongationDeg - this.lastRenderedMoonElong) > 1.8) {
            this.lastRenderedMoonElong = b.moonState.elongationDeg;
            this.#redrawMoonPhaseCanvas(b.moonState.elongationDeg);
          }
        } else if (b.isSun) {
          // 計算太陽當前地平仰角以控制暮光穹頂氛圍
          const sunWorld = pos.clone().applyQuaternion(this.skyRootGroup.quaternion);
          this.sunAltitudeDeg = THREE.MathUtils.radToDeg(
            Math.asin(THREE.MathUtils.clamp(sunWorld.y / this.domeRadius, -1, 1))
          );
        }
      }
    }

    // 3. 大氣散射輝光（白晝柔和寶藍天光，仍保留亮星供課堂教學觀察白晝星座與太陽軌跡）
    if (this.showAtmosphere) {
      const dayFactor = THREE.MathUtils.smoothstep(this.sunAltitudeDeg, -12, 16);
      this.atmoMat.opacity = dayFactor * 0.42;
    } else {
      this.atmoMat.opacity = 0;
    }
  }

  /**
   * 提供地面觀星專屬 2D 標籤（方位羅盤、天頂、天赤道/黃道標示、地心太陽/月球月相/可見行星）
   */
  getActiveLabels() {
    if (!this.active) return [];
    const labels = [];

    // 8 方位地平標籤
    for (const d of this.cardinalPoints) {
      labels.push({
        id: d.id,
        text: d.text,
        worldPos: d.pos,
        opacity: 0.95,
        accent: d.accent,
      });
    }

    // 天頂標籤
    labels.push({
      id: 'ground_zenith',
      text: `✦ 天頂 Zenith（觀測緯度 ${this.latitudeDeg >= 0 ? '北緯' : '南緯'} ${Math.abs(this.latitudeDeg).toFixed(1)}°）`,
      worldPos: new THREE.Vector3(0, 212, 0),
      opacity: 0.85,
      accent: 'gold',
    });

    // 黃道與天赤道說明標籤
    if (this.showEclipticGrid) {
      const eclLabelPos = ConstellationEngine.raDecToVec3(6, 23.44, this.domeRadius)
        .applyQuaternion(this.skyRootGroup.quaternion);
      if (eclLabelPos.y > 4) {
        labels.push({
          id: 'grid_ecliptic_tag',
          text: '─── 黃道 Ecliptic（太陽與行星軌道面）',
          worldPos: eclLabelPos,
          opacity: 0.78,
          accent: 'gold',
        });
      }
    }

    if (this.showEquatorialGrid) {
      const eqLabelPos = ConstellationEngine.raDecToVec3(0, 0, this.domeRadius)
        .applyQuaternion(this.skyRootGroup.quaternion);
      if (eqLabelPos.y > 4) {
        labels.push({
          id: 'grid_equator_tag',
          text: '─── 天赤道 Celestial Equator',
          worldPos: eqLabelPos,
          opacity: 0.72,
          accent: 'cyan',
        });
      }
    }

    // 地平線以上的太陽、月球（附月相名）與行星標籤
    for (const [id, entry] of this.skyBodySprites.entries()) {
      const wp = new THREE.Vector3();
      entry.sprite.getWorldPosition(wp);
      if (wp.y < -6) continue; // 地平線下隱藏文字標籤避免雜亂
      labels.push({
        id: `gbody_${id}`,
        text: id === 'sun' ? '☀ 太陽' : id === 'moon' ? `🌙 ${entry.name}` : `✦ ${entry.name}`,
        worldPos: wp.clone().add(new THREE.Vector3(0, 5.5, 0)),
        opacity: wp.y >= 0 ? 0.96 : 0.45,
        accent: id === 'sun' || id === 'moon' ? 'gold' : 'cyan',
      });
    }

    return labels;
  }
}
