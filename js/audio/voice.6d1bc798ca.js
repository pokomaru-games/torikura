// tric crac js/audio/voice.js — 日本語女性アナウンスボイス・優先順位制御・複数ダウン対応
'use strict';
const VOICE = {
  enabled: true,         // 一括無効化フラグ
  vol: 0.65,             // ボイス基準音量(実機確認後に調整可能)
  playSeWithVoice: false, // VOICE ON のときは、対応する既存 SE(cd/go/end/tick)を鳴らさない(ボイスだけ)
  stopOnReveal: false,   // 勝敗公開(stageReveal)時に再生中の FINISH ボイスを止めるか
  stopFade: 0.04,        // 中断時の短いフェードアウト(秒)
  maxDelayMs: 350,       // 非同期読み込みが遅れすぎた場合にズレ再生を避ける上限(ms)
  trackVol: {
    play_start: 1.00,
    play_rule: 1.00,
    ready: 1.00,
    3: 1.00,
    2: 1.00,
    1: 1.00,
    go: 1.00,
    hurry_up: 1.00,
    finish: 1.00,
    down_other: 1.00,
    down: 1.00,
    location: 1.00, // 2026-12-14 ロケ地紹介の男性実況(キー 'loc:<ステージID>')
  },
};

// 優先順位: 試合終了(40) > 残り11秒(30) > 開始/終盤カウントダウン(25) > ダウン(20) > ロケ地紹介(15) > メニュー操作(10)
function isLocationVoiceKey(key) { return typeof key === 'string' && key.startsWith('loc:'); }
function voicePriorityOf(key) {
  if (key === 'finish') return 40;
  if (key === 'hurry_up') return 30;
  if (key === 'ready' || key === '3' || key === '2' || key === '1' || key === 'go') return 25;
  if (key === 'down_other' || (typeof key === 'string' && key.startsWith('down:'))) return 20;
  if (isLocationVoiceKey(key)) return 15;
  if (key === 'play_start' || key === 'play_rule') return 10;
  return 10;
}
function isCountdownVoiceKey(key) {
  return key === 'ready' || key === '3' || key === '2' || key === '1' || key === 'go';
}
function isDownVoiceKey(key) {
  return key === 'down_other' || (typeof key === 'string' && key.startsWith('down:'));
}
// 2026-12-25 キャラクター別ダウン音声の候補(ASSETS.voice.downByChar の値は文字列=1本、または配列=複数)
function voiceDownUrls(ch) {
  const d = ASSETS.voice && ASSETS.voice.downByChar && ASSETS.voice.downByChar[ch];
  return (Array.isArray(d) ? d : [d]).filter(u => typeof u === 'string' && u);
}
// ダウン音声選択専用の独立乱数(ゲームの S.rng / st.itemRng / Math.random に一切触れない)
let voicePickSeed = (Date.now() ^ 0x5bd1e995) >>> 0;
function voicePickRandom() {
  voicePickSeed = (voicePickSeed + 0x6d2b79f5) >>> 0;
  let x = voicePickSeed;
  x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
const voiceDownLast = new Map(); // キャラID -> 直前に流した URL
// 再生する URL。ダウン音声が複数あるときは、読み込み済みを優先し、直前と同じものを避けて1つ選ぶ(失敗した音声は候補から外す)
// 2026-12-26 発生確率(ASSETS.voice.downRates)を設定したキャラは、設定どおりの割合にするため、直前と同じものも避けない。0% は選ばない
function voicePickUrl(key) {
  if (typeof key !== 'string' || !key.startsWith('down:')) return voiceUrl(key);
  const ch = key.slice(5), all = voiceDownUrls(ch);
  if (all.length < 2) return all[0] || null;
  const rates = charRates((ASSETS.voice.downRates || {})[ch], all.length);
  if (rates) {
    const on = all.filter((_, i) => rates[i] > 0), rdy = on.filter(u => voiceCache.get(u) && voiceCache.get(u).buf), live = on.filter(u => !voiceFailed.has(u));
    const items = rdy.length ? rdy : live.length ? live : on, url = charRatePick({ items, rates: items.map(u => rates[all.indexOf(u)]) }, voicePickRandom());
    voiceDownLast.set(ch, url);
    return url;
  }
  const ready = all.filter(u => voiceCache.get(u) && voiceCache.get(u).buf), alive = all.filter(u => !voiceFailed.has(u));
  let c = ready.length ? ready : alive.length ? alive : all;
  if (c.length > 1) c = c.filter(u => u !== voiceDownLast.get(ch));
  const url = c[Math.floor(voicePickRandom() * c.length)];
  voiceDownLast.set(ch, url);
  return url;
}
function voiceUrl(key) {
  const v = ASSETS.voice;
  if (!v || !key) return null;
  if (typeof key === 'string' && key.startsWith('down:')) {
    return voiceDownUrls(key.slice(5))[0] || null; // 有無の判定用の代表(1本目)。再生する1本は voicePickUrl が選ぶ
  }
  if (isLocationVoiceKey(key)) { const id = key.slice(4); return (v.location && v.location[id]) || null; } // 2026-12-14 ロケ地紹介(試合前の読み込みで準備。voiceAllUrls には含めない)
  return typeof v[key] === 'string' ? v[key] : null;
}
function voiceAllUrls() {
  const v = ASSETS.voice || {};
  const urls = [];
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === 'string') urls.push(val);
    else if (k === 'downByChar' && val && typeof val === 'object') {
      for (const ch of Object.keys(val)) urls.push(...voiceDownUrls(ch));
    }
  }
  return urls;
}

