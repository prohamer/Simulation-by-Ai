import * as THREE from 'three';
import { BRIGHT_STARS, CONSTELLATIONS_DATA } from '../data/constellations.js';
import { createConstellationArtTexture } from './constellationArt.js';

/**
 * ConstellationEngine：負責亮星渲染、發光星座連線、半透明幾何星繪輪廓，
 * 以及「天球投影 (parallaxMix=0)」與「3D 視差展開 (parallaxMix=1，依 distLY 真實光年拉開)」平滑切換。
 */
export class ConstellationEngine {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'ConstellationEngineGroup';
    scene.add(this.group);

    this.sphereRadius = 225;
    this.parallaxMix = 0;
    this.targetParallaxMix = 0;
    this.focusedConId = 'Ori'; // 3D 視差預設展示獵戶座視線投影線

    // 圖層顯示開關（供設定面板控制）
    this.showLines = true;
    this.showArt = true;
    this.showLabels = true;
    this.layerOpacity = 1.0;

    this.starRecords = [];
    this.starMap = new Map();
    this.constellationMap = new Map();

    this.starFlareTex = ConstellationEngine.createStarFlareTexture(128);

    this.illustrationItems = [];

    this.#prepareStarRecords();
    this.#buildConstellationIllustrations();
    this.#buildBrightStarShaderPoints();
    this.#buildConstellationLines();
    this.#buildGeometricStarArt();
    this.#buildParallaxReferenceGuides();
  }

  /**
   * 將赤經 RA (0~24h) 與赤緯 Dec (-90~+90°) 轉換為 J2000 三維直角座標
   */
  static raDecToVec3(raHours, decDeg, radius = 1) {
    const raRad = (raHours / 24) * Math.PI * 2;
    const decRad = THREE.MathUtils.degToRad(decDeg);
    const cosDec = Math.cos(decRad);
    return new THREE.Vector3(
      radius * cosDec * Math.cos(raRad),
      radius * Math.sin(decRad),
      -radius * cosDec * Math.sin(raRad)
    );
  }

  /**
   * 依色指數 B-V 轉換恆星真實表面溫度色澤（藍白 O/B -> 白 A -> 黃 G -> 橘紅 K/M）
   */
  static bvToColor(bv = 0.2) {
    const c = new THREE.Color();
    if (bv < -0.1) {
      c.set('#9bbcff'); // 熾熱藍星（參宿一二三、十字架二）
    } else if (bv < 0.15) {
      c.set('#dbe9ff'); // 藍白星（天狼、織女、參宿七）
    } else if (bv < 0.45) {
      c.set('#f8f9ff'); // 白黃星（南河三、牛郎）
    } else if (bv < 0.85) {
      c.set('#fff1c2'); // 黃星（五車二、北極星）
    } else if (bv < 1.35) {
      c.set('#ffd08a'); // 橘巨星（大角星、北河三）
    } else {
      c.set('#ff8f66'); // 紅超巨星（參宿四、心宿二、畢宿五）
    }
    return c;
  }

  /**
   * 將真實光年距離 distLY 映射為 3D 視差展開半徑（保留遠近比例層次並適配場景視野）
   * 例：天狼星 8.6 ly -> ~22、參宿五 252 ly -> ~72、參宿四 548 ly -> ~105、參宿二 2000 ly -> ~208
   */
  static distLYToParallaxRadius(distLY = 100) {
    const clampedLY = Math.max(3, Math.min(3500, distLY));
    return 14 + Math.pow(clampedLY, 0.58) * 2.35;
  }

  /**
   * 程序化十字星芒光暈貼圖（Star Walk 風格亮星質感）
   */
  static createStarFlareTexture(size = 128) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;

    // 柔和核心光暈
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0.0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.14, 'rgba(245,250,255,0.92)');
    grad.addColorStop(0.38, 'rgba(165,210,255,0.34)');
    grad.addColorStop(0.75, 'rgba(90,150,255,0.06)');
    grad.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // 細緻十字星芒
    ctx.save();
    ctx.translate(c, c);
    for (let rot = 0; rot < 2; rot++) {
      const spikeGrad = ctx.createLinearGradient(-c, 0, c, 0);
      spikeGrad.addColorStop(0, 'rgba(255,255,255,0)');
      spikeGrad.addColorStop(0.45, 'rgba(220,240,255,0.45)');
      spikeGrad.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      spikeGrad.addColorStop(0.55, 'rgba(220,240,255,0.45)');
      spikeGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = spikeGrad;
      ctx.fillRect(-c * 0.92, -1.3, c * 1.84, 2.6);
      ctx.rotate(Math.PI / 2);
    }
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  #prepareStarRecords() {
    BRIGHT_STARS.forEach((star, index) => {
      const unitDir = ConstellationEngine.raDecToVec3(star.ra, star.dec, 1.0);
      const spherePos = unitDir.clone().multiplyScalar(this.sphereRadius);
      const parallaxR = ConstellationEngine.distLYToParallaxRadius(star.distLY);
      const parallaxPos = unitDir.clone().multiplyScalar(parallaxR);
      const currentPos = spherePos.clone();
      const color = ConstellationEngine.bvToColor(star.bv);

      // 依視星等決定星點視覺尺寸（一等星與負星等明顯璀璨）
      const size = THREE.MathUtils.clamp((4.8 - star.mag) * 3.1 + 3.2, 3.5, 22.0);

      const rec = {
        index,
        star,
        unitDir,
        spherePos,
        parallaxPos,
        currentPos,
        color,
        size,
      };
      this.starRecords.push(rec);
      this.starMap.set(star.id, rec);
    });

    CONSTELLATIONS_DATA.forEach((con) => {
      const centerDir = ConstellationEngine.raDecToVec3(con.center.ra, con.center.dec, 1.0);
      this.constellationMap.set(con.id, {
        data: con,
        centerDir,
        sphereCenter: centerDir.clone().multiplyScalar(this.sphereRadius),
      });
    });
  }

  /**
   * 建立支援每顆恆星獨立大小與色溫的亮星 Shader 點雲
   */
  #buildBrightStarShaderPoints() {
    const n = this.starRecords.length;
    const positions = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    const sizes = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const r = this.starRecords[i];
      positions[i * 3] = r.currentPos.x;
      positions[i * 3 + 1] = r.currentPos.y;
      positions[i * 3 + 2] = r.currentPos.z;
      colors[i * 3] = r.color.r;
      colors[i * 3 + 1] = r.color.g;
      colors[i * 3 + 2] = r.color.b;
      sizes[i] = r.size;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('customColor', new THREE.BufferAttribute(colors, 3));
    geom.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

    this.starShaderMat = new THREE.ShaderMaterial({
      uniforms: {
        pointTexture: { value: this.starFlareTex },
        uOpacity: { value: 1.0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float size;
        attribute vec3 customColor;
        varying vec3 vColor;
        uniform float uPixelRatio;
        void main() {
          vColor = customColor;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float distAtten = clamp(240.0 / max(25.0, -mvPosition.z), 0.55, 2.2);
          gl_PointSize = size * uPixelRatio * distAtten;
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D pointTexture;
        uniform float uOpacity;
        varying vec3 vColor;
        void main() {
          vec4 tex = texture2D(pointTexture, gl_PointCoord);
          if (tex.a < 0.01) discard;
          gl_FragColor = vec4(vColor * tex.rgb, tex.a * uOpacity);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.starPoints = new THREE.Points(geom, this.starShaderMat);
    this.starPoints.frustumCulled = false;
    this.group.add(this.starPoints);
  }

  /**
   * 建立星座發光連線 + 選中星座高亮連線層
   */
  #buildConstellationLines() {
    this.linePairs = [];
    for (const con of CONSTELLATIONS_DATA) {
      for (const [aId, bId] of con.lines) {
        const a = this.starMap.get(aId);
        const b = this.starMap.get(bId);
        if (a && b) {
          this.linePairs.push({ conId: con.id, a, b });
        }
      }
    }

    const positions = new Float32Array(this.linePairs.length * 6);
    const colors = new Float32Array(this.linePairs.length * 6);
    const baseCol = new THREE.Color('#5ce1e6');
    const hiCol = new THREE.Color('#ffd166');

    this.linePairs.forEach((pair, idx) => {
      positions[idx * 6] = pair.a.currentPos.x;
      positions[idx * 6 + 1] = pair.a.currentPos.y;
      positions[idx * 6 + 2] = pair.a.currentPos.z;
      positions[idx * 6 + 3] = pair.b.currentPos.x;
      positions[idx * 6 + 4] = pair.b.currentPos.y;
      positions[idx * 6 + 5] = pair.b.currentPos.z;

      const c = pair.conId === this.focusedConId ? hiCol : baseCol;
      for (let k = 0; k < 2; k++) {
        colors[idx * 6 + k * 3] = c.r;
        colors[idx * 6 + k * 3 + 1] = c.g;
        colors[idx * 6 + k * 3 + 2] = c.b;
      }
    });

    const lineGeom = new THREE.BufferGeometry();
    lineGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    lineGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.lineMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.linesMesh = new THREE.LineSegments(lineGeom, this.lineMat);
    this.linesMesh.frustumCulled = false;
    this.group.add(this.linesMesh);
  }

  /**
   * 建立 Star Walk 風格半透明程序化幾何星繪輪廓（依 artPolygon 自動生成扇形漸層剪影與柔和外框）
   */
  #buildGeometricStarArt() {
    this.artTriangles = []; // 每個元素記錄 { conId, starRecords: [recA, recB] } 並以中心錨點組合成三角形
    this.artRimSegments = [];

    for (const con of CONSTELLATIONS_DATA) {
      const polyIds = con.artPolygon || [];
      const polyRecs = polyIds.map((id) => this.starMap.get(id)).filter(Boolean);

      if (polyRecs.length >= 3) {
        for (let i = 0; i < polyRecs.length; i++) {
          const rA = polyRecs[i];
          const rB = polyRecs[(i + 1) % polyRecs.length];
          this.artTriangles.push({ conId: con.id, polyRecs, rA, rB });
          this.artRimSegments.push({ conId: con.id, rA, rB });
        }
      } else if (polyRecs.length === 2) {
        // 針對雙星星座（如小犬座 CMi），自動建立菱形幾何光帶剪影
        this.artRimSegments.push({ conId: con.id, rA: polyRecs[0], rB: polyRecs[1] });
      }
    }

    const triPositions = new Float32Array(this.artTriangles.length * 9);
    const triColors = new Float32Array(this.artTriangles.length * 9);
    const centerColor = new THREE.Color('#3b82f6');
    const edgeColor = new THREE.Color('#5ce1e6');

    this.artTriangles.forEach((tri, idx) => {
      // 中心為多邊形各星平均座標
      const cx = tri.polyRecs.reduce((s, r) => s + r.currentPos.x, 0) / tri.polyRecs.length;
      const cy = tri.polyRecs.reduce((s, r) => s + r.currentPos.y, 0) / tri.polyRecs.length;
      const cz = tri.polyRecs.reduce((s, r) => s + r.currentPos.z, 0) / tri.polyRecs.length;

      triPositions[idx * 9] = cx;
      triPositions[idx * 9 + 1] = cy;
      triPositions[idx * 9 + 2] = cz;

      triPositions[idx * 9 + 3] = tri.rA.currentPos.x;
      triPositions[idx * 9 + 4] = tri.rA.currentPos.y;
      triPositions[idx * 9 + 5] = tri.rA.currentPos.z;

      triPositions[idx * 9 + 6] = tri.rB.currentPos.x;
      triPositions[idx * 9 + 7] = tri.rB.currentPos.y;
      triPositions[idx * 9 + 8] = tri.rB.currentPos.z;

      // 中心較亮、邊緣柔和漸層
      triColors[idx * 9] = centerColor.r;
      triColors[idx * 9 + 1] = centerColor.g;
      triColors[idx * 9 + 2] = centerColor.b;

      triColors[idx * 9 + 3] = edgeColor.r * 0.55;
      triColors[idx * 9 + 4] = edgeColor.g * 0.55;
      triColors[idx * 9 + 5] = edgeColor.b * 0.55;

      triColors[idx * 9 + 6] = edgeColor.r * 0.55;
      triColors[idx * 9 + 7] = edgeColor.g * 0.55;
      triColors[idx * 9 + 8] = edgeColor.b * 0.55;
    });

    const artGeom = new THREE.BufferGeometry();
    artGeom.setAttribute('position', new THREE.BufferAttribute(triPositions, 3));
    artGeom.setAttribute('color', new THREE.BufferAttribute(triColors, 3));

    this.artMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.artMesh = new THREE.Mesh(artGeom, this.artMat);
    this.artMesh.frustumCulled = false;
    this.group.add(this.artMesh);

    // 幾何星繪外輪廓細線
    const rimPositions = new Float32Array(this.artRimSegments.length * 6);
    this.artRimSegments.forEach((seg, idx) => {
      rimPositions[idx * 6] = seg.rA.currentPos.x;
      rimPositions[idx * 6 + 1] = seg.rA.currentPos.y;
      rimPositions[idx * 6 + 2] = seg.rA.currentPos.z;
      rimPositions[idx * 6 + 3] = seg.rB.currentPos.x;
      rimPositions[idx * 6 + 4] = seg.rB.currentPos.y;
      rimPositions[idx * 6 + 5] = seg.rB.currentPos.z;
    });

    const rimGeom = new THREE.BufferGeometry();
    rimGeom.setAttribute('position', new THREE.BufferAttribute(rimPositions, 3));
    this.artRimMat = new THREE.LineBasicMaterial({
      color: 0x7aa8ff,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.artRimMesh = new THREE.LineSegments(rimGeom, this.artRimMat);
    this.artRimMesh.frustumCulled = false;
    this.group.add(this.artRimMesh);
  }

  /**
   * 建立星座背景半透明神話彩繪插圖（貼合天球切平面、朝向地球原點且雙面可見）
   */
  #buildConstellationIllustrations() {
    this.illustrationGroup = new THREE.Group();
    this.illustrationGroup.name = 'ConstellationMythIllustrations';
    this.group.add(this.illustrationGroup);

    const artRadius = this.sphereRadius - 1.5;

    for (const con of CONSTELLATIONS_DATA) {
      // 收集該星座所有連線與輪廓星點以計算真實中心與張角跨度
      const idSet = new Set(con.artPolygon || []);
      for (const [a, b] of con.lines || []) {
        idSet.add(a);
        idSet.add(b);
      }
      const recs = [...idSet].map((id) => this.starMap.get(id)).filter(Boolean);

      const centerVec = new THREE.Vector3();
      if (recs.length > 0) {
        for (const r of recs) centerVec.add(r.spherePos);
        centerVec.divideScalar(recs.length);
      } else {
        centerVec.copy(ConstellationEngine.raDecToVec3(con.center.ra, con.center.dec, artRadius));
      }
      centerVec.normalize().multiplyScalar(artRadius);

      // 計算星座最大跨度以決定半透明插畫尺寸
      let maxChord = 28;
      for (const r of recs) {
        const d = r.spherePos.distanceTo(centerVec) * 2.35;
        if (d > maxChord) maxChord = d;
      }
      const planeSize = THREE.MathUtils.clamp(maxChord, 38, 108);

      const tex = createConstellationArtTexture(con.id);
      const geom = new THREE.PlaneGeometry(planeSize, planeSize);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.56,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.position.copy(centerVec);
      // 朝向原點（天球內側觀測者），並以北天極 +Y 為上方對齊
      mesh.up.set(0, 1, 0);
      if (Math.abs(centerVec.clone().normalize().y) > 0.94) {
        mesh.up.set(0, 0, 1);
      }
      mesh.lookAt(0, 0, 0);
      mesh.frustumCulled = false;

      this.illustrationGroup.add(mesh);
      this.illustrationItems.push({ conId: con.id, mesh, mat });
    }
  }

  /**
   * 建立 3D 視差展開模式專用的「虛擬天球參考網格 (r=42)」與「地球視線投影射線」
   * 讓學生直觀看到「同一視線方向上的星星其實分佈在數十至數千光年不同深度」
   */
  #buildParallaxReferenceGuides() {
    this.parallaxGuideGroup = new THREE.Group();
    this.parallaxGuideGroup.name = 'ParallaxGuides';
    this.parallaxGuideGroup.visible = false;
    this.group.add(this.parallaxGuideGroup);

    // 太陽系周圍的「天球投影參考球面」
    const refSphereGeom = new THREE.SphereGeometry(42, 24, 16);
    this.refSphereMat = new THREE.MeshBasicMaterial({
      color: 0x5ce1e6,
      wireframe: true,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const refSphere = new THREE.Mesh(refSphereGeom, this.refSphereMat);
    this.parallaxGuideGroup.add(refSphere);

    // 聚焦星座（預設獵戶座 Ori）從原點射向各亮星的深度視線
    this.sightlineGeom = new THREE.BufferGeometry();
    this.sightlineMat = new THREE.LineDashedMaterial({
      color: 0xffd166,
      dashSize: 2.8,
      gapSize: 1.8,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sightlineMesh = new THREE.LineSegments(this.sightlineGeom, this.sightlineMat);
    this.sightlineMesh.frustumCulled = false;
    this.parallaxGuideGroup.add(this.sightlineMesh);

    this.#rebuildSightlines();
  }

  #rebuildSightlines() {
    const conStars = this.starRecords.filter((r) => r.star.con === this.focusedConId);
    const pts = [];
    for (const rec of conStars) {
      pts.push(0, 0, 0);
      pts.push(rec.currentPos.x, rec.currentPos.y, rec.currentPos.z);
    }
    this.sightlineGeom.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.sightlineMesh.computeLineDistances();
  }

  /**
   * 設定聚焦星座（更新高亮連線與 3D 視差視線）
   */
  setFocusedConstellation(conId) {
    if (!this.constellationMap.has(conId)) return;
    this.focusedConId = conId;

    const colors = this.linesMesh.geometry.attributes.color.array;
    const baseCol = new THREE.Color('#5ce1e6');
    const hiCol = new THREE.Color('#ffd166');

    this.linePairs.forEach((pair, idx) => {
      const c = pair.conId === this.focusedConId ? hiCol : baseCol;
      for (let k = 0; k < 2; k++) {
        colors[idx * 6 + k * 3] = c.r;
        colors[idx * 6 + k * 3 + 1] = c.g;
        colors[idx * 6 + k * 3 + 2] = c.b;
      }
    });
    this.linesMesh.geometry.attributes.color.needsUpdate = true;
    this.#rebuildSightlines();
  }

  /**
   * 切換「天球投影 (false)」與「3D 視差展開 (true)」
   */
  setParallax(enabled) {
    this.targetParallaxMix = enabled ? 1 : 0;
  }

  isParallaxEnabled() {
    return this.targetParallaxMix > 0.5;
  }

  /**
   * 取得聚焦星座在 3D 視差展開時的理想側視鏡頭位置與中心點
   */
  getParallaxCameraPose(conId = this.focusedConId) {
    const conRec = this.constellationMap.get(conId) || this.constellationMap.get('Ori');
    const dir = conRec.centerDir.clone().normalize();

    // 注視點設在視線方向約 95 單位深度處（涵蓋近星與遠星）
    const target = dir.clone().multiplyScalar(95);

    // 側向偏移向量（與視線垂直，使星座深度層次完全橫向展開於畫面中央）
    const up = new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(dir, up).normalize();
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);

    const camPos = target
      .clone()
      .addScaledVector(side, 145)
      .add(new THREE.Vector3(0, 36, 0))
      .addScaledVector(dir, -30);

    return { position: camPos, target };
  }

  /**
   * 同步更新所有亮星、星座連線、星繪輪廓與視線的 3D 座標
   */
  #syncGeometryPositions() {
    const mix = this.parallaxMix;
    const starPosArr = this.starPoints.geometry.attributes.position.array;

    for (let i = 0; i < this.starRecords.length; i++) {
      const rec = this.starRecords[i];
      rec.currentPos.lerpVectors(rec.spherePos, rec.parallaxPos, mix);
      starPosArr[i * 3] = rec.currentPos.x;
      starPosArr[i * 3 + 1] = rec.currentPos.y;
      starPosArr[i * 3 + 2] = rec.currentPos.z;
    }
    this.starPoints.geometry.attributes.position.needsUpdate = true;

    const linePosArr = this.linesMesh.geometry.attributes.position.array;
    for (let i = 0; i < this.linePairs.length; i++) {
      const { a, b } = this.linePairs[i];
      linePosArr[i * 6] = a.currentPos.x;
      linePosArr[i * 6 + 1] = a.currentPos.y;
      linePosArr[i * 6 + 2] = a.currentPos.z;
      linePosArr[i * 6 + 3] = b.currentPos.x;
      linePosArr[i * 6 + 4] = b.currentPos.y;
      linePosArr[i * 6 + 5] = b.currentPos.z;
    }
    this.linesMesh.geometry.attributes.position.needsUpdate = true;

    const triPosArr = this.artMesh.geometry.attributes.position.array;
    for (let i = 0; i < this.artTriangles.length; i++) {
      const tri = this.artTriangles[i];
      let cx = 0;
      let cy = 0;
      let cz = 0;
      const len = tri.polyRecs.length;
      for (let k = 0; k < len; k++) {
        cx += tri.polyRecs[k].currentPos.x;
        cy += tri.polyRecs[k].currentPos.y;
        cz += tri.polyRecs[k].currentPos.z;
      }
      triPosArr[i * 9] = cx / len;
      triPosArr[i * 9 + 1] = cy / len;
      triPosArr[i * 9 + 2] = cz / len;

      triPosArr[i * 9 + 3] = tri.rA.currentPos.x;
      triPosArr[i * 9 + 4] = tri.rA.currentPos.y;
      triPosArr[i * 9 + 5] = tri.rA.currentPos.z;

      triPosArr[i * 9 + 6] = tri.rB.currentPos.x;
      triPosArr[i * 9 + 7] = tri.rB.currentPos.y;
      triPosArr[i * 9 + 8] = tri.rB.currentPos.z;
    }
    this.artMesh.geometry.attributes.position.needsUpdate = true;

    const rimPosArr = this.artRimMesh.geometry.attributes.position.array;
    for (let i = 0; i < this.artRimSegments.length; i++) {
      const seg = this.artRimSegments[i];
      rimPosArr[i * 6] = seg.rA.currentPos.x;
      rimPosArr[i * 6 + 1] = seg.rA.currentPos.y;
      rimPosArr[i * 6 + 2] = seg.rA.currentPos.z;
      rimPosArr[i * 6 + 3] = seg.rB.currentPos.x;
      rimPosArr[i * 6 + 4] = seg.rB.currentPos.y;
      rimPosArr[i * 6 + 5] = seg.rB.currentPos.z;
    }
    this.artRimMesh.geometry.attributes.position.needsUpdate = true;

    if (this.parallaxMix > 0.01) {
      this.#rebuildSightlines();
    }
  }

  /**
   * 射線點擊拾取：回傳點擊到的亮星與所屬星座資訊
   */
  pick(raycaster) {
    if (!this.group.visible || this.layerOpacity < 0.1) return null;
    let bestRec = null;
    let bestAng = 0.055; // 約 3.1 度容許角（或空間距離）

    const ray = raycaster.ray;
    const tmpVec = new THREE.Vector3();

    for (const rec of this.starRecords) {
      tmpVec.copy(rec.currentPos).applyMatrix4(this.group.matrixWorld);
      const distToRay = ray.distanceToPoint(tmpVec);
      const camDist = Math.max(10, ray.origin.distanceTo(tmpVec));
      const ang = distToRay / camDist;
      if (ang < bestAng) {
        bestAng = ang;
        bestRec = rec;
      }
    }

    if (bestRec) {
      const conEntry = this.constellationMap.get(bestRec.star.con);
      return {
        type: 'constellation',
        star: bestRec.star,
        constellation: conEntry ? conEntry.data : null,
        worldPos: bestRec.currentPos.clone().applyMatrix4(this.group.matrixWorld),
      };
    }
    return null;
  }

  /**
   * 提供 2D HUD 標籤（星座名稱；在 3D 視差模式下額外顯示代表亮星真實光年距離！）
   */
  getActiveLabels() {
    if (!this.group.visible || !this.showLabels || this.layerOpacity < 0.18) return [];
    const labels = [];

    if (this.parallaxMix > 0.35) {
      // 3D 視差展開模式：標示原點太陽系與聚焦星座各恆星光年深度
      labels.push({
        id: 'parallax_origin_sun',
        text: '☀ 地球 / 太陽系觀測原點 (0 光年)',
        worldPos: new THREE.Vector3(0, -4, 0),
        opacity: this.parallaxMix * this.layerOpacity,
        accent: 'gold',
      });

      const conStars = this.starRecords.filter((r) => r.star.con === this.focusedConId);
      for (const rec of conStars) {
        labels.push({
          id: `pstar_${rec.star.id}`,
          text: `${rec.star.name.split(' ')[0]} · ${rec.star.distLY} 光年`,
          worldPos: rec.currentPos.clone().applyMatrix4(this.group.matrixWorld),
          opacity: this.parallaxMix * this.layerOpacity,
          accent: rec.star.id === 'alp_Ori' || rec.star.id === 'bet_Ori' ? 'gold' : 'cyan',
        });
      }
      return labels;
    }

    // 一般天球模式：顯示 16 個代表星座名稱
    for (const [conId, entry] of this.constellationMap.entries()) {
      const worldPos = entry.sphereCenter.clone().applyMatrix4(this.group.matrixWorld);
      labels.push({
        id: `con_${conId}`,
        text: entry.data.name,
        worldPos,
        opacity: this.layerOpacity * (conId === this.focusedConId ? 0.98 : 0.72),
        accent: conId === this.focusedConId ? 'gold' : 'muted',
      });
    }
    return labels;
  }

  /**
   * 每幀更新（含對數尺度權重混合與 3D 視差平滑插值）
   */
  update(dt, scaleController = null, isGroundMode = false) {
    // 視差平滑插值
    const diff = this.targetParallaxMix - this.parallaxMix;
    if (Math.abs(diff) > 0.0005) {
      this.parallaxMix += diff * Math.min(1, dt * 4.5);
      if (Math.abs(this.targetParallaxMix - this.parallaxMix) < 0.0008) {
        this.parallaxMix = this.targetParallaxMix;
      }
      this.#syncGeometryPositions();
    }

    // 在 L1 / L2（宇宙網與銀河全貌尺度）自動淡出局部地球夜空星座連線，進入 L3~L6 或地面模式或 3D 視差時完整顯示
    let scaleWeight = 1.0;
    if (scaleController && !isGroundMode && this.parallaxMix < 0.05) {
      scaleWeight = scaleController.getLayerWeight(2.15, 6.5, 0.55, 0.5);
    }

    this.layerOpacity = scaleWeight;
    this.group.visible = scaleWeight > 0.01;
    if (!this.group.visible) return;

    this.starShaderMat.uniforms.uOpacity.value = 0.96 * scaleWeight;

    this.linesMesh.visible = this.showLines;
    this.lineMat.opacity = (0.48 + this.parallaxMix * 0.25) * scaleWeight;

    this.artMesh.visible = this.showArt && this.parallaxMix < 0.85;
    this.artMat.opacity = 0.16 * (1 - this.parallaxMix * 0.78) * scaleWeight;
    this.artRimMesh.visible = this.showArt;
    this.artRimMat.opacity = 0.28 * (1 - this.parallaxMix * 0.45) * scaleWeight;

    if (this.illustrationGroup) {
      this.illustrationGroup.visible = this.showArt && this.parallaxMix < 0.92;
      if (this.illustrationGroup.visible) {
        const parallaxFade = 1 - this.parallaxMix * 0.85;
        for (const item of this.illustrationItems) {
          const base = item.conId === this.focusedConId ? 0.82 : 0.54;
          item.mat.opacity = base * parallaxFade * scaleWeight;
        }
      }
    }

    this.parallaxGuideGroup.visible = this.parallaxMix > 0.02;
    if (this.parallaxGuideGroup.visible) {
      this.refSphereMat.opacity = 0.14 * this.parallaxMix;
      this.sightlineMat.opacity = 0.52 * this.parallaxMix;
    }
  }
}
