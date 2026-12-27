// tric crac js/ui/superchat.js — スパチャ(試作)
//   2026-12-20 指示書「コメント表示の調整・スパチャ・虹色スパチャ・推しマーク確定・Special Thanks 追加」で作成
'use strict';
/* 配信コメント欄(js/ui/stream_chat.js)に、タップ・クリックで効果が出る「スパチャ」を流す。数値はすべて試作用の暫定値(SC_RULE・core.js の SC_FX_RULE)。
   - 出すのは CPU 戦の人間プレイヤー(1P)だけ。CPU には出さず、取らせない。練習場・観客のない試合・コメント欄が出ていないとき(非表示・置き場所なし)は出さない
   - 見た目:通常のコメント 2 行ぶんの高さ。背景の色で種類を分ける。コメント欄の中を通常のコメントと同じように流れる(上に固定しない)
   - 取得:その行をクリック・タップ。取れたら右下に小さな赤いハート。二重には取れない。取ったあとも通常どおり流れる。
     通常のコメントは操作を通す(pointer-events:none のまま)。スパチャの行だけ押せる(押した操作は盤面へ渡さない)
     2026-12-27 キーボード(初期 R)・コントローラー(初期 RB)でも取れる(superchatTakeByInput)。押した瞬間だけ・1 回の押下で 1 つ。取得の処理は同じ scTake。
     いま取れるもののうち古いものから取り、その行の右端に押すキー・ボタンを出す(.scKey。スマホのタッチ操作では出さない)
   - 発生の判定(SC_RULE.chance)と、効果の抽選(SC_RULE.weights)は分けてある。前のスパチャから gapSec 秒は出さない(重複発生の制限)。1 試合 maxPerMatch 個まで
     発生条件:劣勢(behind。behindEvery 秒ごとに判定)・パリィ成功・連鎖 chainMin 本以上(その連鎖が chainMin 本目に達したとき)・敵の撃破・
              試合開始から noHitSec 秒間 被弾なし(1 回)・残り lastSec 秒に入った(1 回)・ダウン(1P が撃破された)
     劣勢の判定(暫定):1P(2対2 は 1P のチーム)の人数が、相手の最多の behindRatio 倍より少なく、差が behindMinGap 人以上
   - 共通スパチャ:一発逆転・起死回生・七転八起・絶対偶像(効果は core.js の applySuperChat)。七転八起はダウン中だけ出る・取れる。起死回生はダウン中は出ない・取れない
   - 虹色スパチャ(キャラクター固有):1 試合 rainbow.chance の確率で 1 回だけ、試合時間 fromSec〜toSec 秒のどこかで出る(取れるとは限らない)。
     今回は電脳少女シロの「電脳少女」だけ(ほかの 6 人は設計候補で、今回は作らない=出ない)。
     取ったときだけ約 freezeSec 秒の特別演出:試合時間・ゲームの進行・各種タイマー・コメントを止めて(js/loop.js)、暗転・カットイン・技名・効果を出し、
     ジングル(既存の素材 jingle_win.mp3 を暫定で流用)を鳴らしてから効果を出して再開する
   - 乱数はこのファイル専用(scRnd)。ゲーム本体の乱数・Math.random・配信コメントの乱数を使わない
   - 開発用:開発用サーバー(index.html の __tcBoot.isDevHost)だけ、一時停止メニューに「スパチャを出す(開発用)」のボタンを足す(押すと対戦に戻ってすぐ出る)。
     コンソールからは window.__superchat.spawn('reversal' など) */
