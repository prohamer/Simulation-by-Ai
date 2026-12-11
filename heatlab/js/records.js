/* ==========================================================================
   我的學習紀錄頁、共用 iPad 歸屬、壓縮換機碼（HT1.）與 PNG 學習證書
   ========================================================================== */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'heat-lab-records-v1';

  // 固定任務編號順序（新單元只能往後加，確保舊換機碼永遠有效）
  const TASK_CATALOG = [
    { idx: 0,  id: '1-1', group: '場景 1：固體接觸熱平衡', title: '1-1 熱會往哪裡流？' },
    { idx: 1,  id: '1-2', group: '場景 1：固體接觸熱平衡', title: '1-2 質量不同，平衡溫度偏向誰？' },
    { idx: 2,  id: '1-3', group: '場景 1：固體接觸熱平衡', title: '1-3 同質量不同材質，誰較難變溫？' },
    { idx: 3,  id: '1-4', group: '場景 1：固體接觸熱平衡', title: '1-4 微觀世界裡的熱平衡' },
    { idx: 4,  id: '2-1', group: '場景 2：固液接觸與液體混合', title: '2-1 不鏽鋼冰塊降溫任務' },
    { idx: 5,  id: '2-2', group: '場景 2：固液接觸與液體混合', title: '2-2 分批投入與熱滯後現象' },
    { idx: 6,  id: '2-3', group: '場景 2：固液接觸與液體混合', title: '2-3 調出剛剛好 60℃（例題 5-1）' },
    { idx: 7,  id: '3-1', group: '場景 3：實驗 5·2 比熱探究', title: '3-1 假設 1：加熱時間與 ΔT' },
    { idx: 8,  id: '3-2', group: '場景 3：實驗 5·2 比熱探究', title: '3-2 假設 2：質量對升溫的影響' },
    { idx: 9,  id: '3-3', group: '場景 3：實驗 5·2 比熱探究', title: '3-3 假設 3：不同物質的比熱差異' },
    { idx: 10, id: '3-4', group: '場景 3：實驗 5·2 比熱探究', title: '3-4 綜合應用：誰是升溫最快的物質？' }
  ];

  function pad2(n) { return String(n).padStart(2, '0'); }
  function formatDateTime(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m} 分 ${pad2(rem)} 秒`;
  }

  function fnv1aHash(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).toUpperCase().padStart(8, '0');
  }

  function toBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(b64) {
    const std = b64.replace(/-/g, '+').replace(/_/g, '/');
    const pad = std.length % 4 === 0 ? '' : '='.repeat(4 - (std.length % 4));
    const bin = atob(std + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return Object.assign({
            profile: { cls: '', seat: '', name: '' },
            studySec: 0,
            entries: [] // { id, attempts, firstAt, owner }
          }, parsed);
        }
      }
    } catch (e) {}
    return { profile: { cls: '', seat: '', name: '' }, studySec: 0, entries: [] };
  }

  function saveStore(store) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (e) {}
  }

  let store = loadStore();

  function ownerKeyOf(p) {
    const c = (p.cls || '').trim();
    const s = (p.seat || '').trim();
    const n = (p.name || '').trim();
    if (!c && !s && !n) return '';
    return `${c}|${s}|${n}`;
  }

  function currentOwner() {
    return ownerKeyOf(store.profile);
  }

  function getEntry(taskId) {
    const me = currentOwner();
    // 顯示屬於目前同學，或尚未填名時的無歸屬紀錄
    return store.entries.find((e) => e.id === taskId && (e.owner === me || e.owner === '')) || null;
  }

  function starSymbol(attempts) {
    if (!attempts || attempts <= 0) return '○';
    if (attempts === 1) return '★';
    if (attempts === 2) return '☆';
    return '●';
  }

  function starLabel(attempts) {
    if (!attempts || attempts <= 0) return '未完成';
    if (attempts === 1) return '★ 金星';
    if (attempts === 2) return '☆ 銀星';
    return '● 完成';
  }

  /**
   * 記錄任務過關（保留最佳星等＝最少嘗試次數）
   */
  function recordCompletion(taskId, attempts) {
    const me = currentOwner();
    const nowStr = formatDateTime(Date.now());
    const existing = store.entries.find((e) => e.id === taskId && (e.owner === me || e.owner === ''));
    if (existing) {
      if (attempts < existing.attempts) existing.attempts = attempts;
      if (!existing.owner && me) existing.owner = me;
    } else {
      store.entries.push({
        id: taskId,
        attempts: Math.max(1, attempts),
        firstAt: nowStr,
        owner: me
      });
    }
    saveStore(store);
  }

  function claimUnownedRecords() {
    const me = currentOwner();
    if (!me) return;
    store.entries.forEach((e) => {
      if (!e.owner) e.owner = me;
    });
    saveStore(store);
  }

  function addStudySeconds(sec) {
    store.studySec = (store.studySec || 0) + sec;
    saveStore(store);
  }

  function getStats() {
    let completed = 0, gold = 0, silver = 0;
    let latestAt = '';
    TASK_CATALOG.forEach((t) => {
      const e = getEntry(t.id);
      if (e) {
        completed++;
        if (e.attempts === 1) gold++;
        else if (e.attempts === 2) silver++;
        if (!latestAt || e.firstAt > latestAt) latestAt = e.firstAt;
      }
    });
    return {
      total: TASK_CATALOG.length,
      completed,
      gold,
      silver,
      latestAt,
      studySec: store.studySec || 0
    };
  }

  function computeVerifyCode(cls, name, seat, finishedAt, goldCount) {
    const payload = `HEAT-CERT-V1|${(cls || '').trim()}|${(name || '').trim()}|${(seat || '').trim()}|${(finishedAt || '').trim()}|${goldCount}`;
    return fnv1aHash(payload);
  }

  function generateTransferCode() {
    const p = store.profile;
    if (!p.cls.trim() || !p.seat.trim() || !p.name.trim()) {
      return { ok: false, msg: '請先填寫完整的「班級、座號、姓名」再產生換機碼。' };
    }
    claimUnownedRecords();
    const me = currentOwner();
    const compactRecs = [];
    TASK_CATALOG.forEach((t) => {
      const e = store.entries.find((x) => x.id === t.id && x.owner === me);
      if (e) compactRecs.push([t.idx, e.attempts, e.firstAt]);
    });
    const obj = {
      c: p.cls.trim(),
      s: p.seat.trim(),
      n: p.name.trim(),
      t: Math.floor(store.studySec || 0),
      r: compactRecs
    };
    const encoded = toBase64Url(JSON.stringify(obj));
    const check = fnv1aHash('HT1:' + encoded).slice(0, 6);
    const code = `HT1.${encoded}.${check}`;
    return { ok: true, code };
  }

  function applyTransferCode(rawCode) {
    const trimmed = (rawCode || '').trim();
    const parts = trimmed.split('.');
    if (parts.length !== 3 || parts[0] !== 'HT1') {
      return { ok: false, msg: '換機碼格式錯誤（必須以 HT1. 開頭）。' };
    }
    const expectedCheck = fnv1aHash('HT1:' + parts[1]).slice(0, 6);
    if (parts[2].toUpperCase() !== expectedCheck) {
      return { ok: false, msg: '換機碼檢查碼不符，可能有打錯或被修改過，已拒絕接續。' };
    }
    let data;
    try {
      data = JSON.parse(fromBase64Url(parts[1]));
    } catch (e) {
      return { ok: false, msg: '換機碼解碼失敗。' };
    }

    const incomingOwner = ownerKeyOf({ cls: data.c, seat: data.s, name: data.n });
    const me = currentOwner();
    if (me && me !== incomingOwner) {
      return { ok: false, msg: `這組換機碼屬於「${data.c} ${data.seat || data.s}號 ${data.n}」，與目前同學不符，不會接續。` };
    }

    // 若目前未填姓名則帶入
    if (!me) {
      store.profile = { cls: data.c || '', seat: data.s || '', name: data.n || '' };
    }
    store.studySec = Math.max(store.studySec || 0, Number(data.t) || 0);

    (data.r || []).forEach(([idx, att, firstAt]) => {
      const cat = TASK_CATALOG.find((x) => x.idx === idx);
      if (!cat) return;
      const exist = store.entries.find((e) => e.id === cat.id && e.owner === incomingOwner);
      if (exist) {
        if (att < exist.attempts) exist.attempts = att;
      } else {
        store.entries.push({ id: cat.id, attempts: att, firstAt: firstAt || formatDateTime(Date.now()), owner: incomingOwner });
      }
    });
    saveStore(store);
    return { ok: true, msg: `已成功接續「${data.c} ${data.s}號 ${data.n}」的學習紀錄！` };
  }

  function renderCertificateDataURL() {
    const stats = getStats();
    const p = store.profile;
    const finishedAt = stats.latestAt || formatDateTime(Date.now());
    const verifyCode = computeVerifyCode(p.cls, p.name, p.seat, finishedAt, stats.gold);

    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 680;
    const ctx = canvas.getContext('2d');

    // 背景與邊框
    const bg = ctx.createLinearGradient(0, 0, 1000, 680);
    bg.addColorStop(0, '#fffbeb');
    bg.addColorStop(1, '#fff7ed');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 1000, 680);

    ctx.strokeStyle = '#ea580c';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 24, 952, 632);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(38, 38, 924, 604);

    // 標題
    ctx.fillStyle = '#c2410c';
    ctx.font = '800 36px "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🔥 熱量、比熱與熱平衡實驗室 學習證書', 500, 108);

    ctx.fillStyle = '#475569';
    ctx.font = '600 18px "Noto Sans TC", sans-serif';
    ctx.fillText('國中自然科學第 5 章 5·2 互動探究任務全數完成證明', 500, 146);

    // 學生姓名資訊
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 28px "Noto Sans TC", sans-serif';
    ctx.fillText(`${p.cls}　${p.seat} 號　${p.name} 同學`, 500, 206);

    // 統計摘要列
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(80, 232, 840, 56, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 17px "Noto Sans TC", sans-serif';
    ctx.fillText(
      `完成進度：${stats.completed} / ${stats.total} 關　｜　★ 金星：${stats.gold}　｜　☆ 銀星：${stats.silver}　｜　學習時間：${formatDuration(stats.studySec)}`,
      500, 266
    );

    // 各關星等明細（兩欄排列）
    ctx.textAlign = 'left';
    ctx.font = '600 15.5px "Noto Sans TC", sans-serif';
    TASK_CATALOG.forEach((t, i) => {
      const col = i < 6 ? 0 : 1;
      const row = i < 6 ? i : i - 6;
      const x = col === 0 ? 95 : 530;
      const y = 332 + row * 38;
      const e = getEntry(t.id);
      const star = starLabel(e ? e.attempts : 0);
      ctx.fillStyle = e && e.attempts === 1 ? '#d97706' : '#059669';
      ctx.fillText(star, x, y);
      ctx.fillStyle = '#334155';
      ctx.fillText(t.title, x + 76, y);
    });

    // 底部完成時間與驗證碼
    ctx.strokeStyle = '#fed7aa';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(80, 566);
    ctx.lineTo(920, 566);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '600 15px "Noto Sans TC", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`完成時間：${finishedAt}`, 90, 606);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#c2410c';
    ctx.font = '800 16px "Noto Sans TC", monospace';
    ctx.fillText(`證書驗證碼：${verifyCode}`, 910, 606);

    return { dataUrl: canvas.toDataURL('image/png'), verifyCode, finishedAt };
  }

  function renderModal(onDataChanged) {
    const body = document.getElementById('records-modal-body');
    if (!body) return;
    const stats = getStats();
    const p = store.profile;

    let rowsHtml = '';
    TASK_CATALOG.forEach((t) => {
      const e = getEntry(t.id);
      rowsHtml += `<tr>
        <td>${t.id}</td>
        <td style="text-align:left">${t.title}</td>
        <td><strong>${starLabel(e ? e.attempts : 0)}</strong></td>
        <td>${e ? e.firstAt : '-'}</td>
      </tr>`;
    });

    const canCert = stats.completed === stats.total && p.cls.trim() && p.seat.trim() && p.name.trim();

    body.innerHTML = `
      <div class="rec-notice">
        ℹ️ 紀錄僅儲存在本機瀏覽器，不會上傳；清除瀏覽器資料會消失；換裝置請使用下方「換機碼」。
      </div>

      <div class="rec-grid">
        <div class="rec-input-group">
          <label for="rec-cls">班級</label>
          <input id="rec-cls" type="text" placeholder="例：801" value="${p.cls}" />
        </div>
        <div class="rec-input-group">
          <label for="rec-seat">座號</label>
          <input id="rec-seat" type="text" placeholder="例：12" value="${p.seat}" />
        </div>
        <div class="rec-input-group">
          <label for="rec-name">姓名</label>
          <input id="rec-name" type="text" placeholder="請輸入姓名" value="${p.name}" />
        </div>
      </div>

      <div class="rec-summary-bar">
        <span>完成：${stats.completed} / ${stats.total}</span>
        <span>★ 金星：${stats.gold}</span>
        <span>☆ 銀星：${stats.silver}</span>
        <span>⏱ 學習時間：${formatDuration(stats.studySec)}</span>
      </div>

      <div class="rec-section-title">
        <span>各關卡星等紀錄</span>
        <button id="btn-rec-clear-me" class="mini-pill danger" type="button">清除目前紀錄</button>
      </div>
      <div class="data-table-wrap">
        <table class="exp-table">
          <thead>
            <tr><th>代號</th><th>任務名稱</th><th>星等</th><th>首次完成時間</th></tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>

      <div class="rec-section-title">
        <span>🏆 學習證書（全數完成即可領取）</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <button id="btn-gen-cert" class="primary-pill" type="button" ${canCert ? '' : 'disabled'}>
          ${canCert ? '🎖️ 產生 PNG 學習證書' : '完成全部 11 關並填寫姓名後解鎖'}
        </button>
        <button id="btn-dl-cert" class="secondary-pill hidden" type="button">⬇️ 下載 PNG</button>
      </div>
      <div id="cert-preview-area" class="cert-preview-wrap"></div>

      <div class="rec-section-title"><span>🔄 換機碼（跨裝置接續進度）</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
        <button id="btn-gen-code" class="secondary-pill" type="button">📤 產生並複製換機碼</button>
        <button id="btn-apply-code" class="secondary-pill" type="button">📥 貼上換機碼接續</button>
      </div>
      <textarea id="rec-code-input" class="rec-code-area" rows="2" style="width:100%;" placeholder="在此貼上換機碼（HT1....）或按上方產生"></textarea>
      <div id="rec-code-msg" style="font-size:12px;margin-top:4px;font-weight:600;"></div>

      <details style="margin-top:12px;">
        <summary style="cursor:pointer;font-weight:700;font-size:12.5px;color:var(--text-secondary);">👩‍🏫 老師專用：核對證書驗證碼 / 清除共用裝置紀錄</summary>
        <div style="margin-top:8px;padding:10px;border:1px solid var(--border-subtle);border-radius:8px;display:flex;flex-direction:column;gap:6px;">
          <div class="rec-grid">
            <input id="v-cls" placeholder="班級" />
            <input id="v-seat" placeholder="座號" />
            <input id="v-name" placeholder="姓名" />
          </div>
          <div class="rec-grid">
            <input id="v-time" placeholder="完成時間 YYYY/MM/DD HH:MM:SS" />
            <input id="v-gold" type="number" placeholder="金星數" />
            <input id="v-code" placeholder="8碼驗證碼" />
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <button id="btn-verify-cert" class="mini-pill" type="button">✔ 核對證書</button>
            <span id="v-result" style="font-size:12px;font-weight:700;"></span>
            <button id="btn-clear-device" class="mini-pill danger" type="button">🧹 清除這台裝置全部紀錄</button>
          </div>
        </div>
      </details>
    `;

    // 綁定輸入框（即時儲存並更新證書按鈕狀態，不重繪整個彈窗避免打斷輸入與點擊）
    ['cls', 'seat', 'name'].forEach((k) => {
      const inp = document.getElementById(`rec-${k}`);
      const syncProfile = (e) => {
        store.profile[k] = e.target.value.trim();
        saveStore(store);
        const stNow = getStats();
        const ready = stNow.completed === stNow.total && store.profile.cls && store.profile.seat && store.profile.name;
        const certBtn = document.getElementById('btn-gen-cert');
        if (certBtn) {
          certBtn.disabled = !ready;
          certBtn.textContent = ready ? '🎖️ 產生 PNG 學習證書' : '完成全部 11 關並填寫姓名後解鎖';
        }
        onDataChanged && onDataChanged();
      };
      inp.addEventListener('input', syncProfile);
      inp.addEventListener('change', syncProfile);
    });

    document.getElementById('btn-rec-clear-me').addEventListener('click', () => {
      if (!confirm('確定要清除目前這位同學在本裝置上的任務紀錄嗎？')) return;
      const me = currentOwner();
      store.entries = store.entries.filter((e) => e.owner !== me && e.owner !== '');
      saveStore(store);
      renderModal(onDataChanged);
      onDataChanged && onDataChanged();
    });

    document.getElementById('btn-gen-cert').addEventListener('click', () => {
      claimUnownedRecords();
      const { dataUrl } = renderCertificateDataURL();
      const wrap = document.getElementById('cert-preview-area');
      wrap.innerHTML = `<img class="cert-preview-img" src="${dataUrl}" alt="學習證書" /><div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">iPad 可長按圖片加入照片；電腦可按上方「下載 PNG」</div>`;
      const dlBtn = document.getElementById('btn-dl-cert');
      dlBtn.classList.remove('hidden');
      dlBtn.onclick = () => {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `溫度與熱學習證書_${store.profile.cls}_${store.profile.seat}_${store.profile.name}.png`;
        a.click();
      };
    });

    document.getElementById('btn-gen-code').addEventListener('click', () => {
      const res = generateTransferCode();
      const msgEl = document.getElementById('rec-code-msg');
      if (!res.ok) {
        msgEl.style.color = 'var(--hot-color)';
        msgEl.textContent = res.msg;
        return;
      }
      document.getElementById('rec-code-input').value = res.code;
      navigator.clipboard?.writeText(res.code).catch(() => {});
      msgEl.style.color = 'var(--eq-color)';
      msgEl.textContent = '✔ 已產生並複製換機碼！可透過 AirDrop 或 Classroom 傳到另一台裝置。';
    });

    document.getElementById('btn-apply-code').addEventListener('click', () => {
      const raw = document.getElementById('rec-code-input').value;
      const res = applyTransferCode(raw);
      const msgEl = document.getElementById('rec-code-msg');
      msgEl.style.color = res.ok ? 'var(--eq-color)' : 'var(--hot-color)';
      msgEl.textContent = res.msg;
      if (res.ok) {
        renderModal(onDataChanged);
        onDataChanged && onDataChanged();
      }
    });

    document.getElementById('btn-verify-cert').addEventListener('click', () => {
      const expected = computeVerifyCode(
        document.getElementById('v-cls').value,
        document.getElementById('v-name').value,
        document.getElementById('v-seat').value,
        document.getElementById('v-time').value,
        Number(document.getElementById('v-gold').value)
      );
      const input = (document.getElementById('v-code').value || '').trim().toUpperCase();
      const out = document.getElementById('v-result');
      if (input && input === expected) {
        out.style.color = 'var(--eq-color)';
        out.textContent = '✔ 驗證通過（證書內容正確無篡改）';
      } else {
        out.style.color = 'var(--hot-color)';
        out.textContent = '✘ 驗證不符（資料有誤或已被修改）';
      }
    });

    document.getElementById('btn-clear-device').addEventListener('click', () => {
      if (!confirm('確定要清除這台裝置上所有同學的任務紀錄？（換班上課用）')) return;
      store = { profile: { cls: '', seat: '', name: '' }, studySec: 0, entries: [] };
      saveStore(store);
      renderModal(onDataChanged);
      onDataChanged && onDataChanged();
    });
  }

  global.HeatRecords = {
    TASK_CATALOG,
    getEntry,
    starSymbol,
    recordCompletion,
    addStudySeconds,
    getStats,
    generateTransferCode,
    applyTransferCode,
    computeVerifyCode,
    renderModal
  };
})(window);
