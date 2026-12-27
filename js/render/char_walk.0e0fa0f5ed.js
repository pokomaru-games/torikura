// tric crac js/render/char_walk.js — 歩行モーション(2026-12-27 試験実装、同日 開発者が正式採用)
'use strict';
/* js/render/board.js の drawPlayer が、移動中の選手について描くコマを charWalkFrame に聞く。縮尺・足元・描画順は drawPlayer の計算を使う。
     ゲームの状態は読むだけで、移動速度・当たり判定・ルールには触れない。
   登録値(枚数・周期・足元)と画像は tools/build_walk_assets.py が書き出す(js/render/char_walk_data.js・assets/characters/walk_*)。
   画像は 1 人あたり約 1.6 MB あるので、起動時には読まず、その試合に出るキャラの分だけを newMatch(js/game/flow.js。練習は startPractice=js/game/practice.js)で読む。出ないキャラの分は手放す。
   4 方向の画像がそろうまで・読めないとき・登録の無いキャラ・オプション「歩行モーション」が無効のときは、これまでどおり静止画 */
const charWalkSheets = new Map(); // キャラ ID → { imgs: {方向: Image}, ready, failed, done(読み終わりか失敗で解決する Promise) }
const charWalkStarted = new WeakMap(); // 選手 → 歩き始めた試合時刻(秒)。方向転換では続け、止まったら捨てる

function charWalkLoad(id) {
  const m = CHAR_WALK[id]; if (!m) return Promise.resolve();
  let e = charWalkSheets.get(id);
  if (!e) {
    e = { imgs: {}, ready: false, failed: false, done: null }; charWalkSheets.set(id, e);
    e.done = Promise.all(Object.entries(m.sheets).map(([dir, url]) => {
      const im = e.imgs[dir] = new Image(); im.src = url;
      return im.decode();
    })).then(() => { e.ready = true; }, err => { e.failed = true; console.warn('[歩行モーション] 画像を読めないため静止画のまま:', id, err); });
  }
  return e.done;
}
// 試合に出るキャラの分を読み始め、まだ読めていないキャラの一覧を返す。前の試合の残りと、読めなかった分(次の試合で読み直す)は手放す
function charWalkPrepare(chars) {
  const need = OPTIONS.walkMotion === 'on' ? [...new Set(chars)].filter(id => CHAR_WALK[id]) : [];
  for (const [id, e] of charWalkSheets) if (!need.includes(id) || e.failed) charWalkSheets.delete(id);
  for (const id of need) charWalkLoad(id);
  return need.filter(id => !charWalkSheets.get(id).ready);
}
// 描くコマ { img, slot, sx, w, h, foot, bodyHeight }。静止画のままにするときは null
function charWalkFrame(st, pl, dir) {
  const m = CHAR_WALK[pl.char];
  // 試合終了後は最後の刻みの pl.moved が残るので、止まっている扱いにする。パリィの後退は歩きではない
  const walking = pl.moved && !pl.parry.slide && !st.ended;
  if (!walking) charWalkStarted.delete(pl);
  if (!m || !walking || OPTIONS.walkMotion !== 'on') return null;
  const e = charWalkSheets.get(pl.char);
  if (!e) { charWalkLoad(pl.char); return null; } // 試合の途中で有効にしたとき
  if (!e.ready) return null;
  if (!charWalkStarted.has(pl)) charWalkStarted.set(pl, st.t);
  const ms = (st.t - charWalkStarted.get(pl)) * 1000 % m.durationMs; // 試合時刻で進めるので、試合が止まる演出の間はコマも止まる
  const slot = Math.min(m.count - 1, Math.floor(ms / m.durationMs * m.count));
  return { img: e.imgs[dir], slot, sx: slot * m.canvas[0], w: m.canvas[0], h: m.canvas[1], foot: m.foot, bodyHeight: m.bodyHeight };
}
