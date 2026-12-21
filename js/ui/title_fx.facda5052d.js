// tric crac js/ui/title_fx.js — タイトル画面の動的演出(2026-12-17 UIデザイン統一 第一弾 追加改修。docs/title_ui1_fx_report.md)
'use strict';
/* 大会開幕前の高揚感の演出。背景画像・ロゴ・ボタンの位置と大きさは動かさない。
   ・常時:スポットライトの首振り(CSS)、観客席の光の明滅(Canvas)、「あそぶ」の穏やかな発光(CSS)
   ・間欠:花火(Canvas)、シアン・ピンクの光の帯(CSS の Web Animations)、床を流れる光(Canvas)
   ・動かすのはタイトル画面が見えているときだけ。タイトルを離れる・タブが隠れる・オプションを開く・動きを減らす設定のときは
     requestAnimationFrame・アニメーションを止め、粒を捨てる(タイマーは使わない。時刻は毎フレームの経過で数える)。
   ・二重に動かさない:動いている間は titleFxStart() を呼んでも何もしない(ループは 1 本だけ)。
   ・背景の写真の読み込み(起動完了後)を待ってから始める。読めないときも FX.waitBgMaxMs で打ち切って始める。
   強さ・頻度・速さは下の TITLE_FX だけで調整できる(CSS の値も start のときに変数で渡す)。 */
const TITLE_FX = {
  fps: 30,                 // Canvas の描き替えの上限(スマホの負荷を抑える)
  dprMax: 1.5,             // Canvas の解像度の上限(端末の倍率がこれより高くても抑える)
  fadeInMs: 900,           // 演出の層の出だしのフェード
  waitBgMaxMs: 5000,       // 背景の写真を待つ最長
  beams: { swingDeg: 6, periodS: 12, alpha: 0.12 },                 // スポットライト:振れ幅(片側)・1 往復の半分の秒数・明るさ
  crowd: { perPx: 1 / 7000, min: 14, max: 42, alpha: [0.35, 0.85], periodS: [1.4, 4.2], radius: [1, 2.1] }, // 観客席の光
  fireworks: { intervalS: [3.2, 6.5], doubleChance: 0.3, rocketS: 0.8, lifeS: [1.1, 1.7], alpha: 0.9, gravity: 26, drag: 0.985,
    trailS: 0.16, small: { count: 20, radius: [44, 64] }, big: { count: 34, radius: [72, 104] }, maxParticles: 180 }, // 花火(半径は短辺 800px 基準。trailS は筋の長さ)
  band: { intervalS: [8, 13], durationMs: 1500, alpha: 0.16 },      // 光の帯
  floor: { intervalS: [5, 9], durationS: 2.4, alpha: 0.42 },        // 床を流れる光
  halo: { periodS: 2.8, min: 0.28, max: 0.85 },                     // 「あそぶ」の発光
  firstS: { fireworks: 1.0, band: 4.5, floor: 2.4 },                // 始めてから最初に出るまで
  colors: ['#00F0FF', '#FF007F', '#FFB800', '#B98CFF', '#7FE9FF'],
};
// 背景画像の中の場所(画像の幅・高さに対する割合)。css/10_title.css の背景(縦:center top、横:center center、cover)と合わせる
const TITLE_FX_SCENE = {
  portrait: { w: 1080, h: 1920, pos: 'top', sky: [0.04, 0.07, 0.96, 0.40], floor: [0.735, 1.0],
    crowd: [[0.0, 0.55, 1.0, 0.70]],
    beams: [{ x: 0.16, y: 0.505, rot: -16, color: '0, 240, 255' }, { x: 0.84, y: 0.505, rot: 16, color: '255, 0, 127' }] },
  landscape: { w: 1920, h: 1080, pos: 'center', sky: [0.03, 0.03, 0.97, 0.34], floor: [0.80, 1.0],
    crowd: [[0.0, 0.40, 0.30, 0.74], [0.70, 0.40, 1.0, 0.74], [0.30, 0.48, 0.70, 0.62]],
    beams: [{ x: 0.14, y: 0.31, rot: -26, color: '0, 240, 255' }, { x: 0.86, y: 0.31, rot: 26, color: '255, 0, 127' }] },
};
const tfx = { on: false, raf: 0, last: 0, t: 0, frames: 0, starts: 0, stops: 0, began: false, waitFrom: 0,
  scene: null, map: null, ctx: null, w: 0, h: 0, dpr: 1, crowd: [], rockets: [], parts: [], pulses: [], next: {}, bandAnim: null, avoid: [] };
