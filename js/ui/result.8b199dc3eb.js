// tric crac js/ui/result.js — 結果発表・勝者の表示・敗者の台詞(v0.35 の UI スクリプト 4675〜5021 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 結果発表(v0.8) =====
/* 流れ: 終了(FINISH) → 「結果発表」 → 戦績発表(4人の撃破・被弾・被撃破) → 特別賞発表(各部門の受賞者と追加ファン)
         → 公開(勝者のキャラと名前・勝敗文言・結果音・敗者の台詞。上部HUDに全報酬を反映した最終人数) → ボタン
   2026-12-19 リザルト演出の刷新:戦績・特別賞の段を足した。特別賞のファンは core.js の試合終了の精算(grantSpecialAwards)で
   一度だけ足してあり、ここは表示するだけ(演出の進み方・スキップで報酬・勝敗は変わらない。二重加算しない)
   v0.26 勝利の花火(打ち上げ予告・勝者色の花火)はやめ、勝者のキャラを大きく出して、敗者が台詞を発射する演出にした
   - 結果(RESULT)は試合終了の瞬間に一度だけ作って凍結する。step() の終了処理(終了前の起爆数で連鎖報酬を精算)後の観客比率で決めるので、演出中に数値が変わることはない
   - 背景と台詞は別のキャンバス(#fxTop)に描くだけ。盤面・得点・当たり判定・ゲームの乱数には一切触れない
   - 段階は phase='finish' の間、ループの経過時間 rs.t で進める(setTimeoutは使わない)。詳細を出した時点で phase='result' */
const RESULT_T = {
  ANNOUNCE: 0.6, // FINISH! を下げて「結果発表」を出す
  STATS: 1.4,    // 戦績発表(2026-12-19)
  AWARDS: 4.4,   // 特別賞発表(2026-12-19)
  ROLL: 7.4,     // ロール音(数値・順位・勝者はまだ出さない)。旧 1.4
  REVEAL: 8.4,   // 公開:勝者のキャラと名前・勝敗文言・結果音。敗者の台詞の発射もここから。旧 2.4
  DETAIL: 9.2,   // ボタン。ここから 0.8 秒でフェードイン。旧 3.2
  SKIP_OK: 0.6,  // 終了直後の連打でスキップしないよう、この秒数まではスキップを受け付けない
  REMATCH_GUARD: 0.5, // 詳細を出してから「もう一回」を受け付けるまでの秒(連打・長押しでの誤再戦防止)
};
let RESULT = null; // 凍結した観客得点と順位・文言種別・分析用戦績
let rs = null;     // 演出の状態 { t, stage, revealed, skipped, detailClock, blockKeys }
const downKeys = new Set(); // いま押されているキー(詳細を出した瞬間に押しっぱなしのキーでは再戦しない)
const calm = () => RULES.motion === 'less';
const topsOf = rk => rk.map((r, k) => r === 1 ? k : -1).filter(k => k >= 0);

