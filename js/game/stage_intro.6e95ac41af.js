// tric crac js/game/stage_intro.js — ロケ地紹介演出(2026-12-14 指示書「ロケ地紹介演出・シロ関連追加」)
'use strict';
/* 流れ(通常対戦の開始だけ。再戦・やり直し・練習場・DEBUG対戦は省略):
   なうろーでぃんぐ(既存 #bootMsg。紹介音声・環境音もここで準備) → phase 'intro'
   → 盤面全体を俯瞰・HUD 非表示・ロケ地名を中央上部に表示・環境音とロケ地アナウンスを再生
   → アナウンス終了(VOICE OFF・音声なし・失敗時は holdNoVoice 秒)後、プレイヤー中心の通常視点へズーム(環境音はズーム中にフェードアウトして停止)
   → 既存の READY・カウントダウン(startMatchCountdown)。対戦 BGM は既存どおり START! から(2026-12-14 開発者回答)
   進行はメインループの経過時間(updatePhase)で数える。紹介中は step を呼ばないので操作・CPU・試合時間は進まない。
   一時停止・画面離脱中はループが止まるため、紹介の時間も止まる */
const STAGE_INTRO = {
  holdNoVoice: 2.0,  // VOICE OFF・音声の欠落/読み込み失敗/再生失敗のときの俯瞰時間(秒)
  holdMin: 1.6,      // アナウンスが短いときでも俯瞰する最短時間(秒)
  holdMax: 4.6,      // アナウンスが長いときの上限(秒。演出全体 3〜5 秒の目安)
  afterVoice: 0.25,  // アナウンス終了後、ズームを始めるまでの間(秒)
  zoomSec: 0.6,      // 通常視点へのズーム時間(秒。指示 0.5〜0.8)
  ambVol: 0.32,      // 環境音の音量(第五弾で試合中に使っていたときと同じ基準値。CROWD チャンネル経由)
  ambFadeIn: 0.25,
  ambKeepSec: 8,     // 環境音はデコード後、先頭のこの秒数だけ保持する(30秒全体の PCM 約11.5MB を持ち続けない)
};
let introWanted = false; // 次の newMatch の読み込み完了後に紹介するか(通常対戦の開始で true)
const intro = { on: false, t: 0, hold: 0, zoomT: -1, from: null, voiced: false, amb: null, stageId: null };
let introAmbBuf = null, introAmbLoading = null, introAmbFailed = false;

