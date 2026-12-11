/* ==========================================================================
   即時高解析度曲線圖繪製器（T–t 熱平衡圖、ΔT–t 實驗 5·2 關係圖）
   ========================================================================== */

(function (global) {
  'use strict';

  function getThemeColors() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
      bg: isDark ? '#1e293b' : '#f8fafc',
      grid: isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.14)',
      axis: isDark ? '#94a3b8' : '#475569',
      text: isDark ? '#cbd5e1' : '#334155',
      muted: isDark ? '#94a3b8' : '#64748b',
      hot: isDark ? '#f87171' : '#ef4444',
      cold: isDark ? '#60a5fa' : '#2563eb',
      eq: isDark ? '#34d399' : '#10b981',
      amber: isDark ? '#fbbf24' : '#d97706'
    };
  }

  function setupCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(10, Math.floor(rect.width));
    const h = Math.max(10, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function drawAxes(ctx, pad, plotW, plotH, xMax, yMin, yMax, xLabel, yLabel, colors, xStep, yStep) {
    ctx.save();
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.font = '11px "Noto Sans TC", sans-serif';
    ctx.fillStyle = colors.muted;

    // 水平格線與 Y 軸刻度
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let yVal = yMin; yVal <= yMax + 1e-6; yVal += yStep) {
      const py = pad.top + plotH - ((yVal - yMin) / (yMax - yMin)) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(pad.left + plotW, py);
      ctx.stroke();
      ctx.fillText(Math.round(yVal).toString(), pad.left - 7, py);
    }

    // 垂直格線與 X 軸刻度
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let xVal = 0; xVal <= xMax + 1e-6; xVal += xStep) {
      const px = pad.left + (xVal / xMax) * plotW;
      ctx.beginPath();
      ctx.moveTo(px, pad.top);
      ctx.lineTo(px, pad.top + plotH);
      ctx.stroke();
      ctx.fillText(Number.isInteger(xVal) ? xVal.toString() : xVal.toFixed(1), px, pad.top + plotH + 6);
    }

    // 坐標軸主線
    ctx.strokeStyle = colors.axis;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, pad.top + plotH);
    ctx.lineTo(pad.left + plotW, pad.top + plotH);
    ctx.stroke();

    // 軸標題
    ctx.fillStyle = colors.text;
    ctx.font = '600 11.5px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(xLabel, pad.left + plotW / 2, pad.top + plotH + 34);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(yLabel, 8, 6);

    ctx.restore();
  }

  function drawLegend(ctx, items, x, y, colors) {
    ctx.save();
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    let curX = x;
    items.forEach((item) => {
      const textW = ctx.measureText(item.label).width;
      ctx.strokeStyle = item.color;
      ctx.lineWidth = item.dashed ? 2 : 3;
      if (item.dashed) ctx.setLineDash([4, 3]);
      else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(curX, y);
      ctx.lineTo(curX + 16, y);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = colors.text;
      ctx.fillText(item.label, curX + 20, y);
      curX += 20 + textW + 14;
    });
    ctx.restore();
  }

  const lastPlot = {
    pad: null,
    plotW: 0,
    plotH: 0,
    xMax: 5,
    yMin: 0,
    yMax: 100
  };

  function drawInspector(ctx, pad, plotW, plotH, xMax, yMin, yMax, t, points, colors, unitSuffix) {
    if (t === null || !points || points.length === 0) return;
    const toX = (tv) => pad.left + (tv / xMax) * plotW;
    const toY = (yv) => pad.top + plotH - ((yv - yMin) / (yMax - yMin)) * plotH;
    const px = toX(t);

    ctx.save();
    // 往 X 軸垂直虛線
    ctx.strokeStyle = colors.amber;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(px, pad.top);
    ctx.lineTo(px, pad.top + plotH);
    ctx.stroke();

    // X 軸時間標籤膠囊
    ctx.setLineDash([]);
    const tLabel = `${t.toFixed(2)}分`;
    ctx.font = '700 10.5px "Noto Sans TC", sans-serif';
    const tw = ctx.measureText(tLabel).width + 10;
    const tx = Math.max(pad.left, Math.min(pad.left + plotW - tw, px - tw / 2));
    ctx.fillStyle = colors.amber;
    ctx.beginPath();
    ctx.roundRect(tx, pad.top + plotH + 2, tw, 17, 4);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tLabel, tx + tw / 2, pad.top + plotH + 10.5);

    // 各曲線交點與往 Y 軸水平虛線
    points.forEach((pt) => {
      const py = toY(pt.val);
      if (py < pad.top - 4 || py > pad.top + plotH + 4) return;

      ctx.strokeStyle = pt.color;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(pad.left, py);
      ctx.lineTo(px, py);
      ctx.stroke();
      ctx.setLineDash([]);

      // Y 軸側小數值標記
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pad.left, py, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // 曲線交點高亮圓點
      ctx.fillStyle = colors.bg;
      ctx.strokeStyle = pt.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(px, py, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });

    // 浮動多曲線數值資訊卡（自動避開點擊側）
    ctx.font = '700 11px "Noto Sans TC", sans-serif';
    const header = `📸 t = ${t.toFixed(2)} 分`;
    let boxW = ctx.measureText(header).width + 20;
    const rows = points.map((pt) => {
      const txt = `${pt.label}: ${pt.val.toFixed(1)}${unitSuffix}`;
      boxW = Math.max(boxW, ctx.measureText(txt).width + 28);
      return { color: pt.color, txt };
    });
    const lineH = 17;
    const boxH = 22 + rows.length * lineH + 6;
    let boxX = px + 12;
    if (boxX + boxW > pad.left + plotW - 4) {
      boxX = Math.max(pad.left + 4, px - boxW - 12);
    }
    const boxY = pad.top + 6;

    ctx.fillStyle = document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'rgba(15, 23, 42, 0.92)'
      : 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = colors.amber;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = colors.amber;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(header, boxX + 9, boxY + 6);

    rows.forEach((row, idx) => {
      const ry = boxY + 24 + idx * lineH;
      ctx.fillStyle = row.color;
      ctx.beginPath();
      ctx.arc(boxX + 12, ry + 6, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colors.text;
      ctx.fillText(row.txt, boxX + 20, ry);
    });

    ctx.restore();
  }

  function renderS1Chart(ctx, w, h, state, colors) {
    const s1 = state.s1;
    const pad = { top: 44, right: 20, bottom: 40, left: 46 };
    const plotW = Math.max(40, w - pad.left - pad.right);
    const plotH = Math.max(40, h - pad.top - pad.bottom);

    const xMax = Math.max(6, Math.ceil(s1.time));
    const yMin = 0;
    const yMax = 100;
    Object.assign(lastPlot, { pad, plotW, plotH, xMax, yMin, yMax });
    const toX = (t) => pad.left + (t / xMax) * plotW;
    const toY = (temp) => pad.top + plotH - ((temp - yMin) / (yMax - yMin)) * plotH;

    drawAxes(ctx, pad, plotW, plotH, xMax, yMin, yMax, '經過時間 (分)', '溫度 (°C)', colors, xMax > 12 ? 2 : 1, 20);

    // 繪製理論熱平衡虛線（絕熱且未被任務卡隱藏時顯示）
    if (s1.insulated && !state.hideTheoryLine) {
      const eqY = toY(s1.eqTempTheory);
      ctx.save();
      ctx.strokeStyle = colors.eq;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pad.left, eqY);
      ctx.lineTo(pad.left + plotW, eqY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = colors.eq;
      ctx.font = '700 11px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`熱平衡 T = ${s1.eqTempTheory.toFixed(1)}°C`, pad.left + plotW - 4, eqY - 4);
      ctx.restore();
    }

    // 繪製歷史曲線
    const hist = s1.history;
    if (hist.length >= 2) {
      // A 線（紅）與 B 線（藍），達平衡段落畫成綠色（呼應圖 5-6）
      for (let i = 1; i < hist.length; i++) {
        const p0 = hist[i - 1];
        const p1 = hist[i];
        const isEqSeg = Math.abs(p1.tA - p1.tB) < 0.35;

        if (isEqSeg) {
          ctx.strokeStyle = colors.eq;
          ctx.lineWidth = 3.6;
          ctx.beginPath();
          ctx.moveTo(toX(p0.t), toY((p0.tA + p0.tB) * 0.5));
          ctx.lineTo(toX(p1.t), toY((p1.tA + p1.tB) * 0.5));
          ctx.stroke();
        } else {
          ctx.strokeStyle = colors.hot;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(toX(p0.t), toY(p0.tA));
          ctx.lineTo(toX(p1.t), toY(p1.tA));
          ctx.stroke();

          ctx.strokeStyle = colors.cold;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.moveTo(toX(p0.t), toY(p0.tB));
          ctx.lineTo(toX(p1.t), toY(p1.tB));
          ctx.stroke();
        }
      }
    }

    // 標記目前端點
    const curX = toX(s1.time);
    const curYA = toY(s1.blockA.temp);
    const curYB = toY(s1.blockB.temp);
    if (Math.abs(s1.blockA.temp - s1.blockB.temp) < 0.35) {
      ctx.fillStyle = colors.eq;
      ctx.beginPath();
      ctx.arc(curX, (curYA + curYB) * 0.5, 4.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = colors.hot;
      ctx.beginPath();
      ctx.arc(curX, curYA, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = colors.cold;
      ctx.beginPath();
      ctx.arc(curX, curYB, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    drawLegend(ctx, [
      { label: '物體 A', color: colors.hot },
      { label: '物體 B', color: colors.cold },
      { label: '熱平衡', color: colors.eq }
    ], pad.left + 4, 28, colors);

    // 檢視時間快照十字虛線
    if (state.inspectTime !== null) {
      const smp = global.HeatState.getSampleAtTime(s1.history, state.inspectTime);
      if (smp) {
        drawInspector(ctx, pad, plotW, plotH, xMax, yMin, yMax, smp.t, [
          { label: '物體 A', val: smp.tA, color: colors.hot },
          { label: '物體 B', val: smp.tB, color: colors.cold }
        ], colors, '°C');
      }
    }
  }

  function renderS2Chart(ctx, w, h, state, colors) {
    const s2 = state.s2;
    const pad = { top: 44, right: 20, bottom: 40, left: 46 };
    const plotW = Math.max(40, w - pad.left - pad.right);
    const plotH = Math.max(40, h - pad.top - pad.bottom);

    const xMax = Math.max(5.5, Math.ceil(s2.time));
    const xStep = xMax > 12 ? 2 : 1;
    const yMin = -10;
    const yMax = 100;
    Object.assign(lastPlot, { pad, plotW, plotH, xMax, yMin, yMax });
    const toX = (t) => pad.left + (t / xMax) * plotW;
    const toY = (temp) => pad.top + plotH - ((temp - yMin) / (yMax - yMin)) * plotH;

    drawAxes(ctx, pad, plotW, plotH, xMax, yMin, yMax, '經過時間 (分)', '溫度 (°C)', colors, xStep, 20);

    // 理論平衡線（未被任務卡隱藏時顯示）
    if (!state.hideTheoryLine) {
      const eqY = toY(s2.eqTempTheory);
      ctx.save();
      ctx.strokeStyle = colors.eq;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pad.left, eqY);
      ctx.lineTo(pad.left + plotW, eqY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = colors.eq;
      ctx.font = '700 11px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`平衡溫度 T = ${s2.eqTempTheory.toFixed(1)}°C`, pad.left + plotW - 4, eqY - 4);
      ctx.restore();
    }

    const hist = s2.history;
    if (s2.submode === 'solid-liquid') {
      const solKeys = ['s0', 's1', 's2'];
      const legendItems = [{ label: '杯中液體', color: colors.hot }];
      for (let c = 0; c < s2.solidCount; c++) {
        const sol = s2.solids[c];
        const mName = global.HeatMaterials.MATERIALS[sol.material].name;
        legendItems.push({ label: `${c + 1}.${mName}`, color: sol.color });
      }

      if (hist.length >= 2) {
        // 繪製液體曲線
        ctx.strokeStyle = colors.hot;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < hist.length; i++) {
          const px = toX(hist[i].t);
          const py = toY(hist[i].tL);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();

        // 繪製 1~3 個固體曲線
        for (let c = 0; c < s2.solidCount; c++) {
          const sol = s2.solids[c];
          const key = solKeys[c];
          ctx.strokeStyle = sol.color;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          for (let i = 0; i < hist.length; i++) {
            const px = toX(hist[i].t);
            const py = toY(hist[i][key]);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      }
      drawLegend(ctx, legendItems, pad.left + 4, 28, colors);

      if (state.inspectTime !== null) {
        const smp = global.HeatState.getSampleAtTime(hist, state.inspectTime);
        if (smp) {
          const pts = [{ label: '杯中液體', val: smp.tL, color: colors.hot }];
          for (let c = 0; c < s2.solidCount; c++) {
            const sol = s2.solids[c];
            const mName = global.HeatMaterials.MATERIALS[sol.material].name;
            pts.push({ label: `${c + 1}.${mName}`, val: smp[solKeys[c]], color: sol.color });
          }
          drawInspector(ctx, pad, plotW, plotH, xMax, yMin, yMax, smp.t, pts, colors, '°C');
        }
      }
    } else {
      const cupKeys = ['c0', 'c1', 'c2'];
      const legendItems = [];
      for (let c = 0; c < s2.cupCount; c++) {
        const cup = s2.cups[c];
        legendItems.push({ label: cup.label, color: cup.color });
        if (hist.length >= 2) {
          ctx.strokeStyle = cup.color;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          for (let i = 0; i < hist.length; i++) {
            const px = toX(hist[i].t);
            const py = toY(hist[i][cupKeys[c]]);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      }
      drawLegend(ctx, legendItems, pad.left + 4, 28, colors);

      if (state.inspectTime !== null) {
        const smp = global.HeatState.getSampleAtTime(hist, state.inspectTime);
        if (smp) {
          const pts = [];
          for (let c = 0; c < s2.cupCount; c++) {
            pts.push({ label: s2.cups[c].label, val: smp[cupKeys[c]], color: s2.cups[c].color });
          }
          drawInspector(ctx, pad, plotW, plotH, xMax, yMin, yMax, smp.t, pts, colors, '°C');
        }
      }
    }
  }

  function renderS3Chart(ctx, w, h, state, colors) {
    const s3 = state.s3;
    const isDelta = s3.yAxisMode === 'deltaT';
    const pad = { top: 44, right: 20, bottom: 40, left: 48 };
    const plotW = Math.max(40, w - pad.left - pad.right);
    const plotH = Math.max(40, h - pad.top - pad.bottom);

    // 動態決定 Y 軸最大值，讓 100g 甘油 / 100g 沙都完整落於畫面內
    let peak = isDelta ? 50 : 100;
    s3.history.forEach((pt) => {
      peak = Math.max(peak, isDelta ? pt.dT0 : pt.t0);
      if (s3.beakerCount === 2) peak = Math.max(peak, isDelta ? pt.dT1 : pt.t1);
    });
    s3.savedCurves.forEach((sc) => {
      sc.points.forEach((pt) => {
        peak = Math.max(peak, isDelta ? pt.dT : pt.temp);
      });
    });

    const yMin = 0;
    const yMax = isDelta ? Math.ceil(peak / 10) * 10 : Math.max(100, Math.ceil(peak / 20) * 20);
    const yStep = yMax <= 50 ? 10 : yMax <= 100 ? 20 : 25;
    const xMax = 5;
    Object.assign(lastPlot, { pad, plotW, plotH, xMax, yMin, yMax });

    const toX = (t) => pad.left + (t / xMax) * plotW;
    const toY = (v) => pad.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

    drawAxes(
      ctx, pad, plotW, plotH, xMax, yMin, yMax,
      '加熱時間 (分)', isDelta ? '上升溫度 ΔT (°C)' : '物質溫度 T (°C)',
      colors, 1, yStep
    );

    const legendItems = [];

    // 先繪製已保留的疊圖曲線（虛線）
    s3.savedCurves.forEach((sc) => {
      if (sc.points.length < 2) return;
      ctx.save();
      ctx.strokeStyle = sc.color;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      sc.points.forEach((pt, idx) => {
        const px = toX(pt.t);
        const py = toY(isDelta ? pt.dT : pt.temp);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      legendItems.push({ label: `${sc.name} (保留)`, color: sc.color, dashed: true });
    });

    // 繪製目前實驗曲線
    const activeColors = ['#2563eb', '#10b981'];
    for (let i = 0; i < s3.beakerCount; i++) {
      const b = s3.beakers[i];
      const col = activeColors[i];
      legendItems.push({ label: b.label, color: col, dashed: false });

      if (s3.history.length >= 2) {
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 3;
        ctx.beginPath();
        s3.history.forEach((pt, idx) => {
          const val = i === 0 ? (isDelta ? pt.dT0 : pt.t0) : (isDelta ? pt.dT1 : pt.t1);
          const px = toX(pt.t);
          const py = toY(val);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.restore();
      }

      // 標記每分鐘整數紀錄點
      b.records.forEach((rec) => {
        const px = toX(rec.min);
        const py = toY(isDelta ? rec.dT : rec.temp);
        ctx.save();
        ctx.fillStyle = colors.bg;
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(px, py, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      });
    }

    drawLegend(ctx, legendItems.slice(0, 4), pad.left + 4, 28, colors);

    if (state.inspectTime !== null) {
      const smp = global.HeatState.getSampleAtTime(s3.history, state.inspectTime);
      if (smp) {
        const pts = [];
        for (let i = 0; i < s3.beakerCount; i++) {
          const val = i === 0 ? (isDelta ? smp.dT0 : smp.t0) : (isDelta ? smp.dT1 : smp.t1);
          pts.push({ label: s3.beakers[i].label, val, color: activeColors[i] });
        }
        // 若有保留曲線也一併顯示同一時間點的值
        s3.savedCurves.forEach((sc) => {
          const sp = global.HeatState.getSampleAtTime(sc.points, smp.t);
          if (sp && Math.abs(sp.t - smp.t) <= 0.25) {
            pts.push({ label: `${sc.name}(留)`, val: isDelta ? sp.dT : sp.temp, color: sc.color });
          }
        });
        drawInspector(ctx, pad, plotW, plotH, xMax, yMin, yMax, smp.t, pts, colors, isDelta ? '°C (ΔT)' : '°C');
      }
    }
  }

  function hitTestTime(px, py, state) {
    if (!lastPlot.pad) return null;
    const { pad, plotW, plotH, xMax } = lastPlot;
    if (px < pad.left - 8 || px > pad.left + plotW + 8 || py < pad.top - 8 || py > pad.top + plotH + 8) {
      return null;
    }
    const frac = Math.max(0, Math.min(1, (px - pad.left) / plotW));
    const rawT = frac * xMax;
    const hist = state.scenario === 'solid-contact'
      ? state.s1.history
      : state.scenario === 'mix-equilibrium'
        ? state.s2.history
        : state.s3.history;
    if (!hist || hist.length < 2) return null;
    const maxRecT = hist[hist.length - 1].t;
    const clampedT = Math.max(0, Math.min(maxRecT, rawT));
    const smp = global.HeatState.getSampleAtTime(hist, clampedT);
    return smp ? smp.t : clampedT;
  }

  function render(canvas, state) {
    const { ctx, w, h } = setupCanvas(canvas);
    const colors = getThemeColors();

    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, w, h);

    if (state.scenario === 'solid-contact') {
      renderS1Chart(ctx, w, h, state, colors);
    } else if (state.scenario === 'mix-equilibrium') {
      renderS2Chart(ctx, w, h, state, colors);
    } else if (state.scenario === 'specific-heat') {
      renderS3Chart(ctx, w, h, state, colors);
    }
  }

  global.HeatChart = { render, hitTestTime };
})(window);
