/**
 * 2D Scientific Charts:
 * 1) Meridional Vertical Cross-Section (90°S - 90°N x 1000 - 150 hPa):
 *    Zonal wind u (Jet Streams) background + real (v, -omega) overturning arrows + tropopause + cell labels
 * 2) Atmospheric Probe Annual 12-Month Climate Curve (T2m, SST, Precip, Seasonal Wind Arrows)
 * 3) Atmospheric Probe Vertical Wind Sounding Profile (1000 - 250 hPa)
 */
import { MONTH_NAMES } from './state.js';
import { formatWindDir } from './data-loader.js';

/**
 * Draw 2D Meridional Cross-Section on canvas.
 */
export function renderCrossSectionChart(canvas, csData, state) {
  if (!canvas || !csData) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 480;
  const cssH = canvas.clientHeight || 175;
  if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  const W = cssW;
  const H = cssH;
  ctx.clearRect(0, 0, W, H);

  const pad = { l: 42, r: 14, t: 22, b: 24 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;

  const { levels, lats, u, v, w } = csData;
  const nLev = levels.length; // 1000..150
  const nLat = lats.length;   // 90..-90 (note: we draw -90 on left, +90 on right!)

  const latToX = (lat) => pad.l + ((lat + 90) / 180) * pw;
  // Log-pressure vertical coordinate: 1000 hPa at bottom, 150 hPa at top
  const logPMax = Math.log(1000);
  const logPMin = Math.log(150);
  const pToY = (p) => pad.t + ((Math.log(p) - logPMin) / (logPMax - logPMin)) * ph;

  // 1. Background zonal wind (u) color cells: westerly jet = warm amber/magenta, easterly = cyan/blue
  for (let li = 0; li < nLev - 1; li++) {
    const y0 = pToY(levels[li + 1]);
    const y1 = pToY(levels[li]);
    for (let j = 0; j < nLat - 1; j++) {
      const latA = lats[j];
      const latB = lats[j + 1];
      const x0 = Math.min(latToX(latA), latToX(latB));
      const x1 = Math.max(latToX(latA), latToX(latB));
      const uVal = 0.25 * (u[li][j] + u[li][j + 1] + u[li + 1][j] + u[li + 1][j + 1]);

      let col;
      if (uVal >= 0) {
        const f = Math.min(1, uVal / 42);
        const r = Math.round(18 + f * 230);
        const g = Math.round(28 + Math.sin(f * Math.PI) * 145);
        const b = Math.round(52 + f * 85);
        col = `rgb(${r},${g},${b})`;
      } else {
        const f = Math.min(1, -uVal / 20);
        const r = Math.round(14 + f * 18);
        const g = Math.round(36 + f * 140);
        const b = Math.round(68 + f * 165);
        col = `rgb(${r},${g},${b})`;
      }
      ctx.fillStyle = col;
      ctx.fillRect(x0, y0, x1 - x0 + 0.7, y1 - y0 + 0.7);
    }
  }

  // 2. Tropopause curve (~16.5 km / 110-160 hPa in tropics down to ~9 km / 300 hPa at poles)
  ctx.save();
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  for (let lat = -90; lat <= 90; lat += 5) {
    const tropP = 165 + 150 * Math.pow(Math.sin((lat * Math.PI) / 180), 2);
    const x = latToX(lat);
    const y = pToY(tropP);
    if (lat === -90) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  // 3. Meridional Overturning Vectors (v horizontally, -omega vertically)
  ctx.save();
  for (let li = 0; li < nLev; li++) {
    const y = pToY(levels[li]);
    for (let j = 1; j < nLat - 1; j += 2) {
      const lat = lats[j];
      const x = latToX(lat);
      const vv = v[li][j];       // +v is northward (right!)
      const ww = -w[li][j];      // -omega is upward (canvas -y!)
      // Scale for visual clarity
      const dx = Math.max(-14, Math.min(14, vv * 3.2));
      const dy = Math.max(-13, Math.min(13, -ww * 240));
      const len = Math.hypot(dx, dy);
      if (len < 1.6) continue;

      ctx.strokeStyle = ww > 0.008 ? 'rgba(254, 202, 202, 0.9)' : ww < -0.008 ? 'rgba(186, 230, 253, 0.9)' : 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x - dx * 0.4, y - dy * 0.4);
      ctx.lineTo(x + dx * 0.6, y + dy * 0.6);
      ctx.stroke();

      // Tiny arrowhead
      const ang = Math.atan2(dy, dx);
      const hx = x + dx * 0.6;
      const hy = y + dy * 0.6;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx - 3.8 * Math.cos(ang - 0.55), hy - 3.8 * Math.sin(ang - 0.55));
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx - 3.8 * Math.cos(ang + 0.55), hy - 3.8 * Math.sin(ang + 0.55));
      ctx.stroke();
    }
  }
  ctx.restore();

  // 4. Jet Stream Core Labels (find max u > 24 m/s in NH and SH around 250-200 hPa)
  if (state.earthRotation) {
    const labelJet = (latMin, latMax) => {
      let bestU = 22, bestLat = 0, bestP = 250;
      for (let li = 4; li < nLev; li++) {
        for (let j = 0; j < nLat; j++) {
          if (lats[j] >= latMin && lats[j] <= latMax && u[li][j] > bestU) {
            bestU = u[li][j];
            bestLat = lats[j];
            bestP = levels[li];
          }
        }
      }
      if (bestU > 22) {
        const x = latToX(bestLat);
        const y = Math.max(pad.t + 16, pToY(bestP));
        ctx.font = '800 10px "Noto Sans TC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fef08a';
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 3;
        const txt = `噴流 ${Math.round(bestU)}m/s`;
        ctx.strokeText(txt, x, y);
        ctx.fillText(txt, x, y);
      }
    };
    labelJet(15, 65);
    labelJet(-65, -15);
  }

  // 5. Cell Labels across top
  ctx.font = '700 9.5px "Noto Sans TC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e2e8f0';
  if (!state.earthRotation) {
    ctx.fillText('南半球單胞', latToX(-45), 11);
    ctx.fillText('北半球單胞', latToX(45), 11);
  } else {
    ctx.fillText('極胞', latToX(-75), 11);
    ctx.fillText('費雷爾', latToX(-45), 11);
    ctx.fillText('哈德里', latToX(-15), 11);
    ctx.fillText('哈德里', latToX(15), 11);
    ctx.fillText('費雷爾', latToX(45), 11);
    ctx.fillText('極胞', latToX(75), 11);
  }

  // 6. Axes & Labels
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(pad.l, pad.t, pw, ph);

  ctx.font = '600 9.5px system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const p of [1000, 700, 500, 250, 150]) {
    const y = pToY(p);
    ctx.fillText(`${p}`, pad.l - 5, y);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const lat of [-90, -60, -30, 0, 30, 60, 90]) {
    const x = latToX(lat);
    ctx.fillText(lat === 0 ? '0°' : lat > 0 ? `${lat}°N` : `${-lat}°S`, x, H - pad.b + 5);
  }

  ctx.restore();
}

