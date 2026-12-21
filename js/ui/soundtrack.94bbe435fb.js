'use strict';
const soundtrackUI={root:null,raf:0,lastFrame:0,seeking:false,seekIntent:false,seekRec:null,spectrum:new Uint8Array(64)};
const soundtrackTime=s=>{s=Math.max(0,Math.floor(Number(s)||0));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');};
const soundtrackIcons={
  play:'<path d="m8 5 11 7-11 7z" fill="currentColor"/>',pause:'<path d="M8 5v14M16 5v14"/>',stop:'<rect x="6" y="6" width="12" height="12" fill="currentColor"/>',
  prev:'<path d="M5 5v14m14-13-11 6 11 6z"/>',next:'<path d="M19 5v14M5 6l11 6-11 6z"/>',
  repeat:'<path d="M4 10V7h14l-3-3m5 10v3H6l3 3"/>',shuffle:'<path d="m3 6 4 0 10 12h4m-4-4 4 4-4 4M3 18h4L17 6h4m-4-4 4 4-4 4"/>',
  speaker:'<path d="M3 9h4l6-5v16l-6-5H3zM17 8q5 4 0 8"/>',muted:'<path d="M3 9h4l6-5v16l-6-5H3zM17 9l5 6m0-6-5 6"/>',
};
const soundtrackIcon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${soundtrackIcons[name]}</svg>`;
const soundtrackSpeakerIcon=muted=>typeof tcIconHtml==='function'?tcIconHtml(muted?'speaker-off':'speaker-on'):soundtrackIcon(muted?'muted':'speaker');
function soundtrackButton(id,label,icon,run){
  const b=document.createElement('button');b.type='button';b.className='musicButton';b.id=id;b.setAttribute('aria-label',label);b.title=label;b.innerHTML=(icon==='speaker'||icon==='muted')?soundtrackSpeakerIcon(icon==='muted'):soundtrackIcon(icon);b.onclick=run;return b;
}
function mountSoundtrack(box){
  soundtrackBegin();if(soundtrackUI.raf)cancelAnimationFrame(soundtrackUI.raf);soundtrackUI.raf=0;soundtrackUI.seeking=false;
  const root=document.createElement('div');root.className='soundtrack';root.id='soundtrackPlayer';
  const player=document.createElement('section');player.className='musicPlayer';player.setAttribute('aria-label','音楽プレイヤー');
  player.innerHTML='<div class="albumCover"><img id="trackCover" alt="とりっくくらっく サントラ"><span>オリジナルサウンドトラック</span></div><p id="previewStatus" role="status" aria-live="polite"></p><h3 id="trackName"></h3><canvas id="trackVisualizer" width="480" height="70" aria-hidden="true"></canvas><div class="trackTimes"><span id="trackElapsed">00:00</span><span id="trackDuration"></span></div><input id="trackSeek" class="tc-slider musicRange" type="range" min="0" max="1" step="0.1" value="0" aria-label="再生位置"><div id="trackControls" class="trackControls"></div><div class="trackVolume"><label for="trackVolume">音量</label><input id="trackVolume" class="tc-slider musicRange" type="range" min="0" max="100" step="5"><output id="trackVolumeValue" for="trackVolume"></output></div><p id="trackNotice" class="trackNotice"></p>';
  const controls=player.querySelector('#trackControls');
  const modes=document.createElement('p');modes.id='trackModes';modes.className='trackModes';controls.after(modes);
  controls.append(
    soundtrackButton('trackPrev','前の曲を再生','prev',()=>soundtrackNeighbor(-1)),
    soundtrackButton('trackPlay','再生','play',()=>trackPreview?.intent?soundtrackPause():soundtrackPlay()),
    soundtrackButton('trackStop','停止','stop',soundtrackStop),
    soundtrackButton('trackNext','次の曲を再生','next',()=>soundtrackNeighbor(1)),
    soundtrackButton('trackRepeat','リピート：オフ','repeat',()=>{soundtrack.repeat={off:'all',all:'one',one:'off'}[soundtrack.repeat];refreshSoundtrack();}),
    soundtrackButton('trackShuffle','シャッフル：オフ','shuffle',()=>{soundtrack.shuffle=!soundtrack.shuffle;soundtrack.bag=[];refreshSoundtrack();}),
  );
  const volume=player.querySelector('#trackVolume');volume.oninput=()=>saveMix({bgmVolume:Number(volume.value)});
  player.querySelector('.trackVolume').append(soundtrackButton('trackMute','音楽の個別ミュート','speaker',()=>saveMix({bgmMuted:!OPTIONS.bgmMuted})));
  const seek=player.querySelector('#trackSeek');
  seek.addEventListener('pointerdown',()=>{if(!trackPreview)return;soundtrackUI.seeking=true;soundtrackUI.seekIntent=trackPreview.intent;soundtrackUI.seekRec=trackPreview;soundtrackPause();});
  seek.oninput=()=>{if(soundtrackUI.seeking){$('trackElapsed').textContent=soundtrackTime(seek.value);seek.style.setProperty('--level',100*seek.value/Math.max(1,seek.max)+'%');}else soundtrackSeek(seek.value);};
  const commit=()=>{if(!soundtrackUI.seeking)return;const resume=soundtrackUI.seekIntent,r=soundtrackUI.seekRec,v=seek.value;soundtrackUI.seeking=false;if(r===trackPreview&&soundtrack.open){soundtrackSeek(v);if(resume)soundtrackPlay();}refreshSoundtrack();};
  seek.onchange=()=>{if(soundtrackUI.seeking)commit();};
  for(const e of ['pointerup','pointercancel','lostpointercapture'])seek.addEventListener(e,commit);
  const list=document.createElement('section');list.className='musicListPanel';list.setAttribute('aria-label','楽曲一覧');
  const heading=document.createElement('div');heading.className='musicListHeading';const title=document.createElement('h3');title.textContent='楽曲一覧';const count=document.createElement('span');count.textContent=soundtrackTracks().length+'曲';heading.append(title,count);
  const songs=document.createElement('div');songs.className='musicList';songs.id='trackList';songs.tabIndex=0;songs.setAttribute('aria-label','楽曲一覧をスクロール');
  soundtrackTracks().forEach((t,i)=>{
    const b=document.createElement('button');b.type='button';b.className='trackRow';b.dataset.track=t.id;
    const n=document.createElement('span');n.className='trackNumber';n.textContent=String(i+1).padStart(2,'0');
    const icon=document.createElement('span');icon.className='trackState';icon.setAttribute('aria-hidden','true');icon.innerHTML=soundtrackIcon('play');
    const name=document.createElement('span');name.className='trackRowName';name.textContent=t.name;
    const time=document.createElement('span');time.className='trackRowTime';time.textContent=t.duration?soundtrackTime(t.duration):'--:--';
    b.append(n,icon,name,time);b.onclick=()=>playTrackPreview(t);songs.append(b);
  });
  list.append(heading,songs);root.append(player,list);box.append(root);soundtrackUI.root=root;refreshSoundtrack();
}
function soundtrackVisualizerActive(){return !!(soundtrack.open&&settingsOpen()&&setTab==='tracks'&&!document.hidden&&!soundtrack.background&&trackPreview?.src&&audioCanRun()&&soundtrackUI.root?.isConnected);}
function drawSoundtrackVisualizer(active){
  const cv=$('trackVisualizer');if(!cv)return;const c=cv.getContext('2d');c.clearRect(0,0,cv.width,cv.height);
  const count=32,gap=5,padX=8,padY=2,usableW=Math.max(1,cv.width-padX*2),w=(usableW-gap*(count-1))/count,baseY=cv.height-padY;
  if(active)trackPreview.analyser.getByteFrequencyData(soundtrackUI.spectrum);
  for(let i=0;i<count;i++){const value=active?(soundtrackUI.spectrum[i*2]+soundtrackUI.spectrum[i*2+1])/510:0,h=active?Math.max(2,value*(baseY-padY)):2;c.fillStyle=i<count/2?'#00F0FF':'#FF4FA3';c.globalAlpha=active?.9:.22;c.fillRect(padX+i*(w+gap),baseY-h,w,h);}
  c.globalAlpha=1;
}
function soundtrackFrame(t){
  soundtrackUI.raf=0;if(!soundtrackVisualizerActive()){drawSoundtrackVisualizer(false);return;}
  if(t-soundtrackUI.lastFrame>=1000/30){soundtrackUI.lastFrame=t;drawSoundtrackVisualizer(true);updateSoundtrackPosition();}
  soundtrackUI.raf=requestAnimationFrame(soundtrackFrame);
}
function updateSoundtrackPosition(){
  if(soundtrackUI.seeking||!$('trackSeek'))return;
  const r=trackPreview,t=soundtrackTracks().find(t=>t.id===soundtrack.selected),d=r?.duration||t?.duration||0,pos=soundtrackPosition();
  const seek=$('trackSeek');seek.max=String(d||1);seek.value=String(pos);seek.disabled=!r||!d;seek.style.setProperty('--level',(d?100*pos/d:0)+'%');
  $('trackElapsed').textContent=soundtrackTime(pos);$('trackDuration').textContent=d?soundtrackTime(d):'--:--';seek.setAttribute('aria-valuetext',soundtrackTime(pos)+' / '+(d?soundtrackTime(d):'不明'));
}
function refreshSoundtrack(){
  if(!soundtrack.open||!soundtrackUI.root?.isConnected){if(soundtrackUI.raf)cancelAnimationFrame(soundtrackUI.raf);soundtrackUI.raf=0;return;}
  const r=trackPreview,t=soundtrackTracks().find(t=>t.id===soundtrack.selected)||soundtrackTracks()[0];if(!t)return;
  const text=trackPreviewText();if($('previewStatus').textContent!==text)$('previewStatus').textContent=text;
  $('trackName').textContent=t.name;if($('trackCover').getAttribute('src')!==t.cover)$('trackCover').src=t.cover;
  const play=$('trackPlay'),wanted=!!r?.intent;play.innerHTML=soundtrackIcon(wanted?'pause':'play');play.setAttribute('aria-label',wanted?'一時停止':'再生');play.title=wanted?'一時停止':'再生';
  const repeat=$('trackRepeat'),label='リピート：'+{off:'オフ',all:'全曲',one:'1曲'}[soundtrack.repeat];repeat.classList.toggle('on',soundtrack.repeat!=='off');repeat.setAttribute('aria-label',label);repeat.title=label;repeat.dataset.mode=soundtrack.repeat;repeat.setAttribute('aria-pressed',String(soundtrack.repeat!=='off'));
  const shuffle=$('trackShuffle');shuffle.classList.toggle('on',soundtrack.shuffle);shuffle.setAttribute('aria-pressed',String(soundtrack.shuffle));shuffle.title='シャッフル：'+(soundtrack.shuffle?'オン':'オフ');shuffle.setAttribute('aria-label',shuffle.title);
  $('trackModes').textContent=label+' ／ '+shuffle.title;
  const volume=$('trackVolume');volume.value=String(OPTIONS.bgmVolume);volume.style.setProperty('--level',OPTIONS.bgmVolume+'%');$('trackVolumeValue').value=OPTIONS.bgmVolume+'%';
  const mute=$('trackMute');mute.innerHTML=soundtrackSpeakerIcon(OPTIONS.bgmMuted);mute.classList.toggle('on',OPTIONS.bgmMuted);mute.setAttribute('aria-pressed',String(OPTIONS.bgmMuted));
  $('trackNotice').textContent=OPTIONS.muted?'一括ミュート中':OPTIONS.bgmMuted?'音楽を個別ミュート中':OPTIONS.bgmVolume===0?'音楽音量は0%です':'';
  for(const row of $('trackList').children){const selected=row.dataset.track===soundtrack.selected,playing=selected&&r?.status==='playing';row.classList.toggle('selected',selected);row.classList.toggle('playing',playing);row.setAttribute('aria-current',String(selected));row.querySelector('.trackState').innerHTML=soundtrackIcon(playing?'pause':'play');}
  updateSoundtrackPosition();
  if(soundtrackVisualizerActive()){if(!soundtrackUI.raf)soundtrackUI.raf=requestAnimationFrame(soundtrackFrame);}
  else {if(soundtrackUI.raf)cancelAnimationFrame(soundtrackUI.raf);soundtrackUI.raf=0;drawSoundtrackVisualizer(false);}
}