const tfxRand = (a, b) => a + Math.random() * (b - a);
const tfxPick = arr => arr[Math.floor(Math.random() * arr.length)];
const tfxReduced = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
function titleFxWanted() {
  const t = document.getElementById('title');
  return !!(t && t.style.display !== 'none' && phase === 'title' && !document.hidden && window.__tcBoot && window.__tcBoot.ready && !window.__tcBoot.opening
    && !(typeof settingsOpen === 'function' && settingsOpen()) && !tfxReduced());
}
function titleFxSync() { if (titleFxWanted()) titleFxStart(); else titleFxStop(); }
function tfxOrient() { return (window.matchMedia && matchMedia('(min-aspect-ratio: 1/1)').matches) ? 'landscape' : 'portrait'; }
// 背景の写真が届いたか。起動時は素材の取得が多く、記録の上限(既定 250 件)で getEntriesByName に残らないことがあるので、
// 読み込みの前から PerformanceObserver で受け取っておく
const tfxBgDone = { portrait: false, landscape: false };
function tfxBgLoaded(orient) {
  if (tfxBgDone[orient]) return true;
  const url = new URL('assets/ui/title_bg_' + orient + '.webp', document.baseURI).href;
  return (tfxBgDone[orient] = performance.getEntriesByName(url).some(e => e.responseEnd > 0));
}
try {
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) { const m = /title_bg_(portrait|landscape)\.webp/.exec(e.name); if (m) tfxBgDone[m[1]] = true; }
  }).observe({ type: 'resource' });
} catch (_) {}
// 画像の割合 → 画面の座標(cover の拡大と位置合わせ)
function tfxLayout() {
  const title = document.getElementById('title'), cv = title.querySelector('.tfxCanvas');
  const orient = tfxOrient(), sc = TITLE_FX_SCENE[orient];
  const w = window.innerWidth, h = window.innerHeight, s = Math.max(w / sc.w, h / sc.h), dw = sc.w * s, dh = sc.h * s;
  const ox = (w - dw) / 2, oy = sc.pos === 'top' ? 0 : (h - dh) / 2;
  tfx.scene = sc; tfx.map = { x: u => ox + u * dw, y: v => oy + v * dh, s, dw, dh };
  tfx.w = w; tfx.h = h; tfx.dpr = Math.min(window.devicePixelRatio || 1, TITLE_FX.dprMax);
  cv.width = Math.round(w * tfx.dpr); cv.height = Math.round(h * tfx.dpr);
  tfx.ctx = cv.getContext('2d'); tfx.ctx.setTransform(tfx.dpr, 0, 0, tfx.dpr, 0, 0);
  // スポットライト:絵の照明の位置から、床へ向けて吊るす
  const M = tfx.map;
  title.querySelectorAll('.tfxBeam').forEach((el, i) => {
    const b = sc.beams[i]; if (!b) { el.style.display = 'none'; return; }
    const len = Math.max(120, (sc.floor[0] - b.y) * dh * 1.35), bw = len * 0.55;
    el.style.display = ''; el.style.width = bw + 'px'; el.style.height = len + 'px';
    el.style.left = (M.x(b.x) - bw / 2) + 'px'; el.style.top = M.y(b.y) + 'px';
    el.style.setProperty('--tfx-rot', b.rot + 'deg'); el.style.setProperty('--tfx-rgb', b.color);
  });
  // 観客席の光(画面の広さに合わせて数を決める)
  const areas = sc.crowd.map(([x0, y0, x1, y1]) => [M.x(x0), M.y(y0), M.x(x1), M.y(y1)])
    .map(([x0, y0, x1, y1]) => [Math.max(0, x0), Math.max(0, y0), Math.min(w, x1), Math.min(h, y1)]).filter(([x0, y0, x1, y1]) => x1 - x0 > 8 && y1 - y0 > 8);
  const total = areas.reduce((a, [x0, y0, x1, y1]) => a + (x1 - x0) * (y1 - y0), 0), C = TITLE_FX.crowd;
  const n = Math.round(Math.min(C.max, Math.max(areas.length ? C.min : 0, total * C.perPx)));
  tfx.crowdAreas = areas; tfx.crowd = [];
  for (let i = 0; i < n; i++) tfx.crowd.push(tfxCrowdDot({}, true));
  // 花火を避ける場所(文字:注記・メニュー・SOUND・フッターの外側 12px)。ロゴは花火より上の層に描かれ、
  // 背景の絵でもロゴの周りに花火があるので、ロゴの後ろには開いてよい(スマホ縦はロゴが横幅いっぱいのため)
  tfx.avoid = [...title.querySelectorAll('.unofficial, .titleMenu, .titleAudio, .titleFoot')]
    .map(e => e.getBoundingClientRect()).filter(r => r.width > 0).map(r => [r.left - 12, r.top - 12, r.right + 12, r.bottom + 12]);
}
function tfxCrowdDot(d, initial) {
  const areas = tfx.crowdAreas || [], C = TITLE_FX.crowd;
  if (!areas.length) return d;
  const total = areas.reduce((a, [x0, y0, x1, y1]) => a + (x1 - x0) * (y1 - y0), 0);
  let r = Math.random() * total, A = areas[0];
  for (const a of areas) { r -= (a[2] - a[0]) * (a[3] - a[1]); if (r <= 0) { A = a; break; } }
  d.x = tfxRand(A[0], A[2]); d.y = tfxRand(A[1], A[3]); d.r = tfxRand(C.radius[0], C.radius[1]);
  d.max = tfxRand(C.alpha[0], C.alpha[1]); d.period = tfxRand(C.periodS[0], C.periodS[1]); d.color = tfxPick(TITLE_FX.colors);
  d.age = initial ? Math.random() * d.period : 0;
  return d;
}
function tfxFirework(big) {
  const sc = tfx.scene, M = tfx.map, F = TITLE_FX.fireworks, unit = Math.min(tfx.w, tfx.h) / 800;
  const kind = big ? F.big : F.small, rad = tfxRand(kind.radius[0], kind.radius[1]) * Math.max(0.8, unit);
  const x0 = Math.max(rad, M.x(sc.sky[0])), x1 = Math.min(tfx.w - rad, M.x(sc.sky[2]));
  const y0 = Math.max(rad, M.y(sc.sky[1])), y1 = Math.min(tfx.h * 0.6, M.y(sc.sky[3]));
  if (x1 <= x0 || y1 <= y0) return false;
  for (let k = 0; k < 10; k++) {
    const x = tfxRand(x0, x1), y = tfxRand(y0, y1);
    if (tfx.avoid.some(([l, t, r, b]) => x + rad > l && x - rad < r && y + rad > t && y - rad < b)) continue;
    tfx.rockets.push({ x, y, fromY: Math.min(tfx.h, y + rad * 2.2 + 60), age: 0, dur: F.rocketS * tfxRand(0.8, 1.15), rad, count: kind.count, color: tfxPick(TITLE_FX.colors) });
    return true;
  }
  return false; // 置ける場所がない(画面が狭い)ときは出さない
}
function tfxBurst(rk) {
  const F = TITLE_FX.fireworks, life = tfxRand(F.lifeS[0], F.lifeS[1]), second = Math.random() < 0.35 ? tfxPick(TITLE_FX.colors) : rk.color;
  for (let i = 0; i < rk.count && tfx.parts.length < F.maxParticles; i++) {
    const a = (i / rk.count) * Math.PI * 2 + tfxRand(-0.08, 0.08), sp = rk.rad / life * tfxRand(1.5, 1.9);
    tfx.parts.push({ x: rk.x, y: rk.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, age: 0, life: life * tfxRand(0.85, 1.1), color: i % 3 === 0 ? second : rk.color, size: tfxRand(1.6, 2.6) });
  }
}
function tfxBand() {
  const el = document.querySelector('#title .tfxBand');
  if (!el || !el.animate) return;
  if (tfx.bandAnim) tfx.bandAnim.cancel();
  const B = TITLE_FX.band;
  el.style.setProperty('--tfx-band-alpha', String(B.alpha));
  const dir = Math.random() < 0.5 ? 1 : -1, from = dir > 0 ? -0.6 : 1.6, to = dir > 0 ? 1.6 : -0.6;
  tfx.bandAnim = el.animate([
    { transform: `translateX(${from * tfx.w}px) skewX(-18deg)`, opacity: 0 },
    { opacity: 1, offset: 0.25 }, { opacity: 1, offset: 0.75 },
    { transform: `translateX(${to * tfx.w}px) skewX(-18deg)`, opacity: 0 }], { duration: B.durationMs, easing: 'ease-in-out' });
  tfx.bandAnim.onfinish = () => { tfx.bandAnim = null; };
}
function tfxSchedule(kind, first) {
  const I = kind === 'fireworks' ? TITLE_FX.fireworks.intervalS : TITLE_FX[kind].intervalS;
  tfx.next[kind] = tfx.t + (first ? TITLE_FX.firstS[kind] : tfxRand(I[0], I[1]));
}
function tfxBegin() {
  tfx.began = true; tfx.t = 0; tfx.rockets = []; tfx.parts = []; tfx.pulses = [];
  tfxLayout();
  ['fireworks', 'band', 'floor'].forEach(k => tfxSchedule(k, true));
  const title = document.getElementById('title'), B = TITLE_FX.beams, H = TITLE_FX.halo;
  title.style.setProperty('--tfx-beam-swing', B.swingDeg + 'deg'); title.style.setProperty('--tfx-beam-period', B.periodS + 's');
  title.style.setProperty('--tfx-beam-alpha', String(B.alpha)); title.style.setProperty('--tfx-halo-period', H.periodS + 's');
  title.style.setProperty('--tfx-halo-min', String(H.min)); title.style.setProperty('--tfx-halo-max', String(H.max));
  title.style.setProperty('--tfx-fade', TITLE_FX.fadeInMs + 'ms');
  title.classList.add('tfxOn');
}
function tfxFrame(now) {
  tfx.raf = 0;
  if (!tfx.on) return;
  if (!titleFxWanted()) { titleFxStop(); return; } // 画面を離れた・隠れた・オプションを開いた
  tfx.raf = requestAnimationFrame(tfxFrame);
  if (!tfx.began) {
    if (tfxBgLoaded(tfxOrient()) || now - tfx.waitFrom > TITLE_FX.waitBgMaxMs) { tfxBegin(); tfx.last = now; }
    return;
  }
  if (now - tfx.last < 1000 / TITLE_FX.fps - 2) return;
  const dt = Math.min(0.1, (now - tfx.last) / 1000);
  tfx.last = now; tfx.t += dt; tfx.frames++;
  if (tfx.t >= tfx.next.fireworks) { tfxFirework(Math.random() < 0.5); if (Math.random() < TITLE_FX.fireworks.doubleChance) tfxFirework(false); tfxSchedule('fireworks'); }
  if (tfx.t >= tfx.next.band) { tfxBand(); tfxSchedule('band'); }
  if (tfx.t >= tfx.next.floor) { tfx.pulses.push({ age: 0, color: tfxPick(['0, 240, 255', '255, 0, 127']) }); tfxSchedule('floor'); }
  tfxDraw(dt);
}
function tfxDraw(dt) {
  const c = tfx.ctx, M = tfx.map, F = TITLE_FX.fireworks;
  c.clearRect(0, 0, tfx.w, tfx.h);
  c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
  // 観客席の光(ゆっくり明滅。消えたら別の席へ)
  for (const d of tfx.crowd) {
    d.age += dt;
    if (d.age >= d.period) tfxCrowdDot(d, false);
    const s = Math.sin(Math.PI * d.age / d.period), a = d.max * s * s;
    if (a < 0.02) continue;
    c.globalAlpha = a; c.fillStyle = d.color; c.beginPath(); c.arc(d.x, d.y, d.r, 0, Math.PI * 2); c.fill();
  }
  // 床を流れる光(奥から手前へ。手前ほど速く太く)
  const fy0 = M.y(tfx.scene.floor[0]), fy1 = Math.min(tfx.h, M.y(tfx.scene.floor[1])), FL = TITLE_FX.floor;
  tfx.pulses = tfx.pulses.filter(p => (p.age += dt) < FL.durationS);
  for (const p of tfx.pulses) {
    const q = p.age / FL.durationS, y = fy0 + (fy1 - fy0) * q * q, a = FL.alpha * Math.sin(Math.PI * q), th = 1 + 3 * q;
    if (y > tfx.h) continue;
    const g = c.createLinearGradient(0, 0, tfx.w, 0);
    g.addColorStop(0, `rgba(${p.color}, 0)`); g.addColorStop(0.5, `rgba(${p.color}, ${a})`); g.addColorStop(1, `rgba(${p.color}, 0)`);
    c.globalAlpha = 1; c.fillStyle = g; c.fillRect(0, y - th / 2, tfx.w, th);
    c.globalAlpha = 0.35; c.fillRect(0, y - th * 3, tfx.w, th * 6);
  }
  // 花火:打ち上げ → 開く
  tfx.rockets = tfx.rockets.filter(rk => {
    rk.age += dt;
    const q = Math.min(1, rk.age / rk.dur), e = 1 - (1 - q) * (1 - q), y = rk.fromY + (rk.y - rk.fromY) * e;
    c.globalAlpha = 0.75 * (1 - q * 0.4); c.strokeStyle = rk.color; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(rk.x, y + 14 * (1 - q)); c.lineTo(rk.x, y); c.stroke();
    if (q >= 1) { tfxBurst(rk); return false; }
    return true;
  });
  const drag = Math.pow(F.drag, dt * 60);
  tfx.parts = tfx.parts.filter(p => {
    p.age += dt;
    if (p.age >= p.life) return false;
    p.vx *= drag; p.vy = p.vy * drag + F.gravity * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    const k = 1 - p.age / p.life;
    c.globalAlpha = F.alpha * k * k; c.strokeStyle = p.color; c.lineWidth = p.size;
    c.beginPath(); c.moveTo(p.x - p.vx * F.trailS, p.y - p.vy * F.trailS); c.lineTo(p.x, p.y); c.stroke();
    return true;
  });
  c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
}
function titleFxStart() {
  if (tfx.on) return; // 二重に動かさない
  const title = document.getElementById('title');
  if (!title || !title.querySelector('.tfxCanvas')) return;
  tfx.on = true; tfx.began = false; tfx.starts++; tfx.waitFrom = performance.now();
  tfx.raf = requestAnimationFrame(tfxFrame);
}
function titleFxStop() {
  if (tfx.raf) cancelAnimationFrame(tfx.raf);
  tfx.raf = 0;
  if (!tfx.on && !tfx.began) return;
  tfx.on = false; tfx.began = false; tfx.stops++;
  if (tfx.bandAnim) { tfx.bandAnim.cancel(); tfx.bandAnim = null; }
  tfx.rockets = []; tfx.parts = []; tfx.pulses = []; tfx.crowd = [];
  if (tfx.ctx) tfx.ctx.clearRect(0, 0, tfx.w, tfx.h);
  const title = document.getElementById('title');
  if (title) title.classList.remove('tfxOn');
}
// 起動の完了(html から tc-boot が外れる)・タブの表示・動きを減らす設定・画面の大きさの変化に合わせる
(() => {
  const root = document.documentElement;
  if (root.classList.contains('tc-boot') && window.MutationObserver) {
    const mo = new MutationObserver(() => { if (!root.classList.contains('tc-boot')) { mo.disconnect(); titleFxSync(); } });
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
  }
  document.addEventListener('visibilitychange', titleFxSync);
  if (window.matchMedia) { const mq = matchMedia('(prefers-reduced-motion: reduce)'); if (mq.addEventListener) mq.addEventListener('change', titleFxSync); }
  let rz = 0;
  window.addEventListener('resize', () => { if (!tfx.began) return; cancelAnimationFrame(rz); rz = requestAnimationFrame(() => { if (tfx.began) tfxLayout(); }); });
})();
// 検証用(tests/verify_title_fx.py)。状態の読み出しと、演出をすぐに出す操作だけ
window.__titleFx = {
  state: () => ({ on: tfx.on, began: tfx.began, raf: !!tfx.raf, frames: tfx.frames, starts: tfx.starts, stops: tfx.stops,
    crowd: tfx.crowd.length, rockets: tfx.rockets.length, parts: tfx.parts.length, pulses: tfx.pulses.length, band: !!tfx.bandAnim, t: tfx.t }),
  fire: (kind) => { if (!tfx.began) return false; if (kind === 'band') tfxBand(); else if (kind === 'floor') tfx.pulses.push({ age: 0, color: '0, 240, 255' }); else tfxFirework(kind === 'big'); return true; },
  config: TITLE_FX, scene: TITLE_FX_SCENE,
};