// 試合終了:結果を凍結し、FINISH! を出しながら戦場全体へズームアウト
function onMatchEnd(st) {
  if (st !== S || phase !== 'play' || !st.ended) return;
  const verdict = audienceResult(st), cs = verdict.scores;
  RESULT = Object.freeze({ cs: Object.freeze(cs), rk: Object.freeze(ranksOf(cs)), n: cs.length, kind: verdict.kind, units: verdict.units, gap: verdict.gap,
    hits: Object.freeze(st.players.map(p => p.hits)), unburst: st.unburst || 0,
    // 2026-12-19 戦績(撃破=敵の撃破、被弾=受けたHITすべて、被撃破=退場の回数)と特別賞(core.js で確定済み。null は観客なしの試合)
    board: Object.freeze(st.players.map(p => Object.freeze({ ko: p.knockouts, hit: p.hits, down: p.defeats }))),
    awards: st.audience ? st.audience.awards : null,
    // チーム戦:cs・rk はチームごと。teams=[{ members }](個人戦は null・リーダー無し)
    teams: st.teamFmt ? Object.freeze(st.teams.map(t => Object.freeze({ members: Object.freeze([...t.members]) }))) : null, teamFmt: st.teamFmt || '' });
  LAST_RECORD = buildMatchRecord(st); // v0.26 通常の対戦でも詳細戦績を作って持っておく(画面には出さない。外部への送信・保存はしない)
  if (DEBUG.on) dbgRecord(st, LAST_RECORD); // デバッグ対戦:詳細戦績を確定して記録する(CSV用)
  bgmStop(BGM.fadeOut); // v0.24 FINISH! で BGM を小さくして止める(結果発表の音を聞かせる)
  resultAudioPreload(resultOutcome(RESULT)); // v0.32 勝敗ジングルとリザルトBGMを結果公開前に先読み
  rs = { t: 0, stage: 'finish', revealed: false, skipped: false, detailClock: 0, blockKeys: new Set() };
  phase = 'finish'; showAll = true; releaseInputs();
  $('app').classList.toggle('calm', calm());
  if (calm()) { // 大きなズームの代わりに、全体表示へ切り替えて短くフェード
    VIEW = targetView = S.N; CS = W / VIEW; cam.x = cam.y = 0;
    const sw = $('stageWrap'); sw.classList.remove('fade'); void sw.offsetWidth; sw.classList.add('fade');
  }
  triggerBannerFx('finish'); voiceCue('finish', 'end');
  if (typeof crowdPlay === 'function') crowdPlay('applause');
  updatePadUI();
}
function advanceResult() {
  const T = RESULT_T, t = rs.t;
  if (rs.stage === 'finish' && t >= T.ANNOUNCE) stageAnnounce();
  if (rs.stage === 'announce' && t >= T.STATS) stageStats();
  if (rs.stage === 'stats' && t >= T.AWARDS) stageAwards();
  if (rs.stage === 'awards' && t >= T.ROLL) stageRoll();
  if (rs.stage === 'roll' && t >= T.REVEAL) stageReveal();
  if (rs.stage === 'reveal' && t >= T.DETAIL) stageDetail();
}
// 演出中のスキップ:同じ確定結果の詳細画面まで進める(再戦はしない)。戦績・特別賞の途中からも同じ。報酬は試合終了で確定済みなので結果は変わらない
function skipResult() {
  if (phase !== 'finish' || !rs || rs.t < RESULT_T.SKIP_OK) return;
  rs.skipped = true; rs.t = Math.max(rs.t, RESULT_T.DETAIL); advanceResult();
}
// 結果バナーの部品を出し分ける。parts に無い部品は隠す
function showParts(parts) {
  for (const id of ['bnBig', 'bnBoard', 'bnHero', 'bnWin', 'bnMe', 'rGauge', 'bnSub', 'bnDetail']) $(id).classList.toggle('off', !parts.includes(id));
  $('banner').classList.toggle('board', parts.includes('bnBoard'));
  $('banner').querySelector('.btns').classList.toggle('off', !parts.includes('btns'));
}
function setBig(text, cls) { const el = $('bnBig'); el.className = 'big'; void el.offsetWidth; el.textContent = text; if (cls) el.classList.add(cls); }
function stageAnnounce() {
  rs.stage = 'announce';
  const cd = $('cd'); if (cd.textContent) { cd.className = ''; void cd.offsetWidth; cd.className = 'finishOut'; }
  if (bannerFx.kind === 'finish' && bannerFx.outT < 0) bannerFx.outT = 0; // v0.33 ふぃにっしゅ！画像も既存 finishOut と同期して退場
  const b = $('banner'); b.classList.add('pre'); b.style.display = 'flex'; b.scrollTop = 0;
  const bb = b.querySelector('.bnBody'); if (bb) bb.scrollTop = 0;
  showParts(['bnBig']); setBig('結果発表', 'announce');
}
// ----- 2026-12-19 戦績発表・特別賞発表 -----
const AWARD_TEXT = { ko: { name: '撃破王', unit: v => `${v}撃破` }, survivor: { name: 'サバイバー', unit: v => `被弾${v}` }, chain: { name: '連鎖王', unit: v => `${v}連鎖` } };
const boardWho = id => `<span class="rbWho">${charInlineIconHtml(STYLE[id].id, STYLE[id].main)}<span class="rbName">${STYLE[id].name}</span><small>${playerLabel(id)}</small></span>`;
const boardColor = id => RESULT && RESULT.teams ? TSTYLE[RESULT.teams.findIndex(t => t.members.includes(id))].main : STYLE[id].main;
function boardStatsHtml(R) {
  const row = id => { const b = R.board[id]; return `<div class="rbRow" data-board-player="${id}" style="--rc:${boardColor(id)}">${boardWho(id)}`
    + `<span class="rbVal" data-k="ko"><i>撃破</i><b>${b.ko}</b></span><span class="rbVal" data-k="hit"><i>被弾</i><b>${b.hit}</b></span><span class="rbVal" data-k="down"><i>被撃破</i><b>${b.down}</b></span></div>`; };
  return `<div class="rbRows">${R.board.map((_, id) => row(id)).join('')}</div>`;
}
function boardAwardsHtml(R) {
  const rows = (R.awards || []).map(a => { const T = AWARD_TEXT[a.key];
    const medalUrl = ASSETS.ui && ASSETS.ui.awards && ASSETS.ui.awards[a.key];
    const medal = medalUrl ? `<img class="rbAwardMedal" src="${medalUrl}" alt="" onerror="this.style.display='none'">` : '';
    const who = a.winners.length ? a.winners.map(boardWho).join('') : '<span class="rbNone">該当者なし</span>';
    return `<div class="rbRow rbAwardRow" data-award="${a.key}"><span class="rbAward">${medal}<span>${T.name}</span></span><span class="rbWinners">${who}</span>`
      + `<span class="rbGain">${a.winners.length ? `${T.unit(a.value)}<b>+${fanFormat(a.fans)}人</b>` : ''}</span></div>`; });
  return `<div class="rbRows">${rows.join('')}</div>`;
}
function stageStats() {
  rs.stage = 'stats';
  if (!RESULT.awards) return; // 観客のない試合(練習場など)は戦績・特別賞を出さない
  $('bnBoard').innerHTML = boardStatsHtml(RESULT); $('bnBoard').dataset.stage = 'stats';
  showParts(['bnBig', 'bnBoard']); setBig('戦績発表', 'announce');
}
function stageAwards() {
  rs.stage = 'awards';
  if (!RESULT.awards) return;
  $('bnBoard').innerHTML = boardAwardsHtml(RESULT); $('bnBoard').dataset.stage = 'awards';
  showParts(['bnBig', 'bnBoard']); setBig('特別賞発表', 'announce');
}
function stageRoll() {
  rs.stage = 'roll';
  showParts(['bnBig']);
  if (rs.skipped) return;
  setBig('結果発表', 'roll');
  sfx('roll');
}
// 割合の表示。丸めると同じになるのにマス数が違う人がいるときは小数1桁まで出す(順位はマス数で決まる)
function pctTexts(cs, total) {
  const r = cs.map(c => Math.round(c / total * 100));
  const clash = cs.some((c, i) => cs.some((d, j) => j !== i && d !== c && r[i] === r[j]));
  return cs.map(c => (c / total * 100).toFixed(clash ? 1 : 0));
}
// v0.34 小型アイコン HTML ヘルパー(読み込み済みなら正面顔アイコン、失敗・未読込時は推しマークへフォールバック)
function charInlineIconHtml(chId, col) {
  const ic = charIconImg(chId), ch = charById(chId);
  if (ic) return `<img class="hudCharIc" src="${ic.src}" alt="" style="--cc:${col || ch.color}">`;
  return USE_EMOJI_MARK ? ch.mark : ch.markAlt;
}
// チームの札(色=固定チームカラー・メンバー全員の顔アイコン)とメンバー一覧(リーダー・王冠なし)
const teamTag = t => {
  const icons = RESULT && RESULT.teams && RESULT.teams[t]
    ? RESULT.teams[t].members.map(id => charInlineIconHtml(STYLE[id].id, STYLE[id].main)).join('')
    : '';
  return `<span class="pmark" style="background:${TSTYLE[t].main}">${icons} ${t === 0 ? 'あなたのチーム' : 'あいてのチーム'}</span>`;
};
const teamMembers = t => RESULT.teams[t].members.map(id => `${STYLE[id].mark}${playerLabel(id)}(${STYLE[id].name})`).join('・');
/* v0.26 勝敗の形:勝者(中央に出すキャラ)・敗者(台詞を発射するキャラ)・見出し・色
   - 個人戦:単独1位が勝者。1対1の同点と全員同点は引き分け。3〜4人で1位が同点のときは、その人たちを並べて「同率1位」(1位でない人は敗者)
   - チーム戦:勝ったチームの全員が勝者(対等・王冠なし)、負けたチームの全員が敗者。相手別の台詞は勝ったチーム全員のキャラから選ぶ
   - 引き分け:勝者・敗者なし(台詞は発射しない)。中央には同点の全員を出す */
