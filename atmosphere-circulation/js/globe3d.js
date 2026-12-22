/**
 * Three.js 3D Interactive Earth Engine:
 * - Custom GLSL surface shader (Real Land/Topo + Thermal/SST/Anomaly/Precip + Solar Rim)
 * - 3D Animated Real Cloud Shell (modulated by NCEP monthly total cloud cover)
 * - Multi-Level 3D Wind Streamlines (1000 / 850 / 500 / 250 hPa + Dual-Layer 3D Mode)
 * - Vector Coastlines, Tropics/Grid, Subsolar Ring, Probe Pin, OrbitControls & Fly-To
 */
import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { COLORMAPS } from './colormaps.js';
import { WIND_LEVELS, CAMERA_PRESETS } from './state.js';
import { GlobeOverlays } from './globe3d-overlays.js';

const NLAT = 73;
const NLON = 144;

export function latLonToVec3(lat, lon, r = 1.0) {
  const theta = ((90 - lat) * Math.PI) / 180;
  const phi = ((lon + 180) * Math.PI) / 180;
  const sinT = Math.sin(theta);
  return new THREE.Vector3(
    -r * Math.cos(phi) * sinT,
    r * Math.cos(theta),
    r * Math.sin(phi) * sinT
  );
}

export function vec3ToLatLon(v) {
  const r = v.length() || 1;
  const lat = 90 - (Math.acos(Math.max(-1, Math.min(1, v.y / r))) * 180) / Math.PI;
  let phi = Math.atan2(v.z, -v.x);
  if (phi < 0) phi += Math.PI * 2;
  let lon = (phi * 180) / Math.PI - 180;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat, lon };
}

class WindStreamLayer {
  constructor(count, radius, trailLen = 8, tintHex = null) {
    this.count = count;
    this.radius = radius;
    this.trailLen = trailLen; // segments per particle
    this.tintHex = tintHex;

    // Each particle has (lat, lon, age, maxAge) + history ring of positions
    this.pLat = new Float32Array(count);
    this.pLon = new Float32Array(count);
    this.pAge = new Float32Array(count);
    this.pMaxAge = new Float32Array(count);
    this.pSpeed = new Float32Array(count);

    // LineSegments: count * trailLen segments -> count * trailLen * 2 vertices
    const totalVerts = count * trailLen * 2;
    this.positions = new Float32Array(totalVerts * 3);
    this.colors = new Float32Array(totalVerts * 3);

    // Store ring buffer of (trailLen + 1) xyz points per particle
    this.history = new Float32Array(count * (trailLen + 1) * 3);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));

    this.material = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.mesh = new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < count; i++) {
      this._respawn(i, true);
    }
  }

  _respawn(i, randomAge = false) {
    // Area-uniform sampling on sphere (arcsin distribution)
    const u = Math.random() * 2 - 1;
    const lat = (Math.asin(u) * 180) / Math.PI * 0.96;
    const lon = Math.random() * 360 - 180;
    this.pLat[i] = lat;
    this.pLon[i] = lon;
    this.pMaxAge[i] = 45 + Math.random() * 55;
    this.pAge[i] = randomAge ? Math.random() * this.pMaxAge[i] : 0;

    const v = latLonToVec3(lat, lon, this.radius);
    const base = i * (this.trailLen + 1) * 3;
    for (let k = 0; k <= this.trailLen; k++) {
      this.history[base + k * 3] = v.x;
      this.history[base + k * 3 + 1] = v.y;
      this.history[base + k * 3 + 2] = v.z;
    }
  }

  step(snap, level, dt, speedScale = 1.0) {
    const uKey = `u${level}`;
    const vKey = `v${level}`;
    const uArr = snap.fields[uKey];
    const vArr = snap.fields[vKey];
    if (!uArr || !vArr) return;

    const maxSpd = level >= 500 ? (level === 250 ? 60 : 35) : 20;
    // Scale angular displacement so low & upper levels both look smooth and legible
    const advectScale = (level === 250 ? 0.042 : level === 500 ? 0.062 : 0.095) * speedScale * Math.min(dt, 0.05) * 60;
    const tintCol = this.tintHex ? new THREE.Color(this.tintHex) : null;

    const stride = (this.trailLen + 1) * 3;
    let vPtr = 0;

    for (let i = 0; i < this.count; i++) {
      this.pAge[i] += Math.min(dt, 0.05) * 60; // lifetime in 60 Hz frames, independent of refresh rate
      if (this.pAge[i] > this.pMaxAge[i]) {
        this._respawn(i, false);
      }

      const lat = this.pLat[i];
      const lon = this.pLon[i];
      const u = snap.sample(uKey, lat, lon);
      const v = snap.sample(vKey, lat, lon);
      const spd = Math.hypot(u, v);
      this.pSpeed[i] = spd;

      if (!Number.isFinite(spd) || spd < 0.35) {
        this._respawn(i, false);
      } else {
        const cosLat = Math.max(0.18, Math.cos((lat * Math.PI) / 180));
        let nLat = lat + v * advectScale;
        let nLon = lon + (u * advectScale) / cosLat;

        if (nLat > 86 || nLat < -86) {
          this._respawn(i, false);
        } else {
          if (nLon > 180) nLon -= 360;
          if (nLon < -180) nLon += 360;
          this.pLat[i] = nLat;
          this.pLon[i] = nLon;

          // Shift history back
          const base = i * stride;
          for (let k = this.trailLen; k > 0; k--) {
            this.history[base + k * 3] = this.history[base + (k - 1) * 3];
            this.history[base + k * 3 + 1] = this.history[base + (k - 1) * 3 + 1];
            this.history[base + k * 3 + 2] = this.history[base + (k - 1) * 3 + 2];
          }
          const pos = latLonToVec3(nLat, nLon, this.radius);
          this.history[base] = pos.x;
          this.history[base + 1] = pos.y;
          this.history[base + 2] = pos.z;
        }
      }

      // Compute head color
      let cr, cg, cb;
      if (tintCol) {
        const boost = 0.55 + 0.45 * Math.min(1, spd / maxSpd);
        cr = tintCol.r * boost;
        cg = tintCol.g * boost;
        cb = tintCol.b * boost;
      } else {
        const rgb = COLORMAPS.wind.sample(spd, maxSpd);
        cr = rgb[0] / 255;
        cg = rgb[1] / 255;
        cb = rgb[2] / 255;
      }

      // Speed-weighted visibility so real calm zones (< 3 m/s at surface) fade naturally
      const calmRef = level === 250 ? 12.0 : level === 500 ? 7.5 : 4.2;
      const spdT = Math.max(0, Math.min(1, (spd - 0.5) / calmRef));
      let speedAlpha = 0.14 + 0.86 * (spdT * spdT * (3 - 2 * spdT));
      // Where the ground is higher than this pressure level (Tibet, Andes, Greenland, Antarctica) the
      // reanalysis wind is extrapolated below ground, not real: fade those particles out.
      if (level >= 850) {
        const elev = snap.sample('elev', this.pLat[i], this.pLon[i]);
        const z0 = level === 1000 ? 1000 : 1500; // m: start fading
        const z1 = level === 1000 ? 1600 : 2200; // m: fully faded
        if (elev > z0) speedAlpha *= Math.max(0.06, 1 - (elev - z0) / (z1 - z0));
      }

      // Fade in & fade out over particle lifetime
      const ageFrac = this.pAge[i] / this.pMaxAge[i];
      const lifeAlpha = (ageFrac < 0.12 ? ageFrac / 0.12 : ageFrac > 0.8 ? (1 - ageFrac) / 0.2 : 1.0) * speedAlpha;

      const base = i * stride;
      for (let k = 0; k < this.trailLen; k++) {
        const a0 = (1 - k / this.trailLen) * lifeAlpha;
        const a1 = (1 - (k + 1) / this.trailLen) * lifeAlpha;
        const p0 = base + k * 3;
        const p1 = base + (k + 1) * 3;

        this.positions[vPtr] = this.history[p0];
        this.positions[vPtr + 1] = this.history[p0 + 1];
        this.positions[vPtr + 2] = this.history[p0 + 2];
        this.colors[vPtr] = cr * a0;
        this.colors[vPtr + 1] = cg * a0;
        this.colors[vPtr + 2] = cb * a0;
        vPtr += 3;

        this.positions[vPtr] = this.history[p1];
        this.positions[vPtr + 1] = this.history[p1 + 1];
        this.positions[vPtr + 2] = this.history[p1 + 2];
        this.colors[vPtr] = cr * a1;
        this.colors[vPtr + 1] = cg * a1;
        this.colors[vPtr + 2] = cb * a1;
        vPtr += 3;
      }
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }
}