/**
 * Draw Probe Chart (Annual 12-Month Curve OR Vertical Sounding Profile).
 */
export function renderProbeChart(canvas, tab, annualSeries, verticalProfile, activeMonthFloat) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 300;
  const cssH = canvas.clientHeight || 128;
  if (canvas.width !== Math.floor(cssW * dpr) || canvas.height !== Math.floor(cssH * dpr)) {
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
  }

  ctx.save();
  ctx.scale(dpr, dpr);
  const W = cssW;
  const H = cssH;
  ctx.clearRect(0, 0, W, H);

  if (tab === 'annual') {
    const pad = { l: 30, r: 10, t: 16, b: 22 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;

    const temps = annualSeries.map((d) => d.t2m);
    const ssts = annualSeries.map((d) => d.sst).filter((v) => !Number.isNaN(v));
    const allT = temps.concat(ssts);
    const tMin = Math.floor((Math.min(...allT) - 3) / 5) * 5;
    const tMax = Math.ceil((Math.max(...allT) + 3) / 5) * 5;
    const tSpan = Math.max(10, tMax - tMin);

    const xOf = (m) => pad.l + (m / 11) * pw;
    const yOfT = (t) => pad.t + (1 - (t - tMin) / tSpan) * ph;

    // Grid lines
    ctx.strokeStyle = 'rgba(148,163,184,0.16)';
    ctx.lineWidth = 1;
    for (let k = 0; k <= 2; k++) {
      const tv = tMin + (tSpan * k) / 2;
      const y = yOfT(tv);
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(W - pad.r, y); ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 9px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(tv)}°`, pad.l - 4, y);
    }

    // Precipitation bars in background
    const maxP = Math.max(8, ...annualSeries.map((d) => d.precip || 0));
    ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
    for (let m = 0; m < 12; m++) {
      const p = annualSeries[m].precip || 0;
      const bh = (p / maxP) * (ph * 0.65);
      const bx = xOf(m) - 6;
      ctx.fillRect(bx, pad.t + ph - bh, 12, bh);
    }

    // Active month marker line
    const am = ((activeMonthFloat % 12) + 12) % 12;
    // Points sit at Jan..Dec (0..11); between Dec and Jan (11..12) keep the marker on the December edge
    const ax = pad.l + (Math.min(am, 11) / 11) * pw;
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.65)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(ax, pad.t); ctx.lineTo(ax, pad.t + ph); ctx.stroke();
    ctx.setLineDash([]);

    // SST Curve (if ocean)
    if (ssts.length >= 6) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      let started = false;
      for (let m = 0; m < 12; m++) {
        const s = annualSeries[m].sst;
        if (Number.isNaN(s)) continue;
        const x = xOf(m), y = yOfT(s);
        if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // T2m Curve
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let m = 0; m < 12; m++) {
      const x = xOf(m), y = yOfT(annualSeries[m].t2m);
      if (m === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Month labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const m of [0, 3, 6, 9, 11]) {
      ctx.fillText(MONTH_NAMES[m], xOf(m), pad.t + ph + 5);
    }

    // Mini legend
    ctx.textAlign = 'left';
    ctx.font = '700 9px "Noto Sans TC", sans-serif';
    ctx.fillStyle = '#fb923c'; ctx.fillText('— 氣溫', pad.l + 2, 3);
    if (ssts.length >= 6) {
      ctx.fillStyle = '#38bdf8'; ctx.fillText('— 海溫', pad.l + 48, 3);
    }
    ctx.fillStyle = 'rgba(56,189,248,0.75)'; ctx.fillText('█ 降水', pad.l + 96, 3);
  } else {
    // Vertical 4-Level Wind Profile (Sounding)
    const pad = { l: 58, r: 16, t: 12, b: 18 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const maxSpd = Math.max(25, ...verticalProfile.map((p) => p.spd));

    // Order top to bottom: 250, 500, 850, 1000
    const ordered = [...verticalProfile].reverse();
    const rowH = ph / ordered.length;
    const colors = ['#f472b6', '#fbbf24', '#34d399', '#38bdf8'];

    ordered.forEach((item, idx) => {
      const cy = pad.t + (idx + 0.5) * rowH;
      const bw = Math.max(4, (item.spd / maxSpd) * (pw - 76));

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${item.level} hPa`, pad.l - 6, cy);

      ctx.fillStyle = colors[idx];
      ctx.beginPath();
      ctx.roundRect(pad.l, cy - 7, bw, 14, 4);
      ctx.fill();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = '600 9.5px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`${item.spd.toFixed(1)} m/s ${formatWindDir(item.dirFrom)}`, pad.l + bw + 6, cy);
    });
  }

  ctx.restore();
}
