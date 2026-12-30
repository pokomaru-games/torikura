// tric crac js/render/item_fx.js — アイテムの見た目(一覧バー・通知・演出)(v0.35 の UI スクリプト 4305〜4506 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
/* ===== v0.20 アイテムの見た目(描画と画面の表示だけ。ゲームのルール・座標・当たり判定・CPU には触れない) =====
   色・強さ・周期・浮く高さはここで変えられる */
const ITEM_VFX = {
  noteSec: 1.5,          // 自分が取ったときの通知を出す秒
  blinkSec: 3,           // 効果の一覧:残りこの秒から点滅(v0.17 と同じ)
  barH: 28, sideRoom: 84, // 効果の一覧の1行の高さ(px)・盤面の右に置くのに要る幅(px。足りなければ盤面の上)
  aura: { speed: '#36d6ff', radius: '#ff8a1f', pushSpeed: '#a4ed84', kick: '#ff3b3b' },
  auraAlpha: [.3, .55],  // オーラの濃さ(脈打つ間の最小・最大)
  auraPulse: 1.4,        // オーラの脈の周期(秒)
  auraSize: 1.7,         // 体のオーラの半径(体の半径の何倍か)
  kickSize: 1.9,         // キックの足もとのオーラの横の半径(体の半径の何倍か。縦はその0.45倍)
  auraSwitch: .9,        // オーラが2つ以上のとき、色を切り替える間隔(秒。重ねて描かない)
  splash: { drops: 4, period: .9, size: .09, height: .3, spread: .45, alpha: .9 }, // 敵陣地歩行塗装:足もとのしぶき(粒の数・1粒の周期秒・大きさ/高さ/横の広がり[マス]・濃さ)
  float: { base: .10, amp: .05, period: 2.2 }, // 浮遊:本体を床から base〜base+amp マス浮かせ、period 秒で1往復(影は床に残す)
};
const AURA_KINDS = ['speed', 'radius', 'pushSpeed', 'kick'];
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
  if(fxOn(pl,'barrier')){ctx.save();ctx.strokeStyle='#c8a5ff';ctx.fillStyle='rgba(155,112,239,.13)';ctx.lineWidth=Math.max(2,CS*.055);ctx.beginPath();ctx.ellipse(px,py-pr*.6,pr*1.8,pr*2.2,0,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore();}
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
    bar.innerHTML = ks.map(k => `<div class="it" data-k="${k}">${ITEM_ICON[k] && !ITEM_ICON[k]._err ? `<img src="${ITEM_ICON[k].src}" alt="" onerror="this.remove()">` : ''}<span class="itemName">${ITEMS[k].short}</span><span></span></div>`).join(''); itemBarKey = key;
  }
  bar.classList.add('on');
  for (const row of bar.children) {
    const k = row.dataset.k, remaining=k==='remote'?Math.max(0,p.remote.until-S.t):p.fx[k],sec=Math.ceil(remaining),txt=(row.querySelector('img')?'':ITEMS[k].short+' ')+(k==='barrier'?'1回':sec+(itemBarMode==='top'&&row.querySelector('img')?'':'秒'));
    const sp = row.lastChild; if (sp.textContent !== txt) sp.textContent = txt;
    row.classList.toggle('blink', remaining < (k==='remote'?5:ITEM_VFX.blinkSec) && Math.floor(clock * 6) % 2 === 1);
  }
}
// 画面外にいる相手の方向を、その相手の色の矢印で示す(多人数では全員分。矢印の横に推しマーク)
function drawOffscreenArrow(st) {
  for (const o of st.players) {
    if (o.id === 0 || isGhost(o)) continue;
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
// 第三弾:地形・参加者・花火・アイテムのみ。支持状況は描画しない
const MINIMAP_ALPHA=Object.freeze({background:.2,terrain:.4,actors:.8});
function drawMinimap(st, t, hideTerritory = false) {
  const N=st.N,M=Math.round(Math.min(96,Math.max(64,W*.26))),m=M/N,X=W-M-8,Y=8;
  ctx.save();ctx.globalAlpha=MINIMAP_ALPHA.background;
  ctx.fillStyle = '#141824'; ctx.fillRect(X - 3, Y - 3, M + 6, M + 6);
  ctx.globalAlpha=MINIMAP_ALPHA.terrain;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    ctx.fillStyle = st.obj[i] ? '#a07c4e' : st.wall[i] ? '#2a3142' : '#c9ced9'; // v0.16 壊せる物は茶色
    ctx.fillRect(X + x * m, Y + y * m, m + .3, m + .3);
  }
  ctx.globalAlpha = MINIMAP_ALPHA.actors;
  // v0.17 花火(持ち主のキャラ固有色の点)・アイテム(黄色の四角)・予告(黄色の枠)
  for (const f of st.fws) { ctx.fillStyle = (STYLE[f.owner] || tsOf(st, f.owner)).body; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(X + (f.cx + .5) * m, Y + (f.cy + .5) * m, Math.max(1.6, m * .45), 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  for (const it of st.items) { ctx.fillStyle = '#ffcf3f'; ctx.strokeStyle = '#7a4d00'; ctx.lineWidth = 1; ctx.fillRect(X + it.x * m - .5, Y + it.y * m - .5, m + 1, m + 1); ctx.strokeRect(X + it.x * m - .5, Y + it.y * m - .5, m + 1, m + 1); }
  if (st.itemWarn) { const w = st.itemWarn; ctx.strokeStyle = '#ffcf3f'; ctx.lineWidth = 1; ctx.strokeRect(X + (w.i % st.N) * m - 1, Y + ((w.i / st.N) | 0) * m - 1, m + 2, m + 2); }
  ctx.save(); ctx.beginPath(); ctx.rect(X, Y, M, M); ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.2; ctx.strokeRect(X + cam.x * m, Y + cam.y * m, VIEW * m, VIEW * m);
  ctx.restore();
  for (const pl of st.players) {
    if(isGhost(pl)&&pl.id!==0)continue;
    const px = X + pl.x * m, py = Y + pl.y * m, glow = 3.5 + Math.sin(t * 6) * 0.8;
    ctx.fillStyle = (st.teamFmt ? TSTYLE[pl.team] : STYLE[pl.id]).dot; ctx.globalAlpha = MINIMAP_ALPHA.actors*.45; ctx.beginPath(); ctx.arc(px, py, glow + 2, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = MINIMAP_ALPHA.actors;
    ctx.fillStyle = (st.teamFmt ? TSTYLE[pl.team] : STYLE[pl.id]).body; ctx.strokeStyle = st.teamFmt && pl.id === 0 ? '#ffe27a' : '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(px, py, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
}
const FX_MAX_PARTS = 240, FX_MAX_BURSTS = 24;
function updateFx(dt) {
  for (const b of fx.rings) b.t += dt; fx.rings = fx.rings.filter(b => b.t < .35);
  for (const b of fx.bursts) b.t += dt; fx.bursts = fx.bursts.filter(b => b.t < b.dur);
  for (const q of fx.parts) { q.x += q.vx * dt; q.y += q.vy * dt; const drag = q.drag || .9; q.vx *= drag; q.vy *= drag; if (q.vr) q.rot = (q.rot || 0) + q.vr * dt; q.life -= dt; } fx.parts = fx.parts.filter(q => q.life > 0);
  if (fx.parts.length > FX_MAX_PARTS) fx.parts.splice(0, fx.parts.length - FX_MAX_PARTS);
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
   入り 0.08 秒 → 静止 0.82 秒 → 出 0.1 秒(合計 1.00 秒)。2026-12-16 開発者指示で約1.0秒へ延長(試遊用の暫定。変更前は静止 0.2 秒・合計 0.38 秒〈決定 9.18〉)。
   入り・出の速さは変えず静止だけを延ばした。css/00_base_battle.css の @keyframes skillCut の区切り(8%・90%)はこの値から計算しているので、値を変えたら合わせる。左=キャラの目元(正面の絵の切り出し)、右端=技名。失敗はカットインなし。
   技ごとの差し替え:SKILL_FX[技ID] = { se, failSe, cut:false(カットインを出さない) }。無ければ共通の演出・効果音 */
const SKILL_CUT = { inSec: .08, holdSec: .82, outSec: .1 };
const SKILL_FX = {};
// 目元の切り出し:2026-12-17 から data/char_cutin.js(管理ツール tools/char_editor/ で編集。計算は js/render/char_tune.js の charCutinBg)。
// 以前の CUTIN_EYE(x0・x1・y0・y1。縦と横を別の倍率で引き伸ばしていた)は、目元の高さの中心と帯に入る高さを保って移した(docs/char_editor_report.md)
function clearSkillFx() { const box = document.getElementById('skillCut'); if (box) box.innerHTML = ''; }
function skillCutIn(st, e) {
  const box = document.getElementById('skillCut'), cvEl = document.getElementById('cv'); if (!box || !cvEl) return;
  const pl = st.players[e.id], d = isSkillId(e.sk) ? SKILLS[e.sk] : null, h = Math.max(14, Math.round((cvEl.clientHeight || 360) / 12));
  const sec = SKILL_CUT.inSec + SKILL_CUT.holdSec + SKILL_CUT.outSec, url = charAssetUrl(pl.char, 'front');
  const el = document.createElement('div'); el.className = 'cut' + (STYLE[e.id].lightCc ? ' lightCc' : ''); // 2026-12-14 明るい推し色は濃紺文字
  el.style.cssText = `height:${h}px;font-size:${Math.max(10, Math.round(h * .5))}px;background:${STYLE[e.id].main};--cutSec:${sec}s`;
  const eye = document.createElement('span'); eye.className = 'eye'; eye.style.width = Math.round(h * 3.2) + 'px';
  const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = d ? d.name : e.sk; // 技名は省略しない(長い名前は文字を小さくして収める)
  el.append(eye, nm); box.appendChild(el);
  // 2026-12-17 目元は縦横同じ倍率で描く(帯の実際の大きさと画像の大きさから計算。画像は読み込み済みのもの=盤面と同じキャッシュ)
  const spr = url && !charForceFallback ? charSpriteImg(pl.char, 'front') : null;
  if (spr) { const bg = charCutinBg(spr.naturalWidth, spr.naturalHeight, eye.clientWidth || Math.round(h * 3.2), eye.clientHeight || h - 4, charCutinTune(pl.char)); // 4=帯の上下の枠線
    Object.assign(eye.style, { backgroundImage: `url("${url}")`, backgroundSize: bg.size, backgroundPosition: bg.pos }); }
  requestAnimationFrame(() => fitCutName(el, nm));
  const rm = () => el.remove(); el.addEventListener('animationend', rm); setTimeout(()=>{if(!battlePaused())rm();}, sec * 1000 + 200);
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
  if (e.ok) { if (fxd.cut !== false) skillCutIn(st, e); sfx(fxd.se || 'skill', e.id === 0 ? 1 : .6); if (e.id === 0) vib(20); if (typeof crowdPlay === 'function') crowdPlay('frenzy'); }
  else if (e.id === 0) sfx(fxd.failSe || 'skillFail'); // 失敗:カットインなし・別の効果音(自分のときだけ鳴らす)
}
// 技ボタン:技が無いとき・結果の間は出さない。ゲージ(--g)・満タンの光(full)・使えない間は暗く(dim)
function updateSkillBtn(inRes) {
  const b = document.getElementById('skillBtn'); if (!b) return;
  const p0 = S && S.players[0], sk = p0 && p0.skill;
  if (!sk || inRes) { b.classList.add('off'); b.classList.remove('down'); return; }
  b.classList.remove('off'); b.style.setProperty('--g', String(Math.min(1, sk.gauge / sk.max)));
  b.classList.toggle('full', sk.gauge >= sk.max); b.classList.toggle('dim', !skillReady(S, p0));
  const ready=skillReady(S,p0),percent=Math.min(100,Math.floor(sk.gauge/sk.max*100));
  b.querySelector('b').textContent='固有技\n'+(isGhost(p0)?'退場中':percent+'%'+(ready?'\n発動可':''));
  b.setAttribute('aria-disabled',String(!ready));
  b.setAttribute('aria-label',SKILLS[sk.id].name+' '+percent+'%'+(ready?' 発動可能':''));
  b.title=SKILLS[sk.id].name+'（Vキー）';
}
// 試作E:専用画像を使わない構え表示。着火は解除後なので導火線は描かない。
// 2026-12-22 Ver.0.2.4 第五弾追加修正:溜め転がし中のCRACをお腹〜腰付近の下投げ位置へ調整し、上向き(back)時は背面・その他は前面へ描画順を分離
function drawFireHold(st, pl, layer = 'all') {
  const hold = activeFireHold(pl);
  if (!hold.armed || isGhost(pl) || st.ended) return;
  const dir = pl.dir4 || 'front';
  const isBack = dir === 'back';
  const index = ROLL_RULE.stages.findIndex(s => s.distance === hold.distance);
  const colors = ['#ffe1a2', '#ffca62', '#ffa24c', '#fa7860'];
  const color = colors[Math.min(colors.length - 1, Math.max(0, index))];
  ctx.save();
  if (layer === 'back' || layer === 'all') {
    ctx.fillStyle = 'rgba(255,201,75,.24)'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, CS * .07);
    ctx.beginPath(); ctx.ellipse(pl.x * CS, (pl.y + .25) * CS, CS * .55, CS * .2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  const drawBody = (layer === 'all') || (isBack ? layer === 'back' : layer === 'front');
  if (drawBody) {
    const ox = dir === 'left' ? -0.36 : dir === 'right' ? 0.36 : 0;
    const oy = dir === 'front' ? -0.06 : isBack ? -0.28 : -0.14;
    const x = (pl.x + ox) * CS, y = (pl.y + oy) * CS, r = CS * .25;
    const pSty = STYLE[pl.id] || tsOf(st, pl.id), accent = pSty.main || color;
    if (typeof drawCyberFireworkBody === 'function') {
      const k = 0.20 + Math.max(0, index) * 0.22;
      drawCyberFireworkBody(ctx, accent, x, y, r, k, typeof clock === 'number' ? clock : st.t, pl.id + 70, 0, false, pSty);
    } else {
      ctx.fillStyle = color; ctx.strokeStyle = '#865927'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    if (hold === pl.remote?.charge) {
      ctx.strokeStyle = '#fff5b0'; ctx.lineWidth = Math.max(2, CS * .07);
      ctx.strokeRect(x - r * 1.2, y - r * 1.2, r * 2.4, r * 2.4);
    }
  }
  ctx.restore();
}
// 試作D追加修正:粒子は成功ごとに4粒だけ。2026-12-21 扇の角度を判定(PARRY_RULE.halfAngle。正面±135度)に合わせた(以前は見た目が半円・判定が正面90度)。
const PARRY_VFX = { radius: .9, footSec: .18, smokeN: 4, smokeSec: .26 };
function drawParry(st, pl) {
  if (st.ended || isGhost(pl) || pl.parry.at === null) return;
  const v = DIR4[pl.dir4] || DIR4.front, angle = Math.atan2(v.y, v.x), age = Math.max(0,st.t-pl.parry.at);
  const x=pl.x*CS,y=(pl.y-.55)*CS,r=CS*PARRY_VFX.radius;
  ctx.save();ctx.fillStyle='rgba(103,216,255,.24)';
  ctx.beginPath();ctx.moveTo(x,y);ctx.arc(x,y,r,angle-PARRY_RULE.halfAngle,angle+PARRY_RULE.halfAngle);ctx.closePath();ctx.fill();
  ctx.strokeStyle='#245575';ctx.lineWidth=Math.max(4,CS*.15);ctx.stroke();
  ctx.strokeStyle='#e7fbff';ctx.lineWidth=Math.max(2,CS*.075);ctx.stroke();
  if(age<PARRY_VFX.footSec){
    ctx.globalAlpha=.65*(1-age/PARRY_VFX.footSec);ctx.fillStyle='#b9f3ff';
    ctx.beginPath();ctx.ellipse(x,(pl.y+.24)*CS,CS*(.45+age),CS*.16,0,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}
function updateParryBtn(inRes) {
  const b = $('parryBtn'), p = S && S.players[0];
  b.classList.toggle('off', !!inRes || !p);
  if (!p || inRes) { b.classList.remove('down'); return; }
  const wait = Math.max(0, p.parry.readyAt - S.t), blocked = isGhost(p) || p.stun > 0 || phase !== 'play';
  b.classList.toggle('remote',!!p.remote);b.classList.toggle('warning',!!p.remote&&p.remote.until-S.t<=5);
  if(p.remote){const r=p.remote,disabled=isGhost(p)||phase!=='play'||r.fid===null&&(p.stun>0||placeLock(S,p)>0),sec=Math.max(0,Math.ceil(r.until-S.t));b.classList.toggle('locked',disabled);b.classList.remove('active');b.style.setProperty('--cool',0);b.firstElementChild.textContent=(isGhost(p)?'退場中':r.fid!==null?'起爆':r.charge.armed?'転がす'+r.charge.distance:'設置')+'\n'+sec+'秒';b.setAttribute('aria-disabled',String(disabled));b.setAttribute('aria-label','リモコンCRAC '+b.firstElementChild.textContent);return;}
  b.classList.toggle('locked', blocked || wait > 1e-9); b.classList.toggle('active', p.parry.at !== null);
  b.style.setProperty('--cool', Math.min(1, wait / PARRY_RULE.cooldownSec));
  b.firstElementChild.textContent = isGhost(p) ? '退場中' : p.stun > 0 ? '停止中' : wait > 1e-9 ? wait.toFixed(1) + '秒' : 'パリィ';
  b.setAttribute('aria-disabled', String(blocked || wait > 1e-9));
  b.setAttribute('aria-label','パリィ');
}
function consumeEvents(st) {
  if (typeof chatOnEvents === 'function') chatOnEvents(st); // 2026-12-19 配信コメント欄(試作):イベントを読むだけ(js/ui/stream_chat.js)
  if (typeof superchatOnEvents === 'function') superchatOnEvents(st); // 2026-12-20 スパチャの発生条件(js/ui/superchat.js):イベントを読むだけ
  const defeatChars = [];
  for (const e of st.events) {
    if(e.type==='barrier'){fx.rings.push({x:e.x,y:e.y-.4,R:.7,t:0});fx.floats.push({x:e.x,y:e.y-1,text:'バリア防御',t:0,col:'#cfb7ff'});sfx('parry',e.id===0?1:.6);continue;}
    if (e.type === 'parryStart') continue;
    if (e.type === 'parry') {
      const col = e.just ? '#ffd34d' : '#ffffff', v = DIR4[st.players[e.id].dir4] || DIR4.front;
      for(let k=0;k<PARRY_VFX.smokeN;k++)fx.parts.push({x:e.x+(k-1.5)*.13,y:e.y+.24,vx:(k-1.5)*.35,vy:-.25,life:PARRY_VFX.smokeSec,col:k%2?'#d5d9df':'#ffffff',s:.13,smoke:true,duration:PARRY_VFX.smokeSec});
      for (let k = 0; k < 12; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: e.x + v.x * .45, y: e.y - .4 + v.y * .45, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, life: .32, col, s: .06 }); }
      fx.floats.push({ x: e.x, y: e.y - 1, text: e.just ? 'JUST PARRY!' : 'PARRY!', t: 0, col, parry: true });
      sfx(e.just ? 'parryJust' : 'parry', e.id === 0 ? 1 : .6);
      if (typeof crowdPlay === 'function') crowdPlay('small');
      continue;
    }
    if (e.type === 'skill') { onSkillEvent(st, e); continue; } // v0.38 2-3A-2
    if (e.type === 'warp') { for (const [x, y] of [[e.x0, e.y0], [e.x, e.y]]) { fx.rings.push({ x, y, R: .6, t: 0 }); for (let k = 0; k < 14; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x, y, vx: Math.cos(a) * 3, vy: Math.sin(a) * 3, life: .4, col: k % 2 ? '#bfe8ff' : '#ffffff', s: .07 }); } } continue; } // v0.38 2-3A-2 テレポート(仮の演出)
    if (e.type === 'skDet') { for (const [x, y] of e.at) fx.rings.push({ x, y, R: .5, t: 0 }); continue; } // v0.38 2-3C 一斉起爆:予約した花火に小さな輪(仮の演出。爆発は通常の burst で出る)
    if (e.type === 'skCircle') { fx.rings.push({ x: e.x, y: e.y, R: e.R, t: 0 }); fx.shake = Math.min(.45, fx.shake + (e.id === 0 ? .3 : .15)); sfx('boom', e.id === 0 ? 1 : .6); continue; } // v0.38 2-3C S04 の円(仮の演出)
    if (e.type === 'skSelf') { const pl = st.players[e.id]; for (let k = 0; k < 14; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: pl.x, y: pl.y, vx: Math.cos(a) * 4, vy: Math.sin(a) * 4, life: .5, col: k % 2 ? '#ffd34d' : '#ffffff', s: .08 }); } if (e.id === 0) { sfx('stun'); vib([20, 40, 20]); } continue; } // v0.38 2-3C 技で自分が止まった(通常の被弾の表示「HIT!」とは分ける)
    if (e.type === 'skLine') { const col = STYLE[e.id] ? STYLE[e.id].body : '#ffffff'; for (let k = 0; k < 12; k++) { const v = 5 + Math.random() * 5, j = (Math.random() - .5) * 1.6; fx.parts.push({ x: e.x, y: e.y, vx: e.dx * v + e.dy * j, vy: e.dy * v + e.dx * j, life: .35, col: k % 3 ? col : '#ffffff', s: .07 }); } continue; } // v0.38 2-3B 直線ペイント:向きへ飛ぶ火花(仮の演出。塗りは波で見える)
    if (e.type === 'burst') {
      const bSty = STYLE[e.owner] || tsOf(S, e.owner);
      const mode = (typeof OPTIONS !== 'undefined' && OPTIONS.burstFx === 'cyber') ? 'cyber' : 'firework';
      const col = bSty.main || bSty.paint[0];
      const light = shade(col, 0.56);
      const bright = typeof isBrightColor === 'function' && isBrightColor(col);
      const pEdge = bright ? shade(col, -0.50) : null;
      const dur = mode === 'cyber' ? 0.48 : 0.56;
      const seed0 = ((e.cx * 31 + e.cy * 17 + (e.chain || 0) * 13) & 0xffff) * 0.13;
      fx.bursts.push({ mode, x: e.x, y: e.y, R: e.R, cells: e.cells, col, light, t: 0, dur, seed: seed0, chain: e.chain || 0 });
      if (fx.bursts.length > FX_MAX_BURSTS) fx.bursts.shift();
      // 多数同時爆発時は粒子数を自動抑制して描画負荷を抑える
      const crowdScale = fx.bursts.length > 8 ? 0.55 : fx.bursts.length > 4 ? 0.78 : 1;
      const maxDist = Math.max(0.9, e.R + 0.35);
      if (mode === 'cyber') {
        // D案：電脳花火型（推し色＋シアンホワイト・白の幾何学粒子・ひし形・4芒星）
        const nP = Math.round(22 * crowdScale);
        for (let k = 0; k < nP; k++) {
          const a = (k / nP) * Math.PI * 2 + (Math.random() - .5) * 0.22;
          const v = (2.6 + Math.random() * 4.4) * Math.min(1.45, maxDist / 2.2);
          const pick = k % 4;
          const kind = pick === 0 ? 'spark4' : pick === 1 ? 'diamond' : pick === 2 ? 'pixel' : 'diamond';
          const pCol = pick === 3 ? '#ffffff' : pick === 1 ? light : pick === 2 && (k & 4) ? '#aef6ff' : col;
          const life = 0.28 + Math.random() * 0.20;
          fx.parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, maxLife: life, col: pCol, edge: pEdge || (pick === 3 ? shade(col, -0.35) : null), s: kind === 'spark4' ? .14 : .085 + Math.random() * .05, shape: kind, rot: a, vr: (Math.random() - .5) * 6, drag: .87 });
        }
      } else {
        // B案：花火型（推し色主体＋星・金色の火花・明るい光の粒子）
        const nP = Math.round(24 * crowdScale);
        for (let k = 0; k < nP; k++) {
          const a = (k / nP) * Math.PI * 2 + (Math.random() - .5) * 0.26;
          const v = (2.2 + Math.random() * 4.2) * Math.min(1.45, maxDist / 2.2);
          const isStar = k % 4 === 0, isGold = k % 3 === 1;
          const pCol = isGold ? (k % 2 ? '#ffe478' : '#fff6c2') : (k % 5 === 0 ? '#ffffff' : (k % 2 ? col : light));
          const life = 0.34 + Math.random() * 0.24;
          fx.parts.push({ x: e.x, y: e.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life, maxLife: life, col: pCol, edge: isGold ? '#b86b00' : (pEdge || (k % 5 === 0 ? shade(col, -0.35) : null)), s: isStar ? .15 : .075 + Math.random() * .055, shape: isStar ? 'star' : 'glow', rot: Math.random() * 6.28, vr: (Math.random() - .5) * 5, drag: .90 });
        }
      }
      fx.shake = Math.min(.35, fx.shake + (e.owner === 0 ? .22 : .12));
      if (typeof sePlayBurst === 'function') sePlayBurst(e.owner === 0 ? 1 : .68, e.chain || 0);
      else sfx('pop', e.owner === 0 ? 1 : .6);
      if (e.owner === 0) vib(28);
      if (e.chain >= 2) { fx.floats.push({ x: e.x, y: e.y - .9, text: `${e.chain}連鎖!`, t: 0, col: bSty.body, big: true, n: e.chain }); sfx('chain', e.chain); }
    } else if (e.type === 'chainLink') { fx.links.push({ x1: e.x1, y1: e.y1, x2: e.x2, y2: e.y2, t: 0 });
    } else if (e.type === 'gain') { // 実際に色が変わったマス数(塗り終わった時点で集計)
      if (e.gain > 0 && e.owner === 0) fx.floats.push({ x: e.x, y: e.y - .3, text: '+' + e.gain, t: 0, col: STYLE[0].body });
    } else if (e.type === 'place') { if (e.id === 0) { sfx('place'); vib(12); } }
    else if (e.type === 'deny') { if (e.id === 0) { const b = document.getElementById('fireBtn'); b.classList.remove('deny'); void b.offsetWidth; b.classList.add('deny'); sfx('deny'); } }
    else if(e.type==='defeat'||e.type==='return'){
      fx.rings.push({x:e.x,y:e.y,R:.5,t:0});
      fx.floats.push({x:e.x,y:e.y-.6,text:e.type==='defeat'?'撃破！':'復帰',t:0,col:STYLE[e.id].body});
      if(e.type==='defeat'&&st.players[e.id])defeatChars.push(st.players[e.id].char);
    }
    else if (e.type === 'hit' || e.type === 'splat') {
      const pl = st.players[e.id];
      for (let k = 0; k < 14; k++) { const a = Math.random() * Math.PI * 2; fx.parts.push({ x: pl.x, y: pl.y, vx: Math.cos(a) * 4, vy: Math.sin(a) * 4, life: .5, col: ['#ffd34d', '#7fe0ff', '#ff9fcf', '#b8f28a'][k % 4], s: .07 }); }
      if(!isGhost(pl))fx.floats.push({ x: pl.x, y: pl.y - .6, text: e.self ? 'あっ!' : (e.type === 'splat' ? 'わっ' : 'HIT!'), t: 0, col: STYLE[e.id].body });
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
  if (defeatChars.length && !st.ended) {
    if (typeof crowdPlay === 'function') crowdPlay('large');
    if (typeof voiceOnDefeats === 'function') voiceOnDefeats(defeatChars);
  }
  st.events = [];
}