/**
 * Compute warm (red-orange) vs cold (sapphire-cyan) RGB color for an ocean current particle
 * based on poleward/equatorward heat transport + real NOAA SST zonal anomaly.
 */
export function classifyOceanCurrentColor(lat, u, v, sst, zonalSST) {
  const spd = Math.hypot(u, v) || 1e-4;
  // Poleward flow (+1) = warm current; equatorward flow (-1) = cold current
  const poleward = (lat >= 0 ? v : -v) / spd;
  const sstAnom = Number.isFinite(sst) ? (sst - zonalSST) / 2.8 : 0;

  let warmScore = poleward * 0.72 + sstAnom * 0.55;
  // Equatorial warm currents (except cold Eastern Pacific Peru/cold-tongue where SST < 24.5°C)
  if (Math.abs(lat) < 15 && Number.isFinite(sst) && sst > 25.2) {
    warmScore = Math.max(warmScore, 0.55);
  }
  // Antarctic Circumpolar Current (cold subpolar drift)
  if (lat < -43 && Number.isFinite(sst) && sst < 10.5) {
    warmScore = Math.min(warmScore, -0.65);
  }

  // Smooth blend between vivid cold blue (#22b8ff) -> neutral teal (#38d9c0) -> vivid warm coral-orange (#ff5d38)
  const t = Math.max(0, Math.min(1, (warmScore + 0.75) / 1.5));
  if (t >= 0.5) {
    const f = (t - 0.5) * 2;
    return [
      0.24 + f * 0.76,
      0.80 - f * 0.44,
      0.72 - f * 0.54,
    ];
  } else {
    const f = t * 2;
    return [
      0.08 + f * 0.16,
      0.62 + f * 0.18,
      1.00 - f * 0.28,
    ];
  }
}

