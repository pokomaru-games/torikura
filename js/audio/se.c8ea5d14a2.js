// tric crac js/audio/se.js — 効果音・振動・AudioContext(v0.35 の UI スクリプト 6472〜6585 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 効果音・振動 =====
let actx = null, noiseBuf = null, bgmInterrupted = false;
let audioOutputs = {};
let audioNeedsRebuild = false, audioHealthTimer = null, audioEpoch = 0;
function updateAudioOutputs() {
  for (const [key, node] of Object.entries(audioOutputs)) {
    node.gain.value = (OPTIONS.muted || OPTIONS[key + 'Muted']) ? 0 : OPTIONS[key + 'Volume'] / 100; // v0.38 2-1 個別ミュートは出力だけを 0 にする(音量の値は変えない)
  }
}
function audioOutput(key) {
  if (!audioOutputs[key]) {
    const node = actx.createGain();
    audioOutputs[key] = node;
    updateAudioOutputs();
    node.connect(actx.destination);
  }
  return audioOutputs[key];
}
function unlockAudioHardware(ctx = actx) {
  if (!ctx || ctx.state === 'closed') return;
  try {
    const b = ctx.createBuffer(1, 1, ctx.sampleRate || 44100);
    const s = ctx.createBufferSource();
    s.buffer = b;
    s.connect(ctx.destination);
    s.start(0);
    s.onended = () => { try { s.disconnect(); } catch (_) {} };
  } catch (_) {}
}
function clearAudioHealthCheck() {
  if (audioHealthTimer) { clearTimeout(audioHealthTimer); audioHealthTimer = null; }
}
// iOS Safari 等のバックグラウンド復帰後に「state==='running' のまま currentTime が進まない（無音化）」や resume 無応答を検出する
function scheduleAudioHealthCheck(delayMs = 350) {
  clearAudioHealthCheck();
  if (!actx || document.hidden) return;
  const ctx0 = actx, ep0 = audioEpoch, t0 = ctx0.currentTime || 0;
  audioHealthTimer = setTimeout(() => {
    audioHealthTimer = null;
    if (!actx || actx !== ctx0 || audioEpoch !== ep0 || document.hidden) return;
    if (actx.state === 'closed') {
      resetAudioContext(false);
      return;
    }
    if (actx.state === 'running') {
      const dt = (actx.currentTime || 0) - t0;
      if (dt <= 0.005) {
        // running 表示だがクロック停止（ゾンビ AudioContext）。再生成を試行し、自動復帰不可なら次のユーザー操作で確実に復旧する
        audioNeedsRebuild = true;
        if (typeof soundtrackOnInterrupt === 'function') soundtrackOnInterrupt();
        resetAudioContext(false);
        if (!actx || actx.state !== 'running') audioNeedsRebuild = true;
      } else {
        audioNeedsRebuild = false;
      }
      return;
    }
    if (actx.state === 'suspended' || actx.state === 'interrupted') {
      audioNeedsRebuild = true;
      if (typeof soundtrackOnInterrupt === 'function') soundtrackOnInterrupt();
    }
  }, delayMs);
}
function attachAudioStateListener(ctx, ep = audioEpoch) {
  if (!ctx || ctx._tcStateBound) return;
  ctx._tcStateBound = true;
  try {
    ctx.addEventListener('statechange', () => {
      if (ctx !== actx || ep !== audioEpoch) return;
      if (ctx.state === 'running') {
        const was = bgmInterrupted;
        bgmInterrupted = false;
        if (!audioNeedsRebuild && typeof bgmSyncOnUnlock === 'function') bgmSyncOnUnlock(was || true);
      } else if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        bgmInterrupted = true;
        if (typeof soundtrackOnInterrupt === 'function') soundtrackOnInterrupt();
      } else if (ctx.state === 'closed') {
        bgmInterrupted = true;
        audioNeedsRebuild = true;
        if (typeof soundtrackOnInterrupt === 'function') soundtrackOnInterrupt();
      }
    });
  } catch (_) {}
}
function resetAudioContext(fromGesture = false) {
  clearAudioHealthCheck();
  let savedLoop = null;
  const oldCtx = actx;
  if (oldCtx) {
    // 閉鎖・再生成前のループ再生位置を控えた上で、古い音声ノード・フェード待ち参照を即時解放する
    if (bgmActive && bgmActive.mode === 'loop' && bgmActive.duration > 0) {
      const off = ((bgmActive.startOffset + Math.max(0, (oldCtx.currentTime || 0) - bgmActive.startedAt) * bgmActive.rate) % bgmActive.duration + bgmActive.duration) % bgmActive.duration;
      savedLoop = { key: bgmActive.key, url: bgmActive.url, offset: off };
    } else if (bgmPaused && bgmPaused.mode === 'loop') {
      savedLoop = { key: bgmPaused.key, url: bgmPaused.url, offset: bgmPaused.offset || 0 };
    }
    try { if (typeof bgmPurgeNodes === 'function') bgmPurgeNodes(); } catch (_) {}
    try { if (typeof jingleStop === 'function') jingleStop(); } catch (_) {}
    try { if (typeof voiceStop === 'function') voiceStop(); } catch (_) {}
    try { if (typeof crowdPurgeNodes === 'function') crowdPurgeNodes(); } catch (_) {}
    try { if (typeof sePurgeSamples === 'function') sePurgeSamples(); } catch (_) {}
    try { if (resBus) resBus.disconnect(); } catch (_) {}
    if (typeof soundtrackSessionOpen === 'function' && soundtrackSessionOpen()) soundtrackContextReset();
    else if (typeof stopTrackPreview === 'function') stopTrackPreview(false);
    for (const node of Object.values(audioOutputs)) { try { node.disconnect(); } catch (_) {} }
    audioOutputs = {};
    actx = null; noiseBuf = null; resBus = null; bgmInterrupted = false;
    if (oldCtx.state !== 'closed') { try { oldCtx.close(); } catch (_) {} }
  }
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    audioEpoch++;
    attachAudioStateListener(actx);
    noiseBuf = actx.createBuffer(1, actx.sampleRate * .4, actx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  } catch (_) { actx = null; }
  if (!actx) { audioNeedsRebuild = true; return false; }
  audioNeedsRebuild = false;
  if (fromGesture) unlockAudioHardware(actx);
  if (typeof bgmRestoreAfterContextReset === 'function') bgmRestoreAfterContextReset(savedLoop);
  if (actx.state === 'running') {
    bgmInterrupted = false;
    return true;
  }
  bgmInterrupted = true;
  try {
    const targetCtx = actx, targetEpoch = audioEpoch;
    const p = targetCtx.resume();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        if (actx !== targetCtx || audioEpoch !== targetEpoch) return;
        if (actx && actx.state === 'running') {
          bgmInterrupted = false; audioNeedsRebuild = false;
          if (typeof bgmSyncOnUnlock === 'function') bgmSyncOnUnlock(true);
        }
      }).catch(() => {
        if (actx !== targetCtx || audioEpoch !== targetEpoch) return;
        audioNeedsRebuild = true;
      });
    }
  } catch (_) { audioNeedsRebuild = true; }
  return false;
}
function ensureAudio(fromGesture = false) {
  if (actx && (actx.state === 'closed' || (audioNeedsRebuild && fromGesture))) {
    resetAudioContext(fromGesture);
    return;
  }
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      audioEpoch++;
      attachAudioStateListener(actx);
      noiseBuf = actx.createBuffer(1, actx.sampleRate * .4, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (_) { actx = null; }
  }
  if (!actx) return;
  if (actx.state === 'running') {
    if (fromGesture && (bgmInterrupted || audioNeedsRebuild)) unlockAudioHardware(actx);
    const was = bgmInterrupted;
    bgmInterrupted = false;
    if (!audioNeedsRebuild && typeof bgmSyncOnUnlock === 'function') bgmSyncOnUnlock(was);
  } else if (actx.state !== 'closed') {
    bgmInterrupted = true;
    if (fromGesture) unlockAudioHardware(actx);
    // suspended および iOS Safari 等の interrupted 状態からの復旧を試行(自動再開拒否時は次のユーザー操作で再試行・再生成)
    try {
      const targetCtx = actx, targetEpoch = audioEpoch;
      const p = targetCtx.resume();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (actx !== targetCtx || audioEpoch !== targetEpoch) return;
          if (actx && actx.state === 'running') {
            bgmInterrupted = false; audioNeedsRebuild = false;
            if (typeof bgmSyncOnUnlock === 'function') bgmSyncOnUnlock(true);
          } else {
            audioNeedsRebuild = true;
            if (fromGesture) resetAudioContext(true);
          }
        }).catch(() => {
          if (actx !== targetCtx || audioEpoch !== targetEpoch) return;
          audioNeedsRebuild = true;
          if (fromGesture) resetAudioContext(true);
        });
      }
    } catch (_) {
      audioNeedsRebuild = true;
      if (fromGesture) resetAudioContext(true);
    }
  }
}
// at: 何秒後に鳴らすか、dest: 出力先(結果発表の音は resBus に流し、片付けのときに切り離して止める)
function tone(type, f0, f1, dur, vol, at = 0, dest = audioOutput('sound')) {
  const t = actx.currentTime + at, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  if (at > 0) g.gain.setValueAtTime(0.0001, actx.currentTime); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g).connect(dest); o.start(t); o.stop(t + dur);
}
function noiseHit(at, vol, freq, dest) {
  const t = actx.currentTime + at, s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + .07); s.connect(f).connect(g).connect(dest); s.start(t); s.stop(t + .09);
}
let resBus = null; // 結果発表の音の出口(試合ごとに作り、片付けで切り離す)
function resOut() { if (!resBus) { resBus = actx.createGain(); resBus.connect(audioOutput('sound')); } return resBus; }
function sfx(kind, v = 1) {
  if (!actx || RULES.sound !== 'on' || actx.state !== 'running') return;
  try {
    if (kind === 'place') tone('triangle', 660, 880, .08, .18);
    else if (kind === 'parry' || kind === 'parryJust') { // 合成した短い金属音。既存SEミキサーを使用
      const f = kind === 'parryJust' ? 1760 : 1320;
      [1, 1.47, 2.09].forEach((m, k) => tone('sine', f * m, f * m * .96, .16 - k * .025, .12 * v / (k + 1)));
      noiseHit(0, .06 * v, 4800, audioOutput('sound'));
    }
    else if (kind === 'deny') tone('square', 160, 120, .1, .08);
    else if (kind === 'skill') { tone('sawtooth', 330, 1320, .16, .09 * v); tone('triangle', 1046, 1568, .14, .14 * v, .06); } // v0.38 2-3A-2 技の発動(共通。仮の音)
    else if (kind === 'skillFail') { tone('square', 260, 180, .09, .08); tone('square', 200, 140, .12, .08, .1); } // v0.38 2-3A-2 技の失敗(共通。仮の音)
    else if (kind === 'end') { tone('triangle', 1046, 1050, .18, .2); tone('triangle', 880, 440, .5, .18); }
    else if (kind === 'cd') tone('triangle', 523, 525, .14, .2);
    else if (kind === 'go') { tone('triangle', 784, 1046, .3, .22); tone('sine', 1046, 1050, .3, .12); }
    else if (kind === 'tick') tone('sine', 988, 990, .07, .12);
    else if (kind === 'item') { [784, 988, 1318].forEach((f, k) => tone('triangle', f, f * 1.01, .1, .16, k * .06)); } // v0.17 アイテムを取った
    else if (kind === 'kick') tone('square', 300, 520, .07, .08); // v0.17 花火を蹴った
    else if (kind === 'crack') { noiseHit(0, .12, 1400, audioOutput('sound')); tone('square', 220, 90, .1, .06); } // v0.16 壊せる物が壊れた
    // ----- 結果発表(v0.8) -----
    else if (kind === 'roll') { // 打ち上げ予告のロール音:だんだん速く・大きく(約1秒)
      const B = resOut(); let at = 0;
      for (let k = 0; k < 18; k++) { noiseHit(at, .12 + k * .012, 900 + k * 40, B); at += Math.max(.03, .1 - k * .005); }
      tone('sine', 220, 440, .95, .05, 0, B);
    } else if (kind === 'win') { const B = resOut(); [523, 659, 784, 1046].forEach((f, k) => tone('triangle', f, f * 1.003, k === 3 ? .6 : .18, .2, k * .09, B)); tone('sine', 1568, 1570, .5, .06, .27, B); }
    else if (kind === 'lose') { const B = resOut(); tone('sine', 392, 390, .28, .16, 0, B); tone('sine', 330, 328, .28, .14, .22, B); tone('sine', 262, 250, .55, .14, .44, B); }
    else if (kind === 'draw') { const B = resOut(); tone('triangle', 659, 660, .2, .17, 0, B); tone('triangle', 659, 660, .4, .17, .2, B); }
    else if (kind === 'boom') { const B = resOut(); noiseHit(0, .22, 500, B); tone('sine', 260, 80, .3, .12, 0, B); }
    else if (kind === 'chain') { const f = 520 * Math.pow(1.12, Math.min(v, 8)); tone('triangle', f, f * 1.5, .16, .16); }
    else if (kind === 'stun') { tone('sine', 700, 200, .4, .25); setTimeout(() => { if (actx && actx.state === 'running' && RULES.sound === 'on') { try { tone('sine', 500, 160, .3, .15); } catch (_) {} } }, 120); }
    else if (kind === 'pop') {
      const t = actx.currentTime, s = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
      s.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(300, t + .3);
      g.gain.setValueAtTime(.5 * v, t); g.gain.exponentialRampToValueAtTime(0.001, t + .32); s.connect(f).connect(g).connect(audioOutput('sound')); s.start(t); s.stop(t + .35);
      tone('sine', 320, 70, .25, .35 * v);
    }
  } catch (_) {}
}

