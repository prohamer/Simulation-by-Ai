/* ==========================================================================
   三場景 11 關引導式任務卡（模板 A：探究步驟卡 ＋ 模板 B：挑戰任務卡）
   支援：預設收合、透明預測鎖、探索歷程判定、兩層提示、結論複選題、星等計次
   ========================================================================== */

(function (global) {
  'use strict';

  const { state, resetS1, resetS2, resetS3 } = global.HeatState;
  const Records = global.HeatRecords;

  // 任務系統執行階段狀態
  const runtime = {
    expanded: false, // 預設收合，收合時不鎖畫面、不判定
    activeIdx: 0,    // 目前選中該場景的第幾關
    predChoice: null,
    predSolved: false,
    predAttempts: 0,
    hintLevel: 0,
    quizSelected: new Set(),
    quizAttempts: 0,
    quizSolved: false,
    feedbackMsg: '',
    feedbackType: '', // 'ok' | 'err' | ''
    // 探索歷程暫存
    explore: {
      usedMicro: false,
      savedCurve: false,
      s2FirstDropTime: null,
      s2SecondDropTime: null,
      s2SeqOk: false
    },
    challengePassed: false,
    lastCheckDone: false
  };

  const SCENARIO_TASKS = {
    'solid-contact': [
      {
        id: '1-1',
        template: 'A',
        title: '1-1 熱會往哪裡流？',
        todo: '上方 A（鐵 200g, 80℃）與下方 B（鐵 200g, 20℃）準備接觸。先預測，再拖曳 A 靠攏 B 或按「開始接觸」，等系統達熱平衡。',
        hideTheory: false,
        setup() {
          state.s1.layout = 'vertical';
          state.s1.insulated = true;
          Object.assign(state.s1.blockA, { material: 'iron', mass: 200, initTemp: 80 });
          Object.assign(state.s1.blockB, { material: 'iron', mass: 200, initTemp: 20 });
          resetS1();
        },
        q: '兩物體接觸後，熱能的流動方向與最終溫度為何？',
        opts: [
          '熱由高溫 A 流向低溫 B，最後兩者溫度相同',
          '冷由低溫 B 流向高溫 A，最後兩者都變 20℃',
          'A 與 B 各自保持原溫，只有接觸面改變溫度'
        ],
        ans: 0,
        checks: [
          { label: '讓方塊 A 與 B 接觸', test: () => state.s1.isContact },
          { label: '等待兩物體達熱平衡（約 50.0℃）', test: () => state.s1.reachedEq }
        ],
        ex: '✔ 正確！熱能會自發由高溫物體流向低溫物體，直到兩者溫度相同（50.0℃）達熱平衡，溫度曲線匯聚為水平綠線。'
      },
      {
        id: '1-2',
        template: 'A',
        title: '1-2 質量不同，平衡溫度偏向誰？',
        todo: '已設為同材質（鋁），A 質量 400g（90℃）是 B 質量 100g（15℃）的 4 倍。先預測平衡溫度會偏向哪一方，再按「開始接觸」驗證！',
        hideTheory: true,
        setup() {
          state.s1.layout = 'vertical';
          state.s1.insulated = true;
          Object.assign(state.s1.blockA, { material: 'aluminum', mass: 400, initTemp: 90 });
          Object.assign(state.s1.blockB, { material: 'aluminum', mass: 100, initTemp: 15 });
          resetS1();
        },
        q: '同材質但 A 的質量是 B 的 4 倍，達熱平衡時的溫度會？',
        opts: [
          '剛好在正中間 52.5℃',
          '偏向質量較大的 A（高於 52.5℃）',
          '偏向質量較小的 B（低於 52.5℃）'
        ],
        ans: 1,
        checks: [
          { label: '接觸並等待達熱平衡（觀察實際平衡溫度 75.0℃）', test: () => state.s1.reachedEq }
        ],
        ex: '✔ 因為無熱散失時 H放 = H吸，且同材質比熱相同，質量越大者溫差 ΔT 越小，所以平衡溫度 75.0℃ 明顯偏向質量較大的 A！'
      },
      {
        id: '1-3',
        template: 'A',
        title: '1-3 同質量不同材質，誰較難變溫？',
        todo: '已設為同質量 200g：A 是銅（S=0.092, 90℃）、B 是鋁（S=0.215, 20℃）。先預測，再開始接觸觀察兩者溫差！',
        hideTheory: true,
        setup() {
          state.s1.layout = 'vertical';
          state.s1.insulated = true;
          Object.assign(state.s1.blockA, { material: 'copper', mass: 200, initTemp: 90 });
          Object.assign(state.s1.blockB, { material: 'aluminum', mass: 200, initTemp: 20 });
          resetS1();
        },
        q: '兩者質量相同，鋁的比熱大於銅，接觸達熱平衡後的溫度會？',
        opts: [
          '剛好在正中間 55.0℃',
          '偏向比熱較小的銅（高於 55.0℃）',
          '偏向比熱較大的鋁（低於 55.0℃）'
        ],
        ans: 2,
        checks: [
          { label: '接觸並等待達熱平衡（觀察實際平衡溫度 41.0℃）', test: () => state.s1.reachedEq }
        ],
        ex: '✔ 比熱越大的物質越不易改變溫度！鋁的比熱是銅的 2.3 倍，所以平衡溫度 41.0℃ 偏向比熱較大的鋁。'
      },
      {
        id: '1-4',
        template: 'A',
        title: '1-4 微觀世界裡的熱平衡',
        todo: '請點擊右上角切換至「微觀粒子視圖」，再讓 A、B 接觸達熱平衡，觀察微觀粒子的振動變化！',
        hideTheory: false,
        setup() {
          state.s1.layout = 'vertical';
          state.s1.insulated = true;
          Object.assign(state.s1.blockA, { material: 'iron', mass: 200, initTemp: 80 });
          Object.assign(state.s1.blockB, { material: 'iron', mass: 200, initTemp: 20 });
          resetS1();
        },
        q: '達熱平衡時，A 與 B 兩方塊內的微觀粒子處於什麼狀態？',
        opts: [
          '所有粒子都完全停止振動',
          '兩方塊粒子的平均振動程度趨於相同',
          'A 的粒子依然振動得比 B 快很多'
        ],
        ans: 1,
        checks: [
          { label: '切換並觀察「微觀粒子視圖」', test: () => runtime.explore.usedMicro },
          { label: '完成一次熱平衡', test: () => state.s1.reachedEq }
        ],
        ex: '✔ 溫度反映粒子熱運動的劇烈程度。達熱平衡時粒子並未靜止，而是雙方平均振動程度一致，不再有淨熱能轉移。'
      }
    ],

    'mix-equilibrium': [
      {
        id: '2-1',
        template: 'B',
        title: '2-1 不鏽鋼冰塊降溫任務',
        todo: '250g、85℃ 熱湯太燙了！保持杯中液體設定不變，調整 1～3 顆 0℃ 不鏽鋼塊的數量與質量，投入並達熱平衡，使水溫降到 70.0℃ ± 2.0℃（68～72℃）。',
        hideTheory: true,
        setup() {
          state.s2.submode = 'solid-liquid';
          state.s2.solidCount = 1;
          Object.assign(state.s2.liquid, { material: 'water', mass: 250, initTemp: 85 });
          Object.assign(state.s2.solids[0], { material: 'steel', mass: 150, initTemp: 0 });
          Object.assign(state.s2.solids[1], { material: 'steel', mass: 150, initTemp: 0 });
          Object.assign(state.s2.solids[2], { material: 'steel', mass: 150, initTemp: 0 });
          resetS2();
        },
        hints: [
          '提示 1：1 顆 150g 不鏽鋼只能降到約 79.3℃，想降到 70℃ 左右需要增加不鏽鋼的總質量喔！',
          '提示 2：把投入固體數量切到「3 個」，三顆皆設為 0℃、約 150g 不鏽鋼，再按「全部投入杯中」。'
        ],
        check() {
          const s2 = state.s2;
          if (s2.submode !== 'solid-liquid') return { ok: false, msg: '請留在「固體投入液體」子模式。' };
          if (s2.liquid.material !== 'water' || s2.liquid.mass !== 250 || s2.liquid.initTemp !== 85) {
            return { ok: false, msg: '這題不能修改熱湯（250g 水、85℃），請按「重設這題」再試。' };
          }
          for (let i = 0; i < s2.solidCount; i++) {
            if (s2.solids[i].material !== 'steel' || s2.solids[i].initTemp !== 0) {
              return { ok: false, msg: '請使用 0℃ 的不鏽鋼塊喔！' };
            }
          }
          if (!s2.reachedEq) return { ok: false, waiting: true, msg: '投入全部固體後，等系統達熱平衡會自動判定。' };
          const T = s2.liquid.temp;
          if (T >= 68.0 && T <= 72.0) return { ok: true };
          return { ok: false, msg: `目前平衡溫度為 ${T.toFixed(1)}℃，尚未落在 68.0～72.0℃（${T > 72 ? '總質量還不夠多' : '總質量太多了'}）。` };
        },
        quiz: {
          q: '【結論複選題】關於不鏽鋼塊放入熱湯降溫，哪些敘述正確？',
          opts: [
            '熱能由高溫熱湯轉移至低溫不鏽鋼塊',
            '因為水的比熱遠大於不鏽鋼，湯降溫幅度遠小於不鏽鋼升溫幅度',
            '增加不鏽鋼總質量可以讓熱湯降溫更多',
            '達熱平衡時，不鏽鋼塊的溫度仍比熱湯低'
          ],
          ans: [0, 1, 2]
        },
        ex: '✔ 挑戰完成！不鏽鋼比熱僅 0.12（約水的 1/8），因此需要較大總質量才能讓大量熱水明顯降溫。'
      },
      {
        id: '2-2',
        template: 'B',
        title: '2-2 分批投入與熱滯後現象',
        todo: '已載入「一熱一冷雙金屬」（水 45℃、1.鐵 95℃、2.鋁 5℃）。請先「只點擊畫布上的 1.鐵」投入，等計時超過 2.5 分接近平衡後，再點擊投入「2.鋁」，觀察兩階段熱平衡！',
        hideTheory: false,
        setup() {
          state.s2.submode = 'solid-liquid';
          state.s2.solidCount = 2;
          Object.assign(state.s2.liquid, { material: 'water', mass: 250, initTemp: 45 });
          Object.assign(state.s2.solids[0], { material: 'iron', mass: 200, initTemp: 95 });
          Object.assign(state.s2.solids[1], { material: 'aluminum', mass: 200, initTemp: 5 });
          resetS2();
        },
        hints: [
          '提示 1：不要一開始就按「全部投入」，請直接點擊畫布上方「1.鐵」讓它單獨落水！',
          '提示 2：等上方時間超過 2.50 分（1.鐵與水約 48.9℃）後，再點擊「2.鋁」落水並等到最終平衡（42.9℃）。'
        ],
        check() {
          const s2 = state.s2;
          if (s2.submode !== 'solid-liquid' || s2.solidCount !== 2) {
            return { ok: false, msg: '請維持 2 個固體（一熱一冷雙金屬），可按「重設這題」。' };
          }
          if (!s2.reachedEq) {
            if (s2.solids[0].dropped && !s2.solids[1].dropped && s2.time >= 2.5) {
              return { ok: false, waiting: true, msg: '✔ 已達 2.5 分！現在請點擊上方「2.鋁」投入杯中。' };
            }
            return { ok: false, waiting: true, msg: '先投入 1.鐵，等超過 2.5 分再投入 2.鋁，達最終平衡自動判定。' };
          }
          if (!runtime.explore.s2SeqOk) {
            return { ok: false, msg: '兩顆固體間隔不到 2.5 分鐘，請按「重設這題」練習分批投入！' };
          }
          return { ok: true };
        },
        quiz: {
          q: '【結論複選題】在 1.鐵已與水平衡後，再投入冰冷的 2.鋁，過程中發生了什麼？',
          opts: [
            '水因接觸冰冷的 2.鋁而率先降溫，短暫低於 1.鐵的溫度',
            '原本已平衡的 1.鐵因再次出現溫差，重新放熱給水',
            '最終水、1.鐵與 2.鋁三者會收斂到相同的平衡溫度（42.9℃）',
            '1.鐵因為已經平衡過了，所以溫度會永遠停在 48.9℃ 不變'
          ],
          ans: [0, 1, 2]
        },
        ex: '✔ 太棒了！你親眼見證了兩階段熱平衡與熱滯後現象——只要接觸物體之間再度出現溫差，熱轉移就會重新啟動！'
      },
      {
        id: '2-3',
        template: 'B',
        title: '2-3 三杯隔水調出 60℃',
        todo: '在「隔水熱平衡（不混合）」中，內杯 1（50g, 10℃）與內杯 2（50g, 20℃）保持不變，調整下方外杯（80℃）的水量後將內杯放入外杯中，讓三杯達熱平衡時溫度落於 60.0℃ ± 1.0℃。',
        hideTheory: true,
        setup() {
          state.s2.submode = 'liquid-mix';
          state.s2.cupCount = 3;
          Object.assign(state.s2.cups[0], { mass: 100, initTemp: 80 });
          Object.assign(state.s2.cups[1], { mass: 50, initTemp: 10 });
          Object.assign(state.s2.cups[2], { mass: 50, initTemp: 20 });
          resetS2();
        },
        hints: [
          '提示 1：目標 60℃ 距離 80℃ 較近，代表 80℃ 的外杯水量必須比兩個內杯（共 100g）多很多喔！',
          '提示 2：把下方外杯質量調到 225g 左右（210～240g 皆可），再按「全部放入外杯」。'
        ],
        check() {
          const s2 = state.s2;
          if (s2.submode !== 'liquid-mix' || s2.cupCount !== 3) {
            return { ok: false, msg: '請維持「隔水熱平衡（不混合）」且為 3 杯情境。' };
          }
          if (s2.cups[1].mass !== 50 || s2.cups[1].initTemp !== 10 || s2.cups[2].mass !== 50 || s2.cups[2].initTemp !== 20 || s2.cups[0].initTemp !== 80) {
            return { ok: false, msg: '這題只能調整下方外杯（80℃）的質量，請按「重設這題」。' };
          }
          if (!s2.reachedEq) return { ok: false, waiting: true, msg: '調好外杯質量後按「全部放入外杯」，達熱平衡自動判定。' };
          const T = s2.cups[0].temp;
          if (T >= 59.0 && T <= 61.0) return { ok: true };
          return { ok: false, msg: `目前熱平衡溫度為 ${T.toFixed(1)}℃，未達 59.0～61.0℃（外杯水量${T < 59 ? '太少' : '太多'}）。` };
        },
        quiz: {
          q: '【結論複選題】無熱量流失時，多杯不同溫度的水隔水接觸達熱平衡有哪些規律？',
          opts: [
            '最終平衡溫度一定介於原本最高溫與最低溫之間',
            '高溫水放出的總熱量等於低溫水吸收的總熱量',
            '即使液體沒有混合，透過杯壁傳導與對流最終仍會達到相同溫度',
            '三杯水（5℃、10℃、20℃）隔水接觸後有機會達到 60℃'
          ],
          ans: [0, 1, 2]
        },
        ex: '✔ 挑戰成功！即使液體不混合，透過杯壁熱傳導與杯內對流，平衡溫度仍必介於最高與最低初溫之間，且偏向水量較多的那一邊。'
      }
    ],

    'specific-heat': [
      {
        id: '3-1',
        template: 'A',
        title: '3-1 假設 1：加熱時間與 ΔT',
        todo: '單杯 100g 水以穩定熱源（500 cal/分）加熱。先預測，再點燃酒精燈跑完 5 分鐘，並按「📌 保留此曲線」。',
        hideTheory: false,
        setup() {
          state.s3.beakerCount = 1;
          state.s3.power = 500;
          state.s3.initTemp = 25;
          Object.assign(state.s3.beakers[0], { material: 'water', mass: 100 });
          resetS3();
        },
        q: '以穩定熱源加熱 100g 水，加熱時間變為 2 倍時，上升溫度 ΔT 會？',
        opts: [
          '維持不變',
          '變為 2 倍（與加熱時間成正比）',
          '變為原來的一半'
        ],
        ans: 1,
        checks: [
          { label: '點燃酒精燈並完成 5 分鐘加熱（ΔT = +25.0℃）', test: () => state.s3.finished },
          { label: '點擊「📌 保留此曲線」供後續對照', test: () => runtime.explore.savedCurve }
        ],
        ex: '✔ 加熱同一物質時，加熱時間越長代表吸收熱量越多，ΔT 與加熱時間呈現通過原點的斜直線（正比關係）。'
      },
      {
        id: '3-2',
        template: 'A',
        title: '3-2 假設 2：質量對升溫的影響',
        todo: '已設定雙杯同步對照：100g 水 vs 200g 水。先預測，再點燃酒精燈完成 5 分鐘對照！',
        hideTheory: false,
        setup() {
          state.s3.beakerCount = 2;
          state.s3.power = 500;
          state.s3.initTemp = 25;
          Object.assign(state.s3.beakers[0], { material: 'water', mass: 100 });
          Object.assign(state.s3.beakers[1], { material: 'water', mass: 200 });
          resetS3();
        },
        q: '相同熱源加熱 5 分鐘，100g 水與 200g 水何者上升溫度較多？',
        opts: [
          '100g 水較多，且為 200g 水的 2 倍',
          '200g 水較多，因為水量較多',
          '兩者上升溫度完全相同'
        ],
        ans: 0,
        checks: [
          { label: '完成 100g 水 vs 200g 水 5 分鐘同步加熱', test: () => state.s3.finished && state.s3.beakerCount === 2 }
        ],
        ex: '✔ 吸收相同熱量時，相同物質的上升溫度 ΔT 與質量成反比：質量少一半（100g），上升溫度加倍（+25.0℃ vs +12.5℃）！'
      },
      {
        id: '3-3',
        template: 'A',
        title: '3-3 假設 3：不同物質的比熱差異',
        todo: '已設定同質量 100g：水（S=1.00）vs 甘油（S=0.58）。先預測 ΔT–時間圖中誰的斜率較陡，再點燃酒精燈驗證！',
        hideTheory: false,
        setup() {
          state.s3.beakerCount = 2;
          state.s3.power = 500;
          state.s3.initTemp = 25;
          Object.assign(state.s3.beakers[0], { material: 'water', mass: 100 });
          Object.assign(state.s3.beakers[1], { material: 'glycerol', mass: 100 });
          resetS3();
        },
        q: '同質量的水與甘油吸收相同熱量，圖中哪一條線較陡？為什麼？',
        opts: [
          '甘油較陡，因為甘油比熱較小、較容易升溫',
          '水較陡，因為水的比熱較大',
          '兩條線重合，因為質量與熱量相同'
        ],
        ans: 0,
        checks: [
          { label: '完成 100g 水 vs 100g 甘油 5 分鐘同步加熱', test: () => state.s3.finished && state.s3.beakerCount === 2 }
        ],
        ex: '✔ 5 分鐘後甘油上升 +43.1℃、水僅上升 +25.0℃！相同質量與熱源下，曲線斜率越陡代表比熱越小、越容易升溫。'
      },
      {
        id: '3-4',
        template: 'A',
        title: '3-4 綜合應用：誰是升溫最快的物質？',
        todo: '已設定 100g 水 vs 100g 沙（S=0.20）。先預測水、甘油、沙三者升溫快慢排序，再完成 5 分鐘加熱觀察！',
        hideTheory: false,
        setup() {
          state.s3.beakerCount = 2;
          state.s3.power = 500;
          state.s3.initTemp = 25;
          Object.assign(state.s3.beakers[0], { material: 'water', mass: 100 });
          Object.assign(state.s3.beakers[1], { material: 'sand', mass: 100 });
          resetS3();
        },
        q: '相同熱源加熱同質量的水、甘油、沙，5 分鐘後溫度由高到低應為？',
        opts: [
          '水 ＞ 甘油 ＞ 沙',
          '沙 ＞ 甘油 ＞ 水',
          '三者溫度完全相同'
        ],
        ans: 1,
        checks: [
          { label: '完成含「沙」的雙杯 5 分鐘加熱對照', test: () => state.s3.finished && (state.s3.beakers[0].material === 'sand' || state.s3.beakers[1].material === 'sand') }
        ],
        ex: '✔ 沙的比熱僅約 0.2（水的 1/5），因此白天受到同樣日照時沙灘升溫極快、夜晚降溫也快，這就是海陸溫差與海陸風的成因！'
      }
    ]
  };

  let syncUICallback = null;

  function getTaskList() {
    return SCENARIO_TASKS[state.scenario] || [];
  }

  function currentTask() {
    const list = getTaskList();
    if (!list.length) return null;
    const idx = Math.max(0, Math.min(list.length - 1, runtime.activeIdx));
    return list[idx];
  }

  function resetStepRuntime() {
    runtime.predChoice = null;
    runtime.predSolved = false;
    runtime.predAttempts = 0;
    runtime.hintLevel = 0;
    runtime.quizSelected = new Set();
    runtime.quizAttempts = 0;
    runtime.quizSolved = false;
    runtime.feedbackMsg = '';
    runtime.feedbackType = '';
    runtime.challengePassed = false;
    runtime.lastCheckDone = false;
    runtime.explore = {
      usedMicro: state.viewMode === 'micro',
      savedCurve: false,
      s2FirstDropTime: null,
      s2SecondDropTime: null,
      s2SeqOk: false
    };
  }

  function applyCurrentTaskSetup() {
    const t = currentTask();
    if (!t) return;
    resetStepRuntime();
    t.setup();
    state.hideTheoryLine = !!t.hideTheory;
    syncUICallback && syncUICallback();
    renderDock();
  }

  function updatePredictionLockUI() {
    const lockEl = document.getElementById('prediction-lock');
    if (!lockEl) return;
    const t = currentTask();
    const shouldLock = runtime.expanded && t && t.template === 'A' && t.q && !runtime.predSolved;
    lockEl.classList.toggle('hidden', !shouldLock);
  }

  function updateHeaderProgress() {
    const stats = Records.getStats();
    const pill = document.getElementById('task-progress-pill');
    if (pill) pill.textContent = `${stats.completed}/${stats.total}`;
  }

  function renderDock() {
    updateHeaderProgress();
    updatePredictionLockUI();

    const body = document.getElementById('task-dock-body');
    const toggleBtn = document.getElementById('btn-task-toggle');
    const icon = document.getElementById('task-toggle-icon');
    if (!body) return;

    body.classList.toggle('hidden', !runtime.expanded);
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(runtime.expanded));
    if (icon) icon.textContent = runtime.expanded ? '▾' : '▸';

    if (!runtime.expanded) {
      state.hideTheoryLine = false;
      return;
    }

    const list = getTaskList();
    const t = currentTask();
    if (!t) return;

    // 頂部關卡切換膠囊（含星等）
    const stripHtml = list.map((item, idx) => {
      const rec = Records.getEntry(item.id);
      const star = Records.starSymbol(rec ? rec.attempts : 0);
      return `<button type="button" class="step-dot-btn ${idx === runtime.activeIdx ? 'active' : ''}" data-step-idx="${idx}">${star} ${item.id}</button>`;
    }).join('');

    let mainHtml = '';

    if (t.template === 'A') {
      // 模板 A：探究步驟卡
      const optsHtml = t.opts.map((opt, idx) => {
        let cls = 'task-opt-btn';
        if (runtime.predSolved && idx === t.ans) cls += ' correct';
        else if (runtime.predChoice === idx && idx !== t.ans) cls += ' wrong';
        else if (runtime.predChoice === idx) cls += ' selected';
        return `<button type="button" class="${cls}" data-pred-idx="${idx}">${String.fromCharCode(65 + idx)}. ${opt}</button>`;
      }).join('');

      const checksHtml = t.checks.map((c) => {
        const done = c.test();
        return `<li class="${done ? 'done' : ''}"><span>${done ? '☑' : '☐'}</span><span>${c.label}</span></li>`;
      }).join('');
      const allChecksDone = t.checks.every((c) => c.test());

      mainHtml = `
        <div class="task-q-box">
          <div class="task-q-title">💭 先預測再觀察：${t.q}</div>
          ${optsHtml}
          ${runtime.feedbackMsg ? `<div class="task-feedback ${runtime.feedbackType}">${runtime.feedbackMsg}</div>` : ''}
        </div>
        ${runtime.predSolved ? `<ul class="task-checklist">${checksHtml}</ul>` : ''}
        ${runtime.predSolved && allChecksDone ? `<div class="task-feedback ok">${t.ex}</div>` : ''}
      `;
    } else {
      // 模板 B：挑戰任務卡
      const checkRes = t.check();
      let quizHtml = '';
      if (runtime.challengePassed && t.quiz) {
        const qOpts = t.quiz.opts.map((opt, idx) => {
          const sel = runtime.quizSelected.has(idx);
          let cls = 'task-opt-btn';
          if (runtime.quizSolved && t.quiz.ans.includes(idx)) cls += ' correct';
          else if (sel) cls += ' selected';
          return `<button type="button" class="${cls}" data-quiz-idx="${idx}">${sel ? '☑' : '☐'} ${opt}</button>`;
        }).join('');
        quizHtml = `
          <div class="task-q-box">
            <div class="task-q-title">${t.quiz.q}</div>
            ${qOpts}
            ${!runtime.quizSolved ? `<button type="button" class="primary-pill" id="btn-submit-quiz" style="align-self:flex-start;padding:5px 12px;font-size:12px;">送出結論答案</button>` : ''}
          </div>
        `;
      }

      let hintsHtml = '';
      if (runtime.hintLevel >= 1) {
        hintsHtml += `<div class="task-feedback">${t.hints[0]}</div>`;
      }
      if (runtime.hintLevel >= 2 && t.hints[1]) {
        hintsHtml += `<div class="task-feedback">${t.hints[1]}</div>`;
      }

      mainHtml = `
        ${!runtime.challengePassed && checkRes.msg ? `<div class="task-feedback ${checkRes.waiting ? '' : 'err'}">${checkRes.msg}</div>` : ''}
        ${hintsHtml}
        ${quizHtml}
        ${runtime.feedbackMsg ? `<div class="task-feedback ${runtime.feedbackType}">${runtime.feedbackMsg}</div>` : ''}
        ${runtime.quizSolved ? `<div class="task-feedback ok">${t.ex}</div>` : ''}
      `;
    }

    const hasPrev = runtime.activeIdx > 0;
    const hasNext = runtime.activeIdx < list.length - 1;

    body.innerHTML = `
      <div class="task-step-strip">${stripHtml}</div>
      <div class="task-head-row">
        <span class="task-badge-type ${t.template === 'B' ? 'challenge' : ''}">${t.template === 'A' ? '探究步驟卡' : '挑戰任務卡'}</span>
        <button type="button" class="mini-pill" id="btn-task-exit">收合退出</button>
      </div>
      <h3 class="task-title">${t.title}</h3>
      <p class="task-todo">${t.todo}</p>
      ${mainHtml}
      <div class="task-actions-row">
        <div style="display:flex;gap:5px;">
          <button type="button" class="mini-pill" id="btn-task-reset-step">↺ 重設這題</button>
          ${t.template === 'B' && !runtime.challengePassed ? `<button type="button" class="mini-pill" id="btn-task-hint">💡 提示 (${runtime.hintLevel}/2)</button>` : ''}
        </div>
        <div style="display:flex;gap:5px;">
          ${hasPrev ? `<button type="button" class="mini-pill" id="btn-task-prev">◀ 上一步</button>` : ''}
          ${hasNext ? `<button type="button" class="mini-pill" id="btn-task-next">下一步 ▶</button>` : ''}
        </div>
      </div>
    `;

    // 綁定事件
    body.querySelectorAll('[data-step-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        runtime.activeIdx = Number(btn.dataset.stepIdx);
        applyCurrentTaskSetup();
      });
    });

    body.querySelectorAll('[data-pred-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (runtime.predSolved) return;
        const idx = Number(btn.dataset.predIdx);
        runtime.predChoice = idx;
        runtime.predAttempts++;
        if (idx === t.ans) {
          runtime.predSolved = true;
          runtime.feedbackMsg = '✔ 預測正確！畫布已解鎖，快動手操作驗證看看！';
          runtime.feedbackType = 'ok';
        } else {
          runtime.feedbackMsg = '再想想看喔！可以根據溫度差、質量或比熱特性重新選擇。';
          runtime.feedbackType = 'err';
        }
        renderDock();
      });
    });

    body.querySelectorAll('[data-quiz-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (runtime.quizSolved) return;
        const idx = Number(btn.dataset.quizIdx);
        if (runtime.quizSelected.has(idx)) runtime.quizSelected.delete(idx);
        else runtime.quizSelected.add(idx);
        renderDock();
      });
    });

    const submitQuizBtn = document.getElementById('btn-submit-quiz');
    if (submitQuizBtn) {
      submitQuizBtn.addEventListener('click', () => {
        runtime.quizAttempts++;
        const chosen = Array.from(runtime.quizSelected).sort((a, b) => a - b);
        const target = t.quiz.ans.slice().sort((a, b) => a - b);
        const ok = chosen.length === target.length && chosen.every((v, i) => v === target[i]);
        if (ok) {
          runtime.quizSolved = true;
          runtime.feedbackMsg = '';
          state.hideTheoryLine = false;
          Records.recordCompletion(t.id, runtime.quizAttempts);
        } else {
          runtime.feedbackMsg = '還差一點喔！可能選錯，也可能漏選，再檢查看看。';
          runtime.feedbackType = 'err';
        }
        renderDock();
      });
    }

    const hintBtn = document.getElementById('btn-task-hint');
    if (hintBtn) {
      hintBtn.addEventListener('click', () => {
        runtime.hintLevel = Math.min(2, runtime.hintLevel + 1);
        renderDock();
      });
    }

    document.getElementById('btn-task-reset-step').addEventListener('click', () => applyCurrentTaskSetup());
    document.getElementById('btn-task-exit').addEventListener('click', () => collapse());
    const prevBtn = document.getElementById('btn-task-prev');
    if (prevBtn) prevBtn.addEventListener('click', () => { runtime.activeIdx--; applyCurrentTaskSetup(); });
    const nextBtn = document.getElementById('btn-task-next');
    if (nextBtn) nextBtn.addEventListener('click', () => { runtime.activeIdx++; applyCurrentTaskSetup(); });
  }

  /**
   * 每個 UI 更新週期呼叫，即時追蹤探索歷程與過關判定
   */
  function tick() {
    if (!runtime.expanded) return;
    const t = currentTask();
    if (!t) return;

    // 探索歷程更新
    if (state.viewMode === 'micro') runtime.explore.usedMicro = true;
    if (state.scenario === 'mix-equilibrium' && state.s2.submode === 'solid-liquid') {
      if (state.s2.solids[0].dropped && runtime.explore.s2FirstDropTime === null) {
        runtime.explore.s2FirstDropTime = state.s2.time;
      }
      if (state.s2.solids[1].dropped && runtime.explore.s2SecondDropTime === null) {
        runtime.explore.s2SecondDropTime = state.s2.time;
        if (runtime.explore.s2FirstDropTime !== null && (state.s2.time - runtime.explore.s2FirstDropTime) >= 2.5) {
          runtime.explore.s2SeqOk = true;
        }
      }
    }

    if (t.template === 'A') {
      if (!runtime.predSolved) return;
      const allDone = t.checks.every((c) => c.test());
      if (allDone && !runtime.lastCheckDone) {
        runtime.lastCheckDone = true;
        state.hideTheoryLine = false;
        Records.recordCompletion(t.id, Math.max(1, runtime.predAttempts));
        renderDock();
      } else {
        // 更新勾選狀態
        const listItems = document.querySelectorAll('#task-dock-body .task-checklist li');
        if (listItems.length === t.checks.length) {
          t.checks.forEach((c, idx) => {
            const d = c.test();
            listItems[idx].classList.toggle('done', d);
            listItems[idx].firstElementChild.textContent = d ? '☑' : '☐';
          });
        }
      }
    } else if (t.template === 'B' && !runtime.challengePassed) {
      const res = t.check();
      if (res.ok) {
        runtime.challengePassed = true;
        state.hideTheoryLine = false;
        runtime.feedbackMsg = '🎉 操作達標！請完成下方結論複選題以取得星等。';
        runtime.feedbackType = 'ok';
        renderDock();
      } else if (res.msg !== runtime._lastChallengeMsg) {
        runtime._lastChallengeMsg = res.msg;
        renderDock();
      }
    }
  }

  function notifyCurveSaved() {
    runtime.explore.savedCurve = true;
    tick();
  }

  function expand() {
    runtime.expanded = true;
    applyCurrentTaskSetup();
  }

  function collapse() {
    runtime.expanded = false;
    state.hideTheoryLine = false;
    renderDock();
  }

  function onScenarioChanged() {
    runtime.activeIdx = 0;
    // 依規範：換情境時自動收合，進度保留
    collapse();
  }

  function openByHash() {
    const m = (location.hash || '').match(/^#card([1-3])-([1-4])$/);
    if (!m) return;
    const scMap = { '1': 'solid-contact', '2': 'mix-equilibrium', '3': 'specific-heat' };
    const sc = scMap[m[1]];
    const idx = Number(m[2]) - 1;
    if (sc && SCENARIO_TASKS[sc] && SCENARIO_TASKS[sc][idx]) {
      document.querySelector(`.tab-btn[data-scenario="${sc}"]`)?.click();
      runtime.activeIdx = idx;
      expand();
    }
  }

  function init(onSyncUI) {
    syncUICallback = onSyncUI;

    document.getElementById('btn-task-toggle').addEventListener('click', () => {
      if (runtime.expanded) collapse();
      else expand();
    });

    const openRecords = () => {
      const modal = document.getElementById('records-modal');
      modal.classList.remove('hidden');
      Records.renderModal(() => renderDock());
    };
    document.getElementById('btn-open-records').addEventListener('click', openRecords);
    document.getElementById('btn-close-records').addEventListener('click', () => {
      document.getElementById('records-modal').classList.add('hidden');
    });
    document.getElementById('records-modal').addEventListener('click', (e) => {
      if (e.target === document.getElementById('records-modal')) {
        document.getElementById('records-modal').classList.add('hidden');
      }
    });

    // 學習時間累計：只在任務卡展開且畫面在前景時累計
    setInterval(() => {
      if (runtime.expanded && document.visibilityState === 'visible') {
        Records.addStudySeconds(1);
      }
    }, 1000);

    renderDock();
    openByHash();
  }

  global.HeatTasks = {
    init,
    tick,
    expand,
    collapse,
    onScenarioChanged,
    notifyCurveSaved,
    isLocked: () => {
      const t = currentTask();
      return !!(runtime.expanded && t && t.template === 'A' && t.q && !runtime.predSolved);
    }
  };
})(window);
