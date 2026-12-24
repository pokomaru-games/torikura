// tric crac js/ui/result.js — 結果発表・勝者の表示・敗者の台詞(v0.35 の UI スクリプト 4675〜5021 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 結果発表(v0.8) =====
/* 流れ: 終了(FINISH) → 「結果発表」 → 公開(勝者のキャラと名前・割合・結果音・敗者の台詞) → ボタン(DEBUGは詳細戦績も)
   v0.26 勝利の花火(打ち上げ予告・勝者色の花火)はやめ、勝者のキャラを大きく出して、敗者が台詞を発射する演出にした
   - 結果(RESULT)は試合終了の瞬間に一度だけ作って凍結する。step() の終了処理(弾けた花火の残りの塗り広がりを反映、
     弾けていない花火は無効)が済んだ後の盤面から数えるので、演出中に数値が変わることはない
   - 背景と台詞は別のキャンバス(#fxTop)に描くだけ。盤面・得点・当たり判定・ゲームの乱数には一切触れない
   - 段階は phase='finish' の間、ループの経過時間 rs.t で進める(setTimeoutは使わない)。詳細を出した時点で phase='result' */
const RESULT_T = {
  ANNOUNCE: 0.6, // FINISH! を下げて「結果発表」を出す
  ROLL: 1.4,     // ロール音(数値・順位・勝者はまだ出さない)
  REVEAL: 2.4,   // 公開:勝者のキャラと名前・割合・結果音。敗者の台詞の発射もここから
  DETAIL: 3.2,   // 詳細(停止回数など)とボタン。ここから 0.8 秒でフェードイン
  SKIP_OK: 0.6,  // 終了直後の連打でスキップしないよう、この秒数まではスキップを受け付けない
  REMATCH_GUARD: 0.5, // 詳細を出してから「もう一回」を受け付けるまでの秒(連打・長押しでの誤再戦防止)
};
let RESULT = null; // 凍結した結果 { cs, rk, n, paintable, hits, unburst }
let rs = null;     // 演出の状態 { t, stage, revealed, skipped, detailClock, blockKeys }
const downKeys = new Set(); // いま押されているキー(詳細を出した瞬間に押しっぱなしのキーでは再戦しない)
const calm = () => RULES.motion === 'less';
const topsOf = rk => rk.map((r, k) => r === 1 ? k : -1).filter(k => k >= 0);