const voiceFailed = new Set(); // 読み込み・デコードに失敗した URL(対応 SE があれば代わりに鳴らす)
const voiceCache = new Map();  // url -> { buf, loading, promise, loadId }
let voiceSeq = 0, voiceMatchId = 0, voiceActive = null, voicePending = null;
// 複数ダウン対応: 一連のダウンアナウンスにつき down_other を最大 1 回のみ連結再生
let voiceDownState = { active: false, queuedOther: false, playedOther: false, seq: 0 };
let voiceCueLog = [];

function voiceResetDownState() {
  voiceDownState = { active: false, queuedOther: false, playedOther: false, seq: 0 };
}
function voiceIsOn() {
  return !!(VOICE.enabled && OPTIONS.voice === 'on' && !OPTIONS.voiceMuted && OPTIONS.voiceVolume > 0);
}
function voiceShouldPlaySe() {
  return !!(VOICE.playSeWithVoice || !voiceIsOn());
}
function voiceVolFor(key) {
  const k = (typeof key === 'string' && key.startsWith('down:')) ? 'down' : isLocationVoiceKey(key) ? 'location' : key;
  return VOICE.vol * (VOICE.trackVol[k] ?? 1);
}
let voiceLoadSeq = 0;
function voiceLoadUrl(url) {
  if (!url || !actx) return Promise.resolve(null);
  let e = voiceCache.get(url);
  if (e && e.buf) return Promise.resolve(e);
  if (e && e.promise) return e.promise;
  if (!e) { e = { buf: null, loading: false, promise: null, loadId: 0 }; voiceCache.set(url, e); }
  const ctx = actx;
  const loadId = ++voiceLoadSeq;
  e.loading = true; e.loadId = loadId;
  let p = null;
  const isCurrent = () => voiceCache.get(url) === e && e.loadId === loadId && e.promise === p;
  p = fetch(url)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(ab => {
      if (!isCurrent()) return null;
      if (!ctx || ctx.state === 'closed' || actx !== ctx) throw new Error('AudioContext closed');
      return ctx.decodeAudioData(ab);
    })
    .then(b => {
      if (!isCurrent()) return null;
      if (!b || !ctx || ctx.state === 'closed' || actx !== ctx) throw new Error('AudioContext closed');
      e.buf = b; e.loading = false; e.promise = null;
      voiceFailed.delete(url);
      return e;
    })
    .catch(() => {
      if (!isCurrent()) return null;
      e.loading = false; e.promise = null;
      if (!e.buf) { voiceCache.delete(url); voiceFailed.add(url); }
      return null;
    });
  e.promise = p;
  return p;
}
function voiceBattleUrls(charIds = []) {
  const keys = ['ready', '3', '2', '1', 'go', 'hurry_up', 'finish', 'down_other'];
  const urls = [];
  for (const k of keys) {
    const u = voiceUrl(k);
    if (u) urls.push(u);
  }
  const seen = new Set();
  for (const ch of charIds) {
    if (!ch || seen.has(ch)) continue;
    seen.add(ch);
    urls.push(...voiceDownUrls(ch));
  }
  return urls;
}
function voiceMissingBattleUrls(charIds = []) {
  return voiceBattleUrls(charIds).filter(u => !(voiceCache.get(u) && voiceCache.get(u).buf));
}
function voicePreloadAll() {
  if (!voiceIsOn() || !actx || isLabOpen()) return;
  for (const url of voiceAllUrls()) if (url) voiceLoadUrl(url);
}
function voiceDisconnect(rec) {
  if (!rec) return;
  try { rec.src.onended = null; } catch (_) {}
  try { rec.src.disconnect(); } catch (_) {}
  try { rec.gain.disconnect(); } catch (_) {}
}
function voiceStopActive(clearDown = true) {
  const rec = voiceActive;
  voiceActive = null;
  voicePending = null;
  if (clearDown) voiceResetDownState();
  if (!rec) return;
  try {
    rec.src.onended = () => voiceDisconnect(rec);
    if (actx && actx.state === 'running') {
      const t = actx.currentTime, f = Math.max(0.01, VOICE.stopFade || 0.04);
      rec.gain.gain.cancelScheduledValues(t);
      rec.gain.gain.setValueAtTime(rec.gain.gain.value, t);
      rec.gain.gain.linearRampToValueAtTime(0, t + f);
      rec.src.stop(t + f + 0.02);
    } else {
      rec.src.stop();
      voiceDisconnect(rec);
    }
  } catch (_) { voiceDisconnect(rec); }
}
function voiceStop() {
  voiceSeq++;
  voiceMatchId++;
  voiceStopActive(true);
}
function voiceCurrentInfo() {
  if (voiceActive) return { key: voiceActive.key, prio: voiceActive.prio, seq: voiceActive.seq };
  if (voicePending) return { key: voicePending.key, prio: voicePending.prio, seq: voicePending.seq };
  return null;
}
function voicePhaseValid(key) {
  if (isLabOpen()) return false;
  if (key === 'play_start') return !settingsOpen() && (phase === 'mode' || phase === 'title');
  if (key === 'play_rule') return !settingsOpen() && (phase === 'howto' || phase === 'title');
  if (battlePaused() || settingsOpen()) return false;
  if (isLocationVoiceKey(key)) return phase === 'intro';
  if (key === 'ready') return phase === 'countdown';
  if (key === '3' || key === '2' || key === '1') return phase === 'countdown' || phase === 'play';
  if (key === 'go' || key === 'hurry_up' || isDownVoiceKey(key)) return phase === 'play';
  if (key === 'finish') return (phase === 'finish' || phase === 'result') && !(VOICE.stopOnReveal && rs && rs.revealed);
  return false;
}

