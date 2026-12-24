// tric crac js/render/board.js — 人の操作の読み取り・描画の土台・キャラ4方向ドット絵(v0.35 の UI スクリプト 3358〜3686 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 6a. 人の操作 =====
const human = { stick: { active: false, ox: 0, oy: 0, vx: 0, vy: 0 }, keys: new Set(), dir: { x: 0, y: 0 }, path: [], target: null, placeQ: false, skillQ: false, stuck: 0 }; // v0.38 2-3A-2 skillQ:技(押した瞬間だけ)
function humanInput(st, dt) {
  const pl = st.players[0], R = st.rules, out = { mx: 0, my: 0, place: human.placeQ, skill: human.skillQ };
  human.placeQ = false; human.skillQ = false;
  const k = human.keys;
  const kx = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
  const ky = (k.has('ArrowDown') || k.has('KeyS') ? 1 : 0) - (k.has('ArrowUp') || k.has('KeyW') ? 1 : 0);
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
const CHAR_VISUAL = {
  cherry: {
    assetId: 'chieri', name: '花京院ちえり', scale: 1.00,
    anchors: { front: [0.5085, 0.9938], back: [0.5087, 0.9938], right: [0.6447, 0.9938], left: [0.3513, 0.9938] },
  },
  lemon: {
    assetId: 'suzu', name: '神楽すず', scale: 0.92,
    anchors: { front: [0.4717, 0.9923], back: [0.5573, 0.9923], right: [0.6100, 0.9923], left: [0.3978, 0.9923] },
  },
  mushroom: {
    assetId: 'iori', name: 'ヤマトイオリ', scale: 1.00,
    anchors: { front: [0.5018, 0.9916], back: [0.5027, 0.9916], right: [0.6366, 0.9915], left: [0.3654, 0.9915] },
  },
  ant: {
    assetId: 'pino', name: 'カルロ・ピノ', scale: 1.00,
    anchors: { front: [0.5355, 0.9912], back: [0.4644, 0.9912], right: [0.6329, 0.9912], left: [0.3730, 0.9912] },
  },
};
const CHAR_DIRS = ['front', 'back', 'right', 'left'];
const charVisualOf = id => CHAR_VISUAL[id] || null;
// 通常キャラは UI 層の正式名称を返し、検証用の一時キャラ等で name が明示変更・追加されている場合はそれも尊重
const charDisplayName = id => {
  const ch = charById(id), v = CHAR_VISUAL[id];
  if (!v) return ch.name;
  const orig = { cherry: 'チェリー', lemon: 'レモン', mushroom: 'キノコ', ant: 'アリ' }[id];
  return (ch && ch.name && ch.name !== orig) ? ch.name : v.name;
};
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
function charIconImg(charId) {
  if (charForceFallback) return null;
  const e = charCacheGet(charAssetUrl(charId, 'icon'));
  return e && e.ok ? e.img : null;
}
function preloadCharAssets() {
  if (!ASSETS.characters) return;
  for (const rec of Object.values(ASSETS.characters)) {
    for (const url of Object.values(rec)) if (url) charCacheGet(url);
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
    const mk = document.createElement('span'); mk.className = 'mk'; mk.textContent = charMarkOf(ch);
    orb.appendChild(mk);
    if (curSpr) curSpr.replaceWith(orb);
    else visBox.insertBefore(orb, glow || visBox.firstChild);
  }
}
function refreshCharVisuals() {
  if (typeof phase === 'undefined') return;
  if (phase === 'mode') refreshCharModeIcons($('modeList'));
  else if (phase === 'select') { refreshCharFaces($('select')); refreshCharSelectHero($('selStage')); }
  else if (phase === 'setup') refreshCharFaces($('setup'));
  else if ((phase === 'finish' || phase === 'result') && rs && rs.revealed && rs.shape && typeof drawHero === 'function') drawHero(rs.shape.heroes, rs.shape.crown, true);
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
function makeStyle(chId, hatch) {
  const ch = charById(chId), c = ch.color, lt = hexRgb(shade(c, -0.2));
  return {
    id: ch.id, name: charDisplayName(ch.id), main: c, sub: ch.sub || shade(c, -0.3),
    body: shade(c, -0.28), paint: [c, shade(c, -0.06), shade(c, 0.08)], light: `rgba(${lt.join(',')},`,
    dot: shade(c, 0.35), mark: USE_EMOJI_MARK ? ch.mark : ch.markAlt,
    fwFill: shade(c, 0.55), fwStroke: shade(c, -0.5),
    hatch, // 同キャラ対戦のときの2P側(CPU側)の識別用の斜線
  };
}
let STYLE = [makeStyle('cherry', false), makeStyle('lemon', false)];
// v0.13 チームの色(陣地・花火・ゲージ・ミニマップ・結果)。チーム戦はリーダーのキャラの色、個人戦は STYLE と同じ(チーム=本人)
let TSTYLE = STYLE;
const tsOf = (st, id) => TSTYLE[st.players[id] ? st.players[id].team : id] || STYLE[id];
const isLeader = (st, id) => !!st.teamFmt && st.teams[st.players[id].team].leader === id;
const CROWN = () => USE_EMOJI_MARK ? '👑' : '♛';
// 表示名:1対1は「あなた」「CPU」、多人数は「CPU1」〜「CPU3」
const playerLabel = id => id === 0 ? 'あなた' : (S && S.players.length > 2 ? 'CPU' + id : 'CPU');
const tagLabel = id => id === 0 ? '1P' : playerLabel(id);
const fx = { parts: [], floats: [], rings: [], links: [], shake: 0, cdShake: { t: 0, dur: 0, amp: 0 }, kicks: new Map() }; // kicks(v0.17):蹴った花火の動き(描画だけ), cdShake(v0.33):開始カウントダウンの盤面揺れ(描画だけ)
// VIEW=画面に映すマス数。targetViewへ滑らかに近づける(将来の「全体を見渡す能力」は targetView=N にするだけ)
let CS = 20, DPR = 1, W = 360, VIEW = 13, targetView = 13, peekT = 0, cam = { x: 0, y: 0 }, shadeArr = null;
function peek(sec) { peekT = sec; } // 一定時間、全体表示にズームアウトする(能力用の入口。今はどこからも呼ばない)
function drawPlayer(st, pl, t) {
  const blink = pl.inv > 0 && Math.floor(t * 12) % 2 === 0;
  const bob = pl.moved ? Math.sin(t * 18 + pl.id) * CS * .04 : 0, pr = CS * C.PR * 1.25;
  const lift = floatLift(pl, t); // v0.20 浮遊:本体だけ浮かせる(影・足もとの輪は床のまま。座標・当たり判定は変えない)
  const px = pl.x * CS, py = pl.y * CS + bob - lift, sty = STYLE[pl.id], gy = pl.y * CS + pr * .72;
  const dir = updatePlayerDir(pl);
  const vis = charVisualOf(pl.char);
  const spr = vis ? charSpriteImg(pl.char, dir) : null;

  ctx.globalAlpha = blink ? 0.35 : 1;
  const sh = lift ? 1 - .35 * lift / (CS * (ITEM_VFX.float.base + ITEM_VFX.float.amp)) : 1; // 浮くほど影は小さく
  ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(px, gy, pr * .95 * sh, pr * .36 * sh, 0, 0, Math.PI * 2); ctx.fill();
  // v0.34 足元陣営リング(個人戦=キャラ陣営色、チーム戦=所属チーム陣営色。本体の下に描き本体を覆わない)
  drawTeamRing(ctx, px, gy, pr, st.teamFmt ? TSTYLE[pl.team].main : sty.main);
  drawItemAura(st, pl, t, px, py, gy, pr); // v0.20 アイテムの効果中の演出(体の下に描く)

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
    ctx.drawImage(spr, dx, dy, dw, dh);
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
  drawItemSplash(st, pl, t, px, gy, pr); // v0.20 しぶきは体の前
  if (pl.stun > 0) {
    ctx.fillStyle = tsOf(st, pl.stunBy >= 0 ? pl.stunBy : 0).paint[0]; // 巻き込んだ花火の持ち主(のチーム)の色
    const cyS = spr ? (topY + (gy + bob - lift)) * 0.52 : py;
    for (let k = 0; k < 4; k++) { const a = k * 1.7; ctx.beginPath(); ctx.arc(px + Math.cos(a) * pr * .48, cyS + Math.sin(a) * pr * .42, pr * .22, 0, Math.PI * 2); ctx.fill(); }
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
