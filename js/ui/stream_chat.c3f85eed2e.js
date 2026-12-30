// tric crac js/ui/stream_chat.js — 配信コメント欄(試作)
//   2026-12-19 指示書「配信コメント欄の試作」で作成。同日「配信コメントの改修」で、プレイヤー自身の配信として作り直した
'use strict';
/* プレイヤー(1P)の配信の観客コメントを、盤面の横に縦に流す。観客は全員 1P のキャラクターのファン。
   表示だけの仕組みで、ゲームの状態・乱数・得点・CPU には一切触れない(読むだけ)。
   - 方式(オプション「配信コメント欄」= OPTIONS.chat):overlay=半透明型(盤面の右側に重ねる。初期設定)/compact=コンパクト型(盤面の外の操作領域の近く)/off=非表示(内部の流れだけ進める)
   - 出すとき:対戦の開始前カウントダウンと試合中。ロケ地紹介・終了(FINISH!)〜リザルト・練習場・観客のない試合では出さない。一時停止中は止まる(ループが呼ばない)
     2026-12-20 対戦の読み込み中(phase 'loading')とロケ地紹介(phase 'intro')も出す(待機の場面 wait。CHAT_RULE.waitPhases)。読み込み中の画面(#bootMsg)が出ている間は、
     コメント欄を同じ位置・同じ見た目のまま body の直下へ移して画面のいちばん上に出す(#app が position:fixed なので、#app の中では #bootMsg より上に出せない)
     →(2026-12-20 次の指示書で読み込み中は出さないことにした。#bootMsg の上に出す処理 chatOverBoot は、読み込み中の画面が残っているときのために残してある)
   - 文面:キャラクターごとの文面と、全キャラ共通の汎用の文面(どちらも data/char_chat.js。キャラクター管理ツールで直す。汎用は "_common")。
     キャラの文面がある場面は、その文面と汎用の文面を混ぜる(キャラの文面 1 つは汎用の文面 CHAT_RULE.charWeight 個ぶんの選ばれやすさ)。無いキャラ・無い場面は汎用だけ。
     両方とも無い場面は何も出さない(エラーにしない)
     差し込み:{me}=1P の呼び名、{foe}=相手の呼び名、{ally}=2対2 の味方の表示名、{n}=数
     2026-12-20 呼び名はキャラごとの一覧(calls)から毎回抽選する(chatRnd。差し込みがある文面のときだけ引く)。相手の呼び名も、相手のキャラ自身の一覧から引く
     (以前の相手別の呼び名 vs は廃止)。一覧が無いキャラは正式な表示名
   - 絵文字:コメントの文字は、端末の標準の絵文字フォントでも表示できる(CSS の font-family の最後に足しただけ。絵文字のフォントは配らない)
   - 場面:wait 待機(読み込み中・ロケ地紹介)・greet 挨拶・idle 平常時・rival 相手の紹介・danger 相手が近い・hit 1P の HIT・ko 1P の撃破・streak 1P の連続撃破・damage 1P が被弾・down 1P が撃破された・
     parry 1P のパリィ・chain 1P の連鎖・self 1P の自爆・lead 優勢・behind 劣勢・last 残り 10 秒・ally 味方の HIT・撃破・allyFire 味方の花火に当たった・otherSelf ほかのキャラの自爆
   - 流速:全員の獲得ファン人数の合計が増えるほど、平常時のコメントの間隔を短くし、出来事のコメントも増やす
   - 表示行数:コメント欄の高さに収まる行数(0.5 秒ごとと方式の切替時に測る)。上限 CHAT_RULE.linesCap
   - 乱数はこのファイルの専用の乱数(chatRnd)だけを使う(ゲーム本体の乱数・Math.random を使わない)
   - 2026-12-20 指示書「観客アイコン」:コメントの観客名(観客XXX)の文字をやめ、丸いアイコンを出す。アイコンは本人提供の 125 種類
     (assets/audience_icons/audience_icons.webp。64px の丸を 25 列×5 行。作り方は tools/build_audience_icons.py、番号の一覧は docs/audience_icons.md)。
     観客 ID(観客XXX。これまでどおり chatRnd で作る)の文字列から決まった計算(chatIconOf)で番号を出すので、同じ ID は再読み込みしても同じアイコン。
     ID の作り方・乱数の使い方は以前と同じ(文面・間隔・流速は変わらない)。表示の大きさは行の高さ(文字の 1.25 倍)に合わせる(CSS の .scIcon)
   - 2026-12-20 指示書「コメント表示の調整・スパチャ」:
     ・読み込み中(phase 'loading')はコメントを出さない。ロケ地紹介〜カウントダウン(GO の直前まで)に待機コメント(wait)を合計 CHAT_RULE.waitTotal 件ほど、
       GO まで残りの時間に合わせて間隔を決めて流す(再戦・やり直しなどロケ地紹介の無い試合はカウントダウンの 4 秒に同じ件数)
     ・GO(START!)の直後に挨拶(greet)を CHAT_RULE.goGreet 件、CHAT_RULE.goGreetGap 秒間隔で流し、そのあと通常の流速に戻す。
       これでカウントダウンの挨拶・相手の紹介(rival)は出なくなった(rival の文面は残してあるが、今は使わない)
     ・通常コメントの文字色は白に統一し、メンバーシップ加入者(暫定で CHAT_RULE.memberRate の割合。chatRnd で決める)だけ緑色(.scMember)
     ・スパチャ(js/ui/superchat.js)は通常コメント 2 行ぶんの高さの行として同じ欄を流れる(表示行数の計算では 2 行に数える)
   - 2026-12-29 指示書「チュートリアル第四次試作」3 章:コメントの流れ(chatState.flow)を、画面の表示と分けた。どの方式(非表示も)でも、半透明型で出したときと同じ行数・同じ速さで内部のコメントが流れ、
     流れ去った応援ギフトは期限切れになる(chatFlowTrim)。画面に出す行は、方式ごとの大きさ(maxLines)で別に切る */
