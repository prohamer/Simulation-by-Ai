/* ==========================================================================
   模擬狀態管理與快速預設情境
   ========================================================================== */

(function (global) {
  'use strict';

  const { MATERIALS } = global.HeatMaterials;

  function createSolidContactState() {
    return {
      layout: 'vertical', // 'vertical' | 'horizontal'
      insulated: true,
      isContact: false,
      contactAnim: 0, // 0 = 分開, 1 = 緊密接觸
      running: false,
      paused: false,
      reachedEq: false,
      eqReachedAt: null,
      time: 0, // 模擬經過時間（分）
      heatTransferred: 0, // cal
      eqTempTheory: 50,
      blockA: {
        material: 'iron',
        mass: 200,
        initTemp: 80,
        temp: 80,
        dragOffsetX: 0,
        dragOffsetY: 0
      },
      blockB: {
        material: 'iron',
        mass: 200,
        initTemp: 20,
        temp: 20
      },
      history: [{ t: 0, tA: 80, tB: 20, isContact: false, contactAnim: 0, heat: 0 }]
    };
  }

  function createMixState() {
    return {
      submode: 'solid-liquid', // 'solid-liquid' | 'liquid-mix'
      started: false,
      animProgress: 0, // 0 -> 1 倒入動畫（液體混合用）
      running: false,
      paused: false,
      reachedEq: false,
      eqReachedAt: null,
      time: 0,
      heatTransferred: 0,
      eqTempTheory: 79.3,
      // 子模式 A：1~3 個固體投入液體
      liquid: {
        material: 'water',
        mass: 250,
        initTemp: 85,
        temp: 85
      },
      solidCount: 1, // 1 | 2 | 3
      solids: [
        { label: '固體 1', color: '#2563eb', material: 'steel', mass: 150, initTemp: 0, temp: 0, dropped: false, animProgress: 0 },
        { label: '固體 2', color: '#10b981', material: 'iron', mass: 100, initTemp: 0, temp: 0, dropped: false, animProgress: 0 },
        { label: '固體 3', color: '#a855f7', material: 'copper', mass: 100, initTemp: 0, temp: 0, dropped: false, animProgress: 0 }
      ],
      // 子模式 B：外杯＋內杯隔水熱平衡（不混合；cups[0]=下方外杯，cups[1..2]=上方內杯）
      cupCount: 3,
      cups: [
        { label: '外杯', color: '#ef4444', mass: 225, initTemp: 80, temp: 80, dropped: true, animProgress: 1 },
        { label: '內杯 1', color: '#3b82f6', mass: 50, initTemp: 10, temp: 10, dropped: false, animProgress: 0 },
        { label: '內杯 2', color: '#10b981', mass: 50, initTemp: 20, temp: 20, dropped: false, animProgress: 0 }
      ],
      history: []
    };
  }

  function createBeakerObj(label, material, mass, initTemp, color) {
    return {
      label,
      material,
      mass,
      initTemp,
      temp: initTemp,
      isBoiling: false,
      heatAbsorbed: 0,
      color,
      records: [{ min: 0, temp: initTemp, dT: 0 }]
    };
  }

  function createSpecificHeatState() {
    return {
      beakerCount: 1, // 1 | 2
      power: 500, // cal/min (100g 水每分上升 5°C，5 分鐘 ΔT=25°C)
      initTemp: 25,
      stirring: true,
      heating: false,
      finished: false,
      time: 0,
      maxTime: 5.0,
      yAxisMode: 'deltaT', // 'deltaT' | 'temp'
      beakers: [
        createBeakerObj('100g 水', 'water', 100, 25, '#2563eb'),
        createBeakerObj('100g 甘油', 'glycerol', 100, 25, '#10b981')
      ],
      history: [{ t: 0, dT0: 0, t0: 25, dT1: 0, t1: 25 }],
      savedCurves: [] // [{ name, color, points: [{t, dT, temp}] }]
    };
  }

  const state = {
    scenario: 'solid-contact', // 'solid-contact' | 'mix-equilibrium' | 'specific-heat'
    theme: 'dark',
    viewMode: 'macro', // 'macro' | 'micro'
    speed: 1,
    showHeatArrows: true,
    showTempLabels: true,
    animClock: 0,
    dragging: null,
    inspectTime: null, // 點擊曲線檢視特定時間點快照（null = 即時模式）
    hideTheoryLine: false, // 任務卡線索鎖定：隱藏理論平衡虛線

    s1: createSolidContactState(),
    s2: createMixState(),
    s3: createSpecificHeatState()
  };

  function computeS1Theory(s1) {
    const cA = s1.blockA.mass * MATERIALS[s1.blockA.material].S;
    const cB = s1.blockB.mass * MATERIALS[s1.blockB.material].S;
    return (cA * s1.blockA.initTemp + cB * s1.blockB.initTemp) / (cA + cB);
  }

  function computeS2Theory(s2) {
    if (s2.submode === 'solid-liquid') {
      const cL = s2.liquid.mass * MATERIALS[s2.liquid.material].S;
      let num = cL * s2.liquid.initTemp;
      let den = cL;
      for (let i = 0; i < s2.solidCount; i++) {
        const sol = s2.solids[i];
        const cS = sol.mass * MATERIALS[sol.material].S;
        num += cS * sol.initTemp;
        den += cS;
      }
      return num / den;
    } else {
      let num = 0;
      let den = 0;
      for (let i = 0; i < s2.cupCount; i++) {
        num += s2.cups[i].mass * s2.cups[i].initTemp;
        den += s2.cups[i].mass;
      }
      return num / den;
    }
  }

  function resetS1() {
    const s1 = state.s1;
    state.inspectTime = null;
    s1.isContact = false;
    s1.contactAnim = 0;
    s1.running = false;
    s1.paused = false;
    s1.reachedEq = false;
    s1.time = 0;
    s1.heatTransferred = 0;
    s1.blockA.temp = s1.blockA.initTemp;
    s1.blockB.temp = s1.blockB.initTemp;
    s1.blockA.dragOffsetX = 0;
    s1.blockA.dragOffsetY = 0;
    s1.eqTempTheory = computeS1Theory(s1);
    s1.history = [{ t: 0, tA: s1.blockA.initTemp, tB: s1.blockB.initTemp, isContact: false, contactAnim: 0, heat: 0 }];
  }

  function resetS2() {
    const s2 = state.s2;
    state.inspectTime = null;
    s2.started = false;
    s2.animProgress = 0;
    s2.running = false;
    s2.paused = false;
    s2.reachedEq = false;
    s2.eqReachedAt = null;
    s2.time = 0;
    s2.heatTransferred = 0;
    s2.liquid.temp = s2.liquid.initTemp;
    for (let i = 0; i < s2.solids.length; i++) {
      s2.solids[i].temp = s2.solids[i].initTemp;
      s2.solids[i].dropped = false;
      s2.solids[i].animProgress = 0;
    }
    for (let i = 0; i < s2.cups.length; i++) {
      s2.cups[i].temp = s2.cups[i].initTemp;
      s2.cups[i].dropped = (i === 0);
      s2.cups[i].animProgress = (i === 0) ? 1 : 0;
    }
    s2.eqTempTheory = computeS2Theory(s2);
    if (s2.submode === 'solid-liquid') {
      s2.history = [{
        t: 0,
        tL: s2.liquid.initTemp,
        s0: s2.solids[0].initTemp,
        s1: s2.solids[1].initTemp,
        s2: s2.solids[2].initTemp,
        d0: false, d1: false, d2: false,
        a0: 0, a1: 0, a2: 0,
        heat: 0
      }];
    } else {
      s2.history = [{
        t: 0,
        c0: s2.cups[0].initTemp,
        c1: s2.cups[1].initTemp,
        c2: s2.cups[2].initTemp,
        d1: false, d2: false,
        a1: 0, a2: 0,
        heat: 0
      }];
    }
  }

  function resetS3() {
    const s3 = state.s3;
    state.inspectTime = null;
    s3.heating = false;
    s3.finished = false;
    s3.time = 0;
    s3.beakers.forEach((b) => {
      const mInfo = MATERIALS[b.material];
      b.label = `${b.mass}g ${mInfo.name}`;
      b.initTemp = s3.initTemp;
      b.temp = s3.initTemp;
      b.isBoiling = false;
      b.heatAbsorbed = 0;
      b.records = [{ min: 0, temp: s3.initTemp, dT: 0 }];
    });
    s3.history = [{
      t: 0,
      dT0: 0,
      t0: s3.initTemp,
      dT1: 0,
      t1: s3.initTemp,
      h0: 0,
      boil0: false,
      boil1: false
    }];
  }

  function getSampleAtTime(history, targetT) {
    if (!history || history.length === 0) return null;
    if (targetT <= history[0].t) return history[0];
    const last = history[history.length - 1];
    if (targetT >= last.t) return last;
    // 二分搜尋最接近的時間點
    let lo = 0, hi = history.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (history[mid].t < targetT) lo = mid + 1;
      else hi = mid;
    }
    const prev = history[Math.max(0, lo - 1)];
    const curr = history[lo];
    return Math.abs(targetT - prev.t) <= Math.abs(curr.t - targetT) ? prev : curr;
  }

  /**
   * 當 state.inspectTime !== null 時，產生該時間點的情境快照供左側畫布渲染
   */
  function getDisplayState(st) {
    if (st.inspectTime === null) return st;
    const t = st.inspectTime;
    if (st.scenario === 'solid-contact') {
      const smp = getSampleAtTime(st.s1.history, t);
      if (!smp) return st;
      return Object.assign({}, st, {
        s1: Object.assign({}, st.s1, {
          time: smp.t,
          isContact: smp.isContact !== undefined ? smp.isContact : (smp.t > 0),
          contactAnim: smp.contactAnim !== undefined ? smp.contactAnim : (smp.t > 0 ? 1 : 0),
          heatTransferred: smp.heat || 0,
          reachedEq: Math.abs(smp.tA - smp.tB) < 0.35 && (smp.t > 0),
          blockA: Object.assign({}, st.s1.blockA, { temp: smp.tA, dragOffsetX: 0, dragOffsetY: 0 }),
          blockB: Object.assign({}, st.s1.blockB, { temp: smp.tB })
        })
      });
    } else if (st.scenario === 'mix-equilibrium') {
      const smp = getSampleAtTime(st.s2.history, t);
      if (!smp) return st;
      if (st.s2.submode === 'solid-liquid') {
        const sKeys = ['s0', 's1', 's2'];
        const dKeys = ['d0', 'd1', 'd2'];
        const aKeys = ['a0', 'a1', 'a2'];
        const solids = st.s2.solids.map((sol, idx) => Object.assign({}, sol, {
          temp: smp[sKeys[idx]] !== undefined ? smp[sKeys[idx]] : sol.initTemp,
          dropped: smp[dKeys[idx]] !== undefined ? smp[dKeys[idx]] : (smp.t > 0),
          animProgress: smp[aKeys[idx]] !== undefined ? smp[aKeys[idx]] : (smp.t > 0 ? 1 : 0)
        }));
        let allEq = true;
        for (let i = 0; i < st.s2.solidCount; i++) {
          if (!solids[i].dropped || Math.abs(smp.tL - solids[i].temp) >= 0.35) allEq = false;
        }
        return Object.assign({}, st, {
          s2: Object.assign({}, st.s2, {
            time: smp.t,
            started: smp.t > 0,
            reachedEq: allEq,
            heatTransferred: smp.heat || 0,
            liquid: Object.assign({}, st.s2.liquid, { temp: smp.tL }),
            solids
          })
        });
      } else {
        const cKeys = ['c0', 'c1', 'c2'];
        const cups = st.s2.cups.map((c, idx) => Object.assign({}, c, {
          temp: smp[cKeys[idx]] !== undefined ? smp[cKeys[idx]] : c.initTemp,
          dropped: idx === 0 ? true : (smp[`d${idx}`] !== undefined ? smp[`d${idx}`] : (smp.t > 0)),
          animProgress: idx === 0 ? 1 : (smp[`a${idx}`] !== undefined ? smp[`a${idx}`] : (smp.t > 0 ? 1 : 0))
        }));
        let allEq = true;
        for (let i = 1; i < st.s2.cupCount; i++) {
          if (!cups[i].dropped || Math.abs(cups[i].temp - cups[0].temp) >= 0.35) allEq = false;
        }
        return Object.assign({}, st, {
          s2: Object.assign({}, st.s2, {
            time: smp.t,
            started: smp.t > 0,
            reachedEq: smp.t > 0 && allEq,
            heatTransferred: smp.heat || 0,
            cups
          })
        });
      }
    } else if (st.scenario === 'specific-heat') {
      const smp = getSampleAtTime(st.s3.history, t);
      if (!smp) return st;
      const beakers = [
        Object.assign({}, st.s3.beakers[0], {
          temp: smp.t0,
          heatAbsorbed: smp.h0 || (st.s3.power * smp.t),
          isBoiling: !!smp.boil0
        }),
        Object.assign({}, st.s3.beakers[1], {
          temp: smp.t1,
          heatAbsorbed: smp.h0 || (st.s3.power * smp.t),
          isBoiling: !!smp.boil1
        })
      ];
      return Object.assign({}, st, {
        s3: Object.assign({}, st.s3, {
          time: smp.t,
          heating: smp.t > 0 && smp.t < st.s3.maxTime,
          beakers
        })
      });
    }
    return st;
  }

  // 初始化理論值與歷史紀錄
  resetS1();
  resetS2();
  resetS3();

  global.HeatState = {
    state,
    computeS1Theory,
    computeS2Theory,
    resetS1,
    resetS2,
    resetS3,
    getSampleAtTime,
    getDisplayState
  };
})(window);
