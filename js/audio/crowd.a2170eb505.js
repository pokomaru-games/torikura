// tric crac js/audio/crowd.js — 歓声(CROWD チャンネル管理・独立乱数・優先順位制御。環境音 ambience は廃止)
'use strict';
const CROWD = {
  vol: 0.65,
  stopFade: 0.03,
  maxDelayMs: 350,
  trackVol: {
    small: 0.90,
    large: 1.00,
    frenzy: 1.05,
    applause: 1.00,
  },
};
const CROWD_PRIORITY = Object.freeze({
  small: 1,
  large: 2,
  frenzy: 3,
  applause: 4,
});
const crowdCache = new Map(); // url -> { buf, loading, promise, loadId }
let crowdLoadSeq = 0;
let crowdSeq = 0;
let crowdActive = null;   // { src, gain, kind, priority, url, seq }
let crowdPending = null;  // { kind, priority, seq }
const crowdLastIdx = { small: -1, large: -1 };
let crowdLog = [];

// 歓声選択専用の独立乱数(ゲームの S.rng / st.itemRng / Math.random に一切触れない)
let _crowdSeed = ((Date.now() ^ 0x9e3779b9) >>> 0) || 1;
function crowdRandFloat() {
  try {
    if (window.crypto && crypto.getRandomValues) {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return a[0] / 4294967296;
    }
  } catch (_) {}
  _crowdSeed = (Math.imul(_crowdSeed, 1664525) + 1013904223) >>> 0;
  return _crowdSeed / 4294967296;
}

function crowdIsOn() {
  return !(OPTIONS.muted || OPTIONS.crowdMuted || !(OPTIONS.crowdVolume > 0));
}

function crowdAllUrls() {
  const c = (ASSETS.se && ASSETS.se.crowd) || {};
  const urls = [];
  if (Array.isArray(c.small)) for (const u of c.small) if (u) urls.push(u);
  if (Array.isArray(c.large)) for (const u of c.large) if (u) urls.push(u);
  if (c.frenzy) urls.push(c.frenzy);
  if (c.applause) urls.push(c.applause);
  return urls;
}

function crowdLoadUrl(url) {
  if (!url || !actx) return Promise.resolve(null);
  let e = crowdCache.get(url);
  if (e && e.buf) return Promise.resolve(e);
  if (e && e.promise) return e.promise;
  if (!e) { e = { buf: null, loading: false, promise: null, loadId: 0 }; crowdCache.set(url, e); }
  const ctx = actx;
  const loadId = ++crowdLoadSeq;
  e.loading = true; e.loadId = loadId;
  let p = null;
  const isCurrent = () => crowdCache.get(url) === e && e.loadId === loadId && e.promise === p;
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
      e.buf = b;
      e.loading = false; e.promise = null;
      return e;
    })
    .catch(() => {
      if (!isCurrent()) return null;
      e.loading = false; e.promise = null;
      if (!e.buf) crowdCache.delete(url);
      return null;
    });
  e.promise = p;
  return p;
}

function crowdMissingUrls() {
  return crowdAllUrls().filter(u => !(crowdCache.get(u) && crowdCache.get(u).buf));
}

function crowdPreloadAll() {
  if (!actx || isLabOpen()) return;
  for (const u of crowdMissingUrls()) crowdLoadUrl(u);
}

function crowdPickUrl(kind) {
  const c = (ASSETS.se && ASSETS.se.crowd) || {};
  if (kind === 'small' || kind === 'large') {
    const arr = Array.isArray(c[kind]) ? c[kind] : [];
    if (!arr.length) return { url: null, idx: -1 };
    if (arr.length === 1) { crowdLastIdx[kind] = 0; return { url: arr[0], idx: 0 }; }
    const prev = crowdLastIdx[kind];
    const pool = [];
    for (let i = 0; i < arr.length; i++) if (i !== prev) pool.push(i);
    const idx = pool[Math.floor(crowdRandFloat() * pool.length)];
    crowdLastIdx[kind] = idx;
    return { url: arr[idx], idx };
  }
  if (kind === 'frenzy') return { url: c.frenzy || null, idx: 0 };
  if (kind === 'applause') return { url: c.applause || null, idx: 0 };
  return { url: null, idx: -1 };
}

function crowdDisconnect(rec) {
  if (!rec) return;
  try { rec.src.onended = null; } catch (_) {}
  try { rec.src.disconnect(); } catch (_) {}
  try { rec.gain.disconnect(); } catch (_) {}
}