function voiceRecordLog(entry) {
  voiceCueLog.push({ ...entry, phase, at: performance.now() });
  if (voiceCueLog.length > 80) voiceCueLog.shift();
}

function voiceStartInternal(key, { seFallback = null, onComplete = null, isFollowupOther = false } = {}) {
  if (!voiceIsOn() || isLabOpen() || document.hidden) return false;
  if (!voiceUrl(key) || !audioCanRun()) return false;
  const prio = voicePriorityOf(key);
  const cur = voiceCurrentInfo();

  if (!isFollowupOther && cur) {
    // 開始/終盤カウントダウン同士は既存シーケンスに従って次へ切り替える
    const seqOverride = isCountdownVoiceKey(key) && isCountdownVoiceKey(cur.key);
    if (!seqOverride && prio <= cur.prio) {
      voiceRecordLog({ key, se: seFallback, how: 'drop', reason: 'priority', curKey: cur.key, curPrio: cur.prio, prio });
      return false;
    }
  }

  const url = voicePickUrl(key); // 流すと決まってから選ぶ(優先順位で捨てた分は「直前の音声」に数えない)
  // 高優先度または非ダウン割り込み時は、未再生の down_other も確実に破棄する
  const clearDown = !isFollowupOther && !isDownVoiceKey(key);
  const seq = ++voiceSeq, matchId = voiceMatchId, reqAt = performance.now();
  voiceStopActive(clearDown);
  voicePending = { key, prio, seq };

  const startBuf = (e, asyncLoaded) => {
    if (seq !== voiceSeq || matchId !== voiceMatchId) return;
    if (voicePending && voicePending.seq === seq) voicePending = null;
    if (asyncLoaded && performance.now() - reqAt > (VOICE.maxDelayMs || 350)) {
      if (isDownVoiceKey(key)) voiceResetDownState();
      return;
    }
    if (!voicePhaseValid(key) || document.hidden) {
      if (isDownVoiceKey(key)) voiceResetDownState();
      return;
    }
    if (!e || !e.buf) {
      if (isDownVoiceKey(key)) voiceResetDownState();
      if (seFallback) sfx(seFallback);
      return;
    }
    if (!voiceIsOn() || !audioCanRun()) {
      if (isDownVoiceKey(key)) voiceResetDownState();
      return;
    }
    voiceStopActive(false);
    try {
      const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime;
      s.buffer = e.buf; s.loop = false;
      g.gain.setValueAtTime(voiceVolFor(key), t);
      s.connect(g).connect(audioOutput('voice'));
      const rec = { src: s, gain: g, key, url, prio, seq, matchId };
      voiceActive = rec;
      s.onended = () => {
        const wasActive = voiceActive === rec;
        if (wasActive) voiceActive = null;
        voiceDisconnect(rec);
        if (wasActive && seq === voiceSeq && matchId === voiceMatchId && typeof onComplete === 'function') {
          onComplete();
        }
      };
      s.start(t, 0);
    } catch (_) {
      voiceActive = null;
      if (isDownVoiceKey(key)) voiceResetDownState();
      if (seFallback) sfx(seFallback);
    }
  };
  const cached = voiceCache.get(url);
  if (cached && cached.buf) { startBuf(cached, false); return true; }
  voiceLoadUrl(url).then(loaded => startBuf(loaded, true));
  return true;
}

