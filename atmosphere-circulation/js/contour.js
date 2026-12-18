/**
 * Marching Squares global contour extractor (handles 0/360° longitude seam)
 * and synoptic High/Low pressure center detector.
 */

const NLAT = 73;
const NLON = 144;

// Marching Squares edge lookup table (cell corners: 0=TL, 1=TR, 2=BR, 3=BL)
// Edges: 0=Top(0-1), 1=Right(1-2), 2=Bottom(2-3), 3=Left(3-0)
const MS_TABLE = [
  [],
  [[3, 2]],
  [[2, 1]],
  [[3, 1]],
  [[0, 1]],
  [[3, 0], [1, 2]],
  [[0, 2]],
  [[3, 0]],
  [[3, 0]],
  [[0, 2]],
  [[0, 1], [3, 2]],
  [[0, 1]],
  [[3, 1]],
  [[2, 1]],
  [[3, 2]],
  [],
];

/**
 * Light 1-pass binomial spatial smooth to remove tiny grid jaggies on synoptic charts
 * while preserving real highs/lows and sharp frontal gradients.
 */
export function smoothField(src, passes = 1) {
  let cur = Float32Array.from(src);
  let nxt = new Float32Array(src.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < NLAT; j++) {
      const jm = Math.max(0, j - 1);
      const jp = Math.min(NLAT - 1, j + 1);
      const row = j * NLON;
      const rM = jm * NLON;
      const rP = jp * NLON;
      for (let i = 0; i < NLON; i++) {
        const im = (i - 1 + NLON) % NLON;
        const ip = (i + 1) % NLON;
        nxt[row + i] =
          (cur[row + i] * 4 +
            cur[row + im] +
            cur[row + ip] +
            cur[rM + i] +
            cur[rP + i]) * 0.125;
      }
    }
    const tmp = cur;
    cur = nxt;
    nxt = tmp;
  }
  return cur;
}

/**
 * Extract contour line segments for an array of target levels.
 * Returns array of { level, segments: [[lon1, lat1, lon2, lat2], ...], labels: [[lon, lat], ...] }
 */
