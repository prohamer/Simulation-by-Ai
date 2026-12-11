/* ==========================================================================
   介面控制綁定、預設情境、動態數據面板與畫布拖曳互動
   ========================================================================== */

(function (global) {
  'use strict';

  const { MATERIALS, SOLID_LIST, LIQUID_LIST, EXP52_LIST } = global.HeatMaterials;
  const { state, resetS1, resetS2, resetS3 } = global.HeatState;
  const { hitboxes } = global.HeatRenderer;

  const $ = (id) => document.getElementById(id);

  function populateSelect(selectEl, idList, defaultVal) {
    selectEl.innerHTML = '';
    idList.forEach((id) => {
      const m = MATERIALS[id];
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = `${m.name} (S=${m.S})`;
      selectEl.appendChild(opt);
    });
    selectEl.value = defaultVal;
  }

  function setActiveButton(selector, matchFn) {
    document.querySelectorAll(selector).forEach((btn) => {
      btn.classList.toggle('active', matchFn(btn));
    });
  }

  function syncControlsFromState() {
    // S1
    const s1 = state.s1;
    $('s1-a-mat').value = s1.blockA.material;
    $('s1-a-spec').textContent = `S = ${MATERIALS[s1.blockA.material].S}`;
    $('s1-a-mass').value = s1.blockA.mass;
    $('s1-a-mass-val').textContent = `${s1.blockA.mass} g`;
    $('s1-a-temp').value = s1.blockA.initTemp;
    $('s1-a-temp-val').textContent = `${s1.blockA.initTemp} ℃`;

    $('s1-b-mat').value = s1.blockB.material;
    $('s1-b-spec').textContent = `S = ${MATERIALS[s1.blockB.material].S}`;
    $('s1-b-mass').value = s1.blockB.mass;
    $('s1-b-mass-val').textContent = `${s1.blockB.mass} g`;
    $('s1-b-temp').value = s1.blockB.initTemp;
    $('s1-b-temp-val').textContent = `${s1.blockB.initTemp} ℃`;
    $('s1-insulated').checked = s1.insulated;
    setActiveButton('#s1-layout-seg .seg-btn', (b) => b.dataset.layout === s1.layout);

    // S2
    const s2 = state.s2;
    setActiveButton('#s2-submode-seg .seg-btn', (b) => b.dataset.submode === s2.submode);
    $('s2-sl-controls').classList.toggle('hidden', s2.submode !== 'solid-liquid');
    $('s2-lm-controls').classList.toggle('hidden', s2.submode !== 'liquid-mix');

    setActiveButton('#s2-solid-count-seg .seg-btn', (b) => Number(b.dataset.solids) === s2.solidCount);
    $('s2-sol2-card').classList.toggle('hidden', s2.solidCount < 2);
    $('s2-sol3-card').classList.toggle('hidden', s2.solidCount < 3);

    $('s2-liq-mat').value = s2.liquid.material;
    $('s2-liq-spec').textContent = `S = ${MATERIALS[s2.liquid.material].S}`;
    $('s2-liq-mass').value = s2.liquid.mass;
    $('s2-liq-mass-val').textContent = `${s2.liquid.mass} g`;
    $('s2-liq-temp').value = s2.liquid.initTemp;
    $('s2-liq-temp-val').textContent = `${s2.liquid.initTemp} ℃`;

    [0, 1, 2].forEach((idx) => {
      const n = idx + 1;
      const sol = s2.solids[idx];
      $(`s2-sol${n}-mat`).value = sol.material;
      $(`s2-sol${n}-spec`).textContent = `S = ${MATERIALS[sol.material].S}`;
      $(`s2-sol${n}-mass`).value = sol.mass;
      $(`s2-sol${n}-mass-val`).textContent = `${sol.mass} g`;
      $(`s2-sol${n}-temp`).value = sol.initTemp;
      $(`s2-sol${n}-temp-val`).textContent = `${sol.initTemp} ℃`;
    });

    $('s2-cup3-card').classList.toggle('hidden', s2.cupCount < 3);
    [0, 1, 2].forEach((idx) => {
      const n = idx + 1;
      $(`s2-c${n}-m`).value = s2.cups[idx].mass;
      $(`s2-c${n}-m-val`).textContent = `${s2.cups[idx].mass} g`;
      $(`s2-c${n}-t`).value = s2.cups[idx].initTemp;
      $(`s2-c${n}-t-val`).textContent = `${s2.cups[idx].initTemp} ℃`;
    });

    // S3
    const s3 = state.s3;
    setActiveButton('#s3-mode-seg .seg-btn', (b) => Number(b.dataset.beakers) === s3.beakerCount);
    $('s3-b2-card').classList.toggle('hidden', s3.beakerCount < 2);
    $('s3-power').value = s3.power;
    $('s3-power-val').textContent = `${s3.power} cal/分`;
    $('s3-init-temp').value = s3.initTemp;
    $('s3-init-temp-val').textContent = `${s3.initTemp} ℃`;

    $('s3-b1-mat').value = s3.beakers[0].material;
    $('s3-b1-spec').textContent = `S = ${MATERIALS[s3.beakers[0].material].S}`;
    $('s3-b1-mass').value = s3.beakers[0].mass;
    $('s3-b1-mass-val').textContent = `${s3.beakers[0].mass} g`;

    $('s3-b2-mat').value = s3.beakers[1].material;
    $('s3-b2-spec').textContent = `S = ${MATERIALS[s3.beakers[1].material].S}`;
    $('s3-b2-mass').value = s3.beakers[1].mass;
    $('s3-b2-mass-val').textContent = `${s3.beakers[1].mass} g`;
  }

  function switchScenario(sc) {
    state.scenario = sc;
    state.inspectTime = null;
    setActiveButton('.tab-btn', (b) => b.dataset.scenario === sc);
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.setAttribute('aria-selected', b.dataset.scenario === sc ? 'true' : 'false');
    });

    document.querySelectorAll('.ctrl-section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.dataset.ctrl !== sc);
    });
    document.querySelectorAll('.action-group').forEach((grp) => {
      grp.classList.toggle('hidden', grp.dataset.for !== sc);
    });

    $('wrap-stirrer-toggle').classList.toggle('hidden', sc !== 'specific-heat');
    $('btn-chart-yaxis').classList.toggle('hidden', sc !== 'specific-heat');
    $('btn-clear-saved').classList.toggle('hidden', sc !== 'specific-heat' || state.s3.savedCurves.length === 0);

    if (sc === 'solid-contact') {
      $('chart-title').textContent = '溫度－時間關係圖';
      $('chart-subtitle').textContent = '點擊或拖曳曲線任一點，左側同步顯示該時刻情境快照';
    } else if (sc === 'mix-equilibrium') {
      $('chart-title').textContent = '固液／隔水熱平衡曲線圖';
      $('chart-subtitle').textContent = '點擊或拖曳曲線任一點，查看所有曲線交點與左側快照';
    } else {
      $('chart-title').textContent = '加熱時間與上升溫度關係圖';
      $('chart-subtitle').textContent = '點擊曲線檢視多組數值與快照；斜率越陡代表升溫越快';
    }

    if (global.HeatTasks) global.HeatTasks.onScenarioChanged();
    updateDynamicUI();
  }

  let lastTableHash = '';

  function updateDynamicUI() {
    const sc = state.scenario;
    const badge = $('narrator-badge');
    const text = $('narrator-text');
    const metricsBox = $('metrics-box');

    // 快照提示條更新
    const snapBanner = $('snapshot-banner');
    if (snapBanner) {
      const isSnap = state.inspectTime !== null;
      snapBanner.classList.toggle('hidden', !isSnap);
      if (isSnap) {
        $('snapshot-banner-text').textContent = `📸 情境快照：t = ${state.inspectTime.toFixed(2)} 分`;
      }
    }

    // 任務卡進度即時檢查
    if (global.HeatTasks) global.HeatTasks.tick();

    const disp = global.HeatState.getDisplayState ? global.HeatState.getDisplayState(state) : state;

    if (sc === 'solid-contact') {
      const s1 = state.s1;
      $('time-badge').textContent = `⏱ ${s1.time.toFixed(2)} 分`;
      const btnContact = $('btn-s1-contact');
      btnContact.textContent = s1.isContact ? '↔ 分開兩物體' : '🧲 開始接觸';
      btnContact.classList.toggle('active-running', s1.isContact);

      const btnPause = $('btn-s1-pause');
      btnPause.disabled = !s1.running;
      btnPause.textContent = s1.paused ? '▶ 繼續' : '⏸ 暫停';

      const diff = Math.abs(s1.blockA.temp - s1.blockB.temp);
      const isEq = s1.isContact && diff < 0.35;

      metricsBox.innerHTML = `
        <div class="metric-item">
          <span class="metric-label">物體 A 目前溫度</span>
          <span class="metric-val hot">${s1.blockA.temp.toFixed(1)} °C</span>
          <span class="metric-sub">ΔT = ${(s1.blockA.temp - s1.blockA.initTemp).toFixed(1)} °C</span>
        </div>
        <div class="metric-item">
          <span class="metric-label">物體 B 目前溫度</span>
          <span class="metric-val cold">${s1.blockB.temp.toFixed(1)} °C</span>
          <span class="metric-sub">ΔT = ${(s1.blockB.temp - s1.blockB.initTemp) >= 0 ? '+' : ''}${(s1.blockB.temp - s1.blockB.initTemp).toFixed(1)} °C</span>
        </div>
        <div class="metric-item ${isEq ? 'highlight-eq' : ''}">
          <span class="metric-label">${isEq ? '✔ 已達熱平衡' : '已轉移熱量 H'}</span>
          <span class="metric-val eq">${Math.round(s1.heatTransferred)} cal</span>
          <span class="metric-sub">${isEq ? '可點擊曲線查詢各點溫度' : `目前溫差 ${diff.toFixed(1)} °C`}</span>
        </div>
      `;

      if (isEq) {
        badge.textContent = '已達熱平衡';
        badge.className = 'narrator-badge eq';
        text.textContent = `A 與 B 已達熱平衡（共轉移熱量約 ${Math.round(s1.heatTransferred)} 卡，H放 = H吸），可點擊右側溫度曲線檢視任意時刻數值與快照。`;
      } else if (s1.isContact) {
        badge.textContent = '熱轉移中';
        badge.className = 'narrator-badge';
        const hi = s1.blockA.temp > s1.blockB.temp ? 'A' : 'B';
        const lo = hi === 'A' ? 'B' : 'A';
        text.textContent = `熱能正由高溫物體 ${hi} 流向低溫物體 ${lo}，兩者溫差（目前 ${diff.toFixed(1)}°C）正逐漸縮小。`;
      } else {
        badge.textContent = '準備就緒';
        badge.className = 'narrator-badge';
        text.textContent = '調整 A、B 材質、質量與初溫後，點擊「開始接觸」或直接拖曳畫布上的方塊 A 靠攏 B！';
      }
    } else if (sc === 'mix-equilibrium') {
      const s2 = state.s2;
      $('time-badge').textContent = `⏱ ${s2.time.toFixed(2)} 分`;
      const btnStart = $('btn-s2-start');

      if (s2.submode === 'solid-liquid') {
        let droppedCount = 0;
        for (let i = 0; i < s2.solidCount; i++) {
          if (s2.solids[i].dropped) droppedCount++;
        }
        const allDropped = droppedCount === s2.solidCount;
        btnStart.textContent = allDropped
          ? '✔ 已全數投入'
          : (s2.solidCount > 1 ? '🧊 全部投入杯中' : '🧊 投入杯中');
        btnStart.disabled = allDropped;
      } else {
        let droppedCups = 0;
        const innerCount = s2.cupCount - 1;
        for (let i = 1; i < s2.cupCount; i++) {
          if (s2.cups[i].dropped) droppedCups++;
        }
        const allCupsIn = droppedCups === innerCount;
        btnStart.textContent = allCupsIn
          ? '✔ 已全數放入'
          : (innerCount > 1 ? '💧 全部放入外杯' : '💧 放入外杯中');
        btnStart.disabled = allCupsIn;
      }

      const btnPause = $('btn-s2-pause');
      btnPause.disabled = !s2.running;
      btnPause.textContent = s2.paused ? '▶ 繼續' : '⏸ 暫停';

      if (s2.submode === 'solid-liquid') {
        const solidSummary = s2.solidCount === 1
          ? `${s2.solids[0].temp.toFixed(1)} °C`
          : s2.solids.slice(0, s2.solidCount).map((s, i) => `${i + 1}:${s.temp.toFixed(0)}°`).join(' / ');
        const solidSub = s2.solidCount === 1
          ? `變化 ${(s2.solids[0].temp - s2.solids[0].initTemp) >= 0 ? '+' : ''}${(s2.solids[0].temp - s2.solids[0].initTemp).toFixed(1)} °C`
          : `共 ${s2.solidCount} 個固體`;

        metricsBox.innerHTML = `
          <div class="metric-item">
            <span class="metric-label">液體溫度</span>
            <span class="metric-val hot">${s2.liquid.temp.toFixed(1)} °C</span>
            <span class="metric-sub">變化 ${(s2.liquid.temp - s2.liquid.initTemp) >= 0 ? '+' : ''}${(s2.liquid.temp - s2.liquid.initTemp).toFixed(1)} °C</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">${s2.solidCount === 1 ? '固體溫度' : '各固體溫度'}</span>
            <span class="metric-val cold" style="${s2.solidCount > 1 ? 'font-size:12.5px' : ''}">${solidSummary}</span>
            <span class="metric-sub">${solidSub}</span>
          </div>
          <div class="metric-item ${s2.reachedEq ? 'highlight-eq' : ''}">
            <span class="metric-label">${s2.reachedEq ? '✔ 已達熱平衡' : '累計熱交換 H'}</span>
            <span class="metric-val eq">${Math.round(s2.heatTransferred)} cal</span>
            <span class="metric-sub">${s2.reachedEq ? '點擊曲線查看平衡溫度' : '依溫差持續傳導與對流'}</span>
          </div>
        `;
      } else {
        const outer = s2.cups[0];
        const innerCount = s2.cupCount - 1;
        const innerSummary = innerCount === 1
          ? `${s2.cups[1].temp.toFixed(1)} °C`
          : `${s2.cups[1].temp.toFixed(1)}° / ${s2.cups[2].temp.toFixed(1)}°`;
        metricsBox.innerHTML = `
          <div class="metric-item">
            <span class="metric-label">下方外杯溫度</span>
            <span class="metric-val hot">${outer.temp.toFixed(1)} °C</span>
            <span class="metric-sub">變化 ${(outer.temp - outer.initTemp) >= 0 ? '+' : ''}${(outer.temp - outer.initTemp).toFixed(1)} °C</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">${innerCount === 1 ? '內杯 1 溫度' : '內杯 1 / 2 溫度'}</span>
            <span class="metric-val cold" style="${innerCount > 1 ? 'font-size:13px' : ''}">${innerSummary}</span>
            <span class="metric-sub">隔著杯壁傳熱（不混合）</span>
          </div>
          <div class="metric-item ${s2.reachedEq ? 'highlight-eq' : ''}">
            <span class="metric-label">${s2.reachedEq ? '✔ 已達熱平衡' : '累計熱交換 H'}</span>
            <span class="metric-val eq">${Math.round(s2.heatTransferred)} cal</span>
            <span class="metric-sub">${s2.reachedEq ? '點擊曲線查看平衡溫度' : '外杯與內杯持續對流傳熱'}</span>
          </div>
        `;
      }

      if (s2.reachedEq) {
        badge.textContent = '已達熱平衡';
        badge.className = 'narrator-badge eq';
        if (s2.submode === 'solid-liquid') {
          const dTL = s2.liquid.temp - s2.liquid.initTemp;
          const dTLStr = `${dTL >= 0 ? '+' : ''}${dTL.toFixed(1)}°C`;
          text.textContent = `液體與 ${s2.solidCount} 個固體已達熱平衡！液體溫度變化 ${dTLStr}，可點擊右側溫度曲線查詢確切平衡溫度。`;
        } else {
          text.textContent = `外杯與內杯已透過隔水傳熱達熱平衡（液體未混合），可點擊右側溫度曲線查看各時刻溫度與平衡值。`;
        }
      } else if (s2.started) {
        badge.textContent = '熱轉移中';
        badge.className = 'narrator-badge';
        text.textContent = s2.submode === 'solid-liquid'
          ? '高溫部分放熱降溫、低溫部分吸熱升溫，切換「微觀粒子視圖」可觀察溫差驅動的熱對流！'
          : '熱能正透過杯壁在外杯與內杯間傳遞（不混合），切換「微觀粒子視圖」可觀察雙邊液體的粒子振動與對流！';
      } else {
        badge.textContent = '準備就緒';
        badge.className = 'narrator-badge';
        text.textContent = s2.submode === 'solid-liquid'
          ? '點擊「投入杯中」或直接點擊上方固體，觀察固體放入液體後的溫度變化與熱對流。'
          : '調整外杯與內杯水量及初溫後，點擊「放入外杯中」或直接點擊上方內杯，觀察隔水熱平衡（不混合）。';
      }
    } else {
      // Scenario 3
      const s3 = state.s3;
      $('time-badge').textContent = `⏱ ${s3.time.toFixed(2)} / 5.00 分`;
      const btnHeat = $('btn-s3-heat');
      btnHeat.textContent = s3.finished ? '✔ 完成 5 分鐘' : (s3.heating ? '🧯 熄滅酒精燈' : '🔥 點燃酒精燈');
      btnHeat.classList.toggle('active-running', s3.heating);
      btnHeat.disabled = s3.finished;

      $('btn-clear-saved').classList.toggle('hidden', s3.savedCurves.length === 0);
      $('btn-chart-yaxis').textContent = s3.yAxisMode === 'deltaT' ? '縱軸：ΔT' : '縱軸：溫度 T';

      const b0 = s3.beakers[0];
      const b1 = s3.beakers[1];
      const dT0 = b0.temp - b0.initTemp;
      const dT1 = b1.temp - b1.initTemp;

      if (s3.beakerCount === 1) {
        metricsBox.innerHTML = `
          <div class="metric-item">
            <span class="metric-label">提供總熱量 H</span>
            <span class="metric-val hot">${Math.round(b0.heatAbsorbed)} cal</span>
            <span class="metric-sub">${s3.power} cal/分 × ${s3.time.toFixed(1)}分</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">${b0.label} 溫度</span>
            <span class="metric-val cold">${b0.temp.toFixed(1)} °C</span>
            <span class="metric-sub">初溫 ${b0.initTemp} °C</span>
          </div>
          <div class="metric-item highlight-eq">
            <span class="metric-label">上升溫度 ΔT</span>
            <span class="metric-val eq">+${dT0.toFixed(1)} °C</span>
            <span class="metric-sub">斜率 ${(dT0 / Math.max(0.01, s3.time)).toFixed(1)} °C/分</span>
          </div>
        `;
      } else {
        metricsBox.innerHTML = `
          <div class="metric-item">
            <span class="metric-label">各杯吸收熱量 H</span>
            <span class="metric-val hot">${Math.round(b0.heatAbsorbed)} cal</span>
            <span class="metric-sub">相同穩定熱源</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">杯1：${b0.label}</span>
            <span class="metric-val cold">+${dT0.toFixed(1)} °C</span>
            <span class="metric-sub">現溫 ${b0.temp.toFixed(1)} °C</span>
          </div>
          <div class="metric-item highlight-eq">
            <span class="metric-label">杯2：${b1.label}</span>
            <span class="metric-val eq">+${dT1.toFixed(1)} °C</span>
            <span class="metric-sub">現溫 ${b1.temp.toFixed(1)} °C</span>
          </div>
        `;
      }

      // 更新每分鐘數據紀錄表（僅在紀錄數變更時重繪 DOM）
      const hash = `${s3.beakerCount}-${b0.label}-${b0.records.length}-${b1.label}-${b1.records.length}`;
      if (hash !== lastTableHash) {
        lastTableHash = hash;
        let rowsHtml = '';
        for (let m = 0; m <= 5; m++) {
          const r0 = b0.records[m];
          const r1 = b1.records[m];
          rowsHtml += `<tr>
            <td>${m}</td>
            <td>${r0 ? r0.dT.toFixed(1) : '-'}</td>
            ${s3.beakerCount === 2 ? `<td>${r1 ? r1.dT.toFixed(1) : '-'}</td>` : ''}
          </tr>`;
        }
        $('s3-data-table').innerHTML = `
          <table class="exp-table">
            <thead>
              <tr>
                <th>時間(分)</th>
                <th>${b0.label} ΔT</th>
                ${s3.beakerCount === 2 ? `<th>${b1.label} ΔT</th>` : ''}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        `;
      }

      if (b0.isBoiling || (s3.beakerCount === 2 && b1.isBoiling)) {
        badge.textContent = '已達沸點';
        badge.className = 'narrator-badge eq';
        text.textContent = '液體已達沸點（100°C）開始沸騰！沸騰期間吸熱用於狀態變化，溫度維持不變。';
      } else if (!s3.stirring && s3.heating) {
        badge.textContent = '實驗提醒';
        badge.className = 'narrator-badge';
        text.textContent = '目前未開啟攪拌器！加熱過程中需持續上下攪拌，才能讓物質受熱均勻、溫度計讀數準確。';
      } else if (s3.finished) {
        badge.textContent = '紀錄完成';
        badge.className = 'narrator-badge eq';
        text.textContent = '已完成 5 分鐘加熱！可按「保留此曲線」後更改質量或物質種類，進行疊圖比較。';
      } else if (s3.heating) {
        badge.textContent = '穩定加熱中';
        badge.className = 'narrator-badge';
        text.textContent = '穩定熱源每分鐘提供相同熱量，觀察 ΔT–加熱時間圖的直線斜率變化！';
      } else {
        badge.textContent = '比熱探究';
        badge.className = 'narrator-badge';
        text.textContent = '選擇右側「假設 1～3」預設或自訂物質與質量，點擊「點燃酒精燈」開始 5 分鐘加熱紀錄。';
      }
    }
  }

  function bindChartInspector() {
    const chartCanvas = $('chart-canvas');
    if (!chartCanvas) return;
    let scrubbing = false;

    function pickAt(e) {
      const rect = chartCanvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const t = global.HeatChart.hitTestTime(px, py, state);
      if (t !== null) {
        state.inspectTime = t;
        updateDynamicUI();
      } else {
        state.inspectTime = null;
        updateDynamicUI();
      }
    }

    chartCanvas.addEventListener('pointerdown', (e) => {
      scrubbing = true;
      chartCanvas.setPointerCapture(e.pointerId);
      pickAt(e);
    });
    chartCanvas.addEventListener('pointermove', (e) => {
      if (!scrubbing) return;
      pickAt(e);
    });
    chartCanvas.addEventListener('pointerup', () => {
      scrubbing = false;
    });

    const exitBtn = $('btn-exit-snapshot');
    if (exitBtn) {
      exitBtn.addEventListener('click', () => {
        state.inspectTime = null;
        updateDynamicUI();
      });
    }
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.inspectTime !== null) {
        state.inspectTime = null;
        updateDynamicUI();
      }
    });
  }

  function bindCanvasDrag() {
    const canvas = $('sim-canvas');
    let dragStart = null;

    function getPointerPos(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    canvas.addEventListener('pointerdown', (e) => {
      const pos = getPointerPos(e);
      // 場景 2：點擊上方尚未投入的固體或內杯可個別放入
      if (state.scenario === 'mix-equilibrium') {
        if (state.s2.submode === 'solid-liquid') {
          const list = hitboxes.s2Solids || [];
          for (let i = 0; i < list.length; i++) {
            const box = list[i];
            const sol = state.s2.solids[box.idx];
            if (!sol.dropped && pos.x >= box.x && pos.x <= box.x + box.w && pos.y >= box.y && pos.y <= box.y + box.h) {
              sol.dropped = true;
              state.s2.started = true;
              state.s2.running = true;
              state.s2.paused = false;
              state.s2.reachedEq = false;
              state.s2.eqReachedAt = null;
              updateDynamicUI();
              return;
            }
          }
        } else {
          const list = hitboxes.s2InnerCups || [];
          for (let i = 0; i < list.length; i++) {
            const box = list[i];
            const cup = state.s2.cups[box.idx];
            if (!cup.dropped && pos.x >= box.x && pos.x <= box.x + box.w && pos.y >= box.y && pos.y <= box.y + box.h) {
              cup.dropped = true;
              state.s2.started = true;
              state.s2.running = true;
              state.s2.paused = false;
              state.s2.reachedEq = false;
              state.s2.eqReachedAt = null;
              updateDynamicUI();
              return;
            }
          }
        }
        return;
      }

      if (state.scenario !== 'solid-contact') return;
      const rA = hitboxes.s1BlockA;
      if (rA && pos.x >= rA.x && pos.x <= rA.x + rA.w && pos.y >= rA.y && pos.y <= rA.y + rA.h) {
        dragStart = {
          px: pos.x,
          py: pos.y,
          ox: state.s1.blockA.dragOffsetX,
          oy: state.s1.blockA.dragOffsetY
        };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!dragStart) {
        const pos = getPointerPos(e);
        if (state.scenario === 'solid-contact' && hitboxes.s1BlockA) {
          const rA = hitboxes.s1BlockA;
          const over = pos.x >= rA.x && pos.x <= rA.x + rA.w && pos.y >= rA.y && pos.y <= rA.y + rA.h;
          canvas.style.cursor = over ? 'grab' : 'default';
        } else if (state.scenario === 'mix-equilibrium') {
          if (state.s2.submode === 'solid-liquid') {
            const overSolid = (hitboxes.s2Solids || []).some((box) =>
              !state.s2.solids[box.idx].dropped &&
              pos.x >= box.x && pos.x <= box.x + box.w && pos.y >= box.y && pos.y <= box.y + box.h
            );
            canvas.style.cursor = overSolid ? 'pointer' : 'default';
          } else {
            const overCup = (hitboxes.s2InnerCups || []).some((box) =>
              !state.s2.cups[box.idx].dropped &&
              pos.x >= box.x && pos.x <= box.x + box.w && pos.y >= box.y && pos.y <= box.y + box.h
            );
            canvas.style.cursor = overCup ? 'pointer' : 'default';
          }
        } else {
          canvas.style.cursor = 'default';
        }
        return;
      }
      const pos = getPointerPos(e);
      const dx = pos.x - dragStart.px;
      const dy = pos.y - dragStart.py;
      if (state.s1.layout === 'vertical') {
        state.s1.blockA.dragOffsetY = Math.max(-40, Math.min(80, dragStart.oy + dy));
      } else {
        state.s1.blockA.dragOffsetX = Math.max(-40, Math.min(100, dragStart.ox + dx));
      }
    });

    canvas.addEventListener('pointerup', () => {
      if (!dragStart) return;
      const s1 = state.s1;
      const movedToward = s1.layout === 'vertical'
        ? s1.blockA.dragOffsetY > 28
        : s1.blockA.dragOffsetX > 32;
      const movedAway = s1.layout === 'vertical'
        ? s1.blockA.dragOffsetY < -18
        : s1.blockA.dragOffsetX < -18;

      if (!s1.isContact && movedToward) {
        s1.isContact = true;
        s1.running = true;
        s1.paused = false;
      } else if (s1.isContact && movedAway) {
        s1.isContact = false;
      }
      s1.blockA.dragOffsetX = 0;
      s1.blockA.dragOffsetY = 0;
      dragStart = null;
      canvas.style.cursor = 'default';
      updateDynamicUI();
    });
  }

  function init() {
    // 填入材質下拉選單
    populateSelect($('s1-a-mat'), SOLID_LIST, 'iron');
    populateSelect($('s1-b-mat'), SOLID_LIST, 'iron');
    populateSelect($('s2-liq-mat'), LIQUID_LIST, 'water');
    populateSelect($('s2-sol1-mat'), SOLID_LIST, 'steel');
    populateSelect($('s2-sol2-mat'), SOLID_LIST, 'iron');
    populateSelect($('s2-sol3-mat'), SOLID_LIST, 'copper');
    populateSelect($('s3-b1-mat'), EXP52_LIST, 'water');
    populateSelect($('s3-b2-mat'), EXP52_LIST, 'glycerol');

    // 場景切換
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchScenario(btn.dataset.scenario));
    });

    // 全域按鈕
    $('btn-view-mode').addEventListener('click', () => {
      state.viewMode = state.viewMode === 'macro' ? 'micro' : 'macro';
      const isMicro = state.viewMode === 'micro';
      $('btn-view-mode').classList.toggle('micro-active', isMicro);
      $('view-mode-label').textContent = isMicro ? '微觀粒子視圖' : '巨觀熱感視圖';
    });

    $('btn-reset').addEventListener('click', () => {
      if (state.scenario === 'solid-contact') resetS1();
      else if (state.scenario === 'mix-equilibrium') resetS2();
      else resetS3();
      updateDynamicUI();
    });

    $('btn-theme').addEventListener('click', () => {
      state.theme = state.theme === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', state.theme);
      $('theme-icon').textContent = state.theme === 'dark' ? '☀️' : '🌙';
      const skRoot = document.querySelector('.sk-root');
      if (skRoot) skRoot.classList.toggle('sk-light', state.theme === 'light');
    });

    $('btn-fullscreen').addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.();
      } else {
        document.exitFullscreen?.();
      }
    });

    $('btn-toggle-sidebar').addEventListener('click', () => {
      const sb = $('sidebar');
      sb.classList.toggle('collapsed');
      $('btn-toggle-sidebar').setAttribute('aria-expanded', !sb.classList.contains('collapsed'));
    });

    $('btn-help').addEventListener('click', () => $('help-modal').classList.remove('hidden'));
    $('btn-close-help').addEventListener('click', () => $('help-modal').classList.add('hidden'));
    $('help-modal').addEventListener('click', (e) => {
      if (e.target === $('help-modal')) $('help-modal').classList.add('hidden');
    });

    // 畫布上方視覺開關與倍速
    $('chk-heat-arrows').addEventListener('change', (e) => { state.showHeatArrows = e.target.checked; });
    $('chk-temp-labels').addEventListener('change', (e) => { state.showTempLabels = e.target.checked; });
    $('chk-stirrer').addEventListener('change', (e) => {
      state.s3.stirring = e.target.checked;
      updateDynamicUI();
    });

    document.querySelectorAll('.speed-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.speed = Number(btn.dataset.speed);
        setActiveButton('.speed-btn', (b) => Number(b.dataset.speed) === state.speed);
      });
    });

    // ========== S1 動作與參數 ==========
    $('btn-s1-contact').addEventListener('click', () => {
      if (global.HeatTasks && global.HeatTasks.isLocked()) return;
      state.inspectTime = null;
      state.s1.isContact = !state.s1.isContact;
      if (state.s1.isContact) {
        state.s1.running = true;
        state.s1.paused = false;
      }
      updateDynamicUI();
    });
    $('btn-s1-pause').addEventListener('click', () => {
      state.s1.paused = !state.s1.paused;
      updateDynamicUI();
    });
    $('btn-s1-reset').addEventListener('click', () => { resetS1(); updateDynamicUI(); });

    const bindS1Input = (id, fn) => {
      $(id).addEventListener('input', (e) => {
        fn(e.target.value);
        resetS1();
        syncControlsFromState();
        updateDynamicUI();
      });
    };
    bindS1Input('s1-a-mat', (v) => { state.s1.blockA.material = v; });
    bindS1Input('s1-a-mass', (v) => { state.s1.blockA.mass = Number(v); });
    bindS1Input('s1-a-temp', (v) => { state.s1.blockA.initTemp = Number(v); });
    bindS1Input('s1-b-mat', (v) => { state.s1.blockB.material = v; });
    bindS1Input('s1-b-mass', (v) => { state.s1.blockB.mass = Number(v); });
    bindS1Input('s1-b-temp', (v) => { state.s1.blockB.initTemp = Number(v); });

    $('s1-insulated').addEventListener('change', (e) => {
      state.s1.insulated = e.target.checked;
      resetS1();
      updateDynamicUI();
    });

    document.querySelectorAll('#s1-layout-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.s1.layout = btn.dataset.layout;
        syncControlsFromState();
      });
    });

    document.querySelectorAll('[data-s1-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.s1Preset;
        const s1 = state.s1;
        setActiveButton('[data-s1-preset]', (b) => b === btn);
        if (p === 'textbook') {
          Object.assign(s1.blockA, { material: 'iron', mass: 200, initTemp: 80 });
          Object.assign(s1.blockB, { material: 'iron', mass: 200, initTemp: 20 });
          s1.layout = 'vertical';
        } else if (p === 'same-mat-diff-mass') {
          Object.assign(s1.blockA, { material: 'aluminum', mass: 400, initTemp: 90 });
          Object.assign(s1.blockB, { material: 'aluminum', mass: 100, initTemp: 15 });
        } else if (p === 'diff-mat-same-mass') {
          Object.assign(s1.blockA, { material: 'copper', mass: 200, initTemp: 90 });
          Object.assign(s1.blockB, { material: 'aluminum', mass: 200, initTemp: 20 });
        } else if (p === 'iron-glass') {
          Object.assign(s1.blockA, { material: 'iron', mass: 200, initTemp: 85 });
          Object.assign(s1.blockB, { material: 'glass', mass: 200, initTemp: 15 });
        }
        resetS1();
        syncControlsFromState();
        updateDynamicUI();
      });
    });

    // ========== S2 動作與參數 ==========
    $('btn-s2-start').addEventListener('click', () => {
      if (global.HeatTasks && global.HeatTasks.isLocked()) return;
      state.inspectTime = null;
      state.s2.started = true;
      state.s2.running = true;
      state.s2.paused = false;
      state.s2.reachedEq = false;
      state.s2.eqReachedAt = null;
      if (state.s2.submode === 'solid-liquid') {
        for (let i = 0; i < state.s2.solidCount; i++) {
          state.s2.solids[i].dropped = true;
        }
      } else {
        for (let i = 1; i < state.s2.cupCount; i++) {
          state.s2.cups[i].dropped = true;
        }
      }
      updateDynamicUI();
    });
    $('btn-s2-pause').addEventListener('click', () => {
      state.s2.paused = !state.s2.paused;
      updateDynamicUI();
    });
    $('btn-s2-reset').addEventListener('click', () => { resetS2(); updateDynamicUI(); });

    document.querySelectorAll('#s2-submode-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.s2.submode = btn.dataset.submode;
        resetS2();
        syncControlsFromState();
        updateDynamicUI();
      });
    });

    document.querySelectorAll('#s2-solid-count-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.s2.solidCount = Number(btn.dataset.solids);
        resetS2();
        syncControlsFromState();
        updateDynamicUI();
      });
    });

    const bindS2Input = (id, fn) => {
      $(id).addEventListener('input', (e) => {
        fn(e.target.value);
        resetS2();
        syncControlsFromState();
        updateDynamicUI();
      });
    };
    bindS2Input('s2-liq-mat', (v) => { state.s2.liquid.material = v; });
    bindS2Input('s2-liq-mass', (v) => { state.s2.liquid.mass = Number(v); });
    bindS2Input('s2-liq-temp', (v) => { state.s2.liquid.initTemp = Number(v); });
    [0, 1, 2].forEach((idx) => {
      const n = idx + 1;
      bindS2Input(`s2-sol${n}-mat`, (v) => { state.s2.solids[idx].material = v; });
      bindS2Input(`s2-sol${n}-mass`, (v) => { state.s2.solids[idx].mass = Number(v); });
      bindS2Input(`s2-sol${n}-temp`, (v) => { state.s2.solids[idx].initTemp = Number(v); });
    });

    [0, 1, 2].forEach((idx) => {
      const n = idx + 1;
      bindS2Input(`s2-c${n}-m`, (v) => { state.s2.cups[idx].mass = Number(v); });
      bindS2Input(`s2-c${n}-t`, (v) => { state.s2.cups[idx].initTemp = Number(v); });
    });

    document.querySelectorAll('[data-s2-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveButton('[data-s2-preset]', (b) => b === btn);
        const p = btn.dataset.s2Preset;
        if (p === 'mungbean') {
          state.s2.solidCount = 1;
          Object.assign(state.s2.liquid, { material: 'water', mass: 250, initTemp: 85 });
          Object.assign(state.s2.solids[0], { material: 'steel', mass: 150, initTemp: 0 });
        } else if (p === 'three-ice') {
          state.s2.solidCount = 3;
          Object.assign(state.s2.liquid, { material: 'water', mass: 250, initTemp: 85 });
          Object.assign(state.s2.solids[0], { material: 'steel', mass: 100, initTemp: 0 });
          Object.assign(state.s2.solids[1], { material: 'steel', mass: 100, initTemp: 0 });
          Object.assign(state.s2.solids[2], { material: 'steel', mass: 100, initTemp: 0 });
        } else if (p === 'hot-cold-two') {
          state.s2.solidCount = 2;
          Object.assign(state.s2.liquid, { material: 'water', mass: 250, initTemp: 45 });
          Object.assign(state.s2.solids[0], { material: 'iron', mass: 200, initTemp: 95 });
          Object.assign(state.s2.solids[1], { material: 'aluminum', mass: 200, initTemp: 5 });
        } else if (p === 'three-metals') {
          state.s2.solidCount = 3;
          Object.assign(state.s2.liquid, { material: 'water', mass: 300, initTemp: 20 });
          Object.assign(state.s2.solids[0], { material: 'iron', mass: 150, initTemp: 100 });
          Object.assign(state.s2.solids[1], { material: 'aluminum', mass: 150, initTemp: 100 });
          Object.assign(state.s2.solids[2], { material: 'copper', mass: 150, initTemp: 100 });
        }
        resetS2();
        syncControlsFromState();
        updateDynamicUI();
      });
    });

    document.querySelectorAll('[data-s2m-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveButton('[data-s2m-preset]', (b) => b === btn);
        const p = btn.dataset.s2mPreset;
        if (p === 'three-bath') {
          state.s2.cupCount = 3;
          Object.assign(state.s2.cups[0], { mass: 225, initTemp: 80 });
          Object.assign(state.s2.cups[1], { mass: 50, initTemp: 10 });
          Object.assign(state.s2.cups[2], { mass: 50, initTemp: 20 });
        } else if (p === 'two-equal') {
          state.s2.cupCount = 2;
          Object.assign(state.s2.cups[0], { mass: 150, initTemp: 20 });
          Object.assign(state.s2.cups[1], { mass: 150, initTemp: 80 });
        } else if (p === 'two-cold-outer') {
          state.s2.cupCount = 2;
          Object.assign(state.s2.cups[0], { mass: 250, initTemp: 20 });
          Object.assign(state.s2.cups[1], { mass: 50, initTemp: 80 });
        } else if (p === 'two-hot-outer') {
          state.s2.cupCount = 2;
          Object.assign(state.s2.cups[0], { mass: 250, initTemp: 80 });
          Object.assign(state.s2.cups[1], { mass: 50, initTemp: 20 });
        }
        resetS2();
        syncControlsFromState();
        updateDynamicUI();
      });
    });

    // ========== S3 動作與參數 ==========
    $('btn-s3-heat').addEventListener('click', () => {
      if (global.HeatTasks && global.HeatTasks.isLocked()) return;
      state.inspectTime = null;
      state.s3.heating = !state.s3.heating;
      updateDynamicUI();
    });
    $('btn-s3-reset').addEventListener('click', () => { resetS3(); updateDynamicUI(); });

    const savedPalette = ['#ef4444', '#f59e0b', '#8b5cf6', '#ec4899'];
    $('btn-s3-save').addEventListener('click', () => {
      const s3 = state.s3;
      if (s3.history.length < 2) return;
      for (let i = 0; i < s3.beakerCount; i++) {
        const b = s3.beakers[i];
        const col = savedPalette[s3.savedCurves.length % savedPalette.length];
        s3.savedCurves.push({
          name: b.label,
          color: col,
          points: s3.history.map((pt) => ({
            t: pt.t,
            dT: i === 0 ? pt.dT0 : pt.dT1,
            temp: i === 0 ? pt.t0 : pt.t1
          }))
        });
      }
      if (s3.savedCurves.length > 4) {
        s3.savedCurves = s3.savedCurves.slice(-4);
      }
      if (global.HeatTasks) global.HeatTasks.notifyCurveSaved();
      updateDynamicUI();
    });

    $('btn-clear-saved').addEventListener('click', () => {
      state.s3.savedCurves = [];
      updateDynamicUI();
    });

    $('btn-chart-yaxis').addEventListener('click', () => {
      state.s3.yAxisMode = state.s3.yAxisMode === 'deltaT' ? 'temp' : 'deltaT';
      updateDynamicUI();
    });

    document.querySelectorAll('#s3-mode-seg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.s3.beakerCount = Number(btn.dataset.beakers);
        resetS3();
        syncControlsFromState();
        updateDynamicUI();
      });
    });

    const bindS3Input = (id, fn) => {
      $(id).addEventListener('input', (e) => {
        fn(e.target.value);
        resetS3();
        syncControlsFromState();
        updateDynamicUI();
      });
    };
    bindS3Input('s3-power', (v) => { state.s3.power = Number(v); });
    bindS3Input('s3-init-temp', (v) => { state.s3.initTemp = Number(v); });
    bindS3Input('s3-b1-mat', (v) => { state.s3.beakers[0].material = v; });
    bindS3Input('s3-b1-mass', (v) => { state.s3.beakers[0].mass = Number(v); });
    bindS3Input('s3-b2-mat', (v) => { state.s3.beakers[1].material = v; });
    bindS3Input('s3-b2-mass', (v) => { state.s3.beakers[1].mass = Number(v); });

    document.querySelectorAll('[data-s3-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setActiveButton('[data-s3-preset]', (b) => b === btn);
        const p = btn.dataset.s3Preset;
        const s3 = state.s3;
        s3.power = 500;
        s3.initTemp = 25;
        if (p === 'hyp1') {
          s3.beakerCount = 1;
          Object.assign(s3.beakers[0], { material: 'water', mass: 100 });
        } else if (p === 'hyp2') {
          s3.beakerCount = 2;
          Object.assign(s3.beakers[0], { material: 'water', mass: 100 });
          Object.assign(s3.beakers[1], { material: 'water', mass: 200 });
        } else if (p === 'hyp3') {
          s3.beakerCount = 2;
          Object.assign(s3.beakers[0], { material: 'water', mass: 100 });
          Object.assign(s3.beakers[1], { material: 'glycerol', mass: 100 });
        } else if (p === 'sand-water') {
          s3.beakerCount = 2;
          Object.assign(s3.beakers[0], { material: 'water', mass: 100 });
          Object.assign(s3.beakers[1], { material: 'sand', mass: 100 });
        }
        resetS3();
        syncControlsFromState();
        updateDynamicUI();
      });
    });

    bindCanvasDrag();
    bindChartInspector();
    syncControlsFromState();
    switchScenario('solid-contact');
    if (global.HeatTasks) {
      global.HeatTasks.init(() => {
        syncControlsFromState();
        updateDynamicUI();
      });
    }
  }

  global.HeatUI = { init, updateDynamicUI };
})(window);