function crowdStopActive(immediate = false) {
  const rec = crowdActive;
  crowdActive = null;
  crowdPending = null;
  if (!rec) return;
  try {
    if (!immediate && actx && actx.state === 'running') {
      const t = actx.currentTime, f = Math.max(0.01, CROWD.stopFade || 0.03);
      rec.src.onended = () => crowdDisconnect(rec);
      rec.gain.gain.cancelScheduledValues(t);
      rec.gain.gain.setValueAtTime(rec.gain.gain.value, t);
      rec.gain.gain.linearRampToValueAtTime(0, t + f);
      rec.src.stop(t + f + 0.02);
    } else {
      rec.src.onended = null;
      rec.src.stop();
      crowdDisconnect(rec);
    }
  } catch (_) { crowdDisconnect(rec); }
}

function crowdStop() {
  crowdSeq++;
  crowdStopActive(false);
}

function crowdCurrentPriority() {
  if (crowdActive) return crowdActive.priority;
  if (crowdPending) return crowdPending.priority;
  return 0;
}

function crowdRecordLog(entry) {
  crowdLog.push({ ...entry, at: performance.now() });
  if (crowdLog.length > 80) crowdLog.shift();
}

// 歓声再生: 拍手歓声(4) > 大熱狂(3) > 大歓声(2) > 小歓声(1)
// 同時再生禁止。高優先度は現在を停止して切替、同等以下は破棄(予約・固定クールタイムなし)
function crowdPlay(kind) {
  const prio = CROWD_PRIORITY[kind] || 0;
  if (!prio || isLabOpen() || document.hidden || battlePaused() || settingsOpen()) return false;
  const curPrio = crowdCurrentPriority();
  if (curPrio > 0 && prio <= curPrio) {
    crowdRecordLog({ kind, action: 'drop', reason: 'priority', curPrio, prio });
    return false;
  }
  const { url, idx } = crowdPickUrl(kind);
  if (!url) return false;
  if (!crowdIsOn() || !audioCanRun()) {
    crowdRecordLog({ kind, idx, url, action: 'skip', reason: !crowdIsOn() ? 'muted' : 'audio_off' });
    return false;
  }
  const seq = ++crowdSeq;
  const reqAt = performance.now();
  crowdStopActive(false);
  crowdPending = { kind, priority: prio, seq };

  const startBuf = (e, asyncLoaded) => {
    if (seq !== crowdSeq) return;
    if (crowdPending && crowdPending.seq === seq) crowdPending = null;
    if (asyncLoaded && performance.now() - reqAt > (CROWD.maxDelayMs || 350)) return;
    if (isLabOpen() || document.hidden || battlePaused() || settingsOpen() || !crowdIsOn() || !audioCanRun()) return;
    if (!e || !e.buf) return;
    crowdStopActive(true);
    try {
      const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime;
      s.buffer = e.buf; s.loop = false;
      const vol = CROWD.vol * (CROWD.trackVol[kind] ?? 1);
      g.gain.setValueAtTime(vol, t);
      s.connect(g).connect(audioOutput('crowd'));
      const rec = { src: s, gain: g, kind, priority: prio, url, seq };
      crowdActive = rec;
      s.onended = () => {
        if (crowdActive === rec) crowdActive = null;
        crowdDisconnect(rec);
      };
      s.start(t, 0);
      crowdRecordLog({ kind, idx, url, action: 'play', prio });
    } catch (_) {
      crowdActive = null;
    }
  };

  const cached = crowdCache.get(url);
  if (cached && cached.buf) { startBuf(cached, false); return true; }
  crowdLoadUrl(url).then(loaded => startBuf(loaded, true));
  return true;
}

function crowdVisible(on) {
  if (!on) crowdStop();
}

// AudioContext 再生成時の即時解放
function crowdPurgeNodes() {
  crowdSeq++;
  crowdStopActive(true);
  for (const [u, e] of [...crowdCache.entries()]) {
    if (!e.buf) { e.loading = false; e.promise = null; e.loadId = 0; crowdCache.delete(u); }
  }
}

window.__crowd = {
  CROWD, CROWD_PRIORITY, crowdCache, crowdPlay, crowdStop, crowdAllUrls, crowdMissingUrls, crowdLoadUrl, crowdPreloadAll, crowdIsOn,
  log: () => crowdLog.slice(),
  clearLog: () => { crowdLog = []; },
  getState: () => ({
    active: crowdActive ? { kind: crowdActive.kind, priority: crowdActive.priority, url: crowdActive.url, seq: crowdActive.seq } : null,
    pending: crowdPending ? { ...crowdPending } : null,
    lastIdx: { ...crowdLastIdx },
    cachedUrls: [...crowdCache.entries()].filter(([, e]) => e.buf).map(([u]) => u),
  }),
};