// 試合終了:結果を凍結し、FINISH! を出しながら戦場全体へズームアウト
function onMatchEnd(st) {
  if (st !== S || phase !== 'play') return;
  const cs = counts(st);
  RESULT = Object.freeze({ cs: Object.freeze(cs), rk: Object.freeze(ranksOf(cs)), n: cs.length, paintable: st.paintable,
    hits: Object.freeze(st.players.map(p => p.hits)), unburst: st.unburst || 0,
    // v0.13 チーム戦:cs・rk はチームごと。teams=[{ members, leader }](個人戦は null)
    teams: st.teamFmt ? Object.freeze(st.teams.map(t => Object.freeze({ members: Object.freeze([...t.members]), leader: t.leader }))) : null, teamFmt: st.teamFmt || '' });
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
  triggerBannerFx('finish'); voiceCue('time_over', 'end'); // v0.38 TIME OVER!(ボイスか既存 SE のどちらか)
  updatePadUI();
}
function advanceResult() {
  const T = RESULT_T, t = rs.t;
  if (rs.stage === 'finish' && t >= T.ANNOUNCE) stageAnnounce();
  if (rs.stage === 'announce' && t >= T.ROLL) stageRoll();
  if (rs.stage === 'roll' && t >= T.REVEAL) stageReveal();
  if (rs.stage === 'reveal' && t >= T.DETAIL) stageDetail();
}
// 演出中のスキップ:同じ確定結果の詳細画面まで進める(再戦はしない)
function skipResult() {
  if (phase !== 'finish' || !rs || rs.t < RESULT_T.SKIP_OK) return;
  rs.skipped = true; rs.t = Math.max(rs.t, RESULT_T.DETAIL); advanceResult();
}
// 結果バナーの部品を出し分ける。parts に無い部品は隠す
function showParts(parts) {
  for (const id of ['bnBig', 'bnHero', 'bnWin', 'bnMe', 'rGauge', 'bnSub', 'bnDetail']) $(id).classList.toggle('off', !parts.includes(id));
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
function stageRoll() {
  rs.stage = 'roll';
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
// v0.13/v0.34 チームの札(色=チームの色)とメンバー(リーダーに王冠)
const teamTag = t => `<span class="pmark" style="background:${TSTYLE[t].main}">${charInlineIconHtml(TSTYLE[t].id, TSTYLE[t].main)} ${t === 0 ? 'あなたのチーム' : 'あいてのチーム'}</span>`;
const teamMembers = t => RESULT.teams[t].members.map(id => `${RESULT.teams[t].leader === id ? CROWN() : ''}${STYLE[id].mark}${playerLabel(id)}(${STYLE[id].name})`).join('・');
/* v0.26 勝敗の形:勝者(中央に出すキャラ)・敗者(台詞を発射するキャラ)・見出し・色
   - 個人戦:単独1位が勝者。1対1の同点と全員同点は引き分け。3〜4人で1位が同点のときは、その人たちを並べて「同率1位」(1位でない人は敗者)
   - チーム戦:勝ったチームの全員が勝者、負けたチームの全員が敗者。相手別の台詞は勝ったチームのリーダーのキャラで選ぶ
   - 引き分け:勝者・敗者なし(台詞は発射しない)。中央には同点の全員を出す */
function resultShape(R) {
  const { cs, rk, n } = R, tops = topsOf(rk), solo = tops.length === 1, all = [...cs.keys()];
  const chOf = id => S.players[id].char;
  if (R.teams) {
    if (!solo) return { draw: true, heroes: [...R.teams[0].members, ...R.teams[1].members], losers: [], winChars: [], cols: ['#ffe27a', '#c9d2e6'], big: '引き分け！！' };
    const t = tops[0], T = R.teams[t], lead = T.leader;
    return { draw: false, heroes: [lead, ...T.members.filter(id => id !== lead)], crown: lead, losers: R.teams[1 - t].members.slice(), winChars: [chOf(lead)],
      cols: [TSTYLE[t].main], big: `${STYLE[lead].name}チームの勝利！！`, team: t };
  }
  if (solo) return { draw: false, heroes: [tops[0]], losers: all.filter(k => k !== tops[0]), winChars: [chOf(tops[0])], cols: [STYLE[tops[0]].main], big: `${STYLE[tops[0]].name}の勝利！！` };
  if (n === 2 || tops.length === n) return { draw: true, heroes: tops, losers: [], winChars: [], cols: ['#ffe27a', '#c9d2e6'], big: '引き分け！！' };
  return { draw: false, heroes: tops, losers: all.filter(k => rk[k] !== 1), winChars: tops.map(chOf), cols: tops.map(k => STYLE[k].main), big: `${tops.map(k => STYLE[k].name).join('と')}の同率1位！！` };
}
function stageReveal() {
  rs.stage = 'reveal'; rs.revealed = true; clearCd(); clearBannerFx();
  const R = RESULT, { cs, rk, n } = R, tops = topsOf(rk), me = rk[0], solo = tops.length === 1, pc = pctTexts(cs, R.paintable);
  const shape = rs.shape = resultShape(R);
  const b = $('banner'); b.classList.remove('pre', 'lit'); b.classList.add('res'); $('app').classList.add('inRes');
  // 見出し(勝者名)と勝者のキャラ。見出しの色は勝者の色(引き分けは金色)
  setBig(shape.big, 'reveal'); const big = $('bnBig'); big.classList.add('win'); big.style.color = shape.draw ? '#ffe27a' : shade(shape.cols[0], 0.45); // 勝者の色を明るくして、同じ色の背景の光の上でも読めるようにする
  drawHero(shape.heroes, shape.crown);
  // 勝者の札(1対1の同キャラ対戦でも、あなた/CPU のどちらが勝ったか分かるように)
  let win;
  if (R.teams) win = shape.draw ? `${teamTag(0)} と ${teamTag(1)} は同点` : `勝者 ${teamTag(shape.team)}<br><small>${teamMembers(shape.team)}</small>`;
  else if (shape.draw) win = tops.length === n && n > 2 ? `全員同点 ${tops.map(k => tagOf(k)).join(' ')}` : `${tops.map(k => tagOf(k)).join(' と ')} は同点`;
  else win = `${solo ? '勝者' : '同率1位'} ${tops.map(k => tagOf(k)).join(' ')}`;
  $('bnWin').innerHTML = win;
  // 最終の陣地の割合(マス数の整数で決めた順位。表示用の割合では判定しない)
  let lines;
  if (R.teams) lines = [0, 1].map(k => `<span class="${k === 0 ? 'me' : ''}">${teamTag(k)} ${pc[k]}%</span>`).join('<br>');
  else if (n === 2) lines = [0, 1].map(k => `<span class="${k === 0 ? 'me' : ''}">${tagOf(k)} ${pc[k]}%</span>`).join('<br>');
  else lines = `<div class="resGrid">${[...cs.keys()].sort((p, q) => cs[q] - cs[p] || p - q).map(k => `<span class="${k === 0 ? 'me' : ''}">${rk[k]}位 ${tagOf(k)} ${pc[k]}%</span>`).join('')}</div>`;
  $('bnSub').innerHTML = lines;
  showParts(['bnBig', 'bnHero', 'bnWin', 'rGauge', 'bnSub']);
  // ゲージ:表示された後に幅0を描かせてから最終値へ伸ばす(非表示の要素では幅の変化が動かないため、この順にする)
  const box = $('rGauge'); buildBars(box, n, 'rS'); box.getBoundingClientRect();
  cs.forEach((c, k) => { $('rS' + k).style.width = c / R.paintable * 100 + '%'; }); // 分母は塗れる総マス数。空きは区切りとして残る
  resStart(shape); // 背景の色と敗者の台詞(CPUは自動、プレイヤーは花火ボタン/Space)
  if (VOICE.stopOnReveal) voiceStopActive(); // v0.33 必要時に FINISH ボイスと勝敗ジングルの重なりを抑える調整口
  resultAudioStart(resultOutcome(R)); // v0.32 勝敗ジングル(1回)→終了後に共通リザルトBGMへ移行(無効・失敗時は即リザルトBGM)
  updateHUD(); // 上部ゲージの非表示もここで解除
}
function stageDetail() {
  rs.stage = 'detail'; phase = 'result'; rs.detailClock = clock; rs.blockKeys = new Set(downKeys);
  const R = RESULT, { cs, rk, n } = R, tops = topsOf(rk), solo = tops.length === 1;
  // v0.26 通常の対戦は詳細戦績を出さない(内部では LAST_RECORD に持っている)。DEBUGは従来どおり詳細と表を出す
  if (DEBUG.on) {
    const used = cs.reduce((a, c) => a + c, 0), blank = R.paintable - used;
    const d = [];
    if (!(solo && tops[0] === 0)) { // 単独1位でないとき:単独1位(1対1では勝ち)に必要だった差
      const need = Math.max(...cs.filter((_, k) => k > 0)) - cs[0] + 1;
      d.push(R.teams ? `チームの勝ちまであと${need}マス(あいてのチームのマス数がそのままの場合の差)` : n === 2 ? `勝ちまであと${need}マス(相手のマス数がそのままの場合の差)` : `単独1位まであと${need}マス(ほかの人のマス数がそのままの場合の差)`);
    }
    d.push(`停止した回数:${RESULT.hits.map((h, k) => `${playerLabel(k)} ${h}回`).join('・')}`);
    if (R.unburst) d.push(`あなたの花火のうち、弾ける前に終わったもの ${R.unburst}個`);
    d.push(`まだ塗られていないマス ${blank}(${Math.round(blank / R.paintable * 100)}%)`);
    d.unshift(`ステージ:${stageName(S.stageId)}(${S.N}×${S.N}・塗れるマス ${R.paintable})${RULES.map === STAGE_RANDOM ? ' おまかせで選ばれた' : ''}`); // v0.14
    d.push(`マス数:${cs.map((c, k) => `${R.teams ? (k === 0 ? 'あなたのチーム' : 'あいてのチーム') : playerLabel(k)} ${c}`).join('・')}`); // v0.26 通常の表示から外したマス数はDEBUGだけに出す
    $('bnDetail').innerHTML = d.join('<br>') + (DEBUG.lastRows ? dbgTable(DEBUG.lastRows) : '');
  } else $('bnDetail').innerHTML = '';
  $('bnSelect').style.display = DEBUG.on ? 'none' : '';
  for (const id of ['bnSame', 'bnDbg', 'bnCsv']) $(id).style.display = DEBUG.on ? '' : 'none';
  showParts(['bnBig', 'bnHero', 'bnWin', 'rGauge', 'bnSub', ...(DEBUG.on ? ['bnDetail'] : []), 'btns']);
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
  for (const id of ['bnWin', 'bnMe', 'bnSub', 'bnDetail', 'rGauge']) $(id).innerHTML = '';
  const big = $('bnBig'); big.style.color = ''; setBig('', null); $('stageWrap').classList.remove('fade');
  const h = $('bnHero'); h.classList.remove('bob'); h.width = h.height = 1;
  $('fwCount').classList.remove('off');
  $('fireBtn').classList.remove('off', 'taunt', 'locked', 'down');
}

// ----- v0.26 勝者のキャラ(大きく。バナーの中の小さなキャンバスに一度だけ描く) -----
function drawHero(ids, crownId, keepAnim = false) {
  const cvH = $('bnHero'), k = Math.max(1, ids.length), land = isLandscapeMobile();
  const maxH = land ? (window.innerHeight <= 360 ? 88 : 132) : (W <= 420 ? 104 : 200);
  const ratio = land ? 0.36 : (W <= 340 ? 0.25 : W <= 420 ? 0.27 : 0.36);
  const minH = land ? (window.innerHeight <= 360 ? 68 : 84) : (W <= 340 ? 70 : W <= 420 ? 78 : 84);
  const H = Math.round(Math.max(minH, Math.min(maxH, W * ratio)));
  const maxW = land ? Math.min(W, Math.floor(window.innerWidth * 0.38)) : W;
  const r = Math.min(H * 0.33, (maxW - 24) / (k * 2.4)), w = Math.round(Math.min(maxW - 12, Math.max(H, k * r * 2.4 + 8)));
  cvH.width = Math.round(w * DPR); cvH.height = Math.round(H * DPR); cvH.style.width = w + 'px'; cvH.style.height = H + 'px';
  const c = cvH.getContext('2d'); c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, w, H);
  ids.forEach((id, i) => drawHeroBody(c, id, w / 2 + (i - (k - 1) / 2) * r * 2.4, H * 0.6, r, id === crownId));
  if (!keepAnim) { cvH.classList.remove('bob'); void cvH.offsetWidth; }
  cvH.classList.add('bob');
}
function drawHeroBody(c, id, x, y, r, crown) {
  const sty = STYLE[id];
  const g = c.createRadialGradient(x, y, r * .5, x, y, r * 1.55); g.addColorStop(0, sty.main + 'aa'); g.addColorStop(1, sty.main + '00'); // 体のまわりの光
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 1.55, 0, Math.PI * 2); c.fill();
  const vis = charVisualOf(sty.id), spr = vis ? charSpriteImg(sty.id, 'front') : null;
  if (spr && vis) {
    const footY = y + r * 0.92;
    c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(x, footY, r * .88, r * .24, 0, 0, Math.PI * 2); c.fill();
    drawTeamRing(c, x, footY, r * 0.72, sty.main);
    const [ax, ay] = (vis.anchors && vis.anchors.front) || [0.5, 0.99];
    const unit = (r * 2.15) / CHAR_DRAW.refSpriteH;
    const dw = spr.naturalWidth * vis.scale * unit, dh = spr.naturalHeight * vis.scale * unit;
    const dx = x - dw * ax, dy = footY - dh * ay;
    c.save();
    c.imageSmoothingEnabled = CHAR_DRAW.smoothing;
    if (CHAR_DRAW.smoothing && c.imageSmoothingQuality) c.imageSmoothingQuality = CHAR_DRAW.smoothingQuality;
    c.drawImage(spr, dx, dy, dw, dh);
    c.restore();
    if (crown) { c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `${Math.round(r * .52)}px ${canvasFontFamily || 'sans-serif'}`; c.fillText(CROWN(), x, dy - r * .18); }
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
  if (crown) { c.font = `${Math.round(r * .55)}px ${canvasFontFamily || 'sans-serif'}`; c.fillText(CROWN(), x, y - r * 1.12); }
}

// ----- v0.26 敗者の台詞(#fxTop に描く。描画だけで、盤面・得点・ゲームの乱数 S.rng と Math.random には触れない) -----
const LOSER_LINES = (() => { const el = document.getElementById('lineData'); try { return el ? JSON.parse(el.textContent) : {}; } catch (_) { return {}; } })();
// 候補:汎用の台詞+勝った相手(winChar)の台詞。自分と同じキャラに負けたときは汎用だけ
function loserLinePool(selfChar, winChar) {
  const d = LOSER_LINES[selfChar] || {}, pool = [...(d.common || [])];
  if (winChar && winChar !== selfChar && d.vs && d.vs[winChar]) pool.push(d.vs[winChar]);
  return pool;
}
function pickLoserLine(selfChar, winChar, rnd) { const pool = loserLinePool(selfChar, winChar); return pool.length ? pool[Math.floor(rnd() * pool.length)] : ''; }
const RES_FX = {
  maxLines: 24,        // 画面に同時に出す台詞の上限(超えたら古いものから消す。連打・長時間の負荷対策)
  humanGap: 0.12,      // プレイヤーの発射の最短間隔(秒。これより速い連打は捨てる)
  cpuFirst: [0.3, 1.1],// CPUの最初の発射までの秒
  cpuGap: [0.8, 1.9],  // CPUの自動発射の間隔(秒)
  angle: [4, 18],      // 真上からの傾き(度。端から見切れにくいよう出現位置に応じた向きにする)
  apex: [0.28, 0.44],  // いちばん高いところ(画面の下から、画面の高さに対する割合)。勝者のいる中央までは届かない
  size: [16, 25],      // 文字の大きさ(px。幅360pxの画面のとき。画面の幅に比例)
  grav: 1.18,          // 重力(画面の高さ/秒²)
};
const resFx = { on: false, lines: [], losers: [], winChars: [], cols: [], draw: false, rnd: null, humanT: 0, dirty: false, fired: 0 };
const fxTop = $('fxTop'), ctx2 = fxTop.getContext('2d'), fxLines = $('fxLines'), ctx3 = fxLines.getContext('2d');
const between = (rnd, a) => a[0] + (a[1] - a[0]) * rnd();
function resStart(shape) {
  const rnd = rng32((RESULT_SEED() ^ 0x5eedf00d) >>> 0); // 演出用の乱数(ゲームの乱数とは別。試合の種から作るので同じ試合なら同じ並び)
  Object.assign(resFx, { on: true, lines: [], draw: shape.draw, winChars: shape.winChars, cols: shape.cols, rnd, humanT: 0, dirty: true, fired: 0,
    losers: shape.losers.map(id => ({ id, char: S.players[id].char, col: STYLE[id].main, human: id === 0, next: between(rnd, RES_FX.cpuFirst) })) });
}
const RESULT_SEED = () => (MATCH_META && MATCH_META.seed) || seed;
function resStop() { resFx.on = false; resFx.lines = []; resFx.losers = []; resFx.dirty = true; drawResFx(); }
const humanIsLoser = () => resFx.on && resFx.losers.some(l => l.human);
function fireLine(L) {
  const R = resFx.rnd, winChar = resFx.winChars.length ? resFx.winChars[Math.floor(R() * resFx.winChars.length)] : null;
  const text = pickLoserLine(L.char, winChar, R); if (!text) return;
  const g = RES_FX.grav * W, vy = -Math.sqrt(2 * g * between(R, RES_FX.apex) * W);
  const x0 = W * (0.28 + R() * 0.44);
  const dir = x0 < W * 0.44 ? 1 : x0 > W * 0.56 ? -1 : (R() < .5 ? -1 : 1);
  const ang = between(R, RES_FX.angle) * Math.PI / 180 * dir;
  const size = Math.round(between(R, RES_FX.size) * Math.max(.8, W / 360));
  resFx.lines.push({ text, by: L.id, x: x0, y: W + size * .6, vx: -vy * Math.tan(ang), vy, size, col: L.col, edge: shade(L.col, -0.62), rot: ang * .38, vr: ang * .28 });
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
  resFx.dirty = true; resFx.humanT = Math.max(0, resFx.humanT - dt);
  for (const L of resFx.losers) if (!L.human) { L.next -= dt; if (L.next <= 0) { fireLine(L); L.next = between(resFx.rnd, RES_FX.cpuGap); } }
  const g = RES_FX.grav * W;
  for (const q of resFx.lines) { q.vy += g * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt; }
  resFx.lines = resFx.lines.filter(q => q.vy < 0 || q.y < W + q.size * 2); // 上がりきって、画面の下へ落ちきったら消す
}
function drawResFx() {
  if (!resFx.dirty) return;
  resFx.dirty = false;
  ctx2.setTransform(DPR, 0, 0, DPR, 0, 0); ctx2.clearRect(0, 0, W, W);
  ctx3.setTransform(DPR, 0, 0, DPR, 0, 0); ctx3.clearRect(0, 0, W, W);
  if (!resFx.on) return;
  ctx2.globalAlpha = 1; ctx2.fillStyle = 'rgba(15,18,28,.84)'; ctx2.fillRect(0, 0, W, W); // 盤面を暗くする(#bannerの後ろ)
  const gl = ctx2.createRadialGradient(W / 2, W * .4, 0, W / 2, W * .4, W * .72); // 勝者の色の光(引き分けは金と灰)
  resFx.cols.forEach((c, i) => gl.addColorStop(i / Math.max(1, resFx.cols.length), c + '66')); gl.addColorStop(1, 'rgba(15,18,28,0)');
  ctx2.fillStyle = gl; ctx2.fillRect(0, 0, W, W);
  ctx3.textAlign = 'center'; ctx3.textBaseline = 'middle'; ctx3.lineJoin = 'round';
  for (const q of resFx.lines) {
    ctx3.save(); ctx3.translate(q.x, q.y); ctx3.rotate(q.rot);
    ctx3.font = `900 ${q.size}px ${canvasFontFamily || 'sans-serif'}`;
    ctx3.lineWidth = Math.max(4.5, q.size * .30); ctx3.strokeStyle = 'rgba(10,12,20,.92)'; ctx3.strokeText(q.text, 0, 0);
    ctx3.lineWidth = Math.max(2, q.size * .14); ctx3.strokeStyle = q.edge; ctx3.strokeText(q.text, 0, 0);
    ctx3.fillStyle = q.col; ctx3.fillText(q.text, 0, 0); ctx3.restore();
  }
}

// 終盤の勝敗非表示中か(残り時間が設定以下。終了後も、結果を正式に公開するまでは隠したまま)。集計・勝敗の判定には影響しない
function scoreHidden() {
  const h = S && S.rules.hide;
  if (h === undefined || h === 'off') return false;
  if (phase === 'play') return S.timeLeft <= h;
  if (phase === 'finish') return !(rs && rs.revealed) && S.timeLeft <= h;
  return false;
}
const tagOf = (id, extra) => `<span class="pmark" style="background:${STYLE[id].main}${STYLE[id].hatch ? `;background-image:repeating-linear-gradient(45deg,transparent 0 5px,rgba(255,255,255,.45) 5px 8px)` : ''}">${charInlineIconHtml(STYLE[id].id, STYLE[id].main)} ${playerLabel(id)}(${STYLE[id].name}${STYLE[id].hatch ? '・斜線' : ''})</span>${extra || ''}`;
function updateStickGuide() {
  const g = $('stickGuide'); if (!g) return;
  const inRes = (phase === 'finish' || phase === 'result') && !!rs;
  g.classList.toggle('hide', inRes || RULES.move !== 'A');
  g.classList.toggle('off', human.stick.active);
}
function updatePadUI() {
  const fw = $('fwCount'), inRes = (phase === 'finish' || phase === 'result') && !!rs;
  updateStickGuide(); updateSkillBtn(inRes); updateSkFillUI(inRes);
  if (inRes) {
    fw.classList.add('off');
    const taunt = !!(rs.revealed && humanIsLoser());
    $('banner').classList.toggle('hasTaunt', taunt);
    if (taunt) {
      fireBtn.classList.remove('off', 'locked', 'deny');
      fireBtn.classList.add('taunt');
      fireBtn.textContent = '負け惜しみ';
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
  const p0 = S.players[0], lock = placeLock(S, p0), left = p0.perf.maxFw - S.fws.filter(f => f.owner === 0).length;
  const state = p0.stun > 0 ? 'stun' : lock > 0 ? 'lock' : p0.inv > 0 ? 'inv' : '';
  fw.textContent = state === 'stun' ? `停止中(あと${p0.stun.toFixed(1)}秒)` : state === 'lock' ? `無敵中・花火を置けない(あと${lock.toFixed(1)}秒)`
    : state === 'inv' ? `無敵中・花火を置ける(残り${left})` : `花火 残り${left}`;
  fireBtn.classList.toggle('locked', state === 'stun' || state === 'lock');
  fireBtn.textContent = state === 'lock' ? `置けない ${lock.toFixed(1)}` : state === 'stun' ? '停止中' : '花火';
}
