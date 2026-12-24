// tric crac js/audio/bgm.js — 画面別BGM・対戦BGM・勝敗ジングル(v0.35 の UI スクリプト 6586〜7241 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== BGM・ジングル(v0.24 基盤 / v0.28 外部ファイル化 / v0.32 画面別BGM・対戦5曲シャッフル・勝敗ジングル) =====
/* ・画面別 BGM(ループ): タイトル/モード選択/あそびかた(およびタイトル配下)は OP 曲、キャラ選択/ステージ選択はセレクト曲、リザルトは勝敗ジングル終了後にリザルト曲
   ・同一 BGM を使う画面間では再生位置を維持し、異なる BGM へは短時間フェードで切り替える
   ・対戦 BGM(全5曲・非ループ): 独立乱数でシャッフルして順番再生し、全曲消化後に再シャッフル(シャッフル前後を含め同曲の連続再生を防止)
   ・対戦 BGM の再生時間調整(v0.24 再利用): 曲ごとに実演奏終了位置(bgmMeasureEnd)と調整速度(bgmRateFor)を管理し、82秒≦終了位置＜90秒の範囲で90秒試合に合わせる
   ・リザルトジングル(勝利/敗北/引き分け・1回再生): 効果音 ON/OFF に連動。終了後に共通リザルト BGM へ移行。無効・読み込み失敗時は待機せず即リザルト BGM へ移行
   ・BGM ON/OFF は全画面 BGM に適用。音量基準 0.35 に対し trackVol / jingleTrackVol で曲ごとの個別調整が可能
   ・読み込み失敗時・自動再生制限下でもゲーム進行を止めない。試合の中身(core・Worker・ゲーム乱数)とは完全分離 */
const BGM = {
  vol: 0.35,          // BGM 基準音量(既存 Festival Showdown で実機確認済み)
  jingleVol: 0.40,    // リザルトジングル基準音量(効果音設定に連動)
  fadeIn: 0.05,       // 対戦 BGM 開始フェードイン
  fadeOut: 0.8,       // FINISH! 時の既存フェードアウト
  fadeSwitch: 0.28,   // 画面切替時の短時間フェード
  fadeResultIn: 0.35, // ジングル終了後のリザルト BGM フェードイン
  jingleWaitMs: 1000, // 結果公開後のジングル読み込み待機上限(ms。超過時はジングルをスキップしリザルトBGMへ移行)
  battleCacheMax: 1,  // デコード済み対戦 BGM の最大保持数(再生中・フェード中・ターゲット・選曲中・読み込み中は保護)
  resyncDrift: 0.35,  // 画面表示中の音声中断→復帰時に、試合経過とのズレがこの秒数を超えたら正しい位置から再同期する
  loopOver: 5,        // v0.24 既存速度調整条件用
  fitMax: 8,          // v0.24 既存: 実演奏終了位置が試合時間より fitMax 秒まで短いとき速度調整(90秒時は82〜90秒)
  endDb: 6,           // v0.24 既存: 全体平均から 6dB 以上落ちた手前を実演奏終了位置とする
  // 曲ごとの個別音量倍率(実演奏 RMS 差を基準曲 Festival Showdown -19.07 dBFS に軽く均した初期値。実機でここだけで調整可能)
  trackVol: {
    op: 0.94,        // 2026-12-17 新OP「Tric Crac」。平均の大きさ(RMS -18.35dB)を旧OP曲(-18.87dB・倍率1.00)にそろえる
    opClassic: 1.00, // 旧OP曲「とりっくくらっくオープニング」(サントラだけで再生)
    select: 0.92,
    result: 0.88,
    festival: 1.00,
    victoryRiff: 1.00,
    dokkan: 1.03,
    fireworksFinale: 0.90,
    pixelShowdown: 0.90,
    mechanicalResolve: 1.00,
    finalConsecration: 1.00,
    denpaBattleRoyale: 1.00,
    crystallineAssault: 1.00,
  },
  jingleTrackVol: {
    win: 1.00,
    lose: 0.98,
    draw: 0.88,
  },
};
const bgmCache = new Map(); // url -> { buf, end, loading, promise, usedAt }
const bgmFading = new Set(); // フェードアウト中の旧ノード群(終了時に必ず disconnect して解放)
let bgmQueue = [], bgmLastBattleId = null, bgmCurBattle = null;
let bgmCurUrl = null, bgmEnd = 0, bgmBuf = null, bgmLoading = false;
let bgmSrc = null, bgmGain = null, bgmActive = null, bgmTarget = null, bgmWant = false;
let bgmT0 = 0, bgmPausedAt = -1, bgmPaused = null, bgmPlaySeq = 0, bgmMatchSeq = 0, bgmUseSeq = 0;
let jingleSeq = 0, jingleActive = null, jinglePending = false, jingleTimer = null;

