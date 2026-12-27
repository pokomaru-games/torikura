// 練習場の入退場と表示。能力値・基本アクションは共通コアで処理する。
'use strict';
function startPractice(charId=S&&S.practice?S.players[0].char:selection[0]){
  if(!CHARACTERS.some(c=>c.id===charId))charId=CHARACTERS[0].id;
  ensureAudio();exitDebug();syncRules();resetLoopGuard();reset(charId);charWalkPrepare([S.players[0].char]); // 歩行モーションの画像(練習で動くのは自分だけ)
  phase='play';S.started=true;showScreen('play');clearCd();clearBannerFx();voiceStop();
  layout();updateHUD();if(typeof syncKeyBindingLabels==='function')syncKeyBindingLabels();render(S,clock);
}
function updatePracticeUI(){
  if(!S.practice)return;
  const select=$('practiceChar');
  if(!select.options.length)for(const ch of CHARACTERS){const option=document.createElement('option');option.value=ch.id;option.textContent=charDisplayName(ch.id);select.appendChild(option);}
  select.value=S.players[0].char;
  const on=S.practice.pulseOn,button=$('practicePulse');button.textContent='パリィ設備 '+(on?'ON':'OFF');button.setAttribute('aria-pressed',String(on));
  $('practiceStatus').textContent=S.players.map((p,id)=>(id?'ダミー'+id:'あなた')+' '+(isGhost(p)?'復帰 '+Math.max(0,Math.ceil(p.outUntil-S.t))+'秒':'HP '+p.hp+'/'+HP_RULE.max)).join('　');
}
function drawPracticeFloor(st){
  const [sx,sy]=PRACTICE_RULE.parrySpot,[ex,ey]=PRACTICE_RULE.emitter;
  ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';ctx.font=`700 ${Math.max(9,CS*.3)}px ${canvasFontFamily||'system-ui'}`;
  ctx.fillStyle='rgba(71,182,228,.45)';ctx.fillRect(sx*CS,sy*CS,CS,CS);
  ctx.fillStyle='#214b65';ctx.fillText('→',(sx+.5)*CS,(sy+.5)*CS);ctx.fillText('パリィ',(sx+.5)*CS,(sy+1.4)*CS);
  ctx.fillStyle=st.practice.pulseOn?'#e69850':'#9aabba';ctx.fillRect((ex+.12)*CS,(ey+.12)*CS,CS*.76,CS*.76);
  ctx.fillStyle='#283c52';ctx.fillText('設備',(ex+.5)*CS,(ey+.5)*CS);
  const short={speed:'速度',radius:'範囲',barrier:'バリア',minimap:'地図'};
  for(const pad of st.practice.pads){ctx.fillStyle='rgba(237,188,71,.25)';ctx.fillRect(pad.x*CS,pad.y*CS,CS,CS);ctx.fillStyle='#344459';ctx.fillText(short[pad.kind]||ITEMS[pad.kind].short,(pad.x+.5)*CS,(pad.y+1.3)*CS);}
  ctx.restore();
}
$('tPractice').onclick=()=>startPractice();
$('practiceChar').onchange=()=>{const char=$('practiceChar').value;$('practiceChar').blur();startPractice(char);};
$('practiceReset').onclick=()=>startPractice(S.players[0].char);
$('practiceTitle').onclick=()=>showScreen('title');
$('practicePulse').onclick=()=>{practicePulse(S,!S.practice.pulseOn);updatePracticeUI();};
