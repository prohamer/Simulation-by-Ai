import * as THREE from 'three';
import { PLANETS_DATA, DWARF_PLANETS } from '../data/planets.js';
import { CORRIDOR_SCALE_REF } from '../data/scales.js';

/**
 * SolarEngine：太陽系 3D 程序化渲染、開普勒真實曆元演算、1 AU = 1 m 走廊比例尺標、
 * 以及行星 3D 內部圈層剖面（Cutaway）引擎（零外部圖片依賴）。
 */
export class SolarEngine {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'SolarEngineGroup';
    scene.add(this.group);

    this.allBodiesData = [...PLANETS_DATA, ...DWARF_PLANETS];
    this.bodies = new Map();
    this.orbitEntries = [];
    this.asteroidEntries = [];

    // 比例模式：'educational' (教學視覺比例) | 'corridor' (真實比例 + 1 AU = 1 m 走廊尺標)
    this.scaleMode = 'educational';
    this.corridorMix = 0;
    this.targetCorridorMix = 0;
    this.corridorUnitsPerAU = 4.0; // 1 AU (= 1 m) 對應 4.0 3D 單位，30 AU = 120 單位

    // 3D 內部圈層剖面目標行星 ID（null 代表關閉剖面）
    this.cutawayBodyId = null;

    this.layerOpacity = 1.0;
    this.currentDate = new Date();
    this.elapsed = 0;

    // 儲存即時日心黃道座標 (AU)，供地面觀星模式精確換算地心視赤經/視赤緯與月相
    this.heliocentricAU = new Map();
    this.moonState = {
      phaseAngleDeg: 0,
      illumination: 0.5,
      ageDays: 14,
      phaseName: '上弦月',
      eclLonRad: 0,
      eclLatRad: 0,
      distEarths: 60.3,
    };

    this.glowTex = SolarEngine.createGlowTexture(128);
    this.reticleTex = SolarEngine.createReticleTexture(128);