class OceanCurrentLayer {
  constructor(count, radius = 1.0055, trailLen = 10) {
    this.count = count;
    this.radius = radius;
    this.trailLen = trailLen;

    this.pLat = new Float32Array(count);
    this.pLon = new Float32Array(count);
    this.pAge = new Float32Array(count);
    this.pMaxAge = new Float32Array(count);

    const totalVerts = count * trailLen * 2;
    this.positions = new Float32Array(totalVerts * 3);
    // RGBA vertex colours: the trail fades through real alpha. (Multiplying RGB toward black only
    // looks transparent with additive blending; with normal blending it drew black tails.)
    this.colors = new Float32Array(totalVerts * 4);
    this.history = new Float32Array(count * (trailLen + 1) * 3);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 4));

    this.material = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
    });

    this.mesh = new THREE.LineSegments(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;

    for (let i = 0; i < count; i++) {
      this._respawn(i, null, true);
    }
  }

  _respawn(i, snap = null, randomAge = false) {
    let lat = 0, lon = 0;
    // Try up to 16 attempts to spawn strictly on a verified ETOPO1 ocean pixel with valid current
    for (let tries = 0; tries < 16; tries++) {
      lat = -68 + Math.random() * 130; // -68S to +62N
      lon = Math.random() * 360 - 180;
      if (!snap) break;
      if (!snap.isOcean(lat, lon)) continue;
      const cur = snap.sampleCurrent(lat, lon);
      if (Number.isFinite(cur.u) && Number.isFinite(cur.v) && Math.hypot(cur.u, cur.v) > 0.025) break;
    }
    this.pLat[i] = lat;
    this.pLon[i] = lon;
    this.pMaxAge[i] = 65 + Math.random() * 65;
    this.pAge[i] = randomAge ? Math.random() * this.pMaxAge[i] : 0;

    const v = latLonToVec3(lat, lon, this.radius);
    const base = i * (this.trailLen + 1) * 3;
    for (let k = 0; k <= this.trailLen; k++) {
      this.history[base + k * 3] = v.x;
      this.history[base + k * 3 + 1] = v.y;
      this.history[base + k * 3 + 2] = v.z;
    }
  }

  step(snap, dt, speedScale = 1.0) {
    if (!snap || !snap.sampleCurrent) return;
    const advectScale = 1.65 * speedScale * Math.min(dt, 0.05) * 60;
    const stride = (this.trailLen + 1) * 3;
    let vPtr = 0; // position index (3 floats per vertex)
    let cPtr = 0; // colour index (4 floats per vertex)
    const hideTrail = () => {
      // Respawned particle: make its whole trail fully transparent this frame
      for (let k = 0; k < this.trailLen * 2; k++) {
        this.colors[cPtr + 3] = 0;
        cPtr += 4;
        vPtr += 3;
      }
    };

    for (let i = 0; i < this.count; i++) {
      this.pAge[i] += Math.min(dt, 0.05) * 60; // lifetime in 60 Hz frames, independent of refresh rate
      if (this.pAge[i] > this.pMaxAge[i]) {
        this._respawn(i, snap, false);
      }

      const lat = this.pLat[i];
      const lon = this.pLon[i];
      const { u, v } = snap.sampleCurrent(lat, lon);
      const spd = Number.isFinite(u) && Number.isFinite(v) ? Math.hypot(u, v) : NaN;

      if (!Number.isFinite(spd) || spd < 0.02 || !snap.isOcean(lat, lon)) {
        this._respawn(i, snap, false);
        hideTrail();
        continue;
      }

      const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
      const effScale = advectScale * (0.55 + 0.45 * Math.min(1.6, spd / 0.25)) / Math.max(0.12, spd) * Math.min(0.42, spd);
      let nLat = lat + (v / spd) * effScale;
      let nLon = lon + ((u / spd) * effScale) / cosLat;

      // Check BOTH midpoint and destination against high-res ETOPO1 ocean mask so NO trail ever crosses narrow islands/peninsulas!
      const midLat = (lat + nLat) * 0.5;
      const midLon = (lon + nLon) * 0.5;
      const hitLand = nLat > 64 || nLat < -72 || !snap.isOcean(midLat, midLon) || !snap.isOcean(nLat, nLon);
      const nxt = hitLand ? { u: NaN } : snap.sampleCurrent(nLat, nLon);

      if (hitLand || !Number.isFinite(nxt.u)) {
        this._respawn(i, snap, false);
        hideTrail();
        continue;
      } else {
        if (nLon > 180) nLon -= 360;
        if (nLon < -180) nLon += 360;
        this.pLat[i] = nLat;
        this.pLon[i] = nLon;

        const base = i * stride;
        for (let k = this.trailLen; k > 0; k--) {
          this.history[base + k * 3] = this.history[base + (k - 1) * 3];
          this.history[base + k * 3 + 1] = this.history[base + (k - 1) * 3 + 1];
          this.history[base + k * 3 + 2] = this.history[base + (k - 1) * 3 + 2];
        }
        const pos = latLonToVec3(nLat, nLon, this.radius);
        this.history[base] = pos.x;
        this.history[base + 1] = pos.y;
        this.history[base + 2] = pos.z;
      }

      const sst = snap.sample('sst', lat, lon);
      const zSST = snap.getZonalSST(lat);
      const [cr, cg, cb] = classifyOceanCurrentColor(lat, u, v, sst, zSST);
      const spdBoost = 0.45 + 0.55 * Math.min(1, spd / 0.28);
      const ageFrac = this.pAge[i] / this.pMaxAge[i];
      const lifeAlpha = (ageFrac < 0.14 ? ageFrac / 0.14 : ageFrac > 0.82 ? (1 - ageFrac) / 0.18 : 1.0) * spdBoost;

      const base = i * stride;
      for (let k = 0; k < this.trailLen; k++) {
        const a0 = (1 - k / this.trailLen) * lifeAlpha;
        const a1 = (1 - (k + 1) / this.trailLen) * lifeAlpha;
        const p0 = base + k * 3;
        const p1 = base + (k + 1) * 3;

        this.positions[vPtr] = this.history[p0];
        this.positions[vPtr + 1] = this.history[p0 + 1];
        this.positions[vPtr + 2] = this.history[p0 + 2];
        this.colors[cPtr] = cr;
        this.colors[cPtr + 1] = cg;
        this.colors[cPtr + 2] = cb;
        this.colors[cPtr + 3] = Math.min(1, a0);
        vPtr += 3;
        cPtr += 4;

        this.positions[vPtr] = this.history[p1];
        this.positions[vPtr + 1] = this.history[p1 + 1];
        this.positions[vPtr + 2] = this.history[p1 + 2];
        this.colors[cPtr] = cr;
        this.colors[cPtr + 1] = cg;
        this.colors[cPtr + 2] = cb;
        this.colors[cPtr + 3] = Math.min(1, a1);
        vPtr += 3;
        cPtr += 4;
      }
    }

    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
  }
}

