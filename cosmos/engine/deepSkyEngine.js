import * as THREE from 'three';
import { DEEP_SKY_DATA } from '../data/deepSky.js';
import { ConstellationEngine } from './constellationEngine.js';

/**
 * DeepSkyEngine：依 DEEP_SKY_DATA 程序化渲染 20 個知名深空星雲／星團／河外星系發光粒子團，
 * 並生成包含銀河盤面光帶與全天繁星的程序化背景星海（零外部圖片依賴）。
 */
export class DeepSkyEngine {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'DeepSkyEngineGroup';
    scene.add(this.group);

    this.dsoRadius = 222;
    this.bgRadius = 245;
    this.showDeepSky = true;
    this.layerOpacity = 1.0;

    this.dsoGroup = new THREE.Group();
    this.dsoGroup.name = 'DeepSkyObjects';

    this.starSeaGroup = new THREE.Group();
    this.starSeaGroup.name = 'ProceduralStarSea';

    this.group.add(this.starSeaGroup, this.dsoGroup);

    this.softDotTex = DeepSkyEngine.createSoftParticleTexture(64);
    this.dsoSprites = [];
    this.dsoRecords = [];

    this.#buildProceduralStarSea();
    this.#buildDeepSkyObjects();
  }

  static createSoftParticleTexture(size = 64) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0.0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.28, 'rgba(235,245,255,0.75)');
    grad.addColorStop(0.68, 'rgba(130,180,255,0.16)');
    grad.addColorStop(1.0, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 依深空天體類型程序化繪製專屬星雲／星團／漩渦星系 Canvas 2D 貼圖
   */
  static createNebulaTexture(type, primaryHex, accentHex, seed = 1) {
    const size = 192;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;

    let s = seed * 9973;
    const rand = () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };

    ctx.globalCompositeOperation = 'lighter';

    if (type === 'planetary_nebula') {
      // 行星狀星雲（環狀發光氣殼 + 雙色邊緣 + 中央白矮星）
      const outer = ctx.createRadialGradient(c, c, size * 0.12, c, c, size * 0.44);
      outer.addColorStop(0.0, 'rgba(0,0,0,0.05)');
      outer.addColorStop(0.45, primaryHex + 'cc');
      outer.addColorStop(0.72, accentHex + 'aa');
      outer.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.arc(c, c, size * 0.46, 0, Math.PI * 2);
      ctx.fill();

      // 中心白矮星亮點
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath();
      ctx.arc(c, c, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (type === 'galaxy') {
      // 河外漩渦星系（傾斜橢圓盤面 + 旋臂 + 暖白銀核）
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(rand() * Math.PI);
      ctx.scale(1.0, 0.48 + rand() * 0.25);

      const disc = ctx.createRadialGradient(0, 0, 0, 0, 0, size * 0.45);
      disc.addColorStop(0.0, 'rgba(255,250,235,1)');
      disc.addColorStop(0.22, primaryHex + 'dd');
      disc.addColorStop(0.6, accentHex + '66');
      disc.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = disc;
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.45, 0, Math.PI * 2);
      ctx.fill();

      // 兩道微光旋臂點綴
      for (let arm = 0; arm < 2; arm++) {
        for (let k = 0; k < 28; k++) {
          const t = k / 28;
          const r = 8 + t * (size * 0.38);
          const ang = arm * Math.PI + t * 3.8;
          const px = Math.cos(ang) * r;
          const py = Math.sin(ang) * r;
          const g = ctx.createRadialGradient(px, py, 0, px, py, 8);
          g.addColorStop(0, accentHex + '88');
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(px - 8, py - 8, 16, 16);
        }
      }
      ctx.restore();
    } else if (type === 'globular_cluster' || type === 'open_cluster') {
      // 球狀／疏散星團（柔和反射星雲背景 + 繁密微星點）
      const bg = ctx.createRadialGradient(c, c, 0, c, c, size * 0.42);
      bg.addColorStop(0.0, primaryHex + (type === 'globular_cluster' ? 'dd' : '66'));
      bg.addColorStop(0.5, accentHex + '33');
      bg.addColorStop(1.0, 'rgba(0,0,0,0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);

      const starCount = type === 'globular_cluster' ? 130 : 38;
      for (let i = 0; i < starCount; i++) {
        const rad = Math.pow(rand(), type === 'globular_cluster' ? 1.8 : 0.9) * (size * 0.38);
        const ang = rand() * Math.PI * 2;
        const sx = c + Math.cos(ang) * rad;
        const sy = c + Math.sin(ang) * rad;
        const sr = type === 'open_cluster' ? 1.5 + rand() * 3.2 : 0.9 + rand() * 1.8;
        const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 2.5);
        sg.addColorStop(0, 'rgba(255,255,255,0.95)');
        sg.addColorStop(0.4, primaryHex + 'aa');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(sx, sy, sr * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // 發射星雲 / 超新星殘骸（多團塊有機疊加雲氣 + 新生亮星）
      for (let puff = 0; puff < 14; puff++) {
        const offR = rand() * size * 0.22;
        const offA = rand() * Math.PI * 2;
        const px = c + Math.cos(offA) * offR;
        const py = c + Math.sin(offA) * offR;
        const pr = size * (0.16 + rand() * 0.24);
        const col = puff % 3 === 0 ? accentHex : primaryHex;
        const g = ctx.createRadialGradient(px, py, 0, px, py, pr);
        g.addColorStop(0.0, col + '88');
        g.addColorStop(0.55, col + '33');
        g.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
      // 中心四合星（如獵戶座四合星）微光
      for (let sIdx = 0; sIdx < 5; sIdx++) {
        const sx = c + (rand() - 0.5) * 22;
        const sy = c + (rand() - 0.5) * 22;
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.beginPath();
        ctx.arc(sx, sy, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 建立程序化背景星海（含約 8,500 顆背景星與真實傾角之夜空銀河光帶）
   */
  #buildProceduralStarSea() {
    let seed = 88482026;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const count = 8800;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const c = new THREE.Color();

    // 銀道面相對天球赤道傾角約 62.87°，升交點赤經約 282.85° (18.86h)
    const galTilt = THREE.MathUtils.degToRad(62.87);
    const galAscNode = THREE.MathUtils.degToRad(282.85);
    const galQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(galTilt, -galAscNode, 0, 'YXZ')
    );
    const tmp = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const isMilkyWayBand = i < 5200;
      const r = this.bgRadius + (rand() - 0.5) * 18;

      if (isMilkyWayBand) {
        // 集中在銀道面附近（人馬座方向 l ≈ 0 更密集明亮）
        const galLon = rand() * Math.PI * 2;
        const spread = 0.08 + Math.pow(rand(), 1.9) * 0.28;
        const galLat = (rand() < 0.5 ? -1 : 1) * spread;
        tmp.set(
          r * Math.cos(galLat) * Math.cos(galLon),
          r * Math.sin(galLat),
          r * Math.cos(galLat) * Math.sin(galLon)
        );
        tmp.applyQuaternion(galQuat);

        const coreBoost = Math.max(0, Math.cos(galLon)) * 0.18;
        c.setHSL(0.56 + rand() * 0.14 - coreBoost * 0.3, 0.38, 0.42 + rand() * 0.35 + coreBoost);
      } else {
        // 全天均勻微星
        const theta = rand() * Math.PI * 2;
        const phi = Math.acos(2 * rand() - 1);
        tmp.set(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi),
          r * Math.sin(phi) * Math.sin(theta)
        );
        const warmRoll = rand();
        if (warmRoll < 0.2) {
          c.setHSL(0.08 + rand() * 0.06, 0.55, 0.52 + rand() * 0.28);
        } else {
          c.setHSL(0.58 + rand() * 0.08, 0.35, 0.48 + rand() * 0.35);
        }
      }

      positions[i * 3] = tmp.x;
      positions[i * 3 + 1] = tmp.y;
      positions[i * 3 + 2] = tmp.z;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    const starSeaGeom = new THREE.BufferGeometry();
    starSeaGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starSeaGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.starSeaMat = new THREE.PointsMaterial({
      size: 1.55,
      map: this.softDotTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starSeaPoints = new THREE.Points(starSeaGeom, this.starSeaMat);
    this.starSeaGroup.add(this.starSeaPoints);

    // 柔和銀河雲霧光帶粒子（營造 Star Walk 夜空銀白光帶氛圍）
    const mistCount = 260;
    const mistPos = new Float32Array(mistCount * 3);
    const mistCol = new Float32Array(mistCount * 3);
    for (let i = 0; i < mistCount; i++) {
      const galLon = rand() * Math.PI * 2;
      const galLat = (rand() + rand() - 1) * 0.16;
      const r = this.bgRadius + 6;
      tmp.set(
        r * Math.cos(galLat) * Math.cos(galLon),
        r * Math.sin(galLat),
        r * Math.cos(galLat) * Math.sin(galLon)
      );
      tmp.applyQuaternion(galQuat);
      mistPos[i * 3] = tmp.x;
      mistPos[i * 3 + 1] = tmp.y;
      mistPos[i * 3 + 2] = tmp.z;

      const isCore = Math.cos(galLon) > 0.35;
      c.set(isCore ? '#4a3f6b' : '#1e355e');
      mistCol[i * 3] = c.r;
      mistCol[i * 3 + 1] = c.g;
      mistCol[i * 3 + 2] = c.b;
    }
    const mistGeom = new THREE.BufferGeometry();
    mistGeom.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
    mistGeom.setAttribute('color', new THREE.BufferAttribute(mistCol, 3));
    this.mistMat = new THREE.PointsMaterial({
      size: 38,
      map: this.softDotTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starSeaGroup.add(new THREE.Points(mistGeom, this.mistMat));
  }

  /**
   * 依 DEEP_SKY_DATA 建立 20 個知名深空星雲／星團發光粒子團與程序化星雲 Sprite
   */
  #buildDeepSkyObjects() {
    const cloudPositions = [];
    const cloudColors = [];
    const c1 = new THREE.Color();
    const c2 = new THREE.Color();

    DEEP_SKY_DATA.forEach((dso, idx) => {
      const pos = ConstellationEngine.raDecToVec3(dso.ra, dso.dec, this.dsoRadius);
      const tex = DeepSkyEngine.createNebulaTexture(
        dso.type,
        dso.color || '#ff6ba8',
        dso.accentColor || '#7eb6ff',
        idx + 1
      );

      // 視覺尺度依視直徑對數微調，確保小型行星狀星雲在天球上亦清晰可辨
      const spriteScale = THREE.MathUtils.clamp(6.5 + Math.log10(Math.max(1, dso.sizeArcmin)) * 5.2, 7.5, 18.5);
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(pos);
      sprite.scale.set(spriteScale, spriteScale, 1);
      sprite.userData = { dsoId: dso.id };
      this.dsoGroup.add(sprite);
      this.dsoSprites.push({ sprite, mat, baseOpacity: 0.88, dso });
      this.dsoRecords.push({ dso, basePos: pos.clone(), sprite });

      // 為每個深空天體周圍灑上 45 顆立體發光星雲微粒，強化粒子團質感
      c1.set(dso.color || '#ff6ba8');
      c2.set(dso.accentColor || '#7eb6ff');
      const clusterRadius = spriteScale * 0.36;
      for (let p = 0; p < 45; p++) {
        const a1 = (p * 2.39996) % (Math.PI * 2);
        const a2 = Math.acos(1 - (2 * ((p + 0.5) / 45)));
        const rr = clusterRadius * Math.pow((p + 1) / 45, 0.7);
        cloudPositions.push(
          pos.x + rr * Math.sin(a2) * Math.cos(a1),
          pos.y + rr * Math.cos(a2),
          pos.z + rr * Math.sin(a2) * Math.sin(a1)
        );
        const mixCol = p % 2 === 0 ? c1 : c2;
        cloudColors.push(mixCol.r, mixCol.g, mixCol.b);
      }
    });

    const cloudGeom = new THREE.BufferGeometry();
    cloudGeom.setAttribute('position', new THREE.Float32BufferAttribute(cloudPositions, 3));
    cloudGeom.setAttribute('color', new THREE.Float32BufferAttribute(cloudColors, 3));

    this.dsoCloudMat = new THREE.PointsMaterial({
      size: 2.6,
      map: this.softDotTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dsoCloudPoints = new THREE.Points(cloudGeom, this.dsoCloudMat);
    this.dsoGroup.add(this.dsoCloudPoints);
  }

  /**
   * 射線點擊拾取深空天體
   */
  pick(raycaster) {
    if (!this.dsoGroup.visible || this.layerOpacity < 0.15) return null;
    const ray = raycaster.ray;
    const tmp = new THREE.Vector3();
    let best = null;
    let bestAng = 0.05;

    for (const rec of this.dsoRecords) {
      rec.sprite.getWorldPosition(tmp);
      const distToRay = ray.distanceToPoint(tmp);
      const camDist = Math.max(10, ray.origin.distanceTo(tmp));
      const ang = distToRay / camDist;
      if (ang < bestAng) {
        bestAng = ang;
        best = rec;
      }
    }

    if (best) {
      const wp = new THREE.Vector3();
      best.sprite.getWorldPosition(wp);
      return {
        type: 'deepSky',
        dso: best.dso,
        worldPos: wp,
      };
    }
    return null;
  }

  /**
   * 回傳代表性深空天體標籤（篩選最知名天體避免畫面擁擠）
   */
  getActiveLabels() {
    if (!this.dsoGroup.visible || this.layerOpacity < 0.25) return [];
    const featuredIds = new Set(['M42', 'M45', 'M31', 'M1', 'M8', 'M13', 'M57', 'M51']);
    const labels = [];
    for (const rec of this.dsoRecords) {
      if (!featuredIds.has(rec.dso.id)) continue;
      const wp = new THREE.Vector3();
      rec.sprite.getWorldPosition(wp);
      labels.push({
        id: `dso_${rec.dso.id}`,
        text: `${rec.dso.id} ${rec.dso.name.split('（')[0]}`,
        worldPos: wp,
        opacity: this.layerOpacity * 0.78,
        accent: 'cyan',
      });
    }
    return labels;
  }

  /**
   * 每幀更新深空粒子團與背景星海透明度（在 L1/L2 自動壓低地球天球深空標記，背景微星保持深邃感）
   */
  update(_dt, scaleController = null, isGroundMode = false) {
    let dsoWeight = 1.0;
    let bgWeight = 1.0;

    if (scaleController && !isGroundMode) {
      dsoWeight = scaleController.getLayerWeight(2.1, 6.5, 0.55, 0.5);
      // 在 L1 宇宙網時稍微降低銀河帶亮度，讓宇宙大尺度絲狀網更突出
      const l1Suppress = scaleController.getLayerWeight(0.0, 1.3, 0.2, 0.5);
      bgWeight = 1.0 - l1Suppress * 0.55;
    }

    this.layerOpacity = dsoWeight;
    this.dsoGroup.visible = this.showDeepSky && dsoWeight > 0.01;

    if (this.dsoGroup.visible) {
      this.dsoCloudMat.opacity = 0.55 * dsoWeight;
      for (const item of this.dsoSprites) {
        item.mat.opacity = item.baseOpacity * dsoWeight;
      }
    }

    this.starSeaMat.opacity = 0.78 * bgWeight;
    this.mistMat.opacity = 0.16 * dsoWeight;
  }
}
