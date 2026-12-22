/**
 * Centralized reactive application state for the 3D Atmospheric Circulation Simulation.
 */

export const CAMERA_PRESETS = {
  global:          { name: '全球全景（東亞／太平洋）', lat: 20, lon: 120, dist: 3.15 },
  meridian:        { name: '三胞側面正視（赤道平視）', lat: 0,  lon: 30,  dist: 3.05 },
  cellZoomNH:      { name: '北半球三胞近景（0°–90°N）', lat: 34, lon: 32,  dist: 2.30 },
  eastAsia:        { name: '東亞與台灣（季風／梅雨）', lat: 25, lon: 121, dist: 1.88 },
  indianMonsoon:   { name: '南亞與印度洋（越赤道季風）', lat: 12, lon: 74,  dist: 2.15 },
  subtropicalBelt: { name: '北緯 30° 撒哈拉沙漠帶',    lat: 24, lon: 22,  dist: 2.25 },
  pacific:         { name: '太平洋赤道信風帶（ITCZ）', lat: 4,  lon: -165, dist: 2.65 },
  atlantic:        { name: '大西洋與歐洲盛行西風',     lat: 42, lon: -25, dist: 2.35 },
  arctic:          { name: '北極俯視（極胞與極渦）',   lat: 84, lon: 120, dist: 2.45 },
  antarctic:       { name: '南極俯視（南半球咆哮西風）', lat: -84, lon: 120, dist: 2.45 },
};

export const CITY_BOOKMARKS = [
  { id: 'yunlin',    name: '雲林',    lat: 23.7,  lon: 120.4, note: '緊鄰北回歸線・東亞冬夏季風反轉（對照同緯度撒哈拉）' },
  { id: 'sahara',    name: '撒哈拉',  lat: 23.0,  lon: 12.0,  note: '北回歸線副熱帶高壓下沉沙漠帶' },
  { id: 'singapore', name: '新加坡',  lat: 1.3,   lon: 103.8, note: '赤道 ITCZ 對流多雨帶・年溫差極小' },
  { id: 'mumbai',    name: '孟買',    lat: 19.1,  lon: 72.9,  note: '南亞印度季風冬乾夏暴雨典型區' },
  { id: 'tokyo',     name: '東京',    lat: 35.7,  lon: 139.7, note: '中緯度盛行西風與冬季高空噴射氣流核心' },
  { id: 'rome',      name: '羅馬',    lat: 41.9,  lon: 12.5,  note: '地中海型氣候（行星風帶季移：夏乾副高、冬雨西風）' },
  { id: 'london',    name: '倫敦',    lat: 51.5,  lon: -0.1,  note: '盛行西風與北大西洋暖流溫和調節' },
  { id: 'siberia',   name: '西伯利亞', lat: 60.0, lon: 105.0, note: '冬季蒙古／西伯利亞冷高壓源地' },
  { id: 'lima',      name: '利馬',    lat: -12.0, lon: -77.0, note: '秘魯寒流沿岸乾燥帶與湧升流代表' },
  { id: 'southpole', name: '南極點',  lat: -87.5, lon: 0.0,   note: '極地高壓冷下沉與最低對流層頂' },
];

export const WIND_LEVELS = {
  1000: { id: 1000, label: '地面 1000 hPa', alt: '地表 (~0.1 km)', radius: 1.008, color: '#38bdf8', desc: '信風、季風、盛行西風；受地表摩擦力影響，風向斜交等壓線。' },
  850:  { id: 850,  label: '低空 850 hPa',  alt: '~1.5 km',        radius: 1.024, color: '#34d399', desc: '脫離近地層摩擦，清楚展現西南季風水氣輸送與低空噴流。' },
  500:  { id: 500,  label: '中空 500 hPa',  alt: '~5.5 km',        radius: 1.044, color: '#fbbf24', desc: '中層西風波動（羅士比波槽脊）與副高脊線，主導天氣系統移向。' },
  250:  { id: 250,  label: '高空 250 hPa',  alt: '~10.5 km',       radius: 1.068, color: '#f472b6', desc: '副熱帶噴射氣流（Jet Stream）與哈德里胞高空反信風返回極地。' },
};

export const MONTH_NAMES = [
  '1月', '2月', '3月', '4月', '5月', '6月',
  '7月', '8月', '9月', '10月', '11月', '12月',
];

export function getSolarDeclination(monthFloat) {
  // Approximate solar declination in degrees for monthFloat in [0, 12) (0 = mid-Jan)
  // Winter solstice (~Dec 21) -> -23.44, Summer solstice (~Jun 21) -> +23.44
  const dayOfYear = (monthFloat * 30.4375 + 15) % 365.25;
  return -23.44 * Math.cos((2 * Math.PI / 365.25) * (dayOfYear + 10));
}

export function getSeasonLabel(monthFloat) {
  const m = ((Math.floor(monthFloat) % 12) + 12) % 12;
  if (m === 11 || m === 0 || m === 1) return '北半球冬季・南半球夏季';
  if (m >= 2 && m <= 4) return '北半球春季・南半球秋季';
  if (m >= 5 && m <= 7) return '北半球夏季・南半球冬季';
  return '北半球秋季・南半球春季';
}