const VICTORY_TEXT = { common: { tie: '引き分け', shared: '同率優勝', narrow: '辛勝！', win: '勝ち！', dominant: '圧勝！！' }, characters: {} };
function victoryText(charId, kind) { return VICTORY_TEXT.characters[charId]?.[kind] || VICTORY_TEXT.common[kind]; }
function resultShape(R) {
  const tops = topsOf(R.rk), all = R.cs.map((_,id) => id), solo = tops.length === 1;
  const chOf = id => S.players[id].char;
  if (R.teams) {
    if (!solo) return { draw:true, heroes:R.teams.flatMap(t=>t.members), losers:[], winChars:[], cols:['#ffe27a'], big:VICTORY_TEXT.common.tie };
    const team=tops[0], heroes=R.teams[team].members.slice();
    return { draw:false, heroes, losers:R.teams[1-team].members.slice(), winChars:heroes.map(chOf), cols:[TSTYLE[team].main], team,
      big:`${team===0?'あなたのチーム':'あいてのチーム'}の${VICTORY_TEXT.common[R.kind]}` };
  }
  if (!solo) return { draw:tops.length===R.n, heroes:tops, losers:all.filter(id=>!tops.includes(id)), winChars:tops.map(chOf), cols:tops.map(id=>STYLE[id].main),
    big:tops.length===R.n?VICTORY_TEXT.common.tie:`${tops.map(id=>STYLE[id].name).join('と')}の${VICTORY_TEXT.common.shared}` };
  const id=tops[0];
  return { draw:false, heroes:[id], losers:all.filter(k=>k!==id), winChars:[chOf(id)], cols:[STYLE[id].main], big:`${STYLE[id].name}の${victoryText(chOf(id),R.kind)}` };
}
function stageReveal() {
  rs.stage = 'reveal'; rs.revealed = true; clearCd(); clearBannerFx();
  const R = RESULT, { cs, rk, n } = R, tops = topsOf(rk), me = rk[0], solo = tops.length === 1;
  const shape = rs.shape = resultShape(R);
  const b = $('banner'); b.classList.remove('pre', 'lit'); b.classList.add('res'); $('app').classList.add('inRes');
  // 見出し(勝者名)と勝者のキャラ。見出しの色は勝者の色(引き分けは金色)
  setBig(shape.big, 'reveal'); const big = $('bnBig'); big.classList.add('win'); big.style.color = shape.draw ? '#ffe27a' : shade(shape.cols[0], 0.45); // 勝者の色を明るくして、同じ色の背景の光の上でも読めるようにする
  drawHero(shape.heroes);
  // 勝者の札(1対1の同キャラ対戦でも、あなた/CPU のどちらが勝ったか分かるように)
  let win;
  if (R.teams) win = shape.draw ? `${teamTag(0)} と ${teamTag(1)} は同点` : `勝者 ${teamTag(shape.team)}<br><small>${teamMembers(shape.team)}</small>`;
  else if (shape.draw) win = tops.length === n && n > 2 ? `全員同点 ${tops.map(k => tagOf(k)).join(' ')}` : `${tops.map(k => tagOf(k)).join(' と ')} は同点`;
  else win = `${solo ? '勝者' : '同率1位'} ${tops.map(k => tagOf(k)).join(' ')}`;
  $('bnWin').innerHTML = win;
  $('bnSub').textContent = ''; $('rGauge').innerHTML = '';
  // 2026-12-17 軽微UI一括改修⑦:操作ボタンの段(この時点では見えない。CSS の #banner.res .btns.off で場所だけ確保)の並びを先に決め、
  // ボタンが出るとき(stageDetail)に中央寄せの結果表示が上へずれないようにする
  $('bnSelect').style.display = DEBUG.on ? 'none' : '';
  for (const id of ['bnSame', 'bnDbg', 'bnCsv']) $(id).style.display = DEBUG.on ? '' : 'none';
  showParts(['bnBig','bnHero','bnWin']);
  resStart(shape); // 背景の色と敗者の台詞(CPUは自動、プレイヤーは花火ボタン/Space)
  if (VOICE.stopOnReveal) voiceStopActive(); // v0.33 必要時に FINISH ボイスと勝敗ジングルの重なりを抑える調整口
  resultAudioStart(resultOutcome(R)); // v0.32 勝敗ジングル(1回)→終了後に共通リザルトBGMへ移行(無効・失敗時は即リザルトBGM)
  updateHUD(); // 上部ゲージの非表示もここで解除
}
function stageDetail() {
  rs.stage = 'detail'; phase = 'result'; rs.detailClock = clock; rs.blockKeys = new Set(downKeys);
  const R = RESULT, { cs, rk, n } = R, tops = topsOf(rk), solo = tops.length === 1;
  $('bnDetail').innerHTML = ''; // DEBUGもリザルトの中央には最終人数・割合・得点差を出さない(最終人数は上部HUDの応援ファンに出す。scoreHidden)。分析データはLAST_RECORD/LABに保持。
  $('bnSelect').style.display = DEBUG.on ? 'none' : '';
  for (const id of ['bnSame', 'bnDbg', 'bnCsv']) $(id).style.display = DEBUG.on ? '' : 'none';
  showParts(['bnBig', 'bnHero', 'bnWin', 'btns']);
  for (const el of [$('bnDetail'), $('banner').querySelector('.btns')]) { el.classList.remove('fadeIn'); void el.offsetWidth; el.classList.add('fadeIn'); }
  $('banner').classList.remove('pre', 'lit');
  updatePadUI();
}
const canRematch = () => phase === 'result' && rs && clock - rs.detailClock >= RESULT_T.REMATCH_GUARD;
// 演出の後片付け(再戦・設定変更・タイトル・キャラ選択)。前の試合の表示・台詞・予約した音を残さない
function clearResultFx() {
  RESULT = null; rs = null;
  resStop();
  jingleStop(); // v0.32 リザルト離脱・再戦時に再生中の勝敗ジングルを確実に停止
  clearBannerFx();
  if (resBus) { try { resBus.disconnect(); } catch (_) {} resBus = null; }
  const b = $('banner'); b.style.display = 'none'; b.classList.remove('pre', 'lit', 'res', 'hasTaunt'); $('app').classList.remove('inRes');
  for (const id of ['bnWin', 'bnMe', 'bnSub', 'bnDetail', 'rGauge', 'bnBoard']) $(id).innerHTML = '';
  delete $('bnBoard').dataset.stage; b.classList.remove('board');
  const big = $('bnBig'); big.style.color = ''; setBig('', null); $('stageWrap').classList.remove('fade');
  const h = $('bnHero'); h.classList.remove('bob'); h.width = h.height = 1;
  $('fwCount').classList.remove('off');
  $('fireBtn').classList.remove('off', 'taunt', 'locked', 'down');
}