export function extractContours(field, levels, smoothPasses = 1) {
  const data = smoothPasses > 0 ? smoothField(field, smoothPasses) : field;
  const results = [];

  for (const level of levels) {
    const segments = [];
    const labels = [];
    let segCounter = 0;

    // j from 1..NLAT-3 avoids pole singularities
    for (let j = 1; j < NLAT - 2; j++) {
      const lat0 = 90 - 2.5 * j;
      const lat1 = lat0 - 2.5;
      const r0 = j * NLON;
      const r1 = (j + 1) * NLON;

      for (let i = 0; i < NLON; i++) {
        const i1 = (i + 1) % NLON;
        const lon0 = 2.5 * i;
        const lon1 = lon0 + 2.5; // keep un-wrapped inside cell for clean segment interpolation

        const v0 = data[r0 + i];  // TL
        const v1 = data[r0 + i1]; // TR
        const v2 = data[r1 + i1]; // BR
        const v3 = data[r1 + i];  // BL

        let mask = 0;
        if (v0 >= level) mask |= 8;
        if (v1 >= level) mask |= 4;
        if (v2 >= level) mask |= 2;
        if (v3 >= level) mask |= 1;

        const pairs = MS_TABLE[mask];
        if (!pairs || pairs.length === 0) continue;

        const edgePt = (e) => {
          if (e === 0) {
            const t = (level - v0) / (v1 - v0 || 1e-6);
            return [lon0 + 2.5 * t, lat0];
          }
          if (e === 1) {
            const t = (level - v1) / (v2 - v1 || 1e-6);
            return [lon1, lat0 - 2.5 * t];
          }
          if (e === 2) {
            const t = (level - v3) / (v2 - v3 || 1e-6);
            return [lon0 + 2.5 * t, lat1];
          }
          const t = (level - v0) / (v3 - v0 || 1e-6);
          return [lon0, lat0 - 2.5 * t];
        };

        for (const [eA, eB] of pairs) {
          const pA = edgePt(eA);
          const pB = edgePt(eB);
          segments.push([pA[0], pA[1], pB[0], pB[1]]);
          segCounter++;
          if (segCounter % 48 === 24 && Math.abs(lat0) < 72) {
            labels.push([(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5]);
          }
        }
      }
    }

    if (segments.length > 0) {
      results.push({ level, segments, labels });
    }
  }

  return results;
}

/**
 * Detect prominent synoptic High (H) and Low (L) pressure centers on SLP field.
 * Applies spatial non-maximum suppression so markers remain clean and textbook-like.
 */
export function detectPressureCenters(slpField) {
  const data = smoothField(slpField, 2);
  const candidates = [];

  for (let j = 6; j < NLAT - 6; j++) {
    const lat = 90 - 2.5 * j;
    for (let i = 0; i < NLON; i++) {
      const v = data[j * NLON + i];
      let isMax = true;
      let isMin = true;

      // Check 5x5 neighborhood
      for (let dj = -2; dj <= 2 && (isMax || isMin); dj++) {
        const jj = j + dj;
        const r = jj * NLON;
        for (let di = -2; di <= 2; di++) {
          if (dj === 0 && di === 0) continue;
          const ii = (i + di + NLON) % NLON;
          const nv = data[r + ii];
          if (nv >= v) isMax = false;
          if (nv <= v) isMin = false;
        }
      }

      if (isMax && v >= 1014.5) {
        candidates.push({ type: 'H', lat, lon: 2.5 * i, value: v, strength: v - 1013 });
      } else if (isMin && v <= 1010.5) {
        candidates.push({ type: 'L', lat, lon: 2.5 * i, value: v, strength: 1013 - v });
      }
    }
  }

  candidates.sort((a, b) => b.strength - a.strength);

  const selected = [];
  let nhCount = 0;
  let shCount = 0;
  for (const c of candidates) {
    if (c.lat >= 0 && nhCount >= 14) continue;
    if (c.lat < 0 && shCount >= 12) continue;
    let tooClose = false;
    for (const s of selected) {
      const dLat = c.lat - s.lat;
      let dLon = Math.abs(c.lon - s.lon);
      if (dLon > 180) dLon = 360 - dLon;
      const cosLat = Math.cos(((c.lat + s.lat) * 0.5 * Math.PI) / 180);
      const dist = Math.hypot(dLat, dLon * cosLat);
      if (dist < 17) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      c.name = nameSemiPermanentCenter(c.type, c.lat, c.lon);
      selected.push(c);
      if (c.lat >= 0) nhCount++;
      else shCount++;
    }
    if (selected.length >= 26) break;
  }

  return selected;
}

function nameSemiPermanentCenter(type, lat, lon) {
  const lon180 = lon > 180 ? lon - 360 : lon;
  if (type === 'H') {
    if (lat > 38 && lon180 > 65 && lon180 < 130) return '蒙古冷高壓';
    if (lat > 18 && lat < 44 && (lon180 > 130 || lon180 < -125)) return '太平洋高壓';
    if (lat > 20 && lat < 45 && lon180 > -60 && lon180 < -5) return '亞速爾高壓';
    if (lat < -18 && lat > -45 && lon180 > 55 && lon180 < 135) return '南印度洋高壓';
    if (lat < -18 && lat > -45 && lon180 > -140 && lon180 < -75) return '南太平洋高壓';
    if (lat < -18 && lat > -45 && lon180 > -45 && lon180 < 10) return '南大西洋高壓';
  } else {
    if (lat > 42 && (lon180 > 145 || lon180 < -140)) return '阿留申低壓';
    if (lat > 48 && lon180 > -55 && lon180 < 5) return '冰島低壓';
    if (lat > 15 && lat < 40 && lon180 > 55 && lon180 < 115) return '亞洲熱低壓';
  }
  return '';
}

/**
 * Detect 500 hPa Ridge (R) and Trough (T) wave features in mid-latitudes (25N-60N, 25S-60S)
 * by comparing H500 against its zonal average at each latitude.
 */
export function detectTroughsAndRidges(hgt500Field) {
  const data = smoothField(hgt500Field, 2);
  const markers = [];

  // Compute zonal mean
  const zMean = new Float32Array(NLAT);
  for (let j = 0; j < NLAT; j++) {
    let s = 0;
    for (let i = 0; i < NLON; i++) s += data[j * NLON + i];
    zMean[j] = s / NLON;
  }

  const candidates = [];
  for (let j = 10; j < NLAT - 10; j++) {
    const lat = 90 - 2.5 * j;
    if (Math.abs(lat) < 22 || Math.abs(lat) > 62) continue;
    for (let i = 0; i < NLON; i++) {
      const anom = data[j * NLON + i] - zMean[j];
      if (Math.abs(anom) < 75) continue;

      let isExt = true;
      for (let dj = -3; dj <= 3 && isExt; dj++) {
        for (let di = -3; di <= 3; di++) {
          if (dj === 0 && di === 0) continue;
          const jj = j + dj;
          const ii = (i + di + NLON) % NLON;
          const na = data[jj * NLON + ii] - zMean[jj];
          if (anom > 0 && na > anom) isExt = false;
          if (anom < 0 && na < anom) isExt = false;
        }
      }
      if (isExt) {
        candidates.push({
          type: anom > 0 ? 'R' : 'T',
          lat,
          lon: 2.5 * i,
          anom,
          hgt: data[j * NLON + i],
        });
      }
    }
  }

  candidates.sort((a, b) => Math.abs(b.anom) - Math.abs(a.anom));
  for (const c of candidates) {
    let ok = true;
    for (const m of markers) {
      let dLon = Math.abs(c.lon - m.lon);
      if (dLon > 180) dLon = 360 - dLon;
      if (Math.hypot(c.lat - m.lat, dLon * 0.7) < 30) {
        ok = false;
        break;
      }
    }
    if (ok) markers.push(c);
    if (markers.length >= 10) break;
  }
  return markers;
}
