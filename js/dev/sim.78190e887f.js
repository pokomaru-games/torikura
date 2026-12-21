// tric crac js/dev/sim.js — 検証用の自動対戦・window.__test(v0.35 の UI スクリプト 7493〜7548 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 検証用:CPU同士の自動対戦(画面には出ない。ブラウザのコンソールから __sim(100) で実行) =====
// chars を渡すとキャラIDを指定できる(4人形式で指定する)
function simulate(games, over = {}, levels = ['normal','normal','normal','normal']) {
  return simulateN(games, over, levels);
}
window.__sim = simulate;
// 4人固定。rotateは開始位置と難易度の対応を回す。チームでは所属チームの結果を各枠に集計する。
function simulateN(games, over = {}, levels = ['normal','normal','normal','normal'], rotate = false) {
  if (levels.length !== 4) throw new Error('現行の自動対戦は4人固定です。旧形式はtests/run_legacy_phase2.cjsで検証してください');
  const res={games,players:4,first:[0,0,0,0],avgRank:[0,0,0,0],avgFans:[0,0,0,0],hits:[0,0,0,0],selfHits:0,chained:0};
  for(let g=0;g<games;g++){
    const st=newState({...RULES,...over},1000+g);st.started=true;
    const shift=rotate?g%4:0,cs=levels.map((_,id)=>new CPU(id,levels[(id+shift)%4],1000+g));
    while(!st.ended){step(st,cs.map(c=>c.input(st,FIXED)),FIXED);for(const e of st.events){if(e.type==='hit'&&e.self)res.selfHits+=1/games;if(e.type==='burst'&&e.chain>=2)res.chained+=1/games;}st.events=[];}
    const rk=audienceResult(st).ranks,fans=audienceScores(st).players;
    for(let k=0;k<4;k++){const id=(k+4-shift)%4,team=st.players[id].team;res.first[k]+=rk[team]===1?1:0;res.avgRank[k]+=rk[team]/games;res.avgFans[k]+=fans[id]/games;/*加算型:fans は人数*/res.hits[k]+=st.players[id].hits/games;}
  }
  return res;
}
window.__simN = simulateN;
window.__test = { get S() { return S; }, get phase() { return phase; }, RULES, CHARACTERS, selection, reset, newMatch, showScreen, human, counts, peek, get DEBUG() { return DEBUG; },
  get lastRecord() { return LAST_RECORD; }, get resFx() { return resFx; }, get rs() { return rs; } }; // v0.26 lastRecord:直前の試合の記録 resFx:リザルトの台詞

