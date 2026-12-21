// tric crac js/render/char_tune.js — キャラクターごとの表示調整(顔アイコン・固有技カットイン)と負け台詞のデータの受け口
// 2026-12-17 キャラクター管理ツール(tools/char_editor/)で追加。データは data/char_icon.js・data/char_cutin.js・data/char_lines.js
// (中身は JSON。形式は docs/char_data_format.md)。ゲームはこのデータだけを読み、管理ツールには依存しない。
// この部品は画面(DOM)に触れずに読み込めるようにしてある(管理ツールのプレビューも同じ計算を使い、ゲームとの表示の一致を保つ)。
'use strict';
const CHAR_TUNE = {
  // 顔アイコン(2026-12-17 追加改修で、切り抜き済みの *_icon.png から正面全身画像 *_front.png の円形の切り抜きへ変更):
  // x・y は円の中心(正面画像の幅・高さに対する割合)、size は円の直径(正面画像の高さに対する割合)。def はデータの無いキャラ(新キャラ)の仮の値
  icon: { def: { x: 0.5, y: 0.3, size: 0.5 }, lim: { x: [-0.5, 1.5], y: [-0.5, 1.5], size: [0.05, 2] } },
  // カットイン:x・y は帯の中心に置く正面画像の点(画像の幅・高さに対する割合)、zoom=1 で帯の高さに画像の高さの 0.20 が入る(2026-12-17 以前の既定の高さ)
  // 帯の横幅は画面ごとに変わるので、横に見える範囲は帯の縦横比から決まる(画像は縦横同じ倍率で描くので伸び縮みしない)
  cutin: { def: { x: 0.5, y: 0.42, zoom: 1 }, lim: { x: [0, 1], y: [0, 1], zoom: [0.5, 4] }, baseH: 0.20 },
  iconOut: 192, // 調整した顔アイコンを作る画像の一辺(px)。表示は最大でも 60px 前後なので、高精細の画面でも足りる大きさ
};
const charTuneData = kind => { const d = typeof window !== 'undefined' && window.TC_CHAR_DATA && window.TC_CHAR_DATA[kind]; return d && typeof d === 'object' ? d : {}; };
// 数値の調整値を読む。無い・数でない・範囲外の値は既定値に戻す(データが壊れていてもゲームを止めない)
function charTuneValues(kind, raw) {
  const spec = CHAR_TUNE[kind], out = {};
  for (const k of Object.keys(spec.def)) {
    const v = raw && raw[k], [lo, hi] = spec.lim[k];
    out[k] = typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : spec.def[k];
  }
  return out;
}
const charIconTune = id => charTuneValues('icon', charTuneData('icon')[id]);
const charCutinTune = id => charTuneValues('cutin', charTuneData('cutin')[id]);
// 顔アイコンを正方形の canvas に描く(img は正面全身画像。円の切り抜きは、これまでどおり使う側が行う)。画像は縦横同じ倍率で描く
function charTunedIconCanvas(img, t, size) {
  size = size || CHAR_TUNE.iconOut;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  if (!iw || !ih) return c;
  const k = size / (t.size * ih); // 円の直径(正面画像の高さ×size)が出力の一辺になる倍率
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(img, size / 2 - t.x * iw * k, size / 2 - t.y * ih * k, iw * k, ih * k);
  return c;
}
// カットインの目元の背景(px)。elW×elH の帯に、画像を縦横同じ倍率で置く
function charCutinBg(iw, ih, elW, elH, t) {
  const k = elH / (CHAR_TUNE.cutin.baseH / t.zoom * ih), bw = iw * k, bh = ih * k;
  return { size: `${bw.toFixed(2)}px ${bh.toFixed(2)}px`, pos: `${(elW / 2 - t.x * bw).toFixed(2)}px ${(elH / 2 - t.y * bh).toFixed(2)}px`, k };
}
// 負け台詞(以前は index.html の #lineData)。形式は変えていない
const charLineData = () => charTuneData('lines');
