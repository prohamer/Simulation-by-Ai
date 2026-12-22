/**
 * 2D Synoptic Weather Map & Split-Compare Renderer:
 * - Global Pacific/Asia-centered projection (-30° to +330°) or East Asia / Taiwan zoom (85E-165E, 5N-55N)
 * - Smooth heatmap (T2m, SST, Anomaly, Precip, Natural) + Cloud cover
 * - Animated 2D Wind Streamlines + Standard Meteorological Wind Barbs
 * - Marching Squares MSLP Isobars (4 hPa), H/L Centers, 500 hPa Contours (5880 gpm gold),
 *   500 hPa Dashed Isotherms, Trough/Ridge Markers, and Standard Cold/Warm/Stationary Front Symbols
 */
import { COLORMAPS } from './colormaps.js';
import { extractContours, detectPressureCenters, detectTroughsAndRidges } from './contour.js';
import { classifyOceanCurrentColor } from './globe3d.js';
import { getEastAsiaSecondaryCurrents } from './globe3d-overlays.js';

const NLAT = 73;
const NLON = 144;

export class Map2DView {
  constructor(canvas, dataEngine, onPickPoint = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dataEngine = dataEngine;
    this.onPickPoint = onPickPoint;

    // Offscreen low-res raster canvas for fast smooth bilinear heatmap & cloud rendering
    this._offCanvas = document.createElement('canvas');
    this._offCanvas.width = 288;
    this._offCanvas.height = 146;
    this._offCtx = this._offCanvas.getContext('2d');

    this._staticCache = null;
    this._staticKey = '';

    // 2D animated wind particles (adaptive count for mobile performance)
    this.pCount = window.innerWidth <= 768 ? 420 : 750;
    this.pLat = new Float32Array(this.pCount);
    this.pLon = new Float32Array(this.pCount);
    this.pAge = new Float32Array(this.pCount);
    this.pTrail = [];

    // 2D animated ocean current particles
    this.oCount = window.innerWidth <= 768 ? 320 : 580;
    this.oLat = new Float32Array(this.oCount);
    this.oLon = new Float32Array(this.oCount);
    this.oAge = new Float32Array(this.oCount);
    this.oTrail = [];

    this._bounds = { lonMin: -30, lonMax: 330, latMin: -82, latMax: 82 };
    this._initParticles();

    if (onPickPoint) {
      this.canvas.addEventListener('click', (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const fx = (e.clientX - rect.left) / rect.width;
        const fy = (e.clientY - rect.top) / rect.height;
        const b = this._bounds;
        let lon = b.lonMin + fx * (b.lonMax - b.lonMin);
        const lat = b.latMax - fy * (b.latMax - b.latMin);
        while (lon > 180) lon -= 360;
        while (lon < -180) lon += 360;
        onPickPoint({ lat, lon });
      });
    }
  }

  _initParticles() {
    this.pTrail = new Array(this.pCount);
    for (let i = 0; i < this.pCount; i++) {
      this._respawn(i, true);
    }
    this.oTrail = new Array(this.oCount);
    for (let i = 0; i < this.oCount; i++) {
      this._respawnOcean(i, null, true);
    }
  }

  _respawnOcean(i, snap = null, randomAge = false) {
    const b = this._bounds;
    const latMin = Math.max(-68, b.latMin);
    const latMax = Math.min(62, b.latMax);
    let lon = b.lonMin, lat = 0;
    for (let t = 0; t < 14; t++) {
      lon = b.lonMin + Math.random() * (b.lonMax - b.lonMin);
      lat = latMin + Math.random() * Math.max(4, latMax - latMin);
      if (!snap) break;
      if (!snap.isOcean(lat, lon)) continue;
      const cur = snap.sampleCurrent(lat, lon);
      if (Number.isFinite(cur.u) && Math.hypot(cur.u, cur.v) > 0.025) break;
    }
    this.oLon[i] = lon;
    this.oLat[i] = lat;
    this.oAge[i] = randomAge ? Math.random() * 68 : 0;
    this.oTrail[i] = [[lon, lat]];
  }

  _respawn(i, randomAge = false) {
    const b = this._bounds;
    this.pLon[i] = b.lonMin + Math.random() * (b.lonMax - b.lonMin);
    this.pLat[i] = b.latMin + Math.random() * (b.latMax - b.latMin);
    this.pAge[i] = randomAge ? Math.random() * 55 : 0;
    this.pTrail[i] = [[this.pLon[i], this.pLat[i]]];
  }

  setRegion(region) {
    if (region === 'eastAsia') {
      this._bounds = { lonMin: 82, lonMax: 168, latMin: 4, latMax: 56 };
    } else {
      // Asia & Pacific centered: -30°W .. 330°E (keeps East Asia & entire Pacific unbroken!)
      this._bounds = { lonMin: -30, lonMax: 330, latMin: -82, latMax: 82 };
    }
    this._staticKey = '';
    this._initParticles();
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = parent.clientWidth || 640;
    const h = parent.clientHeight || 420;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this._staticKey = '';
  }

