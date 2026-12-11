/* ==========================================================================
   主進入點與 60fps 動畫迴圈
   ========================================================================== */

(function () {
  'use strict';

  const { state } = window.HeatState;
  const { step } = window.HeatPhysics;
  const { render: renderSim } = window.HeatRenderer;
  const { render: renderChart } = window.HeatChart;
  const { init: initUI, updateDynamicUI } = window.HeatUI;

  window.addEventListener('DOMContentLoaded', () => {
    const simCanvas = document.getElementById('sim-canvas');
    const chartCanvas = document.getElementById('chart-canvas');

    initUI();

    // 初始化畫布繪圖註記工具（預設收合於左下角）
    let sketch = null;
    if (window.SketchLayer) {
      sketch = window.SketchLayer.create(simCanvas, {
        hitTest: (sx, sy) => {
          const hb = window.HeatRenderer.hitboxes;
          if (state.scenario === 'solid-contact' && hb.s1BlockA) {
            const r = hb.s1BlockA;
            return sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h;
          }
          if (state.scenario === 'mix-equilibrium') {
            if (state.s2.submode === 'solid-liquid') {
              return (hb.s2Solids || []).some((b) =>
                !state.s2.solids[b.idx].dropped && sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h
              );
            } else {
              return (hb.s2InnerCups || []).some((b) =>
                !state.s2.cups[b.idx].dropped && sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h
              );
            }
          }
          return false;
        }
      }, {
        position: 'bottom-left',
        collapsed: true,
        theme: state.theme,
        exportButton: true
      });
      window.HeatSketch = sketch;
    }

    let lastTime = performance.now();
    let uiTimer = 0;

    function loop(now) {
      const dtReal = (now - lastTime) / 1000;
      lastTime = now;

      step(state, dtReal);
      renderSim(simCanvas, state);
      renderChart(chartCanvas, state);
      if (sketch) sketch.redraw();

      // 約每秒更新 15 次文字數值以維持流暢效能
      uiTimer += dtReal;
      if (uiTimer >= 0.066) {
        uiTimer = 0;
        updateDynamicUI();
      }

      requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);
  });
})();
