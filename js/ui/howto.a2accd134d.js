// tric crac js/ui/howto.js — あそびかた(v0.35 の UI スクリプト 5669〜6115 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
/* ===== v0.25 あそびかた =====
   タイトルの「あそびかた」から開く。項目の一覧 → 1項目の説明(→ もどる で一覧、一覧の もどる でタイトル)。
   ・項目は HOWTO_SECTIONS に並べた順に出る。項目を足す・変えるときはこの表だけを書き換える
     (今後:キャラクターの固有技・パッシブスキル・コントローラー操作などの項目もここに足す。まだ無い機能は載せない)
   ・各項目の parts() は開くたびに作る。数値はゲームの定数と標準ルール(RULESET_DEFS.standard)から読むので、ルールの値を変えれば説明も変わる
     部品:{ lead } 大きめの一文 / { p } 文 / { h } 小見出し / { pts:[[絵, 文], …] } 箇条書き / { table:{ head, rows } } 表 /
          { items:true } アイテムの一覧 / { stages:true } ステージの絵 / { html } そのまま
     (2026-12-20 UI追加調整:旧陣取り方式の説明用の盤面の動き(HOWTO_DEMOS・howDemo*・howLoop。どのページにも出ていなかった)を削除した)
 */
const howNum = v => String(Math.round(v * 100) / 100);
const howKey = s => `<span class="howKeys">${s}</span>`;
const howFans = v => Math.round(v).toLocaleString('ja-JP'); // 2026-12-20 ファンの人数(桁区切り。値は FAN_RULE から読む)
const HOWTO_SECTIONS = [
 {id:'basic',icon:'megaphone',title:'基本ルール',desc:'応援ファンをきそう',parts:()=>[
  {lead:'CRAC（クラック＝電脳観客共鳴カプセル）のHITや連鎖で応援ファンを集めよう。90秒後、ファンの人数が最も多い人・チームの勝ち！'}, // 2026-12-20 あそびかたの現行仕様との整合(加算型ファン獲得・シャッターは試合終了時)
  {p:'床の色や移動した広さは得点になりません。ステージは元の見た目のままです。'},
  {p:'画面上に顔アイコンと応援ファンの人数を表示します。ファンは0人から始まり、獲得したファンは減りません。'},
  {p:'試合が終わるとシャッターが閉じて人数を隠します。結果発表で、特別賞を足した最終人数が明かされます。'},
  {h:'応援ギフト'}, // 2026-12-29 取り方は、オプションの「配信コメント欄」の表示ごとに違う(js/ui/superchat.js)
  {p:'試合中に応援ギフトが届きます。クリック・タップで受け取ると、特殊効果が発動します。押す場所は、オプションの「配信コメント欄」で変わります。'},
  {table:{head:['配信コメント欄','押す場所'],rows:[
   ['半透明','コメント欄に流れてくる応援ギフト（色つきの大きなコメント）'],
   ['コンパクト','コメント欄の応援ギフト、または「応援ギフトが届いた！」の欄'],
   ['非表示','「応援ギフトが届いた！」の欄']]}},
  {p:'どの表示でも、キーボードやコントローラーのボタンで受け取れます（「操作方法」の項目）。受け取れる時間は同じで、時間がたつと消えます。'}]},
 {id:'control',icon:'controller',title:'操作方法',desc:'PC・スマホの操作',parts:()=>{
  const mv = typeof formatMoveKeysSummary === 'function' ? formatMoveKeysSummary() : '矢印キー または WASD';
  const fk = typeof formatActionKeys === 'function' ? formatActionKeys('fire') : 'Space';
  const ak = typeof formatActionKeys === 'function' ? formatActionKeys('aux') : 'F';
  const sk = typeof formatActionKeys === 'function' ? formatActionKeys('skill') : 'V';
  const pk = typeof formatActionKeys === 'function' ? formatActionKeys('pause') : 'Esc';
  const ck = typeof formatActionKeys === 'function' ? formatActionKeys('superchat') : 'R';
  return [
  {table:{rows:[['PCの移動',mv],['PCのCRAC',`${fk}を短く押して離すと設置`],['CRAC転がし','CRACを0.3秒以上押し、離すと正面へ転がす'],['PCのパリィ',`${ak}（押し直して発動）`],['固有技',`PCは${sk}・スマホは固有技ボタン`],['応援ギフト取得',`PCは${ck}・応援ギフトをクリックやタップでも取れる`],['一時停止',`PCは${pk}・右上のⅡボタン`],['スマホの移動','画面をドラッグ'],['スマホのCRAC・パリィ','専用のCRAC・パリィボタン'],['スマホのボタン配置','オプションの「操作」でタイプA・Bを選べる'],['コントローラーの移動','左スティック または 十字キー'],['コントローラーの行動',`CRACは${padInput.label('fire')}、パリィは${padInput.label('aux')}、固有技は${padInput.label('skill')}、応援ギフト取得は${padInput.label('superchat')}、一時停止は${padInput.label('pause')}`]]}},
  {p:'CRACを構えている間は少しゆっくり動きます。被弾やパリィで構えは解除されます。転がしたCRACの爆風を敵に当てると、追加でファンを獲得できます。'},
  {p:'長押しの時間で最大'+ROLL_RULE.stages.map(s=>s.distance).join('・')+'マスまで転がせます。ボタンの数字を見て離してください。壁やキャラクターに当たると手前で止まります。接触だけではダメージはありません。'},
  {p:'止まったCRACに向かって歩くと、ゆっくり押せます。自分以外のCRACも押せますが、壁・箱・別のCRAC・人を押しのけることはできません。離すとその場で止まります。'},
  {p:'パリィは、背中側（真後ろ90度）を除く正面と左右のCRACを防ぎます。被弾直前の成功は連続使用でき、敵のCRACならファンも増えます。停止中・退場中は使えません。'},
  {p:'スマホのボタン配置は、オプションの「操作」で、タイプA（CRACの上にパリィ、CRACの左に固有技）とタイプB（左上に固有技、左下にパリィ、その間の右にCRAC）から選べます。縦画面・横画面で共通です。'}, // 2026-12-20 ボタン配置の切替
  {p:'PCのキー割り当ては、オプションの「操作」（キーコンフィグ）で変えられます。'},
  {p:'コントローラーは、つないでからボタンを押すと使えます。メニューでは、左スティックか十字キーで選び、Aで決定、Bで戻ります。対戦のボタンは、つないでいるときにオプションの「操作」で変えられます。Xboxコントローラー（USB接続）で動作を確認しています。ほかの機種では、ボタンの名前や位置が違うことがあります。'}];}}, // 2026-12-20 UI追加調整:案内先を操作タブに
 {id:'firework',icon:'firework',title:'CRACとHIT',desc:'爆風・HP・獲得ファン',parts:()=>[ // 2026-12-20 現行仕様との整合(HP・撃破・加算型の獲得ファン)
  {p:'CRACは導火線が尽きると弾けます。爆風は壁や壊れていない箱の向こうへ届きません。箱に当たると壊せます。'},
  {p:'巻き込まれると一定時間止まり、その後しばらく無敵になります。'},
  {p:`HPは${HP_RULE.max}。巻き込まれるたびに1減り、0になるとダウン（撃破）。${howNum(HP_RULE.outSec)}秒後にその場で復帰します。`},
  {p:'敵にCRACを当てると、当てた人がファンを獲得します。自爆や味方へのHITでは、だれもファンを獲得しません。'},
  {table:{head:['できごと','獲得ファン'],rows:[
   ['敵にHIT',howFans(FAN_RULE.hit)+'人'],
   ['転がしたCRACで敵にHIT','さらに＋'+howFans(FAN_RULE.art)+'人'],
   ['首位の相手にHIT','さらに＋'+howFans(FAN_RULE.lead)+'人'],
   ['敵を撃破',howFans(FAN_RULE.ko)+'人（連続撃破で最大'+howNum(FAN_RULE.koMult[FAN_RULE.koMult.length-1])+'倍）'],
   [`残り${FAN_RULE.lateSec}秒の撃破`,'さらに＋'+howFans(FAN_RULE.lateKo)+'人'],
   ['ジャストパリィで敵のCRACを防ぐ',howFans(FAN_RULE.parry)+'人'],
   ['ダウンせずにいる','1秒ごとに'+howFans(FAN_RULE.livePerSec)+'人']]}},
  {p:'連続撃破の倍率は、自分がダウンすると元に戻ります。連鎖のファンは「連鎖」の項目を見てください。'}]},
 {id:'chain',icon:'chain',title:'連鎖',desc:'つなげてファンを集める',parts:()=>{ // 2026-12-20 現行仕様との整合(連鎖の本数で人数が決まる。値は FAN_RULE.chain・chainStep)
  const last = FAN_RULE.chain.length - 1, rows = [];
  for (let n = 2; n <= last; n++) rows.push([n + '本', howFans(chainFans(n)) + '人']);
  rows.push([(last + 1) + '本以上', '1本ごとに＋' + howFans(FAN_RULE.chainStep) + '人']);
  return [
  {p:`爆風の範囲にあるCRACは${howNum(C.CHAIN)}秒後に連鎖します。2本以上つながると、最初に弾けたCRACの持ち主がファンを獲得します。同時に弾けた起点が同じ連鎖につながると、持ち主同士で分けます。`},
  {table:{head:['連鎖の本数','獲得ファン'],rows}},
  {p:'敵・味方・自分のどのCRACがつながっても数えます。時間切れで弾けなかったCRACは数えません。自爆しても、成立した連鎖のファンは残ります。'}];}},
 {id:'modes',icon:'versus',title:'対戦形式と勝敗',desc:'4人個人戦・2対2',parts:()=>[
  {p:'個人戦は4人それぞれのファンの人数、2対2はチームの2人分の合計で競います。味方はオレンジ、相手はネイビー。CRACはキャラクター固有色です。'}, // 2026-12-20 現行仕様との整合(特別賞)
  {p:`試合が終わると特別賞を発表し、撃破王（撃破数が最多）・サバイバー（被弾が最少）・連鎖王（1回の連鎖の最大本数）に＋${howFans(FAN_RULE.award.ko)}人ずつ加えてから勝敗を決めます。同率なら全員が受賞します（ただし、全員同率の場合は該当者なしになります）。`},
  {p:'同点は引き分け・同率優勝になります。勝ち方に応じて「辛勝！」「勝ち！」「圧勝！！」が出ます。結果画面に最終人数・割合・差は出ません。'}]},
 {id:'skill',icon:'star',title:'固有技（暫定）',desc:'一斉起爆',parts:()=>[
  {p:'全キャラクターの固有技は、いまは「一斉起爆」です。敵・味方・自分のCRACをまとめて起爆します。転がるCRACやリモコンCRACも対象です。'},
  {p:`ゲージは40秒で満タン。PCは${typeof formatActionKeys === 'function' ? formatActionKeys('skill') : 'V'}キー、スマホは固有技ボタンで発動します。成功すると全消費し、対象がないときは半分消費します。`},
  {p:'停止中も使えますが、停止は解除しません。退場中・開始前・終了後は使えません。CRACの持ち主や威力は変わりません。'}]},
 {id:'items',icon:'gift',title:'アイテム',desc:'6種類のサポート',parts:()=>[{items:true},{p:'出現時に6種類からランダムで決まり、アイコンで表示されます。バリア・リモコンを所持中に同じアイテムを取ると、効果なしで消えます。リモコンは人間専用で、残り30秒未満に取っても効果なしで消えます。'}]},
 {id:'stages',icon:'map',title:'ステージ',desc:'地形と壊せる箱',parts:()=>[{stages:true},{p:'床の色で移動速度は変わりません。ミニマップは地形・参加者・CRACを表示します。'}]},
];
const HOWTO_ITEM_TEXT = {
  speed: () => `移動が${howNum(ITEMS.speed.mul)}倍速くなる`,
  radius: () => `これから置くCRACの範囲が+${howNum(ITEMS.radius.add)}マス広がる`,
  barrier: () => '敵・味方・自分の爆風を1回防ぐ。同時の爆風は1件だけ防ぐ。パリィ成功では消費しない',
  pushSpeed: () => '押し込みを通常の移動速度で行える。スピード強化と併用できる',
  remote: () => `${typeof formatActionKeys === 'function' ? formatActionKeys('aux') : 'F'}／パリィボタンを兼用。短押し解除で設置、長押し解除で転がし、設置後は押して起爆。所持中はパリィ不可。取得から30秒で自動起爆し、未設置なら自爆する`,
  minimap: () => '画面の右上に、ステージ全体の小さな地図が出る',
  float: () => `少し浮いて、相手の色の上でも遅くならない(速さは${howNum(ITEMS.float.mul)}倍)`,
  walkPaint: () => '歩いて相手の色も塗り替えられる',
  kick: () => `CRACに向かって歩くと、そのCRACを最大${ITEMS.kick.dist}マス蹴り飛ばせる`,
};
function buildHowList() {
  const g = $('howGrid'); g.innerHTML = '';
  for (const s of HOWTO_SECTIONS) {
    const b = document.createElement('button'); b.className = 'tc-card howCard'; b.dataset.how = s.id; // 2026-12-17 第三弾:共通のカード
    b.innerHTML = `<span class="ic" aria-hidden="true">${tcIconHtml(s.icon)}</span><span class="tx"><span class="nm">${s.title}</span><span class="ds">${s.desc}</span></span>`;
    b.onclick = () => openHow(s.id); g.appendChild(b);
  }
}
let howCur = null;
function showHowList() { howCur = null; $('howPage').hidden = true; $('howList').hidden = false; $('howto').scrollTop = 0; }
function openHow(id) {
  const k = HOWTO_SECTIONS.findIndex(s => s.id === id), s = HOWTO_SECTIONS[k]; if (!s) return showHowList();
  howCur = id; $('howList').hidden = true; $('howPage').hidden = false; $('howto').scrollTop = 0;
  $('howTitle').innerHTML = `${tcIconHtml(s.icon)}<span>${s.title}</span>`;
  const body = $('howBody'); body.innerHTML = '';
  const add = html => { const d = document.createElement('div'); d.innerHTML = html; while (d.firstChild) body.appendChild(d.firstChild); };
  for (const p of s.parts()) {
    if (p.lead) add(`<p class="tc-callout howLead">${p.lead}</p>`);
    else if (p.p) add(`<p>${p.p}</p>`);
    else if (p.h) add(`<h3 class="howH">${p.h}</h3>`);
    else if (p.html) add(p.html);
    else if (p.pts) add(`<ul class="howPts">${p.pts.map(([ic, tx]) => `<li><span class="ic" aria-hidden="true">${ic}</span><span class="tx">${tx}</span></li>`).join('')}</ul>`);
    else if (p.table) add(`<table class="howTbl">${p.table.head ? `<tr>${p.table.head.map(h => `<th>${h}</th>`).join('')}</tr>` : ''}${p.table.rows.map(r => `<tr>${r.map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}</table>`);
    else if (p.items) {
      const fb = `<span class="noimg">${tcIconHtml('gift')}</span>`;
      add(`<div class="howItems">${ITEM_KINDS.map(k2 => `<div class="howItem">${ITEM_ICON[k2] && !ITEM_ICON[k2]._err ? `<img src="${ITEM_ICON[k2].src}" alt="">` : fb}` +
      `<span class="tx"><span class="nm">${ITEMS[k2].name}</span><span>${HOWTO_ITEM_TEXT[k2]()}</span><span class="sec">${ITEMS[k2].dur===Infinity?'1回防御':ITEMS[k2].dur+'秒'}</span></span></div>`).join('')}</div>`);
      for (const im of body.querySelectorAll('.howItem img')) im.onerror = () => { im.outerHTML = fb; };
    }
    else if (p.stages) {
      const g = document.createElement('div'); g.className = 'howStages';
      for (const sid of STAGE_IDS) { const c2 = document.createElement('div'); c2.className = 'howStage'; const cv = document.createElement('canvas'); c2.appendChild(cv); c2.appendChild(document.createTextNode(MAPS[sid].name)); g.appendChild(c2); drawStagePreview(cv, sid, 84); }
      body.appendChild(g);
    }
  }
  const prev = HOWTO_SECTIONS[k - 1], next = HOWTO_SECTIONS[k + 1];
  $('howPrev').textContent = prev ? `‹ ${prev.title}` : ''; $('howPrev').disabled = !prev; $('howPrev').onclick = () => prev && openHow(prev.id);
  $('howNext').textContent = next ? `${next.title} ›` : ''; $('howNext').disabled = !next; $('howNext').onclick = () => next && openHow(next.id);
}
$('tHow').onclick = () => { ensureAudio(); showScreen('howto'); if (typeof voicePlayMenu === 'function') voicePlayMenu('play_rule'); };
$('howBackTitle').onclick = () => showScreen('title');
$('howBack').onclick = $('howBack2').onclick = () => showHowList();
window.addEventListener('keydown', e => { // あそびかたの画面では Esc でもどる
  if (phase !== 'howto' || e.code !== 'Escape') return;
  e.preventDefault(); if (howCur) showHowList(); else showScreen('title');
});