export const defaultState = {
  // Pedagogy level: 'junior' (國中探索) | 'senior' (高中進階)
  eduLevel: 'senior',

  // View mode: '3d' | '2d' | 'compare'
  viewMode: '3d',
  map2dRegion: 'global', // 'global' | 'eastAsia'
  compareMode: 'jan_jul', // 'jan_jul' | 'rot_on_off' | 'real_aqua'

  // Time & Data source
  dataMode: 'monthly', // 'monthly' | 'case'
  monthFloat: 6.0, // 0 = Jan, 6 = Jul (starts in July to show dramatic monsoon & 5880 high!)
  playing: false,
  playSpeed: 0.45, // months per second
  activeCaseId: null, // 'cold_surge' | 'meiyu' | 'pacific_high' | 'typhoon'

  // Surface base layer: 'natural' | 't2m' | 'sst' | 'anomaly' | 'precip'
  surfaceLayer: 'natural',
  oceanMode: 'water', // 'water' (寫實海水) | 'bathymetry' (退去海水看海底地形) | 'dark' (簡約暗海)
  surfaceOpacity: 0.82,
  terrainExaggeration: 0.55,
  showSubsolar: true,
  showCoastlines: true,
  showGridLines: true,

  // Wind layers
  showWind: true,
  windLevel: 1000, // 1000 | 850 | 500 | 250
  showDualWind: false, // Simultaneously show 1000 hPa + 250 hPa in 3D
  windSpeedScale: 1.0,
  simSpeedMult: 1.0, // Quick playback multiplier (0.5x / 1x / 2x / 3x)
  showMonsoonOverlay: false,

  // Three-cell circulation & vertical flow
  showThreeCells: false,
  showCellShells: false, // 360° full-globe translucent three-cell atmospheric shells enveloping Earth
  shellAgreement: false, // advanced: shell opacity follows agreement with real 500 hPa vertical motion
  showPressureSystems: false, // local high/low circulation at real SLP centres (surface wind ring + vertical columns)
  cellMeridianMode: 'quad', // 'pacWest' (150E) | 'eastAsia' (120E) | 'pacific' (180) | 'atlantic' (30W) | 'quad' | 'custom'
  cellCustomLon: 150,
  quadBaseLon: 150, // Primary meridian of the 4-meridian ring -> [150E, 120W, 30W, 60E]
  cellTubeScale: 1.0,
  showVerticalFlow: false,
  showCrossSection: false,
  crossSectionMode: 'zonal', // 'zonal' | 'sector'

  // Advanced customizable styling (collapsed card)
  showLabels: true,       // Global shortcut (L) to hide/show all text labels
  gridColor: '#94a3b8',
  gridBoldMode: false,    // Bold/thick graticule mode for bright classroom projectors
  gridDenseMode: false,   // Dense 15° graticule (default 30° + tropics & polar circles)
  gridOpacity: 0.36,

  // Ocean Currents (NOAA/NCEP GODAS 5m Monthly Climatology)
  showOceanCurrents: false,
  showCurrentLabels: true,
  showSecondaryCurrents: false, // Seasonal East Asia / Taiwan secondary currents (China Coastal, Kuroshio Branch, Tsushima)

  // Clouds & Precipitation
  showClouds: false,
  cloudOpacity: 0.72,
  showPrecipOverlay: false,

  // Synoptic Weather Charts
  showSurfaceIsobars: false, // MSLP 4 hPa isobars + H/L centers
  showHgt500: false,         // 500 hPa geopotential height (60 gpm) + 5880 highlight + trough/ridge
  showTemp500: false,        // 500 hPa dashed isotherms
  showWindBarbs: false,      // Meteorological wind barbs (especially in 2D / Senior mode)
  showFronts: true,          // Fronts when synoptic case is loaded

  // Physics Experiments
  earthRotation: true, // true = 3-cell Coriolis, false = 1-cell non-rotating
  aquaplanet: false,   // false = real land-sea, true = zonal-mean water planet

  // Phase D1: Extratropical Cyclone & 3D Cold/Warm/Occluded Fronts
  showCyclone3D: false,
  cycloneStage: 0.5, // 0 = 初生, 0.5 = 成熟冷暖鋒, 1.0 = 囚錮期
  frontSectionMode: 'both', // 'both' | 'cold' | 'warm' | 'occluded'

  // Phase D2: ENSO (Real NOAA 2015-12 El Nino / 2010-12 La Nina) & 3D Pacific Walker Cell
  ensoMode: 'off', // 'off' | 'normal' | 'el_nino' | 'la_nina'

  // UI & Probe
  theme: 'dark',
  sidebarOpen: typeof window !== 'undefined' ? window.innerWidth > 1080 : true,
  probePoint: null, // { lat, lon, label? }
  probeChartTab: 'annual', // 'annual' | 'sounding'
  autoRotateGlobe: false,
};

class Store {
  constructor(initial) {
    this.state = { ...initial };
    this.listeners = new Set();
  }

  get() {
    return this.state;
  }

  set(patch) {
    const changed = [];
    for (const [k, v] of Object.entries(patch)) {
      if (this.state[k] !== v) {
        this.state[k] = v;
        changed.push(k);
      }
    }
    if (changed.length > 0) {
      for (const fn of this.listeners) {
        fn(this.state, changed);
      }
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  applyEduPreset(level) {
    if (level === 'junior') {
      this.set({
        eduLevel: 'junior',
        dataMode: 'monthly',
        activeCaseId: null,
        showWind: true,
        windLevel: 1000,
        showDualWind: false,
        showVerticalFlow: false,
        shellAgreement: false, // advanced (senior) mode only
        showCrossSection: false,
        showPrecipOverlay: false,
        showSurfaceIsobars: false,
        showHgt500: false,
        showTemp500: false,
        showWindBarbs: false,
        earthRotation: true,
        aquaplanet: false,
      });
    } else {
      this.set({
        eduLevel: 'senior',
        showWind: true,
        showSurfaceIsobars: true,
        showHgt500: false,
        showCrossSection: true,
      });
    }
  }
}

export const store = new Store(defaultState);
