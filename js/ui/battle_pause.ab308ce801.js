'use strict';
// 対戦の時計はメインループで止める。コア／CPU／Workerのルールには停止状態を持ち込まない。
const battlePause={open:false,match:null};
const pauseBlockedKeys=new Set();
const battlePaused=()=>battlePause.open;
const canBattlePause=()=>!!S&&!S.ended&&(phase==='play'||phase==='countdown');
function clearBattleInputs(){
  for(const code of downKeys)if((typeof isBoundKeyCode==='function'?isBoundKeyCode(code):/^(Arrow|Key[WASDFV]|Space)/.test(code))||code==='Enter')pauseBlockedKeys.add(code);
  for(const id of ptrs.keys())try{if(app.hasPointerCapture(id))app.releasePointerCapture(id);}catch(_){}
  releaseInputs();downKeys.clear();
  Object.assign(human,{dir:{x:0,y:0},path:[],target:null,placeQ:false,skillQ:false,parryQ:0,stuck:0});
}
function openBattlePause(){
  if(!canBattlePause()||battlePaused()||settingsOpen())return false;
  battlePause.open=true;battlePause.match=S;
  clearBattleInputs();acc=0;last=performance.now();
  $('app').classList.add('paused');$('app').inert=true;$('pauseMenu').hidden=false;
  bgmPlaySeq++;bgmVisible(false);voiceStop();if(typeof crowdStop==='function')crowdStop();
  $('pauseResume').focus({preventScroll:true});return true;
}
function dismissBattlePause(){
  const was=battlePaused();battlePause.open=false;battlePause.match=null;
  $('pauseMenu').hidden=true;$('app').classList.remove('paused');$('app').inert=false;
  if(settingsOpen()&&setFrom==='pause'){$('settings').style.display='none';stopTrackPreview();}
  if(was){clearBattleInputs();acc=0;last=performance.now();}
  return was;
}
function resumeBattle(){
  if(!battlePaused()||settingsOpen())return false;
  if(S!==battlePause.match||!canBattlePause()){dismissBattlePause();return false;}
  dismissBattlePause();last=performance.now();acc=0;
  if(!loopHalted)ensureLoop(true);
  bgmVisible(true);$('btnPause').focus({preventScroll:true});return true;
}
function openPauseSound(){
  if(!battlePaused())return;
  $('pauseMenu').hidden=true;setFrom='pause';setTab='sound';buildSettings();
  $('setTitle').textContent='サウンド設定';$('setNote').textContent='対戦は一時停止中です。閉じると一時停止メニューに戻ります。';
  $('setToTitle').style.display='none';$('settings').style.display='block';$('setBody').scrollTop=0;$('closeSet').focus({preventScroll:true});
}
function closePauseSound(){
  if(!battlePaused()||setFrom!=='pause')return;
  stopTrackPreview();$('settings').style.display='none';$('pauseMenu').hidden=false;
  last=performance.now();acc=0;$('pauseSound').focus({preventScroll:true});
}
$('btnPause').onclick=()=>{ensureAudio();openBattlePause();};
$('btnPause').addEventListener('pointerdown',e=>{
  if(!canBattlePause()||battlePaused())return;
  // 別の指で構え／移動中でも、互換clickの発生を待たず停止する。
  e.preventDefault();e.stopPropagation();ensureAudio();openBattlePause();
});
// モーダル共通のタップ貫通防止ヘルパーを使用し、pointerupとclickの二重実行および背面貫通を防ぐ。
function bindPausedAction(id,run){
  bindModalTapAction($(id),{active:()=>battlePaused(),run});
}
bindPausedAction('pauseResume',resumeBattle);
bindPausedAction('pauseRestart',()=>{const wasPractice=!!(S&&S.practice),pChar=wasPractice?S.players[0].char:null;dismissBattlePause();if(wasPractice&&typeof startPractice==='function')startPractice(pChar);else newMatch();last=performance.now();acc=0;});
bindPausedAction('pauseSound',openPauseSound);
bindPausedAction('pauseExit',()=>{if(window.__tutorial&&__tutorial.pauseExit())return; /* 2026-12-29 チュートリアルは、会話・実技と同じ中断の確認へ */ dismissBattlePause();bgmStop(.1);showScreen('title');last=performance.now();acc=0;});
bindPausedAction('closeSet',closePauseSound);
$('pauseMenu').addEventListener('keydown',e=>{
  if(e.code!=='Tab')return;
  const buttons=[...$('pauseMenu').querySelectorAll('button')],first=buttons[0],last=buttons[buttons.length-1];
  if(e.shiftKey&&document.activeElement===first){last.focus();e.preventDefault();}
  else if(!e.shiftKey&&document.activeElement===last){first.focus();e.preventDefault();}
});
