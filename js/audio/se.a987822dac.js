// tric crac js/audio/se.js — 効果音・振動・AudioContext(v0.35 の UI スクリプト 6472〜6585 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 効果音・振動 =====
let actx = null, noiseBuf = null, bgmInterrupted = false;
let audioOutputs = {};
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
function attachAudioStateListener(ctx) {
  if (!ctx || ctx._tcStateBound) return;
  ctx._tcStateBound = true;
  try {
    ctx.addEventListener('statechange', () => {
      if (ctx !== actx) return;
      if (ctx.state === 'running') {
        const was = bgmInterrupted;
        bgmInterrupted = false;
        if (typeof bgmSyncOnUnlock === 'function') bgmSyncOnUnlock(was || true);
      } else if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        bgmInterrupted = true;
      }
    });
  } catch (_) {}
}
function ensureAudio() {
  let wasClosed = false, savedLoop = null;
  if (actx && actx.state === 'closed') {
    wasClosed = true;
    // 閉鎖前のループ再生位置を控えた上で、古い音声ノード・フェード待ち参照を即時解放する
    if (bgmActive && bgmActive.mode === 'loop' && bgmActive.duration > 0) {
      const off = ((bgmActive.startOffset + Math.max(0, (actx.currentTime || 0) - bgmActive.startedAt) * bgmActive.rate) % bgmActive.duration + bgmActive.duration) % bgmActive.duration;
      savedLoop = { key: bgmActive.key, url: bgmActive.url, offset: off };
    } else if (bgmPaused && bgmPaused.mode === 'loop') {
      savedLoop = { key: bgmPaused.key, url: bgmPaused.url, offset: bgmPaused.offset || 0 };
    }
    try { if (typeof bgmPurgeNodes === 'function') bgmPurgeNodes(); } catch (_) {}
    try { if (typeof jingleStop === 'function') jingleStop(); } catch (_) {}
    try { if (typeof voiceStop === 'function') voiceStop(); } catch (_) {}
    try { if (resBus) resBus.disconnect(); } catch (_) {}
    stopTrackPreview(false);
    for (const node of Object.values(audioOutputs)) node.disconnect();
    audioOutputs = {};
    actx = null; noiseBuf = null; resBus = null; bgmInterrupted = false;
  }
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      attachAudioStateListener(actx);
      noiseBuf = actx.createBuffer(1, actx.sampleRate * .4, actx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (_) { actx = null; }
  }
  if (!actx) return;
  if (wasClosed) {
    // 現在の画面・試合状態から BGM 復帰先を復元(リザルトはジングル再演せず結果BGM、対戦中は同曲を試合経過位置から)
    if (typeof bgmRestoreAfterContextReset === 'function') bgmRestoreAfterContextReset(savedLoop);
    if (actx.state === 'running') { bgmInterrupted = false; return; }
  }
  if (actx.state === 'running') {
    const was = bgmInterrupted;
    bgmInterrupted = false;
    if (typeof bgmSyncOnUnlock === 'function') bgmSyncOnUnlock(was);
  } else if (actx.state !== 'closed') {
    bgmInterrupted = true;
    // suspended および iOS Safari 等の interrupted 状態からの復旧を試行(自動再開拒否時は例外を握りつぶし次のユーザー操作で再試行)
    try {
      const p = actx.resume();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (actx && actx.state === 'running') {
            bgmInterrupted = false;
            if (typeof bgmSyncOnUnlock === 'function') bgmSyncOnUnlock(true);
          }
        }).catch(() => {});
      }
    } catch (_) {}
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
