/**
 * TTSController：天文文字資料語音導覽引擎
 * 支援：
 * 1. 主引擎：Microsoft Edge TTS 神經語音（優先透過本機 /api/edge-tts 或瀏覽器直連 Edge Neural WebSocket / Edge Online 自然語音）
 * 2. 備用引擎：瀏覽器內建 Web Speech API (`window.speechSynthesis`)，於靜態託管（如 GitHub Pages 跨網域受限）或離線環境自動無縫接手
 * 3. 語音角色與「語音聲調切換（沉穩低音 / 自然標準 / 親切清亮 / 活潑高音 + 自訂聲調 Hz 與語速微調）」完整儲存於 localStorage
 */

const TTS_STORAGE_KEY = 'cosmos_simulator_tts_v1';
const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';

export const EDGE_VOICES = [
  { id: 'zh-TW-HsiaoChenNeural', label: '曉臻（台灣女聲 · 溫柔清晰）', lang: 'zh-TW', gender: 'F' },
  { id: 'zh-TW-YunJheNeural', label: '雲哲（台灣男聲 · 沉穩知性）', lang: 'zh-TW', gender: 'M' },
  { id: 'zh-TW-HsiaoYuNeural', label: '曉雨（台灣女聲 · 輕快自然）', lang: 'zh-TW', gender: 'F' },
  { id: 'zh-CN-XiaoxiaoNeural', label: '曉曉（溫暖女聲 · 故事導覽）', lang: 'zh-CN', gender: 'F' },
  { id: 'zh-CN-YunxiNeural', label: '雲希（陽光男聲 · 科普解說）', lang: 'zh-CN', gender: 'M' },
];

export const TONE_PRESETS = [
  { id: 'deep', label: '沉穩低音（天文紀錄片風）', pitchHz: -18, ratePct: -6 },
  { id: 'natural', label: '自然標準（預設教學聲調）', pitchHz: 0, ratePct: 0 },
  { id: 'bright', label: '親切清亮（清晰導覽風）', pitchHz: 12, ratePct: 4 },
  { id: 'lively', label: '活潑高音（輕快故事風）', pitchHz: 22, ratePct: 8 },
];

