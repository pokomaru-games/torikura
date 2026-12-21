'use strict';
// 曲を追加したらASSETSの一覧と、生成済みの実音源メタデータを更新する。
/* SOUNDTRACK_METADATA_BEGIN */
const SOUNDTRACK_METADATA = {
  "assets/bgm/op_tric_crac.mp3": {
    "duration": 90,
    "bytes": 2178769,
    "sha256": "fc466efb585f082e3be2d795d6aaa6dc007a06757cedf4409c463ae596e389df"
  },
  "assets/bgm/op.mp3": {
    "duration": 62.4,
    "bytes": 1553813,
    "sha256": "f9d358ca7e28b7b58fddf3f2c6c651659bbcdf36de8abc480bc82af6501c3087"
  },
  "assets/bgm/select.mp3": {
    "duration": 73.32,
    "bytes": 1844173,
    "sha256": "28c2e35a4938d9216defb7834ecad97d720d009a338e795b91399c9798103264"
  },
  "assets/bgm/result.mp3": {
    "duration": 87.84,
    "bytes": 2177407,
    "sha256": "b98f6fdea4f99385e3840f7c5f906086542d533ba57a2b79bdba931572d46ba5"
  },
  "assets/bgm/battle.mp3": {
    "duration": 88.92,
    "bytes": 2049245,
    "sha256": "235c5efdbe9ae68445f03a288cf1ad57a1c044c6c5ef5c5172fb10525224f909"
  },
  "assets/bgm/battle_victory_riff.mp3": {
    "duration": 89.52,
    "bytes": 2002832,
    "sha256": "37d24a798168f81576d27a7818c49829fe265be0a473ebcce53e35e65ea14c85"
  },
  "assets/bgm/battle_dokkan.mp3": {
    "duration": 89.64,
    "bytes": 2010592,
    "sha256": "59d0aef29c1b096752df3f58965b594c80428f3b0214eb31219ca2025801802b"
  },
  "assets/bgm/battle_fireworks_finale.mp3": {
    "duration": 89.88,
    "bytes": 2281946,
    "sha256": "8a12c57cf592f412dde6b9317926b60e83f90dd9b35442a31f1e3c2dd95fe253"
  },
  "assets/bgm/battle_pixel_showdown.mp3": {
    "duration": 89.52,
    "bytes": 2007793,
    "sha256": "d86d4c1ceb0ee682b41f11f73666d1c8fa60acfcf8a0c26160e5b1a35899d3cc"
  },
  "assets/bgm/battle_mechanical_resolve.mp3": {
    "duration": 89.96,
    "bytes": 2036306,
    "sha256": "82b721cfc80768e3c214d2e97db32d80d9404ce0a62e1370a6e3f7fd6d0ec7cf"
  },
  "assets/bgm/battle_final_consecration.mp3": {
    "duration": 88.8,
    "bytes": 2098527,
    "sha256": "bbe1f790ba33924a5b91a58a73f936064c1f2aa50079846d8333abd4ab116ede"
  },
  "assets/bgm/battle_denpa_battle_royale.mp3": {
    "duration": 89.56,
    "bytes": 2058927,
    "sha256": "cc50643c3113bce35da4f57bee47989749f97b4d5d6d5bba1cc712206e9c64f9"
  },
  "assets/bgm/battle_crystalline_assault.mp3": {
    "duration": 89.6,
    "bytes": 2150460,
    "sha256": "f775027bfef1b137737ffd31c6ca73fad2a374870612ee9fc36e0a3416f67808"
  }
};
/* SOUNDTRACK_METADATA_END */
function soundtrackTracks(){
  return [
    {id:'op',name:'Tric Crac',url:ASSETS.bgm.op},
    {id:'opClassic',name:'とりっくくらっくオープニング',url:ASSETS.bgm.opClassic},
    {id:'select',name:'とりっくくらっくキャラセレクト',url:ASSETS.bgm.select},
    {id:'result',name:'とりっくくらっくリザルト',url:ASSETS.bgm.result},
    ...ASSETS.bgm.battleList,
  ].filter((t,i,all)=>t&&t.url&&all.findIndex(o=>o&&(o.id===t.id||o.url===t.url))===i) // 同じ曲(ID・URL)の二重登録を防ぐ
   .map(t=>({...t,duration:SOUNDTRACK_METADATA[t.url]?.duration||0,cover:t.cover||ASSETS.ui.soundtrackCover}));
}
