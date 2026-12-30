// tric crac js/render/board.js — 人の操作の読み取り・描画の土台・キャラ4方向ドット絵(v0.35 の UI スクリプト 3358〜3686 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 6a. 人の操作 =====
const human = { stick: { active: false, ox: 0, oy: 0, vx: 0, vy: 0 }, keys: new Set(), dir: { x: 0, y: 0 }, path: [], target: null, placeQ: false, skillQ: false, parryQ: 0, parrySeq: 0, fireQ: [], fireSources: new Set(), auxQ:[], auxSources:new Set(), auxToken:null, stuck: 0 };
function humanInput(st, dt) {
  if (st === S) padInput.poll(); // コントローラー(js/ui/gamepad.js)を 1 刻みの直前に読む(遅れを増やさない)
  const pl = st.players[0], R = st.rules, out = { mx: 0, my: 0, place: human.placeQ, skill: human.skillQ, parry: human.parryQ, fire: human.fireQ.splice(0), aux:human.auxQ.splice(0) };
  pl.human=true;
  human.placeQ = false; human.skillQ = false; human.parryQ = 0;
  const k = human.keys;
  const kx = typeof isActionHeld === 'function'
    ? (isActionHeld('moveRight') ? 1 : 0) - (isActionHeld('moveLeft') ? 1 : 0)
    : (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
  const ky = typeof isActionHeld === 'function'
    ? (isActionHeld('moveDown') ? 1 : 0) - (isActionHeld('moveUp') ? 1 : 0)
    : (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0) - (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0);
  if (R.move === 'B') {
    if (human.dir.x || human.dir.y) {
      out.mx = human.dir.x; out.my = human.dir.y; out.lane = true; // レーン中央への寄せはstep()が衝突判定つきで行う
    }
  } else if (kx || ky) { out.mx = kx; out.my = ky; human.path = []; human.target = null; }
  else if (R.move === 'A' && human.stick.active) { out.mx = human.stick.vx; out.my = human.stick.vy; }
  else if (R.move === 'C' && human.path.length) {
    const v = follow(pl, human.path); out.mx = v.mx; out.my = v.my;
    if (!human.path.length) human.target = null;
  }
  return out;
}
function humanAfterStep(st, dt) {
  const pl = st.players[0];
  // v0.38 2-3A-2(独立レビューの指摘で直した)技で移動を省いた刻み(S01 の着地など)は、ぶつかって止まったのと区別する。
  // A:スティック・キーはそのまま(何もしない) B:進む向きを保つ C:行き先を保ち、着いた場所から道を探し直す(行けなければ行き先を消す)
  if (pl.skHalt) {
    human.stuck = 0;
    if (st.rules.move === 'C' && human.target != null) {
      const g = bfs(st, pl, Math.floor(pl.x), Math.floor(pl.y)), p = pathTo(st, g, human.target);
      human.path = p || []; if (!human.path.length) human.target = null;
    }
    return;
  }
  if (st.rules.move === 'B' && (human.dir.x || human.dir.y) && !pl.moved && pl.stun <= 0) human.dir = { x: 0, y: 0 };
  if (st.rules.move === 'C' && human.path.length && !pl.moved && pl.stun <= 0) {
    human.stuck += dt;
    if (human.stuck > .3 && human.target != null) { human.stuck = 0; const g = bfs(st, pl, Math.floor(pl.x), Math.floor(pl.y)); human.path = pathTo(st, g, human.target) || []; }
  } else human.stuck = 0;
}

// ===== 5. 描画 =====
const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
// プレイヤーごとの見た目。選んだキャラのデータから makeStyle で作る(色はメイン色を基準に明暗だけ調整)
const hexRgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function shade(h, k) { // k>0 で白へ、k<0 で黒へ寄せる
  const to = k > 0 ? 255 : 0, a = Math.abs(k);
  return '#' + hexRgb(h).map(v => Math.round(v + (to - v) * a).toString(16).padStart(2, '0')).join('');
}
// ===== v0.34 キャラクター4方向ドット絵・表示名・共通キャッシュ(UI層管理・ゲームコア完全一致維持) =====
const CHAR_DRAW = {
  globalScale: 1.0,       // 全キャラクター共通の表示倍率(実機確認後に一括調整可能)
  baseTileHeight: 1.62,   // 基準キャラ(refSpriteH, scale=1.0)の盤面上表示高さ(マス単位)
  refSpriteH: 260,        // 全キャラ同一原本縮小率(0.40)における基準高さ(px)
  smoothing: true,        // 描画時の補間処理(ドット輪郭の見え方を実機確認後に調整可能)
  smoothingQuality: 'high',
  diagHysteresis: DIR4_HYST, // 斜め移動時の方向切替チャタリング防止係数(v0.38 2-3B からゲームコアの DIR4_HYST。対戦の向きはコアの pl.dir4)
  minMoveEps: DIR4_EPS,
};
// 内部ID(コア維持) → 表示名・実装用素材ID・個別初期倍率(原本2172x724直接適用)・靴底/身体中心軸アンカー(ax, ay)
// 2026-12-15 表示身長の統一(開発者が第二次試作 6d334f2 を目視確認し正式採用):scale は頭上の装飾品を除いた頭頂から靴底までの高さで決める。
//   基準(1マス110px換算):標準体格 155.3px、小柄体格 135.1px を目安。表示高さ = 画像の高さ × scale × CHAR_DRAW.baseTileHeight / refSpriteH × マスの大きさ。
//   正面画像の頭頂から靴底まで(px):ちえり259・すず255・めめめ224・ばあちゃる220・シロ212・イオリ210・ピノ219(小柄)。統一前の scale はすず0.92・他1.00。
const CHAR_VISUAL = {
  cherry: {
    assetId: 'chieri', name: '花京院ちえり', scale: 0.875,
    // 2026-12-14 グラフィック刷新試作：2頭身画像(chieri_v2_*)のアンカー。旧ドット絵は front [0.5085, 0.9938] back [0.5087, 0.9938] right [0.6447, 0.9938] left [0.3513, 0.9938]
    // 2026-12-15 ちえり再調整：頭身を調整した画像(chieri_v3_*)のアンカー。正面の人物の高さを第一弾と同じ260pxにそろえたので scale 1.00 は据え置き。第一弾(chieri_v2_*)は front [0.5009, 1.0000] back [0.5009, 1.0000] right [0.6674, 1.0000] left [0.3462, 1.0000]
    // 2026-12-25 再作成画像(chieri_v4_*)のアンカー。頭頂から靴底までは v3 と同じ259pxなので scale 0.875 は据え置き。v3 は front [0.5009, 1.0000] back [0.4991, 1.0000] right [0.6616, 1.0000] left [0.3513, 1.0000]
    anchors: { front: [0.5019, 1.0000], back: [0.4991, 1.0000], right: [0.6509, 1.0000], left: [0.3493, 1.0000] },
  },
  lemon: {
    assetId: 'suzu', name: '神楽すず', scale: 0.889,
    // 2026-12-15 グラフィック刷新試作第三弾：2頭身画像(suzu_v2_*)のアンカー。人物の高さは旧ドット絵と同じ256pxにそろえたので scale 0.92 は据え置き。旧ドット絵は front [0.4717, 0.9923] back [0.5573, 0.9923] right [0.6100, 0.9923] left [0.3978, 0.9923]
    // 2026-12-16 すずの画像差し替え(suzu_v3_*)のアンカー。正面の頭頂から靴底までは第三弾と同じ255pxなので scale 0.889 は据え置き。第三弾(suzu_v2_*)は front [0.5063, 1.0000] back [0.4546, 1.0000] right [0.5833, 1.0000] left [0.4669, 1.0000]
    anchors: { front: [0.5781, 1.0000], back: [0.4521, 1.0000], right: [0.5874, 1.0000], left: [0.4621, 1.0000] },
  },
  mushroom: {
    assetId: 'iori', name: 'ヤマトイオリ', scale: 1.079,
    // 2026-12-15 グラフィック刷新試作第四弾：2頭身画像(iori_v2_*)のアンカー。正面の人物の高さを旧ドット絵と同じ234pxにそろえたので scale 1.00 は据え置き。旧ドット絵は front [0.5018, 0.9916] back [0.5027, 0.9916] right [0.6366, 0.9915] left [0.3654, 0.9915]
    anchors: { front: [0.5232, 1.0000], back: [0.5025, 1.0000], right: [0.6124, 1.0000], left: [0.3971, 1.0000] },
  },
  ant: {
    assetId: 'pino', name: 'カルロ・ピノ', scale: 0.900,
    // 2026-12-14 グラフィック刷新試作第二弾：2頭身画像(pino_v2_*)のアンカー。旧画像は front [0.5355, 0.9912] back [0.4644, 0.9912] right [0.6329, 0.9912] left [0.3730, 0.9912]
    anchors: { front: [0.4901, 1.0000], back: [0.5051, 1.0000], right: [0.6128, 1.0000], left: [0.3779, 1.0000] },
  },
  // 2026-12-14 原本 2000x667(他4人の原本 2172x724 と別寸法)を同じ縮小係数 0.40 で縮小。アンカーは足元(alpha>=128 の最下12行)の左右中点と最下行(tools/build_char_assets_shiro.ps1)
  // 2026-12-14 開発者指示で画像を第2版(source/shiro_v2_original.webp)へ差し替え、アンカーも測り直した
  shiro: {
    assetId: 'shiro', name: '電脳少女シロ', scale: 1.069,
    // 2026-12-15 グラフィック刷新試作第五弾：2頭身画像(shiro_v3_*)のアンカー。正面の人物の高さを差し替え前と同じ254pxにそろえたので scale 1.00 は据え置き。差し替え前は front [0.5065, 0.9982] back [0.5000, 0.9982] right [0.6134, 0.9982] left [0.3988, 0.9982]
    // 2026-12-25 再作成画像(shiro_v4_*)のアンカー。アホ毛を除く頭頂から靴底までを v3 とそろえた(同じ測り方で v3 214px・v4 213px。全高は254→257px)ので scale 1.069 は据え置き。v3 は front [0.5109, 1.0000] back [0.4984, 1.0000] right [0.6061, 1.0000] left [0.4141, 1.0000]
    anchors: { front: [0.5167, 1.0000], back: [0.5075, 1.0000], right: [0.6018, 1.0000], left: [0.4152, 1.0000] },
  },
  // 2026-12-15 6人目 ばあちゃる:原本 2172x724 を縮小率 0.42832 で高さ 242px(既存5人の表示身長の平均)へ。アンカーは足元(alpha>=128 の最下12行)の左右中点と最下行(tools/build_char_assets_ubiba.ps1)
  ubiba: {
    assetId: 'ubiba', name: 'ばあちゃる', scale: 1.030,
    anchors: { front: [0.5135, 1.0000], back: [0.4987, 1.0000], right: [0.4848, 1.0000], left: [0.5155, 1.0000] },
  },
  // 2026-12-15 7人目 もこ田めめめ:原本 2171x724 を縮小率 0.38474 で正面の人物の高さ 242px(ばあちゃると同じ基準)へ。4方向とも原本の絵(反転なし)。アンカーは足元(alpha>=128 の最下12行)の左右中点と最下行(tools/build_char_assets_mememe.ps1)
  mememe: {
    assetId: 'mememe', name: 'もこ田めめめ', scale: 1.012,
    anchors: { front: [0.5042, 1.0000], back: [0.5021, 1.0000], right: [0.6379, 1.0000], left: [0.3526, 1.0000] },
  },
  // 2026-12-27 8〜10人目(開発限定から正式キャラへ):画像・倍率・アンカーは開発限定のときのまま(生成は tools/build_dev_char_assets.ps1、値は docs/assets.md)
  miriri: {
    assetId: 'miriri', name: '七星みりり', scale: 0.936,
    anchors: { front: [0.5130, 1], back: [0.5054, 1], right: [0.5881, 1], left: [0.4049, 1] },
  },
  rikumu: {
    assetId: 'rikumu', name: 'リクム', scale: 1.025,
    anchors: { front: [0.5230, 1], back: [0.4852, 1], right: [0.6951, 1], left: [0.3237, 1] },
  },
  ruru: {
    assetId: 'ruru', name: 'ルルン・ルルリカ', scale: 0.921,
    anchors: { front: [0.5046, 1], back: [0.4988, 1], right: [0.6529, 1], left: [0.3513, 1] },
  },
  // 2026-12-30 11〜16人目(ぶいぱい1期生。開発限定から正式キャラへ):画像・倍率・アンカーは開発限定のときのまま(せつなの画像は setsuna_v3_*)
  setsuna: {
    assetId: 'setsuna_v3', name: '斜落せつな', scale: 0.8145,
    anchors: { front: [0.5054, 1], back: [0.4843, 1], right: [0.5776, 1], left: [0.4181, 1] },
  },
  maru: {
    assetId: 'maru', name: '紅蓮罰まる', scale: 0.936,
    anchors: { front: [0.5134, 1], back: [0.5049, 1], right: [0.6134, 1], left: [0.3800, 1] },
  },
  pane: {
    assetId: 'pane', name: '秘間慈ぱね', scale: 1.069,
    anchors: { front: [0.5108, 1], back: [0.4988, 1], right: [0.5804, 1], left: [0.4090, 1] },
  },
  misaki: {
    assetId: 'misaki', name: '鬼頭みさき', scale: 0.936,
    anchors: { front: [0.5487, 1], back: [0.5243, 1], right: [0.6253, 1], left: [0.3858, 1] },
  },
  pick: {
    assetId: 'pick', name: '甘噛あめ', scale: 0.936,
    anchors: { front: [0.5230, 1], back: [0.5098, 1], right: [0.5659, 1], left: [0.4455, 1] },
  },
  chihaya: {
    assetId: 'chihaya', name: '十六夜ちはや', scale: 0.936,
    anchors: { front: [0.5149, 1], back: [0.5055, 1], right: [0.6316, 1], left: [0.3897, 1] },
  },
  // 2026-12-30 新人従業員(解放キャラ。js/core.js の UNLOCK_CHARACTERS):値はチュートリアル試作のときのまま
  staff_newbie: {
    assetId: 'staff_newbie', name: '新人従業員', scale: 0.936,
    anchors: { front: [0.5051, 1], back: [0.5069, 1], right: [0.5775, 1], left: [0.3815, 1] },
  },
};
const CHAR_DIRS = ['front', 'back', 'right', 'left'];
const charVisualOf = id => CHAR_VISUAL[id] || null;
const charDefOf = id => CHARACTERS.find(c => c.id === id) || UNLOCK_CHARACTERS.find(c => c.id === id); // まだ解放していないキャラも含む
// 通常キャラは UI 層の正式名称を返し、検証用の一時キャラ等で name が明示変更・追加されている場合はそれも尊重
const charDisplayName = id => {
  const ch = charDefOf(id) || charById(id), v = CHAR_VISUAL[id];
  if (!v) return ch.name;
  const orig = { cherry: 'チェリー', lemon: 'レモン', mushroom: 'キノコ', ant: 'アリ' }[id];
  return (ch && ch.name && ch.name !== orig) ? ch.name : v.name;
};
// 2026-12-25 基本設定(data/char_profile.js。キャラクター管理ツールで編集)を CHARACTERS・CHAR_VISUAL に反映する。データが無いキャラ・項目は、上のソースの値のまま。
// 何度呼んでもよい(元の値 CHAR_PROFILE_SRC から作り直す)。ID・性能・固有技・CPU・足元の位置には触れない。ファンネーム(fan)は CHARACTERS の fanName に入れる(今は画面に出す場所が無い)
const CHAR_PROFILE_SRC = {};
function applyCharProfile(id) {
  const ch = charDefOf(id), v = CHAR_VISUAL[id];
  if (!ch || !v) return;
  const src = CHAR_PROFILE_SRC[id] || (CHAR_PROFILE_SRC[id] = { name: charDisplayName(id), color: ch.color, mark: ch.mark, markAlt: ch.markAlt, fan: '', scale: v.scale });
  const p = charProfileValues(charTuneData('profile')[id], src);
  if (charDisplayName(id) !== p.name) { v.name = p.name; if (charDisplayName(id) !== p.name) ch.name = p.name; } // コアの旧内部名(チェリーなど)は変えない
  ch.color = p.color; ch.mark = p.mark; ch.fanName = p.fan; v.scale = p.scale;
  ch.markAlt = src.markAlt === src.mark ? p.mark : src.markAlt; // 代替記号に推しマークを使っているキャラ(開発限定)は一緒に変える
}
for (const c of [...CHARACTERS, ...UNLOCK_CHARACTERS]) applyCharProfile(c.id);
const CHAR_IMG_CACHE = new Map(); // url -> { img, ok, err }
let charForceFallback = false; // 検証用フォールバック強制フラグ
function charAssetUrl(charId, kind) {
  const rec = ASSETS.characters && ASSETS.characters[charId];
  return rec ? rec[kind] || null : null;
}
function charCacheGet(url) {
  if (!url) return null;
  let e = CHAR_IMG_CACHE.get(url);
  if (!e) {
    const im = new Image();
    e = { img: im, ok: false, err: false };
    CHAR_IMG_CACHE.set(url, e);
    im.onload = () => {
      e.ok = im.naturalWidth > 0; e.err = !e.ok;
      if (typeof refreshCharVisuals === 'function') refreshCharVisuals();
    };
    im.onerror = () => { e.ok = false; e.err = true; };
    im.src = url;
  }
  return e;
}
function charSpriteImg(charId, dir = 'front') {
  if (charForceFallback) return null;
  const e = charCacheGet(charAssetUrl(charId, dir));
  return e && e.ok ? e.img : null;
}
// 2026-12-17 顔アイコン(data/char_icon.js。管理ツール tools/char_editor/ で編集)。同日の追加改修で、元の画像を切り抜き済みの *_icon.png から
// 正面全身画像 *_front.png へ変更した(盤面用に読み込み済みの画像なので通信は増えない)。調整値(円の中心と直径)で正方形の画像を 1 度だけ作り、
// ゲーム内のすべての丸いアイコンで使う(円の切り抜きは使う側のまま)。作り終わるまでは null(推しマークの仮表示)。
// 正面画像が無い・読めないキャラは、これまでどおり *_icon.png をそのまま使う
const CHAR_ICON_TUNED = new Map(); // キャラ ID → { key, img, ok, fail }
function charIconPlain(charId) { const e = charCacheGet(charAssetUrl(charId, 'icon')); return e && e.ok ? e.img : null; }
function charIconImg(charId) {
  if (charForceFallback) return null;
  const fe = charCacheGet(charAssetUrl(charId, 'front'));
  if (!fe || fe.err) return charIconPlain(charId);
  if (!fe.ok) return null;
  const t = charIconTune(charId), key = `${fe.img.src}|${t.x}|${t.y}|${t.size}`;
  let r = CHAR_ICON_TUNED.get(charId);
  if (!r || r.key !== key) {
    r = { key, img: new Image(), ok: false, fail: false }; CHAR_ICON_TUNED.set(charId, r);
    const rr = r;
    rr.img.onload = () => { rr.ok = true; if (typeof refreshCharVisuals === 'function') refreshCharVisuals(); };
    rr.img.onerror = () => { rr.fail = true; };
    try { rr.img.src = charTunedIconCanvas(fe.img, t).toDataURL('image/png'); } catch (_) { rr.fail = true; }
  }
  return r.ok ? r.img : r.fail ? charIconPlain(charId) : null;
}
function preloadCharAssets() {
  if (!ASSETS.characters) return;
  // 2026-12-17 顔アイコンは正面画像から作るので、*_icon.png は先読みしない(正面画像が読めないときだけ charIconPlain が読む)
  for (const rec of Object.values(ASSETS.characters)) {
    for (const [kind, url] of Object.entries(rec)) if (url && !(kind === 'icon' && rec.front)) charCacheGet(url);
  }
}
// v0.34 画像読み込み完了・フォールバック切替時の部分更新(操作対象のボタン・カードDOMを破棄せず画像要素のみ差し替える)
function refreshCharModeIcons(root) {
  if (!root) return;
  for (const el of root.querySelectorAll('[data-char-icon]')) {
    const ic = charIconImg(el.dataset.charIcon);
    const curImg = el.querySelector('img');
    if (ic) {
      if (curImg) { if (curImg.getAttribute('src') !== ic.src) curImg.src = ic.src; }
      else { const im = document.createElement('img'); im.src = ic.src; im.alt = ''; el.appendChild(im); }
    } else if (curImg) {
      curImg.remove();
    }
  }
}
function refreshCharFaces(root) {
  if (!root) return;
  for (const el of root.querySelectorAll('[data-char-face]')) {
    const ic = charIconImg(el.dataset.charFace);
    const curImg = el.querySelector('.charFaceImg');
    if (ic) {
      el.classList.add('hasFace');
      if (curImg) { if (curImg.getAttribute('src') !== ic.src) curImg.src = ic.src; }
      else { const im = document.createElement('img'); im.className = 'charFaceImg'; im.src = ic.src; im.alt = ''; el.insertBefore(im, el.firstChild); }
    } else {
      el.classList.remove('hasFace');
      if (curImg) curImg.remove();
    }
  }
}
function refreshCharSelectHero(stage) {
  if (!stage) return;
  const visBox = stage.querySelector('.selHeroVis[data-char-hero]');
  if (!visBox) return;
  const cid = visBox.dataset.charHero, ch = charById(cid), vis = charVisualOf(cid);
  if (!ch || ch.img) return;
  const frontSpr = vis ? charSpriteImg(cid, 'front') : null;
  const glow = visBox.querySelector('.selHeroGlow');
  const curSpr = visBox.querySelector('.selHeroSprite');
  const curOrb = visBox.querySelector('.selHeroOrb');
  if (frontSpr) {
    const heroScale = vis.scale * (frontSpr.naturalHeight / CHAR_DRAW.refSpriteH);
    const [heroAx, heroAy] = (vis.anchors && vis.anchors.front) || [0.5, 0.99];
    const applyStyle = im => {
      if (im.getAttribute('src') !== frontSpr.src) im.src = frontSpr.src;
      im.alt = charDisplayName(cid);
      im.style.setProperty('--ax', String(heroAx));
      im.style.setProperty('--ay', String(heroAy));
      im.style.setProperty('--hs', heroScale.toFixed(4));
    };
    if (curSpr) {
      applyStyle(curSpr);
    } else {
      const im = document.createElement('img');
      im.className = 'selHeroSprite';
      applyStyle(im);
      if (curOrb) curOrb.replaceWith(im);
      else visBox.insertBefore(im, glow || visBox.firstChild);
    }
  } else if (!curOrb) {
    const orb = document.createElement('div');
    orb.className = 'selHeroOrb'; orb.setAttribute('aria-hidden', 'true');
    const mk = document.createElement('span'); mk.className = 'mk' + charMarkCls(ch); mk.textContent = charMarkOf(ch);
    orb.appendChild(mk);
    if (curSpr) curSpr.replaceWith(orb);
    else visBox.insertBefore(orb, glow || visBox.firstChild);
  }
}
function refreshCharVisuals() {
  if (typeof phase === 'undefined') return;
  if (phase === 'mode') refreshCharModeIcons($('modeList'));
  else if (phase === 'setup') { // 2026-12-15 全身カード・ポップアップは画像の読み込み後に作り直す(未読込時は丸い仮の絵)
    if ($('setup').querySelector('.castOrb:not(.castRnd)')) buildSetup(); else refreshCharFaces($('setup'));
    if (typeof castPickOpen === 'function' && castPickOpen()) { if ($('castPick').querySelector('.castOrb:not(.castRnd)')) buildCastPick(); else refreshCharFaces($('castPick')); }
  }
  else if ((phase === 'finish' || phase === 'result') && rs && rs.revealed && rs.shape && typeof drawHero === 'function') drawHero(rs.shape.heroes, true);
}
// 描画用の4方向状態。v0.38 2-3B から、対戦の向きはゲームコアの pl.dir4(step で決める。技 S02 の向きと同じ値)をそのまま使う。
// playerDirs は、描いた向きの写し(検証・lab 用)。決め方は core.js の nextDir4(v0.34 のこの関数の処理を移した)
const playerDirs = ['front', 'front', 'front', 'front'];
function resetPlayerDirs() { playerDirs.fill('front'); }
// コアの向きを持たない人(遊び方のデモなど)の向き。決め方はコアと同じ nextDir4
function resolveDirFromFace(prevDir, pl) {
  const cur = prevDir || 'front';
  if (!pl || !pl.moved || !pl.face) return cur;
  return nextDir4(cur, pl.face);
}
function updatePlayerDir(pl) {
  const d = pl && DIR4[pl.dir4] ? pl.dir4 : resolveDirFromFace(playerDirs[pl.id] || 'front', pl);
  playerDirs[pl.id] = d;
  return d;
}
function charTopOffset(charId, cs = CS) {
  const v = charVisualOf(charId);
  if (!v || !charSpriteImg(charId, 'front')) return cs * C.PR * 1.25 * 1.6;
  const im = charSpriteImg(charId, 'front');
  const unit = (cs * CHAR_DRAW.baseTileHeight * CHAR_DRAW.globalScale) / CHAR_DRAW.refSpriteH;
  return im.naturalHeight * v.scale * unit - cs * C.PR * 1.25 * 0.55;
}
function drawTeamRing(c, x, y, pr, color) {
  // 塗られた床(同色陣地含む)の上でも識別できる二重縁取りリング(キャラ本体の下＝床に描画し本体を覆わない)
  const rx = pr * 1.18, ry = pr * 0.46;
  c.save();
  c.strokeStyle = 'rgba(14, 18, 32, .82)'; c.lineWidth = Math.max(4.5, pr * 0.34);
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(3.2, pr * 0.24);
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = color; c.lineWidth = Math.max(2.0, pr * 0.14);
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.stroke();
  c.restore();
}
// 2026-12-14 推し色が明るいキャラ(電脳少女シロ #CFEFFF。相対輝度0.82)の上に載せる文字色。相対輝度0.7超だけ濃紺にする
// (既存4人は 0.46〜0.53 で従来どおり白。既存4人の表示・DOMは変えない)
const relLumOf = h => hexRgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((s, v, k) => s + v * [.2126, .7152, .0722][k], 0);
const isLightCc = h => relLumOf(h) > 0.7;
const CC_INK_DARK = '#1b2346';
// 爆発範囲の文字の色:予告の色を、白い縁との差がはっきりするまで暗くする(明るい床では文字、暗い床では白い縁が見える)
function glyphInkOf(h) { let k = 0, c = h; while (relLumOf(c) > .09 && k < 1) { k += .05; c = shade(h, -k); } return c; }
function makeStyle(chId, hatch) {
  const ch = charById(chId), c = ch.color, lk = charLook(ch.id), w = lk.warnColor || c, lt = hexRgb(shade(w, -0.2)); // 2026-12-30 light(爆発予告の塗り)だけ、爆発予告色があればその色。CRAC・足元の輪などは推し色のまま
  return {
    id: ch.id, name: charDisplayName(ch.id), main: c, sub: ch.sub || shade(c, -0.3),
    body: shade(c, -0.28), paint: [c, shade(c, -0.06), shade(c, 0.08)], light: `rgba(${lt.join(',')},`,
    dot: shade(c, 0.35), mark: USE_EMOJI_MARK ? ch.mark : ch.markAlt,
    fwFill: shade(c, 0.55), fwStroke: shade(c, -0.5),
    lightCc: isLightCc(c), // 2026-12-14 推し色の上の文字を濃紺にするか(isLightCc)
    hatch, // 同キャラ対戦のときの2P側(CPU側)の識別用の斜線
    glyph: lk.textOn ? lk.text : '', glyphInk: lk.textOn ? glyphInkOf(w) : '', // 2026-12-30 爆発範囲・CRAC に付ける文字(無ければ '')と、その色
  };
}
// 固定チームカラー(0=あなたのチーム:オレンジ, 1=あいてのチーム:ネイビー)
const TEAM_COLORS = Object.freeze([
  Object.freeze({ id: 'team0', name: 'あなたのチーム', color: '#FF8A1F', mark: '' }),
  Object.freeze({ id: 'team1', name: 'あいてのチーム', color: '#233E99', mark: '' }),
]);
function makeTeamStyle(teamIdx) {
  const t = TEAM_COLORS[teamIdx] || TEAM_COLORS[0], c = t.color, lt = hexRgb(shade(c, -0.2));
  return {
    id: t.id, name: t.name, main: c, sub: shade(c, -0.3),
    body: shade(c, -0.28), paint: [c, shade(c, -0.06), shade(c, 0.08)], light: `rgba(${lt.join(',')},`,
    dot: shade(c, 0.35), mark: t.mark,
    fwFill: shade(c, 0.55), fwStroke: shade(c, -0.5),
    hatch: false,
  };
}
const teamColorOf = teamIdx => (TEAM_COLORS[teamIdx] || TEAM_COLORS[0]).color;
let STYLE = [makeStyle('cherry', false), makeStyle('lemon', false), makeStyle('mushroom', false), makeStyle('ant', false)];
// チームの色(陣地・足元リング・名札縁・ゲージ・ミニマップ・結果)。チーム戦は固定チームカラー、個人戦は STYLE と同じ(チーム=本人)
let TSTYLE = STYLE;
const tsOf = (st, id) => TSTYLE[st.players[id] ? st.players[id].team : id] || STYLE[id];
// 表示名:1対1は「あなた」「CPU」、多人数は「CPU1」〜「CPU3」
const playerLabel = id => id === 0 ? 'あなた' : (S&&S.practice?'ダミー'+id:S && S.players.length > 2 ? 'CPU' + id : 'CPU');
const tagLabel = id => id === 0 ? '1P' : playerLabel(id);
const fx = { parts: [], floats: [], rings: [], bursts: [], links: [], shake: 0, cdShake: { t: 0, dur: 0, amp: 0 }, kicks: new Map() }; // kicks(v0.17):蹴った花火の動き(描画だけ), cdShake(v0.33):開始カウントダウンの盤面揺れ(描画だけ), bursts(v0.2.4):爆発演出
// VIEW=画面に映すマス数。targetViewへ滑らかに近づける(将来の「全体を見渡す能力」は targetView=N にするだけ)
let CS = 20, DPR = 1, W = 360, VIEW = 13, targetView = 13, peekT = 0, cam = { x: 0, y: 0 }, shadeArr = null;
function peek(sec) { peekT = sec; } // 一定時間、全体表示にズームアウトする(能力用の入口。今はどこからも呼ばない)
// HPは常に本人の真上。周囲の位置・向き・歩行の上下動・無敵点滅で位置を切り替えない。
// 2026-12-22 第三工程UI修正:CPU1〜3の頭上表記を削除、HPハートを丸みのある横広形状・1.25倍サイズへ統一
// 2026-12-22 Ver.0.2.4 第二弾:バトル中のキャラクター頭上「1P」表記も撤廃（HPハート・復帰カウントは維持）
function playerStatusLayout(st,t=0) {
  const placed=[], font=Math.max(10,Math.min(14,Math.round(CS*.42))), heart=Math.max(11,Math.min(15.5,CS*.5)), heartW=heart*1.12, heartH=heart+4;
  ctx.font=`800 ${font}px ${canvasFontFamily || 'system-ui, sans-serif'}`;
  for(const pl of st.players){
    if(isGhost(pl)&&pl.id!==0)continue;
    const px=(pl.x-cam.x)*CS,py=(pl.y-cam.y)*CS;
    if(px<0||px>W||py<0||py>W)continue;
    const ghost=isGhost(pl),text=ghost?`復帰 ${Math.max(0,Math.ceil(pl.outUntil-st.t))}秒`:'';
    const rowW=(HP_RULE.max-1)*(heartW+3)+heartW+4;
    const w=Math.max(rowW,text?Math.ceil(ctx.measureText(text).width)+6:0),h=ghost?font+6:(text?font+4+heartH:heartH);
    const head=py-charTopOffset(pl.char,CS)-CS*.18;
    // 上端だけハート列を見せる最小の縦補正。左右へ逃がさず、密集時の重なりも許容する。
    const heartTop=Math.max(2,head-heartH),y=ghost?Math.max(2,head-h):(text?heartTop-font-4:heartTop);
    placed.push({id:pl.id,x:px-w/2,y,w,h,font,heart,heartW,heartH,heartTop,ghost,text});
  }
  return placed;
}
function traceRoundHeart(c, cx, cy, w, h) {
  const hw = w / 2, hh = h / 2;
  c.beginPath();
  c.moveTo(cx, cy + hh * 0.88);
  c.bezierCurveTo(cx - hw * 0.25, cy + hh * 0.65, cx - hw, cy + hh * 0.15, cx - hw, cy - hh * 0.3);
  c.bezierCurveTo(cx - hw, cy - hh * 0.88, cx - hw * 0.35, cy - hh * 1.05, cx, cy - hh * 0.52);
  c.bezierCurveTo(cx + hw * 0.35, cy - hh * 1.05, cx + hw, cy - hh * 0.88, cx + hw, cy - hh * 0.3);
  c.bezierCurveTo(cx + hw, cy + hh * 0.15, cx + hw * 0.25, cy + hh * 0.65, cx, cy + hh * 0.88);
  c.closePath();
}
function drawPlayerStatus(st,t){
  const labels=playerStatusLayout(st,t);ctx.save();ctx.setTransform(DPR,0,0,DPR,0,0);ctx.globalAlpha=1;ctx.textAlign='center';ctx.textBaseline='top';ctx.lineJoin='round';
  for(const r of labels){const pl=st.players[r.id],cx=r.x+r.w/2;
    if(r.text){ctx.font=`800 ${r.font}px ${canvasFontFamily || 'system-ui, sans-serif'}`;ctx.strokeStyle='#172031';ctx.lineWidth=3;ctx.strokeText(r.text,cx,r.y+2);ctx.fillStyle='#fff';ctx.fillText(r.text,cx,r.y+2);}
    if(r.ghost)continue;
    const s=r.heart,hw=r.heartW,gap=3,cy=r.heartTop+s*.52+1;
    for(let i=0;i<HP_RULE.max;i++){
      const x=cx+(i-(HP_RULE.max-1)/2)*(hw+gap),alive=i<pl.hp;
      traceRoundHeart(ctx,x,cy,hw,s);
      if(alive){
        ctx.fillStyle='#ff5c93';ctx.fill();
        ctx.strokeStyle='#172031';ctx.lineWidth=2.2;ctx.stroke();
      }else{
        ctx.fillStyle='#231a2c';ctx.fill();
        ctx.strokeStyle='#172031';ctx.lineWidth=3.2;ctx.stroke();
        ctx.strokeStyle='#ff5c93';ctx.lineWidth=1.9;ctx.stroke();
      }
    }
  }
  ctx.restore();
}
function drawPlayer(st, pl, t) {
  if (isGhost(pl) && pl.id !== 0) return;
  const blink = pl.inv > 0 && Math.floor(t * 12) % 2 === 0;
  const dir = updatePlayerDir(pl);
  const vis = charVisualOf(pl.char);
  const spr = vis ? charSpriteImg(pl.char, dir) : null;
  const walk = spr ? charWalkFrame(st, pl, dir) : null; // 2026-12-27 移動中は歩行モーションのコマ(js/render/char_walk.js)。null なら静止画
  const bob = pl.moved && !pl.parry.slide && !walk ? Math.sin(t * 18 + pl.id) * CS * .04 : 0, pr = CS * C.PR * 1.25;
  const lift = floatLift(pl, t); // v0.20 浮遊:本体だけ浮かせる(影・足もとの輪は床のまま。座標・当たり判定は変えない)
  const px = pl.x * CS, py = pl.y * CS + bob - lift, sty = STYLE[pl.id], gy = pl.y * CS + pr * .72; // bob:歩行モーションは素材に上下動があるので、静止画用の揺れを重ねない

  ctx.globalAlpha = isGhost(pl) ? .28 : blink ? 0.35 : 1;
  const sh = lift ? 1 - .35 * lift / (CS * (ITEM_VFX.float.base + ITEM_VFX.float.amp)) : 1; // 浮くほど影は小さく
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(px, gy, pr * .95 * sh, pr * .36 * sh, 0, 0, Math.PI * 2); ctx.fill();
  // v0.34 足元陣営リング(個人戦=キャラ陣営色、チーム戦=所属チーム陣営色。本体の下に描き本体を覆わない)
  drawTeamRing(ctx, px, gy, pr, st.teamFmt ? TSTYLE[pl.team].main : sty.main);
  if(!isGhost(pl))drawItemAura(st, pl, t, px, py, gy, pr); // 退場中は保有効果を描かない

  let topY = py - pr;
  if (spr && vis) {
    const [ax, ay] = (vis.anchors && vis.anchors[dir]) || [0.5, 0.99];
    const unit = (CS * CHAR_DRAW.baseTileHeight * CHAR_DRAW.globalScale) / CHAR_DRAW.refSpriteH;
    const dw = spr.naturalWidth * vis.scale * unit;
    const dh = spr.naturalHeight * vis.scale * unit;
    const footY = gy + bob - lift;
    const dx = px - dw * ax, dy = footY - dh * ay;
    topY = dy;
    ctx.save();
    ctx.imageSmoothingEnabled = CHAR_DRAW.smoothing;
    if (CHAR_DRAW.smoothing && ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = CHAR_DRAW.smoothingQuality;
    if (walk) { // 人物の高さを正面の静止画にそろえ、同じ足元に置く(topY は静止画の値のまま=頭上の表示は動かない)
      const k = charSpriteImg(pl.char, 'front') ? vis.scale * unit * charSpriteImg(pl.char, 'front').naturalHeight / walk.bodyHeight : dh / walk.bodyHeight;
      ctx.drawImage(walk.img, walk.sx, 0, walk.w, walk.h, px - walk.foot[0] * k, footY - walk.foot[1] * k, walk.w * k, walk.h * k);
    } else ctx.drawImage(spr, dx, dy, dw, dh);
    ctx.restore();
  } else {
    // 読み込み失敗・未設定時は既存の丸型キャラクター描画へフォールバック
    ctx.fillStyle = sty.body; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (sty.hatch) {
      ctx.save(); ctx.beginPath(); ctx.arc(px, py, pr - 1, 0, Math.PI * 2); ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = pr * .18; ctx.beginPath();
      for (let k = -3; k <= 3; k++) { const o = k * pr * .5; ctx.moveTo(px + o - pr, py - pr); ctx.lineTo(px + o + pr, py + pr); }
      ctx.stroke(); ctx.restore();
    }
    if (pl.stun <= 0) {
      const fl = Math.hypot(pl.face.x, pl.face.y) || 1, fx_ = pl.face.x / fl, fy = pl.face.y / fl;
      ctx.fillStyle = '#fff';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(px + fx_ * pr * .35 - fy * pr * .32 * s, py + fy * pr * .35 + fx_ * pr * .32 * s, pr * .2, 0, Math.PI * 2); ctx.fill(); }
    }
  }
  if(!isGhost(pl))drawItemSplash(st, pl, t, px, gy, pr); // v0.20 しぶきは体の前
  if (pl.stun > 0) {
    // 2026-12-22 Ver.0.2.4 第四弾:旧塗料由来の被弾時汚れ表現(4点ドット)を撤廃し、硬直識別(頭上回転星)・無敵点滅・設置不可印を維持
    ctx.fillStyle = '#ffd34d';
    for (let k = 0; k < 3; k++) { const a = t * 6 + k * 2.1; drawStar(px + Math.cos(a) * pr * 1.05, topY - CS * .08 + Math.sin(a) * pr * .28, CS * .14); }
  }
  ctx.globalAlpha = 1;
  // v0.13 無敵中で花火を置けない間:体の右上に「花火に斜線」の印(置ける無敵は点滅だけ)
  if (placeLock(st, pl) > 0) {
    const bx = px + pr * .88, by = topY + pr * .15, br = Math.max(5, pr * .42);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#d6336c'; ctx.lineWidth = Math.max(1.5, br * .28);
    ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffb21e'; ctx.beginPath(); ctx.arc(bx, by, br * .45, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(bx - br * .7, by + br * .7); ctx.lineTo(bx + br * .7, by - br * .7); ctx.stroke();
  }
}
function drawStar(x, y, r) { ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * .45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); }
// 花火の範囲の外周だけを線で囲む
function strokeCellSetEdge(set, N, color, width, dash) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.beginPath();
  for (const i of set) {
    const x = i % N, y = (i / N) | 0, X = x * CS, Y = y * CS;
    if (y === 0 || !set.has(i - N)) { ctx.moveTo(X, Y); ctx.lineTo(X + CS, Y); }
    if (y === N - 1 || !set.has(i + N)) { ctx.moveTo(X, Y + CS); ctx.lineTo(X + CS, Y + CS); }
    if (x === 0 || !set.has(i - 1)) { ctx.moveTo(X, Y); ctx.lineTo(X, Y + CS); }
    if (x === N - 1 || !set.has(i + 1)) { ctx.moveTo(X + CS, Y); ctx.lineTo(X + CS, Y + CS); }
  }
  ctx.stroke(); ctx.setLineDash([]);
}