// ===== あそぶ専用 UI 操作音サンプル(se_game_start: SE チャンネル出力。通常ボタン押下音 se_button_push は廃止) =====
const SE_UI = { vol: 0.65, maxDelayMs: 250 };
const seSampleCache = new Map(); // url -> { buf, loading, promise, loadId }
let seSampleLoadSeq = 0;
let seUiLog = [];
function seUiIsOn() {
  return !!(RULES.sound === 'on' && !OPTIONS.muted && !OPTIONS.soundMuted && OPTIONS.soundVolume > 0);
}
function seLoadSample(url) {
  if (!url || !actx) return Promise.resolve(null);
  let e = seSampleCache.get(url);
  if (e && e.buf) return Promise.resolve(e);
  if (e && e.promise) return e.promise;
  if (!e) { e = { buf: null, loading: false, promise: null, loadId: 0 }; seSampleCache.set(url, e); }
  const ctx = actx;
  const loadId = ++seSampleLoadSeq;
  e.loading = true; e.loadId = loadId;
  let p = null;
  const isCurrent = () => seSampleCache.get(url) === e && e.loadId === loadId && e.promise === p;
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
      return e;
    })
    .catch(() => {
      if (!isCurrent()) return null;
      e.loading = false; e.promise = null;
      if (!e.buf) seSampleCache.delete(url);
      return null;
    });
  e.promise = p;
  return p;
}
function sePreloadUi() {
  if (!actx || isLabOpen()) return;
  const se = ASSETS.se || {};
  if (se.gameStart) seLoadSample(se.gameStart);
  if (se.burst) seLoadSample(se.burst);
}
function sePurgeSamples() {
  for (const [u, e] of [...seSampleCache.entries()]) {
    if (!e.buf) { e.loading = false; e.promise = null; e.loadId = 0; seSampleCache.delete(u); }
  }
}
function sePlayUi(kind) {
  if (kind !== 'gameStart') return false;
  const url = ASSETS.se && ASSETS.se.gameStart;
  if (!url || isLabOpen() || document.hidden || !seUiIsOn() || !audioCanRun()) return false;
  const reqAt = performance.now();
  const playBuf = (e, asyncLoaded) => {
    if (asyncLoaded && performance.now() - reqAt > SE_UI.maxDelayMs) return;
    if (!e || !e.buf || !seUiIsOn() || !audioCanRun() || document.hidden) return;
    try {
      const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime;
      s.buffer = e.buf; s.loop = false;
      g.gain.setValueAtTime(SE_UI.vol, t);
      s.connect(g).connect(audioOutput('sound'));
      s.onended = () => { try { s.disconnect(); } catch (_) {} try { g.disconnect(); } catch (_) {} };
      s.start(t, 0);
      seUiLog.push({ kind, url, at: performance.now() });
      if (seUiLog.length > 60) seUiLog.shift();
    } catch (_) {}
  };
  const cached = seSampleCache.get(url);
  if (cached && cached.buf) { playBuf(cached, false); return true; }
  seLoadSample(url).then(loaded => playBuf(loaded, true));
  return true;
}
// 2026-12-22 Ver.0.2.4 第四弾:支給MP3(assets/se/se_burst.mp3)による爆発SE再生
// 連鎖・同時多発時の重複・音量増大対策: 最小発音間隔(55ms)での集約 + 同時発音数上限(3) + 同時数に応じた自動ゲイン減衰 + 連鎖ピッチ微調整
const SE_BURST = { vol: 0.62, minGapMs: 55, maxPoly: 3 };
const seBurstVoices = [];
let seBurstLastAt = -1e9;
let seBurstLog = [];
function sePlayBurst(weight = 1, chain = 0) {
  if (isLabOpen() || document.hidden || !seUiIsOn() || !audioCanRun()) return false;
  const nowMs = performance.now();
  if (nowMs - seBurstLastAt < SE_BURST.minGapMs) {
    seBurstLog.push({ skipped: 'cooldown', at: nowMs, chain });
    if (seBurstLog.length > 80) seBurstLog.shift();
    return false;
  }
  const url = ASSETS.se && ASSETS.se.burst;
  const cached = url ? seSampleCache.get(url) : null;
  if (!cached || !cached.buf) {
    if (url) seLoadSample(url);
    seBurstLastAt = nowMs;
    sfx('pop', weight);
    seBurstLog.push({ fallback: true, at: nowMs, chain, gain: weight });
    if (seBurstLog.length > 80) seBurstLog.shift();
    return true;
  }
  seBurstLastAt = nowMs;
  try {
    const t = actx.currentTime;
    // 上限超過時は最も古い発音を短くフェードアウトして差し替え
    while (seBurstVoices.length >= SE_BURST.maxPoly) {
      const old = seBurstVoices.shift();
      try {
        old.g.gain.cancelScheduledValues(t);
        old.g.gain.setValueAtTime(Math.max(0.0001, old.g.gain.value), t);
        old.g.gain.linearRampToValueAtTime(0, t + 0.02);
        old.s.stop(t + 0.025);
      } catch (_) {}
    }
    const activeN = seBurstVoices.length;
    const gain = Math.min(0.85, SE_BURST.vol * Math.max(0.45, weight) / Math.sqrt(1 + activeN * 0.9));
    const rate = 1 + Math.min(chain || 0, 6) * 0.035 + (Math.random() - 0.5) * 0.04;
    const s = actx.createBufferSource(), g = actx.createGain();
    s.buffer = cached.buf; s.loop = false; s.playbackRate.value = Math.max(0.85, Math.min(1.35, rate));
    g.gain.setValueAtTime(gain, t);
    s.connect(g).connect(audioOutput('sound'));
    const rec = { s, g, at: nowMs };
    seBurstVoices.push(rec);
    s.onended = () => {
      const idx = seBurstVoices.indexOf(rec);
      if (idx >= 0) seBurstVoices.splice(idx, 1);
      try { s.disconnect(); } catch (_) {}
      try { g.disconnect(); } catch (_) {}
    };
    s.start(t, 0);
    seBurstLog.push({ url, at: nowMs, chain, activeN, gain: Math.round(gain * 1000) / 1000, rate: Math.round(rate * 1000) / 1000 });
    if (seBurstLog.length > 80) seBurstLog.shift();
    return true;
  } catch (_) {
    return false;
  }
}
window.__seUi = {
  sePlayUi, sePreloadUi, sePlayBurst, seSampleCache,
  log: () => seUiLog.slice(),
  clearLog: () => { seUiLog = []; },
  burstLog: () => seBurstLog.slice(),
  clearBurstLog: () => { seBurstLog = []; seBurstLastAt = -1e9; },
  burstActiveCount: () => seBurstVoices.length,
};
