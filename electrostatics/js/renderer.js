(function (global) {
  'use strict';

  const ElectroLab = (global.ElectroLab = global.ElectroLab || {});

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function drawTinyParticle(ctx, x, y, sign, radius, theme) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = sign > 0 ? theme.protonFill : theme.electronFill;
    ctx.fill();
  }

  function drawChargeDot(ctx, x, y, sign, radius, theme, isElectron) {
    ctx.save();
    if (isElectron) {
      ctx.beginPath();
      ctx.arc(x, y, radius + 3, 0, Math.PI * 2);
      ctx.fillStyle = theme.electronGlow;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = sign > 0 ? theme.protonFill : theme.electronFill;
    ctx.fill();

    ctx.strokeStyle = sign > 0 ? theme.protonText : theme.electronText;
    ctx.lineWidth = Math.max(1.5, radius * 0.28);
    ctx.lineCap = 'round';
    const len = radius * 0.52;
    ctx.beginPath();
    ctx.moveTo(x - len, y);
    ctx.lineTo(x + len, y);
    if (sign > 0) {
      ctx.moveTo(x, y - len);
      ctx.lineTo(x, y + len);
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Draw exactly n identical charge symbols inside one column cell of a rod (w × h, centred on cx, cy).
   * 1 → centre, 2 → stacked pair, 3+ → two columns × ceil(n/2) rows, shrinking to fit.
   * The number of symbols drawn therefore always equals the net charge.
   */
  function drawChargeStack(ctx, cx, cy, n, sign, theme, cellW, cellH) {
    if (n <= 0) return;
    const isE = sign < 0;
    if (n === 1) {
      drawChargeDot(ctx, cx, cy, sign, 5.8, theme, isE);
      return;
    }
    if (n === 2) {
      drawChargeDot(ctx, cx, cy - 7.5, sign, 5.8, theme, isE);
      drawChargeDot(ctx, cx, cy + 7.5, sign, 5.8, theme, isE);
      return;
    }
    const rows = Math.ceil(n / 2);
    const dy = cellH / rows;
    const dx = cellW * 0.5;
    const r = Math.max(2.4, Math.min(4.2, dy * 0.44, dx * 0.48));
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 2);
      const col = i % 2;
      const lastSingle = col === 0 && i === n - 1; // odd count: centre the last one
      const x = lastSingle ? cx : cx + (col === 0 ? -dx * 0.5 : dx * 0.5);
      const y = cy - cellH * 0.5 + dy * (row + 0.5);
      drawChargeDot(ctx, x, y, sign, r, theme, false);
    }
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, label) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = 9;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();

    if (label) {
      const mx = (x1 + x2) * 0.5;
      const my = (y1 + y2) * 0.5 - 11;
      ctx.font = '700 11.5px "Noto Sans TC", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, mx, my);
    }
    ctx.restore();
  }

  function drawBackground(ctx, state, theme) {
    const { width, height, benchY } = state;
    ctx.fillStyle = theme.canvasBg;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = theme.gridDot;
    const step = 28;
    for (let x = step; x < width; x += step) {
      for (let y = step; y < benchY; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = theme.benchShadow;
    ctx.fillRect(0, benchY - 4, width, 6);

    ctx.fillStyle = theme.benchTop;
    ctx.fillRect(0, benchY, width, height - benchY);

    ctx.strokeStyle = theme.benchEdge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, benchY);
    ctx.lineTo(width, benchY);
    ctx.stroke();
  }

  /**
   * Draw fixed Earth Ground Terminal (⏚) on the bench right side
   */
  function drawGroundTerminal(ctx, state, theme) {
    const pos = ElectroLab.physics.getGroundTerminalPos();
    const highlight = state.hoverGroundTerm || state.wireToolActive || !!state.draftWire;

    ctx.save();
    drawRoundedRect(ctx, pos.x - 44, pos.y - 14, 88, 44, 12);
    ctx.fillStyle = theme.groundTermBg;
    ctx.fill();
    ctx.strokeStyle = theme.groundTermStroke;
    ctx.lineWidth = highlight ? 2.4 : 1.5;
    ctx.stroke();

    // Earth symbol ⏚
    const gx = pos.x - 20;
    const gy = pos.y + 4;
    ctx.strokeStyle = theme.groundTermStroke;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(gx, gy - 8);
    ctx.lineTo(gx, gy);
    ctx.moveTo(gx - 10, gy);
    ctx.lineTo(gx + 10, gy);
    ctx.moveTo(gx - 7, gy + 4);
    ctx.lineTo(gx + 7, gy + 4);
    ctx.moveTo(gx - 3.5, gy + 8);
    ctx.lineTo(gx + 3.5, gy + 8);
    ctx.stroke();

    ctx.font = '700 11.5px "Noto Sans TC", sans-serif';
    ctx.fillStyle = theme.groundTermStroke;
    ctx.textAlign = 'left';
    ctx.fillText('接地座', pos.x - 4, pos.y + 4);

    ctx.font = '500 9.5px "Noto Sans TC", sans-serif';
    ctx.fillStyle = theme.labelText;
    ctx.globalAlpha = 0.72;
    ctx.fillText('拖曳拉線', pos.x - 4, pos.y + 18);

    ctx.restore();
  }

  /**
   * Helper to get bezier control point & midpoint for a wire
   */
  function getWireGeometry(p1, p2) {
    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    const sag = Math.min(72, Math.max(22, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.22));
    const cx = mx;
    const cy = my + sag;
    // Point at t = 0.5 on quadratic bezier
    const midX = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
    const midY = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;
    return { cx, cy, midX, midY };
  }

  function drawWires(ctx, state, theme) {
    for (const w of state.wires) {
      const p1 = ElectroLab.physics.getWireEndpointPos(w.from, state);
      const p2 = ElectroLab.physics.getWireEndpointPos(w.to, state);
      if (!p1 || !p2) continue;

      const isGround = w.from.kind === 'ground' || w.to.kind === 'ground';
      const isSelected = state.selectedWireId === w.id;
      const wireColor = isGround ? theme.groundWire : theme.connectWire;
      const geom = getWireGeometry(p1, p2);

      ctx.save();
      // Subtle glow halo when wire is selected
      if (isSelected) {
        ctx.strokeStyle = wireColor;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(geom.cx, geom.cy, p2.x, p2.y);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = wireColor;
      ctx.lineWidth = isSelected ? 4 : 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.quadraticCurveTo(geom.cx, geom.cy, p2.x, p2.y);
      ctx.stroke();

      // Terminal clips
      for (const pt of [p1, p2]) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = wireColor;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Clickable delete badge (✕) ONLY appears after clicking/selecting the wire!
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(geom.midX, geom.midY, 10.5, 0, Math.PI * 2);
        ctx.fillStyle = theme.labelBg;
        ctx.fill();
        ctx.strokeStyle = wireColor;
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.strokeStyle = wireColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(geom.midX - 3.6, geom.midY - 3.6);
        ctx.lineTo(geom.midX + 3.6, geom.midY + 3.6);
        ctx.moveTo(geom.midX + 3.6, geom.midY - 3.6);
        ctx.lineTo(geom.midX - 3.6, geom.midY + 3.6);
        ctx.stroke();
      }

      // Active electron flow arrow along wire
      if (state.showFlowArrows && w.flowDir) {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = (dx / len) * w.flowDir;
        const uy = (dy / len) * w.flowDir;
        const ax1 = geom.midX - ux * 22;
        const ay1 = geom.midY - 22 - uy * 22;
        const ax2 = geom.midX + ux * 22;
        const ay2 = geom.midY - 22 + uy * 22;
        drawArrow(ctx, ax1, ay1, ax2, ay2, theme.groundFlow, 'e⁻ 流向');
      }

      ctx.restore();
    }

    // Draft wire while dragging
    if (state.draftWire) {
      const p1 = ElectroLab.physics.getWireEndpointPos(state.draftWire.from, state);
      if (p1) {
        const p2 = { x: state.draftWire.curX, y: state.draftWire.curY };
        const geom = getWireGeometry(p1, p2);
        ctx.save();
        ctx.strokeStyle = theme.wireDraft;
        ctx.lineWidth = 2.8;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.quadraticCurveTo(geom.cx, geom.cy, p2.x, p2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(p1.x, p1.y, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = theme.wireDraft;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p2.x, p2.y, 6.5, 0, Math.PI * 2);
        ctx.strokeStyle = theme.wireDraft;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function qHidden() {
    return !!(ElectroLab.ui && ElectroLab.ui.isChargeHidden && ElectroLab.ui.isChargeHidden());
  }

  function fmtQ(q) {
    if (qHidden()) return '?';
    const cleanQ = Math.round(q * 10) / 10;
    const qStr = Number.isInteger(cleanQ) ? String(cleanQ) : cleanQ.toFixed(1);
    return cleanQ > 0 ? '+' + qStr : qStr;
  }

  function drawConductorLabel(ctx, x, benchY, name, q, isSelected, theme) {
    const qText = fmtQ(q);
    const fullText = name + ' (Q=' + qText + ')';

    ctx.save();
    ctx.font = '600 11.5px "Noto Sans TC", sans-serif';
    const tw = ctx.measureText(fullText).width;
    const pw = tw + 16;
    const ph = 23;
    const px = x - pw * 0.5;
    const py = benchY + 10;

    drawRoundedRect(ctx, px, py, pw, ph, 11.5);
    ctx.fillStyle = theme.labelBg;
    ctx.fill();
    ctx.strokeStyle = isSelected ? theme.sphereSelected : theme.labelBorder;
    ctx.lineWidth = isSelected ? 2 : 1;
    ctx.stroke();

    ctx.fillStyle = theme.labelText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fullText, x, py + ph * 0.5 + 0.5);
    ctx.restore();
  }

  function drawMetalSphere(ctx, sphere, state, theme) {
    const { x, y, radius } = sphere;
    const benchY = state.benchY;
    const isSelected = state.selectedId === sphere.id;
    const q = ElectroLab.physics.getCharge(sphere);

    ctx.save();

    // Stand
    const standTop = y + radius - 2;
    const standW = 12;
    ctx.fillStyle = theme.standRod;
    ctx.fillRect(x - standW * 0.5, standTop, standW, benchY - standTop - 8);
    ctx.fillStyle = theme.standHighlight;
    ctx.fillRect(x - standW * 0.28, standTop, 3, benchY - standTop - 8);

    drawRoundedRect(ctx, x - 34, benchY - 12, 68, 12, 5);
    ctx.fillStyle = theme.standBase;
    ctx.fill();

    // Metallic Body
    const grad = ctx.createRadialGradient(
      x - radius * 0.32,
      y - radius * 0.32,
      radius * 0.08,
      x,
      y,
      radius
    );
    grad.addColorStop(0, theme.sphereGradInner);
    grad.addColorStop(0.62, theme.sphereGradMid);
    grad.addColorStop(1, theme.sphereGradOuter);

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // 2D Polarization magnitude & angle (points toward electron accumulation!)
    const polX = sphere.polarizationX || 0;
    const polY = sphere.polarizationY || 0;
    const polMag = Math.hypot(polX, polY);
    const polAngle = Math.atan2(polY, polX);

    // Induction Zone Shading (true 2D orientation!)
    if (state.showFieldHints && polMag > 0.12) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius - 1, 0, Math.PI * 2);
      ctx.clip();
      ctx.translate(x, y);
      ctx.rotate(polAngle);
      // +X after rotation points toward accumulated electrons (negative side)
      ctx.fillStyle = theme.hintNeg;
      ctx.fillRect(0, -radius, radius, radius * 2);
      ctx.fillStyle = theme.hintPos;
      ctx.fillRect(-radius, -radius, radius, radius * 2);
      ctx.restore();
    }

    if (isSelected) {
      ctx.beginPath();
      ctx.arc(x, y, radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = theme.sphereSelected;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = theme.sphereStroke;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Charges
    if (state.viewMode === 'micro') {
      for (const p of sphere.protons) {
        drawChargeDot(ctx, x + p.lx, y + p.ly, 1, 6.2, theme, false);
      }
      for (const e of sphere.electrons) {
        drawChargeDot(ctx, x + e.lx, y + e.ly, -1, 5.4, theme, true);
      }
    } else if (state.viewMode === 'dense') {
      // High-density particle view: ~72 vibrating atomic nuclei + free electron sea (color-only)
      const now = performance.now() * 0.006;
      const rings = [
        { r: radius * 0.8, n: 28 },
        { r: radius * 0.56, n: 22 },
        { r: radius * 0.34, n: 14 },
        { r: radius * 0.14, n: 8 }
      ];
      let idx = 0;
      const maxR = radius - 5;
      // 1. Fixed atomic nuclei with tiny thermal lattice vibration
      for (const ring of rings) {
        for (let i = 0; i < ring.n; i++) {
          const a = (i / ring.n) * Math.PI * 2 + ring.r * 0.03;
          const jx = Math.sin(now * 2.1 + idx * 1.7) * 0.7;
          const jy = Math.cos(now * 1.9 + idx * 2.3) * 0.7;
          drawTinyParticle(ctx, x + Math.cos(a) * ring.r + jx, y + Math.sin(a) * ring.r + jy, 1, 2.3, theme);
          idx++;
        }
      }
      // 2. Dense free electron sea drifting in 2D with (polX, polY) + lively thermal motion
      const eCount = Math.max(12, Math.min(130, 72 - q * 6));
      const shiftX = polX * (radius * 0.72);
      const shiftY = polY * (radius * 0.72);
      for (let i = 0; i < eCount; i++) {
        const gAngle = i * 2.39996;
        const gR = Math.sqrt((i + 0.5) / eCount) * (radius - 7);
        let lx = Math.cos(gAngle) * gR + shiftX + Math.sin(now * 3.4 + i * 2.9) * 2.4;
        let ly = Math.sin(gAngle) * gR + shiftY + Math.cos(now * 3.1 + i * 3.7) * 2.4;
        const d = Math.hypot(lx, ly);
        if (d > maxR) {
          lx = (lx / d) * maxR;
          ly = (ly / d) * maxR;
        }
        drawTinyParticle(ctx, x + lx, y + ly, -1, 2.0, theme);
      }
    } else {
      // Macro view: true 2D induced charge orientation along polAngle!
      const rSurface = radius - 15;
      if (q === 0 && polMag > 0.12) {
        const count = Math.min(4, Math.max(2, Math.round(polMag * 9)));
        for (let i = 0; i < count; i++) {
          const dAng = (i - (count - 1) * 0.5) * 0.42;
          const negAng = polAngle + dAng;
          const posAng = polAngle + Math.PI + dAng;
          drawChargeDot(ctx, x + Math.cos(negAng) * rSurface, y + Math.sin(negAng) * rSurface, -1, 7.2, theme, true);
          drawChargeDot(ctx, x + Math.cos(posAng) * rSurface, y + Math.sin(posAng) * rSurface, 1, 7.2, theme, false);
        }
      } else if (Math.round(Math.abs(q)) > 0) {
        const sign = q > 0 ? 1 : -1;
        const count = Math.min(12, Math.round(Math.abs(q)));
        const r = Math.min(7.2, ((Math.PI * rSurface) / count) * 0.8);
        for (let i = 0; i < count; i++) {
          const angle = (i / count) * Math.PI * 2;
          drawChargeDot(ctx, x + Math.cos(angle) * rSurface, y + Math.sin(angle) * rSurface, sign, r, theme, sign < 0);
        }
      }
    }

    const v = ElectroLab.physics.getSpherePotential(sphere);
    const showV = !qHidden() && (Math.abs(sphere.radius - 56) >= 2 || q !== 0);
    const labelName = showV
      ? sphere.name + ' V=' + (v > 0 ? '+' : '') + v.toFixed(1)
      : sphere.name;
    drawConductorLabel(ctx, x, benchY, labelName, q, isSelected, theme);

    // Highlight valid target when in Faraday Cage placement mode
    if (state.cagePlaceMode && !ElectroLab.physics.getCageEnclosing(sphere.id, state)) {
      ctx.beginPath();
      ctx.arc(x, y, radius + 10, 0, Math.PI * 2);
      ctx.strokeStyle = theme.groundWire;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  /**
   * Draw Translucent Enclosing Faraday Cage Dome directly over a Metal Sphere or Gold-Leaf Electroscope
   */
  function drawFaradayCage(ctx, cage, state, theme) {
    const { x, y, radius } = cage;
    const isSelected = state.selectedId === cage.id;
    const q = ElectroLab.physics.getCharge(cage);
    const isGrounded = ElectroLab.physics.isConductorGrounded(cage, state.wires);

    ctx.save();

    // Light translucent wire-mesh dome (keeps enclosed sphere / gold-leaf electroscope 100% visible!)
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius - 2, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = theme.cageFill;
    ctx.globalAlpha = 0.22;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = 1;

    ctx.strokeStyle = theme.cageMesh;
    ctx.lineWidth = 1.1;
    const step = 18;
    for (let gx = x - radius; gx <= x + radius; gx += step) {
      ctx.beginPath();
      ctx.moveTo(gx, y - radius);
      ctx.lineTo(gx, y + radius);
      ctx.stroke();
    }
    for (let gy = y - radius; gy <= y + radius; gy += step) {
      ctx.beginPath();
      ctx.moveTo(x - radius, gy);
      ctx.lineTo(x + radius, gy);
      ctx.stroke();
    }
    ctx.restore();

    // Thick conducting outer rim
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.strokeStyle = isGrounded ? theme.groundWire : theme.cageShell;
    ctx.lineWidth = 3.4;
    ctx.stroke();

    if (isSelected) {
      ctx.beginPath();
      ctx.arc(x, y, radius + 6, 0, Math.PI * 2);
      ctx.strokeStyle = theme.sphereSelected;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Outer shell charges (Micro vs Dense vs Macro)
    if (state.viewMode === 'micro') {
      for (const p of cage.protons) {
        drawChargeDot(ctx, x + p.lx, y + p.ly, 1, 5.2, theme, false);
      }
      for (const e of cage.electrons) {
        drawChargeDot(ctx, x + e.lx, y + e.ly, -1, 4.6, theme, true);
      }
    } else if (state.viewMode === 'dense') {
      const now = performance.now() * 0.006;
      const rShell = radius - 8;
      const nP = 80;
      const polX = cage.polarizationX || 0;
      const polY = cage.polarizationY || 0;
      const polMag = Math.hypot(polX, polY);
      const polAng = Math.atan2(polY, polX);
      for (let i = 0; i < nP; i++) {
        const a = (i / nP) * Math.PI * 2;
        const j = Math.sin(now * 2 + i * 1.9) * 0.6;
        drawTinyParticle(ctx, x + Math.cos(a) * (rShell + j), y + Math.sin(a) * (rShell + j), 1, 2.1, theme);
      }
      const nE = Math.max(16, Math.min(130, nP - q * 5));
      for (let i = 0; i < nE; i++) {
        let a = (i / nE) * Math.PI * 2;
        // Shift angular density smoothly in 2D toward polAng!
        a -= Math.sin(a - polAng) * polMag * 0.65 + Math.sin(now * 3.2 + i * 2.7) * 0.04;
        drawTinyParticle(ctx, x + Math.cos(a) * (rShell - 2), y + Math.sin(a) * (rShell - 2), -1, 1.9, theme);
      }
    } else {
      const polX = cage.polarizationX || 0;
      const polY = cage.polarizationY || 0;
      const polMag = Math.hypot(polX, polY);
      const polAng = Math.atan2(polY, polX);
      const rShell = radius - 8;
      if (q === 0 && polMag > 0.1) {
        const count = Math.min(5, Math.max(2, Math.round(polMag * 10)));
        for (let i = 0; i < count; i++) {
          const dAng = (i - (count - 1) * 0.5) * 0.34;
          const negAng = polAng + dAng;
          const posAng = polAng + Math.PI + dAng;
          drawChargeDot(ctx, x + Math.cos(negAng) * rShell, y + Math.sin(negAng) * rShell, -1, 7, theme, true);
          drawChargeDot(ctx, x + Math.cos(posAng) * rShell, y + Math.sin(posAng) * rShell, 1, 7, theme, false);
        }
      } else if (Math.round(Math.abs(q)) > 0) {
        const sign = q > 0 ? 1 : -1;
        const count = Math.min(12, Math.round(Math.abs(q)));
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          drawChargeDot(ctx, x + Math.cos(ang) * rShell, y + Math.sin(ang) * rShell, sign, 7, theme, sign < 0);
        }
      }
    }

    // Top shielding status pill above the cage dome
    const qText = fmtQ(q);
    const shieldText = isGrounded
      ? '🛡️⏚ 接地雙向屏蔽 (E內=0, E外=0, Q=' + qText + ')'
      : '🛡️ 法拉第籠屏蔽 (E內=0, Q=' + qText + ')';
    ctx.font = '700 11px "Noto Sans TC", sans-serif';
    const stw = ctx.measureText(shieldText).width + 16;
    const badgeY = y - radius - 26;
    drawRoundedRect(ctx, x - stw * 0.5, badgeY, stw, 20, 10);
    ctx.fillStyle = theme.labelBg;
    ctx.fill();
    ctx.strokeStyle = isGrounded ? theme.groundWire : theme.cageShell;
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = isGrounded ? theme.groundWire : theme.cageShieldText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shieldText, x, badgeY + 10.5);

    ctx.restore();
  }

  function getElectroscopeElectronPos(scope, e) {
    const knobY = scope.y + scope.knobOffsetY;
    const hingeY = scope.y + scope.hingeOffsetY;
    const leafLen = scope.leafLength;

    if (e.u <= 0.22) {
      const t = e.u / 0.22;
      const angle = e.side * 1.4 + t * 2.2;
      const r = scope.knobRadius * 0.56;
      return {
        x: scope.x + Math.cos(angle) * r,
        y: knobY + Math.sin(angle) * r
      };
    } else if (e.u <= 0.68) {
      const t = (e.u - 0.22) / 0.46;
      return {
        x: scope.x + (e.side > 0 ? 3 : -3),
        y: knobY + scope.knobRadius + t * (hingeY - (knobY + scope.knobRadius))
      };
    } else {
      const t = (e.u - 0.68) / 0.32;
      const side = e.side >= 0 ? 1 : -1;
      const ang = side * scope.leafAngle;
      const distAlong = 10 + t * (leafLen - 14);
      return {
        x: scope.x + Math.sin(ang) * distAlong,
        y: hingeY + Math.cos(ang) * distAlong
      };
    }
  }

  function drawElectroscope(ctx, scope, state, theme) {
    const { x, y, jarWidth, jarHeight, knobRadius, knobOffsetY, hingeOffsetY, leafLength } = scope;
    const benchY = state.benchY;
    const isSelected = state.selectedId === scope.id;
    const q = ElectroLab.physics.getCharge(scope);

    const knobY = y + knobOffsetY;
    const hingeY = y + hingeOffsetY;
    const jarTop = y - jarHeight * 0.5;
    const jarBottom = y + jarHeight * 0.5;

    ctx.save();

    drawRoundedRect(ctx, x - jarWidth * 0.5, jarTop + 14, jarWidth, jarHeight - 14, 24);
    ctx.fillStyle = theme.glassFill;
    ctx.fill();
    ctx.strokeStyle = isSelected ? theme.sphereSelected : theme.glassStroke;
    ctx.lineWidth = isSelected ? 2.4 : 1.8;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - jarWidth * 0.36, jarTop + 34);
    ctx.lineTo(x - jarWidth * 0.36, jarBottom - 22);
    ctx.stroke();

    drawRoundedRect(ctx, x - jarWidth * 0.48, benchY - 8, jarWidth * 0.96, 8, 4);
    ctx.fillStyle = theme.standBase;
    ctx.fill();

    drawRoundedRect(ctx, x - 20, jarTop + 4, 40, 18, 5);
    ctx.fillStyle = theme.stopperFill;
    ctx.fill();

    ctx.strokeStyle = theme.sphereStroke;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, knobY + knobRadius - 2);
    ctx.lineTo(x, hingeY + 2);
    ctx.stroke();

    const knobGrad = ctx.createRadialGradient(x - knobRadius * 0.3, knobY - knobRadius * 0.3, 3, x, knobY, knobRadius);
    knobGrad.addColorStop(0, theme.sphereGradInner);
    knobGrad.addColorStop(0.65, theme.sphereGradMid);
    knobGrad.addColorStop(1, theme.sphereGradOuter);

    ctx.beginPath();
    ctx.arc(x, knobY, knobRadius, 0, Math.PI * 2);
    ctx.fillStyle = knobGrad;
    ctx.fill();
    ctx.strokeStyle = theme.sphereStroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const drawLeaf = (dir) => {
      ctx.save();
      ctx.translate(x, hingeY);
      ctx.rotate(-dir * scope.leafAngle);
      ctx.fillStyle = theme.goldLeaf;
      ctx.strokeStyle = theme.goldLeafStroke;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-2.5, 0);
      ctx.lineTo(2.5, 0);
      ctx.lineTo(4.2, leafLength);
      ctx.lineTo(-4.2, leafLength);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    drawLeaf(-1);
    drawLeaf(1);

    ctx.beginPath();
    ctx.arc(x, hingeY, 3.8, 0, Math.PI * 2);
    ctx.fillStyle = theme.sphereStroke;
    ctx.fill();

    if (state.viewMode === 'micro') {
      for (const p of scope.protons) {
        const pos = getElectroscopeElectronPos(scope, p);
        drawChargeDot(ctx, pos.x, pos.y, 1, 5.2, theme, false);
      }
      for (const e of scope.electrons) {
        const pos = getElectroscopeElectronPos(scope, e);
        drawChargeDot(ctx, pos.x, pos.y, -1, 4.6, theme, true);
      }
    } else if (state.viewMode === 'dense') {
      const now = performance.now() * 0.006;
      // 30 nuclei on knob + 30 on leaves
      for (let i = 0; i < 30; i++) {
        const a = i * 2.39996;
        const r = Math.sqrt((i + 0.5) / 30) * (knobRadius - 4);
        drawTinyParticle(ctx, x + Math.cos(a) * r + Math.sin(now * 2 + i) * 0.5, knobY + Math.sin(a) * r, 1, 2.0, theme);
      }
      for (let i = 0; i < 30; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const d = 10 + (Math.floor(i / 2) / 14) * (leafLength - 14);
        const ang = side * scope.leafAngle;
        drawTinyParticle(ctx, x + Math.sin(ang) * d, hingeY + Math.cos(ang) * d, 1, 2.0, theme);
      }
      const nLeafE = Math.max(4, Math.min(58, 30 - scope.leafNetCharge * 5));
      const nKnobE = Math.max(4, Math.min(58, 30 - (q - scope.leafNetCharge) * 5));
      for (let i = 0; i < nKnobE; i++) {
        const a = i * 2.39996 + 0.5;
        const r = Math.sqrt((i + 0.5) / nKnobE) * (knobRadius - 4);
        drawTinyParticle(
          ctx,
          x + Math.cos(a) * r + Math.sin(now * 3.5 + i * 2.1) * 1.8,
          knobY + Math.sin(a) * r + Math.cos(now * 3.2 + i * 2.5) * 1.8,
          -1,
          1.8,
          theme
        );
      }
      for (let i = 0; i < nLeafE; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const d = 10 + ((i / nLeafE) * (leafLength - 14));
        const ang = side * scope.leafAngle;
        drawTinyParticle(
          ctx,
          x + Math.sin(ang) * d + Math.sin(now * 3.4 + i) * 1.4,
          hingeY + Math.cos(ang) * d + Math.cos(now * 3.1 + i) * 1.4,
          -1,
          1.8,
          theme
        );
      }
    } else {
      const qLeaf = scope.leafNetCharge;
      const qKnob = q - qLeaf;
      const knobCnt = Math.min(8, Math.round(Math.abs(qKnob)));
      if (knobCnt > 0) {
        const sign = qKnob > 0 ? 1 : -1;
        const perRow = knobCnt <= 4 ? knobCnt : Math.ceil(knobCnt / 2);
        const rows = knobCnt <= 4 ? 1 : 2;
        const r = rows === 1 ? 6.5 : 5;
        const gap = rows === 1 ? 13 : 10.5;
        for (let i = 0; i < knobCnt; i++) {
          const row = Math.floor(i / perRow);
          const inRow = row === rows - 1 ? knobCnt - perRow * (rows - 1) : perRow;
          const k = i - row * perRow;
          const offset = (k - (inRow - 1) * 0.5) * gap;
          const yy = rows === 1 ? knobY : knobY + (row === 0 ? -5.5 : 5.5);
          drawChargeDot(ctx, x + offset, yy, sign, r, theme, sign < 0);
        }
      }
      if (qLeaf !== 0) {
        const sign = qLeaf > 0 ? 1 : -1;
        const cnt = Math.min(3, Math.max(1, Math.ceil(Math.abs(qLeaf) / 2)));
        for (let i = 0; i < cnt; i++) {
          const d = 22 + i * 14;
          drawChargeDot(ctx, x - Math.sin(scope.leafAngle) * d - 8, hingeY + Math.cos(scope.leafAngle) * d, sign, 6, theme, sign < 0);
          drawChargeDot(ctx, x + Math.sin(scope.leafAngle) * d + 8, hingeY + Math.cos(scope.leafAngle) * d, sign, 6, theme, sign < 0);
        }
      }
    }

    const deg = Math.round((scope.leafAngle * 180) / Math.PI);
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    ctx.fillStyle = theme.labelText;
    ctx.textAlign = 'center';
    ctx.fillText('張角 ' + deg + '°', x, jarBottom - 10);

    drawConductorLabel(ctx, x, benchY, scope.name, q, isSelected, theme);

    // Highlight valid target when in Faraday Cage placement mode
    if (state.cagePlaceMode && !ElectroLab.physics.getCageEnclosing(scope.id, state)) {
      ctx.beginPath();
      ctx.arc(x, y - 34, 112, 0, Math.PI * 2);
      ctx.strokeStyle = theme.groundWire;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  /**
   * Draw Silk or Fur Cloth for Friction Charging
   */
  function drawCloth(ctx, cloth, state, theme) {
    if (!cloth.active) return;
    const isSilk = cloth.material === 'silk';
    const left = cloth.x - cloth.width * 0.5;
    const top = cloth.y - cloth.height * 0.5;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.14)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;

    drawRoundedRect(ctx, left, top, cloth.width, cloth.height, isSilk ? 14 : 20);
    ctx.fillStyle = isSilk ? theme.silkFill : theme.furFill;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = isSilk ? theme.silkStroke : theme.furStroke;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Selection outline (cloth can now be selected, re-charged, switched or removed)
    if (state.selectedId === 'cloth') {
      drawRoundedRect(ctx, left - 5, top - 5, cloth.width + 10, cloth.height + 10, isSilk ? 17 : 23);
      ctx.strokeStyle = theme.sphereSelected;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Subtle texture lines
    ctx.save();
    drawRoundedRect(ctx, left, top, cloth.width, cloth.height, isSilk ? 14 : 20);
    ctx.clip();
    ctx.strokeStyle = isSilk ? theme.silkWeave : theme.furWeave;
    ctx.lineWidth = 1.5;
    for (let i = -cloth.height; i < cloth.width + cloth.height; i += 12) {
      ctx.beginPath();
      ctx.moveTo(left + i, top);
      ctx.lineTo(left + i - 24, top + cloth.height);
      ctx.stroke();
    }
    ctx.restore();

    // Net charge dots on cloth
    const count = Math.min(8, Math.abs(cloth.charge));
    if (count > 0) {
      const sign = cloth.charge > 0 ? 1 : -1;
      const cols = Math.ceil(count / 2);
      for (let i = 0; i < count; i++) {
        const col = Math.floor(i / 2);
        const row = i % 2;
        const cx = left + 20 + (cols > 1 ? (col / (cols - 1)) * (cloth.width - 40) : (cloth.width - 40) * 0.5);
        const cy = top + (row === 0 ? cloth.height * 0.34 : cloth.height * 0.68);
        drawChargeDot(ctx, cx, cy, sign, 6.2, theme, sign < 0);
      }
    } else if (state.viewMode === 'micro') {
      // Show a few balanced +/- pairs when neutral
      for (let i = 0; i < 3; i++) {
        const cx = left + 24 + i * 26;
        drawChargeDot(ctx, cx, cloth.y - 8, 1, 5, theme, false);
        drawChargeDot(ctx, cx + 8, cloth.y + 8, -1, 4.8, theme, true);
      }
    }

    const qText = fmtQ(cloth.charge);
    ctx.font = '700 12px "Noto Sans TC", sans-serif';
    ctx.fillStyle = theme.labelText;
    ctx.textAlign = 'center';
    ctx.fillText(cloth.name + ' (Q=' + qText + ')', cloth.x, top - 10);

    ctx.restore();
  }

  function drawRodRubAnimation(ctx, rod, theme) {
    const anim = rod.rubAnim;
    if (!anim) return;

    const isSilk = anim.clothType === 'silk';
    // Fade in quickly (0..0.15), stay solid, fade out smoothly (0.8..1.0)
    const alpha = anim.progress < 0.15 ? anim.progress / 0.15 : anim.progress > 0.8 ? (1 - anim.progress) / 0.2 : 1;
    const cx = rod.x + 28 + Math.sin(anim.progress * Math.PI * 5) * 34;
    const cy = rod.y - 16;
    const w = 66;
    const h = 44;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha)) * 0.94;
    drawRoundedRect(ctx, cx - w * 0.5, cy - h * 0.5, w, h, isSilk ? 10 : 16);
    ctx.fillStyle = isSilk ? theme.silkFill : theme.furFill;
    ctx.fill();
    ctx.strokeStyle = isSilk ? theme.silkStroke : theme.furStroke;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Texture weave lines
    ctx.save();
    drawRoundedRect(ctx, cx - w * 0.5, cy - h * 0.5, w, h, isSilk ? 10 : 16);
    ctx.clip();
    ctx.strokeStyle = isSilk ? theme.silkWeave : theme.furWeave;
    ctx.lineWidth = 1.4;
    for (let i = -h; i < w + h; i += 10) {
      ctx.beginPath();
      ctx.moveTo(cx - w * 0.5 + i, cy - h * 0.5);
      ctx.lineTo(cx - w * 0.5 + i - 18, cy + h * 0.5);
      ctx.stroke();
    }
    ctx.restore();

    ctx.font = '700 11px "Noto Sans TC", sans-serif';
    ctx.fillStyle = isSilk ? theme.silkStroke : theme.furStroke;
    ctx.textAlign = 'center';
    ctx.fillText(isSilk ? '絲絹摩擦中' : '毛皮摩擦中', cx, cy + 4);
    ctx.restore();
  }

  function drawChargedRod(ctx, rod, state, theme) {
    const left = rod.x - rod.width * 0.5;
    const top = rod.y - rod.height * 0.5;
    const handleW = rod.width * 0.34;
    const bodyW = rod.width - handleW;
    const bodyX = left + handleW;
    const isSelected = state.selectedId === rod.id;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.16)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;

    // Insulated Handle (left)
    drawRoundedRect(ctx, left, top + 2, handleW + 6, rod.height - 4, 8);
    ctx.fillStyle = theme.rodHandle;
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = theme.rodHandleAccent;
    ctx.lineWidth = 2;
    for (let i = 1; i <= 3; i++) {
      const gx = left + 12 * i;
      ctx.beginPath();
      ctx.moveTo(gx, top + 8);
      ctx.lineTo(gx, top + rod.height - 8);
      ctx.stroke();
    }

    // Rod Body — distinct look per material!
    drawRoundedRect(ctx, bodyX, top, bodyW, rod.height, 14);
    if (rod.material === 'metal') {
      const mGrad = ctx.createLinearGradient(bodyX, top, bodyX, top + rod.height);
      mGrad.addColorStop(0, theme.metalRodTop);
      mGrad.addColorStop(0.5, theme.metalRodMid);
      mGrad.addColorStop(1, theme.metalRodBot);
      ctx.fillStyle = mGrad;
      ctx.strokeStyle = theme.metalRodStroke;
    } else if (rod.material === 'plastic') {
      ctx.fillStyle = theme.plasticRodBody;
      ctx.strokeStyle = theme.plasticRodStroke;
    } else {
      // Glass rod
      ctx.fillStyle = theme.glassRodBody;
      ctx.strokeStyle = theme.glassRodStroke;
    }
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Glossy highlight streak on glass / plastic
    if (rod.material !== 'metal') {
      ctx.strokeStyle = rod.material === 'glass' ? theme.glassRodShine : theme.plasticRodShine;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bodyX + 10, top + 6);
      ctx.lineTo(bodyX + bodyW - 14, top + 6);
      ctx.stroke();
    }

    // Recharge pulse highlight for metal rod
    if (rod.rechargeFlash > 0) {
      drawRoundedRect(ctx, bodyX - 3, top - 3, bodyW + 6, rod.height + 6, 16);
      ctx.strokeStyle = 'rgba(56, 189, 248, ' + (rod.rechargeFlash * 0.85) + ')';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Selection dashed outline
    if (isSelected) {
      drawRoundedRect(ctx, left - 5, top - 5, rod.width + 10, rod.height + 10, 14);
      ctx.strokeStyle = theme.sphereSelected;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Charges on rod
    if (state.viewMode === 'dense') {
      // High-density particle mode on rod (~72 nuclei + uniformly distributed 2D electrons!)
      const now = performance.now() * 0.006;
      const q = ElectroLab.physics.getCharge(rod);
      const cols = 18;
      const rows = 4;
      const totalSlots = cols * rows; // 72

      // 1. Draw 72 fixed atomic nuclei uniformly across 18x4 grid with gentle lattice vibration
      let idx = 0;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const lx = -18 + (c / (cols - 1)) * 92;
          const ly = -10 + (r / (rows - 1)) * 20;
          const jx = Math.sin(now * 2.1 + idx * 1.3) * 0.55;
          const jy = Math.cos(now * 2.0 + idx * 1.7) * 0.55;
          drawTinyParticle(ctx, rod.x + lx + jx, rod.y + ly + jy, 1, 2.0, theme);
          idx++;
        }
      }

      const nE = Math.max(12, Math.min(130, totalSlots - q * 6));
      if (rod.isConductor) {
        // Metal rod: free electrons distributed uniformly across ALL 4 rows & 18 cols, drifting freely in 2D!
        const shiftX = (rod.polarizationX || 0) * 34;
        const shiftY = (rod.polarizationY || 0) * 7;
        for (let i = 0; i < nE; i++) {
          // 2D quasi-random R2 sequence guarantees uniform coverage of full width AND full height for ANY nE!
          const u = ((i + 0.5) * 0.7548776662) % 1;
          const v = ((i + 0.5) * 0.569840291) % 1;
          let lx = -18 + u * 92 + shiftX + Math.sin(now * 3.5 + i * 2.1) * 2.3;
          let ly = -10 + v * 20 + shiftY + Math.cos(now * 3.1 + i * 2.7) * 2.1;
          lx = Math.max(-20, Math.min(76, lx));
          ly = Math.max(-12, Math.min(12, ly));
          drawTinyParticle(ctx, rod.x + lx, rod.y + ly, -1, 1.85, theme);
        }
      } else {
        // Insulator rod: uniform across all 4 rows within each of the 6 physical columns + local dielectric shift!
        const dx = rod.dipoleX || 0;
        const dy = rod.dipoleY || 0;
        const colE = [0, 0, 0, 0, 0, 0];
        for (const e of rod.electrons) {
          let bestCol = 0;
          let bestD = Infinity;
          for (let c = 0; c < 6; c++) {
            const cx = -14 + c * 16.5;
            const d = Math.abs(e.lx - cx);
            if (d < bestD) {
              bestD = d;
              bestCol = c;
            }
          }
          colE[bestCol] += 1;
        }
        // Each physical column covers 3 visual sub-columns x 4 rows = 12 nuclei (2 physical protons -> 6x)
        for (let seg = 0; seg < 6; seg++) {
          const segCount = Math.max(0, colE[seg] * 6);
          const xMin = -18 + seg * (92 / 6);
          const segW = 92 / 6;
          for (let k = 0; k < segCount; k++) {
            const u = ((k + 0.5) * 0.7548776662 + seg * 0.17) % 1;
            const v = ((k + 0.5) * 0.569840291 + seg * 0.31) % 1;
            const lx = xMin + u * segW + dx + Math.sin(now * 2.8 + (seg * 20 + k) * 1.9) * 1.0;
            const ly = -10 + v * 20 + dy + Math.cos(now * 2.6 + (seg * 20 + k) * 2.3) * 1.0;
            drawTinyParticle(ctx, rod.x + lx, rod.y + ly, -1, 1.85, theme);
          }
        }
      }
    } else if (rod.isConductor) {
      // Metal Rod: behaves like a conductor (fixed protons + free mobile electrons!)
      if (state.viewMode === 'micro') {
        for (const p of rod.protons) {
          drawChargeDot(ctx, rod.x + p.lx, rod.y + p.ly, 1, 5.2, theme, false);
        }
        for (const e of rod.electrons) {
          drawChargeDot(ctx, rod.x + e.lx, rod.y + e.ly, -1, 4.7, theme, true);
        }
      } else {
        const q = ElectroLab.physics.getCharge(rod);
        const cnt = Math.min(12, Math.round(Math.abs(q)));
        if (cnt > 0) {
          const sign = q > 0 ? 1 : -1;
          const cols = Math.ceil(cnt / 2);
          for (let i = 0; i < cnt; i++) {
            const col = Math.floor(i / 2);
            const row = i % 2;
            const cx = bodyX + 16 + (cols > 1 ? (col / (cols - 1)) * (bodyW - 32) : (bodyW - 32) * 0.5);
            const cy = cnt === 1 ? rod.y : top + (row === 0 ? rod.height * 0.3 : rod.height * 0.7);
            drawChargeDot(ctx, cx, cy, sign, 6, theme, sign < 0);
          }
        }
      }
    } else {
      // Insulator Rod (Glass / Plastic): draw exact localized charges + local dielectric shift when neutral!
      const now = performance.now() * 0.006;
      const dx = rod.dipoleX || 0;
      const dy = rod.dipoleY || 0;
      const colNet = [0, 0, 0, 0, 0, 0];
      for (const p of rod.protons) {
        colNet[p.col] += 1;
      }
      for (const e of rod.electrons) {
        let bestCol = 0;
        let bestD = Infinity;
        for (let c = 0; c < 6; c++) {
          const cx = -14 + c * 16.5;
          const d = Math.abs(e.lx - cx);
          if (d < bestD) {
            bestD = d;
            bestCol = c;
          }
        }
        colNet[bestCol] -= 1;
      }

      if (state.viewMode === 'micro' && rod.charge === 0) {
        // Show paired +/- with subtle bound-electron dielectric shift & vibration!
        for (let c = 0; c < 6; c += 2) {
          const cx = rod.x - 14 + c * 16.5;
          drawChargeDot(ctx, cx, rod.y - 5, 1, 4.8, theme, false);
          drawChargeDot(
            ctx,
            cx + 7 + dx + Math.sin(now * 3 + c) * 0.9,
            rod.y + 5 + dy + Math.cos(now * 2.7 + c) * 0.9,
            -1,
            4.5,
            theme,
            true
          );
        }
      } else {
        for (let c = 0; c < 6; c++) {
          const net = colNet[c];
          if (net === 0) continue;
          const sign = net > 0 ? 1 : -1;
          const cx = rod.x - 14 + c * 16.5;
          const exShift = sign < 0 ? dx * 0.5 : 0;
          // Draw EVERY net charge of this column (was capped at 2, hiding extra electrons)
          drawChargeStack(ctx, cx + exShift, rod.y, Math.abs(net), sign, theme, 16.5, rod.height - 6);
        }
      }
    }

    // Label above rod
    const q = ElectroLab.physics.getCharge(rod);
    const qText = fmtQ(q);
    const matTag = rod.isConductor ? ' [導體]' : ' [絕緣]';
    ctx.font = '700 11.5px "Noto Sans TC", sans-serif';
    ctx.fillStyle = theme.labelText;
    ctx.textAlign = 'center';
    ctx.fillText((rod.name || '帶電棒') + matTag + ' (Q=' + qText + ')', rod.x, top - 10);

    // Cloth rubbing transition animation overlay
    drawRodRubAnimation(ctx, rod, theme);

    ctx.restore();
  }

  function drawContactBridges(ctx, state, theme) {
    const list = state.conductors;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (ElectroLab.physics.areConductorsTouching(list[i], list[j])) {
          const fa = ElectroLab.physics.getConductorFocusPoint(list[i]);
          const fb = ElectroLab.physics.getConductorFocusPoint(list[j]);
          const mx = (fa.x + fb.x) * 0.5;
          const my = (fa.y + fb.y) * 0.5;
          ctx.save();
          ctx.beginPath();
          ctx.arc(mx, my, 12, 0, Math.PI * 2);
          ctx.fillStyle = theme.bridgeGlow;
          ctx.fill();
          ctx.restore();
        }
      }
    }

    if (state.showFlowArrows) {
      for (const ind of state.contactIndicators) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, ind.alpha);
        const mx = (ind.x1 + ind.x2) * 0.5;
        const my = Math.min(ind.y1, ind.y2) - 68;
        const dir = ind.x2 >= ind.x1 ? 1 : -1;
        drawArrow(ctx, mx - dir * 24, my, mx + dir * 24, my, theme.groundFlow, 'e⁻ 轉移');
        ctx.restore();
      }
    }
  }

  function drawFlowParticlesAndSparks(ctx, state, theme) {
    for (const p of state.flowParticles) {
      drawChargeDot(ctx, p.x, p.y, -1, 5.8, theme, true);
    }
    for (const sp of state.sparks) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, sp.alpha);
      ctx.fillStyle = theme.sparkColor;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * Draw Suspended Pith Ball (with stand, silk thread, swinging ball, and hidden '?' or revealed polarity)
   */
  function drawPithBall(ctx, pb, state, theme) {
    const benchY = state.benchY;
    const isSelected = state.selectedId === pb.id;
    const q = ElectroLab.physics.getCharge(pb);
    const poleX = pb.x + 28;

    ctx.save();

    // L-shaped insulated stand on bench
    ctx.strokeStyle = theme.standBase;
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(poleX, benchY - 8);
    ctx.lineTo(poleX, pb.pivotY);
    ctx.lineTo(pb.x, pb.pivotY);
    ctx.stroke();

    // Stand base
    drawRoundedRect(ctx, poleX - 22, benchY - 10, 44, 10, 4);
    ctx.fillStyle = theme.standBase;
    ctx.fill();

    // Silk insulating thread
    ctx.strokeStyle = theme.sphereStroke;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(pb.x, pb.pivotY);
    ctx.lineTo(pb.ballX, pb.ballY);
    ctx.stroke();

    // Suspended pith ball body — crisp 3D shaded WHITE sphere (classic pith/styrofoam ball!)
    const ballGrad = ctx.createRadialGradient(
      pb.ballX - pb.radius * 0.34,
      pb.ballY - pb.radius * 0.34,
      pb.radius * 0.1,
      pb.ballX,
      pb.ballY,
      pb.radius
    );
    ballGrad.addColorStop(0, '#ffffff');
    ballGrad.addColorStop(0.62, '#f1f5f9');
    ballGrad.addColorStop(1, '#cbd5e1');

    ctx.beginPath();
    ctx.arc(pb.ballX, pb.ballY, pb.radius, 0, Math.PI * 2);
    ctx.fillStyle = ballGrad;
    if (!pb.showCharge) {
      ctx.strokeStyle = isSelected ? theme.sphereSelected : '#94a3b8';
    } else if (q > 0) {
      ctx.strokeStyle = '#ef4444';
    } else if (q < 0) {
      ctx.strokeStyle = '#2563eb';
    } else {
      ctx.strokeStyle = '#94a3b8';
    }
    ctx.fill();
    ctx.lineWidth = isSelected ? 2.8 : 2.1;
    ctx.stroke();

    if (isSelected) {
      ctx.beginPath();
      ctx.arc(pb.ballX, pb.ballY, pb.radius + 5, 0, Math.PI * 2);
      ctx.strokeStyle = theme.sphereSelected;
      ctx.lineWidth = 1.8;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Center symbol ('?' when hidden; high-contrast on white sphere!)
    const whiteBallTheme = { protonFill: '#dc2626', electronFill: '#2563eb' };
    ctx.font = '700 16px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (!pb.showCharge) {
      ctx.fillStyle = '#0f172a';
      ctx.fillText('?', pb.ballX, pb.ballY + 1);
    } else if (state.viewMode === 'dense') {
      const now = performance.now() * 0.006;
      const dx = pb.dipoleX || 0;
      const dy = pb.dipoleY || 0;
      const nP = 16;
      for (let i = 0; i < nP; i++) {
        const a = i * 2.39996;
        const r = Math.sqrt((i + 0.5) / nP) * (pb.radius - 4);
        drawTinyParticle(ctx, pb.ballX + Math.cos(a) * r, pb.ballY + Math.sin(a) * r, 1, 1.9, whiteBallTheme);
      }
      const nE = Math.max(4, Math.min(28, nP - q * 3));
      for (let i = 0; i < nE; i++) {
        const a = i * 2.39996;
        const r = Math.sqrt((i + 0.5) / nE) * (pb.radius - 5);
        drawTinyParticle(
          ctx,
          pb.ballX + Math.cos(a) * r + dx * 0.65 + Math.sin(now * 3 + i) * 0.9,
          pb.ballY + Math.sin(a) * r + dy * 0.65 + Math.cos(now * 2.8 + i) * 0.9,
          -1,
          1.8,
          whiteBallTheme
        );
      }
    } else if (q > 0) {
      ctx.fillStyle = '#dc2626';
      ctx.fillText('+', pb.ballX, pb.ballY + 0.5);
    } else if (q < 0) {
      ctx.fillStyle = '#2563eb';
      ctx.fillText('−', pb.ballX, pb.ballY + 0.5);
    } else {
      const dx = pb.dipoleX || 0;
      const dy = pb.dipoleY || 0;
      const dMag = Math.hypot(dx, dy);
      if (dMag > 0.8) {
        const ang = Math.atan2(dy, dx);
        drawTinyParticle(ctx, pb.ballX + Math.cos(ang) * 6, pb.ballY + Math.sin(ang) * 6, -1, 3.6, whiteBallTheme);
        drawTinyParticle(ctx, pb.ballX - Math.cos(ang) * 6, pb.ballY - Math.sin(ang) * 6, 1, 3.6, whiteBallTheme);
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.fillText('0', pb.ballX, pb.ballY + 0.5);
      }
    }

    // Bench label (hides charge as '?' unless revealed!)
    const qLabel = pb.showCharge ? (q > 0 ? '+' + q : String(q)) : '?';
    const fullText = pb.name + ' (Q=' + qLabel + ')';
    ctx.font = '600 11px "Noto Sans TC", sans-serif';
    const tw = ctx.measureText(fullText).width;
    const pw = tw + 14;
    const ph = 22;
    drawRoundedRect(ctx, pb.x - pw * 0.5, benchY + 10, pw, ph, 11);
    ctx.fillStyle = theme.labelBg;
    ctx.fill();
    ctx.strokeStyle = isSelected ? theme.sphereSelected : theme.labelBorder;
    ctx.lineWidth = isSelected ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = theme.labelText;
    ctx.fillText(fullText, pb.x, benchY + 21.5);

    ctx.restore();
  }

  function render(ctx) {
    const state = ElectroLab.state;
    const theme = ElectroLab.THEMES[state.theme] || ElectroLab.THEMES.light;

    drawBackground(ctx, state, theme);
    drawGroundTerminal(ctx, state, theme);
    drawContactBridges(ctx, state, theme);

    // Draw spheres & electroscopes first, then enclosing Faraday cages transparently on top!
    for (const c of state.conductors) {
      if (c.type === 'sphere') {
        drawMetalSphere(ctx, c, state, theme);
      } else if (c.type === 'electroscope') {
        drawElectroscope(ctx, c, state, theme);
      } else if (c.type === 'pithball') {
        drawPithBall(ctx, c, state, theme);
      }
    }
    for (const c of state.conductors) {
      if (c.type === 'cage') {
        drawFaradayCage(ctx, c, state, theme);
      }
    }

    drawWires(ctx, state, theme);
    for (const rod of state.rods) {
      drawChargedRod(ctx, rod, state, theme);
    }
    drawCloth(ctx, state.cloth, state, theme);
    drawFlowParticlesAndSparks(ctx, state, theme);
  }

  ElectroLab.renderer = {
    getWireGeometry: getWireGeometry,
    render: render
  };
})(window);
