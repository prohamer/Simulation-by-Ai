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

    // 2D animated wind particles
    this.pCount = 750;
    this.pLat = new Float32Array(this.pCount);
    this.pLon = new Float32Array(this.pCount);
    this.pAge = new Float32Array(this.pCount);
    this.pTrail = [];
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
    const cache = document.createElement('canvas');
    cache.width = W;
    cache.height = H;
    const ctx = cache.getContext('2d');
    const b = this._bounds;

    // 1. Background ocean fill
    ctx.fillStyle = '#081529';
    ctx.fillRect(0, 0, W, H);

    // 2. Render thermal / SST / anomaly / precip heatmap via offscreen pixel buffer
    const ow = this._offCanvas.width;
    const oh = this._offCanvas.height;
    const imgData = this._offCtx.createImageData(ow, oh);
    const px = imgData.data;

    const mode = state.surfaceLayer;
    const cm = COLORMAPS[mode];
    const hasData = mode !== 'natural' && Boolean(cm);

    for (let y = 0; y < oh; y++) {
      const lat = b.latMax - ((y + 0.5) / oh) * (b.latMax - b.latMin);
      for (let x = 0; x < ow; x++) {
        const lon = b.lonMin + ((x + 0.5) / ow) * (b.lonMax - b.lonMin);
        const off = (y * ow + x) * 4;
        let r = 14, g = 34, bl = 64, a = 255;

        if (hasData) {
          const v = snap.sample(mode, lat, lon);
          if (!Number.isNaN(v)) {
            const rgb = cm.sample(v);
            r = Math.round(r * (1 - state.surfaceOpacity) + rgb[0] * state.surfaceOpacity);
            g = Math.round(g * (1 - state.surfaceOpacity) + rgb[1] * state.surfaceOpacity);
            bl = Math.round(bl * (1 - state.surfaceOpacity) + rgb[2] * state.surfaceOpacity);
          } else {
            // Land masked (e.g. SST mode)
            r = 34; g = 46; bl = 58;
          }
        } else if (!state.aquaplanet) {
          const elev = snap.sample('elev', lat, lon);
          if (elev > 25) {
            const f = Math.min(1, elev / 4000);
            r = Math.round(38 + f * 95);
            g = Math.round(68 + f * 75);
            bl = Math.round(52 + f * 65);
          }
        }

        // Cloud cover veil
        if (state.showClouds) {
          const cov = snap.sample('cloud', lat, lon);
          if (cov > 32) {
            const cf = Math.min(0.75, ((cov - 32) / 68) * state.cloudOpacity * 0.72);
            r = Math.round(r * (1 - cf) + 245 * cf);
            g = Math.round(g * (1 - cf) + 250 * cf);
            bl = Math.round(bl * (1 - cf) + 255 * cf);
          }
        }

        // Optional precip rain highlight
        if (state.showPrecipOverlay) {
          const pr = snap.sample('precip', lat, lon);
          if (pr > 3.0) {
            const pf = Math.min(0.65, ((pr - 3.0) / 10) * 0.65);
            const prgb = COLORMAPS.precip.sample(pr);
            r = Math.round(r * (1 - pf) + prgb[0] * pf);
            g = Math.round(g * (1 - pf) + prgb[1] * pf);
            bl = Math.round(bl * (1 - pf) + prgb[2] * pf);
          }
        }

        px[off] = r; px[off + 1] = g; px[off + 2] = bl; px[off + 3] = a;
      }
    }

    this._offCtx.putImageData(imgData, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._offCanvas, 0, 0, W, H);

    // 3. Lat/Lon Graticule
    if (state.showGridLines) {
      ctx.save();
      ctx.lineWidth = 1;
      const latStep = b.latMax - b.latMin < 70 ? 10 : 30;
      const lonStep = b.lonMax - b.lonMin < 110 ? 10 : 30;

      for (let lat = -60; lat <= 60; lat += latStep) {
        if (lat < b.latMin || lat > b.latMax) continue;
        const [, y] = this._proj(b.lonMin, lat, W, H);
        ctx.strokeStyle = lat === 0 ? 'rgba(56,189,248,0.55)' : 'rgba(148,163,184,0.22)';
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        ctx.fillStyle = 'rgba(203,213,225,0.68)';
        ctx.font = '600 10px system-ui, sans-serif';
        ctx.fillText(lat === 0 ? '0°' : lat > 0 ? `${lat}°N` : `${-lat}°S`, 6, y - 3);
      }

      const startLon = Math.ceil(b.lonMin / lonStep) * lonStep;
      for (let lon = startLon; lon <= b.lonMax; lon += lonStep) {
        const [x] = this._proj(lon, 0, W, H);
        ctx.strokeStyle = 'rgba(148,163,184,0.18)';
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
        let dispLon = lon;
        if (dispLon > 180) dispLon -= 360;
        const lbl = dispLon === 0 ? '0°' : dispLon === 180 || dispLon === -180 ? '180°' : dispLon > 0 ? `${dispLon}°E` : `${-dispLon}°W`;
        ctx.fillStyle = 'rgba(203,213,225,0.62)';
        ctx.font = '600 10px system-ui, sans-serif';
        ctx.fillText(lbl, x + 3, H - 6);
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

        if (isBold) {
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
      const centers = detectPressureCenters(snap.fields.slp);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const ct of centers) {
        if (ct.lat < b.latMin + 2 || ct.lat > b.latMax - 2) continue;
        const [x, y] = this._proj(ct.lon, ct.lat, W, H);
        if (x < 18 || x > W - 18) continue;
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

        if (is5880 || c.level % 120 === 0) {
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
      const trs = detectTroughsAndRidges(snap.fields.hgt500);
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

    // 9. Synoptic Weather Fronts (Cold / Warm / Stationary with textbook symbols!)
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
        const side = lat >= 0 ? -1 : 1; // NH barbs on left of shaft facing wind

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
      state.dataMode,
      state.dataMode === 'case' ? state.activeCaseId : state.monthFloat.toFixed(2),
      state.surfaceLayer,
      state.surfaceOpacity.toFixed(2),
      state.showClouds ? state.cloudOpacity.toFixed(2) : '0',
      state.showPrecipOverlay ? 1 : 0,
      state.showSurfaceIsobars ? 1 : 0,
      state.showHgt500 ? 1 : 0,
      state.showTemp500 ? 1 : 0,
      state.showWindBarbs ? state.windLevel : 0,
      state.showFronts ? 1 : 0,
      state.showSubsolar ? 1 : 0,
      state.showGridLines ? 1 : 0,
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

    // Animated 2D Wind Streamlines
    if (state.showWind) {
      const lv = state.windLevel;
      const maxSpd = lv === 250 ? 60 : lv === 500 ? 35 : 20;
      const b = this._bounds;
      const zoomFactor = (b.lonMax - b.lonMin) / 360;
      const adv = (lv === 250 ? 0.042 : lv === 500 ? 0.062 : 0.095) * zoomFactor * Math.min(dt, 0.05) * 60;

      ctx.save();
      ctx.lineWidth = Math.max(1.2, W / 900);
      ctx.lineCap = 'round';

      for (let i = 0; i < this.pCount; i++) {
        this.pAge[i] += 1;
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
          const speedAlpha = 0.16 + 0.84 * (spdT * spdT * (3 - 2 * spdT));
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