const SC_RULE = Object.freeze({
  gapSec: 8, maxPerMatch: 10,                       // 重複発生の制限(前のスパチャからの秒数)・1 試合の上限
  chance: Object.freeze({ behind: .5, parry: .3, chain: .5, ko: .35, noHit: 1, last: .6, down: .7 }), // 発生条件ごとの出る確率
  behindEvery: 6, behindRatio: .8, behindMinGap: 8000, // 劣勢の判定の間隔(秒)・割合・差(人)
  chainMin: 5, noHitSec: 60, lastSec: 10,
  weights: Object.freeze({ reversal: 3, revive: 3, rise: 5, idol: 2 }), // 効果の抽選の重み(その場で成り立たないものは除く)
  rainbow: Object.freeze({ chance: .3, fromSec: 15, toSec: 75 }),
  freezeSec: 2.6,                                   // 虹色スパチャの特別演出の長さ(秒)
});
const SC_KINDS = Object.freeze({
  reversal: Object.freeze({ name: '一発逆転', desc: `次の敵撃破の報酬 ×${SC_FX_RULE.koMul}` }),
  revive: Object.freeze({ name: '起死回生', desc: 'HP 全回復' }),
  rise: Object.freeze({ name: '七転八起', desc: 'ダウンからすぐ復活' }),
  idol: Object.freeze({ name: '絶対偶像', desc: `ファン ＋${SC_FX_RULE.idolFans.toLocaleString('ja-JP')} 人` }),
  cyber: Object.freeze({ name: '電脳少女', desc: `${SC_FX_RULE.boostSec} 秒間 全員のファン獲得 ×${SC_FX_RULE.boostMul}`, rainbow: true }),
});
const SC_RAINBOW_OF = Object.freeze({ shiro: 'cyber' }); // キャラクター → 虹色スパチャ(実装したものだけ)
const scState = { match: null, seed: 1, n: 0, lastAt: -99, behindAt: 0, noHitDone: false, lastDone: false, rainbowAt: null, rainbowDone: false, items: [], freeze: null, force: [], log: [] };
function scRnd() { let x = scState.seed | 0; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; scState.seed = x >>> 0; return scState.seed / 4294967296; }
const scOn = st => !!(st && st === S && st.audience && !st.practice && st.players && st.players[0] && st.players[0].human && phase === 'play' && st.started && !st.ended);
// コメント欄が見えているか(非表示・置き場所なし・隠れているときは出さない)
function scChatVisible() { const el = chatState.el; return !!(el && el.parentNode && chatState.mode !== 'off' && !el.classList.contains('scHidden') && !el.classList.contains('scNoRoom')); }
function scReset(st) {
  Object.assign(scState, { match: st, n: 0, lastAt: -99, behindAt: SC_RULE.behindEvery, noHitDone: false, lastDone: false, rainbowAt: null, rainbowDone: false, items: [], force: [], log: [] });
  scState.seed = ((st && st.seed ? st.seed * 2246822519 : 0x2545f491) ^ 0x5c5c5c5c) >>> 0 || 0x2545f491;
  scFreezeEnd(false);
  const p0 = st && st.players && st.players[0];
  if (p0 && st.audience && !st.practice && SC_RAINBOW_OF[p0.char] && scRnd() < SC_RULE.rainbow.chance) {
    const r = SC_RULE.rainbow; scState.rainbowAt = r.fromSec + scRnd() * (r.toSec - r.fromSec);
    scPreloadJingle();
  }
}
const scElapsed = st => st.audience ? st.audience.elapsed : st.t;
// 1P(2対2 は 1P のチーム)が劣勢か
function scBehind(st) {
  const f = st.audience.fans, me = st.players[0], sum = tm => st.players.filter(p => p.team === tm).reduce((a, p) => a + (f[p.id] || 0), 0);
  const mine = sum(me.team), best = Math.max(0, ...[...new Set(st.players.map(p => p.team))].filter(t => t !== me.team).map(sum));
  return mine < best * SC_RULE.behindRatio && best - mine >= SC_RULE.behindMinGap;
}
// 効果の抽選(その場で成り立つものだけ)
function scPickKind(st) {
  const p = st.players[0], ghost = isGhost(p), w = SC_RULE.weights;
  const cand = Object.keys(w).filter(k => k === 'rise' ? ghost : k === 'revive' ? !ghost && p.hp < HP_RULE.max : true);
  const total = cand.reduce((a, k) => a + w[k], 0); let r = scRnd() * total;
  for (const k of cand) { r -= w[k]; if (r < 0) return k; }
  return cand[cand.length - 1];
}
// 発生条件を満たしたとき。確率・間隔・上限を見てから効果を抽選して出す
function scTrigger(st, cause) {
  if (!scOn(st) || !scChatVisible() || scState.freeze) return;
  if (scState.n >= SC_RULE.maxPerMatch || scElapsed(st) - scState.lastAt < SC_RULE.gapSec) return;
  if (scRnd() >= (SC_RULE.chance[cause] || 0)) return;
  scSpawn(st, scPickKind(st), cause);
}
function scSpawn(st, kind, cause) {
  const d = SC_KINDS[kind]; if (!d || !chatState.list) return null;
  const row = document.createElement('div'), id = chatHandle(), ix = chatIconOf(id);
  row.className = 'scLine scSuper scs-' + kind; row.dataset.kind = kind;
  const u = document.createElement('span'); u.className = 'scIcon'; u.dataset.viewer = id; u.dataset.icon = ix;
  u.style.setProperty('--ix', ix % CHAT_ICON.cols); u.style.setProperty('--iy', Math.floor(ix / CHAT_ICON.cols));
  const b = document.createElement('span'); b.className = 'scSBody';
  const nm = document.createElement('b'); nm.className = 'scSName'; nm.textContent = (d.rainbow ? '虹色スパチャ ' : '') + d.name;
  const ds = document.createElement('span'); ds.className = 'scSDesc'; ds.textContent = d.desc;
  b.append(nm, ds); row.append(u, b);
  const item = { kind, cause, el: row, taken: false, match: st, at: scElapsed(st) };
  row.addEventListener('pointerdown', e => scTake(item, e));
  chatState.list.appendChild(row); chatState.added++; chatTrim();
  scState.items.push(item); scState.n++; scState.lastAt = item.at;
  scState.log.push({ kind, cause, at: +item.at.toFixed(2) });
  return item;
}
// 2026-12-22 Ver.0.2.4 第五弾:スパチャ取得時のマークを対象キャラの推しマークへ（複数絵文字対応・未登録時は♥代替）
function scOshiMark(charId) {
  const ch = (typeof CHARACTERS !== 'undefined' && Array.isArray(CHARACTERS)) ? CHARACTERS.find(c => c.id === charId) : null;
  const m = ch && typeof ch.mark === 'string' ? ch.mark.trim() : '';
  return m || '♥';
}
function scTake(item, e) {
  if (e) { e.preventDefault(); e.stopPropagation(); }
  const st = S;
  if (item.taken || scState.freeze || battlePaused() || item.match !== st || !scOn(st)) return false;
  const pl = st.players[0];
  if (!superChatUsable(st, pl, item.kind)) { if (typeof sfx === 'function') sfx('deny'); item.el.classList.remove('scNope'); void item.el.offsetWidth; item.el.classList.add('scNope'); return false; }
  item.taken = true; item.el.classList.add('scTaken'); scKeyEl.remove();
  const h = document.createElement('span'); h.className = 'scHeart'; h.textContent = scOshiMark(pl.char); item.el.appendChild(h);
  scState.log.push({ take: item.kind, at: +scElapsed(st).toFixed(2) });
  if (SC_KINDS[item.kind].rainbow) { scFreezeStart(st, item.kind); return true; }
  applySuperChat(st, pl, item.kind);
  if (typeof sfx === 'function') sfx('item'); if (typeof vib === 'function') vib(20);
  return true;
}
/* ===== 2026-12-27 キーボード・コントローラーでの取得 ===== */
// 次に取るもの:いま取れるもののうち、いちばん古いもの。any=true なら、取れるものが無いときに、表示中のいちばん古いものを返す
function scTarget(st, any = false) {
  if (!scOn(st) || !scChatVisible()) return null;
  const live = scState.items.filter(it => !it.taken && it.match === st && it.el.isConnected);
  return live.find(it => superChatUsable(st, st.players[0], it.kind)) || (any && live[0]) || null;
}
// js/input.js・js/ui/gamepad.js から、押した瞬間に 1 回だけ呼ぶ。出ていなければ何もしない。取れないものだけのときは、クリックと同じ反応(scNope)
function superchatTakeByInput() { const it = scTarget(S, true); return it ? scTake(it) : false; }
const scKeyEl = document.createElement('kbd'); scKeyEl.className = 'scKey';
let scLastKey = false; // 最後の操作がキーボードか(タッチの端末では、このときだけキーを案内する)
for (const ev of ['keydown', 'pointerdown']) window.addEventListener(ev, () => { scLastKey = ev === 'keydown'; }, true);
function scHintText() { return padInput.hint('superchat') || (!isTouchBattleHud() || scLastKey ? formatKeyCode(KEY_CONFIG.superchat[0]) : ''); }
function scHintUpdate(st) {
  const it = scTarget(st), t = it ? scHintText() : '';
  if (!t) { if (scKeyEl.parentNode) scKeyEl.remove(); return; }
  if (scKeyEl.textContent !== t) scKeyEl.textContent = t;
  if (scKeyEl.parentNode !== it.el) it.el.appendChild(scKeyEl);
}
// consumeEvents(js/render/item_fx.js)から呼ぶ。1P の出来事だけを見る
function superchatOnEvents(st) {
  if (scState.match !== st) return;
  for (const e of st.events) {
    if (e.type === 'defeat') { if (e.id === 0) scTrigger(st, 'down'); else if (e.owner === 0 && e.cause === 'enemy') scTrigger(st, 'ko'); }
    else if (e.type === 'parry' && e.id === 0) scTrigger(st, 'parry');
    else if (e.type === 'burst' && e.owner === 0 && e.chain === SC_RULE.chainMin) scTrigger(st, 'chain');
  }
}
// 毎フレーム(js/loop.js。一時停止中・特別演出中は呼ばれない)
function updateSuperchat(dt) {
  const st = typeof S !== 'undefined' ? S : null;
  if (scState.match !== st) scReset(st);
  if (!scOn(st)) return;
  const el = scElapsed(st), p0 = st.players[0];
  if (scState.force.length && scChatVisible()) { const k = scState.force.shift(); scSpawn(st, k, 'dev'); }
  if (scState.rainbowAt != null && !scState.rainbowDone && el >= scState.rainbowAt && scChatVisible()) { scState.rainbowDone = true; scSpawn(st, SC_RAINBOW_OF[p0.char], 'rainbow'); }
  if (!scState.noHitDone && el >= SC_RULE.noHitSec) { scState.noHitDone = true; if (p0.hits === 0) scTrigger(st, 'noHit'); }
  if (!scState.lastDone && st.timeLeft <= SC_RULE.lastSec) { scState.lastDone = true; scTrigger(st, 'last'); }
  if (el >= scState.behindAt) { scState.behindAt = el + SC_RULE.behindEvery; if (scBehind(st)) scTrigger(st, 'behind'); }
  for (const it of scState.items) if (!it.taken && it.el.isConnected) it.el.classList.toggle('scOff', !superChatUsable(st, p0, it.kind)); // いま取れないものは薄く
  scHintUpdate(st);
}
/* ===== 虹色スパチャの特別演出 ===== */
const superchatFrozen = () => !!scState.freeze;
function scPreloadJingle() { try { if (typeof actx !== 'undefined' && actx && ASSETS.se.jingleWin && typeof audioLoadUrl === 'function') audioLoadUrl(ASSETS.se.jingleWin, false); } catch (_) {} }
function scPlayJingle() {
  try {
    if (typeof actx === 'undefined' || !actx || actx.state !== 'running' || RULES.sound !== 'on' || jingleSilenced()) return null;
    const e = typeof bgmEntry === 'function' ? bgmEntry(ASSETS.se.jingleWin) : null;
    if (!e || !e.buf) { if (typeof sfx === 'function') sfx('win'); return null; } // 読み込めていないときは合成音
    const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime, end = t + SC_RULE.freezeSec;
    s.buffer = e.buf; g.gain.setValueAtTime(jingleVolFor('win'), t); g.gain.setValueAtTime(jingleVolFor('win'), end - .35); g.gain.linearRampToValueAtTime(0.0001, end);
    s.connect(g).connect(audioOutput('sound')); s.start(t, 0); s.stop(end + .05);
    s.onended = () => { try { s.disconnect(); g.disconnect(); } catch (_) {} };
    return s;
  } catch (_) { return null; }
}
function scFreezeStart(st, kind) {
  const d = SC_KINDS[kind], p0 = st.players[0], app = $('app');
  const box = document.createElement('div'); box.id = 'scFreeze';
  box.innerHTML = '<div class="scfBand"><span class="scfEye"></span><div class="scfTxt"><div class="scfTag">虹色スパチャ</div><div class="scfName"></div><div class="scfDesc"></div></div></div>';
  box.querySelector('.scfName').textContent = d.name; box.querySelector('.scfDesc').textContent = d.desc;
  box.style.setProperty('--scfSec', SC_RULE.freezeSec + 's');
  box.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); }); // 演出中の操作は盤面へ渡さない
  app.appendChild(box);
  const eye = box.querySelector('.scfEye'), url = charAssetUrl(p0.char, 'front'), spr = url && !charForceFallback ? charSpriteImg(p0.char, 'front') : null;
  if (spr) { const bg = charCutinBg(spr.naturalWidth, spr.naturalHeight, eye.clientWidth || 200, eye.clientHeight || 60, charCutinTune(p0.char));
    Object.assign(eye.style, { backgroundImage: `url("${url}")`, backgroundSize: bg.size, backgroundPosition: bg.pos }); }
  scState.freeze = { t: 0, kind, st, el: box, snd: scPlayJingle() };
  if (typeof vib === 'function') vib([30, 40, 60]);
}
function superchatFreezeUpdate(dt) {
  const f = scState.freeze; if (!f) return;
  f.t += Math.max(0, Math.min(.1, dt || 0));
  if (f.t >= SC_RULE.freezeSec) scFreezeEnd(true);
}
// 演出を終える。apply=true なら効果を出して再開する
function scFreezeEnd(apply) {
  const f = scState.freeze; if (!f) return;
  scState.freeze = null;
  if (f.el) f.el.remove();
  if (!apply) { try { if (f.snd) f.snd.stop(); } catch (_) {} return; }
  if (f.st === S && applySuperChat(f.st, f.st.players[0], f.kind)) { if (typeof sfx === 'function') sfx('item'); }
  if (typeof last !== 'undefined') { last = performance.now(); acc = 0; }
}
/* ===== 開発用:強制出現(開発用サーバーだけ) ===== */
function scDevHost() { try { return !!(window.__tcBoot && __tcBoot.isDevHost && __tcBoot.isDevHost(location.hostname, location.port)); } catch (_) { return false; } }
(function scDevPanel() {
  if (!scDevHost()) return;
  const panel = document.querySelector('#pauseMenu .pausePanel'); if (!panel) return;
  const box = document.createElement('div'); box.id = 'pauseDevSc'; box.hidden = true;
  box.innerHTML = '<div class="pdsTitle">スパチャを出す（開発用）</div><div class="pdsBtns"></div>';
  for (const k of Object.keys(SC_KINDS)) {
    const b = document.createElement('button'); b.type = 'button'; b.dataset.kind = k; b.textContent = SC_KINDS[k].name + (SC_KINDS[k].rainbow ? '（虹）' : '');
    box.querySelector('.pdsBtns').appendChild(b);
    bindModalTapAction(b, { active: () => battlePaused(), run: () => { scState.force.push(k); resumeBattle(); } });
  }
  panel.appendChild(box);
  // 一時停止メニューを開いたとき、CPU 戦(練習場でない)の試合中だけ見せる
  new MutationObserver(() => { box.hidden = $('pauseMenu').hidden || !(S && S.audience && !S.practice && phase === 'play'); }).observe($('pauseMenu'), { attributes: true, attributeFilter: ['hidden'] });
})();
window.__superchat = { state: scState, rule: SC_RULE, kinds: SC_KINDS, spawn: k => { scState.force.push(k); }, take: (i = scState.items.length - 1) => scState.items[i] && scTake(scState.items[i]) };