// 2026-12-20 指示書(絵文字・待機コメント・呼び名・共通コメント):汎用の文面はここ(以前の CHAT_TEXT)から data/char_chat.js の "_common" へ移した(キャラクター管理ツールの「共通」で直す)。
//   移行した文面は 109eaf5 の CHAT_TEXT と同じ(照合は docs/chat_v3_logs/03_migration.log)。待機の場面 wait を新設した
const CHAT_SCENES = Object.freeze(['wait', 'greet', 'idle', 'rival', 'danger', 'hit', 'ko', 'streak', 'damage', 'down', 'parry', 'chain', 'self',
  'lead', 'behind', 'last', 'ally', 'allyFire', 'otherSelf']); // data/char_chat.js の scene に書ける場面(tools/char_data.py の CHAT_SCENES と同じ)
const CHAT_COMMON = '_common';
const CHAT_RULE = Object.freeze({
  idleMax: 2.4, idleMin: .35, idleFans: 50000, // 平常時の間隔(秒)＝idleMax÷(1＋合計人数÷idleFans)。idleMin より短くしない
  burstFans: 200000,                           // 出来事のコメント数の倍率＝1＋min(1, 合計人数÷burstFans)
  count: Object.freeze({ hit: 2, ko: 3, streak: 5, damage: 2, down: 3, parry: 2, chain: 2, self: 9, ally: 1, allyFire: 2, otherSelf: 3, danger: 1 }), // 出来事 1 回の基本のコメント数
  charWeight: 2,                               // キャラの文面 1 つの選ばれやすさ(汎用の文面 1 つ＝1)。直前と同じ文は 1 回だけ選び直す
  waitPhases: Object.freeze(['intro', 'countdown']), // 待機コメント(wait)を出す段階。2026-12-20 指示書「コメント表示の調整」でロケ地紹介〜GO の直前に変更(読み込み中は出さない)
  waitTotal: 20,                               // 待機コメントの合計の目安(ロケ地紹介〜GO の直前)
  goGreet: 30, goGreetGap: .05,                // GO の直後に流す挨拶の件数と間隔(秒)
  memberRate: .1,                              // メンバーシップ加入者(緑色の文字)の割合(暫定)
  countdownSec: 4,                             // カウントダウンの長さ(js/game/flow.js の startMatchCountdown の cdT)
  situation: .35,                              // 平常時のコメントのうち、試合の状況(優勢・劣勢)のコメントにする割合(残り 10 秒は .6)
  lastSec: 10,                                 // 「残り時間わずか」の秒数
  dangerDist: 2.2, dangerGap: 5,               // 相手がこのマス数より近づいたら「相手が近い」のコメント(次は dangerGap 秒あける)
  spread: .7,                                  // 出来事のコメントを散らす時間(秒)
  queueMax: 24,                                // 待ち行列の上限(超えたら古いものから捨てる。自爆の連発でも増えすぎない)
  linesCap: 40, linesMin: 2,                   // 表示行数(高さから計算)の上限・下限
});
const chatState = { mode: '', match: null, t: 0, nextIdle: 0, queue: [], seed: 0x9e3779b9, el: null, list: null, placeAt: -1, placeMode: '', placeCover: false, added: 0, maxLines: 8, dangerAt: -99, dangerCheck: 0, lastPick: '',
  waitN: 0, goDone: false, goLeft: 0, goNext: 0, flow: [], flowH: 0, flowMax: 8, flowAt: -1, flowCover: false }; // flow:内部のコメントの流れ(古い順の { kind, gift })。flowH・flowMax:半透明型の本文の高さと行数。added:出したコメントの累計(検証用)。waitN:この試合で出した待機コメントの数。goLeft・goNext:GO 直後の挨拶の残りと次の時刻
