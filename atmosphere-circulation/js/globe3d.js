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
      this.pAge[i] += 1;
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
      const speedAlpha = 0.14 + 0.86 * (spdT * spdT * (3 - 2 * spdT));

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

export class Globe3D {
  constructor(canvas, labelsCanvas, dataEngine, onPickPoint) {
    this.canvas = canvas;
    this.labelsCanvas = labelsCanvas;
    this.dataEngine = dataEngine;
    this.onPickPoint = onPickPoint;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    this.camera.position.copy(latLonToVec3(20, 120, 3.15));

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.panSpeed = 0.85;
    this.controls.minDistance = 1.48;
    this.controls.maxDistance = 5.4;
    this.controls.rotateSpeed = 0.65;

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
    const landTex = new THREE.Texture(this.dataEngine.landTopoImg);
    landTex.needsUpdate = true;
    landTex.wrapS = THREE.RepeatWrapping;
    landTex.wrapT = THREE.ClampToEdgeWrapping;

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
      uLandTopo: { value: landTex },
      uDataTex: { value: this.surfaceDataTex },
      uPrecipTex: { value: this.precipTex },
      uDataOpacity: { value: 0.82 },
      uPrecipOpacity: { value: 0.0 },
      uTerrainScale: { value: 0.022 },
      uAquaplanet: { value: 0.0 },
      uGlobeOpacity: { value: 1.0 },
      uSolarDir: { value: new THREE.Vector3(0.5, 0.35, 0.8).normalize() },
    };