export class Globe3D {
  constructor(canvas, labelsCanvas, dataEngine, onPickPoint) {
    this.canvas = canvas;
    this.labelsCanvas = labelsCanvas;
    this.dataEngine = dataEngine;
    this.onPickPoint = onPickPoint;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.isTouchDevice = window.innerWidth <= 768 || (navigator.maxTouchPoints || 0) > 0;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isTouchDevice ? 1.5 : 2));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    this.camera.position.copy(latLonToVec3(20, 120, this._fitDistForViewport(3.15)));

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.panSpeed = 0.85;
    this.controls.minDistance = 1.48;
    this.controls.maxDistance = 6.2;
    this.controls.rotateSpeed = this.isTouchDevice ? 0.55 : 0.65;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // Camera fly-to animation targets
    this._flyTarget = null;
    this._flyLookAt = null;

    // Root globe group
    this.globeGroup = new THREE.Group();
    this.scene.add(this.globeGroup);

    this._initStarfield();
    this._initEarthMesh();
    this._initAtmosphereGlow();
    this._initCloudMesh();
    this._initCoastlinesAndGrid();
    this._initSubsolarRing();
    this._initWindLayers();
    this._initProbePin();

    // Rich overlays (3-cell arches, vertical flow, monsoons, synoptic weather charts)
    this.overlays = new GlobeOverlays(this.globeGroup, this.labelsCanvas);

    // Raycaster for click-to-probe
    this._raycaster = new THREE.Raycaster();
    this._pointerDownPos = null;
    this._bindPointerEvents();

    this.resize();
  }

  _initStarfield() {
    const count = 900;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 18 + Math.random() * 25;
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      pos[i * 3] = r * s * Math.cos(t);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * s * Math.sin(t);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: 0xcbd5e1, size: 0.08, transparent: true, opacity: 0.55 });
    this.scene.add(new THREE.Points(geo, mat));
  }

  _initEarthMesh() {
    const makeGlobeTex = (img, isSRGB = false) => {
      const tex = new THREE.Texture(img);
      tex.needsUpdate = true;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      if (isSRGB && 'colorSpace' in tex) tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };

    const satTex = makeGlobeTex(this.dataEngine.satImg, false);
    const reliefTex = makeGlobeTex(this.dataEngine.reliefMaskImg, false);
    const normalTex = makeGlobeTex(this.dataEngine.normalImg, false);

    // Dynamic RGBA DataTexture (144 x 73) for surface thermal / SST / anomaly / precip
    this.surfaceDataBuf = new Uint8Array(NLON * NLAT * 4);
    this.surfaceDataTex = new THREE.DataTexture(this.surfaceDataBuf, NLON, NLAT, THREE.RGBAFormat);
    this.surfaceDataTex.magFilter = THREE.LinearFilter;
    this.surfaceDataTex.minFilter = THREE.LinearFilter;
    this.surfaceDataTex.wrapS = THREE.RepeatWrapping;
    this.surfaceDataTex.wrapT = THREE.ClampToEdgeWrapping;
    this.surfaceDataTex.flipY = true;
    this.surfaceDataTex.needsUpdate = true;

    // Precip highlight texture
    this.precipBuf = new Uint8Array(NLON * NLAT * 4);
    this.precipTex = new THREE.DataTexture(this.precipBuf, NLON, NLAT, THREE.RGBAFormat);
    this.precipTex.magFilter = THREE.LinearFilter;
    this.precipTex.minFilter = THREE.LinearFilter;
    this.precipTex.wrapS = THREE.RepeatWrapping;
    this.precipTex.wrapT = THREE.ClampToEdgeWrapping;
    this.precipTex.flipY = true;

    this.earthUniforms = {
      uSatTex: { value: satTex },
      uReliefTex: { value: reliefTex },
      uNormalTex: { value: normalTex },
      uDataTex: { value: this.surfaceDataTex },
      uPrecipTex: { value: this.precipTex },
      uDataOpacity: { value: 0.0 },
      uDataOceanOnly: { value: 0.0 }, // 1 = mask data layer to ocean (SST: OISST land values are fill)
      uPrecipOpacity: { value: 0.0 },
      uTerrainScale: { value: 0.025 },
      uOceanMode: { value: 0.0 }, // 0 = water, 1 = bathymetry (drained), 2 = dark matte
      uAquaplanet: { value: 0.0 },
      uGlobeOpacity: { value: 1.0 },
      uSolarDir: { value: new THREE.Vector3(0.5, 0.35, 0.8).normalize() },
    };

    const earthMat = new THREE.ShaderMaterial({
      uniforms: this.earthUniforms,
      transparent: false,
      depthWrite: true,
      vertexShader: `
        uniform sampler2D uReliefTex;
        uniform float uTerrainScale;
        uniform float uOceanMode;
        uniform float uAquaplanet;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vPosW;
        void main() {
          vUv = uv;
          vec3 rm = texture2D(uReliefTex, uv).rgb; // R=oceanMask, G=landElev, B=seafloorBathy
          float isOcean = rm.r;
          float landElev = rm.g;
          float bathy = rm.b;

          float landDisp = landElev * uTerrainScale * (1.0 - isOcean);
          // In bathymetry (drained ocean) mode, indent trenches inward & lift mid-ocean ridges!
          float seaDisp = (uOceanMode > 0.5 && uOceanMode < 1.5)
            ? (bathy - 0.85) * uTerrainScale * 0.65 * isOcean
            : 0.0;

          float disp = (landDisp + seaDisp) * (1.0 - uAquaplanet);
          vec3 displaced = position + normal * disp;
          vec4 wp = modelMatrix * vec4(displaced, 1.0);
          vPosW = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uSatTex;
        uniform sampler2D uReliefTex;
        uniform sampler2D uNormalTex;
        uniform sampler2D uDataTex;
        uniform sampler2D uPrecipTex;
        uniform float uDataOpacity;
        uniform float uDataOceanOnly;
        uniform float uPrecipOpacity;
        uniform float uTerrainScale;
        uniform float uOceanMode;
        uniform float uAquaplanet;
        uniform float uGlobeOpacity;
        uniform vec3 uSolarDir;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vPosW;

        vec3 bathyPalette(float h) {
          // True ETOPO1 nonlinear depth scale: 0 = trench (-8200m+), 0.35 = abyssal plain (-5000m),
          // 0.62 = mid-ocean ridge (-2600m), 0.86 = continental slope (-800m), 0.98 = shelf (-100m)
          vec3 cTrench = vec3(0.05, 0.08, 0.17);
          vec3 cAbyss  = vec3(0.11, 0.22, 0.34);
          vec3 cPlain  = vec3(0.18, 0.34, 0.44);
          vec3 cRidge  = vec3(0.46, 0.50, 0.42);
          vec3 cSlope  = vec3(0.68, 0.63, 0.49);
          vec3 cShelf  = vec3(0.82, 0.75, 0.58);
          vec3 c = mix(cTrench, cAbyss, smoothstep(0.02, 0.26, h));
          c = mix(c, cPlain, smoothstep(0.26, 0.48, h));
          c = mix(c, cRidge, smoothstep(0.48, 0.70, h));
          c = mix(c, cSlope, smoothstep(0.70, 0.88, h));
          c = mix(c, cShelf, smoothstep(0.88, 0.99, h));
          return c;
        }

        void main() {
          vec3 sat = texture2D(uSatTex, vUv).rgb;
          vec3 rm  = texture2D(uReliefTex, vUv).rgb;
          float isOcean = mix(rm.r, 1.0, uAquaplanet);
          float isLand  = 1.0 - isOcean;
          float landElev = rm.g * (1.0 - uAquaplanet);
          float bathy = rm.b;

          // Build spherical tangent frame for true 3D mountain & seafloor normal-map relief
          vec3 N = normalize(vNormalW);
          vec3 upRef = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 T = normalize(cross(upRef, N));
          vec3 B = cross(N, T);

          vec3 nMap = texture2D(uNormalTex, vUv).rgb * 2.0 - 1.0;
          float reliefBoost = (0.80 + uTerrainScale * 52.0) * (1.0 - uAquaplanet);
          // Apply crisp relief on land, and vivid trench/ridge shading on seafloor in bathymetry mode
          float seaRelief = (uOceanMode > 0.5 && uOceanMode < 1.5) ? 1.35 : (uOceanMode < 0.5 ? 0.22 : 0.0);
          float nWeight = mix(reliefBoost, reliefBoost * seaRelief, isOcean);
          vec3 perturbedN = normalize(N + (T * nMap.x + B * nMap.y) * nWeight * 0.95);

          // Select ocean visual style
          vec3 waterCol = mix(vec3(0.03, 0.11, 0.24), sat * 1.18 + vec3(0.01, 0.04, 0.09), 0.75);
          vec3 bathyCol = bathyPalette(bathy);
          vec3 darkSea  = vec3(0.045, 0.075, 0.135);

          vec3 oceanCol = uOceanMode < 0.5
            ? waterCol
            : (uOceanMode < 1.5 ? bathyCol : darkSea);

          // Vibrant NASA satellite continents with subtle snow/elevation clarity
          vec3 landCol = sat * 1.12 + vec3(0.02, 0.02, 0.015) * landElev;
          vec3 baseCol = mix(landCol, oceanCol, isOcean);

          // Blend climate data overlay (T2m / SST / Anomaly / Precip)
          // The 144x73 data grid has its first/last points ON lon -180 and the poles, while texel centres
          // sit half a texel inside: remap the sphere UV so each grid point lands at its true lat/lon
          // (otherwise the overlay is shifted ~1.25° east and squeezed ~1.2° toward the equator).
          vec2 gridUv = vec2(vUv.x + 0.5 / 144.0, 0.5 / 73.0 + vUv.y * (72.0 / 73.0));
          vec4 dataSample = texture2D(uDataTex, gridUv);
          float dataBlend = dataSample.a * uDataOpacity * mix(1.0, isOcean, uDataOceanOnly);
          vec3 col = mix(baseCol, dataSample.rgb, dataBlend);

          // Optional precipitation rain-band glow overlay
          if (uPrecipOpacity > 0.01) {
            vec4 pr = texture2D(uPrecipTex, gridUv);
            col = mix(col, pr.rgb, pr.a * uPrecipOpacity);
          }

          // Realistic directional sun + soft ambient + mountain/trench hillshade
          vec3 viewDir = normalize(cameraPosition - vPosW);
          vec3 keyLight = normalize(mix(uSolarDir, viewDir, 0.28));
          float ndlBase = dot(N, uSolarDir);
          float ndlRelief = dot(perturbedN, keyLight);
          float macroShade = 0.70 + 0.36 * smoothstep(-0.4, 0.75, ndlBase);
          float hillshade = 0.76 + 0.42 * clamp(ndlRelief, 0.0, 1.0);
          // Slightly soften hillshade when thermal heatmap is opaque so colors stay true
          float shade = macroShade * mix(hillshade, 1.0, dataBlend * 0.55);

          // Realistic solar specular glint on open water (disabled when ocean is drained or dark matte)
          vec3 halfV = normalize(keyLight + viewDir);
          float waterSpecMask = isOcean * (uOceanMode < 0.5 ? 1.0 : 0.0) * (1.0 - dataBlend * 0.65);
          float spec = pow(max(dot(N, halfV), 0.0), 36.0) * waterSpecMask * 0.24;

          // Subtle atmospheric blue Rayleigh limb glow
          float fres = pow(1.0 - max(dot(N, viewDir), 0.0), 3.0);
          vec3 finalCol = col * shade + vec3(0.45, 0.68, 0.96) * spec + vec3(0.22, 0.56, 0.96) * fres * 0.30;

          gl_FragColor = vec4(finalCol, 1.0);
        }
      `,
    });

    const wSeg = this.isTouchDevice ? 144 : 200;
    const hSeg = this.isTouchDevice ? 72 : 108;
    const geo = new THREE.SphereGeometry(1.0, wSeg, hSeg);
    this.earthMesh = new THREE.Mesh(geo, earthMat);
    this.globeGroup.add(this.earthMesh);
  }

  _initAtmosphereGlow() {
    const geo = new THREE.SphereGeometry(1.095, 64, 48);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vPosW;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vPosW = wp.xyz;
          vNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vPosW;
        void main() {
          vec3 viewDir = normalize(cameraPosition - vPosW);
          float intensity = pow(0.66 - dot(vNormal, viewDir), 3.2);
          gl_FragColor = vec4(0.24, 0.62, 1.0, max(0.0, intensity) * 0.55);
        }
      `,
    });
    this.globeGroup.add(new THREE.Mesh(geo, mat));
  }

  _initCloudMesh() {
    this.cloudDataBuf = new Uint8Array(NLON * NLAT * 4);
    this.cloudDataTex = new THREE.DataTexture(this.cloudDataBuf, NLON, NLAT, THREE.RGBAFormat);
    this.cloudDataTex.magFilter = THREE.LinearFilter;
    this.cloudDataTex.minFilter = THREE.LinearFilter;
    this.cloudDataTex.wrapS = THREE.RepeatWrapping;
    this.cloudDataTex.wrapT = THREE.ClampToEdgeWrapping;
    this.cloudDataTex.flipY = true;

    this.cloudUniforms = {
      uCloudTex: { value: this.cloudDataTex },
      uOpacity: { value: 0.72 },
      uTime: { value: 0.0 },
    };

    const cloudMat = new THREE.ShaderMaterial({
      uniforms: this.cloudUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalW;
        void main() {
          vUv = uv;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uCloudTex;
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vNormalW;

        // Lightweight procedural FBM noise to give real monthly cloud cover wispy satellite texture
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p *= 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          // Same grid-point remap as the surface data texture (144x73 grid incl. poles and lon -180)
          vec2 gridUv = vec2(vUv.x + 0.5 / 144.0, 0.5 / 73.0 + vUv.y * (72.0 / 73.0));
          float cov = texture2D(uCloudTex, gridUv).r; // 0..1 real NCEP cloud fraction
          // Subtle animated wispy texture modulated by real coverage
          vec2 np = vec2(vUv.x * 24.0 - uTime * 0.04, vUv.y * 12.0);
          float wisp = fbm(np);
          float detail = mix(0.62, 1.28, wisp);
          float density = smoothstep(0.24, 0.88, cov * detail);
          float alpha = density * uOpacity * 0.85;
          if (alpha < 0.02) discard;

          vec3 col = mix(vec3(0.84, 0.90, 0.97), vec3(1.0, 1.0, 1.0), smoothstep(0.45, 0.95, density));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(1.015, 96, 54), cloudMat);
    this.cloudMesh.renderOrder = 3;
    this.globeGroup.add(this.cloudMesh);
  }

  _initCoastlinesAndGrid() {
    // Crisp vector coastlines from Natural Earth
    const coastPositions = [];
    for (const line of this.dataEngine.coastlines) {
      for (let i = 0; i < line.length - 1; i++) {
        const [lon0, lat0] = line[i];
        const [lon1, lat1] = line[i + 1];
        if (Math.abs(lon1 - lon0) > 120) continue; // skip antimeridian wrap artifacts
        const p0 = latLonToVec3(lat0, lon0, 1.004);
        const p1 = latLonToVec3(lat1, lon1, 1.004);
        coastPositions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      }
    }
    const coastGeo = new THREE.BufferGeometry();
    coastGeo.setAttribute('position', new THREE.Float32BufferAttribute(coastPositions, 3));
    const coastMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.65 });
    this.coastMesh = new THREE.LineSegments(coastGeo, coastMat);
    this.globeGroup.add(this.coastMesh);

    // Lat/Lon Graticule + Equator + Tropics (±23.44°) + Polar Circles (±66.56°) + Full Pole-to-Pole Meridians
    this.gridGroup = new THREE.Group();
    this._gridStyleKey = '';
    this.globeGroup.add(this.gridGroup);
    this._rebuildGrid({ gridColor: '#94a3b8', gridBoldMode: false, gridDenseMode: false, gridOpacity: 0.36, terrainExaggeration: 0.55, aquaplanet: false });
  }

  _gridRadiusAt(lat, lon, terrainExag, aquaplanet) {
    if (aquaplanet) return 1.004;
    const elevM = this.dataEngine.sampleArray(this.dataEngine.elev, lat, lon);
    const elevNorm = Number.isFinite(elevM) ? Math.max(0, Math.min(1, elevM / 5500)) : 0;
    // Stay cleanly above both flat ocean and 3D displaced mountain ridges (Tibetan Plateau, Andes, etc.)
    return 1.0045 + elevNorm * terrainExag * 0.052;
  }

  _rebuildGrid(state) {
    const tExag = state.terrainExaggeration ?? 0.55;
    const aqua = Boolean(state.aquaplanet);
    const dense = Boolean(state.gridDenseMode);
    const key = `${state.gridColor}|${state.gridBoldMode ? 1 : 0}|${dense ? 1 : 0}|${(state.gridOpacity ?? 0.36).toFixed(2)}|${tExag.toFixed(2)}|${aqua ? 1 : 0}`;
    if (key === this._gridStyleKey) return;
    this._gridStyleKey = key;

    while (this.gridGroup.children.length > 0) {
      const ch = this.gridGroup.children.pop();
      ch.geometry?.dispose();
      ch.material?.dispose();
    }

    const baseCol = new THREE.Color(state.gridColor || '#94a3b8');
    const bold = Boolean(state.gridBoldMode);
    const op = Math.max(0.08, Math.min(1.0, state.gridOpacity ?? 0.36));

    const addCurveLine = (pts, color, opacity, thickR = 0.0032, closed = false) => {
      if (bold) {
        const curve = new THREE.CatmullRomCurve3(pts, closed);
        const geo = new THREE.TubeGeometry(curve, closed ? 120 : 64, thickR, 5, closed);
        const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: Math.min(1, opacity * 1.25) });
        this.gridGroup.add(new THREE.Mesh(geo, mat));
      } else {
        const g = new THREE.BufferGeometry().setFromPoints(pts);
        const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
        this.gridGroup.add(new THREE.Line(g, m));
      }
    };

    const addLatCircle = (lat, color, opacity, thickR) => {
      const pts = [];
      const step = bold ? 4 : 2.5;
      const maxLon = bold ? 180 - step : 180;
      for (let lon = -180; lon <= maxLon; lon += step) {
        const r = this._gridRadiusAt(lat, lon, tExag, aqua);
        pts.push(latLonToVec3(lat, lon, r));
      }
      addCurveLine(pts, color, opacity, thickR, bold);
    };

    // Key climatic parallels: Equator (0°), Tropics (±23.44°), Polar Circles (±66.56°)
    addLatCircle(0, 0x38bdf8, Math.min(1, op * 1.9 + 0.18), 0.0044);
    addLatCircle(23.44, 0xfbbf24, Math.min(1, op * 1.4 + 0.10), 0.0030);
    addLatCircle(-23.44, 0xfbbf24, Math.min(1, op * 1.4 + 0.10), 0.0030);
    addLatCircle(66.56, 0x67e8f9, Math.min(1, op * 1.3 + 0.08), 0.0028);
    addLatCircle(-66.56, 0x67e8f9, Math.min(1, op * 1.3 + 0.08), 0.0028);

    // Regular latitude parallels (30°/60° always; plus 15°/45°/75° in dense mode)
    const regLats = dense ? [-75, -60, -45, -30, -15, 15, 30, 45, 60, 75] : [-60, -30, 30, 60];
    for (const lat of regLats) {
      const isMajor = Math.abs(lat) % 30 === 0;
      addLatCircle(lat, baseCol, Math.min(1, op * (isMajor ? 1.05 : 0.65)), isMajor ? 0.0028 : 0.0019);
    }

    // Full pole-to-pole meridians (-90° to +90°) every 30° (or 15° in dense mode)
    const lonStep = dense ? 15 : 30;
    for (let lon = -180; lon < 180; lon += lonStep) {
      const pts = [];
      for (let lat = -90; lat <= 90; lat += 3) {
        const r = this._gridRadiusAt(lat, lon, tExag, aqua);
        pts.push(latLonToVec3(lat, lon, r));
      }
      const isPrime = lon === 0 || lon === -180;
      const isMajor = lon % 30 === 0;
      const alpha = Math.min(1, op * (isPrime ? 1.25 : isMajor ? 0.85 : 0.55));
      addCurveLine(pts, baseCol, alpha, isPrime ? 0.0032 : isMajor ? 0.0023 : 0.0016, false);
    }
  }

  _initSubsolarRing() {
    const pts = [];
    for (let lon = -180; lon <= 180; lon += 3) {
      pts.push(latLonToVec3(0, lon, 1.006));
    }
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const m = new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85 });
    this.subsolarRing = new THREE.Line(g, m);
    this.globeGroup.add(this.subsolarRing);
  }

  _fitDistForViewport(baseDist) {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    const aspect = w / Math.max(1, h);
    // On narrow portrait screens, gently pull camera back so the 3D globe + three-cell arches fit cleanly
    if (aspect < 0.88) {
      const scale = Math.min(1.52, 0.94 / Math.max(0.45, aspect));
      return baseDist * scale;
    }
    return baseDist;
  }

  _initWindLayers() {
    const primaryCount = this.isTouchDevice ? 1400 : 2400;
    const upperCount = this.isTouchDevice ? 900 : 1500;
    this.primaryWind = new WindStreamLayer(primaryCount, 1.010, 7, null);
    this.primaryWind.mesh.renderOrder = 4;
    this.globeGroup.add(this.primaryWind.mesh);

    // Secondary wind layer used for 3D Dual-Layer Mode (250 hPa Jet Stream aloft in bright magenta-gold)
    this.upperWind = new WindStreamLayer(upperCount, 1.068, 8, '#f472b6');
    this.upperWind.mesh.renderOrder = 4;
    this.upperWind.mesh.visible = false;
    this.globeGroup.add(this.upperWind.mesh);

    // Real NOAA GODAS Surface Ocean Currents Layer (warm red-orange / cold sapphire-cyan)
    const oceanCount = this.isTouchDevice ? 1050 : 1850;
    this.oceanCurrents = new OceanCurrentLayer(oceanCount, 1.0055, 10);
    this.oceanCurrents.mesh.visible = false;
    this.globeGroup.add(this.oceanCurrents.mesh);
  }

  _initProbePin() {
    const group = new THREE.Group();
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.002, 0.08, 8),
      new THREE.MeshBasicMaterial({ color: 0xfde047 })
    );
    stem.position.y = 0.04;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.014, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    head.position.y = 0.085;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.018, 0.028, 24),
      new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.004;
    group.add(stem, head, ring);
    group.visible = false;
    this.probePin = group;
    this.globeGroup.add(group);
  }

  _bindPointerEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      this._flyTarget = null;
      this._flyLookAt = null;
      if (e.button === 0 && !e.shiftKey) {
        this._pointerDownPos = { x: e.clientX, y: e.clientY };
      } else {
        this._pointerDownPos = null;
      }
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (!this._pointerDownPos || e.button !== 0) return;
      const dist = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
      this._pointerDownPos = null;
      const tapThreshold = e.pointerType === 'touch' ? 12 : 6;
      if (dist > tapThreshold) return; // drag, not tap/click

      const rect = this.canvas.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      this._raycaster.setFromCamera(ndc, this.camera);
      const hits = this._raycaster.intersectObject(this.earthMesh, false);
      if (hits.length > 0) {
        const localPt = this.globeGroup.worldToLocal(hits[0].point.clone());
        const { lat, lon } = vec3ToLatLon(localPt);
        if (this.onPickPoint) this.onPickPoint({ lat, lon });
      }
    });
  }

  flyTo(presetKeyOrObj) {
    const p = typeof presetKeyOrObj === 'string' ? CAMERA_PRESETS[presetKeyOrObj] : presetKeyOrObj;
    if (!p) return;
    const look = p.target ? new THREE.Vector3(p.target[0], p.target[1], p.target[2]) : new THREE.Vector3(0, 0, 0);
    const dist = this._fitDistForViewport(p.dist || 2.85);
    this._flyLookAt = look;
    this._flyTarget = latLonToVec3(p.lat, p.lon, dist).add(look);
  }

  recenter() {
    // Keep current viewing angle & zoom distance, smoothly glide globe back to center (0,0,0)
    const offset = this.camera.position.clone().sub(this.controls.target);
    this._flyLookAt = new THREE.Vector3(0, 0, 0);
    this._flyTarget = offset;
  }

  getCameraView() {
    return {
      pos: [
        Number(this.camera.position.x.toFixed(4)),
        Number(this.camera.position.y.toFixed(4)),
        Number(this.camera.position.z.toFixed(4)),
      ],
      target: [
        Number(this.controls.target.x.toFixed(4)),
        Number(this.controls.target.y.toFixed(4)),
        Number(this.controls.target.z.toFixed(4)),
      ],
    };
  }

  setCameraView(view) {
    if (!view || !Array.isArray(view.pos) || view.pos.length !== 3) return;
    this._flyTarget = new THREE.Vector3(view.pos[0], view.pos[1], view.pos[2]);
    this._flyLookAt = Array.isArray(view.target) && view.target.length === 3
      ? new THREE.Vector3(view.target[0], view.target[1], view.target[2])
      : new THREE.Vector3(0, 0, 0);
  }

  syncData(snap, state) {
    // 1. Update Earth surface data texture
    const mode = state.surfaceLayer;
    const cm = COLORMAPS[mode];
    const buf = this.surfaceDataBuf;

    if (mode === 'natural' || !cm) {
      this.earthUniforms.uDataOpacity.value = 0.0;
    } else {
      const arr = snap.fields[mode];
      this.earthUniforms.uDataOpacity.value = state.surfaceOpacity;
      this.earthUniforms.uDataOceanOnly.value = mode === 'sst' ? 1.0 : 0.0;
      const texKey = `${snap.id}|${mode}`;
      if (texKey !== this._surfaceTexKey) {
        this._surfaceTexKey = texKey;
        for (let j = 0; j < NLAT; j++) {
          const row = j * NLON;
          for (let x = 0; x < NLON; x++) {
            const i = (x + 72) % NLON; // shift lon 0..360 -> -180..180
            const v = arr[row + i];
            const off = (j * NLON + x) * 4;
            if (Number.isNaN(v)) {
              buf[off] = 0; buf[off + 1] = 0; buf[off + 2] = 0; buf[off + 3] = 0;
            } else {
              const rgb = cm.sample(v);
              buf[off] = rgb[0];
              buf[off + 1] = rgb[1];
              buf[off + 2] = rgb[2];
              buf[off + 3] = 255;
            }
          }
        }
        this.surfaceDataTex.needsUpdate = true;
      }
    }

    // 2. Precipitation highlight overlay
    this.earthUniforms.uPrecipOpacity.value = state.showPrecipOverlay ? 0.65 : 0.0;
    if (state.showPrecipOverlay && this._precipTexKey !== snap.id) {
      this._precipTexKey = snap.id;
      const pArr = snap.fields.precip;
      const pBuf = this.precipBuf;
      for (let j = 0; j < NLAT; j++) {
        const row = j * NLON;
        for (let x = 0; x < NLON; x++) {
          const i = (x + 72) % NLON;
          const v = pArr[row + i];
          const off = (j * NLON + x) * 4;
          if (!Number.isFinite(v) || v < 2.2) {
            pBuf[off + 3] = 0;
          } else {
            const rgb = COLORMAPS.precip.sample(v);
            pBuf[off] = rgb[0];
            pBuf[off + 1] = rgb[1];
            pBuf[off + 2] = rgb[2];
            pBuf[off + 3] = Math.min(255, Math.round(((v - 2.0) / 8.0) * 230));
          }
        }
      }
      this.precipTex.needsUpdate = true;
    }

    // 3. Cloud cover texture (soften gently when 360° translucent cell shells are ON)
    this.cloudMesh.visible = state.showClouds;
    this.cloudUniforms.uOpacity.value = state.showCellShells ? state.cloudOpacity * 0.42 : state.cloudOpacity;
    if (state.showClouds && this._cloudTexKey !== snap.id) {
      this._cloudTexKey = snap.id;
      const cArr = snap.fields.cloud;
      const cBuf = this.cloudDataBuf;
      for (let j = 0; j < NLAT; j++) {
        const row = j * NLON;
        for (let x = 0; x < NLON; x++) {
          const i = (x + 72) % NLON;
          const v = Math.max(0, Math.min(100, cArr[row + i] || 0));
          const byte = Math.round((v / 100) * 255);
          const off = (j * NLON + x) * 4;
          cBuf[off] = byte; cBuf[off + 1] = byte; cBuf[off + 2] = byte; cBuf[off + 3] = 255;
        }
      }
      this.cloudDataTex.needsUpdate = true;
    }

    // 4. Terrain, Ocean Mode, Aquaplanet, Grid, Coastlines, Subsolar Ring
    this.earthUniforms.uTerrainScale.value = state.terrainExaggeration * 0.048;
    this.earthUniforms.uOceanMode.value = state.oceanMode === 'bathymetry' ? 1.0 : state.oceanMode === 'dark' ? 2.0 : 0.0;
    this.earthUniforms.uAquaplanet.value = state.aquaplanet ? 1.0 : 0.0;
    this.earthUniforms.uGlobeOpacity.value = 1.0;
    if (this.earthMesh.material.transparent) {
      this.earthMesh.material.transparent = false;
      this.earthMesh.material.depthWrite = true;
      this.earthMesh.material.needsUpdate = true;
    }
    this.earthMesh.renderOrder = 0;

    this.coastMesh.visible = state.showCoastlines && !state.aquaplanet;
    this.coastMesh.material.opacity = 0.65;
    this.coastMesh.material.depthWrite = true;
    this.coastMesh.renderOrder = 0;
    this.gridGroup.visible = state.showGridLines;
    if (state.showGridLines) {
      this._rebuildGrid(state);
    }

    this.subsolarRing.visible = state.showSubsolar;
    const decl = snap.solarDeclination;
    const subPos = this.subsolarRing.geometry.attributes.position;
    let idx = 0;
    for (let lon = -180; lon <= 180; lon += 3) {
      const p = latLonToVec3(decl, lon, 1.006);
      subPos.setXYZ(idx++, p.x, p.y, p.z);
    }
    subPos.needsUpdate = true;

    // Gentle solar direction matching declination
    const declRad = (decl * Math.PI) / 180;
    this.earthUniforms.uSolarDir.value.set(
      Math.cos(declRad) * 0.45,
      Math.sin(declRad),
      Math.cos(declRad) * 0.89
    ).normalize();

    // 5. Wind layer altitudes & visibility
    const lvCfg = WIND_LEVELS[state.windLevel] || WIND_LEVELS[1000];
    this.primaryWind.mesh.visible = state.showWind;
    if (this.primaryWind.radius !== lvCfg.radius) {
      this.primaryWind.radius = lvCfg.radius;
    }
    this.upperWind.mesh.visible = state.showWind && state.showDualWind;
    this.oceanCurrents.mesh.visible = Boolean(state.showOceanCurrents);

    // 6. Probe pin
    if (state.probePoint) {
      const { lat, lon } = state.probePoint;
      const pos = latLonToVec3(lat, lon, 1.006);
      this.probePin.position.copy(pos);
      this.probePin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pos.clone().normalize());
      this.probePin.visible = true;
    } else {
      this.probePin.visible = false;
    }

    // 7. Rebuild 3D overlays (Three-Cell arches, vertical columns, monsoon ribbons, synoptic weather charts)
    this.overlays.syncData(snap, state);
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = parent.clientWidth || 800;
    const h = parent.clientHeight || 600;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.labelsCanvas.width = Math.floor(w * dpr);
    this.labelsCanvas.height = Math.floor(h * dpr);
    this.labelsCanvas.style.width = `${w}px`;
    this.labelsCanvas.style.height = `${h}px`;
  }

  renderFrame(snap, state, dt, elapsed) {
    if (this._flyTarget) {
      const k = Math.min(1, dt * 5.2);
      this.camera.position.lerp(this._flyTarget, k);
      if (this._flyLookAt) {
        this.controls.target.lerp(this._flyLookAt, k);
      }
      const posDone = this.camera.position.distanceTo(this._flyTarget) < 0.015;
      const tgtDone = !this._flyLookAt || this.controls.target.distanceTo(this._flyLookAt) < 0.01;
      if (posDone && tgtDone) {
        this._flyTarget = null;
        this._flyLookAt = null;
      }
    }

    this.controls.autoRotate = state.autoRotateGlobe;
    this.controls.autoRotateSpeed = 0.6;
    this.controls.update();

    // Softly clamp pan radius so the globe can never be lost off-screen
    if (this.controls.target.length() > 1.8) {
      this.controls.target.setLength(1.8);
    }

    this.cloudUniforms.uTime.value = elapsed;

    // Step wind particle layers
    const flowSpd = (state.windSpeedScale || 1.0) * (state.simSpeedMult || 1.0);
    if (state.showWind && snap) {
      const primaryLevel = state.showDualWind ? 1000 : state.windLevel;
      this.primaryWind.radius = state.showDualWind ? WIND_LEVELS[1000].radius : WIND_LEVELS[state.windLevel].radius;
      this.primaryWind.step(snap, primaryLevel, dt, flowSpd);
      if (state.showDualWind) {
        this.upperWind.step(snap, 250, dt, flowSpd);
      }
    }

    // Step ocean current particles
    if (state.showOceanCurrents && snap) {
      this.oceanCurrents.step(snap, dt, flowSpd);
    }

    // Animate 3D three-cell flow arrows
    this.overlays.animate(dt * (state.simSpeedMult || 1.0), elapsed * (state.simSpeedMult || 1.0));

    this.renderer.render(this.scene, this.camera);

    // Draw crisp 2D projected labels on top of 3D WebGL
    this.overlays.renderScreenLabels(this.camera, state);
  }
}
