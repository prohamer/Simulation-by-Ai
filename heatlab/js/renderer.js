/* ==========================================================================
   互動實驗畫布渲染器
   - 巨觀熱感 / 微觀粒子（粒子縮小 50%、定溫原地振動、溫差位置驅動流線對流）
   - 場景 1：固體接觸拖曳
   - 場景 2：1~3 個固體投入液體 / 外杯＋內杯隔水熱平衡（不混合）
   - 場景 3：酒精燈穩定加熱與攪拌對照
   ========================================================================== */

(function (global) {
  'use strict';

  const { MATERIALS, tempToColor, clamp, lerp } = global.HeatMaterials;

  // 供滑鼠拖曳與點擊投入使用的碰撞框
  const hitboxes = {
    s1BlockA: null,
    s1BlockB: null,
    s2Solids: [],
    s2InnerCups: []
  };

  /* ================= 真實 2D 液體粒子對流與固體積分相位熱振動系統 ================= */
  const liquidFields = {};
  const solidFields = {};
  let lastFieldClock = 0;

  // 嚴格單調的溫度 → 振幅 & 角速度映射（高溫永遠振動更快且振幅更大）
  function thermalVibration(temp) {
    const norm = clamp((temp + 10) / 110, 0, 1);
    return {
      amp: 0.25 + norm * 2.75,      // 20°C ≈ 1.0px, 80°C ≈ 2.5px
      omega: 4.5 + norm * 19.5      // 20°C ≈ 9.8 rad/s, 80°C ≈ 20.5 rad/s
    };
  }

  function getSolidLattice(key, cols, rows) {
    const existing = solidFields[key];
    if (!existing || existing.cols !== cols || existing.rows !== rows) {
      const cells = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const seed = (r + 1) * 17.3 + (c + 1) * 31.7;
          cells.push({
            r, c,
            phaseX: seed % (Math.PI * 2),
            phaseY: (seed * 1.43) % (Math.PI * 2)
          });
        }
      }
      solidFields[key] = { cols, rows, cells };
    }
    return solidFields[key];
  }

  function getLiquidField(key, count) {
    if (!liquidFields[key] || liquidFields[key].length !== count) {
      const pts = [];
      // 使用規則微擾網格初始化，定溫時像固體一樣均勻分布、原地熱振動
      const cols = Math.max(4, Math.round(Math.sqrt(count * 1.25)));
      const rows = Math.max(3, Math.ceil(count / cols));
      let idx = 0;
      for (let r = 0; r < rows && idx < count; r++) {
        for (let c = 0; c < cols && idx < count; c++) {
          const jitterU = (Math.sin(idx * 12.9898) * 43758.5453) % 1;
          const jitterV = (Math.sin(idx * 78.233) * 43758.5453) % 1;
          const u = clamp((c + 0.5 + (Math.abs(jitterU) - 0.5) * 0.45) / cols, 0.06, 0.94);
          const v = clamp((r + 0.5 + (Math.abs(jitterV) - 0.5) * 0.45) / rows, 0.06, 0.94);
          pts.push({
            u, v,
            phaseX: (idx * 2.17) % (Math.PI * 2),
            phaseY: (idx * 3.11) % (Math.PI * 2)
          });
          idx++;
        }
      }
      liquidFields[key] = pts;
    }
    return liquidFields[key];
  }

  /**
   * 更新並繪製容器內的液體微觀粒子：
   * - 無顯著溫差時：粒子原地進行與溫度成正比的微觀熱振動（與固體定溫行為一致）
   * - 有溫差熱源（投入固體、隔水杯壁、底部火源）時：依每個熱源位置 (u, dT) 疊加不可壓縮流線對流
   *   * 熱源 (dT > 0)：熱源處上升、頂部向兩側散開、側壁下沉回流
   *   * 冷源 (dT < 0)：冷源處下沉、底部向兩側散開、側壁上升回流
   *   * 側壁包覆熱源 (mode === 'walls')：外杯加熱/冷卻內杯時，沿內杯兩側壁上升或下沉、中央回流
   */
  function drawLiquidParticles(ctx, fieldKey, count, x, y, w, h, liquidTemp, sources, dtAnim, clock, isMicro) {
    if (!isMicro || h < 12 || w < 12) return;
    const pts = getLiquidField(fieldKey, count);
    const activeSources = (sources || []).filter((s) => Math.abs(s.dT) >= 0.35);

    // 若時間在走動（非暫停／非快照）且有主動溫差源，推進對流位置
    if (dtAnim > 0 && activeSources.length > 0) {
      const stepDt = Math.min(dtAnim, 0.05);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        let vu = 0;
        let vv = 0;

        for (let k = 0; k < activeSources.length; k++) {
          const src = activeSources[k];
          const strength = clamp(src.dT / 42, -1, 1) * (src.gain || 0.24);

          if (src.mode === 'walls') {
            // 外杯從兩側壁傳熱給內杯：dT > 0 表示外壁較熱 → 側壁上升、中央下沉
            const us = 0.5;
            const s = -strength; // 中央下沉等同於中央冷源
            if (p.u < us) {
              const frac = clamp(p.u / us, 0.01, 0.99);
              vu += -s * Math.sin(Math.PI * frac) * Math.PI * Math.cos(Math.PI * p.v);
              vv += s * (Math.PI / us) * Math.cos(Math.PI * frac) * Math.sin(Math.PI * p.v);
            } else {
              const frac = clamp((p.u - us) / (1 - us), 0.01, 0.99);
              vu += s * Math.sin(Math.PI * frac) * Math.PI * Math.cos(Math.PI * p.v);
              vv += -s * (Math.PI / (1 - us)) * Math.cos(Math.PI * frac) * Math.sin(Math.PI * p.v);
            }
          } else {
            // 局部點／方塊熱源位於水平位置 us (0.12 ~ 0.88)
            const us = clamp(src.u, 0.14, 0.86);
            const s = strength;
            // 權重隨水平距離衰減，讓多固體（一熱一冷）各自主導周圍流場
            const weight = activeSources.length === 1 ? 1 : (1 / (0.35 + Math.abs(p.u - us) * 2.2));
            if (p.u < us) {
              const frac = clamp(p.u / us, 0.01, 0.99);
              vu += weight * (-s * Math.sin(Math.PI * frac) * Math.PI * Math.cos(Math.PI * p.v));
              vv += weight * (s * (Math.PI / Math.max(0.25, us)) * Math.cos(Math.PI * frac) * Math.sin(Math.PI * p.v));
            } else {
              const frac = clamp((p.u - us) / (1 - us), 0.01, 0.99);
              vu += weight * (s * Math.sin(Math.PI * frac) * Math.PI * Math.cos(Math.PI * p.v));
              vv += weight * (-s * (Math.PI / Math.max(0.25, 1 - us)) * Math.cos(Math.PI * frac) * Math.sin(Math.PI * p.v));
            }
          }
        }

        // 限速避免極端溫差過快跳躍
        const mag = Math.hypot(vu, vv);
        const maxSpeed = 0.52;
        if (mag > maxSpeed) {
          vu = (vu / mag) * maxSpeed;
          vv = (vv / mag) * maxSpeed;
        }
        p.u = clamp(p.u + vu * stepDt, 0.05, 0.95);
        p.v = clamp(p.v + vv * stepDt, 0.05, 0.95);
      }
    }

    // 繪製縮小 50% 的液體微觀粒子（半徑 ~2.0 px），使用積分相位嚴格綁定局部溫度與振動速度
    const stepDt = dtAnim > 0 ? Math.min(dtAnim, 0.05) : 0;

    ctx.save();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      let localT = liquidTemp;
      for (let k = 0; k < activeSources.length; k++) {
        const src = activeSources[k];
        if (src.mode === 'walls') {
          const wallNear = Math.max(0, Math.abs(p.u - 0.5) * 2 - 0.35);
          localT += src.dT * wallNear * 0.45;
        } else {
          const dist = Math.hypot(p.u - src.u, (p.v - (src.v || 0.72)) * 0.9);
          const infl = Math.exp(-dist * dist * 11);
          localT += src.dT * infl * 0.55;
        }
      }

      const { amp, omega } = thermalVibration(localT);
      if (stepDt > 0) {
        p.phaseX = (p.phaseX + omega * stepDt) % (Math.PI * 2);
        p.phaseY = (p.phaseY + omega * 1.11 * stepDt) % (Math.PI * 2);
      }
      const jx = Math.sin(p.phaseX) * amp;
      const jy = Math.cos(p.phaseY) * amp;

      const px = x + 6 + p.u * (w - 12) + jx;
      const py = y + 6 + p.v * (h - 12) + jy;

      ctx.fillStyle = tempToColor(localT);
      ctx.beginPath();
      ctx.arc(px, py, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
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

  function getPalette() {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
      isDark,
      bg: isDark ? '#0f172a' : '#f8fafc',
      bench: isDark ? '#1e293b' : '#e2e8f0',
      benchLine: isDark ? '#334155' : '#cbd5e1',
      text: isDark ? '#f1f5f9' : '#0f172a',
      muted: isDark ? '#94a3b8' : '#64748b',
      glassStroke: isDark ? 'rgba(226, 232, 240, 0.65)' : 'rgba(71, 85, 105, 0.62)',
      glassFill: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(255, 255, 255, 0.45)',
      metalStand: isDark ? '#64748b' : '#475569'
    };
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  /**
   * 繪製熱流箭頭（由高溫指向低溫）
   */
  function drawHeatArrows(ctx, x1, y1, x2, y2, intensity, clock) {
    if (intensity < 0.02) return;
    ctx.save();
    const dx = x2 - x1;
    const dy = y2 - y1;
    const angle = Math.atan2(dy, dx);
    const len = Math.hypot(dx, dy);
    const pulse = (clock * 2.2) % 1;

    ctx.translate(x1, y1);
    ctx.rotate(angle);

    const count = 3;
    for (let i = 0; i < count; i++) {
      const offset = ((i / count + pulse) % 1) * len;
      const alpha = Math.sin(((i / count + pulse) % 1) * Math.PI) * clamp(intensity, 0.25, 1);
      ctx.strokeStyle = `rgba(251, 146, 60, ${alpha.toFixed(2)})`;
      ctx.fillStyle = `rgba(251, 146, 60, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(offset - 8, 0);
      ctx.lineTo(offset + 5, 0);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(offset + 9, 0);
      ctx.lineTo(offset + 2, -4.8);
      ctx.lineTo(offset + 2, 4.8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /**
   * 繪製固體方塊（粒子縮小 50%：半徑 2.1px，使用積分相位嚴格綁定溫度並支援空間溫度梯度）
   * gradOpts: {
   *   key: string,         // 穩定晶格識別鍵
   *   dtAnim: number,      // 本幀推進時間（暫停時為 0）
   *   seamSide: 'bottom' | 'top' | 'right' | 'left' | 'perimeter' | null,
   *   seamTemp: number     // 接觸面／外圍液體溫度，用來產生真實空間溫度梯度
   * }
   */
  function drawSolidBlock(ctx, rect, block, label, isMicro, clock, isEq, showTempLabels, gradOpts) {
    const { x, y, w, h } = rect;
    const mat = MATERIALS[block.material];
    const col = tempToColor(block.temp);
    const opts = gradOpts || {};
    const seamSide = opts.seamSide || null;
    const seamTemp = opts.seamTemp !== undefined ? opts.seamTemp : block.temp;
    const hasGrad = !!seamSide && Math.abs(seamTemp - block.temp) > 0.35;

    // 計算空間位置 (u, v) ∈ [0,1]×[0,1] 的局部溫度（保持平均值約等於 block.temp）
    function localTempAt(u, v) {
      if (!hasGrad) return block.temp;
      const delta = (seamTemp - block.temp) * 0.72;
      if (seamSide === 'bottom') {
        // 接觸面在下方 (v=1)，遠端在上方 (v=0)
        return block.temp + delta * (2 * v - 1);
      } else if (seamSide === 'top') {
        // 接觸面在上方 (v=0)，遠端在下方 (v=1)
        return block.temp + delta * (1 - 2 * v);
      } else if (seamSide === 'right') {
        // 接觸面在右方 (u=1)，遠端在左方 (u=0)
        return block.temp + delta * (2 * u - 1);
      } else if (seamSide === 'left') {
        // 接觸面在左方 (u=0)，遠端在右方 (u=1)
        return block.temp + delta * (1 - 2 * u);
      } else if (seamSide === 'perimeter') {
        // 浸入液體：外緣接近液體溫度，核心保持固體內部溫度
        const edgeDist = Math.min(u, 1 - u, v, 1 - v) * 2; // 0=表面, 1=中心
        return block.temp + delta * (0.65 - edgeDist) * 0.9;
      }
      return block.temp;
    }

    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.18)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;

    roundRect(ctx, x, y, w, h, 10);
    if (isMicro) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fill();
    } else if (hasGrad && seamSide !== 'perimeter') {
      let grad;
      if (seamSide === 'bottom' || seamSide === 'top') {
        grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, tempToColor(localTempAt(0.5, 0)));
        grad.addColorStop(0.5, tempToColor(block.temp));
        grad.addColorStop(1, tempToColor(localTempAt(0.5, 1)));
      } else {
        grad = ctx.createLinearGradient(x, y, x + w, y);
        grad.addColorStop(0, tempToColor(localTempAt(0, 0.5)));
        grad.addColorStop(0.5, tempToColor(block.temp));
        grad.addColorStop(1, tempToColor(localTempAt(1, 0.5)));
      }
      ctx.fillStyle = grad;
      ctx.fill();
    } else if (hasGrad && seamSide === 'perimeter') {
      const grad = ctx.createRadialGradient(x + w / 2, y + h / 2, w * 0.1, x + w / 2, y + h / 2, w * 0.65);
      grad.addColorStop(0, tempToColor(localTempAt(0.5, 0.5)));
      grad.addColorStop(1, tempToColor(localTempAt(0, 0.5)));
      ctx.fillStyle = grad;
      ctx.fill();
    } else {
      const grad = ctx.createLinearGradient(x, y, x, y + h);
      grad.addColorStop(0, tempToColor(block.temp + 4));
      grad.addColorStop(1, col);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    ctx.shadowColor = 'transparent';
    ctx.lineWidth = isEq ? 3 : 2;
    ctx.strokeStyle = isEq ? '#10b981' : 'rgba(255, 255, 255, 0.45)';
    ctx.stroke();

    // 微觀粒子晶格振動（積分相位：嚴格高溫快、低溫慢，並依空間溫度梯度呈現色階與振動差）
    if (isMicro) {
      const cols = Math.max(5, Math.floor(w / 13));
      const rows = Math.max(4, Math.floor(h / 13));
      const stepX = w / (cols + 1);
      const stepY = h / (rows + 1);
      const lat = getSolidLattice(opts.key || label, cols, rows);
      const stepDt = opts.dtAnim > 0 ? Math.min(opts.dtAnim, 0.05) : 0;

      for (let i = 0; i < lat.cells.length; i++) {
        const cell = lat.cells[i];
        const u = (cell.c + 0.5) / cols;
        const v = (cell.r + 0.5) / rows;
        const localT = localTempAt(u, v);
        const { amp, omega } = thermalVibration(localT);

        if (stepDt > 0) {
          cell.phaseX = (cell.phaseX + omega * stepDt) % (Math.PI * 2);
          cell.phaseY = (cell.phaseY + omega * 1.13 * stepDt) % (Math.PI * 2);
        }

        const jx = Math.sin(cell.phaseX) * amp;
        const jy = Math.cos(cell.phaseY) * amp;
        ctx.fillStyle = tempToColor(localT);
        ctx.beginPath();
        ctx.arc(x + (cell.c + 1) * stepX + jx, y + (cell.r + 1) * stepY + jy, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 標籤與即時溫度
    if (showTempLabels) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.66)';
      roundRect(ctx, x + w / 2 - 58, y + h / 2 - 22, 116, 44, 8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 16px "Noto Sans TC", sans-serif';
      ctx.fillText(`${label}  ${block.temp.toFixed(1)}°C`, x + w / 2, y + h / 2 - 6);

      ctx.font = '500 11px "Noto Sans TC", sans-serif';
      ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
      ctx.fillText(`${mat.name} ${block.mass}g (S=${mat.S})`, x + w / 2, y + h / 2 + 12);
    }
    ctx.restore();
  }

  /* ================= 場景 1：固體接觸熱平衡 ================= */
  function renderScenario1(ctx, w, h, state, pal, dtAnim) {
    const s1 = state.s1;
    const isMicro = state.viewMode === 'micro';
    const isEq = s1.isContact && Math.abs(s1.blockA.temp - s1.blockB.temp) < 0.35;

    const floorY = h - 78;
    ctx.fillStyle = pal.bench;
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = pal.benchLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    if (s1.insulated) {
      ctx.save();
      ctx.strokeStyle = pal.isDark ? 'rgba(52, 211, 153, 0.28)' : 'rgba(16, 185, 129, 0.32)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([7, 5]);
      roundRect(ctx, 26, 54, w - 52, floorY - 66, 14);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = pal.muted;
      ctx.font = '600 11px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('絕熱系統（無環境熱散失）', w - 38, floorY - 22);
      ctx.restore();
    }

    const scaleA = 0.8 + (s1.blockA.mass / 500) * 0.45;
    const scaleB = 0.8 + (s1.blockB.mass / 500) * 0.45;

    let rectA, rectB;
    const cx = w / 2;

    if (s1.layout === 'vertical') {
      const wA = 165 * scaleA;
      const hA = 76 * (0.85 + (s1.blockA.mass / 500) * 0.25);
      const wB = 165 * scaleB;
      const hB = 76 * (0.85 + (s1.blockB.mass / 500) * 0.25);

      const bY = floorY - hB - 10;
      const gap = lerp(68, 0, s1.contactAnim);
      const aY = bY - hA - gap;

      rectB = { x: cx - wB / 2, y: bY, w: wB, h: hB };
      rectA = {
        x: cx - wA / 2 + s1.blockA.dragOffsetX,
        y: aY + s1.blockA.dragOffsetY,
        w: wA,
        h: hA
      };
    } else {
      const wA = 135 * scaleA;
      const hA = 110 * (0.85 + (s1.blockA.mass / 500) * 0.25);
      const wB = 135 * scaleB;
      const hB = 110 * (0.85 + (s1.blockB.mass / 500) * 0.25);

      const gap = lerp(90, 0, s1.contactAnim);
      const totalW = wA + wB + gap;
      const startX = cx - totalW / 2;

      rectA = {
        x: startX + s1.blockA.dragOffsetX,
        y: floorY - hA - 10 + s1.blockA.dragOffsetY,
        w: wA,
        h: hA
      };
      rectB = {
        x: startX + wA + gap,
        y: floorY - hB - 10,
        w: wB,
        h: hB
      };
    }

    hitboxes.s1BlockA = rectA;
    hitboxes.s1BlockB = rectB;

    // 接觸時建立真實空間溫度梯度（接觸面過渡至介面溫度，遠端保持高／低溫）
    const touching = s1.contactAnim > 0.85;
    const kA = MATERIALS[s1.blockA.material].conductivity || 1;
    const kB = MATERIALS[s1.blockB.material].conductivity || 1;
    const seamT = (kA * s1.blockA.temp + kB * s1.blockB.temp) / (kA + kB);
    const sideA = touching ? (s1.layout === 'vertical' ? 'bottom' : 'right') : null;
    const sideB = touching ? (s1.layout === 'vertical' ? 'top' : 'left') : null;

    drawSolidBlock(ctx, rectB, s1.blockB, 'B', isMicro, state.animClock, isEq, state.showTempLabels, {
      key: 's1-B',
      dtAnim,
      seamSide: sideB,
      seamTemp: seamT
    });
    drawSolidBlock(ctx, rectA, s1.blockA, 'A', isMicro, state.animClock, isEq, state.showTempLabels, {
      key: 's1-A',
      dtAnim,
      seamSide: sideA,
      seamTemp: seamT
    });

    if (s1.contactAnim > 0.85 && state.showHeatArrows && !isEq) {
      const diff = s1.blockA.temp - s1.blockB.temp;
      const intensity = clamp(Math.abs(diff) / 40, 0.2, 1);

      if (s1.layout === 'vertical') {
        const seamY = rectB.y;
        const x1 = cx - 40, x2 = cx, x3 = cx + 40;
        const fromY = diff > 0 ? seamY - 26 : seamY + 26;
        const toY = diff > 0 ? seamY + 26 : seamY - 26;
        drawHeatArrows(ctx, x1, fromY, x1, toY, intensity, state.animClock);
        drawHeatArrows(ctx, x2, fromY, x2, toY, intensity, state.animClock);
        drawHeatArrows(ctx, x3, fromY, x3, toY, intensity, state.animClock);
      } else {
        const seamX = rectB.x;
        const midY = floorY - 60;
        const fromX = diff > 0 ? seamX - 28 : seamX + 28;
        const toX = diff > 0 ? seamX + 28 : seamX - 28;
        drawHeatArrows(ctx, fromX, midY - 24, toX, midY - 24, intensity, state.animClock);
        drawHeatArrows(ctx, fromX, midY, toX, midY, intensity, state.animClock);
        drawHeatArrows(ctx, fromX, midY + 24, toX, midY + 24, intensity, state.animClock);
      }
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '600 12px "Noto Sans TC", sans-serif';
    if (isEq) {
      ctx.fillStyle = '#10b981';
      ctx.fillText(`✔ 已達熱平衡！兩物體溫度皆為 ${s1.blockA.temp.toFixed(1)}°C，熱能不再淨轉移`, cx, 92);
    } else if (!s1.isContact) {
      ctx.fillStyle = pal.muted;
      ctx.fillText('提示：可直接拖曳方塊 A 靠攏 B，或點擊下方「開始接觸」', cx, 92);
    } else {
      const dir = s1.blockA.temp > s1.blockB.temp ? 'A → B' : 'B → A';
      ctx.fillStyle = '#f97316';
      ctx.fillText(`🔥 熱能正在轉移（${dir}）… 兩物體溫差逐漸縮小`, cx, 92);
    }
    ctx.restore();
  }

  /* ================= 通用燒杯繪製（支援真實位置對流粒子） ================= */
  function drawBeaker(ctx, x, y, w, h, liquidFrac, liquidTemp, label, pal, isMicro, clock, fieldOpts) {
    ctx.save();
    if (liquidFrac > 0.01) {
      const liqH = h * clamp(liquidFrac, 0.04, 0.88);
      const liqY = y + h - liqH;

      const grad = ctx.createLinearGradient(x, liqY, x, y + h);
      grad.addColorStop(0, tempToColor(liquidTemp, isMicro ? 0.16 : 0.72));
      grad.addColorStop(1, tempToColor(liquidTemp, isMicro ? 0.24 : 0.88));
      ctx.fillStyle = grad;
      roundRect(ctx, x + 4, liqY, w - 8, liqH - 3, [0, 0, 10, 10]);
      ctx.fill();

      // 水面波紋
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x + 6, liqY);
      ctx.lineTo(x + w - 6, liqY);
      ctx.stroke();

      // 微觀液體粒子（縮小 50%、定溫原地熱振動、溫差驅動對流）
      if (isMicro && fieldOpts) {
        drawLiquidParticles(
          ctx,
          fieldOpts.key,
          fieldOpts.count || 72,
          x + 4,
          liqY,
          w - 8,
          liqH - 3,
          liquidTemp,
          fieldOpts.sources || [],
          fieldOpts.dtAnim || 0,
          clock,
          true
        );
      }
    }

    // 燒杯玻璃外框
    ctx.strokeStyle = pal.glassStroke;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + h - 10);
    ctx.quadraticCurveTo(x, y + h, x + 10, y + h);
    ctx.lineTo(x + w - 10, y + h);
    ctx.quadraticCurveTo(x + w, y + h, x + w, y + h - 10);
    ctx.lineTo(x + w, y);
    ctx.stroke();

    // 刻度線
    ctx.strokeStyle = pal.glassStroke;
    ctx.lineWidth = 1.1;
    for (let k = 1; k <= 4; k++) {
      const ty = y + h - (h * 0.18 * k);
      ctx.beginPath();
      ctx.moveTo(x + w - 12, ty);
      ctx.lineTo(x + w - 4, ty);
      ctx.stroke();
    }

    if (label) {
      ctx.fillStyle = pal.text;
      ctx.font = '700 12px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, x + w / 2, y + h + 18);
    }
    ctx.restore();
  }

  /* ================= 場景 2：固液接觸 & 外杯內杯隔水熱平衡 ================= */
  function renderScenario2(ctx, w, h, state, pal, dtAnim) {
    const s2 = state.s2;
    const isMicro = state.viewMode === 'micro';
    const floorY = h - 78;

    ctx.fillStyle = pal.bench;
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = pal.benchLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    const cx = w / 2;

    if (s2.submode === 'solid-liquid') {
      const n = s2.solidCount;
      const bkW = n === 3 ? 250 : n === 2 ? 220 : 190;
      const bkH = 175;
      const bkX = cx - bkW / 2;
      const bkY = floorY - bkH - 6;

      let displaced = 0;
      const spacing = n === 3 ? 74 : n === 2 ? 84 : 0;
      const startX = cx - ((n - 1) * spacing) / 2;

      // 蒐集已投入固體作為液體的局部對流熱／冷源
      const convSources = [];
      for (let i = 0; i < n; i++) {
        const sol = s2.solids[i];
        displaced += sol.animProgress * (0.04 + (sol.mass / 400) * 0.05);
        if (sol.dropped && sol.animProgress >= 0.9) {
          const solCenterX = startX + i * spacing;
          const uPos = clamp((solCenterX - bkX) / bkW, 0.14, 0.86);
          convSources.push({
            u: uPos,
            v: 0.78,
            dT: sol.temp - s2.liquid.temp, // >0 熱固體向上對流；<0 冷固體向下對流
            gain: 0.25
          });
        }
      }

      const liqFrac = clamp(0.34 + (s2.liquid.mass / 500) * 0.38 + displaced, 0.25, 0.88);
      const matL = MATERIALS[s2.liquid.material];

      drawBeaker(
        ctx, bkX, bkY, bkW, bkH, liqFrac, s2.liquid.temp,
        `${matL.name} ${s2.liquid.mass}g (S=${matL.S})`, pal, isMicro, state.animClock,
        { key: 's2-sl', count: 84, sources: convSources, dtAnim }
      );

      hitboxes.s2Solids = [];
      hitboxes.s2InnerCups = [];
      let anyUndropped = false;

      for (let i = 0; i < n; i++) {
        const sol = s2.solids[i];
        const matS = MATERIALS[sol.material];
        const cubeSize = (n === 3 ? 40 : 44) + (sol.mass / 400) * (n === 3 ? 16 : 22);
        const startY = bkY - cubeSize - 36;
        const endY = bkY + bkH - cubeSize - 10;
        const cubeY = lerp(startY, endY, sol.animProgress);
        const cubeX = startX + i * spacing - cubeSize / 2;

        if (!sol.dropped) anyUndropped = true;
        hitboxes.s2Solids.push({ idx: i, x: cubeX, y: cubeY, w: cubeSize, h: cubeSize });

        const isEq = s2.reachedEq || (sol.animProgress >= 0.95 && Math.abs(s2.liquid.temp - sol.temp) < 0.35);
        drawSolidBlock(
          ctx,
          { x: cubeX, y: cubeY, w: cubeSize, h: cubeSize },
          sol,
          `${i + 1}`,
          isMicro,
          state.animClock,
          isEq,
          false,
          {
            key: `s2-sol-${i}`,
            dtAnim,
            seamSide: sol.animProgress >= 0.92 ? 'perimeter' : null,
            seamTemp: s2.liquid.temp
          }
        );

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 11.5px "Noto Sans TC", sans-serif';
        ctx.fillText(`${i + 1}.${matS.name}`, cubeX + cubeSize / 2, cubeY + cubeSize / 2 - 7);
        if (state.showTempLabels) {
          ctx.font = '700 11px "Noto Sans TC", sans-serif';
          ctx.fillStyle = 'rgba(255,255,255,0.95)';
          ctx.fillText(`${sol.temp.toFixed(1)}°C`, cubeX + cubeSize / 2, cubeY + cubeSize / 2 + 9);
        }
        ctx.restore();

        if (sol.animProgress >= 0.95 && state.showHeatArrows && !isEq) {
          const diff = s2.liquid.temp - sol.temp;
          const intensity = clamp(Math.abs(diff) / 40, 0.25, 1);
          const midX = cubeX + cubeSize / 2;
          if (diff > 0) {
            drawHeatArrows(ctx, midX, cubeY - 26, midX, cubeY - 2, intensity, state.animClock);
          } else {
            drawHeatArrows(ctx, midX, cubeY - 2, midX, cubeY - 26, intensity, state.animClock);
          }
        }
      }

      if (state.showTempLabels) {
        ctx.save();
        ctx.font = '700 12.5px "Noto Sans TC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
        const badgeX = Math.min(w - 108, bkX + bkW + 10);
        roundRect(ctx, badgeX, bkY + 40, 98, 38, 8);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`液體 ${s2.liquid.temp.toFixed(1)}°C`, badgeX + 49, bkY + 63);
        ctx.restore();
      }

      if (anyUndropped) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '600 11.5px "Noto Sans TC", sans-serif';
        ctx.fillStyle = pal.muted;
        ctx.fillText(
          n > 1 ? '提示：可點擊上方任一固體個別投入，或按下方「全部投入杯中」' : '提示：可點擊上方固體或按下方「投入杯中」',
          cx, 72
        );
        ctx.restore();
      }
    } else {
      // ===== 子模式 B：外杯＋內杯隔水熱平衡（液體不混合，隔杯壁傳熱＋雙邊對流） =====
      const outer = s2.cups[0];
      const innerCount = s2.cupCount - 1; // 1 個內杯（兩杯情境）或 2 個內杯（三杯情境）
      const bigW = innerCount === 2 ? 276 : 230;
      const bigH = 175;
      const bigX = cx - bigW / 2;
      const bigY = floorY - bigH - 6;

      const innerW = innerCount === 2 ? 96 : 112;
      const innerH = 122;
      const innerSpacing = innerCount === 2 ? 124 : 0;
      const innerStartX = cx - ((innerCount - 1) * innerSpacing) / 2;

      // 計算外杯排開液面與外杯內部的對流熱／冷源（由已浸入的內杯驅動）
      let displaced = 0;
      const outerConvSources = [];
      for (let k = 0; k < innerCount; k++) {
        const inner = s2.cups[k + 1];
        displaced += inner.animProgress * 0.08;
        if (inner.dropped && inner.animProgress >= 0.9) {
          const icx = innerStartX + k * innerSpacing;
          outerConvSources.push({
            u: clamp((icx - bigX) / bigW, 0.16, 0.84),
            v: 0.65,
            dT: inner.temp - outer.temp, // 內杯比外杯熱 → 內杯旁上升；內杯比外杯冷 → 內杯旁下沉
            gain: 0.24
          });
        }
      }

      const outerLiqFrac = clamp(0.36 + (outer.mass / 400) * 0.36 + displaced, 0.30, 0.82);

      // 1. 繪製下方大外杯與外杯液體粒子
      drawBeaker(
        ctx, bigX, bigY, bigW, bigH, outerLiqFrac, outer.temp,
        `下方外杯（水 ${outer.mass}g）`, pal, isMicro, state.animClock,
        { key: 's2-outer', count: 92, sources: outerConvSources, dtAnim }
      );

      // 2. 繪製 1 或 2 個獨立內杯（降入外杯液體中，杯口高於外杯液面、不混合！）
      hitboxes.s2Solids = [];
      hitboxes.s2InnerCups = [];
      let anyWaiting = false;

      for (let k = 0; k < innerCount; k++) {
        const cupIdx = k + 1;
        const inner = s2.cups[cupIdx];
        const icx = innerStartX + k * innerSpacing;
        const ix = icx - innerW / 2;
        const startY = bigY - innerH - 22;
        const endY = bigY + bigH - innerH - 14; // 浸在外杯水中但杯底略離外杯底、杯口高於水面
        const iy = lerp(startY, endY, inner.animProgress);

        if (!inner.dropped) anyWaiting = true;
        hitboxes.s2InnerCups.push({ idx: cupIdx, x: ix, y: iy, w: innerW, h: innerH });

        // 先為內杯畫一層半透明底背景，讓內杯杯壁與外杯液體視覺分離清楚
        ctx.save();
        roundRect(ctx, ix + 1, iy, innerW - 2, innerH, [0, 0, 10, 10]);
        ctx.fillStyle = pal.isDark ? 'rgba(15, 23, 42, 0.72)' : 'rgba(248, 250, 252, 0.72)';
        ctx.fill();
        ctx.restore();

        // 內杯內部的對流（浸入後由外杯透過兩側杯壁驅動對流）
        const innerSources = (inner.dropped && inner.animProgress >= 0.9)
          ? [{ mode: 'walls', dT: outer.temp - inner.temp, gain: 0.24 }]
          : [];
        const innerLiqFrac = clamp(0.32 + (inner.mass / 300) * 0.48, 0.28, 0.80);

        drawBeaker(
          ctx, ix, iy, innerW, innerH, innerLiqFrac, inner.temp, '', pal, isMicro, state.animClock,
          { key: `s2-inner-${cupIdx}`, count: 44, sources: innerSources, dtAnim }
        );

        // 內杯標籤與溫度牌
        if (state.showTempLabels) {
          ctx.save();
          ctx.fillStyle = 'rgba(15, 23, 42, 0.80)';
          roundRect(ctx, icx - 44, iy + 6, 88, 34, 7);
          ctx.fill();
          ctx.strokeStyle = inner.color;
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = '800 12px "Noto Sans TC", sans-serif';
          ctx.fillText(`${inner.label} ${inner.temp.toFixed(1)}°C`, icx, iy + 18);
          ctx.font = '500 10px "Noto Sans TC", sans-serif';
          ctx.fillStyle = '#cbd5e1';
          ctx.fillText(`水 ${inner.mass}g（不混合）`, icx, iy + 32);
          ctx.restore();
        }

        // 隔著內杯左右杯壁的熱流箭頭
        const isEqCup = Math.abs(outer.temp - inner.temp) < 0.35;
        if (inner.animProgress >= 0.95 && state.showHeatArrows && !isEqCup) {
          const diff = outer.temp - inner.temp; // >0 外杯傳進內杯
          const intensity = clamp(Math.abs(diff) / 40, 0.25, 1);
          const arrowY = iy + innerH * 0.68;
          if (diff > 0) {
            drawHeatArrows(ctx, ix - 22, arrowY, ix + 6, arrowY, intensity, state.animClock);
            drawHeatArrows(ctx, ix + innerW + 22, arrowY, ix + innerW - 6, arrowY, intensity, state.animClock);
          } else {
            drawHeatArrows(ctx, ix + 6, arrowY, ix - 22, arrowY, intensity, state.animClock);
            drawHeatArrows(ctx, ix + innerW - 6, arrowY, ix + innerW + 22, arrowY, intensity, state.animClock);
          }
        }
      }

      // 外杯溫度牌（右側）
      if (state.showTempLabels) {
        ctx.save();
        ctx.font = '700 12.5px "Noto Sans TC", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        const badgeX = Math.min(w - 108, bigX + bigW + 8);
        roundRect(ctx, badgeX, bigY + 46, 100, 38, 8);
        ctx.fill();
        ctx.strokeStyle = outer.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`外杯 ${outer.temp.toFixed(1)}°C`, badgeX + 50, bigY + 69);
        ctx.restore();
      }

      if (anyWaiting) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '600 11.5px "Noto Sans TC", sans-serif';
        ctx.fillStyle = pal.muted;
        ctx.fillText(
          innerCount > 1 ? '提示：可點擊上方任一內杯個別放入，或按下方「放入外杯中」（隔水不混合）' : '提示：可點擊上方內杯或按下方「放入外杯中」（隔水不混合）',
          cx, 72
        );
        ctx.restore();
      }
    }
  }

  /* ================= 場景 3：比熱探究實驗 ================= */
  function drawHeatingStation(ctx, cx, floorY, beaker, isHeating, stirring, power, pal, isMicro, clock, showTempLabels, fieldKey, dtAnim) {
    const mat = MATERIALS[beaker.material];
    const bkW = 104;
    const bkH = 114;
    const standTopY = floorY - 255;
    const ringY = floorY - 92;
    const bkX = cx - bkW / 2;
    const bkY = ringY - bkH - 4;

    // 鐵架與鐵環
    ctx.save();
    ctx.strokeStyle = pal.metalStand;
    ctx.fillStyle = pal.metalStand;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - 72, floorY);
    ctx.lineTo(cx - 72, standTopY);
    ctx.stroke();
    ctx.fillRect(cx - 95, floorY - 7, 90, 7);
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - 72, ringY);
    ctx.lineTo(cx + 62, ringY);
    ctx.stroke();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 56, ringY - 3);
    ctx.lineTo(cx + 56, ringY - 3);
    ctx.stroke();
    ctx.strokeStyle = pal.metalStand;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx - 72, standTopY + 18);
    ctx.lineTo(cx + 8, standTopY + 18);
    ctx.stroke();
    ctx.restore();

    // 酒精燈
    const lampW = 58;
    const lampH = 44;
    const lampX = cx - lampW / 2;
    const lampY = floorY - lampH - 4;
    ctx.save();
    ctx.fillStyle = pal.isDark ? 'rgba(226, 232, 240, 0.16)' : 'rgba(255, 255, 255, 0.85)';
    ctx.strokeStyle = pal.glassStroke;
    ctx.lineWidth = 2;
    roundRect(ctx, lampX, lampY, lampW, lampH, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(244, 114, 182, 0.45)';
    roundRect(ctx, lampX + 3, lampY + 14, lampW - 6, lampH - 17, [0, 0, 8, 8]);
    ctx.fill();
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(cx - 8, lampY - 9, 16, 9);

    if (isHeating) {
      const pScale = 0.75 + (power / 1000) * 0.55;
      const flicker = Math.sin(clock * 22 + cx) * 2.5;
      const flameH = 34 * pScale + flicker;
      const flameW = 15 * pScale;

      const fGrad = ctx.createRadialGradient(cx, lampY - 12, 2, cx, lampY - 12 - flameH * 0.4, flameH);
      fGrad.addColorStop(0, '#fef08a');
      fGrad.addColorStop(0.45, '#f97316');
      fGrad.addColorStop(1, 'rgba(239, 68, 68, 0)');

      ctx.fillStyle = fGrad;
      ctx.beginPath();
      ctx.moveTo(cx - flameW, lampY - 10);
      ctx.quadraticCurveTo(cx - flameW * 0.6, lampY - 10 - flameH * 0.7, cx + flicker * 0.3, lampY - 10 - flameH);
      ctx.quadraticCurveTo(cx + flameW * 0.6, lampY - 10 - flameH * 0.7, cx + flameW, lampY - 10);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 燒杯與物質（加熱時底部中央為熱源驅動上升對流）
    const fillFrac = 0.28 + (beaker.mass / 300) * 0.52;
    const heatSources = isHeating && mat.phase === 'liquid'
      ? [{ u: 0.5, v: 0.92, dT: 32 * (power / 500), gain: 0.26 }]
      : [];
    drawBeaker(
      ctx, bkX, bkY, bkW, bkH, fillFrac, beaker.temp, '', pal, isMicro, clock,
      { key: fieldKey, count: 54, sources: heatSources, dtAnim }
    );

    // 沸騰氣泡
    if (beaker.isBoiling && isHeating) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 1.5;
      for (let b = 0; b < 6; b++) {
        const bx = bkX + 18 + ((b * 15) % (bkW - 36));
        const prog = (clock * 1.4 + b * 0.19) % 1;
        const by = bkY + bkH - 12 - prog * (bkH * fillFrac - 14);
        ctx.beginPath();
        ctx.arc(bx, by, 3 + (b % 2), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 攪拌器
    const stirOffset = (isHeating && stirring) ? Math.sin(clock * 5.5) * 14 : 0;
    ctx.save();
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx + 22, standTopY + 12 + stirOffset);
    ctx.lineTo(cx + 22, bkY + bkH - 24 + stirOffset);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx + 4, bkY + bkH - 24 + stirOffset, 20, 4, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 懸吊溫度計
    const thX = cx;
    const thTop = standTopY + 14;
    const thBot = bkY + bkH - 24;
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    roundRect(ctx, thX - 4, thTop, 8, thBot - thTop, 4);
    ctx.fill();
    ctx.stroke();

    const fracT = clamp((beaker.temp + 10) / 120, 0.05, 0.96);
    const colH = (thBot - thTop - 10) * fracT;
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(thX - 2, thBot - colH, 4, colH);
    ctx.beginPath();
    ctx.arc(thX, thBot + 2, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (showTempLabels) {
      ctx.save();
      const dT = beaker.temp - beaker.initTemp;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      roundRect(ctx, cx - 64, standTopY - 36, 128, 42, 8);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.font = '800 13.5px "Noto Sans TC", sans-serif';
      ctx.fillText(`${beaker.temp.toFixed(1)}°C (ΔT +${dT.toFixed(1)})`, cx, standTopY - 19);
      ctx.font = '500 11px "Noto Sans TC", sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(`${beaker.mass}g ${mat.name}・S=${mat.S}`, cx, standTopY - 3);
      ctx.restore();
    }
  }

  function renderScenario3(ctx, w, h, state, pal, dtAnim) {
    const s3 = state.s3;
    const isMicro = state.viewMode === 'micro';
    const floorY = h - 78;

    ctx.fillStyle = pal.bench;
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = pal.benchLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    if (s3.beakerCount === 1) {
      drawHeatingStation(
        ctx, w / 2 + 12, floorY, s3.beakers[0],
        s3.heating, s3.stirring, s3.power, pal, isMicro, state.animClock, state.showTempLabels, 's3-b0', dtAnim
      );
    } else {
      drawHeatingStation(
        ctx, w * 0.30, floorY, s3.beakers[0],
        s3.heating, s3.stirring, s3.power, pal, isMicro, state.animClock, state.showTempLabels, 's3-b0', dtAnim
      );
      drawHeatingStation(
        ctx, w * 0.74, floorY, s3.beakers[1],
        s3.heating, s3.stirring, s3.power, pal, isMicro, state.animClock, state.showTempLabels, 's3-b1', dtAnim
      );
    }
  }

  function render(canvas, state) {
    const { ctx, w, h } = setupCanvas(canvas);
    const pal = getPalette();
    const dispState = global.HeatState.getDisplayState ? global.HeatState.getDisplayState(state) : state;

    const dtAnim = Math.max(0, state.animClock - lastFieldClock);
    lastFieldClock = state.animClock;

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    if (dispState.scenario === 'solid-contact') {
      renderScenario1(ctx, w, h, dispState, pal, dtAnim);
    } else if (dispState.scenario === 'mix-equilibrium') {
      renderScenario2(ctx, w, h, dispState, pal, dtAnim);
    } else if (dispState.scenario === 'specific-heat') {
      renderScenario3(ctx, w, h, dispState, pal, dtAnim);
    }

    if (state.inspectTime !== null) {
      ctx.save();
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, w - 4, h - 4);
      ctx.restore();
    }
  }

  global.HeatRenderer = { render, hitboxes };
})(window);