// ----- v0.26 勝者のキャラ(2026-12-22 第三工程:対戦設定画面と同等サイズへ拡大・身長比率維持・足元サークルなし) -----
function drawHero(ids, keepAnim = false) {
  const cvH = $('bnHero'), k = Math.max(1, ids.length), land = isLandscapeMobile();
  const maxH = land ? (window.innerHeight <= 360 ? 116 : 176) : (W <= 420 ? 188 : 330);
  const ratio = land ? 0.48 : (W <= 340 ? 0.40 : W <= 420 ? 0.44 : 0.48);
  const minH = land ? (window.innerHeight <= 360 ? 84 : 108) : (W <= 340 ? 96 : W <= 420 ? 112 : 140);
  const H = Math.round(Math.max(minH, Math.min(maxH, W * ratio)));
  const maxW = land ? Math.min(W, Math.floor(window.innerWidth * 0.46)) : W - 8;
  const r = Math.min(H * 0.36, (maxW - 16) / (k * 2.2)), w = Math.round(Math.min(maxW, Math.max(H * 0.92, k * r * 2.25 + 16)));
  cvH.width = Math.round(w * DPR); cvH.height = Math.round(H * DPR); cvH.style.width = w + 'px'; cvH.style.height = H + 'px';
  const c = cvH.getContext('2d'); c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, w, H);
  ids.forEach((id, i) => drawHeroBody(c, id, w / 2 + (i - (k - 1) / 2) * r * 2.15, H * 0.58, r));
  if (!keepAnim) { cvH.classList.remove('bob'); void cvH.offsetWidth; }
  cvH.classList.add('bob');
}
function drawHeroBody(c, id, x, y, r) {
  const sty = STYLE[id];
  const ringCol = (S && S.teamFmt && S.players[id]) ? TSTYLE[S.players[id].team].main : sty.main;
  const g = c.createRadialGradient(x, y, r * .5, x, y, r * 1.55); g.addColorStop(0, sty.main + 'aa'); g.addColorStop(1, sty.main + '00'); // 体のまわりの光(キャラ固有色)
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 1.55, 0, Math.PI * 2); c.fill();
  const vis = charVisualOf(sty.id), spr = vis ? charSpriteImg(sty.id, 'front') : null;
  if (spr && vis) {
    const footY = y + r * 0.92;
    c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(x, footY, r * .88, r * .24, 0, 0, Math.PI * 2); c.fill();
    const [ax, ay] = (vis.anchors && vis.anchors.front) || [0.5, 0.99];
    const unit = (r * 2.15) / CHAR_DRAW.refSpriteH;
    const dw = spr.naturalWidth * vis.scale * unit, dh = spr.naturalHeight * vis.scale * unit;
    const dx = x - dw * ax, dy = footY - dh * ay;
    c.save();
    c.imageSmoothingEnabled = CHAR_DRAW.smoothing;
    if (CHAR_DRAW.smoothing && c.imageSmoothingQuality) c.imageSmoothingQuality = CHAR_DRAW.smoothingQuality;
    c.drawImage(spr, dx, dy, dw, dh);
    c.restore();
    return;
  }
  c.fillStyle = 'rgba(0,0,0,.28)'; c.beginPath(); c.ellipse(x, y + r * .95, r * .85, r * .22, 0, 0, Math.PI * 2); c.fill(); // 影
  c.fillStyle = sty.body; c.strokeStyle = '#fff'; c.lineWidth = Math.max(2.5, r * .08);
  c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); c.stroke();
  if (sty.hatch) { // 同キャラ対戦の2P側:盤面と同じ斜線
    c.save(); c.beginPath(); c.arc(x, y, r - 1, 0, Math.PI * 2); c.clip();
    c.strokeStyle = 'rgba(255,255,255,.4)'; c.lineWidth = r * .18; c.beginPath();
    for (let k = -3; k <= 3; k++) { const o = k * r * .5; c.moveTo(x + o - r, y - r); c.lineTo(x + o + r, y + r); }
    c.stroke(); c.restore();
  }
  c.fillStyle = '#fff'; for (const s of [-1, 1]) { c.beginPath(); c.arc(x + s * r * .34, y - r * .1, r * .2, 0, Math.PI * 2); c.fill(); } // 目(盤面のキャラと同じ白い目)
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `${Math.round(r * .5)}px ${canvasFontFamily || 'sans-serif'}`; c.fillText(sty.mark, x, y + r * .45);
}

