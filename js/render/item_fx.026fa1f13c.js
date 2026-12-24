// tric crac js/render/item_fx.js — アイテムの見た目(一覧バー・通知・演出)(v0.35 の UI スクリプト 4305〜4506 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
/* ===== v0.20 アイテムの見た目(描画と画面の表示だけ。ゲームのルール・座標・当たり判定・CPU には触れない) =====
   色・強さ・周期・浮く高さはここで変えられる */
const ITEM_VFX = {
  noteSec: 1.5,          // 自分が取ったときの通知を出す秒
  blinkSec: 3,           // 効果の一覧:残りこの秒から点滅(v0.17 と同じ)
  barH: 28, sideRoom: 84, // 効果の一覧の1行の高さ(px)・盤面の右に置くのに要る幅(px。足りなければ盤面の上)
  aura: { speed: '#36d6ff', radius: '#ff8a1f', noLock: '#a25cff', kick: '#ff3b3b' }, // オーラの色(キックは足もと)
  auraAlpha: [.3, .55],  // オーラの濃さ(脈打つ間の最小・最大)
  auraPulse: 1.4,        // オーラの脈の周期(秒)
  auraSize: 1.7,         // 体のオーラの半径(体の半径の何倍か)
  kickSize: 1.9,         // キックの足もとのオーラの横の半径(体の半径の何倍か。縦はその0.45倍)
  auraSwitch: .9,        // オーラが2つ以上のとき、色を切り替える間隔(秒。重ねて描かない)
  splash: { drops: 4, period: .9, size: .09, height: .3, spread: .45, alpha: .9 }, // 敵陣地歩行塗装:足もとのしぶき(粒の数・1粒の周期秒・大きさ/高さ/横の広がり[マス]・濃さ)
  float: { base: .10, amp: .05, period: 2.2 }, // 浮遊:本体を床から base〜base+amp マス浮かせ、period 秒で1往復(影は床に残す)
};
const AURA_KINDS = ['speed', 'radius', 'noLock', 'kick'];
const hexA = (h, a) => `rgba(${parseInt(h.slice(1, 3), 16)},${parseInt(h.slice(3, 5), 16)},${parseInt(h.slice(5, 7), 16)},${a})`; // 透明へ向かう色(黒く濁らないように同じ色の透明)
let itemBarMode = 'top', itemNoteT = 0, itemBarKey = '';
// 浮遊中の本体の浮き上がり(px)。描画だけ
function floatLift(pl, t) {
  if (!fxOn(pl, 'float')) return 0;
  const f = ITEM_VFX.float, b = (Math.sin(t * Math.PI * 2 / f.period + pl.id * 1.3) + 1) / 2;
  return CS * (f.base + f.amp * b);
}
// いま描くオーラの種類(2つ以上なら auraSwitch 秒ごとに順に切り替える。重ねない)。無ければ null
function auraKind(pl, t) {
  const ks = AURA_KINDS.filter(k => fxOn(pl, k)); if (!ks.length) return null;
  return ks[Math.floor(t / ITEM_VFX.auraSwitch) % ks.length];
}
// 体の下に描く効果(オーラ・足もとの赤いオーラ・ペンキの水たまり)。px,py=体の中心(浮いた後)、gy=床(影)の高さ
function drawItemAura(st, pl, t, px, py, gy, pr) {
  const V = ITEM_VFX, k = auraKind(pl, t);
  if (k) {
    const a = V.auraAlpha[0] + (V.auraAlpha[1] - V.auraAlpha[0]) * (Math.sin(t * Math.PI * 2 / V.auraPulse + pl.id) + 1) / 2, col = V.aura[k];
    ctx.save(); ctx.globalAlpha *= a;
    if (k === 'kick') { // 足もと:床の楕円
      const R = pr * V.kickSize, cy = gy + pr * .15; ctx.translate(px, cy); ctx.scale(1, .45); // 体からはみ出す大きさの楕円(体の下に隠れないように)
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R); g.addColorStop(0, col); g.addColorStop(.55, col); g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
    } else { // 体のまわり:ふんわり光る輪
      const R = pr * V.auraSize, g = ctx.createRadialGradient(px, py, pr * .8, px, py, R); g.addColorStop(0, col); g.addColorStop(.4, col); g.addColorStop(1, hexA(col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(px, py, R, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  if (fxOn(pl, 'walkPaint')) { // 足もとの小さなペンキの水たまり(体の下)
    const col = tsOf(st, pl.id).paint[0];
    ctx.save(); ctx.globalAlpha *= V.splash.alpha * .6; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(px, gy + pr * .1, pr * 1.05, pr * .3, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
}
// 敵陣地歩行塗装:足もとから左右に跳ねるペンキのしぶき(自分のチームの色の粒。体の前に描く)
function drawItemSplash(st, pl, t, px, gy, pr) {
  if (!fxOn(pl, 'walkPaint')) return;
  const S_ = ITEM_VFX.splash, col = tsOf(st, pl.id).paint[0];
  ctx.save(); ctx.fillStyle = col; ctx.strokeStyle = hexMix(col, '#000000', .35); ctx.lineWidth = Math.max(1, CS * .025); // 明るい色でも床に埋もれないよう縁を少し濃く
  const a0 = ctx.globalAlpha;
  for (let n = 0; n < S_.drops; n++) {
    const ph = ((t / S_.period) + n / S_.drops + pl.id * .37) % 1, side = n % 2 ? 1 : -1, w = .6 + .4 * ((n * .618) % 1);
    const x = px + side * (pr * .55 + S_.spread * CS * w * ph), y = gy - Math.sin(ph * Math.PI) * S_.height * CS * w;
    ctx.globalAlpha = a0 * S_.alpha * (1 - ph * .5); ctx.beginPath(); ctx.arc(x, y, S_.size * CS * (1 - ph * .45), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}
// 自分が取ったときの通知(盤面の下の真ん中に固定。アイコン+名前。noteSec 秒)
function showItemNote(k, text) {
  const el = $('itemNote'); el.innerHTML = '';
  if (ITEM_ICON[k] && !ITEM_ICON[k]._err) { const im = document.createElement('img'); im.src = ITEM_ICON[k].src; im.alt = ''; im.onerror = () => im.remove(); el.appendChild(im); }
  const sp = document.createElement('span'); sp.textContent = text; el.appendChild(sp);
  el.classList.add('on'); itemNoteT = ITEM_VFX.noteSec;
}
function hideItemUI() { itemNoteT = 0; $('itemNote').classList.remove('on'); $('itemBar').classList.remove('on'); $('itemBar').innerHTML = ''; itemBarKey = ''; }
// 毎フレーム:通知の残り時間と、自分の効果の一覧(アイコン+残り秒。残り blinkSec 秒から点滅)
function updateItemUI(dt) {
  if (itemNoteT > 0) { itemNoteT -= dt; if (itemNoteT <= 0) $('itemNote').classList.remove('on'); }
  const bar = $('itemBar'), p = S && S.players[0], live = p && !isMenu(phase) && (phase === 'play' || phase === 'countdown');
  const ks = live ? ITEM_KINDS.filter(k => fxOn(p, k)) : [];
  if (!ks.length) { if (bar.classList.contains('on')) { bar.classList.remove('on'); bar.innerHTML = ''; itemBarKey = ''; } return; }
  const key = ks.join();
  if (key !== itemBarKey) { // 種類が変わったときだけ作り直す(取った順ではなく、いつも同じ並び)
    bar.innerHTML = ks.map(k => `<div class="it" data-k="${k}">${ITEM_ICON[k] && !ITEM_ICON[k]._err ? `<img src="${ITEM_ICON[k].src}" alt="" onerror="this.remove()">` : ''}<span></span></div>`).join(''); itemBarKey = key;
  }
  bar.classList.add('on');
  for (const row of bar.children) {
    const k = row.dataset.k, sec = Math.ceil(p.fx[k]), txt = (row.querySelector('img') ? '' : ITEMS[k].short + ' ') + sec + (itemBarMode === 'top' && row.querySelector('img') ? '' : '秒'); // 盤面の上の形は数字だけ
    const sp = row.lastChild; if (sp.textContent !== txt) sp.textContent = txt;
    row.classList.toggle('blink', p.fx[k] < ITEM_VFX.blinkSec && Math.floor(clock * 6) % 2 === 1);
  }
}
// 画面外にいる相手の方向を、その相手の色の矢印で示す(多人数では全員分。矢印の横に推しマーク)
function drawOffscreenArrow(st) {
  for (const o of st.players) {
    if (o.id === 0) continue;
    const ox = (o.x - cam.x) * CS, oy = (o.y - cam.y) * CS;
    if (ox >= 0 && oy >= 0 && ox <= W && oy <= W) continue;
    const cx = W / 2, cy = W / 2, a = Math.atan2(oy - cy, ox - cx), m = W / 2 - 14;
    const s = Math.min(m / Math.abs(Math.cos(a) || 1e-6), m / Math.abs(Math.sin(a) || 1e-6));
    const ax = cx + Math.cos(a) * s, ay = cy + Math.sin(a) * s;
    ctx.save(); ctx.translate(ax, ay); ctx.rotate(a); ctx.fillStyle = st.teamFmt ? TSTYLE[o.team].body : STYLE[o.id].body; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-8, -8); ctx.lineTo(-8, 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    if (st.players.length > 2) {
      const ix = ax - Math.cos(a) * 20, iy = ay - Math.sin(a) * 20;
      const ic = charIconImg(o.char);
      if (ic) {
        const ir = 9;
        ctx.save();
        ctx.beginPath(); ctx.arc(ix, iy, ir, 0, Math.PI * 2); ctx.fillStyle = STYLE[o.id].main; ctx.fill();
        ctx.save(); ctx.beginPath(); ctx.arc(ix, iy, ir - 1, 0, Math.PI * 2); ctx.clip();
        ctx.imageSmoothingEnabled = true; ctx.drawImage(ic, ix - ir, iy - ir, ir * 2, ir * 2); ctx.restore();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(ix, iy, ir, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else {
        ctx.font = `13px ${canvasFontFamily || 'system-ui, sans-serif'}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(STYLE[o.id].mark, ix, iy); ctx.textBaseline = 'alphabetic';
      }
    }
  }
}
// 半透明のミニマップ(右上)
// hideTerritory(v0.17):終盤の勝敗の非表示中。陣地の色だけ出さない(床の色にする)。壁・壊せる物・人・花火・アイテム・予告は出す
function drawMinimap(st, t, hideTerritory = false) {
  const N = st.N, M = Math.round(Math.min(96, Math.max(84, W * 0.26))), m = M / N, X = W - M - 8, Y = 8;
  ctx.save(); ctx.globalAlpha = 0.82;
  ctx.fillStyle = 'rgba(20,24,36,.75)'; ctx.fillRect(X - 3, Y - 3, M + 6, M + 6);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, v = st.paint[i];
    ctx.fillStyle = st.obj[i] ? '#a07c4e' : st.wall[i] ? '#2a3142' : v && !hideTerritory ? TSTYLE[v - 1].paint[0] : '#c9ced9'; // v0.16 壊せる物は茶色
    ctx.fillRect(X + x * m, Y + y * m, m + .3, m + .3);
  }
  ctx.globalAlpha = 1;
  // v0.17 花火(持ち主の色の点)・アイテム(黄色の四角)・予告(黄色の枠)
  for (const f of st.fws) { ctx.fillStyle = tsOf(st, f.owner).body; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(X + (f.cx + .5) * m, Y + (f.cy + .5) * m, Math.max(1.6, m * .45), 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  for (const it of st.items) { ctx.fillStyle = '#ffcf3f'; ctx.strokeStyle = '#7a4d00'; ctx.lineWidth = 1; ctx.fillRect(X + it.x * m - .5, Y + it.y * m - .5, m + 1, m + 1); ctx.strokeRect(X + it.x * m - .5, Y + it.y * m - .5, m + 1, m + 1); }
  if (st.itemWarn) { const w = st.itemWarn; ctx.strokeStyle = '#ffcf3f'; ctx.lineWidth = 1; ctx.strokeRect(X + (w.i % st.N) * m - 1, Y + ((w.i / st.N) | 0) * m - 1, m + 2, m + 2); }
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.2; ctx.strokeRect(X + cam.x * m, Y + cam.y * m, VIEW * m, VIEW * m);
  for (const pl of st.players) {
    const px = X + pl.x * m, py = Y + pl.y * m, glow = 3.5 + Math.sin(t * 6) * 0.8;
    ctx.fillStyle = (st.teamFmt ? TSTYLE[pl.team] : STYLE[pl.id]).dot; ctx.globalAlpha = 0.45; ctx.beginPath(); ctx.arc(px, py, glow + 2, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = (st.teamFmt ? TSTYLE[pl.team] : STYLE[pl.id]).body; ctx.strokeStyle = st.teamFmt && pl.id === 0 ? '#ffe27a' : '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}
function updateFx(dt) {
  for (const b of fx.rings) b.t += dt; fx.rings = fx.rings.filter(b => b.t < .35);
  for (const q of fx.parts) { q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= .9; q.vy *= .9; q.life -= dt; } fx.parts = fx.parts.filter(q => q.life > 0);
  for (const f of fx.floats) f.t += dt; fx.floats = fx.floats.filter(f => f.t < .9);
  for (const L of fx.links) L.t += dt; fx.links = fx.links.filter(L => L.t < C.CHAIN + .25);
  for (const [id, k] of fx.kicks) { k.t += dt; if (k.t > .15) fx.kicks.delete(id); } // v0.17
  fx.shake = Math.max(0, fx.shake - dt * 1.4);
  if (fx.cdShake.dur > 0) {
    fx.cdShake.t += dt;
    if (fx.cdShake.t >= fx.cdShake.dur) { fx.cdShake.t = fx.cdShake.dur; fx.cdShake.dur = 0; fx.cdShake.amp = 0; }
  }
  if (bannerFx.kind) {
    bannerFx.t += dt;
    if (bannerFx.kind === 'start') {
      const endT = Math.max(CD_FX.start.fadeDelay + CD_FX.start.fadeSec, CD_FX.start.burstDur);
      if (bannerFx.t >= endT) clearBannerFx();
    } else if (bannerFx.kind === 'finish' && bannerFx.outT >= 0) {
      bannerFx.outT += dt;
      if (bannerFx.outT >= CD_FX.finish.outSec) clearBannerFx();
    }
  }
}
// ===== v0.38 2-3A-2 技の演出(カットイン・効果音・技ボタン) =====
/* カットイン:発動した人(CPU を含む全員)ごとに、盤面の上端から下へ積む。1枠=盤面の高さの1/12(4枠で約1/3)。
   入り 0.08 秒 → 静止 0.2 秒 → 出 0.1 秒(決定 9.18)。左=キャラの目元(正面の絵の切り出し)、右端=技名。失敗はカットインなし。
   技ごとの差し替え:SKILL_FX[技ID] = { se, failSe, cut:false(カットインを出さない) }。無ければ共通の演出・効果音 */
const SKILL_CUT = { inSec: .08, holdSec: .2, outSec: .1 };
const SKILL_FX = {};
// 目元の切り出し(正面の絵に対する割合)。暫定値:キャラごとの値は画面で確かめて直す(無いキャラは default)
const CUTIN_EYE = { default: { x0: .1, x1: .9, y0: .32, y1: .52 } };
function clearSkillFx() { const box = document.getElementById('skillCut'); if (box) box.innerHTML = ''; }
function skillCutIn(st, e) {
  const box = document.getElementById('skillCut'), cvEl = document.getElementById('cv'); if (!box || !cvEl) return;
  const pl = st.players[e.id], d = isSkillId(e.sk) ? SKILLS[e.sk] : null, h = Math.max(14, Math.round((cvEl.clientHeight || 360) / 12));
  const sec = SKILL_CUT.inSec + SKILL_CUT.holdSec + SKILL_CUT.outSec, c = CUTIN_EYE[pl.char] || CUTIN_EYE.default, url = charAssetUrl(pl.char, 'front');
  const el = document.createElement('div'); el.className = 'cut';
  el.style.cssText = `height:${h}px;font-size:${Math.max(10, Math.round(h * .5))}px;background:${STYLE[e.id].main};--cutSec:${sec}s`;
  const eye = document.createElement('span'); eye.className = 'eye'; eye.style.width = Math.round(h * 3.2) + 'px';
  if (url && !charForceFallback) Object.assign(eye.style, { backgroundImage: `url("${url}")`, backgroundSize: `${100 / (c.x1 - c.x0)}% ${100 / (c.y1 - c.y0)}%`,
    backgroundPosition: `${c.x0 / (1 - (c.x1 - c.x0)) * 100}% ${c.y0 / (1 - (c.y1 - c.y0)) * 100}%` });
  const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = d ? d.name : e.sk; // 技名は省略しない(長い名前は文字を小さくして収める)
  el.append(eye, nm); box.appendChild(el);
  requestAnimationFrame(() => fitCutName(el, nm));
  const rm = () => el.remove(); el.addEventListener('animationend', rm); setTimeout(rm, sec * 1000 + 200);
}
// v0.38 2-3C 技名を帯に収める(省略しない)。1px ずつ小さくし、8px でも入らなければ 2 行にして、帯の高さに収まるまで小さくする
function fitCutName(el, nm) {
  const over = () => nm.scrollWidth > nm.clientWidth + 1 || nm.offsetHeight > el.clientHeight + 1;
  let fs = parseFloat(getComputedStyle(nm).fontSize), n = 0;
  while (over() && fs > 8 && n++ < 60) nm.style.fontSize = --fs + 'px';
  if (!over()) return;
  nm.classList.add('two'); fs = Math.max(8, Math.floor(el.clientHeight * .42));
  nm.style.fontSize = fs + 'px';
  while (over() && fs > 6 && n++ < 120) nm.style.fontSize = --fs + 'px';
}
function onSkillEvent(st, e) {
  const fxd = SKILL_FX[e.sk] || {};
  if (e.ok) { if (fxd.cut !== false) skillCutIn(st, e); sfx(fxd.se || 'skill', e.id === 0 ? 1 : .6); if (e.id === 0) vib(20); }
  else if (e.id === 0) sfx(fxd.failSe || 'skillFail'); // 失敗:カットインなし・別の効果音(自分のときだけ鳴らす)
}
// 技ボタン:技が無いとき・結果の間は出さない。ゲージ(--g)・満タンの光(full)・使えない間は暗く(dim)
function updateSkillBtn(inRes) {
  const b = document.getElementById('skillBtn'); if (!b) return;
  const p0 = S && S.players[0], sk = p0 && p0.skill;
  if (!sk || inRes) { b.classList.add('off'); b.classList.remove('down'); return; }
  b.classList.remove('off'); b.style.setProperty('--g', String(Math.min(1, sk.gauge / sk.max)));
  b.classList.toggle('full', sk.gauge >= sk.max); b.classList.toggle('dim', !skillReady(S, p0));
}
function consumeEvents(st) {
  for (const e of st.events) {
    if (e.type === 'skill') { onSkillEvent(st, e); continue; } // v0.38 2-3A-2
    if (e.type === 'warp') { for (const [x, y] of [[e.x0, e.y0], [e.x, e.y]]) { fx.rings.push({ x, y, R: .6, t: 0 }); for (let k = 0; k < 14; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x, y, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, life: .4, col: k % 2 ? '#bfe8ff' : '#ffffff', s: .07 }); } } continue; } // v0.38 2-3A-2 テレポート(仮の演出)
    if (e.type === 'skDet') { for (const [x, y] of e.at) fx.rings.push({ x, y, R: .5, t: 0 }); continue; } // v0.38 2-3C 一斉起爆:予約した花火に小さな輪(仮の演出。爆発は通常の burst で出る)
    if (e.type === 'skCircle') { fx.rings.push({ x: e.x, y: e.y, R: e.R, t: 0 }); fx.shake = Math.min(.45, fx.shake + (e.id === 0 ? .3 : .15)); sfx('boom', e.id === 0 ? 1 : .6); continue; } // v0.38 2-3C S04 の円(仮の演出)
    if (e.type === 'skSelf') { const pl = st.players[e.id]; for (let k = 0; k < 14; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: pl.x, y: pl.y, vx: Math.cos(a) * 4, vy: Math.sin(a) * 4, life: .5, col: k % 2 ? '#ffd34d' : '#ffffff', s: .08 }); } if (e.id === 0) { sfx('stun'); vib([20, 40, 20]); } continue; } // v0.38 2-3C 技で自分が止まった(通常の被弾の表示「ペンキまみれ!」とは分ける)
    if (e.type === 'skLine') { const col = STYLE[e.id] ? STYLE[e.id].body : '#ffffff'; for (let k = 0; k < 12; k++) { const v = 5 + Math.random() * 5, j = (Math.random() - .5) * 1.6; fx.parts.push({ x: e.x, y: e.y, vx: e.dx * v + e.dy * j, vy: e.dy * v + e.dx * j, life: .35, col: k % 3 ? col : '#ffffff', s: .07 }); } continue; } // v0.38 2-3B 直線ペイント:向きへ飛ぶ火花(仮の演出。塗りは波で見える)
    if (e.type === 'burst') {
      fx.rings.push({ x: e.x, y: e.y, R: e.R, t: 0 });
      for (let k = 0; k < 26; k++) { const a = Math.random() * Math.PI * 2, v = 3 + Math.random() * 6; fx.parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: .45 + Math.random() * .35, col: Math.random() < .25 ? '#fff6c2' : tsOf(S, e.owner).paint[0], s: .08 + Math.random() * .1 }); }
      fx.shake = Math.min(.35, fx.shake + (e.owner === 0 ? .22 : .12)); sfx('pop', e.owner === 0 ? 1 : .6); if (e.owner === 0) vib(28);
      if (e.chain >= 2) { fx.floats.push({ x: e.x, y: e.y - .9, text: `${e.chain}連鎖!`, t: 0, col: tsOf(S, e.owner).body, big: true, n: e.chain }); sfx('chain', e.chain); }
    } else if (e.type === 'chainLink') { fx.links.push({ x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, t: 0 });
    } else if (e.type === 'gain') { // 実際に色が変わったマス数(塗り終わった時点で集計)
      if (e.gain > 0 && e.owner === 0) fx.floats.push({ x: e.x, y: e.y - .3, text: '+' + e.gain, t: 0, col: STYLE[0].body });
    } else if (e.type === 'place') { if (e.id === 0) { sfx('place'); vib(12); } }
    else if (e.type === 'deny') { if (e.id === 0) { const b = document.getElementById('fireBtn'); b.classList.remove('deny'); void b.offsetWidth; b.classList.add('deny'); sfx('deny'); } }
    else if (e.type === 'hit' || e.type === 'splat') {
      const pl = st.players[e.id];
      for (let k = 0; k < 14; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: pl.x, y: pl.y, vx: Math.cos(a) * 4, vy: Math.sin(a) * 4, life: .5, col: ['#ffd34d', '#7fe0ff', '#ff9fcf', '#b8f28a'][k % 4], s: .07 }); }
      fx.floats.push({ x: pl.x, y: pl.y - .6, text: e.self ? 'あっ!' : (e.type === 'splat' ? 'わっ' : 'ペンキまみれ!'), t: 0, col: STYLE[e.id].body });
      if (e.id === 0) { sfx('stun'); vib([20, 40, 20]); }
    } else if (e.type === 'fizzle') { for (let k = 0; k < 8; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * 2, vy: Math.sin(a) * 2, life: .5, col: '#9aa3b5', s: .09 }); } }
    else if (e.type === 'break') { // v0.16 壊せる物が壊れた:破片と音(仮の演出)
      const o = (MAPS[st.stageId].objects || {})[e.kind], col = (o && o.color) || '#c8a06a';
      for (let k = 0; k < 16; k++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 4; fx.parts.push({ x: e.x + .5, y: e.y + .5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: .5 + Math.random() * .3, col: k % 3 ? col : hexMix(col, '#000000', .35), s: .06 + Math.random() * .08 }); }
      sfx('crack');
    } else if (e.type === 'objHit') { for (let k = 0; k < 6; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: e.x + .5, y: e.y + .5, vx: Math.cos(a) * 2, vy: Math.sin(a) * 2, life: .35, col: '#9aa3b5', s: .06 }); } }
    else if (e.type === 'itemGet') { // v0.17 取ったとき:種類の名前(取った人の色)と光
      const pl = st.players[e.id];
      const text = ITEMS[e.kind].name + (e.again ? '(延長)' : '');
      if (e.id === 0) showItemNote(e.kind, text); // v0.20 自分:画面に固定の通知(頭の上の文字は出さない)
      else fx.floats.push({ x: e.x + .5, y: e.y - .2, text, t: 0, col: STYLE[e.id].body, icon: e.kind }); // CPU:v0.18 のまま(頭の上にアイコン+名前)
      fx.rings.push({ x: e.x + .5, y: e.y + .5, R: .3, t: 0 });
      for (let k = 0; k < 12; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: pl.x, y: pl.y, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, life: .45, col: k % 2 ? '#ffcf3f' : '#fff6c2', s: .07 }); }
      if (e.id === 0) { sfx('item'); vib(15); }
    } else if (e.type === 'itemSpawn') { fx.rings.push({ x: e.x + .5, y: e.y + .5, R: 0, t: 0 }); }
    else if (e.type === 'itemGone') { for (let k = 0; k < 6; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: e.x + .5, y: e.y + .5, vx: Math.cos(a) * 1.5, vy: Math.sin(a) * 1.5, life: .4, col: '#e8d38a', s: .06 }); } }
    else if (e.type === 'itemEnd') { /* v0.20 終わりの文字は出さない(効果の一覧から消えることで示す) */ }
    else if (e.type === 'kick') { fx.kicks.set(e.fid, { x0: e.x0, y0: e.y0, t: 0 }); if (e.id === 0) sfx('kick'); }
    else if (e.type === 'end') onMatchEnd(st);
  }
  st.events = [];
}