// 選曲専用の完全独立乱数(ゲームの S.rng / st.itemRng / Math.random に一切触れない)
let _bgmSeed = (Date.now() ^ 0x5f3759df) >>> 0;
function bgmRandFloat() {
  try {
    if (window.crypto && crypto.getRandomValues) {
      const a = new Uint32Array(1);
      crypto.getRandomValues(a);
      return a[0] / 4294967296;
    }
  } catch (_) {}
  _bgmSeed = (Math.imul(_bgmSeed, 1664525) + 1013904223) >>> 0;
  return _bgmSeed / 4294967296;
}
function bgmBattleList() {
  const list = Array.isArray(ASSETS.bgm.battleList) && ASSETS.bgm.battleList.length
    ? ASSETS.bgm.battleList.filter(x => x && x.url)
    : (ASSETS.bgm.battle ? [{ id: 'festival', name: 'Festival Showdown', url: ASSETS.bgm.battle }] : []);
  return list;
}
function bgmPickNextBattle() {
  bgmMatchSeq++;
  const list = bgmBattleList();
  if (!list.length) { bgmCurBattle = null; return null; }
  if (bgmQueue.length === 0) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(bgmRandFloat() * (i + 1));
      const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    // シャッフル境界での連続再生を確実に避ける
    if (arr.length > 1 && bgmLastBattleId && arr[0].id === bgmLastBattleId) {
      const j = 1 + Math.floor(bgmRandFloat() * (arr.length - 1));
      const tmp = arr[0]; arr[0] = arr[j]; arr[j] = tmp;
    }
    bgmQueue = arr;
  }
  bgmCurBattle = bgmQueue.shift();
  bgmLastBattleId = bgmCurBattle.id;
  return bgmCurBattle;
}
function bgmBattleUrl() {
  const t = RULES.time || 90;
  if (t === 60 && ASSETS.bgm.battle60) return ASSETS.bgm.battle60;
  if (t === 120 && ASSETS.bgm.battle120) return ASSETS.bgm.battle120;
  if (!bgmCurBattle) bgmPickNextBattle();
  return (bgmCurBattle && bgmCurBattle.url) || ASSETS.bgm.battle || null;
}
function bgmBattleKey() {
  const url = bgmBattleUrl();
  const hit = bgmBattleList().find(x => x.url === url);
  return hit ? hit.id : 'festival';
}
function bgmVolFor(key) { return BGM.vol * (BGM.trackVol[key] ?? 1); }
function jingleVolFor(kind) { return BGM.jingleVol * (BGM.jingleTrackVol[kind] ?? 1); }
function jingleUrlFor(kind) { return kind === 'win' ? ASSETS.se.jingleWin : kind === 'lose' ? ASSETS.se.jingleLose : kind === 'draw' ? ASSETS.se.jingleDraw : null; }
function screenBgmKey(name) {
  if (name === 'title' || name === 'mode' || name === 'howto' || name === 'news' || name === 'credit' || name === 'about' || name === 'debug') return 'op'; // v0.38 本作品についても OP 曲
  if (name === 'select' || name === 'setup') return 'select';
  return null;
}
function isLabOpen() { const el = $('lab'); return !!(el && el.classList.contains('on')); }
function audioCanRun() { return !!(actx && actx.state === 'running' && !audioNeedsRebuild); }
function isBattleUrl(url) {
  if (!url) return false;
  return url === ASSETS.bgm.battle || url === ASSETS.bgm.battle60 || url === ASSETS.bgm.battle120
    || bgmBattleList().some(x => x.url === url);
}
function bgmHasLoading() {
  for (const e of bgmCache.values()) if (e.loading) return true;
  return false;
}
function bgmBattleOffset() { return (S && typeof S.t === 'number') ? Math.max(0, S.t) : Math.max(0, clock - bgmT0); }
function isResultRevealed() { return (phase === 'result' || (phase === 'finish' && !!(rs && rs.revealed))) && !settingsOpen(); }
function bgmTargetMatchesCurrent(t = bgmTarget) {
  if (!t || isLabOpen()) return false;
  if (t.mode === 'battle') {
    return phase === 'play' && !!S && S.started && !S.ended && !settingsOpen()
      && (t.matchId == null || t.matchId === bgmMatchSeq);
  }
  if (t.mode === 'loop') {
    if (t.key === 'result') return isResultRevealed();
    return screenBgmKey(phase) === t.key && !(settingsOpen() && setFrom === 'battle');
  }
  return false;
}
function bgmEntry(url) {
  if (!url) return null;
  let e = bgmCache.get(url);
  if (!e) { e = { buf: null, end: 0, loading: false, promise: null, usedAt: 0, loadId: 0 }; bgmCache.set(url, e); }
  return e;
}
// デコード済み対戦 BGM キャッシュを原則 battleCacheMax(2) 曲以下に整理(再生中・フェード中・ターゲット・選曲中・読み込み中は保護)
function bgmPruneBattleCache() {
  const maxN = Math.max(1, BGM.battleCacheMax || 2);
  const keep = new Set();
  if (bgmActive && bgmActive.url) keep.add(bgmActive.url);
  for (const rec of bgmFading) if (rec && rec.url) keep.add(rec.url);
  if (bgmTarget && bgmTarget.url) keep.add(bgmTarget.url);
  if (trackPreview && trackPreview.url) keep.add(trackPreview.url);
  if (bgmCurBattle && bgmCurBattle.url) keep.add(bgmCurBattle.url);
  const loaded = [];
  for (const [url, e] of bgmCache.entries()) {
    if (e.loading) keep.add(url);
    if (e.buf && isBattleUrl(url)) loaded.push({ url, e });
  }
  if (loaded.length <= maxN) return;
  loaded.sort((a, b) => (a.e.usedAt || 0) - (b.e.usedAt || 0));
  let curCount = loaded.length;
  for (const { url, e } of loaded) {
    if (curCount <= maxN) break;
    if (keep.has(url)) continue;
    e.buf = null; e.end = 0; e.usedAt = 0;
    bgmCache.delete(url);
    if (bgmCurUrl === url) { bgmBuf = null; bgmEnd = 0; }
    curCount--;
  }
}
// 対戦開始時に不要な画面用BGM・旧対戦BGMのデコード済みキャッシュを解放し、PCMメモリ圧迫を防ぐ
function bgmPruneForMatch() {
  const keep = new Set();
  if (bgmActive && bgmActive.url) keep.add(bgmActive.url);
  for (const rec of bgmFading) if (rec && rec.url) keep.add(rec.url);
  if (bgmTarget && bgmTarget.url) keep.add(bgmTarget.url);
  if (trackPreview && trackPreview.url) keep.add(trackPreview.url);
  if (bgmCurBattle && bgmCurBattle.url) keep.add(bgmCurBattle.url);
  for (const [url, e] of [...bgmCache.entries()]) {
    if (e.loading || keep.has(url)) continue;
    if (e.buf) {
      e.buf = null; e.end = 0; e.usedAt = 0;
      bgmCache.delete(url);
      if (bgmCurUrl === url) { bgmBuf = null; bgmEnd = 0; }
    }
  }
}
// 曲の音が終わる位置(秒):0.1秒ごとの音の大きさ(RMS)が、曲全体の平均より BGM.endDb 以上小さくない最後の区間の終わり(v0.24 既存アルゴリズム)
function bgmMeasureEnd(b) {
  const sr = b.sampleRate, ch = [...Array(b.numberOfChannels)].map((_, k) => b.getChannelData(k)), w = Math.floor(sr * 0.1), n = Math.floor(ch[0].length / w), r = new Float64Array(n);
  if (n <= 0) return b.duration;
  let tot = 0; for (let j = 0; j < n; j++) { let s = 0; for (const d of ch) for (let i = j * w; i < (j + 1) * w; i += 4) s += d[i] * d[i]; r[j] = s; tot += s; }
  const th = tot / n * Math.pow(10, -BGM.endDb / 10); let j = n - 1; while (j > 0 && r[j] < th) j--;
  return Math.min(b.duration, (j + 1) * 0.1);
}
// 対戦曲の再生速度(v0.24 既存アルゴリズム):実演奏終了位置が試合時間より少し短いとき(fitMax=8秒まで)だけゆっくり再生して FINISH! にそろえる
function bgmRateFor(e, T = RULES.time || 90) {
  if (!e || !e.buf) return 1;
  const D = e.buf.duration, E = e.end || D;
  return E > 0 && T > E && T - E <= BGM.fitMax && T <= D + BGM.loopOver ? E / T : 1;
}
function bgmRate() {
  const e = bgmCurUrl ? bgmCache.get(bgmCurUrl) : null;
  if (e && e.buf) return bgmRateFor(e, RULES.time || 90);
  const T = RULES.time || 90, E = bgmEnd || (bgmBuf ? bgmBuf.duration : 0), D = bgmBuf ? bgmBuf.duration : 0;
  return E > 0 && T > E && T - E <= BGM.fitMax && T <= D + BGM.loopOver ? E / T : 1;
}
let audioLoadSeq = 0;
function audioLoadUrl(url, measureEnd = true) {
  if (!url || !actx) return Promise.resolve(null);
  const e = bgmEntry(url);
  if (e.buf) { e.usedAt = ++bgmUseSeq; return Promise.resolve(e); }
  // 読み込み中は同一 Promise を共有し多重取得を防止。過去の失敗は永続キャッシュせず次回必要時に再取得可能とする
  if (e.promise) return e.promise;
  const ctx = actx;
  const loadId = ++audioLoadSeq;
  e.loading = true; e.loadId = loadId; bgmLoading = true;
  let p = null;
  const isCurrent = () => bgmCache.get(url) === e && e.loadId === loadId && e.promise === p;
  p = fetch(url)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(ab => {
      if (!isCurrent()) return null;
      if (!ctx || ctx.state === 'closed' || actx !== ctx) throw new Error('AudioContext closed');
      return ctx.decodeAudioData(ab);
    })
    .then(b => {
      if (!isCurrent()) return null;
      if (!b || !ctx || ctx.state === 'closed' || actx !== ctx) throw new Error('AudioContext closed');
      e.buf = b; e.end = measureEnd ? bgmMeasureEnd(b) : b.duration; e.usedAt = ++bgmUseSeq;
      e.loading = false; e.promise = null; bgmLoading = bgmHasLoading();
      if (bgmCurUrl === url) { bgmBuf = e.buf; bgmEnd = e.end; }
      if (isBattleUrl(url)) bgmPruneBattleCache();
      return e;
    })
    .catch(() => {
      if (!isCurrent()) return null;
      e.loading = false; e.promise = null; bgmLoading = bgmHasLoading();
      if (!e.buf) bgmCache.delete(url);
      return null;
    });
  e.promise = p;
  return p;
}
function bgmLoad(url = bgmBattleUrl()) { return audioLoadUrl(url, true); }
function bgmPreload() {
  if (RULES.bgm !== 'on') return;
  const url = bgmBattleUrl(); if (!url) return;
  bgmCurUrl = url;
  if (actx) audioLoadUrl(url, true);
}
function bgmDisconnectNode(rec) {
  if (!rec) return;
  bgmFading.delete(rec);
  try { rec.src.onended = null; } catch (_) {}
  try { rec.src.disconnect(); } catch (_) {}
  try { rec.gain.disconnect(); } catch (_) {}
  if (rec.url && isBattleUrl(rec.url)) bgmPruneBattleCache();
  if (phase === 'loading' || phase === 'intro' || phase === 'countdown' || phase === 'play') bgmPruneForMatch();
}
// AudioContext 閉鎖・再生成時の即時ノード解放(フェード待ち bgmFading も含め全ノードを即時停止・解放し、bgmTarget は破棄しない)
function bgmPurgeNodes() {
  bgmPlaySeq++;
  const nodes = [];
  if (bgmActive) nodes.push(bgmActive);
  for (const r of bgmFading) nodes.push(r);
  bgmActive = null; bgmSrc = null; bgmGain = null;
  bgmFading.clear();
  for (const r of nodes) {
    try { r.src.onended = null; } catch (_) {}
    try { r.src.stop(); } catch (_) {}
    try { r.src.disconnect(); } catch (_) {}
    try { r.gain.disconnect(); } catch (_) {}
  }
  for (const [u, e] of [...bgmCache.entries()]) {
    if (!e.buf) { e.loading = false; e.promise = null; e.loadId = 0; bgmCache.delete(u); }
  }
  bgmLoading = bgmHasLoading();
  if (typeof voiceCache !== 'undefined') {
    for (const [u, e] of [...voiceCache.entries()]) {
      if (!e.buf) { e.loading = false; e.promise = null; e.loadId = 0; voiceCache.delete(u); }
    }
  }
}
function bgmFadeOutActive(fade = BGM.fadeSwitch) {
  const rec = bgmActive;
  bgmActive = null; bgmSrc = null; bgmGain = null;
  if (!rec || !actx) return;
  const t = actx.currentTime, f = Math.max(0.02, fade);
  bgmFading.add(rec);
  try {
    rec.src.onended = () => bgmDisconnectNode(rec);
    rec.gain.gain.cancelScheduledValues(t);
    rec.gain.gain.setValueAtTime(rec.gain.gain.value, t);
    rec.gain.gain.linearRampToValueAtTime(0, t + f);
    rec.src.stop(t + f + 0.04);
  } catch (_) { bgmDisconnectNode(rec); }
}
let trackPreview = null;
function bgmStartNode(e, { mode, key, url, vol, offset = 0, fadeIn = BGM.fadeSwitch, seq, matchId }) {
  if (battlePaused() || !audioCanRun() || !e || !e.buf || RULES.bgm !== 'on' || isLabOpen() || document.hidden) return;
  // 2026-12-21 オープニングは無音(自動再生が許されたブラウザでも鳴らさない)。閉じたら index.html が bgmRestoreCurrent で鳴らす。
  // 2026-12-21 SKIP を押したとき(op.closing かつ非パン中)は、その押下で音を解禁してすぐタイトル BGM を始める(指示書「アンケート導線追加・オープニングBGM修正」)
  // 2026-12-22 Ver.0.2.4 追加調整:早送り操作で AudioContext 解禁後も OP・パン遷移中は無音を維持し、パン完了時(finishOpClose)にタイトル BGM を開始する
  if (window.__tcBoot && __tcBoot.opening && (!(__tcBoot.op && __tcBoot.op.closing) || __tcBoot.op.panning)) return;
  if (trackPreview || (typeof soundtrackSessionOpen==='function'&&soundtrackSessionOpen()) || seq !== bgmPlaySeq) return;
  if (!bgmTargetMatchesCurrent({ mode, key, url, matchId })) return;
  const D = e.buf.duration;
  if (D <= 0) return;
  const isBattle = mode === 'battle';
  const loop = !isBattle; // v0.32 対戦曲はループしない。対戦以外の画面BGMはループ再生
  const rate = isBattle ? bgmRateFor(e, RULES.time || 90) : 1;
  const at = isBattle ? Math.max(0, offset) * rate : ((offset % D) + D) % D;
  if (!loop && at >= D) return;
  e.usedAt = ++bgmUseSeq;
  bgmFadeOutActive(Math.min(0.08, fadeIn));
  let s = null, g = null, rec = null;
  try {
    s = actx.createBufferSource(); g = actx.createGain();
    const t = actx.currentTime, fi = Math.max(0.02, fadeIn);
    s.buffer = e.buf; s.loop = loop; s.playbackRate.value = rate;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + fi);
    s.connect(g).connect(audioOutput('bgm'));
    rec = { src: s, gain: g, mode, key, url, rate, startedAt: t, startOffset: at, duration: D };
    s.onended = () => {
      if (bgmActive === rec) { bgmActive = null; bgmSrc = null; bgmGain = null; }
      bgmDisconnectNode(rec);
    };
    s.start(t, at);
    bgmActive = rec; bgmSrc = s; bgmGain = g;
    bgmCurUrl = url; bgmBuf = e.buf; bgmEnd = e.end;
    if (isBattle) bgmPruneBattleCache();
  } catch (_) {
    if (rec) bgmDisconnectNode(rec);
    else { try { if (s) s.disconnect(); } catch (_) {} try { if (g) g.disconnect(); } catch (_) {} }
    bgmActive = null; bgmSrc = null; bgmGain = null;
  }
}
function bgmSetLoop(key, fade = BGM.fadeSwitch, offset = 0) {
  if(typeof soundtrackSessionOpen==='function'&&soundtrackSessionOpen())return;
  if (isLabOpen()) { bgmStop(0.15); return; }
  const url = ASSETS.bgm[key];
  if (!url) { bgmStop(fade); return; }
  const vol = bgmVolFor(key);
  const sameTarget = bgmTarget && bgmTarget.mode === 'loop' && bgmTarget.key === key && bgmTarget.url === url;
  if (sameTarget) {
    // 同一 BGM 画面間の遷移: 再生中・待機ロード中ならそのまま維持する
    if (bgmActive && bgmActive.mode === 'loop' && bgmActive.key === key) return;
    if (bgmPaused && bgmPaused.mode === 'loop' && bgmPaused.key === key && document.hidden) return;
    const ce = bgmCache.get(url);
    if (ce && ce.loading && RULES.bgm === 'on' && audioCanRun() && !document.hidden) return;
  } else {
    bgmFadeOutActive(fade);
  }
  bgmTarget = { mode: 'loop', key, url, vol };
  bgmWant = true; bgmPausedAt = -1; bgmPaused = null; bgmCurUrl = url;
  const seq = ++bgmPlaySeq;
  if (RULES.bgm !== 'on' || !audioCanRun() || document.hidden) {
    if (document.hidden && RULES.bgm === 'on') bgmPaused = { mode: 'loop', key, url, vol, offset };
    return;
  }
  const e = bgmEntry(url);
  if (e && e.buf) { bgmStartNode(e, { mode: 'loop', key, url, vol, offset, fadeIn: fade, seq }); return; }
  audioLoadUrl(url, false).then(loaded => {
    if (!loaded || seq !== bgmPlaySeq || RULES.bgm !== 'on' || isLabOpen()) return;
    if (!bgmTargetMatchesCurrent()) return;
    if (document.hidden) { bgmPaused = { mode: 'loop', key, url, vol, offset }; return; }
    bgmStartNode(loaded, { mode: 'loop', key, url, vol, offset, fadeIn: fade, seq });
  });
}
function bgmPlay(url = bgmBattleUrl()) {
  if (isLabOpen()) return;
  jingleStop();
  bgmFadeOutActive(0.05);
  bgmPausedAt = -1; bgmPaused = null;
  if (!url) { bgmTarget = null; bgmWant = false; bgmBuf = null; bgmEnd = 0; return; }
  const key = bgmBattleKey(), vol = bgmVolFor(key), matchId = bgmMatchSeq;
  bgmCurUrl = url; bgmTarget = { mode: 'battle', key, url, vol, matchId }; bgmWant = true; bgmT0 = clock;
  const seq = ++bgmPlaySeq;
  if (!actx) ensureAudio();
  if (RULES.bgm !== 'on') return;
  const e = bgmEntry(url);
  if (e && e.buf) {
    bgmBuf = e.buf; bgmEnd = e.end;
    if (audioCanRun() && !document.hidden) bgmStartNode(e, { mode: 'battle', key, url, vol, offset: bgmBattleOffset(), fadeIn: BGM.fadeIn, seq, matchId });
    return;
  }
  bgmBuf = null; bgmEnd = 0;
  audioLoadUrl(url, true).then(loaded => {
    if (!loaded || seq !== bgmPlaySeq || !bgmWant || RULES.bgm !== 'on' || isLabOpen()) return;
    if (!bgmTargetMatchesCurrent({ mode: 'battle', key, url, matchId })) return;
    if (document.hidden) { bgmPausedAt = clock; bgmPaused = { mode: 'battle', key, url, vol, matchId, offset: bgmBattleOffset() }; return; }
    if (audioCanRun()) bgmStartNode(loaded, { mode: 'battle', key, url, vol, offset: bgmBattleOffset(), fadeIn: BGM.fadeIn, seq, matchId });
  });
}
function bgmStop(fade = 0.3) {
  bgmWant = false; bgmTarget = null; bgmPausedAt = -1; bgmPaused = null; bgmPlaySeq++;
  bgmFadeOutActive(fade);
}
function bgmResumeTarget(fade = BGM.fadeSwitch) {
  if(battlePaused()||(typeof soundtrackSessionOpen==='function'&&soundtrackSessionOpen()))return;
  if (!bgmTarget) return;
  if (!bgmTargetMatchesCurrent()) {
    // 終了済み対戦や古い画面のターゲットを破棄し、誤再生を防止する
    bgmTarget = null; bgmWant = false; bgmPaused = null; bgmPausedAt = -1;
    return;
  }
  if (RULES.bgm !== 'on' || !audioCanRun() || document.hidden) return;
  if (bgmActive || jingleActive || jinglePending) return;
  const t = bgmTarget;
  if (t.mode === 'loop') {
    const off = (bgmPaused && bgmPaused.mode === 'loop' && bgmPaused.key === t.key) ? bgmPaused.offset : 0;
    bgmPaused = null;
    const seq = ++bgmPlaySeq;
    const e = bgmEntry(t.url);
    if (e && e.buf) bgmStartNode(e, { mode: 'loop', key: t.key, url: t.url, vol: t.vol, offset: off, fadeIn: fade, seq });
    else audioLoadUrl(t.url, false).then(loaded => { if (loaded && seq === bgmPlaySeq && RULES.bgm === 'on' && !document.hidden && bgmTargetMatchesCurrent(t)) bgmStartNode(loaded, { mode: 'loop', key: t.key, url: t.url, vol: t.vol, offset: off, fadeIn: fade, seq }); });
  } else if (t.mode === 'battle') {
    const seq = ++bgmPlaySeq;
    const e = bgmEntry(t.url);
    if (e && e.buf) bgmStartNode(e, { mode: 'battle', key: t.key, url: t.url, vol: t.vol, offset: bgmBattleOffset(), fadeIn: BGM.fadeIn, seq, matchId: t.matchId });
    else audioLoadUrl(t.url, true).then(loaded => { if (loaded && seq === bgmPlaySeq && RULES.bgm === 'on' && !document.hidden && bgmTargetMatchesCurrent(t)) bgmStartNode(loaded, { mode: 'battle', key: t.key, url: t.url, vol: t.vol, offset: bgmBattleOffset(), fadeIn: BGM.fadeIn, seq, matchId: t.matchId }); });
  }
}
// 現在画面・状態に応じて BGM を復帰(#lab 復帰時などに使用)
function bgmRestoreCurrent(fade = BGM.fadeSwitch) {
  if(typeof soundtrackSessionOpen==='function'&&soundtrackSessionOpen())return;
  if (isLabOpen()) return;
  const sk = screenBgmKey(phase);
  if (sk) { bgmSetLoop(sk, fade); return; }
  if (phase === 'play' && S && S.started && !S.ended && !settingsOpen()) {
    const url = bgmBattleUrl();
    if (!url) return;
    const key = bgmBattleKey(), vol = bgmVolFor(key);
    bgmCurUrl = url; bgmTarget = { mode: 'battle', key, url, vol, matchId: bgmMatchSeq }; bgmWant = true; bgmPaused = null;
    if (RULES.bgm === 'on') {
      if (!audioCanRun()) ensureAudio();
      else bgmResumeTarget(BGM.fadeIn);
    }
    return;
  }
  // FINISH 直後〜勝敗表示前(phase==='finish' かつ !rs.revealed)はリザルト BGM を先行再生せず、正規の stageReveal() に任せる
  if (isResultRevealed()) {
    bgmSetLoop('result', BGM.fadeResultIn);
  }
}
// AudioContext 閉鎖→再生成後に現在の画面・試合状態から BGM 復帰先を復元する
function bgmRestoreAfterContextReset(savedLoop = null) {
  if(typeof soundtrackSessionOpen==='function'&&soundtrackSessionOpen()){soundtrackAudioReady();return;}
  bgmPaused = null; bgmPausedAt = -1;
  if (isLabOpen() || (settingsOpen() && setFrom === 'battle')) {
    bgmTarget = null; bgmWant = false;
    return;
  }
  const sk = screenBgmKey(phase);
  if (sk) {
    const off = (savedLoop && savedLoop.key === sk) ? savedLoop.offset : 0;
    bgmTarget = null;
    bgmSetLoop(sk, BGM.fadeSwitch, off);
    return;
  }
  if (phase === 'play' && S && S.started && !S.ended) {
    const url = bgmBattleUrl();
    if (!url) { bgmTarget = null; bgmWant = false; return; }
    const key = bgmBattleKey(), vol = bgmVolFor(key);
    bgmCurUrl = url;
    bgmTarget = { mode: 'battle', key, url, vol, matchId: bgmMatchSeq };
    bgmWant = true;
    if (RULES.bgm === 'on' && audioCanRun() && !document.hidden) {
      bgmResumeTarget(BGM.fadeIn);
    }
    return;
  }
  if (isResultRevealed()) {
    // リザルト画面ではジングルを再演せず、結果 BGM へ移行する
    jingleStop();
    bgmTarget = null;
    const off = (savedLoop && savedLoop.key === 'result') ? savedLoop.offset : 0;
    bgmSetLoop('result', BGM.fadeResultIn, off);
    return;
  }
  bgmTarget = null; bgmWant = false;
}
// 画面表示中の音声中断(visibilitychange を伴わない suspended/interrupted)から復帰した際に、対戦 BGM の再生位置ズレを検出・再同期する
function bgmResyncAfterResume() {
  if (!bgmActive || !actx || !audioCanRun() || isLabOpen() || document.hidden) return;
  if (bgmTarget && !bgmTargetMatchesCurrent()) {
    bgmStop(0.05);
    return;
  }
  if (bgmActive.mode !== 'battle') return;
  if (RULES.bgm !== 'on') { bgmFadeOutActive(0.05); return; }
  const rec = bgmActive;
  const curPos = rec.startOffset + Math.max(0, actx.currentTime - rec.startedAt) * rec.rate;
  const wantOffset = bgmBattleOffset();
  const wantPos = wantOffset * rec.rate;
  if (Math.abs(wantPos - curPos) <= (BGM.resyncDrift || 0.35)) return; // 通常再生中・許容誤差内なら不要な再起動を行わない
  if (wantPos >= rec.duration) { bgmFadeOutActive(0.05); return; }
  const t = bgmTarget;
  const e = bgmEntry(rec.url);
  if (!e || !e.buf || !t || t.mode !== 'battle') return;
  const seq = ++bgmPlaySeq;
  bgmStartNode(e, { mode: 'battle', key: t.key, url: t.url, vol: t.vol, offset: wantOffset, fadeIn: BGM.fadeIn, seq, matchId: t.matchId });
}
// スマホブラウザ等の自動再生制限・バックグラウンド/表示中の中断復帰: AudioContext が running になった瞬間に待機中 BGM を再開または再同期
function bgmSyncOnUnlock(fromResume = false) {
  if(typeof soundtrackSessionOpen==='function'&&soundtrackSessionOpen()){soundtrackAudioReady();return;}
  if (!audioCanRun() || isLabOpen() || document.hidden) return;
  if (typeof sePreloadUi === 'function') sePreloadUi();
  if (fromResume && bgmActive) { bgmResyncAfterResume(); return; }
  if (bgmTarget && !bgmActive && !jingleActive && !jinglePending && RULES.bgm === 'on') bgmResumeTarget(BGM.fadeSwitch);
}
// v0.38 2-1 レビュー対応:ジングルの読み込み中・再生中に消音(SE 個別ミュート・SE 0%・一括ミュート)にしたら、
// ジングルをやめて結果 BGM へ移る(効果音 OFF にしたときと同じ。消音を解いてもジングルには戻らない)。saveMix から呼ぶ
function onMixChange() {
  if(typeof refreshSoundtrack==='function')refreshSoundtrack();
  if ((jingleActive || jinglePending) && jingleSilenced()) {
    const inRes = (phase === 'finish' || phase === 'result') && !settingsOpen() && !isLabOpen();
    jingleStop();
    if (inRes && isResultRevealed()) bgmSetLoop('result', BGM.fadeResultIn);
  }
}
// オプション画面での BGM / 効果音 ON/OFF の即時反映
function onAudioOptionChange(k, v) {
  updateAudioOutputs();
  if (k === 'bgm') {
    if (v !== 'on') { stopTrackPreview(false); bgmFadeOutActive(0.2); bgmPaused = null; } // v0.37 BGM を OFF にしたら、サントラの試聴も止める
    else {
      ensureAudio();
      if (!(settingsOpen() && setFrom === 'battle') && !jingleActive) {
        if (!bgmTarget) {
          const sk = screenBgmKey(phase);
          if (sk) { bgmSetLoop(sk, BGM.fadeSwitch); return; }
        }
        bgmResumeTarget(BGM.fadeSwitch);
      }
    }
  } else if (k === 'sound') {
    if (v !== 'on' && (jingleActive || jinglePending)) {
      const inRes = (phase === 'finish' || phase === 'result') && !settingsOpen() && !isLabOpen();
      jingleStop();
      if (inRes) bgmSetLoop('result', BGM.fadeResultIn);
    }
  } else if (k === 'voice') {
    if (v !== 'on') voiceStop();
    else if (actx) voicePreloadAll();
  }
}
// リザルト勝敗判定(プレイヤー側): 1対1・チーム戦・3〜4人戦すべてで既存の勝敗基準と一致
function resultOutcome(R) {
  if (!R) return 'draw';
  const { cs, rk, n } = R, tops = topsOf(rk), solo = tops.length === 1, me = rk[0];
  return n === 2 ? (cs[0] > cs[1] ? 'win' : cs[0] < cs[1] ? 'lose' : 'draw') : me === 1 ? (solo ? 'win' : 'draw') : 'lose';
}
// v0.38 2-1 レビュー対応:SE の個別ミュート・SE 音量 0%・一括ミュートのどれかなら、勝敗ジングルは鳴らさない(読み込みも待ちもしない)。
// 結果 BGM は、そのまま BGM の音量・ミュートに従う
function jingleSilenced() { return !!(OPTIONS.muted || OPTIONS.soundMuted || !(OPTIONS.soundVolume > 0)); }
function resultAudioPreload(kind) {
  if (!actx || isLabOpen()) return;
  if (RULES.sound === 'on' && !jingleSilenced()) { const ju = jingleUrlFor(kind); if (ju) audioLoadUrl(ju, false); }
  if (RULES.bgm === 'on' && ASSETS.bgm.result) audioLoadUrl(ASSETS.bgm.result, false);
}
function jingleStop() {
  jingleSeq++;
  jinglePending = false;
  if (jingleTimer) { clearTimeout(jingleTimer); jingleTimer = null; }
  const rec = jingleActive;
  jingleActive = null;
  if (!rec) return;
  try { rec.src.onended = null; } catch (_) {}
  try { rec.src.stop(); } catch (_) {}
  try { rec.src.disconnect(); } catch (_) {}
  try { rec.gain.disconnect(); } catch (_) {}
}
function resultAudioStart(kind) {
  jingleStop();
  if (isLabOpen()) return;
  const seq = ++jingleSeq;
  const goResultBgm = (invalidateSeq = false) => {
    if (seq !== jingleSeq) return;
    if (invalidateSeq) jingleSeq++; // タイムアウト超過後に遅れて読み込まれたジングルを絶対に再生させない
    jinglePending = false;
    if (jingleTimer) { clearTimeout(jingleTimer); jingleTimer = null; }
    if (!isResultRevealed() || isLabOpen()) return;
    bgmSetLoop('result', BGM.fadeResultIn);
  };
  const ju = jingleUrlFor(kind);
  // 効果音 OFF・消音中(v0.38 2-1)またはジングル未設定・AudioContext 不可の場合は待機せず即リザルト BGM へ移行。
  // goResultBgm(true) で世代を進めるので、あとで消音を解いても、省いたジングルは鳴らない
  if (RULES.sound !== 'on' || jingleSilenced() || !ju || !audioCanRun() || document.hidden) {
    goResultBgm(true);
    return;
  }
  jinglePending = true;
  const waitMs = Math.max(0, BGM.jingleWaitMs || 1000);
  const waitStart = performance.now();
  const playBuf = (e, checkDeadline = false) => {
    if (seq !== jingleSeq) return;
    if (checkDeadline && performance.now() - waitStart >= waitMs) { goResultBgm(true); return; }
    jinglePending = false;
    if (jingleTimer) { clearTimeout(jingleTimer); jingleTimer = null; }
    if (!isResultRevealed() || isLabOpen()) return;
    if (!e || !e.buf || RULES.sound !== 'on' || jingleSilenced() || !audioCanRun() || document.hidden) { goResultBgm(true); return; }
    try {
      const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime;
      s.buffer = e.buf; s.loop = false;
      g.gain.setValueAtTime(jingleVolFor(kind), t);
      s.connect(g).connect(audioOutput('sound'));
      const rec = { src: s, gain: g, kind, seq };
      jingleActive = rec;
      s.onended = () => {
        if (jingleActive === rec) jingleActive = null;
        try { s.disconnect(); } catch (_) {}
        try { g.disconnect(); } catch (_) {}
        goResultBgm(false);
      };
      s.start(t, 0);
    } catch (_) {
      jingleActive = null;
      goResultBgm(true);
    }
  };
  const cached = bgmEntry(ju);
  if (cached && cached.buf) { playBuf(cached, false); return; }
  // 読み込み待機時間に上限(暫定 1 秒)を設け、超過したらジングルをスキップしてリザルト BGM へ移行(タイマー発火前でも完了時に経過時間を確認)
  jingleTimer = setTimeout(() => {
    jingleTimer = null;
    goResultBgm(true);
  }, waitMs);
  audioLoadUrl(ju, false).then(loaded => playBuf(loaded, true));
}
// 画面が隠れたら止め、戻ったら元の位置から続ける(対戦中は試合経過 S.t に同期、ループBGMは一時停止位置から再開。suspended/interrupted 復旧対応)
function bgmVisible(on) {
  if (typeof soundtrackSessionOpen === 'function' && soundtrackSessionOpen()) {
    soundtrackVisibility(on);
    if (on) {
      if (actx && actx.state !== 'running') ensureAudio(false);
      return;
    }
  }
  if(on&&battlePaused())return;
  if (!on && trackPreview && !(typeof soundtrackSessionOpen==='function'&&soundtrackSessionOpen())) stopTrackPreview();
  if (!on) {
    voiceStopActive();
    if (typeof crowdVisible === 'function') crowdVisible(false);
    if (jingleActive || jinglePending) {
      jingleStop();
      if ((phase === 'finish' || phase === 'result') && !settingsOpen() && !isLabOpen()) {
        const url = ASSETS.bgm.result;
        bgmTarget = url ? { mode: 'loop', key: 'result', url, vol: bgmVolFor('result') } : null;
        bgmPaused = bgmTarget ? { ...bgmTarget, offset: 0 } : null;
      }
    }
    if (bgmActive && actx) {
      const rec = bgmActive;
      const off = rec.mode === 'battle'
        ? bgmBattleOffset()
        : ((rec.startOffset + Math.max(0, actx.currentTime - rec.startedAt) * rec.rate) % rec.duration + rec.duration) % rec.duration;
      bgmPaused = { mode: rec.mode, key: rec.key, url: rec.url, vol: bgmVolFor(rec.key), matchId: bgmTarget ? bgmTarget.matchId : undefined, offset: off };
      bgmPausedAt = rec.mode === 'battle' ? clock : -1;
      bgmFadeOutActive(0.05);
    }
  } else {
    if (isLabOpen() || document.hidden) return;
    if (bgmTarget && !bgmTargetMatchesCurrent()) {
      bgmTarget = null; bgmWant = false; bgmPaused = null; bgmPausedAt = -1;
      return;
    }
    if (bgmTarget && RULES.bgm === 'on' && !bgmActive && !jingleActive && !jinglePending) {
      bgmPausedAt = -1;
      if (actx && actx.state !== 'running') {
        // suspended / interrupted の復旧を試み、拒否された場合は bgmTarget を保持して次のユーザー操作で再開する
        ensureAudio();
      } else if (audioCanRun()) {
        bgmResumeTarget(bgmTarget.mode === 'battle' ? BGM.fadeIn : BGM.fadeSwitch);
      }
    }
    if (typeof crowdVisible === 'function') crowdVisible(true);
  }
}
// 自動再生制限・バックグラウンド中断からの解除フック(起動時に1回だけ登録し、イベントリスナー重複・リークを防止)
(() => {
  const onGesture = (e) => {
    if (typeof ensureLoop === 'function') ensureLoop(false);
    // Tab / Shift+Tab 等のフォーカス移動・修飾キー単独押下では音声解禁を実行しない(本来のフォーカス移動は妨げない)
    if (e && e.type === 'keydown') {
      const k = e.key, c = e.code;
      if (k === 'Tab' || c === 'Tab' || k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta') return;
    }
    // タイトルの BGM 切替ボタン(v0.35〜v0.37)・SOUND ボタン(v0.38)押下時は click ハンドラで ON/OFF 反映後に判断する(OFF 操作時の誤再生防止)
    if (e && e.target && e.target.closest && e.target.closest('#tBgm, #tSound')) return;
    const needSt = typeof soundtrackNeedsKick === 'function' && soundtrackNeedsKick();
    if (!actx || actx.state !== 'running' || audioNeedsRebuild || bgmInterrupted || needSt) ensureAudio(true);
  };
  for (const ev of ['pointerdown', 'touchstart', 'touchend', 'keydown', 'click']) {
    document.addEventListener(ev, onGesture, { capture: true, passive: true });
  }
  // 2026-12-21 オープニングの SKIP(index.html の読み込みの見張り)が、押下のイベントの中から同じ解禁処理を呼ぶ(見張りが入力をタイトルへ渡さないため、上のリスナーには届かない)
  window.__tcAudioGesture = onGesture;
})();
// テスト・計測用フック(ゲームコアには非公開)
window.__bgm = {
  BGM, bgmCache, bgmFading, bgmMeasureEnd, bgmRateFor, bgmRate, bgmBattleUrl, bgmPickNextBattle,
  bgmSetLoop, bgmPlay, bgmStop, bgmVisible, bgmRestoreCurrent, bgmResyncAfterResume, bgmSyncOnUnlock,
  bgmPruneBattleCache, bgmPruneForMatch, isBattleUrl, isResultRevealed,
  audioLoadUrl, resultOutcome, resultAudioStart, jingleStop, jingleSilenced, onMixChange, screenBgmKey, bgmTargetMatchesCurrent,
  getState: () => ({
    target: bgmTarget ? { ...bgmTarget } : null,
    active: bgmActive ? { mode: bgmActive.mode, key: bgmActive.key, url: bgmActive.url, rate: bgmActive.rate, startOffset: bgmActive.startOffset, duration: bgmActive.duration } : null,
    jingle: jingleActive ? { kind: jingleActive.kind, seq: jingleActive.seq } : null,
    jinglePending,
    fadingCount: bgmFading.size,
    queue: bgmQueue.map(x => x.id),
    lastBattleId: bgmLastBattleId,
    curBattle: bgmCurBattle ? { ...bgmCurBattle } : null,
    actxState: actx ? actx.state : null,
    battleCachedUrls: [...bgmCache.entries()].filter(([u, e]) => e.buf && isBattleUrl(u)).map(([u]) => u),
    allCachedUrls: [...bgmCache.entries()].filter(([, e]) => e.buf).map(([u]) => u),
  }),
  resetQueue: () => { bgmQueue = []; bgmLastBattleId = null; bgmCurBattle = null; },
};
