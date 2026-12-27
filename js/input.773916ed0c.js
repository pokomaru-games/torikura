// tric crac js/input.js — 入力(ポインタ・キー)と復帰イベントの登録(v0.35 の UI スクリプト 6255〜6358 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 6c. 入力 =====
const app = $('app'), fireBtn = $('fireBtn'), ptrs = new Map();
const STICK_R = 50, STICK_DEAD = 6, STICK_AXIS_SIN = Math.sin(18 * Math.PI / 180) + 1e-9;
// v0.31 方式Aスティックの出力計算(デッドゾーン6px以内は停止・範囲外は常に最大入力速度(長さ1)・±18°以内の軸補助。PCマウスドラッグにも正式採用、PC主操作はキーボード。コア/CPU/方式B・C無変更)
function stickVector(dx, dy) {
  const d = Math.hypot(dx, dy);
  if (d <= STICK_DEAD + 1e-9) return { vx: 0, vy: 0, l: d, ux: d ? dx / d : 0, uy: d ? dy / d : 0 };
  let ux = dx / d, uy = dy / d;
  if (Math.abs(uy) <= STICK_AXIS_SIN) { ux = Math.sign(ux); uy = 0; }
  else if (Math.abs(ux) <= STICK_AXIS_SIN) { ux = 0; uy = Math.sign(uy); }
  return { vx: ux, vy: uy, l: Math.min(d, STICK_R), ux: dx / d, uy: dy / d };
}
function showStick(on, x, y, kx, ky) {
  const b = $('stickBase'), k = $('stickKnob'); b.style.display = k.style.display = on ? 'block' : 'none';
  if (on) { b.style.left = x + 'px'; b.style.top = y + 'px'; k.style.left = kx + 'px'; k.style.top = ky + 'px'; }
  updateStickGuide();
}
const inMatch = () => phase === 'countdown' || phase === 'play';
function queuePlace() { if (phase === 'play' && !S.ended) human.placeQ = true; } // 開始前・終了後は置けない
function beginFire(source){
  if(phase!=='play'||S.ended||human.fireSources.has(source))return;
  if(!human.fireSources.size)human.fireQ.push('down');human.fireSources.add(source);
}
function endFire(source,cancel=false){
  if(!human.fireSources.delete(source))return;
  if(!human.fireSources.size)human.fireQ.push(cancel?'cancel':'up');
}
function beginAux(source){
  if(phase!=='play'||S.ended||human.auxSources.has(source))return;
  if(!human.auxSources.size){human.auxToken=S.players[0].auxEpoch;human.auxQ.push({cmd:'down',token:human.auxToken});}
  human.auxSources.add(source);
}
function endAux(source,cancel=false){
  if(!human.auxSources.delete(source))return;
  if(!human.auxSources.size)human.auxQ.push({cmd:cancel?'cancel':'up',token:human.auxToken});
}
// v0.38 2-3A-2 技:押した瞬間だけ(長押しで続けて発動しない)。開始前・終了後・技なしは何もしない。使えるかはコアが決める(使えなければ消費なし)
const skillBtn = $('skillBtn');
const parryBtn = $('parryBtn');
function queueParry() { if (phase === 'play' && !S.ended) human.parryQ = ++human.parrySeq; }
function queueSkill() { if (phase === 'play' && !S.ended && S.players[0].skill) human.skillQ = true; }
app.addEventListener('pointerdown', e => {
  if(battlePaused()||settingsOpen())return;
  if (e.target.closest('#hud, #timerPanel, #pcStatus, #itemDock, #hudLocation, #minimapDock, #moveKeys, #actionTitle, #pcActionKeys') || e.target.closest('#banner')) return;
  e.preventDefault(); ensureAudio();
  if ((phase === 'finish' || phase === 'result') && fireBtn.contains(e.target) && humanIsLoser()) { // v0.26 負けたとき:花火ボタンで台詞を発射
    fireBtn.classList.add('down'); ptrs.set(e.pointerId, { type: 'btn' }); humanFire(); return;
  }
  if (phase === 'finish') { if (!fireBtn.contains(e.target)) skipResult(); return; } // 演出中:盤面のタップでスキップ(花火ボタンの連打では飛ばさない)
  if (!inMatch()) return;
  if (parryBtn.contains(e.target)) {
    if (![...ptrs.values()].some(p => p.type === 'pbtn')) { ptrs.set(e.pointerId, { type: 'pbtn' }); parryBtn.classList.add('down'); beginAux('ptr:'+e.pointerId); }
    try { app.setPointerCapture(e.pointerId); } catch (_) {}
    return;
  }
  if (fireBtn.contains(e.target)) { ptrs.set(e.pointerId, { type: 'btn' }); fireBtn.classList.add('down'); beginFire('ptr:'+e.pointerId); try{app.setPointerCapture(e.pointerId);}catch(_){} return; }
  if (skillBtn.contains(e.target)) { ptrs.set(e.pointerId, { type: 'sbtn' }); skillBtn.classList.add('down'); queueSkill(); return; } // v0.38 2-3A-2 盤面のタップ(タップで置く)には数えない
  const rec = { type: 'touch', sx: e.clientX, sy: e.clientY, t0: performance.now(), moved: false };
  if (RULES.move === 'A' && !human.stick.active) {
    rec.type = 'stick'; Object.assign(human.stick, { active: true, ox: e.clientX, oy: e.clientY, vx: 0, vy: 0 });
    showStick(true, e.clientX, e.clientY, e.clientX, e.clientY);
  }
  ptrs.set(e.pointerId, rec);
  try { app.setPointerCapture(e.pointerId); } catch (_) {}
});
app.addEventListener('pointermove', e => {
  const rec = ptrs.get(e.pointerId); if (!rec || rec.type === 'btn' || rec.type === 'pbtn') return;
  e.preventDefault();
  const dx = e.clientX - rec.sx, dy = e.clientY - rec.sy, d = Math.hypot(dx, dy);
  if (d > 10) rec.moved = true;
  if (rec.type === 'stick') {
    const st = human.stick;
    let sdx = e.clientX - st.ox, sdy = e.clientY - st.oy, sd = Math.hypot(sdx, sdy);
    if (sd > STICK_R) { // v0.31 最大半径50pxを超えたら原点を指側へ追従させる(逆方向への切り返し遅延を解消)
      const ux = sdx / sd, uy = sdy / sd;
      st.ox = e.clientX - ux * STICK_R; st.oy = e.clientY - uy * STICK_R;
      sdx = e.clientX - st.ox; sdy = e.clientY - st.oy;
    }
    const sv = stickVector(sdx, sdy);
    st.vx = sv.vx; st.vy = sv.vy;
    showStick(true, st.ox, st.oy, st.ox + sv.ux * sv.l, st.oy + sv.uy * sv.l);
  } else if (RULES.move === 'B' && d > 22 && phase === 'play') {
    human.dir = Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
    rec.sx = e.clientX; rec.sy = e.clientY;
  }
});
function endPtr(e) {
  const rec = ptrs.get(e.pointerId); if (!rec) return; ptrs.delete(e.pointerId);
  if (rec.type === 'btn') { fireBtn.classList.remove('down'); endFire('ptr:'+e.pointerId,e.type!=='pointerup'); return; }
  if (rec.type === 'sbtn') { skillBtn.classList.remove('down'); return; }
  if (rec.type === 'pbtn') { parryBtn.classList.remove('down'); endAux('ptr:'+e.pointerId,e.type!=='pointerup'); return; }
  if (rec.type === 'stick') { human.stick.active = false; human.stick.vx = human.stick.vy = 0; showStick(false); }
  if (rec.moved || performance.now() - rec.t0 > 260 || e.type === 'pointercancel' || e.type === 'lostpointercapture' || phase !== 'play') return;
  if (RULES.move === 'C') {
    const r = cv.getBoundingClientRect(), tx = Math.floor((e.clientX - r.left) / CS + cam.x), ty = Math.floor((e.clientY - r.top) / CS + cam.y), N = S.N;
    if (tx >= 0 && ty >= 0 && tx < N && ty < N) {
      const pl = S.players[0], g = bfs(S, pl, Math.floor(pl.x), Math.floor(pl.y)), path = pathTo(S, g, ty * N + tx);
      if (path) { human.path = path; human.target = ty * N + tx; }
    }
  } else if (RULES.place === 'tap') queuePlace();
}
app.addEventListener('pointerup', endPtr); app.addEventListener('pointercancel', endPtr); app.addEventListener('lostpointercapture', endPtr);
const MOVE_ACTION_DIR = Object.freeze({ moveRight: [1, 0], moveLeft: [-1, 0], moveDown: [0, 1], moveUp: [0, -1] });
window.addEventListener('keydown', e => {
  if (typeof isKeyConfigCapturing === 'function' && isKeyConfigCapturing()) return;
  const wasDown = downKeys.has(e.code); downKeys.add(e.code);
  const act = typeof actionForKeyCode === 'function' ? actionForKeyCode(e.code) : null;
  if (act === 'pause' && !e.repeat && !wasDown && canBattlePause()) {
    const rose = pressActionSource('pause', 'key:' + e.code);
    if (rose) {
      if (settingsOpen()) { if (setFrom === 'pause') closePauseSound(); else return; }
      else if (battlePaused()) resumeBattle();
      else openBattlePause();
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    return;
  }
  if (battlePaused()) {
    if ((typeof isBoundKeyCode === 'function' ? isBoundKeyCode(e.code) : /^(Arrow|Key[WASDFV]|Space)/.test(e.code)) || e.code === 'Enter') pauseBlockedKeys.add(e.code);
    const inDialog = !!(e.target && e.target.closest && (e.target.closest('#pauseMenu') || (settingsOpen() && e.target.closest('#settings'))));
    if (!inDialog) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    return;
  }
  if (pauseBlockedKeys.has(e.code)) { e.preventDefault(); return; }
  if (settingsOpen()) return;
  if (e.target && e.target.closest && e.target.closest('#practiceBar') && (e.target.tagName === 'SELECT' || e.code === 'Space' || e.code === 'Enter')) { if (e.repeat && e.target.tagName !== 'SELECT') e.preventDefault(); return; }
  const isFireKey = act === 'fire' || e.code === 'Space';
  const ok = isFireKey || e.code === 'Enter';
  // v0.38 2-3A-2(独立レビューの指摘で直した)「技満」とメニューの選択肢にフォーカスがあるとき、Space・Enter はボタンの操作(ブラウザの既定の押す動作)にする。
  // 花火・技などの盤面の操作にはしない。押しっぱなしの連続入力ではボタンを押し直さない
  if ((e.code === 'Space' || e.code === 'Enter') && e.target && e.target.closest && e.target.closest('#btnSkFill, #skFillMenu')) { if (e.repeat) e.preventDefault(); return; }
  // 演出中:花火キー/Enter でスキップ(詳細まで進むだけで、同じ押下では再戦しない)
  // v0.26 負けたとき:花火キーで台詞を発射(押しっぱなしの連続入力は使わない)。Enter はこれまでどおり(スキップ・もう一回)
  if ((phase === 'finish' || phase === 'result') && isFireKey && humanIsLoser()) { e.preventDefault(); if (!e.repeat) humanFire(); return; }
  if (phase === 'finish' && ok) { e.preventDefault(); if (!e.repeat && !wasDown) skipResult(); return; }
  // 結果:新しく押したときだけ再戦。詳細が出た瞬間に押しっぱなしだったキー・長押しの連続入力・表示直後の連打は無視
  if (phase === 'result' && ok) {
    e.preventDefault();
    if (!e.repeat && !wasDown && rs && !rs.blockKeys.has(e.code) && canRematch()) { ensureAudio(); newMatch(); }
    return;
  }
  if (!inMatch()) return; // タイトル・選択画面ではボタンの通常のキー操作に任せる
  if (act === 'aux') { e.preventDefault(); if (!e.repeat && !wasDown) { ensureAudio(); beginAux('key:' + e.code); } return; }
  if (act === 'fire') { e.preventDefault(); if (!e.repeat && !wasDown) { ensureAudio(); beginFire('key:' + e.code); } return; }
  if (act === 'skill') {
    e.preventDefault();
    if (!e.repeat && !wasDown) {
      const rose = pressActionSource('skill', 'key:' + e.code);
      if (rose) { ensureAudio(); queueSkill(); }
    }
    return;
  }
  if (act === 'superchat') { // 2026-12-27 スパチャ取得:押した瞬間だけ(長押しでは取らない)。取得はクリック・タップと同じ scTake
    e.preventDefault();
    if (!e.repeat && !wasDown && pressActionSource('superchat', 'key:' + e.code)) { ensureAudio(); superchatTakeByInput(); }
    return;
  }
  if (act && MOVE_ACTION_DIR[act]) {
    e.preventDefault(); ensureAudio();
    const rose = pressActionSource(act, 'key:' + e.code);
    human.keys.add(e.code);
    if (RULES.move === 'B' && phase === 'play' && rose) {
      const m = MOVE_ACTION_DIR[act];
      human.dir = { x: m[0], y: m[1] };
    }
  }
});
window.addEventListener('keyup', e => {
  const src = 'key:' + e.code;
  pauseBlockedKeys.delete(e.code);
  if (human.fireSources.has(src)) endFire(src);
  if (human.auxSources.has(src)) endAux(src);
  if (typeof INPUT_ACTION_IDS !== 'undefined') {
    for (const id of INPUT_ACTION_IDS) releaseActionSource(id, src);
  }
  human.keys.delete(e.code); downKeys.delete(e.code);
  if (rs) rs.blockKeys.delete(e.code);
});
window.addEventListener('blur', () => { appSuspended = true; releaseInputs(); downKeys.clear(); }); // フォーカスを失ったら押しっぱなしを解除
window.addEventListener('focus', () => onAppResume('focus'));
window.addEventListener('pagehide', () => onAppSuspend('pagehide'));
window.addEventListener('pageshow', e => onAppResume(e && e.persisted ? 'pageshow-bfcache' : 'pageshow'));
document.addEventListener('visibilitychange', () => { if (document.hidden) onAppSuspend('visibilitychange'); else onAppResume('visibilitychange'); }); // v0.24/v0.34 画面離脱時は停止・復帰時はループ/入力/音声を安全復旧
for (const ev of ['gesturestart', 'dblclick', 'contextmenu']) document.addEventListener(ev, e => e.preventDefault());
document.addEventListener('touchmove', e => { if (!e.target.closest('#settings, #stagePick, .screen, .dbgTbl, #banner .bnBody, #pauseMenu .pausePanel, #landLeft #hud, #castPickScroll, #castPick .cpInfo')) e.preventDefault(); }, { passive: false }); // メニュー・ステージ一覧・小さい横画面の情報欄・キャラクター選択の一覧と説明だけ縦スクロールを許可。

