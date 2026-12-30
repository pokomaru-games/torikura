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
// 2026-12-25 基本設定(名前・推し色・推しマーク・ファンネーム・表示倍率。data/char_profile.js)。範囲は tools/char_data.py の PROFILE_* と同じ(どちらかを変えたら両方を直す)
// bodyPx は正面画像の頭頂から靴底までの高さ(px。頭上の飾り・獣耳などを除く)。管理ツールが表示身長⇔表示倍率を計算するための記録で、ゲームの描画には使わない
const CHAR_PROFILE = { nameMax: 16, fanMax: 20, markMax: 3, lim: { scale: [0.5, 1.5], bodyPx: [50, 1000] } };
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
// 基本設定の 1 人分。無い・形の合わない項目は src(ゲームのソースの値)のまま使う(データが壊れていてもゲームを止めない)
function charProfileValues(raw, src) {
  const r = raw && typeof raw === 'object' ? raw : {}, [lo, hi] = CHAR_PROFILE.lim.scale;
  const text = (v, max) => typeof v === 'string' && v.trim() !== '' && [...v].length <= max && !/[<>&"'`]/.test(v);
  return {
    name: text(r.name, CHAR_PROFILE.nameMax) ? r.name : src.name,
    color: typeof r.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(r.color) ? r.color : src.color,
    mark: text(r.mark, 32) ? r.mark : src.mark,
    fan: r.fan === '' || text(r.fan, CHAR_PROFILE.fanMax) ? r.fan : src.fan,
    scale: typeof r.scale === 'number' && r.scale >= lo && r.scale <= hi ? r.scale : src.scale,
  };
}
// 2026-12-30 視認性設定(爆発予告色・爆発範囲の文字・ギフト取得マークの背景色。data/char_look.js)。未設定('')・形の合わない項目は、これまでどおりの見た目(推し色・文字なし・白)
// 文字は 1 つ(つなぎの絵文字も 1 つと数える)。規則は tools/char_data.py の _validate_look と同じ(どちらかを変えたら両方を直す)
function charOneGlyph(s) {
  if (typeof s !== 'string' || !s || s.length > 16 || /[\s<>&"'`\p{Cc}\p{Co}\p{Cs}]/u.test(s) || /^[\p{M}\p{Cf}]/u.test(s)) return false;
  return typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(s)].length === 1 : [...s.replace(/[\p{M}\u200d]/gu, '')].length === 1;
}
const charIsColor = v => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);
function charLook(id) {
  const r = charTuneData('look')[id] || {}, text = charOneGlyph(r.text) ? r.text : '';
  return { warnColor: charIsColor(r.warnColor) ? r.warnColor : '', textOn: r.textOn === true && text !== '', text, giftBg: charIsColor(r.giftBg) ? r.giftBg : '' };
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
// ----- 発生確率(2026-12-26。負け台詞・配信コメント・呼び名・ダウン音声の、同じ欄の中の選ばれやすさ。形式は docs/char_data_format.md 2.7) -----
// rates は items と同じ並びの %(合計 100)。未設定・形の合わないもの(数が違う・範囲外・合計が 100 でない)は null＝均等として扱う
function charRates(rates, n) {
  if (n < 2 || !Array.isArray(rates) || rates.length !== n || !rates.every(v => typeof v === 'number' && v >= 0 && v <= 100)) return null;
  return Math.abs(rates.reduce((a, b) => a + b, 0) - 100) <= .05 ? rates : null;
}
// 抽選の候補。0% の項目は除く(ほかの欄と混ぜるときの「個数」にも数えない)
function charRatePool(items, rates) {
  const r = charRates(rates, items.length); if (!r) return { items, rates: null };
  return { items: items.filter((_, i) => r[i] > 0), rates: r.filter(v => v > 0) };
}
// 候補から 1 つ選ぶ。u は 0 以上 1 未満の乱数
function charRatePick(pool, u) {
  const { items, rates } = pool; if (!rates) return items[Math.floor(u * items.length)];
  let x = u * rates.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) { x -= rates[i]; if (x < 0) return items[i]; }
  return items[items.length - 1];
}
// ダウン音声 1 人分:一覧だけ(確率は未設定)か、{files, rates}
const charVoiceFiles = v => { const f = v && !Array.isArray(v) && typeof v === 'object' ? v.files : v; return Array.isArray(f) ? f : typeof f === 'string' ? [f] : []; };
const charVoiceRates = v => (v && !Array.isArray(v) && typeof v === 'object' ? charRates(v.rates, charVoiceFiles(v).length) : null);
// 負け台詞(以前は index.html の #lineData)
const charLineData = () => charTuneData('lines');
