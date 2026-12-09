(function (global) {
  'use strict';

  const ElectroLab = (global.ElectroLab = global.ElectroLab || {});

  const SPHERE_RADIUS = 56;
  const CAGE_RADIUS = 78;
  const CAGE_INNER_RADIUS = 56;
  const BASE_PROTONS = 12;

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function dist(x1, y1, x2, y2) {
    return Math.hypot(x2 - x1, y2 - y1);
  }

  function getGroundTerminalPos() {
    const state = ElectroLab.state;
    return {
      x: Math.max(120, state.width - 56),
      y: state.benchY + 14
    };
  }

  function getActiveRod() {
    const state = ElectroLab.state;
    return state.rods.find((r) => r.id === state.activeRodId) || state.rods[0] || null;
  }

  function findEntityById(id, state) {
    const s = state || ElectroLab.state;
    return s.conductors.find((c) => c.id === id) || s.rods.find((r) => r.id === id) || null;
  }

  /* ================= Rod Factory & Charge Distribution ================= */

  function createRodProtons() {
    // 6 columns x 2 rows along charged body (right 64% of rod, lx in [-16, +72])
    const pts = [];
    for (let col = 0; col < 6; col++) {
      const lx = -14 + col * 16.5;
      pts.push({ lx: lx, ly: -7.5, col: col });
      pts.push({ lx: lx, ly: 7.5, col: col });
    }
    return pts;
  }

  function updateRodDisplayName(rod) {
    const base =
      rod.material === 'metal'
        ? '金屬棒'
        : rod.material === 'plastic'
        ? '塑膠棒'
        : '玻璃棒';
    rod.name = ElectroLab.state.rods.length > 1 ? base + ' ' + rod.labelSuffix : base;
  }

  function refreshAllRodNames() {
    for (const r of ElectroLab.state.rods) {
      updateRodDisplayName(r);
    }
  }

  /**
   * Distribute electrons cleanly along a rod's 12 proton slots to match targetCharge
   */
  function applyRodChargeDistribution(rod, targetCharge) {
    const q = clamp(Math.round(targetCharge), -12, 12);
    const protons = rod.protons;
    const electrons = [];

    if (q === 0) {
      for (let i = 0; i < protons.length; i++) {
        electrons.push({ lx: protons[i].lx, ly: protons[i].ly, vx: 0, vy: 0, slotIdx: i });
      }
    } else if (q > 0) {
      // Deficit of q electrons -> leave q slots evenly spaced as bare '+'
      const keepCount = Math.max(0, protons.length - q);
      const removedSet = new Set();
      for (let k = 0; k < q; k++) {
        const idx = Math.floor(((k + 0.5) * protons.length) / q);
        removedSet.add(clamp(idx, 0, protons.length - 1));
      }
      // Adjust if rounding collided
      for (let i = 0; i < protons.length && removedSet.size < q; i++) {
        removedSet.add(i);
      }
      for (let i = 0; i < protons.length; i++) {
        if (!removedSet.has(i) && electrons.length < keepCount) {
          electrons.push({ lx: protons[i].lx, ly: protons[i].ly, vx: 0, vy: 0, slotIdx: i });
        }
      }
    } else {
      // Excess of |q| electrons -> 1 per slot + |q| extra distributed evenly
      const extra = -q;
      for (let i = 0; i < protons.length; i++) {
        electrons.push({ lx: protons[i].lx, ly: protons[i].ly, vx: 0, vy: 0, slotIdx: i });
      }
      for (let k = 0; k < extra; k++) {
        const idx = Math.floor(((k + 0.5) * protons.length) / extra) % protons.length;
        const pr = protons[idx];
        electrons.push({
          lx: pr.lx + 3.5,
          ly: pr.ly + (pr.ly < 0 ? -1.5 : 1.5),
          vx: 0,
          vy: 0,
          slotIdx: idx
        });
      }
    }

    rod.electrons = electrons;
    rod.charge = rod.protons.length - rod.electrons.length;
  }

  function createRod(x, y, opts) {
    const o = opts || {};
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const suffix = letters[ElectroLab.state.rodLabelIndex++ % letters.length];
    const material = o.material || 'glass';
    const isConductor = material === 'metal';
    const polarity = o.polarity !== undefined ? o.polarity : material === 'plastic' ? -1 : 1;
    const strength = o.strength !== undefined ? o.strength : 8;
    const initCharge = o.charge !== undefined ? o.charge : polarity * strength;

    const protons = createRodProtons();
    const rod = {
      id: 'r-' + ElectroLab.state.nextId++,
      type: 'rod',
      labelSuffix: suffix,
      name: '',
      material: material,
      isConductor: isConductor,
      x: x,
      y: y,
      width: 174,
      height: 36,
      polarity: polarity,
      strength: strength,
      protons: protons,
      electrons: [],
      charge: 0,
      contactTimer: 0,
      polarizationX: 0,
      polarizationY: 0,
      rubAnim: null,
      rechargeFlash: 0
    };
    applyRodChargeDistribution(rod, initCharge);
    updateRodDisplayName(rod);
    return rod;
  }

  /**
   * Switch polarity while PRESERVING existing |Q| magnitude!
   */
  function setRodPolarity(rod, newPolarity) {
    if (!rod) return;
    rod.rubAnim = null;
    rod.polarity = newPolarity;

    const currentMag = Math.abs(rod.charge);
    const mag = currentMag > 0 ? currentMag : rod.strength;
    const targetQ = newPolarity === 0 ? 0 : newPolarity * mag;

    // Different polarities map to different insulator materials
    if (!rod.isConductor) {
      if (newPolarity > 0) rod.material = 'glass';
      else if (newPolarity < 0) rod.material = 'plastic';
    }
    applyRodChargeDistribution(rod, targetQ);
    updateRodDisplayName(rod);
  }

  /**
   * Switch rod material between Insulator (glass/plastic) and Metal Conductor
   * while PRESERVING existing charge!
   */
  function setRodMaterialMode(rod, mode) {
    if (!rod) return;
    rod.rubAnim = null;
    const prevQ = rod.charge;

    if (mode === 'metal') {
      rod.material = 'metal';
      rod.isConductor = true;
    } else {
      rod.isConductor = false;
      rod.material = prevQ < 0 || (prevQ === 0 && rod.polarity < 0) ? 'plastic' : 'glass';
    }
    applyRodChargeDistribution(rod, prevQ);
    updateRodDisplayName(rod);
  }

  function setRodStrength(rod, strength) {
    if (!rod) return;
    rod.strength = strength;
    if (rod.polarity !== 0) {
      applyRodChargeDistribution(rod, rod.polarity * strength);
    }
  }

  /**
   * Start smooth cloth-rubbing transition animation (for glass/plastic)
   * or insulated-grip recharge pulse (for metal rod)
   */
  function startRodRecharge(rod) {
    if (!rod) return;
    const targetPol = rod.polarity !== 0 ? rod.polarity : rod.material === 'plastic' ? -1 : 1;
    rod.polarity = targetPol;
    const targetQ = targetPol * rod.strength;

    if (rod.isConductor) {
      applyRodChargeDistribution(rod, targetQ);
      rod.rechargeFlash = 1.0;
      ElectroLab.state.guide.metalRodRecharged = true;
      return;
    }

    // Ensure material matches target polarity
    rod.material = targetPol > 0 ? 'glass' : 'plastic';
    updateRodDisplayName(rod);

    rod.rubAnim = {
      progress: 0,
      duration: 1.05,
      clothType: rod.material === 'glass' ? 'silk' : 'fur',
      targetCharge: targetQ,
      stepTimer: 0
    };
  }

  /* ================= Other Conductors (Sphere, Electroscope, Faraday Cage) ================= */

  function createSphereProtons(radius) {
    const pts = [];
    const rOuter = radius * 0.66;
    const rInner = radius * 0.28;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      pts.push({ lx: Math.cos(a) * rOuter, ly: Math.sin(a) * rOuter });
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      pts.push({ lx: Math.cos(a) * rInner, ly: Math.sin(a) * rInner });
    }
    return pts;
  }

  function createSphereElectrons(protons) {
    return protons.map((p) => ({
      lx: p.lx + (Math.random() - 0.5) * 4,
      ly: p.ly + (Math.random() - 0.5) * 4,
      vx: 0,
      vy: 0
    }));
  }

  function createElectroscopeProtons() {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      pts.push({ u: 0.08 + Math.sin(a) * 0.04, side: Math.cos(a) * 12, region: 'knob' });
    }
    for (let i = 0; i < 3; i++) {
      pts.push({ u: 0.78 + i * 0.08, side: -1, region: 'leaf' });
      pts.push({ u: 0.78 + i * 0.08, side: 1, region: 'leaf' });
    }
    return pts;
  }

  function createElectroscopeElectrons(protons) {
    return protons.map((p, idx) => ({
      u: p.u,
      vu: 0,
      side: p.side || (idx % 2 === 0 ? -1 : 1)
    }));
  }

  function createCageProtons(radius) {
    const pts = [];
    const rShell = radius - 9;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      pts.push({ lx: Math.cos(a) * rShell, ly: Math.sin(a) * rShell, angle: a });
    }
    return pts;
  }

  function createCageElectrons(protons) {
    return protons.map((p) => ({ lx: p.lx, ly: p.ly, vx: 0, vy: 0 }));
  }

  function nextSphereName() {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const idx = ElectroLab.state.sphereLabelIndex++;
    return '金屬球 ' + (letters[idx % letters.length] + (idx >= 26 ? Math.floor(idx / 26) : ''));
  }

  function nextScopeName() {
    ElectroLab.state.scopeLabelIndex += 1;
    return '金箔驗電器 ' + ElectroLab.state.scopeLabelIndex;
  }

  function nextCageName() {
    ElectroLab.state.cageLabelIndex += 1;
    return '法拉第籠 ' + ElectroLab.state.cageLabelIndex;
  }

  function nextPithName() {
    ElectroLab.state.pithLabelIndex += 1;
    return '測電小球 ' + ElectroLab.state.pithLabelIndex;
  }

  function createPithBall(x, benchY, mode) {
    let q = 0;
    if (mode === 'pos') q = 4;
    else if (mode === 'neg') q = -4;
    else if (mode === 'random') {
      const choices = [4, -4, 0];
      q = choices[Math.floor(Math.random() * choices.length)];
    }

    const baseP = 6;
    const protons = [];
    const electrons = [];
    for (let i = 0; i < baseP; i++) protons.push({ lx: 0, ly: 0 });
    for (let i = 0; i < baseP - q; i++) electrons.push({ lx: 0, ly: 0 });

    const pivotY = benchY - 224;
    const stringLen = 96;
    return {
      id: 'c-' + ElectroLab.state.nextId++,
      type: 'pithball',
      isConductor: false,
      name: nextPithName(),
      x: x,
      y: pivotY + stringLen,
      pivotY: pivotY,
      stringLen: stringLen,
      radius: 18,
      angle: 0,
      angularVel: 0,
      ballX: x,
      ballY: pivotY + stringLen,
      protons: protons,
      electrons: electrons,
      showCharge: false // Default hidden for teacher quiz!
    };
  }

  function createSphere(x, y, customName) {
    const protons = createSphereProtons(SPHERE_RADIUS);
    return {
      id: 'c-' + ElectroLab.state.nextId++,
      type: 'sphere',
      isConductor: true,
      name: customName || nextSphereName(),
      x: x,
      y: y,
      radius: SPHERE_RADIUS,
      protons: protons,
      electrons: createSphereElectrons(protons),
      contactTimer: 0,
      polarizationX: 0,
      polarizationY: 0
    };
  }

  function createElectroscope(x, benchY, customName) {
    const protons = createElectroscopeProtons();
    const jarHeight = 148;
    const y = benchY - jarHeight * 0.5 - 6;
    return {
      id: 'c-' + ElectroLab.state.nextId++,
      type: 'electroscope',
      isConductor: true,
      name: customName || nextScopeName(),
      x: x,
      y: y,
      jarWidth: 112,
      jarHeight: jarHeight,
      knobRadius: 23,
      knobOffsetY: -108,
      hingeOffsetY: -16,
      leafLength: 56,
      protons: protons,
      electrons: createElectroscopeElectrons(protons),
      contactTimer: 0,
      leafAngle: 0,
      leafAngularVel: 0,
      leafNetCharge: 0
    };
  }

  function createFaradayCageForTarget(target) {
    if (!target) return null;
    const isScope = target.type === 'electroscope';
    const radius = isScope ? 108 : Math.max(82, target.radius + 26);
    const y = isScope ? target.y - 34 : target.y;
    const protons = createCageProtons(radius);
    return {
      id: 'c-' + ElectroLab.state.nextId++,
      type: 'cage',
      isConductor: true,
      enclosedId: target.id,
      name: nextCageName(),
      x: target.x,
      y: y,
      radius: radius,
      innerRadius: radius - 18,
      protons: protons,
      electrons: createCageElectrons(protons),
      contactTimer: 0,
      polarizationX: 0,
      polarizationY: 0,
      isShielding: true
    };
  }

  function getCageEnclosing(entityId, state) {
    const s = state || ElectroLab.state;
    return s.conductors.find((c) => c.type === 'cage' && c.enclosedId === entityId) || null;
  }

  function setSphereRadius(sphere, newRadius) {
    if (!sphere || sphere.type !== 'sphere') return;
    const r = clamp(Math.round(newRadius), 34, 76);
    const scale = r / sphere.radius;
    sphere.radius = r;
    sphere.protons = createSphereProtons(r);
    const maxR = r - 10;
    for (const e of sphere.electrons) {
      e.lx *= scale;
      e.ly *= scale;
      const d = Math.hypot(e.lx, e.ly);
      if (d > maxR && d > 0.001) {
        e.lx = (e.lx / d) * maxR;
        e.ly = (e.ly / d) * maxR;
      }
    }
    // Scale attached wire endpoints so they NEVER detach when sphere shrinks or grows!
    for (const w of ElectroLab.state.wires) {
      for (const ep of [w.from, w.to]) {
        if (ep.kind === 'conductor' && ep.id === sphere.id) {
          ep.localX = (ep.localX || 0) * scale;
          ep.localY = (ep.localY || 0) * scale;
          const d = Math.hypot(ep.localX, ep.localY);
          if (d > r && d > 0.001) {
            ep.localX = (ep.localX / d) * r;
            ep.localY = (ep.localY / d) * r;
          }
        }
      }
    }
  }

  function getSpherePotential(sphere) {
    if (!sphere || sphere.type !== 'sphere') return 0;
    return getCharge(sphere) / (sphere.radius / SPHERE_RADIUS);
  }

  /**
   * Set exact net charge Q (-8..+8) on a Metal Sphere or Gold-Leaf Electroscope
   */
  function setConductorCharge(entity, targetQ) {
    if (!entity || (entity.type !== 'sphere' && entity.type !== 'electroscope')) return;
    const q = clamp(Math.round(targetQ), -8, 8);
    const targetE = clamp(entity.protons.length - q, 2, 24);
    const curE = entity.electrons.length;

    if (targetE > curE) {
      const need = targetE - curE;
      for (let i = 0; i < need; i++) {
        if (entity.type === 'sphere') {
          const ang = Math.random() * Math.PI * 2;
          const r = (entity.radius - 14) * Math.sqrt(Math.random());
          entity.electrons.push({ lx: Math.cos(ang) * r, ly: Math.sin(ang) * r, vx: 0, vy: 0 });
        } else {
          entity.electrons.push({
            u: 0.1 + Math.random() * 0.8,
            vu: 0,
            side: entity.electrons.length % 2 === 0 ? -1 : 1
          });
        }
      }
    } else if (targetE < curE) {
      entity.electrons.splice(targetE);
    }
  }

  function syncCageGeometry(state) {
    for (let i = state.conductors.length - 1; i >= 0; i--) {
      const c = state.conductors[i];
      if (c.type !== 'cage' || !c.enclosedId) continue;
      const target = state.conductors.find((item) => item.id === c.enclosedId);
      if (!target) {
        removeWiresForEntity(c.id);
        state.conductors.splice(i, 1);
        continue;
      }
      c.x = target.x;
      c.y = target.type === 'electroscope' ? target.y - 34 : target.y;
      const desiredR = target.type === 'electroscope' ? 108 : Math.max(82, target.radius + 26);
      if (Math.abs(c.radius - desiredR) > 1) {
        const scale = desiredR / c.radius;
        c.radius = desiredR;
        c.innerRadius = desiredR - 18;
        c.protons = createCageProtons(desiredR);
        for (const e of c.electrons) {
          e.lx *= scale;
          e.ly *= scale;
        }
      }
    }
  }

  /* ================= Geometry & Connectivity Helpers ================= */

  function getCharge(entity) {
    if (!entity) return 0;
    return entity.protons.length - entity.electrons.length;
  }

  function getRodTip(rod) {
    return {
      x: rod.x + rod.width * 0.5 - 24,
      y: rod.y
    };
  }

  /**
   * Return 3 distributed charge nodes along a rod's charged body (left, mid, right).
   * For insulator rods, each node uses its ACTUAL local charge (so local grounding reduces field only at that end!).
   * For metal rods, total charge is distributed smoothly along the body (shifted by polarizationX).
   */
  function getRodChargeSamples(rod) {
    const qTotal = getCharge(rod);
    if (qTotal === 0) return [];

    if (!rod.isConductor) {
      // 3 local zones across the 6 columns: cols 0-1 (lx ~ -6), cols 2-3 (lx ~ +27), cols 4-5 (lx ~ +60)
      const zoneQ = [0, 0, 0];
      for (const p of rod.protons) {
        zoneQ[Math.min(2, Math.floor(p.col / 2))] += 1;
      }
      for (const e of rod.electrons) {
        const z = e.lx < 11 ? 0 : e.lx < 44 ? 1 : 2;
        zoneQ[z] -= 1;
      }
      const lxList = [-6, 27, 60];
      const out = [];
      for (let z = 0; z < 3; z++) {
        if (zoneQ[z] !== 0) {
          out.push({ x: rod.x + lxList[z], y: rod.y, q: zoneQ[z] });
        }
      }
      return out.length > 0 ? out : [{ x: rod.x + 27, y: rod.y, q: qTotal }];
    }

    // Metal conductor rod: 3 evenly spaced nodes sharing total charge
    const qEach = qTotal / 3;
    return [
      { x: rod.x - 6, y: rod.y, q: qEach },
      { x: rod.x + 27, y: rod.y, q: qEach },
      { x: rod.x + 60, y: rod.y, q: qEach }
    ];
  }

  function getConductorFocusPoint(c) {
    if (c.type === 'electroscope') {
      return { x: c.x, y: c.y + c.knobOffsetY, radius: c.knobRadius };
    }
    if (c.type === 'pithball') {
      return { x: c.ballX != null ? c.ballX : c.x, y: c.ballY != null ? c.ballY : c.y, radius: c.radius };
    }
    if (c.type === 'rod') {
      return { x: c.x + 27, y: c.y, radius: 34 };
    }
    return { x: c.x, y: c.y, radius: c.radius };
  }

  function getWireEndpointPos(ep, state) {
    if (ep.kind === 'ground') {
      const term = getGroundTerminalPos();
      return { x: ep.x != null ? ep.x : term.x, y: term.y - 14 };
    }
    const entity = findEntityById(ep.id, state);
    if (!entity) return null;
    if (entity.type === 'electroscope') {
      return { x: entity.x + (ep.localX || 0), y: entity.y + entity.knobOffsetY + (ep.localY || 0) };
    }
    if (entity.type === 'sphere') {
      let lx = ep.localX || 0;
      let ly = ep.localY || 0;
      const d = Math.hypot(lx, ly);
      if (d > entity.radius && d > 0.001) {
        lx = (lx / d) * entity.radius;
        ly = (ly / d) * entity.radius;
      }
      return { x: entity.x + lx, y: entity.y + ly };
    }
    return { x: entity.x + (ep.localX || 0), y: entity.y + (ep.localY || 0) };
  }

  function getGroundWiresForEntity(entityId, wires) {
    return wires.filter(
      (w) =>
        (w.from.kind === 'conductor' && w.from.id === entityId && w.to.kind === 'ground') ||
        (w.to.kind === 'conductor' && w.to.id === entityId && w.from.kind === 'ground')
    );
  }

  function isConductorGrounded(entity, wires) {
    return getGroundWiresForEntity(entity.id, wires).length > 0;
  }

  function getConnectingWire(idA, idB, wires) {
    return (
      wires.find(
        (w) =>
          (w.from.kind === 'conductor' && w.from.id === idA && w.to.kind === 'conductor' && w.to.id === idB) ||
          (w.from.kind === 'conductor' && w.from.id === idB && w.to.kind === 'conductor' && w.to.id === idA)
      ) || null
    );
  }

  function areConductorsTouching(a, b) {
    // A Faraday cage does NOT electrically touch the object it encloses!
    if ((a.type === 'cage' && a.enclosedId === b.id) || (b.type === 'cage' && b.enclosedId === a.id)) {
      return false;
    }
    if (a.type === 'rod' || b.type === 'rod') {
      const r = a.type === 'rod' ? a : b;
      const other = a.type === 'rod' ? b : a;
      if (other.type === 'rod') return false;
      // An enclosed object cannot be directly touched by an external rod
      if (getCageEnclosing(other.id, ElectroLab.state)) return false;
      return ElectroLab.state.allowContact && isRodTouchingConductor(r, other);
    }
    if (a.type === 'sphere' && b.type === 'sphere') {
      return dist(a.x, a.y, b.x, b.y) <= a.radius + b.radius + 8;
    }
    const fa = getConductorFocusPoint(a);
    const fb = getConductorFocusPoint(b);
    return dist(fa.x, fa.y, fb.x, fb.y) <= fa.radius + fb.radius + 8;
  }

  function areConductorsConnected(a, b, wires) {
    return areConductorsTouching(a, b) || !!getConnectingWire(a.id, b.id, wires);
  }

  function isRodTouchingConductor(rod, c) {
    const fp = getConductorFocusPoint(c);
    const rodLeft = rod.x - rod.width * 0.14;
    const rodRight = rod.x + rod.width * 0.5;
    const rodTop = rod.y - rod.height * 0.5;
    const rodBottom = rod.y + rod.height * 0.5;

    const closestX = clamp(fp.x, rodLeft, rodRight);
    const closestY = clamp(fp.y, rodTop, rodBottom);
    return dist(fp.x, fp.y, closestX, closestY) <= fp.radius + 3;
  }

  function getEnclosingCage(px, py, state, excludeId) {
    if (excludeId) {
      const direct = getCageEnclosing(excludeId, state);
      if (direct) return direct;
    }
    for (const c of state.conductors) {
      if (c.type !== 'cage' || c.id === excludeId) continue;
      if (dist(px, py, c.x, c.y) < c.innerRadius) return c;
    }
    return null;
  }

  function isSourceShieldedFromOutside(sourceEntity, state) {
    const cage = getCageEnclosing(sourceEntity.id, state);
    if (!cage) return false;
    // Grounded Faraday cage provides bidirectional shielding (blocks interior charge from leaking out!)
    return isConductorGrounded(cage, state.wires);
  }

  /**
   * Build connected components of ALL conductors (spheres, electroscopes, cages, AND metal rods!)
   */
  function getConnectedClusters(state) {
    const metalRods = state.rods.filter((r) => r.isConductor);
    const allConductors = state.conductors.filter((c) => c.type !== 'pithball').concat(metalRods);
    const visited = new Set();
    const clusters = [];

    for (let i = 0; i < allConductors.length; i++) {
      if (visited.has(i)) continue;
      const queue = [i];
      const cluster = [];
      visited.add(i);
      while (queue.length > 0) {
        const idx = queue.shift();
        cluster.push(allConductors[idx]);
        for (let j = 0; j < allConductors.length; j++) {
          if (!visited.has(j) && areConductorsConnected(allConductors[idx], allConductors[j], state.wires)) {
            visited.add(j);
            queue.push(j);
          }
        }
      }
      clusters.push(cluster);
    }
    return clusters;
  }

  function inductionFactor(d) {
    const val = (205 / Math.max(d, 98) - 0.44) / (205 / 98 - 0.44);
    return clamp(val, 0, 1);
  }

  function externalPotentialAt(px, py, state, excludeSet) {
    const enclosingCage = getEnclosingCage(px, py, state, null);
    let pot = 0;

    // Sum potential from all rods using distributed body nodes (excluding any rod inside excludeSet)
    for (const rod of state.rods) {
      if (excludeSet && excludeSet.has(rod.id)) continue;
      const samples = getRodChargeSamples(rod);
      for (const s of samples) {
        if (enclosingCage && dist(s.x, s.y, enclosingCage.x, enclosingCage.y) >= enclosingCage.innerRadius) {
          continue;
        }
        pot += s.q * 0.85 * inductionFactor(dist(px, py, s.x, s.y));
      }
    }

    if (state.cloth.active && state.cloth.charge !== 0) {
      if (!enclosingCage || dist(state.cloth.x, state.cloth.y, enclosingCage.x, enclosingCage.y) < enclosingCage.innerRadius) {
        pot += state.cloth.charge * 0.65 * inductionFactor(dist(px, py, state.cloth.x, state.cloth.y));
      }
    }

    for (const other of state.conductors) {
      if (excludeSet && excludeSet.has(other.id)) continue;
      if (enclosingCage && other.id === enclosingCage.id) continue;
      if (!enclosingCage && isSourceShieldedFromOutside(other, state)) continue;
      const q = getCharge(other);
      if (q === 0) continue;
      const fp = getConductorFocusPoint(other);
      if (enclosingCage && dist(fp.x, fp.y, enclosingCage.x, enclosingCage.y) >= enclosingCage.innerRadius) {
        continue;
      }
      pot += q * 0.55 * inductionFactor(dist(px, py, fp.x, fp.y));
    }
    return pot;
  }

  function getWireCurve(p1, p2) {
    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    const sag = Math.min(72, Math.max(22, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.22));
    const cx = mx;
    const cy = my + sag;
    const midX = 0.25 * p1.x + 0.5 * cx + 0.25 * p2.x;
    const midY = 0.25 * p1.y + 0.5 * cy + 0.25 * p2.y;
    return { cx, cy, midX, midY };
  }

  function evalWireBezier(p1, p2, t) {
    const g = getWireCurve(p1, p2);
    const u = 1 - t;
    return {
      x: u * u * p1.x + 2 * u * t * g.cx + t * t * p2.x,
      y: u * u * p1.y + 2 * u * t * g.cy + t * t * p2.y
    };
  }

  function spawnFlowParticle(x, y, tx, ty, wireId, reverse) {
    ElectroLab.state.flowParticles.push({
      x: x,
      y: y,
      sx: x,
      sy: y,
      tx: tx,
      ty: ty,
      wireId: wireId || null,
      reverse: !!reverse,
      progress: 0,
      speed: 2.5
    });
  }

  function spawnSparks(x, y, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 35 + Math.random() * 65;
      ElectroLab.state.sparks.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        alpha: 1
      });
    }
  }

  function addElectronToEntity(c, entryX, entryY) {
    if (c.type === 'sphere') {
      const lx = clamp(entryX - c.x, -(c.radius - 12), c.radius - 12);
      const ly = clamp(entryY - c.y, -(c.radius - 12), c.radius - 12);
      c.electrons.push({ lx: lx, ly: ly, vx: 0, vy: 0 });
    } else if (c.type === 'cage') {
      const ang = Math.atan2(entryY - c.y, entryX - c.x);
      const r = c.radius - 9;
      c.electrons.push({ lx: Math.cos(ang) * r, ly: Math.sin(ang) * r, vx: 0, vy: 0 });
    } else if (c.type === 'rod') {
      const lx = clamp(entryX - c.x, -20, 76);
      const ly = clamp(entryY - c.y, -10, 10);
      c.electrons.push({ lx: lx, ly: ly, vx: 0, vy: 0, slotIdx: -1 });
      c.charge = c.protons.length - c.electrons.length;
    } else {
      c.electrons.push({
        u: 0.12,
        vu: 0,
        side: c.electrons.length % 2 === 0 ? -1 : 1
      });
    }
  }

  function removeElectronFromEntity(c, nearX, nearY) {
    if (c.electrons.length <= 0) return false;
    if (c.type !== 'rod' && c.electrons.length <= 2) return false;
    if (c.type === 'sphere' || c.type === 'cage' || c.type === 'rod') {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < c.electrons.length; i++) {
        const e = c.electrons[i];
        const d = dist(c.x + e.lx, c.y + e.ly, nearX, nearY);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      c.electrons.splice(bestIdx, 1);
      if (c.type === 'rod') c.charge = c.protons.length - c.electrons.length;
      return true;
    } else {
      let bestIdx = 0;
      let bestU = Infinity;
      for (let i = 0; i < c.electrons.length; i++) {
        if (c.electrons[i].u < bestU) {
          bestU = c.electrons[i].u;
          bestIdx = i;
        }
      }
      c.electrons.splice(bestIdx, 1);
      return true;
    }
  }

  /* ================= Friction Rubbing & Recharge Transition Animation ================= */

  function handleFrictionRub(dx, dy, rubbedRod) {
    const state = ElectroLab.state;
    const cloth = state.cloth;
    const rod = rubbedRod || getActiveRod();
    if (!cloth.active || !rod) return;

    const overlapX =
      cloth.x + cloth.width * 0.5 > rod.x - rod.width * 0.25 &&
      cloth.x - cloth.width * 0.5 < rod.x + rod.width * 0.5;
    const overlapY =
      cloth.y + cloth.height * 0.5 > rod.y - rod.height * 0.5 - 6 &&
      cloth.y - cloth.height * 0.5 < rod.y + rod.height * 0.5 + 6;

    if (!overlapX || !overlapY) return;

    cloth.rubAccum += Math.hypot(dx, dy);
    const threshold = 34;

    while (cloth.rubAccum >= threshold) {
      cloth.rubAccum -= threshold;
      const mx = (cloth.x + rod.x) * 0.5;
      const my = (cloth.y + rod.y) * 0.5;

      if (state.frictionPair === 'silk-glass') {
        if (rod.charge < 8 && rod.electrons.length > 4) {
          removeElectronFromEntity(rod, cloth.x, cloth.y);
          cloth.electrons += 1;
          cloth.charge = cloth.protons - cloth.electrons;
          spawnFlowParticle(mx, rod.y, cloth.x, cloth.y);
          spawnSparks(mx, my, 4);
        }
      } else {
        if (rod.charge > -8 && cloth.electrons > 4) {
          cloth.electrons -= 1;
          cloth.charge = cloth.protons - cloth.electrons;
          addElectronToEntity(rod, cloth.x, rod.y);
          spawnFlowParticle(cloth.x, cloth.y, mx, rod.y);
          spawnSparks(mx, my, 4);
        }
      }
    }
  }

  function updateRodRechargeAnimations(state, dt) {
    for (const rod of state.rods) {
      if (rod.rechargeFlash > 0) {
        rod.rechargeFlash = Math.max(0, rod.rechargeFlash - dt * 1.8);
      }
      const anim = rod.rubAnim;
      if (!anim) continue;

      anim.progress += dt / anim.duration;
      anim.stepTimer += dt;

      const clothX = rod.x + 28 + Math.sin(anim.progress * Math.PI * 5) * 34;
      const clothY = rod.y - 26;

      if (anim.stepTimer >= 0.09) {
        anim.stepTimer = 0;
        if (rod.charge < anim.targetCharge) {
          applyRodChargeDistribution(rod, rod.charge + 1);
          spawnFlowParticle(clothX, rod.y, clothX, clothY);
          spawnSparks(clothX, rod.y - 10, 3);
        } else if (rod.charge > anim.targetCharge) {
          applyRodChargeDistribution(rod, rod.charge - 1);
          spawnFlowParticle(clothX, clothY, clothX, rod.y);
          spawnSparks(clothX, rod.y - 10, 3);
        } else {
          spawnSparks(clothX, rod.y - 10, 2);
        }
      }

      if (anim.progress >= 1) {
        applyRodChargeDistribution(rod, anim.targetCharge);
        rod.rubAnim = null;
      }
    }
  }

  /* ================= Grounding: Conductors vs Insulator Rods ================= */

  function updateClusterGrounding(cluster, state, dt) {
    const clusterIds = new Set(cluster.map((c) => c.id));
    const groundWires = state.wires.filter(
      (w) =>
        (w.from.kind === 'conductor' && clusterIds.has(w.from.id) && w.to.kind === 'ground') ||
        (w.to.kind === 'conductor' && clusterIds.has(w.to.id) && w.from.kind === 'ground')
    );

    if (groundWires.length === 0) return;

    const excludeSet = clusterIds;
    let avgPot = 0;
    let totalQ = 0;
    let enclosedChargeCancel = 0;
    for (const c of cluster) {
      const fp = getConductorFocusPoint(c);
      avgPot += externalPotentialAt(fp.x, fp.y, state, excludeSet);
      totalQ += getCharge(c);
      // Gauss's law: grounding a Faraday cage neutralizes external field of any enclosed charge Q_in
      if (c.type === 'cage' && c.enclosedId) {
        const inner = state.conductors.find((item) => item.id === c.enclosedId);
        if (inner) enclosedChargeCancel -= getCharge(inner);
      }
    }
    avgPot /= cluster.length;

    const targetClusterQ = clamp(
      -Math.round(avgPot * cluster.length * 0.95) + enclosedChargeCancel,
      -10 * cluster.length,
      10 * cluster.length
    );
    const diff = targetClusterQ - totalQ;

    const gw = groundWires[0];
    const condEp = gw.from.kind === 'conductor' ? gw.from : gw.to;
    const gndEp = gw.from.kind === 'ground' ? gw.from : gw.to;
    const gNode = cluster.find((c) => c.id === condEp.id) || cluster[0];

    const pCond = getWireEndpointPos(condEp, state);
    const pGnd = getWireEndpointPos(gndEp, state);

    if (!pCond || !pGnd || diff === 0) {
      for (const w of groundWires) w.flowDir = 0;
      return;
    }

    const eIntoCond = diff < 0;
    gw.flowDir = (gw.from.kind === 'ground' ? 1 : -1) * (eIntoCond ? 1 : -1);

    gw.timer = (gw.timer || 0) + dt;
    if (gw.timer >= 0.1) {
      gw.timer = 0;
      if (gNode.type === 'rod' && gNode.isConductor) {
        state.guide.metalRodDischarge = true;
      }
      if (eIntoCond) {
        if (gNode.electrons.length < 24) {
          addElectronToEntity(gNode, pCond.x, pCond.y);
          spawnFlowParticle(pGnd.x, pGnd.y, pCond.x, pCond.y, gw.id, gw.from.kind !== 'ground');
        }
      } else {
        if (removeElectronFromEntity(gNode, pCond.x, pCond.y)) {
          spawnFlowParticle(pCond.x, pCond.y, pGnd.x, pGnd.y, gw.id, gw.from.kind === 'ground');
        }
      }
    }
  }

  /**
   * INSULATOR ROD GROUNDING:
   * Only neutralizes localized charges within ±22px of the exact wire contact point!
   */
  function updateInsulatorRodGrounding(state, dt) {
    const LOCAL_RADIUS = 22;

    for (const rod of state.rods) {
      if (rod.isConductor) continue;
      const gWires = getGroundWiresForEntity(rod.id, state.wires);

      for (const gw of gWires) {
        const rodEp = gw.from.kind === 'conductor' ? gw.from : gw.to;
        const gndEp = gw.from.kind === 'ground' ? gw.from : gw.to;
        const attachLx = rodEp.localX || 0;

        // Only consider charges in the local contact region!
        const localProtons = rod.protons.filter((p) => Math.abs(p.lx - attachLx) <= LOCAL_RADIUS);
        const localElectrons = rod.electrons.filter((e) => Math.abs(e.lx - attachLx) <= LOCAL_RADIUS);
        const localQ = localProtons.length - localElectrons.length;

        const pRod = getWireEndpointPos(rodEp, state);
        const pGnd = getWireEndpointPos(gndEp, state);

        if (!pRod || !pGnd || localQ === 0) {
          gw.flowDir = 0;
          continue;
        }

        const eIntoRod = localQ > 0;
        gw.flowDir = (gw.from.kind === 'ground' ? 1 : -1) * (eIntoRod ? 1 : -1);

        gw.timer = (gw.timer || 0) + dt;
        if (gw.timer >= 0.14) {
          gw.timer = 0;
          state.guide.insulatorLocalDischarge = true;
          if (eIntoRod) {
            // Find a bare local proton slot and add 1 localized electron there
            const targetP =
              localProtons.find(
                (p) => !localElectrons.some((e) => dist(e.lx, e.ly, p.lx, p.ly) < 5)
              ) || localProtons[0];
            if (targetP) {
              rod.electrons.push({ lx: targetP.lx, ly: targetP.ly, vx: 0, vy: 0, slotIdx: -1 });
              rod.charge = rod.protons.length - rod.electrons.length;
              spawnFlowParticle(pGnd.x, pGnd.y, pRod.x, pRod.y, gw.id, gw.from.kind !== 'ground');
            }
          } else {
            // Remove 1 excess local electron near contact point
            let bestIdx = -1;
            let bestD = Infinity;
            for (let i = 0; i < rod.electrons.length; i++) {
              const d = Math.abs(rod.electrons[i].lx - attachLx);
              if (d <= LOCAL_RADIUS && d < bestD) {
                bestD = d;
                bestIdx = i;
              }
            }
            if (bestIdx >= 0) {
              rod.electrons.splice(bestIdx, 1);
              rod.charge = rod.protons.length - rod.electrons.length;
              spawnFlowParticle(pRod.x, pRod.y, pGnd.x, pGnd.y, gw.id, gw.from.kind === 'ground');
            }
          }
        }
      }
    }
  }

  function updateClusterInternalTransfer(cluster, state, dt) {
    if (cluster.length < 2) return;
    const excludeSet = new Set(cluster.map((c) => c.id));

    for (let i = 0; i < cluster.length; i++) {
      for (let j = i + 1; j < cluster.length; j++) {
        const a = cluster[i];
        const b = cluster[j];
        const touching = areConductorsTouching(a, b);
        const wire = getConnectingWire(a.id, b.id, state.wires);
        if (!touching && !wire) continue;

        const fa = getConductorFocusPoint(a);
        const fb = getConductorFocusPoint(b);

        const vA = externalPotentialAt(fa.x, fa.y, state, excludeSet);
        const vB = externalPotentialAt(fb.x, fb.y, state, excludeSet);
        const qA = getCharge(a);
        const qB = getCharge(b);
        const totalPairQ = qA + qB;

        // Capacitance-weighted sharing: V = kQ/R -> Q_A / Q_B = R_A / R_B (smaller sphere has higher V!)
        const capA = a.type === 'sphere' ? a.radius : SPHERE_RADIUS;
        const capB = b.type === 'sphere' ? b.radius : SPHERE_RADIUS;
        const baseQA = totalPairQ * (capA / (capA + capB));
        const inducedShift = clamp(-(vA - vB) * 1.2, -5, 5);
        const targetQA = clamp(Math.round(baseQA + inducedShift), -12, 12);

        const pA = wire ? getWireEndpointPos(wire.from.id === a.id ? wire.from : wire.to, state) : fa;
        const pB = wire ? getWireEndpointPos(wire.from.id === b.id ? wire.from : wire.to, state) : fb;
        const midX = (pA.x + pB.x) * 0.5;
        const midY = (pA.y + pB.y) * 0.5;

        if (qA === targetQA) {
          if (wire) wire.flowDir = 0;
          continue;
        }

        const eFromBtoA = qA > targetQA;
        if (wire) {
          wire.flowDir = (wire.from.id === b.id ? 1 : -1) * (eFromBtoA ? 1 : -1);
        }

        a.contactTimer += dt;
        if (a.contactTimer >= 0.1) {
          a.contactTimer = 0;
          if (eFromBtoA) {
            if (removeElectronFromEntity(b, midX, midY)) {
              addElectronToEntity(a, midX, midY);
              if (touching && (a.type === 'rod' || b.type === 'rod')) {
                state.guide.hadContactTransfer = true;
              }
              if (wire) {
                spawnFlowParticle(pB.x, pB.y, pA.x, pA.y, wire.id, wire.from.id !== b.id);
              } else {
                spawnFlowParticle(pB.x, pB.y, pA.x, pA.y);
              }
              if (touching) {
                state.contactIndicators.push({ x1: pB.x, y1: pB.y, x2: pA.x, y2: pA.y, alpha: 1 });
              }
            }
          } else {
            if (removeElectronFromEntity(a, midX, midY)) {
              addElectronToEntity(b, midX, midY);
              if (touching && (a.type === 'rod' || b.type === 'rod')) {
                state.guide.hadContactTransfer = true;
              }
              if (wire) {
                spawnFlowParticle(pA.x, pA.y, pB.x, pB.y, wire.id, wire.from.id !== a.id);
              } else {
                spawnFlowParticle(pA.x, pA.y, pB.x, pB.y);
              }
              if (touching) {
                state.contactIndicators.push({ x1: pA.x, y1: pA.y, x2: pB.x, y2: pB.y, alpha: 1 });
              }
            }
          }
        }
      }
    }
  }

  function updateRodContact(state, dt) {
    if (!state.allowContact) return;

    for (const rod of state.rods) {
      if (rod.isConductor) continue;
      const tip = getRodTip(rod);

      for (const c of state.conductors) {
        if (c.type === 'pithball') continue;
        if (getCageEnclosing(c.id, state)) continue;
        if (!isRodTouchingConductor(rod, c)) continue;

        const fp = getConductorFocusPoint(c);
        const qC = getCharge(c);
        const totalQ = rod.charge + qC;
        const targetQC = Math.round(totalQ * 0.5);

        if (qC !== targetQC) {
          c.contactTimer += dt;
          if (c.contactTimer >= 0.11) {
            c.contactTimer = 0;
            if (qC < targetQC) {
              if (removeElectronFromEntity(c, tip.x, tip.y)) {
                addElectronToEntity(rod, tip.x, tip.y);
                spawnFlowParticle(fp.x, fp.y, tip.x, tip.y);
                state.contactIndicators.push({ x1: fp.x, y1: fp.y, x2: tip.x, y2: tip.y, alpha: 1 });
                state.guide.hadContactTransfer = true;
              }
            } else {
              if (removeElectronFromEntity(rod, tip.x, tip.y)) {
                addElectronToEntity(c, tip.x, tip.y);
                spawnFlowParticle(tip.x, tip.y, fp.x, fp.y);
                state.contactIndicators.push({ x1: tip.x, y1: tip.y, x2: fp.x, y2: fp.y, alpha: 1 });
                state.guide.hadContactTransfer = true;
              }
            }
          }
        }
      }
    }
  }

  /* ================= Electron Relaxation (Sphere, Metal Rod, Cage, Electroscope) ================= */

  function updateMetalRodElectrons(rod, state, dt) {
    if (!rod.isConductor) return;
    const electrons = rod.electrons;
    const protons = rod.protons;
    let sumLx = 0;
    let sumLy = 0;

    for (let i = 0; i < electrons.length; i++) {
      const e = electrons[i];
      let fx = 0;
      let fy = 0;
      const wx = rod.x + e.lx;
      const wy = rod.y + e.ly;

      // External forces from OTHER rods (distributed nodes)
      for (const otherRod of state.rods) {
        if (otherRod.id === rod.id) continue;
        const samples = getRodChargeSamples(otherRod);
        for (const s of samples) {
          const dx = s.x - wx;
          const dy = s.y - wy;
          const d2 = dx * dx + dy * dy + 2400;
          const d = Math.sqrt(d2);
          const fMag = (s.q * 1100000) / (d2 * d);
          fx += dx * fMag;
          fy += dy * fMag;
        }
      }

      // External forces from charged conductors (respecting grounded Faraday cages!)
      for (const other of state.conductors) {
        if (isSourceShieldedFromOutside(other, state)) continue;
        const q = getCharge(other);
        if (q === 0) continue;
        const fp = getConductorFocusPoint(other);
        const dx = fp.x - wx;
        const dy = fp.y - wy;
        const d2 = dx * dx + dy * dy + 2800;
        const d = Math.sqrt(d2);
        const fMag = (q * 720000) / (d2 * d);
        fx += dx * fMag;
        fy += dy * fMag;
      }

      // Electron-electron repulsion
      for (let j = 0; j < electrons.length; j++) {
        if (i === j) continue;
        const o = electrons[j];
        const dx = e.lx - o.lx;
        const dy = e.ly - o.ly;
        const d2 = dx * dx + dy * dy + 120;
        const d = Math.sqrt(d2);
        const rep = 38000 / (d2 * d);
        fx += dx * rep;
        fy += dy * rep;
      }

      // Proton lattice attraction
      for (let p = 0; p < protons.length; p++) {
        const pr = protons[p];
        const dx = pr.lx - e.lx;
        const dy = pr.ly - e.ly;
        const d2 = dx * dx + dy * dy + 190;
        const d = Math.sqrt(d2);
        const att = 26000 / (d2 * d);
        fx += dx * att;
        fy += dy * att;
      }

      e.vx = (e.vx + fx * dt) * 0.76;
      e.vy = (e.vy + fy * dt) * 0.76;
      e.lx = clamp(e.lx + e.vx * dt, -20, 76);
      e.ly = clamp(e.ly + e.vy * dt, -10.5, 10.5);
      sumLx += e.lx - 28;
      sumLy += e.ly;
    }

    rod.polarizationX = electrons.length > 0 ? sumLx / (electrons.length * 48) : 0;
    rod.polarizationY = electrons.length > 0 ? sumLy / (electrons.length * 10.5) : 0;
  }

  function updateSphereElectrons(sphere, state, dt) {
    const maxR = sphere.radius - 11;
    const electrons = sphere.electrons;
    const protons = sphere.protons;
    const enclosingCage = getEnclosingCage(sphere.x, sphere.y, state, sphere.id);

    let sumLx = 0;
    let sumLy = 0;

    for (let i = 0; i < electrons.length; i++) {
      const e = electrons[i];
      let fx = 0;
      let fy = 0;
      const wx = sphere.x + e.lx;
      const wy = sphere.y + e.ly;

      for (const rod of state.rods) {
        const samples = getRodChargeSamples(rod);
        for (const s of samples) {
          if (enclosingCage && dist(s.x, s.y, enclosingCage.x, enclosingCage.y) >= enclosingCage.innerRadius) {
            continue;
          }
          const dx = s.x - wx;
          const dy = s.y - wy;
          const d2 = dx * dx + dy * dy + 2400;
          const d = Math.sqrt(d2);
          const fMag = (s.q * 1150000) / (d2 * d);
          fx += dx * fMag;
          fy += dy * fMag;
        }
      }

      for (const other of state.conductors) {
        if (other.id === sphere.id) continue;
        if (enclosingCage && other.id === enclosingCage.id) continue;
        if (!enclosingCage && isSourceShieldedFromOutside(other, state)) continue;
        const qOther = getCharge(other);
        if (qOther === 0) continue;
        const fp = getConductorFocusPoint(other);
        if (enclosingCage && dist(fp.x, fp.y, enclosingCage.x, enclosingCage.y) >= enclosingCage.innerRadius) {
          continue;
        }
        const dx = fp.x - wx;
        const dy = fp.y - wy;
        const d2 = dx * dx + dy * dy + 3200;
        const d = Math.sqrt(d2);
        const fMag = (qOther * 750000) / (d2 * d);
        fx += dx * fMag;
        fy += dy * fMag;
      }

      for (let j = 0; j < electrons.length; j++) {
        if (i === j) continue;
        const o = electrons[j];
        const dx = e.lx - o.lx;
        const dy = e.ly - o.ly;
        const d2 = dx * dx + dy * dy + 140;
        const d = Math.sqrt(d2);
        const rep = 42000 / (d2 * d);
        fx += dx * rep;
        fy += dy * rep;
      }

      for (let p = 0; p < protons.length; p++) {
        const pr = protons[p];
        const dx = pr.lx - e.lx;
        const dy = pr.ly - e.ly;
        const d2 = dx * dx + dy * dy + 220;
        const d = Math.sqrt(d2);
        const att = 28000 / (d2 * d);
        fx += dx * att;
        fy += dy * att;
      }

      e.vx = (e.vx + fx * dt) * 0.78;
      e.vy = (e.vy + fy * dt) * 0.78;
      const speed = Math.hypot(e.vx, e.vy);
      if (speed > 260) {
        e.vx = (e.vx / speed) * 260;
        e.vy = (e.vy / speed) * 260;
      }
      e.lx += e.vx * dt;
      e.ly += e.vy * dt;

      const r = Math.hypot(e.lx, e.ly);
      if (r > maxR) {
        e.lx = (e.lx / r) * maxR;
        e.ly = (e.ly / r) * maxR;
        e.vx *= 0.25;
        e.vy *= 0.25;
      }
      sumLx += e.lx;
      sumLy += e.ly;
    }

    sphere.polarizationX = electrons.length > 0 ? sumLx / (electrons.length * maxR) : 0;
    sphere.polarizationY = electrons.length > 0 ? sumLy / (electrons.length * maxR) : 0;
  }

  function updateFaradayCage(cage, state, dt) {
    const rShell = cage.radius - 9;
    const electrons = cage.electrons;
    const protons = cage.protons;
    let sumLx = 0;
    let sumLy = 0;

    for (let i = 0; i < electrons.length; i++) {
      const e = electrons[i];
      let fx = 0;
      let fy = 0;
      const wx = cage.x + e.lx;
      const wy = cage.y + e.ly;

      for (const rod of state.rods) {
        const samples = getRodChargeSamples(rod);
        for (const s of samples) {
          const dx = s.x - wx;
          const dy = s.y - wy;
          const d2 = dx * dx + dy * dy + 2800;
          const d = Math.sqrt(d2);
          const fMag = (s.q * 1350000) / (d2 * d);
          fx += dx * fMag;
          fy += dy * fMag;
        }
      }

      for (const other of state.conductors) {
        if (other.id === cage.id) continue;
        if (isSourceShieldedFromOutside(other, state)) continue;
        const qOther = getCharge(other);
        if (qOther === 0) continue;
        const fp = getConductorFocusPoint(other);
        const dx = fp.x - wx;
        const dy = fp.y - wy;
        const d2 = dx * dx + dy * dy + 3200;
        const d = Math.sqrt(d2);
        const fMag = (qOther * 750000) / (d2 * d);
        fx += dx * fMag;
        fy += dy * fMag;
      }

      for (let j = 0; j < electrons.length; j++) {
        if (i === j) continue;
        const o = electrons[j];
        const dx = e.lx - o.lx;
        const dy = e.ly - o.ly;
        const d2 = dx * dx + dy * dy + 200;
        const d = Math.sqrt(d2);
        const rep = 56000 / (d2 * d);
        fx += dx * rep;
        fy += dy * rep;
      }

      for (let p = 0; p < protons.length; p++) {
        const pr = protons[p];
        const dx = pr.lx - e.lx;
        const dy = pr.ly - e.ly;
        const d2 = dx * dx + dy * dy + 260;
        const d = Math.sqrt(d2);
        const att = 24000 / (d2 * d);
        fx += dx * att;
        fy += dy * att;
      }

      e.vx = (e.vx + fx * dt) * 0.78;
      e.vy = (e.vy + fy * dt) * 0.78;
      e.lx += e.vx * dt;
      e.ly += e.vy * dt;

      const r = Math.hypot(e.lx, e.ly) || 1;
      e.lx = (e.lx / r) * rShell;
      e.ly = (e.ly / r) * rShell;
      sumLx += e.lx;
      sumLy += e.ly;
    }

    cage.polarizationX = electrons.length > 0 ? sumLx / (electrons.length * rShell) : 0;
    cage.polarizationY = electrons.length > 0 ? sumLy / (electrons.length * rShell) : 0;
    cage.isShielding = true;
  }

  function updateElectroscope(scope, state, dt) {
    const knobX = scope.x;
    const knobY = scope.y + scope.knobOffsetY;
    const leafY = scope.y + scope.hingeOffsetY + scope.leafLength * 0.65;
    const enclosingCage = getEnclosingCage(scope.x, scope.y, state, scope.id);

    let upPull = 0;
    for (const rod of state.rods) {
      const samples = getRodChargeSamples(rod);
      for (const s of samples) {
        if (enclosingCage && dist(s.x, s.y, enclosingCage.x, enclosingCage.y) >= enclosingCage.innerRadius) {
          continue;
        }
        const dKnob = dist(s.x, s.y, knobX, knobY);
        const dLeaf = dist(s.x, s.y, knobX, leafY);
        upPull += s.q * (inductionFactor(dKnob) * 1.15 - inductionFactor(dLeaf) * 0.45);
      }
    }

    if (state.cloth.active && state.cloth.charge !== 0) {
      const dKnob = dist(state.cloth.x, state.cloth.y, knobX, knobY);
      const dLeaf = dist(state.cloth.x, state.cloth.y, knobX, leafY);
      upPull += state.cloth.charge * 0.7 * (inductionFactor(dKnob) - inductionFactor(dLeaf) * 0.4);
    }

    for (const other of state.conductors) {
      if (other.id === scope.id) continue;
      if (enclosingCage && other.id === enclosingCage.id) continue;
      if (!enclosingCage && isSourceShieldedFromOutside(other, state)) continue;
      const qOther = getCharge(other);
      if (qOther === 0) continue;
      const fp = getConductorFocusPoint(other);
      if (enclosingCage && dist(fp.x, fp.y, enclosingCage.x, enclosingCage.y) >= enclosingCage.innerRadius) {
        continue;
      }
      const dKnob = dist(fp.x, fp.y, knobX, knobY);
      const dLeaf = dist(fp.x, fp.y, knobX, leafY);
      upPull += qOther * 0.7 * (inductionFactor(dKnob) - inductionFactor(dLeaf) * 0.4);
    }

    const electrons = scope.electrons;
    let leafElectronCount = 0;

    for (let i = 0; i < electrons.length; i++) {
      const e = electrons[i];
      let fu = -upPull * 0.52;

      for (let j = 0; j < electrons.length; j++) {
        if (i === j) continue;
        const du = e.u - electrons[j].u;
        const absDu = Math.abs(du) + 0.06;
        fu += (Math.sign(du || (i - j)) * 0.055) / (absDu * absDu);
      }

      for (let p = 0; p < scope.protons.length; p++) {
        const du = scope.protons[p].u - e.u;
        const absDu = Math.abs(du) + 0.1;
        fu += (du * 0.032) / (absDu * absDu);
      }

      e.vu = (e.vu + fu * dt) * 0.76;
      e.u = clamp(e.u + e.vu * dt, 0.04, 0.96);
      if (e.u > 0.5) leafElectronCount++;
    }

    scope.leafNetCharge = 6 - leafElectronCount;
    const targetDeg = clamp(Math.abs(scope.leafNetCharge) * 9.8, 0, 56);
    const targetRad = (targetDeg * Math.PI) / 180;

    const acc = 42 * (targetRad - scope.leafAngle) - 7.5 * scope.leafAngularVel;
    scope.leafAngularVel += acc * dt;
    scope.leafAngle = clamp(scope.leafAngle + scope.leafAngularVel * dt, 0, (60 * Math.PI) / 180);
  }

  /**
   * Solid external hardware collision for Faraday Cages (NEVER allow rods to penetrate inside the mesh wall!)
   * AND non-contact barrier for other conductors when allowContact is false.
   */
  function pushRodOutsideCircle(rod, cx, cy, minGap, state) {
    const hw = rod.width * 0.5;
    const hh = rod.height * 0.5;
    const minX = hw + 6;
    const maxX = state.width - hw - 6;
    const minY = 60;
    const maxY = state.benchY - 34;

    const closestX = clamp(cx, rod.x - hw, rod.x + hw);
    const closestY = clamp(cy, rod.y - hh, rod.y + hh);
    const d = Math.hypot(closestX - cx, closestY - cy);
    if (d >= minGap) return;

    // Generate guaranteed non-overlapping candidate positions outside the circle
    const candidates = [];

    // 1. Radial push from circle center -> rod center (skipping downward push if it hits bench)
    const rdx = rod.x - cx;
    const rdy = rod.y - cy;
    const rd = Math.hypot(rdx, rdy);
    if (rd > 1) {
      const ux = rdx / rd;
      const uy = rdy / rd;
      // Approximate required center distance along (ux, uy) for rectangle vs circle
      const projHalf = Math.abs(ux) * hw + Math.abs(uy) * hh;
      const reqDist = minGap + projHalf + 1;
      candidates.push({ x: cx + ux * reqDist, y: cy + uy * reqDist });
    }

    // 2. Axis-aligned escapes: directly LEFT, RIGHT, or ABOVE the circle
    candidates.push({ x: cx - minGap - hw - 1, y: rod.y });
    candidates.push({ x: cx + minGap + hw + 1, y: rod.y });
    candidates.push({ x: rod.x, y: cy - minGap - hh - 1 });
    candidates.push({ x: cx - minGap - hw - 1, y: cy - minGap * 0.5 });
    candidates.push({ x: cx + minGap + hw + 1, y: cy - minGap * 0.5 });

    // Pick the closest candidate that lies cleanly within canvas bounds AND does NOT intersect the circle
    let best = null;
    let bestCost = Infinity;
    for (const cand of candidates) {
      const tx = clamp(cand.x, minX, maxX);
      const ty = clamp(cand.y, minY, maxY);
      const cX = clamp(cx, tx - hw, tx + hw);
      const cY = clamp(cy, ty - hh, ty + hh);
      const cd = Math.hypot(cX - cx, cY - cy);
      if (cd >= minGap - 0.5) {
        const cost = Math.hypot(tx - rod.x, ty - rod.y);
        if (cost < bestCost) {
          bestCost = cost;
          best = { x: tx, y: ty };
        }
      }
    }

    if (best) {
      rod.x = best.x;
      rod.y = best.y;
    } else {
      // Fallback: park cleanly above-left
      rod.x = minX;
      rod.y = minY;
    }
  }

  function enforceNonContactBarrier(state) {
    for (const rod of state.rods) {
      for (const c of state.conductors) {
        if (c.type === 'pithball') continue;
        const isCage = c.type === 'cage';
        if (!isCage && state.allowContact) continue;

        const fp = getConductorFocusPoint(c);
        // Cage with allowContact ON stops right at outer mesh surface (allowing outer contact conduction without entering!)
        const minGap = isCage && state.allowContact ? fp.radius + 1 : fp.radius + 14;
        pushRodOutsideCircle(rod, fp.x, fp.y, minGap, state);
      }
    }
  }

  function computeExternalFieldAt(px, py, state, excludeId) {
    let ex = 0;
    let ey = 0;
    for (const rod of state.rods) {
      if (rod.id === excludeId) continue;
      const samples = getRodChargeSamples(rod);
      for (const s of samples) {
        const dx = px - s.x;
        const dy = py - s.y;
        const d2 = dx * dx + dy * dy + 2600;
        const d = Math.sqrt(d2);
        const mag = (s.q * 1800) / (d2 * d);
        ex += dx * mag;
        ey += dy * mag;
      }
    }
    for (const c of state.conductors) {
      if (c.id === excludeId || c.type === 'cage') continue;
      if (isSourceShieldedFromOutside(c, state)) continue;
      const q = getCharge(c);
      if (q === 0) continue;
      const fp = getConductorFocusPoint(c);
      const dx = px - fp.x;
      const dy = py - fp.y;
      const d2 = dx * dx + dy * dy + 2800;
      const d = Math.sqrt(d2);
      const mag = (q * 1500) / (d2 * d);
      ex += dx * mag;
      ey += dy * mag;
    }
    return { ex, ey };
  }

  function setPithBallCharge(pb, newQ) {
    const q = clamp(Math.round(newQ), -6, 6);
    const targetE = clamp(pb.protons.length - q, 0, 14);
    pb.electrons = [];
    for (let i = 0; i < targetE; i++) pb.electrons.push({ lx: 0, ly: 0 });
  }

  function updatePithBall(pb, state, dt) {
    const qPb = getCharge(pb);
    const bx = pb.x + Math.sin(pb.angle) * pb.stringLen;
    const by = pb.pivotY + Math.cos(pb.angle) * pb.stringLen;
    let fx = 0;
    let fy = 0;

    if (pb.contactCooldown > 0) pb.contactCooldown = Math.max(0, pb.contactCooldown - dt);

    // Local dielectric dipole offset for visual polarization inside the pith ball
    const field = computeExternalFieldAt(bx, by, state, pb.id);
    pb.dipoleX = clamp(-field.ex * 38, -5.5, 5.5);
    pb.dipoleY = clamp(-field.ey * 38, -5.5, 5.5);

    // 1. 2D Electrostatic Force (Fx, Fy) from all rods using DISTRIBUTED body charge nodes!
    for (const rod of state.rods) {
      const qRodTotal = getCharge(rod);
      if (qRodTotal === 0) continue;
      const samples = getRodChargeSamples(rod);
      for (const s of samples) {
        const dx = bx - s.x;
        const dy = by - s.y;
        const d2 = dx * dx + dy * dy + 2000;
        const d = Math.sqrt(d2);
        if (d > 340) continue;

        if (qPb !== 0) {
          const fMag = ((s.q * qPb) * 52000) / (d2 * d);
          fx += dx * fMag;
          fy += dy * fMag;
        } else {
          // Neutral pith ball attracted toward charged rod node (preserves Q^2 scaling across 3 nodes!)
          const fMag = -((s.q * qRodTotal) * 34000) / (d2 * d * (d / 95));
          fx += dx * fMag;
          fy += dy * fMag;
        }
      }
    }

    // 2. 2D Electrostatic Force (Fx, Fy) from other conductors & pith balls (Newton's 3rd Law symmetric!)
    for (const other of state.conductors) {
      if (other.id === pb.id || other.type === 'cage') continue;
      if (isSourceShieldedFromOutside(other, state)) continue;
      const qSrc = getCharge(other);
      const fp = getConductorFocusPoint(other);
      const dx = bx - fp.x;
      const dy = by - fp.y;
      const d2 = dx * dx + dy * dy + 2200;
      const d = Math.sqrt(d2);
      if (d > 310) continue;

      if (qPb !== 0 && qSrc !== 0) {
        const fMag = ((qSrc * qPb) * 34000) / (d2 * d);
        fx += dx * fMag;
        fy += dy * fMag;
      } else if (qPb === 0 && qSrc !== 0) {
        const fMag = -((qSrc * qSrc) * 24000) / (d2 * d * (d / 95));
        fx += dx * fMag;
        fy += dy * fMag;
      } else if (qPb !== 0 && qSrc === 0 && other.type === 'pithball') {
        const fMag = -((qPb * qPb) * 24000) / (d2 * d * (d / 95));
        fx += dx * fMag;
        fy += dy * fMag;
      }
    }

    // Exact 2D Lagrangian pendulum torque: tau = (Fx cosθ - Fy sinθ) - mg sinθ - damping
    // (+y is downward; +θ swings ball RIGHT -> upward attraction Fy < 0 lifts ball; downward repulsion Fy > 0 pushes down!)
    const torque =
      (fx * Math.cos(pb.angle) - fy * Math.sin(pb.angle)) * 0.22 -
      18 * Math.sin(pb.angle) -
      6.5 * pb.angularVel;
    pb.angularVel += torque * dt;
    pb.angle = clamp(pb.angle + pb.angularVel * dt, -1.05, 1.05);
    pb.ballX = pb.x + Math.sin(pb.angle) * pb.stringLen;
    pb.ballY = pb.pivotY + Math.cos(pb.angle) * pb.stringLen;
    pb.y = pb.ballY;
  }

  /**
   * Solid collision prevention & contact charge neutralization/sharing between colliding pith balls
   * (and between a touching charged rod and a pith ball when allowContact is ON!)
   */
  function resolvePithBallCollisions(state) {
    const piths = state.conductors.filter((c) => c.type === 'pithball');

    // 1. Pith-ball vs Pith-ball collision & contact charge sharing
    for (let i = 0; i < piths.length; i++) {
      for (let j = i + 1; j < piths.length; j++) {
        const a = piths[i];
        const b = piths[j];
        const dx = b.ballX - a.ballX;
        const dy = b.ballY - a.ballY;
        const d = Math.hypot(dx, dy);
        const minDist = a.radius + b.radius + 1;

        if (d < minDist) {
          // Push both pendulums apart cleanly so solid balls NEVER overlap
          const overlap = minDist - d;
          const dir = dx >= 0 ? 1 : -1;
          const dAng = (overlap * 0.55) / a.stringLen;
          a.angle = clamp(a.angle - dir * dAng, -1.05, 1.05);
          b.angle = clamp(b.angle + dir * dAng, -1.05, 1.05);
          a.angularVel *= -0.25;
          b.angularVel *= -0.25;
          a.ballX = a.x + Math.sin(a.angle) * a.stringLen;
          a.ballY = a.pivotY + Math.cos(a.angle) * a.stringLen;
          b.ballX = b.x + Math.sin(b.angle) * b.stringLen;
          b.ballY = b.pivotY + Math.cos(b.angle) * b.stringLen;

          // Contact charge neutralization / sharing when allowContact is enabled
          if (state.allowContact && !a.contactCooldown && !b.contactCooldown) {
            const qA = getCharge(a);
            const qB = getCharge(b);
            if (qA !== qB) {
              const total = qA + qB;
              const newA = Math.trunc(total / 2);
              const newB = total - newA;
              setPithBallCharge(a, newA);
              setPithBallCharge(b, newB);
              a.contactCooldown = 0.55;
              b.contactCooldown = 0.55;
              spawnSparks((a.ballX + b.ballX) * 0.5, (a.ballY + b.ballY) * 0.5, 5);
              if (qA > newA) {
                spawnFlowParticle(b.ballX, b.ballY, a.ballX, a.ballY);
              } else {
                spawnFlowParticle(a.ballX, a.ballY, b.ballX, b.ballY);
              }
            }
          }
        }
      }
    }

    // 2. Rod vs Pith-ball contact charging (classic "先吸後斥"!) when allowContact is enabled
    if (state.allowContact) {
      for (const pb of piths) {
        if (pb.contactCooldown > 0) continue;
        for (const rod of state.rods) {
          if (!isRodTouchingConductor(rod, pb)) continue;
          const qPb = getCharge(pb);
          const qRod = getCharge(rod);
          if (qRod === 0 && qPb === 0) continue;
          const targetPb = clamp(Math.round((qRod + qPb) * 0.35), -4, 4);
          if (targetPb !== qPb) {
            const delta = targetPb - qPb; // >0: electrons move pb -> rod
            setPithBallCharge(pb, targetPb);
            applyRodChargeDistribution(rod, qRod - delta);
            pb.contactCooldown = 0.65;
            spawnSparks(pb.ballX, pb.ballY, 4);
            if (delta > 0) spawnFlowParticle(pb.ballX, pb.ballY, rod.x + 27, rod.y);
            else spawnFlowParticle(rod.x + 27, rod.y, pb.ballX, pb.ballY);
          }
        }
      }
    }

    // 3. Pith-ball vs Faraday Cage outer wall hard collision (cannot swing inside the cage!)
    const cages = state.conductors.filter((c) => c.type === 'cage');
    for (const pb of piths) {
      for (const cage of cages) {
        if (cage.enclosedId === pb.id) continue;
        const dx = pb.ballX - cage.x;
        const dy = pb.ballY - cage.y;
        const d = Math.hypot(dx, dy);
        const minDist = cage.radius + pb.radius + 2;
        if (d < minDist) {
          const dir = dx >= 0 ? 1 : -1;
          const dAng = ((minDist - d) * 1.05) / pb.stringLen;
          pb.angle = clamp(pb.angle + dir * dAng, -1.05, 1.05);
          pb.angularVel *= -0.2;
          pb.ballX = pb.x + Math.sin(pb.angle) * pb.stringLen;
          pb.ballY = pb.pivotY + Math.cos(pb.angle) * pb.stringLen;
          pb.y = pb.ballY;
        }
      }
    }
  }

  function stepPhysics(dt) {
    const state = ElectroLab.state;
    const safeDt = Math.min(dt, 0.04);

    syncCageGeometry(state);
    updateRodRechargeAnimations(state, safeDt);
    enforceNonContactBarrier(state);

    const clusters = getConnectedClusters(state);
    for (const cluster of clusters) {
      updateClusterGrounding(cluster, state, safeDt);
      updateClusterInternalTransfer(cluster, state, safeDt);
    }

    updateInsulatorRodGrounding(state, safeDt);
    updateRodContact(state, safeDt);

    for (const rod of state.rods) {
      if (rod.isConductor) {
        updateMetalRodElectrons(rod, state, safeDt);
      } else {
        // Insulator Rod dielectric polarization (subtle local shift of bound electrons!)
        const f = computeExternalFieldAt(rod.x + 26, rod.y, state, rod.id);
        rod.dipoleX = clamp(-f.ex * 36, -5.2, 5.2);
        rod.dipoleY = clamp(-f.ey * 36, -4.2, 4.2);
      }
    }

    for (const c of state.conductors) {
      if (c.type === 'sphere') {
        updateSphereElectrons(c, state, safeDt);
      } else if (c.type === 'electroscope') {
        updateElectroscope(c, state, safeDt);
      } else if (c.type === 'cage') {
        updateFaradayCage(c, state, safeDt);
      } else if (c.type === 'pithball') {
        updatePithBall(c, state, safeDt);
      }
    }

    resolvePithBallCollisions(state);

    for (let i = state.flowParticles.length - 1; i >= 0; i--) {
      const p = state.flowParticles[i];
      p.progress += p.speed * safeDt;
      if (p.progress >= 1) {
        state.flowParticles.splice(i, 1);
      } else if (p.wireId) {
        const w = state.wires.find((item) => item.id === p.wireId);
        if (!w) {
          state.flowParticles.splice(i, 1);
          continue;
        }
        const p1 = getWireEndpointPos(w.from, state);
        const p2 = getWireEndpointPos(w.to, state);
        if (!p1 || !p2) {
          state.flowParticles.splice(i, 1);
          continue;
        }
        const t = p.reverse ? 1 - p.progress : p.progress;
        const pos = evalWireBezier(p1, p2, t);
        p.x = pos.x;
        p.y = pos.y;
      } else {
        p.x = p.sx + (p.tx - p.sx) * p.progress;
        p.y = p.sy + (p.ty - p.sy) * p.progress;
      }
    }

    for (let i = state.sparks.length - 1; i >= 0; i--) {
      const sp = state.sparks[i];
      sp.x += sp.vx * safeDt;
      sp.y += sp.vy * safeDt;
      sp.alpha -= safeDt * 3.0;
      if (sp.alpha <= 0) state.sparks.splice(i, 1);
    }

    for (let i = state.contactIndicators.length - 1; i >= 0; i--) {
      state.contactIndicators[i].alpha -= safeDt * 1.8;
      if (state.contactIndicators[i].alpha <= 0) state.contactIndicators.splice(i, 1);
    }
  }

  function setFrictionPair(pair) {
    const state = ElectroLab.state;
    state.frictionPair = pair;
    const isSilk = pair === 'silk-glass';

    const rod = getActiveRod();
    if (rod) {
      rod.material = isSilk ? 'glass' : 'plastic';
      rod.isConductor = false;
      rod.polarity = isSilk ? 1 : -1;
      applyRodChargeDistribution(rod, 0);
      updateRodDisplayName(rod);
    }

    state.cloth.material = isSilk ? 'silk' : 'fur';
    state.cloth.name = isSilk ? '絲絹' : '毛皮';
    state.cloth.protons = BASE_PROTONS;
    state.cloth.electrons = BASE_PROTONS;
    state.cloth.charge = 0;
    state.cloth.rubAccum = 0;
    state.guide.done = {};
  }

  function neutralizeEntity(entity) {
    if (!entity) return;
    if (entity.type === 'rod') {
      entity.rubAnim = null;
      applyRodChargeDistribution(entity, 0);
    } else if (entity.type === 'sphere') {
      entity.electrons = createSphereElectrons(entity.protons);
    } else if (entity.type === 'cage') {
      entity.electrons = createCageElectrons(entity.protons);
    } else if (entity.type === 'pithball') {
      entity.electrons = entity.protons.map(() => ({ lx: 0, ly: 0 }));
    } else {
      entity.electrons = createElectroscopeElectrons(entity.protons);
    }
  }

  function removeWiresForEntity(entityId) {
    const state = ElectroLab.state;
    state.wires = state.wires.filter(
      (w) =>
        !(w.from.kind === 'conductor' && w.from.id === entityId) &&
        !(w.to.kind === 'conductor' && w.to.id === entityId)
    );
  }

  function loadScenario(scenarioKey) {
    const state = ElectroLab.state;
    const cfg = ElectroLab.SCENARIOS[scenarioKey] || ElectroLab.SCENARIOS.friction;

    state.scenario = scenarioKey;
    state.allowContact = cfg.allowContact;
    state.wireToolActive = false;
    state.cagePlaceMode = false;
    state.draftWire = null;
    state.rods = [];
    state.conductors = [];
    state.wires = [];
    state.selectedWireId = null;
    state.flowParticles = [];
    state.sparks = [];
    state.contactIndicators = [];
    state.rodLabelIndex = 0;
    state.sphereLabelIndex = 0;
    state.scopeLabelIndex = 0;
    state.cageLabelIndex = 0;
    state.pithLabelIndex = 0;
    state.guide = {
      done: {},
      mistakeMsg: '',
      hadGroundedCharge: false,
      hadInducedNear: false,
      hadContactTransfer: false,
      hadSeparatedWhileNear: false,
      groundedNearSide: false,
      insulatorLocalDischarge: false,
      metalRodDischarge: false,
      metalRodRecharged: false
    };

    const w = state.width || 900;
    const benchY = state.benchY || 460;
    const sphereY = benchY - 148;

    state.cloth.active = scenarioKey === 'friction';

    if (scenarioKey === 'friction') {
      const rx = clamp(w * 0.28, 130, 260);
      const ry = sphereY + 24;
      const rod = createRod(rx, ry, {
        material: state.frictionPair === 'fur-plastic' ? 'plastic' : 'glass',
        charge: 0,
        strength: 8
      });
      state.rods.push(rod);
      state.activeRodId = rod.id;

      state.cloth.x = rx + 12;
      state.cloth.y = sphereY - 94;
      setFrictionPair(state.frictionPair || 'silk-glass');

      const scope = createElectroscope(clamp(w * 0.72, 420, w - 120), benchY);
      state.conductors.push(scope);
      state.selectedId = scope.id;
    } else {
      const rod = createRod(clamp(w * 0.2, 115, 220), sphereY, {
        material: 'glass',
        polarity: 1,
        strength: 8,
        charge: 8
      });
      state.rods.push(rod);
      state.activeRodId = rod.id;

      if (scenarioKey === 'induction') {
        const sA = createSphere(w * 0.56, sphereY);
        state.conductors.push(sA);
        state.selectedId = sA.id;
      } else if (scenarioKey === 'grounding') {
        const sA = createSphere(w * 0.52, sphereY);
        state.conductors.push(sA);
        state.selectedId = sA.id;
      } else if (scenarioKey === 'two-spheres') {
        const cx = w * 0.56;
        const sA = createSphere(cx - SPHERE_RADIUS - 1, sphereY);
        const sB = createSphere(cx + SPHERE_RADIUS + 1, sphereY);
        state.conductors.push(sA, sB);
        state.selectedId = sA.id;
      } else if (scenarioKey === 'contact') {
        const sA = createSphere(w * 0.56, sphereY);
        state.conductors.push(sA);
        state.selectedId = sA.id;
      } else {
        // Sandbox: Rod parked safely above left; 2 Metal Spheres + Electroscope well-spaced
        rod.x = clamp(w * 0.18, 105, 190);
        rod.y = Math.max(82, benchY - 295);
        const sA = createSphere(clamp(w * 0.22, 110, w - 420), sphereY);
        const sB = createSphere(clamp(w * 0.48, 280, w - 260), sphereY);
        const scope = createElectroscope(clamp(w * 0.78, 490, w - 135), benchY);
        state.conductors.push(sA, sB, scope);
        state.selectedId = sA.id;
      }
    }
    refreshAllRodNames();
  }

  ElectroLab.physics = {
    SPHERE_RADIUS: SPHERE_RADIUS,
    CAGE_RADIUS: CAGE_RADIUS,
    getGroundTerminalPos: getGroundTerminalPos,
    getActiveRod: getActiveRod,
    findEntityById: findEntityById,
    createRod: createRod,
    refreshAllRodNames: refreshAllRodNames,
    setRodPolarity: setRodPolarity,
    setRodMaterialMode: setRodMaterialMode,
    setRodStrength: setRodStrength,
    startRodRecharge: startRodRecharge,
    createSphere: createSphere,
    createElectroscope: createElectroscope,
    createFaradayCageForTarget: createFaradayCageForTarget,
    createPithBall: createPithBall,
    getCageEnclosing: getCageEnclosing,
    setSphereRadius: setSphereRadius,
    getSpherePotential: getSpherePotential,
    setConductorCharge: setConductorCharge,
    computeExternalFieldAt: computeExternalFieldAt,
    enforceNonContactBarrier: enforceNonContactBarrier,
    getCharge: getCharge,
    getRodTip: getRodTip,
    getConductorFocusPoint: getConductorFocusPoint,
    getWireEndpointPos: getWireEndpointPos,
    getWireCurve: getWireCurve,
    evalWireBezier: evalWireBezier,
    getGroundWiresForEntity: getGroundWiresForEntity,
    isConductorGrounded: isConductorGrounded,
    getConnectingWire: getConnectingWire,
    areConductorsTouching: areConductorsTouching,
    areConductorsConnected: areConductorsConnected,
    isRodTouchingConductor: isRodTouchingConductor,
    handleFrictionRub: handleFrictionRub,
    setFrictionPair: setFrictionPair,
    neutralizeEntity: neutralizeEntity,
    removeWiresForEntity: removeWiresForEntity,
    loadScenario: loadScenario,
    stepPhysics: stepPhysics
  };
})(window);