    const earthMat = new THREE.ShaderMaterial({
      uniforms: this.earthUniforms,
      transparent: false,
      depthWrite: true,
      vertexShader: `
        uniform sampler2D uLandTopo;
        uniform float uTerrainScale;
        uniform float uAquaplanet;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vPosW;
        void main() {
          vUv = uv;
          vec3 lt = texture2D(uLandTopo, uv).rgb;
          float disp = lt.g * uTerrainScale * (1.0 - uAquaplanet);
          vec3 displaced = position + normal * disp;
          vec4 wp = modelMatrix * vec4(displaced, 1.0);
          vPosW = wp.xyz;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform sampler2D uLandTopo;
        uniform sampler2D uDataTex;
        uniform sampler2D uPrecipTex;
        uniform float uDataOpacity;
        uniform float uPrecipOpacity;
        uniform float uAquaplanet;
        uniform float uGlobeOpacity;
        uniform vec3 uSolarDir;
        varying vec2 vUv;
        varying vec3 vNormalW;
        varying vec3 vPosW;

        void main() {
          vec3 lt = texture2D(uLandTopo, vUv).rgb;
          float isLand = lt.r * (1.0 - uAquaplanet);
          float elev = lt.g * (1.0 - uAquaplanet);
          float coast = lt.b * (1.0 - uAquaplanet);

          // Natural physical base colors
          vec3 oceanCol = vec3(0.045, 0.125, 0.255);
          vec3 lowLand = vec3(0.16, 0.29, 0.21);
          vec3 midLand = vec3(0.36, 0.34, 0.24);
          vec3 highLand = vec3(0.68, 0.67, 0.64);
          vec3 landCol = mix(lowLand, midLand, smoothstep(0.05, 0.38, elev));
          landCol = mix(landCol, highLand, smoothstep(0.45, 0.85, elev));
          // Polar ice caps
          float absLat = abs(vUv.y - 0.5) * 2.0;
          landCol = mix(landCol, vec3(0.84, 0.89, 0.94), smoothstep(0.78, 0.93, absLat));

          vec3 baseCol = mix(oceanCol, landCol, isLand);

          // Blend active climate data texture (alpha = 0 means masked, e.g. land in SST view)
          vec4 dataSample = texture2D(uDataTex, vUv);
          float dataBlend = dataSample.a * uDataOpacity;
          vec3 col = mix(baseCol, dataSample.rgb, dataBlend);

          // Subtle topographic shading & crisp coastline contrast
          col += elev * 0.12 * isLand;
          col = mix(col, vec3(0.95, 0.98, 1.0), coast * 0.26);

          // Optional precipitation rain-band glow overlay
          if (uPrecipOpacity > 0.01) {
            vec4 pr = texture2D(uPrecipTex, vUv);
            col = mix(col, pr.rgb, pr.a * uPrecipOpacity);
          }

          // Gentle directional studio + solar lighting so dark side remains legible for teaching
          vec3 viewDir = normalize(cameraPosition - vPosW);
          float ndl = dot(vNormalW, uSolarDir);
          float shade = 0.72 + 0.34 * smoothstep(-0.35, 0.65, ndl);
          // Subtle specular highlight on oceans
          vec3 halfV = normalize(uSolarDir + viewDir);
          float spec = pow(max(dot(vNormalW, halfV), 0.0), 32.0) * (1.0 - isLand) * 0.14;

          // Fresnel atmospheric limb tint
          float fres = pow(1.0 - max(dot(vNormalW, viewDir), 0.0), 3.0);
          vec3 finalCol = col * shade + vec3(0.35, 0.55, 0.85) * spec + vec3(0.22, 0.56, 0.96) * fres * 0.32;

          // Glass-globe transparency: continents & rim remain crisp while far-side 3D cells shine through
          float alpha = 1.0;
          if (uGlobeOpacity < 0.99) {
            float glassBase = mix(uGlobeOpacity * 0.72, uGlobeOpacity * 1.25, isLand);
            alpha = clamp(glassBase + coast * 0.28 + fres * 0.42, 0.12, 0.88);
            finalCol += vec3(0.18, 0.52, 0.95) * fres * 0.35;
          }

          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });

    const geo = new THREE.SphereGeometry(1.0, 128, 72);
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
          float cov = texture2D(uCloudTex, vUv).r; // 0..1 real NCEP cloud fraction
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

    // Lat/Lon Graticule + Equator + Tropics (±23.5°) + Subtropical (±30°) + Polar (±60°)
    this.gridGroup = new THREE.Group();
    const addLatCircle = (lat, color, opacity, r = 1.003) => {
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 3) {
        pts.push(latLonToVec3(lat, lon, r));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      this.gridGroup.add(new THREE.Line(g, m));
    };

    addLatCircle(0, 0x38bdf8, 0.55);       // Equator
    addLatCircle(23.44, 0xfbbf24, 0.35);   // Tropic of Cancer
    addLatCircle(-23.44, 0xfbbf24, 0.35);  // Tropic of Capricorn
    addLatCircle(30, 0x94a3b8, 0.25);
    addLatCircle(-30, 0x94a3b8, 0.25);
    addLatCircle(60, 0x94a3b8, 0.25);
    addLatCircle(-60, 0x94a3b8, 0.25);

    for (let lon = -180; lon < 180; lon += 30) {
      const pts = [];
      for (let lat = -85; lat <= 85; lat += 5) {
        pts.push(latLonToVec3(lat, lon, 1.0025));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      const m = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.16 });
      this.gridGroup.add(new THREE.Line(g, m));
    }
    this.globeGroup.add(this.gridGroup);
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

  _initWindLayers() {
    this.primaryWind = new WindStreamLayer(2400, 1.010, 7, null);
    this.primaryWind.mesh.renderOrder = 4;
    this.globeGroup.add(this.primaryWind.mesh);

    // Secondary wind layer used for 3D Dual-Layer Mode (250 hPa Jet Stream aloft in bright magenta-gold)
    this.upperWind = new WindStreamLayer(1500, 1.068, 8, '#f472b6');
    this.upperWind.mesh.renderOrder = 4;
    this.upperWind.mesh.visible = false;
    this.globeGroup.add(this.upperWind.mesh);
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
      if (dist > 6) return; // drag, not click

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
    this._flyLookAt = look;
    this._flyTarget = latLonToVec3(p.lat, p.lon, p.dist || 2.85).add(look);
  }

  recenter() {
    // Keep current viewing angle & zoom distance, smoothly glide globe back to center (0,0,0)
    const offset = this.camera.position.clone().sub(this.controls.target);
    this._flyLookAt = new THREE.Vector3(0, 0, 0);
    this._flyTarget = offset;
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

    // 2. Precipitation highlight overlay
    this.earthUniforms.uPrecipOpacity.value = state.showPrecipOverlay ? 0.65 : 0.0;
    if (state.showPrecipOverlay) {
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
    if (state.showClouds) {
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

    // 4. Terrain, Aquaplanet, Grid, Coastlines, Subsolar Ring
    this.earthUniforms.uTerrainScale.value = state.terrainExaggeration * 0.045;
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
    if (state.showWind && snap) {
      const primaryLevel = state.showDualWind ? 1000 : state.windLevel;
      this.primaryWind.radius = state.showDualWind ? WIND_LEVELS[1000].radius : WIND_LEVELS[state.windLevel].radius;
      this.primaryWind.step(snap, primaryLevel, dt, state.windSpeedScale);
      if (state.showDualWind) {
        this.upperWind.step(snap, 250, dt, state.windSpeedScale);
      }
    }

    // Animate 3D three-cell flow arrows
    this.overlays.animate(dt, elapsed);

    this.renderer.render(this.scene, this.camera);

    // Draw crisp 2D projected labels on top of 3D WebGL
    this.overlays.renderScreenLabels(this.camera, state);
  }
}
