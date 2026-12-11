/* ==========================================================================
   物質比熱資料庫（對應課本表 5-1 與常見固體）與溫度色階工具
   ========================================================================== */

(function (global) {
  'use strict';

  const MATERIALS = {
    water: {
      id: 'water',
      name: '水',
      S: 1.0,
      phase: 'liquid',
      boilPoint: 100,
      conductivity: 0.7,
      tint: '#38bdf8',
      desc: '比熱最大，升溫與降溫皆慢'
    },
    seawater: {
      id: 'seawater',
      name: '海水',
      S: 0.93,
      phase: 'liquid',
      boilPoint: 100.5,
      conductivity: 0.7,
      tint: '#0ea5e9',
      desc: '比熱大，具調節沿海氣溫功能'
    },
    glycerol: {
      id: 'glycerol',
      name: '甘油',
      S: 0.58,
      phase: 'liquid',
      boilPoint: 290,
      conductivity: 0.55,
      tint: '#fbbf24',
      desc: '課本實驗 5·2 對照液體，升溫比水快'
    },
    sand: {
      id: 'sand',
      name: '沙',
      S: 0.2,
      phase: 'granular',
      boilPoint: Infinity,
      conductivity: 0.45,
      tint: '#d6b37c',
      desc: '比熱小，白天升溫快、夜晚降溫快'
    },
    glass: {
      id: 'glass',
      name: '玻璃',
      S: 0.2,
      phase: 'solid',
      boilPoint: Infinity,
      conductivity: 0.55,
      tint: '#94a3b8',
      desc: '常見非金屬固體，比熱約 0.2'
    },
    aluminum: {
      id: 'aluminum',
      name: '鋁',
      S: 0.215,
      phase: 'solid',
      boilPoint: Infinity,
      conductivity: 1.25,
      tint: '#cbd5e1',
      desc: '輕金屬，比熱在常見金屬中較大'
    },
    steel: {
      id: 'steel',
      name: '不鏽鋼',
      S: 0.12,
      phase: 'solid',
      boilPoint: Infinity,
      conductivity: 0.95,
      tint: '#9ca3af',
      desc: '課本暖身操不鏽鋼冰塊材質'
    },
    iron: {
      id: 'iron',
      name: '鐵',
      S: 0.107,
      phase: 'solid',
      boilPoint: Infinity,
      conductivity: 1.1,
      tint: '#64748b',
      desc: '課本表 5-1 常見金屬，比熱 0.107'
    },
    copper: {
      id: 'copper',
      name: '銅',
      S: 0.092,
      phase: 'solid',
      boilPoint: Infinity,
      conductivity: 1.4,
      tint: '#d97706',
      desc: '導熱快、比熱極小的金屬'
    }
  };

  const SOLID_LIST = ['iron', 'steel', 'copper', 'aluminum', 'glass'];
  const LIQUID_LIST = ['water', 'glycerol', 'seawater'];
  const EXP52_LIST = ['water', 'glycerol', 'seawater', 'sand', 'iron'];

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  /**
   * 將溫度 (°C) 映射為直覺熱感顏色：
   * 0°C 冰藍 -> 20°C 藍 -> 50°C 翡翠綠 (呼應圖 5-6 平衡色) -> 75°C 橘 -> 95°C+ 紅
   */
  function tempToRGB(temp) {
    const stops = [
      { t: -10, r: 56,  g: 189, b: 248 },
      { t: 10,  r: 37,  g: 150, b: 235 },
      { t: 25,  r: 14,  g: 165, b: 233 },
      { t: 50,  r: 34,  g: 197, b: 94  },
      { t: 72,  r: 249, g: 115, b: 22  },
      { t: 95,  r: 239, g: 68,  b: 68  },
      { t: 120, r: 185, g: 28,  b: 28  }
    ];
    const tc = clamp(temp, stops[0].t, stops[stops.length - 1].t);
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (tc >= a.t && tc <= b.t) {
        const f = (tc - a.t) / (b.t - a.t);
        return {
          r: Math.round(lerp(a.r, b.r, f)),
          g: Math.round(lerp(a.g, b.g, f)),
          b: Math.round(lerp(a.b, b.b, f))
        };
      }
    }
    return { r: 239, g: 68, b: 68 };
  }

  function tempToColor(temp, alpha) {
    const { r, g, b } = tempToRGB(temp);
    if (alpha === undefined) {
      return `rgb(${r}, ${g}, ${b})`;
    }
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  global.HeatMaterials = {
    MATERIALS,
    SOLID_LIST,
    LIQUID_LIST,
    EXP52_LIST,
    tempToRGB,
    tempToColor,
    clamp,
    lerp
  };
})(window);