    this.#buildSolarBodies();
    this.#buildAsteroidBelt();
    this.#buildCorridorRuler();
    this.updateByDate(this.currentDate);
  }

  static createGlowTexture(size = 128) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0.0, 'rgba(255, 250, 225, 1)');
    g.addColorStop(0.22, 'rgba(255, 200, 100, 0.78)');
    g.addColorStop(0.55, 'rgba(255, 125, 35, 0.24)');
    g.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  static createReticleTexture(size = 128) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    ctx.strokeStyle = 'rgba(92, 225, 230, 0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.36, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 245, 210, 0.95)';
    ctx.beginPath();
    ctx.arc(c, c, 3.5, 0, Math.PI * 2);
    ctx.fill();
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 全程序化 Canvas 2D 行星與太陽表面貼圖生成（零外部圖片依賴）
   */
  static createPlanetTexture(body) {
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    let seed = body.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    if (body.id === 'sun') {
      // 太陽：光球米粒組織、日珥亮斑與黑子群
      const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
      baseGrad.addColorStop(0, '#ff9a1f');
      baseGrad.addColorStop(0.5, '#ffd24c');
      baseGrad.addColorStop(1, '#ff8811');
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 900; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = 3 + rand() * 14;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, rand() > 0.3 ? 'rgba(255,250,210,0.45)' : 'rgba(255,105,0,0.38)');
        g.addColorStop(1, 'rgba(255,160,20,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // 太陽黑子
      for (let s = 0; s < 12; s++) {
        const sx = rand() * w;
        const sy = h * (0.3 + rand() * 0.4);
        const sr = 2 + rand() * 5;
        ctx.fillStyle = 'rgba(90, 32, 5, 0.72)';
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (body.id === 'earth') {
      // 地球：深淺海洋漸層 + 程序化大陸與綠地沙漠 + 南北極冰帽
      const ocean = ctx.createLinearGradient(0, 0, 0, h);
      ocean.addColorStop(0, '#164e87');
      ocean.addColorStop(0.5, '#135ba3');
      ocean.addColorStop(1, '#103f73');
      ctx.fillStyle = ocean;
      ctx.fillRect(0, 0, w, h);

      // 繪製有機大陸塊
      const continents = [
        { cx: 0.24, cy: 0.36, rx: 0.1, ry: 0.14 },
        { cx: 0.31, cy: 0.64, rx: 0.06, ry: 0.15 },
        { cx: 0.54, cy: 0.44, rx: 0.08, ry: 0.16 },
        { cx: 0.68, cy: 0.33, rx: 0.15, ry: 0.13 },
        { cx: 0.81, cy: 0.68, rx: 0.06, ry: 0.08 },
      ];
      for (const cont of continents) {
        for (let blob = 0; blob < 26; blob++) {
          const ang = rand() * Math.PI * 2;
          const dist = Math.pow(rand(), 0.7);
          const bx = (cont.cx + Math.cos(ang) * cont.rx * dist) * w;
          const by = (cont.cy + Math.sin(ang) * cont.ry * dist) * h;
          const br = 8 + rand() * 22;
          const latFactor = Math.abs(by / h - 0.5) * 2;
          ctx.fillStyle =
            latFactor > 0.65
              ? '#8da899'
              : rand() > 0.28
              ? '#2e8b57'
              : '#c2a86b';
          ctx.beginPath();
          ctx.ellipse(bx, by, br * 1.25, br * 0.85, rand() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 南北極冰冠
      ctx.fillStyle = 'rgba(242, 249, 255, 0.92)';
      ctx.fillRect(0, 0, w, 18);
      ctx.fillRect(0, h - 22, w, 22);
    } else if (body.id === 'mars') {
      // 火星：氧化鐵橘紅荒漠、暗色玄武岩平原、水手號峽谷與極冠
      ctx.fillStyle = '#c85232';
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 240; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = 6 + rand() * 34;
        ctx.fillStyle = rand() > 0.42 ? 'rgba(230, 118, 75, 0.28)' : 'rgba(110, 38, 22, 0.28)';
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.5, r * 0.8, rand(), 0, Math.PI * 2);
        ctx.fill();
      }
      // 水手號峽谷暗紋
      ctx.strokeStyle = 'rgba(72, 20, 12, 0.65)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(w * 0.35, h * 0.52);
      ctx.quadraticCurveTo(w * 0.46, h * 0.55, w * 0.58, h * 0.5);
      ctx.stroke();

      // 南北極乾冰與水冰極冠
      ctx.fillStyle = 'rgba(248, 245, 242, 0.88)';
      ctx.fillRect(0, 0, w, 12);
      ctx.fillRect(0, h - 13, w, 13);
    } else if (body.id === 'jupiter') {
      // 木星：明暗緯向雲帶、氣旋波紋與「大紅斑」
      const bands = [
        [0.0, '#9c7c5e'],
        [0.14, '#dfc49f'],
        [0.24, '#b87648'],
        [0.36, '#f0dfc5'],
        [0.46, '#b56338'],
        [0.56, '#f2e4ce'],
        [0.65, '#c47244'],
        [0.76, '#e6cda8'],
        [0.88, '#9e7d60'],
        [1.0, '#7d634c'],
      ];
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      for (const [stop, col] of bands) grad.addColorStop(stop, col);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 雲帶紊流細節
      for (let i = 0; i < 320; i++) {
        const x = rand() * w;
        const y = rand() * h;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,245,230,0.16)' : 'rgba(145,75,35,0.16)';
        ctx.beginPath();
        ctx.ellipse(x, y, 16 + rand() * 36, 2 + rand() * 4.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // 著名特徵：大紅斑（南緯約 22°）
      const gx = w * 0.62;
      const gy = h * 0.63;
      const grs = ctx.createRadialGradient(gx, gy, 2, gx, gy, 26);
      grs.addColorStop(0, '#e85338');
      grs.addColorStop(0.55, '#c83e26');
      grs.addColorStop(0.85, '#f2d3b3');
      grs.addColorStop(1, 'rgba(242,211,179,0)');
      ctx.save();
      ctx.translate(gx, gy);
      ctx.scale(1.55, 0.9);
      ctx.fillStyle = grs;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (body.id === 'saturn') {
      // 土星：柔和金黃奶油緯向雲帶與北極六角形色澤暗示
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#8f8468');
      grad.addColorStop(0.18, '#d4bc88');
      grad.addColorStop(0.4, '#f0ddb0');
      grad.addColorStop(0.52, '#e3ca92');
      grad.addColorStop(0.72, '#cbb079');
      grad.addColorStop(1.0, '#8c7d5e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      for (let y = 0; y < h; y += 3) {
        ctx.fillStyle = y % 6 === 0 ? 'rgba(255,250,230,0.08)' : 'rgba(120,95,50,0.07)';
        ctx.fillRect(0, y, w, 2);
      }
    } else if (body.id === 'venus') {
      // 金星：濃厚乳黃硫酸雲漩渦條帶
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#cfa05c');
      grad.addColorStop(0.5, '#f0cf8e');
      grad.addColorStop(1, '#c4924d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 180; i++) {
        ctx.fillStyle = rand() > 0.5 ? 'rgba(255,242,210,0.16)' : 'rgba(175,120,55,0.14)';
        ctx.beginPath();
        ctx.ellipse(rand() * w, rand() * h, 28 + rand() * 50, 5 + rand() * 8, (rand() - 0.5) * 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (body.id === 'uranus' || body.id === 'neptune') {
      // 天王星與海王星：青藍 / 深鈷藍甲烷雲帶與風暴亮絲
      const isNep = body.id === 'neptune';
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, isNep ? '#1c3499' : '#58c4d8');
      grad.addColorStop(0.5, isNep ? '#3d68fa' : '#8ce9f7');
      grad.addColorStop(1, isNep ? '#1a2f8c' : '#52b8cc');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = isNep ? 'rgba(210,235,255,0.2)' : 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.ellipse(rand() * w, rand() * h, 18 + rand() * 35, 2 + rand() * 3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (isNep) {
        // 海王星大黑斑
        ctx.fillStyle = 'rgba(15, 28, 95, 0.65)';
        ctx.beginPath();
        ctx.ellipse(w * 0.42, h * 0.58, 22, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // 水星 / 冥王星 / 岩石天體：隕石坑地形
      ctx.fillStyle = body.palette?.primary || '#9e9b95';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 280; i++) {
        const x = rand() * w;
        const y = rand() * h;
        const r = 2 + rand() * 14;
        ctx.fillStyle = rand() > 0.5 ? 'rgba(55,52,48,0.34)' : 'rgba(225,220,212,0.22)';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(240,235,228,0.22)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 地球專屬半透明旋轉雲層貼圖
   */
  static createEarthCloudsTexture() {
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    let s = 424242;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
    for (let i = 0; i < 240; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.12 + rand() * 0.28})`;
      ctx.beginPath();
      ctx.ellipse(rand() * w, rand() * h, 14 + rand() * 38, 3 + rand() * 8, (rand() - 0.5) * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 土星環／天王星環徑向程序化貼圖（含 C 環、B 環、卡西尼縫 Cassini Division、A 環、F 環細節）
   */
  static createRingTexture(isSaturn = true) {
    const w = 512;
    const h = 32;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    for (let x = 0; x < w; x++) {
      const u = x / (w - 1); // 0 = 內環邊界, 1 = 外環邊界
      let alpha = 0;
      let r = 230;
      let g = 208;
      let b = 165;

      if (isSaturn) {
        if (u < 0.16) {
          // C 環（半透明紗環）
          alpha = 0.18 + u * 1.2;
          r = 195;
          g = 180;
          b = 152;
        } else if (u < 0.56) {
          // B 環（最明亮寬廣的主環 + 細微同心紋）
          alpha = 0.72 + Math.sin(u * 190) * 0.14;
          r = 242;
          g = 222;
          b = 178;
        } else if (u < 0.63) {
          // 卡西尼縫 (Cassini Division) 明顯暗縫
          alpha = 0.05;
        } else if (u < 0.91) {
          // A 環（含恩克縫 Encke Gap）
          const isEncke = u > 0.83 && u < 0.85;
          alpha = isEncke ? 0.08 : 0.56 + Math.cos(u * 140) * 0.1;
          r = 222;
          g = 205;
          b = 170;
        } else if (u > 0.95 && u < 0.975) {
          // F 環細線
          alpha = 0.42;
        }
      } else {
        // 天王星窄暗細環
        r = 160;
        g = 225;
        b = 240;
        alpha = Math.sin(u * Math.PI * 7) > 0.55 ? 0.36 : 0.04;
      }

      ctx.fillStyle = `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
      ctx.fillRect(x, 0, 1, h);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 建立具徑向 UV 映射的圓環幾何體，確保程序化環紋呈完美同心圓
   */
  static createRadialRingGeometry(innerR, outerR, segments = 96) {
    const geom = new THREE.RingGeometry(innerR, outerR, segments, 2);
    const pos = geom.attributes.position;
    const uv = geom.attributes.uv;
    const v3 = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v3.fromBufferAttribute(pos, i);
      const radius = Math.hypot(v3.x, v3.y);
      const u = (radius - innerR) / Math.max(0.0001, outerR - innerR);
      uv.setXY(i, THREE.MathUtils.clamp(u, 0, 1), 0.5);
    }
    geom.rotateX(-Math.PI / 2);
    return geom;
  }

  /**
   * 為每顆行星建立「3D 內部圈層剖面模型（Cutaway Group）」
   * 切開右前方 90° 扇區，露出各層立體球殼與兩個平整剖面切面
   */
  #createCutawayGroup(body, surfaceMat) {
    const group = new THREE.Group();
    group.name = `Cutaway_${body.id}`;
    group.visible = false;

    const R = body.visualRadius;
    const layers = body.layers || body.interiorLayers || [];

    // 1. 外層 270° (3/4) 行星表面球殼（留出 phi = 0 ~ π/2 缺口面向觀測者）
    const outerShellGeom = new THREE.SphereGeometry(
      R,
      48,
      32,
      Math.PI * 0.5,
      Math.PI * 1.5,
      0,
      Math.PI
    );
    const outerShellMat = surfaceMat.clone();
    outerShellMat.side = THREE.DoubleSide;
    const outerShell = new THREE.Mesh(outerShellGeom, outerShellMat);
    group.add(outerShell);

    // 2. 由內而外建立各內部圈層立體剖面
    let prevRatio = 0;
    layers.forEach((layer, idx) => {
      const rOuter = R * layer.ratio;
      const rInner = R * prevRatio;
      const isCore = idx === 0;

      if (isCore) {
        // 最內層核心保留完整發光球體，視覺立體感最強
        const coreGeom = new THREE.SphereGeometry(rOuter, 32, 24);
        const coreMat = new THREE.MeshStandardMaterial({
          color: layer.color,
          emissive: layer.color,
          emissiveIntensity: 0.55,
          roughness: 0.35,
        });
        group.add(new THREE.Mesh(coreGeom, coreMat));
      } else {
        // 中間圈層：在缺口處稍微階梯退縮展示球面，並在兩個垂直切面繪製精準扇環切面
        const stepPhiStart = Math.PI * (0.5 - (layers.length - idx) * 0.05);
        const stepGeom = new THREE.SphereGeometry(
          rOuter * 0.996,
          36,
          24,
          stepPhiStart,
          Math.PI * 2 - stepPhiStart,
          0,
          Math.PI
        );
        const stepMat = new THREE.MeshStandardMaterial({
          color: layer.color,
          roughness: 0.6,
          side: THREE.DoubleSide,
        });
        group.add(new THREE.Mesh(stepGeom, stepMat));

        // 兩個 180° 半圓環剖面切牆（thetaSegments=48 確保圓弧平滑無多邊形稜角）
        const wallMat = new THREE.MeshBasicMaterial({
          color: layer.color,
          side: THREE.DoubleSide,
        });

        const wallGeomA = new THREE.RingGeometry(rInner, rOuter, 48, 2, -Math.PI / 2, Math.PI);
        const wallA = new THREE.Mesh(wallGeomA, wallMat);
        wallA.rotation.y = Math.PI; // 對齊 x = -r 切面 (phi = 2π)
        group.add(wallA);

        const wallGeomB = new THREE.RingGeometry(rInner, rOuter, 48, 2, -Math.PI / 2, Math.PI);
        const wallB = new THREE.Mesh(wallGeomB, wallMat);
        wallB.rotation.y = -Math.PI / 2; // 對齊 z = +r 切面 (phi = 0.5π)
        group.add(wallB);
      }

      prevRatio = layer.ratio;
    });

    return group;
  }

  /**
   * 建立太陽、八大行星、矮行星冥王星、土星/天王星環與主要衛星
   */
  #buildSolarBodies() {
    for (const body of this.allBodiesData) {
      const root = new THREE.Group();
      root.name = `BodyRoot_${body.id}`;

      // 自轉軸傾角容器
      const tiltGroup = new THREE.Group();
      tiltGroup.rotation.z = THREE.MathUtils.degToRad(body.axialTiltDeg || 0);
      root.add(tiltGroup);

      // 尺度縮放容器（供教學視覺比例 <-> 1 AU = 1 m 真實比例平滑縮放球體）
      const scaleHolder = new THREE.Group();
      tiltGroup.add(scaleHolder);

      const tex = SolarEngine.createPlanetTexture(body);
      const geom = new THREE.SphereGeometry(body.visualRadius, 48, 32);
      const mat =
        body.type === 'star'
          ? new THREE.MeshBasicMaterial({
              map: tex,
              transparent: true,
              opacity: 1,
            })
          : new THREE.MeshStandardMaterial({
              map: tex,
              roughness: body.type === 'terrestrial' ? 0.78 : 0.58,
              metalness: 0.05,
              transparent: true,
              opacity: 1,
            });

      const fullMesh = new THREE.Mesh(geom, mat);
      fullMesh.userData = { bodyId: body.id };
      scaleHolder.add(fullMesh);

      // 太陽日冕光暈
      let sunCorona = null;
      if (body.id === 'sun') {
        const coronaMat = new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xffb84d,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        sunCorona = new THREE.Sprite(coronaMat);
        sunCorona.scale.set(body.visualRadius * 5.2, body.visualRadius * 5.2, 1);
        scaleHolder.add(sunCorona);
      }

      // 地球專屬旋轉白雲層與藍色大氣光暈
      let cloudMesh = null;
      if (body.id === 'earth') {
        const cloudGeom = new THREE.SphereGeometry(body.visualRadius * 1.022, 36, 24);
        const cloudMat = new THREE.MeshStandardMaterial({
          map: SolarEngine.createEarthCloudsTexture(),
          transparent: true,
          opacity: 0.68,
          depthWrite: false,
        });
        cloudMesh = new THREE.Mesh(cloudGeom, cloudMat);
        scaleHolder.add(cloudMesh);
      }

      // 土星與天王星程序化同心光環
      let ringMat = null;
      if (body.hasRings) {
        const ringGeom = SolarEngine.createRadialRingGeometry(
          body.visualRadius * body.ringInnerRatio,
          body.visualRadius * body.ringOuterRatio,
          96
        );
        ringMat = new THREE.MeshBasicMaterial({
          map: SolarEngine.createRingTexture(body.id === 'saturn'),
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.94,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(ringGeom, ringMat);
        ringMesh.userData = { bodyId: body.id };
        scaleHolder.add(ringMesh);
      }

      // 3D 內部圈層剖面群組
      const cutawayGroup = this.#createCutawayGroup(body, mat);
      scaleHolder.add(cutawayGroup);

      // 1 AU = 1 m 真實走廊比例下的微粒定位準星（當行星縮小成微米沙塵時仍清晰可點選）
      const reticleMat = new THREE.SpriteMaterial({
        map: this.reticleTex,
        color: body.palette?.glow || body.palette?.primary || '#5ce1e6',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const reticleSprite = new THREE.Sprite(reticleMat);
      reticleSprite.scale.set(1.6, 1.6, 1);
      reticleSprite.visible = false;
      reticleSprite.userData = { bodyId: body.id };
      root.add(reticleSprite);

      // 主要衛星系統（含月球、木衛一至四、泰坦、海衛一等）
      const moonEntries = [];
      for (const m of body.moons || []) {
        const mGeom = new THREE.SphereGeometry(m.visualRadius, 20, 16);
        const mMat = new THREE.MeshStandardMaterial({
          color: m.color || '#cfccc4',
          roughness: 0.85,
          transparent: true,
          opacity: 1,
        });
        const mMesh = new THREE.Mesh(mGeom, mMat);
        mMesh.userData = { bodyId: body.id, moonId: m.id };
        scaleHolder.add(mMesh);
        moonEntries.push({ data: m, mesh: mMesh, mat: mMat });
      }

      this.group.add(root);
      this.bodies.set(body.id, {
        data: body,
        root,
        tiltGroup,
        scaleHolder,
        mesh: fullMesh,
        mat,
        cloudMesh,
        ringMat,
        sunCorona,
        cutawayGroup,
        reticleSprite,
        reticleMat,
        moonEntries,
      });

      // 真實開普勒橢圓軌道線（同時預計算教學比例與走廊線性比例兩組頂點以便平滑過渡）
      if (body.orbit) {
        const segs = 160;
        const eduPts = [];
        const corPts = [];
        for (let s = 0; s <= segs; s++) {
          const E = (s / segs) * Math.PI * 2;
          const posAU = this.#keplerEccentricToHelioAU(body.orbit, E);
          const rAU = posAU.length();
          const eduR = this.#eduRadiusFromAU(rAU);
          const corR = rAU * this.corridorUnitsPerAU;
          const dir = rAU > 0 ? posAU.clone().divideScalar(rAU) : new THREE.Vector3(1, 0, 0);
          // 黃道座標 (xh, yh, zh) -> Three.js 世界座標 (xh, zh, -yh)
          eduPts.push(new THREE.Vector3(dir.x * eduR, dir.z * eduR, -dir.y * eduR));
          corPts.push(new THREE.Vector3(dir.x * corR, dir.z * corR, -dir.y * corR));
        }

        const oGeom = new THREE.BufferGeometry().setFromPoints(eduPts);
        const oMat = new THREE.LineBasicMaterial({
          color: body.palette?.primary || '#7eb6ff',
          transparent: true,
          opacity: body.type === 'dwarf_planet' ? 0.18 : 0.34,
          depthWrite: false,
        });
        const oLine = new THREE.Line(oGeom, oMat);
        this.group.add(oLine);
        this.orbitEntries.push({
          bodyId: body.id,
          line: oLine,
          geom: oGeom,
          mat: oMat,
          baseOpacity: body.type === 'dwarf_planet' ? 0.18 : 0.34,
          eduPts,
          corPts,
        });
      }
    }
  }

  /**
   * 建立火星與木星之間的主小行星帶（2.1 ~ 3.25 AU，約 2,600 顆岩石小行星粒子）
   */
  #buildAsteroidBelt() {
    let seed = 20290413;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const count = 2600;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const c = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const aAU = 2.12 + Math.pow(rand(), 0.9) * 1.15;
      const angle = rand() * Math.PI * 2;
      const inc = (rand() + rand() - 1) * 0.16;
      this.asteroidEntries.push({ aAU, angle, inc });

      const rVis = this.#blendedOrbitRadius(aAU, 0);
      positions[i * 3] = Math.cos(angle) * rVis;
      positions[i * 3 + 1] = Math.sin(inc) * rVis * 0.45;
      positions[i * 3 + 2] = -Math.sin(angle) * rVis;

      c.setHSL(0.08 + rand() * 0.05, 0.2 + rand() * 0.18, 0.48 + rand() * 0.25);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.asteroidMat = new THREE.PointsMaterial({
      size: 2.2,
      sizeAttenuation: false,
      map: this.glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    this.asteroidPoints = new THREE.Points(geom, this.asteroidMat);
    this.group.add(this.asteroidPoints);
  }

  /**
   * 建立「1 AU = 1 m 教室走廊比例尺標（0 m ~ 32 m）」3D 發光捲尺軸線與刻度環
   */
  #buildCorridorRuler() {
    this.corridorRulerGroup = new THREE.Group();
    this.corridorRulerGroup.name = 'CorridorScaleRuler';
    this.corridorRulerGroup.visible = false;
    this.group.add(this.corridorRulerGroup);

    const maxMeters = 32;
    const uPerM = this.corridorUnitsPerAU;
    const linePts = [];

    // 主軸線（沿 +X 走廊方向延伸 0 m -> 32 m）
    linePts.push(0, -0.35, 0, maxMeters * uPerM, -0.35, 0);

    // 每 1 公尺短刻度、每 5 公尺長刻度
    for (let m = 0; m <= maxMeters; m++) {
      const x = m * uPerM;
      const tickZ = m % 5 === 0 ? 1.8 : 0.75;
      linePts.push(x, -0.35, -tickZ, x, -0.35, tickZ);
    }

    const rulerGeom = new THREE.BufferGeometry();
    rulerGeom.setAttribute('position', new THREE.Float32BufferAttribute(linePts, 3));
    this.rulerMat = new THREE.LineBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.corridorRulerGroup.add(new THREE.LineSegments(rulerGeom, this.rulerMat));

    // 關鍵公尺參考距離同心環 (1 m 地球、5 m 木星區、10 m 土星區、20 m 天王星區、30 m 海王星區)
    this.rulerAnchors = [1, 5, 10, 20, 30];
    this.rulerRingMats = [];
    for (const m of this.rulerAnchors) {
      const r = m * uPerM;
      const pts = [];
      for (let s = 0; s <= 96; s++) {
        const th = (s / 96) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(th) * r, -0.36, Math.sin(th) * r));
      }
      const rg = new THREE.BufferGeometry().setFromPoints(pts);
      const rm = new THREE.LineDashedMaterial({
        color: m === 1 ? 0x5ce1e6 : 0xffd166,
        dashSize: 1.2,
        gapSize: 1.0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const rl = new THREE.Line(rg, rm);
      rl.computeLineDistances();
      this.corridorRulerGroup.add(rl);
      this.rulerRingMats.push(rm);
    }
  }

  #eduRadiusFromAU(rAU) {
    return 4.6 * Math.pow(Math.max(0.001, rAU), 0.62);
  }

  #blendedOrbitRadius(rAU, mix = this.corridorMix) {
    const edu = this.#eduRadiusFromAU(rAU);
    const cor = rAU * this.corridorUnitsPerAU;
    return THREE.MathUtils.lerp(edu, cor, mix);
  }

  #keplerEccentricToHelioAU(orbit, E) {
    const { a, e, i, Omega, w } = orbit;
    const xv = a * (Math.cos(E) - e);
    const yv = a * (Math.sqrt(1 - e * e) * Math.sin(E));
    const v = Math.atan2(yv, xv);
    const r = Math.hypot(xv, yv);

    const iRad = THREE.MathUtils.degToRad(i);
    const oRad = THREE.MathUtils.degToRad(Omega);
    const wRad = THREE.MathUtils.degToRad(w);

    const xh = r * (Math.cos(oRad) * Math.cos(v + wRad) - Math.sin(oRad) * Math.sin(v + wRad) * Math.cos(iRad));
    const yh = r * (Math.sin(oRad) * Math.cos(v + wRad) + Math.cos(oRad) * Math.sin(v + wRad) * Math.cos(iRad));
    const zh = r * (Math.sin(v + wRad) * Math.sin(iRad));
    return new THREE.Vector3(xh, yh, zh);
  }

  /**
   * 切換「教學視覺比例 ('educational')」與「真實比例 + 1 AU = 1 m 尺標 ('corridor')」
   */
  setScaleMode(mode) {
    this.scaleMode = mode === 'corridor' ? 'corridor' : 'educational';
    this.targetCorridorMix = this.scaleMode === 'corridor' ? 1 : 0;
  }

  isCorridorScale() {
    return this.scaleMode === 'corridor';
  }

  /**
   * 切換指定行星的「3D 內部圈層剖面」
   */
  setCutaway(bodyId, enabled) {
    this.cutawayBodyId = enabled ? bodyId : null;
    for (const [id, entry] of this.bodies.entries()) {
      const showCut = this.cutawayBodyId === id;
      entry.mesh.visible = !showCut;
      entry.cutawayGroup.visible = showCut;
      if (entry.cloudMesh) {
        entry.cloudMesh.visible = !showCut;
      }
    }
  }

  isCutawayActive(bodyId) {
    return this.cutawayBodyId === bodyId;
  }

  getBodyObject(id) {
    return this.bodies.get(id)?.root || null;
  }

  getBodyData(id) {
    return this.bodies.get(id)?.data || null;
  }

  /**
   * 依指定日期與時間計算八大行星真實日心座標、自轉相位與月球朔望盈虧
   */
  updateByDate(date) {
    this.currentDate = date;
    const j2000Ms = Date.UTC(2000, 0, 1, 12, 0, 0);
    const daysSinceJ2000 = (date.getTime() - j2000Ms) / 86400000;

    for (const { data, root, scaleHolder, mesh, cloudMesh, cutawayGroup, moonEntries } of this.bodies.values()) {
      // 自轉角度更新
      if (data.rotationHours) {
        const rotCycles = (daysSinceJ2000 * 24) / data.rotationHours;
        const rotRad = (rotCycles % 1) * Math.PI * 2;
        mesh.rotation.y = rotRad;
        // 剖面保持面向鏡頭易讀方向，不隨高速自轉亂轉
        cutawayGroup.rotation.y = -0.35;
        if (cloudMesh) {
          cloudMesh.rotation.y = rotRad * 1.14;
        }
      }

      if (!data.orbit) {
        root.position.set(0, 0, 0);
        this.heliocentricAU.set(data.id, new THREE.Vector3(0, 0, 0));
      } else {
        const { e, M0, n } = data.orbit;
        let Mdeg = (M0 + n * daysSinceJ2000) % 360;
        if (Mdeg < 0) Mdeg += 360;
        const M = THREE.MathUtils.degToRad(Mdeg);
        let E = M;
        for (let iter = 0; iter < 6; iter++) {
          E = E - (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
        }

        const helioAU = this.#keplerEccentricToHelioAU(data.orbit, E);
        this.heliocentricAU.set(data.id, helioAU);

        const rAU = helioAU.length();
        const rVis = this.#blendedOrbitRadius(rAU, this.corridorMix);
        const factor = rAU > 0 ? rVis / rAU : 1;
        root.position.set(helioAU.x * factor, helioAU.z * factor, -helioAU.y * factor);
      }

      // 在 1 AU = 1 m 真實比例下，將行星球體縮小以忠實呈現「走廊中微小沙粒」的震撼空曠感
      const trueScaleFactor = data.id === 'sun' ? 0.038 : Math.max(0.03, (data.corridorScale?.sizeMm || 0.1) * 0.08);
      const s = THREE.MathUtils.lerp(1.0, trueScaleFactor, this.corridorMix);
      scaleHolder.scale.setScalar(s);

      // 更新衛星公轉位置
      for (const mEntry of moonEntries) {
        const m = mEntry.data;
        const angle = ((daysSinceJ2000 / m.periodDays) % 1) * Math.PI * 2;
        const inc = THREE.MathUtils.degToRad(m.inclinationDeg || 1.5);
        mEntry.mesh.position.set(
          Math.cos(angle) * m.distVisual,
          Math.sin(angle) * Math.sin(inc) * m.distVisual,
          -Math.sin(angle) * Math.cos(inc) * m.distVisual
        );
      }
    }

    // 計算精確月球黃經、黃緯與朔望月相（供地面觀星與 HUD 顯示）
    this.#computeLunarEphemeris(daysSinceJ2000);
  }

  #computeLunarEphemeris(d) {
    const deg2rad = Math.PI / 180;
    // 簡化高精度月球軌道根數（相對 J2000 天數 d）
    const L = (218.316 + 13.176396 * d) % 360; // 月球平黃經
    const Mmoon = (134.963 + 13.064993 * d) % 360; // 月球平近點角
    const F = (93.272 + 13.22935 * d) % 360; // 月球緯度引數
    const D = (297.8502 + 12.190749 * d) % 360; // 日月角距（朔望角）

    const lonDeg = L + 6.289 * Math.sin(Mmoon * deg2rad);
    const latDeg = 5.128 * Math.sin(F * deg2rad);

    let elong = ((D % 360) + 360) % 360;
    const illum = 0.5 * (1 - Math.cos(elong * deg2rad));

    let phaseName = '新月（朔）';
    if (elong < 12 || elong > 348) phaseName = '新月（朔）';
    else if (elong < 78) phaseName = '眉月';
    else if (elong < 102) phaseName = '上弦月';
    else if (elong < 168) phaseName = '盈凸月';
    else if (elong < 192) phaseName = '滿月（望）';
    else if (elong < 258) phaseName = '虧凸月';
    else if (elong < 282) phaseName = '下弦月';
    else phaseName = '殘月';

    this.moonState = {
      elongationDeg: elong,
      illumination: illum,
      ageDays: (elong / 360) * 29.53,
      phaseName,
      eclLonRad: lonDeg * deg2rad,
      eclLatRad: latDeg * deg2rad,
    };
  }

  /**
   * 計算地球觀測者視角的「太陽、月球（含月相角）與各大行星」J2000 視赤經 (RA 小時) 與視赤緯 (Dec 度)
   * 供地面觀星模式（GroundEngine）即時繪製東升西落與黃道行星運動！
   */
  getGeocentricSkyBodies() {
    const earthHelio = this.heliocentricAU.get('earth') || new THREE.Vector3(1, 0, 0);
    const eps = THREE.MathUtils.degToRad(23.43928); // 黃赤交角 23.44°
    const cosE = Math.cos(eps);
    const sinE = Math.sin(eps);

    const eclipticVecToRaDec = (vx, vy, vz) => {
      // 黃道直角 -> 赤道直角
      const xeq = vx;
      const yeq = vy * cosE - vz * sinE;
      const zeq = vy * sinE + vz * cosE;
      const r = Math.hypot(xeq, yeq, zeq) || 1;
      let raHours = (Math.atan2(yeq, xeq) * 12) / Math.PI;
      if (raHours < 0) raHours += 24;
      const decDeg = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(zeq / r, -1, 1)));
      return { ra: raHours, dec: decDeg, distAU: r };
    };

    const results = [];

    // 1. 太陽視位置 (-earthHelio)
    const sunEq = eclipticVecToRaDec(-earthHelio.x, -earthHelio.y, -earthHelio.z);
    results.push({
      id: 'sun',
      name: '太陽',
      ra: sunEq.ra,
      dec: sunEq.dec,
      color: '#ffd166',
      isSun: true,
    });

    // 2. 月球視位置與月相
    const mLon = this.moonState.eclLonRad;
    const mLat = this.moonState.eclLatRad;
    const moonEq = eclipticVecToRaDec(
      Math.cos(mLat) * Math.cos(mLon),
      Math.cos(mLat) * Math.sin(mLon),
      Math.sin(mLat)
    );
    results.push({
      id: 'moon',
      name: `月球 · ${this.moonState.phaseName}`,
      ra: moonEq.ra,
      dec: moonEq.dec,
      color: '#f4f1ea',
      isMoon: true,
      moonState: { ...this.moonState },
    });

    // 3. 其餘七大行星地心視位置 (planetHelio - earthHelio)
    const visiblePlanetIds = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
    for (const pid of visiblePlanetIds) {
      const pHelio = this.heliocentricAU.get(pid);
      const entry = this.bodies.get(pid);
      if (!pHelio || !entry) continue;
      const eq = eclipticVecToRaDec(
        pHelio.x - earthHelio.x,
        pHelio.y - earthHelio.y,
        pHelio.z - earthHelio.z
      );
      results.push({
        id: pid,
        name: entry.data.name,
        ra: eq.ra,
        dec: eq.dec,
        color: entry.data.palette?.primary || '#ffd166',
        isPlanet: true,
      });
    }

    return results;
  }

  /**
   * 射線點選行星（支援一般球體、光環與 1 AU = 1 m 走廊模式下的微粒準星）
   */
  pick(raycaster) {
    if (!this.group.visible || this.layerOpacity < 0.2) return null;
    const targets = [];
    for (const entry of this.bodies.values()) {
      targets.push(entry.mesh);
      if (entry.reticleSprite.visible) {
        targets.push(entry.reticleSprite);
      }
    }
    const hits = raycaster.intersectObjects(targets, false);
    if (hits.length > 0) {
      const bodyId = hits[0].object.userData.bodyId;
      const entry = this.bodies.get(bodyId);
      if (entry) {
        return {
          type: 'planet',
          body: entry.data,
          mesh: entry.root,
        };
      }
    }
    return null;
  }

  /**
   * 回傳當前太陽系 2D 標籤（含一般名稱、1 AU = 1 m 走廊生活物品比喻尺標、以及 3D 剖面圈層標籤）
   */
  getActiveLabels(scaleController) {
    if (!this.group.visible || this.layerOpacity < 0.25) return [];
    const w = scaleController.getLayerWeight(2.9, 6.2, 0.4, 0.5);
    if (w < 0.18) return [];

    const labels = [];

    // 1 AU = 1 m 走廊比例模式：顯示公尺刻度標記與各行星生活物品大小類比
    if (this.corridorMix > 0.45) {
      for (const m of this.rulerAnchors) {
        labels.push({
          id: `ruler_m_${m}`,
          text: `📏 走廊尺標 ${m} m（${m} AU）`,
          worldPos: new THREE.Vector3(m * this.corridorUnitsPerAU, 1.2, 0),
          opacity: this.corridorMix * w,
          accent: m === 1 ? 'cyan' : 'gold',
        });
      }

      for (const { data, root } of this.bodies.values()) {
        if (!data.corridorScale) continue;
        const wp = new THREE.Vector3();
        root.getWorldPosition(wp);
        wp.y += 1.4;
        labels.push({
          id: `cor_planet_${data.id}`,
          text: `${data.name}｜${data.corridorScale.distM} m · 直徑 ${data.corridorScale.sizeMm} mm`,
          worldPos: wp,
          opacity: this.corridorMix * w * 0.95,
          accent: data.id === 'earth' || data.id === 'sun' ? 'gold' : 'cyan',
        });
      }
      return labels;
    }

    // 若啟用了行星 3D 內部圈層剖面且處於 L6 特寫，額外標註內部圈層名稱
    if (this.cutawayBodyId && scaleController.logScale > 4.8) {
      const cutEntry = this.bodies.get(this.cutawayBodyId);
      if (cutEntry) {
        const layers = cutEntry.data.layers || [];
        const basePos = new THREE.Vector3();
        cutEntry.root.getWorldPosition(basePos);
        const R = cutEntry.data.visualRadius;
        layers.forEach((l, idx) => {
          const prevR = idx === 0 ? 0 : layers[idx - 1].ratio;
          const midR = ((prevR + l.ratio) * 0.5) * R;
          const lp = basePos.clone().add(new THREE.Vector3(midR * 0.65, (idx - 1) * R * 0.28, midR * 0.65));
          labels.push({
            id: `cutlayer_${cutEntry.data.id}_${idx}`,
            text: `▸ ${l.name}`,
            worldPos: lp,
            opacity: 0.96,
            accent: idx === 0 ? 'gold' : 'cyan',
          });
        });
      }
    }

    // 一般教學比例行星標籤
    for (const { data, root } of this.bodies.values()) {
      const wp = new THREE.Vector3();
      root.getWorldPosition(wp);
      wp.y += data.visualRadius + 0.65;
      labels.push({
        id: `planet_${data.id}`,
        text: data.name,
        worldPos: wp,
        opacity: w * 0.92,
        accent: data.id === 'sun' || data.id === 'earth' ? 'gold' : 'muted',
      });
    }
    return labels;
  }

  #syncOrbitAndAsteroidMorph() {
    const mix = this.corridorMix;
    for (const o of this.orbitEntries) {
      const arr = o.geom.attributes.position.array;
      for (let i = 0; i < o.eduPts.length; i++) {
        arr[i * 3] = THREE.MathUtils.lerp(o.eduPts[i].x, o.corPts[i].x, mix);
        arr[i * 3 + 1] = THREE.MathUtils.lerp(o.eduPts[i].y, o.corPts[i].y, mix);
        arr[i * 3 + 2] = THREE.MathUtils.lerp(o.eduPts[i].z, o.corPts[i].z, mix);
      }
      o.geom.attributes.position.needsUpdate = true;
    }

    const astArr = this.asteroidPoints.geometry.attributes.position.array;
    for (let i = 0; i < this.asteroidEntries.length; i++) {
      const a = this.asteroidEntries[i];
      const rVis = this.#blendedOrbitRadius(a.aAU, mix);
      astArr[i * 3] = Math.cos(a.angle) * rVis;
      astArr[i * 3 + 1] = Math.sin(a.inc) * rVis * 0.45;
      astArr[i * 3 + 2] = -Math.sin(a.angle) * rVis;
    }
    this.asteroidPoints.geometry.attributes.position.needsUpdate = true;

    this.updateByDate(this.currentDate);
  }

  update(scaleController, dt, isGroundMode = false) {
    this.elapsed += dt;

    if (isGroundMode) {
      this.group.visible = false;
      return;
    }

    // 比例切換平滑過渡（教學比例 <-> 1 AU = 1 m 走廊真實比例）
    const mixDiff = this.targetCorridorMix - this.corridorMix;
    if (Math.abs(mixDiff) > 0.0005) {
      this.corridorMix += mixDiff * Math.min(1, dt * 4.5);
      if (Math.abs(this.targetCorridorMix - this.corridorMix) < 0.001) {
        this.corridorMix = this.targetCorridorMix;
      }
      this.#syncOrbitAndAsteroidMorph();
    }

    // 小行星帶緩慢公轉
    this.asteroidPoints.rotation.y += dt * 0.015;

    // L1 / L2 淡出局部太陽系球體，L3 尾端至 L6 平滑顯現
    const w = scaleController.getLayerWeight(2.75, 6.2, 0.45, 0.5);
    this.layerOpacity = w;
    this.group.visible = w > 0.01;
    if (!this.group.visible) return;

    this.asteroidMat.opacity = 0.72 * w * (1 - this.corridorMix * 0.35);

    // 走廊尺標顯隱與透明度
    this.corridorRulerGroup.visible = this.corridorMix > 0.02;
    if (this.corridorRulerGroup.visible) {
      this.rulerMat.opacity = 0.75 * this.corridorMix * w;
      for (const rm of this.rulerRingMats) {
        rm.opacity = 0.42 * this.corridorMix * w;
      }
    }

    for (const entry of this.bodies.values()) {
      entry.mat.opacity = w;
      if (entry.ringMat) entry.ringMat.opacity = 0.94 * w;
      if (entry.sunCorona) {
        entry.sunCorona.material.opacity = 0.88 * w;
      }
      entry.reticleSprite.visible = this.corridorMix > 0.15;
      entry.reticleMat.opacity = this.corridorMix * 0.9 * w;
      for (const m of entry.moonEntries) {
        m.mat.opacity = w;
      }
    }

    for (const o of this.orbitEntries) {
      o.mat.opacity = o.baseOpacity * w;
    }
  }
}

export { CORRIDOR_SCALE_REF };
