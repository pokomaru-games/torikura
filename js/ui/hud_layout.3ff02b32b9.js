// tric crac js/ui/hud_layout.js — 時間ゲージ・支持状況シャッター・画面の大きさ合わせ layout(v0.35 の UI スクリプト 5022〜5196 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
/* ===== v0.33 時間ゲージ・支持状況シャッター演出(暫定値・実機確認後に調整可能) =====
   ・時間ゲージ: 実際の設定試合時間(S.rules.time)を 100% とし、残り時間に応じて右から左へ滑らかに減少(終了時 0%)
   ・シャッター(案A): 現行の非表示ルール S.rules.hide(標準20秒、DEBUG可変)に連動し、hide+leadSec(標準25秒)から降り始め hide(標準20秒)で完全閉鎖
   ・加算型ファン獲得(2026-12-19 開発者決定):試合中は終了まで人数を出す(S.rules.hide による終盤の非表示は使わない)。
     試合終了(FINISH!)でシャッターを閉じて人数を隠し、勝者の発表(rs.revealed)で開いて最終人数を出す */
const HUD_FX = {
  time: {
    heightPc: 12,
    heightLand: 9,
    warnSec: 20,
    dangerSec: 10,
    colorGreen: '#2ed573',
    colorYellow: '#f5c52b',
    colorRed: '#ff4757',
  },
  // 試作A:表示専用の仮値。秒・倍率・px。観客の実値は補間しない。
  fans: { duration: 1.2, scale: 1.2, scaleSec: .65, popupSec: .9, popupRise: 4, shakeSec: .28, shakePx: 1.5 },
  shutter: {
    leadSec: 5,
    slamAmp: 2.5,
    slamDurMs: 220,
    seVol: 0.65,
  },
};
let shutterClosed = false, shutterSeBuf = null, shutterSePromise = null;
function applyHudFxStyle() {
  const r = $('app');
  if (!r) return;
  r.style.setProperty('--time-h', HUD_FX.time.heightPc + 'px');
  r.style.setProperty('--time-h-land', HUD_FX.time.heightLand + 'px');
  r.style.setProperty('--slam-amp', HUD_FX.shutter.slamAmp + 'px');
  r.style.setProperty('--slam-dur', HUD_FX.shutter.slamDurMs + 'ms');
}
function preloadShutterSe() {
  const url = ASSETS.se && ASSETS.se.shutterClose;
  if (!url || !actx || RULES.sound !== 'on' || shutterSeBuf || shutterSePromise) return;
  shutterSePromise = fetch(url)
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
    .then(ab => actx.decodeAudioData(ab))
    .then(b => { shutterSeBuf = b; shutterSePromise = null; return b; })
    .catch(() => { shutterSePromise = null; return null; });
}
function playShutterCloseSe() {
  const url = ASSETS.se && ASSETS.se.shutterClose;
  if (!url || RULES.sound !== 'on' || !audioCanRun() || isLabOpen() || document.hidden) return;
  const playBuf = b => {
    if (!b || RULES.sound !== 'on' || !audioCanRun() || isLabOpen() || document.hidden) return;
    try {
      const s = actx.createBufferSource(), g = actx.createGain(), t = actx.currentTime;
      s.buffer = b; s.loop = false;
      g.gain.setValueAtTime(HUD_FX.shutter.seVol, t);
      s.connect(g).connect(audioOutput('sound'));
      s.onended = () => { try { s.disconnect(); g.disconnect(); } catch (_) {} };
      s.start(t, 0);
    } catch (_) {}
  };
  if (shutterSeBuf) { playBuf(shutterSeBuf); return; }
  preloadShutterSe();
  if (shutterSePromise) shutterSePromise.then(b => playBuf(b));
}
function timeGaugeState(st = S) {
  if(st&&st.practice)return {total:1,left:1,ratio:1,pct:100,zone:'green',color:HUD_FX.time.colorGreen};
  const total = Math.max(1, (st && st.rules && st.rules.time) || 90);
  const left = st ? Math.max(0, Math.min(total, st.timeLeft)) : total;
  const ratio = left / total;
  const zone = left <= HUD_FX.time.dangerSec ? 'red' : left <= HUD_FX.time.warnSec ? 'yellow' : 'green';
  const color = zone === 'red' ? HUD_FX.time.colorRed : zone === 'yellow' ? HUD_FX.time.colorYellow : HUD_FX.time.colorGreen;
  return { total, left, ratio, pct: Math.round(ratio * 100), zone, color };
}
function shutterProgress(st = S) {
  if (phase === 'finish') return !(rs && rs.revealed) ? 1 : 0; // 加算型:終了から勝者の発表まで閉じる
  return 0; // 試合中(play)とリザルト(result)は開いたまま
}
// 試合オブジェクトが変わったら初期表示へ。非表示期間の差分は持ち越さない。
const fanHud = { match: null, signature: '', values: new Map() };
const fanFormat = value => Math.round(value).toLocaleString('ja-JP');
function fanSample(value, now) {
  const duration = Math.max(0, HUD_FX.fans.duration), p = duration ? Math.max(0, Math.min(1, (now-value.at)/duration)) : 1;
  return value.from + (value.target-value.from) * (1-Math.pow(1-p,3));
}
function updateFanNumbers(hide, now) {
  const box=$('fanScores'), cfg=HUD_FX.fans;
  if (fanHud.match !== S) { fanHud.match=S; fanHud.signature=''; fanHud.values.clear(); }
  const icons=S.players.map(p=>charInlineIconHtml(STYLE[p.id].id,STYLE[p.id].main));
  const signature=JSON.stringify([S.teamFmt,icons,TSTYLE.map(s=>s.main)]);
  if (signature!==fanHud.signature || !box.firstElementChild) {
    const figure=(key,team=false)=>`<div class="fanFigure ${team?'fanTotal':''}" data-fan-score="${key}"><span class="fanNumberBox">${team?'<span class="fanCaption"></span>':''}<span class="fanCount"><span class="fanDigits ${team?'fanTotalValue':'fanValue'}"></span><span class="fanUnit">人</span></span></span><span class="fanDelta" aria-hidden="true"></span></div>`;
    // 2026-12-20 UI追加調整:人数枠の色は 4人個人戦=各キャラの推し色、2対2=各チームの先頭キャラ(members[0])の推し色(チームの枠と中の人の枠)。PC・スマホ縦横で共通。
    //   盤面の識別色(TSTYLE:固定チームカラー)は変えない。自チームは .mine(金の枠。1P の強調と同じ系統)で示す
    const leadColor=t=>STYLE[S.teams[t].members[0]].main, fcOf=id=>S.teamFmt?leadColor(S.players[id].team):STYLE[id].main;
    const entry=id=>`<div class="fanEntry${id===0?' isMe':''}" data-player="${id}" style="--fc:${fcOf(id)}"><span class="fanFace">${icons[id]}</span>${id===0?`<span class="fanLabel fanYou${isLightCc(fcOf(id))?' lightCc':''}">あなた</span>`:''}${figure('p'+id)}</div>`;
    box.classList.toggle('teamFans',!!S.teamFmt);
    box.innerHTML=S.teamFmt?S.teams.map((team,id)=>`<div class="fanTeam${team.members.includes(0)?' mine':''}" data-team="${id}" style="--tc:${leadColor(id)}">${figure('t'+id,true)}${team.members.map(entry).join('')}</div>`).join(''):S.players.map(p=>entry(p.id)).join('');
    fanHud.signature=signature;
    layout(); // 数字用の固定枠を構築した高さで盤面・操作領域を一度だけ配置する。
  }
  // DOMにも数字・差分・拡大・揺れを残さず、閉じ始めた瞬間から遮断する。
  if (hide) fanHud.values.clear();
  for(const entry of box.querySelectorAll('[data-player]'))entry.classList.toggle('ghost',isGhost(S.players[Number(entry.dataset.player)]));
  const scores=hide?null:audienceScores(S), targets=hide?null:new Map([
    ...scores.players.map((v,id)=>['p'+id,Math.round(v)]),
    ...scores.teams.map((v,id)=>['t'+id,Math.round(v)])]); // 加算型:獲得人数(整数)をそのまま出す
  // 2026-12-19 生存報酬(毎秒)だけの増加では拡大・差分表示・数え上げをしない(人数はすぐ反映)。live 以外の人数の変化だけを演出する
  const liveOf=id=>S.audience.parts[id].live, events=hide?null:new Map([
    ...scores.players.map((v,id)=>['p'+id,Math.round(v)-liveOf(id)]),
    ...S.teams.map((t,id)=>['t'+id,Math.round(scores.teams[id])-t.members.reduce((a,m)=>a+liveOf(m),0)])]);
  for (const figure of box.querySelectorAll('[data-fan-score]')) {
    const digits=figure.querySelector('.fanDigits'),count=figure.querySelector('.fanCount'), popup=figure.querySelector('.fanDelta'), caption=figure.querySelector('.fanCaption');
    if (hide) { digits.textContent=''; digits.style.transform='';count.style.transform=''; popup.textContent=''; popup.style.opacity='0'; popup.style.transform=''; popup.className='fanDelta'; if(caption)caption.textContent=''; continue; }
    const key=figure.dataset.fanScore, target=targets.get(key), ev=events.get(key); let value=fanHud.values.get(key);
    if (!value) { value={from:target,target,ev,at:now,fxAt:-Infinity,delta:0}; fanHud.values.set(key,value); }
    else if (target!==value.target) {
      const quiet=target-value.target-(ev-value.ev); // 生存報酬の分:演出せずにそのまま足す
      if (ev===value.ev) { value.from+=quiet; value.target=target; } // 生存報酬だけ:進行中の演出(拡大・差分・数え上げ)はそのまま続ける
      else { const shown=fanSample(value,now)+quiet; Object.assign(value,{from:shown,target,ev,at:now,fxAt:now,delta:ev-value.ev}); }
    }
    const shown=fanSample(value,now), age=Math.max(0,now-value.fxAt), motion=calm()?0:1;
    const pulse=Math.max(0,1-age/Math.max(.001,cfg.scaleSec)), scale=value.delta>0?1+(cfg.scale-1)*pulse*pulse*motion:1;
    const shake=value.delta<0&&age<cfg.shakeSec?Math.sin(age*90)*cfg.shakePx*(1-age/cfg.shakeSec)*motion:0;
    digits.textContent=fanFormat(shown); count.style.transform=`translateX(${shake.toFixed(3)}px) scale(${scale.toFixed(4)})`;
    if(caption)caption.textContent='合計 ';
    const progress=Math.min(1,age/Math.max(.001,cfg.popupSec));
    popup.textContent=progress<1&&value.delta?(value.delta>0?'+':'−')+fanFormat(Math.abs(value.delta)):'';
    popup.className='fanDelta'+(value.delta>0?' gain':value.delta<0?' loss':'');
    popup.style.opacity=String(1-progress); popup.style.transform=`translateY(${(-cfg.popupRise*progress*motion).toFixed(3)}px)`;
  }
}
function updateHUD(now = clock) {
  applyHudFxStyle();
  $('app').classList.toggle('calm', calm());
  updateBattleReadouts();
  if(S.practice){updatePracticeUI();updatePadUI();return;}
  const tg = timeGaugeState(S);
  const tf = $('timeFill'), tEl = $('timeGauge');
  tf.style.transform = `scaleX(${tg.ratio.toFixed(5)})`;
  tf.style.backgroundColor = tg.color;
  tEl.setAttribute('aria-valuenow', String(tg.pct));
  const hide = scoreHidden();
  const sp = shutterProgress(S);
  const shEl = $('gShutter'), gEl = $('gauge');
  shEl.style.transform = `translateY(${((sp - 1) * 100).toFixed(2)}%)`;
  if ((phase === 'play' || phase === 'finish') && sp >= 1 && !shutterClosed) { // 加算型:終了(finish)で閉じるときも叩きつけと効果音
    shutterClosed = true;
    if (!calm()) { gEl.classList.remove('slam'); void gEl.offsetWidth; gEl.classList.add('slam'); }
    playShutterCloseSe();
  } else if (sp < 1) {
    shutterClosed = false;
    gEl.classList.remove('slam');
  }
  gEl.classList.toggle('secret', hide);
  updateFanNumbers(hide, now);
  updatePadUI();
}
window.__hudFx = {
  HUD_FX, timeGaugeState, shutterProgress, playShutterCloseSe, preloadShutterSe,
  getState: () => ({
    time: timeGaugeState(S),
    shutter: shutterProgress(S),
    shutterClosed,
    hide: scoreHidden(),
    secretClass: $('gauge').classList.contains('secret'),
    slamClass: $('gauge').classList.contains('slam'),
    shutterTransform: $('gShutter').style.transform,
    fillTransform: $('timeFill').style.transform,
    fillColor: $('timeFill').style.backgroundColor,
    fans: $('fanScores').textContent,

  }),
};
// 主ポインタと幅で切り替える。小さいウィンドウは操作領域を守る可変配置へ。
const isTouchBattleHud = () => matchMedia('(pointer: coarse)').matches;
const isPcBattleHud = () => !isTouchBattleHud() && innerWidth >= 800;
const isLandscapeMobile = () => !isPcBattleHud() && innerWidth >= 520 && innerWidth > innerHeight;
function updateBattleReadouts(){
  if(!S)return;
  const tg=timeGaugeState(S),seconds=Math.ceil(tg.left),text=S.practice?'練習中':String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
  $('pcClockText').textContent=text;$('mobileClockText').textContent=text;
  $('clockDial').style.setProperty('--clock-ratio',tg.ratio);$('clockDial').style.setProperty('--clock-color',tg.color);
  const p=S.players[0],icon=charInlineIconHtml(STYLE[0].id,STYLE[0].main);
  if($('myFace').dataset.icon!==icon){$('myFace').innerHTML=icon;$('myFace').dataset.icon=icon;}
  const hpKey = `${p.hp}/${HP_RULE.max}`;
  if ($('myHP').dataset.hp !== hpKey) {
    let hpHtml = '';
    for (let i = 0; i < HP_RULE.max; i++) hpHtml += `<svg class="hpHeart ${i < p.hp ? 'on' : 'off'}" viewBox="0 0 24 22" aria-hidden="true"><use href="#tc-ic-heart-${i < p.hp ? 'on' : 'off'}"/></svg>`;
    $('myHP').innerHTML = hpHtml;
    $('myHP').dataset.hp = hpKey;
  }
  $('myHP').setAttribute('aria-label','HP '+p.hp+' / '+HP_RULE.max);
  const name=MAPS[S.stageId]?.name||S.stageId;$('boardLocation').textContent='ロケ地：'+name;
  $('btnPause').disabled=!canBattlePause();
}
function layout() {
  const root=$('app'),pc=isPcBattleHud(),land=isLandscapeMobile(),kind=pc?'pc':land?'land':'portrait';
  if(root.dataset.hud!==kind){
    root.dataset.hud=kind;root.classList.toggle('hudPc',pc);root.classList.toggle('hudLand',land);root.classList.toggle('hudPortrait',!pc&&!land);root.classList.toggle('land',land);
    const controls=$('hudButtons'),guide=$('stickGuide');
    if(pc){$('battleRight').prepend($('hud'));$('hudMain').append(controls);$('pcPadDock').append($('pad'));$('pcStock').append($('fwCount'));$('battleLeft').append($('itemDock'));$('pad').append(guide);}
    else if(land){$('landLeft').append($('hud'),guide,controls);$('landRight').append($('itemDock'),$('pad'));$('pad').append($('fwCount'));} // 2026-12-20 UI追加調整:一時停止(controls)は左の列のタイマーの右へ(css/05_battle_hud.css の末尾)
    else{root.insertBefore($('hud'),$('boardSlot'));$('hudMain').append(controls);root.append($('pad'));$('pad').append($('fwCount'),$('itemDock'),guide);}
  }
  if(pc){
    const st=getComputedStyle(root),left=Math.max(180,Math.min(248,innerWidth*.18)),right=Math.max(202,Math.min(282,innerWidth*.21));
    const board=Math.floor(Math.min(innerHeight-parseFloat(st.paddingTop)-parseFloat(st.paddingBottom),innerWidth-parseFloat(st.paddingLeft)-parseFloat(st.paddingRight)-left-right-40));
    root.style.setProperty('--pc-left',left+'px');root.style.setProperty('--pc-right',right+'px');root.style.setProperty('--pc-board',Math.max(64,board)+'px');
  }
  const hud=$('hud').getBoundingClientRect();root.style.setProperty('--hud-bottom',Math.ceil(hud.bottom+6)+'px');root.style.setProperty('--hud-h',Math.ceil(hud.bottom+6)+'px');
  const box=$('boardSlot').getBoundingClientRect();W=Math.max(64,Math.floor(Math.min(box.width,box.height)));DPR=window.devicePixelRatio||1;
  root.style.setProperty('--board-size',W+'px');itemBarMode=pc?'side':'top';
  $('itemBar').classList.toggle('atSide',pc);$('itemBar').classList.toggle('atTop',!pc);
  for(const canvas of [cv,fxTop,fxLines]){canvas.width=W*DPR;canvas.height=W*DPR;canvas.style.width=W+'px';canvas.style.height=W+'px';}
  resFx.dirty=true;
  if ((phase === 'finish' || phase === 'result') && rs && rs.revealed && rs.shape) drawHero(rs.shape.heroes, true);
  CS=W/VIEW;
  if(typeof updateStickGuide==='function')updateStickGuide();
}
function baseView() { return RULES.view === 'cam' ? Math.min(13, S.N) : S.N; }
// カメラとズーム。補間は経過時間に合わせる(端末のフレームレートで追従の速さが変わらないように)
function updateCam(dt) {
  if (phase === 'intro' && typeof stageIntroCam === 'function') { stageIntroCam(); return; } // 2026-12-14 ロケ地紹介中は俯瞰→ズームを紹介側で決める
  const N = S.N;
  if (peekT > 0) peekT = Math.max(0, peekT - dt);
  targetView = peekT > 0 || showAll ? N : baseView();
  if (showAll && calm()) VIEW = targetView; // 控えめ:ズームせずに切り替える
  const kz = 1 - Math.pow(0.004, dt); VIEW += (targetView - VIEW) * kz; if (Math.abs(targetView - VIEW) < 0.01) VIEW = targetView;
  CS = W / VIEW;
  // 2026-12-22 第三工程:フィールド端でも自キャラクターが画面中央から動かないカメラ制御(全体表示時は 0,0)
  if (VIEW >= N - 0.01) { cam.x = 0; cam.y = 0; return; }
  const p = S.players[0];
  cam.x = p.x - VIEW / 2;
  cam.y = p.y - VIEW / 2;
}
window.addEventListener('resize', layout);
