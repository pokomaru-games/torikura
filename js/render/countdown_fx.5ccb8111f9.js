// tric crac js/render/countdown_fx.js — 開始・終了演出(3・2・1・すたーと！・ふぃにっしゅ！)(v0.35 の UI スクリプト 3993〜4304 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
/* ===== v0.33 開始・終了演出(透過PNG 3・2・1・すたーと！・ふぃにっしゅ！、拡大・盤面揺れ・放射エフェクト・暗転) =====
   ・3・2・1 は数字本体高さ(盤面の25%)、すたーと！/ふぃにっしゅ！は本体横幅(盤面の80%/85%)を非透明領域(bbox)基準で統一し、縦横比を維持する
   ・画像素材自体にエフェクトは追加しない。画像読み込み失敗時は既存の文字表示(flashCd)へフォールバックする
   ・盤面の描画部分のみを短時間揺らし、HUD・操作ボタン・当たり判定・入力座標・ゲーム状態には影響しない */
const CD_FX = {
  heightRatio: 0.25, // 3・2・1 数字本体の表示高さ(盤面サイズ W に対する比率)
  startScale: 0.05,  // 出現時の初期倍率(豆粒サイズ: 5%)
  peakScale: 1.15,   // 勢いよく拡大した最大倍率(115%)
  settleScale: 1.00, // 落ち着き後の通常倍率(100%)
  growSec: 0.15,     // 5% → 115% の拡大時間(秒)
  settleSec: 0.10,   // 115% → 100% の戻り時間(秒)
  dimAlpha: 0.28,    // カウントダウン中の盤面暗転の濃さ(START! で解除)
  fallbackGlyphFill: 893 / 1024, // 3・2・1 非透明数字本体の既定高さ比率(ロード時に実測値で上書き)
  shake: {
    3: { amp: 2, dur: 0.12 },
    2: { amp: 3, dur: 0.12 },
    1: { amp: 4, dur: 0.15 },
  },
  // 「すたーと！」演出パラメーター(暫定値・実機確認後に調整可能)
  start: {
    widthRatio: 0.80,   // 画像本体の横幅(盤面の 80%)
    startScale: 0.05,   // 5%
    peakScale: 1.10,    // 110%
    settleScale: 1.00,  // 100%
    growSec: 0.15,      // 5% → 110% の拡大時間(秒)
    settleSec: 0.10,    // 110% → 100% の戻り時間(秒)
    fadeDelay: 0.40,    // 出現からフェードアウト開始まで(秒)
    fadeSec: 0.20,      // フェードアウト完了まで(秒)
    shakeAmp: 5,        // 盤面揺れ幅(px)
    shakeDur: 0.15,     // 盤面揺れ時間(秒)
    burstDur: 0.55,     // 花火状の放射光・火花の持続時間(秒)
    rays: 14,           // 放射状光線の本数
    sparks: 22,         // 火花粒の数
    fallbackFillW: 994 / 1024,
  },
  // 「ふぃにっしゅ！」演出パラメーター(暫定値・実機確認後に調整可能)
  finish: {
    widthRatio: 0.85,   // 画像本体の横幅(盤面の 85%)
    startScale: 0.05,   // 5%
    peakScale: 1.15,    // 115%
    settleScale: 1.00,  // 100%
    growSec: 0.12,      // 5% → 115% の拡大時間(秒)
    settleSec: 0.10,    // 115% → 100% の戻り時間(秒)
    outSec: 0.40,       // stageAnnounce(0.6s)後の退場フェード時間(秒)
    shakeAmp: 6,        // 盤面揺れ幅(px)
    shakeDur: 0.20,     // 盤面揺れ時間(秒)
    burstDur: 0.50,     // 決着感の放射状エフェクト持続時間(秒)
    rays: 18,           // 放射状光線の本数
    sparks: 26,         // 火花粒の数
    fallbackFillW: 993 / 1024,
  },
};
const CD_IMG = (() => {
  const out = {};
  const measureGlyph = im => {
    try {
      const w = im.naturalWidth, h = im.naturalHeight;
      if (!w || !h) return null;
      const cvM = document.createElement('canvas'); cvM.width = w; cvM.height = h;
      const c = cvM.getContext('2d', { willReadFrequently: true });
      c.drawImage(im, 0, 0);
      const d = c.getImageData(0, 0, w, h).data;
      let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let y = 0; y < h; y++) {
        const row = y * w * 4;
        for (let x = 0; x < w; x++) {
          if (d[row + x * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX || maxY < minY) return null;
      return {
        glyphFill: (maxY - minY + 1) / h,
        glyphFillW: (maxX - minX + 1) / w,
        glyphFillH: (maxY - minY + 1) / h,
        cx: (minX + maxX + 1) / (2 * w),
        cy: (minY + maxY + 1) / (2 * h),
      };
    } catch (_) { return null; }
  };
  for (const [k, url] of Object.entries(ASSETS.ui.countdown || {})) {
    const defW = k === 'start' ? CD_FX.start.fallbackFillW : k === 'finish' ? CD_FX.finish.fallbackFillW : 0.7;
    const rec = { img: new Image(), ready: false, failed: false, glyphFill: CD_FX.fallbackGlyphFill, glyphFillW: defW, glyphFillH: CD_FX.fallbackGlyphFill, cx: 0.5, cy: 0.5 };
    rec.img.decoding = 'async';
    rec.img.onload = () => {
      if (rec.img.naturalWidth > 0 && rec.img.naturalHeight > 0) {
        const m = measureGlyph(rec.img);
        if (m) { rec.glyphFill = m.glyphFill; rec.glyphFillW = m.glyphFillW; rec.glyphFillH = m.glyphFillH; rec.cx = m.cx; rec.cy = m.cy; }
        rec.ready = true;
      } else rec.failed = true;
    };
    rec.img.onerror = () => { rec.failed = true; rec.ready = false; };
    rec.img.src = url;
    out[k] = rec;
  }
  return out;
})();
const cdImgReady = n => { const r = CD_IMG[n]; return !!(r && r.ready && !r.failed && r.img.complete && r.img.naturalWidth > 0); };
let cdFx = { num: 0, t: 0, fallback: false };
let bannerFx = { kind: '', t: 0, outT: -1, fallback: false }; // 'start' | 'finish'
function cdScaleBy(t, cfg) {
  if (calm()) return cfg.settleScale;
  if (t <= 0) return cfg.startScale;
  const g = Math.max(0.001, cfg.growSec), s = Math.max(0.001, cfg.settleSec);
  if (t < g) {
    const u = t / g, ease = 1 - Math.pow(1 - u, 3);
    return cfg.startScale + (cfg.peakScale - cfg.startScale) * ease;
  }
  if (t < g + s) {
    const u = (t - g) / s, ease = 1 - (1 - u) * (1 - u);
    return cfg.peakScale + (cfg.settleScale - cfg.peakScale) * ease;
  }
  return cfg.settleScale;
}
function cdScaleAt(t) { return cdScaleBy(t, CD_FX); }
function bannerScaleAt(kind, t) {
  const cfg = kind === 'start' ? CD_FX.start : CD_FX.finish;
  return cdScaleBy(t, cfg);
}
function bannerAlphaAt(kind, t, outT) {
  const cfg = kind === 'start' ? CD_FX.start : CD_FX.finish;
  let a = 1;
  if (calm()) a = Math.min(1, t / 0.12);
  if (kind === 'start') {
    if (t >= cfg.fadeDelay) {
      const f = Math.max(0.001, cfg.fadeSec);
      a *= Math.max(0, 1 - (t - cfg.fadeDelay) / f);
    }
  } else if (kind === 'finish' && outT >= 0) {
    const f = Math.max(0.001, cfg.outSec);
    a *= Math.max(0, 1 - outT / f);
  }
  return a;
}
function cdLayoutFor(n, scale = 1, boardW = W) {
  const r = CD_IMG[n];
  if (!r || !r.img.naturalWidth || !r.img.naturalHeight) return null;
  const aspect = r.img.naturalWidth / r.img.naturalHeight;
  if (n === 'start' || n === 'finish' || n === 'ready') { // v0.38 READY! も横幅基準(GO! と同じ幅)
    const ratio = n === 'finish' ? CD_FX.finish.widthRatio : CD_FX.start.widthRatio;
    const targetGlyphW = boardW * ratio;
    const baseImgW = targetGlyphW / Math.max(0.05, r.glyphFillW);
    const dw = baseImgW * scale, dh = dw / aspect;
    const dx = boardW / 2 - r.cx * dw, dy = boardW / 2 - r.cy * dh;
    return { dx, dy, dw, dh, glyphW: targetGlyphW * scale, glyphH: dh * r.glyphFillH, centerX: dx + r.cx * dw, centerY: dy + r.cy * dh, aspect };
  }
  const targetGlyphH = boardW * CD_FX.heightRatio;
  const baseImgH = targetGlyphH / Math.max(0.05, r.glyphFill);
  const dh = baseImgH * scale, dw = dh * aspect;
  const dx = boardW / 2 - r.cx * dw, dy = boardW / 2 - r.cy * dh;
  return { dx, dy, dw, dh, glyphW: dw * r.glyphFillW, glyphH: targetGlyphH * scale, centerX: dx + r.cx * dw, centerY: dy + r.cy * dh, aspect };
}
// v0.38 開始前のカウントダウンは 4(READY!)・3・2・1。音(ボイスか SE)は flow.js の updatePhase が voiceCue で鳴らす
const cdKeyOf = n => (n === 4 ? 'ready' : n);
function startCountdownStep(n) {
  const k = cdKeyOf(n);
  const useImg = cdImgReady(k);
  cdFx = { num: k, t: 0, fallback: !useImg };
  const sh = CD_FX.shake[n] || { amp: 0, dur: 0 };
  fx.cdShake.t = 0; fx.cdShake.dur = sh.dur; fx.cdShake.amp = sh.amp;
  if (useImg) clearCd();
  else flashCd(k === 'ready' ? 'READY!' : String(n), 'start'); // 画像読み込み失敗・未完了時は既存の文字表示へフォールバック
}
function triggerBannerFx(kind) {
  const cfg = kind === 'start' ? CD_FX.start : CD_FX.finish;
  const useImg = cdImgReady(kind);
  bannerFx = { kind, t: 0, outT: -1, fallback: !useImg };
  fx.cdShake.t = 0; fx.cdShake.dur = cfg.shakeDur; fx.cdShake.amp = cfg.shakeAmp;
  if (useImg) clearCd();
  else flashCd(kind === 'start' ? 'START!' : 'FINISH!', kind === 'start' ? 'go' : 'finish'); // 画像取得失敗時は既存文字へフォールバック
}
function clearBannerFx() { bannerFx = { kind: '', t: 0, outT: -1, fallback: false }; }
function drawCountdownFx() {
  ctx.save();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (CD_FX.dimAlpha > 0) {
    ctx.fillStyle = `rgba(0,0,0,${CD_FX.dimAlpha})`;
    ctx.fillRect(0, 0, W, W);
  }
  if (cdFx.num && !cdFx.fallback && cdImgReady(cdFx.num)) {
    const sc = cdScaleAt(cdFx.t), lay = cdLayoutFor(cdFx.num, sc, W);
    if (lay && lay.dw > 0 && lay.dh > 0) {
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(CD_IMG[cdFx.num].img, lay.dx, lay.dy, lay.dw, lay.dh);
    }
  }
  ctx.restore();
}
// 花火・決着の放射状エフェクト(Canvas 描画のみ・画像素材自体は無加工・Math.random/S.rng 非使用)
function drawBurstFx(kind, t, boardW) {
  const cfg = kind === 'start' ? CD_FX.start : CD_FX.finish;
  const dur = Math.max(0.05, cfg.burstDur);
  if (t < 0 || t >= dur) return;
  const p = t / dur, inv = 1 - p, ease = 1 - inv * inv * inv;
  const cx = boardW / 2, cy = boardW / 2, maxR = boardW * (kind === 'start' ? 0.44 : 0.48);
  const cols = kind === 'start'
    ? ['#fff3a8', '#ffb830', '#ff6495', '#42e0ff']
    : ['#fff7c4', '#ffd040', '#ff7b29', '#ffffff'];
  ctx.save();
  if (calm()) {
    // 動きを抑える設定: 飛び散りを抑えた穏やかな中心光彩のみ
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR * 0.72);
    g.addColorStop(0, kind === 'start' ? `rgba(255,230,120,${0.32 * inv})` : `rgba(255,200,90,${0.36 * inv})`);
    g.addColorStop(1, 'rgba(255,200,80,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, maxR * 0.72, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }
  // 1) 中心フラッシュ光彩
  const flashA = Math.max(0, 1 - p * 2.1);
  if (flashA > 0) {
    const fg = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR * (0.45 + 0.35 * ease));
    fg.addColorStop(0, `rgba(255,250,210,${0.62 * flashA})`);
    fg.addColorStop(0.55, kind === 'start' ? `rgba(255,180,60,${0.28 * flashA})` : `rgba(255,130,45,${0.34 * flashA})`);
    fg.addColorStop(1, 'rgba(255,150,40,0)');
    ctx.fillStyle = fg;
    ctx.beginPath(); ctx.arc(cx, cy, maxR * (0.45 + 0.35 * ease), 0, Math.PI * 2); ctx.fill();
  }
  // 2) 放射状の光線
  const nRays = cfg.rays || 14;
  ctx.lineCap = 'round';
  for (let i = 0; i < nRays; i++) {
    const ang = (i / nRays) * Math.PI * 2 + (kind === 'finish' ? 0.14 : 0);
    const lenMul = 0.72 + ((i * 37) % 10) * 0.032;
    const r0 = maxR * (0.12 + 0.36 * p);
    const r1 = maxR * (0.28 + 0.72 * ease) * lenMul;
    if (r1 <= r0) continue;
    ctx.strokeStyle = cols[i % cols.length];
    ctx.globalAlpha = Math.max(0, inv * (kind === 'finish' ? 0.85 : 0.75));
    ctx.lineWidth = Math.max(1.5, boardW * (kind === 'finish' ? 0.0085 : 0.007) * (1 - p * 0.6));
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
    ctx.stroke();
  }
  // 3) 広がる光のリング
  ctx.strokeStyle = kind === 'start' ? '#ffe680' : '#fff0a8';
  ctx.globalAlpha = Math.max(0, inv * inv * 0.72);
  ctx.lineWidth = Math.max(2, boardW * (kind === 'finish' ? 0.012 : 0.009) * inv);
  ctx.beginPath(); ctx.arc(cx, cy, maxR * (0.18 + 0.78 * ease), 0, Math.PI * 2); ctx.stroke();
  if (kind === 'finish' && p < 0.7) {
    const p2 = p / 0.7, inv2 = 1 - p2;
    ctx.strokeStyle = '#ff9838';
    ctx.globalAlpha = inv2 * inv2 * 0.6;
    ctx.lineWidth = Math.max(1.5, boardW * 0.007 * inv2);
    ctx.beginPath(); ctx.arc(cx, cy, maxR * (0.12 + 0.56 * (1 - inv2 * inv2)), 0, Math.PI * 2); ctx.stroke();
  }
  // 4) 花火の火花粒
  const nSparks = cfg.sparks || 20;
  for (let i = 0; i < nSparks; i++) {
    const ang = i * 2.3999632297 + (kind === 'finish' ? 0.6 : 0.15); // 黄金角で均一分散
    const spd = 0.58 + ((i * 53) % 13) * 0.04;
    const dist = maxR * (0.16 + 0.84 * ease) * spd;
    const sx = cx + Math.cos(ang) * dist, sy = cy + Math.sin(ang) * dist + (kind === 'start' ? p * p * boardW * 0.035 : 0);
    const sr = Math.max(1.8, boardW * (0.0065 + ((i * 19) % 5) * 0.0014) * (1 - p * 0.55));
    ctx.fillStyle = cols[i % cols.length];
    ctx.globalAlpha = Math.max(0, inv * 0.92);
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function drawBannerFx() {
  const kind = bannerFx.kind;
  if (!kind) return;
  ctx.save();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawBurstFx(kind, bannerFx.t, W);
  if (!bannerFx.fallback && cdImgReady(kind)) {
    const sc = bannerScaleAt(kind, bannerFx.t);
    const al = bannerAlphaAt(kind, bannerFx.t, bannerFx.outT);
    if (al > 0.001) {
      let drawSc = sc, shiftY = 0;
      if (kind === 'finish' && bannerFx.outT >= 0 && !calm()) {
        const u = Math.min(1, bannerFx.outT / Math.max(0.001, CD_FX.finish.outSec));
        drawSc *= 1 - 0.25 * u;
        shiftY = -36 * u * u;
      }
      const lay = cdLayoutFor(kind, drawSc, W);
      if (lay && lay.dw > 0 && lay.dh > 0) {
        ctx.globalAlpha = al;
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(CD_IMG[kind].img, lay.dx, lay.dy + shiftY, lay.dw, lay.dh);
      }
    }
  }
  ctx.restore();
}
window.__cdFx = {
  CD_FX, CD_IMG, cdImgReady, cdScaleAt, bannerScaleAt, bannerAlphaAt, cdLayoutFor, startCountdownStep, triggerBannerFx, clearBannerFx,
  getState: () => ({ phase, cdT, cdShown, cdFx: { ...cdFx }, bannerFx: { ...bannerFx }, cdShake: { ...fx.cdShake }, dimActive: phase === 'countdown', W }),
};
// v0.18 アイテムのアイコン(開発者が用意した絵。v0.28 から assets/items/<種類>.png を相対パスで読み込む)
// 使うのは「取った瞬間の文字」と「左上の効果の表示」だけ。盤面のアイテムは取るまで種類が見えないので「?」の箱のまま
// v0.19 盤面の「?」の箱も開発者の絵(mystery)にした。種類は見えないまま
const ITEM_ICON = (() => {
  const o = {};
  for (const k of [...ITEM_KINDS, 'mystery']) {
    let url = ASSETS.items[k];
    if(!url&&(k==='pushSpeed'||k==='remote')){
      const cv=document.createElement('canvas');cv.width=cv.height=64;const c=cv.getContext('2d');
      c.fillStyle=k==='pushSpeed'?'#347c38':'#70519e';c.fillRect(0,0,64,64);c.strokeStyle='#fff5c6';c.fillStyle='#fff5c6';c.lineWidth=5;
      if(k==='pushSpeed'){c.beginPath();c.arc(44,32,12,0,Math.PI*2);c.stroke();for(const x of [7,20]){c.beginPath();c.moveTo(x,20);c.lineTo(x+11,32);c.lineTo(x,44);c.stroke();}}
      else{c.strokeRect(12,22,35,30);c.beginPath();c.moveTo(32,22);c.lineTo(48,9);c.stroke();c.beginPath();c.arc(50,7,4,0,Math.PI*2);c.fill();c.fillRect(23,33,12,8);}
      url=cv.toDataURL('image/png');
    }
    if (!url) continue;
    const im = new Image();
    im.onerror = () => { im._err = true; };
    im.src = url;
    o[k] = im;
  } // mystery(v0.19):盤面の「?」の箱
  return o;
})();
const itemIconReady = k => { const im = ITEM_ICON[k]; return !!(im && !im._err && im.complete && im.naturalWidth); };
// (x, y) を左上に s×s で描く。絵が読めていなければ何もしない(false)
function drawItemIcon(k, x, y, s) { if (!itemIconReady(k)) return false; ctx.drawImage(ITEM_ICON[k], x, y, s, s); return true; }