function voicePlay(key, seFallback = null) {
  return voiceStartInternal(key, { seFallback });
}

// 演出音を1つ鳴らす: VOICE ON ならボイスだけ(失敗時は SE)、VOICE OFF なら既存 SE だけ。
function voiceCue(key, seKind = null) {
  let how = 'none';
  const url = voiceUrl(key);
  if (voiceIsOn() && url && !voiceFailed.has(url)) {
    const ok = voicePlay(key, seKind);
    how = ok ? 'voice' : 'drop';
  } else if (seKind) {
    sfx(seKind);
    how = 'se';
  }
  voiceRecordLog({ key, se: seKind, how });
  return how;
}

// メニュー操作ボイス(play_start / play_rule): 優先度 10
function voicePlayMenu(key) {
  if (key !== 'play_start' && key !== 'play_rule') return 'none';
  const ok = voiceStartInternal(key, {});
  const how = ok ? 'voice' : 'none';
  voiceRecordLog({ key, se: null, how });
  return how;
}

// 単独・複数ダウン対応:
// - 単独ダウン: 該当キャラのダウンボイスを再生
// - 同一フレーム複数ダウン or 最初の個別ダウンボイス再生中に別キャラがダウン:
//   最初の個別ダウンボイス終了後に down_other を 1 回だけ続けて再生(全員分読み上げは行わない)
// - 高優先度 VOICE 割り込み時は未再生の down_other も破棄
function voiceOnDefeats(charIds) {
  if (!Array.isArray(charIds) || !charIds.length) return 'none';
  if (!voiceIsOn() || isLabOpen() || document.hidden || battlePaused() || settingsOpen() || phase !== 'play') return 'none';
  const validChars = charIds.filter(ch => !!voiceUrl('down:' + ch));
  if (!validChars.length) return 'none';

  const cur = voiceCurrentInfo();
  // 既に高優先度 VOICE (hurry_up / finish / countdown等) が再生中なら破棄
  if (cur && cur.prio > 20) {
    voiceRecordLog({ key: 'down:' + validChars[0], se: null, how: 'drop', reason: 'priority', curKey: cur.key });
    return 'drop';
  }

  // 既にダウンアナウンス一連処理が進行中
  if (voiceDownState.active && cur && isDownVoiceKey(cur.key)) {
    // 最初の個別ダウンボイス再生中に別キャラがダウン → down_other 未再生・未予約なら 1 回だけ予約
    if (cur.key !== 'down_other' && !voiceDownState.playedOther && !voiceDownState.queuedOther) {
      voiceDownState.queuedOther = true;
      voiceRecordLog({ key: 'down_other', se: null, how: 'queue_other', extra: validChars[0] });
      return 'queue_other';
    }
    voiceRecordLog({ key: 'down:' + validChars[0], se: null, how: 'drop', reason: 'down_busy' });
    return 'drop';
  }

  // 新しい一連のダウンアナウンスを開始
  const firstKey = 'down:' + validChars[0];
  const multiNow = charIds.length >= 2;
  voiceDownState = { active: true, queuedOther: multiNow, playedOther: false, seq: voiceSeq + 1 };

  const ok = voiceStartInternal(firstKey, {
    onComplete: () => {
      if (!voiceDownState.active) return;
      if (voiceDownState.queuedOther && !voiceDownState.playedOther && voicePhaseValid('down_other') && voiceIsOn() && audioCanRun()) {
        voiceDownState.queuedOther = false;
        voiceDownState.playedOther = true;
        const ok2 = voiceStartInternal('down_other', {
          isFollowupOther: true,
          onComplete: () => { voiceResetDownState(); },
        });
        voiceRecordLog({ key: 'down_other', se: null, how: ok2 ? 'voice' : 'none' });
        if (!ok2) voiceResetDownState();
      } else {
        voiceResetDownState();
      }
    },
  });
  if (!ok) {
    voiceResetDownState();
    return 'drop';
  }
  voiceRecordLog({ key: firstKey, se: null, how: 'voice', multiNow });
  return 'voice';
}

window.__voice = {
  VOICE, voiceCache, voiceFailed, voiceLoadUrl, voicePlay, voiceCue, voicePlayMenu, voiceOnDefeats,
  voiceStop, voiceStopActive, voicePreloadAll, voiceBattleUrls, voiceMissingBattleUrls, voiceIsOn, voiceShouldPlaySe, voiceUrl, voiceDownUrls, voicePickUrl, voicePriorityOf,
  cueLog: () => voiceCueLog.slice(),
  clearCueLog: () => { voiceCueLog = []; },
  getState: () => ({
    enabled: VOICE.enabled,
    opt: OPTIONS.voice,
    active: voiceActive ? { key: voiceActive.key, url: voiceActive.url, prio: voiceActive.prio, seq: voiceActive.seq, matchId: voiceActive.matchId } : null,
    pending: voicePending ? { ...voicePending } : null,
    downState: { ...voiceDownState },
    cachedUrls: [...voiceCache.entries()].filter(([, e]) => e.buf).map(([u]) => u),
    matchId: voiceMatchId,
    seq: voiceSeq,
  }),
};
function vib(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (_) {} }
