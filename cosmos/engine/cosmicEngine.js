import * as THREE from 'three';

/**
 * CosmicEngine：負責宇宙大尺度到太陽系外圍的宏觀程序化視覺（零外部圖片依賴）
 * - L1 宇宙大尺度結構（Cosmic Web 星系絲狀網與超星系團節點、宇宙空洞）
 * - L2 銀河系棒旋結構（四條主旋臂 + 獵戶座支臂 + 銀核光暈 + 距銀心 2.6 萬光年太陽系標記）
 * - L3 太陽圈（Heliosphere 磁層泡泡）與歐特雲球殼（Oort Cloud）/ 古柏帶外緣
 */
export class CosmicEngine {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'CosmicEngineRoot';
    scene.add(this.group);

    this.softGlowTex = CosmicEngine.createRadialGlowTexture(128, [
      [0.0, 'rgba(255,255,255,1)'],
      [0.22, 'rgba(220,240,255,0.82)'],
      [0.55, 'rgba(120,175,255,0.24)'],
      [1.0, 'rgba(0,0,0,0)'],
    ]);

    this.ringTex = CosmicEngine.createRingBeaconTexture(256);

    // 各層級獨立群組，便於對數縮放膨脹與無閃爍透明度混合
    this.cosmicWebGroup = new THREE.Group();
    this.cosmicWebGroup.name = 'L1_CosmicWeb';

    this.galaxyGroup = new THREE.Group();
    this.galaxyGroup.name = 'L2_MilkyWay';

    this.oortGroup = new THREE.Group();
    this.oortGroup.name = 'L3_HeliosphereOort';

    this.group.add(this.cosmicWebGroup, this.galaxyGroup, this.oortGroup);

    this.cosmicMaterials = [];
    this.galaxyMaterials = [];
    this.oortMaterials = [];
    this.elapsed = 0;

    // 太陽系在銀河盤面上的基準座標（銀河半徑 5 萬光年對應 80 單位，2.6 萬光年對應 r = 41.6）
    this.galaxyRadiusUnits = 80;
    const solarAngle = -0.72; // 獵戶座支臂相位
    const solarR = (2.6 / 5.0) * this.galaxyRadiusUnits; // 41.6 units
    this.solarGalacticLocalPos = new THREE.Vector3(
      Math.cos(solarAngle) * solarR,
      0.8,
      Math.sin(solarAngle) * solarR
    );

