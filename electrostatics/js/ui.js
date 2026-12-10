(function (global) {
  'use strict';

  const ElectroLab = (global.ElectroLab = global.ElectroLab || {});

  const els = {};

  /* ==================== Scene Undo / Redo History ==================== */
  const history = {
    stack: [],
    idx: -1,
    max: 50
  };

  function captureSnapshot() {
    const st = ElectroLab.state;
    return JSON.stringify({
      scenario: st.scenario,
      allowContact: st.allowContact,
      frictionPair: st.frictionPair,
      rods: st.rods,
      activeRodId: st.activeRodId,
      cloth: st.cloth,
      conductors: st.conductors,
      wires: st.wires,
      selectedId: st.selectedId,
      selectedWireId: st.selectedWireId,
      labels: [st.rodLabelIndex, st.sphereLabelIndex, st.scopeLabelIndex, st.cageLabelIndex, st.pithLabelIndex]
    });
  }

  function updateUndoRedoButtons() {
    const canUndo = history.idx > 0;
    const canRedo = history.idx < history.stack.length - 1;
    if (els.btnUndo) els.btnUndo.disabled = !canUndo;
    if (els.btnRedo) els.btnRedo.disabled = !canRedo;
    if (els.btnQUndo) els.btnQUndo.disabled = !canUndo;
    if (els.btnQRedo) els.btnQRedo.disabled = !canRedo;
  }

  function resetHistory() {
    history.stack = [captureSnapshot()];
    history.idx = 0;
    updateUndoRedoButtons();
  }

  function pushHistory() {
    const snap = captureSnapshot();
    if (history.idx >= 0 && history.stack[history.idx] === snap) return;
    history.stack = history.stack.slice(0, history.idx + 1);
    history.stack.push(snap);
    if (history.stack.length > history.max) {
      history.stack.shift();
    }
    history.idx = history.stack.length - 1;
    updateUndoRedoButtons();
  }

  function applySnapshot(snapStr) {
    const data = JSON.parse(snapStr);
    const st = ElectroLab.state;
    if (data.scenario) st.scenario = data.scenario;
    if (Array.isArray(data.labels)) {
      [st.rodLabelIndex, st.sphereLabelIndex, st.scopeLabelIndex, st.cageLabelIndex, st.pithLabelIndex] = data.labels;
    }
    st.allowContact = data.allowContact;
    st.frictionPair = data.frictionPair;
    st.rods = data.rods;
    st.activeRodId = data.activeRodId;
    st.cloth = data.cloth;
    st.conductors = data.conductors;
    st.wires = data.wires;
    st.selectedId = data.selectedId;
    st.selectedWireId = data.selectedWireId;
    st.flowParticles = [];
    st.contactIndicators = [];
    st.dragTarget = null;
    st.draftWire = null;
    if (els.chkAllowContact && !els.chkAllowContact.disabled) els.chkAllowContact.checked = st.allowContact;
    updateUndoRedoButtons();
    syncAllUI();
  }

  function isPredictionLocked() {
    return !!(ElectroLab.tasks && ElectroLab.tasks.isPredictionLocked && ElectroLab.tasks.isPredictionLocked());
  }

  // While a task step asks students to PREDICT a charge, every place that prints Q is masked
  function isChargeHidden() {
    return !!(ElectroLab.tasks && ElectroLab.tasks.isChargeHidden && ElectroLab.tasks.isChargeHidden());
  }

  function notifyTasks() {
    if (eqUI.phase === 'quiet') eqUI.phase = 'idle';
    if (ElectroLab.tasks && ElectroLab.tasks.evaluateWhenSettled) ElectroLab.tasks.evaluateWhenSettled();
  }

  function performUndo() {
    if (isPredictionLocked()) return;
    if (history.idx <= 0) return;
    history.idx -= 1;
    applySnapshot(history.stack[history.idx]);
  }

  function performRedo() {
    if (isPredictionLocked()) return;
    if (history.idx >= history.stack.length - 1) return;
    history.idx += 1;
    applySnapshot(history.stack[history.idx]);
  }

  function $(id) {
    return document.getElementById(id);
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function formatQ(q) {
    const r = Math.round(q * 10) / 10;
    const clean = Object.is(r, -0) ? 0 : r;
    const str = Number.isInteger(clean) ? String(clean) : clean.toFixed(1);
    return clean > 0 ? '+' + str : str;
  }

  function chargeBadgeClass(q) {
    if (q > 0) return 'badge-charge pos';
    if (q < 0) return 'badge-charge neg';
    return 'badge-charge neutral';
  }

  function getSelectedEntity() {
    const state = ElectroLab.state;
    if (state.selectedId === 'cloth') {
      if (state.cloth.active) return state.cloth;
      state.selectedId = null;
    }
    return (
      ElectroLab.physics.findEntityById(state.selectedId, state) ||
      state.conductors[0] ||
      state.rods[0] ||
      null
    );
  }

  function findFreeBenchX() {
    const state = ElectroLab.state;
    const minX = 95;
    const maxX = Math.max(260, state.width - 95);
    const candidates = [];

    for (let x = minX; x <= maxX; x += 16) {
      let minDist = Infinity;
      for (const c of state.conductors) {
        minDist = Math.min(minDist, Math.abs(c.x - x));
      }
      for (const r of state.rods) {
        const rodClearance = Math.abs(r.x - x) - r.width * 0.45;
        minDist = Math.min(minDist, rodClearance);
      }
      candidates.push({ x: x, score: minDist });
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates.length > 0 ? candidates[0].x : state.width * 0.62;
  }

  function autoSpreadConductorsIfCrowded(newComp) {
    const state = ElectroLab.state;
    const list = state.conductors;
    if (list.length <= 1) return;

    const tooClose = list.some((c) => c.id !== newComp.id && Math.abs(c.x - newComp.x) < 135);
    if (!tooClose) return;

    const activeRod = ElectroLab.physics.getActiveRod();
    const leftBound = activeRod ? Math.max(105, activeRod.x + activeRod.width * 0.5 + 80) : 105;
    const rightBound = state.width - 96;
    const usableLeft = rightBound - leftBound > (list.length - 1) * 130 ? leftBound : 92;
    const span = Math.max(120, rightBound - usableLeft);

    const sorted = list.slice().sort((a, b) => a.x - b.x);
    for (let i = 0; i < sorted.length; i++) {
      sorted[i].x = usableLeft + (sorted.length === 1 ? span * 0.5 : (i / (sorted.length - 1)) * span);
    }

    for (const r of state.rods) {
      if (sorted.some((c) => ElectroLab.physics.isRodTouchingConductor(r, c))) {
        r.y = Math.max(76, state.benchY - 300);
      }
    }
  }

  function hitGroundTerminal(px, py) {
    const pos = ElectroLab.physics.getGroundTerminalPos();
    return Math.abs(px - pos.x) <= 56 && py >= pos.y - 26 && py <= pos.y + 42;
  }

  function hitWireDeleteBadge(px, py) {
    const state = ElectroLab.state;
    if (!state.selectedWireId) return -1;
    const idx = state.wires.findIndex((w) => w.id === state.selectedWireId);
    if (idx < 0) return -1;
    const w = state.wires[idx];
    const p1 = ElectroLab.physics.getWireEndpointPos(w.from, state);
    const p2 = ElectroLab.physics.getWireEndpointPos(w.to, state);
    if (!p1 || !p2) return -1;
    const geom = ElectroLab.renderer.getWireGeometry(p1, p2);
    return Math.hypot(px - geom.midX, py - geom.midY) <= 15 ? idx : -1;
  }

  function hitWireBody(px, py) {
    const state = ElectroLab.state;
    for (let i = state.wires.length - 1; i >= 0; i--) {
      const w = state.wires[i];
      const p1 = ElectroLab.physics.getWireEndpointPos(w.from, state);
      const p2 = ElectroLab.physics.getWireEndpointPos(w.to, state);
      if (!p1 || !p2) continue;
      for (let s = 1; s <= 15; s++) {
        const pt = ElectroLab.physics.evalWireBezier(p1, p2, s / 16);
        if (Math.hypot(px - pt.x, py - pt.y) <= 12) {
          return w;
        }
      }
    }
    return null;
  }

  function hitRod(px, py) {
    const state = ElectroLab.state;
    for (let i = state.rods.length - 1; i >= 0; i--) {
      const rod = state.rods[i];
      if (
        px >= rod.x - rod.width * 0.5 - 8 &&
        px <= rod.x + rod.width * 0.5 + 8 &&
        py >= rod.y - rod.height * 0.5 - 10 &&
        py <= rod.y + rod.height * 0.5 + 10
      ) {
        return rod;
      }
    }
    return null;
  }

  function hitOneConductor(c, px, py) {
    const state = ElectroLab.state;
    if (c.type === 'sphere' || c.type === 'cage') {
      const d = Math.hypot(px - c.x, py - c.y);
      const onStand = Math.abs(px - c.x) <= 36 && py >= c.y + c.radius && py <= state.benchY;
      return d <= c.radius + 8 || onStand;
    }
    if (c.type === 'electroscope') {
      const knobY = c.y + c.knobOffsetY;
      const onKnob = Math.hypot(px - c.x, py - knobY) <= c.knobRadius + 22;
      const onStem = Math.abs(px - c.x) <= 18 && py >= knobY && py <= c.y - c.jarHeight * 0.5 + 16;
      const onJar =
        Math.abs(px - c.x) <= c.jarWidth * 0.5 + 8 &&
        py >= c.y - c.jarHeight * 0.5 - 10 &&
        py <= state.benchY;
      return onKnob || onStem || onJar;
    }
    if (c.type === 'pithball') {
      const onBall = Math.hypot(px - c.ballX, py - c.ballY) <= c.radius + 12;
      const onStand = Math.abs(px - (c.x + 28)) <= 22 && py >= c.pivotY - 8 && py <= state.benchY;
      const onLabel = Math.abs(px - c.x) <= 48 && py >= state.benchY && py <= state.benchY + 34;
      return onBall || onStand || onLabel;
    }
    return false;
  }

  /**
   * preferInner (default true): clicking ON the sphere / electroscope inside a Faraday cage selects
   * that object (so its charge / radius can be adjusted); clicking the cage mesh elsewhere selects the cage.
   */
  function hitConductor(px, py, preferInner) {
    const state = ElectroLab.state;
    for (let i = state.conductors.length - 1; i >= 0; i--) {
      const c = state.conductors[i];
      if (!hitOneConductor(c, px, py)) continue;
      if (c.type === 'cage' && preferInner !== false && c.enclosedId) {
        const inner = state.conductors.find((item) => item.id === c.enclosedId);
        if (inner) {
          const tight =
            inner.type === 'sphere'
              ? Math.hypot(px - inner.x, py - inner.y) <= inner.radius
              : hitOneConductor(inner, px, py) && py <= inner.y + inner.jarHeight * 0.5;
          if (tight) return inner;
        }
      }
      return c;
    }
    return null;
  }

  /**
   * Wire targets include BOTH rods AND bench conductors!
   */
  function hitWireTarget(px, py) {
    const rod = hitRod(px, py);
    if (rod) return rod;
    // Wires attach to the cage itself (not the object inside), and never to insulated pith balls
    const c = hitConductor(px, py, false);
    return c && c.type !== 'pithball' ? c : null;
  }

  function makeAttachEndpoint(entity, px, py) {
    if (entity.type === 'rod') {
      // Attach onto the charged body of the rod (localX in [-22, +82])
      const lx = clamp(px - entity.x, -22, entity.width * 0.5 - 4);
      const ly = clamp(py - entity.y, -entity.height * 0.5, entity.height * 0.5);
      return { kind: 'conductor', id: entity.id, localX: lx, localY: ly };
    }
    if (entity.type === 'electroscope') {
      const knobY = entity.y + entity.knobOffsetY;
      const dx = px - entity.x;
      const dy = py - knobY;
      const d = Math.hypot(dx, dy) || 1;
      const r = Math.min(d, entity.knobRadius);
      return { kind: 'conductor', id: entity.id, localX: (dx / d) * r, localY: (dy / d) * r };
    }
    const dx = px - entity.x;
    const dy = py - entity.y;
    const d = Math.hypot(dx, dy) || 1;
    const targetR = entity.type === 'cage' ? entity.radius : Math.min(d, entity.radius);
    const localX = (dx / d) * (d < entity.radius * 0.35 ? entity.radius : targetR);
    const localY = (dy / d) * (d < entity.radius * 0.35 ? entity.radius : targetR);
    return { kind: 'conductor', id: entity.id, localX: localX, localY: localY };
  }

  function hitTest(px, py) {
    const state = ElectroLab.state;

    if (state.cloth.active) {
      const cl = state.cloth;
      if (
        px >= cl.x - cl.width * 0.5 - 6 &&
        px <= cl.x + cl.width * 0.5 + 6 &&
        py >= cl.y - cl.height * 0.5 - 6 &&
        py <= cl.y + cl.height * 0.5 + 6
      ) {
        return { kind: 'cloth' };
      }
    }

    const r = hitRod(px, py);
    if (r) return { kind: 'rod', id: r.id };

    const c = hitConductor(px, py);
    if (c) return { kind: 'conductor', id: c.id };

    return null;
  }

  function getEffectiveHorizontalRadius(entity, state) {
    const cage = entity.type === 'cage' ? entity : ElectroLab.physics.getCageEnclosing(entity.id, state);
    if (cage) return cage.radius;
    if (entity.type === 'sphere') return entity.radius;
    if (entity.type === 'electroscope') return 58;
    if (entity.type === 'pithball') return 42;
    return 56;
  }

  function resolveConductorOverlap(moved, targetX) {
    const state = ElectroLab.state;
    const myCage = moved.type === 'cage' ? moved : ElectroLab.physics.getCageEnclosing(moved.id, state);
    const rA = getEffectiveHorizontalRadius(moved, state);
    const minX = rA + 12;
    const maxX = state.width - rA - 12;
    let x = clamp(targetX, minX, maxX);

    // Run 2 relaxation passes and respect the side `moved` came from + canvas boundaries!
    for (let pass = 0; pass < 2; pass++) {
      for (const other of state.conductors) {
        if (other.id === moved.id) continue;
        if (myCage && (other.id === myCage.id || other.id === myCage.enclosedId)) continue;
        if (other.type === 'cage' && other.enclosedId === moved.id) continue;

        const otherHasCage = other.type === 'cage' || !!ElectroLab.physics.getCageEnclosing(other.id, state);
        const rB = getEffectiveHorizontalRadius(other, state);
        const pad = moved.type === 'sphere' && other.type === 'sphere' && !myCage && !otherHasCage ? 0 : 8;
        const minGap = rA + rB + pad;

        if (Math.abs(x - other.x) < minGap) {
          const leftSlot = other.x - minGap;
          const rightSlot = other.x + minGap;
          const leftFits = leftSlot >= minX;
          const rightFits = rightSlot <= maxX;

          // Prefer the side `moved` is already on (prevents tunneling through a Faraday Cage!)
          const preferLeft = moved.x < other.x;
          if (preferLeft && leftFits) {
            x = leftSlot;
          } else if (!preferLeft && rightFits) {
            x = rightSlot;
          } else if (leftFits) {
            x = leftSlot;
          } else if (rightFits) {
            x = rightSlot;
          } else {
            x = moved.x;
          }
        }
      }
    }
    return clamp(x, minX, maxX);
  }

  function finishDraftWire(px, py) {
    const state = ElectroLab.state;
    const draft = state.draftWire;
    state.draftWire = null;
    if (!draft) return;

    let toEp = null;
    const targetEntity = hitWireTarget(px, py);

    if (targetEntity) {
      if (draft.from.kind === 'conductor' && draft.from.id === targetEntity.id) return;
      toEp = makeAttachEndpoint(targetEntity, px, py);
    } else if (hitGroundTerminal(px, py) || py >= state.benchY - 14) {
      if (draft.from.kind === 'ground') return;
      const gPos = ElectroLab.physics.getGroundTerminalPos();
      const useTerm = hitGroundTerminal(px, py);
      toEp = {
        kind: 'ground',
        x: useTerm ? gPos.x : clamp(px, 60, state.width - 60),
        y: gPos.y - 14
      };
    }

    if (!toEp) return;

    const newWire = {
      id: 'w-' + state.nextWireId++,
      from: draft.from,
      to: toEp,
      flowDir: 0,
      timer: 0
    };

    const condEp = newWire.from.kind === 'conductor' ? newWire.from : newWire.to.kind === 'conductor' ? newWire.to : null;
    const isGnd = newWire.from.kind === 'ground' || newWire.to.kind === 'ground';
    if (isGnd && condEp && condEp.localX < -12) {
      const ent = ElectroLab.physics.findEntityById(condEp.id, state);
      if (ent && ent.type === 'sphere') {
        state.guide.groundedNearSide = true;
      }
    }

    state.wires.push(newWire);
    state.guide.done.wire = true;
    pushHistory();
    syncAllUI();
  }

  function initCanvasPointerEvents(canvas) {
    const getPos = (evt) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: evt.clientX - rect.left,
        y: evt.clientY - rect.top
      };
    };

    canvas.addEventListener('pointerdown', (evt) => {
      const pos = getPos(evt);
      const state = ElectroLab.state;
      if (eqUI.phase === 'quiet') eqUI.phase = 'idle'; // the student acts: report what happens next

      // 0. Faraday Cage Placement Mode: click a sphere or electroscope to enclose it!
      if (state.cagePlaceMode) {
        const target = hitConductor(pos.x, pos.y, false);
        if (target && (target.type === 'sphere' || target.type === 'electroscope')) {
          if (!ElectroLab.physics.getCageEnclosing(target.id, state)) {
            const cage = ElectroLab.physics.createFaradayCageForTarget(target);
            if (cage) {
              state.conductors.push(cage);
              // Gently push any neighboring conductors outside the new Faraday cage's outer wall!
              for (const other of state.conductors) {
                if (other.id === cage.id || other.id === target.id || other.type === 'cage') continue;
                const rOther = getEffectiveHorizontalRadius(other, state);
                const minGap = cage.radius + rOther + 10;
                const dx = other.x - cage.x;
                if (Math.abs(dx) < minGap) {
                  other.x = clamp(dx >= 0 ? cage.x + minGap : cage.x - minGap, rOther + 12, state.width - rOther - 12);
                }
              }
              state.selectedId = cage.id;
              state.guide.done.add = true;
              pushHistory();
            }
          }
          state.cagePlaceMode = false;
          syncAllUI();
        }
        return;
      }

      const wireIdx = hitWireDeleteBadge(pos.x, pos.y);
      if (wireIdx >= 0) {
        state.wires.splice(wireIdx, 1);
        state.selectedWireId = null;
        pushHistory();
        syncAllUI();
        notifyTasks();
        return;
      }

      // If a click-to-connect draftWire is already active, clicking a 2nd target completes the wire!
      if (state.draftWire && state.draftWire.sticky) {
        finishDraftWire(pos.x, pos.y);
        canvas.style.cursor = state.wireToolActive ? 'crosshair' : 'default';
        notifyTasks();
        return;
      }

      if (hitGroundTerminal(pos.x, pos.y)) {
        state.selectedWireId = null;
        canvas.setPointerCapture(evt.pointerId);
        const gPos = ElectroLab.physics.getGroundTerminalPos();
        state.draftWire = {
          from: { kind: 'ground', x: gPos.x, y: gPos.y - 14 },
          startX: pos.x,
          startY: pos.y,
          curX: pos.x,
          curY: pos.y,
          sticky: false
        };
        canvas.style.cursor = 'crosshair';
        return;
      }

      if (state.wireToolActive) {
        const target = hitWireTarget(pos.x, pos.y);
        if (target) {
          state.selectedWireId = null;
          canvas.setPointerCapture(evt.pointerId);
          state.selectedId = target.id;
          if (target.type === 'rod') state.activeRodId = target.id;
          state.draftWire = {
            from: makeAttachEndpoint(target, pos.x, pos.y),
            startX: pos.x,
            startY: pos.y,
            curX: pos.x,
            curY: pos.y,
            sticky: false
          };
          canvas.style.cursor = 'crosshair';
          syncAllUI();
          return;
        }
        // In wire mode, clicking an existing wire selects it so its ✕ appears
        const clickedWire = hitWireBody(pos.x, pos.y);
        state.selectedWireId = clickedWire ? clickedWire.id : null;
        return;
      }

      const hit = hitTest(pos.x, pos.y);
      if (!hit) {
        const clickedWire = hitWireBody(pos.x, pos.y);
        state.selectedWireId = clickedWire ? clickedWire.id : null;
        return;
      }

      state.selectedWireId = null;

      canvas.setPointerCapture(evt.pointerId);
      if (hit.kind === 'cloth') {
        state.selectedId = 'cloth';
        state.dragTarget = {
          kind: 'cloth',
          offsetX: pos.x - state.cloth.x,
          offsetY: pos.y - state.cloth.y,
          lastX: pos.x,
          lastY: pos.y
        };
        canvas.style.cursor = 'grabbing';
        syncSelectedUI();
      } else if (hit.kind === 'rod') {
        const rod = state.rods.find((r) => r.id === hit.id);
        if (rod) {
          state.selectedId = rod.id;
          state.activeRodId = rod.id;
          state.dragTarget = {
            kind: 'rod',
            id: rod.id,
            offsetX: pos.x - rod.x,
            offsetY: pos.y - rod.y,
            lastX: pos.x,
            lastY: pos.y
          };
          canvas.style.cursor = 'grabbing';
          syncAllUI();
        }
      } else if (hit.kind === 'conductor') {
        const c = state.conductors.find((item) => item.id === hit.id);
        if (c) {
          state.selectedId = c.id;
          state.dragTarget = {
            kind: 'conductor',
            id: c.id,
            offsetX: pos.x - c.x
          };
          canvas.style.cursor = 'grabbing';
          syncSelectedUI();
        }
      }
    });

    canvas.addEventListener('pointermove', (evt) => {
      const pos = getPos(evt);
      const state = ElectroLab.state;
      state.hoverGroundTerm = hitGroundTerminal(pos.x, pos.y);

      if (state.draftWire) {
        state.draftWire.curX = pos.x;
        state.draftWire.curY = pos.y;
        return;
      }

      if (state.dragTarget) {
        state.dragTarget.moved = true;
        if (state.dragTarget.kind === 'cloth') {
          const dx = pos.x - state.dragTarget.lastX;
          const dy = pos.y - state.dragTarget.lastY;
          state.dragTarget.lastX = pos.x;
          state.dragTarget.lastY = pos.y;
          state.cloth.x = clamp(pos.x - state.dragTarget.offsetX, 60, state.width - 60);
          state.cloth.y = clamp(pos.y - state.dragTarget.offsetY, 64, state.benchY - 40);
          ElectroLab.physics.handleFrictionRub(dx, dy);
        } else if (state.dragTarget.kind === 'rod') {
          const rod = state.rods.find((r) => r.id === state.dragTarget.id);
          if (rod) {
            const dx = pos.x - state.dragTarget.lastX;
            const dy = pos.y - state.dragTarget.lastY;
            state.dragTarget.lastX = pos.x;
            state.dragTarget.lastY = pos.y;
            rod.x = clamp(
              pos.x - state.dragTarget.offsetX,
              rod.width * 0.5 + 8,
              state.width - rod.width * 0.5 - 8
            );
            rod.y = clamp(pos.y - state.dragTarget.offsetY, 64, state.benchY - 38);
            ElectroLab.physics.enforceNonContactBarrier(state);
            ElectroLab.physics.handleFrictionRub(dx, dy, rod);
          }
        } else if (state.dragTarget.kind === 'conductor') {
          const c = state.conductors.find((item) => item.id === state.dragTarget.id);
          if (c) {
            if (c.type === 'cage' && c.enclosedId) {
              const inner = state.conductors.find((item) => item.id === c.enclosedId);
              if (inner) {
                inner.x = resolveConductorOverlap(inner, pos.x - state.dragTarget.offsetX);
                c.x = inner.x;
              }
            } else {
              c.x = resolveConductorOverlap(c, pos.x - state.dragTarget.offsetX);
            }
          }
        }
        return;
      }

      if (hitWireDeleteBadge(pos.x, pos.y) >= 0 || (!hitTest(pos.x, pos.y) && hitWireBody(pos.x, pos.y))) {
        canvas.style.cursor = 'pointer';
      } else if (state.wireToolActive || state.hoverGroundTerm) {
        canvas.style.cursor = 'crosshair';
      } else {
        const hit = hitTest(pos.x, pos.y);
        canvas.style.cursor = hit ? 'grab' : 'default';
      }
    });

    const endPointer = (evt) => {
      const state = ElectroLab.state;
      if (state.draftWire && !state.draftWire.sticky) {
        const pos = getPos(evt);
        const movedDist = Math.hypot(pos.x - (state.draftWire.startX || pos.x), pos.y - (state.draftWire.startY || pos.y));
        try {
          canvas.releasePointerCapture(evt.pointerId);
        } catch (_) {}
        if (movedDist < 18) {
          // Short click/tap: keep draft wire active for effortless click-to-click connection!
          state.draftWire.sticky = true;
          canvas.style.cursor = 'crosshair';
          return;
        }
        finishDraftWire(pos.x, pos.y);
        canvas.style.cursor = state.wireToolActive ? 'crosshair' : 'default';
        notifyTasks();
        return;
      }
      if (state.dragTarget) {
        const moved = !!state.dragTarget.moved;
        // Clear the in-progress drag BEFORE evaluating (otherwise "settled" would never be true)
        state.dragTarget = null;
        canvas.style.cursor = 'default';
        try {
          canvas.releasePointerCapture(evt.pointerId);
        } catch (_) {}
        if (moved) pushHistory();
        notifyTasks();
      }
    };

    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
  }

  function syncRodAndFrictionUI() {
    const state = ElectroLab.state;
    const isFriction = state.scenario === 'friction';

    els.frictionPanel.classList.toggle('hidden', !isFriction);
    els.rodPanel.classList.toggle('hidden', isFriction);

    if (isFriction) {
      els.frictionPairBtns.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.pair === state.frictionPair);
      });
      els.frictionNote.innerHTML =
        state.frictionPair === 'silk-glass'
          ? '絲絹對電子的束縛力較強，摩擦時電子由<strong>玻璃棒 → 絲絹</strong>轉移（玻璃棒帶正電、絲絹帶負電）。'
          : '塑膠棒對電子的束縛力較強，摩擦時電子由<strong>毛皮 → 塑膠棒</strong>轉移（毛皮帶正電、塑膠棒帶負電）。';
      els.btnQuickRecharge.classList.add('hidden');
      return;
    }

    const rod = ElectroLab.physics.getActiveRod();
    if (!rod) {
      els.rodPanelTitle.textContent = '帶電棒設定';
      els.rodChargeBadge.textContent = '--';
      els.rodChargeBadge.className = 'badge-charge neutral';
      els.rodEmptyState.classList.remove('hidden');
      els.rodControlsBody.classList.add('hidden');
      els.btnQuickRecharge.classList.add('hidden');
      return;
    }

    els.rodEmptyState.classList.add('hidden');
    els.rodControlsBody.classList.remove('hidden');
    els.rodPanelTitle.textContent = rod.name + '設定';

    const q = ElectroLab.physics.getCharge(rod);
    els.rodChargeBadge.textContent = formatQ(q);
    els.rodChargeBadge.className = chargeBadgeClass(q);
    els.rodStrength.value = String(rod.strength);
    els.rodStrengthVal.textContent = String(rod.strength);

    const matMode = rod.isConductor ? 'metal' : 'insulator';
    els.rodMaterialBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.material === matMode);
    });

    const curPol = q > 0 ? 1 : q < 0 ? -1 : 0;
    els.rodPolarityBtns.forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.polarity) === curPol);
    });

    if (rod.material === 'metal') {
      els.rodMatTag.textContent = '金屬棒（導體・附絕緣柄）';
      els.btnPanelRecharge.textContent = '⚡ 恢復電量';
    } else if (rod.material === 'plastic') {
      els.rodMatTag.textContent = '塑膠棒（絕緣・配毛皮）';
      els.btnPanelRecharge.textContent = '✨ 毛皮重新摩擦';
    } else {
      els.rodMatTag.textContent = '玻璃棒（絕緣・配絲絹）';
      els.btnPanelRecharge.textContent = '✨ 絲絹重新摩擦';
    }

    const expected = rod.polarity * rod.strength;
    const depleted = rod.polarity !== 0 && q !== expected && !rod.rubAnim;
    els.btnQuickRecharge.classList.toggle('hidden', !depleted);
    els.btnQuickRecharge.textContent =
      rod.material === 'metal'
        ? '⚡ 恢復金屬棒電量'
        : rod.material === 'plastic'
        ? '✨ 毛皮重新摩擦'
        : '✨ 絲絹重新摩擦';
  }

  function syncSelectedUI() {
    const sel = getSelectedEntity();
    const state = ElectroLab.state;

    els.btnWireTool.classList.toggle('active-wire', state.wireToolActive);
    els.btnWireTool.textContent = state.wireToolActive ? '🔌 拉導線中（點此結束）' : '🔌 拉導線／接地';

    els.btnAddCage.classList.toggle('active-place', state.cagePlaceMode);
    els.cagePlaceBanner.classList.toggle('hidden', !state.cagePlaceMode);

    els.wireCount.textContent = String(state.wires.length);
    els.btnClearWires.classList.toggle('hidden', state.wires.length === 0);

    // Sync Canvas Quick Icon Group buttons
    const piths = state.conductors.filter((c) => c.type === 'pithball');
    if (els.btnQPithEye) {
      els.btnQPithEye.disabled = piths.length === 0;
      const anyVisible = piths.some((p) => p.showCharge);
      els.btnQPithEye.classList.toggle('active', piths.length > 0 && anyVisible);
      els.btnQPithEye.title = anyVisible ? '全部測電小球：改為隱藏電性' : '全部測電小球：顯示電性';
    }
    if (els.btnQDuplicate) els.btnQDuplicate.disabled = !sel || sel.type === 'cage' || sel.type === 'cloth';
    if (els.btnQDelOne) els.btnQDelOne.disabled = !sel;
    if (els.btnQClearAll) {
      els.btnQClearAll.disabled = state.conductors.length === 0 && state.rods.length === 0 && !state.cloth.active;
    }

    if (!sel) {
      els.selectedBox.classList.add('hidden');
      return;
    }

    els.selectedBox.classList.remove('hidden');
    const q = ElectroLab.physics.getCharge(sel);
    els.selectedName.textContent = sel.name;
    const hideQ = isChargeHidden();
    if (sel.type === 'pithball' && !sel.showCharge) {
      els.selectedCharge.textContent = 'Q = ?（已隱藏）';
      els.selectedCharge.className = 'badge-charge neutral';
    } else if (hideQ) {
      els.selectedCharge.textContent = 'Q = ?（作答中）';
      els.selectedCharge.className = 'badge-charge neutral';
    } else {
      els.selectedCharge.textContent = 'Q = ' + formatQ(q);
      els.selectedCharge.className = chargeBadgeClass(q);
    }

    // Pith Ball individual show/hide polarity button
    // Cloth: silk / fur switch
    els.clothMaterialGroup.classList.toggle('hidden', sel.type !== 'cloth');
    if (sel.type === 'cloth') {
      els.clothMaterialBtns.forEach((btn) => btn.classList.toggle('active', btn.dataset.cloth === sel.material));
    }

    if (sel.type === 'pithball') {
      els.pithToggleBox.classList.remove('hidden');
      els.btnSelPithReveal.textContent = sel.showCharge ? '🙈 隱藏此小球電性' : '👁️ 顯示此小球電性';
    } else {
      els.pithToggleBox.classList.add('hidden');
    }

    // Adjustable Initial Charge Q for Metal Sphere & Gold-Leaf Electroscope
    if (sel.type === 'sphere' || sel.type === 'electroscope' || sel.type === 'cloth') {
      els.conductorChargeBox.classList.remove('hidden');
      els.conductorChargeLabel.textContent = sel.type === 'cloth' ? '帶電量 Q' : '初始帶電量 Q';
      const clampedQ = clamp(q, -8, 8);
      els.conductorChargeSlider.value = String(clampedQ);
      els.conductorChargeVal.textContent = hideQ ? '?' : formatQ(q);
    } else {
      els.conductorChargeBox.classList.add('hidden');
    }

    // Adjustable Metal Sphere Radius & Relative Potential V ∝ Q/R
    if (sel.type === 'sphere') {
      els.sphereSizeBox.classList.remove('hidden');
      els.sphereRadiusSlider.value = String(sel.radius);
      els.sphereRadiusVal.textContent = (sel.radius / 10).toFixed(1) + ' cm';
      const v = ElectroLab.physics.getSpherePotential(sel);
      els.spherePotentialVal.textContent = hideQ ? '?' : (v > 0 ? '+' : '') + v.toFixed(1);
      els.spherePotentialVal.className = hideQ ? 'badge-charge neutral' : chargeBadgeClass(v > 0.05 ? 1 : v < -0.05 ? -1 : 0);
    } else {
      els.sphereSizeBox.classList.add('hidden');
    }

    // Show "掀開法拉第籠" if selected is a cage OR an enclosed sphere/electroscope
    const relatedCage =
      sel.type === 'cage' ? sel : ElectroLab.physics.getCageEnclosing(sel.id, state);
    els.btnSelUncage.classList.toggle('hidden', !relatedCage);

    // Allow removing any selected element (even down to empty canvas!)
    els.btnSelRemove.disabled = false;

    const spheres = state.conductors.filter((c) => c.type === 'sphere');
    if (state.scenario === 'two-spheres' && spheres.length >= 2) {
      els.btnQuickSeparate.classList.remove('hidden');
      const touching = ElectroLab.physics.areConductorsTouching(spheres[0], spheres[1]);
      els.btnQuickSeparate.textContent = touching ? '⇄ 分開兩球' : '⇄ 靠攏兩球';
    } else {
      els.btnQuickSeparate.classList.add('hidden');
    }
  }

  function renderChargeTable() {
    const state = ElectroLab.state;
    let totalPos = 0;
    let totalNeg = 0;
    let totalNet = 0;
    let anyGrounded = false;
    const rows = [];

    for (const rod of state.rods) {
      const p = rod.protons.length;
      const q = ElectroLab.physics.getCharge(rod);
      const e = Math.round((p - q) * 10) / 10;
      totalPos += p;
      totalNeg += e;
      totalNet += q;
      const grounded = ElectroLab.physics.isConductorGrounded(rod, state.wires);
      if (grounded) anyGrounded = true;
      rows.push(
        '<tr>' +
          '<td>' + rod.name + (grounded ? ' ⏚' : '') + '</td>' +
          '<td class="col-pos">' + p + '</td>' +
          '<td class="col-neg">' + e + '</td>' +
          '<td><span class="' + chargeBadgeClass(q) + '">' + formatQ(q) + '</span></td>' +
        '</tr>'
      );
    }

    if (state.cloth.active) {
      const cl = state.cloth;
      totalPos += cl.protons;
      totalNeg += cl.electrons;
      totalNet += cl.charge;
      rows.push(
        '<tr>' +
          '<td>' + cl.name + '</td>' +
          '<td class="col-pos">' + cl.protons + '</td>' +
          '<td class="col-neg">' + cl.electrons + '</td>' +
          '<td><span class="' + chargeBadgeClass(cl.charge) + '">' + formatQ(cl.charge) + '</span></td>' +
        '</tr>'
      );
    }

    let hasHiddenPith = false;
    for (const c of state.conductors) {
      const p = c.protons.length;
      const q = ElectroLab.physics.getCharge(c);
      const e = Math.round((p - q) * 10) / 10;
      if (c.type === 'pithball' && !c.showCharge) {
        hasHiddenPith = true;
        rows.push(
          '<tr>' +
            '<td>' + c.name + '</td>' +
            '<td class="col-pos">?</td>' +
            '<td class="col-neg">?</td>' +
            '<td><span class="badge-charge neutral">?</span></td>' +
          '</tr>'
        );
        continue;
      }
      totalPos += p;
      totalNeg += e;
      totalNet += q;
      const grounded = ElectroLab.physics.isConductorGrounded(c, state.wires);
      if (grounded) anyGrounded = true;
      rows.push(
        '<tr>' +
          '<td>' + c.name + (grounded ? ' ⏚' : '') + '</td>' +
          '<td class="col-pos">' + p + '</td>' +
          '<td class="col-neg">' + e + '</td>' +
          '<td><span class="' + chargeBadgeClass(q) + '">' + formatQ(q) + '</span></td>' +
        '</tr>'
      );
    }

    els.chargeTbody.innerHTML = rows.join('');
    const fmtNum = (n) => {
      const r = Math.round(n * 10) / 10;
      return Number.isInteger(r) ? String(r) : r.toFixed(1);
    };
    els.totalPos.textContent = hasHiddenPith ? '?' : fmtNum(totalPos);
    els.totalNeg.textContent = hasHiddenPith ? '?' : fmtNum(totalNeg);
    els.totalNet.textContent = hasHiddenPith ? '?' : formatQ(totalNet);
    els.conservationStatus.textContent = anyGrounded
      ? '接地中（與大地交換電子）'
      : hasHiddenPith
      ? '含隱藏電性測電球'
      : '總電荷守恆';
  }

  function renderGuideSteps() {
    const state = ElectroLab.state;
    const cfg = ElectroLab.SCENARIOS[state.scenario];
    els.guideTitle.textContent = cfg.title;

    let doneCount = 0;
    const html = cfg.steps
      .map((step, idx) => {
        const isDone = !!state.guide.done[step.id];
        if (isDone) doneCount++;
        return (
          '<li class="step-item' + (isDone ? ' done' : '') + '">' +
            '<span class="step-num">' + (isDone ? '✓' : idx + 1) + '</span>' +
            '<span>' + step.text + '</span>' +
          '</li>'
        );
      })
      .join('');

    els.stepList.innerHTML = html;
    els.guideProgress.textContent = doneCount + '/' + cfg.steps.length;

    if (state.guide.mistakeMsg) {
      els.mistakeAlert.classList.remove('hidden');
      els.mistakeText.textContent = state.guide.mistakeMsg;
    } else {
      els.mistakeAlert.classList.add('hidden');
    }
  }

  function updateNarratorAndGuide() {
    const state = ElectroLab.state;
    const rod = ElectroLab.physics.getActiveRod();
    const tip = rod ? ElectroLab.physics.getRodTip(rod) : { x: -999, y: -999 };
    const guide = state.guide;
    const spheres = state.conductors.filter((c) => c.type === 'sphere');
    const s0 = spheres[0] || state.conductors[0];
    const s1 = spheres[1] || state.conductors[1];

    let badge = '現象觀察';
    let tone = 'normal';
    let text = '拖曳帶電棒或元件進行操作，觀察自由電子如何移動。';

    // Don't let the narrator give away the answer of a "predict the charge" task step
    if (isChargeHidden()) {
      els.narratorBadge.textContent = '作答中';
      els.narratorBadge.className = 'narrator-badge';
      els.narratorText.textContent = '依任務卡操作並觀察粒子的分布；電量數值會在你送出答案後顯示。';
      return;
    }

    // High-priority educational callouts for Rod Grounding (Insulator vs Metal Conductor!)
    const groundedInsulator = state.rods.find(
      (r) => !r.isConductor && ElectroLab.physics.isConductorGrounded(r, state.wires)
    );
    const groundedMetalRod = state.rods.find(
      (r) => r.isConductor && ElectroLab.physics.isConductorGrounded(r, state.wires)
    );

    const groundedCage = state.conductors.find(
      (c) => c.type === 'cage' && ElectroLab.physics.isConductorGrounded(c, state.wires)
    );

    if (groundedCage) {
      badge = '法拉第籠接地';
      tone = 'success';
      text =
        '法拉第籠接地後外殼電位歸零：不僅外部電場進不去（E內=0），連籠內帶電體的電場也被外殼感應電荷完全中和（E外=0），達到雙向靜電屏蔽！';
      els.narratorBadge.textContent = badge;
      els.narratorBadge.className = 'narrator-badge ' + tone;
      els.narratorText.textContent = text;
      return;
    }

    if (groundedInsulator) {
      badge = '絕緣體局部放電';
      tone = 'warn';
      text =
        groundedInsulator.name +
        '是絕緣體，電荷被束縛無法自由移動！接地線只中和接觸點附近的局部電荷，棒身其餘區域依然帶電（目前 Q=' +
        formatQ(groundedInsulator.charge) +
        '）。';
      els.narratorBadge.textContent = badge;
      els.narratorBadge.className = 'narrator-badge ' + tone;
      els.narratorText.textContent = text;
      return;
    }

    if (groundedMetalRod) {
      badge = '金屬導體放電';
      tone = 'success';
      text =
        groundedMetalRod.name +
        '是金屬導體，自由電子可沿整支棒身暢通流動！任一點接地都會使整支金屬棒迅速放電中和（目前 Q=' +
        formatQ(groundedMetalRod.charge) +
        '）。';
      els.narratorBadge.textContent = badge;
      els.narratorBadge.className = 'narrator-badge ' + tone;
      els.narratorText.textContent = text;
      return;
    }

    if (rod && rod.rubAnim) {
      badge = '重新摩擦起電';
      text =
        rod.rubAnim.clothType === 'silk'
          ? '以「絲絹」摩擦「玻璃棒」：電子由玻璃棒轉移至絲絹，玻璃棒恢復帶正電！'
          : '以「毛皮」摩擦「塑膠棒」：電子由毛皮轉移至塑膠棒，塑膠棒恢復帶負電！';
      els.narratorBadge.textContent = badge;
      els.narratorBadge.className = 'narrator-badge';
      els.narratorText.textContent = text;
      return;
    }

    if (rod && rod.rechargeFlash > 0.05) {
      badge = '金屬棒蓄電';
      text = '金屬棒附絕緣握柄，未接地時可保持帶電；若接上接地線，整支金屬棒會立即放電！';
      els.narratorBadge.textContent = badge;
      els.narratorBadge.className = 'narrator-badge';
      els.narratorText.textContent = text;
      return;
    }

    const distToFirst =
      s0 && rod
        ? Math.hypot(
            tip.x - ElectroLab.physics.getConductorFocusPoint(s0).x,
            tip.y - ElectroLab.physics.getConductorFocusPoint(s0).y
          )
        : 999;
    const rodNear = rod && distToFirst < 210 && rod.charge !== 0;
    const rodFar = !rod || distToFirst > 270;

    if (state.scenario === 'friction' && rod) {
      const cl = state.cloth;
      const scope = state.conductors.find((c) => c.type === 'electroscope');
      if (Math.abs(rod.charge) >= 2) {
        guide.done.rub = true;
        guide.done.conserve = true;
      }
      if (scope && scope.leafAngle > 0.14 && rod.charge !== 0) {
        guide.done.test = true;
        badge = '驗電成功';
        tone = 'success';
        text = rod.name + '（Q=' + formatQ(rod.charge) + '）靠近驗電器，使金箔感應張開，證明摩擦確實產生靜電！';
      } else if (rod.charge !== 0) {
        badge = '摩擦起電中';
        text =
          state.frictionPair === 'silk-glass'
            ? '電子由玻璃棒轉移至絲絹！目前玻璃棒 Q=' + formatQ(rod.charge) + '、絲絹 Q=' + formatQ(cl.charge) + '，可將玻璃棒移近右側驗電器測試。'
            : '電子由毛皮轉移至塑膠棒！目前毛皮 Q=' + formatQ(cl.charge) + '、塑膠棒 Q=' + formatQ(rod.charge) + '，可將塑膠棒移近右側驗電器測試。';
      } else {
        text = '請拖曳「' + cl.name + '」在「' + rod.name + '」上來回摩擦，觀察自由電子的轉移！';
      }
    } else if (state.scenario === 'induction' && s0) {
      const q0 = ElectroLab.physics.getCharge(s0);
      if (rodNear && Math.abs(s0.polarizationX) > 0.14) {
        guide.done.near = true;
        guide.done.observe = true;
        guide.hadInducedNear = true;
        badge = '靜電感應中';
        text =
          rod.charge > 0
            ? '帶正電棒吸引自由電子移向左側（近端感應負電），右側因缺少電子顯正電；總淨電荷仍為 0。'
            : '帶負電棒排斥自由電子移向右側（遠端感應負電），左側因缺少電子顯正電；總淨電荷仍為 0。';
      } else if (guide.hadInducedNear && rodFar && q0 === 0) {
        guide.done.away = true;
        badge = '實驗完成';
        tone = 'success';
        text = '帶電棒移開後，自由電子恢復均勻分布，金屬球維持電中性。';
      } else {
        text = '請拖曳左側帶電棒靠近金屬球（不接觸），觀察自由電子向單側偏移。';
      }
    } else if (state.scenario === 'grounding' && s0) {
      const q0 = ElectroLab.physics.getCharge(s0);
      const isGrounded = ElectroLab.physics.isConductorGrounded(s0, state.wires);

      if (rodNear) guide.done.near = true;

      if (isGrounded && rodNear && q0 !== 0) {
        guide.done.ground = true;
        guide.hadGroundedCharge = true;
        guide.mistakeMsg = '';
        badge = '接地導通中';
        const nearNote = guide.groundedNearSide
          ? '（即使接地線接在近端，導體為等電位體，起電結果完全相同！）'
          : '';
        text =
          (rod.charge > 0
            ? '大地提供自由電子沿導線流入金屬球。請先點擊導線上的 ✕ 斷開接地，再移開帶電棒！'
            : '金屬球自由電子沿導線流向大地。請先點擊導線上的 ✕ 斷開接地，再移開帶電棒！') + nearNote;
      } else if (isGrounded && rodFar && guide.hadGroundedCharge && q0 === 0) {
        guide.mistakeMsg =
          '你先移開帶電棒再斷開接地了！因為接地導線仍連通，電子流回大地使金屬球恢復電中性。正確順序：先移除接地導線，再移開帶電棒。';
        badge = '順序錯誤';
        tone = 'warn';
        text = '先移開帶電棒導致電子與大地重新平衡，金屬球恢復電中性（Q = 0）。';
      } else if (!isGrounded && rodNear && q0 !== 0 && guide.done.ground) {
        guide.done.unground = true;
        guide.mistakeMsg = '';
        badge = '已鎖住電荷';
        text = '已斷開接地導線！淨電荷（Q = ' + formatQ(q0) + '）已鎖在金屬球上，現在可以移開帶電棒了。';
      } else if (!isGrounded && rodFar && q0 !== 0 && guide.done.unground) {
        guide.done.away = true;
        badge = '起電成功';
        tone = 'success';
        text = '感應起電完成！金屬球帶上與帶電棒異性的淨電荷（Q = ' + formatQ(q0) + '）。';
      } else if (!isGrounded && q0 !== 0 && guide.done.unground) {
        badge = '移開帶電棒';
        text = '已斷開接地，請繼續將帶電棒移到更遠處以完成感應起電。';
      } else if (rodNear) {
        text = '請從右下角「⏚ 接地座」拖曳導線到金屬球任意位置（也可試著接到棒子上對照絕緣與導體差異）。';
      } else {
        text = '步驟 1：拖曳帶電棒靠近金屬球 A，再從右下角「⏚ 接地座」拉一條導線接到球上。';
      }
    } else if (state.scenario === 'two-spheres' && s0 && s1) {
      const connected = ElectroLab.physics.areConductorsConnected(s0, s1, state.wires);
      const q0 = ElectroLab.physics.getCharge(s0);
      const q1 = ElectroLab.physics.getCharge(s1);

      if (rodNear && connected && (q0 !== 0 || q1 !== 0)) {
        guide.done.near = true;
        guide.hadInducedNear = true;
        badge = '跨球電子轉移';
        text =
          rod.charge > 0
            ? '帶正電棒將自由電子由球 B 吸引至球 A。請在帶電棒未移開前先分開兩球（或移除連接導線）！'
            : '帶負電棒將自由電子由球 A 排斥至球 B。請在帶電棒未移開前先分開兩球（或移除連接導線）！';
      } else if (rodNear && !connected && q0 !== 0 && q1 !== 0) {
        guide.done.separate = true;
        guide.hadSeparatedWhileNear = true;
        badge = '兩球已分離';
        text = '兩球已分離並鎖住電荷（A: ' + formatQ(q0) + ', B: ' + formatQ(q1) + '），現在請移開帶電棒！';
      } else if (rodFar && !connected && q0 !== 0 && q1 !== 0 && guide.hadSeparatedWhileNear) {
        guide.done.away = true;
        badge = '起電成功';
        tone = 'success';
        text = '雙球感應起電完成！金屬球 A（' + formatQ(q0) + '）與金屬球 B（' + formatQ(q1) + '）帶等量異性電。';
      } else {
        text = '確認兩球接觸（或用導線連接），再拖曳帶電棒靠近金屬球 A。';
      }
    } else if (state.scenario === 'contact' && s0 && rod) {
      const q0 = ElectroLab.physics.getCharge(s0);
      const touchingRod = ElectroLab.physics.isRodTouchingConductor(rod, s0);
      if (touchingRod && guide.hadContactTransfer) {
        guide.done.touch = true;
        badge = '接觸傳導中';
        text =
          rod.charge >= 0
            ? '接觸瞬間，自由電子由金屬球流向帶正電棒，金屬球失去電子而帶正電。'
            : '接觸瞬間，自由電子由帶負電棒流向金屬球，金屬球獲得電子而帶負電。';
      } else if (!touchingRod && guide.hadContactTransfer && q0 !== 0) {
        guide.done.touch = true;
        guide.done.separate = true;
        guide.done.conserve = true;
        badge = '接觸起電完成';
        tone = 'success';
        text = '分開後，金屬球（Q=' + formatQ(q0) + '）與棒子（Q=' + formatQ(rod.charge) + '）帶同性電，總電荷守恆！';
      } else {
        text = '拖曳帶電棒直接「碰觸」金屬球，觀察自由電子跨越接觸面轉移。';
      }
    } else {
      const cage = state.conductors.find((c) => c.type === 'cage');
      if (state.wires.length > 0) guide.done.wire = true;
      if (cage && rod) {
        const dCage = Math.hypot(tip.x - cage.x, tip.y - cage.y);
        if (dCage < 220 && rod.charge !== 0 && cage.isShielding) {
          guide.done.add = true;
          badge = '靜電屏蔽中';
          tone = 'success';
          text = '法拉第籠外殼自由電子重新分布以抵消外部電場，內部電場 E內 = 0，籠內金箔完全不受外部帶電體影響！';
        } else {
          text = '自由實驗檯：可新增多支絕緣／金屬棒、金屬球、驗電器與法拉第籠，並拉接地線對照導體與絕緣體放電差異！';
        }
      } else {
        text = '自由實驗檯：可新增棒子、金屬球、驗電器與法拉第籠，並使用「🔌 拉導線」連接物體或接地。';
      }
    }

    els.narratorBadge.textContent = badge;
    els.narratorBadge.className = 'narrator-badge' + (tone !== 'normal' ? ' ' + tone : '');
    els.narratorText.textContent = text;
  }

  function addNewRod() {
    const state = ElectroLab.state;
    if (state.rods.length >= 3) return;
    const offsetIdx = state.rods.length;
    const x = clamp(160 + offsetIdx * 40, 110, state.width - 140);
    const y = clamp(120 + offsetIdx * 62, 85, state.benchY - 120);
    const rod = ElectroLab.physics.createRod(x, y, {
      material: offsetIdx % 2 === 0 ? 'glass' : 'plastic',
      polarity: offsetIdx % 2 === 0 ? 1 : -1,
      strength: 8
    });
    state.rods.push(rod);
    state.activeRodId = rod.id;
    state.selectedId = rod.id;
    ElectroLab.physics.refreshAllRodNames();
    state.guide.done.add = true;
    pushHistory();
    syncAllUI();
  }

  function bindControls() {
    els.tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const sc = btn.dataset.scenario;
        els.tabBtns.forEach((b) => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-selected', String(b === btn));
        });
        if (ElectroLab.tasks) ElectroLab.tasks.collapseTaskCard();
        ElectroLab.physics.loadScenario(sc);
        els.chkAllowContact.checked = ElectroLab.state.allowContact;
        resetHistory();
        resetEqStatus();
        syncAllUI();
      });
    });

    els.btnViewMode.addEventListener('click', () => {
      const state = ElectroLab.state;
      const order = ['micro', 'dense', 'macro'];
      const labels = {
        micro: '微觀電子視圖',
        dense: '高密度粒子視圖',
        macro: '巨觀淨電荷視圖'
      };
      const nextIdx = (order.indexOf(state.viewMode) + 1) % order.length;
      state.viewMode = order[nextIdx];
      els.viewModeLabel.textContent = labels[state.viewMode];
      if (ElectroLab.tasks) ElectroLab.tasks.evaluateOnRelease();
    });

    els.btnTheme.addEventListener('click', () => {
      const state = ElectroLab.state;
      state.theme = state.theme === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', state.theme);
      els.themeIcon.textContent = state.theme === 'light' ? '🌙' : '☀️';
      const skRoot = document.querySelector('.sk-root');
      if (skRoot) skRoot.classList.toggle('sk-light', state.theme === 'light');
    });

    const resetCurrentScenario = () => {
      ElectroLab.physics.loadScenario(ElectroLab.state.scenario);
      els.chkAllowContact.checked = ElectroLab.state.allowContact;
      resetHistory();
      resetEqStatus();
      syncAllUI();
    };
    els.btnReset.addEventListener('click', resetCurrentScenario);
    els.btnQReset.addEventListener('click', resetCurrentScenario);

    // Undo / Redo (Topbar + Canvas Quick Bar)
    els.btnUndo.addEventListener('click', performUndo);
    els.btnRedo.addEventListener('click', performRedo);
    els.btnQUndo.addEventListener('click', performUndo);
    els.btnQRedo.addEventListener('click', performRedo);

    // Duplicate currently selected element
    els.btnQDuplicate.addEventListener('click', () => {
      const state = ElectroLab.state;
      const sel = getSelectedEntity();
      if (!sel || sel.type === 'cage') return;

      if (sel.type === 'cloth') return;
      if (sel.type === 'rod') {
        if (state.rods.length >= 3) return;
        const copy = ElectroLab.physics.createRod(
          clamp(sel.x + 28, 100, state.width - 110),
          clamp(sel.y + 48, 76, state.benchY - 60),
          {
            material: sel.material,
            polarity: sel.polarity,
            strength: sel.strength,
            charge: ElectroLab.physics.getCharge(sel)
          }
        );
        state.rods.push(copy);
        state.activeRodId = copy.id;
        state.selectedId = copy.id;
        ElectroLab.physics.refreshAllRodNames();
      } else if (sel.type === 'sphere') {
        if (state.conductors.length >= 6) return;
        const x = findFreeBenchX();
        const copy = ElectroLab.physics.createSphere(x, state.benchY - 148);
        ElectroLab.physics.setSphereRadius(copy, sel.radius);
        ElectroLab.physics.setConductorCharge(copy, ElectroLab.physics.getCharge(sel));
        state.conductors.push(copy);
        autoSpreadConductorsIfCrowded(copy);
        state.selectedId = copy.id;
      } else if (sel.type === 'electroscope') {
        if (state.conductors.length >= 6) return;
        const x = findFreeBenchX();
        const copy = ElectroLab.physics.createElectroscope(x, state.benchY);
        ElectroLab.physics.setConductorCharge(copy, ElectroLab.physics.getCharge(sel));
        state.conductors.push(copy);
        autoSpreadConductorsIfCrowded(copy);
        state.selectedId = copy.id;
      } else if (sel.type === 'pithball') {
        if (state.conductors.length >= 6) return;
        const x = findFreeBenchX();
        const q = ElectroLab.physics.getCharge(sel);
        const mode = q > 0 ? 'pos' : q < 0 ? 'neg' : 'neutral';
        const copy = ElectroLab.physics.createPithBall(x, state.benchY, mode);
        copy.showCharge = sel.showCharge;
        state.conductors.push(copy);
        autoSpreadConductorsIfCrowded(copy);
        state.selectedId = copy.id;
      }
      pushHistory();
      syncAllUI();
    });

    // Toggle all pith balls polarity visibility (Eye button)
    els.btnQPithEye.addEventListener('click', () => {
      const piths = ElectroLab.state.conductors.filter((c) => c.type === 'pithball');
      if (piths.length === 0) return;
      const shouldShow = piths.some((p) => !p.showCharge);
      for (const p of piths) p.showCharge = shouldShow;
      pushHistory();
      syncAllUI();
    });

    // Clear ALL to a completely blank canvas (3 trash icons, Undoable!)
    els.btnQClearAll.addEventListener('click', () => {
      const state = ElectroLab.state;
      state.rods = [];
      state.conductors = [];
      state.wires = [];
      state.flowParticles = [];
      state.sparks = [];
      state.contactIndicators = [];
      state.cloth.active = false;
      state.activeRodId = null;
      state.selectedId = null;
      state.selectedWireId = null;
      state.cagePlaceMode = false;
      state.wireToolActive = false;
      state.draftWire = null;
      pushHistory();
      syncAllUI();
    });

    window.addEventListener('keydown', (e) => {
      // Avoid interfering when SketchLayer is expanded or typing in input
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (ElectroLab.sketch && !ElectroLab.sketch.collapsed) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        performUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        performRedo();
      }
    });

    els.btnFullscreen.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen && document.exitFullscreen().catch(() => {});
      }
    });

    document.addEventListener('fullscreenchange', () => {
      const isFs = !!document.fullscreenElement;
      els.btnFullscreen.textContent = isFs ? '✕' : '⛶';
      els.btnFullscreen.title = isFs ? '退出全螢幕' : '切換全螢幕';
    });

    els.btnToggleSidebar.addEventListener('click', () => {
      const ws = document.querySelector('.workspace');
      if (!ws) return;
      const collapsed = ws.classList.toggle('sidebar-collapsed');
      els.btnToggleSidebar.textContent = collapsed ? '◧' : '◨';
      els.btnToggleSidebar.setAttribute('aria-expanded', String(!collapsed));
      els.btnToggleSidebar.title = collapsed ? '展開右側控制欄' : '收合右側控制欄';
      window.dispatchEvent(new Event('resize'));
    });

    // Help Modal (?)
    els.btnHelp.addEventListener('click', () => els.helpModal.classList.remove('hidden'));
    els.btnCloseHelp.addEventListener('click', () => els.helpModal.classList.add('hidden'));
    els.helpModal.addEventListener('click', (e) => {
      if (e.target === els.helpModal) els.helpModal.classList.add('hidden');
    });
    els.helpTabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.htab;
        els.helpTabBtns.forEach((b) => b.classList.toggle('active', b === btn));
        ['ops', 'scenes', 'tasks'].forEach((k) => {
          const pane = $('help-pane-' + k);
          if (pane) pane.classList.toggle('hidden', k !== key);
        });
      });
    });

    els.chkFlowArrows.addEventListener('change', (e) => {
      ElectroLab.state.showFlowArrows = e.target.checked;
    });
    els.chkFieldHints.addEventListener('change', (e) => {
      ElectroLab.state.showFieldHints = e.target.checked;
    });
    els.chkAllowContact.addEventListener('change', (e) => {
      ElectroLab.state.allowContact = e.target.checked;
    });

    els.btnWireTool.addEventListener('click', () => {
      ElectroLab.state.wireToolActive = !ElectroLab.state.wireToolActive;
      ElectroLab.state.draftWire = null;
      syncSelectedUI();
    });

    els.btnClearWires.addEventListener('click', () => {
      ElectroLab.state.wires = [];
      ElectroLab.state.selectedWireId = null;
      pushHistory();
      syncAllUI();
      notifyTasks();
    });

    els.frictionPairBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        ElectroLab.physics.setFrictionPair(btn.dataset.pair);
        pushHistory();
        syncAllUI();
        if (ElectroLab.tasks) ElectroLab.tasks.evaluateOnRelease();
      });
    });

    // Rod material switcher (Insulator vs Metal Conductor)
    els.rodMaterialBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const rod = ElectroLab.physics.getActiveRod();
        if (!rod) return;
        ElectroLab.physics.setRodMaterialMode(rod, btn.dataset.material);
        pushHistory();
        syncAllUI();
        notifyTasks();
      });
    });

    // Rod polarity switcher (preserves existing |Q|!)
    els.rodPolarityBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const rod = ElectroLab.physics.getActiveRod();
        if (!rod) return;
        ElectroLab.physics.setRodPolarity(rod, Number(btn.dataset.polarity));
        pushHistory();
        syncAllUI();
        notifyTasks();
      });
    });

    els.rodStrength.addEventListener('input', (e) => {
      const rod = ElectroLab.physics.getActiveRod();
      if (!rod) return;
      ElectroLab.physics.setRodStrength(rod, Number(e.target.value));
      syncAllUI();
    });
    els.rodStrength.addEventListener('change', pushHistory);

    const triggerRecharge = () => {
      const rod = ElectroLab.physics.getActiveRod();
      if (!rod) return;
      ElectroLab.physics.startRodRecharge(rod);
      pushHistory();
      syncAllUI();
      notifyTasks();
    };
    els.btnQuickRecharge.addEventListener('click', triggerRecharge);
    els.btnPanelRecharge.addEventListener('click', triggerRecharge);

    // Addable components
    els.btnAddRod.addEventListener('click', addNewRod);
    els.btnEmptyAddRod.addEventListener('click', addNewRod);

    els.btnAddSphere.addEventListener('click', () => {
      const state = ElectroLab.state;
      if (state.conductors.length >= 5) return;
      const x = findFreeBenchX();
      const s = ElectroLab.physics.createSphere(x, state.benchY - 148);
      state.conductors.push(s);
      autoSpreadConductorsIfCrowded(s);
      state.selectedId = s.id;
      state.guide.done.add = true;
      pushHistory();
      syncAllUI();
    });

    els.btnAddElectroscope.addEventListener('click', () => {
      const state = ElectroLab.state;
      if (state.conductors.length >= 5) return;
      const x = findFreeBenchX();
      const sc = ElectroLab.physics.createElectroscope(x, state.benchY);
      state.conductors.push(sc);
      autoSpreadConductorsIfCrowded(sc);
      state.selectedId = sc.id;
      state.guide.done.add = true;
      pushHistory();
      syncAllUI();
    });

    els.btnAddCage.addEventListener('click', () => {
      const state = ElectroLab.state;
      state.wireToolActive = false;
      state.draftWire = null;
      state.cagePlaceMode = !state.cagePlaceMode;
      syncAllUI();
    });

    els.btnCancelCageMode.addEventListener('click', () => {
      ElectroLab.state.cagePlaceMode = false;
      syncAllUI();
    });

    els.conductorChargeSlider.addEventListener('input', (e) => {
      const sel = getSelectedEntity();
      if (!sel) return;
      if (sel.type === 'cloth') {
        ElectroLab.physics.setClothCharge(sel, Number(e.target.value));
      } else if (sel.type === 'sphere' || sel.type === 'electroscope') {
        ElectroLab.physics.setConductorCharge(sel, Number(e.target.value));
      } else {
        return;
      }
      syncAllUI();
    });

    // Cloth material (silk / fur). In the friction scene this is the same as the material-pair panel.
    els.clothMaterialBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const state = ElectroLab.state;
        const mat = btn.dataset.cloth;
        if (state.scenario === 'friction') {
          ElectroLab.physics.setFrictionPair(mat === 'fur' ? 'fur-plastic' : 'silk-glass');
        } else {
          ElectroLab.physics.setClothMaterial(state.cloth, mat);
        }
        state.selectedId = 'cloth';
        pushHistory();
        syncAllUI();
        notifyTasks();
      });
    });

    // Add (or re-add) the single cloth next to the active rod
    els.btnAddCloth.addEventListener('click', () => {
      const state = ElectroLab.state;
      const cl = state.cloth;
      if (!cl.active) {
        const rod = ElectroLab.physics.getActiveRod();
        const mat = rod && rod.material === 'plastic' ? 'fur' : 'silk';
        cl.active = true;
        ElectroLab.physics.setClothMaterial(cl, mat);
        ElectroLab.physics.setClothCharge(cl, 0);
        cl.x = clamp(rod ? rod.x + 12 : state.width * 0.3, 60, state.width - 60);
        cl.y = clamp(rod ? rod.y - 96 : 140, 64, state.benchY - 40);
      }
      state.selectedId = 'cloth';
      pushHistory();
      syncAllUI();
    });
    els.conductorChargeSlider.addEventListener('change', pushHistory);

    els.sphereRadiusSlider.addEventListener('input', (e) => {
      const sel = getSelectedEntity();
      if (!sel || sel.type !== 'sphere') return;
      ElectroLab.physics.setSphereRadius(sel, Number(e.target.value));
      syncAllUI();
    });
    els.sphereRadiusSlider.addEventListener('change', pushHistory);

    // 4 Suspended Pith Ball Add Buttons (+, -, neutral, random — all default hidden!)
    const addPith = (mode) => {
      const state = ElectroLab.state;
      if (state.conductors.length >= 6) return;
      const x = findFreeBenchX();
      const pb = ElectroLab.physics.createPithBall(x, state.benchY, mode);
      state.conductors.push(pb);
      autoSpreadConductorsIfCrowded(pb);
      state.selectedId = pb.id;
      pushHistory();
      syncAllUI();
    };
    els.btnAddPithPos.addEventListener('click', () => addPith('pos'));
    els.btnAddPithNeg.addEventListener('click', () => addPith('neg'));
    els.btnAddPithNeu.addEventListener('click', () => addPith('neutral'));
    els.btnAddPithRnd.addEventListener('click', () => addPith('random'));

    els.btnSelPithReveal.addEventListener('click', () => {
      const sel = getSelectedEntity();
      if (!sel || sel.type !== 'pithball') return;
      sel.showCharge = !sel.showCharge;
      pushHistory();
      syncAllUI();
    });

    els.btnSelUncage.addEventListener('click', () => {
      const state = ElectroLab.state;
      const sel = getSelectedEntity();
      if (!sel) return;
      const cage = sel.type === 'cage' ? sel : ElectroLab.physics.getCageEnclosing(sel.id, state);
      if (!cage) return;
      ElectroLab.physics.removeWiresForEntity(cage.id);
      const idx = state.conductors.findIndex((c) => c.id === cage.id);
      if (idx >= 0) state.conductors.splice(idx, 1);
      state.selectedId = cage.enclosedId || (state.conductors[0] || {}).id || null;
      pushHistory();
      syncAllUI();
      notifyTasks();
    });

    els.btnQuickSeparate.addEventListener('click', () => {
      const spheres = ElectroLab.state.conductors.filter((c) => c.type === 'sphere');
      if (spheres.length < 2) return;
      const a = spheres[0];
      const b = spheres[1];
      const touching = ElectroLab.physics.areConductorsTouching(a, b);
      if (touching) {
        b.x = clamp(b.x + 88, 90, ElectroLab.state.width - 90);
      } else {
        b.x = clamp(a.x + a.radius + b.radius + 1, 90, ElectroLab.state.width - 90);
      }
      pushHistory();
      syncSelectedUI();
      notifyTasks();
    });

    els.btnSelNeutralize.addEventListener('click', () => {
      const sel = getSelectedEntity();
      if (!sel) return;
      ElectroLab.physics.neutralizeEntity(sel);
      pushHistory();
      syncAllUI();
      notifyTasks();
    });

    const removeSelectedEntity = () => {
      const state = ElectroLab.state;
      const sel = getSelectedEntity();
      if (!sel) return;

      if (sel.type === 'cloth') {
        state.cloth.active = false;
        state.selectedId = (state.conductors[0] || state.rods[0] || {}).id || null;
        pushHistory();
        syncAllUI();
        notifyTasks();
        return;
      }
      ElectroLab.physics.removeWiresForEntity(sel.id);
      if (sel.type === 'rod') {
        const idx = state.rods.findIndex((r) => r.id === sel.id);
        if (idx >= 0) state.rods.splice(idx, 1);
        state.activeRodId = state.rods[0] ? state.rods[0].id : null;
        ElectroLab.physics.refreshAllRodNames();
      } else {
        const idx = state.conductors.findIndex((c) => c.id === sel.id);
        if (idx >= 0) state.conductors.splice(idx, 1);
      }
      state.selectedId = (state.conductors[0] || state.rods[0] || {}).id || null;
      pushHistory();
      syncAllUI();
      notifyTasks();
    };
    els.btnSelRemove.addEventListener('click', removeSelectedEntity);
    els.btnQDelOne.addEventListener('click', removeSelectedEntity);
  }

  /* ---------- Electrostatic-equilibrium status chip ---------- */
  const eqUI = { phase: 'idle', settledAt: 0 };

  function updateEqStatus() {
    const el = els.eqStatus;
    if (!el) return;
    const state = ElectroLab.state;
    const balanced = ElectroLab.physics.isEquilibrium(state);
    const kind = state.motionKind;
    const now = performance.now();

    // Right after a scene loads, its electrons arrange themselves: stay silent until that first
    // equilibrium (or until the student touches something)
    if (eqUI.phase === 'quiet') {
      if (balanced) eqUI.phase = 'idle';
      return;
    }

    if (!balanced) {
      // While moving (or not yet still long enough) show what is still going on
      const text = kind === 'mech' ? '金箔／小球擺動中…' : '電子移動中…';
      if (kind || eqUI.phase === 'moving') {
        eqUI.phase = 'moving';
        if (eqUI.lastKind !== kind && kind) eqUI.lastKind = kind;
        el.textContent = eqUI.lastKind === 'mech' ? '金箔／小球擺動中…' : text;
        el.title = '電荷或裝置仍在變化中；靜止後才是最後結果';
        el.className = 'eq-status moving';
      }
      return;
    }
    if (eqUI.phase === 'moving') {
      eqUI.phase = 'settled';
      eqUI.settledAt = now;
      eqUI.lastKind = null;
      el.textContent = '✓ 已達靜電平衡';
      el.title = '電子不再移動，現在看到的就是最後結果';
      el.className = 'eq-status settled';
      return;
    }
    if (eqUI.phase === 'settled') {
      const age = now - eqUI.settledAt;
      if (age > 2600) el.classList.add('fading');
      if (age > 3100) {
        eqUI.phase = 'idle';
        el.className = 'eq-status hidden';
      }
    }
  }

  // A freshly loaded scene starts in equilibrium: don't greet it with a "moving" chip
  function resetEqStatus() {
    eqUI.phase = 'quiet';
    eqUI.lastKind = null;
    ElectroLab.state.eqCalm = 0; // the new scene must first prove it is still
    ElectroLab.state.motionKind = null;
    if (els.eqStatus) els.eqStatus.className = 'eq-status hidden';
  }

  function syncAllUI() {
    updateEqStatus();
    syncRodAndFrictionUI();
    syncSelectedUI();
    renderChargeTable();
    updateNarratorAndGuide();
    renderGuideSteps();
  }

  function initUI(canvas) {
    els.tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
    els.btnViewMode = $('btn-view-mode');
    els.viewModeLabel = $('view-mode-label');
    els.btnUndo = $('btn-undo');
    els.btnRedo = $('btn-redo');
    els.btnTheme = $('btn-theme');
    els.themeIcon = $('theme-icon');
    els.btnReset = $('btn-reset');
    els.btnFullscreen = $('btn-fullscreen');
    els.btnToggleSidebar = $('btn-toggle-sidebar');
    els.btnHelp = $('btn-help');
    els.helpModal = $('help-modal');
    els.btnCloseHelp = $('btn-close-help');
    els.helpTabBtns = Array.from(document.querySelectorAll('#help-tabs .help-tab-btn'));

    els.chkFlowArrows = $('chk-flow-arrows');
    els.chkFieldHints = $('chk-field-hints');
    els.chkAllowContact = $('chk-allow-contact');

    els.btnQDuplicate = $('btn-q-duplicate');
    els.btnQPithEye = $('btn-q-pith-eye');
    els.btnQDelOne = $('btn-q-del-one');
    els.btnQClearAll = $('btn-q-clear-all');
    els.btnQUndo = $('btn-q-undo');
    els.btnQRedo = $('btn-q-redo');
    els.btnQReset = $('btn-q-reset');

    els.btnWireTool = $('btn-wire-tool');
    els.btnClearWires = $('btn-clear-wires');
    els.wireCount = $('wire-count');
    els.btnQuickSeparate = $('btn-quick-separate');
    els.btnQuickRecharge = $('btn-quick-recharge');

    els.eqStatus = $('eq-status');
    els.narratorBadge = $('narrator-badge');
    els.narratorText = $('narrator-text');

    els.frictionPanel = $('friction-panel');
    els.frictionPairBtns = Array.from(document.querySelectorAll('#friction-pair-group .seg-btn'));
    els.frictionNote = $('friction-note');

    els.rodPanel = $('rod-panel');
    els.rodPanelTitle = $('rod-panel-title');
    els.rodChargeBadge = $('rod-charge-badge');
    els.rodEmptyState = $('rod-empty-state');
    els.btnEmptyAddRod = $('btn-empty-add-rod');
    els.rodControlsBody = $('rod-controls-body');
    els.rodMaterialBtns = Array.from(document.querySelectorAll('#rod-material-group .seg-btn'));
    els.rodPolarityBtns = Array.from(document.querySelectorAll('#rod-polarity-group .seg-btn'));
    els.rodStrength = $('rod-strength');
    els.rodStrengthVal = $('rod-strength-val');
    els.rodMatTag = $('rod-mat-tag');
    els.btnPanelRecharge = $('btn-panel-recharge');

    els.btnAddRod = $('btn-add-rod');
    els.btnAddSphere = $('btn-add-sphere');
    els.btnAddElectroscope = $('btn-add-electroscope');
    els.btnAddCage = $('btn-add-cage');
    els.btnAddCloth = $('btn-add-cloth');
    els.clothMaterialGroup = $('cloth-material-group');
    els.clothMaterialBtns = Array.from(document.querySelectorAll('#cloth-material-group .seg-btn'));
    els.conductorChargeLabel = $('conductor-charge-label');
    els.btnAddPithPos = $('btn-add-pith-pos');
    els.btnAddPithNeg = $('btn-add-pith-neg');
    els.btnAddPithNeu = $('btn-add-pith-neu');
    els.btnAddPithRnd = $('btn-add-pith-rnd');
    els.pithToggleBox = $('pith-toggle-box');
    els.btnSelPithReveal = $('btn-sel-pith-reveal');
    els.cagePlaceBanner = $('cage-place-banner');
    els.btnCancelCageMode = $('btn-cancel-cage-mode');
    els.selectedBox = $('selected-box');
    els.selectedName = $('selected-name');
    els.selectedCharge = $('selected-charge');
    els.conductorChargeBox = $('conductor-charge-box');
    els.conductorChargeSlider = $('conductor-charge-slider');
    els.conductorChargeVal = $('conductor-charge-val');
    els.sphereSizeBox = $('sphere-size-box');
    els.sphereRadiusSlider = $('sphere-radius-slider');
    els.sphereRadiusVal = $('sphere-radius-val');
    els.spherePotentialVal = $('sphere-potential-val');
    els.btnSelNeutralize = $('btn-sel-neutralize');
    els.btnSelRemove = $('btn-sel-remove');
    els.btnSelUncage = $('btn-sel-uncage');

    els.chargeTbody = $('charge-tbody');
    els.totalPos = $('total-pos');
    els.totalNeg = $('total-neg');
    els.totalNet = $('total-net');
    els.conservationStatus = $('conservation-status');

    els.guideTitle = $('guide-title');
    els.guideProgress = $('guide-progress');
    els.stepList = $('step-list');
    els.mistakeAlert = $('mistake-alert');
    els.mistakeText = $('mistake-text');

    initCanvasPointerEvents(canvas);
    bindControls();
  }

  function isHostInteractiveHit(px, py) {
    if (ElectroLab.state.wireToolActive) return true;
    if (hitWireDeleteBadge(px, py) >= 0) return true;
    if (hitWireBody(px, py)) return true;
    if (hitGroundTerminal(px, py)) return true;
    return !!hitTest(px, py);
  }

  ElectroLab.ui = {
    initUI: initUI,
    syncAllUI: syncAllUI,
    pushHistory: pushHistory,
    resetHistory: resetHistory,
    resetEqStatus: resetEqStatus,
    isChargeHidden: isChargeHidden,
    isHostInteractiveHit: isHostInteractiveHit
  };
})(window);
