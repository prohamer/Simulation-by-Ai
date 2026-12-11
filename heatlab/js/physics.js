/* ==========================================================================
   熱學物理計算引擎（能量守恆、接觸熱平衡、隔水熱平衡與加熱比熱模型）
   ========================================================================== */

(function (global) {
  'use strict';

  const { MATERIALS, clamp } = global.HeatMaterials;

  // 模擬時間尺度：1× 倍速下，每秒真實時間 = 0.25 模擬分鐘（5 分鐘約 20 秒）
  const SIM_MIN_PER_REAL_SEC = 0.25;

  function stepSolidContact(state, dtReal) {
    const s1 = state.s1;

    // 接觸動畫平滑過渡
    const targetAnim = s1.isContact ? 1 : 0;
    const animSpeed = 4.2;
    if (s1.contactAnim < targetAnim) {
      s1.contactAnim = Math.min(targetAnim, s1.contactAnim + dtReal * animSpeed);
    } else if (s1.contactAnim > targetAnim) {
      s1.contactAnim = Math.max(targetAnim, s1.contactAnim - dtReal * animSpeed);
    }

    if (!s1.running || s1.paused) return;
    if (s1.isContact && s1.contactAnim < 0.92) return;

    const dtMin = dtReal * SIM_MIN_PER_REAL_SEC * state.speed;
    s1.time += dtMin;

    const matA = MATERIALS[s1.blockA.material];
    const matB = MATERIALS[s1.blockB.material];
    const cA = s1.blockA.mass * matA.S;
    const cB = s1.blockB.mass * matB.S;

    if (s1.isContact) {
      const cRed = (cA * cB) / (cA + cB);
      const condFactor = (matA.conductivity + matB.conductivity) * 0.5;
      // 時間常數 τ（約 0.9 ~ 1.4 分鐘達接近平衡）
      const tau = 1.05 / clamp(condFactor, 0.45, 1.5);
      const diff = s1.blockA.temp - s1.blockB.temp;
      const frac = 1 - Math.exp(-dtMin / tau);
      const dQ = cRed * diff * frac;

      s1.blockA.temp -= dQ / cA;
      s1.blockB.temp += dQ / cB;
      s1.heatTransferred += Math.abs(dQ);

      if (Math.abs(s1.blockA.temp - s1.blockB.temp) < 0.08) {
        const eq = (cA * s1.blockA.temp + cB * s1.blockB.temp) / (cA + cB);
        s1.blockA.temp = eq;
        s1.blockB.temp = eq;
        s1.reachedEq = true;
      }
    }

    // 非絕熱環境散熱（趨向室溫 25°C）
    if (!s1.insulated) {
      const ambient = 25;
      const tauEnv = 16.0;
      const envFrac = 1 - Math.exp(-dtMin / tauEnv);
      s1.blockA.temp += (ambient - s1.blockA.temp) * envFrac;
      s1.blockB.temp += (ambient - s1.blockB.temp) * envFrac;
    }

    // 記錄曲線取樣點
    const last = s1.history[s1.history.length - 1];
    if (!last || s1.time - last.t >= 0.04) {
      s1.history.push({
        t: s1.time,
        tA: s1.blockA.temp,
        tB: s1.blockB.temp,
        isContact: s1.isContact,
        contactAnim: s1.contactAnim,
        heat: s1.heatTransferred
      });
      if (s1.history.length > 900) s1.history.shift();
    }

    // 達到熱平衡後多跑一小段水平綠線即自動停止
    if (s1.reachedEq && s1.insulated && s1.time >= 6.0) {
      s1.running = false;
    }
  }

  function stepMixEquilibrium(state, dtReal) {
    const s2 = state.s2;

    if (s2.submode === 'solid-liquid') {
      // 更新已點擊投入的固體落水動畫
      let anySubmerged = false;
      let allSubmerged = true;
      for (let i = 0; i < s2.solidCount; i++) {
        const sol = s2.solids[i];
        if (sol.dropped) {
          if (sol.animProgress < 1) {
            sol.animProgress = Math.min(1, sol.animProgress + dtReal * 2.4);
          }
          if (sol.animProgress >= 0.95) {
            anySubmerged = true;
          } else {
            allSubmerged = false;
          }
        } else {
          allSubmerged = false;
        }
      }

      if (!anySubmerged || !s2.running || s2.paused) return;

      const dtMin = dtReal * SIM_MIN_PER_REAL_SEC * state.speed;
      s2.time += dtMin;

      const matL = MATERIALS[s2.liquid.material];
      const cL = s2.liquid.mass * matL.S;

      // 多固體耦合熱交換：使用 8 子步確保嚴格能量守恆與數值穩定
      const substeps = 8;
      const subDt = dtMin / substeps;
      for (let stepIdx = 0; stepIdx < substeps; stepIdx++) {
        let totalDQToLiquid = 0;
        for (let i = 0; i < s2.solidCount; i++) {
          const sol = s2.solids[i];
          if (!sol.dropped || sol.animProgress < 0.95) continue;
          const matS = MATERIALS[sol.material];
          const cS = sol.mass * matS.S;
          const cRed = (cL * cS) / (cL + cS);
          const tau = 0.85 / clamp(matS.conductivity, 0.5, 1.5);
          const diff = s2.liquid.temp - sol.temp; // >0 代表液體放熱給固體
          const dQ = cRed * diff * (subDt / tau);
          sol.temp += dQ / cS;
          totalDQToLiquid -= dQ;
          s2.heatTransferred += Math.abs(dQ);
        }
        s2.liquid.temp += totalDQToLiquid / cL;
      }

      // 檢查是否全部已完全落水浸入且皆達熱平衡
      let maxDiff = 0;
      for (let i = 0; i < s2.solidCount; i++) {
        const sol = s2.solids[i];
        if (sol.dropped && sol.animProgress >= 0.95) {
          maxDiff = Math.max(maxDiff, Math.abs(s2.liquid.temp - sol.temp));
        }
      }
      if (allSubmerged && maxDiff < 0.08) {
        let num = cL * s2.liquid.temp;
        let den = cL;
        for (let i = 0; i < s2.solidCount; i++) {
          const cS = s2.solids[i].mass * MATERIALS[s2.solids[i].material].S;
          num += cS * s2.solids[i].temp;
          den += cS;
        }
        const eq = num / den;
        s2.liquid.temp = eq;
        for (let i = 0; i < s2.solidCount; i++) s2.solids[i].temp = eq;
        s2.reachedEq = true;
        if (s2.eqReachedAt === null) {
          s2.eqReachedAt = s2.time;
        }
      } else {
        s2.reachedEq = false;
        s2.eqReachedAt = null;
      }

      const last = s2.history[s2.history.length - 1];
      if (!last || s2.time - last.t >= 0.04) {
        s2.history.push({
          t: s2.time,
          tL: s2.liquid.temp,
          s0: s2.solids[0].temp,
          s1: s2.solids[1].temp,
          s2: s2.solids[2].temp,
          d0: s2.solids[0].dropped,
          d1: s2.solids[1].dropped,
          d2: s2.solids[2].dropped,
          a0: s2.solids[0].animProgress,
          a1: s2.solids[1].animProgress,
          a2: s2.solids[2].animProgress,
          heat: s2.heatTransferred
        });
      }

      if (s2.reachedEq && s2.eqReachedAt !== null && (s2.time - s2.eqReachedAt) >= 1.2) {
        s2.running = false;
      }
      return;
    }

    // 子模式 B：外杯＋內杯隔水熱平衡（不混合，透過杯壁進行熱傳導與對流）
    let anyCupSubmerged = false;
    let allCupsSubmerged = true;
    for (let i = 1; i < s2.cupCount; i++) {
      const cup = s2.cups[i];
      if (cup.dropped) {
        if (cup.animProgress < 1) {
          cup.animProgress = Math.min(1, cup.animProgress + dtReal * 2.1);
        }
        if (cup.animProgress >= 0.95) anyCupSubmerged = true;
        else allCupsSubmerged = false;
      } else {
        allCupsSubmerged = false;
      }
    }

    if (!anyCupSubmerged || !s2.running || s2.paused) return;

    const dtMin = dtReal * SIM_MIN_PER_REAL_SEC * state.speed;
    s2.time += dtMin;

    const outer = s2.cups[0];
    const cOuter = outer.mass * 1.0;

    // 8 子步耦合熱交換（外杯與每個已放入的內杯隔杯壁熱交換，總熱量嚴格守恆）
    const substeps = 8;
    const subDt = dtMin / substeps;
    for (let stepIdx = 0; stepIdx < substeps; stepIdx++) {
      let totalDQToOuter = 0;
      for (let i = 1; i < s2.cupCount; i++) {
        const inner = s2.cups[i];
        if (!inner.dropped || inner.animProgress < 0.95) continue;
        const cInner = inner.mass * 1.0;
        const cRed = (cOuter * cInner) / (cOuter + cInner);
        const tau = 1.05;
        const diff = outer.temp - inner.temp; // >0 代表外杯放熱給內杯
        const dQ = cRed * diff * (subDt / tau);
        inner.temp += dQ / cInner;
        totalDQToOuter -= dQ;
        s2.heatTransferred += Math.abs(dQ);
      }
      outer.temp += totalDQToOuter / cOuter;
    }

    let maxDiff = 0;
    for (let i = 1; i < s2.cupCount; i++) {
      const inner = s2.cups[i];
      if (inner.dropped && inner.animProgress >= 0.95) {
        maxDiff = Math.max(maxDiff, Math.abs(outer.temp - inner.temp));
      }
    }

    if (allCupsSubmerged && maxDiff < 0.08) {
      let num = 0, den = 0;
      for (let i = 0; i < s2.cupCount; i++) {
        num += s2.cups[i].mass * s2.cups[i].temp;
        den += s2.cups[i].mass;
      }
      const eq = num / den;
      for (let i = 0; i < s2.cupCount; i++) s2.cups[i].temp = eq;
      s2.reachedEq = true;
      if (s2.eqReachedAt === null) s2.eqReachedAt = s2.time;
    } else {
      s2.reachedEq = false;
      s2.eqReachedAt = null;
    }

    const last = s2.history[s2.history.length - 1];
    if (!last || s2.time - last.t >= 0.04) {
      s2.history.push({
        t: s2.time,
        c0: s2.cups[0].temp,
        c1: s2.cups[1].temp,
        c2: s2.cups[2].temp,
        d1: s2.cups[1].dropped,
        d2: s2.cups[2].dropped,
        a1: s2.cups[1].animProgress,
        a2: s2.cups[2].animProgress,
        heat: s2.heatTransferred
      });
    }

    if (s2.reachedEq && s2.eqReachedAt !== null && (s2.time - s2.eqReachedAt) >= 1.2) {
      s2.running = false;
    }
  }

  function stepSpecificHeat(state, dtReal) {
    const s3 = state.s3;
    if (!s3.heating || s3.finished) return;

    const prevTime = s3.time;
    const dtMin = dtReal * SIM_MIN_PER_REAL_SEC * state.speed;
    let nextTime = prevTime + dtMin;

    if (nextTime >= s3.maxTime) {
      nextTime = s3.maxTime;
      s3.finished = true;
      s3.heating = false;
    }

    const actualDt = nextTime - prevTime;
    s3.time = nextTime;

    for (let i = 0; i < s3.beakerCount; i++) {
      const b = s3.beakers[i];
      const mat = MATERIALS[b.material];
      const dQ = s3.power * actualDt;
      b.heatAbsorbed += dQ;

      if (b.temp < mat.boilPoint) {
        const dT = dQ / (b.mass * mat.S);
        b.temp += dT;
        if (b.temp >= mat.boilPoint) {
          b.temp = mat.boilPoint;
          b.isBoiling = true;
        }
      } else {
        b.isBoiling = true;
      }

      // 每滿 1 分鐘自動紀錄數據點
      const nextMinMark = b.records.length; // 1, 2, 3, 4, 5
      if (nextMinMark <= 5 && s3.time >= nextMinMark - 1e-6) {
        // 以精確整數分鐘內插計算，避免倍速誤差
        const exactDT = Math.min(
          mat.boilPoint - b.initTemp,
          (s3.power * nextMinMark) / (b.mass * mat.S)
        );
        b.records.push({
          min: nextMinMark,
          temp: b.initTemp + exactDT,
          dT: exactDT
        });
      }
    }

    const b0 = s3.beakers[0];
    const b1 = s3.beakers[1];
    const last = s3.history[s3.history.length - 1];
    if (!last || s3.time - last.t >= 0.04 || s3.finished) {
      s3.history.push({
        t: s3.time,
        dT0: b0.temp - b0.initTemp,
        t0: b0.temp,
        dT1: b1.temp - b1.initTemp,
        t1: b1.temp,
        h0: b0.heatAbsorbed,
        boil0: b0.isBoiling,
        boil1: b1.isBoiling
      });
    }
  }

  function step(state, dtReal) {
    const safeDt = Math.min(dtReal, 0.05);
    const isPaused =
      (state.scenario === 'solid-contact' && state.s1.paused) ||
      (state.scenario === 'mix-equilibrium' && state.s2.paused) ||
      state.inspectTime !== null;

    if (!isPaused) {
      state.animClock += safeDt;
    }

    if (state.scenario === 'solid-contact') {
      stepSolidContact(state, safeDt);
    } else if (state.scenario === 'mix-equilibrium') {
      stepMixEquilibrium(state, safeDt);
    } else if (state.scenario === 'specific-heat') {
      stepSpecificHeat(state, safeDt);
    }
  }

  global.HeatPhysics = { step };
})(window);