function introAmbUrl() { return (ASSETS.se && ASSETS.se.introAmbience) || null; }
function introVoiceUrl(stageId) { return typeof voiceUrl === 'function' ? voiceUrl('loc:' + stageId) : null; }
function introAmbOn() { return typeof crowdIsOn === 'function' && crowdIsOn(); }
// 環境音の読み込み(先頭 ambKeepSec 秒だけ切り出して保持。全体のバッファは参照を残さない)
function introAmbLoad() {
  const url = introAmbUrl();
  if (!url || !actx) return Promise.resolve(null);
  if (introAmbBuf && introAmbBuf.ctx === actx) return Promise.resolve(introAmbBuf);
  if (introAmbLoading) return introAmbLoading;
  const ctx = actx;
  const p = introAmbLoading = fetch(url)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(ab => { if (actx !== ctx || ctx.state === 'closed') throw new Error('AudioContext closed'); return ctx.decodeAudioData(ab); })
    .then(full => {
      const len = Math.min(full.length, Math.round(full.sampleRate * STAGE_INTRO.ambKeepSec));
      const cut = ctx.createBuffer(full.numberOfChannels, len, full.sampleRate);
      for (let c = 0; c < full.numberOfChannels; c++) cut.copyToChannel(full.getChannelData(c).subarray(0, len), c);
      introAmbBuf = { buf: cut, ctx }; introAmbFailed = false;
      return introAmbBuf;
    })
    .catch(() => { introAmbFailed = true; return null; })
    .finally(() => { if (introAmbLoading === p) introAmbLoading = null; });
  return p;
}
// 読み込み画面中に準備するもの(この試合のステージの紹介音声・環境音)。対戦中の追加 fetch・decode を起こさない
function stageIntroPreloadTasks() {
  const tasks = [];
  if (!introWanted || !S || !actx) return tasks;
  const vu = introVoiceUrl(S.stageId);
  if (vu && typeof voiceIsOn === 'function' && voiceIsOn() && !(voiceCache.get(vu) && voiceCache.get(vu).buf)) tasks.push(() => voiceLoadUrl(vu));
  if (introAmbOn() && !(introAmbBuf && introAmbBuf.ctx === actx)) tasks.push(() => introAmbLoad());
  return tasks;
}
function introAmbStop(fade = 0) {
  const rec = intro.amb; intro.amb = null;
  if (!rec) return;
  const off = () => { try { rec.src.disconnect(); } catch (_) {} try { rec.gain.disconnect(); } catch (_) {} };
  try {
    rec.src.onended = off;
    if (actx && actx.state === 'running' && fade > 0) {
      const t = actx.currentTime;
      rec.gain.gain.cancelScheduledValues(t); rec.gain.gain.setValueAtTime(rec.gain.gain.value, t);
      rec.gain.gain.linearRampToValueAtTime(0, t + fade); rec.src.stop(t + fade + 0.03);
    } else { rec.src.stop(); off(); }
  } catch (_) { off(); }
}
function introAmbStart() {
  if (!introAmbOn() || !audioCanRun() || !(introAmbBuf && introAmbBuf.ctx === actx)) return false; // 準備できていなければ鳴らさない(その場で読み込まない)
  try {
    const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime;
    s.buffer = introAmbBuf.buf; s.loop = false;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(STAGE_INTRO.ambVol, t + STAGE_INTRO.ambFadeIn);
    s.connect(g).connect(audioOutput('crowd'));
    const rec = { src: s, gain: g };
    s.onended = () => { if (intro.amb === rec) intro.amb = null; try { s.disconnect(); g.disconnect(); } catch (_) {} };
    intro.amb = rec; s.start(t);
    return true;
  } catch (_) { intro.amb = null; return false; }
}
// 紹介中の盤面: 全体を俯瞰(zoomT<0) → ズーム中はイーズで通常視点へ
function introTargetCam() {
  const N = S.N, v = baseView(), p = S.players[0];
  return { v, x: Math.max(0, Math.min(N - v, p.x - v / 2)), y: Math.max(0, Math.min(N - v, p.y - v / 2)) };
}
function stageIntroCam() {
  const N = S.N;
  if (intro.zoomT < 0) { VIEW = targetView = N; cam.x = cam.y = 0; }
  else {
    const to = introTargetCam(), r = calm() ? 1 : Math.min(1, intro.zoomT / STAGE_INTRO.zoomSec), e = r < .5 ? 4 * r * r * r : 1 - Math.pow(-2 * r + 2, 3) / 2; // easeInOutCubic
    VIEW = N + (to.v - N) * e; targetView = to.v; cam.x = to.x * e; cam.y = to.y * e;
  }
  CS = W / VIEW;
}
function introShowName(on) {
  const el = $('locIntro'); if (!el) return;
  if (on) { el.querySelector('span').textContent = (MAPS[S.stageId] && MAPS[S.stageId].name) || S.stageId; el.className = 'show'; }
  else if (el.className === 'show') el.className = 'out';
  else el.className = '';
}
function startStageIntro() {
  introWanted = false;
  phase = 'intro';
  Object.assign(intro, { on: true, t: 0, zoomT: -1, voiced: false, stageId: S.stageId });
  $('app').classList.add('stageIntro');
  releaseInputs();
  stageIntroCam(); introShowName(true);
  introAmbStart();
  // アナウンス: 準備済みのときだけ再生(長さはデコード済みバッファから)。VOICE OFF・欠落・失敗は holdNoVoice
  const vu = introVoiceUrl(S.stageId), ce = vu && voiceCache.get(vu);
  let hold = STAGE_INTRO.holdNoVoice;
  if (vu && ce && ce.buf && voiceIsOn() && !OPTIONS.muted && audioCanRun() && voicePlay('loc:' + S.stageId)) { // 一括ミュートも VOICE OFF と同じ扱い(無音のまま待たせない)
    const cur = typeof voiceCurrentInfo === 'function' ? voiceCurrentInfo() : null;
    if (cur && cur.key === 'loc:' + S.stageId) { intro.voiced = true; hold = Math.max(STAGE_INTRO.holdMin, Math.min(STAGE_INTRO.holdMax, ce.buf.duration + STAGE_INTRO.afterVoice)); }
  }
  intro.hold = hold;
}
function updateStageIntro(dt) {
  if (!intro.on) return;
  if (intro.zoomT < 0) {
    intro.t += dt;
    if (intro.t >= intro.hold) { intro.zoomT = 0; introAmbStop(STAGE_INTRO.zoomSec); introShowName(false); }
    return;
  }
  intro.zoomT += dt;
  if (intro.zoomT >= STAGE_INTRO.zoomSec || calm()) finishStageIntro();
}
function finishStageIntro() {
  intro.zoomT = STAGE_INTRO.zoomSec; stageIntroCam();
  stopStageIntro(false);
  startMatchCountdown();
}
// 演出の後片付け(試合の作り直し・画面遷移・紹介の終了で呼ぶ)。fade=false は即時停止
function stopStageIntro(hard = true) {
  if (hard) introWanted = false;
  intro.on = false; intro.zoomT = -1;
  introAmbStop(hard ? 0 : 0.05);
  const el = $('locIntro'); if (el && (hard || el.className !== 'out')) el.className = '';
  $('app').classList.remove('stageIntro');
  if (typeof voiceCurrentInfo === 'function') { const cur = voiceCurrentInfo(); if (cur && typeof cur.key === 'string' && cur.key.startsWith('loc:')) voiceStopActive(true); }
}
window.__stageIntro = {
  STAGE_INTRO, intro, stageIntroPreloadTasks, startStageIntro, stopStageIntro,
  getState: () => ({ on: intro.on, t: intro.t, hold: intro.hold, zoomT: intro.zoomT, voiced: intro.voiced, stageId: intro.stageId, amb: !!intro.amb, ambCached: !!(introAmbBuf && introAmbBuf.ctx === actx), ambSec: introAmbBuf ? introAmbBuf.buf.duration : 0, introWanted, phase, VIEW }),
};