    this.#buildCosmicWeb();
    this.#buildMilkyWay();
    this.#buildHeliosphereAndOort();
  }

  /**
   * 程序化 Canvas 2D 柔和放射光點貼圖
   */
  static createRadialGlowTexture(size = 128, stops = null) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const half = size / 2;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    const colorStops = stops || [
      [0.0, 'rgba(255,255,255,1)'],
      [0.3, 'rgba(200,230,255,0.65)'],
      [0.7, 'rgba(90,150,255,0.15)'],
      [1.0, 'rgba(0,0,0,0)'],
    ];
    for (const [offset, col] of colorStops) {
      grad.addColorStop(offset, col);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 程序化同心圓標記環貼圖（用於標示太陽系位置與拉尼亞凱亞節點）
   */
  static createRingBeaconTexture(size = 256) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;

    ctx.clearRect(0, 0, size, size);

    // 外圈發光環
    ctx.strokeStyle = 'rgba(92, 225, 230, 0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.42, 0, Math.PI * 2);
    ctx.stroke();

    // 內圈金色虛線環
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.95)';
    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 中心十字準星與核心亮點
    const grad = ctx.createRadialGradient(c, c, 0, c, c, size * 0.16);
    grad.addColorStop(0, 'rgba(255, 245, 200, 1)');
    grad.addColorStop(0.5, 'rgba(92, 225, 230, 0.65)');
    grad.addColorStop(1, 'rgba(92, 225, 230, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(c, c, size * 0.16, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 確定性偽亂數（確保每次載入宇宙網結構穩定一致）
   */
  #mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * L1：建立宇宙大尺度結構（Cosmic Web 絲狀星系網、超星系團節點、拉尼亞凱亞標記）
   */
  #buildCosmicWeb() {
    const rand = this.#mulberry32(20261203);
    const nodeCount = 42;
    const nodes = [];

    // 中心節點固定為「拉尼亞凱亞超星系團 / 本星系群」，方便縮放收斂至銀河系
    nodes.push(new THREE.Vector3(0, 0, 0));

    for (let i = 1; i < nodeCount; i++) {
      const r = 32 + Math.pow(rand(), 0.72) * 115;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      nodes.push(
        new THREE.Vector3(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi) * 0.72,
          r * Math.sin(phi) * Math.sin(theta)
        )
      );
    }

    // 連接鄰近超星系團節點形成絲狀骨架（Filaments），中間留白即為「宇宙空洞（Cosmic Voids）」
    const edges = [];
    const edgeSet = new Set();
    for (let i = 0; i < nodeCount; i++) {
      const dists = [];
      for (let j = 0; j < nodeCount; j++) {
        if (i === j) continue;
        dists.push({ j, d: nodes[i].distanceTo(nodes[j]) });
      }
      dists.sort((a, b) => a.d - b.d);
      const links = i === 0 ? 5 : 3;
      for (let k = 0; k < links; k++) {
        const j = dists[k].j;
        const key = i < j ? `${i}_${j}` : `${j}_${i}`;
        if (!edgeSet.has(key) && dists[k].d < 88) {
          edgeSet.add(key);
          edges.push([nodes[i], nodes[j]]);
        }
      }
    }

    // 沿絲狀結構灑落 9,500 個星系粒子 + 節點核心密集星系團
    const filamentParticles = 9500;
    const positions = new Float32Array(filamentParticles * 3);
    const colors = new Float32Array(filamentParticles * 3);
    const c = new THREE.Color();
    const midOffset = new THREE.Vector3();
    const p = new THREE.Vector3();

    for (let i = 0; i < filamentParticles; i++) {
      if (i < 7400 && edges.length > 0) {
        const [a, b] = edges[Math.floor(rand() * edges.length)];
        const t = rand();
        // 彎曲絲狀偏移
        const arch = Math.sin(t * Math.PI) * 7.5;
        midOffset.set(
          Math.sin(a.x * 0.1 + b.z * 0.1) * arch,
          Math.cos(a.y * 0.1 + b.x * 0.1) * arch,
          Math.sin(a.z * 0.1 - b.y * 0.1) * arch
        );
        p.lerpVectors(a, b, t).add(midOffset);

        // 絲狀橫截面高斯擴散（兩端靠近節點更緊密）
        const spread = (1.6 + Math.sin(t * Math.PI) * 3.8) * Math.pow(rand(), 0.65);
        const ang1 = rand() * Math.PI * 2;
        const ang2 = Math.acos(2 * rand() - 1);
        p.x += spread * Math.sin(ang2) * Math.cos(ang1);
        p.y += spread * Math.cos(ang2);
        p.z += spread * Math.sin(ang2) * Math.sin(ang1);

        // 靠近節點偏暖金白，絲狀中段偏藍紫電離氣體光澤
        const nodeProximity = Math.abs(t - 0.5) * 2;
        if (nodeProximity > 0.72) {
          c.setHSL(0.1 + rand() * 0.06, 0.78, 0.68 + rand() * 0.22);
        } else {
          c.setHSL(0.58 + rand() * 0.18, 0.72, 0.56 + rand() * 0.25);
        }
      } else {
        // 超星系團核心暈
        const node = nodes[Math.floor(rand() * nodes.length)];
        const r = Math.pow(rand(), 1.6) * 8.5;
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(2 * rand() - 1);
        p.set(
          node.x + r * Math.sin(phi) * Math.cos(theta),
          node.y + r * Math.cos(phi),
          node.z + r * Math.sin(phi) * Math.sin(theta)
        );
        c.setHSL(0.09 + rand() * 0.08, 0.85, 0.72 + rand() * 0.22);
      }

      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const webGeom = new THREE.BufferGeometry();
    webGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    webGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const webMat = new THREE.PointsMaterial({
      size: 2.35,
      map: this.softGlowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.cosmicMaterials.push({ mat: webMat, baseOpacity: 0.92 });
    this.cosmicWebGroup.add(new THREE.Points(webGeom, webMat));

    // 絲狀微光導引骨架線
    const spineCoords = [];
    for (const [a, b] of edges) {
      const steps = 8;
      for (let s = 0; s < steps; s++) {
        const t0 = s / steps;
        const t1 = (s + 1) / steps;
        const arch0 = Math.sin(t0 * Math.PI) * 7.5;
        const arch1 = Math.sin(t1 * Math.PI) * 7.5;
        const p0 = new THREE.Vector3().lerpVectors(a, b, t0);
        const p1 = new THREE.Vector3().lerpVectors(a, b, t1);
        p0.x += Math.sin(a.x * 0.1 + b.z * 0.1) * arch0;
        p0.y += Math.cos(a.y * 0.1 + b.x * 0.1) * arch0;
        p0.z += Math.sin(a.z * 0.1 - b.y * 0.1) * arch0;
        p1.x += Math.sin(a.x * 0.1 + b.z * 0.1) * arch1;
        p1.y += Math.cos(a.y * 0.1 + b.x * 0.1) * arch1;
        p1.z += Math.sin(a.z * 0.1 - b.y * 0.1) * arch1;
        spineCoords.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      }
    }
    const spineGeom = new THREE.BufferGeometry();
    spineGeom.setAttribute('position', new THREE.Float32BufferAttribute(spineCoords, 3));
    const spineMat = new THREE.LineBasicMaterial({
      color: 0x6b8cff,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.cosmicMaterials.push({ mat: spineMat, baseOpacity: 0.22 });
    this.cosmicWebGroup.add(new THREE.LineSegments(spineGeom, spineMat));

    // 拉尼亞凱亞超星系團中心標記
    const laniakeaSpriteMat = new THREE.SpriteMaterial({
      map: this.ringTex,
      color: 0x7ce8ff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.cosmicMaterials.push({ mat: laniakeaSpriteMat, baseOpacity: 0.85 });
    this.laniakeaMarker = new THREE.Sprite(laniakeaSpriteMat);
    this.laniakeaMarker.scale.set(14, 14, 1);
    this.cosmicWebGroup.add(this.laniakeaMarker);
  }

  /**
   * L2：建立銀河系四條主旋臂 + 中央核球棒狀結構 + 獵戶座支臂與太陽系標記（距銀心 2.6 萬光年）
   */
  #buildMilkyWay() {
    const rand = this.#mulberry32(10026000);
    const R = this.galaxyRadiusUnits; // 80 units ≈ 50,000 ly 半徑（直徑 10 萬光年）
    const totalStars = 15000;
    const positions = new Float32Array(totalStars * 3);
    const colors = new Float32Array(totalStars * 3);
    const c = new THREE.Color();

    const armCount = 4;
    const barHalfLen = 15;

    for (let i = 0; i < totalStars; i++) {
      let x = 0;
      let y = 0;
      let z = 0;

      if (i < 2800) {
        // 中央棒狀核球（Galactic Bulge & Bar，偏暖金橘老恆星）
        const u = (rand() - 0.5) * 2;
        const rBulge = Math.pow(rand(), 1.5) * 14;
        const theta = rand() * Math.PI * 2;
        const barAngle = 0.42;
        const bx = u * barHalfLen + Math.cos(theta) * rBulge * 0.55;
        const bz = Math.sin(theta) * rBulge * 0.42;
        x = bx * Math.cos(barAngle) - bz * Math.sin(barAngle);
        z = bx * Math.sin(barAngle) + bz * Math.cos(barAngle);
        y = (rand() - 0.5) * (5.8 * Math.exp(-(rBulge / 12)));
        c.setHSL(0.09 + rand() * 0.05, 0.85, 0.68 + rand() * 0.25);
      } else if (i < 13800) {
        // 四條對數旋臂 + 獵戶座支臂（Orion Spur）
        const isOrionSpur = i >= 13350;
        const frac = Math.pow(rand(), 0.78);
        const radius = isOrionSpur ? 26 + rand() * 30 : 10 + frac * (R - 10);

        let baseArmAngle;
        if (isOrionSpur) {
          // 通過太陽系所在相位 (-0.72 rad at r=41.6)
          baseArmAngle = -0.72 - (radius - 41.6) * 0.048;
        } else {
          const armIdx = i % armCount;
          const twist = 0.052;
          baseArmAngle = (armIdx * Math.PI * 2) / armCount + radius * twist;
        }

        const armSpread = (isOrionSpur ? 0.22 : 0.24 + (radius / R) * 0.22) * (rand() + rand() - 1);
        const angle = baseArmAngle + armSpread;

        x = Math.cos(angle) * radius;
        z = Math.sin(angle) * radius;
        const diskThickness = Math.max(0.8, 3.6 * Math.exp(-radius / (R * 0.55)));
        y = (rand() + rand() - 1) * diskThickness;

        // 旋臂年輕藍白星團 vs 粉紅 H-II 發射星雲區 vs 盤面黃白恆星
        const roll = rand();
        if (roll < 0.08 && radius > 18) {
          // 粉紅電離氫星雲節點
          c.setHSL(0.92 + rand() * 0.05, 0.85, 0.64);
        } else if (roll < 0.58) {
          // 年輕藍白 OB 星協
          c.setHSL(0.57 + rand() * 0.08, 0.72, 0.65 + rand() * 0.25);
        } else {
          // 類太陽黃白恆星
          c.setHSL(0.12 + rand() * 0.06, 0.55, 0.72 + rand() * 0.2);
        }
      } else {
        // 銀暈球狀星團與麥哲倫伴星系雲團
        const isLMC = i >= 14650;
        if (isLMC) {
          const cx = -52;
          const cy = -28;
          const cz = 36;
          x = cx + (rand() + rand() - 1) * 11;
          y = cy + (rand() + rand() - 1) * 5;
          z = cz + (rand() + rand() - 1) * 9;
          c.setHSL(0.58 + rand() * 0.08, 0.65, 0.7);
        } else {
          const rHalo = 18 + rand() * 68;
          const th = rand() * Math.PI * 2;
          const ph = Math.acos(2 * rand() - 1);
          x = rHalo * Math.sin(ph) * Math.cos(th);
          y = rHalo * Math.cos(ph) * 0.65;
          z = rHalo * Math.sin(ph) * Math.sin(th);
          c.setHSL(0.11, 0.45, 0.68);
        }
      }

      // 將銀河系座標平移，使「太陽系位置」精準落在世界原點 (0,0,0)！
      // 如此從 L2 放大進入 L3/L4 太陽系時，鏡頭中心與太陽系無縫銜接不偏移！
      positions[i * 3] = x - this.solarGalacticLocalPos.x;
      positions[i * 3 + 1] = y - this.solarGalacticLocalPos.y;
      positions[i * 3 + 2] = z - this.solarGalacticLocalPos.z;

      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const galGeom = new THREE.BufferGeometry();
    galGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    galGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const galMat = new THREE.PointsMaterial({
      size: 1.75,
      map: this.softGlowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.galaxyMaterials.push({ mat: galMat, baseOpacity: 0.92 });
    this.galaxyPoints = new THREE.Points(galGeom, galMat);
    this.galaxyGroup.add(this.galaxyPoints);

    // 銀心位置（相對於太陽系原點）
    this.galacticCenterObj = new THREE.Object3D();
    this.galacticCenterObj.position.set(
      -this.solarGalacticLocalPos.x,
      -this.solarGalacticLocalPos.y,
      -this.solarGalacticLocalPos.z
    );
    this.galaxyGroup.add(this.galacticCenterObj);

    // 銀心柔和暖金色大光暈 Sprite
    const coreGlowTex = CosmicEngine.createRadialGlowTexture(128, [
      [0.0, 'rgba(255, 248, 220, 0.95)'],
      [0.25, 'rgba(255, 198, 110, 0.65)'],
      [0.6, 'rgba(210, 120, 60, 0.18)'],
      [1.0, 'rgba(0, 0, 0, 0)'],
    ]);
    const coreSpriteMat = new THREE.SpriteMaterial({
      map: coreGlowTex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.galaxyMaterials.push({ mat: coreSpriteMat, baseOpacity: 0.85 });
    const coreSprite = new THREE.Sprite(coreSpriteMat);
    coreSprite.scale.set(42, 28, 1);
    this.galacticCenterObj.add(coreSprite);

    // 太陽系位置標記（位於原點 0,0,0 = 獵戶座旋臂、距銀心 2.6 萬光年）
    this.solarMarkerObj = new THREE.Object3D();
    this.solarMarkerObj.position.set(0, 0, 0);
    this.galaxyGroup.add(this.solarMarkerObj);

    const solarBeaconMat = new THREE.SpriteMaterial({
      map: this.ringTex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.galaxyMaterials.push({ mat: solarBeaconMat, baseOpacity: 0.95 });
    this.solarBeaconSprite = new THREE.Sprite(solarBeaconMat);
    this.solarBeaconSprite.scale.set(9.5, 9.5, 1);
    this.solarMarkerObj.add(this.solarBeaconSprite);

    // 銀心 <---> 太陽系 2.6 萬光年標示尺規連線
    const distLineGeom = new THREE.BufferGeometry().setFromPoints([
      this.galacticCenterObj.position.clone(),
      new THREE.Vector3(0, 0, 0),
    ]);
    const distLineMat = new THREE.LineDashedMaterial({
      color: 0xffd166,
      dashSize: 2.2,
      gapSize: 1.4,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.galaxyMaterials.push({ mat: distLineMat, baseOpacity: 0.65 });
    const distLine = new THREE.Line(distLineGeom, distLineMat);
    distLine.computeLineDistances();
    this.galaxyGroup.add(distLine);

    // 距銀心 2.6 萬光年連線中點錨點（供 2D 尺標標籤顯示）
    this.galDistMidObj = new THREE.Object3D();
    this.galDistMidObj.position.copy(this.galacticCenterObj.position).multiplyScalar(0.5);
    this.galDistMidObj.position.y += 2.5;
    this.galaxyGroup.add(this.galDistMidObj);
  }

  /**
   * L3：建立太陽圈（Heliosphere）磁層邊界泡泡、歐特雲球狀彗星雲與古柏帶冰封天體環
   */
  #buildHeliosphereAndOort() {
    const rand = this.#mulberry32(30050000);

    // 1. 歐特雲球殼 (Oort Cloud: ~4,200 顆冰凍彗星核微粒)
    const oortCount = 4200;
    const oortPos = new Float32Array(oortCount * 3);
    const oortCol = new Float32Array(oortCount * 3);
    const c = new THREE.Color();

    for (let i = 0; i < oortCount; i++) {
      const isInnerHills = i < 900;
      const r = isInnerHills ? 34 + rand() * 18 : 50 + Math.pow(rand(), 0.65) * 44;
      const theta = rand() * Math.PI * 2;
      const phi = isInnerHills
        ? Math.PI / 2 + (rand() + rand() - 1) * 0.42
        : Math.acos(2 * rand() - 1);

      oortPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      oortPos[i * 3 + 1] = r * Math.cos(phi);
      oortPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      c.setHSL(0.53 + rand() * 0.08, 0.55, 0.62 + rand() * 0.25);
      oortCol[i * 3] = c.r;
      oortCol[i * 3 + 1] = c.g;
      oortCol[i * 3 + 2] = c.b;
    }

    const oortGeom = new THREE.BufferGeometry();
    oortGeom.setAttribute('position', new THREE.BufferAttribute(oortPos, 3));
    oortGeom.setAttribute('color', new THREE.BufferAttribute(oortCol, 3));
    const oortMat = new THREE.PointsMaterial({
      size: 1.35,
      map: this.softGlowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.oortMaterials.push({ mat: oortMat, baseOpacity: 0.72 });
    this.oortCloudPoints = new THREE.Points(oortGeom, oortMat);
    this.oortGroup.add(this.oortCloudPoints);

    // 2. 太陽圈邊界（Heliopause 彗尾狀磁層泡泡）
    const helioGeom = new THREE.SphereGeometry(24, 32, 24);
    const posAttr = helioGeom.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      // 順太陽風尾流方向微幅拉長形成日球層頂彗尾狀外觀
      if (vx < 0) {
        posAttr.setX(i, vx * 1.45);
      } else {
        posAttr.setX(i, vx * 0.92);
      }
    }
    helioGeom.computeVertexNormals();

    const helioMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.oortMaterials.push({ mat: helioMat, baseOpacity: 0.16 });
    this.heliosphereMesh = new THREE.Mesh(helioGeom, helioMat);
    this.oortGroup.add(this.heliosphereMesh);

    // 3. 古柏帶冰封微粒環 (Kuiper Belt: 銜接 L3 與 L4)
    const kbCount = 1800;
    const kbPos = new Float32Array(kbCount * 3);
    for (let i = 0; i < kbCount; i++) {
      const r = 13 + rand() * 6.5;
      const th = rand() * Math.PI * 2;
      const y = (rand() + rand() - 1) * 1.25;
      kbPos[i * 3] = Math.cos(th) * r;
      kbPos[i * 3 + 1] = y;
      kbPos[i * 3 + 2] = Math.sin(th) * r;
    }
    const kbGeom = new THREE.BufferGeometry();
    kbGeom.setAttribute('position', new THREE.BufferAttribute(kbPos, 3));
    const kbMat = new THREE.PointsMaterial({
      size: 0.9,
      map: this.softGlowTex,
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.oortMaterials.push({ mat: kbMat, baseOpacity: 0.55 });
    this.oortGroup.add(new THREE.Points(kbGeom, kbMat));
  }

  /**
   * 回傳當前可見的 2D HUD 標籤世界座標清單
   */
  getActiveLabels(scaleController) {
    const labels = [];
    const w1 = scaleController.getLayerWeight(0.0, 0.95, 0.35, 0.4);
    const w2 = scaleController.getLayerWeight(0.95, 2.05, 0.4, 0.45);
    const w3 = scaleController.getLayerWeight(2.0, 2.95, 0.35, 0.4);

    if (w1 > 0.2) {
      const pos = new THREE.Vector3();
      this.laniakeaMarker.getWorldPosition(pos);
      labels.push({
        id: 'laniakea',
        text: '拉尼亞凱亞超星系團（本星系群所在）',
        worldPos: pos,
        opacity: w1,
        accent: 'cyan',
      });
    }

    if (w2 > 0.18) {
      const gcPos = new THREE.Vector3();
      this.galacticCenterObj.getWorldPosition(gcPos);
      labels.push({
        id: 'galactic_center',
        text: '銀河系中心（人馬座 A*）',
        worldPos: gcPos,
        opacity: w2,
        accent: 'gold',
      });

      const sunPos = new THREE.Vector3();
      this.solarMarkerObj.getWorldPosition(sunPos);
      labels.push({
        id: 'solar_galactic_pos',
        text: '☀ 太陽系（獵戶座旋臂 · 距銀心 2.6 萬光年）',
        worldPos: sunPos,
        opacity: w2,
        accent: 'cyan',
      });
    }

    if (w3 > 0.22) {
      labels.push({
        id: 'heliosphere_label',
        text: '太陽圈邊界（Heliopause ~120 AU）',
        worldPos: new THREE.Vector3(22, 6, 0),
        opacity: w3,
        accent: 'cyan',
      });
      labels.push({
        id: 'oort_label',
        text: '歐特雲球殼（長週期彗星故鄉）',
        worldPos: new THREE.Vector3(-48, 28, 0),
        opacity: w3,
        accent: 'muted',
      });
    }

    return labels;
  }

  /**
   * 依據對數尺度平滑混合透明度與縮放倍率，避免深度閃爍
   */
  update(scaleController, dt, isGroundMode = false) {
    this.elapsed += dt;

    if (isGroundMode) {
      this.cosmicWebGroup.visible = false;
      this.galaxyGroup.visible = false;
      this.oortGroup.visible = false;
      return;
    }

    // L1 宇宙網權重與動態膨脹
    const w1 = scaleController.getLayerWeight(0.0, 0.92, 0.3, 0.48);
    this.cosmicWebGroup.visible = w1 > 0.008;
    if (this.cosmicWebGroup.visible) {
      const s1 = scaleController.getZoomExpansion(0.45, 2.3, 0.4, 8.0);
      this.cosmicWebGroup.scale.setScalar(s1);
      this.cosmicWebGroup.rotation.y += dt * 0.012;
      for (const item of this.cosmicMaterials) {
        item.mat.opacity = item.baseOpacity * w1;
      }
    }

    // L2 銀河系權重與動態膨脹（以太陽系原點為縮放中心，拉近至 L3 時自然向外展開）
    const w2 = scaleController.getLayerWeight(0.92, 2.02, 0.45, 0.5);
    this.galaxyGroup.visible = w2 > 0.008;
    if (this.galaxyGroup.visible) {
      const s2 = scaleController.getZoomExpansion(1.5, 2.45, 0.08, 9.0);
      this.galaxyGroup.scale.setScalar(s2);
      for (const item of this.galaxyMaterials) {
        item.mat.opacity = item.baseOpacity * w2;
      }
      // 太陽系位置標記脈動呼吸效果
      const pulse = 1 + Math.sin(this.elapsed * 3.2) * 0.12;
      this.solarBeaconSprite.scale.set(9.5 * pulse, 9.5 * pulse, 1);
    }

    // L3 太陽圈與歐特雲權重與動態膨脹（進入 L4 3.35 前完全淡出避免網格殘影）
    const w3 = scaleController.getLayerWeight(2.0, 2.9, 0.45, 0.42);
    this.oortGroup.visible = w3 > 0.008;
    if (this.oortGroup.visible) {
      const s3 = scaleController.getZoomExpansion(2.5, 2.1, 0.12, 7.5);
      this.oortGroup.scale.setScalar(s3);
      this.oortCloudPoints.rotation.y += dt * 0.008;
      for (const item of this.oortMaterials) {
        item.mat.opacity = item.baseOpacity * w3;
      }
    }
  }
}
