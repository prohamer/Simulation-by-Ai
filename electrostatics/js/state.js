(function (global) {
  'use strict';

  const ElectroLab = (global.ElectroLab = global.ElectroLab || {});

  ElectroLab.THEMES = {
    light: {
      canvasBg: '#f8fafc',
      gridDot: 'rgba(148, 163, 184, 0.35)',
      benchTop: '#e2e8f0',
      benchEdge: '#cbd5e1',
      benchShadow: 'rgba(15, 23, 42, 0.07)',
      standBase: '#94a3b8',
      standRod: '#cbd5e1',
      standHighlight: 'rgba(255, 255, 255, 0.75)',
      sphereGradInner: '#ffffff',
      sphereGradMid: '#dbe4ef',
      sphereGradOuter: '#94a3b8',
      sphereStroke: '#64748b',
      sphereSelected: '#2563eb',
      glassFill: 'rgba(224, 242, 254, 0.34)',
      glassStroke: 'rgba(100, 116, 139, 0.55)',
      stopperFill: '#475569',
      goldLeaf: '#eab308',
      goldLeafStroke: '#a16207',
      cageFill: 'rgba(241, 245, 249, 0.52)',
      cageMesh: 'rgba(71, 85, 105, 0.38)',
      cageShell: '#64748b',
      cageShieldBg: 'rgba(16, 185, 129, 0.14)',
      cageShieldText: '#047857',
      rodHandle: '#334155',
      rodHandleAccent: '#475569',
      // Distinct Rod Materials
      glassRodBody: 'rgba(224, 242, 254, 0.78)',
      glassRodStroke: '#0284c7',
      glassRodShine: 'rgba(255, 255, 255, 0.85)',
      plasticRodBody: '#334155',
      plasticRodStroke: '#1e293b',
      plasticRodShine: 'rgba(148, 163, 184, 0.28)',
      metalRodTop: '#f1f5f9',
      metalRodMid: '#cbd5e1',
      metalRodBot: '#94a3b8',
      metalRodStroke: '#475569',
      silkFill: '#f3e8ff',
      silkStroke: '#9333ea',
      silkWeave: 'rgba(147, 51, 234, 0.14)',
      furFill: '#fef3c7',
      furStroke: '#b45309',
      furWeave: 'rgba(180, 83, 9, 0.18)',
      protonFill: '#ef4444',
      protonText: '#ffffff',
      electronFill: '#2563eb',
      electronText: '#ffffff',
      electronGlow: 'rgba(37, 99, 235, 0.35)',
      groundWire: '#059669',
      connectWire: '#d97706',
      wireDraft: '#2563eb',
      groundFlow: '#0284c7',
      groundTermBg: '#ecfdf5',
      groundTermStroke: '#059669',
      labelBg: 'rgba(255, 255, 255, 0.92)',
      labelBorder: '#cbd5e1',
      labelText: '#0f172a',
      hintPos: 'rgba(239, 68, 68, 0.14)',
      hintNeg: 'rgba(37, 99, 235, 0.14)',
      bridgeGlow: 'rgba(16, 185, 129, 0.45)',
      sparkColor: '#f59e0b'
    },
    dark: {
      canvasBg: '#0f172a',
      gridDot: 'rgba(71, 85, 105, 0.45)',
      benchTop: '#1e293b',
      benchEdge: '#334155',
      benchShadow: 'rgba(0, 0, 0, 0.45)',
      standBase: '#475569',
      standRod: '#64748b',
      standHighlight: 'rgba(255, 255, 255, 0.22)',
      sphereGradInner: '#64748b',
      sphereGradMid: '#334155',
      sphereGradOuter: '#1e293b',
      sphereStroke: '#94a3b8',
      sphereSelected: '#60a5fa',
      glassFill: 'rgba(148, 163, 184, 0.12)',
      glassStroke: 'rgba(148, 163, 184, 0.5)',
      stopperFill: '#334155',
      goldLeaf: '#facc15',
      goldLeafStroke: '#ca8a04',
      cageFill: 'rgba(30, 41, 59, 0.5)',
      cageMesh: 'rgba(148, 163, 184, 0.32)',
      cageShell: '#94a3b8',
      cageShieldBg: 'rgba(52, 211, 153, 0.16)',
      cageShieldText: '#34d399',
      rodHandle: '#1e293b',
      rodHandleAccent: '#334155',
      glassRodBody: 'rgba(56, 189, 248, 0.22)',
      glassRodStroke: '#38bdf8',
      glassRodShine: 'rgba(255, 255, 255, 0.3)',
      plasticRodBody: '#1e293b',
      plasticRodStroke: '#64748b',
      plasticRodShine: 'rgba(148, 163, 184, 0.22)',
      metalRodTop: '#94a3b8',
      metalRodMid: '#64748b',
      metalRodBot: '#334155',
      metalRodStroke: '#cbd5e1',
      silkFill: 'rgba(168, 85, 247, 0.22)',
      silkStroke: '#c084fc',
      silkWeave: 'rgba(192, 132, 252, 0.22)',
      furFill: 'rgba(217, 119, 6, 0.22)',
      furStroke: '#fbbf24',
      furWeave: 'rgba(251, 191, 36, 0.22)',
      protonFill: '#f87171',
      protonText: '#0f172a',
      electronFill: '#38bdf8',
      electronText: '#0f172a',
      electronGlow: 'rgba(56, 189, 248, 0.45)',
      groundWire: '#34d399',
      connectWire: '#fbbf24',
      wireDraft: '#60a5fa',
      groundFlow: '#38bdf8',
      groundTermBg: 'rgba(16, 185, 129, 0.16)',
      groundTermStroke: '#34d399',
      labelBg: 'rgba(15, 23, 42, 0.9)',
      labelBorder: '#334155',
      labelText: '#f1f5f9',
      hintPos: 'rgba(248, 113, 113, 0.16)',
      hintNeg: 'rgba(56, 189, 248, 0.16)',
      bridgeGlow: 'rgba(52, 211, 153, 0.45)',
      sparkColor: '#fbbf24'
    }
  };

  ElectroLab.SCENARIOS = {
    friction: {
      title: '摩擦起電步驟',
      allowContact: false,
      steps: [
        { id: 'rub', text: '拖曳絲絹（或毛皮）在棒子上來回摩擦，觀察自由電子轉移' },
        { id: 'conserve', text: '確認兩物體帶上等量異性電，且系統總電荷維持為 0' },
        { id: 'test', text: '將起電後的棒子移近右側金箔驗電器，觀察金箔張開' }
      ]
    },
    induction: {
      title: '靜電感應步驟',
      allowContact: false,
      steps: [
        { id: 'near', text: '拖曳帶電棒靠近金屬球（不接觸），觀察自由電子向單側集中' },
        { id: 'observe', text: '確認近端與遠端感應出異性電與同性電，但總淨電荷 Q 仍為 0' },
        { id: 'away', text: '將帶電棒移回遠處，觀察自由電子恢復均勻分布' }
      ]
    },
    grounding: {
      title: '感應起電（接地法）',
      allowContact: false,
      steps: [
        { id: 'near', text: '將帶電棒靠近中性金屬球，使電荷發生感應分離' },
        { id: 'ground', text: '從右下角「⏚ 接地座」拖曳導線接到金屬球任意處（也可試接棒子對照）' },
        { id: 'unground', text: '保持帶電棒在旁，點擊導線上的 ✕ 或「清除導線」斷開接地' },
        { id: 'away', text: '最後移開帶電棒，金屬球成功帶上與帶電棒異性的淨電荷' }
      ]
    },
    'two-spheres': {
      title: '感應起電（雙球法）',
      allowContact: false,
      steps: [
        { id: 'near', text: '確認金屬球 A、B 緊密接觸（或用導線連接），將帶電棒靠近球 A' },
        { id: 'separate', text: '保持帶電棒在旁，分開兩球（或移除導線）鎖住電荷' },
        { id: 'away', text: '移開帶電棒，觀察 A、B 兩球分別帶上等量異性電' }
      ]
    },
    contact: {
      title: '接觸起電步驟',
      allowContact: true,
      steps: [
        { id: 'touch', text: '拖曳帶電棒直接「碰觸」金屬球，觀察自由電子的跨物體轉移' },
        { id: 'separate', text: '移開帶電棒，確認金屬球帶上與帶電棒同性的淨電荷' },
        { id: 'conserve', text: '對照右側統計表，驗證轉移前後系統總電荷維持守恆' }
      ]
    },
    sandbox: {
      title: '自由實驗檯',
      allowContact: true,
      steps: [
        { id: 'add', text: '可自由新增／移除帶電棒（絕緣／金屬）、金屬球、驗電器與法拉第籠' },
        { id: 'wire', text: '用「🔌 拉導線」或 ⏚ 接地座對照金屬棒（整支放電）與絕緣棒（局部放電）' }
      ]
    }
  };

  ElectroLab.state = {
    scenario: 'friction',
    theme: 'dark',
    viewMode: 'micro', // 'micro' | 'dense' | 'macro'
    showFlowArrows: true,
    showFieldHints: true,
    allowContact: false,
    wireToolActive: false,
    cagePlaceMode: false,
    frictionPair: 'silk-glass',

    width: 900,
    height: 560,
    benchY: 470,

    nextId: 1,
    nextWireId: 1,
    rodLabelIndex: 0,
    sphereLabelIndex: 0,
    scopeLabelIndex: 0,
    cageLabelIndex: 0,
    pithLabelIndex: 0,

    rods: [],
    activeRodId: null,

    cloth: {
      id: 'cloth',
      type: 'cloth',
      active: true,
      material: 'silk',
      name: '絲絹',
      x: 240,
      y: 175,
      width: 102,
      height: 68,
      protons: 12,
      electrons: 12,
      charge: 0,
      rubAccum: 0
    },

    conductors: [],
    wires: [],
    draftWire: null,
    selectedId: null,
    selectedWireId: null,
    flowParticles: [],
    sparks: [],
    contactIndicators: [],

    dragTarget: null,
    hoverGroundTerm: false,

    guide: {
      done: {},
      mistakeMsg: '',
      hadGroundedCharge: false,
      hadInducedNear: false,
      hadContactTransfer: false,
      hadSeparatedWhileNear: false,
      groundedNearSide: false,
      insulatorLocalDischarge: false,
      metalRodDischarge: false
    },

    narrator: {
      badge: '現象觀察',
      tone: 'normal',
      text: '拖曳絲絹在玻璃棒上來回摩擦，觀察電子由玻璃棒轉移至絲絹。'
    }
  };
})(window);