  _proj(lonIn, lat, W, H) {
    const b = this._bounds;
    // Map lonIn into [b.lonMin, b.lonMax]
    let lon = lonIn;
    while (lon < b.lonMin) lon += 360;
    while (lon >= b.lonMin + 360) lon -= 360;
    const x = ((lon - b.lonMin) / (b.lonMax - b.lonMin)) * W;
    const y = ((b.latMax - lat) / (b.latMax - b.latMin)) * H;
    return [x, y];
  }

  _buildStaticBase(snap, state, W, H) {
    // Reuse one offscreen canvas instead of allocating a full-size canvas on every rebuild
    if (!this._staticCanvas) this._staticCanvas = document.createElement('canvas');
    const cache = this._staticCanvas;
    if (cache.width !== W || cache.height !== H) {
      cache.width = W;
      cache.height = H;
    }
    const ctx = cache.getContext('2d');
    if (typeof ctx.reset === 'function') {
      ctx.reset();
    } else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, W, H);
    }
    const b = this._bounds;

    // 1. Background fill & NASA Blue Marble satellite base (when natural mode & not aquaplanet)
    ctx.fillStyle = state.oceanMode === 'dark' ? '#091120' : '#081529';
    ctx.fillRect(0, 0, W, H);

    const mode = state.surfaceLayer;
    const cm = COLORMAPS[mode];
    const hasData = mode !== 'natural' && Boolean(cm);

    // SST is ocean-only, so keep the satellite base map visible on land underneath it
    if ((!hasData || mode === 'sst') && !state.aquaplanet && this.dataEngine.satImg) {
      // Draw NASA Blue Marble satellite imagery projected cleanly onto [b.lonMin..b.lonMax, b.latMin..b.latMax]
      const img = this.dataEngine.satImg;
      const iw = img.width;
      const ih = img.height;
      const sy = ((90 - b.latMax) / 180) * ih;
      const sh = ((b.latMax - b.latMin) / 180) * ih;

      // Split across -180/180 seam if bounds cross 180° (like Global -30..330)
      const drawLonSlice = (lonA, lonB) => {
        // lonA, lonB inside [-180, 180]
        const sx = ((lonA + 180) / 360) * iw;
        const sw = ((lonB - lonA) / 360) * iw;
        const dx = ((lonA - b.lonMin) / (b.lonMax - b.lonMin)) * W;
        const dw = ((lonB - lonA) / (b.lonMax - b.lonMin)) * W;
        ctx.drawImage(img, sx, sy, sw, sh, dx, 0, dw + 1, H);
      };

      if (b.lonMax <= 180) {
        drawLonSlice(b.lonMin, b.lonMax);
      } else {
        // Left part: [b.lonMin..180]
        drawLonSlice(b.lonMin, 180);
        // Right part: [180..b.lonMax] maps to [-180 .. b.lonMax-360] in source image
        const sx2 = 0;
        const sw2 = ((b.lonMax - 180) / 360) * iw;
        const dx2 = ((180 - b.lonMin) / (b.lonMax - b.lonMin)) * W;
        const dw2 = ((b.lonMax - 180) / (b.lonMax - b.lonMin)) * W;
        ctx.drawImage(img, sx2, sy, sw2, sh, dx2, 0, dw2 + 1, H);
      }

      // Subtle tint for dark-ocean or bathymetry contrast on 2D map
      if (state.oceanMode === 'dark') {
        ctx.fillStyle = 'rgba(6, 12, 24, 0.34)';
        ctx.fillRect(0, 0, W, H);
      } else if (state.oceanMode === 'bathymetry') {
        ctx.fillStyle = 'rgba(120, 96, 62, 0.16)';
        ctx.fillRect(0, 0, W, H);
      }
    }

    // 2. Render thermal / SST / anomaly / precip heatmap + clouds via offscreen pixel buffer
    if (hasData || state.showClouds || state.showPrecipOverlay || state.aquaplanet) {
      const ow = this._offCanvas.width;
      const oh = this._offCanvas.height;
      const imgData = this._offCtx.createImageData(ow, oh);
      const px = imgData.data;

      for (let y = 0; y < oh; y++) {
        const lat = b.latMax - ((y + 0.5) / oh) * (b.latMax - b.latMin);
        for (let x = 0; x < ow; x++) {
          const lon = b.lonMin + ((x + 0.5) / ow) * (b.lonMax - b.lonMin);
          const off = (y * ow + x) * 4;
          let r = 0, g = 0, bl = 0, a = 0;

          // SST over land is OISST interpolation fill: weight alpha by the ocean fraction of this pixel
          // (2x2 sub-samples of the 0.5° land/sea mask) so land shows the base map and coasts stay smooth
          let oceanFrac = 1;
          if (hasData && mode === 'sst' && !state.aquaplanet) {
            const dLat = (b.latMax - b.latMin) / oh / 4;
            const dLon = (b.lonMax - b.lonMin) / ow / 4;
            oceanFrac = ((snap.isOcean(lat - dLat, lon - dLon) ? 1 : 0) + (snap.isOcean(lat - dLat, lon + dLon) ? 1 : 0)
              + (snap.isOcean(lat + dLat, lon - dLon) ? 1 : 0) + (snap.isOcean(lat + dLat, lon + dLon) ? 1 : 0)) / 4;
          }
          if (hasData && oceanFrac === 0) {
            // pure land pixel under SST: leave transparent
          } else if (hasData) {
            const v = snap.sample(mode, lat, lon);
            if (!Number.isNaN(v)) {
              const rgb = cm.sample(v);
              r = rgb[0]; g = rgb[1]; bl = rgb[2];
              a = Math.round(state.surfaceOpacity * 255 * oceanFrac);
            } else {
              r = 34; g = 46; bl = 58; a = 245;
            }
          } else if (state.aquaplanet) {
            r = 12; g = 34; bl = 66; a = 255;
          }

          // Cloud cover veil
          if (state.showClouds) {
            const cov = snap.sample('cloud', lat, lon);
            if (cov > 32) {
              const cf = Math.min(0.75, ((cov - 32) / 68) * state.cloudOpacity * 0.72);
              if (a === 0) {
                r = 242; g = 248; bl = 255; a = Math.round(cf * 235);
              } else {
                r = Math.round(r * (1 - cf) + 245 * cf);
                g = Math.round(g * (1 - cf) + 250 * cf);
                bl = Math.round(bl * (1 - cf) + 255 * cf);
              }
            }
          }

          // Optional precip rain highlight
          if (state.showPrecipOverlay) {
            const pr = snap.sample('precip', lat, lon);
            if (pr > 3.0) {
              const pf = Math.min(0.65, ((pr - 3.0) / 10) * 0.65);
              const prgb = COLORMAPS.precip.sample(pr);
              if (a === 0) {
                r = prgb[0]; g = prgb[1]; bl = prgb[2]; a = Math.round(pf * 230);
              } else {
                r = Math.round(r * (1 - pf) + prgb[0] * pf);
                g = Math.round(g * (1 - pf) + prgb[1] * pf);
                bl = Math.round(bl * (1 - pf) + prgb[2] * pf);
              }
            }
          }

          px[off] = r; px[off + 1] = g; px[off + 2] = bl; px[off + 3] = a;
        }
      }

      this._offCtx.putImageData(imgData, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this._offCanvas, 0, 0, W, H);
    }

    // 3. Lat/Lon Graticule
    if (state.showGridLines) {
      ctx.save();
      const bold = Boolean(state.gridBoldMode);
      const gridAlpha = Math.max(0.12, Math.min(1, (state.gridOpacity ?? 0.32) * (bold ? 1.5 : 1.0)));
      const gridCol = state.gridColor || '#94a3b8';
      const latStep = state.gridDenseMode ? 15 : (b.latMax - b.latMin < 70 ? 10 : 30);
      const lonStep = state.gridDenseMode ? 15 : (b.lonMax - b.lonMin < 110 ? 10 : 30);

      for (let lat = -75; lat <= 75; lat += latStep) {
        if (lat < b.latMin || lat > b.latMax) continue;
        const [, y] = this._proj(b.lonMin, lat, W, H);
        ctx.lineWidth = lat === 0 ? (bold ? 2.4 : 1.3) : (bold ? 1.8 : 0.9);
        ctx.strokeStyle = lat === 0 ? 'rgba(56,189,248,0.75)' : gridCol;
        ctx.globalAlpha = lat === 0 ? 1 : gridAlpha;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        ctx.globalAlpha = 1;
        if (state.showLabels) {
          ctx.fillStyle = 'rgba(203,213,225,0.72)';
          ctx.font = '600 10px system-ui, sans-serif';
          ctx.fillText(lat === 0 ? '0°' : lat > 0 ? `${lat}°N` : `${-lat}°S`, 6, y - 3);
        }
      }

      const startLon = Math.ceil(b.lonMin / lonStep) * lonStep;
      for (let lon = startLon; lon <= b.lonMax; lon += lonStep) {
        const [x] = this._proj(lon, 0, W, H);
        ctx.lineWidth = bold ? 1.6 : 0.85;
        ctx.strokeStyle = gridCol;
        ctx.globalAlpha = gridAlpha * 0.85;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
        ctx.globalAlpha = 1;
        if (state.showLabels) {
          let dispLon = lon;
          if (dispLon > 180) dispLon -= 360;
          const lbl = dispLon === 0 ? '0°' : dispLon === 180 || dispLon === -180 ? '180°' : dispLon > 0 ? `${dispLon}°E` : `${-dispLon}°W`;
          ctx.fillStyle = 'rgba(203,213,225,0.68)';
          ctx.font = '600 10px system-ui, sans-serif';
          ctx.fillText(lbl, x + 3, H - 6);
        }
      }

      // Subsolar latitude line
      if (state.showSubsolar) {
        const decl = snap.solarDeclination;
        if (decl >= b.latMin && decl <= b.latMax) {
          const [, y] = this._proj(b.lonMin, decl, W, H);
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    }

    // 4. Crisp Natural Earth Coastlines
    if (state.showCoastlines && !state.aquaplanet) {
      ctx.save();
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.78)';
      ctx.lineWidth = b.lonMax - b.lonMin < 110 ? 1.5 : 1.05;
      ctx.beginPath();
      for (const line of this.dataEngine.coastlines) {
        let prevX = null;
        for (let i = 0; i < line.length; i++) {
          const [lon0, lat0] = line[i];
          const [x, y] = this._proj(lon0, lat0, W, H);
          if (i === 0 || prevX === null || Math.abs(x - prevX) > W * 0.45) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
          prevX = x;
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // 5. Surface MSLP Isobars (every 4 hPa) & H/L Centers
    if (state.showSurfaceIsobars) {
      const slpLevels = [];
      for (let p = 972; p <= 1056; p += 4) slpLevels.push(p);
      const contours = extractContours(snap.fields.slp, slpLevels, 1);

      ctx.save();
      for (const c of contours) {
        const isBold = c.level % 8 === 0;
        ctx.strokeStyle = isBold ? 'rgba(255,255,255,0.92)' : 'rgba(226,232,240,0.52)';
        ctx.lineWidth = isBold ? 1.6 : 0.9;
        ctx.beginPath();
        for (const [lon1, lat1, lon2, lat2] of c.segments) {
          const [x1, y1] = this._proj(lon1, lat1, W, H);
          const [x2, y2] = this._proj(lon2, lat2, W, H);
          if (Math.abs(x2 - x1) < W * 0.4) {
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
          }
        }
        ctx.stroke();

        if (isBold && state.showLabels) {
          ctx.font = '700 10.5px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const [lon, lat] of c.labels) {
            if (lat < b.latMin + 3 || lat > b.latMax - 3) continue;
            const [x, y] = this._proj(lon, lat, W, H);
            if (x < 16 || x > W - 16) continue;
            ctx.lineWidth = 3;
            ctx.strokeStyle = 'rgba(6, 12, 24, 0.85)';
            ctx.strokeText(`${c.level}`, x, y);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(`${c.level}`, x, y);
          }
        }
      }

      // Pressure Centers H / L
      const centers = state.showLabels ? detectPressureCenters(snap.fields.slp) : [];
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Simple collision avoidance: centers arrive strongest-first, skip any label that would overlap
      const placed = [];
      for (const ct of centers) {
        if (ct.lat < b.latMin + 2 || ct.lat > b.latMax - 2) continue;
        const [x, y] = this._proj(ct.lon, ct.lat, W, H);
        if (x < 18 || x > W - 18) continue;
        ctx.font = '700 11px "Noto Sans TC", sans-serif';
        const subW = ctx.measureText(`${ct.name ? ct.name + ' ' : ''}${Math.round(ct.value)}`).width;
        const halfW = Math.max(14, subW / 2) + 3;
        const box = { x0: x - halfW, x1: x + halfW, y0: y - 19, y1: y + 20 };
        if (placed.some((p) => box.x0 < p.x1 && box.x1 > p.x0 && box.y0 < p.y1 && box.y1 > p.y0)) continue;
        placed.push(box);
        const col = ct.type === 'H' ? '#38bdf8' : '#fb7185';
        ctx.font = '900 21px system-ui, sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(4, 10, 22, 0.9)';
        ctx.strokeText(ct.type, x, y - 5);
        ctx.fillStyle = col;
        ctx.fillText(ct.type, x, y - 5);

        ctx.font = '700 11px "Noto Sans TC", sans-serif';
        ctx.lineWidth = 3;
        const sub = `${ct.name ? ct.name + ' ' : ''}${Math.round(ct.value)}`;
        ctx.strokeText(sub, x, y + 12);
        ctx.fillStyle = '#f8fafc';
        ctx.fillText(sub, x, y + 12);
      }
      ctx.restore();
    }

    // 6. 500 hPa Geopotential Height Contours (60 gpm, 5880 gpm bright gold!)
    if (state.showHgt500) {
      const hLevels = [];
      for (let h = 5040; h <= 5940; h += 60) hLevels.push(h);
      const contours = extractContours(snap.fields.hgt500, hLevels, 1);

      ctx.save();
      for (const c of contours) {
        const is5880 = c.level === 5880;
        ctx.strokeStyle = is5880 ? '#f59e0b' : 'rgba(254, 240, 138, 0.72)';
        ctx.lineWidth = is5880 ? 2.8 : 1.15;
        ctx.beginPath();
        for (const [lon1, lat1, lon2, lat2] of c.segments) {
          const [x1, y1] = this._proj(lon1, lat1, W, H);
          const [x2, y2] = this._proj(lon2, lat2, W, H);
          if (Math.abs(x2 - x1) < W * 0.4) {
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
          }
        }
        ctx.stroke();

        if ((is5880 || c.level % 120 === 0) && state.showLabels) {
          ctx.font = is5880 ? '800 11.5px "Noto Sans TC", sans-serif' : '700 10px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const [lon, lat] of c.labels) {
            if (lat < b.latMin + 3 || lat > b.latMax - 3) continue;
            const [x, y] = this._proj(lon, lat, W, H);
            if (x < 24 || x > W - 24) continue;
            const txt = is5880 ? '5880 副高線' : `${c.level}`;
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = 'rgba(15, 10, 4, 0.9)';
            ctx.strokeText(txt, x, y);
            ctx.fillStyle = is5880 ? '#fde047' : '#fef9c3';
            ctx.fillText(txt, x, y);
          }
        }
      }

      // Troughs & Ridges
      const trs = state.showLabels ? detectTroughsAndRidges(snap.fields.hgt500) : [];
      ctx.font = '800 11px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const m of trs) {
        if (m.lat < b.latMin + 4 || m.lat > b.latMax - 4) continue;
        const [x, y] = this._proj(m.lon, m.lat, W, H);
        if (x < 26 || x > W - 26) continue;
        const txt = m.type === 'R' ? '脊 Ridge' : '槽 Trough';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(4, 10, 22, 0.9)';
        ctx.strokeText(txt, x, y);
        ctx.fillStyle = m.type === 'R' ? '#fbbf24' : '#60a5fa';
        ctx.fillText(txt, x, y);
      }
      ctx.restore();
    }

    // 7. 500 hPa Dashed Isotherms
    if (state.showTemp500) {
      const tLevels = [-42, -36, -30, -24, -18, -12, -6, 0];
      const contours = extractContours(snap.fields.t500, tLevels, 1);
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = 'rgba(244, 114, 182, 0.72)';
      ctx.lineWidth = 1.25;
      for (const c of contours) {
        ctx.beginPath();
        for (const [lon1, lat1, lon2, lat2] of c.segments) {
          const [x1, y1] = this._proj(lon1, lat1, W, H);
          const [x2, y2] = this._proj(lon2, lat2, W, H);
          if (Math.abs(x2 - x1) < W * 0.4) {
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
          }
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 8. Meteorological Wind Barbs (標準氣象風標)
    if (state.showWindBarbs) {
      this._drawWindBarbs(ctx, snap, state.windLevel, W, H);
    }

    // 9. Named Ocean Current Labels (when Ocean Currents & Labels are enabled)
    if (state.showOceanCurrents && state.showCurrentLabels && state.showLabels && !state.aquaplanet) {
      const list = snap.namedCurrents || [];
      const decl = snap.solarDeclination;
      ctx.save();
      ctx.font = '700 10.5px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const c of list) {
        if (c.lat < b.latMin + 2 || c.lat > b.latMax - 2) continue;
        const [x, y] = this._proj(c.lon, c.lat, W, H);
        if (x < 34 || x > W - 34) continue;
        let txt = c.name;
        let col = c.type === 'warm' ? '#fca5a5' : '#7dd3fc';
        if (c.type === 'seasonal') {
          txt = decl > 3 ? '↗ 印度洋夏季洋流' : decl < -3 ? '↙ 印度洋冬季洋流' : '⇄ 印度洋季風洋流';
          col = decl > 3 ? '#fca5a5' : '#7dd3fc';
        }
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(4, 10, 22, 0.9)';
        ctx.strokeText(txt, x, y);
        ctx.fillStyle = col;
        ctx.fillText(txt, x, y);
      }
      ctx.restore();
    }

    // 9b. Seasonal East Asia / Taiwan Secondary Ocean Currents (China Coastal, Kuroshio Branch, Tsushima)
    if (state.showSecondaryCurrents && !state.aquaplanet) {
      const secList = getEastAsiaSecondaryCurrents(snap.solarDeclination);
      ctx.save();
      for (const cur of secList) {
        const pts = cur.coords.map(([lat, lon]) => this._proj(lon, lat, W, H));
        const isWarm = cur.type === 'warm';
        const col = isWarm ? '#ff6b3d' : '#22c3ff';
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = Math.max(2.6, (b.lonMax - b.lonMin < 120 ? 3.8 : 2.6) * (cur.radiusScale || 1));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.stroke();

        // Arrowhead at end
        if (pts.length >= 2) {
          const [x0, y0] = pts[pts.length - 2];
          const [x1, y1] = pts[pts.length - 1];
          const ang = Math.atan2(y1 - y0, x1 - x0);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 - 10 * Math.cos(ang - 0.5), y1 - 10 * Math.sin(ang - 0.5));
          ctx.lineTo(x1 - 10 * Math.cos(ang + 0.5), y1 - 10 * Math.sin(ang + 0.5));
          ctx.closePath();
          ctx.fill();
        }

        if (state.showCurrentLabels && state.showLabels) {
          const [lx, ly] = pts[Math.min(pts.length - 1, cur.labelIdx || 1)];
          if (lx > 30 && lx < W - 30 && ly > 16 && ly < H - 16) {
            ctx.font = '800 11px "Noto Sans TC", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 3.5;
            ctx.strokeStyle = 'rgba(4, 10, 22, 0.92)';
            ctx.strokeText(cur.name, lx, ly - 10);
            ctx.fillStyle = isWarm ? '#fecaca' : '#bae6fd';
            ctx.fillText(cur.name, lx, ly - 10);
          }
        }
      }
      ctx.restore();
    }

    // 10. Synoptic Weather Fronts (Cold / Warm / Stationary with textbook symbols!)
    if (state.showFronts && snap.caseMeta && snap.caseMeta.fronts) {
      for (const fr of snap.caseMeta.fronts) {
        this._drawWeatherFront(ctx, fr, W, H);
      }
    }

    return cache;
  }

  _drawWindBarbs(ctx, snap, level, W, H) {
    const b = this._bounds;
    const isZoomed = (b.lonMax - b.lonMin) < 120;
    const stepLon = isZoomed ? 5 : 15;
    const stepLat = isZoomed ? 5 : 12;

    ctx.save();
    ctx.strokeStyle = '#fef08a';
    ctx.fillStyle = '#fef08a';
    ctx.lineWidth = 1.3;

    for (let lat = Math.ceil(b.latMin / stepLat) * stepLat; lat <= b.latMax - 2; lat += stepLat) {
      for (let lon = Math.ceil(b.lonMin / stepLon) * stepLon; lon <= b.lonMax - 2; lon += stepLon) {
        const u = snap.sample(`u${level}`, lat, lon);
        const v = snap.sample(`v${level}`, lat, lon);
        if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
        const spdMs = Math.hypot(u, v);
        const knots = spdMs * 1.94384;
        const [x, y] = this._proj(lon, lat, W, H);

        if (knots < 2.5) {
          // Calm circle
          ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.stroke();
          continue;
        }

        // Shaft points TOWARD where wind comes FROM
        const ang = Math.atan2(v, -u); // canvas Y is down: +v (north) is -y, so vector from-which is (-u, +v)
        const shaftLen = isZoomed ? 20 : 16;
        // WMO convention: NH feathers point toward low pressure, i.e. on the right of the shaft when
        // looking from the station out along the shaft (a westerly gets feathers on its north side).
        // In the rotated frame local +y is that right-hand side; SH is mirrored.
        const side = lat >= 0 ? 1 : -1;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(shaftLen, 0);
        ctx.stroke();

        let rem = Math.round(knots / 5) * 5;
        let pos = shaftLen;

        // 50 kt pennants (triangles)
        while (rem >= 50 && pos > 4) {
          ctx.beginPath();
          ctx.moveTo(pos, 0);
          ctx.lineTo(pos - 3.5, side * 8);
          ctx.lineTo(pos - 6, 0);
          ctx.closePath();
          ctx.fill();
          pos -= 7;
          rem -= 50;
        }
        // 10 kt full barbs
        while (rem >= 10 && pos > 2) {
          ctx.beginPath();
          ctx.moveTo(pos, 0);
          ctx.lineTo(pos + 2, side * 7.5);
          ctx.stroke();
          pos -= 3.6;
          rem -= 10;
        }
        // 5 kt half barb
        if (rem >= 5 && pos > 1) {
          if (pos === shaftLen) pos -= 3.2;
          ctx.beginPath();
          ctx.moveTo(pos, 0);
          ctx.lineTo(pos + 1.2, side * 4.2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }

  _drawWeatherFront(ctx, fr, W, H) {
    const pts = fr.coords.map(([lat, lon]) => this._proj(lon, lat, W, H));
    if (pts.length < 2) return;

    ctx.save();
    ctx.lineWidth = 3;
    ctx.strokeStyle = fr.type === 'cold' ? '#3b82f6' : fr.type === 'warm' ? '#ef4444' : '#c084fc';
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();

    // Draw standard cold triangles / warm semicircles along segments
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 12) continue;
      const ux = dx / len;
      const uy = dy / len;
      // Normal pointing south/southeast (direction cold air pushes)
      const nx = -uy;
      const ny = ux;

      const steps = Math.max(1, Math.floor(len / 28));
      for (let s = 0; s < steps; s++) {
        const f = (s + 0.5) / steps;
        const cx = x0 + dx * f;
        const cy = y0 + dy * f;

        const drawColdTri = (sign) => {
          ctx.fillStyle = '#3b82f6';
          ctx.beginPath();
          ctx.moveTo(cx - ux * 5, cy - uy * 5);
          ctx.lineTo(cx + ux * 5, cy + uy * 5);
          ctx.lineTo(cx + nx * 9 * sign, cy + ny * 9 * sign);
          ctx.closePath();
          ctx.fill();
        };
        const drawWarmSemi = (sign) => {
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          const ang = Math.atan2(uy, ux);
          ctx.arc(cx, cy, 5.5, ang, ang + Math.PI, sign < 0);
          ctx.closePath();
          ctx.fill();
        };

        if (fr.type === 'cold') {
          drawColdTri(-1);
        } else if (fr.type === 'warm') {
          drawWarmSemi(1);
        } else {
          // Stationary: alternating cold triangle & warm semicircle on opposite sides
          if ((i + s) % 2 === 0) drawColdTri(-1);
          else drawWarmSemi(-1);
        }
      }
    }
    ctx.restore();
  }

  renderFrame(snap, state, dt) {
    const W = this.canvas.width;
    const H = this.canvas.height;
    if (!W || !H || !snap) return;

    const key = [
      state.ensoMode || 'off', // ENSO events share every other key value, so they must be part of the key
      // Snapshot id: rebuild only when the data actually changed (during playback the snapshot
      // refreshes at ~15 Hz, while monthFloat changes every frame)
      snap.id,
      state.dataMode,
      state.dataMode === 'case' ? state.activeCaseId : '',
      state.surfaceLayer,
      state.oceanMode,
      state.surfaceOpacity.toFixed(2),
      state.showClouds ? state.cloudOpacity.toFixed(2) : '0',
      state.showPrecipOverlay ? 1 : 0,
      state.showSurfaceIsobars ? 1 : 0,
      state.showHgt500 ? 1 : 0,
      state.showTemp500 ? 1 : 0,
      state.showWindBarbs ? state.windLevel : 0,
      state.showFronts ? 1 : 0,
      state.showSubsolar ? 1 : 0,
      state.showGridLines ? `${state.gridColor}:${state.gridBoldMode ? 1 : 0}:${state.gridDenseMode ? 1 : 0}:${(state.gridOpacity ?? 0.36).toFixed(2)}` : '0',
      state.showLabels ? 1 : 0,
      state.showOceanCurrents && state.showCurrentLabels ? 1 : 0,
      state.showSecondaryCurrents ? (state.showCurrentLabels ? 2 : 1) : 0,
      state.earthRotation ? 1 : 0,
      state.aquaplanet ? 1 : 0,
      this._bounds.lonMin,
      W, H,
    ].join('|');

    if (key !== this._staticKey || !this._staticCache) {
      this._staticCache = this._buildStaticBase(snap, state, W, H);
      this._staticKey = key;
    }

    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(this._staticCache, 0, 0);

    const flowSpd = (state.windSpeedScale || 1.0) * (state.simSpeedMult || 1.0);

    // Animated 2D Surface Ocean Currents (warm coral-red / cold sapphire-blue)
    if (state.showOceanCurrents && snap.sampleCurrent) {
      const b = this._bounds;
      const zoomFactor = (b.lonMax - b.lonMin) / 360;
      const adv = 1.65 * flowSpd * zoomFactor * Math.min(dt, 0.05) * 60;

      ctx.save();
      ctx.lineWidth = Math.max(1.8, W / 580);
      ctx.lineCap = 'round';

      for (let i = 0; i < this.oCount; i++) {
        this.oAge[i] += 1;
        if (this.oAge[i] > 70) this._respawnOcean(i, snap, false);

        const lat = this.oLat[i];
        const lon = this.oLon[i];
        if (!snap.isOcean(lat, lon)) {
          this._respawnOcean(i, snap, false);
          continue;
        }
        const { u, v } = snap.sampleCurrent(lat, lon);
        const spd = Number.isFinite(u) && Number.isFinite(v) ? Math.hypot(u, v) : NaN;
        if (!Number.isFinite(spd) || spd < 0.02) {
          this._respawnOcean(i, snap, false);
          continue;
        }

        const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
        const eff = adv * (0.55 + 0.45 * Math.min(1.6, spd / 0.25)) / Math.max(0.12, spd) * Math.min(0.42, spd);
        const nLat = lat + (v / spd) * eff;
        const nLon = lon + ((u / spd) * eff) / cosLat;
        const midLat = (lat + nLat) * 0.5;
        const midLon = (lon + nLon) * 0.5;
        const hitLand = nLat < b.latMin || nLat > b.latMax || nLon < b.lonMin || nLon > b.lonMax || !snap.isOcean(midLat, midLon) || !snap.isOcean(nLat, nLon);
        const nxt = hitLand ? { u: NaN } : snap.sampleCurrent(nLat, nLon);

        if (hitLand || !Number.isFinite(nxt.u)) {
          this._respawnOcean(i, snap, false);
          continue;
        }

        this.oLat[i] = nLat;
        this.oLon[i] = nLon;
        const tr = this.oTrail[i];
        tr.push([nLon, nLat]);
        if (tr.length > 10) tr.shift();

        if (tr.length >= 2) {
          const sst = snap.sample('sst', lat, lon);
          const zSST = snap.getZonalSST(lat);
          const [cr, cg, cb] = classifyOceanCurrentColor(lat, u, v, sst, zSST);
          const spdBoost = 0.48 + 0.52 * Math.min(1, spd / 0.28);
          const alpha = Math.min(0.92, (this.oAge[i] < 10 ? this.oAge[i] / 10 : this.oAge[i] > 58 ? (70 - this.oAge[i]) / 12 : 1) * 0.9 * spdBoost);
          ctx.strokeStyle = `rgba(${Math.round(cr * 255)},${Math.round(cg * 255)},${Math.round(cb * 255)},${alpha.toFixed(2)})`;
          ctx.beginPath();
          for (let k = 0; k < tr.length; k++) {
            const [px, py] = this._proj(tr[k][0], tr[k][1], W, H);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Animated 2D Wind Streamlines
    if (state.showWind) {
      const lv = state.windLevel;
      const maxSpd = lv === 250 ? 60 : lv === 500 ? 35 : 20;
      const b = this._bounds;
      const zoomFactor = (b.lonMax - b.lonMin) / 360;
      const adv = (lv === 250 ? 0.042 : lv === 500 ? 0.062 : 0.095) * flowSpd * zoomFactor * Math.min(dt, 0.05) * 60;

      ctx.save();
      ctx.lineWidth = Math.max(1.2, W / 900);
      ctx.lineCap = 'round';

      for (let i = 0; i < this.pCount; i++) {
        this.pAge[i] += Math.min(dt, 0.05) * 60; // lifetime in 60 Hz frames, independent of refresh rate
        if (this.pAge[i] > 58) this._respawn(i, false);

        const lat = this.pLat[i];
        const lon = this.pLon[i];
        const u = snap.sample(`u${lv}`, lat, lon);
        const v = snap.sample(`v${lv}`, lat, lon);
        const spd = Math.hypot(u, v);

        if (!Number.isFinite(spd) || spd < 0.1) {
          this._respawn(i, false);
          continue;
        }

        const cosLat = Math.max(0.22, Math.cos((lat * Math.PI) / 180));
        const nLat = lat + v * adv;
        const nLon = lon + (u * adv) / cosLat;

        if (nLat < b.latMin || nLat > b.latMax || nLon < b.lonMin || nLon > b.lonMax) {
          this._respawn(i, false);
          continue;
        }

        this.pLat[i] = nLat;
        this.pLon[i] = nLon;
        const tr = this.pTrail[i];
        tr.push([nLon, nLat]);
        if (tr.length > 9) tr.shift();

        if (tr.length >= 2) {
          const rgb = COLORMAPS.wind.sample(spd, maxSpd);
          const calmRef = lv === 250 ? 12.0 : lv === 500 ? 7.5 : 4.2;
          const spdT = Math.max(0, Math.min(1, (spd - 0.5) / calmRef));
          let speedAlpha = 0.16 + 0.84 * (spdT * spdT * (3 - 2 * spdT));
          // Ground above this pressure level (Tibet, Andes...): reanalysis wind is extrapolated, fade it
          if (lv >= 850) {
            const elev = snap.sample('elev', nLat, nLon);
            const z0 = lv === 1000 ? 1000 : 1500;
            const z1 = lv === 1000 ? 1600 : 2200;
            if (elev > z0) speedAlpha *= Math.max(0.06, 1 - (elev - z0) / (z1 - z0));
          }
          const alpha = Math.min(0.88, (this.pAge[i] < 8 ? this.pAge[i] / 8 : this.pAge[i] > 48 ? (58 - this.pAge[i]) / 10 : 1) * 0.85 * speedAlpha);
          ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(2)})`;
          ctx.beginPath();
          for (let k = 0; k < tr.length; k++) {
            const [px, py] = this._proj(tr[k][0], tr[k][1], W, H);
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Draw probe crosshair if active
    if (state.probePoint) {
      const { lat, lon } = state.probePoint;
      const b = this._bounds;
      if (lat >= b.latMin && lat <= b.latMax) {
        const [x, y] = this._proj(lon, lat, W, H);
        if (x >= 0 && x <= W) {
          ctx.save();
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.stroke();
          ctx.fillStyle = '#fde047';
          ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      }
    }
  }
}
