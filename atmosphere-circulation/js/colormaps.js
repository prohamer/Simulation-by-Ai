/**
 * Scientific colormaps and calibrated color-bar legend rendering.
 */

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sampleStops(stops, t) {
  const tc = Math.max(0, Math.min(1, t));
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (tc >= a[0] && tc <= b[0]) {
      const f = (tc - a[0]) / (b[0] - a[0] || 1);
      return [
        Math.round(lerp(a[1], b[1], f)),
        Math.round(lerp(a[2], b[2], f)),
        Math.round(lerp(a[3], b[3], f)),
      ];
    }
  }
  const last = stops[stops.length - 1];
  return [last[1], last[2], last[3]];
}

// Air Temperature T2m (-40°C to +40°C)
const T2M_STOPS = [
  [0.00,  38,  20,  96], // -40°C deep violet
  [0.18,  30,  78, 178], // -25°C polar blue
  [0.36,  38, 160, 226], // -11°C cold cyan-blue
  [0.50, 128, 220, 210], //   0°C freezing aqua
  [0.62, 166, 224, 118], //  10°C mild green
  [0.75, 248, 220,  86], //  20°C warm yellow
  [0.88, 244, 124,  48], //  30°C hot orange
  [1.00, 184,  24,  38], //  40°C scorching crimson
];

// Sea Surface Temperature SST (-2°C to +32°C)
const SST_STOPS = [
  [0.00,  16,  32,  98], // -2°C
  [0.20,  22,  92, 178], //  5°C
  [0.42,  28, 168, 206], // 12°C
  [0.62,  76, 208, 158], // 19°C
  [0.78, 242, 214,  82], // 24.5°C
  [0.91, 242, 122,  46], // 29°C
  [1.00, 186,  24,  44], // 32°C
];

// Land-Sea Zonal Temperature Anomaly (-18°C to +18°C)
const ANOMALY_STOPS = [
  [0.00,  18,  52, 168], // -18°C
  [0.25,  56, 148, 232], //  -9°C
  [0.45, 198, 228, 244], //  -1.8°C
  [0.50, 238, 240, 244], //   0°C
  [0.55, 248, 220, 198], //  +1.8°C
  [0.75, 242, 122,  66], //  +9°C
  [1.00, 176,  20,  36], // +18°C
];

// Precipitation (0 to 14 mm/day)
const PRECIP_STOPS = [
  [0.00,  18,  28,  48],
  [0.12,  32,  78, 134],
  [0.32,  42, 156, 206],
  [0.55,  58, 214, 158],
  [0.78, 244, 214,  68],
  [1.00, 236,  72,  78],
];

// Vertical Velocity omega (-0.10 to +0.10 Pa/s; negative = rising warm, positive = sinking cool)
const OMEGA_STOPS = [
  [0.00, 244,  76,  52], // strong rising (-0.10)
  [0.32, 248, 172,  74], // mild rising
  [0.50,  30,  41,  59], // neutral
  [0.68,  72, 176, 236], // mild sinking
  [1.00,  56,  82, 220], // strong sinking (+0.10)
];

// Wind speed color (0 to 65 m/s)
const WIND_STOPS = [
  [0.00, 148, 216, 255],
  [0.22,  78, 226, 210],
  [0.45, 250, 226,  92],
  [0.72, 252, 132,  64],
  [1.00, 244,  78, 168],
];
const WIND_LUT = Array.from({ length: 256 }, (_, k) => sampleStops(WIND_STOPS, k / 255));


export const COLORMAPS = {
  t2m: {
    label: '近地面氣溫（約離地 40 m）',
    unit: '°C',
    min: -40,
    max: 40,
    ticks: [-40, -20, 0, 20, 40],
    stops: T2M_STOPS,
    sample(v) { return sampleStops(T2M_STOPS, (v + 40) / 80); },
  },
  sst: {
    label: '海表溫度 (SST)',
    unit: '°C',
    min: -2,
    max: 32,
    ticks: [0, 10, 20, 28, 32],
    stops: SST_STOPS,
    sample(v) { return sampleStops(SST_STOPS, (v + 2) / 34); },
  },
  anomaly: {
    label: '同緯度陸海溫差（距平）',
    unit: '°C',
    min: -18,
    max: 18,
    ticks: [-18, -9, 0, '+9', '+18'],
    stops: ANOMALY_STOPS,
    sample(v) { return sampleStops(ANOMALY_STOPS, (v + 18) / 36); },
  },
  precip: {
    label: '月平均降水量',
    unit: 'mm/日',
    min: 0,
    max: 14,
    ticks: [0, 3, 6, 10, 14],
    stops: PRECIP_STOPS,
    sample(v) { return sampleStops(PRECIP_STOPS, v / 14); },
  },
  omega500: {
    label: '500 hPa 垂直氣流 (上升← →下沉)',
    unit: 'Pa/s',
    min: -0.08,
    max: 0.08,
    ticks: ['強上升', '上升', '0', '下沉', '強下沉'],
    stops: OMEGA_STOPS,
    sample(v) { return sampleStops(OMEGA_STOPS, (v + 0.08) / 0.16); },
  },
  wind: {
    label: '風速',
    unit: 'm/s',
    min: 0,
    max: 60,
    ticks: [0, 15, 30, 45, 60],
    stops: WIND_STOPS,
    // Called for every wind particle every frame: use a 256-step lookup table (read-only entries)
    sample(v, maxSpd = 60) {
      const t = v / maxSpd;
      const k = t <= 0 ? 0 : t >= 1 ? 255 : Math.round(t * 255);
      return WIND_LUT[k];
    },
  },
};

export function renderColorbarGradient(canvas, colormapKey) {
  const cm = COLORMAPS[colormapKey];
  if (!cm || !canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  for (const s of cm.stops) {
    grad.addColorStop(s[0], `rgb(${s[1]},${s[2]},${s[3]})`);
  }
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}
