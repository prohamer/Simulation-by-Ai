/**
 * L1 ~ L6 宇宙到太陽系 6 層級對數尺度定義
 * 採用對數尺度 logScale (0.0 ~ 6.0) 進行無縫層級過渡與透明度混合
 * 擴充接口：可於各層級新增 subLayers 或自訂標記
 */
export const SCALES = [
  {
    id: 'L1',
    level: 1,
    name: '宇宙大尺度結構',
    nameEn: 'Cosmic Web',
    subtitle: '絲狀星系團與宇宙空洞',
    logRange: [0.0, 1.0],
    defaultLog: 0.35,
    unit: '億光年',
    spanText: '約 930 億光年（可觀測宇宙）',
    cameraDist: 260,
    description:
      '星系並非均勻散落於空間中，而是在暗物質引力牽引下形成如蜘蛛網般的「宇宙網（Cosmic Web）」，包含超星系團絲狀結構與巨大的宇宙空洞。',
    layers: ['cosmicWeb', 'labels'],
  },
  {
    id: 'L2',
    level: 2,
    name: '銀河系與本地星系群',
    nameEn: 'Milky Way Galaxy',
    subtitle: '距銀心約 2.6 萬光年的獵戶座旋臂',
    logRange: [1.0, 2.0],
    defaultLog: 1.5,
    unit: '萬光年',
    spanText: '直徑約 10 萬光年',
    cameraDist: 140,
    description:
      '銀河系是一個直徑約 10 萬光年的棒旋星系，擁有數千億顆恆星。我們的太陽系位於獵戶座旋臂內側邊緣，距離銀河中心約 2.6 萬光年。',
    layers: ['galaxy', 'solarMarker', 'labels'],
  },
  {
    id: 'L3',
    level: 3,
    name: '太陽圈與歐特雲 / 古柏帶',
    nameEn: 'Heliosphere & Oort Cloud',
    subtitle: '太陽風邊界與冰凍彗星家園',
    logRange: [2.0, 3.0],
    defaultLog: 2.5,
    unit: 'AU',
    spanText: '數十至數萬 AU（約 1 光年）',
    cameraDist: 110,
    description:
      '海王星軌道之外是冰封天體聚集的「古柏帶」（約 30–50 AU，冥王星所在處）；更外圍則是包圍整個太陽系的球狀「歐特雲」，為長週期彗星的發源地。',
    layers: ['oortCloud', 'kuiperBelt', 'deepSky', 'constellations', 'labels'],
  },
  {
    id: 'L4',
    level: 4,
    name: '外太陽系 30 AU',
    nameEn: 'Outer Solar System',
    subtitle: '類木行星與 1 AU = 1 m 走廊尺標對照',
    logRange: [3.0, 4.0],
    defaultLog: 3.5,
    unit: 'AU',
    spanText: '半徑約 30 AU（海王星軌道）',
    cameraDist: 85,
    description:
      '外太陽系包含木星、土星、天王星與海王星四顆體積龐大的類木行星。若將日地距離 1 AU 縮小為 1 公尺，海王星就在走廊 30 公尺遠處，太陽直徑僅約 0.93 公分（一顆小玻璃珠）。',
    layers: ['solarSystem', 'orbits', 'scaleRuler', 'labels'],
  },
  {
    id: 'L5',
    level: 5,
    name: '內太陽系 1.5 AU 與小行星帶',
    nameEn: 'Inner Solar System',
    subtitle: '類地行星、地球家園與主小行星帶',
    logRange: [4.0, 5.0],
    defaultLog: 4.5,
    unit: 'AU',
    spanText: '半徑約 1.5–3.2 AU',
    cameraDist: 38,
    description:
      '內太陽系聚集了水星、金星、地球與火星四顆岩石組成的類地行星。火星（1.52 AU）與木星（5.20 AU）之間分布著主小行星帶。',
    layers: ['solarSystem', 'orbits', 'asteroidBelt', 'labels'],
  },
  {
    id: 'L6',
    level: 6,
    name: '行星特寫與衛星系統',
    nameEn: 'Planetary Close-Up',
    subtitle: '表面紋理、光環、衛星與內部圈層剖面',
    logRange: [5.0, 6.0],
    defaultLog: 5.5,
    unit: 'km',
    spanText: '行星半徑數千至數萬公里',
    cameraDist: 10,
    description:
      '近距離觀察各行星的物理檔案、表面重力換算、內部圈層結構（地核／地函／地殼或金屬氫層），以及歷代太空探測任務。',
    layers: ['solarSystem', 'moons', 'interiorCutaway', 'labels'],
  },
];

/**
 * 1 AU = 1 m 走廊尺度實驗室參考基準
 * 1 AU ≈ 149,597,870.7 km
 * 比例尺：1 : 1.496 × 10^11
 */
export const CORRIDOR_SCALE_REF = {
  auInMeters: 1.0,
  sunDiameterMm: 9.3, // 約一顆小玻璃珠 / 珍珠
  sunAnalogy: '一顆直徑約 9.3 mm 的小玻璃珠（或小珍珠）',
  earthDiameterMm: 0.085, // 約 0.085 mm（細沙／針尖大小）
  earthAnalogy: '一粒比極細微塵還小的 0.085 mm 沙粒（距太陽 1 公尺）',
  jupiterDiameterMm: 0.95, // 約 1 mm（胡椒粒 / 針頭）
  jupiterAnalogy: '一顆約 1 mm 的細胡椒粒（距太陽 5.2 公尺）',
  moonDistanceMm: 2.57, // 距地球約 2.57 mm
  moonAnalogy: '距離地球沙粒僅 2.57 mm 遠的微塵',
  neptuneDistanceM: 30.07,
  corridorNote: '在教室走廊拉開 30 公尺捲尺，就能親眼感受太陽系有多空曠！',
};

export function getScaleByLog(logValue) {
  const clamped = Math.max(0, Math.min(5.999, logValue));
  const idx = Math.floor(clamped);
  return SCALES[idx] || SCALES[0];
}