// 専用の乱数(xorshift32)。ゲームの乱数とは別
function chatRnd() { let x = chatState.seed | 0; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; chatState.seed = x >>> 0; return chatState.seed / 4294967296; }
const chatHandle = () => '観客' + Math.floor(chatRnd() * 36 ** 3).toString(36).toUpperCase().padStart(3, '0');
// 観客 ID → アイコンの番号(0〜124)。FNV-1a(32 ビット)を 125 で割った余り。乱数を使わない(同じ ID は常に同じ番号)
const CHAT_ICON = Object.freeze({ count: 125, cols: 25 });
function chatIconOf(id) { let h = 0x811c9dc5; for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h % CHAT_ICON.count; }
function chatTotalFans(st) { return st && st.audience ? st.audience.fans.reduce((a, b) => a + b, 0) : 0; }
const chatWaiting = () => CHAT_RULE.waitPhases.includes(phase);
function chatActive(st) { return !!(st && st.audience && !st.practice && st.players && st.players.length && (phase === 'countdown' || phase === 'play' || chatWaiting())); }
// キャラごとの文面・共通の文面(data/char_chat.js)。壊れていても動く(無いものは無いものとして扱う)
function chatCharData(charId) { const d = window.TC_CHAR_DATA && window.TC_CHAR_DATA.chat; const v = d && charId !== CHAT_COMMON && d[charId]; return v && typeof v === 'object' ? v : {}; }
function chatCommonData() { const d = window.TC_CHAR_DATA && window.TC_CHAR_DATA.chat, v = d && d[CHAT_COMMON]; return v && typeof v === 'object' ? v : {}; }
const chatTexts = (v, scene) => { const a = (v.scene && typeof v.scene === 'object' ? v.scene : {})[scene]; return Array.isArray(a) ? a.filter(s => typeof s === 'string' && s.trim()) : []; };
const chatCharId = (st, id) => (st.players[id] && st.players[id].char) || (STYLE[id] && STYLE[id].id) || '';
const chatDispName = id => (STYLE[id] && STYLE[id].name) || '';
// 場面の文面の候補(2026-12-26 発生確率 rates.scene[場面] つき。0% は除く)
const chatPool = (v, scene) => charRatePool(chatTexts(v, scene), ((v.rates || {}).scene || {})[scene]);
// 呼び名の一覧(calls。空・文字列でないものは除く)
function chatCalls(charId) { const c = chatCharData(charId).calls; return Array.isArray(c) ? c.filter(s => typeof s === 'string' && s.trim()) : []; }
// プレイヤー id の呼び名を 1 つ抽選する(そのキャラの一覧から。無ければ表示名で、乱数を引かない)。1P の {me} も相手の {foe} も同じ
function chatNameOf(st, id) { const ch = chatCharId(st, id), p = charRatePool(chatCalls(ch), (chatCharData(ch).rates || {}).calls), c = p.items; return c.length ? (c.length === 1 ? c[0] : charRatePick(p, chatRnd())) : chatDispName(id); }
const chatMeName = st => chatNameOf(st, 0);
const chatFoeName = (st, id) => chatNameOf(st, id);
const chatMe = st => st.players[0];
const chatIsFoe = (st, id) => id !== 0 && st.players[id] && st.players[id].team !== chatMe(st).team;
const chatIsAlly = (st, id) => id !== 0 && st.players[id] && st.players[id].team === chatMe(st).team;
// 場面の文面を 1 つ選ぶ(キャラの文面と汎用の文面を混ぜる)
// キャラの文面・汎用の文面の両方が無い場面は null(コメントを出さない)
// 2026-12-26 発生確率:キャラの文面・共通の文面それぞれの中で合計 100%。2 つを混ぜる割合は、これまでどおり文面の個数(0% は数えない)から決まる。
//   確率を設定した側の文面は、設定どおりの割合になるように、直前と同じでも選び直さない
function chatLine(st, scene, vars) {
  const op = chatPool(chatCharData(chatCharId(st, 0)), scene), gp = chatPool(chatCommonData(), scene), ok = op.items, gen = gp.items, wc = ok.length * CHAT_RULE.charWeight;
  if (!ok.length && !gen.length) return null;
  const one = () => { const r = chatRnd() * (wc + gen.length); 
    return r < wc ? { t: op.rates ? charRatePick(op, r / wc) : ok[Math.floor(r / CHAT_RULE.charWeight)], own: true, fixed: !!op.rates }
      : { t: gp.rates ? charRatePick(gp, (r - wc) / gen.length) : gen[Math.floor(r - wc)], own: false, fixed: !!gp.rates }; };
  let c = one(); if (!c.fixed && c.t === chatState.lastPick && ok.length + gen.length > 1) c = one();
  chatState.lastPick = c.t;
  return { text: chatFill(st, c.t, vars || {}), own: c.own };
}
// 差し込みを埋める。呼び名は、その差し込みが文面にあるときだけ抽選する(v.foeId:相手のプレイヤー番号。無ければ空)
function chatFill(st, text, v) {
  return text.replace(/\{(me|foe|ally|n)\}/g, (_, k) => k === 'foe' ? (v.foeId != null && v.foeId >= 0 ? chatFoeName(st, v.foeId) : '') : k === 'ally' ? (v.allyName || '')
    : k === 'n' ? (v.n == null ? '' : String(v.n)) : chatMeName(st));
}
function chatEnsureEl() {
  if (chatState.el) return chatState.el;
  const el = document.createElement('div'); el.id = 'streamChat'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="scHead">LIVE コメント</div><div class="scList"></div>';
  chatState.el = el; chatState.list = el.querySelector('.scList');
  return el;
}
// 表示行数:コメント欄の本文の高さ ÷ 1 行の高さ(行があればその平均、無ければ文字の大きさから見積もる)
function chatMeasureLines() {
  if (chatState.mode === 'overlay') { chatState.maxLines = chatState.flowMax; chatTrim(); return; } // 半透明型は内部の流れと同じ行数
  const list = chatState.list; if (!list || !list.clientHeight) return;
  const rows = [...list.children], gap = parseFloat(getComputedStyle(list).rowGap) || 0;
  const fs = parseFloat(getComputedStyle(chatState.el).getPropertyValue('--sc-fs')) || 10;
  const rowH = rows.length ? rows.reduce((a, r) => a + r.offsetHeight, 0) / rows.length : Math.ceil(fs * 1.3);
  chatState.maxLines = Math.max(CHAT_RULE.linesMin, Math.min(CHAT_RULE.linesCap, Math.floor((list.clientHeight + gap) / (rowH + gap))));
  chatTrim();
}
// 2026-12-20 スパチャの行(.scSuper)は 2 行ぶんに数える
const chatUsedLines = list => list.childElementCount + list.getElementsByClassName('scSuper').length;
function chatTrim() { const list = chatState.list; while (list && list.firstElementChild && chatUsedLines(list) > chatState.maxLines) list.firstElementChild.remove(); }
// ===== 内部のコメントの流れ(応援ギフトの取得期限の基準。画面の要素は使わない) =====
// 行の高さは css/05_battle_hud.css の半透明型と同じ値(文字 PC 12px・スマホ 9.6px の 1.25 倍。撃破 1.08 倍・連続撃破 1.17 倍・ギフトは 2 行ぶん)。欄の内側の余白は上下で 10px、見出しは PC 12px・スマホ 10px
const chatFlowPc = () => $('app').classList.contains('hudPc');
function chatFlowRowH(kind, fs) { return kind === 'gift' ? fs * 2.5 + 2 : Math.round(fs * 1.25 * (kind === 'ko' ? 1.08 : kind === 'streak' ? 1.17 : 1)); }
// 行数を決め直すのは、これまでの半透明型と同じく 0.5 秒ごと(chatFlowMeasure)だけ。行が増えたとき(chatFlowTrim)は、決まっている行数で切る
function chatFlowMeasure() {
  const side = chatSideBox(); chatState.flowH = Math.round(side ? side.b - side.t : $('stageWrap').clientHeight * .88 - 26) - (chatFlowPc() ? 22 : 20);
  const f = chatState.flow, fs = chatFlowPc() ? 12 : 9.6, gap = 2, rowH = f.length ? f.reduce((a, r) => a + chatFlowRowH(r.kind, fs), 0) / f.length : Math.ceil(fs * 1.3);
  if (chatState.flowH > 0) chatState.flowMax = Math.max(CHAT_RULE.linesMin, Math.min(CHAT_RULE.linesCap, Math.floor((chatState.flowH + gap) / (rowH + gap))));
  chatFlowTrim();
}
function chatFlowTrim() {
  const f = chatState.flow; let used = f.length + f.filter(r => r.gift).length;
  while (f.length && used > chatState.flowMax) { const r = f.shift(); used -= r.gift ? 2 : 1; if (r.gift) r.gift.gone = true; } // 流れ去ったギフトは期限切れ
  if (chatState.mode === 'overlay') chatState.maxLines = chatState.flowMax;
}
function chatFlowPush(kind, gift = null) { chatState.flow.push({ kind, gift }); chatState.added++; chatFlowTrim(); }
// 2026-12-20 配置変更(開発者の指示書):半透明型を、PC は右の応援ファン表示の下、スマホ横は盤面の右の余白(操作ボタンに重ならない範囲)へ置く。
//   置ける場所の箱(画面の座標)を返す。スマホ縦・置き場所が足りないときは null(従来どおり盤面の右側に重ねる)
const CHAT_SIDE = { gap: 8, minW: 110, minH: 60, wideW: 140 };
function chatSideBox() {
  const app = $('app'), ar = app.getBoundingClientRect(), R = id => { const e = $(id); return e && e.offsetParent ? e.getBoundingClientRect() : null; }, g = CHAT_SIDE.gap;
  let box = null;
  if (app.classList.contains('hudPc')) {
    const F = R('gauge'), B = R('battleRight');
    if (F && B) box = { l: F.left, t: F.bottom + 14, r: F.right, b: Math.min(B.bottom, ar.bottom) - 14 };
  } else if (app.classList.contains('land')) {
    const W = R('stageWrap'); if (!W) return null;
    const l = W.right + g, r = ar.right - g, P = R('btnPause');
    const t = (P && P.right > l && P.left < r ? P.bottom : ar.top) + g, bottom = ar.bottom - g;
    // 2026-12-20 UI追加調整:アイテム欄(右の列の操作ボタンのすぐ上)も、効果を持っている間はよける(持っていないときはその分まで広がる)
    const btns = ['parryBtn', 'skillBtn', 'fireBtn', ...($('itemBar') && $('itemBar').classList.contains('on') ? ['itemDock'] : [])].map(R).filter(b => b && b.height > 0 && b.right > l && b.left < r);
    // 幅いっぱい(下はいちばん上のボタンの手前)と、ボタンごとに「そのボタンの左まで」の箱を比べ、幅 wideW 以上を確保できるものの中で面積の大きいものを選ぶ
    const cands = [{ l, t, r, b: Math.min(bottom, ...btns.map(b => b.top - g)) }];
    for (const k of btns) { const rr = k.left - g; cands.push({ l, t, r: rr, b: Math.min(bottom, ...btns.filter(b => b.left < rr).map(b => b.top - g)) }); }
    const ok = cands.filter(c => c.r - c.l >= CHAT_SIDE.minW && c.b - c.t >= CHAT_SIDE.minH), area = c => (c.r - c.l) * (c.b - c.t);
    const wide = ok.filter(c => c.r - c.l >= CHAT_SIDE.wideW);
    box = (wide.length ? wide : ok).sort((a, b) => area(b) - area(a))[0] || null;
  }
  if (!box || box.r - box.l < CHAT_SIDE.minW || box.b - box.t < CHAT_SIDE.minH) return null;
  return box;
}
// 応援ギフトの取得欄(#giftBox)が出ている間は、重なる分だけコメント欄を縮める。残りが小さすぎるときは null(出さない)。期限(flowH)には影響しない
function chatAvoidGift(box) {
  const g = typeof scBoxRect === 'function' ? scBoxRect() : null; if (!g || g.right <= box.l || g.left >= box.r || g.bottom <= box.t || g.top >= box.b) return box;
  const up = g.top - 6 - box.t, down = box.b - g.bottom - 6, o = up > down ? { ...box, b: g.top - 6 } : { ...box, t: g.bottom + 6 }; return o.b - o.t < 34 ? null : o;
}
// 方式ごとの置き場所。overlay は PC・スマホ横は盤面の外(chatSideBox)、スマホ縦は盤面(#stageWrap)の中の右側。compact は操作領域の近くの空き(#app の中に絶対配置)
function chatPlace(mode) {
  const el = chatEnsureEl(), app = $('app');
  el.className = 'sc-' + mode;
  const ar = app.getBoundingClientRect(), R = id => { const e = $(id); return e && e.offsetParent ? e.getBoundingClientRect() : null; };
  if (mode === 'overlay') {
    const side = chatSideBox();
    if (!side) { const sw = $('stageWrap'); if (el.parentNode !== sw) sw.appendChild(el); el.style.left = el.style.top = el.style.width = el.style.height = ''; return; }
    if (el.parentNode !== app) app.appendChild(el);
    el.classList.add('scSide');
    Object.assign(el.style, { left: (side.l - ar.left) + 'px', top: (side.t - ar.top) + 'px', width: (side.r - side.l) + 'px', height: (side.b - side.t) + 'px' });
    return;
  }
  if (el.parentNode !== app) app.appendChild(el);
  let box = null;
  if (app.classList.contains('hudPc')) { const L = R('battleLeft'), A = R('pcActions'); if (L && A) box = { l: L.left, t: A.bottom + 12, r: L.right, b: L.bottom }; }
  else if (app.classList.contains('land')) { const L = R('landLeft'), H = R('hud'), G = R('stickGuide'); if (L && H) box = { l: L.left, t: H.bottom + 6, r: L.right, b: (G ? G.top : L.bottom) - 6 }; }
  else { const W = R('stageWrap'), P = R('pad'), G = R('stickGuide'), btns = ['skillBtn', 'parryBtn', 'fireBtn'].map(R).filter(Boolean);
    if (W && P) box = { l: P.left + 4, t: W.bottom + 4, r: Math.min(P.right, ...btns.map(b => b.left)) - 8, b: (G ? G.top : P.bottom) - 4 }; }
  if (box && box.r - box.l >= 80 && box.b - box.t >= 36) box = chatAvoidGift(box);
  if (!box || box.r - box.l < 80 || box.b - box.t < 34) { el.classList.add('scNoRoom'); return; } // 置ける場所が無いときは出さない
  Object.assign(el.style, { left: (box.l - ar.left) + 'px', top: (box.t - ar.top) + 'px', width: (box.r - box.l) + 'px', height: (box.b - box.t) + 'px' });
}
// 2026-12-20 読み込み中の画面(#bootMsg。index.html の tc-loading・tc-hold で出る)が出ているか
function chatBootShown() { const c = document.documentElement.classList; return c.contains('tc-loading') || c.contains('tc-hold'); }
// 読み込み中の画面が出ている間は、chatPlace で決めた位置(画面上の位置)のまま body の直下へ移し、#bootMsg より上に出す(見た目の CSS は scPc・scCalm で引き継ぐ)
function chatOverBoot(cover) {
  const el = chatState.el, app = $('app');
  el.classList.toggle('scPc', app.classList.contains('hudPc')); el.classList.toggle('scCalm', app.classList.contains('calm'));
  if (!cover || el.classList.contains('scNoRoom')) { el.classList.remove('scOverBoot'); return; }
  const r = el.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return;
  if (el.parentNode !== document.body) document.body.appendChild(el);
  el.classList.add('scOverBoot');
  Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
}
function chatReset(st) {
  Object.assign(chatState, { match: st, t: 0, nextIdle: .3, queue: [], dangerAt: -99, dangerCheck: 0, waitN: 0, goDone: false, goLeft: 0, goNext: 0 });
  chatState.seed = ((st && st.seed) ? (st.seed * 2654435761) : 0x9e3779b9) >>> 0 || 0x9e3779b9;
  for (const r of chatState.flow) if (r.gift) r.gift.gone = true;
  chatState.flow = [];
  if (chatState.list) chatState.list.innerHTML = '';
}
// 出来事 1 回ぶんのコメントを待ち行列に積む(少しずつ散らして出す)。base を渡すとその数(人数による倍率なし)
function chatQueue(scene, vars = {}, extra = 0, base) {
  const st = chatState.match, k = base != null ? base : Math.round(((CHAT_RULE.count[scene] || 1) + extra) * (1 + Math.min(1, chatTotalFans(st) / CHAT_RULE.burstFans)));
  for (let i = 0; i < k; i++) { const ln = chatLine(st, scene, vars); if (!ln) return; chatState.queue.push({ at: chatState.t + chatRnd() * CHAT_RULE.spread, kind: scene, text: ln.text, own: ln.own }); }
  chatState.queue.sort((a, b) => a.at - b.at);
  if (chatState.queue.length > CHAT_RULE.queueMax) chatState.queue.splice(0, chatState.queue.length - CHAT_RULE.queueMax);
}
const chatFoeVars = (st, id) => ({ foeId: id }); // 2026-12-20 呼び名は文面を埋めるときに抽選する(chatFill)
// consumeEvents(js/render/item_fx.js)の最初に呼ぶ。イベントを読むだけで消さない。1P から見た出来事だけを拾う
function chatOnEvents(st) {
  if (chatState.match !== st || st !== S || !chatActive(st) || !st.events.length) return; // 非表示でも内部の流れのために拾う
  for (const e of st.events) {
    if (e.type === 'hit') {
      const by = st.players[e.id] && st.players[e.id].lastHit ? st.players[e.id].lastHit.by : -1;
      if (e.id === 0) {
        if (e.cause === 'self' || e.self) chatQueue('self');
        else if (e.cause === 'ally') chatQueue('allyFire');
        else chatQueue('damage', chatFoeVars(st, by));
      } else if (e.cause === 'enemy' && by === 0) chatQueue('hit', chatFoeVars(st, e.id));
      else if (e.cause === 'enemy' && chatIsAlly(st, by)) chatQueue('ally', { allyName: chatDispName(by) });
      else if (e.cause === 'self' || e.self) chatQueue('otherSelf', chatFoeVars(st, e.id));
    } else if (e.type === 'defeat') {
      if (e.id === 0) chatQueue('down', chatFoeVars(st, e.owner));
      else if (e.cause === 'enemy' && e.owner === 0) {
        const n = st.audience ? st.audience.streak[0] : 1;
        if (n >= 2) chatQueue('streak', { ...chatFoeVars(st, e.id), n }, Math.min(4, n - 2)); else chatQueue('ko', chatFoeVars(st, e.id));
      } else if (e.cause === 'enemy' && chatIsAlly(st, e.owner)) chatQueue('ally', { allyName: chatDispName(e.owner) }, 1);
    } else if (e.type === 'parry' && e.id === 0) chatQueue('parry', {}, 0, e.just ? undefined : 1);
    else if (e.type === 'burst' && e.owner === 0 && e.chain >= 2 && (e.chain === 2 || e.chain % 2 === 0)) chatQueue('chain', { n: e.chain }, e.chain >= 4 ? 1 : 0);
  }
}
// 試合の状況:1P(2対2 は 1P のチーム)の人数と相手の最多の人数を比べる
function chatStanding(st) {
  const f = st.audience.fans, me = chatMe(st), sum = tm => st.players.filter(p => p.team === tm).reduce((a, p) => a + (f[p.id] || 0), 0);
  const mine = sum(me.team), others = [...new Set(st.players.map(p => p.team))].filter(t => t !== me.team).map(sum), best = Math.max(0, ...others);
  return mine > best && mine > 0 ? 'lead' : mine < best ? 'behind' : 'even';
}
function chatIdleScene(st) {
  if (chatWaiting()) return 'wait';
  if (st.timeLeft <= CHAT_RULE.lastSec && chatRnd() < .6) return 'last';
  const s = chatStanding(st);
  return s !== 'even' && chatRnd() < CHAT_RULE.situation ? s : 'idle';
}
// 2026-12-20 GO までの残りの秒数(ロケ地紹介の残り＋ズーム＋カウントダウン)。表示の間隔を決めるだけ
function chatWaitRemain() {
  if (phase === 'countdown') return Math.max(0, cdT);
  if (phase === 'intro' && typeof intro !== 'undefined' && intro.on && typeof STAGE_INTRO !== 'undefined')
    return Math.max(0, intro.zoomT < 0 ? intro.hold - intro.t : 0) + Math.max(0, STAGE_INTRO.zoomSec - Math.max(0, intro.zoomT)) + CHAT_RULE.countdownSec;
  return CHAT_RULE.countdownSec;
}
function chatNearestFoe(st) {
  const me = chatMe(st); if (!me || isGhost(me)) return null;
  let best = null, bd = Infinity;
  for (const p of st.players) if (chatIsFoe(st, p.id) && !isGhost(p)) { const d = Math.hypot(p.x - me.x, p.y - me.y); if (d < bd) { bd = d; best = p; } }
  return best ? { id: best.id, d: bd } : null;
}
function chatAddLine(item) {
  const list = chatState.list, row = document.createElement('div');
  row.className = 'scLine sc-k-' + item.kind + (item.own ? ' scOwn' : '');
  const id = chatHandle(), ix = chatIconOf(id), u = document.createElement('span');
  u.className = 'scIcon'; u.dataset.viewer = id; u.dataset.icon = ix;
  u.style.setProperty('--ix', ix % CHAT_ICON.cols); u.style.setProperty('--iy', Math.floor(ix / CHAT_ICON.cols));
  const t = document.createElement('span'); t.className = 'scText'; t.textContent = item.text;
  if (chatRnd() < CHAT_RULE.memberRate) row.classList.add('scMember'); // 2026-12-20 メンバーシップ加入者(緑色)
  row.append(u, t); chatFlowPush(item.kind);
  if (chatState.mode !== 'off') { list.appendChild(row); chatTrim(); } // 非表示は内部の流れだけ
}
// 毎フレーム(js/loop.js)。dt は画面の経過秒(一時停止中は呼ばれない)
function updateStreamChat(dt) {
  const mode = (typeof OPTIONS !== 'undefined' && ['overlay', 'compact', 'off'].includes(OPTIONS.chat)) ? OPTIONS.chat : 'overlay';
  const st = typeof S !== 'undefined' ? S : null, on = chatActive(st), show = mode !== 'off';
  if (!on || !show) { if (chatState.el) chatState.el.classList.add('scHidden'); if (!show && chatState.list) chatState.list.innerHTML = ''; }
  if (!on) { chatState.mode = mode; return; }
  chatEnsureEl();
  if (chatState.match !== st) chatReset(st);
  if (mode !== chatState.mode || show && !chatState.el.parentNode) { chatState.mode = mode; chatState.list.innerHTML = ''; }
  // 置き場所と表示行数は方式が変わったときと 0.5 秒ごとに測り直す(毎フレームの寸法の読み出しで描画を重くしない。画面の回転・リサイズにも追従)
  const now = performance.now(), cover = chatBootShown();
  if (now - chatState.flowAt > 500 || chatState.flowCover !== cover) { chatFlowMeasure(); chatState.flowAt = now; chatState.flowCover = cover; } // 取得欄の出入り(placeAt)には左右されない
  if (chatState.placeMode !== mode || show && !chatState.el.parentNode || now - chatState.placeAt > 500 || chatState.placeCover !== cover) {
    if (show) { chatState.el.classList.remove('scNoRoom', 'scHidden'); chatPlace(mode); chatOverBoot(cover); chatMeasureLines(); }
    chatState.placeMode = mode; chatState.placeAt = now; chatState.placeCover = cover;
  }
  if (show) chatState.el.classList.remove('scHidden');
  chatState.t += Math.max(0, dt || 0);
  // 2026-12-20 GO(START!)の直後:挨拶を goGreet 件、goGreetGap 秒ごとに出し、そのあと通常の流速に戻す(1 試合に 1 回)
  if (phase === 'play' && !chatState.goDone) {
    Object.assign(chatState, { goDone: true, goLeft: CHAT_RULE.goGreet, goNext: chatState.t, nextIdle: chatState.t + CHAT_RULE.goGreet * CHAT_RULE.goGreetGap + .3 });
  }
  while (chatState.goLeft > 0 && chatState.t >= chatState.goNext) {
    const ln = chatLine(st, 'greet', {}); if (ln) chatAddLine({ kind: 'greet', text: ln.text, own: ln.own });
    chatState.goLeft--; chatState.goNext += CHAT_RULE.goGreetGap;
  }
  if (chatState.t >= chatState.nextIdle) {
    const waiting = chatWaiting();
    if (waiting && chatState.waitN >= CHAT_RULE.waitTotal) chatState.nextIdle = Infinity; // 待機コメントは合計 waitTotal 件まで(GO で通常に戻る)
    else {
      const scene = chatIdleScene(st), foes = st.players.filter(p => chatIsFoe(st, p.id)), foe = foes.length ? foes[Math.floor(chatRnd() * foes.length)].id : -1;
      const ln = chatLine(st, scene, foe >= 0 ? chatFoeVars(st, foe) : {});
      if (ln) chatAddLine({ kind: scene, text: ln.text, own: ln.own });
      if (waiting) { // GO までの残りの時間を、残りの件数で割った間隔(少しだけ散らす)
        chatState.waitN++;
        const left = Math.max(1, CHAT_RULE.waitTotal - chatState.waitN);
        chatState.nextIdle = chatState.t + Math.max(.05, chatWaitRemain() / (left + .5)) * (.8 + chatRnd() * .4);
      } else {
        const iv = Math.max(CHAT_RULE.idleMin, CHAT_RULE.idleMax / (1 + chatTotalFans(st) / CHAT_RULE.idleFans));
        chatState.nextIdle = chatState.t + iv * (.6 + chatRnd() * .8);
      }
    }
  }
  // 相手が近い(0.25 秒ごとに確かめる)
  if (phase === 'play' && chatState.t >= chatState.dangerCheck) {
    chatState.dangerCheck = chatState.t + .25;
    const n = chatNearestFoe(st);
    if (n && n.d < CHAT_RULE.dangerDist && chatState.t - chatState.dangerAt >= CHAT_RULE.dangerGap) { chatState.dangerAt = chatState.t; chatQueue('danger', chatFoeVars(st, n.id), 0, 1); }
  }
  while (chatState.queue.length && chatState.queue[0].at <= chatState.t) chatAddLine(chatState.queue.shift());
}