export class TTSController {
  constructor({ onToast, onStateChange } = {}) {
    this.onToast = onToast;
    this.onStateChange = onStateChange;

    const saved = this.#loadSettings();
    this.enginePref = saved.enginePref || 'auto'; // 'auto' (Edge TTS 優先 + Web Speech 備用) | 'webspeech'
    this.voiceId = saved.voiceId || 'zh-TW-HsiaoChenNeural';
    this.tonePreset = saved.tonePreset || 'natural';
    this.pitchHz = typeof saved.pitchHz === 'number' ? saved.pitchHz : 0; // -30 ~ +30 Hz
    this.ratePct = typeof saved.ratePct === 'number' ? saved.ratePct : 0; // -30 ~ +40 %
    this.autoReadCard = Boolean(saved.autoReadCard);

    this.localApiAvailable = false;
    this.isSpeaking = false;
    this.activeEngineName = '待命';
    this.audioEl = null;
    this.audioUrl = null;
    this._currentReqId = 0;

    this.#probeLocalEdgeApi();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      // 預熱瀏覽器語音列表
      window.speechSynthesis.getVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        window.speechSynthesis.getVoices();
      });
    }
  }

  #loadSettings() {
    try {
      const raw = localStorage.getItem(TTS_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  saveSettings() {
    try {
      localStorage.setItem(
        TTS_STORAGE_KEY,
        JSON.stringify({
          enginePref: this.enginePref,
          voiceId: this.voiceId,
          tonePreset: this.tonePreset,
          pitchHz: this.pitchHz,
          ratePct: this.ratePct,
          autoReadCard: this.autoReadCard,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }

  async #probeLocalEdgeApi() {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1200);
      const res = await fetch('./api/edge-tts/status', { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        this.localApiAvailable = Boolean(data.available);
      }
    } catch {
      this.localApiAvailable = false;
    }
    this.#notifyState();
  }

  setTonePreset(presetId) {
    const found = TONE_PRESETS.find((t) => t.id === presetId);
    if (!found) return;
    this.tonePreset = found.id;
    this.pitchHz = found.pitchHz;
    this.ratePct = found.ratePct;
    this.saveSettings();
  }

  setCustomPitchAndRate(pitchHz, ratePct) {
    this.pitchHz = Math.max(-30, Math.min(30, Math.round(pitchHz)));
    this.ratePct = Math.max(-30, Math.min(40, Math.round(ratePct)));
    const matching = TONE_PRESETS.find(
      (t) => t.pitchHz === this.pitchHz && t.ratePct === this.ratePct
    );
    this.tonePreset = matching ? matching.id : 'custom';
    this.saveSettings();
  }

  #formatHz(val) {
    const n = Math.round(val);
    return `${n >= 0 ? '+' : ''}${n}Hz`;
  }

  #formatPct(val) {
    const n = Math.round(val);
    return `${n >= 0 ? '+' : ''}${n}%`;
  }

  /**
   * 清理裝飾符號與排版字元，使天文科普朗讀自然流暢
   */
  static cleanTextForSpeech(rawText) {
    return String(rawText || '')
      .replace(/[✦🔪📏🚀🔭🌌🕸️✨🪐🌍🌙☀📍⚖️📤📥🔖⏸▶✕]/g, '')
      .replace(/\bAU\b/g, '天文單位')
      .replace(/°C/g, '攝氏度')
      .replace(/\bkg\b/gi, '公斤')
      .replace(/\bkm\b/gi, '公里')
      .replace(/\bmm\b/gi, '公釐')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * 停止目前進行中的語音播放
   */
  stop() {
    this._currentReqId++;
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.audioUrl) {
      URL.revokeObjectURL(this.audioUrl);
      this.audioUrl = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    this.isSpeaking = false;
    this.#notifyState();
  }

  /**
   * 切換朗讀 / 停止
   */
  async toggleSpeak(text) {
    if (this.isSpeaking) {
      this.stop();
      return false;
    }
    return await this.speak(text);
  }

  /**
   * 朗讀指定文字：優先嘗試 Edge TTS（本機 API -> 直連 Edge Neural WS），失敗時自動無縫切換 Web Speech API
   */
  async speak(rawText) {
    const cleanText = TTSController.cleanTextForSpeech(rawText);
    if (!cleanText) return false;

    this.stop();
    const reqId = ++this._currentReqId;
    this.isSpeaking = true;
    this.#notifyState();

    if (this.enginePref !== 'webspeech') {
      // 1. 優先使用本機 Python edge-tts API 端點 (/api/edge-tts)
      if (this.localApiAvailable) {
        const ok = await this.#speakViaLocalEdgeApi(cleanText, reqId);
        if (ok || reqId !== this._currentReqId) return ok;
      }

      // 2. 若在純靜態環境（例如 GitHub Pages），嘗試直連 Edge Neural WebSocket
      const wsOk = await this.#speakViaDirectEdgeWebSocket(cleanText, reqId);
      if (wsOk || reqId !== this._currentReqId) return wsOk;
    }

    // 3. 自動無縫降級至 Web Speech API（優先選用瀏覽器內的 Microsoft Online Natural 語音或台灣中文語音）
    return this.#speakViaWebSpeech(cleanText, reqId);
  }

  async #speakViaLocalEdgeApi(text, reqId) {
    try {
      const res = await fetch('./api/edge-tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voice: this.voiceId,
          pitch: this.#formatHz(this.pitchHz),
          rate: this.#formatPct(this.ratePct),
        }),
      });
      if (!res.ok) return false;
      const blob = await res.blob();
      if (reqId !== this._currentReqId || blob.size < 128) return false;
      return await this.#playAudioBlob(blob, reqId, 'Edge TTS Neural');
    } catch {
      return false;
    }
  }

  async #generateSecMsGec() {
    // 計算 Edge ReadAloud Sec-MS-GEC 驗證雜湊 (SHA-256)
    const WIN_EPOCH = 11644473600;
    let ticks = Math.floor(Date.now() / 1000) + WIN_EPOCH;
    ticks -= ticks % 300;
    ticks *= 1e7;
    const strToHash = `${ticks.toFixed(0)}${TRUSTED_CLIENT_TOKEN}`;
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(strToHash));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase();
  }

  async #speakViaDirectEdgeWebSocket(text, reqId) {
    if (typeof WebSocket === 'undefined' || !crypto?.subtle) return false;

    try {
      const secMsGec = await this.#generateSecMsGec();
      const connectId = crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : `${Date.now()}abcdef`;
      const wsUrl =
        `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1` +
        `?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${secMsGec}&Sec-MS-GEC-Version=1-130.0.2849.68&ConnectionId=${connectId}`;

      const blob = await new Promise((resolve) => {
        let settled = false;
        const audioParts = [];
        const ws = new WebSocket(wsUrl);
        ws.binaryType = 'arraybuffer';

        const finish = (result) => {
          if (settled) return;
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          resolve(result);
        };

        const timeout = setTimeout(() => finish(null), 2600);

        ws.onopen = () => {
          clearTimeout(timeout);
          const cfgMsg =
            `Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
            JSON.stringify({
              context: {
                synthesis: {
                  audio: {
                    metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                    outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
                  },
                },
              },
            });
          ws.send(cfgMsg);

          const escaped = text
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          const voiceMeta = EDGE_VOICES.find((v) => v.id === this.voiceId) || EDGE_VOICES[0];
          const ssml =
            `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${voiceMeta.lang}'>` +
            `<voice name='${this.voiceId}'>` +
            `<prosody pitch='${this.#formatHz(this.pitchHz)}' rate='${this.#formatPct(this.ratePct)}'>${escaped}</prosody>` +
            `</voice></speak>`;
          const ssmlMsg =
            `X-RequestId:${connectId}\r\nContent-Type:application/ssml+xml\r\nPath:ssml\r\n\r\n` + ssml;
          ws.send(ssmlMsg);
        };

        ws.onmessage = (ev) => {
          if (typeof ev.data === 'string') {
            if (ev.data.includes('Path:turn.end')) {
              finish(audioParts.length > 0 ? new Blob(audioParts, { type: 'audio/mpeg' }) : null);
            }
          } else if (ev.data instanceof ArrayBuffer) {
            const view = new DataView(ev.data);
            if (ev.data.byteLength > 2) {
              const headerLen = view.getUint16(0, false);
              if (ev.data.byteLength > 2 + headerLen) {
                audioParts.push(ev.data.slice(2 + headerLen));
              }
            }
          }
        };

        ws.onerror = () => {
          clearTimeout(timeout);
          finish(null);
        };
        ws.onclose = () => {
          clearTimeout(timeout);
          finish(audioParts.length > 0 ? new Blob(audioParts, { type: 'audio/mpeg' }) : null);
        };
      });

      if (!blob || reqId !== this._currentReqId || blob.size < 128) return false;
      return await this.#playAudioBlob(blob, reqId, 'Edge TTS (WebSocket)');
    } catch {
      return false;
    }
  }

  #playAudioBlob(blob, reqId, engineLabel) {
    return new Promise((resolve) => {
      if (reqId !== this._currentReqId) {
        resolve(false);
        return;
      }
      this.audioUrl = URL.createObjectURL(blob);
      const audio = new Audio(this.audioUrl);
      this.audioEl = audio;
      this.activeEngineName = engineLabel;
      this.#notifyState();

      audio.onended = () => {
        if (reqId === this._currentReqId) {
          this.isSpeaking = false;
          this.#notifyState();
        }
        resolve(true);
      };
      audio.onerror = () => {
        resolve(false);
      };
      audio.play().catch(() => {
        resolve(false);
      });
    });
  }

  #speakViaWebSpeech(text, reqId) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.isSpeaking = false;
      this.#notifyState();
      this.onToast?.('此瀏覽器不支援語音合成功能');
      return false;
    }

    const synth = window.speechSynthesis;
    synth.cancel();

    const utter = new SpeechSynthesisUtterance(text);
    const voiceMeta = EDGE_VOICES.find((v) => v.id === this.voiceId) || EDGE_VOICES[0];
    utter.lang = voiceMeta.lang;

    // 將 Hz (-30 ~ +30) 與語速百分比 (-30% ~ +40%) 對應至 Web Speech API pitch (0.55 ~ 1.45) 與 rate (0.7 ~ 1.4)
    utter.pitch = Math.max(0.5, Math.min(1.6, 1.0 + this.pitchHz / 55));
    utter.rate = Math.max(0.65, Math.min(1.5, 1.0 + this.ratePct / 100));

    // 智慧匹配最佳語音（若在 Edge 瀏覽器，優先選取對應的 Microsoft Online Natural 語音！）
    const voices = synth.getVoices() || [];
    const shortName = this.voiceId.split('-').pop()?.replace('Neural', '') || '';
    let matched =
      voices.find((v) => shortName && v.name.includes(shortName)) ||
      voices.find((v) => v.name.includes('Microsoft') && v.name.includes('Natural') && v.lang.startsWith('zh-TW')) ||
      voices.find((v) => v.lang === voiceMeta.lang) ||
      voices.find((v) => v.lang.startsWith('zh'));

    if (matched) {
      utter.voice = matched;
    }

    const isEdgeNatural = Boolean(matched?.name?.includes('Natural'));
    this.activeEngineName = isEdgeNatural ? 'Edge Natural (內建)' : 'Web Speech API (備用)';
    this.#notifyState();

    utter.onend = () => {
      if (reqId === this._currentReqId) {
        this.isSpeaking = false;
        this.#notifyState();
      }
    };
    utter.onerror = () => {
      if (reqId === this._currentReqId) {
        this.isSpeaking = false;
        this.#notifyState();
      }
    };

    synth.speak(utter);
    return true;
  }

  #notifyState() {
    this.onStateChange?.({
      isSpeaking: this.isSpeaking,
      activeEngineName: this.activeEngineName,
      localApiAvailable: this.localApiAvailable,
    });
  }
}
