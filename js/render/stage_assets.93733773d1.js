// tric crac js/render/stage_assets.js — ステージの見た目・盤面描画 render・アイテムの絵・外部素材の参照先 ASSETS・先読み(v0.35 の UI スクリプト 3687〜3992 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
/* ===== v0.14 ステージの見た目 =====
   画像は stageAssets(キー→相対パスまたは dataURL)から読む。読めない・無い画像は仮の絵で描く(ゲームの処理には一切使わない)。
   床の画像の上のペンキは STAGE_DATA.paintAlpha の不透明度で重ねる。画像の無い床はこれまでどおりペンキの色で塗りつぶす */
const STAGE_ASSETS = (() => { const el = document.getElementById('stageAssets'); try { return el && el.textContent.trim() ? JSON.parse(el.textContent) : {}; } catch (_) { return {}; } })();
const STAGE_IMG = {}; // キー → { img, ok }(ok:読み込めた)
function stageImg(key) {
  if (!key || !STAGE_ASSETS[key]) return null;
  let e = STAGE_IMG[key];
  if (!e) { e = STAGE_IMG[key] = { img: new Image(), ok: false }; e.img.onload = () => { e.ok = e.img.naturalWidth > 0; }; e.img.onerror = () => { e.ok = false; }; e.img.src = STAGE_ASSETS[key]; }
  return e.ok ? e.img : null;
}
for (const id of STAGE_IDS) { const d = MAPS[id]; for (const o of Object.values(d.objects || {})) stageImg(o.image); for (const sp of d.sprites || []) stageImg(sp.image); } // 先に読み込みを始める
function hexMix(a, b, k) { // 色 a と b を k の割合で混ぜる(#rrggbb)
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('');
}
// ステージの見た目の下ごしらえ(ステージごとに1回):マスの記号・仮の絵の色・複数マスの画像が覆うマス
const stageLookCache = new Map();
function stageLook(st) {
  let L = stageLookCache.get(st.stageId); if (L && L.m === MAPS[st.stageId] && L.cover.length === st.N * st.N) return L;
  const m = MAPS[st.stageId], N = st.N, objs = (m && m.objects) || {};
  const col = {};
  for (const [ch, o] of Object.entries(objs)) col[ch] = o.type === 'block'
    ? { a: o.color || '#4b5470', b: o.color ? hexMix(o.color, '#ffffff', .13) : '#5c6688' }
    : { a: o.color ? hexMix(o.color, '#000000', .045) : '#e7eaf1', b: o.color || '#dde1ea' }; // 床は市松(色の指定が無ければ従来の色)
  // v0.16 brk:壊せる物の記号 floorCh:壊れた後に使う床の記号(ステージの最初の floor の記号)
  const brk = {}; let floorCh = '.';
  for (const [ch, o] of Object.entries(objs)) if (o.type === 'breakable') brk[ch] = true;
  { const f = Object.entries(objs).find(([, o]) => o.type === 'floor'); if (f) floorCh = f[0]; }
  L = { m, objs, col, brk, floorCh, sprites: (m && m.sprites) || [], cover: new Int16Array(N * N).fill(-1) };
  L.sprites.forEach((sp, k) => { for (let y = sp.y; y < sp.y + sp.h; y++) for (let x = sp.x; x < sp.x + sp.w; x++) L.cover[y * N + x] = k; });
  stageLookCache.set(st.stageId, L); return L;
}
const FLOOR_DEF = { a: '#e7eaf1', b: '#dde1ea' }, BLOCK_DEF = { a: '#4b5470', b: '#5c6688' };
// 2026-12-22 第三工程:フィールド外側の観客席(暗めシルエット・柵・参加キャラ推し色の発光サイリウム)。フィールド座標固定でカメラに追従
function standHash(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function drawArenaStands(st, t) {
  const N = st.N;
  if (cam.x >= 0 && cam.y >= 0 && cam.x + VIEW <= N && cam.y + VIEW <= N) return;
  const vx0 = cam.x - 1, vy0 = cam.y - 1, vx1 = cam.x + VIEW + 1, vy1 = cam.y + VIEW + 1;
  // 1. 暗めのアリーナ背景＋段差（フィールド座標固定）
  ctx.fillStyle = '#0a1020';
  ctx.fillRect(vx0 * CS, vy0 * CS, (vx1 - vx0) * CS, (vy1 - vy0) * CS);
  const gx0 = Math.floor(vx0), gy0 = Math.floor(vy0), gx1 = Math.ceil(vx1), gy1 = Math.ceil(vy1);
  // 段差帯（フィールドからの距離に応じた階段表現）
  for (let y = gy0; y < gy1; y++) {
    for (let x = gx0; x < gx1; x++) {
      if (x >= 0 && x < N && y >= 0 && y < N) continue;
      const dist = Math.max(0, -x, x - N + 1, -y, y - N + 1);
      if (dist <= 0) continue;
      ctx.fillStyle = dist % 2 === 1 ? '#111a30' : '#0d1527';
      ctx.fillRect(x * CS, y * CS, CS + .5, CS + .5);
    }
  }
  // 2. 観客シルエット＋推し色サイリウム（柵の外側 dist >= 1、フィールド座標固定）
  const cols = st.players.map(p => (STYLE[p.id] && STYLE[p.id].main) || '#00F0FF');
  const colN = Math.max(1, cols.length);
  const motion = typeof calm === 'function' && calm() ? 0 : 1;
  ctx.lineCap = 'round';
  for (let y = gy0; y < gy1; y++) {
    for (let x = gx0; x < gx1; x++) {
      if (x >= 0 && x < N && y >= 0 && y < N) continue;
      const dx = x < 0 ? -x : x >= N ? x - N + 1 : 0;
      const dy = y < 0 ? -y : y >= N ? y - N + 1 : 0;
      const dist = Math.max(dx, dy);
      if (dist < 1) continue;
      const r1 = standHash(x, y);
      if (r1 < 0.14) continue; // わずかな空席で自然な疎密を作る
      const r2 = standHash(x + 97, y - 53), r3 = standHash(x - 31, y + 71);
      const bob = motion ? Math.sin(t * (3.2 + r2 * 2.4) + r1 * 6.283) * CS * 0.045 : 0;
      const cx = (x + 0.25 + r2 * 0.5) * CS, cy = (y + 0.56 + (r3 - 0.5) * 0.22) * CS + bob;
      // 暗めシルエット（肩＋頭）
      const shadeIdx = dist > 3 ? '#131d33' : '#1b2742';
      ctx.fillStyle = shadeIdx;
      ctx.beginPath(); ctx.ellipse(cx, cy + CS * 0.18, CS * 0.28, CS * 0.17, 0, Math.PI, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy - CS * 0.02, CS * 0.16, 0, Math.PI * 2); ctx.fill();
      // 発光サイリウム（各キャラの推し色・振りアニメーション・shadowBlur不使用の3重ストローク）
      const col = cols[Math.floor(r3 * colN) % colN];
      const side = r2 < 0.5 ? -1 : 1;
      const hx = cx + side * CS * 0.22, hy = cy + CS * 0.06;
      const sway = motion ? Math.sin(t * (4.4 + r1 * 2.8) + r2 * 6.283) * 0.48 : side * 0.22;
      const ang = -Math.PI / 2 + sway + side * 0.18;
      const len = CS * 0.46;
      const ex = hx + Math.cos(ang) * len, ey = hy + Math.sin(ang) * len;
      ctx.globalAlpha = 0.26; ctx.strokeStyle = col; ctx.lineWidth = Math.max(3, CS * 0.22);
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.globalAlpha = 0.92; ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.6, CS * 0.09);
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.globalAlpha = 0.85; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(0.8, CS * 0.035);
      ctx.beginPath(); ctx.moveTo(hx + Math.cos(ang) * len * 0.18, hy + Math.sin(ang) * len * 0.18); ctx.lineTo(ex, ey); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  // 3. フィールド外周の柵（フェンス・支柱・上部発光レール）
  const fw = N * CS, pad = CS * 0.26;
  ctx.strokeStyle = '#1f2d47'; ctx.lineWidth = Math.max(3, CS * 0.22);
  ctx.strokeRect(-pad, -pad, fw + pad * 2, fw + pad * 2);
  ctx.strokeStyle = '#4f6b94'; ctx.lineWidth = Math.max(1.5, CS * 0.09);
  ctx.strokeRect(-pad, -pad, fw + pad * 2, fw + pad * 2);
  ctx.strokeStyle = 'rgba(0, 240, 255, .42)'; ctx.lineWidth = Math.max(1, CS * 0.045);
  ctx.strokeRect(-pad * 0.55, -pad * 0.55, fw + pad * 1.1, fw + pad * 1.1);
  // 柵の支柱（2マスごと）
  ctx.fillStyle = '#6f8ab3';
  const postR = Math.max(2, CS * 0.09);
  for (let i = 0; i <= N; i += 2) {
    const p = i * CS;
    if (p >= vx0 * CS && p <= vx1 * CS) {
      ctx.fillRect(p - postR, -pad - postR, postR * 2, postR * 2);
      ctx.fillRect(p - postR, fw + pad - postR, postR * 2, postR * 2);
    }
    if (p >= vy0 * CS && p <= vy1 * CS) {
      ctx.fillRect(-pad - postR, p - postR, postR * 2, postR * 2);
      ctx.fillRect(fw + pad - postR, p - postR, postR * 2, postR * 2);
    }
  }
}
function render(st, t) {
  const N = st.N, look = stageLook(st);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, W);
  ctx.save();
  if (fx.shake > 0) ctx.translate((Math.random() - .5) * fx.shake * 14, (Math.random() - .5) * fx.shake * 14);
  if (fx.cdShake.dur > 0 && fx.cdShake.t < fx.cdShake.dur && !calm()) {
    const p = fx.cdShake.t / fx.cdShake.dur, amp = fx.cdShake.amp * (1 - p);
    ctx.translate(Math.sin(fx.cdShake.t * 95) * amp, Math.cos(fx.cdShake.t * 117) * amp * 0.7);
  }
  ctx.translate(-cam.x * CS, -cam.y * CS);
  drawArenaStands(st, t);
  const x0 = Math.max(0, Math.floor(cam.x)), y0 = Math.max(0, Math.floor(cam.y)), x1 = Math.min(N, Math.ceil(cam.x + VIEW) + 1), y1 = Math.min(N, Math.ceil(cam.y + VIEW) + 1);
  // 床
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = y * N + x, px = x * CS, py = y * CS;
    let ch = look.m ? look.m.rows[y][x] : st.wall[i] ? '#' : '.';
    if (look.brk[ch] && !st.obj[i]) ch = look.floorCh; // v0.16 壊れた(またはルールで置かない)壊せる物のマスは床の見た目
    const o = look.objs[ch], c = look.col[ch] || (st.wall[i] ? BLOCK_DEF : FLOOR_DEF);
    if (st.obj[i]) { // v0.16 壊せる物:下に床を敷き、画像(無ければ仮の箱)を重ねる。耐久力が減っていればひびを描く
      const fc = look.col[look.floorCh] || FLOOR_DEF; ctx.fillStyle = (x + y) % 2 ? fc.a : fc.b; ctx.fillRect(px, py, CS + .5, CS + .5);
      const img = stageImg(o && o.image);
      if (img) ctx.drawImage(img, px, py, CS + .5, CS + .5);
      else {
        const col = (o && o.color) || '#c8a06a', m = CS * .1;
        ctx.fillStyle = hexMix(col, '#000000', .35); ctx.fillRect(px + m, py + m * 1.6, CS - m * 2, CS - m * 2.2);
        ctx.fillStyle = col; ctx.fillRect(px + m, py + m, CS - m * 2, CS - m * 2.6);
        ctx.fillStyle = hexMix(col, '#ffffff', .3); ctx.fillRect(px + m, py + m, CS - m * 2, CS * .14);
      }
      if (st.obj[i] < st.objMax[i]) {
        ctx.strokeStyle = 'rgba(40,28,18,.85)'; ctx.lineWidth = Math.max(1, CS * .06); ctx.beginPath();
        ctx.moveTo(px + CS * .3, py + CS * .15); ctx.lineTo(px + CS * .5, py + CS * .45); ctx.lineTo(px + CS * .38, py + CS * .7); ctx.lineTo(px + CS * .6, py + CS * .88);
        ctx.moveTo(px + CS * .5, py + CS * .45); ctx.lineTo(px + CS * .78, py + CS * .38); ctx.stroke();
      }
      continue;
    }
    if (st.wall[i]) {
      const sk = look.cover[i]; // 複数マスの画像が覆うマスは、下に床の色を敷いて、あとで画像を重ねる(画像が無ければ仮の絵)
      const img = sk >= 0 && stageImg(look.sprites[sk].image) ? 'sprite' : stageImg(o && o.image);
      if (img) { ctx.fillStyle = FLOOR_DEF.b; ctx.fillRect(px, py, CS + .5, CS + .5); if (img !== 'sprite') ctx.drawImage(img, px, py, CS + .5, CS + .5); continue; }
      ctx.fillStyle = c.a; ctx.fillRect(px, py, CS + .5, CS + .5); ctx.fillStyle = c.b; ctx.fillRect(px, py, CS + .5, CS * .22); continue;
    }
    const img = stageImg(o && o.image);
    if (img) { // ステージ本来の床画像
      ctx.drawImage(img, px, py, CS + .5, CS + .5);
      continue;
    }
    ctx.fillStyle = (x + y) % 2 ? c.a : c.b;
    ctx.fillRect(px, py, CS + .5, CS + .5);
  }
  // v0.14 複数マスの画像(机など)。当たり判定は地形(map.txt)のまま。読めない画像は仮の絵(上で描いた色)のまま
  for (const sp of look.sprites) { const img = stageImg(sp.image); if (!img || sp.x >= x1 || sp.y >= y1 || sp.x + sp.w <= x0 || sp.y + sp.h <= y0) continue; ctx.drawImage(img, sp.x * CS, sp.y * CS, sp.w * CS, sp.h * CS); }
  ctx.globalAlpha = 1; ctx.textBaseline = 'alphabetic';
  // 花火の予告範囲(花火はチーム戦でもキャラクター固有色を維持)
  if(st.practice)drawPracticeFloor(st);
  // 進み具合 k(0→1)。連鎖で弾ける予定が入った CRAC は、残り時間に合わせて一気に進む
  const prog = f => Math.max(0, Math.min(1, 1 - fwRemain(st, f) / f.fuse));
  for (const f of st.fws) {
    const k = prog(f); ctx.fillStyle = (STYLE[f.owner] || tsOf(st, f.owner)).light + (0.12 + k * 0.22) + ')';
    for (const c of f.cells) ctx.fillRect((c.i % N) * CS + 2, ((c.i / N) | 0) * CS + 2, CS - 4, CS - 4);
  }
  // v0.38 2-2 P03 の抽選に当たった花火(範囲+1):予告範囲の外周を金色の破線で囲む(弾ける0.5秒前は下の赤白の点滅が上に重なる)
  for (const f of st.fws) if (f.boost && fwRemain(st, f) > 0.5) strokeCellSetEdge(f.set, N, '#f59f00', Math.max(2, CS * .1), [CS * .22, CS * .14]);
  // 弾ける0.5秒前:赤白の点滅で外周を強調(設定で点滅なしの赤い外周にできる)
  for (const f of st.fws) {
    if (fwRemain(st, f) > 0.5) continue;
    const on = st.rules.warn === 'static' || Math.floor(t * 16) % 2 === 0;
    strokeCellSetEdge(f.set, N, on ? '#ef4444' : '#ffffff', Math.max(2, CS * .12), [CS * .3, CS * .2]);
  }
  for (const b of fx.rings) { const k = b.t / .35; ctx.strokeStyle = `rgba(255,255,255,${1 - k})`; ctx.lineWidth = CS * .25 * (1 - k) + 1; ctx.beginPath(); ctx.arc(b.x * CS, b.y * CS, (b.R + .5) * CS * (0.3 + k * .8), 0, Math.PI * 2); ctx.stroke(); }
  drawWarnGlyphs(st);
  drawBurstEffects(st, t);
  // 連鎖の導火線:弾けた花火から次の花火へ火花が走る
  for (const L of fx.links) {
    const k = Math.min(1, L.t / C.CHAIN), a = 1 - Math.max(0, (L.t - C.CHAIN) / .25);
    const x1 = L.x1 * CS, y1 = L.y1 * CS, x2 = x1 + (L.x2 * CS - x1) * k, y2 = y1 + (L.y2 * CS - y1) * k;
    ctx.globalAlpha = Math.max(0, a); ctx.strokeStyle = '#fff3a0'; ctx.lineWidth = Math.max(2, CS * .14); ctx.setLineDash([CS * .18, CS * .12]);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x2, y2, CS * .16, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // 2026-12-22 Ver.0.2.4 第三弾:電脳花火玉（SVG本体は推し色ごとにオフスクリーンキャッシュし、動的発光・火花と分離描画）
  for (const f of st.fws) {
    const kt = fx.kicks.get(f.id), kk = kt ? 1 - Math.min(1, kt.t / .15) : 0; // v0.17 蹴られた花火は 0.15秒かけて動いて見せる(判定は蹴った刻みに移っている)
    const k = prog(f), pulse = 1 + 0.08 * Math.sin(f.t * (6 + k * 26)) + k * .11;
    const cx = (f.roll ? f.roll.fromX + .5 + f.roll.dx * f.roll.progress : f.push ? f.push.x : f.cx + .5 + (kt ? (kt.x0 - f.cx) * kk : 0)) * CS;
    const cy = (f.roll ? f.roll.fromY + .5 + f.roll.dy * f.roll.progress : f.push ? f.push.y : f.cy + .5 + (kt ? (kt.y0 - f.cy) * kk : 0)) * CS;
    const r = CS * .34 * pulse;
    const fSty = STYLE[f.owner] || tsOf(st, f.owner);
    drawCyberFirework(ctx, f, fSty, cx, cy, r, k, t);
  }
  if (st.rules.move === 'C' && human.target != null) { ctx.strokeStyle = 'rgba(30,40,70,.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc((human.target % N + .5) * CS, (((human.target / N) | 0) + .5) * CS, CS * .3, 0, Math.PI * 2); ctx.stroke(); }
  for (const q of fx.parts) {
    const ml = q.maxLife || 0.45, ratio = Math.max(0, Math.min(1, q.life / ml));
    ctx.globalAlpha = q.smoke ? .65 * Math.max(0, q.life / q.duration) : Math.min(1, ratio * 2.2);
    ctx.fillStyle = q.col;
    const px = q.x * CS, py = q.y * CS, rad = q.s * CS;
    if (q.smoke) { const radius = rad * (1 + (1 - q.life / q.duration) * 1.5); ctx.beginPath(); ctx.ellipse(px, py, radius, radius * .6, 0, 0, Math.PI * 2); ctx.fill(); }
    else if (q.shape === 'star') {
      ctx.save(); ctx.translate(px, py); if (q.rot) ctx.rotate(q.rot);
      drawStar(0, 0, rad * (0.65 + 0.45 * ratio));
      if (q.edge) { ctx.strokeStyle = q.edge; ctx.lineWidth = Math.max(1.1, CS * 0.045); ctx.stroke(); }
      ctx.restore();
    } else if (q.shape === 'spark4') {
      const sr = rad * (0.7 + 0.45 * ratio);
      ctx.save(); ctx.translate(px, py); if (q.rot) ctx.rotate(q.rot);
      ctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? sr * 0.28 : sr; if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      ctx.closePath(); ctx.fill();
      if (q.edge) { ctx.strokeStyle = q.edge; ctx.lineWidth = Math.max(1.1, CS * 0.045); ctx.stroke(); }
      ctx.restore();
    } else if (q.shape === 'diamond') {
      const dr = rad * (0.7 + 0.35 * ratio);
      ctx.save(); ctx.translate(px, py); if (q.rot) ctx.rotate(q.rot);
      ctx.beginPath(); ctx.moveTo(0, -dr); ctx.lineTo(dr * 0.65, 0); ctx.lineTo(0, dr); ctx.lineTo(-dr * 0.65, 0); ctx.closePath(); ctx.fill();
      if (q.edge) { ctx.strokeStyle = q.edge; ctx.lineWidth = Math.max(1.1, CS * 0.045); ctx.stroke(); }
      ctx.restore();
    } else if (q.shape === 'pixel') {
      const pr = rad * (0.7 + 0.4 * ratio);
      ctx.fillRect(px - pr * 0.55, py - pr * 0.55, pr * 1.1, pr * 1.1);
      if (q.edge) { ctx.strokeStyle = q.edge; ctx.lineWidth = Math.max(1, CS * 0.04); ctx.strokeRect(px - pr * 0.55, py - pr * 0.55, pr * 1.1, pr * 1.1); }
    } else {
      ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
      if (q.edge) { ctx.strokeStyle = q.edge; ctx.lineWidth = Math.max(1.1, CS * 0.045); ctx.stroke(); }
    }
  }
  ctx.globalAlpha = 1;
  drawItems(st, t); // v0.17
  for (const pl of [...st.players].sort((a, b) => a.y - b.y)) {
    drawFireHold(st, pl, 'back');
    drawPlayer(st, pl, t);
    drawFireHold(st, pl, 'front');
  }
  for (const pl of st.players) drawParry(st, pl);
  drawPlayerStatus(st,t);
  ctx.font = `800 ${Math.round(CS * .8)}px ${canvasFontFamily || 'system-ui, sans-serif'}`; ctx.textAlign = 'center';
  for (const f of fx.floats) {
    if (f.parry) { ctx.font = `900 ${Math.max(11, Math.round(CS * .42))}px ${canvasFontFamily || 'system-ui, sans-serif'}`; ctx.lineWidth = 3; ctx.fillStyle = f.col; }
    else if (f.big) { ctx.font = `900 ${Math.round(CS * (1.0 + Math.min(f.n, 6) * .1))}px ${canvasFontFamily || 'system-ui, sans-serif'}`; ctx.lineWidth = 4; ctx.fillStyle = '#ffe27a'; }
    else { ctx.font = `800 ${Math.round(CS * .8)}px ${canvasFontFamily || 'system-ui, sans-serif'}`; ctx.lineWidth = 3; ctx.fillStyle = '#fff'; }
    ctx.globalAlpha = 1 - f.t / .9; ctx.strokeStyle = f.parry ? '#493b28' : f.col; const y = (f.y - f.t * .9) * CS;
    if (f.icon && itemIconReady(f.icon)) { // v0.18 取った瞬間:アイコン+名前を1行にして、まとめて真ん中に寄せる
      const s = Math.round(CS * .95), gap = CS * .12, tw = ctx.measureText(f.text).width, x0 = f.x * CS - (s + gap + tw) / 2;
      drawItemIcon(f.icon, x0, y - s * .62, s); ctx.textAlign = 'left'; ctx.strokeText(f.text, x0 + s + gap, y); ctx.fillText(f.text, x0 + s + gap, y); ctx.textAlign = 'center';
    } else { ctx.strokeText(f.text, f.x * CS, y); ctx.fillText(f.text, f.x * CS, y); }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  const hid=scoreHidden(),mapOn=VIEW<N-.5&&fxOn(st.players[0],'minimap');
  if(VIEW<N-.5)drawOffscreenArrow(st);
  if(mapOn)drawMinimap(st,t,hid);
  // v0.20 効果の一覧はキャンバスではなく盤面の外の #itemBar(updateItemUI)
  if (phase === 'countdown') drawCountdownFx(); // v0.33 開始カウントダウンの暗転と 3・2・1 透過画像演出(START! で暗転解除)
  if (bannerFx.kind) drawBannerFx(); // v0.33 「すたーと！」「ふぃにっしゅ！」の透過画像＋放射エフェクト演出
}
// 2026-12-22 Ver.0.2.4 第五弾:明るい推し色(シロ #CFEFFF 等)の判定。推し色自体は変えず縁取りで明るい床での視認性を確保する
function isBrightColor(hex) {
  const rgb = hexRgb(hex || '#888888');
  return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 > 0.68;
}
// 2026-12-22 Ver.0.2.4 第四弾/第五弾:CRAC爆発演出（B案:花火型 / D案:電脳花火型。炎・黒煙・焦げ跡不使用、明暗どちらの床でも映え攻撃範囲を誤認させない設計）
function drawBurstEffects(st, t) {
  if (!fx.bursts || !fx.bursts.length) return;
  const N = st.N;
  ctx.save();
  for (const b of fx.bursts) {
    const p = Math.max(0, Math.min(1, b.t / b.dur));
    const ease = 1 - (1 - p) * (1 - p);
    const fade = 1 - p;
    const rgb = hexRgb(b.col);
    const bright = isBrightColor(b.col);
    const dark = shade(b.col, bright ? -0.52 : -0.35);
    const dRgb = hexRgb(dark);
    const bx = b.x * CS, by = b.y * CS;
    const maxR = (b.R + 0.42) * CS;

    // 1. 実攻撃範囲(cells)のフラッシュ（攻撃範囲を正確に視認でき、誤認させない）
    if (p < 0.54 && b.cells && b.cells.length) {
      const cf = 1 - p / 0.54;
      ctx.globalAlpha = 1;
      if (b.mode === 'cyber') {
        ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${((bright ? 0.42 : 0.34) * cf).toFixed(3)})`;
        ctx.strokeStyle = bright
          ? `rgba(${dRgb[0]},${dRgb[1]},${dRgb[2]},${(0.82 * cf).toFixed(3)})`
          : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.75 * cf).toFixed(3)})`;
        ctx.lineWidth = Math.max(1.6, CS * 0.068);
        for (const c of b.cells) {
          const x = (c.i % N) * CS + 2, y = ((c.i / N) | 0) * CS + 2, s = CS - 4;
          ctx.fillRect(x, y, s, s);
          ctx.strokeRect(x + 1, y + 1, s - 2, s - 2);
        }
      } else {
        ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.30 * cf).toFixed(3)})`;
        for (const c of b.cells) {
          const x = (c.i % N) * CS + 2, y = ((c.i / N) | 0) * CS + 2, s = CS - 4;
          ctx.fillRect(x, y, s, s);
        }
        ctx.fillStyle = `rgba(255,212,59,${(0.34 * cf).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(bx, by, CS * (0.45 + 0.55 * ease), 0, Math.PI * 2); ctx.fill();
      }
    }

    // 明るい床(練習場・事務所等)でも白飛びせずくっきり視認できるよう、明色推し色には濃い縁取りを敷いて描画
    if (b.mode === 'cyber') {
      // D案：電脳花火型 — 鮮やかな推し色衝撃波リング・回転八角形フレーム・8方向電脳エネルギー閃光
      const rOuter = maxR * (0.22 + 0.78 * ease);
      if (bright) {
        ctx.strokeStyle = `rgba(${dRgb[0]},${dRgb[1]},${dRgb[2]},${(0.85 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(5.2, CS * 0.23 * fade);
        ctx.beginPath(); ctx.arc(bx, by, rOuter, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.95 * fade).toFixed(3)})`;
      ctx.lineWidth = Math.max(3, CS * 0.16 * fade);
      ctx.beginPath(); ctx.arc(bx, by, rOuter, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${(0.85 * fade).toFixed(3)})`;
      ctx.lineWidth = Math.max(1.2, CS * 0.055 * fade);
      ctx.beginPath(); ctx.arc(bx, by, rOuter * 0.96, 0, Math.PI * 2); ctx.stroke();

      // 内側の回転幾何学フレーム（八角形）
      const rPoly = maxR * (0.18 + 0.58 * ease), rot = b.seed + p * 1.25;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = rot + (i * Math.PI) / 4;
        const px = bx + Math.cos(a) * rPoly, py = by + Math.sin(a) * rPoly;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      if (bright) {
        ctx.strokeStyle = `rgba(${dRgb[0]},${dRgb[1]},${dRgb[2]},${(0.78 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(4, CS * 0.145 * fade);
        ctx.stroke();
      }
      ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.88 * fade).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, CS * 0.085 * fade);
      ctx.stroke();

      // 8方向シャープエネルギーライン（推し色外枠＋白芯。明色は濃縁取り追加）
      if (p < 0.70) {
        const lf = 1 - p / 0.70;
        const r0 = maxR * (0.12 + 0.34 * ease), r1 = maxR * (0.44 + 0.56 * ease);
        ctx.lineCap = 'round';
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          const x0 = bx + Math.cos(a) * r0, y0 = by + Math.sin(a) * r0;
          const x1 = bx + Math.cos(a) * r1, y1 = by + Math.sin(a) * r1;
          if (bright) {
            ctx.strokeStyle = `rgba(${dRgb[0]},${dRgb[1]},${dRgb[2]},${(0.82 * lf).toFixed(3)})`;
            ctx.lineWidth = Math.max(4.4, CS * 0.18 * lf);
            ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          }
          ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.92 * lf).toFixed(3)})`;
          ctx.lineWidth = Math.max(2.6, CS * 0.12 * lf);
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
          ctx.strokeStyle = `rgba(255,255,255,${(0.9 * lf).toFixed(3)})`;
          ctx.lineWidth = Math.max(1.1, CS * 0.045 * lf);
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        }
      }
      // 中心エネルギーフラッシュ（瞬間のみ）
      if (p < 0.36) {
        const cf = 1 - p / 0.36;
        ctx.fillStyle = bright
          ? `rgba(${dRgb[0]},${dRgb[1]},${dRgb[2]},${(0.36 * cf).toFixed(3)})`
          : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.42 * cf).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(bx, by, CS * (0.32 + 0.48 * ease), 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255,255,255,${(0.75 * cf).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(bx, by, CS * (0.18 + 0.25 * ease), 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // B案：花火型 — 鮮やかな推し色＋金色の花火ストリーク・大きな星リング・金色火花ドット
      const rays = 12;
      const rHead = maxR * (0.20 + 0.78 * ease);
      const rTail = maxR * Math.max(0.05, 0.20 + 0.78 * ease - 0.36 * fade);
      ctx.lineCap = 'round';
      for (let i = 0; i < rays; i++) {
        const a = b.seed + (i * Math.PI * 2) / rays;
        const isGold = i % 3 === 1;
        const x0 = bx + Math.cos(a) * rTail, y0 = by + Math.sin(a) * rTail;
        const x1 = bx + Math.cos(a) * rHead, y1 = by + Math.sin(a) * rHead;
        if (!isGold && bright) {
          ctx.strokeStyle = `rgba(${dRgb[0]},${dRgb[1]},${dRgb[2]},${(0.82 * fade).toFixed(3)})`;
          ctx.lineWidth = Math.max(4.4, CS * 0.195 * fade);
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        }
        ctx.strokeStyle = isGold
          ? `rgba(255,184,0,${(0.92 * fade).toFixed(3)})`
          : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.95 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(2.2, CS * (isGold ? 0.10 : 0.125) * fade);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        // 偶数条の先端にくっきりした星（縁取り付きで明床でも映える）
        if (i % 2 === 0 && fade > 0.12) {
          const sr = Math.max(4.5, CS * 0.21 * (0.55 + 0.45 * fade));
          ctx.globalAlpha = Math.min(1, fade * 1.25);
          ctx.fillStyle = isGold ? '#ffcf33' : b.col;
          ctx.strokeStyle = isGold ? '#b86b00' : dark;
          ctx.lineWidth = Math.max(bright && !isGold ? 1.8 : 1.2, CS * (bright && !isGold ? 0.065 : 0.045));
          drawStar(x1, y1, sr);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
      // 内側の金色火花ドットリング
      const rInner = maxR * (0.14 + 0.54 * ease);
      ctx.fillStyle = `rgba(255,196,24,${(0.92 * fade).toFixed(3)})`;
      for (let i = 0; i < 8; i++) {
        const a = b.seed + 0.28 + (i * Math.PI) / 4;
        ctx.beginPath(); ctx.arc(bx + Math.cos(a) * rInner, by + Math.sin(a) * rInner, Math.max(2.2, CS * 0.095 * fade), 0, Math.PI * 2); ctx.fill();
      }
      // 華やかな外周光輪（明色は濃縁取り追加）
      if (bright) {
        ctx.strokeStyle = `rgba(${dRgb[0]},${dRgb[1]},${dRgb[2]},${(0.70 * fade).toFixed(3)})`;
        ctx.lineWidth = Math.max(4, CS * 0.15 * fade);
        ctx.beginPath(); ctx.arc(bx, by, rHead * 0.92, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.72 * fade).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, CS * 0.09 * fade);
      ctx.beginPath(); ctx.arc(bx, by, rHead * 0.92, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.restore();
}
// 2026-12-22 Ver.0.2.4 第三弾:電脳花火玉の共通SVG素材（推し色別オフスクリーンキャッシュ）と動的発光・火花描画
const CYBER_FW_META = Object.freeze({ size: 128, cx: 64, cy: 72, r: 42, tipX: 72, tipY: 16 });
const CYBER_FW_CACHE = new Map();
function buildCyberFireworkSvg(accent) {
  const light = shade(accent, 0.55), dark = shade(accent, -0.45);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">` +
    `<defs>` +
      `<radialGradient id="b" cx="38%" cy="30%" r="68%">` +
        `<stop offset="0%" stop-color="#485c8c"/><stop offset="48%" stop-color="#1e2a4a"/><stop offset="100%" stop-color="#0d1428"/>` +
      `</radialGradient>` +
      `<linearGradient id="c" x1="0" y1="0" x2="1" y2="0">` +
        `<stop offset="0%" stop-color="#283558"/><stop offset="50%" stop-color="#5a6f9e"/><stop offset="100%" stop-color="#1b2540"/>` +
      `</linearGradient>` +
      `<clipPath id="cl"><circle cx="64" cy="72" r="41"/></clipPath>` +
    `</defs>` +
    `<path d="M64 26 Q66 19 72 16" fill="none" stroke="#182038" stroke-width="6.5" stroke-linecap="round"/>` +
    `<path d="M64 26 Q66 19 72 16" fill="none" stroke="#efe2c4" stroke-width="3.2" stroke-linecap="round"/>` +
    `<path d="M51 34 L54 25 Q64 22 74 25 L77 34 Z" fill="url(#c)" stroke="#e9f0ff" stroke-width="3.4" stroke-linejoin="round"/>` +
    `<circle cx="64" cy="72" r="42" fill="url(#b)" stroke="#e9f0ff" stroke-width="4.2"/>` +
    `<g clip-path="url(#cl)">` +
      `<path d="M40 34 Q48 52 46 72 Q48 92 40 110 M88 34 Q80 52 82 72 Q80 92 88 110" fill="none" stroke="rgba(8,14,30,.72)" stroke-width="2.4"/>` +
      `<ellipse cx="52" cy="49" rx="18" ry="8" transform="rotate(-20 52 49)" fill="rgba(190,215,255,.16)"/>` +
      `<rect x="18" y="64" width="92" height="16" fill="#0d1428"/>` +
      `<rect x="18" y="67.2" width="92" height="9.6" fill="${accent}"/>` +
      `<rect x="18" y="70.2" width="92" height="3.6" fill="${light}"/>` +
    `</g>` +
    `<circle cx="64" cy="72" r="21" fill="#0d1428"/>` +
    `<circle cx="64" cy="72" r="18.2" fill="#18223d" stroke="${accent}" stroke-width="4.4"/>` +
    `<circle cx="64" cy="72" r="15.8" fill="none" stroke="${dark}" stroke-width="1.5"/>` +
    `<polygon points="64,57.5 68.1,66.2 77.6,67.4 70.6,73.9 72.4,83.3 64,78.7 55.6,83.3 57.4,73.9 50.4,67.4 59.9,66.2" fill="${accent}" stroke="${light}" stroke-width="1.4" stroke-linejoin="round"/>` +
    `<polygon points="64,62.5 66.2,67.3 71.4,67.9 67.6,71.5 68.6,76.6 64,74.1 59.4,76.6 60.4,71.5 56.6,67.9 61.8,67.3" fill="${light}"/>` +
  `</svg>`;
}
function getCyberFireworkSprite(accent) {
  let e = CYBER_FW_CACHE.get(accent);
  if (e) return e.ready ? e.canvas : null;
  e = { canvas: null, ready: false };
  CYBER_FW_CACHE.set(accent, e);
  try {
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = cv.height = CYBER_FW_META.size;
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0, CYBER_FW_META.size, CYBER_FW_META.size);
      e.canvas = cv; e.ready = true;
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(buildCyberFireworkSvg(accent));
  } catch (_) {}
  return null;
}
// 2026-12-22 Ver.0.2.4 第五弾:新CRAC本体＋動的発光・火花の共通描画（設置・転がし・溜め転がしで共用）
function drawCyberFireworkBody(c, accent, cx, cy, r, k, t, seed = 0, rot = 0, forceUrgent = false, sty = null) {
  const accentLight = shade(accent, 0.58);
  const rgb = hexRgb(accent);
  const M = CYBER_FW_META, sc = r / M.r;
  const isCalm = typeof calm === 'function' && calm();
  const urgent = forceUrgent || k >= 0.78;
  const near = k >= 0.50 || urgent;
  const blink = isCalm ? (0.45 + 0.55 * k) : (0.5 + 0.5 * Math.sin(t * (urgent ? 30 : 12) + seed * 1.9));

  const spr = getCyberFireworkSprite(accent);
  c.save();
  c.translate(cx, cy);
  if (rot) c.rotate(rot);
  if (spr) {
    c.drawImage(spr, -M.cx * sc, -M.cy * sc, M.size * sc, M.size * sc);
  } else {
    c.fillStyle = '#1e2a4a'; c.strokeStyle = '#e9f0ff'; c.lineWidth = 2;
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = accent; c.beginPath(); c.arc(0, 0, r * 0.44, 0, Math.PI * 2); c.fill();
  }

  // 動的発光・起爆接近点滅（SVG本体と分離。加算合成で軽量に表現）
  if (near) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    const glowA = urgent ? (0.34 + 0.42 * blink) : (0.14 + (k - 0.50) * 0.65 * (0.6 + 0.4 * blink));
    c.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${glowA.toFixed(3)})`;
    c.beginPath(); c.arc(0, 0, r * (urgent ? 0.68 : 0.54), 0, Math.PI * 2); c.fill();
    c.fillRect(-r * 0.95, -r * 0.14, r * 1.9, r * 0.28);
    if (urgent) {
      c.fillStyle = `rgba(255,255,255,${(0.32 + 0.48 * blink).toFixed(3)})`;
      c.beginPath(); c.arc(0, 0, r * (0.28 + 0.14 * blink), 0, Math.PI * 2); c.fill();
      c.strokeStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.45 + 0.45 * blink).toFixed(3)})`;
      c.lineWidth = Math.max(1.6, r * 0.11);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + t * 2.2 + seed;
        c.beginPath();
        c.moveTo(Math.cos(a) * r * 0.88, Math.sin(a) * r * 0.88);
        c.lineTo(Math.cos(a) * r * (1.28 + 0.22 * blink), Math.sin(a) * r * (1.28 + 0.22 * blink));
        c.stroke();
      }
    }
    c.restore();
  }

  // 上部導火線先端の動的火花（推し色＋白芯。起爆接近で拡大・高頻度化）
  const sx = (M.tipX - M.cx) * sc, sy = (M.tipY - M.cy) * sc;
  const sparkR = r * (0.26 + k * 0.30) * (0.82 + 0.28 * blink);
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.55 + 0.35 * k).toFixed(3)})`;
  c.beginPath(); c.arc(sx, sy, sparkR * 0.9, 0, Math.PI * 2); c.fill();
  c.strokeStyle = accentLight;
  c.lineWidth = Math.max(1.2, r * 0.08);
  const rays = urgent ? 7 : 5;
  for (let i = 0; i < rays; i++) {
    const a = (i * Math.PI * 2) / rays + t * 7.5 + seed * 1.3;
    const len = sparkR * (0.85 + 0.45 * Math.abs(Math.sin(t * 17 + i * 2.1 + seed)));
    c.beginPath(); c.moveTo(sx, sy); c.lineTo(sx + Math.cos(a) * len, sy + Math.sin(a) * len); c.stroke();
  }
  c.fillStyle = '#ffffff';
  c.beginPath(); c.arc(sx, sy, Math.max(1.8, sparkR * 0.36), 0, Math.PI * 2); c.fill();
  c.restore();
  c.restore();
  if (sty && sty.glyph) drawCracGlyph(c, sty, cx, cy, r);
}
/* ===== 2026-12-30 爆発範囲の文字(data/char_look.js。キャラクター管理ツールの「視認性設定」)。見た目だけで、範囲・判定・得点・乱数には触れない =====
   2026-12-29 の新人従業員専用の「従」(js/game/tutorial.js)を、どのキャラでも使える設定に移したもの */
const GLYPH_SPR = new Map(); // 文字・色・大きさ → 1 マス分の絵。毎フレーム文字を描かずに、この絵を置く
if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => GLYPH_SPR.clear()); // 追加のフォントが届いたら作り直す
const glyphFont = px => `900 ${px}px ${canvasFontFamily || 'system-ui, sans-serif'}`;
function glyphSprite(ch, ink, size) {
  const key = ch + '|' + ink + '|' + size; let s = GLYPH_SPR.get(key); if (s) return s;
  if (GLYPH_SPR.size > 60) GLYPH_SPR.clear(); // 画面の大きさ・表示範囲が変わり続けたときの歯止め
  const n = size < 60 ? size * 4 : size; // 小さい字は寸法が 1 画素ほどずれて縁が切れるので、4 倍で描いて縮める
  s = document.createElement('canvas'); s.width = s.height = n; const g = s.getContext('2d'), line = n * .13, room = n * Math.min(.96, 1 - 1.4 / size) - line; // マスの中に、縁まで収める(隣のマスとの間を、できあがりで片側 0.7 画素以上あける)
  g.textBaseline = 'alphabetic'; g.lineJoin = 'round'; let px = n * .86; g.font = glyphFont(px);
  let m = g.measureText(ch), w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  const k = Math.min(1, room / Math.max(w, h, 1)); if (k < 1) { px *= k; g.font = glyphFont(px); m = g.measureText(ch); w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight; h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent; }
  const x = (n - w) / 2 + m.actualBoundingBoxLeft, y = (n - h) / 2 + m.actualBoundingBoxAscent;
  g.strokeStyle = '#fff'; g.lineWidth = line; g.strokeText(ch, x, y); g.fillStyle = ink; g.fillText(ch, x, y);
  if (n !== size) { const b = document.createElement('canvas'); b.width = b.height = size; const q = b.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(s, 0, 0, size, size); s = b; }
  GLYPH_SPR.set(key, s); return s;
}
// 予告範囲の中に、CRAC から見て斜めにつながる 1 マスおきに置く(斜め十字のくり返し)。1 マスに 1 文字で、マスからはみ出さない。
// 範囲が重なったマスは、先に弾ける CRAC の文字だけにする(文字どうしは重ならない)。塗り・枠より上、キャラクター・CRAC より下
function drawWarnGlyphs(st) {
  const list = st.fws.filter(f => STYLE[f.owner] && STYLE[f.owner].glyph); if (!list.length) return;
  if (list.length > 1) list.sort((a, b) => fwRemain(st, a) - fwRemain(st, b) || a.id - b.id);
  const N = st.N, n = Math.max(8, Math.round(CS * DPR)), used = new Set(), x0 = cam.x - 1, y0 = cam.y - 1, x1 = cam.x + VIEW, y1 = cam.y + VIEW;
  ctx.save(); ctx.globalAlpha = .92;
  for (const f of list) {
    const s = STYLE[f.owner], img = glyphSprite(s.glyph, s.glyphInk, n);
    for (const c of f.cells) {
      if (used.has(c.i)) continue; used.add(c.i);
      const x = c.i % N, y = c.i / N | 0, dx = x - f.cx, dy = y - f.cy;
      if ((dx + dy) & 1 || !dx && !dy || x < x0 || y < y0 || x > x1 || y > y1) continue;
      ctx.drawImage(img, x * CS, y * CS, CS, CS);
    }
  }
  ctx.restore();
}
// CRAC 本体(置いた・転がる・ためている間の手元)に付ける札。転がっても字は回さない
function drawCracGlyph(c, sty, cx, cy, r) {
  const s = r * .62; c.save(); c.globalAlpha = 1; c.fillStyle = '#fff'; c.strokeStyle = '#172031'; c.lineWidth = Math.max(1.2, r * .09); c.beginPath(); c.roundRect(cx - s, cy - s, s * 2, s * 2, s * .4); c.fill(); c.stroke();
  c.font = glyphFont(Math.round(s * 1.6)); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = sty.glyphInk; c.fillText(sty.glyph, cx, cy + s * .06); c.restore();
}
function drawCyberFirework(c, f, fSty, cx, cy, r, k, t) {
  const accent = fSty.main || fSty.fwFill || '#00f0ff';
  const rgb = hexRgb(accent);
  const urgent = k >= 0.78 || f.chainAt !== Infinity;

  // 誘爆待ちオーラ（既存維持）
  if (f.chainAt !== Infinity) {
    c.fillStyle = 'rgba(255,243,160,.62)';
    c.beginPath(); c.arc(cx, cy, r * 1.65, 0, Math.PI * 2); c.fill();
  }

  // 控えめな足元影＋極薄い発光（キャラのくっきりした足元識別リングと混同させない）
  const fy = cy + r * 0.96;
  c.fillStyle = 'rgba(6,10,22,.34)';
  c.beginPath(); c.ellipse(cx, fy, r * 0.92, r * 0.30, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(0.10 + k * 0.14).toFixed(3)})`;
  c.beginPath(); c.ellipse(cx, fy, r * 1.05, r * 0.36, 0, 0, Math.PI * 2); c.fill();

  // SVG 本体＋動的発光・火花（共通関数を呼び出し）
  const rot = f.roll ? f.t * f.roll.speed * 3.2 : 0;
  drawCyberFireworkBody(c, accent, cx, cy, r, k, t, f.id, rot, f.chainAt !== Infinity, fSty);

  // 特殊状態の識別（既存仕様維持：リモコン枠＆アンテナ、残り時間リング、範囲+1 ブースト）
  if (f.remote) {
    c.save();
    c.strokeStyle = '#fff5b0'; c.lineWidth = Math.max(2, CS * .07);
    c.strokeRect(cx - r * 1.2, cy - r * 1.2, r * 2.4, r * 2.4);
    c.beginPath(); c.moveTo(cx, cy - r * 1.2); c.lineTo(cx + r * .8, cy - r * 2); c.stroke();
    c.fillStyle = '#fff5b0'; c.beginPath(); c.arc(cx + r * .8, cy - r * 2, CS * .07, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  c.strokeStyle = urgent ? '#ff4d4f' : '#d9480f'; c.lineWidth = 2.6;
  c.beginPath(); c.arc(cx, cy, r + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - k)); c.stroke();
  if (f.boost) { // v0.38 2-2 P03 の当たり:金の輪と、右上に金の星(「+1」の目印)
    c.strokeStyle = '#f59f00'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, r + 8, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#ffd43b'; c.strokeStyle = '#7a4a00'; c.lineWidth = 1.5; drawStar(cx + r * .9, cy - r * .9, Math.max(5, CS * .2)); c.stroke();
  }
}
/* v0.17 アイテムの絵(仮):時間で出る予告=点滅する点線の枠と残り秒、出ているアイテム=「?」の箱(消える3秒前から点滅) */
function drawItems(st, t) {
  const N = st.N;
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (st.itemWarn) {
    const w = st.itemWarn, x = (w.i % N) * CS, y = ((w.i / N) | 0) * CS, rem = Math.max(0, w.at - st.t);
    if (Math.floor(t * 6) % 2 === 0) { ctx.strokeStyle = '#ffb300'; ctx.lineWidth = Math.max(2, CS * .1); ctx.setLineDash([CS * .2, CS * .12]); ctx.strokeRect(x + 2, y + 2, CS - 4, CS - 4); ctx.setLineDash([]); }
    ctx.fillStyle = 'rgba(168,107,0,.9)'; ctx.font = `800 ${Math.round(CS * .45)}px ${canvasFontFamily || 'system-ui, sans-serif'}`; ctx.fillText(String(Math.ceil(rem)), x + CS / 2, y + CS / 2);
  }
  for (const it of st.items) {
    if(st.practice&&it.practicePad!==undefined){
      const x=(it.x+.1)*CS,y=(it.y+.1)*CS,s=CS*.8;
      if(itemIconReady(it.kind))drawItemIcon(it.kind,x,y,s);
      else{ctx.fillStyle='#f0b34a';ctx.fillRect(x,y,s,s);ctx.fillStyle='#283446';ctx.font=`700 ${Math.max(9,CS*.3)}px ${canvasFontFamily||'system-ui'}`;ctx.fillText(ITEMS[it.kind].short,(it.x+.5)*CS,(it.y+.5)*CS);}
      continue;
    }
    if (it.until - st.t < 3 && Math.floor(t * 8) % 2) continue;
    if (itemIconReady(it.kind)) { // 出現時に確定した種類のアイコンを表示。少し宙に浮いて、ゆっくり上下にぷかぷか揺れる
      const s = CS * .8, bob = (Math.sin(t * 2.6 + it.id * 1.7) + 1) / 2, lift = CS * (.05 + .08 * bob), cx = (it.x + .5) * CS, fy = it.y * CS + CS * .9;
      ctx.fillStyle = `rgba(0,0,0,${.24 - .1 * bob})`; ctx.beginPath(); ctx.ellipse(cx, fy, CS * (.32 - .06 * bob), CS * (.09 - .02 * bob), 0, 0, Math.PI * 2); ctx.fill();
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      drawItemIcon(it.kind, cx - s / 2, fy - CS * .04 - lift - s, s);
      continue;
    }
    const m = CS * .14, x = it.x * CS, y = it.y * CS + Math.sin(t * 4 + it.id) * CS * .05; // 絵が読めないときは短縮名を表示
    ctx.fillStyle = 'rgba(0,0,0,.18)'; ctx.fillRect(x + m, it.y * CS + CS - m, CS - 2 * m, CS * .08);
    ctx.fillStyle = '#ffcf3f'; ctx.strokeStyle = '#a86b00'; ctx.lineWidth = Math.max(1.5, CS * .07);
    ctx.fillRect(x + m, y + m, CS - 2 * m, CS - 2 * m); ctx.strokeRect(x + m, y + m, CS - 2 * m, CS - 2 * m);
    ctx.fillStyle = '#5a3a00'; ctx.font = `900 ${Math.round(CS * .34)}px ${canvasFontFamily || 'system-ui, sans-serif'}`; ctx.fillText((ITEMS[it.kind] && ITEMS[it.kind].short) || '?', x + CS / 2, y + CS / 2 + 1);
  }
  ctx.restore();
}
/* ===== 2026-12-22 共通UIアイコンSVGヘルパー(index.html の #tcIconSprite を参照) ===== */
function tcIconHtml(name, cls = '') {
  return `<svg class="tc-ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true"><use href="#tc-ic-${name}"/></svg>`;
}
/* ===== v0.28 外部素材の参照先(すべて相対パス。読み込み失敗時もゲームを止めない) =====
   今後の 60秒・120秒対戦 BGM、タイトル BGM、カウントダウン画像、効果音などの追加に備えて種類別に整理する */