// ----- v0.26 敗者の台詞(#fxTop に描く。描画だけで、盤面・得点・ゲームの乱数 S.rng と Math.random には触れない) -----
// 2026-12-17 台詞のデータは data/char_lines.js(管理ツール tools/char_editor/ で編集。以前は index.html の #lineData)。形式・選び方は変えていない
const LOSER_LINES = charLineData();
// 候補:汎用の台詞+勝った相手(winChar)の台詞。自分と同じキャラに負けたときは汎用だけ
// 2026-12-15 もこ田めめめ追加で拡張(既存キャラの抽選は変わらない):
//   vs[勝者] は文字列(1つ)か配列(複数)。vsOnly に入れた勝者に負けたときは汎用を除き、その勝者の台詞だけから選ぶ
//   2026-12-26 発生確率(rates):汎用・勝者別のそれぞれの欄の中で合計 100%。欄どうしの割合は、これまでどおり台詞の個数の比(0% の台詞は数えない)
function loserLineGroups(selfChar, winChar) {
  const d = LOSER_LINES[selfChar] || {}, r = d.rates || {};
  const v = winChar && winChar !== selfChar && d.vs ? d.vs[winChar] : null;
  const own = v == null ? [] : Array.isArray(v) ? v : [v];
  const ownPool = charRatePool(own, (r.vs || {})[winChar]);
  if (own.length && Array.isArray(d.vsOnly) && d.vsOnly.includes(winChar)) return [ownPool];
  return [charRatePool(d.common || [], r.common), ownPool];
}
const loserLinePool = (selfChar, winChar) => loserLineGroups(selfChar, winChar).flatMap(g => g.items);
function pickLoserLine(selfChar, winChar, rnd) {
  const gs = loserLineGroups(selfChar, winChar), n = gs.reduce((a, g) => a + g.items.length, 0); if (!n) return '';
  let u = rnd() * n; // 乱数は 1 回だけ。確率が未設定なら、選ばれる台詞は以前と同じ
  for (const g of gs) { const k = g.items.length; if (u < k) return g.rates ? charRatePick(g, u / k) : g.items[Math.floor(u)]; u -= k; }
  return '';
}
const RES_FX = {
  maxLines: 24,        // 画面に同時に出す台詞の上限(超えたら古いものから消す。連打・長時間の負荷対策)
  humanGap: 0.12,      // プレイヤーの発射の最短間隔(秒。これより速い連打は捨てる)
  cpuFirst: [0.3, 1.1],// CPUの最初の発射までの秒
  cpuGap: [0.8, 1.9],  // CPUの自動発射の間隔(秒)
  angle: [4, 18],      // 真上からの傾き(度。端から見切れにくいよう出現位置に応じた向きにする)
  apex: [0.28, 0.44],  // いちばん高いところ(画面の下から、画面の高さに対する割合)。勝者のいる中央までは届かない
  size: [16, 25],      // 文字の大きさ(px。幅360pxの画面のとき。画面の幅に比例)
  maxWidth: 0.92,      // 2026-12-14 台詞の幅の上限(盤面の幅に対する割合。超える台詞だけ文字を縮める)
  grav: 1.18,          // 重力(画面の高さ/秒²)
};
const resFx = { on: false, t: 0, lines: [], confetti: [], sticks: [], losers: [], winChars: [], cols: [], draw: false, rnd: null, humanT: 0, dirty: false, fired: 0 };
const fxTop = $('fxTop'), ctx2 = fxTop.getContext('2d'), fxLines = $('fxLines'), ctx3 = fxLines.getContext('2d');
const between = (rnd, a) => a[0] + (a[1] - a[0]) * rnd();
function resStart(shape) {
  const rnd = rng32((RESULT_SEED() ^ 0x5eedf00d) >>> 0); // 演出用の乱数(ゲームの乱数とは別。試合の種から作るので同じ試合なら同じ並び)
  // 2026-12-22 第三工程:勝者推し色の紙吹雪と、画面下部・左右のサイリウム演出を初期化
  const heroCols = shape.heroes.length ? shape.heroes.map(id => (STYLE[id] && STYLE[id].main) || '#ffe27a') : shape.cols;
  const palette = [...heroCols, '#fff8dc', '#ffe27a'];
  const confetti = Array.from({ length: 48 }, () => ({
    x: rnd(), y: rnd(), vx: (rnd() - .5) * .06, vy: .11 + rnd() * .13,
    w: 5 + rnd() * 5, h: 3 + rnd() * 3.5, rot: rnd() * 6.283, vr: (rnd() - .5) * 5.5,
    sway: rnd() * 6.283, freq: 2 + rnd() * 2.5, col: palette[Math.floor(rnd() * palette.length)],
  }));
  // サイリウム:下端(左右寄り中心)16本 + 左端5本 + 右端5本（中央のキャラ・ボタン視認性を邪魔しない配置）
  const sticks = [];
  for (let i = 0; i < 16; i++) {
    const u = (i + .5) / 16;
    sticks.push({ x: .04 + u * .92, y: .93 + (rnd() - .5) * .05, side: u < .5 ? -1 : 1, len: .085 + rnd() * .03, freq: 4.5 + rnd() * 2.5, ph: rnd() * 6.283, col: heroCols[i % heroCols.length] });
  }
  for (let i = 0; i < 5; i++) {
    const v = .54 + i * .085;
    sticks.push({ x: .04 + rnd() * .05, y: v, side: 1, len: .08 + rnd() * .025, freq: 4.5 + rnd() * 2.5, ph: rnd() * 6.283, col: heroCols[i % heroCols.length] });
    sticks.push({ x: .96 - rnd() * .05, y: v, side: -1, len: .08 + rnd() * .025, freq: 4.5 + rnd() * 2.5, ph: rnd() * 6.283, col: heroCols[(i + 1) % heroCols.length] });
  }
  Object.assign(resFx, { on: true, t: 0, lines: [], confetti, sticks, draw: shape.draw, winChars: shape.winChars, cols: heroCols, rnd, humanT: 0, dirty: true, fired: 0,
    losers: shape.losers.map(id => ({ id, char: S.players[id].char, col: STYLE[id].main, human: id === 0, next: between(rnd, RES_FX.cpuFirst) })) });
}
const RESULT_SEED = () => (MATCH_META && MATCH_META.seed) || seed;
function resStop() { resFx.on = false; resFx.t = 0; resFx.lines = []; resFx.confetti = []; resFx.sticks = []; resFx.losers = []; resFx.dirty = true; drawResFx(); }
const humanIsLoser = () => resFx.on && resFx.losers.some(l => l.human);
// 2026-12-22 Ver.0.2.4 第二弾:敗者台詞が操作ボタン列(#banner .btns)と重ならない描画下端を計算
function resLinesClipBottom() {
  const btns = $('banner') && $('banner').querySelector('.btns');
  if (!btns || btns.classList.contains('off') || btns.offsetHeight <= 0) return W;
  const fxR = fxLines.getBoundingClientRect(), btR = btns.getBoundingClientRect();
  if (fxR.height <= 0 || btR.height <= 0) return W;
  const rel = (btR.top - fxR.top) * (W / fxR.height) - 4;
  return Math.max(40, Math.min(W, Math.floor(rel)));
}
function fireLine(L) {
  const R = resFx.rnd, winChar = resFx.winChars.length ? resFx.winChars[Math.floor(R() * resFx.winChars.length)] : null;
  const text = pickLoserLine(L.char, winChar, R); if (!text) return;
  const clipB = resLinesClipBottom();
  const g = RES_FX.grav * W, vy = -Math.sqrt(2 * g * between(R, RES_FX.apex) * clipB);
  const x0 = W * (0.28 + R() * 0.44);
  const dir = x0 < W * 0.44 ? 1 : x0 > W * 0.56 ? -1 : (R() < .5 ? -1 : 1);
  const ang = between(R, RES_FX.angle) * Math.PI / 180 * dir;
  let size = Math.round(between(R, RES_FX.size) * Math.max(.8, W / 360));
  // 2026-12-14 盤面の幅を超える長い台詞(シロの汎用台詞など)だけ文字を縮めて収める(文言は変えない。既存の台詞は幅を超えないので変わらない)
  ctx3.font = `900 ${size}px ${canvasFontFamily || 'sans-serif'}`;
  const tw = ctx3.measureText(text).width + size * .3, maxW = W * RES_FX.maxWidth;
  if (tw > maxW) size = Math.max(8, Math.floor(size * maxW / tw));
  resFx.lines.push({ text, by: L.id, x: x0, y: clipB + size * .6, vx: -vy * Math.tan(ang), vy, size, col: L.col, edge: shade(L.col, -0.62), rot: ang * .38, vr: ang * .28 });
  if (resFx.lines.length > RES_FX.maxLines) resFx.lines.splice(0, resFx.lines.length - RES_FX.maxLines);
  resFx.fired++;
}
// プレイヤーの発射(花火ボタン・Space)。敗者でないとき・速すぎる連打は何もしない
function humanFire() {
  const L = resFx.on && resFx.losers.find(l => l.human);
  if (!L || resFx.humanT > 0) return false;
  resFx.humanT = RES_FX.humanGap; fireLine(L); return true;
}
function updateResFx(dt) {
  if (!resFx.on) return;
  resFx.dirty = true; resFx.t += dt; resFx.humanT = Math.max(0, resFx.humanT - dt);
  if (!calm()) {
    for (const c of resFx.confetti) {
      c.y += c.vy * dt; c.x += (c.vx + Math.sin(resFx.t * c.freq + c.sway) * .045) * dt; c.rot += c.vr * dt;
      if (c.y > 1.05) { c.y = -0.04; c.x = ((c.x % 1) + 1) % 1; }
    }
  }
  for (const L of resFx.losers) if (!L.human) { L.next -= dt; if (L.next <= 0) { fireLine(L); L.next = between(resFx.rnd, RES_FX.cpuGap); } }
  const g = RES_FX.grav * W;
  for (const q of resFx.lines) { q.vy += g * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt; }
  resFx.lines = resFx.lines.filter(q => q.vy < 0 || q.y < W + q.size * 2); // 上がりきって、画面の下へ落ちきったら消す
}
function drawResSpot(c, ox, oy, tx, ty, spread, col, alpha) {
  const ang = Math.atan2(ty - oy, tx - ox), len = Math.hypot(tx - ox, ty - oy) * 1.45;
  const g = c.createLinearGradient(ox, oy, ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
  const rgb = hexRgb(col);
  g.addColorStop(0, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`);
  g.addColorStop(0.65, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${(alpha * .42).toFixed(3)})`);
  g.addColorStop(1, `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0)`);
  c.fillStyle = g;
  c.beginPath(); c.moveTo(ox, oy);
  c.lineTo(ox + Math.cos(ang - spread) * len, oy + Math.sin(ang - spread) * len);
  c.lineTo(ox + Math.cos(ang + spread) * len, oy + Math.sin(ang + spread) * len);
  c.closePath(); c.fill();
}
function drawResFx() {
  if (!resFx.dirty) return;
  resFx.dirty = false;
  ctx2.setTransform(DPR, 0, 0, DPR, 0, 0); ctx2.clearRect(0, 0, W, W);
  ctx3.setTransform(DPR, 0, 0, DPR, 0, 0); ctx3.clearRect(0, 0, W, W);
  if (!resFx.on) return;
  const motion = calm() ? 0 : 1, t = resFx.t;
  ctx2.globalAlpha = 1; ctx2.fillStyle = 'rgba(11,15,28,.86)'; ctx2.fillRect(0, 0, W, W); // 盤面を暗くする(#bannerの後ろ)
  // 1. 3方向スポットライト（中央＝白〜淡いゴールド、左右＝勝者の推し色）
  const leftCol = resFx.cols[0] || '#ffe27a', rightCol = resFx.cols[resFx.cols.length - 1] || leftCol;
  const sway = motion ? Math.sin(t * 1.1) * W * .035 : 0;
  ctx2.save(); ctx2.globalCompositeOperation = 'screen';
  drawResSpot(ctx2, W * .06, -W * .04, W * .46 + sway, W * .52, 0.25, leftCol, 0.42);
  drawResSpot(ctx2, W * .94, -W * .04, W * .54 - sway, W * .52, 0.25, rightCol, 0.42);
  drawResSpot(ctx2, W * .50, -W * .05, W * .50, W * .54, 0.24, '#fff4c8', 0.38);
  ctx2.restore();
  // 2. 紙吹雪（背景レイヤーでキャラ・台詞の視認性を妨げない）
  for (const p of resFx.confetti) {
    ctx2.save(); ctx2.translate(p.x * W, p.y * W); ctx2.rotate(p.rot);
    const flip = Math.cos(p.rot * 1.4);
    ctx2.globalAlpha = 0.78; ctx2.fillStyle = p.col;
    ctx2.fillRect(-p.w / 2, -p.h * flip / 2, p.w, Math.max(1.2, Math.abs(p.h * flip)));
    ctx2.restore();
  }
  // 3. 画面下部・左右のサイリウム（勝者の推し色）
  ctx2.lineCap = 'round';
  const scale = Math.max(.75, W / 560);
  for (const s of resFx.sticks) {
    const sx = s.x * W, sy = s.y * W, len = s.len * W;
    const wave = motion ? Math.sin(t * s.freq + s.ph) * 0.46 : s.side * 0.18;
    const ang = -Math.PI / 2 + wave + s.side * 0.22;
    const ex = sx + Math.cos(ang) * len, ey = sy + Math.sin(ang) * len;
    ctx2.globalAlpha = 0.24; ctx2.strokeStyle = s.col; ctx2.lineWidth = 10 * scale;
    ctx2.beginPath(); ctx2.moveTo(sx, sy); ctx2.lineTo(ex, ey); ctx2.stroke();
    ctx2.globalAlpha = 0.88; ctx2.strokeStyle = s.col; ctx2.lineWidth = 4.2 * scale;
    ctx2.beginPath(); ctx2.moveTo(sx, sy); ctx2.lineTo(ex, ey); ctx2.stroke();
    ctx2.globalAlpha = 0.82; ctx2.strokeStyle = '#ffffff'; ctx2.lineWidth = 1.6 * scale;
    ctx2.beginPath(); ctx2.moveTo(sx + Math.cos(ang) * len * .2, sy + Math.sin(ang) * len * .2); ctx2.lineTo(ex, ey); ctx2.stroke();
  }
  ctx2.globalAlpha = 1;
  const clipB = resLinesClipBottom();
  ctx3.save();
  if (clipB < W) { ctx3.beginPath(); ctx3.rect(0, 0, W, clipB); ctx3.clip(); }
  ctx3.textAlign = 'center'; ctx3.textBaseline = 'middle'; ctx3.lineJoin = 'round';
  for (const q of resFx.lines) {
    ctx3.save(); ctx3.translate(q.x, q.y); ctx3.rotate(q.rot);
    ctx3.font = `900 ${q.size}px ${canvasFontFamily || 'sans-serif'}`;
    ctx3.lineWidth = Math.max(4.5, q.size * .30); ctx3.strokeStyle = 'rgba(10,12,20,.92)'; ctx3.strokeText(q.text, 0, 0);
    ctx3.lineWidth = Math.max(2, q.size * .14); ctx3.strokeStyle = q.edge; ctx3.strokeText(q.text, 0, 0);
    ctx3.fillStyle = q.col; ctx3.fillText(q.text, 0, 0); ctx3.restore();
  }
  ctx3.restore();
}

// 第三弾:シャッターの降下開始から支持情報を隠す。集計・勝敗には影響しない。
// 2026-12-19 CPU-5f 追加指示(開発者):試合終了後は、結果の公開(勝者の発表。シャッターが開くのと同じ時)から、上部HUDの応援ファンに最終人数を出す。
// それまで(FINISH!・結果発表・ロール)は隠したまま。以前は「終了後も人数は出さない」(S.ended なら常に隠す)
// 2026-12-19 加算型ファン獲得(開発者決定):試合中は終了まで人数を出す。第三弾の「終盤 S.rules.hide 秒から隠す」は使わない
function scoreHidden() {
  if (S && S.ended) return !(rs && rs.revealed);
  if (phase === 'finish') return !(rs && rs.revealed);
  return false;
}
const tagOf = (id, extra) => `<span class="pmark" style="background:${STYLE[id].main}${STYLE[id].lightCc ? `;color:${CC_INK_DARK};text-shadow:none` : ''}${STYLE[id].hatch ? `;background-image:repeating-linear-gradient(45deg,transparent 0 5px,rgba(255,255,255,.45) 5px 8px)` : ''}">${charInlineIconHtml(STYLE[id].id, STYLE[id].main)} ${playerLabel(id)}(${STYLE[id].name}${STYLE[id].hatch ? '・斜線' : ''})</span>${extra || ''}`;
function updateStickGuide() {
  const g = $('stickGuide'); if (!g) return;
  const inRes = (phase === 'finish' || phase === 'result') && !!rs;
  g.classList.toggle('hide', !isTouchBattleHud() || inRes || RULES.move !== 'A');
  g.classList.toggle('off', human.stick.active);
}
function updatePadUI() {
  const fw = $('fwCount'), inRes = (phase === 'finish' || phase === 'result') && !!rs;
  fireBtn.classList.toggle('charge',!!(S&&S.players[0].fire.armed&&!S.ended&&phase==='play'));
  updateStickGuide(); updateSkillBtn(inRes); updateSkFillUI(inRes); updateParryBtn(inRes);
  if (inRes) {
    fw.classList.add('off');
    const taunt = !!(rs.revealed && humanIsLoser());
    $('banner').classList.toggle('hasTaunt', taunt);
    if (taunt) {
      fireBtn.classList.remove('off', 'locked', 'deny');
      fireBtn.classList.add('taunt');
      fireBtn.textContent = isPcBattleHud() ? '負け\n惜しみ' : '負け惜しみ'; fireBtn.classList.toggle('two', isPcBattleHud()); // 2026-12-17 軽微UI一括改修②:PC は文字を大きくしたので 2 行に分ける
    } else {
      fireBtn.classList.add('off');
      fireBtn.classList.remove('taunt', 'locked', 'down');
    }
    return;
  }
  $('banner').classList.remove('hasTaunt');
  fw.classList.remove('off');
  fireBtn.classList.remove('off', 'taunt');
  // v0.13:停止中・無敵中(置ける/置けない)を花火ボタンにも出す。置けない間は残り数があってもボタンを灰色にする
  const p0 = S.players[0], lock = placeLock(S, p0), left = p0.perf.maxFw - S.fws.filter(f => f.owner === 0&&!f.remote).length;
  const fwIc = typeof tcIconHtml === 'function' ? tcIconHtml('firework', 'fireIcon') : '✺';
  const stock=state=>{const html=`<span class="stockIcons" aria-hidden="true">${(`<i>${fwIc}</i>`).repeat(Math.min(3,Math.max(0,left)))||'◌'}</span><strong class="stockCount">CRAC ×${Math.max(0,left)}</strong><span class="stockState">${state}</span>`;if(fw.innerHTML!==html)fw.innerHTML=html;};
  const paintFire=(title,detail='')=>{
    fireBtn.dataset.left=String(Math.max(0,left));
    // 2026-12-17 軽微UI一括改修②:PC は文字を大きくしたので、4 文字の表示は 2 行に分ける(スマホの表示・aria-label は従来どおり)
    if(isPcBattleHud()){const pcTitle=title==='設置禁止'?'設置\n禁止':title.replace(/^転がす(\d+)$/,'転がす\n$1');fireBtn.textContent=pcTitle;fireBtn.classList.toggle('two',pcTitle.includes('\n'));}
    else{fireBtn.classList.remove('two');fireBtn.innerHTML=`<span class="fireTitle">${title.replace(/\n/g,' ')}</span><span class="fireCount">${fwIc}×${Math.max(0,left)}</span>${detail?`<span class="fireState">${detail}</span>`:''}`;}
    fireBtn.setAttribute('aria-label',title.replace(/\n/g,' ')+' CRAC残り'+Math.max(0,left)+(detail?' '+detail:''));
  };
  if(isGhost(p0)){stock(`退場中・復帰まで${Math.max(0,Math.ceil(p0.outUntil-S.t))}秒`);fireBtn.classList.add('locked');paintFire('退場中',`復帰${Math.max(0,Math.ceil(p0.outUntil-S.t))}秒`);return;}
  const state = p0.stun > 0 ? 'stun' : lock > 0 ? 'lock' : p0.inv > 0 ? 'inv' : '';
  stock(state==='stun'?`停止中 あと${p0.stun.toFixed(1)}秒`:state==='lock'?`設置禁止 あと${lock.toFixed(1)}秒`:state==='inv'?'無敵中・設置可':'');
  fireBtn.classList.toggle('locked', state === 'stun' || state === 'lock');
  paintFire(state==='lock'?'設置禁止':state==='stun'?'停止中':p0.fire.armed?'転がす'+p0.fire.distance:'CRAC',state==='lock'?lock.toFixed(1)+'秒':state==='stun'?p0.stun.toFixed(1)+'秒':state==='inv'?'無敵・設置可':'');
}
