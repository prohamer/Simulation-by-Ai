(function (global) {
  'use strict';

  const ElectroLab = (global.ElectroLab = global.ElectroLab || {});

  function bootstrap() {
    const wrapper = document.getElementById('canvas-wrapper');
    const canvas = document.getElementById('sim-canvas');
    const ctx = canvas.getContext('2d');

    function resizeCanvas() {
      const rect = wrapper.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.floor(rect.width));
      const h = Math.max(380, Math.floor(rect.height));

      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const state = ElectroLab.state;
      const prevBenchY = state.benchY;
      state.width = w;
      state.height = h;
      state.benchY = Math.max(310, h - 98);

      if (prevBenchY) {
        const dy = state.benchY - prevBenchY;
        for (const c of state.conductors) {
          c.y += dy;
          c.x = Math.max(85, Math.min(w - 85, c.x));
          if (c.type === 'pithball') {
            // The pendulum is driven by its pivot: move the pivot (and ball) with the bench too
            c.pivotY += dy;
            c.ballY += dy;
          }
        }
        for (const r of state.rods) {
          r.y = Math.max(64, Math.min(state.benchY - 38, r.y + dy));
          r.x = Math.max(r.width * 0.5 + 8, Math.min(w - r.width * 0.5 - 8, r.x));
        }
      }
      if (ElectroLab.sketch) {
        ElectroLab.sketch.redraw();
      }
    }

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    ElectroLab.ui.initUI(canvas);
    ElectroLab.physics.loadScenario('friction');
    document.getElementById('chk-allow-contact').checked = ElectroLab.state.allowContact;
    ElectroLab.ui.resetHistory();
    ElectroLab.ui.syncAllUI();
    if (ElectroLab.tasks) {
      ElectroLab.tasks.initTasks();
    }

    // Initialize collapsible Canvas SketchLayer annotation tools
    if (global.SketchLayer) {
      ElectroLab.sketch = global.SketchLayer.create(
        canvas,
        {
          toWorld: (sx, sy) => ({ x: sx, y: sy }),
          toScreen: (x, y) => ({ x: x, y: y }),
          zoom: () => 1,
          snapPoints: () => {
            const state = ElectroLab.state;
            const pts = [];
            for (const c of state.conductors) {
              if (c.type === 'electroscope') {
                pts.push({ x: c.x, y: c.y + c.knobOffsetY });
                pts.push({ x: c.x, y: c.y + c.hingeOffsetY });
              } else {
                pts.push({ x: c.x, y: c.y });
              }
            }
            for (const r of state.rods) {
              pts.push(ElectroLab.physics.getRodTip(r));
            }
            pts.push(ElectroLab.physics.getGroundTerminalPos());
            return pts;
          },
          hitTest: (sx, sy) => ElectroLab.ui.isHostInteractiveHit(sx, sy)
        },
        {
          position: 'top-left',
          collapsed: true,
          theme: ElectroLab.state.theme,
          units: { perWorld: 0.1, label: 'cm', decimals: 1 }
        }
      );
    }

    let lastTime = performance.now();
    let uiSyncAccum = 0;

    function loop(now) {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      ElectroLab.physics.stepPhysics(dt);
      ElectroLab.renderer.render(ctx);

      uiSyncAccum += dt;
      if (uiSyncAccum >= 0.12) {
        uiSyncAccum = 0;
        ElectroLab.ui.syncAllUI();
      }

      requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})(window);
