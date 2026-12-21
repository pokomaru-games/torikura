'use strict';
// 選択要求を直列化し、古い取得が終わっても新しい選択を上書きしない。
const soundtrack={open:false,origin:null,selected:'op',busy:false,background:false,resumeOnShow:false,
  repeat:'off',shuffle:false,bag:[],history:[],historyPos:-1,touched:new Set(),endAction:null};
const soundtrackSessionOpen=()=>soundtrack.open;
const soundtrackNotify=()=>{if(typeof refreshSoundtrack==='function')refreshSoundtrack();};
function previewStatus(message){const e=$('previewStatus');if(e)e.textContent=message;}
function trackPreviewText(){
  const r=trackPreview;if(!r)return '停止中';
  if(r.status==='loading')return '読み込み中…';
  if(r.status==='waiting')return '再開待ち（タップで再開）';
  if(r.status==='error')return '再生できませんでした。再生ボタンでもう一度試せます。';
  return r.status==='playing'?'再生中':r.status==='ended'?'再生終了':r.status==='paused'?'一時停止中':'停止中';
}
function soundtrackPosition(r=trackPreview){return r?Math.min(r.duration,Math.max(0,r.offset+(r.src&&r.ctx?r.ctx.currentTime-r.startedAt:0))):0;}
function soundtrackDetach(r){
  if(!r)return;r.offset=soundtrackPosition(r);
  if(r.src){r.src.onended=null;try{r.src.stop();}catch(_){}try{r.src.disconnect();r.gain.disconnect();r.analyser.disconnect();}catch(_){}}
  r.src=null;r.gain=null;r.analyser=null;r.ctx=null;
}
function soundtrackSettle(r,value){if(r&&r.resolve){r.resolve(value);r.resolve=null;}}
function soundtrackBegin(){
  if(soundtrack.open)return;
  const a=bgmActive,t=bgmTarget;
  const offset=a&&actx?(a.startOffset+Math.max(0,actx.currentTime-a.startedAt)*a.rate)%a.duration:(bgmPaused?.offset||0);
  soundtrack.origin={phase,target:t?{...t}:null,offset};soundtrack.open=true;soundtrack.background=document.hidden;soundtrack.resumeOnShow=false;
  soundtrack.bag=[];soundtrack.history=[];soundtrack.historyPos=-1;
  bgmStop(0);
  for(const r of [...bgmFading]){try{r.src.stop();}catch(_){}bgmDisconnectNode(r);}
}
function soundtrackPrune(){
  const keep=new Set([trackPreview?.url,soundtrack.origin?.target?.url,bgmActive?.url,bgmTarget?.url,bgmPaused?.url,bgmCurBattle?.url]);
  for(const r of bgmFading)keep.add(r.url);
  const free=[...bgmCache].filter(([u,e])=>soundtrack.touched.has(u)&&e.buf&&!e.loading&&!keep.has(u)).sort((a,b)=>b[1].usedAt-a[1].usedAt);
  const budget=trackPreview?1:2;
  for(const [url,e] of free.slice(budget)){
    e.buf=null;e.end=0;bgmCache.delete(url);if(bgmCurUrl===url){bgmBuf=null;bgmEnd=0;}
  }
}
function stopTrackPreview(restore=true){
  const origin=soundtrack.origin,was=soundtrack.open;
  soundtrackDetach(trackPreview);soundtrackSettle(trackPreview,false);trackPreview=null;
  soundtrack.open=false;soundtrack.origin=null;soundtrack.resumeOnShow=false;soundtrack.background=false;
  soundtrackNotify();soundtrackPrune();
  if(restore&&was){
    if(origin?.target?.mode==='loop'&&phase===origin.phase&&screenBgmKey(phase)===origin.target.key&&!isLabOpen()&&!battlePaused()){
      bgmSetLoop(origin.target.key,BGM.fadeSwitch,origin.offset);
      if(!bgmActive&&bgmTarget)bgmPaused={...bgmTarget,offset:origin.offset};
    }else bgmRestoreCurrent();
  }
}
function soundtrackStartNode(r,entry){
  if(trackPreview!==r||!soundtrack.open||!r.intent||!audioCanRun()||document.hidden||soundtrack.background)return;
  soundtrackDetach(r);r.duration=entry.buf.duration;
  if(r.offset>=r.duration)r.offset=0;
  const src=actx.createBufferSource(),gain=actx.createGain(),analyser=actx.createAnalyser();
  analyser.fftSize=128;src.buffer=entry.buf;gain.gain.value=bgmVolFor(r.id);src.connect(analyser).connect(gain).connect(audioOutput('bgm'));
  Object.assign(r,{src,gain,analyser,ctx:actx,startedAt:actx.currentTime,status:'playing'});
  src.onended=()=>{
    if(trackPreview!==r||r.src!==src)return;
    soundtrackDetach(r);r.offset=r.duration;r.intent=false;r.status='ended';soundtrackNotify();
    if(soundtrack.endAction)soundtrack.endAction(r);
  };
  src.start(0,r.offset);soundtrackSettle(r,true);soundtrackNotify();
}
async function soundtrackPump(){
  if(soundtrack.busy)return;soundtrack.busy=true;
  try{while(soundtrack.open&&trackPreview){
    const r=trackPreview;if(r.src||!r.intent||!audioCanRun()||document.hidden||soundtrack.background)break;
    r.status='loading';soundtrackNotify();const ctx=actx;soundtrack.touched.add(r.url);
    const entry=await audioLoadUrl(r.url,isBattleUrl(r.url));
    if(trackPreview!==r||!soundtrack.open){soundtrackPrune();continue;}
    if(ctx!==actx){if(audioCanRun())continue;break;}
    if(!entry?.buf){r.status='error';r.intent=false;soundtrackSettle(r,false);soundtrackNotify();break;}
    r.duration=entry.buf.duration;
    if(r.intent&&!soundtrack.background&&!document.hidden&&audioCanRun())soundtrackStartNode(r,entry);
    else {if(r.status==='loading')r.status='paused';soundtrackSettle(r,true);soundtrackNotify();}
    soundtrackPrune();break;
  }}finally{soundtrack.busy=false;}
}
function soundtrackRecord(id){
  if(soundtrack.history[soundtrack.historyPos]===id)return;
  soundtrack.history.splice(soundtrack.historyPos+1);soundtrack.history.push(id);
  if(soundtrack.history.length>256)soundtrack.history.shift();soundtrack.historyPos=soundtrack.history.length-1;
}
function playTrackPreview(track,record=true){
  const t=soundtrackTracks().find(t=>t.url===track?.url);if(!t)return Promise.resolve(false);
  soundtrackBegin();soundtrack.selected=t.id;
  if(record)soundtrackRecord(t.id);
  if(trackPreview?.url===t.url&&trackPreview.status==='loading'){trackPreview.intent=true;trackPreview.offset=0;return trackPreview.ready;}
  soundtrackDetach(trackPreview);soundtrackSettle(trackPreview,false);
  const r=trackPreview={...t,name:t.name,status:'loading',offset:0,duration:t.duration,intent:true,src:null,ctx:null};
  r.ready=new Promise(resolve=>r.resolve=resolve);ensureAudio(true);soundtrackPump();soundtrackNotify();return r.ready;
}
function soundtrackPause(){
  const r=trackPreview;if(!r)return;
  r.intent=false;soundtrack.resumeOnShow=false;soundtrackDetach(r);r.status='paused';soundtrackNotify();
}
function soundtrackPlay(){
  const r=trackPreview;
  if(!r||r.status==='error')return playTrackPreview(soundtrackTracks().find(t=>t.id===soundtrack.selected)||soundtrackTracks()[0]);
  if(r.src&&audioCanRun())return Promise.resolve(true);
  r.intent=true;if(r.offset>=r.duration)r.offset=0;ensureAudio(true);soundtrackPump();soundtrackNotify();return r.ready;
}
function soundtrackStop(){
  const r=trackPreview;if(!r)return;
  r.intent=false;soundtrack.resumeOnShow=false;soundtrackDetach(r);r.offset=0;r.status='stopped';soundtrackSettle(r,false);soundtrackNotify();
}
function soundtrackSeek(seconds){
  const r=trackPreview;if(!r)return;
  const playing=r.intent;soundtrackDetach(r);r.offset=Math.min(Math.max(0,Number(seconds)||0),r.duration);
  if(playing&&r.offset>=r.duration){r.intent=false;r.status='ended';soundtrackNotify();if(soundtrack.endAction)soundtrack.endAction(r);return;}
  r.intent=playing;if(playing){r.status='loading';soundtrackPump();}soundtrackNotify();
}
function soundtrackNeedsKick(){
  return !!(soundtrack.open&&!document.hidden&&!soundtrack.background&&trackPreview?.intent&&!trackPreview.src);
}
function soundtrackOnInterrupt(){
  const r=trackPreview;if(!r)return;
  if(r.src)soundtrackDetach(r);
  if(r.intent&&r.status==='playing')r.status='waiting';
  soundtrackNotify();
}
function soundtrackAudioReady(){
  if(!soundtrack.open)return;
  if(trackPreview?.intent&&!trackPreview.src&&!audioCanRun()){trackPreview.status='waiting';soundtrackNotify();return;}
  soundtrackPump();soundtrackNotify();
}
function soundtrackContextReset(){
  const r=trackPreview;if(r){soundtrackDetach(r);if(r.intent)r.status=audioCanRun()?'loading':'waiting';else if(r.status==='playing'||r.status==='loading'||r.status==='waiting')r.status='paused';}soundtrackNotify();
}
function soundtrackVisibility(on){
  if(!on){
    if(soundtrack.background)return;
    soundtrack.background=true;soundtrack.resumeOnShow=!!trackPreview?.intent;
    if(trackPreview){soundtrackDetach(trackPreview);if(trackPreview.status==='playing')trackPreview.status='paused';}
  }else{
    soundtrack.background=false;
    if(trackPreview?.intent){
      if(audioCanRun())soundtrackPump();
      else trackPreview.status='waiting';
    }
    soundtrack.resumeOnShow=false;
  }
  soundtrackNotify();
}
let soundtrackSeed=(Date.now()^0x68bc21eb)>>>0;
function soundtrackRandom(){
  try{const n=new Uint32Array(1);crypto.getRandomValues(n);return n[0]/4294967296;}catch(_){}
  soundtrackSeed=(Math.imul(soundtrackSeed,1664525)+1013904223)>>>0;return soundtrackSeed/4294967296;
}
function soundtrackNextId(){
  const list=soundtrackTracks(),ids=list.map(t=>t.id);if(!ids.length)return null;
  if(soundtrack.shuffle){
    soundtrack.bag=soundtrack.bag.filter(id=>ids.includes(id)&&id!==soundtrack.selected);
    if(!soundtrack.bag.length){
      soundtrack.bag=ids.filter(id=>id!==soundtrack.selected);
      for(let i=soundtrack.bag.length-1;i>0;i--){const j=Math.floor(soundtrackRandom()*(i+1));[soundtrack.bag[i],soundtrack.bag[j]]=[soundtrack.bag[j],soundtrack.bag[i]];}
    }
    return soundtrack.bag.shift()||ids[0];
  }
  return ids[(Math.max(0,ids.indexOf(soundtrack.selected))+1)%ids.length];
}
function soundtrackNeighbor(direction){
  const list=soundtrackTracks();if(!list.length)return;
  if(direction<0&&soundtrack.historyPos>0){soundtrack.historyPos--;return playTrackPreview(list.find(t=>t.id===soundtrack.history[soundtrack.historyPos]),false);}
  if(direction>0&&soundtrack.historyPos<soundtrack.history.length-1){soundtrack.historyPos++;return playTrackPreview(list.find(t=>t.id===soundtrack.history[soundtrack.historyPos]),false);}
  const i=Math.max(0,list.findIndex(t=>t.id===soundtrack.selected));
  const id=direction<0?list[(i-1+list.length)%list.length].id:soundtrackNextId();
  return playTrackPreview(list.find(t=>t.id===id));
}
// 開発者決定: 通常は1曲終了で停止。
// 今回の暫定操作: 全曲／1曲リピートは明示的に選んだときだけ。
soundtrack.endAction=r=>{
  if(!soundtrack.open||document.hidden||soundtrack.background||trackPreview!==r)return;
  if(soundtrack.repeat==='one')playTrackPreview(soundtrackTracks().find(t=>t.id===r.id),false);
  else if(soundtrack.repeat==='all')soundtrackNeighbor(1);
};
// ビジュアライザーは実音声とタブの表示状態に従いUI側で1本だけ動作する。
window.__soundtrack={soundtrack,position:soundtrackPosition,state:()=>({open:soundtrack.open,status:trackPreview?.status||'stopped',selected:soundtrack.selected,
  position:soundtrackPosition(),loading:soundtrack.busy,cached:[...bgmCache].filter(([,e])=>e.buf).map(([u])=>u),
  decodedBytes:[...bgmCache.values()].reduce((sum,e)=>sum+(e.buf?e.buf.length*e.buf.numberOfChannels*4:0),0)})};