const ASSETS = {
  ui: {
    titleLogo: 'assets/ui/title_logo.webp', // 旧ロゴ(素材は残す。2026-12-17 第三弾からサントラのジャケットにも使っていない)
    soundtrackCover: 'assets/ui/title_logo_v2.webp', // 2026-12-17 第三弾:サントラの共通ジャケット(新ロゴ。タイトルと同じ素材)
    selectTitle: 'assets/ui/select_character.png',
    // 2026-12-20 Ver.0.2.0 おまかせの画像(原本 assets/characters/source/omakase_original.webp、生成は tools/build_omakase_assets.py)。
    // キャラクター選択の一覧のタイル(icon)と、おまかせを選んでいる参加者カード・選択の詳細の全身(front)。キャラクターの登録(characters)には入れない
    omakase: { front: 'assets/characters/omakase_front.webp', icon: 'assets/characters/omakase_icon.webp' },
    countdown: {
      3: 'assets/ui/cd_3.webp',
      2: 'assets/ui/cd_2.webp',
      1: 'assets/ui/cd_1.webp',
      // 第五弾: READY は現行維持、開始・終了画像は旧デザイン(cd_start・cd_finish)を復刻。第三工程で WebP 化
      ready: 'assets/ui/fx_ready.webp',
      start: 'assets/ui/cd_start.webp',
      finish: 'assets/ui/cd_finish.webp',
    },
    awards: {
      ko: 'assets/ui/award_ko.webp',
      survivor: 'assets/ui/award_survivor.webp',
      chain: 'assets/ui/award_chain.webp',
    },
    hurryUp: null, // 第五弾: シャッター部分の HURRY UP 文字表示を廃止
  },
  items: {
    speed: 'assets/items/speed.webp',
    radius: 'assets/items/radius.webp',
    barrier: 'assets/items/noLock.webp',
    pushSpeed: 'assets/items/pushSpeed.webp',
    remote: 'assets/items/remote.webp',
    minimap: 'assets/items/minimap.webp',
    float: 'assets/items/float.png',
    walkPaint: 'assets/items/walkPaint.png',
    kick: 'assets/items/kick.png',
    mystery: 'assets/items/mystery.webp',
  },
  fontLicenses: {
    biz: 'assets/fonts/BIZ_UDGothic-OFL.txt',
  },
  bgm: {
    // 画面別 BGM(ループ)と対戦 BGM 9 曲(シャッフル・非ループ)
    // 2026-12-17 タイトルBGM(OP)を本人提供の「Tric Crac」へ変更。旧OP曲 op.mp3 は消さず opClassic としてサントラに残す
    op: 'assets/bgm/op_tric_crac.mp3',
    opClassic: 'assets/bgm/op.mp3',
    select: 'assets/bgm/select.mp3',
    result: 'assets/bgm/result.mp3',
    battle: 'assets/bgm/battle.mp3',
    battleList: [
      { id: 'festival', name: 'Festival Showdown', url: 'assets/bgm/battle.mp3' },
      { id: 'victoryRiff', name: 'Victory Riff', url: 'assets/bgm/battle_victory_riff.mp3' },
      { id: 'dokkan', name: 'ドッカーン！ヘイ！', url: 'assets/bgm/battle_dokkan.mp3' },
      { id: 'fireworksFinale', name: 'fireworks finale', url: 'assets/bgm/battle_fireworks_finale.mp3' },
      { id: 'pixelShowdown', name: 'Pixel Showdown', url: 'assets/bgm/battle_pixel_showdown.mp3' },
      { id: 'mechanicalResolve', name: 'Mechanical Resolve', url: 'assets/bgm/battle_mechanical_resolve.mp3' },
      { id: 'finalConsecration', name: 'The Final Consecration', url: 'assets/bgm/battle_final_consecration.mp3' },
      { id: 'denpaBattleRoyale', name: 'Denpa Battle Royale', url: 'assets/bgm/battle_denpa_battle_royale.mp3' },
      { id: 'crystallineAssault', name: 'Crystalline Assault', url: 'assets/bgm/battle_crystalline_assault.mp3' },
    ],
    battle60: null,
    battle120: null,
  },
  se: {
    // リザルト勝敗ジングル・あそぶ専用SE・歓声(第五弾追加修正: se_button_push.mp3 / ambience.mp3 の使用を廃止。物理削除は未実施)
    // 2026-12-14 ambience.mp3 をロケ地紹介の間だけ再使用(試合中は鳴らさない。js/game/stage_intro.js)
    introAmbience: 'assets/se/ambience.mp3',
    jingleWin: 'assets/se/jingle_win.mp3',
    jingleLose: 'assets/se/jingle_lose.mp3',
    jingleDraw: 'assets/se/jingle_draw.mp3',
    gameStart: 'assets/se/se_game_start.mp3',
    burst: 'assets/se/se_burst.mp3',
    crowd: {
      small: [
        'assets/se/crowd_small_1.mp3',
        'assets/se/crowd_small_2.mp3',
        'assets/se/crowd_small_3.mp3',
        'assets/se/crowd_small_4.mp3',
      ],
      large: [
        'assets/se/crowd_large_1.mp3',
        'assets/se/crowd_large_2.mp3',
        'assets/se/crowd_large_3.mp3',
        'assets/se/crowd_large_4.mp3',
      ],
      frenzy: 'assets/se/crowd_frenzy.mp3',
      applause: 'assets/se/crowd_applause.mp3',
    },
    // シャッター完全閉鎖時の効果音(未設定時は無音で正常動作)
    shutterClose: null,
  },
  voice: {
    // 第五弾: 日本語女性アナウンスに一本化(旧 Kenney 男女・旧 assets/voice/countdown_*.mp3 への参照は廃止。物理削除は未実施)
    play_start: 'assets/voice/ja/play_start.mp3',
    play_rule: 'assets/voice/ja/play_rule.mp3',
    ready: 'assets/voice/ja/ready.mp3',
    3: 'assets/voice/ja/countdown_3.mp3',
    2: 'assets/voice/ja/countdown_2.mp3',
    1: 'assets/voice/ja/countdown_1.mp3',
    go: 'assets/voice/ja/countdown_start.mp3',
    hurry_up: 'assets/voice/ja/hurry_up.mp3',
    finish: 'assets/voice/ja/finish.mp3',
    down_other: 'assets/voice/ja/down_other.mp3',
    // キャラクター別ダウン音声(ID → 音声の一覧。複数あれば毎回どれか1つを流す)。登録は data/char_voice.js にあり、キャラクター管理ツールで直す(2026-12-25)
    downByChar: Object.fromEntries(Object.entries(charTuneData('voice')).map(([id, v]) => [id, charVoiceFiles(v)])),
    downRates: Object.fromEntries(Object.entries(charTuneData('voice')).map(([id, v]) => [id, charVoiceRates(v)])), // ID → 一覧と同じ並びの発生確率(%)。null＝均等(2026-12-26)
    // 2026-12-14 ロケ地紹介の男性実況(ステージID → 音声。事務所の大小は共用)
    location: {
      office_small: 'assets/voice/ja/location_office.mp3',
      office_large: 'assets/voice/ja/location_office.mp3',
      park: 'assets/voice/ja/location_park.mp3',
      cafe: 'assets/voice/ja/location_cafe.mp3',
      hall: 'assets/voice/ja/location_hall.mp3',
      house: 'assets/voice/ja/location_house.mp3',
    },
  },
  characters: {
    // v0.34 4方向ドット絵実装用素材(原本 assets/characters/source/ は開発用で公開対象外)
    // 2026-12-14 グラフィック刷新試作第一弾：2頭身デフォルメ画像（原本 source/chieri_v2_original.png、生成は tools/build_char_assets_chieri_v2.ps1）。
    // 旧ドット絵へ戻すときは chieri_v2_ を chieri_ に戻し、board.js の CHAR_VISUAL.cherry.anchors と カットインの目元(2026-12-17 から data/char_cutin.js。管理ツールで調整) も戻す（旧ファイルは保全）
    // 2026-12-15 ちえり再調整：頭身を調整した2頭身画像(chieri_v3_*。原本 source/chieri_v3_original.png、生成は tools/build_char_assets_chieri_v3.ps1)へ差し替え。
    // 第一弾の chieri_v2_* は残してある。戻すときは下の5行の chieri_v3_ を chieri_v2_ に戻し、board.js の anchors と カットインの目元(2026-12-17 から data/char_cutin.js。管理ツールで調整) も旧値(コメント)に戻す
    // 2026-12-25 開発者提供の再作成画像(chieri_v4_*。左右とも専用の絵で反転なし。生成は tools/build_dev_char_assets.ps1、値は docs/assets.md)へ差し替え。chieri_v3_* は残してある
    cherry: {
      front: 'assets/characters/chieri_v4_front.webp',
      back: 'assets/characters/chieri_v4_back.webp',
      right: 'assets/characters/chieri_v4_right.webp',
      left: 'assets/characters/chieri_v4_left.webp',
      icon: 'assets/characters/chieri_v4_icon.webp',
    },
    // 2026-12-15 グラフィック刷新試作第三弾：神楽すずを2頭身試作画像(suzu_v2_*。原本 assets/characters/source/suzu_v2_original.png、生成は tools/build_char_assets_suzu_v2.ps1)へ差し替え。
    // 旧ドット絵(suzu_*.png)は残してある。戻すときは下の5行の suzu_v3_ を suzu_ に戻し、board.js の CHAR_VISUAL.lemon.anchors も旧値(コメント)に戻す
    // 2026-12-16 神楽すずの画像を差し替え(suzu_v3_*。原本 assets/characters/source/suzu_v3_original.png、生成は tools/build_char_assets_suzu_v3.ps1)。
    // 第三弾の suzu_v2_*.png は残してある。戻すときは下の5行の suzu_v3_ を suzu_v2_ に戻し、board.js の CHAR_VISUAL.lemon.anchors も第三弾の値(コメント)に戻す
    lemon: {
      front: 'assets/characters/suzu_v3_front.webp',
      back: 'assets/characters/suzu_v3_back.webp',
      right: 'assets/characters/suzu_v3_right.webp',
      left: 'assets/characters/suzu_v3_left.webp',
      icon: 'assets/characters/suzu_v3_icon.webp',
    },
    // 2026-12-15 グラフィック刷新試作第四弾：ヤマトイオリを2頭身試作画像(iori_v2_*。原本 assets/characters/source/iori_v2_original.png、生成は tools/build_char_assets_iori_v2.ps1)へ差し替え。
    // 旧ドット絵(iori_*.png)は残してある。戻すときは下の5行の iori_v2_ を iori_ に戻し、board.js の CHAR_VISUAL.mushroom.anchors と カットインの目元(2026-12-17 から data/char_cutin.js。管理ツールで調整) も戻す
    mushroom: {
      front: 'assets/characters/iori_v2_front.webp',
      back: 'assets/characters/iori_v2_back.webp',
      right: 'assets/characters/iori_v2_right.webp',
      left: 'assets/characters/iori_v2_left.webp',
      icon: 'assets/characters/iori_v2_icon.webp',
    },
    // 2026-12-14 グラフィック刷新試作第二弾：カルロ・ピノを2頭身試作画像(pino_v2_*。原本 assets/characters/source/pino_v2_*_original.png、生成は tools/build_char_assets_pino_v2.ps1)へ差し替え。
    // 旧画像(pino_*.png)は残してある。戻すときは下の5行の pino_v2_ を pino_ に戻し、board.js の CHAR_VISUAL.ant.anchors も旧値(コメント)に戻す
    ant: {
      front: 'assets/characters/pino_v2_front.webp',
      back: 'assets/characters/pino_v2_back.webp',
      right: 'assets/characters/pino_v2_right.webp',
      left: 'assets/characters/pino_v2_left.webp',
      icon: 'assets/characters/pino_v2_icon.webp',
    },
    // 2026-12-14 電脳少女シロ(原本 assets/characters/source/shiro_original.webp。生成は tools/build_char_assets_shiro.ps1)
    // 2026-12-15 グラフィック刷新試作第五弾：2頭身試作画像(shiro_v3_*。原本 assets/characters/source/shiro_v3_original.png、生成は tools/build_char_assets_shiro_v3.ps1)へ差し替え。
    // 差し替え前の画像(shiro_*.png。原本 source/shiro_v2_original.webp)は残してある。戻すときは下の5行の shiro_v3_ を shiro_ に戻し、board.js の CHAR_VISUAL.shiro.anchors と カットインの目元(2026-12-17 から data/char_cutin.js。管理ツールで調整) も旧値(コメント)に戻す
    // 2026-12-25 開発者提供の再作成画像(shiro_v4_*。髪留め・左右の衣装を修正。生成は tools/build_dev_char_assets.ps1、値は docs/assets.md)へ差し替え。shiro_v3_* は残してある
    shiro: {
      front: 'assets/characters/shiro_v4_front.webp',
      back: 'assets/characters/shiro_v4_back.webp',
      right: 'assets/characters/shiro_v4_right.webp',
      left: 'assets/characters/shiro_v4_left.webp',
      icon: 'assets/characters/shiro_v4_icon.webp',
    },
    // 2026-12-15 6人目 ばあちゃる(原本 assets/characters/source/ubiba_original.png、生成は tools/build_char_assets_ubiba.ps1)
    ubiba: {
      front: 'assets/characters/ubiba_front.webp',
      back: 'assets/characters/ubiba_back.webp',
      right: 'assets/characters/ubiba_right.webp',
      left: 'assets/characters/ubiba_left.webp',
      icon: 'assets/characters/ubiba_icon.webp',
    },
    // 2026-12-15 7人目 もこ田めめめ(原本 assets/characters/source/mememe_original.png、生成は tools/build_char_assets_mememe.ps1)
    mememe: {
      front: 'assets/characters/mememe_front.webp',
      back: 'assets/characters/mememe_back.webp',
      right: 'assets/characters/mememe_right.webp',
      left: 'assets/characters/mememe_left.webp',
      icon: 'assets/characters/mememe_icon.webp',
    },
    // 2026-12-27 8〜10人目(開発限定から正式キャラへ。生成は tools/build_dev_char_assets.ps1)。予備の顔アイコン画像(icon)は無い(正面画像が読めないときは推しマークで出る)
    miriri: {
      front: 'assets/characters/miriri_front.webp',
      back: 'assets/characters/miriri_back.webp',
      right: 'assets/characters/miriri_right.webp',
      left: 'assets/characters/miriri_left.webp',
    },
    rikumu: {
      front: 'assets/characters/rikumu_front.webp',
      back: 'assets/characters/rikumu_back.webp',
      right: 'assets/characters/rikumu_right.webp',
      left: 'assets/characters/rikumu_left.webp',
    },
    ruru: {
      front: 'assets/characters/ruru_front.webp',
      back: 'assets/characters/ruru_back.webp',
      right: 'assets/characters/ruru_right.webp',
      left: 'assets/characters/ruru_left.webp',
    },
    // 2026-12-30 11〜16人目(ぶいぱい1期生。開発限定から正式キャラへ)。予備の顔アイコン画像(icon)は無い
    setsuna: {
      front: 'assets/characters/setsuna_v3_front.webp',
      back: 'assets/characters/setsuna_v3_back.webp',
      right: 'assets/characters/setsuna_v3_right.webp',
      left: 'assets/characters/setsuna_v3_left.webp',
    },
    maru: {
      front: 'assets/characters/maru_front.webp',
      back: 'assets/characters/maru_back.webp',
      right: 'assets/characters/maru_right.webp',
      left: 'assets/characters/maru_left.webp',
    },
    pane: {
      front: 'assets/characters/pane_front.webp',
      back: 'assets/characters/pane_back.webp',
      right: 'assets/characters/pane_right.webp',
      left: 'assets/characters/pane_left.webp',
    },
    misaki: {
      front: 'assets/characters/misaki_front.webp',
      back: 'assets/characters/misaki_back.webp',
      right: 'assets/characters/misaki_right.webp',
      left: 'assets/characters/misaki_left.webp',
    },
    pick: {
      front: 'assets/characters/pick_front.webp',
      back: 'assets/characters/pick_back.webp',
      right: 'assets/characters/pick_right.webp',
      left: 'assets/characters/pick_left.webp',
    },
    chihaya: {
      front: 'assets/characters/chihaya_front.webp',
      back: 'assets/characters/chihaya_back.webp',
      right: 'assets/characters/chihaya_right.webp',
      left: 'assets/characters/chihaya_left.webp',
    },
    // 2026-12-30 新人従業員(解放キャラ。会話用の顔・全身は js/game/tutorial.js の TUTORIAL_ASSETS)
    staff_newbie: {
      front: 'assets/characters/staff_newbie_front.webp',
      back: 'assets/characters/staff_newbie_back.webp',
      right: 'assets/characters/staff_newbie_right.webp',
      left: 'assets/characters/staff_newbie_left.webp',
    },
  },
};
preloadCharAssets();
// タイトルロゴ・キャラ選択見出し画像の読み込み失敗時はテキスト表示に切り替え、ゲームを止めない
(() => {
  const bindFallback = (sel, cls) => {
    const el = document.querySelector(sel);
    if (!el) return;
    const fb = () => { if (el.parentElement) el.parentElement.classList.add(cls); };
    el.addEventListener('error', fb);
    if (el.complete && !el.naturalWidth) fb();
  };
  bindFallback('#title .logoImg', 'noLogo');
  bindFallback('#selTitleImg', 'noImg');
})();
