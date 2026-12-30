
'use strict';
/* =========================================================
   構成(担当分けのための区切り)
   1. ルール設定 RULES … 切り替え可能な仕様と初期値
   2. 盤面データ MAPS(v0.14 からステージのデータ STAGE_DATA から作る)
   3. コア(ルール処理) … newState / step。描画・音・入力に依存しない
   4. 操作者(コントローラー) … 人とCPUが同じ形の入力 {mx, my, place} を出す
   5. 描画 render(state) … stateを読むだけ
   6. UI・入力・効果音
   ========================================================= */

// ===== 2. 盤面(ステージ) =====(ルール設定の選択肢に使うので、1 より前に置く)
/* v0.14 ステージはゲーム本体の外(stages/ のフォルダ)で定義し、tools/build_stages.py が HTML に埋め込む。
   STAGE_DATA = { default:既定のステージID, list:[画面に出す順のID], aliases:{ 古い値:ID }, paintAlpha:床画像の上に重ねるペンキの不透明度,
     stages:{ ID:{ id, name, description, N:一辺のマス数, rows:[地形の行], objects:{ 記号:{ name, type:'floor'|'block'|'breakable', color?, image?, hp?(breakable の耐久力) } },
              starts:{ '2':[[列,行]×2], '3':[×3], '4':[×4], team:[×4] }, sprites:[{ x, y, w, h, image? }], floor, block, breakable(v0.16 壊せる物の数) } } }
   Web Worker では self.__STAGE_DATA(labMakeWorker が先頭に入れる)を読む。
   MAPS[ID] は v0.13 までと同じく rows / starts(1対1の開始位置)を持つ。古い値 'l'(24×24)・'s'(18×18)は事務所(大・小)の別名 */
const STAGE_DATA = (() => {
  if (typeof self !== 'undefined' && self.__STAGE_DATA) return self.__STAGE_DATA;
  const el = typeof document !== 'undefined' && document.getElementById('stageData');
  if (el && el.textContent.trim()) return JSON.parse(el.textContent);
  throw new Error('ステージのデータが無い(tools/build_stages.py で HTML に埋め込む)');
})();
const STAGE_IDS = STAGE_DATA.list.slice();
const STAGE_RANDOM = 'random'; // おまかせ(試合開始のときに全ステージから等確率で選ぶ)
// 地形の記号がブロックか。定義に無い記号は従来どおり '#' だけを壁にする(検証用に手で作った盤面のため)
const isBlockCh = (m, ch) => m.objects && m.objects[ch] ? m.objects[ch].type === 'block' : ch === '#';
/* v0.16 壊せる物(STAGE_FEATURE:breakable … tools/build_stages.py が対応を確かめる目印)
   type:'breakable' の記号。壊れるまでは壁と同じ(通れない・塗れない・花火を置けない・爆発を遮る)。
   爆発が当たるたびに耐久力(hp。ステージの定義。省略は1)が1減り、0で床になる。壊した跡はステージ本来の床になる */
const isBreakCh = (m, ch) => !!(m.objects && m.objects[ch] && m.objects[ch].type === 'breakable');
/* v0.17 アイテム。効果量・持続秒・出現の決まりは下の定数で変えられる
   出現:壊せる物が壊れたマスに breakChance の確率/試合開始から interval 秒ごとに床のどこかに1個(warn 秒前に場所を予告)。
   通常の箱は取得時に、その取得者の有効候補から ITEM_WEIGHTS の重みで抽選する(st.itemRng)。
   取るまで種類は見えない(画面は「?」)。触れたら取って、すぐ効く。life 秒取られなければ消える。爆発では消えない。
   効果は種類ごとに残り秒を持つ(pl.fx[種類])。同じ種類を取り直すと残り秒が持続秒に戻る(効果量は重ならない)。被弾しても消えない */
const ITEM_KINDS = Object.freeze(['speed', 'radius', 'minimap', 'barrier', 'pushSpeed', 'remote']);
const ABILITIES_ENABLED = false; // 旧塗装技・パッシブの資産を保全し、休止を維持。現行S03は別管理。
// 観客方式の固有技だけを再開。旧塗装技・パッシブの休止とは分ける。
const SKILL_RULE = Object.freeze({ max: 100, perSecond: 2.5 });
const activeSkill = id => id === 'S03';
const ITEMS = {
  speed: { name: 'スピード強化', short: 'スピード', dur: 15, mul: 1.25 },        // 移動速度×1.25
  radius: { name: '爆発範囲強化', short: '爆発範囲', dur: 15, add: 0.5 },         // 爆破半径+0.5マス(置いた時点で決まる。効果が切れても置いた花火はそのまま)
  barrier: { name: 'バリア', short: 'バリア', dur: Infinity },
  pushSpeed: { name: '押し込み速度強化', short: '押し込み', dur: 15, mul: 1 },
  remote: { name: 'リモコンCRAC', short: 'リモコン', dur: 30 },
  minimap: { name: 'ミニマップ表示', short: 'ミニマップ', dur: 20 },             // ミニマップを出す(画面だけ。CPU の判断は変えない)
  float: { name: '浮遊', short: '浮遊', dur: 15, mul: 0.8 },                      // 移動速度×0.8、敵陣地の鈍化を受けない
  walkPaint: { name: '敵陣地歩行塗装', short: '歩いて塗り替え', dur: 10 },        // 歩いて敵の色を塗り替えられる(敵陣地の鈍化はそのまま効く)
  kick: { name: 'CRACキック', short: 'キック', dur: 15, dist: 5 },                // 触れた花火を進む向きに最大 dist マス動かす
};
const ITEM_RULE = { breakChance: 0.3, interval: 10, warn: 2, life: 15 };
// 出現時に既存6種から等確率でランダム決定する(取得者・所持状況による候補除外・種類変更・再抽選は行わない)。
const ITEM_WEIGHTS = { speed:1, radius:1, minimap:1, barrier:1, pushSpeed:1, remote:1 };
function itemCandidates(st,pl){return ITEM_KINDS.filter(k=>!(k==='barrier'&&fxOn(pl,k))&&!(k==='remote'&&(!pl.human||pl.remote||st.timeLeft+1e-9<ITEMS.remote.dur)));}
function canAcquireItem(st,pl,k){return ITEM_KINDS.includes(k)&&!(k==='barrier'&&fxOn(pl,k))&&!(k==='remote'&&(!pl.human||pl.remote||st.timeLeft+1e-9<ITEMS.remote.dur));}
function drawItem(st){const ks=ITEM_KINDS,total=ks.reduce((n,k)=>n+ITEM_WEIGHTS[k],0);let n=st.itemRng()*total;for(const k of ks){n-=ITEM_WEIGHTS[k];if(n<0)return k;}return ks.at(-1);}
const itemsOn = st => st.rules.items !== 'off'; // rules.items === 'off'(検証用)でアイテムなし(v0.16 と同じ結果)
const fxOn = (pl, k) => ITEM_KINDS.includes(k) && (k==='remote'?!!pl.remote:pl.fx[k]>0);
const itemSpeedMul = pl => (fxOn(pl, 'speed') ? ITEMS.speed.mul : 1) * (fxOn(pl, 'float') ? ITEMS.float.mul : 1); // 現行はspeedのみ有効
const radiusOf = pl => pl.perf.radius + (fxOn(pl, 'radius') ? ITEMS.radius.add : 0); // これから置く花火の半径
/* v0.38 2-2 パッシブ能力(共通パッシブ)。キャラクターとは分けて、参加者(プレイヤー)ごとに持つ(newState の passives。pl.passives = ['P01'] など)。
   能力は互いに独立。固有パッシブを足す・差し替えるときは、この表に1つ足し、効く場所(下の各 *Of 関数・tryPlace・giveItem)に条件を足す。
   パッシブを持たない人には何も効かず、乱数も使わない(パッシブなしの対戦は 2-1 までと同じ結果)。
   ・P01 地面鈍化軽減:地面(相手の色の上、床ルール「遅くなる」)による速さの鈍化量を ×0.90(倍率の加算ではない。ほかの減速は変えない)
   ・P02 被弾硬直軽減:被弾停止(敵・仲間・自分の花火のすべて)の秒を ×0.80(停止明けの無敵の秒は変えない)
   ・P03 花火範囲抽選:置いた時点で 10% の確率で爆破半径 +1。結果は花火ごとに決まり(f.boost)、あとで引き直さない。
     抽選はパッシブ専用の乱数 st.passRng(ゲーム・アイテムの乱数とは別の列)で、P03 を持つ人が置いたときだけ引く
   ・P04 アイテム効果すごい延長されるかもしれない:時間制のアイテム(いまは ITEM_KINDS の7種類すべて)を取ったときの効果時間 +2秒。
     即時効果・恒久効果のアイテムには付けない(いまは無い)。使用期限の延長ではない */
const PASSIVES = Object.freeze({
  P01: Object.freeze({ id: 'P01', name: '地面鈍化軽減', desc: '地面による移動速度の鈍化量を10%軽減する', groundSlowMul: 0.9 }),
  P02: Object.freeze({ id: 'P02', name: '被弾硬直軽減', desc: '被弾硬直時間を20%短縮する', stunMul: 0.8 }),
  P03: Object.freeze({ id: 'P03', name: 'CRAC範囲抽選', desc: 'CRAC設置時に10%の確率で爆発範囲を＋1する', chance: 0.1, add: 1 }),
  P04: Object.freeze({ id: 'P04', name: 'アイテム効果すごい延長されるかもしれない', desc: '時間制の強化アイテムの効果時間を2秒延長する', itemAdd: 2 }),
});
const PASSIVE_IDS = Object.freeze(Object.keys(PASSIVES));
const hasPassive = (pl, id) => ABILITIES_ENABLED && !!(pl.passives && pl.passives.includes(id));
// 渡された値(ID 1つ・ID の配列・null)を、知っている ID だけの凍結した配列にする(重なりは1つに)
// v0.38 2-3B 登録 ID の判定:表に自分で持つ名前だけ(toString・constructor・__proto__ など、オブジェクトの元から来る名前は ID ではない)
const ownId = (tbl, v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(tbl, v);
const isPassiveId = v => ownId(PASSIVES, v);
const normPassives = v => !ABILITIES_ENABLED ? Object.freeze([]) : Object.freeze([...new Set((Array.isArray(v) ? v : v ? [v] : []).filter(isPassiveId))]);
// 相手の色の上での速さの倍率(床ルール「遅くなる」のとき)。P01 は鈍化量(1 − 倍率)を ×0.90 にする
const enemyFloorMul = pl => hasPassive(pl, 'P01') ? 1 - (1 - pl.perf.enemy) * PASSIVES.P01.groundSlowMul : pl.perf.enemy;
// 時間制のアイテムを取ったときの効果時間(P04 は +2秒)
const itemDurOf = (pl, k) => ITEMS[k].dur + (hasPassive(pl, 'P04') ? PASSIVES.P04.itemAdd : 0);
/* 現行の固有技試作:CHARACTERS.skillIdで割当。S03のみ有効、0～100%、対戦経過1秒につき2.5%。
   充填はchargeSkills、発動は既存useSkill、爆発は現行burstを使う。以下は保全している旧方式の説明。
   v0.38 2-3A-2 技(共通技)。パッシブと同じく、キャラクターとは分けて参加者ごとに1つ持つ(newState の skills。pl.skill = { id, gauge, max } / 技なしは null)。
   設計は docs/v038_23a1_design.md(第10章が開発者の決定)。この表には、実装した技だけを登録する(未実装の技は登録しない)。
   ・発動:人・CPU・自動対戦とも、入力 inputs[id].skill を step の中の useSkill() で処理する(同じ処理)。
     事前条件(skillReady):試合中・技あり・ゲージ ≧ 消費量・停止中は stunOK の技だけ・can()(あれば)。満たさなければ何もしない(消費なし)。
     run() の結果 ok:true は全額、ok:false(発動後の失敗)は半額(切り捨て)を消費する。halt:true なら、その刻みの設置・移動・足元の塗りをしない。
   ・ゲージ:通常の花火の塗りで、マスが未塗装か別のチームの色から自分のチームの色に変わるたびに、その花火を置いた人に +1(上限=消費量。applyWaves)。
     技の印 sk の付いた波(技が起こした塗り。v0.38 2-3B の S02 から)では増えない。足元の塗りでは増えない。
   ・技の塗り(v0.38 2-3B):塗りの波に印 sk(技の ID)を付ける(skillPaintWaves)。通常の花火の波と同じ規則(届く時刻・同じ刻みの別チームとの相殺)で塗り、
     戦績は skPaint・skRepaint に分ける(burstPaint・repaint・invGain・retake には入れない)。ゲージは増えない。
   ・向き(v0.38 2-3B):人ごとの 4 方向 pl.dir4('front'=下・'back'=上・'right'・'left'。開始は 'front')。step の移動のあとに nextDir4 で決める。絵も同じ値を使う
   ・乱数:技専用の st.skillRng(ゲーム・アイテム・パッシブの乱数とは別の列)。技が乱数を使うときだけ引く。
   ・willFail(st, pl):発動しても失敗が確定しているか(CPU が発動を避ける判断にだけ使う。人のボタンは押せる)。
   技を持たない人には何も起きず、乱数も使わない(技なしの対戦は 2-2 までと同じ結果) */
const SKILLS = Object.freeze({
  // S01 テレポート:4人戦の開始地点4か所から、今いるマス・他の人の体が重なる地点・花火のある地点を除いて、ランダムに1か所へ移る。
  // 行き先が無ければ失敗(半額)。停止中も使え、停止を解く(新しい無敵は付けない。いまの無敵はそのまま)。移った刻みは設置・移動・足元の塗りをしない。
  // 着地点のアイテムは、同じ刻みの itemStep で普通に取る。爆風の安全は保証しない
  S01: Object.freeze({ id: 'S01', name: 'テレポート', desc: '4人戦の開始地点のどこかへ瞬間移動する', cost: 30, stunOK: true,
    run: (st, pl) => skillTeleport(st, pl), willFail: (st, pl) => !teleportDests(st, pl).length }),
  // S02 直線ペイント(v0.38 2-3B):いまのマスから向いている方向(pl.dir4)へ、幅1マスで塗りの波を出す(届く時刻は花火と同じく距離×C.WAVE)。
  // 盤面の端・壁・壊れていない箱(st.wall)の手前で止まる。壁・箱は塗らず、箱も壊さない。人・花火のマスは通り抜ける。被弾・誘爆なし。
  // 移動は止めない(同じ刻みの設置・移動はふつうに行う)。停止中は使えない。新しく塗れたマスが 0 でも成功(全額)。消費 40 は暫定値
  S02: Object.freeze({ id: 'S02', name: '直線ペイント', desc: '向いている方向へ一直線に塗る', cost: 40, stunOK: false,
    run: (st, pl) => skillLinePaint(st, pl) }),
  // S03 一斉起爆(v0.38 2-3C):発動した時点で置かれている全員の花火(キックで動いた花火も st.fws にある)に起爆の予約 f.det を付け、
  // 同じ刻みの「弾ける花火」に入れて同時爆破する。持ち主・範囲・色・被弾・連鎖・壁と箱は既存の burst のまま。停止中も使え、停止は解かない。
  // 予約の無い花火が 0 なら失敗(半額。同じ刻みに後から発動した人も、残りが無ければ失敗)。発動の後に置かれた花火は対象外。移動は止めない。
  // 起因(技起爆)は f.sk に記録し、波・箱の跡・被弾の周りの床(steal)・連鎖の先へ受け渡す(burstCause)。戦績は持ち主の花火の戦績のまま、ゲージだけ増やさない
  S03: Object.freeze({ id: 'S03', name: '一斉起爆', desc: '全員のCRACを一斉起爆。転がるCRACやリモコンCRACも対象。', cost: 100, stunOK: true,
    run: (st, pl) => skillDetonateAll(st, pl), willFail: st => !st.fws.some(f => !f.det) }),
  // S04(v0.38 2-3C):いまのマスを中心に、マスの中心どうしの距離 6 以内(厳密)の円に波状の塗り(壁越しに届く。壁は塗らない)。
  // 円の中の壊れていない箱は耐久力によらず壊す(アイテムの抽選は通常の箱と同じ)。花火の誘爆・人への被弾はない。技の塗りとして数え、ゲージは増えない。
  // 発動した人は自分だけ停止する(selfPen。敵の花火の被弾の値を基準に停止 ×1.2、P02 は掛かる、無敵・設置の制限は敵の被弾と同じ。
  // 無敵中でも・DEBUG の被弾の設定によらず強制。戦績は通常の被弾と分ける)。停止中は使えない。失敗はない。消費 80 は暫定値
  S04: Object.freeze({ id: 'S04', name: 'やだ！すっごい自爆するじゃん？やりおるまんか～？', desc: 'まわりを円く塗り、箱を壊す。使うと自分が止まる', cost: 80, stunOK: false,
    radius: 6, selfPen: Object.freeze({ base: 'enemy', stunMul: 1.2, invMul: 1, place: null }),
    run: (st, pl) => skillSelfBlast(st, pl) }),
});
const SKILL_IDS = Object.freeze(Object.keys(SKILLS));
const isSkillId = v => ownId(SKILLS, v); // v0.38 2-3B 不正な ID(toString など)は技なし
const normSkill = v => isSkillId(v) ? v : null;
const breakHp = (m, ch) => Math.max(1, Math.min(255, (m.objects[ch].hp | 0) || 1));
const startCell = p => ({ x: p[0] + .5, y: p[1] + .5 });
const MAPS = {};
for (const id of STAGE_IDS) {
  const d = STAGE_DATA.stages[id];
  MAPS[id] = { ...d, starts: d.starts['2'].map(startCell), startSets: Object.fromEntries(Object.entries(d.starts).map(([k, v]) => [k, v.map(startCell)])) };
}
for (const [a, id] of Object.entries(STAGE_DATA.aliases || {})) if (MAPS[id]) MAPS[a] = MAPS[id];
// 練習場は通常ステージの一覧・おまかせに含めない。既存素材を使わない簡易地形。
const PRACTICE_ID = 'practice_room';
const PRACTICE_RULE = { N: 19, pulseSec: 5, emitter: [7,5], parrySpot: [5,5], itemSec: 1 };
MAPS[PRACTICE_ID]=(()=>{
  const N=PRACTICE_RULE.N,rows=Array.from({length:N},(_,y)=>Array.from({length:N},(_,x)=>x===0||y===0||x===N-1||y===N-1?'#':'.'));
  for(const [x,y] of [[10,2],[10,3],[10,4],[4,14],[5,14],[14,11]])rows[y][x]='#';
  for(const [x,y] of [[10,7],[11,7],[12,7],[10,8],[12,8]])rows[y][x]='b';
  const starts=[[4,5],[12,5],[12,10],[14,14]].map(startCell);
  return {id:PRACTICE_ID,name:'練習場',N,rows:rows.map(r=>r.join('')),sprites:[],starts:starts.slice(0,2),startSets:{4:starts,team:starts},
    objects:{'.':{type:'floor',color:'#e4edf1',name:'床'},'#':{type:'block',color:'#53647a',name:'練習用の壁'},b:{type:'breakable',color:'#c79b63',hp:1,name:'練習用の箱'}}};
})();
// ルールの map(ステージID・古い値・'random')から、実際に使うステージIDを決める。
// 'random' は乱数の種から選ぶ(同じ種なら同じステージ。試合の乱数とは別の列なので、ステージが同じなら試合の結果は変わらない)。
// 分からない値は既定のステージ
function resolveStageId(map, seed) {
  if (map === STAGE_RANDOM) return STAGE_IDS[Math.floor(rng32(((seed || 1) * 2654435761 + 0x5157) >>> 0)() * STAGE_IDS.length)];
  if (MAPS[map]) return MAPS[map].id || map;
  return STAGE_DATA.default;
}
const stageName = id => id === STAGE_RANDOM ? 'おまかせ' : MAPS[id] && MAPS[id].name || String(id);
// 保存した値の引き継ぎ:'l'→事務所(大) 's'→事務所(小)。ステージIDとおまかせはそのまま。分からない値は既定のステージ
function migrateStage(v) { if (v === STAGE_RANDOM || STAGE_IDS.includes(v)) return v; const a = (STAGE_DATA.aliases || {})[v]; return a && MAPS[a] ? a : STAGE_DATA.default; }

// ===== 1. ルール設定 =====
/* v0.12 ルールの整理
   設定は5つの区分に分ける(RULE_GROUPS)。対戦で使うルールは composeRules() で毎回新しく組み立て、定義そのものは書き換えない
   ・game    … ゲームルール。ルールセット(RULESETS)で一元管理する。通常の対戦では変えられない(DEBUGで上書きできる)
   ・match   … 対戦の設定(人数・CPUの強さ・試合時間・盤面)。通常の対戦でプレイヤーが選ぶ
   ・display / control / sound … オプション。勝敗に関係しない。通常の対戦とDEBUG対戦で共通、端末に保存する
   ルールセットは「親のルールセット+差分」で定義する(今は standard の1つだけ)。
   perfOverride:ルールセットとして全員の性能値を上書きする場合だけ使う(例:DEBUGの被弾停止・無敵の秒数)。
   キャラクター固有の性能(PERF の段階)とは別物で、空なら各キャラの性能のまま(いまは全員 Lv.3) */
const RULE_GROUPS = Object.freeze({
  match: ['players', 'team', 'cpu', 'time', 'map'], // team:チーム編成(v0.13。'off'=個人戦)
  game: ['hit', 'selfHit', 'passFw', 'size', 'fuse', 'chain', 'hide',
    // v0.13 被弾原因別ペナルティ(敵の花火・仲間の花火・自分の花火ごとに 停止秒・無敵秒・無敵中の設置)
    'stunEnemy', 'invEnemy', 'placeEnemy', 'stunAlly', 'invAlly', 'placeAlly', 'stunSelf', 'invSelf', 'placeSelf'],
  display: ['view', 'minimap', 'warn', 'motion'],
  control: ['move', 'place'],
  sound: ['sound', 'bgm'], // v0.24 bgm
});
const RULESET_DEFS = {
  // スタンダード:v0.11 までの既定ルールをそのまま暫定の標準とする(v0.12)
  standard: { label: 'スタンダード', parent: null, perfOverride: {}, rules: {
    enemyFloor: 'normal', ownFloor: 'normal', walkRepaint: 'off',
    hit: 'stun', selfHit: 'stun', steal: 'off', passFw: 'pass',
    size: 'mid', fuse: 'mid', chain: 'all',
    hide: 20, // v0.6で追加。終盤に応援ファン数を隠す残り秒('off'で隠さない)。集計と勝敗は変わらないが、終盤の情報量を左右するのでゲームルールとして扱う(v0.12で開発者が決定)
    // v0.13:被弾原因別ペナルティ(新しい標準。v0.12 までの invPlace:'allow' と全員共通の停止1.5秒・無敵2秒は「旧標準」として PEN_PRESETS.legacy に残す)
    stunEnemy: 1.6, invEnemy: 2, placeEnemy: 'forbid',
    stunAlly: 1.5, invAlly: 2, placeAlly: 'forbid',
    stunSelf: 1.2, invSelf: 1, placeSelf: 'allow',
    lockEnemy: 1, lockAlly: 1, // 2026-12-27 Ver.0.3.0:敵・仲間の通常被弾で置けない秒(停止明けから。無敵の秒とは別。以前は無敵と同じ2秒)。HP0からの復帰には使わない
  } },
  // 例(未実装):matsuri: { label: 'お祭りバトル', parent: 'standard', perfOverride: {}, rules: { size: 'large' } }
};
// ルールセットを親からたどって解決する(結果は凍結した新しいオブジェクト)
function rulesetOf(id = 'standard') {
  const d = RULESET_DEFS[id]; if (!d) throw new Error('ルールセットが無い:' + id);
  const p = d.parent ? rulesetOf(d.parent) : { rules: {}, perfOverride: {} };
  return Object.freeze({ id, label: d.label, rules: Object.freeze({ ...p.rules, ...d.rules }), perfOverride: Object.freeze({ ...p.perfOverride, ...(d.perfOverride || {}) }) });
}
const MATCH_DEFAULT = Object.freeze({ players: 4, team: 'off', cpu: 'normal', time: 90, map: STAGE_DATA.default }); // v0.14 map はステージID('random'=おまかせ)
/* v0.13 チーム編成(チームバトル。合計4人・2チーム)。sizes=[あなたのチームの人数, あいてのチームの人数]
   プレイヤー番号は「あなたのチーム → あいてのチーム」の順に並べる(全員対等・リーダー無し)。
   通常・DEBUG・LABは2v2のみ。旧形式は7a95886の分離検証環境で保全する */
const TEAM_FORMATS = Object.freeze({ '2v2': Object.freeze({ label: '2 VS 2', sizes: Object.freeze([2, 2]), note: '同じ人数' }) });
const teamFormatOf = rules => TEAM_FORMATS[rules && rules.team] || null;
const OPTION_DEFAULT = Object.freeze({
  view: 'cam', minimap: 'off', warn: 'blink', // v0.5で追加(描画のみ。勝敗には関係しない)
  // v0.8で追加(描画のみ)。結果発表のズームや花火の粒を控えめにする。端末の「視差効果を減らす」がオンなら最初から控えめ
  motion: (typeof window !== 'undefined' && window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'less' : 'full',
  move: 'A', place: 'button', sound: 'on', bgm: 'on',
});
/* v0.12追加改修:対戦モード(通常の対戦の遊び方)。タイトルの「あそぶ」の次の画面で選ぶ
   対戦モードとルールセットは別のもの。モードは「どのルールセットで」「対戦の設定のどれを固定して」遊ぶかを決める。
   ・ruleset … 使うルールセット(RULESET_DEFS のキー)。今の2つはどちらもスタンダード
   ・match   … モードが決める対戦の設定(ここに書いた項目はキャラ選択画面に出さず、保存した値より優先する)
   ・cast    … 画面に出す顔ぶれの説明
   モードを足すときは、この表に1つ足す(例:チームバトル、ストーリー、特殊チャレンジ。今回は未実装)。
   3人対戦は通常の対戦のモードには無い。DEBUG・自動検証・ゲームの中心処理では今までどおり使える
   v0.13:teamFormats(選べるチーム編成)・teamDefault(初めて選んだときの編成)・disabled(準備中で選べない)・icon(絵の種類) を足した */
const MATCH_MODES = Object.freeze([
  Object.freeze({ id: 'party', label: '4人でバトル', desc: '4人でわいわい応援ファン争奪！', cast: 'あなた＋CPU3人', ruleset: 'standard', match: Object.freeze({ players: 4 }) }),
  // チームでバトル:人数は4人・2対2で固定
  Object.freeze({ id: 'team', label: 'チームでバトル', desc: '仲間と協力して応援ファン争奪！', cast: 'あなた＋CPU3人(2対2)', ruleset: 'standard', match: Object.freeze({ players: 4 }),
    teamFormats: Object.freeze(['2v2']), teamDefault: '2v2', icon: 'team' }),
  // v0.13 ストーリーモード:メニューに出すだけ(準備中。選べない)
  Object.freeze({ id: 'story', label: 'ストーリーモード', desc: 'いまは準備中です', cast: '', ruleset: 'standard', match: Object.freeze({ players: 4 }), disabled: true, icon: 'story' }),
  // 2026-12-30 チャレンジモード:予告だけ(選べない)。中身が決まったら disabled を外す
  Object.freeze({ id: 'challenge', label: 'チャレンジモード', desc: '', cast: '鋭意製作中', ruleset: 'standard', match: Object.freeze({ players: 4 }), disabled: true, icon: 'challenge' }),
]);
const modeById = id => MATCH_MODES.find(m => m.id === id) || MATCH_MODES[0];
// 1つの対戦で使うルールを組み立てる:ルールセット → 対戦の設定 → オプション → 上書き(DEBUG)の順に重ねる
function composeRules(rulesetId = 'standard', match = {}, options = {}, overrides = {}) {
  return { ...rulesetOf(rulesetId).rules, ...MATCH_DEFAULT, ...match, ...OPTION_DEFAULT, ...options, ...overrides, ruleset: rulesetId };
}
// いま画面で使っているルール(UIが通常の対戦/DEBUG対戦に合わせて作り直す。中身は対戦のたびに newState へ複製して渡す)
const RULES = composeRules('standard');
/* ===== v0.13 被弾原因別ペナルティ =====
   原因は花火の設置者と巻き込まれた人の関係で決める(色では決めない):同じ人=自分、ちがう人で同じチーム=仲間、ちがうチーム=敵。
   同じ刻みに複数の花火で巻き込まれたら 敵 > 仲間 > 自分 の順に1つだけ選ぶ(同じ原因なら設置者の番号が小さい方。配列の順には左右されない)。
   ルールには原因ごとに3つの値を持つ:stun〇〇=停止秒、inv〇〇=停止明けの無敵秒、place〇〇=無敵中の設置('allow' 置ける / 'forbid' 置けない / 'cancel' 置いたら無敵が切れる)。
   lock〇〇(2026-12-27)='forbid' のとき、停止明けから置けない秒(無敵の秒まで)。無い原因は無敵が切れるまで置けない。DEBUG の設定項目(PEN_KEYS)には入れない。
   キャラの性能(PERF の stun / inv)は「Lv.3 との差」をこの値に足す(radius・fuse と同じ考え方)。いまは全員 Lv.3 なので差は0で、二重には掛からない。
   ルールにこれらの値が無いとき(古い検証コードが直接 newState に渡すルール)は v0.12 までと同じ:停止=性能の stun、無敵=性能の inv、設置=invPlace */
function pickKeys(o, keys) { const r = {}; for (const k of keys) if (o && o[k] !== undefined) r[k] = o[k]; return r; }
const PEN_CAUSES = ['enemy', 'ally', 'self']; // 優先順(同じ刻みの被弾)
const PEN_SUFFIX = { enemy: 'Enemy', ally: 'Ally', self: 'Self' };
const PEN_LABEL = { enemy: '敵のCRAC', ally: '仲間のCRAC', self: '自分のCRAC' };
const PEN_KEYS = PEN_CAUSES.flatMap(c => ['stun', 'inv', 'place'].map(k => k + PEN_SUFFIX[c]));
const PLACE_MODES = [['allow', '置ける'], ['forbid', '置けない'], ['cancel', '置いたら無敵が切れる']];
// プリセット(DEBUG・自動検証用。通常の対戦はいつも標準ルール)
const PEN_PRESETS = Object.freeze({
  standard: Object.freeze(pickKeys(RULESET_DEFS.standard.rules, PEN_KEYS)),
  legacy: Object.freeze(Object.fromEntries(PEN_CAUSES.flatMap(c => [['stun' + PEN_SUFFIX[c], 1.5], ['inv' + PEN_SUFFIX[c], 2], ['place' + PEN_SUFFIX[c], 'allow']]))),
});
const PEN_PRESET_LABEL = { standard: '新標準ルール', legacy: '旧標準ルール(v0.12相当)', custom: 'カスタム' };
// 9項目がどのプリセットと同じか('custom'=どれでもない)
function penPresetOf(rules) { for (const k of ['standard', 'legacy']) if (PEN_KEYS.every(x => rules[x] === PEN_PRESETS[k][x])) return k; return 'custom'; }
// 設定項目(停止 0.5〜5.0秒、無敵 0〜3.0秒、いずれも0.1秒刻み)
function penDefs() {
  const std = RULESET_DEFS.standard.rules, out = [];
  const secs = (lo, hi, def) => { const o = []; for (let k = Math.round(lo * 10); k <= Math.round(hi * 10); k++) { const v = k / 10; o.push([v, `${v}秒${v === def ? '★' : ''}`]); } return o; };
  for (const c of PEN_CAUSES) {
    const S = PEN_SUFFIX[c];
    out.push({ key: 'stun' + S, g: 'game', sel: true, label: `${PEN_LABEL[c]}:停止時間`, opts: secs(0.5, 5, std['stun' + S]) });
    out.push({ key: 'inv' + S, g: 'game', sel: true, label: `${PEN_LABEL[c]}:復帰後の無敵時間`, opts: secs(0, 3, std['inv' + S]) });
    out.push({ key: 'place' + S, g: 'game', label: `${PEN_LABEL[c]}:無敵中のCRAC設置`, opts: PLACE_MODES.map(([v, t]) => [v, (v === 'forbid' && std['lock' + S] != null ? `停止明けから${std['lock' + S]}秒は置けない` : t) + (v === std['place' + S] ? '★' : '')]) });
  }
  return out;
}
// 設定画面の項目。g=区分(RULE_GROUPS)。h=見出し
const SET_DEF = [
  { h: '対戦', g: 'match' },
  { key: 'players', g: 'match', label: '人数', opts: [[4, '4人']],
    note: '4人個人戦と2対2で遊べます。' },
  { key: 'team', g: 'match', label: '対戦形式', opts: [['off', '4人個人戦'], ['2v2', '2対2']],
    note: 'チーム戦は4人・2チーム(人数の設定より優先)。チームの色はチームごとの固定カラーです。' },
  { key: 'cpu', g: 'match', label: 'CPU難易度', opts: [['weak', 'EASY'], ['normal', 'NORMAL'], ['strong', 'HARD'], ['master', 'MASTER']] },
  { key: 'time', g: 'match', label: '試合時間', opts: [[90, '90秒固定']] },
  // v0.14 戦場の広さ → ステージ(stage_list.json の順。★=既定)。おまかせは試合開始のときに選ぶ
  { key: 'map', g: 'match', label: 'ステージ', stage: true, opts: [...STAGE_IDS.map(id => [id, MAPS[id].name + (id === STAGE_DATA.default ? '★' : '')]), [STAGE_RANDOM, 'おまかせ']] },
  { h: 'CRACのルール', g: 'game' },
  { key: 'hit', g: 'game', label: '相手(敵・仲間)のCRACに巻き込まれたら', opts: [['stun', '停止+無敵★'], ['slow', '2秒減速'], ['none', '何も起きない']],
    note: '「停止+無敵」の秒数と無敵中の設置は、下の「被弾ペナルティ」で原因ごとに決まります。' },
  { key: 'selfHit', g: 'game', label: '自分のCRACに巻き込まれたら', opts: [['stun', '停止+無敵★'], ['fx', '演出だけ'], ['none', '何も起きない']] },
  // v0.13 被弾原因別ペナルティ。sel:選択肢が多いので、設定画面ではボタンではなくリストで選ぶ
  { h: '被弾ペナルティ', g: 'game' },
  ...penDefs(),
  { key: 'passFw', g: 'game', label: '置いたCRACの上', opts: [['pass', '通れる★'], ['block', '通れない']] },
  { key: 'size', g: 'game', label: 'CRACの広さ', opts: [['small', '小'], ['mid', '中★'], ['large', '大']] },
  { key: 'fuse', g: 'game', label: '弾けるまでの時間', opts: [['short', '0.9秒'], ['mid', '1.5秒★'], ['long', '2.2秒']] },
  { key: 'chain', g: 'game', label: 'CRACの連鎖(範囲内のCRACも弾ける)', opts: [['off', '連鎖しない'], ['own', '自分のCRACだけ'], ['all', '自分と相手のCRAC★']],
    note: '連鎖したCRACは0.1秒ずつ遅れて弾けます。起爆数に応じて一般観客が起点の持ち主を応援します。' },
  { h: '終盤のルール', g: 'game' },
  { key: 'hide', g: 'game', label: '終盤にファン数を隠す', opts: [['off', '隠さない'], [10, '残り10秒'], [20, '残り20秒★'], [30, '残り30秒']],
    note: 'シャッターが閉じると応援ファン数を隠します。集計は続きます。' },
  { h: '表示', g: 'display' },
  { key: 'view', g: 'display', label: '画面の見せ方', opts: [['cam', '自分を追いかける★'], ['full', '全体表示']],
    note: '「自分を追いかける」では、画面外のCPUの方向を矢印で示します。' },
  { key: 'minimap', g: 'display', label: '小さな全体地図(ミニマップ)', opts: [['off', '出さない★'], ['on', '出す']],
    note: '「自分を追いかける」のときだけ右上に表示されます。終盤に塗り割合を隠している間は消えます。' },
  { key: 'warn', g: 'display', label: '弾ける直前の範囲の知らせ', opts: [['blink', '赤白の点滅★'], ['static', '点滅しない']],
    note: '点滅がまぶしいときは「点滅しない」にしてください(赤い外周で表示します)。' },
  // 2026-12-19 オプションの文言修正:ラベルを「結果発表の動き」→「演出」、説明文を削除(開発者の指示書。キー・値・動作は同じ)
  { key: 'motion', g: 'display', label: '演出', opts: [['full', 'ふつう★'], ['less', '控えめ']] },
  { h: '操作', g: 'control' },
  { key: 'move', g: 'control', label: '移動操作(スマートフォン)', opts: [['A', 'A:ドラッグ★'], ['B', 'B:スワイプで壁まで'], ['C', 'C:タップした場所へ']],
    note: 'PCでは、矢印キー/WASDで移動、SpaceでCRAC(Cはクリックした場所へ移動)。' },
  { key: 'place', g: 'control', label: 'CRACの置き方(スマートフォン)', opts: [['button', 'ボタン(両手)★'], ['tap', '短くタップ(片手)']],
    note: '「短くタップ」は移動操作A・Bのときだけ有効。ボタンはいつでも使えます。' },
  { h: 'サウンド', g: 'sound' },
  { key: 'sound', g: 'sound', label: '効果音', opts: [['on', 'あり★'], ['off', 'なし']] },
  { key: 'bgm', g: 'sound', label: 'BGM', opts: [['on', 'あり★'], ['off', 'なし']], note: '対戦中に流れる曲。START! で始まり、FINISH! で小さくなって止まる。' }, // v0.24
];
const SET_BY_KEY = Object.fromEntries(SET_DEF.filter(d => d.key).map(d => [d.key, d]));
// 保存した値などを確かめる:その項目の選択肢にある値だけを残す
function pickValid(obj, keys) { const out = {}; if (obj && typeof obj === 'object') for (const k of keys) { const d = SET_BY_KEY[k]; if (d && d.opts.some(([v]) => v === obj[k])) out[k] = obj[k]; } return out; }
const C = {
  SPEED: 5.0, PR: 0.34, MAXFW: 3, STUN: 1.5, INV: 2.0, SLOWHIT: 2.0,
  ENEMY_SLOW: 0.6, OWN_FAST: 1.15, WALK_R: 0.62, WAVE: 0.045,
  SIZE: { small: 2.0, mid: 2.8, large: 3.6 }, FUSE: { short: 0.9, mid: 1.5, long: 2.2 },
  CHAIN: 0.1, // 連鎖で次の花火が弾けるまでの秒(暫定)
};
/* ===== 1a. 性能(v0.10。検証用の仮値で、確定仕様ではない) =====
   lv[0]〜lv[4] = Lv.1〜Lv.5。Lv.3 は v0.9 までの値と同じ。表の値を書き換えれば検証の数値が変わる。
   ・speed:移動速度の倍率(C.SPEED に掛ける)  ・radius:爆破半径  ・enemy:相手の色の上での速度倍率(床ルール「遅くなる」のときだけ効く)
   ・fuse:起爆時間(秒)  ・stun:被弾停止時間(秒。巻き込まれた人の値。自爆も同じ)  ・inv:無敵時間(秒)  ・maxFw:花火配置数
   通常対戦のルール設定「花火の広さ」「弾けるまでの時間」が「中」以外のときは、設定の値に Lv.3 との差を足す。
   いまの既存キャラは全員 Lv.3(既存キャラの性能の割り当ては未決定)。 */
const PERF = {
  speed:  { label: '移動速度',     unit: '倍', lv: [0.8, 0.9, 1.0, 1.1, 1.2] },
  radius: { label: '爆破範囲',     unit: '',   lv: [2.2, 2.6, 2.8, 3.1, 3.4] },
  enemy:  { label: '敵陣適性',     unit: '倍', lv: [0.4, 0.5, 0.6, 0.7, 0.8] },
  fuse:   { label: '起爆時間',     unit: '秒', lv: [2.1, 1.8, 1.5, 1.2, 0.9] },
  stun:   { label: '被弾停止時間', unit: '秒', lv: [2.5, 2.0, 1.5, 1.0, 0.5] },
  inv:    { label: '無敵時間',     unit: '秒', lv: [1.0, 1.5, 2.0, 2.5, 3.0] },
  maxFw:  { label: '花火配置数',   unit: '個', lv: [1, 2, 3, 4, 5] },
};
const PERF_KEYS = Object.keys(PERF).filter(k => k !== 'enemy'); // 敵陣適性は旧検証環境だけで使用。
// 段階 { speed:5, ... }(書かない項目は Lv.3)から、1人分の実際の数値を作る
function resolvePerf(rules, lvs) {
  // lvs.raw:{ speed:1.04 } のように、段階の代わりに表の値を直接指定する(検証用。移動速度の細かい差など)
  const raw = lvs && lvs.raw || {};
  const L = k => { if (raw[k] != null) return +raw[k]; const v = lvs && lvs[k]; return PERF[k].lv[(v >= 1 && v <= 5 ? v : 3) - 1]; };
  const lv = {}; for (const k of PERF_KEYS) lv[k] = raw[k] != null ? 0 : lvs && lvs[k] >= 1 && lvs[k] <= 5 ? lvs[k] : 3; // 0=値を直接指定
  const size = rules.size || 'mid', fuse = rules.fuse || 'mid';
  return {
    lv, raw, speed: C.SPEED * L('speed'), enemy: L('enemy'), stun: L('stun'), inv: L('inv'), maxFw: L('maxFw'),
    radius: size === 'mid' ? L('radius') : C.SIZE[size] + (L('radius') - C.SIZE.mid),
    fuse: fuse === 'mid' ? L('fuse') : Math.max(0.3, C.FUSE[fuse] + (L('fuse') - C.FUSE.mid)),
  };
}

// ===== 1b. キャラクター =====
/* 名前・色・記号・性能を分けて持つ。所有権は色ではなくプレイヤーID(0/1、盤面値は1/2)で管理する。
   color: 開発者指定の推しカラー(メイン。自動で変更しない)。sub: 指定なし→メイン色の明暗から仮生成。
   mark: 推しマーク(絵文字。2026-12-20 指示書で既存 7 人を正式確定)。markAlt: 絵文字が端末で出ないとき用の仮の記号(USE_EMOJI_MARK=falseで切替)。
   stats: 5段階評価。全員3=v0.4の既定性能。1・2・4・5の実数値と「耐久」の意味は未決定のため、コアはまだ参照しない。 */
const CHARACTERS = [
  { id: 'cherry',   name: 'チェリー', color: '#FD3980', sub: null, mark: '🍒', markAlt: '♥', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'unyielding' }, // v0.21 負けず嫌い型
  { id: 'lemon',    name: 'レモン',   color: '#00D8B8', sub: null, mark: '🍋', markAlt: '◆', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'bold' }, // v0.21 大胆挑戦型
  { id: 'mushroom', name: 'キノコ',   color: '#22CAFB', sub: null, mark: '🍄', markAlt: '▲', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'innocent' }, // v0.15 通常対戦のCPUは天真爛漫型
  { id: 'ant',      name: 'アリ',     color: '#C2A9E5', sub: null, mark: '🐜', markAlt: '●', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'rational' }, // v0.21 合理達成型
  // 2026-12-14 5人目 電脳少女シロ:推し色シルバーブルー(開発者指定)・基礎性能は他4人と同一・パッシブなし・固有技S03(暫定割当)・CPUは既存の判断(legacy)。
  //   2026-12-20 指示書で推しマークを 🤍(仮)から 🐬 に正式確定。代替記号 ◇ は変えない
  { id: 'shiro',    name: '電脳少女シロ', color: '#CFEFFF', sub: null, mark: '🐬', markAlt: '◇', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  // 2026-12-15 6人目 ばあちゃる:推し色 #008000・推しマーク🐴(開発者指定)・基礎性能は他5人と同一・パッシブなし・固有技S03・CPUはG08被弾無視型(既存の reckless をそのまま使う)。markAlt ■ は既存5人(♥◆▲●◇)と重ならない記号(実装担当の選定)
  { id: 'ubiba',    name: 'ばあちゃる', color: '#008000', sub: null, mark: '🐴', markAlt: '■', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'reckless' },
  // 2026-12-15 7人目 もこ田めめめ:推し色 #BC163B・推しマーク🐏・代替記号★(いずれも開発者指定)・基礎性能は他6人と同一・パッシブなし・固有技S03・CPUはG01(legacy。シロと同じ)
  { id: 'mememe',   name: 'もこ田めめめ', color: '#BC163B', sub: null, mark: '🐏', markAlt: '★', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  // 2026-12-27 8〜10人目(開発限定から正式キャラへ。開発者の指示):推し色・推しマークは開発者指定(2026-12-25)。代替記号は未指定なので推しマークと同じ。
  //   基礎性能・固有技S03・パッシブなしは他7人と同一、CPUは既存の判断(legacy)。いずれも開発限定のときの値のまま(開発者の了承)
  { id: 'miriri', name: '七星みりり', color: '#FE791A', sub: null, mark: '💥💫', markAlt: '💥💫', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  { id: 'rikumu', name: 'リクム', color: '#0A58DA', sub: null, mark: '🌃🎩', markAlt: '🌃🎩', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  { id: 'ruru', name: 'ルルン・ルルリカ', color: '#9845F5', sub: null, mark: '🍖🐾', markAlt: '🍖🐾', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  // 2026-12-30 11〜16人目(ぶいぱい1期生。開発限定から正式キャラへ。開発者の指示):値はすべて開発限定のときのまま(推し色・推しマークは開発者指定。代替記号は推しマークと同じ、固有技S03・パッシブなし・CPUは legacy)
  { id: 'setsuna', name: '斜落せつな', color: '#FEFEFE', sub: null, mark: '🖱️', markAlt: '🖱️', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  { id: 'maru', name: '紅蓮罰まる', color: '#FC1C31', sub: null, mark: '⭕', markAlt: '⭕', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  { id: 'pane', name: '秘間慈ぱね', color: '#FD3980', sub: null, mark: '🥞', markAlt: '🥞', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  { id: 'misaki', name: '鬼頭みさき', color: '#FE791A', sub: null, mark: '👹', markAlt: '👹', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  { id: 'pick', name: '甘噛あめ', color: '#9845F5', sub: null, mark: '🍬', markAlt: '🍬', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
  { id: 'chihaya', name: '十六夜ちはや', color: '#0000FF', sub: null, mark: '🎴', markAlt: '🎴', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy' },
];
// 解放で使えるようになるキャラクター。ここに書くだけでは選択画面・おまかせ・CPU に出ない(解放した端末でだけ、js/game/tutorial.js が CHARACTERS の末尾に足す)。
//   新人従業員(2026-12-29 本人確定。2026-12-30 正式な公開対象へ):チュートリアルのエクセレントエンドで解放。名前・推し色・推しマークなどは data/char_*.js(キャラクター管理ツール)の値が優先
const UNLOCK_CHARACTERS = [
  { id: 'staff_newbie', name: '新人従業員', color: '#FF4990', sub: null, mark: '🍒', markAlt: '🍒', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, skillId: 'S03', cpuStyle: 'legacy',
    trait: Object.freeze({ name: '七難八苦', desc: '【高難易度】ファン獲得率が通常の90%になる<br>応援ギフトが届かない', fanPct: 90, noGift: true, cpu: 'weak' }) },
];
const STAT_LABELS = [['speed', '速度'], ['blastRange', '爆破範囲'], ['durability', '耐久'], ['placementCount', '配置数']];
const USE_EMOJI_MARK = true;
const charById = id => CHARACTERS.find(c => c.id === id) || CHARACTERS[0];

// ===== 3. コア =====
function rng32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* 検証用の記録(v0.10)。数えるだけで、勝敗や動きには一切使わない。
   dist:移動距離(マス) enemyT:相手の色の上にいた秒 repaint:相手の色を自分の色に塗り替えたマス walkPaint:歩いて塗ったマス
   capHits:置いて上限に達した回数 denyFull:上限で置けなかった回数 conc[k]:自分の花火がk個出ていた秒 maxConc:最大同時数
   chainStart:自分の花火から始まった連鎖の数 chained:連鎖で弾けた自分の花火の数 hitTaken/hitDealt:相手の花火で止まった/止めた回数
   selfHit:自爆回数 stunT:止まっていた秒 invT:無敵の秒 invDist/invPaint/invPlace:無敵中の移動・歩き塗り・設置 invBlock:無敵で防いだ爆発 */
function newLog() {
  return { dist: 0, enemyT: 0, repaint: 0, walkPaint: 0, capHits: 0, denyFull: 0, conc: [0, 0, 0, 0, 0, 0], maxConc: 0,
    chainStart: 0, chained: 0, hitTaken: 0, hitDealt: 0, selfHit: 0, stunT: 0, invT: 0, invDist: 0, invPaint: 0, invPlace: 0, invBlock: 0,
    burstPaint: 0, invGain: 0, gapSum: 0, gapN: 0, lastPlaceT: -1, goalN: 0, goalDist: 0, goalT: 0, seekT: 0, fleeT: 0, walkT: 0,
    denyInv: 0, invCancel: 0, // v0.11 denyInv:無敵中で置けなかった回数(設置禁止) invCancel:設置で無敵を解いた回数(無敵解除)
    // v0.13 hitTaken/hitDealt は「敵」の花火だけ。allyHitTaken:仲間の花火で止まった回数 allyHitDealt:仲間を止めた回数(同士討ち)
    // stunEnemyT/stunAllyT/stunSelfT:原因別の止まっていた秒 lockT:無敵中で花火を置けなかった秒(実際に経過した時間)
    allyHitTaken: 0, allyHitDealt: 0, stunEnemyT: 0, stunAllyT: 0, stunSelfT: 0, lockT: 0,
    atkT: 0, // v0.15 atkT:攻撃モード(天真爛漫型の、近くに敵がいるときの動き)で動いていた秒(止まっている間は数えない)
    objHit: 0, breakN: 0, // v0.16
    p03Hit: 0, p04Ext: 0, // v0.38 2-2
    // v0.38 2-3A-2 技:skUse 発動した回数(成功+失敗。事前条件を満たさず何も起きなかった入力は数えない) skOk/skFail 成功・失敗 skGain ゲージが実際に増えた量 skSpent 消費した量の合計 skWarp テレポートで移った回数
    skUse: 0, skOk: 0, skFail: 0, skGain: 0, skSpent: 0, skWarp: 0,
    // v0.38 2-3B 技の塗り:skCells 技が波を出したマス(届く前の数。S04 は壊す箱の跡を含む) skPaint 技の波で色が変わったマス(通常の花火の burstPaint とは別) skRepaint そのうち別のチームの色を塗り替えたマス
    skCells: 0, skPaint: 0, skRepaint: 0,
    // v0.38 2-3C skDet S03 で起爆を予約した花火の数 skBurstPaint 花火の塗り(burstPaint)のうち技が起こした爆発(S03 の起爆とその連鎖・箱の跡・周りの床)の分。ゲージは増えない
    // skSelfStun / skSelfStunT 技(S04)で自分が止まった回数・秒(通常の被弾 hits・hitTaken・stunEnemyT などには入れない。累計の停止秒 stunT には入る)
    skDet: 0, skBurstPaint: 0, skSelfStun: 0, skSelfStunT: 0,
    // p03Hit:P03 の抽選に当たって範囲+1になった花火の数 p04Ext:P04 で効果時間を延ばした回数
    itemGet: 0, itemGetK: Object.fromEntries(ITEM_KINDS.map(k => [k, 0])), itemT: Object.fromEntries(ITEM_KINDS.map(k => [k, 0])), kicks: 0, itemSeekT: 0, // v0.17 アイテム(取った数・種類ごとの数と効いていた秒・蹴った数・CPUが取りに行った秒)
    // v0.21 retake:奪い返したマス(相手に取られる前は自分のチームの色だったマスを、自分が塗り直した数。花火・歩きの両方)
    // ai:CPU の判断の記録(newAiLog の説明を参照。人は0のまま)
    retake: 0, ai: newAiLog() };
  // ↑ v0.16 objHit:壊せる物に爆発を当てた回数 breakN:壊した数(同時に当てたときは、いちばん近い爆発の持ち主に数える)
}
/* v0.21 CPU の判断の記録(数えるだけで、動きには使わない。どの思考でも数える)
   goalSet:花火を置く目標を決めた回数 goalChg:着く前に別のマスの目標に変えた回数(同じマスの選び直しは数えない。置く場所をやめて歩き塗りにしたときも1回)
   goalHit:目標に着いて置いた回数(目標達成) reroute:目標を変えずに道だけ選び直した回数(合理達成型の迂回) giveUp:目標をあきらめた回数(合理達成型の時間切れ・迂回の回数切れ)
   misstep:移動方向を間違えた回数(大胆挑戦型) goalPaint:決めた目標の塗りの見込み(空き+敵の色のマス)の合計(÷log.goalN で1目標あたり) itemGo:アイテムを取りに向かった回数
   revN:被弾して「仕返しの相手」を決めた回数(負けず嫌い型) revGoal:仕返しの相手を狙う加点が付いた目標の数 retakeGoal:奪い返しの加点が付いた目標の数
   behindGoal/behindEnemy:劣勢のときに決めた目標の数/その範囲の敵の色のマスの合計 aheadGoal/aheadEnemy:劣勢でないとき(負けず嫌い型だけ数える)
   spotAvoid:同じ場所での被弾が続き、その場所を避ける状態になった回数
   v0.23 repath:地形が変わったので、目標を変えずに道だけ探し直した回数 repathFail:探し直しても着けず、既存の決まりで目標を選び直した回数
   fleeChk:逃げている途中で花火・地形が変わり、逃げ道の安全を確かめた回数 reflee:逃げ道が危険になったので逃げ先を探し直した回数 */
function newAiLog() {
  return { goalSet: 0, goalChg: 0, goalHit: 0, reroute: 0, giveUp: 0, misstep: 0, goalPaint: 0, itemGo: 0,
    revN: 0, revGoal: 0, retakeGoal: 0, behindGoal: 0, behindEnemy: 0, aheadGoal: 0, aheadEnemy: 0, spotAvoid: 0, repath: 0, repathFail: 0, fleeChk: 0, reflee: 0 };
}
// ===== v0.38 2-3A-2 技の共通処理(表 SKILLS の説明を参照) =====
const newSkillState = id => activeSkill(id) ? { id, gauge: 0, max: SKILL_RULE.max, chargedAt: 0 } : null;
// 事前条件。満たさなければ発動しない(ボタンは非活性・消費なし)。発動後の失敗の見込みは含めない(押せて、失敗なら半額)
function skillReady(st, pl) {
  const s = pl && pl.skill; if (!s || !activeSkill(s.id) || !st.started || st.ended || isGhost(pl) || st.timeLeft <= 0 || st.audience.elapsed >= st.rules.time) return false;
  const d = SKILLS[s.id]; if (s.gauge < d.cost) return false;
  if (pl.stun > 0 && !d.stunOK) return false;
  return !d.can || !!d.can(st, pl);
}
// 発動。発動しなかったら null、発動したら run() の結果 { ok, why, halt }
function useSkill(st, pl) {
  if (!skillReady(st, pl)) return null;
  const s = pl.skill, d = SKILLS[s.id], r = d.run(st, pl) || { ok: true };
  const pay = r.ok ? d.cost : Math.floor(d.cost / 2); // 失敗は半額(端数は切り捨て)
  s.gauge -= pay; const L = pl.log; L.skUse++; L.skSpent += pay; if (r.ok) L.skOk++; else L.skFail++;
  st.events.push({ type: 'skill', id: pl.id, sk: s.id, ok: !!r.ok, why: r.why || '' });
  return r;
}
// ゲージを増やす(上限=消費量)。実際に増えた量を返す
function addSkillGauge(pl, n) {
  const s = pl.skill; if (!s || !activeSkill(s.id) || n <= 0) return 0;
  const add = Math.min(n, s.max - s.gauge); if (add > 0) { s.gauge += add; if(s.max-s.gauge<1e-9)s.gauge=s.max; pl.log.skGain += add; }
  return Math.max(0, add);
}
// 検証用(DEBUG・自動対戦):技のゲージを満タンにする
function fillSkillGauge(pl) { if (pl.skill && activeSkill(pl.skill.id)) pl.skill.gauge = pl.skill.max; }
// 補償和の対戦時計との差分で充填。硬直・退場中も経過時間に含め、開始前と終了後はstep自体が進まない。
function chargeSkills(st) {
  const elapsed = Math.min(st.audience.elapsed, st.rules.time);
  for (const pl of st.players) if (pl.skill) {
    addSkillGauge(pl, Math.max(0, elapsed - pl.skill.chargedAt) * SKILL_RULE.perSecond);
    pl.skill.chargedAt = elapsed;
  }
}
// S01 の行き先の候補:4人戦の開始地点(定義の無い盤面は newState と同じ四隅)。対戦形式によらず同じ4か所
function teleportPoints(st) {
  const m = MAPS[st.stageId], ss = m && m.startSets && m.startSets['4'], N = st.N;
  return ss || [{ x: 1.5, y: 1.5 }, { x: N - 1.5, y: N - 1.5 }, { x: N - 1.5, y: 1.5 }, { x: 1.5, y: N - 1.5 }];
}
// S01 の行き先(除外のあと)。今いるマス・他の人の体(半径 C.PR)が重なる地点・花火のある地点を除く
function teleportDests(st, pl) {
  const cur = cellOf(st, pl.x, pl.y);
  return teleportPoints(st).filter(p => {
    const cx = Math.floor(p.x), cy = Math.floor(p.y);
    if (cy * st.N + cx === cur) return false;
    if (st.players.some(o => o !== pl && overlaps(o.x, o.y, cx, cy))) return false;
    return !fwAt(st, cx, cy);
  });
}
/* v0.38 2-3B 4 方向(ゲームコアで管理。人・CPU・自動対戦・Worker が同じ処理)。
   決め方は v0.34 の絵の決め方(board.js の resolveDirFromFace)をそのまま移した:この刻みに動いたときだけ、最後の移動の向き pl.face から決める。
   斜めのときは、いまの向きの軸を DIR4_HYST 倍まで保つ(左右を向いていたら |y| > |x| × 1.15 で上下へ、上下なら |x| > |y| × 1.15 で左右へ)。動いていなければ変えない */
const DIR4 = Object.freeze({ front: Object.freeze({ x: 0, y: 1 }), back: Object.freeze({ x: 0, y: -1 }), right: Object.freeze({ x: 1, y: 0 }), left: Object.freeze({ x: -1, y: 0 }) });
const DIR4_HYST = 1.15, DIR4_EPS = 1e-4;
function nextDir4(cur, face) {
  cur = DIR4[cur] ? cur : 'front';
  if (!face) return cur;
  const vx = face.x, vy = face.y, ax = Math.abs(vx), ay = Math.abs(vy);
  if (ax < DIR4_EPS && ay < DIR4_EPS) return cur;
  if (cur === 'left' || cur === 'right') {
    if (ay > ax * DIR4_HYST) return vy >= 0 ? 'front' : 'back';
    return vx >= 0 ? 'right' : 'left';
  }
  if (ax > ay * DIR4_HYST) return vx >= 0 ? 'right' : 'left';
  return vy >= 0 ? 'front' : 'back';
}
// S02 の範囲:いまのマスから向きの方向へ。盤面の外・壁・壊れていない箱(st.wall)の手前まで。d = いまのマスからの距離(マス)
function linePaintCells(st, pl) {
  const N = st.N, v = DIR4[pl.dir4] || DIR4.front, out = [];
  for (let x = Math.floor(pl.x), y = Math.floor(pl.y), d = 0; x >= 0 && y >= 0 && x < N && y < N && !st.wall[y * N + x]; x += v.x, y += v.y, d++) out.push({ i: y * N + x, d });
  return out;
}
/* 技の塗り(共通)。cells = [{ i, d }] に、塗った人のチームの色の波を出す。届く時刻 = いま + d × waveSec。
   waveSec に 0 を渡せば、同じ刻みの最後(applyWaves)に一度に塗る(将来の即時塗装型の技向け)。印 sk = 技の ID(ゲージ・戦績を分ける) */
function skillPaintWaves(st, pl, cells, sk, waveSec = C.WAVE, extra = 0) {
  if (!ABILITIES_ENABLED) return 0;
  for (const c of cells) st.waves.push({ i: c.i, at: st.t + c.d * waveSec, o: pl.team, p: pl.id, b: 0, sk, cat: 'skill' }); // cat:'skill' 戦績は技の塗り(skPaint)
  pl.log.skCells += cells.length + extra; // extra:この発動で壊す箱の跡のマス(resolveBreaks が波を出す。v0.38 2-3C レビュー指摘 1)
  return cells.length;
}
function skillLinePaint(st, pl) {
  if (!ABILITIES_ENABLED) return { ok: false, why: 'disabled' };
  const cells = linePaintCells(st, pl);
  skillPaintWaves(st, pl, cells, 'S02');
  const v = DIR4[pl.dir4] || DIR4.front;
  st.events.push({ type: 'skLine', id: pl.id, x: Math.floor(pl.x) + .5, y: Math.floor(pl.y) + .5, dx: v.x, dy: v.y, n: cells.length });
  return { ok: true };
}
/* v0.38 2-3C S03 一斉起爆。予約の無い花火すべてに f.det を付ける(弾けるのは同じ刻みの step の「弾ける花火」)。
   起因の決め方(burstCause):弾ける時点で、導火線が尽きていれば通常の起爆(予約より優先)、連鎖の予定時刻なら連鎖を入れた爆発の起因、どちらでもなく予約だけなら技起爆 */
function skillDetonateAll(st, pl) {
  if (!pl.skill || !activeSkill(pl.skill.id)) return { ok: false, why: 'disabled' };
  const fs = st.fws.filter(f => !f.det);
  if (!fs.length) return { ok: false, why: 'noFw' };
  for (const f of fs) { f.det = true; f.detBy = pl.id; }
  pl.log.skDet += fs.length;
  st.events.push({ type: 'skDet', id: pl.id, n: fs.length, at: fs.map(f => [f.cx + .5, f.cy + .5]) });
  return { ok: true };
}
// 花火が弾けるときの起因(技の ID。'' は通常)。同じ刻みに導火線が尽きた花火は通常の起爆を優先する
function burstCause(st, f) {
  if (f.t >= f.fuse) return '';
  if (st.t >= f.chainAt - 1e-9) return f.chainSk || '';
  return f.det ? 'S03' : '';
}
// v0.38 2-3C S04 の範囲:いまのマスの中心から、マスの中心までの距離が radius 以下(厳密)。盤面の中だけ。壁・箱も含めて返す(呼ぶ側で分ける)
function circleCells(st, pl, radius) {
  const N = st.N, cx = Math.floor(pl.x), cy = Math.floor(pl.y), R = Math.floor(radius), out = [];
  for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
    if (x < 0 || y < 0 || x >= N || y >= N) continue;
    const d = Math.hypot(x - cx, y - cy); if (d <= radius) out.push({ i: y * N + x, d });
  }
  return out;
}
/* 技による自分の停止(将来、技ごとに値を変えられるように def.selfPen で決める)。
   base の原因の被弾ペナルティ(penaltyFor。P02 はこの中で掛かる)を基準に、停止 × stunMul・無敵 × invMul・設置の制限 place(null なら base のまま)。
   無敵中でも停止させる(無敵を 0 にする)。DEBUG の被弾の種類(rules.hit)は見ない。原因 hitCause は base のまま(花火配置制限無効アイテムの判定に使う)。
   penSrc に技の ID を残し、停止の秒・回数を通常の被弾とは別に数える(skSelfStun・skSelfStunT) */
function applySkillSelfPenalty(st, pl, skId, sp) {
  const pen = penaltyFor(st, pl, sp.base);
  pl.inv = 0; pl.stun = pen.stun * sp.stunMul; pl.penInv = pen.inv * sp.invMul; pl.lockRest = 0; pl.invMode = sp.place || pen.place; pl.hitCause = sp.base; pl.penSrc = skId; pl.stunBy = pl.id;
  pl.vx = pl.vy = 0; pl.log.skSelfStun++;
  st.events.push({ type: 'skSelf', id: pl.id, sk: skId, stun: pl.stun });
}
function skillSelfBlast(st, pl) {
  if (!ABILITIES_ENABLED) return { ok: false, why: 'disabled' };
  const d = SKILLS.S04, all = circleCells(st, pl, d.radius);
  const floor = all.filter(c => !st.wall[c.i]), boxes = all.filter(c => st.wall[c.i] && st.obj[c.i] > 0);
  skillPaintWaves(st, pl, floor, 'S04', C.WAVE, boxes.length); // 技の塗りの対象マス = 床 + 箱の跡(circleCells はマスごとに 1 回なので重複しない)
  // 箱:耐久力によらず壊す(kill)。壊したマスの塗り・アイテム・地形の版は resolveBreaks の通常の処理(印 sk・戦績 cat を受け渡す)
  for (const c of boxes) st.objHitQ.push({ i: c.i, d: c.d, owner: pl.id, team: pl.team, b: 0, c: 0, sk: 'S04', cat: 'skill', kill: true });
  st.events.push({ type: 'skCircle', id: pl.id, x: Math.floor(pl.x) + .5, y: Math.floor(pl.y) + .5, R: d.radius, n: floor.length, boxes: boxes.length });
  applySkillSelfPenalty(st, pl, 'S04', d.selfPen);
  return { ok: true };
}
function skillTeleport(st, pl) {
  if (!ABILITIES_ENABLED) return { ok: false, why: 'disabled' };
  const ds = teleportDests(st, pl);
  if (!ds.length) return { ok: false, why: 'noDest' };
  const d = ds.length === 1 ? ds[0] : ds[Math.floor(st.skillRng() * ds.length)];
  const x0 = pl.x, y0 = pl.y, cx = Math.floor(d.x), cy = Math.floor(d.y);
  pl.x = cx + .5; pl.y = cy + .5; pl.vx = pl.vy = 0; pl.warpN++; pl.log.skWarp++;
  if (pl.stun > 0) pl.stun = 0; // 停止を解く。停止明けの無敵(penInv)は始めない(決定 9.3)。いまの無敵(inv)はそのまま
  for (const id of [...pl.kickTouch]) { const f = st.fws.find(g => g.id === id); if (!f || !touchesCell(pl, f.cx, f.cy)) pl.kickTouch.delete(id); } // 離れた花火を忘れる
  st.events.push({ type: 'warp', id: pl.id, x0, y0, x: pl.x, y: pl.y });
  return { ok: true, halt: true };
}
/* 加算型ファン獲得(2026-12-19 開発者決定・指示書「加算型ファン獲得システム」。基準 d48fa96)。
   総観客数の上限と16種類の支持集合(旧 AUDIENCE・settleAudience)を廃止。初期ファン0人、獲得済みファンは減らない。
   選手ごとに整数の人数と理由別の内訳を持ち、チームはメンバーの合計。自爆・味方へのHIT・味方の撃破は報酬なし。
   報酬の値はここで一元管理する(すべて試作値。試遊後に調整)。単位は人。
   ・hit:敵の花火でHIT ・art:転がしで当てたHITに上乗せ ・lead:被弾の直前(この刻みの報酬を足す前)に単独首位のチームの選手へのHITに上乗せ
   ・ko:敵の撃破 × koMult[何体目-1](上限は最後の値。自分が退場したら0に戻る。同じ相手の再撃破も減らさない)
   ・lateKo:残り lateSec 秒以内の敵の撃破に上乗せ(倍率の対象外の固定値)
   ・parry:ジャストパリィ成功(敵の攻撃を防いだとき。一押下一回) ・livePerSec:退場していない1秒ごと(試合時計の1秒の境目で整数で足す)
   ・chain[n]:n本の連鎖(7本以上は chainStep ずつ増える)。受益者は最初の起爆の所有者(同時なら頭割り。端数は四捨五入)
   ・result:勝ち方の境目(首位と2位の差 ÷ 首位の人数。未満なら narrow=接戦、win=勝利、それ以上は圧勝)
   ・cpuUnit:CPUの評価値1点あたりの人数(評価値=人数÷cpuUnit。旧方式の「観客比率×1000」とおおむね同じ大きさになる値) */
const FAN_RULE = Object.freeze({
  start: 0,
  hit: 4000, art: 1000, lead: 4000,
  ko: 24000, koMult: Object.freeze([1, 1.5, 2, 2.5]), lateSec: 10, lateKo: 24000,
  parry: 4000, livePerSec: 200,
  chain: Object.freeze([0, 0, 400, 800, 1600, 3200, 4000]), chainStep: 800,
  result: Object.freeze({ narrow: .05, win: .25 }),
  cpuUnit: 100,
  // 2026-12-19 リザルト演出の刷新：特別賞（試作値）。試合終了の精算で一度だけ足す（演出の進み方・スキップと無関係）
  award: Object.freeze({ ko: 20000, survivor: 20000, chain: 20000 }),
});
const FAN_PARTS = Object.freeze(['hit', 'art', 'lead', 'ko', 'late', 'chain', 'parry', 'live', 'award']);
/* 特別賞（2026-12-19 指示書。部門と加算は決定、細部は実装上の判断＝docs/additive_fans_design_v1.md）
   - 撃破王：敵の撃破数（knockouts）が最多。1 以上のときだけ
   - サバイバー：被弾数（hits。敵・自爆・味方の HIT をすべて含む＝受けたダメージの回数）が最少
   - 連鎖王：自分が起点になった 1 回の連鎖の最大段数（報酬の出た 2 段以上。共同起点は全員に数える）が最多
   - 同率は全員が受賞（それぞれ全額）。全員が同率なら「該当者なし」。2対2 も個人に付け、チームの人数は個人の合計 */
const AWARD_DEFS = Object.freeze([
  Object.freeze({ key: 'ko', best: 'max', min: 1, stat: (st, p) => p.knockouts }),
  Object.freeze({ key: 'survivor', best: 'min', min: -Infinity, stat: (st, p) => p.hits }),
  Object.freeze({ key: 'chain', best: 'max', min: 2, stat: (st, p) => st.audience.maxChain[p.id] }),
]);
const chainFans = n => n < 2 ? 0 : n < FAN_RULE.chain.length ? FAN_RULE.chain[n] : FAN_RULE.chain[FAN_RULE.chain.length - 1] + FAN_RULE.chainStep * (n - FAN_RULE.chain.length + 1);
const koMultOf = k => FAN_RULE.koMult[Math.max(0, Math.min(k, FAN_RULE.koMult.length) - 1)]; // k = 退場せずに倒した何体目か(1始まり)
/* 2026-12-20 スパチャ(指示書「コメント表示の調整・スパチャ・虹色スパチャ」。数値はすべて試作用の暫定値)。
   出現・抽選・表示・取得操作は js/ui/superchat.js(画面側。専用の乱数)。ここは効果の適用だけ。CPU には出現・取得させない(画面側が 1P だけに出す)
   - reversal 一発逆転:次の敵撃破報酬 ×koMul / revive 起死回生:HP 全回復(退場中は取れない) / rise 七転八起:退場(ダウン)中に即復帰(無敵は通常の復帰と同じ returnPlayer)
   - idol 絶対偶像:ファン ＋idolFans 人(内訳 'sc') / cyber 電脳少女(虹色・シロ):boostSec 秒間、全員のファン獲得 ×boostMul(特別賞・スパチャの加算は対象外) */
const SC_PART = 'sc';
const SC_FX_RULE = Object.freeze({ koMul: 3, idolFans: 20000, boostSec: 10, boostMul: 3 });
// 取れるか(効果が成り立つか)。取れないものは押しても何も起きない
function superChatUsable(st, pl, kind) {
  if (!st || !pl || st.ended || !st.audience || !audienceOpen(st)) return false;
  if (kind === 'rise') return isGhost(pl);
  if (kind === 'revive') return !isGhost(pl);
  return kind === 'reversal' || kind === 'idol' || kind === 'cyber';
}
// 効果を適用する。適用できたら true
function applySuperChat(st, pl, kind) {
  if (!superChatUsable(st, pl, kind)) return false;
  const a = st.audience, R = SC_FX_RULE;
  if (kind === 'reversal') { if (!a.koBoost) a.koBoost = st.players.map(() => 1); a.koBoost[pl.id] = R.koMul; }
  else if (kind === 'revive') pl.hp = HP_RULE.max;
  else if (kind === 'rise') { if (!returnPlayer(st, pl)) return false; }
  else if (kind === 'idol') addFans(a, pl.id, SC_PART, R.idolFans);
  else if (kind === 'cyber') a.fanBoost = { until: a.elapsed + R.boostSec, mul: R.boostMul, by: pl.id };
  st.events.push({ type: 'superchat', id: pl.id, kind });
  return true;
}
// 試作C:HPと退場(撃破の報酬は FAN_RULE)。
const HP_RULE = { max: 3, outSec: 5 }; // outSec:ダウン(HP0)から復帰までの秒。2026-12-27 Ver.0.3.1 開発者の指示で10秒から短縮(人間・CPU共通)
const isGhost = pl => pl.hp === 0;
// 試作E:構えと転がし。速度は発射した人の基礎通常速度から決め、溜め量では変えない。
const ROLL_RULE = { holdSpeed: .8, speed: 2, // 転がしで当てたHITの報酬は FAN_RULE.art
  // 押下秒の小さい順。距離は生成マス中心からの正の整数マス。
  stages: [{sec:.3,distance:2},{sec:.5,distance:4},{sec:.7,distance:6},{sec:1,distance:8}] };
function rollDistance(sec){let distance=0;for(const stage of ROLL_RULE.stages)if(sec+1e-9>=stage.sec)distance=stage.distance;return distance;}
const newFire = () => ({ held: false, at: null, armed: false, cancelled: false, distance:0 });
function cancelFire(pl, release = false, f=pl.fire) {
  f.at=null;f.armed=false;f.distance=0;f.cancelled=true;if(release)f.held=false;
}
function fireInput(st, pl, commands, blocked, f=pl.fire) {
  const actions=[];
  blocked ||= placeLock(st,pl)>0||st.timeLeft<=0||st.t>=st.rules.time;
  if(blocked&&f.held)cancelFire(pl,false,f);
  for(const cmd of commands||[]){
    if(cmd==='cancel'){cancelFire(pl,true,f);continue;}
    if(cmd==='down'&&!f.held){f.held=true;f.at=blocked?null:st.t;f.cancelled=blocked;f.armed=false;}
    if(cmd==='up'&&f.held){
      if(!blocked&&!f.cancelled&&f.at!==null){const distance=rollDistance(st.t-f.at);actions.push({kind:distance?'roll':'place',distance});}
      Object.assign(f,newFire());
    }
  }
  if(f.held&&!f.cancelled&&f.at!==null){f.distance=rollDistance(st.t-f.at);f.armed=f.distance>0;}
  return actions;
}
function dropRemote(pl){pl.remote=null;pl.auxEpoch++;pl.auxHeld=false;}
function auxInput(st,pl,commands,blocked,parryBlocked=blocked){
  const r=pl.remote,fire=[];
  for(const c of commands||[]){
    if(c.token!==pl.auxEpoch)continue;
    if(c.cmd==='cancel'){pl.auxHeld=false;if(r)cancelFire(pl,true,r.charge);continue;}
    if(c.cmd==='down'&&!pl.auxHeld){
      pl.auxHeld=true;
      if(!r){parryInput(st,pl,'aux:'+ ++pl.auxSeq,parryBlocked);continue;}
      if(r.until<=st.t||isGhost(pl))continue;
      if(r.fid!==null){const f=st.fws.find(f=>f.id===r.fid);if(f)f.det=true;}
      else fire.push('down');
    }
    if(c.cmd==='up'&&pl.auxHeld){pl.auxHeld=false;if(r&&r.fid===null)fire.push('up');}
  }
  if(!r||r.fid!==null)return [];
  return fireInput(st,pl,fire,blocked||isGhost(pl)||r.until<=st.t,r.charge).map(a=>({...a,remote:r}));
}
function remoteStep(st){
  for(const pl of st.players){
    const r=pl.remote;if(!r)continue;
    if(st.timeLeft<=0&&st.t+1e-9<r.until){dropRemote(pl);continue;}
    if(r.fid!==null){const f=st.fws.find(f=>f.id===r.fid);if(!f)dropRemote(pl);else if(st.t+1e-9>=r.until)f.det=true;continue;}
    if(st.t+1e-9<r.until)continue;
    if(isGhost(pl)){dropRemote(pl);continue;}
    // 設置ではなく期限切れ自爆。枠・設置禁止・同マスの花火によらず爆心を作る。
    const cx=Math.floor(pl.x),cy=Math.floor(pl.y),R=radiusOf(pl),cells=blastCells(st,cx,cy,R);
    const f={id:++st.fwSeq,owner:pl.id,cx,cy,R,cells,set:new Set(cells.map(c=>c.i)),objs:blastObjs(st,cx,cy,R),t:0,fuse:FIXED,chain:0,chainAt:Infinity,remote:true,deadline:r.until,det:true};
    st.fws.push(f);r.fid=f.id;pl.auxEpoch++;pl.auxHeld=false;
  }
}
// 試作D:秒・角度・一般観客報酬をまとめて調整する。入力は押下ごとの番号(または立ち上がりの真偽値)。
const PARRY_RULE = { justSec: .10, windowSec: .30, cooldownSec: 1, halfAngle: Math.PI * 3 / 4 }; // パリィの報酬は FAN_RULE.parry。2026-12-21 有効範囲を正面±45度(90度)から±135度(270度)へ(テスターDの提案)。背面90度は守らない
const PARRY_SLIDE = { distance: 1, sec: .15 };
const newParry = () => ({ at: null, readyAt: 0, input: false, serial: 0, slide: null });
function parryInput(st, pl, pressed, blocked) {
  if(pl.remote)return;
  const p = pl.parry, edge = !!pressed && pressed !== p.input;
  p.input = pressed || false;
  if (p.at !== null && st.t - p.at > PARRY_RULE.windowSec + 1e-9) finishParry(st, pl, false, p.at + PARRY_RULE.windowSec);
  if (!edge || blocked || st.ended || st.timeLeft <= 0 || p.at !== null || st.t + 1e-9 < p.readyAt) return;
  p.at = st.t; p.serial++;
  cancelFire(pl);
  st.events.push({ type: 'parryStart', id: pl.id });
}
function finishParry(st, pl, just, at = st.t) {
  pl.parry.at = null;
  pl.parry.readyAt = just ? st.t : at + PARRY_RULE.cooldownSec;
}
function parryFront(st, pl, h) {
  const p = pl.parry;
  if (p.at === null || st.t - p.at > PARRY_RULE.windowSec + 1e-9) return false;
  const dx = h.x - pl.x, dy = h.y - pl.y, length = Math.hypot(dx, dy), v = DIR4[pl.dir4] || DIR4.front;
  // 同一位置には到来方向が無いので無効。背面90度(正面±135度の外)は守らない。
  return length > 1e-9 && (dx * v.x + dy * v.y) / length + 1e-9 >= Math.cos(PARRY_RULE.halfAngle);
}
// 体の幅を含む線分の全経路を判定する。小刻みな移動を試して途中で止める方式にはしない。
function parrySlideClear(st, pl, tx, ty) {
  const dx = tx - pl.x, dy = ty - pl.y, r = C.PR;
  if(st.fws.some(f=>f.push&&pushSweep(pl.x,pl.y,dx,dy,r,f.push.x-.5,f.push.y-.5,f.push.x+.5,f.push.y+.5)))return false;
  for (let cy = Math.floor(Math.min(pl.y, ty) - r); cy <= Math.floor(Math.max(pl.y, ty) + r); cy++) {
    for (let cx = Math.floor(Math.min(pl.x, tx) - r); cx <= Math.floor(Math.max(pl.x, tx) + r); cx++) {
      if (!blockCell(st, pl, cx, cy)) continue;
      // 既存移動と同じく、既に重なっている花火からは離脱できる。
      if (cx >= 0 && cy >= 0 && cx < st.N && cy < st.N && !st.wall[cy * st.N + cx] && overlaps(pl.x, pl.y, cx, cy)) continue;
      let lo = 0, hi = 1;
      for (const [p, d, min, max] of [[pl.x, dx, cx-r, cx+1+r], [pl.y, dy, cy-r, cy+1+r]]) {
        if (Math.abs(d) < 1e-12) { if (p < min || p > max) { lo = 2; break; } }
        else { const a = (min-p)/d, b = (max-p)/d; lo = Math.max(lo, Math.min(a,b)); hi = Math.min(hi, Math.max(a,b)); }
      }
      if (lo <= hi) return false;
    }
  }
  return true;
}
function startParrySlide(st, pl, h) {
  const d = Math.hypot(pl.x-h.x, pl.y-h.y), dx = (pl.x-h.x)/d, dy = (pl.y-h.y)/d;
  const tx = pl.x + dx*PARRY_SLIDE.distance, ty = pl.y + dy*PARRY_SLIDE.distance;
  if (!parrySlideClear(st, pl, tx, ty)) return false;
  pl.parry.slide = { x0: pl.x, y0: pl.y, x1: tx, y1: ty, at: st.t, sec: PARRY_SLIDE.sec };
  return true;
}
function advanceParrySlide(st, pl, dt) {
  const s = pl.parry.slide, x = pl.x, y = pl.y, progress = Math.min(1, Math.max(0, (st.t-s.at)/s.sec));
  pl.x = s.x0+(s.x1-s.x0)*progress; pl.y = s.y0+(s.y1-s.y0)*progress;
  pl.vx = (pl.x-x)/dt; pl.vy = (pl.y-y)/dt; pl.moved = Math.hypot(pl.x-x,pl.y-y)>.001;
  pl.log.dist += Math.hypot(pl.x-x,pl.y-y);
  if (progress >= 1-1e-9) { pl.x=s.x1;pl.y=s.y1;pl.parry.slide=null; }
}
function newAudience(rules, stageId, n) {
  if (n !== 4 || (rules.team && rules.team !== 'off' && rules.team !== '2v2')) return null;
  return { fans: Array(n).fill(FAN_RULE.start), parts: Array.from({ length: n }, () => Object.fromEntries(FAN_PARTS.map(k => [k, 0]))),
    streak: Array(n).fill(0), liveT: Array(n).fill(0), livePaid: Array(n).fill(0),
    hits: [], defeats: [], parries: [], downs: [], elapsed: 0, timeError: 0, closed: false, chains: new Set(), chainOf: new Map(),
    maxChain: Array(n).fill(0), awards: null }; // maxChain：起点になった連鎖の最大段数（連鎖王）。awards：特別賞（試合終了で一度だけ確定）
}
// 得点は獲得人数(整数)。チームは個人の単純加算。
function audienceScores(st) {
  if (!st.audience) return null;
  const players = st.audience.fans.slice();
  return { players, teams: st.teams.map(t => t.members.reduce((sum, id) => sum + players[id], 0)) };
}
// 2026-12-20 スパチャ(js/ui/superchat.js。CPU 戦の人間プレイヤー専用):a.fanBoost(虹色スパチャ「電脳少女」)の間は、特別賞・スパチャの加算を除く全員の獲得を倍にする。
//   スパチャで足した人数は内訳 'sc'(SC_PART)。CPU 同士の試合では fanBoost・koBoost・'sc' を作らないので、内訳の列も結果も変わらない
function addFans(a, id, key, n) {
  if (a.fanBoost && key !== 'award' && key !== SC_PART && a.elapsed < a.fanBoost.until - 1e-9) n *= a.fanBoost.mul;
  n = Math.round(n); if (a.fanPct && key !== 'award' && n > 0) n = Math.floor(n * a.fanPct[id] / 100); if (!(n > 0)) return; a.fans[id] += n; // fanPct:キャラの trait(ファン獲得率%)。本人に足すところで一度だけ掛け、端数は切り捨て。特別賞には掛けない(2026-12-29 本人確定)
  a.parts[id][key] = (a.parts[id][key] || 0) + n;
}
// 同じ刻みの報酬をまとめて足す。順番は固定(HIT→撃破→パリィ→連鎖、それぞれ番号順)。首位はこの刻みの報酬を足す前の人数で決める。
function awardFans(st, rewards = []) {
  const a = st.audience, R = FAN_RULE;
  const teams = st.teams.map(t => t.members.reduce((sum, id) => sum + a.fans[id], 0)), top = Math.max(...teams);
  const leadTeam = teams.filter(v => v === top).length === 1 ? teams.indexOf(top) : -1;
  for (const h of [...a.hits].sort((x, y) => x.victim - y.victim || x.owner - y.owner)) {
    addFans(a, h.owner, 'hit', R.hit);
    if (h.art) addFans(a, h.owner, 'art', R.art);
    if (st.players[h.victim].team === leadTeam) addFans(a, h.owner, 'lead', R.lead);
  }
  for (const d of [...a.defeats].sort((x, y) => x.victim - y.victim)) {
    a.streak[d.owner]++;
    const boost = a.koBoost && a.koBoost[d.owner] > 1 ? a.koBoost[d.owner] : 1; // 2026-12-20 スパチャ「一発逆転」:次の敵撃破 1 回ぶんの撃破報酬(連続撃破の倍率込み)を倍に
    if (boost > 1) a.koBoost[d.owner] = 1;
    addFans(a, d.owner, 'ko', R.ko * koMultOf(a.streak[d.owner]) * boost);
    if (d.late) addFans(a, d.owner, 'late', R.lateKo);
  }
  for (const id of a.downs) a.streak[id] = 0; // 自分の退場で連続撃破は0に戻る(同じ刻みに倒した分は倒した時点の数で払う)
  for (const p of [...a.parries].sort((x, y) => x.id - y.id)) addFans(a, p.id, 'parry', R.parry);
  for (const reward of [...rewards].sort((x, y) => x.n - y.n || x.owners.join(',').localeCompare(y.owners.join(',')))) {
    const each = chainFans(reward.n) / reward.owners.length;
    for (const id of reward.owners) { addFans(a, id, 'chain', each); if (reward.n > a.maxChain[id]) a.maxChain[id] = reward.n; }
  }
  a.hits.length = 0; a.defeats.length = 0; a.parries.length = 0; a.downs.length = 0;
}
// 特別賞を一度だけ確定して足す（2度目以降は何もしない＝二重加算なし）。結果は凍結した一覧。
function grantSpecialAwards(st) {
  const a = st.audience; if (!a) return null; if (a.awards) return a.awards;
  a.awards = Object.freeze(AWARD_DEFS.map(d => {
    const vals = st.players.map(p => d.stat(st, p)), v = d.best === 'max' ? Math.max(...vals) : Math.min(...vals);
    let winners = d.best === 'max' && v < d.min ? [] : vals.map((x, id) => x === v ? id : -1).filter(id => id >= 0);
    if (winners.length === st.players.length) winners = []; // 全員同率は該当者なし
    for (const id of winners) addFans(a, id, 'award', FAN_RULE.award[d.key]);
    return Object.freeze({ key: d.key, value: v, winners: Object.freeze(winners), fans: FAN_RULE.award[d.key] });
  }));
  return a.awards;
}
// 得点イベントの時刻は既存stepの更新後時刻。終了時刻ちょうど以降は受け付けない。
const audienceOpen = st => !!st.audience && !st.audience.closed && !st.ended && st.timeLeft > 0 && st.t < st.rules.time && st.audience.elapsed < st.rules.time;
function advanceAudienceClock(st, dt) {
  if (!st.audience) return;
  const a = st.audience, before = a.elapsed, y = dt - a.timeError, t = a.elapsed + y;
  a.timeError = (t - a.elapsed) - y; a.elapsed = t; // 補償和。既存のゲーム時計は変更しない。
  // 生存報酬:この刻みの始めに退場していなかった選手に、試合時間の中の経過分を足し、1秒の境目を越えたら整数で払う。
  if (a.closed || st.ended || !Number.isFinite(st.rules.time) || before >= st.rules.time) return;
  const run = Math.min(dt, st.rules.time - before);
  for (const pl of st.players) if (!isGhost(pl)) {
    a.liveT[pl.id] += run;
    const sec = Math.floor(a.liveT[pl.id] + 1e-6);
    if (sec > a.livePaid[pl.id]) { addFans(a, pl.id, 'live', (sec - a.livePaid[pl.id]) * FAN_RULE.livePerSec); a.livePaid[pl.id] = sec; }
  }
}
function audienceChainRoot(ch) {
  if (ch.parent) ch.parent = audienceChainRoot(ch.parent);
  return ch.parent || ch;
}
function mergeAudienceChains(a, first, second) {
  const x = audienceChainRoot(first), y = audienceChainRoot(second);
  if (x === y) return x;
  // 最初の起爆時刻の所有者だけが受益者。同時なら所有者の重複を除いてまとめる。
  if (y.at < x.at) { x.at = y.at; x.owners = new Set(y.owners); }
  else if (y.at === x.at) for (const id of y.owners) x.owners.add(id);
  x.n += y.n; for (const f of y.pending) x.pending.add(f);
  y.parent = x; a.chains.delete(y);
  return x;
}
// 塗装側が予約先を決める前の共通状態を見る。同時起点が共有する未予約の花火を観客側だけで結合する。
function audienceBursts(st, done) {
  const a = st.audience, rewards = [];
  if (!a || a.closed) return rewards;
  if (audienceOpen(st)) {
    const sources = new Map(), mode = chainMode(st);
    for (const f of done) {
      let ch = a.chainOf.get(f);
      if (!ch) { ch = { at: st.t, owners: new Set([f.owner]), n: 0, pending: new Set(), parent: null }; a.chains.add(ch); }
      ch = audienceChainRoot(ch); ch.n++; ch.pending.delete(f); sources.set(f, ch); a.chainOf.delete(f);
    }
    for (const f of done) {
      let ch = audienceChainRoot(sources.get(f));
      if (mode !== 'off') for (const g of st.fws) if (g.chainAt === Infinity && chainsTo(st, mode, f.owner, f.set, g)) {
        const other = a.chainOf.get(g);
        if (other) ch = mergeAudienceChains(a, ch, other);
        ch.pending.add(g); a.chainOf.set(g, ch);
      }
    }
  }
  // 終了時は未起爆を数えず、それまでに成立した起爆総数で確定する(開発者の追加指示)。
  const close = st.timeLeft <= 0 || st.t >= st.rules.time || a.elapsed >= st.rules.time;
  for (const ch of a.chains) if (close || !ch.pending.size) {
    if (ch.n >= 2) rewards.push({ n: ch.n, owners: [...ch.owners].sort((x, y) => x - y) });
    a.chains.delete(ch);
  }
  if (close) { a.closed = true; a.chainOf.clear(); }
  return rewards;
}

// chars: プレイヤーごとのキャラクターID(省略時は既定)。性能には使わない(性能は perfLv で渡す)
// perfLv: プレイヤーごとの性能の段階 [{ speed:5 }, {}](省略・書かない項目は Lv.3)
// passives(v0.38 2-2): プレイヤーごとのパッシブ能力 [['P01'], 'P03', null, …](ID 1つか配列。省略・null は「パッシブなし」)。キャラクターとは別に渡す
// skills引数は旧検証用の互換シグネチャ。現行の割当はCHARACTERS.skillIdを参照する。
function newState(rules, seed, chars, perfLv, passives, skills, practice = false) {
  rules = { ...rules, players: 4, time: practice?Infinity:90, team: practice?'off':rules.team === '2v2' ? '2v2' : 'off', enemyFloor: 'normal', ownFloor: 'normal', walkRepaint: 'off', steal: 'off' };
  const stageId = practice?PRACTICE_ID:resolveStageId(rules.map===PRACTICE_ID?STAGE_DATA.default:rules.map, seed), m = MAPS[stageId], N = m.rows.length, wall = new Uint8Array(N * N);
  // v0.16 obj[i]=壊せる物の残りの耐久力(0=無い・壊れた)。壊れるまでは wall[i]=1 にして、通行・塗り・爆発の判定は壁と同じ処理を使う。
  // rules.breakable === 'off'(検証用)なら壊せる物を置かない(そのマスは床。v0.15 と同じ盤面になる)
  const obj = new Uint8Array(N * N), useObj = rules.breakable !== 'off'; let nWall = 0, nObj = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const ch = m.rows[y][x], i = y * N + x;
    if (isBlockCh(m, ch)) { wall[i] = 1; nWall++; } else if (useObj && isBreakCh(m, ch)) { wall[i] = 1; obj[i] = breakHp(m, ch); nObj++; }
  }
  const n = playerCount(rules);
  // 開始位置:1対1は従来の左右。3〜4人は四隅(左上・右下・右上・左下の順。地図は上下左右に対称)
  // v0.14 ステージの定義の開始位置(startSets)を使う。定義の無い盤面(検証用に手で作ったもの)は従来の四隅
  const corners = [{ x: 1.5, y: 1.5 }, { x: N - 1.5, y: N - 1.5 }, { x: N - 1.5, y: 1.5 }, { x: 1.5, y: N - 1.5 }];
  const ss = m.startSets || { 2: m.starts, 3: corners.slice(0, 3), 4: corners, team: [corners[0], corners[3], corners[2], corners[1]] };
  // v0.13 チーム戦:所属チーム teamOf[id](番号順に あなたのチーム → あいてのチーム)。
  // 開始位置は四隅を 左上→左下→右上→右下 の順に番号へ割り当てる。2 VS 2 では仲間が同じ側(左の2隅/右の2隅)に並ぶ。
  // 盤面は上下・左右とも対称なので、どの形でも地形の有利不利は無い。swap(検証用)は180度回した位置(チームの左右が入れ替わる)
  const tf = teamFormatOf(rules), teamOf = tf ? [...Array(n).keys()].map(id => id < tf.sizes[0] ? 0 : 1) : [...Array(n).keys()];
  const rot = s => ({ x: N - s.x, y: N - s.y });
  const starts = tf ? ss.team.map(s => rules.swap ? rot(s) : s)
    : n > 2 ? ss[n] : rules.swap ? [ss[2][1], ss[2][0]] : ss[2]; // swap:検証用の開始位置の入れ替え
  const ch = chars || CHARACTERS.map(c => c.id);
  // team:所属チーム(個人戦では自分だけのチーム=プレイヤー番号)。penInv / invMode / hitCause:いま受けている被弾ペナルティ(停止明けの無敵秒・無敵中の設置・原因)
  const mk = (id, s) => { const perf = resolvePerf(rules, perfLv && perfLv[id]);
    return { id, team: teamOf[id], char: ch[id], x: s.x, y: s.y, vx: 0, vy: 0, face: { x: s.x < N / 2 ? 1 : -1, y: 0 }, stun: 0, stunBy: -1, inv: 0, slow: 0, moved: false, hits: 0, placed: 0,
      hp: HP_RULE.max, outUntil: 0, damageFrame: -1, knockouts: 0, defeats: 0, returns: 0,
      parry: newParry(),
      fire: newFire(), human:id===0, remote:null, auxEpoch:0, auxHeld:false, auxSeq:0,
      penInv: perf.inv, invMode: 'allow', lockRest: 0, hitCause: '', perf, log: newLog(), lastHit: null, // v0.21 lastHit:applyHit の記録
      fx: {}, kickTouch: new Set(), passives: normPassives(passives && passives[id]),
      // キャラの割当を共通化。旧DEBUG/LABの参加者別skills引数は互換用に残し、現行の割当を上書きしない。
      skill: newSkillState(charById(ch[id]).skillId), warpN: 0, skHalt: false, dir4: 'front', penSrc: '' }; };
  const players = starts.map((s, id) => mk(id, s)), audience = newAudience(rules, stageId, n);
  // 2026-12-29 キャラの特性 trait(CHARACTERS の trait。持つキャラがいない試合では、状態の形も結果も変わらない)。fanPct:ファン獲得率% noGift:応援ギフトが届かない cpu:CPU の強さの固定
  for (const p of players) { const t = charById(p.char).trait; if (t && charById(p.char).id === p.char) { p.trait = t; if (audience) (audience.fanPct ||= players.map(() => 100))[p.id] = t.fanPct; } }
  // チームの一覧(全員対等・リーダー無し)
  const teams = []; for (const p of players) { if (!teams[p.team]) teams[p.team] = { id: p.team, members: [] }; teams[p.team].members.push(p.id); }
  return {
    // paintableは旧分析との互換用の地形面積。現行の得点・勝敗・CPU評価には使わない。
    rules, stageId, N, wall, paintable: N * N - nWall, seed: seed || 1,
    // v0.16 objMax:最初の耐久力(描画用) nObj:残っている数 objHitQ:この刻みに爆発が当たった壊せる物(刻みの最後にまとめて反映)
    // breaks:壊れた記録(onObjectBroken) terrainVer:地形が変わるたびに増える(CPUが選び直す合図) objCache:blastObjs の結果
    obj, objMax: Uint8Array.from(obj), nObj, objHitQ: [], breaks: [], terrainVer: 0, objCache: new Map(),
    // v0.17 アイテム:items:出ているアイテム itemWarn:時間で出る予告 { i, at } itemNext:次に時間で出る時刻 itemRng:アイテム専用の乱数 itemStats:検証用の集計
    items: [], itemWarn: null, itemNext: ITEM_RULE.interval, itemSeq: 0, fwSeq: 0, itemRng: rng32((((seed || 1) * 2246822519) ^ 0x2545f491) >>> 0),
    skillRng: rng32((((seed || 1) * 2654435761) ^ 0x5bd1e995) >>> 0), // v0.38 2-3A-2 技専用の乱数(テレポートの行き先。技が乱数を使うときだけ引く)
    passRng: rng32((((seed || 1) * 3266489917) ^ 0x7f4a7c15) >>> 0), // v0.38 2-2 パッシブ専用の乱数(P03 の抽選。P03 を持つ人が置いたときだけ引く)
    itemStats: { spawn: {mystery:0,...Object.fromEntries(ITEM_KINDS.map(k => [k, 0]))}, got: Object.fromEntries(ITEM_KINDS.map(k => [k, 0])), byBreak: 0, byTime: 0, expired: 0 },
    players, teams, teamFmt: tf ? rules.team : '',
    audience,
    fws: [], burstSeq: 0, t: 0, frame: 0, timeLeft: rules.time, started: false, ended: false,
    hitQ: new Map(), // 同じ刻みの被弾候補(プレイヤー番号→攻撃の配列)。パリィで防げなかった候補から従来の優先順で1つを反映
    events: [], rng: rng32(seed || 1), blastCache: new Map(),
    chains: new Map(), chainSeq: 0, // 物理連鎖ごとの記録 { n:弾けた数 }。観客報酬の連鎖は別管理。
  };
}
function newPracticeState(rules,seed,char=CHARACTERS[0].id){
  const chars=[char,...CHARACTERS.map(c=>c.id).filter(id=>id!==char)].slice(0,4);
  const st=newState({...rules,breakable:'on',items:'on',chain:'all',hide:'off'},seed,chars,undefined,undefined,undefined,true);
  st.rules.map=PRACTICE_ID;st.itemNext=Infinity;st.started=true;st.players[0].dir4='right';
  st.practice={pulseOn:false,nextPulse:0,pads:['speed','radius','barrier','minimap'].map((kind,k)=>({kind,x:3+k*2,y:10,nextAt:0}))};
  practiceStep(st);return st;
}
function practicePulse(st,on){
  if(!st.practice)return;
  st.practice.pulseOn=!!on;st.practice.nextPulse=st.t;
  if(!on){
    for(const f of st.fws.filter(f=>f.practicePulse)){
      const ch=st.audience.chainOf.get(f);if(ch)audienceChainRoot(ch).pending.delete(f);st.audience.chainOf.delete(f);
      st.events.push({type:'fizzle',x:f.cx+.5,y:f.cy+.5});
    }
    st.fws=st.fws.filter(f=>!f.practicePulse);
  }
}
function practiceStep(st){
  const p=st.practice;if(!p)return;
  for(const pad of p.pads){
    const i=pad.y*st.N+pad.x,probe={i,x:pad.x,y:pad.y};
    if(st.t<pad.nextAt||st.items.some(it=>it.practicePad===i)||st.players.some(pl=>itemPickupTier(st,pl,probe)))continue;
    st.items.push({id:++st.itemSeq,...probe,kind:pad.kind,born:st.t,until:Infinity,from:'practice',practicePad:i});
    st.itemStats.spawn[pad.kind]++;pad.nextAt=st.t+PRACTICE_RULE.itemSec;
  }
  if(p.pulseOn&&st.t+1e-9>=p.nextPulse){
    p.nextPulse=st.t+PRACTICE_RULE.pulseSec;
    const [cx,cy]=PRACTICE_RULE.emitter;
    if(!fwAt(st,cx,cy)){
      const owner=3,R=radiusOf(st.players[owner]),cells=blastCells(st,cx,cy,R);
      st.fws.push({id:++st.fwSeq,owner,cx,cy,t:0,fuse:st.players[owner].perf.fuse,R,cells,set:new Set(cells.map(c=>c.i)),objs:blastObjs(st,cx,cy,R),chain:0,chainAt:Infinity,practicePulse:true});
    }
  }
}
// 連鎖の設定。'all'=自分と相手の花火、'own'=自分の花火だけ、それ以外(未指定を含む)=連鎖なし
const chainMode = st => st.rules.chain === 'all' || st.rules.chain === 'own' ? st.rules.chain : 'off';
// 花火gが花火fの爆発で連鎖するか(壁の遮りは f.set=爆破範囲 に反映済み)。将来、キャラの能力で条件を変えるときはここ
function chainsTo(st, mode, fOwner, fSet, g) {
  if (mode === 'off' || !fSet.has(g.cy * st.N + g.cx)) return false;
  return mode === 'all' || g.owner === fOwner;
}
// 弾けるまでの残り秒(連鎖で早まった分を含む)
const fwRemain = (st, f) => Math.min(f.remote?f.deadline-st.t:f.fuse-f.t, f.chainAt - st.t);
const cellOf = (st, x, y) => Math.floor(y) * st.N + Math.floor(x);
const fwOccupies = (f,cx,cy) => f.cx===cx&&f.cy===cy || !!f.push&&cx+1>f.push.x-.5+1e-9&&cx<f.push.x+.5-1e-9&&cy+1>f.push.y-.5+1e-9&&cy<f.push.y+.5-1e-9 || !!f.roll&&(f.roll.fromX===cx&&f.roll.fromY===cy || f.roll.progress>0&&f.roll.fromX+f.roll.dx===cx&&f.roll.fromY+f.roll.dy===cy);
const fwAt = (st, cx, cy) => st.fws.find(f => fwOccupies(f,cx,cy));
// 現行は4人固定。プレイヤー0が人、1以降がCPU。
function playerCount(rules) { return 4; }
// 床の値 v が「自分のチーム以外の色」か(v0.13 から盤面の値はチーム番号+1。個人戦はチーム=プレイヤーなので従来と同じ)
const isEnemyPaint = (v, team) => v !== 0 && v !== team + 1;

function blockCell(st, pl, cx, cy) {
  const N = st.N;
  if (cx < 0 || cy < 0 || cx >= N || cy >= N) return true;
  const i = cy * N + cx;
  if (st.wall[i]) return true;
  const f=!isGhost(pl)&&fwAt(st,cx,cy);
  if (f && (st.rules.passFw === 'block'||f.push)) return true;
  return false;
}
function overlaps(x, y, cx, cy) { return x + C.PR > cx && x - C.PR < cx + 1 && y + C.PR > cy && y - C.PR < cy + 1; }
// 今いるマスは、花火や相手の色で塞がれても抜け出せるように通行可とする
function collides(st, pl, x, y, ignoreFw=null) {
  const x0 = Math.floor(x - C.PR), x1 = Math.floor(x + C.PR), y0 = Math.floor(y - C.PR), y1 = Math.floor(y + C.PR);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
    if (!blockCell(st, pl, cx, cy)) continue;
    const N = st.N;
    const f=!st.wall[cy*N+cx]&&fwAt(st,cx,cy);
    if(f&&f===ignoreFw)continue;
    if(f&&f.push){
      const reach=C.PR+.5,dx=Math.abs(x-f.push.x),dy=Math.abs(y-f.push.y),ox=Math.abs(pl.x-f.push.x),oy=Math.abs(pl.y-f.push.y);
      if(dx<reach-1e-9&&dy<reach-1e-9&&!(ox<reach&&oy<reach&&dx*dx+dy*dy>ox*ox+oy*oy+1e-9))return true;
      continue;
    }
    if (cx >= 0 && cy >= 0 && cx < N && cy < N && !st.wall[cy * N + cx] && overlaps(pl.x, pl.y, cx, cy)) continue;
    return true;
  }
  return false;
}
function moveBy(st, pl, dx, dy, step) {
  const ox = pl.x, oy = pl.y;
  if (dx) {
    if (!collides(st, pl, pl.x + dx, pl.y)) pl.x += dx;
    else if (!dy) { const c = Math.floor(pl.y) + .5, n = Math.sign(c - pl.y) * Math.min(Math.abs(c - pl.y), step); if (n && !collides(st, pl, pl.x, pl.y + n)) pl.y += n; }
  }
  if (dy) {
    if (!collides(st, pl, pl.x, pl.y + dy)) pl.y += dy;
    else if (!dx) { const c = Math.floor(pl.x) + .5, n = Math.sign(c - pl.x) * Math.min(Math.abs(c - pl.x), step); if (n && !collides(st, pl, pl.x + n, pl.y)) pl.x += n; }
  }
  return Math.hypot(pl.x - ox, pl.y - oy);
}
const activeFireHold = pl => pl.remote&&pl.remote.charge.armed?pl.remote.charge:pl.fire;
function speedOf(st, pl) { return isGhost(pl) ? pl.perf.speed : pl.perf.speed * (pl.slow > 0 ? .5 : 1) * itemSpeedMul(pl) * (activeFireHold(pl).armed?ROLL_RULE.holdSpeed:1); }
const PUSH_RULE={speed:.6};
// 開いた矩形と移動線分の交差。接しているだけなら離れることができる。
function pushSweep(x,y,dx,dy,r,left,top,right,bottom){
  let lo=0,hi=1;
  for(const [p,d,min,max] of [[x,dx,left-r+1e-9,right+r-1e-9],[y,dy,top-r+1e-9,bottom+r-1e-9]]){
    if(Math.abs(d)<1e-12){if(p<=min||p>=max)return false;}
    else{const a=(min-p)/d,b=(max-p)/d;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));}
  }
  return lo<hi&&hi>0&&lo<1;
}
function pushClear(st,pl,f,x,y,dx,dy){
  const r=.5,N=st.N;
  if(Math.min(x,x+dx)-r<-1e-9||Math.min(y,y+dy)-r<-1e-9||Math.max(x,x+dx)+r>N+1e-9||Math.max(y,y+dy)+r>N+1e-9)return false;
  for(let cy=Math.floor(Math.min(y,y+dy)-r);cy<=Math.floor(Math.max(y,y+dy)+r);cy++)for(let cx=Math.floor(Math.min(x,x+dx)-r);cx<=Math.floor(Math.max(x,x+dx)+r);cx++){
    if(cx<0||cy<0||cx>=N||cy>=N)continue;
    if((st.wall[cy*N+cx]||st.obj[cy*N+cx]||st.fws.some(g=>g!==f&&fwOccupies(g,cx,cy)))&&pushSweep(x,y,dx,dy,r,cx,cy,cx+1,cy+1))return false;
  }
  return !st.players.some(q=>{
    if(q===pl||isGhost(q))return false;
    const slide=q.parry.slide,tx=slide?slide.x1:q.x,ty=slide?slide.y1:q.y;
    return pushSweep(x,y,dx,dy,r,Math.min(q.x,tx)-C.PR,Math.min(q.y,ty)-C.PR,Math.max(q.x,tx)+C.PR,Math.max(q.y,ty)+C.PR);
  });
}
function tryPushMove(st,pl,mx,my,dt,paused=false){
  if(isGhost(pl)||pl.stun>0||pl.parry.slide||!st.started||st.ended)return false;
  const sx=Math.abs(mx)>=Math.abs(my)?Math.sign(mx):0,sy=sx?0:Math.sign(my),sp=speedOf(st,pl)*dt,reach=C.PR+.5;
  const candidates=st.fws.filter(f=>{
    if(f.roll)return false;
    const x=f.push?f.push.x:f.cx+.5,y=f.push?f.push.y:f.cy+.5;
    if(!f.push&&overlaps(pl.x,pl.y,f.cx,f.cy))return false; // 設置直後の離脱を優先する。
    const along=(x-pl.x)*sx+(y-pl.y)*sy,across=(x-pl.x)*sy-(y-pl.y)*sx;
    return along>=reach-1e-8&&along-reach<=sp+1e-9&&Math.abs(across)<reach-1e-9;
  });
  if(!candidates.length)return false;
  if(paused||candidates.length>1)return true;
  const f=candidates[0];
  // 同じ刻みには一人・一回のみ。処理順は既存の交代順に従う。
  if(f.push&&f.push.frame===st.frame)return true;
  const x=f.push?f.push.x:f.cx+.5,y=f.push?f.push.y:f.cy+.5;
  const age=Math.max(0,Math.min(dt,f.remote?f.deadline-(st.t-dt):f.fuse-f.t,f.chainAt-(st.t-dt))),distance=speedOf(st,pl)*(fxOn(pl,'pushSpeed')?ITEMS.pushSpeed.mul:PUSH_RULE.speed)*age*Math.hypot(mx,my),dx=sx*distance,dy=sy*distance;
  if(!distance||!pushClear(st,pl,f,x,y,dx,dy)||collides(st,pl,pl.x+dx,pl.y+dy,f))return true;
  pl.x+=dx;pl.y+=dy;pl.pushing=f.id;
  f.push={x:x+dx,y:y+dy,frame:st.frame,by:pl.id};
  const cx=Math.floor(f.push.x+1e-9),cy=Math.floor(f.push.y+1e-9);
  if(f.cx!==cx||f.cy!==cy){f.cx=cx;f.cy=cy;f.cells=blastCells(st,cx,cy,f.R);f.set=new Set(f.cells.map(c=>c.i));f.objs=blastObjs(st,cx,cy,f.R);}
  return true;
}
// 壁の陰かどうか。線上の点が壁マスの「内側」にあるときだけ遮る(境界線ちょうどの点は判定しない)。
// こうすると盤面を180度回しても同じ形になり、左右の有利不利が出ない
function los(st, ax, ay, bx, by) {
  const N = st.N, x0 = ax + .5, y0 = ay + .5, x1 = bx + .5, y1 = by + .5, n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1);
  for (let s = 1; s < n; s++) {
    const px = x0 + (x1 - x0) * s / n, py = y0 + (y1 - y0) * s / n;
    if (Math.abs(px - Math.round(px)) < 1e-9 || Math.abs(py - Math.round(py)) < 1e-9) continue;
    const x = Math.floor(px), y = Math.floor(py);
    if ((x !== bx || y !== by) && (x !== ax || y !== ay) && st.wall[y * N + x]) return false;
  }
  return true;
}
// R:爆破半径(省略時はルール設定の値)。v0.10から花火の持ち主の性能で決まる
function blastCells(st, cx, cy, R = C.SIZE[st.rules.size]) {
  const key = Math.round(R * 1000) * 4096 + cy * st.N + cx;
  if (st.blastCache.has(key)) return st.blastCache.get(key);
  const N = st.N, out = [];
  for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
    if (x < 0 || y < 0 || x >= N || y >= N || st.wall[y * N + x]) continue;
    const d = Math.hypot(x - cx, y - cy);
    if (d <= R + .25 && los(st, cx, cy, x, y)) out.push({ i: y * N + x, d });
  }
  st.blastCache.set(key, out);
  return out;
}
// v0.16 爆発が当たる壊せる物のマス { i, d }。範囲の中で、中心から見通せる(間に壁・壊せる物が無い)もの。
// 壊せる物は爆発を遮るので、その奥のマスは blastCells に入らない(壊れるまで wall=1 のため)
const NO_OBJ = Object.freeze([]);
function blastObjs(st, cx, cy, R = C.SIZE[st.rules.size]) {
  if (!st.nObj) return NO_OBJ;
  const key = Math.round(R * 1000) * 4096 + cy * st.N + cx;
  if (st.objCache.has(key)) return st.objCache.get(key);
  const N = st.N, out = [];
  for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
    if (x < 0 || y < 0 || x >= N || y >= N || !st.obj[y * N + x]) continue;
    const d = Math.hypot(x - cx, y - cy);
    if (d <= R + .25 && los(st, cx, cy, x, y)) out.push({ i: y * N + x, d });
  }
  st.objCache.set(key, out);
  return out;
}
/* 復帰後の無敵中の設置(v0.11。ルール invPlace。未指定は 'allow' で v0.10 までと同じ)
   'allow'=無敵中も置ける / 'forbid'=無敵中は置けない / 'cancel'=置けたら無敵が切れる
   無敵が付くのは停止明けだけなので、被弾しなければどの設定でも同じ動きになる */
const placeModeOf = v => v === 'forbid' || v === 'cancel' ? v : 'allow';
const invPlaceMode = st => placeModeOf(st.rules.invPlace); // v0.12 までのルール(原因別の値が無いとき)
// 被弾の原因:同じ人=自分、ちがう人で同じチーム=仲間、ちがうチーム=敵(v0.13)
function hitCause(st, pl, owner) { if (pl.id === owner) return 'self'; return st.players[owner].team === pl.team ? 'ally' : 'enemy'; }
// 原因ごとの被弾ペナルティ { stun, inv, place, lock }。lock は通常の被弾で置けない秒(指定が無ければ無敵の秒と同じ)。性能の Lv.3 との差を足す。原因別の値の無いルールでは v0.12 までと同じ
function penaltyFor(st, pl, cause) {
  const R = st.rules, S = PEN_SUFFIX[cause];
  const sm = hasPassive(pl, 'P02') ? PASSIVES.P02.stunMul : 1; // v0.38 2-2 P02:停止の秒だけ ×0.80(無敵の秒・設置は変えない)
  if (R['stun' + S] == null) return { stun: pl.perf.stun * sm, inv: pl.perf.inv, place: invPlaceMode(st), lock: pl.perf.inv };
  const inv = Math.max(0, R['inv' + S] + (pl.perf.inv - PERF.inv.lv[2])), lock = R['lock' + S];
  return { stun: Math.max(0.05, R['stun' + S] + (pl.perf.stun - PERF.stun.lv[2])) * sm, inv, place: placeModeOf(R['place' + S]), lock: lock == null ? inv : Math.min(inv, lock) };
}
// いま無敵のせいで置けない残り秒(受けている被弾ペナルティが「置けない」のときだけ。置けるなら0)
// noLockは廃止。バリアは被弾候補を防御し、既に生じた設置禁止は解除しない。
// lockRest:無敵の残りがこの秒になったら置ける(通常の敵・仲間の被弾だけ「無敵−設置禁止」の秒。復帰などは0=無敵が切れるまで置けない)。1e-9 は引き算の誤差で1刻み延びないため
const placeLock = (st, pl) => { if (pl.invMode !== 'forbid' || pl.stun > 0 || pl.inv <= 0) return 0; const rest = pl.lockRest || 0, left = pl.inv - rest; return rest && left <= 1e-9 ? 0 : left; };
function tryPlace(st, pl, remote=false) {
  if (isGhost(pl) || st.ended) return false;
  if(remote&&(!pl.human||!pl.remote||pl.remote.fid!==null||st.t>=pl.remote.until||pl.stun>0))return false;
  const cx = Math.floor(pl.x), cy = Math.floor(pl.y);
  if (placeLock(st, pl) > 0) { pl.log.denyInv++; st.events.push({ type: 'deny', id: pl.id, why: 'inv' }); return false; } // 設置数・戦績は増やさない
  const mine = st.fws.filter(f => f.owner === pl.id&&!f.remote).length;
  if ((!remote&&mine >= pl.perf.maxFw) || fwAt(st, cx, cy)) { if (!remote&&mine >= pl.perf.maxFw) pl.log.denyFull++; st.events.push({ type: 'deny', id: pl.id }); return false; }
  // v0.38 2-2 P03:置いた時点で抽選し、当たれば半径 +1(この花火の値として決まる。キックや地形の変化で範囲を作り直しても R は同じ)
  const boost = hasPassive(pl, 'P03') && st.passRng() < PASSIVES.P03.chance;
  const R = radiusOf(pl) + (boost ? PASSIVES.P03.add : 0), cells = blastCells(st, cx, cy, R); // v0.17 爆発範囲強化は置いた時点の半径で決まる
  // chain: 属する連鎖の番号(0=なし)、chainAt: 連鎖で弾ける予定の時刻(Infinity=予定なし)
  // objs(v0.16):爆発が当たる壊せる物。地形が変わると cells / set / objs を作り直す(resolveBreaks)
  // id(v0.17):花火の番号(キックの「離れるまで蹴らない」に使う)
  const f = { owner: pl.id, cx, cy, t: 0, fuse: pl.perf.fuse, R, cells, set: new Set(cells.map(c => c.i)), chain: 0, chainAt: Infinity,
    objs: blastObjs(st, cx, cy, R), id: ++st.fwSeq, boost }; // boost(v0.38 2-2):P03 の抽選に当たった花火(描画で見分ける)
  if (boost) pl.log.p03Hit++;
  st.fws.push(f);
  if(remote){f.remote=true;f.deadline=pl.remote.until;f.fuse=Math.max(FIXED,f.deadline-st.t);pl.remote.fid=f.id;pl.auxEpoch++;pl.auxHeld=false;}
  for (const q of st.players) if (fxOn(q, 'kick') && touchesCell(q, cx, cy)) q.kickTouch.add(f.id); // 置いた花火の上にいる人は、離れるまで蹴らない
  pl.placed++;
  if (!remote&&mine + 1 >= pl.perf.maxFw) pl.log.capHits++;
  if (pl.inv > 0 && pl.stun <= 0) { pl.log.invPlace++; if (pl.invMode === 'cancel') { pl.inv = 0; pl.log.invCancel++; } }
  if (pl.log.lastPlaceT >= 0) { pl.log.gapSum += st.t - pl.log.lastPlaceT; pl.log.gapN++; } pl.log.lastPlaceT = st.t;
  st.events.push({ type: 'place', id: pl.id });
  return true;
}
function tryRoll(st, pl, maxDistance=ROLL_RULE.stages[0].distance, remote=false) {
  if(pl.stun>0||!tryPlace(st,pl,remote))return false;
  const f=st.fws[st.fws.length-1],v=DIR4[pl.dir4]||DIR4.front;
  f.rolled=true;f.maxRoll=maxDistance;f.roll={dx:v.x,dy:v.y,speed:pl.perf.speed*ROLL_RULE.speed,fromX:f.cx,fromY:f.cy,progress:0,remaining:maxDistance,ignoreOwner:true,bornFrame:st.frame};
  st.events.push({type:'roll',id:pl.id,fid:f.id});return true;
}
function rollBlocked(st,f,cx,cy){return cx<0||cy<0||cx>=st.N||cy>=st.N||!!st.wall[cy*st.N+cx]||st.fws.some(g=>g!==f&&fwOccupies(g,cx,cy));}
function updateRollOwner(st,f,x,y){
  const r=f.roll,reach=C.PR+.34;
  if(r.ignoreOwner&&(Math.abs(x-(r.fromX+.5+r.dx*r.progress))>reach||Math.abs(y-(r.fromY+.5+r.dy*r.progress))>reach))r.ignoreOwner=false;
}
// 描画の基礎半径0.34と体幅で移動線分を検査。初期接触を抜けた所有者も対象。
function rollContact(st,f,distance,owner,elapsed,duration,dt){
  const ox=owner.x+owner.dx*elapsed/dt,oy=owner.y+owner.dy*elapsed/dt;
  updateRollOwner(st,f,ox,oy);
  const r=f.roll,x=r.fromX+.5+r.dx*r.progress,y=r.fromY+.5+r.dy*r.progress,reach=C.PR+.34;
  return st.players.some(pl=>{
    if(isGhost(pl)||pl.id===f.owner&&r.ignoreOwner)return false;
    if(pl.id===f.owner){
      // 発射者と花火を同じ時刻から相対移動させる。移動後の人と移動前の花火を混ぜない。
      let lo=0,hi=1;
      for(const [p,d] of [[ox-x,owner.dx*duration/dt-r.dx*distance],[oy-y,owner.dy*duration/dt-r.dy*distance]]){
        if(Math.abs(d)<1e-12){if(Math.abs(p)>reach+1e-9)return false;}
        else{const a=(-reach-p)/d,b=(reach-p)/d;lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));}
      }
      return lo<=hi+1e-9;
    }
    const along=(pl.x-x)*r.dx+(pl.y-y)*r.dy,across=(pl.x-x)*r.dy-(pl.y-y)*r.dx;
    return Math.abs(across)<=reach&&along+reach>=-1e-9&&along-reach<=distance+1e-9;
  });
}
function rollStep(st,dt){
  for(const f of st.fws.filter(f=>f.roll).sort((a,b)=>a.id-b.id)){
    const r=f.roll,cx0=f.cx,cy0=f.cy;
    const pl=st.players[f.owner],dx=r.bornFrame===st.frame?0:pl.vx*dt,dy=r.bornFrame===st.frame?0:pl.vy*dt,owner={x:pl.x-dx,y:pl.y-dy,dx,dy};
    let elapsed=0;
    let distance=r.speed*Math.max(0,Math.min(dt,f.remote?f.deadline-(st.t-dt):f.fuse-f.t,f.chainAt-(st.t-dt)));
    while(distance>1e-9&&f.roll){
      const nx=r.fromX+r.dx,ny=r.fromY+r.dy;
      if(rollBlocked(st,f,nx,ny)){f.cx=r.fromX;f.cy=r.fromY;f.roll=null;break;}
      const d=Math.min(1-r.progress,distance,r.remaining),duration=d/r.speed;
      // 接触は移動だけを止める。直前のマス中心へそろえ、導火線・所有者・芸術点は保持。
      if(rollContact(st,f,d,owner,elapsed,duration,dt)){f.cx=r.fromX;f.cy=r.fromY;f.roll=null;break;}
      r.progress+=d;distance-=d;r.remaining=Math.max(0,r.remaining-d);elapsed+=duration;
      if(r.progress>=1-1e-9){r.fromX=nx;r.fromY=ny;r.progress=0;}
      f.cx=r.fromX+(r.progress>=.5?r.dx:0);f.cy=r.fromY+(r.progress>=.5?r.dy:0);
      updateRollOwner(st,f,owner.x+owner.dx*elapsed/dt,owner.y+owner.dy*elapsed/dt);
      if(r.remaining<=1e-9){f.roll=null;break;}
    }
    if(f.cx!==cx0||f.cy!==cy0){f.cells=blastCells(st,f.cx,f.cy,f.R);f.set=new Set(f.cells.map(c=>c.i));f.objs=blastObjs(st,f.cx,f.cy,f.R);}
  }
}
/* 連鎖の規則
   ・弾けた花火の範囲内(壁の遮りあり)にある、まだ連鎖の予定が無い花火を、C.CHAIN秒後に弾けさせる。元の残り時間が短ければそちらが先
   ・連鎖は続く。同じ花火は一度しか弾けない(弾けた時点で st.fws から外れるため)
   ・同じ連鎖の中では「先に弾けた花火」がマスを塗る権利を持つ(claims)。同じ刻みに同じ連鎖で弾けた別の持ち主同士は、重なるマスを相殺
   ・この権利は同じ連鎖の塗りにだけ効く。ほかの花火・連鎖の塗りは従来どおり(同じ刻みに届けば相殺、後なら塗り替え)
   ・停止などの判定は通常の花火と同じ */
function burst(st, f) {
  if(f.remote&&st.players[f.owner].remote?.fid===f.id)dropRemote(st.players[f.owner]);
  if (!f.objs) f.objs = blastObjs(st, f.cx, f.cy, f.R); // v0.16 tryPlace を通らずに作った花火(テストなど)にも、当たる壊せる物を付ける
  const id = ++st.burstSeq, mode = chainMode(st);
  const sk = f.sk = burstCause(st, f); // v0.38 2-3C 起因(技起爆なら 'S03'。通常は '')。波・箱・連鎖の先・被弾の周りの床へ受け渡す
  const targets = mode === 'off' ? [] : st.fws.filter(g => g.chainAt === Infinity && chainsTo(st, mode, f.owner, f.set, g));
  if (f.chainAt !== Infinity && f.t < f.fuse) st.players[f.owner].log.chained++; // 連鎖で(導火線が尽きる前に)弾けた
  if (!f.chain && targets.length) { f.chain = ++st.chainSeq; st.chains.set(f.chain, { n: 0 }); st.players[f.owner].log.chainStart++; }
  const ch = f.chain ? st.chains.get(f.chain) : null, team = st.players[f.owner].team; // 塗りの持ち主はチーム(v0.13。個人戦は本人)
  if (ch) {
    ch.n++;
    for (const g of targets) {
      g.chain = f.chain; g.chainAt = st.t + C.CHAIN; g.chainSk = sk; // v0.38 2-3C 連鎖の予定を入れた爆発の起因
      st.events.push({ type: 'chainLink', x1: f.cx + .5, y1: f.cy + .5, x2: g.cx + .5, y2: g.cy + .5, owner: g.owner });
    }
  }
  // v0.16 壊せる物に当たった記録。耐久力を減らすのは、この刻みの花火をすべて弾けさせた後(resolveBreaks。同時の爆発は壊れる前の地形で判定する)
  for (const c of f.objs) st.objHitQ.push({ i: c.i, d: c.d, owner: f.owner, team, b: id, c: f.chain, sk });
  // 箱が壊れると f.cells は別の配列に更新される。演出には被弾判定に使った起爆時の配列を渡す。
  st.events.push({ type: 'burst', x: f.cx + .5, y: f.cy + .5, owner: f.owner, R: f.R, chain: ch ? ch.n : 0, cid: f.chain, cx: f.cx, cy: f.cy, t: st.t, cells: f.cells });
  for (const pl of st.players) {
    if (isGhost(pl)) continue;
    if (!f.set.has(cellOf(st, pl.x, pl.y))) continue;
    const cause = hitCause(st, pl, f.owner), self = cause === 'self', mode = self ? st.rules.selfHit : st.rules.hit;
    if (mode === 'none') continue;
    if (mode === 'fx') { st.events.push({ type: 'splat', id: pl.id, self }); continue; }
    if (pl.stun > 0 || pl.inv > 0) { if (pl.inv > 0 && pl.stun <= 0) pl.log.invBlock++; continue; } // 停止中は延長・上書きなし、無敵中は無効
    if (mode === 'stun' || mode === 'slow') { // 被弾は刻みの最後にまとめる。敵>仲間>自分、同じ原因なら設置者番号。
      const attacks = st.hitQ.get(pl.id) || [];
      attacks.push({ cause, owner: f.owner, sk, mode, x: f.cx + .5, y: f.cy + .5, rolled:!!f.rolled });
      st.hitQ.set(pl.id, attacks);
      continue;
    }
    applyHit(st, pl, cause, f.owner, mode, sk, f.rolled);
  }
}
// 被弾を数え、イベントと「周りの床」(steal)を出す
function applyHit(st, pl, cause, owner, mode, sk, rolled = false) { // sk(v0.38 2-3C):当てた爆発の起因。周りの床の波へ受け渡す
  if (st.ended || isGhost(pl) || pl.damageFrame === st.frame) return;
  pl.damageFrame = st.frame;
  pl.pushing=null;
  cancelFire(pl);
  if(pl.remote)cancelFire(pl,false,pl.remote.charge);
  if (pl.parry.at !== null) finishParry(st, pl, false);
  if (audienceOpen(st) && cause === 'enemy') st.audience.hits.push({ victim: pl.id, owner, ...(rolled?{art:true}:{}) }); // 自爆・味方へのHITは報酬なし
  pl.hits++;
  pl.lastHit = { by: owner, cause, t: st.t, i: cellOf(st, pl.x, pl.y) }; // v0.21 最後に被弾したときの記録(だれの花火か・原因・時刻・マス)。CPU の判断にだけ使う
  const lg = pl.log, ol = st.players[owner].log;
  if (cause === 'self') lg.selfHit++; else if (cause === 'ally') { lg.allyHitTaken++; ol.allyHitDealt++; } else { lg.hitTaken++; ol.hitDealt++; }
  st.events.push({ type: 'hit', id: pl.id, self: cause === 'self', cause, mode });
  pl.hp = Math.max(0, pl.hp - 1);
  if (pl.hp === 0) {
    pl.parry.slide = null;
    pl.outUntil = st.t + HP_RULE.outSec; pl.defeats++; pl.stun = pl.inv = pl.slow = 0; pl.vx = pl.vy = 0; pl.kickTouch.clear();
    if (st.audience) st.audience.downs.push(pl.id); // 退場(原因を問わない)で連続撃破を0に戻す
    if (cause === 'enemy') { st.players[owner].knockouts++; if (audienceOpen(st)) st.audience.defeats.push({ victim: pl.id, owner, late: st.rules.time - st.audience.elapsed <= FAN_RULE.lateSec + 1e-9 }); }
    st.events.push({ type: 'defeat', id: pl.id, owner, cause, x: pl.x, y: pl.y });
  }
}
function returnPlayer(st, pl) {
  // 通常は壁が増えないので現在位置のまま。異常な地形変更時だけ最寄り床の中心へ退避。
  if (st.wall[cellOf(st,pl.x,pl.y)]) {
    const floors=[]; for(let i=0;i<st.N*st.N;i++) if(!st.wall[i]) floors.push(i);
    floors.sort((a,b)=>Math.hypot(a%st.N+.5-pl.x,((a/st.N)|0)+.5-pl.y)-Math.hypot(b%st.N+.5-pl.x,((b/st.N)|0)+.5-pl.y)||a-b);
    if(!floors.length)return false;
    pl.x=floors[0]%st.N+.5;pl.y=((floors[0]/st.N)|0)+.5;
  }
  const pen=penaltyFor(st,pl,'enemy'); pl.hp=HP_RULE.max;pl.outUntil=0;pl.stun=pl.slow=0;pl.inv=pen.inv;pl.penInv=pen.inv;pl.invMode=pen.place;pl.lockRest=0;pl.hitCause='enemy';pl.penSrc='';pl.returns++;
  st.events.push({type:'return',id:pl.id,x:pl.x,y:pl.y}); return true;
}
/* ===== v0.17 アイテム ===== */
const ITEM_PICKUP_R = 0.78; // アイテム中心からの取得拡張半径(現行マスとの和集合)。v0.31 は 0.65。2026-12-21 テスターC・Dの要望で1.2倍の0.78へ(0.78 > √2/2 だが、斜め隣接マスは下の判定で除く)
const ITEM_PICKUP_R2 = (ITEM_PICKUP_R + 1e-9) * (ITEM_PICKUP_R + 1e-9); // 半径ちょうどの丸め誤差(例:3.28-2.5)を許容
function itemPickupTier(st, pl, it) {
  if (isGhost(pl)) return 0;
  if(it.practicePad!==undefined&&it.kind==='barrier'&&fxOn(pl,'barrier'))return 0;
  // 戻り値: 1 = 現行範囲(同マス), 2 = 拡張範囲(上下左右の隣接非壁マスで中心距離<=ITEM_PICKUP_R), 0 = 取得不可
  if (cellOf(st, pl.x, pl.y) === it.i) return 1;
  const dx = pl.x - (it.x + .5), dy = pl.y - (it.y + .5);
  if (dx * dx + dy * dy > ITEM_PICKUP_R2) return 0;
  const N = st.N, cx = Math.floor(pl.x), cy = Math.floor(pl.y);
  if (cx < 0 || cy < 0 || cx >= N || cy >= N || st.wall[cy * N + cx]) return 0;
  if (cx !== it.x && cy !== it.y) return 0; // 斜め隣接マス禁止
  return 2;
}
function spawnItem(st, i, from) {
  const kind = drawItem(st); // 出現時に既存6種から等確率で確定する
  const it = { id: ++st.itemSeq, i, x: i % st.N, y: (i / st.N) | 0, kind, born: st.t, until: st.t + ITEM_RULE.life, from };
  st.items.push(it); st.itemStats.spawn[kind]++; if (from === 'break') st.itemStats.byBreak++; else st.itemStats.byTime++;
  st.events.push({ type: 'itemSpawn', x: it.x, y: it.y, kind, from });
  return it;
}
// 刻みごと(全員が動いた後):取る → 消える → 時間で出す(予告→出現)
function itemStep(st) {
  const N = st.N;
  if (st.items.length) {
    // 取る:現行範囲(同マス)優先 → 拡張範囲(中心半径ITEM_PICKUP_R・上下左右の非壁マスのみ)。同階層に2人以上いれば中心に近い人、同距離ならアイテム乱数で抽選
    for (const it of [...st.items]) {
      const t1 = [], t2 = [];
      for (const p of st.players) {
        const tier = itemPickupTier(st, p, it);
        if (tier === 1) t1.push(p);
        else if (tier === 2) t2.push(p);
      }
      const on = t1.length ? t1 : t2;
      if (!on.length) continue;
      const d = on.map(p => Math.hypot(p.x - (it.x + .5), p.y - (it.y + .5))), dm = Math.min(...d), best = on.filter((_, k) => d[k] - dm < 1e-9);
      const pl = best.length === 1 ? best[0] : best[Math.floor(st.itemRng() * best.length)];
      st.items.splice(st.items.indexOf(it), 1);
      if (!giveItem(st, pl, it)) st.events.push({ type: 'itemGone', x: it.x, y: it.y });
    }
    for (const it of [...st.items]) if (st.t >= it.until - 1e-9) { st.items.splice(st.items.indexOf(it), 1); st.itemStats.expired++; st.events.push({ type: 'itemGone', x: it.x, y: it.y }); }
  }
  const end = st.t + st.timeLeft; // 試合の終わりの時刻
  if (!st.itemWarn && st.itemNext < end - 1e-9 && st.t >= st.itemNext - ITEM_RULE.warn - 1e-9) {
    const cand = []; for (let i = 0; i < N * N; i++) if (!st.wall[i] && !st.items.some(it => it.i === i)) cand.push(i);
    if (cand.length) { st.itemWarn = { i: cand[Math.floor(st.itemRng() * cand.length)], at: st.itemNext }; st.events.push({ type: 'itemWarn', x: st.itemWarn.i % N, y: (st.itemWarn.i / N) | 0 }); }
    else st.itemNext += ITEM_RULE.interval;
  }
  if (st.itemWarn && st.t >= st.itemWarn.at - 1e-9) { spawnItem(st, st.itemWarn.i, 'time'); st.itemWarn = null; st.itemNext += ITEM_RULE.interval; }
}
function giveItem(st, pl, it) {
  if (isGhost(pl)) return false;
  if (!canAcquireItem(st, pl, it.kind)) return false;
  const k = it.kind, was = fxOn(pl, k);
  if(k==='remote'){pl.remote={until:st.t+ITEMS.remote.dur,fid:null,charge:newFire()};pl.parry.at=null;pl.auxEpoch++;pl.auxHeld=false;}
  else pl.fx[k] = itemDurOf(pl, k);
  if (hasPassive(pl, 'P04')) pl.log.p04Ext++;
  if (k === 'kick' && !was) { pl.kickTouch.clear(); for (const f of st.fws) if (touchesCell(pl, f.cx, f.cy)) pl.kickTouch.add(f.id); } // いま触れている花火は、離れるまで蹴らない
  pl.log.itemGet++; pl.log.itemGetK[k]++; st.itemStats.got[k]++;
  st.events.push({ type: 'itemGet', id: pl.id, kind: k, x: it.x, y: it.y, again: was });
  return true;
}
/* 花火キック
   ・花火のマスに触れていて、その花火の方向へ入力していれば蹴る(横から触れた後、離れずに花火の方向へ入力したときも蹴る)
     触れた:体(半径 C.PR)が花火のマスに 0.02 マスの余裕で重なる。または、この刻みに進もうとした位置(縦・横それぞれ)が重なる
     (「置いた花火の上は通れない」ルールで、花火に移動を止められたときも、立ち位置によらず触れたことにする)
   ・向き:自分から花火への向き(縦か横の大きい方)。その向きに入力していないとき・花火が後ろにあるときは蹴らない
   ・最大 ITEMS.kick.dist マス進み、壁・壊せる物・別の花火・盤面の端の手前で止まる(人・アイテムは止めない)
   ・蹴らない花火(pl.kickTouch):置いた直後に触れている・キックを取った時点で触れている・蹴られて止まった先で触れている花火。
     一度離れる(上の「触れた」に当たらなくなる)まで蹴らない。持ち主・半径・残り時間は変えない。範囲(cells / set / objs)は動いた先で作り直す */
const touchesAt = (x, y, cx, cy, e = 0.02) => x + C.PR + e > cx && x - C.PR - e < cx + 1 && y + C.PR + e > cy && y - C.PR - e < cy + 1;
const touchesCell = (pl, cx, cy, e = 0.02) => touchesAt(pl.x, pl.y, cx, cy, e);
// ox, oy:この刻みに動く前の位置。dx, dy:この刻みに進もうとした量(入力×速さ×刻み)
function kickCheck(st, pl, mx, my, ox, oy, dx, dy, kicks) {
  if (!ITEM_KINDS.includes('kick')) return;
  for (const f of st.fws) {
    const touch = touchesCell(pl, f.cx, f.cy) || (dx && touchesAt(ox + dx, oy, f.cx, f.cy)) || (dy && touchesAt(ox, oy + dy, f.cx, f.cy));
    if (!touch) { pl.kickTouch.delete(f.id); continue; }
    if (pl.kickTouch.has(f.id)) continue;
    const ddx = f.cx + .5 - pl.x, ddy = f.cy + .5 - pl.y, ax = Math.abs(ddx) >= Math.abs(ddy);
    const sx = ax ? Math.sign(ddx) : 0, sy = ax ? 0 : Math.sign(ddy);
    if ((sx && Math.sign(mx) === sx) || (sy && Math.sign(my) === sy)) kicks.push({ pl, f, sx, sy, d: Math.hypot(ddx, ddy) });
  }
  if (pl.kickTouch.size) for (const id of [...pl.kickTouch]) if (!st.fws.some(f => f.id === id)) pl.kickTouch.delete(id); // 弾けた花火を忘れる
}
function resolveKicks(st, kicks) {
  if (!ITEM_KINDS.includes('kick')) return;
  const by = new Map(); for (const k of kicks) { const a = by.get(k.f); if (a) a.push(k); else by.set(k.f, [k]); }
  for (const f of [...by.keys()].sort((a, b) => a.id - b.id)) {
    if (!st.fws.includes(f)) continue;
    const ks = by.get(f), dm = Math.min(...ks.map(k => k.d)), best = ks.filter(k => k.d - dm < 1e-9);
    const k = best.length === 1 ? best[0] : best[Math.floor(st.itemRng() * best.length)]; // 同じ花火を同時に蹴ったら近い人(同じなら乱数)
    const N = st.N, fx0 = f.cx, fy0 = f.cy; let n = 0;
    while (n < ITEMS.kick.dist) {
      const nx = f.cx + k.sx, ny = f.cy + k.sy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N || st.wall[ny * N + nx] || fwAt(st, nx, ny)) break;
      f.cx = nx; f.cy = ny; n++;
    }
    if (!n) continue;
    f.cells = blastCells(st, f.cx, f.cy, f.R); f.set = new Set(f.cells.map(c => c.i)); f.objs = blastObjs(st, f.cx, f.cy, f.R);
    k.pl.log.kicks++;
    for (const q of st.players) if (fxOn(q, 'kick') && touchesCell(q, f.cx, f.cy)) q.kickTouch.add(f.id); // 止まった先にいる人は、離れるまで蹴らない
    st.events.push({ type: 'kick', id: k.pl.id, fid: f.id, x0: fx0, y0: fy0, x1: f.cx, y1: f.cy, n });
  }
}
/* v0.16 壊せる物への爆発を反映する(この刻みの burst をすべて処理した後に呼ぶ)。
   ・同じ刻みの爆発はどれも「壊れる前の地形」で範囲を決めている(処理順に左右されない)。当たった爆発1つにつき耐久力が1減る
   ・0になったら床にする。塗装・塗装波は発生しない。
   ・壊したら地形が変わるので、出ている花火の範囲(cells / set / objs)を作り直す(これから弾ける爆発は、壊れたマスを通り抜ける) */
function resolveBreaks(st) {
  if (!st.objHitQ.length) return;
  const by = new Map(); for (const h of st.objHitQ) { const a = by.get(h.i); if (a) a.push(h); else by.set(h.i, [h]); }
  st.objHitQ = [];
  const N = st.N, m = MAPS[st.stageId], broken = []; let changed = false;
  for (const i of [...by.keys()].sort((a, b) => a - b)) {
    const hs = by.get(i); if (!st.obj[i]) continue;
    for (const h of hs) st.players[h.owner].log.objHit++;
    const hp0 = st.obj[i];
    st.obj[i] = hs.some(h => h.kill) ? 0 : Math.max(0, st.obj[i] - hs.length); // v0.38 2-3C kill:耐久力によらず壊す(S04)
    const x = i % N, y = (i / N) | 0, ch = m.rows[y][x];
    if (st.obj[i]) { st.events.push({ type: 'objHit', i, x, y, hp: st.obj[i] }); continue; }
    st.wall[i] = 0; st.nObj--; changed = true; broken.push(i);
    // 壊した人:いちばん近い爆発の持ち主(同じ距離なら番号の小さい人)。team:当てた爆発がすべて同じチームならそのチーム、別々のチームなら -1
    // v0.38 2-3C レビュー指摘 2:耐久力によらず壊す当たり(kill。S04)があるとき、通常の当たりだけで壊せたなら通常の当たりの中で既存の規則、
    //   壊せなかったなら kill の当たりの中で決める(S04 の発動者)。塗りの波・objHit・by・team はこれまでどおりすべての当たり
    const hsN = hs.filter(h => !h.kill), cr = hsN.length === hs.length || hsN.length >= hp0 ? hsN : hs.filter(h => h.kill);
    const first = cr.slice().sort((a, b) => a.d - b.d || a.owner - b.owner)[0], teams = new Set(hs.map(h => h.team));
    onObjectBroken(st, { i, x, y, kind: ch, name: (m.objects && m.objects[ch] && m.objects[ch].name) || '', hp: st.objMax[i],
      owner: first.owner, team: teams.size === 1 ? hs[0].team : -1, by: [...new Set(hs.map(h => h.owner))].sort((a, b) => a - b), t: st.t, frame: st.frame });
  }
  if (!changed) return;
  st.terrainVer++; dropBlastCache(st, broken);
  for (const f of st.fws) { f.cells = blastCells(st, f.cx, f.cy, f.R); f.set = new Set(f.cells.map(c => c.i)); f.objs = blastObjs(st, f.cx, f.cy, f.R); }
}
/* v0.16 地形が変わったマス(broken)の近くを中心とする爆破範囲の覚え(blastCache・objCache)だけを捨てる。
   範囲は中心から R+0.25 以内のマスで、見通しの線もその円の中を通るので、中心から R+1 より遠いマスの変化は結果に影響しない。
   (全部捨てると、壊れるたびに CPU が範囲を計算し直すことになり重い) */
function dropBlastCache(st, broken) {
  const N = st.N, bx = broken.map(i => i % N), by = broken.map(i => (i / N) | 0);
  for (const cache of [st.blastCache, st.objCache]) for (const key of [...cache.keys()]) {
    const R = Math.floor(key / 4096) / 1000, c = key % 4096, cx = c % N, cy = (c / N) | 0;
    for (let k = 0; k < bx.length; k++) if (Math.hypot(bx[k] - cx, by[k] - cy) <= R + 1) { cache.delete(key); break; }
  }
}
/* v0.16 壊せる物が壊れたとき(1つにつき1回)。info = { i, x, y, kind:記号, name, hp:最初の耐久力, owner:壊した人, team:壊したチーム(-1=別々のチームの同時), by:当てた人の一覧, t:時刻(秒), frame }
   次の版のアイテムはここから出す予定(st.breaks に記録が残る・events に 'break' を出す) */
function onObjectBroken(st, info) {
  st.breaks.push(info);
  if (!st.practice && itemsOn(st) && st.itemRng() < ITEM_RULE.breakChance) spawnItem(st, info.i, 'break'); // 練習場は固定アイテム設備を使用
  st.players[info.owner].log.breakN++;
  st.events.push({ type: 'break', ...info });
}
// 同じ刻みの「停止」の被弾を反映する(burst をすべて処理した後に呼ぶ。花火の処理順に左右されない)
function resolveHits(st) {
  if (!st.hitQ.size) return;
  for (const [id, attacks] of [...st.hitQ].sort((a, b) => a[0] - b[0])) {
    const pl = st.players[id];
    if (isGhost(pl)) continue;
    const guarded = attacks.filter(h => parryFront(st, pl, h));
    if (guarded.length) {
      const just = st.t - pl.parry.at <= PARRY_RULE.justSec + 1e-9;
      // 一押下・一精算。正面の同時攻撃をまとめて防ぎ、報酬も一度だけ。
      if (just && guarded.some(h => h.cause === 'enemy') && audienceOpen(st)) st.audience.parries.push({ id });
      finishParry(st, pl, just);
      // 複数の正面爆発は従来の被弾優先順、同所有者なら中心座標で一意に選ぶ。
      const source = guarded.slice().sort((a,b) => PEN_CAUSES.indexOf(a.cause)-PEN_CAUSES.indexOf(b.cause) || a.owner-b.owner || a.x-b.x || a.y-b.y)[0];
      const slide = startParrySlide(st, pl, source);
      st.events.push({ type: 'parry', id, just, x: pl.x, y: pl.y, slide });
    }
    const remaining = attacks.filter(h => !guarded.includes(h)).sort((a,b) => PEN_CAUSES.indexOf(a.cause)-PEN_CAUSES.indexOf(b.cause) || a.owner-b.owner || Number(b.rolled)-Number(a.rolled));
    if(remaining.length&&fxOn(pl,'barrier')){remaining.shift();pl.fx.barrier=0;st.events.push({type:'barrier',id,x:pl.x,y:pl.y});}
    const h = remaining[0];
    if (!h) continue;
    const pen = penaltyFor(st, pl, h.cause);
    const mode=h.mode||'stun';
    if(mode==='stun'){pl.stun = pen.stun; pl.penInv = pen.inv; pl.invMode = pen.place; pl.lockRest = pen.inv - pen.lock; pl.hitCause = h.cause; pl.stunBy = h.owner; pl.penSrc = '';}
    else if(mode==='slow')pl.slow=C.SLOWHIT;
    applyHit(st, pl, h.cause, h.owner, mode, h.sk, h.rolled);
  }
  st.hitQ.clear();
}
function counts(st) { return st.outcome ? st.outcome.scores.slice() : audienceScores(st).teams.slice(); }
// 順位(1始まり)。獲得人数(整数)で比較。同値は同順位。(旧方式は比率×1億の整数)
const scoreUnits = fans => Math.round(fans);
const ranksOf = cs => { const q = cs.map(scoreUnits); return q.map(a => 1 + q.filter(b => b > a).length); };
function audienceResult(st) {
  if (st.outcome) return st.outcome;
  const scores = counts(st), units = scores.map(scoreUnits), ranks = ranksOf(scores), top = Math.max(...units);
  const winners = units.map((v, id) => v === top ? id : -1).filter(id => id >= 0);
  const sorted = units.slice().sort((a,b) => b-a), gap = sorted[0] - sorted[1];
  const kind = winners.length > 1 ? 'tie' : gap < top * FAN_RULE.result.narrow ? 'narrow' : gap < top * FAN_RULE.result.win ? 'win' : 'dominant';
  return Object.freeze({ scores: Object.freeze(scores), units: Object.freeze(units), ranks: Object.freeze(ranks), winners: Object.freeze(winners), gap, kind });
}
function nudgeLane(st, pl, axis, amount) {
  const cur = axis === 'y' ? pl.y : pl.x, c = Math.floor(cur) + .5, n = Math.sign(c - cur) * Math.min(Math.abs(c - cur), amount);
  if (!n) return;
  if (axis === 'y') { if (!collides(st, pl, pl.x, pl.y + n)) pl.y += n; }
  else if (!collides(st, pl, pl.x + n, pl.y)) pl.x += n;
}
const FIXED = 1 / 60; // 固定時間刻み(通常対戦・自動対戦・将来のオンラインで共通)
// 1刻み進める。inputs[i] = { mx, my, place, lane }
function step(st, inputs, dt) {
  if (st.ended || !st.started) return;
  st.t += dt; st.timeLeft -= dt; st.frame++;
  advanceAudienceClock(st, dt);
  chargeSkills(st);
  if(st.practice)practiceStep(st);
  // 処理順を毎回ずらして、先に処理される側の有利を無くす(1対1では [0,1] と [1,0] の交代で従来と同じ)
  const np = st.players.length, k0 = (st.frame + 1) % np, order = st.players.map((_, j) => (k0 + j) % np);
  const kicks = [], fireActions=[]; // v0.17 この刻みに蹴る花火の候補
  for (const k of order) {
    const pl = st.players[k], ox = pl.x, oy = pl.y;
    const lg = pl.log;
    const parryBlocked = isGhost(pl) || pl.stun > 0;
    const fireBlocked = parryBlocked || placeLock(st,pl)>0;
    const returned=isGhost(pl)&&st.timeLeft>0&&st.t<st.rules.time&&st.audience.elapsed<st.rules.time&&st.t+1e-9>=pl.outUntil&&returnPlayer(st,pl);
    // 停止が終わった時点から、被弾の原因に応じた無敵(penInv)が始まる
    if (pl.stun > 0) { lg.stunT += dt; if (pl.penSrc) lg.skSelfStunT += dt; else if (pl.hitCause) lg['stun' + PEN_SUFFIX[pl.hitCause] + 'T'] += dt; pl.stun -= dt; if (pl.stun <= 0) { pl.stun = 0; pl.inv = pl.penInv; } }
    else if (pl.inv > 0 && !returned) { const k = Math.min(dt, pl.inv); lg.invT += k; lg.lockT += Math.min(k, placeLock(st, pl)); pl.inv = Math.max(0, pl.inv - dt); }
    if (pl.slow > 0) pl.slow = Math.max(0, pl.slow - dt);
    for (const k of ITEM_KINDS) if (pl.fx[k] > 0) { lg.itemT[k] += Math.min(dt, pl.fx[k]); pl.fx[k] -= dt; if (pl.fx[k] <= 1e-9) { pl.fx[k] = 0; st.events.push({ type: 'itemEnd', id: pl.id, kind: k }); } } // v0.17 効果の残り秒
    const inp = st.practice&&pl.id!==0 ? {} : inputs[pl.id] || {};
    const parrySerial=pl.parry.serial;
    parryInput(st, pl, inp.parry, parryBlocked);
    const auxActions=auxInput(st,pl,inp.aux,fireBlocked,parryBlocked);
    const releases=fireInput(st,pl,inp.fire,fireBlocked||pl.parry.serial!==parrySerial),rollRelease=releases.some(a=>a.kind==='roll');
    for(const action of releases)fireActions.push({pl,...action});
    for(const action of auxActions)fireActions.push({pl,...action});
    pl.moved = false; pl.skHalt = false; pl.pushing=null;
    if(isGhost(pl)){
      let mx=inp.mx||0,my=inp.my||0;const l=Math.hypot(mx,my);if(l>1){mx/=l;my/=l;}
      const sp=speedOf(st,pl)*dt;moveBy(st,pl,mx*sp,my*sp,sp);
      if(inp.lane){if(mx&&!my)nudgeLane(st,pl,'y',3*dt);else if(my&&!mx)nudgeLane(st,pl,'x',3*dt);}
      pl.moved=Math.hypot(pl.x-ox,pl.y-oy)>.001;if(mx||my){pl.face={x:mx,y:my};pl.dir4=nextDir4(pl.dir4,pl.face);}
      pl.vx=(pl.x-ox)/dt;pl.vy=(pl.y-oy)/dt;continue;
    }
    if (inp.skill && pl.skill) { const r = useSkill(st, pl); if (r && r.halt) { pl.vx = pl.vy = 0; pl.skHalt = true; continue; } }
    if (pl.parry.slide) {
      if (inp.place && pl.stun <= 0) tryPlace(st, pl);
      // 後退の距離を保つため通常の移動を重ねない。向きの入力とパリィは受け付ける。
      if (pl.stun <= 0 && (inp.mx || inp.my)) { pl.face={x:inp.mx||0,y:inp.my||0};pl.dir4=nextDir4(pl.dir4,pl.face); }
      advanceParrySlide(st, pl, dt); continue;
    }
    if (pl.stun > 0) { pl.vx = pl.vy = 0; continue; }
    if (inp.place) tryPlace(st, pl);
    let mx = inp.mx || 0, my = inp.my || 0; const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
    let sp = 0; // この刻みに進める量(v0.17 キックの「進もうとした位置」にも使う)
    if (mx || my) {
      sp = speedOf(st, pl) * dt;
      const pushing=tryPushMove(st,pl,mx,my,dt,pl.parry.serial!==parrySerial);
      if(!pushing)moveBy(st, pl, mx * sp, my * sp, sp);
      if (inp.lane&&!pushing) { if (mx && !my) nudgeLane(st, pl, 'y', 3 * dt); else if (my && !mx) nudgeLane(st, pl, 'x', 3 * dt); }
      pl.face = { x: mx, y: my };
    }
    if (fxOn(pl, 'kick')) { kickCheck(st, pl, mx, my, ox, oy, mx * sp, my * sp, kicks); } // v0.17 花火キック(蹴るのはこの刻みの全員が動いた後)
    const mv = Math.hypot(pl.x - ox, pl.y - oy);
    pl.moved = mv > 0.001;
    if (pl.moved || (activeFireHold(pl).armed||rollRelease)&&(mx||my)) pl.dir4 = nextDir4(pl.dir4, pl.face); // 構え／転がし解除時は壁際でも向きを変えられる
    lg.dist += mv; if (pl.inv > 0) lg.invDist += mv;
    pl.vx = (pl.x - ox) / dt; pl.vy = (pl.y - oy) / dt;
  }
  for(const {pl,kind,distance,remote} of fireActions)if(pl.stun<=0&&!isGhost(pl)&&(!remote||remote===pl.remote)){if(kind==='roll')tryRoll(st,pl,distance,!!remote);else tryPlace(st,pl,!!remote);}
  remoteStep(st);
  if (kicks.length) resolveKicks(st, kicks); // v0.17
  rollStep(st,dt);
  if (itemsOn(st)) itemStep(st); // v0.17 アイテムを取る・消える・時間で出る
  for (const f of st.fws) f.t += dt;
  // 弾ける花火:導火線が尽きた、または連鎖の予定時刻になった。同じ刻みに弾ける花火どうしは連鎖させず「同時爆破」として扱う
  const due = f => (f.remote?st.t>=f.deadline-1e-9:f.t>=f.fuse) || st.t >= f.chainAt - 1e-9 || f.det;
  const done = st.fws.filter(due); st.fws = st.fws.filter(f => !due(f));
  const audienceRewards = audienceBursts(st, done);
  done.forEach(f => burst(st, f));
  resolveBreaks(st); // v0.16 壊せる物
  resolveHits(st);
  for (const pl of st.players) if (pl.parry.at !== null && st.t - pl.parry.at >= PARRY_RULE.windowSec - 1e-9) finishParry(st, pl, false, pl.parry.at + PARRY_RULE.windowSec);
  if (st.audience && (st.audience.hits.length || audienceRewards.length || st.audience.defeats.length || st.audience.parries.length || st.audience.downs.length)) awardFans(st, audienceRewards);
  { const c = st.players.map(() => 0); for (const f of st.fws) c[f.owner]++; // 同時に出ている花火の数(検証用の記録)
    for (const pl of st.players) { const k = Math.min(5, c[pl.id]); pl.log.conc[k] += dt; if (k > pl.log.maxConc) pl.log.maxConc = k; } }
  // 終わった物理連鎖の記録を消す(観客報酬の記録はaudienceBurstsで別管理)
  if (st.chains.size) for (const id of [...st.chains.keys()]) if (!st.fws.some(f => f.chain === id)) st.chains.delete(id);
  if (st.timeLeft <= 0) {
    // 時間切れ:未起爆の花火は消す。終了前の実起爆数による観客精算は既に完了している。
    st.timeLeft = 0;
    for (const f of st.fws) st.events.push({ type: 'fizzle', x: f.cx + .5, y: f.cy + .5 });
    st.unburst = st.fws.filter(f => f.owner === 0).length; st.fws = [];
    for (const pl of st.players) {pl.parry = newParry();pl.fire=newFire();pl.pushing=null;dropRemote(pl);}
    if (st.audience) grantSpecialAwards(st); // 特別賞は終了の精算の最後に足してから勝敗を決める
    st.ended = true; st.outcome = audienceResult(st); st.events.push({ type: 'end' });
  }
}

// ===== 経路探索(人のC操作とCPUで共用) =====
function bfs(st, pl, sx, sy, avoid) {
  const N = st.N, dist = new Int16Array(N * N).fill(-1), prev = new Int16Array(N * N).fill(-1), q = [sy * N + sx];
  dist[sy * N + sx] = 0;
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % N, y = (i / N) | 0;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const ni = ny * N + nx; if (dist[ni] !== -1 || blockCell(st, pl, nx, ny) || (avoid && avoid(ni))) continue;
      dist[ni] = dist[i] + 1; prev[ni] = i; q.push(ni);
    }
  }
  return { dist, prev, start: sy * N + sx };
}
function pathTo(st, g, ti) {
  if (g.dist[ti] < 0) return null;
  const N = st.N, path = []; let c = ti;
  while (c !== g.start) { path.unshift({ x: c % N + .5, y: ((c / N) | 0) + .5 }); c = g.prev[c]; }
  return path;
}
function follow(pl, path) {
  while (path.length && Math.hypot(path[0].x - pl.x, path[0].y - pl.y) < 0.08) path.shift();
  if (!path.length) return { mx: 0, my: 0 };
  const dx = path[0].x - pl.x, dy = path[0].y - pl.y, d = Math.hypot(dx, dy);
  const k = d < 0.15 ? Math.max(0.3, d / 0.15) : 1;
  return { mx: dx / d * k, my: dy / d * k };
}

// ===== 4. CPU =====
/* CPU の構成(2026-12-19 CPU-3 で整理。挙動は 4aaa649 と同じ:tests/cpu_bench の指紋で確認)
   ゲームコアは js/core.js の1ファイルのまま(LAB・cpu_bench の Worker、新旧比較の git show、公開用の書き出しが1ファイルを前提にするため)。
   4-1 経路探索(共通)      :dijkstra(移動時間・危険の時間窓を見る最短路)・pathFrom・cellTime・inBlastWindow。bfs・pathTo・follow は上(人の C 操作と共用)
   4-2 危険予測(共通)      :dangerMap(マス → 弾けるまでの秒。連鎖で早まる分・転がる花火を含む)・chainForecast・padDanger・rollingDanger
   4-3 難易度と共通判断    :LEVELS・CPU_FIX(どの値を現行の判断が読むかは各説明に書いた)
   4-4 性格                :CPU_STYLE_BASE・CPU_STYLES・resolveStyle
   4-5 評価の定数・補助    :ITEM_CPU・charItemPref・pendObjDmg
   4-6 CPU 本体(class CPU):行動実行(input → input0 → senseDanger → reactToDanger → seek → placeAtGoal / reviewGoal)、目標選び(chooseAudience)、
                             行動評価(audienceForecast・audienceValue)、危険予測と逃げ(escapeFrom・flee・fleeCheck)、性格の認識と固有の行動、旧評価の互換部品
   戦術を足すときの入口(提案。CPU-3 では足していない):置く場所の評価の項目は audienceValue(性格ごとの加点は styleHitValue)、
     置く以外の行動(パリィ・転がし・押し込みなど)は seek の中で out に指示を足す、予測の部品は dangerMap・chainForecast・audienceForecast・trapCount を再利用する。
   乱数:行動を選ぶ this.rng と道だけを探し直す this.prng を分けている。呼ぶ順番を変えると試合結果が変わる(cpu_bench の指紋で分かる) */
// ----- 4-1 経路探索(移動時間で測る。CPU 共通) -----
// 1マス進むのにかかる秒数(速度・遅くなる効果・アイテムで決まる。i は旧:床の種類で変わっていたときの引数で、使わない)
function cellTime(st, pl, i, aware = true) { return 1 / (pl.perf.speed * (aware && pl.slow > 0 ? .5 : 1) * itemSpeedMul(pl)); }
// そのマスにいる間(到着t〜t+0.5秒)に花火が弾けるなら通らない
const inBlastWindow = (d, t) => d !== Infinity && d > t - 0.2 && d < t + 0.5;
// 移動時間で測る最短経路(ダイクストラ法)。t0は出発時刻のずれ(設置後の逃走計算用)
// 距離はFloat64Arrayで持つ(v0.10で修正)。Float32Arrayだと書き込みで丸められ、取り出した時刻 t(64bit) が T[i](32bit) より大きく見えて
// 「古い候補」として捨てられ、そのマスから先へ広がらなかった(v0.9以前は24×24の空き盤面でも到達できるマスが約15%)
// cost(v0.21):マスごとに足す秒(負けず嫌い型が同じ場所での被弾を避ける遠回り)。null なら従来と同じ
function dijkstra(st, pl, si, danger, t0 = 0, extra = null, aware = true, rng = null, cost = null) {
  const N = st.N, T = new Float64Array(N * N).fill(Infinity), prev = new Int32Array(N * N).fill(-1), heap = [];
  const push = (t, i) => { heap.push([t, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  T[si] = 0; push(0, si);
  const D = [[1,0],[-1,0],[0,1],[0,-1]], rot = rng ? (rng() * 4) | 0 : 0; // 同じ時間の道の選び方が方向で偏らないように
  const dirs = [0, 1, 2, 3].map(k => D[(k + rot) % 4]);
  while (heap.length) {
    const [t, i] = pop(); if (t > T[i]) continue;
    const x = i % N, y = (i / N) | 0;
    for (const [dx, dy] of dirs) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const ni = ny * N + nx; if (blockCell(st, pl, nx, ny)) continue;
      let nt = t + (cellTime(st, pl, i, aware) + cellTime(st, pl, ni, aware)) / 2;
      if (cost) nt += cost[ni];
      if (nt >= T[ni]) continue;
      if (danger && inBlastWindow(danger[ni], t0 + nt)) continue;
      if (extra && inBlastWindow(extra.at, t0 + nt) && extra.set.has(ni)) continue;
      T[ni] = nt; prev[ni] = i; push(nt, ni);
    }
  }
  return { T, prev, start: si };
}
function pathFrom(st, g, ti) {
  if (g.T[ti] === Infinity) return null;
  const N = st.N, path = []; let c = ti;
  while (c !== g.start) { path.unshift({ x: c % N + .5, y: ((c / N) | 0) + .5 }); c = g.prev[c]; }
  return path;
}
// ----- 4-2 危険予測(CPU 共通) -----
// 相手の花火の範囲の周り pad マスも危険と見る(慎重型など)。自分の花火には広げない(広げると自分の花火から逃げ切れなくなるため)
function padDanger(st, d, pad, id) {
  if (!pad) return d;
  const N = st.N, R = st.rules; let cur = new Float64Array(N * N).fill(Infinity);
  const list = chainMode(st) !== 'off' ? chainForecast(st) : st.fws.map(f => ({ owner: f.owner, cells: f.cells, T: fwRemain(st, f) }));
  fillDanger(cur, list.filter(e => e.owner !== id), id, R);
  for (let k = 0; k < pad; k++) {
    const nx = Float64Array.from(cur);
    for (let i = 0; i < N * N; i++) {
      const v = cur[i]; if (v === Infinity) continue; const x = i % N, y = (i / N) | 0;
      if (x > 0 && v < nx[i - 1]) nx[i - 1] = v; if (x < N - 1 && v < nx[i + 1]) nx[i + 1] = v;
      if (y > 0 && v < nx[i - N]) nx[i - N] = v; if (y < N - 1 && v < nx[i + N]) nx[i + N] = v;
    }
    cur = nx;
  }
  const out = Float64Array.from(d); for (let i = 0; i < N * N; i++) if (cur[i] < out[i]) out[i] = cur[i];
  return out;
}
// 連鎖を考えた「各花火が実際に弾けるまでの秒」の予測。extra=置く予定の仮の花火 { owner, cx, cy, set, cells, T }
// 連鎖の予定が入っている花火(sched)はそれ以上早まらない。連鎖なしの設定では各花火の残り時間そのまま
function chainForecast(st, extra) {
  const list = st.fws.map(f => ({ owner: f.owner, cx: f.cx, cy: f.cy, set: f.set, cells: f.cells, T: fwRemain(st, f), sched: f.chainAt !== Infinity }));
  if (extra) list.push(extra);
  const mode = chainMode(st);
  if (mode !== 'off') for (let changed = true; changed;) {
    changed = false;
    for (const a of list) for (const b of list) {
      if (a === b || b.sched || !chainsTo(st, mode, a.owner, a.set, b)) continue;
      if (b.placeAt !== undefined && a.T < b.placeAt) continue; // 置く前に弾けた花火は、仮の花火を誘爆できない
      const t = a.T + C.CHAIN; if (t < b.T - 1e-6) { b.T = t; changed = true; }
    }
  }
  return list;
}
function fillDanger(d, list, id, R) {
  for (const e of list) {
    const hurts = e.owner === id ? R.selfHit === 'stun' || R.selfHit === 'slow' : R.hit !== 'none';
    if (!hurts) continue;
    for (const c of e.cells) if (e.T < d[c.i]) d[c.i] = e.T;
  }
}
function dangerMap(st, id) {
  const d = new Float64Array(st.N * st.N).fill(Infinity), R = st.rules;
  if (chainMode(st) !== 'off') { fillDanger(d, chainForecast(st), id, R); return rollingDanger(st,id,d); } // 連鎖で早まる爆破も危険として見る
  for (const f of st.fws) {
    const hurts = f.owner === id ? R.selfHit === 'stun' || R.selfHit === 'slow' : R.hit !== 'none';
    if (!hurts) continue;
    const rem = f.fuse - f.t; for (const c of f.cells) if (rem < d[c.i]) d[c.i] = rem;
  }
  return rollingDanger(st,id,d);
}
// 試作Eの暫定危険判定。導火線内に到達できる位置の爆風を保守的に見る。CPUの重み・戦術は変えない。
function rollingDanger(st,id,d){
  for(const f of st.fws)if(f.roll){
    if(f.owner===id?!['stun','slow'].includes(st.rules.selfHit):st.rules.hit==='none')continue;
    const r=f.roll,rem=Math.max(0,fwRemain(st,f)),steps=Math.floor(r.progress+Math.min(rem*r.speed,r.remaining)+.5);
    for(let n=0;n<=Math.min(st.N,steps);n++){
      const cx=r.fromX+r.dx*n,cy=r.fromY+r.dy*n;if(n&&rollBlocked(st,f,cx,cy))break;
      let at=rem;
      if(chainMode(st)!=='off')for(const g of st.fws)if(g!==f&&chainsTo(st,chainMode(st),g.owner,g.set,{cx,cy,owner:f.owner}))at=Math.min(at,Math.max(0,fwRemain(st,g))+C.CHAIN);
      for(const c of blastCells(st,cx,cy,f.R))if(at<d[c.i])d[c.i]=at;
    }
  }
  return d;
}
// ----- 4-3 難易度と共通判断の切り替え -----
/* 難易度(4段階)。強さの違いは性能ではなく判断の質で付ける(v0.30 再設計。値は CPU-3 で変えていない)。
   現行の判断が読む値:think(見直しの間隔・秒)・timeW(移動時間の重み。性格なしのとき)・jitter(候補の点数のブレ)・flee(足元が危険なとき逃げる確率)・
     escape(置く前に逃げ道を確かめる確率)・margin(逃げの余裕・秒)・aware(遅くなる効果を道の時間に入れる)・hesitate(立ち止まる確率。いまは全段階0)・
     fix(共通判断の切り替え。CPU_FIX を参照)
   現行の判断が読まない値(旧塗装評価の資産・未接続の値として保全。CPU-3 時点):enemyW・enemyLate(旧評価の enemyW() だけが読む)・hitBonus・minVal・
     tauAdd・rate・pickPow・enemyLateFloor。pickPow は「上位集中」として説明されていたが、どこからも読まれていない(既存の不具合候補として報告)
   weak (EASY)・normal (NORMAL):ブレが大きく、逃げ確認も甘い / strong (HARD):正確な評価・確実な安全確認 / master (MASTER):高頻度の見直し・逃げ先の位置取り(escPos 'pos') */
const LEVELS = {
  weak:   { think: 1.0,  timeW: 2.5, jitter: 38,  enemyW: 1.0, enemyLate: 1.0, hitBonus: 0, flee: 0.50, minVal: 2, escape: 0.30, margin: 0.15, aware: true, hesitate: 0, tauAdd: 3.5, fix: { escPos: 'nearest' } },
  normal: { think: 0.65, timeW: 6.0, jitter: 16,  enemyW: 1.2, enemyLate: 1.2, hitBonus: 0, flee: 0.88, minVal: 4, escape: 0.78, margin: 0.25, aware: true, hesitate: 0, tauAdd: 1.2, fix: { escPos: 'nearest' } },
  strong: { think: 0.20, timeW: 7.5, jitter: 0.5, enemyW: 1.2, enemyLate: 2.0, hitBonus: 5, flee: 1.00, minVal: 5, escape: 1.00, margin: 0.30, aware: true, hesitate: 0, rate: 0.8, fix: { escPos: 'nearest' } },
  master: { think: 0.15, timeW: 7.5, jitter: 0,   enemyW: 1.2, enemyLate: 2.0, hitBonus: 5, flee: 1.00, minVal: 5, escape: 1.00, margin: 0.30, aware: true, hesitate: 0, rate: 0.8, pickPow: 8.0, enemyLateFloor: 1.35, fix: { escPos: 'pos', posW: 0.45 } },
};
/* ===== 4c. v0.27 CPU共通判断処理の改善(全CPU共通。キャラの思考・難易度の値は変えない) =====
   A escBound  :逃げ切り判定を「安全なマスの境目に入る秒」で測る(当たり判定はプレイヤーの中心がいるマスで決まるため)。
                 範囲から最後に出るマスの境目まで(出た後に範囲へ戻る道なら、最後に出るところ)。安全の余裕(難易度+思考の margin)は変えない
   B escPos    :逃げ先の選び方。'nearest'=v0.26 まで(いちばん早く着ける安全なマス)
                 'nearest' 以外(現行は master の 'pos')=間に合う安全なマスの中から「着く秒 ＋ 0.02 × いちばん近い敵までの距離」が小さいマスを選ぶ(escScorer)。
                 間に合う候補が無いときは v0.26 と同じ(いちばん早いマス)。
                 posW・posR・posHome(旧:周りの塗れるマスの割合で選ぶ方式の値)と 'cells'・'stay'・'noHome' の区別は、陣取りの廃止で読まれていない(値は保全)
   C pauseStuck:迷って立ち止まっている間(hesitate)は「動けない」と数えない(目標を捨てて選び直さない)。hesitate の値は変えない
   検証用:new CPU(…, { fix }) か #lab の entries の fix で一部を切れる。fix:'v26' は A・B・C をすべて v0.26 の処理にする */
const CPU_FIX = Object.freeze({ escBound: true, escPos: 'pos', pauseStuck: true, posW: 0.6, posR: 2, posHome: 0.3 });
const CPU_FIX_V26 = Object.freeze({ ...CPU_FIX, escBound: false, escPos: 'nearest', pauseStuck: false });
function resolveFix(f) { return f === 'v26' ? CPU_FIX_V26 : f && typeof f === 'object' ? { ...CPU_FIX, ...f } : CPU_FIX; }
// ----- 4-4 性格(行動パターン) -----
/* 性格(行動パターン)。CPU_STYLE_BASE の上に CPU_STYLES の値を重ねて this.S を作る(resolveStyle)。値は CPU-3 で変えていない。
   現行の判断が読む値:wTime・wHit・hitLook・wChain(評価)/ escape・flee・margin・pad・slack・safeFlee・ignoreDanger・riskK(危険と逃げ)/
     itemMul・itemTimeW(アイテム)/ innocent・atkR・atkHit(天真爛漫型)/ revT・revHit・spotN・spotR・spotMem・spotCost・behindGap(負けず嫌い型)/
     commit・commitKeep・commitReroute・commitMaxT・banT(合理達成型)/ misRate・misDur(大胆挑戦型)。label・group・note は LAB・DEBUG の表示に使う
   現行の判断が読まない値(旧塗装評価の資産。LAB の条件や旧世代テストが書き換えるので保全):mode・tau・wEmpty・wEnemy・wEnemyLate・wNear・nearR・
     minVal・wTrap・pick・bigFrom・bigW・riskMinV・hitPaintMin・wRetake・retakeMem・behindEnemyMul・atkNear・atkTrap、revR・revNear・revTrap(旧評価の revValue だけが読む)
   legacy:true の見直し案(legacyT15 など)は既存CPU(this.S = null)で動き、timeMul だけを移動時間の重みに掛ける */
const CPU_STYLE_BASE = { label: '', mode: 'linear', wTime: 6, tau: 0.8, wEmpty: 1, wEnemy: 1.2, wEnemyLate: 1, wHit: 0, hitLook: 1.2, wNear: 0, nearR: 4, wChain: 0,
  minVal: 4, escape: true, margin: 0, pad: 0, riskK: Infinity, flee: true, ignoreDanger: false, slack: 0, safeFlee: false, wTrap: 0,
  innocent: false, atkR: 5, atkHit: 30, atkTrap: 30, atkNear: 3, pick: null,
  // v0.21(説明は上)
  bigFrom: 0, bigW: 0, riskMinV: 0, itemMul: 1, itemTimeW: 1, misRate: 0, misDur: 0.3, hitPaintMin: 0,
  commit: false, commitKeep: 0.5, commitReroute: 2, commitMaxT: 8, banT: 5,
  wRetake: 0, retakeMem: 20, revT: 0, revR: 6, revHit: 20, revTrap: 20, revNear: 4, spotN: 0, spotR: 1, spotMem: 30, spotCost: 0.6,
  behindGap: 0, behindEnemyMul: 1 };
const CPU_STYLES = {
  // --- 行動パターン(製品版でも使う想定) ---
  cautious:  { label: '慎重型', group: 'パターン', note: '逃げの余裕を大きく取り、花火の周り1マスも危険と見て、安全な道を優先する',
               wTime: 6, wEnemy: 1.0, margin: 0.15, pad: 1, wNear: -1.5, minVal: 5, safeFlee: true },
  territory: { label: '支持獲得重視型', group: 'パターン', note: 'ファン獲得見込みと移動時間を比べる。逃げの余裕は小さく、得が大きければ自爆も受け入れる',
               mode: 'rate', tau: 0.6, wEnemy: 1.1, margin: -0.2, riskK: 0.7, minVal: 3 },
  balance:   { label: 'バランス型', group: 'パターン', note: 'ファン獲得見込みと移動時間を比べる。大きな利益のある候補だけ設置リスクを許容する',
               mode: 'rate', tau: 0.8, wEnemy: 1.2, wEnemyLate: 1.5, wHit: 3, riskK: 2 },
  invader:   { label: '接近攻撃型', group: 'パターン', note: '相手への接近とHITによる支持獲得を狙う',
               wTime: 5, wEmpty: 0.6, wEnemy: 2.5, wEnemyLate: 1.2, minVal: 4 },
  harass:    { label: '妨害特化型', group: 'パターン', note: '相手を巻き込む場所と、相手の近くを好む。相手の動きを長めに先読みする',
               wTime: 5, wEnemy: 1.5, wHit: 10, hitLook: 1.6, wNear: 2, nearR: 5, wTrap: 20, minVal: 3, slack: 1.0 },
  chain:     { label: '連鎖特化型', group: 'パターン', note: '出ている花火とつながる場所に置き、複数の花火の連鎖を狙う',
               wTime: 5, wChain: 10, minVal: 3, slack: 1.0 },
  // --- 既存CPUの移動時間の重みの見直し案(既存CPUと同じ判断で、移動時間の重みだけ timeMul 倍。強いCPUは1秒あたり評価の tau を 1/timeMul 倍) ---
  // 従来の設定(既存CPU)は LEVELS のまま残してあり、style 省略で使われる
  legacyT15: { label: '既存(移動時間×1.5)', group: '既存の見直し案', legacy: true, timeMul: 1.5 },
  legacyT2:  { label: '既存(移動時間×2)', group: '既存の見直し案', legacy: true, timeMul: 2 },
  legacyT3:  { label: '既存(移動時間×3)', group: '既存の見直し案', legacy: true, timeMul: 3 },
  // --- 検証用 ---
  reckless:  { label: '被弾無視型', group: '検証用', note: '花火の危険をまったく見ない。逃げず、逃げ道も調べない',
               mode: 'rate', tau: 0.6, escape: false, flee: false, ignoreDanger: true, minVal: 3 },
  // --- v0.15 キャラの性格(通常対戦でキャラに割り当てる。被弾無視型がもと) ---
  innocent:  { label: '天真爛漫型', group: 'パターン', note: '被弾を気にしない。近く(5マス)に敵がいれば敵を巻き込む場所を狙い、いなければ被弾無視型の上位5か所から確率で選ぶ',
               mode: 'rate', tau: 0.6, escape: false, flee: false, ignoreDanger: true, minVal: 3,
               innocent: true, atkR: 5, atkHit: 30, atkTrap: 30, atkNear: 3, pick: [0.40, 0.25, 0.15, 0.10, 0.10] },
  // --- v0.21 キャラの性格(通常対戦でキャラに割り当てる。値はすべて暫定。勝率での調整はしていない) ---
  bold:       { label: '大胆挑戦型', group: 'パターン', note: '大きな攻撃機会・連鎖を狙う。得が大きければ逃げ切れない場所にも置く。アイテムを積極的に取る。被弾しても慎重にならない。ときどき歩く向きを間違える',
                mode: 'rate', tau: 0.8, wEnemy: 1.3, minVal: 10, bigFrom: 14, bigW: 1.5, wChain: 6, slack: 1.0,
                riskK: 1.0, riskMinV: 14, margin: -0.1, itemMul: 2.0, misRate: 0.06, misDur: 0.3 },
  unyielding: { label: '負けず嫌い型', group: 'パターン', note: 'バランス型がもと。自分を被弾させた敵を狙う。同じ場所で何度も被弾したら別の道を通る',
                mode: 'rate', tau: 0.8, wEnemy: 1.2, wEnemyLate: 1.5, wHit: 3, riskK: 2,
                wRetake: 1.5, retakeMem: 20, revT: 15, revR: 6, revHit: 20, revTrap: 20, revNear: 4,
                spotN: 2, spotR: 1, spotMem: 30, spotCost: 0.6, behindGap: 5, behindEnemyMul: 2.0 },
  rational:   { label: '合理達成型', group: 'パターン', note: 'ファン獲得の見込みと移動時間から効率の良い目標を選び、決めた目標は簡単に変えない。逃げの余裕を大きく取る。支持獲得に得なときに敵を狙う。道が塞がれたら迂回する',
                mode: 'rate', tau: 0.8, wEnemy: 1.2, wEnemyLate: 1.3, margin: 0.15, safeFlee: true, wNear: -1, nearR: 4,
                wHit: 4, wTrap: 8, hitPaintMin: 6, itemTimeW: 1.3,
                commit: true, commitKeep: 0.5, commitReroute: 2, commitMaxT: 8, banT: 5 },
  // --- 評価方式の比較用(基準=バランスに近い直線評価から、1つの観点だけを強める) ---
  evalGain:   { label: '評価:ファン獲得重視', group: '評価方式', wTime: 1 },
  evalTime:   { label: '評価:移動時間重視', group: '評価方式', wTime: 14 },
  evalRate:   { label: '評価:単位時間効率重視', group: '評価方式', mode: 'rate', tau: 0.8 },
  evalEnemy:  { label: '評価:支持移動評価', group: '評価方式', wEmpty: 0.8, wEnemy: 3 },
  evalSafe:   { label: '評価:被弾回避重視', group: '評価方式', margin: 0.15, pad: 1, wNear: -2, safeFlee: true },
  evalAttack: { label: '評価:相手への攻撃重視', group: '評価方式', wHit: 12, wNear: 1.5, wTrap: 20, slack: 1.0 },
  evalChain:  { label: '評価:花火の連鎖重視', group: '評価方式', wChain: 8, slack: 1.0 },
};
// パターン名または重みのオブジェクト({ base:'balance', wHit:5 } のように一部だけ変えてもよい)から、使う重みを作る。null=既存CPU
function resolveStyle(style) {
  if (!style || style === 'legacy') return null;
  if ((typeof style === 'string' ? CPU_STYLES[style] || {} : style).legacy) return null; // 既存CPUの見直し案は既存の判断を使う
  if (typeof style === 'string') { if (!CPU_STYLES[style]) throw new Error('行動パターンが無い:' + style); return { ...CPU_STYLE_BASE, ...CPU_STYLES[style], key: style }; }
  const base = style.base && CPU_STYLES[style.base] ? CPU_STYLES[style.base] : {};
  return { ...CPU_STYLE_BASE, ...base, ...style, key: style.key || 'custom' };
}
// ----- 4-5 評価で使う定数・補助 -----
/* v0.17 CPU のアイテムの取り方(全CPU共通・効率重視)
   取る前は種類が分からないので、取れる種類の「見込みの得」(value。旧:塗れるマス数に直した値)を出現の重みで平均し、取りに行く価値 V とする。
   取りに行く道のりの秒 t の損を t × rate と見て(現行の rate は固定の minRate。旧:この試合の1秒あたりの塗り)、
   V − t × rate > 0 のときだけ取りに行く(いちばん得の大きいアイテム)。消えるまでに着けないアイテムは見ない。
   value は効果が持続秒いっぱい効いたときの見込み(調整用の定数)。すでに効いている種類は残り秒の分だけ得を減らす。
   ミニマップは画面だけの効果なので 0(CPU の考える力は変えない)。
   キャラごとの好み:CHARACTERS の itemPref:{ 種類: 倍率 }(省略は1)を見込みに掛ける(いまは どのキャラも設定なし) */
const ITEM_CPU = { value: { speed: 9, radius: 10, barrier: 3, minimap: 0, pushSpeed: 9, remote: 0 }, minRate: 1.5 };
const charItemPref = (pl, k) => { const c = CHARACTERS.find(c => c.id === pl.char); return c && c.itemPref && c.itemPref[k] != null ? c.itemPref[k] : 1; };
// v0.16 出ている花火が当たる予定の回数(壊せる物のマス → 回数)。同じ刻み・同じ花火の数のあいだは作り直さない
function pendObjDmg(st) {
  const c = st._pod; if (c && c.frame === st.frame && c.n === st.fws.length && c.tv === st.terrainVer) return c.map;
  const map = new Map(); for (const f of st.fws) for (const o of f.objs || NO_OBJ) map.set(o.i, (map.get(o.i) || 0) + 1);
  st._pod = { frame: st.frame, n: st.fws.length, tv: st.terrainVer, map }; return map;
}
// ----- 4-6 CPU 本体 -----
class CPU {
  // opts.useInv(v0.10・検証用の切り替え):無敵の残り時間内に弾ける花火を危険と見ない。既定はオフ(通常対戦は従来どおり)
  // opts.style(v0.10):行動パターン(CPU_STYLES の名前か重みのオブジェクト)。省略=既存CPU
  constructor(id, level, seed, opts = {}) {
    this.id = id; this.L = LEVELS[level]; this.useInv = !!opts.useInv; this.S = resolveStyle(opts.style); this.fix = opts.fix !== undefined ? resolveFix(opts.fix) : resolveFix(this.L.fix); // v0.27 / v0.30
    const ls = typeof opts.style === 'string' ? CPU_STYLES[opts.style] : opts.style; this.timeMul = ls && ls.legacy ? ls.timeMul || 1 : 1; this.rng = rng32((seed || 1) * 7919 + id * 104729); // CPUごとに別の乱数
    this.path = []; this.goal = -1; this.think = 0; this.mode = 'seek'; this.stuck = 0; this.ignoreDanger = false; this.pause = 0; this.warpN = 0;
    this.atk = false; // v0.15 天真爛漫型の攻撃モード
    this.tv = 0; // v0.16 最後に見た地形の版(st.terrainVer)。変わったら見直しのときに選び直す
    this.itemGoal = 0; // v0.17 取りに向かっているアイテムの番号(0=なし)
    // v0.23 道の管理:pathRef=いまの道(配列)、pathTv=その道を作ったときの地形の版。prng=道だけ探し直すときの乱数(行動を選ぶ乱数 rng は使わない)
    this.pathRef = null; this.pathTv = 0; this.prng = rng32((seed || 1) * 7919 + id * 104729 + 99991); this.fleeRef = null; this.fleeSig = -1;
    // v0.21 キャラの性格の記憶(使う思考だけが読み書きする。乱数は使わない)
    this.goalT0 = 0; this.reroutes = 0; this.ban = null; // 合理達成型:いまの目標を決めた時刻・迂回した回数・あきらめたマス { i, until }
    this.mis = 0; this.misD = null; // 大胆挑戦型:向きを間違えて歩く残り秒と向き
    this.seenHit = null; this.rev = null; this.hitLog = []; this.spotCostMap = null; this.avoid = null; this.behind = false; // 負けず嫌い型(behind は記録だけで判断には使わない。旧世代テストが読む)
  }

  // ---------- 行動実行:1刻みの入口と判断の流れ(全CPU共通) ----------
  // 1刻みの入口(通常対戦・DEBUG・LAB・cpu_bench が呼ぶ)。退場中・テレポート後の扱い → 判断(input0) → 技の使用 → 道を作った地形の版の記録
  input(st, dt) {
    const me = st.players[this.id];
    me.human=false; // LABのプレイヤー0もCPU。取得時抽選からリモコンを除外する。
    if(isGhost(me))return this.ghostInput(st,me);
    if(this.wasGhost){this.wasGhost=false;this.ghostPath=[];this.afterWarp(me);}
    if (me.warpN !== this.warpN) this.afterWarp(me); // v0.38 2-3A-2 テレポートで移ったら、着いた場所から判断し直す
    const out = this.input0(st, dt);
    this.skillChoice(st, me, out);
    if (this.path !== this.pathRef) { this.pathRef = this.path; this.pathTv = st.terrainVer; } return out; // v0.23 道を作り直したら、そのときの地形の版を覚える(同じ地形の変化で何度も探し直さないため)
  }
  // 技を使うか(out.skill)。v0.38 2-3A-2 満タンで使える。失敗が確定しているときだけ避ける(温存はしない)。CPU-4 新標準CPUが差し替える口
  skillChoice(st, me, out) {
    if (me.skill && skillReady(st, me)) { const d = SKILLS[me.skill.id]; if (!(d.willFail && d.willFail(st, me))) out.skill = true; }
  }
  // 退場中(HP 0)。攻撃判断をせず、隣の通行可能な床へ移動するだけの仮対応
  ghostInput(st, me) {
      this.wasGhost=true;
      if(st.ended)return {mx:0,my:0,place:false};
      if(!this.ghostPath?.length || !me.moved){
        const x=Math.floor(me.x),y=Math.floor(me.y),cells=[[x+1,y],[x-1,y],[x,y+1],[x,y-1]].filter(([a,b])=>!blockCell(st,me,a,b));
        const target=cells.length?cells[Math.floor(this.rng()*cells.length)]:null;
        this.ghostPath=target?[{x:target[0]+.5,y:target[1]+.5}]:[];
      }
      return {...follow(me,this.ghostPath),place:false};
  }
  /* 1刻みの判断(全CPU共通の流れ)。乱数(this.rng)を呼ぶ順番は分割前と同じ。
     認識(senseDanger) → 危険への反応(reactToDanger) → 目標の追跡・設置(seek) → 記録(logTime) → 移動(follow・向き違い misstep) */
  input0(st, dt) {
    const out = { mx: 0, my: 0, place: false }, me = st.players[this.id];
    if (st.ended || me.stun > 0) { this.path = []; this.mode = 'seek'; return out; }
    const ci = cellOf(st, me.x, me.y), danger = this.senseDanger(st);
    const slack = this.S ? this.S.slack : 0; // 連鎖を作るために、まだ時間のある危険なマスには留まってよい
    this.think -= dt; this.stuck = me.moved || me.skHalt || !this.path.length || (this.fix.pauseStuck && this.pause > 0 && this.mode === 'seek') ? 0 : this.stuck + dt; // v0.27 C:迷って立ち止まっている間は「動けない」と数えない
    const mine = st.fws.filter(f => f.owner === this.id).length;
    this.reactToDanger(st, danger, ci, slack);
    if (this.mode === 'seek') this.seek(st, out, danger, ci, mine, slack);
    this.logTime(me, dt);
    if (this.pause > 0 && this.mode === 'seek') { this.pause -= dt; return out; }
    const v = this.followPath(st, me, danger); out.mx = v.mx; out.my = v.my;
    if (this.S && this.S.misRate) this.misstep(st, out, dt); // v0.21 大胆挑戦型
    return out;
  }
  // 道に沿って動く向き。CPU-5a 新標準CPUが差し替える口(斜めの近道)。従来の思考は上下左右のマスをそのままたどる
  followPath(st, me, danger) { return follow(me, this.path); }
  // 認識:この刻みの危険の地図(マス → 弾けるまでの秒)。無敵の分を除き、性格の「危険を見ない」「周り pad マスも危険」を当てる
  senseDanger(st) {
    let danger = this.maskInv(st, dangerMap(st, this.id));
    if (this.S) { if (this.S.ignoreDanger) danger.fill(Infinity); else danger = padDanger(st, danger, this.S.pad, this.id); }
    return danger;
  }
  // 危険への反応:足元が危険なら逃げる(難易度の flee の確率。弱いCPUはときどき逃げ遅れる)。逃げている途中は逃げ道の安全を確かめる
  reactToDanger(st, danger, ci, slack) {
    if (danger[ci] !== Infinity && this.mode !== 'flee' && !this.ignoreDanger && !(slack && danger[ci] >= slack)) {
      if (this.rng() <= (this.S && !this.S.flee ? -1 : this.L.flee)) this.flee(st, danger); else this.ignoreDanger = true;
    }
    if (danger[ci] === Infinity) this.ignoreDanger = false;
    if (this.mode === 'flee' && (!this.path.length || this.stuck > 0.4)) { this.mode = 'seek'; this.think = 0; this.path = []; }
    if (this.mode === 'flee') this.fleeCheck(st, danger); // v0.23 逃げ道が危険になったら逃げ先を探し直す
  }
  /* 目標の追跡(mode 'seek')。着いたら置く(placeAtGoal)。置かなかった刻みは、目標がまだ有効かを決め(無効なら choose で選び直す)。
     目標は無効になるまで追い続ける(毎回選び直すと迷って動かなくなるため)。見直しは難易度の think 秒ごと(reviewGoal) */
  seek(st, out, danger, ci, mine, slack) {
    const me = st.players[this.id], S = this.S;
    const lock = placeLock(st, me); // v0.11 設置禁止:無敵が切れるまで置けない。目標に着いていたら、その場で待つ
    const canHere = mine < me.perf.maxFw && !fwAt(st, Math.floor(me.x), Math.floor(me.y)) && !lock;
    const arrived = this.goal === ci && !this.path.length, waiting = arrived && lock > 0 && this.goal >= 0;
    if (arrived && canHere) this.placeAtGoal(st, out, ci, danger);
    if (!out.place && this.chainEsc) { // 置いた直後(連鎖を狙うパターン):続けて置く場所を探し、無ければ逃げる
      const esc = this.chainEsc; this.chainEsc = null; this.choose(st, danger);
      if (this.goal < 0 && esc.length) { this.path = esc; this.mode = 'flee'; this.think = this.L.think; }
    }
    if (out.place) return;
    if (S && S.commit) this.commitReroute(st, danger, ci, arrived, waiting); // v0.21 合理達成型:動けないときは道だけ選び直す
    let invalid = !waiting && (arrived || this.stuck > 0.4 || !this.path.length);
    if (S && S.commit) invalid = this.commitGiveUp(st, invalid, arrived, waiting); // v0.21 合理達成型:着かない目標をあきらめる
    if (!invalid && this.think <= 0) invalid = this.reviewGoal(st, danger, mine, lock, slack);
    if (invalid) { this.stuck = 0; this.choose(st, danger); }
  }
  // 目標に着いて置ける:逃げ道を確かめて置く(逃げ確認は難易度の escape の確率)。逃げ道が無ければ、遅れても置く判断(lateOK)のときだけ置き、ほかは選び直す
  placeAtGoal(st, out, ci, danger) {
    const me = st.players[this.id];
    const esc = this.checkEscape() ? this.escapeFrom(st, ci, 0, danger, this.lateOK) : { path: [] };
    if (esc || this.lateOK) me.log.ai.goalHit++; // v0.21 記録:目標に着いて置いた
    if (esc) { this.placeAndGo(st, out, esc.path.length ? esc : null); }
    else if (this.lateOK) this.placeAndGo(st, out, null); // 逃げ道が無くても置く(直後に危険を察知して逃げる)
    else this.choose(st, danger);
  }
  // 見直し(think 秒ごと)。選び直すなら true
  reviewGoal(st, danger, mine, lock, slack) {
    const me = st.players[this.id]; let invalid = false;
    this.think = this.L.think;
    // v0.23 force:後の判断で上書きしない「選び直す」(v0.22 までは地形の変化・天真爛漫型の攻撃モードの true が、後の判断で上書きされていた)
    let force = false;
    const tvChanged = this.tv !== st.terrainVer; if (tvChanged) this.tv = st.terrainVer;
    // v0.23 地形が変わった(壊せる物が壊れた):目標は変えずに、いまの行き先への道だけ探し直す(アイテム・置く場所・敵へ近づく道。道を作った後に変わったときだけ)
    if (this.pathTv !== st.terrainVer && this.path.length) { this.pathTv = st.terrainVer; if (!this.repath(st, danger)) force = true; }
    // v0.15 天真爛漫型:見直しのときに近くに敵が来ていれば、攻撃モードに切り替えて目標を選び直す
    if (this.S && this.S.innocent && this.atkReview(st)) force = true;
    if (this.itemGoal) invalid = this.itemReview(st, tvChanged); // v0.17 アイテムを取りに向かう途中:そのアイテムが無くなったら選び直す
    else if (this.goal >= 0) invalid = this.goalInvalid(st, danger, mine, lock, slack);
    else invalid = mine < me.perf.maxFw; // 目標なし(敵へ近づく移動)の間は、置けるようになったら選び直す
    if (force) invalid = true; // v0.23
    if (!invalid) { let t = 0; for (const w of this.path) { const wi = cellOf(st, w.x, w.y); t += cellTime(st, me, wi); if (inBlastWindow(danger[wi], t)) { invalid = true; break; } } }
    return invalid;
  }
  // 置きに向かっている目標が無効になったか(危険になった・花火がある・置ける数が無い・点数が下がった)
  goalInvalid(st, danger, mine, lock, slack) {
    const me = st.players[this.id], N = st.N, gx = this.goal % N, gy = (this.goal / N) | 0;
    // 移動中の目標も、残り経路と設置禁止が終わる時刻で評価する（到着0秒扱いにしない）。
    let distance = 0, from = me; for (const w of this.path) { distance += Math.hypot(w.x-from.x,w.y-from.y); from=w; }
    const arrival = Math.max(lock, distance / speedOf(st,me));
    if (this.S && this.S.commit) return this.commitGoalInvalid(st, danger, mine, arrival, gx, gy);
    return (danger[this.goal] !== Infinity && !(slack && danger[this.goal] >= slack)) || !!fwAt(st, gx, gy) || mine >= me.perf.maxFw || this.value(st, this.goal, this.ownPending(st), arrival) < this.minVal();
  }
  // 検証用の記録:置きに向かう時間・逃げる時間・アイテムへ向かう時間・目標なしで動く時間(敵へ近づく移動。動きには使わない)
  logTime(me, dt) {
    if (this.mode === 'flee') me.log.fleeT += dt; else if (this.itemGoal) me.log.itemSeekT += dt; else if (this.goal >= 0) me.log.seekT += dt; else me.log.walkT += dt; // v0.17 アイテムを取りに向かった秒は walkT と別に数える
    if (this.atk) me.log.atkT += dt; // v0.15 攻撃モードの秒
  }
  placeAndGo(st, out, esc) {
    out.place = true; this.path = esc ? esc.path : []; this.mode = esc ? 'flee' : 'seek'; this.goal = -1; this.think = 0; this.itemGoal = 0;
    // 連鎖を狙うパターン:続けて置ける場所を次の刻みで探す(逃げ道は残しておき、見つからなければ使う)
    if (this.S && this.S.slack && esc) { this.chainEsc = esc.path; this.mode = 'seek'; this.path = []; }
  }
  goItem(st, g, ip) { this.goal = -1; this.itemGoal = ip.it.id; this.path = pathFrom(st, g, ip.it.i) || []; st.players[this.id].log.ai.itemGo++; }
  // v0.38 2-3A-2(独立レビューの指摘で直した)テレポートの後:前の場所で決めた道・目標・取りに行くアイテム・逃げ道(連鎖狙いの chainEsc を含む)・
  // 迷い・向き違いを捨てて、着いた場所から判断し直す。あきらめたマス(ban)は場所に結びつくので残す。乱数は使わない
  afterWarp(me) {
    this.warpN = me.warpN; this.path = []; this.mode = 'seek'; this.goal = -1; this.itemGoal = 0; this.chainEsc = null; this.lateOK = false;
    this.think = 0; this.stuck = 0; this.pause = 0; this.ignoreDanger = false; this.reroutes = 0; this.fleeRef = null; this.fleeSig = -1; this.mis = 0; this.misD = null;
  }

  // ---------- 目標選び(全CPU共通) ----------
  // 目標を選ぶ(記録 goalSet・goalChg を数える)。性格ありは chooseS(旧世代テストの差し替え口)、既存CPUは chooseAudience を直接呼ぶ。中身はどちらも chooseAudience
  choose(st, danger) {
    const g0 = this.goal, enRoute = g0 >= 0 && this.path.length > 0;
    if (this.S) this.chooseS(st, danger); else this.chooseAudience(st, danger);
    const A = st.players[this.id].log.ai;
    if (this.goal >= 0 && (this.goal !== g0 || !enRoute)) { A.goalSet++; this.goalT0 = st.t; this.reroutes = 0; }
    if (enRoute && this.goal !== g0) A.goalChg++;
  }
  // 性格ありの場所選び。中身は chooseAudience と同じ(innocent_test などが CPU.prototype.chooseS を差し替えて呼ばれた回数を数えるため、口として残す)
  chooseS(st, danger) { this.chooseAudience(st, danger); }
  /* 目標選び(全CPU共通)。アイテム → 置く場所の候補(audienceValue ÷ 移動時間 ＋ 難易度のブレ) → 上位10か所を逃げ道の順に確かめる
     → 置く利益が無ければ敵へ近づく安全な道。性格・難易度の差は重み(S.wTime・L.timeW・L.jitter)と逃げの判断で付ける */
  chooseAudience(st, danger) {
    const me = st.players[this.id], N = st.N, ci = cellOf(st, me.x, me.y), S = this.S, L = this.L;
    if (S) this.styleObserve(st);
    this.pause = this.rng() < L.hesitate ? .2 + this.rng() * .3 : 0;
    const g = dijkstra(st, me, ci, danger, 0, null, L.aware, this.rng, this.spotCostMap);
    this.itemGoal = 0;
    const ip = this.itemPlan(st, g); if (ip) { this.goItem(st, g, ip); return; }
    const full = st.fws.filter(f => f.owner === me.id).length >= me.perf.maxFw, lock = placeLock(st, me), cand = [];
    if (!full) for (let i = 0; i < N*N; i++) {
      const t = g.T[i]; if (!Number.isFinite(t) || fwAt(st,i%N,(i/N)|0) || (this.ban && st.t < this.ban.until && i === this.ban.i)) continue;
      if (danger[i] !== Infinity && danger[i] > t - .1) continue;
      const value = this.audienceValue(st, i, Math.max(t,lock)); if (value < this.minVal()) continue;
      cand.push({ i, value, score: value / (1 + t * (S ? S.wTime || 1 : (L.timeW || 1) * this.timeMul) * .3) + this.rng() * L.jitter * .05 });
    }
    cand.sort((a,b) => b.score-a.score);
    // 既に有効な攻撃・連鎖機会がある足元を優先し、動く敵の将来位置を追うだけの往復を防ぐ。
    const here = cand.findIndex(c => c.i === ci); if (here > 0) cand.unshift(cand.splice(here, 1)[0]);
    this.lateOK = false;
    for (const c of cand.slice(0,10)) {
      if (this.checkEscape() && !this.canEscape(st,c.i,Math.max(g.T[c.i],lock),danger)) { if (!this.riskOK(st,c.value)) continue; this.lateOK=true; }
      this.goal=c.i; this.path=pathFrom(st,g,c.i)||[]; this.logGoal(st,g,c.i); return;
    }
    this.goal=-1; this.path=this.approachPath(st,g,ci,danger);
  }
  // 置く利益がない間は、敵に近づく安全な経路を選ぶ。空き床を巡回して塗る処理はない。CPU-4 新標準CPUが差し替える口
  approachPath(st, g, ci, danger) {
    const me = st.players[this.id], N = st.N;
    const enemies=st.players.filter(p=>p.team!==me.team&&!isGhost(p)); let best=-1, score=Infinity;
    for(let i=0;i<N*N;i++) { const t=g.T[i]; if(!Number.isFinite(t)||i===ci||danger[i]!==Infinity) continue;
      const d=Math.min(...enemies.map(p=>Math.hypot(i%N+.5-p.x,((i/N)|0)+.5-p.y)));
      const sc=d+t*.3+this.rng()*.01; if(sc<score){score=sc;best=i;} }
    return best>=0?pathFrom(st,g,best)||[]:[];
  }
  // 目標を決めたときの記録(検証用。動きには使わない。乱数も使わない)。revGoal:仕返しの相手がいる間に決めた目標の数(v0.21)
  logGoal(st, g, i) { const lg = st.players[this.id].log; lg.goalN++; lg.goalDist += this.path.length; lg.goalT += g.T[i]; if (this.S && this.rev) lg.ai.revGoal++; }

  // ---------- 行動評価(全CPU共通):置く場所の点数・アイテム・見直しの基準 ----------
  // CPU専用の時刻予測。実際のstepと同じ更新刻み・導火線加算・補償時計で、得点可能かを見る。
  // 試合・花火・観客の状態は変更しない。幾何と誘爆の向き／所有者制限は既存chainForecastに委ねる。
  audienceForecast(st, i, arrive = 0) {
    const me = st.players[this.id], mode = chainMode(st), a = st.audience;
    let cache = this.audienceTiming;
    if (!cache || cache.st !== st || cache.frame !== st.frame || cache.time !== st.t || cache.left !== st.timeLeft || cache.elapsed !== a.elapsed || cache.mode !== mode ||
        cache.originals.length !== st.fws.length || cache.originals.some((v,k) => { const f=st.fws[k]; return v.f!==f || v.age!==f.t || v.fuse!==f.fuse || v.chainAt!==f.chainAt || v.set!==f.set || v.det!==f.det; })) {
      const clocks = [{ t:st.t, left:st.timeLeft, elapsed:a.elapsed, error:a.timeError }];
      const clock = n => {
        while (clocks.length <= n) { const p=clocks[clocks.length-1], y=FIXED-p.error, elapsed=p.elapsed+y;
          clocks.push({t:p.t+FIXED,left:p.left-FIXED,elapsed,error:(elapsed-p.elapsed)-y}); }
        return clocks[n];
      };
      const fuseTicks = (age,fuse) => { if (!Number.isFinite(fuse)) return Infinity; let n=0; do { age+=FIXED; n++; } while(age<fuse); return n; };
      const scheduledTick = at => { let n=Math.max(1,Math.ceil((at-st.t-1e-9)/FIXED)); while(clock(n).t<at-1e-9)n++; while(n>1&&clock(n-1).t>=at-1e-9)n--; return n; };
      const fs=st.fws.map(f=>({owner:f.owner,cx:f.cx,cy:f.cy,cells:f.cells,set:f.set,t:0,fuse:(f.det?1:fuseTicks(f.t,f.fuse))*FIXED,chainAt:f.chainAt===Infinity?Infinity:scheduledTick(f.chainAt)*FIXED}));
      const shadow={rules:st.rules,N:st.N,t:0,fws:fs};
      const scoreOpen = tick => { if (!Number.isFinite(tick) || st.ended || a.closed) return false; const c=clock(tick); return c.left>0 && c.t<st.rules.time && c.elapsed<st.rules.time; };
      cache=this.audienceTiming={st,frame:st.frame,time:st.t,left:st.timeLeft,elapsed:a.elapsed,mode,shadow,base:chainForecast(shadow),clock,scoreOpen,fuseTicks,plans:new Map(),
        originals:st.fws.map(f=>({f,age:f.t,fuse:f.fuse,chainAt:f.chainAt,set:f.set,det:f.det}))};
    }
    const placeTick=Math.max(1,Math.ceil(Math.max(0,arrive)/FIXED)), key=i+':'+placeTick+':'+me.perf.fuse+':'+radiusOf(me);
    if (cache.plans.has(key)) return cache.plans.get(key);
    const cells=blastCells(st,i%st.N,(i/st.N)|0), extra={owner:this.id,cx:i%st.N,cy:(i/st.N)|0,cells,set:new Set(cells.map(c=>c.i)),
      T:(placeTick+cache.fuseTicks(0,me.perf.fuse)-1)*FIXED,sched:false,placeAt:placeTick*FIXED};
    const list=chainForecast(cache.shadow,extra), burstTick=Math.round(extra.T/FIXED), canScore=cache.scoreOpen(burstTick);
    const links=canScore?list.slice(0,-1).filter((f,k)=>{
      // 置く刻みには残っていること。同じ刻みの設置は既設の起爆より前なので等時刻は許容する。
      if (Math.round(cache.base[k].T/FIXED)<placeTick || !cache.scoreOpen(Math.round(f.T/FIXED))) return false;
      const incoming=f.T<extra.T && chainsTo(st,mode,f.owner,f.set,extra);
      const outgoing=f.T>extra.T && cache.shadow.fws[k].chainAt===Infinity && chainsTo(st,mode,extra.owner,extra.set,f);
      return incoming || outgoing;
    }):[];
    const result={burstTick,canScore,links};cache.plans.set(key,result);return result;
  }
  /* 行動評価(全CPU共通):マス i に arrive 秒後に置いたときの点数。単位は「観客比率×1000」。性格・難易度の既存値は作り替えない。
     項目:① 敵への HIT 見込み(支持の移転量 × 当たる見込み。仲間は減点)と性格の加点(styleHitValue)
          ② 既存の花火との連鎖で一般観客から得る増分 ③ 壊せる物を壊す補助点。得点できない時刻に弾ける場所は 0 */
  audienceValue(st, i, arrive) {
    const me = st.players[this.id], N = st.N, x = i % N, y = (i / N) | 0, S = this.S;
    const prediction = this.audienceForecast(st, i, arrive); if (!prediction.canScore) return 0;
    const cells = blastCells(st, x, y, radiusOf(me));
    if (!this.cellSets) this.cellSets = new WeakMap();
    let set = this.cellSets.get(cells); if (!set) { set = new Set(cells.map(c => c.i)); this.cellSets.set(cells, set); }
    if (this.fanFrame !== st.frame || this.fanState !== st) {
      this.fanFrame = st.frame; this.fanState = st;
      // 加算型(2026-12-19):敵へのHITで自分に入る人数(HIT＋単独首位チームの選手なら首位HIT)。評価値は人数÷cpuUnit。味方・自分は0
      const sc = audienceScores(st).teams, top = Math.max(...sc), lead = sc.filter(v => v === top).length === 1 ? sc.indexOf(top) : -1;
      this.fanAdvantage = st.players.map(opp => opp.team === me.team ? 0 : (FAN_RULE.hit + (opp.team === lead ? FAN_RULE.lead : 0)) / FAN_RULE.cpuUnit);
    }
    const tb = prediction.burstTick * FIXED; let value = 0;
    for (const opp of st.players) value = this.hitValue(st, opp, set, tb, value);
    // 既存花火と接続する場合、最初の起点に自分が含まれる見込みの増分だけを加算する。
    const links = prediction.links;
    if (chainMode(st) !== 'off' && links.length) {
      const first = Math.min(...links.map(f => f.T)), roots = links.filter(f => Math.abs(f.T - first) < 1e-8);
      const owners = [...new Set(roots.map(f => f.owner))], mine = owners.includes(me.id) || first > tb;
      if (mine) { const n = links.length; value += (chainFans(n + 1) - chainFans(n)) / FAN_RULE.cpuUnit / (owners.includes(me.id) ? owners.length : 1) * (1 + (S && S.wChain || 0) / 10); } // 加算型:連鎖が1本増える分の人数
    }
    // 箱破壊は通路を開けるための補助点。空き床そのものには加点しない。
    value += this.objGain(st, x, y, radiusOf(me), this.ownPending(st)) * 2;
    return value;
  }
  // 相手 opp に当たる見込みの点数を value に足して返す(audienceValue の①。足す順番は分割前と同じ)。CPU-4 新標準CPUが差し替える口
  hitValue(st, opp, set, tb, value) {
    const me = st.players[this.id], N = st.N, S = this.S;
    if (opp.id === me.id || isGhost(opp) || opp.stun > 0 || opp.inv >= tb) return value;
    const look = Math.min(tb, S ? S.hitLook || .7 : .7);
    const px = Math.max(0, Math.min(N - .01, opp.x + opp.vx * look)), py = Math.max(0, Math.min(N - .01, opp.y + opp.vy * look));
    const probability = set.has(cellOf(st, px, py)) ? .65 : set.has(cellOf(st, opp.x, opp.y)) ? .4 : 0;
    if (opp.team === me.team) return value - 35 * probability;
    const advantage = this.fanAdvantage[opp.id];
    const bias = S ? 1 + Math.min(1, (S.wHit || 0) / 12) : 1;
    value += advantage * probability * bias; // 加算型:advantage は評価値(人数÷cpuUnit)そのもの
    return this.styleHitValue(value, opp, probability);
  }
  // 性格の HIT 加点(天真爛漫型の攻撃モード・負けず嫌い型の仕返し)。v に順に足して返す(足す順番は分割前と同じ)
  styleHitValue(v, opp, probability) {
    const S = this.S;
    if (S && S.innocent && this.atk) v += probability * (S.atkHit || 0);
    if (this.rev && this.rev.id === opp.id) v += probability * (S.revHit || 0);
    return v;
  }
  /* v0.16 花火を (x, y) に置いたとき、この爆発で壊れる壊せる物の数(audienceValue が通路を開ける補助点として ×2 で足す)。
     耐久力 − 出ている花火が当たる数 = 1 のものだけ(ほかの花火で壊れる予定のもの・まだ壊れないものは数えない)。仲間の花火が当たる予定のマスは数えない */
  objGain(st, x, y, R, ownPend) {
    const os = blastObjs(st, x, y, R); if (!os.length) return 0;
    const pd = pendObjDmg(st); let n = 0;
    for (const c of os) if (!ownPend.has(c.i) && st.obj[c.i] - (pd.get(c.i) || 0) === 1) n++;
    return n;
  }
  // 自分と仲間の花火が当たる予定のマス(壊せる物を含む)。objGain が「ほかの味方の花火で壊れる予定の物」を数えないために使う
  ownPending(st) { const s = new Set(), tm = st.players[this.id].team; for (const f of st.fws) if (st.players[f.owner].team === tm) { f.cells.forEach(c => s.add(c.i)); (f.objs || NO_OBJ).forEach(c => s.add(c.i)); } return s; } // v0.16 壊せる物のマスも
  // v0.17 取りに行くアイテム(説明は ITEM_CPU の上)。g:いまの位置からの移動時間(危険を避けた道)
  itemPlan(st, g) {
    if (!st.items.length) return null;
    const me = st.players[this.id], rate = ITEM_CPU.minRate;
    const candidates=itemCandidates(st,me).filter(k=>k!=='remote'),weight=candidates.reduce((n,k)=>n+ITEM_WEIGHTS[k],0);
    let V = 0; for (const k of candidates) V += ITEM_WEIGHTS[k]*ITEM_CPU.value[k] * charItemPref(me, k) * (1 - (fxOn(me, k) ? me.fx[k] / itemDurOf(me, k) : 0));
    V /= weight||1;
    const S = this.S, mul = S ? S.itemMul : 1, tw = S ? S.itemTimeW : 1; // v0.21 大胆挑戦型は価値を高く、合理達成型は道のりの損を重く見る(ほかは1)
    if (mul !== 1) V *= mul;
    let best = null;
    for (const it of st.items) {
      const t = g.T[it.i]; if (t === Infinity || t > it.until - st.t - 0.2) continue;
      const sc = V - (tw !== 1 ? t * rate * tw : t * rate); if (sc > 0 && (!best || sc > best.sc)) best = { it, sc };
    }
    return best;
  }
  /* v0.22 アイテムへ向かう途中の見直し(難易度の think 秒ごと)。選び直すなら true。
     ・そのアイテムが無くなった(v0.17 から)
     v0.22 では地形が変わったときも目標ごと選び直していた。v0.23 からは、地形の変化では道だけ探し直す(repath)。tvChanged は使わない(比べるテストのために引数は残す) */
  itemReview(st, tvChanged) { return !st.items.some(it => it.id === this.itemGoal); }
  // 目標の見直しで使う点数(reviewGoal → goalInvalid が呼ぶ。テストの差し替え口)。ownPend は旧評価の引数で、使わない
  value(st, i, ownPend, arrive) { return this.audienceValue(st, i, arrive || 0); }
  minVal() { return .2; } // 置く候補の点数の下限(観客比率×1000)。LEVELS・CPU_STYLES の minVal は旧塗装評価の値で、読まない
  // 逃げの余裕(秒)= 難易度の margin ＋ 性格の margin
  margin() { return this.S ? this.L.margin + this.S.margin : this.L.margin; }

  // ---------- 危険予測と逃げ(全CPU共通):逃げ道・逃げ先・逃げ道の見張り ----------
  flee(st, danger) {
    const me = st.players[this.id], ci = cellOf(st, me.x, me.y), N = st.N;
    let g = this.S && this.S.safeFlee ? dijkstra(st, me, ci, danger, 0, null, true, this.rng) : null;
    if (g) { let any = false; for (let i = 0; i < N * N; i++) if (g.T[i] !== Infinity && i !== ci && !(danger[i] !== Infinity && danger[i] > g.T[i] - 0.1)) { any = true; break; } if (!any) g = null; }
    if (!g) g = dijkstra(st, me, ci, null, 0, null, true, this.rng); // 安全な道が無ければ従来どおり
    let best = -1, bt = Infinity;
    for (let i = 0; i < N * N; i++) {
      const t = g.T[i]; if (t === Infinity) continue;
      if (danger[i] !== Infinity && danger[i] > t - 0.1) continue;
      const tt = t + this.rng() * 0.01; if (tt < bt) { bt = tt; best = i; }
    }
    if (best >= 0) { this.path = pathFrom(st, g, best) || []; this.mode = 'flee'; this.goal = -1; this.itemGoal = 0; }
  }
  fleeCheck(st, danger) {
    const sig = this.dangerSig(st), keep = () => { this.fleeSig = sig; this.fleeD = Float64Array.from(danger); this.fleeDT = st.t; };
    if (this.path !== this.fleeRef) { this.fleeRef = this.path; keep(); return; } // 道を作ったばかり(いまの危険で作った)
    if (sig === this.fleeSig) return;
    const D0 = this.fleeD, el = st.t - this.fleeDT; keep(); const me = st.players[this.id]; me.log.ai.fleeChk++;
    if (this.pathSafe(st, danger, i => danger[i] < D0[i] - el - 1e-3)) return;
    if (this.rng() <= (this.S && !this.S.flee ? -1 : this.L.flee)) { const p = this.path; this.flee(st, danger); if (this.path !== p) me.log.ai.reflee++; this.fleeRef = this.path; }
  }
  /* v0.23 逃げている途中の逃げ道の安全。花火が増えた・連鎖の予定が入った・花火が動いた・地形が変わったとき(fleeSig が変わったとき)だけ確かめる。
     その変化で「新しく危険になった/弾けるのが早まった」マス(前に確かめたときの危険の地図 fleeD と比べる)を、道の途中か逃げ先で通るときだけ危険とみなす
     (変化と関係なく、歩くのが予定より少し遅れただけの道は、v0.22 までと同じくそのまま逃げる)。
     危険になっていれば、逃げるかどうかを最初に逃げたときと同じ決まり(思考・難易度)で決め、逃げ先を探し直す(flee。目標の選び直しはしない) */
  dangerSig(st) { let h = Math.imul(st.terrainVer + 1, 2654435761) >>> 0; for (const f of st.fws) for (const v of [f.cx, f.cy, f.chainAt === Infinity ? -1 : Math.round(f.chainAt * 1000), Math.round(f.fuse * 1000), f.cells.length]) h = Math.imul(h ^ v, 16777619) >>> 0; return h + st.fws.length * 4294967296; }
  // changed(i):そのマスが変化で危険になったか(null なら すべてのマス)
  pathSafe(st, danger, changed = null) {
    const me = st.players[this.id]; let prev = cellOf(st, me.x, me.y), t = 0;
    for (const w of this.path) { const wi = cellOf(st, w.x, w.y); t += (cellTime(st, me, prev, this.L.aware) + cellTime(st, me, wi, this.L.aware)) / 2; if (inBlastWindow(danger[wi], t) && (!changed || changed(wi))) return false; prev = wi; }
    return !(danger[prev] !== Infinity && danger[prev] > t - 0.1 && (!changed || changed(prev)));
  }
  checkEscape() { if (this.S && !this.S.escape) return false; return this.rng() < this.L.escape; }
  // 地点piに花火を置いたとして、弾ける前に安全なマスへ逃げ切れるか。逃げ先と経路を返す
  // v0.29: checkOnly=true(canEscape 経由)の設置可否確認では、位置取り採点(escScorer)と経路配列生成(pathFrom)を省いて可否(true/false)だけ返す
  escapeFrom(st, pi, arrive, danger, allowLate = false, checkOnly = false) {
    const me = st.players[this.id], fuse = me.perf.fuse, N = st.N;
    // v0.38 2-2 P03 を持つ人は、置く前は抽選の結果が分からないので、当たったとき(+1)の範囲で逃げ切れるかを見る(置いた後は実際の範囲 f.cells を使う)
    const cells = blastCells(st, pi % N, (pi / N) | 0, radiusOf(me) + (hasPassive(me, 'P03') ? PASSIVES.P03.add : 0)), set = new Set(cells.map(c => c.i)); // v0.17 半径はアイテム込み
    let hurtSelf = st.rules.selfHit === 'stun' || st.rules.selfHit === 'slow'; const chainOn = chainMode(st) !== 'off';
    let tNew = arrive + fuse; // 置いた花火が弾ける時刻
    if (chainOn) {
      // 置いた花火が既存の花火を誘爆させる/既存の花火に誘爆されて早く弾ける、を反映し直す
      const ex = { owner: this.id, cx: pi % N, cy: (pi / N) | 0, set, cells, T: arrive + fuse, sched: false, placeAt: arrive };
      const list = chainForecast(st, ex); tNew = ex.T;
      danger = new Float64Array(N * N).fill(Infinity); fillDanger(danger, list.filter(e => e !== ex), this.id, st.rules);
      this.maskInv(st, danger);
    }
    if (this.invLeft(st) > tNew + 0.05) hurtSelf = false; // 無敵のうちに弾ける(useInv のときだけ)
    const g = dijkstra(st, me, pi, danger, arrive, hurtSelf && !allowLate ? { at: tNew, set } : null, this.L.aware, this.rng);
    const F = this.fix, lim = (chainOn ? tNew - arrive : fuse) - this.margin(), cand = !checkOnly && F.escPos !== 'nearest' ? [] : null; // v0.27 cand:B の候補(マス, 着く秒)
    let best = -1, bt = Infinity;
    for (let i = 0; i < N * N; i++) {
      const t = g.T[i]; if (t === Infinity) continue;
      if (hurtSelf && set.has(i)) continue;
      if (danger[i] !== Infinity && danger[i] > arrive + t - 0.1) continue; // そこで待っている間に別の花火が弾ける
      const tt = t + this.rng() * 0.01; // 同じ時間なら乱数で選ぶ(位置による偏りを避ける)
      if (cand) cand.push(i, tt);
      if (tt < bt) { bt = tt; best = i; }
    }
    if (checkOnly) return this.hasEscape(st, arrive, danger, g, set, hurtSelf, allowLate, lim, best, bt);
    return this.pickEscape(st, pi, g, set, hurtSelf, allowLate, lim, best, bt, cand);
  }
  // v0.29: 設置可否確認の入口(chooseAudience が使う。escapeFrom を経由してフック互換も維持)
  canEscape(st, pi, arrive, danger) { return !!this.escapeFrom(st, pi, arrive, danger, false, true); }
  // v0.29: 設置可否判定(位置取り採点・経路配列生成なし。乱数も消費しない。修正A・B・旧版互換の判定結果は pickEscape と一致)
  hasEscape(st, arrive, danger, g, set, hurtSelf, allowLate, lim, best, bt) {
    if (best < 0) return false;
    if (!hurtSelf || allowLate) return true;
    const F = this.fix;
    if (F.escPos === 'nearest') return (F.escBound ? this.exitTime(st, g, set, best, true) : bt) <= lim;
    if (this.exitTime(st, g, set, best, F.escBound) <= lim) return true;
    const N = st.N;
    for (let i = 0; i < N * N; i++) {
      if (i === best) continue;
      const t = g.T[i]; if (t === Infinity || set.has(i)) continue;
      if (danger[i] !== Infinity && danger[i] > arrive + t - 0.1) continue;
      if (this.exitTime(st, g, set, i, F.escBound) <= lim) return true;
    }
    return false;
  }
  // v0.29: 実際の退避先選択(現行の採点・経路配列生成を維持)
  pickEscape(st, pi, g, set, hurtSelf, allowLate, lim, best, bt, cand) {
    if (best < 0) return null;
    const F = this.fix;
    // v0.27 B:間に合う安全なマスの中から、逃げた後の位置取りも見て選ぶ(遅れても置く allowLate のときは、v0.26 と同じくいちばん早いマス)
    if (cand && !(hurtSelf && allowLate)) {
      const sc = this.escScorer(st, pi, set, g); let pb = -1, ps = Infinity;
      for (let k = 0; k < cand.length; k += 2) {
        const i = cand[k]; if (hurtSelf && this.exitTime(st, g, set, i, F.escBound) > lim) continue;
        const v = sc(i, cand[k + 1]); if (v < ps) { ps = v; pb = i; }
      }
      if (pb >= 0) return { goal: pb, path: pathFrom(st, g, pb) || [], time: g.T[pb] };
    }
    // v0.27 A:境目に入る秒で判定(切ると v0.26 と同じく、いちばん早いマスの中心に着く秒 bt)
    if (hurtSelf && (F.escBound ? this.exitTime(st, g, set, best, true) : bt) > lim && !allowLate) return null;
    return { goal: best, path: pathFrom(st, g, best) || [], time: bt };
  }
  /* v0.27 A:逃げ道で、置いた花火の範囲から最後に出る秒。i までの道をさかのぼり、範囲の中のマス p の次のマス(範囲の外)に入るところ。
     bound=true:境目に入る秒 = p の中心に着く秒 + p を半分進む秒(移動の速さはプレイヤーの中心がいるマスの床で決まり、
     当たり判定も中心がいるマスで決まるので、境目を越えた時点で範囲の外)。false:範囲の外のマスの中心に着く秒(v0.26 の測り方) */
  exitTime(st, g, set, i, bound) {
    let cur = i;
    while (cur !== g.start) { const p = g.prev[cur]; if (p < 0) break; if (set.has(p)) return bound ? g.T[p] + cellTime(st, st.players[this.id], p, this.L.aware) / 2 : g.T[cur]; cur = p; }
    return bound ? 0 : g.T[i]; // 道が範囲を通らない(無敵で範囲を気にしないとき等)
  }
  /* v0.27 B:逃げ先の点数(小さいほど良い)。tt=着く秒(同じ秒は乱数で散らした値)。CPU_FIX.escPos が 'nearest' 以外のとき使う */
  escScorer(st, pi, set, g) {
    // 逃げ先は床色でなく、危険範囲を出る時間と敵への接近可能性で評価する。
    const me = st.players[this.id], N = st.N, enemies = st.players.filter(p => p.team !== me.team && !isGhost(p));
    return (i, tt) => tt + (enemies.length ? Math.min(...enemies.map(p => Math.hypot(i % N + .5 - p.x, ((i / N) | 0) + .5 - p.y))) * .02 : 0);
  }
  // 無敵が続く残り秒(useInv がオフ、または停止中なら0)
  // v0.11:ルール「無敵解除」では置いた時点で無敵が切れるため、無敵を当てにしない(置く前の移動も含めて従来の危険の見方)
  // v0.13:無敵中の設置は受けている被弾ペナルティ(原因別)で決まる
  invLeft(st) { const me = st.players[this.id]; return this.useInv && me.stun <= 0 && me.invMode !== 'cancel' ? me.inv : 0; }
  // 無敵のうちに弾ける花火の範囲を「危険なし」にする
  maskInv(st, d) { const v = this.invLeft(st) - 0.05; if (v <= 0) return d; for (let i = 0; i < d.length; i++) if (d[i] < v) d[i] = Infinity; return d; }
  // 逃げ切れない場所でも置いてよいか(行動パターンの riskK)。点数 v ≧ riskK × 1.5 × 自爆の停止秒 なら置く
  // (注・CPU-3:v は観客比率×1000、右辺は旧塗装評価の単位のまま。単位の不一致は既存の不具合候補として報告。値・式は変えていない)
  riskOK(st, v) {
    const S = this.S, me = st.players[this.id];
    if (!S || S.riskK === Infinity) return false;
    return v >= S.riskK * 1.5 * (st.rules.selfHit === 'stun' ? penaltyFor(st, me, 'self').stun : 0);
  }

  // ---------- 経路探索(全CPU共通):道の探し直し ----------
  /* v0.23 地形が変わった後の道の探し直し(目標は変えない)。いまの道の行き先へ、いまの地形で最短の道を探す。
     目標の番号・目標を決めた時刻・各回数・行動を選ぶ乱数(rng)は変えない(乱数は道専用の prng を使う)。着けなければ false(既存の決まりで目標を選び直す) */
  repath(st, danger) {
    const me = st.players[this.id], N = st.N, ci = cellOf(st, me.x, me.y), last = this.path[this.path.length - 1], to = cellOf(st, last.x, last.y);
    const g = dijkstra(st, me, ci, danger, 0, null, this.L.aware, this.prng, this.S ? this.spotCostMap : null), p = pathFrom(st, g, to);
    if (!p) { me.log.ai.repathFail++; return false; }
    this.path = p; me.log.ai.repath++; return true;
  }

  // ---------- 認識(性格):攻撃モード・仕返し・避ける場所 ----------
  // 認識(性格):天真爛漫型の攻撃モード、負けず嫌い型の記憶(observe)を、目標を選ぶ前に更新する
  styleObserve(st) {
    const S = this.S;
    if (S.innocent) this.atk = this.atkTargets(st).length > 0;
    if (S.revT || S.spotN || S.behindGap) this.observe(st);
  }
  // v0.21 負けず嫌い型:場所を選ぶ前に、盤面と自分の被弾を見て記憶を更新する(仕返しの相手 rev・避ける場所 spotCostMap。劣勢 behind は記録だけ)
  observe(st) {
    const S = this.S, me = st.players[this.id], N = st.N, A = me.log.ai;
    if (S.behindGap) { const cs = counts(st); let mx = 0; cs.forEach((c, k) => { if (k !== me.team && c > mx) mx = c; }); this.behind = mx - cs[me.team] >= S.behindGap / 100; }

    const h = me.lastHit;
    if (h && h !== this.seenHit) {
      this.seenHit = h;
      if (S.revT && h.cause === 'enemy' && st.players[h.by].team !== me.team) { this.rev = { id: h.by, until: h.t + S.revT }; A.revN++; }
      if (S.spotN) this.hitLog.push({ i: h.i, t: h.t });
    }
    if (this.rev && st.t > this.rev.until) this.rev = null;
    if (S.spotN) {
      this.hitLog = this.hitLog.filter(e => st.t - e.t <= S.spotMem);
      const near = (a, b) => Math.max(Math.abs(a % N - b % N), Math.abs(((a / N) | 0) - ((b / N) | 0))) <= S.spotR;
      const act = this.hitLog.filter(e => this.hitLog.filter(f => near(e.i, f.i)).length >= S.spotN).map(e => e.i);
      if (!act.length) { this.spotCostMap = null; this.avoid = null; }
      else {
        const key = act.join(); if (!this.avoid || this.avoid.key !== key) A.spotAvoid++;
        const cm = new Float64Array(N * N), av = new Set(); av.key = key;
        for (const c of act) for (let dy = -S.spotR; dy <= S.spotR; dy++) for (let dx = -S.spotR; dx <= S.spotR; dx++) {
          const xx = c % N + dx, yy = ((c / N) | 0) + dy; if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue;
          cm[yy * N + xx] = S.spotCost; av.add(yy * N + xx);
        }
        this.spotCostMap = cm; this.avoid = av;
      }
    }
  }
  // v0.15 天真爛漫型:攻撃モードの対象(atkR マス以内の、止まっていない敵。仲間は対象にしない)
  atkTargets(st) {
    const me = st.players[this.id], R = this.S.atkR;
    return st.players.filter(o => o.team !== me.team && !isGhost(o) && o.stun <= 0 && Math.hypot(o.x - me.x, o.y - me.y) <= R);
  }
  /* v0.23 天真爛漫型:見直しのときの攻撃モード。近くに敵が来て攻撃モードでなければ true(目標を選び直す)。離れたら攻撃モードを解く(目標はそのまま)。
     v0.22 までは true にしても、後のアイテム・目標・歩きの判断で上書きされ、選び直さなかった */
  atkReview(st) { const near = this.atkTargets(st).length > 0; if (near && !this.atk) return true; this.atk = near; return false; }

  // ---------- 性格固有の行動(合理達成型・大胆挑戦型) ----------
  // v0.21 合理達成型:0.4秒動けないときは、目標を変えずに道だけ選び直す(迂回。commitReroute 回まで)
  commitReroute(st, danger, ci, arrived, waiting) {
    const S = this.S, me = st.players[this.id];
    if (!(this.goal >= 0 && !arrived && !waiting && this.stuck > 0.4 && this.reroutes < S.commitReroute)) return;
    const p = pathFrom(st, dijkstra(st, me, ci, danger, 0, null, this.L.aware, this.rng), this.goal);
    if (p && p.length) { this.path = p; this.stuck = 0; this.reroutes++; me.log.ai.reroute++; }
  }
  // v0.21 合理達成型:目標に commitMaxT 秒かかっても着かなければあきらめ、そのマスを banT 秒は選ばない(固執して動けなくなるのを防ぐ)。迂回しても動けない(回数切れ)ときも同じ
  commitGiveUp(st, invalid, arrived, waiting) {
    const S = this.S, me = st.players[this.id];
    if (!invalid && this.goal >= 0 && !waiting && st.t - this.goalT0 > S.commitMaxT) { invalid = true; this.ban = { i: this.goal, until: st.t + S.banT }; me.log.ai.giveUp++; }
    else if (invalid && this.goal >= 0 && !arrived && this.stuck > 0.4) { this.ban = { i: this.goal, until: st.t + S.banT }; me.log.ai.giveUp++; }
    return invalid;
  }
  // v0.21 合理達成型:着く前に弾けて消える危険・点数が少し下がった程度では目標を変えない
  commitGoalInvalid(st, danger, mine, arrival, gx, gy) {
    const S = this.S, me = st.players[this.id];
    let eta = 0; for (const w of this.path) eta += cellTime(st, me, cellOf(st, w.x, w.y));
    return (danger[this.goal] !== Infinity && danger[this.goal] > eta - 0.2) || !!fwAt(st, gx, gy) || mine >= me.perf.maxFw || this.value(st, this.goal, this.ownPending(st), arrival) < this.minVal() * S.commitKeep;
  }
  // v0.21 大胆挑戦型:置きに向かって歩いている間、ときどき違う向きに少し歩く(逃げているときはしない)
  misstep(st, out, dt) {
    const me = st.players[this.id];
    if (this.mode !== 'seek' || !this.path.length) this.mis = 0;
    else if (this.mis > 0) { this.mis -= dt; out.mx = this.misD[0]; out.my = this.misD[1]; }
    else if ((out.mx || out.my) && this.rng() < this.S.misRate * dt) {
      const D = [[1, 0], [-1, 0], [0, 1], [0, -1]], k = D.reduce((b, d, j) => d[0] * out.mx + d[1] * out.my > D[b][0] * out.mx + D[b][1] * out.my ? j : b, 0); // いま向かっている向きに一番近い方向
      const others = D.filter((_, j) => j !== k); this.misD = others[Math.floor(this.rng() * 3)]; this.mis = this.S.misDur - dt;
      out.mx = this.misD[0]; out.my = this.misD[1]; me.log.ai.misstep++;
    }
  }

  // ---------- 予測の部品(現行の評価では未使用。再利用できるので残す) ----------
  // 囲い込みの予測:候補の花火と出ている自分の花火の範囲から、弾ける前に抜け出せない相手の人数。
  // 現行の評価では使っていない(旧評価の revValue と比較用の study_phase3_cpu.cjs が呼ぶ)。追撃・回り込みなどの戦術で再利用できる部品として残す
  // 弾ける時刻は連鎖で早まる分も入れる(出ている花火の範囲に置くと、その花火の0.1秒後に弾ける)。導火線どおりでは相手はほぼ必ず歩いて抜け出せる
  // 相手は床の速さを無視した最短の歩数で逃げるものとして数える(相手の判断は読まない)
  trapCount(st, x, y, cells, arrive, only = null) { // only(v0.15):数える相手を限る(天真爛漫型の攻撃対象)
    const N = st.N, me = st.players[this.id]; let n = 0, blocked = null, tb = -1;
    for (const opp of st.players) {
      if (opp.team === me.team || isGhost(opp) || opp.stun > 0 || (only && !only.includes(opp))) continue;
      const oi = cellOf(st, opp.x, opp.y);
      if (Math.abs((oi % N) - x) > radiusOf(me) + 1 || Math.abs(((oi / N) | 0) - y) > radiusOf(me) + 1) continue;
      if (!cells.some(c => c.i === oi)) continue; // いま範囲の外にいる相手は数えない
      if (tb < 0) {
        tb = arrive + me.perf.fuse;
        if (chainMode(st) !== 'off') { const ex = { owner: this.id, cx: x, cy: y, set: new Set(cells.map(c => c.i)), cells, T: tb, sched: false, placeAt: arrive }; chainForecast(st, ex); tb = ex.T; }
      }
      if (opp.inv >= tb) continue;
      if (!blocked) { blocked = new Set(cells.map(c => c.i)); for (const f of st.fws) if (f.owner === this.id && fwRemain(st, f) <= tb + 0.3) f.cells.forEach(c => blocked.add(c.i)); }
      const g = bfs(st, opp, oi % N, (oi / N) | 0); let best = Infinity;
      for (let i = 0; i < N * N; i++) if (g.dist[i] >= 0 && !blocked.has(i) && g.dist[i] < best) best = g.dist[i];
      if (best / opp.perf.speed > tb - 0.15) n++;
    }
    return n;
  }

  // ---------- 旧評価の互換部品(陣取り時代の評価。現行の判断では呼ばれない。旧世代テストが呼ぶ・差し替えるので残す) ----------
  // 旧塗装評価:敵の色を塗る重み(終盤は enemyLate)。現行の判断では呼ばない(innocent_test が読む)
  enemyW(st) { return st.timeLeft < 30 ? this.L.enemyLate : this.L.enemyW; }
  // 旧評価の口:行動パターンの点数。現行は audienceValue と同じ値。現行の判断では呼ばない(char_ai_test・innocent_test が呼ぶ・差し替える)
  valueS(st, i, ownPend, arrive) { return this.audienceValue(st, i, arrive || 0); }
  // v0.21 負けず嫌い型(旧塗装評価):範囲に入る「取られた自分の陣地」のマス数。陣取りの廃止で常に 0。現行の判断では呼ばない(char_ai_test が呼ぶ)
  lostCount(st, cells, ownPend) { return 0; }
  // v0.21 負けず嫌い型(旧評価の単位):仕返しの相手を狙う加点。相手が止まっている・revR マスより遠いときは0。
  // 現行の判断では呼ばない(現行の仕返しは audienceValue → styleHitValue の revHit)。char_ai_test が呼ぶ
  revValue(st, x, y, cells, arrive) {
    const S = this.S, me = st.players[this.id], N = st.N, o = st.players[this.rev.id];
    if (!o || o.stun > 0 || Math.hypot(o.x - me.x, o.y - me.y) > S.revR) return 0;
    let v = 0; const d = Math.hypot(o.x - x - .5, o.y - y - .5); if (d < S.revR) v += S.revNear * (1 - d / S.revR);
    const tb = arrive + me.perf.fuse;
    if (o.inv < tb) {
      const k = Math.min(tb, S.hitLook), px = Math.max(0, Math.min(N - .01, o.x + o.vx * k)), py = Math.max(0, Math.min(N - .01, o.y + o.vy * k));
      if (cells.some(c => c.i === cellOf(st, px, py))) v += S.revHit;
    }
    if (S.revTrap) v += S.revTrap * this.trapCount(st, x, y, cells, arrive, [o]);
    return v;
  }
}

// ===== 4-7. 新標準CPU(CPU-4 試作。2026-12-19) =====
/* 観客争奪方式に合わせた標準CPUの試作。既存の思考(class CPU)を継承し、差し替え口(input0・skillChoice・hitValue・approachPath・
   reactToDanger・margin・riskOK)だけを置き換える。既存の思考の処理・乱数の順番は変えない(既存CPUの対戦結果は CPU-3 と同じ)。
   ・性格(CPU_STYLES)は使わない(全キャラ共通の標準思考。キャラクター別の戦術は対象外)。難易度は既存の LEVELS ＋ 下の STD_LEVELS
   ・行動はプレイヤーと同じ入力だけで行う(移動 mx/my・設置 place・技 skill・パリィ parry・転がし fire・押し込み=花火へ向かう移動)。CPU専用の処理はない
   ・新しい判断の乱数は this.srng(既存の this.rng・this.prng とは別の列)
   ・値はすべて試作の仮の値(docs/cpu4_new_standard_report.md に一覧と意図) */
const STD_LEVELS = Object.freeze({
  // parry:避けきれないときにパリィを選ぶ確率 parryActive:避けられるのに敵の花火へパリィを選ぶ確率 parryLead/parrySd:爆発の何秒前に押すか(平均・ばらつき)
  // parryRest:パリィの後に次のパリィを考えない秒(最小・最大) roll/push:機会ごとに転がし・押し込みを選ぶ確率 look:向きの続く相手の先読み秒の上限(仮)
  // skillMin:一斉起爆を使う見込み点の下限 hpMargin:HP1 のときに足す逃げの余裕(秒) riskV:逃げ道が無くても置く点数の下限(観客比率×1000)
  weak:   Object.freeze({ parry: 0,   parryActive: 0,   parryLead: .06, parrySd: .09, parryRest: [3, 5],   roll: .10, push: .15, look: .9,  skillMin: 2.5, hpMargin: .10, riskV: Infinity }),
  normal: Object.freeze({ parry: .45, parryActive: .06, parryLead: .07, parrySd: .08, parryRest: [2, 4],   roll: .25, push: .30, look: 1.1, skillMin: 1.5, hpMargin: .15, riskV: 60 }),
  strong: Object.freeze({ parry: .60, parryActive: .12, parryLead: .06, parrySd: .06, parryRest: [1.5, 3], roll: .35, push: .45, look: 1.3, skillMin: 1.2, hpMargin: .20, riskV: 45 }),
  master: Object.freeze({ parry: .70, parryActive: .18, parryLead: .06, parrySd: .05, parryRest: [1.5, 3], roll: .45, push: .55, look: 1.4, skillMin: 1.0, hpMargin: .20, riskV: 35 }),
});
const STD_AXES = Object.freeze([DIR4.right, DIR4.left, DIR4.front, DIR4.back]);
/* CPU-5b キャラクター別戦術(試作。2026-12-19)。キャラID → 戦術の組。ここに無いキャラは新標準CPUの共通の判断のまま。
   suzu(神楽すず。内部 id lemon):追撃 chase → 正面攻撃 front → 接近 rush の順に条件を見て 1 つ選ぶ
   pino(カルロ・ピノ。内部 id ant):逃げ道の封鎖 block → 先読み ambush → 回り込み flank の順に条件を見て 1 つ選ぶ
   どれも条件に合わなければ共通の判断(std)。選ぶのは目標を選ぶとき(chooseAudience)。条件の値はすべて仮
   CPU-5f ring(ばあちゃる。内部 id ubiba):外周戦術(説明は STD_RING の上) */
const STD_TACTICS = Object.freeze({ lemon: 'suzu', ant: 'pino', ubiba: 'ring' });
/* CPU-5c 首位への集中攻撃(試作。2026-12-19)。4人個人戦(1チーム1人)だけで効く。2対2 では重みはすべて 1(従来どおり)。
   見るのは画面の「応援ファン」と同じ値(audienceScores の各選手の比率)と、盤面に見えている花火・選手の位置だけ。人間か CPU かは見ない。
   ・首位:自分以外で比率が一番高い相手(2番目より leadGap 以上多いときだけ。同点の開始直後は首位なし)
   ・攻撃の共有:首位でも自分でもない選手が、首位を攻めている(その選手の花火の爆風が首位の足元か先読みの位置に入る、または gangDist マス以内に迫る)人数 gang
   ・重み focus = 1 + leadW + gangW × min(gang, 2)(首位)、ほかの相手は 1。置く場所の HIT の見込み(hitValue)・寄る先(approachPath)・
     すず/ピノの戦術で相手を見る順番(stdEnemies の並び。戦術の条件と順番は変えない)に掛ける
   ・首位が入れ替わったら、次の見直しで目標を選び直す(固定の共闘はしない。各自が毎刻み首位を数え直す)。値はすべて仮 */
const STD_FOCUS = Object.freeze({ leadGap: 200, /* 加算型(2026-12-19):首位と2位の差(人)。旧方式は比率 .002(10万人中200人) */ leadW: 1.5, gangW: .5, gangDist: 2.5, approachW: 6 });
/* CPU-5d 首位への積極的な集中攻撃(試作。2026-12-19)。CPU-5c の重みに重ねて、攻撃目標をはっきり決める。4人個人戦だけ(2対2 では使わない)。
   ・攻撃目標:自分以外で応援ファンの比率が一番高い相手(CPU-5c の首位 this.leader)。全体の首位でない CPU にとっては全体の首位(共通の目標)、
     全体の首位の CPU にとっては 2 位(自分以外で一番多い相手)。人間か CPU かは見ない。比率は正確な値(audienceScores)を使う
   ・目標を選ぶたびに、まず目標を攻める:目標の足元か attackLook 秒先の位置に爆風が届くマスへ、attackT 秒以内に着ける近い順で置く。
     置けない(遠い・花火を出し切った)ときは目標の近くの安全なマスへ寄る(遠くても寄る)。すず・ピノは戦術の相手を目標だけにして使う(攻め方)
   ・近くに別の敵がいても目標は変えない。逃げた後も、次に目標を選ぶときに同じ目標を攻め直す。目標が変わるのは首位が入れ替わったときだけ
   ・目標がいない(同点・退場中・2対2)ときや、目標へ着けないときは、これまでの判断。値はすべて仮 */
const STD_TARGET = Object.freeze({ attackT: 3, attackLook: .7 });
/* CPU-5e 集中攻撃の戦術(試作。2026-12-19)。CPU-5d の「目標を攻める」共通の攻め方(すず・ピノは戦術が合わなかったとき)を置き換える。4人個人戦だけ。
   ・先回り lead:自分の花火が弾ける時刻(着く時刻＋導火線)までに目標が歩いて行けるマス(walkFrom。壁・花火の通れなさは目標の側で見る)を「行き先の候補」とし、
     そのうち花火が弾けそうなマス(危険の地図で弾ける時刻が弾ける時刻＋avoidPad 秒より前)は目標が避けるとして外す。進んでいる向きのマスは重み moveW を足し、1 歩遠いごとに重みを stepW 倍にする(近い所・進む先ほど行きやすい)。
     候補を爆風で一番多く覆うマスへ置く(覆う割合×coverW − 着く秒)。置いたマスが目標の今の足元を覆わなければ「先回り」と数える
   ・連携 combo:ほかの選手の花火(目標自身の花火を除く)の爆風が目標の近く(comboDepth 歩以内)に入っているとき、その分の逃げ先が上の手順で外れるので、
     残った逃げ先を狙うことになる。そうして置いたときに数える
   ・別方向 side:置けないときに寄る先を、目標の周り(sideR マス前後)のうち、ほかの攻め手(目標の近く sideNear マス以内の選手)と反対側を選ぶ(同じ側ほど sideW 秒ぶん損)
   値はすべて仮。opts.lead === false で切ると CPU-5d と同じ */
const STD_LEAD = Object.freeze({ stepW: .75, maxDepth: 12, avoidPad: .3, moveW: 1, coverW: 20, comboDepth: 3, sideR: [1.5, 3.2], sideNear: 8, sideW: 3 });
/* CPU-5f ばあちゃるの外周戦術(試作。2026-12-19)。新標準CPUのばあちゃる(ubiba)だけ。個人戦・2対2 とも。
   ・外周:壁でないマスのうち、盤面の端からの距離が一番小さい値＋1 以内の帯(CPU-1 の暫定 RingBot と同じ帯)。盤面の中心からの角度の順に並べ、一方向(角度が増える向き)に回る
   ・連続設置:今いる帯の位置から ahead[0]〜ahead[1] 個先の帯のマスに置く。既にある花火と連鎖でつながる置き方(audienceForecast の links)を強く選ぶ
     (つながる数×linkW。自分の花火とつながると ownW を足す)。つながる所が無ければ先の帯へ置いて次の連鎖の起点にする
   ・連鎖:共通CPUの「連鎖を狙う型」(性格の slack。置いた直後に続けて置く場所を探し、無ければ逃げる。chainEsc)を、ばあちゃるだけ slack 秒で使う。
     まだ弾けていない花火の爆風の中の帯のマスも、まっすぐ歩いて(walkFrom の歩数×1マスの秒)弾ける slackMin 秒前までに着けるなら候補にする。
     逃げ切れるかは共通の判定(escapeFrom。連鎖で早まる分を含む)で確かめる
   ・逃走・連鎖を優先:置く場所の点数に HIT の見込みはほぼ入れない(×.001)。転がし・押し込み(相手を狙う動作)をしない。
     危険からの逃げは共通の判断のまま。置けないときは帯の move 個先の着けるマスへ進む(相手へは寄らない)
   ・首位への追跡・集中攻撃(CPU-5c〜5e)には加わらない(自分の重み・攻撃目標を持たない)。自分が首位のときは、ほかの CPU からは通常どおり狙われる
   値はすべて仮。tactic を切るとほかのキャラと同じ共通の判断(と集中攻撃) */
const STD_RING = Object.freeze({ band: 1, ahead: [1, 6], move: 4, linkW: 10, ownW: 5, slack: 1, slackMin: .4 });
const STD_TAC = Object.freeze({
  suzu: Object.freeze({ chaseDist: 7, chaseT: 3, frontDist: 5, frontT: 2.5 }),
  pino: Object.freeze({ blockDist: 8, blockDanger: 2.5, blockDepth: 4, blockExits: 6, blockT: 2, ambushDist: 9, ambushSteady: .3, ambushT: 3, flankDist: 6, flankBack: 2 }),
});
class StdCPU extends CPU {
  constructor(id, level, seed, opts = {}) {
    super(id, level, seed, { ...opts, style: undefined });
    this.brain = 'std'; this.level = LEVELS[level] ? level : 'normal'; this.P = STD_LEVELS[this.level];
    this.srng = rng32((seed || 1) * 7919 + id * 104729 + 31337);
    this.trk = []; this.parryPlan = null; this.parryRest = 0; this.parrySeq = 0; this.parrySkip = 0;
    this.rollAct = null; this.pushAct = null; this.actWait = 0;
    // 検証用の記録(動きには使わない)。パリィを押した回数・転がし・押し込み・一斉起爆の判断
    this.stat = { parryPress: 0, parryNeed: 0, parryActive: 0, roll: 0, rollCancel: 0, push: 0, skillUse: 0, skillHold: 0, diag: 0 };
    this.tacOn = opts.tactic !== false; // CPU-5b キャラクター別戦術(false で切る。比較用)
    this.focusOn = opts.focus !== false; // CPU-5c 首位への集中攻撃(false で切る。比較用)
    this.focus = null; this.leader = -1; this.focusChanged = false;
    this.targetOn = opts.target !== false; this.tgtLock = -1;
    this.leadOn = opts.lead !== false; // CPU-5e 集中攻撃の戦術(false で切る。CPU-5d と同じ動き。比較用) // CPU-5d 攻撃目標(false で切る。CPU-5c と同じ動きになる。比較用)
  }
  // ---------- 1刻みの判断:進行中の動作(転がしの溜め・押し込み・パリィ)→ 既存の流れ → 新しい動作の機会 ----------
  input0(st, dt) {
    const me = st.players[this.id];
    this.track(st, dt); this.lastHp = me.hp; this.updateFocus(st);
    if (this.parryRest > 0) this.parryRest -= dt;
    if (this.actWait > 0) this.actWait -= dt;
    if (st.ended || me.stun > 0) { this.rollAct = this.pushAct = this.parryPlan = null; return super.input0(st, dt); }
    const parry = this.parryStep(st); if (parry) return parry;
    if (this.rollAct) return this.rollStep(st);
    if (this.pushAct) { const o = this.pushStep(st); if (o) return o; }
    const out = super.input0(st, dt);
    if (this.mode === 'seek' && this.actWait <= 0 && !out.place && !this.ringOn(st)) {
      if (!this.rollStart(st, out)) this.pushStart(st, out);
    }
    return out;
  }
  // 危険の地図は1刻みに1回だけ作る(新しい動作の判断と既存の流れで同じものを使う)
  senseDanger(st) {
    if (this.dState !== st || this.dFrame !== st.frame || !this.lastDanger) { this.lastDanger = super.senseDanger(st); this.dState = st; this.dFrame = st.frame; }
    return this.lastDanger;
  }
  danger(st) { return this.senseDanger(st); }
  /* CPU-5a 斜め移動:道が「横→縦」と折れる角(今のマス c → 隣 a → 斜め先 b)を、c から b へ斜めに直進して近道する。
     道の探し方(上下左右の格子)は変えない。入力はプレイヤーと同じ mx/my(step で長さ 1 に正規化され、斜めでも速さは同じ)。
     近道してよいのは、もう一方の角のマス o が通れて(blockCell。経路探索と同じ判定)、花火が無く(押し込みの誤作動を避ける)、
     通り抜ける間に弾けない(1マスぶんの時間＋0.7秒より先)ときだけ。今のマスの中心から 0.2 以内で判断する(壁の角に当たらないため)。
     絵の向きは従来どおりコアの dir4(移動の向きから上下左右を選ぶ。斜めは今の軸を少し保つ)で、既存の4方向の画像を使う */
  followPath(st, me, danger) {
    const p = this.path;
    while (p.length && Math.hypot(p[0].x - me.x, p[0].y - me.y) < 0.08) p.shift();
    if (p.length >= 2) {
      const cx = Math.floor(me.x), cy = Math.floor(me.y), ax = Math.floor(p[0].x), ay = Math.floor(p[0].y), bx = Math.floor(p[1].x), by = Math.floor(p[1].y);
      if (Math.abs(me.x - cx - .5) < .2 && Math.abs(me.y - cy - .5) < .2 && Math.abs(ax - cx) + Math.abs(ay - cy) === 1 && Math.abs(bx - cx) === 1 && Math.abs(by - cy) === 1) {
        const ox = ax === cx ? bx : cx, oy = ay === cy ? by : cy, d = danger ? danger[oy * st.N + ox] : Infinity;
        if (!blockCell(st, me, ox, oy) && !fwAt(st, ox, oy) && (d === Infinity || d > cellTime(st, me, 0) + .7)) { p.shift(); this.stat.diag++; }
      }
    }
    return follow(me, p);
  }
  // 相手の動きの見張り:向きが続いている秒(steady)。同じ向きに動き続ける相手を長めに先読みする(進路妨害・回り込みの仮の処理。外周周回の対策ではない)
  track(st, dt) {
    for (const p of st.players) {
      const t = this.trk[p.id] || (this.trk[p.id] = { vx: 0, vy: 0, steady: 0 }), sp = Math.hypot(p.vx, p.vy);
      if (sp < .5 || isGhost(p)) { t.steady = 0; t.vx = t.vy = 0; continue; }
      const same = (t.vx * p.vx + t.vy * p.vy) / (Math.hypot(t.vx, t.vy) * sp || 1) > .9;
      t.steady = same ? t.steady + dt : 0; t.vx = p.vx; t.vy = p.vy;
    }
  }
  // ---------- 危険と HP ----------
  // HP 1 のときは逃げを必ず選ぶ(撃破は一般観客の 30% が相手へ移る)。ほかは既存の判断
  reactToDanger(st, danger, ci, slack) {
    const me = st.players[this.id];
    if (this.ringOn(st)) slack = STD_RING.slack; // CPU-5f ばあちゃる:連鎖を狙う型(共通CPUの性格の slack と同じ扱い)
    if (me.hp <= 1 && danger[ci] !== Infinity && this.mode !== 'flee') { this.ignoreDanger = false; this.flee(st, danger); }
    super.reactToDanger(st, danger, ci, slack);
  }
  margin() { return super.margin() + (this.lastHp <= 1 ? this.P.hpMargin : 0); }
  // 逃げ道が無くても置いてよいか。点数は観客比率×1000(audienceValue と同じ単位)。HP 1 のときは置かない(旧評価の単位の不一致を直した版)
  riskOK(st, v) { const me = st.players[this.id]; return me.hp > 1 && v >= this.P.riskV; }
  // CPU-5f ばあちゃる:連鎖を狙う型(共通CPUの性格の slack・chainEsc と同じ扱い。ほかのキャラは何もしない)
  seek(st, out, danger, ci, mine, slack) { return super.seek(st, out, danger, ci, mine, this.ringOn(st) ? STD_RING.slack : slack); }
  placeAndGo(st, out, esc) {
    super.placeAndGo(st, out, esc);
    if (this.ringOn(st) && esc) { this.chainEsc = esc.path; this.mode = 'seek'; this.path = []; }
  }
  // ---------- 行動評価:HIT の見込み(既存の hitValue を置き換え) ----------
  hitValue(st, opp, set, tb, value) {
    const me = st.players[this.id], N = st.N;
    if (opp.id === me.id || isGhost(opp) || opp.stun > 0 || opp.inv >= tb) return value;
    const t = this.trk[opp.id], look = Math.min(tb, t && t.steady > .5 ? this.P.look : .7);
    let px = Math.max(0, Math.min(N - .01, opp.x + opp.vx * look)), py = Math.max(0, Math.min(N - .01, opp.y + opp.vy * look));
    if (st.wall[cellOf(st, px, py)]) { px = Math.max(0, Math.min(N - .01, opp.x + opp.vx * .35)); py = Math.max(0, Math.min(N - .01, opp.y + opp.vy * .35)); }
    const probability = set.has(cellOf(st, px, py)) ? .65 : set.has(cellOf(st, opp.x, opp.y)) ? .4 : 0;
    if (!probability) return value;
    if (opp.team === me.team) return value - 35 * probability;
    // HIT の見込み(fanAdvantage)＋ 撃破の見込み(HP 1 の相手:撃破×自分の次の連続撃破倍率、残り lateSec 秒以内なら終盤撃破の上乗せ)。加算型(2026-12-19)の人数÷cpuUnit
    let v = this.fanAdvantage[opp.id];
    if (opp.hp <= 1) v += (FAN_RULE.ko * koMultOf(st.audience.streak[me.id] + 1) + (st.timeLeft - tb <= FAN_RULE.lateSec ? FAN_RULE.lateKo : 0)) / FAN_RULE.cpuUnit;
    if (this.focus) v *= this.focus[opp.id]; // CPU-5c 首位への集中攻撃(4人個人戦だけ)
    return value + v * probability;
  }
  // 置く利益がないときの移動先(回り込み・追撃):相手の今の位置ではなく、進む先(向きの続いている相手は 1.2 秒先)へ。HP 1 の相手を優先する
  approachPath(st, g, ci, danger) {
    const me = st.players[this.id], N = st.N;
    const enemies = st.players.filter(p => p.team !== me.team && !isGhost(p));
    if (!enemies.length) return [];
    if (this.ringOn(st)) { const rp = this.planRing(st, g, ci, danger); return rp && rp.move >= 0 ? pathFrom(st, g, rp.move) || [] : []; } // CPU-5f ばあちゃるは相手へ寄らず外周を進む
    const aim = enemies.map(p => { const t = this.trk[p.id], k = t && t.steady > .5 ? 1.2 : .4;
      return { x: Math.max(.5, Math.min(N - .5, p.x + p.vx * k)), y: Math.max(.5, Math.min(N - .5, p.y + p.vy * k)), w: (p.hp <= 1 ? 3 : 0) + (this.focus ? (this.focus[p.id] - 1) / STD_FOCUS.leadW * STD_FOCUS.approachW : 0) }; });
    let best = -1, score = Infinity;
    for (let i = 0; i < N * N; i++) { const t = g.T[i]; if (!Number.isFinite(t) || i === ci || danger[i] !== Infinity) continue;
      const d = Math.min(...aim.map(a => Math.hypot(i % N + .5 - a.x, ((i / N) | 0) + .5 - a.y) - a.w));
      const sc = d + t * .3 + this.srng() * .01; if (sc < score) { score = sc; best = i; } }
    return best >= 0 ? pathFrom(st, g, best) || [] : [];
  }
  // ---------- CPU-5c 首位への集中攻撃(4人個人戦だけ) ----------
  updateFocus(st) {
    const me = st.players[this.id], F = STD_FOCUS;
    if (!this.focusOn || !st.audience || st.teams.length !== st.players.length || this.ringOn(st)) { this.focus = null; this.leader = -1; return; }
    const sc = audienceScores(st).players, opp = st.players.filter(p => p.id !== me.id).sort((a, b) => sc[b.id] - sc[a.id] || a.id - b.id);
    const lead = opp.length > 1 && sc[opp[0].id] - sc[opp[1].id] >= F.leadGap ? opp[0] : null;
    const w = st.players.map(() => 1); let gang = 0;
    if (lead && !isGhost(lead)) {
      const N = st.N, li = cellOf(st, lead.x, lead.y), pi = cellOf(st, Math.max(0, Math.min(N - .01, lead.x + lead.vx * .7)), Math.max(0, Math.min(N - .01, lead.y + lead.vy * .7)));
      for (const q of st.players) {
        if (q.id === me.id || q.id === lead.id || isGhost(q)) continue;
        if (Math.hypot(q.x - lead.x, q.y - lead.y) <= F.gangDist || st.fws.some(f => f.owner === q.id && (f.set.has(li) || f.set.has(pi)))) gang++;
      }
      w[lead.id] = 1 + F.leadW + F.gangW * Math.min(gang, 2);
    }
    const id = lead ? lead.id : -1;
    if (id !== this.leader) { if (this.leader >= 0 || id >= 0) { this.focusChanged = true; this.stat.retarget = (this.stat.retarget || 0) + 1; } this.leader = id; }
    this.focus = w; this.gang = gang;
  }
  focusOf(id) { return this.focus ? this.focus[id] : 1; }
  // 首位が入れ替わったら、次の見直しで目標を選び直す
  reviewGoal(st, danger, mine, lock, slack) {
    const r = super.reviewGoal(st, danger, mine, lock, slack);
    if (this.focusChanged) { this.focusChanged = false; return true; }
    return r;
  }
  // CPU-5d 退場中(HP 0)も首位を数え直す(戻った刻みに古い目標で動かないため)。攻撃目標を切ったときは CPU-5c と同じく数えない
  ghostInput(st, me) { if (this.targetOn) this.updateFocus(st); return super.ghostInput(st, me); }
  // CPU-5d 攻撃目標(選手番号。いなければ -1)
  attackTarget(st) {
    if (!this.targetOn || !this.focus || this.leader < 0) return -1;
    const p = st.players[this.leader]; return isGhost(p) ? -1 : p.id;
  }
  // CPU-5d 目標 tgt を攻める計画。すず・ピノは戦術の相手を目標だけにして選び、合わなければ共通の攻め方(target)
  planTarget(st, g, ci, danger, kind, tgt) {
    const me = st.players[this.id], p = st.players[tgt], N = st.N, R = radiusOf(me), fuse = me.perf.fuse, T = STD_TARGET;
    if (kind) {
      this.tgtLock = tgt; const tp = kind === 'suzu' ? this.planSuzu(st, g, ci, danger) : this.planPino(st, g, ci, danger); this.tgtLock = -1;
      if (tp) return tp;
    }
    const oc = cellOf(st, p.x, p.y), pc = cellOf(st, Math.max(0, Math.min(N - .01, p.x + p.vx * T.attackLook)), Math.max(0, Math.min(N - .01, p.y + p.vy * T.attackLook)));
    if (this.leadOn) return this.planLead(st, g, ci, danger, p, oc);
    return { name: 'target', cells: [...this.coverCells(st, oc, R), ...this.coverCells(st, pc, R)], maxT: T.attackT, ok: (i, at) => p.inv < at + fuse,
      score: (i, t, v) => -t + v * .001, move: this.nearCell(st, g, oc, danger) };
  }
  // CPU-5e 先回り・連携・別方向(説明は STD_LEAD の上)
  planLead(st, g, ci, danger, p, oc) {
    const me = st.players[this.id], N = st.N, R = radiusOf(me), fuse = me.perf.fuse, T = STD_TARGET, Ld = STD_LEAD;
    const sp = Math.max(.1, speedOf(st, p)), walk = this.walkFrom(st, p, oc, Ld.maxDepth, null);
    const vl = Math.hypot(p.vx, p.vy), vx = vl > .5 ? p.vx / vl : 0, vy = vl > .5 ? p.vy / vl : 0;
    const list = []; for (const [c, dep] of walk) { const dx = c % N + .5 - p.x, dy = ((c / N) | 0) + .5 - p.y; list.push({ c, dep, w: (1 + (vl > .5 && dx * vx + dy * vy > .3 ? Ld.moveW : 0)) * Math.pow(Ld.stepW, dep) }); }
    // ほかの選手(目標自身を除く)の花火が目標の近くに入っているか(連携)
    const near = new Set(list.filter(e => e.dep <= Ld.comboDepth).map(e => e.c));
    const combo = st.fws.some(f => f.owner !== me.id && f.owner !== p.id && !f.det && [...f.set].some(c => near.has(c)));
    const likely = tb => { const reach = sp * Math.max(0, tb - Math.max(0, p.stun)); return list.filter(e => e.dep <= reach + .5 && !(Number.isFinite(danger[e.c]) && danger[e.c] <= tb + Ld.avoidPad)); };
    const memo = new Map(), sets = new Map();
    const setOf = i => { let s = sets.get(i); if (!s) { s = new Set(blastCells(st, i % N, (i / N) | 0, R).map(b => b.i)); sets.set(i, s); } return s; };
    const cover = (i, t) => { const k = Math.round((t + fuse) * 4); let L = memo.get(k); if (!L) { L = likely(k / 4); memo.set(k, L); }
      let all = 0, hit = 0; const S = setOf(i); for (const e of L) { all += e.w; if (S.has(e.c)) hit += e.w; } return all ? hit / all : 0; };
    const maxDep = sp * (T.attackT + fuse) + 1, cells = new Set();
    for (const e of list) if (e.dep <= maxDep) for (const i of this.coverCells(st, e.c, R)) cells.add(i);
    // 置けないときの寄る先:ほかの攻め手と反対側
    const others = st.players.filter(q => q.id !== me.id && q.id !== p.id && !isGhost(q) && Math.hypot(q.x - p.x, q.y - p.y) <= Ld.sideNear).map(q => Math.atan2(q.y - p.y, q.x - p.x));
    let move = -1, side = false;
    if (others.length) {
      let bs = Infinity;
      for (let y = Math.max(0, Math.floor(p.y - 4)); y <= Math.min(N - 1, Math.floor(p.y + 4)); y++) for (let x = Math.max(0, Math.floor(p.x - 4)); x <= Math.min(N - 1, Math.floor(p.x + 4)); x++) {
        const i = y * N + x, d = Math.hypot(x + .5 - p.x, y + .5 - p.y); if (d < Ld.sideR[0] || d > Ld.sideR[1] || !Number.isFinite(g.T[i]) || danger[i] !== Infinity) continue;
        const a = Math.atan2(y + .5 - p.y, x + .5 - p.x), same = Math.max(...others.map(o => Math.cos(a - o))), sc = g.T[i] + Ld.sideW * same;
        if (sc < bs) { bs = sc; move = i; side = same < 0; }
      }
    }
    if (move < 0) move = this.nearCell(st, g, oc, danger);
    return { name: 'lead', cells: [...cells], maxT: T.attackT, ok: (i, at) => p.inv < at + fuse,
      score: (i, t, v) => cover(i, t) * Ld.coverW - t + v * .001, move,
      after: goal => goal >= 0 ? [setOf(goal).has(oc) ? 'direct' : 'ahead', ...(combo ? ['combo'] : [])] : [side ? 'side' : 'approach'] };
  }
  // ---------- CPU-5b キャラクター別戦術(目標選びの前に戦術を 1 つ選ぶ) ----------
  chooseAudience(st, danger) {
    const me = st.players[this.id], kind = this.tacOn ? STD_TACTICS[me.char] : null, tgt = this.attackTarget(st);
    if (!kind && tgt < 0) { super.chooseAudience(st, danger); return; }
    const L = this.L, ci = cellOf(st, me.x, me.y);
    this.pause = this.rng() < L.hesitate ? .2 + this.rng() * .3 : 0;
    const g = dijkstra(st, me, ci, danger, 0, null, L.aware, this.rng, this.spotCostMap);
    this.itemGoal = 0; this.lateOK = false;
    const ip = this.itemPlan(st, g); if (ip) { this.goItem(st, g, ip); return; }
    if (kind === 'ring') {
      const rp = this.planRing(st, g, ci, danger);
      if (rp && this.runPlan(st, g, ci, danger, rp)) {
        if (this.goal >= 0) { const at = Math.max(g.T[this.goal], placeLock(st, me)), lk = this.audienceForecast(st, this.goal, at).links;
          this.tacCount('ring_place'); if (lk.length) this.tacCount(lk.some(f => f.owner === me.id) ? 'ring_linkOwn' : 'ring_linkOther'); }
        else this.tacCount('ring_move');
        return;
      }
      this.tacCount('std'); super.chooseAudience(st, danger); return;
    }
    if (tgt >= 0) {
      const tp = this.planTarget(st, g, ci, danger, kind, tgt);
      if (tp && this.runPlan(st, g, ci, danger, tp)) { const k = 'tgt_' + tp.name; this.stat[k] = (this.stat[k] || 0) + 1; this.lastTgt = tgt;
        if (tp.after) for (const n of tp.after(this.goal)) { const k2 = 'lead_' + n; this.stat[k2] = (this.stat[k2] || 0) + 1; } return; }
      this.stat.tgt_none = (this.stat.tgt_none || 0) + 1;
      if (!kind) { super.chooseAudience(st, danger); return; }
    }
    const plan = kind === 'suzu' ? this.planSuzu(st, g, ci, danger) : this.planPino(st, g, ci, danger);
    if (plan && this.runPlan(st, g, ci, danger, plan)) { this.tacCount(plan.name); return; }
    this.tacCount('std'); super.chooseAudience(st, danger);
  }
  // CPU-5f 外周戦術を使うか(新標準のばあちゃるで、キャラ別戦術が入っているとき)
  ringOn(st) { return this.tacOn && STD_TACTICS[st.players[this.id].char] === 'ring'; }
  // 外周の帯(角度順)を盤面ごとに 1 回作る
  ringBand(st) {
    if (this.ring && this.ring.st === st) return this.ring;
    const N = st.N, c0 = (N - 1) / 2, cs = [];
    for (let i = 0; i < N * N; i++) if (!st.wall[i]) { const x = i % N, y = (i / N) | 0; cs.push({ i, x, y, d: Math.min(x, y, N - 1 - x, N - 1 - y) }); }
    const dmin = Math.min(...cs.map(c => c.d));
    const band = cs.filter(c => c.d <= dmin + STD_RING.band).sort((a, b) => Math.atan2(a.y - c0, a.x - c0) - Math.atan2(b.y - c0, b.x - c0) || a.d - b.d).map(c => c.i);
    this.ring = { st, band, pos: new Map(band.map((c, k) => [c, k])), steps: 0, laps: 0, last: -1 };
    return this.ring;
  }
  /* CPU-5f 外周を回りながら置く計画。帯の上の今の位置(一番近い帯のマス)から先の帯のマスに置き、置けなければ先へ進む。
     周回の数え方:帯の位置が前へ進んだ分を足し、帯の長さに届くごとに 1 周(記録だけ。動きには使わない) */
  planRing(st, g, ci, danger) {
    const me = st.players[this.id], N = st.N, Rg = this.ringBand(st), B = Rg.band, M = B.length, T = STD_RING;
    if (!M) return null;
    let k = Rg.pos.get(ci);
    if (k === undefined) { let bd = Infinity; B.forEach((c, j) => { const d = Math.hypot(c % N + .5 - me.x, ((c / N) | 0) + .5 - me.y); if (d < bd) { bd = d; k = j; } }); }
    else if (Rg.last >= 0) { const adv = (k - Rg.last + M) % M; if (adv > 0 && adv < M / 2) { Rg.steps += adv; while (Rg.steps >= M) { Rg.steps -= M; Rg.laps++; this.tacCount('ring_lap'); } } }
    if (Rg.pos.has(ci)) Rg.last = k;
    const cells = []; for (let j = T.ahead[0]; j <= T.ahead[1]; j++) cells.push(B[(k + j) % M]);
    let move = -1; for (let j = T.move; j < T.move + M && move < 0; j++) { const c = B[(k + j) % M]; if (Number.isFinite(g.T[c]) && danger[c] === Infinity && c !== ci) move = c; }
    const link = (i, t) => { const lk = this.audienceForecast(st, i, Math.max(t, placeLock(st, me))).links; return lk.length * T.linkW + (lk.some(f => f.owner === me.id) ? T.ownW : 0); };
    // まだ弾けていない爆風の中の候補:まっすぐ歩いて着く秒(歩数×1マスの秒＋0.05)
    const fast = new Map(), walk = this.walkFrom(st, me, ci, T.ahead[1] + 2, null), ct = cellTime(st, me, 0);
    for (const c of cells) if (danger[c] !== Infinity && walk.has(c)) fast.set(c, walk.get(c) * ct + .05);
    return { name: 'ring', cells, maxT: 2.5, score: (i, t, v) => link(i, t) - t + v * .001, move, fast };
  }
  tacCount(name) { const k = 'tac_' + name; this.stat[k] = (this.stat[k] || 0) + 1; }
  // 戦術の候補マス(plan.cells)から置く場所を選ぶ。安全・逃げ道の確かめ方は共通の判断と同じ。置けなければ plan.move へ移動
  runPlan(st, g, ci, danger, plan) {
    const me = st.players[this.id], N = st.N, lock = placeLock(st, me);
    const full = st.fws.filter(f => f.owner === me.id).length >= me.perf.maxFw;
    if (!full && plan.cells) {
      const cand = [];
      for (const i of new Set(plan.cells)) {
        const fast = plan.fast && plan.fast.get(i), t = fast !== undefined ? fast : g.T[i]; // CPU-5f 外周戦術:まだ弾けていない爆風の中へまっすぐ着く秒
        if (!Number.isFinite(t) || t > plan.maxT || fwAt(st, i % N, (i / N) | 0) || (this.ban && st.t < this.ban.until && i === this.ban.i)) continue;
        if (danger[i] !== Infinity && danger[i] > t - .1 && !(fast !== undefined && danger[i] >= t + STD_RING.slackMin)) continue;
        const at = Math.max(t, lock); if (plan.ok && !plan.ok(i, at)) continue;
        if (!this.audienceForecast(st, i, at).canScore) continue;
        const value = this.audienceValue(st, i, at);
        cand.push({ i, value, score: plan.score(i, t, value) + this.srng() * .01 });
      }
      cand.sort((a, b) => b.score - a.score);
      for (const c of cand.slice(0, 6)) {
        const fast = plan.fast && plan.fast.get(c.i), at = Math.max(fast !== undefined ? fast : g.T[c.i], lock);
        if (this.checkEscape() && !this.canEscape(st, c.i, at, danger)) { if (fast !== undefined || !this.riskOK(st, c.value)) continue; this.lateOK = true; }
        if (fast !== undefined) { const me0 = st.players[this.id], b = bfs(st, me0, Math.floor(me0.x), Math.floor(me0.y)); this.goal = c.i; this.path = pathTo(st, b, c.i) || []; this.stat.ringFast = (this.stat.ringFast || 0) + 1; return true; }
        this.goal = c.i; this.path = pathFrom(st, g, c.i) || []; this.logGoal(st, g, c.i); return true;
      }
    }
    if (plan.move >= 0 && plan.move !== ci && Number.isFinite(g.T[plan.move]) && danger[plan.move] === Infinity) {
      this.goal = -1; this.path = pathFrom(st, g, plan.move) || []; return this.path.length > 0;
    }
    return false;
  }
  // 相手の一覧(近い順)。CPU-5c:4人個人戦では首位の重みで割った距離の順(戦術の条件は実際の距離 d で見る)
  // CPU-5d:攻撃目標を攻める間(tgtLock)は目標だけ
  stdEnemies(st) { const me = st.players[this.id]; return st.players.filter(p => p.team !== me.team && !isGhost(p) && (this.tgtLock < 0 || p.id === this.tgtLock)).map(p => ({ p, d: Math.hypot(p.x - me.x, p.y - me.y) })).sort((a, b) => a.d / this.focusOf(a.p.id) - b.d / this.focusOf(b.p.id)); }
  /* 選手 p がマス oc から上下左右に歩いて行けるマスと歩数(幅優先。通れるかは p の側で blockCell)。depth 歩まで。
     stop(c) が真のマスは記録するが、その先へは広げない。Map の順は見つけた順(ピノの封鎖と CPU-5e の先回りで共用) */
  walkFrom(st, p, oc, depth, stop) {
    const N = st.N, seen = new Map([[oc, 0]]), q = [oc];
    for (let h = 0; h < q.length; h++) {
      const c = q[h], dep = seen.get(c), x = c % N, y = (c / N) | 0;
      if (stop && stop(c)) continue;
      if (dep >= depth) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, ni = ny * N + nx;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N || seen.has(ni) || blockCell(st, p, nx, ny)) continue;
        seen.set(ni, dep + 1); q.push(ni);
      }
    }
    return seen;
  }
  // マス c に爆風が届く置き場所(爆風は円・見通しなので、c を中心にした範囲と同じ)
  coverCells(st, c, R) { const N = st.N; return blastCells(st, c % N, (c / N) | 0, R).map(b => b.i); }
  // 目標マス c に一番近い、着けて安全なマス(移動先)
  nearCell(st, g, c, danger) {
    const N = st.N, cx = c % N, cy = (c / N) | 0; let best = -1, sc = Infinity;
    for (let y = Math.max(0, cy - 3); y <= Math.min(N - 1, cy + 3); y++) for (let x = Math.max(0, cx - 3); x <= Math.min(N - 1, cx + 3); x++) {
      const i = y * N + x; if (!Number.isFinite(g.T[i]) || danger[i] !== Infinity) continue;
      const s = Math.hypot(x - cx, y - cy) + g.T[i] * .1; if (s < sc) { sc = s; best = i; }
    }
    return best;
  }
  /* 神楽すず:積極的に近づき、正面から攻め、崩れた相手を追う
     追撃 chase:HP 1 か、止まっている(被弾直後)相手が chaseDist 以内 → その相手に爆風が届くマス(無敵が切れてから弾けるもの)に、近い順で置く。置けなければその相手へ寄る
     正面攻撃 front:frontDist 以内の相手の向いている正面(1〜R マス先。壁で止まる)に置く。置けなければ正面のマスへ寄る
     接近 rush:上の 2 つが無く、相手が 3 マスより遠い → 一番近い相手の今の位置へまっすぐ寄る(先読みしない) */
  planSuzu(st, g, ci, danger) {
    const me = st.players[this.id], N = st.N, R = radiusOf(me), T = STD_TAC.suzu, E = this.stdEnemies(st), fuse = me.perf.fuse;
    if (!E.length) return null;
    const ch = E.find(e => e.d <= T.chaseDist && (e.p.hp <= 1 || e.p.stun > 0));
    if (ch) {
      const oc = cellOf(st, ch.p.x, ch.p.y);
      return { name: 'chase', cells: this.coverCells(st, oc, R), maxT: T.chaseT, ok: (i, at) => ch.p.inv < at + fuse, score: (i, t, v) => -t + v * .001, move: this.nearCell(st, g, oc, danger) };
    }
    const fr = E.find(e => e.d <= T.frontDist && !e.p.stun);
    if (fr) {
      const oc = cellOf(st, fr.p.x, fr.p.y), ox = oc % N, oy = (oc / N) | 0, v = DIR4[fr.p.dir4] || DIR4.front, cells = [];
      for (let k = 1; k <= Math.ceil(R); k++) {
        const x = ox + v.x * k, y = oy + v.y * k; if (x < 0 || y < 0 || x >= N || y >= N || st.wall[y * N + x]) break;
        if (blastCells(st, x, y, R).some(b => b.i === oc)) cells.push(y * N + x);
      }
      if (cells.length) return { name: 'front', cells, maxT: T.frontT, score: (i, t, v) => -t + v * .001, move: this.nearCell(st, g, cells[0], danger) };
    }
    const far = E[0]; if (far.d <= 3) return null;
    return { name: 'rush', cells: null, move: this.nearCell(st, g, cellOf(st, far.p.x, far.p.y), danger) };
  }
  /* カルロ・ピノ:相手の逃げ道を読んでふさぎ、進む先で待ち、横や背後へ回る
     封鎖 block:blockDist 以内の相手の足元が blockDanger 秒以内に弾ける → 相手が blockDepth 歩で行ける安全なマス(逃げ先。blockExits 以下のとき)を
       爆風で覆うマスに、覆う数の多い順で置く(花火は通れるルールなので、ふさぐのは爆風で)
     先読み ambush:同じ向きに ambushSteady 秒以上動き続けている相手が ambushDist 以内 → 自分の花火が弾ける時刻の相手の位置(壁で止まる)に爆風が届くマスへ置く
     回り込み flank:flankDist 以内の相手の背後か横(flankBack マス)へ移動する。すでにその近くにいれば共通の判断 */
  planPino(st, g, ci, danger) {
    const me = st.players[this.id], N = st.N, R = radiusOf(me), T = STD_TAC.pino, E = this.stdEnemies(st), fuse = me.perf.fuse;
    if (!E.length) return null;
    for (const e of E) {
      if (e.d > T.blockDist) break;
      const p = e.p, oc = cellOf(st, p.x, p.y);
      if (!Number.isFinite(danger[oc]) || danger[oc] > T.blockDanger || p.inv > danger[oc]) continue;
      const exits = [...this.walkFrom(st, p, oc, T.blockDepth, c => c !== oc && danger[c] === Infinity).keys()].filter(c => c !== oc && danger[c] === Infinity);
      if (!exits.length || exits.length > T.blockExits) continue;
      const cover = new Map(); for (const x of exits) for (const i of this.coverCells(st, x, R)) cover.set(i, (cover.get(i) || 0) + 1);
      return { name: 'block', cells: [...cover.keys()], maxT: T.blockT, score: (i, t, v) => cover.get(i) * 10 - t + v * .001, move: -1 };
    }
    const am = E.find(e => e.d <= T.ambushDist && this.trk[e.p.id] && this.trk[e.p.id].steady >= T.ambushSteady && Math.hypot(e.p.vx, e.p.vy) > .5);
    if (am) {
      const p = am.p, at = e => { let x = p.x, y = p.y; for (let s = 0; s < e; s += .25) { const nx = x + p.vx * .25, ny = y + p.vy * .25; if (nx < 0 || ny < 0 || nx >= N || ny >= N || blockCell(st, p, Math.floor(nx), Math.floor(ny))) break; x = nx; y = ny; } return cellOf(st, x, y); };
      const pc = at(Math.min(4, am.d / me.perf.speed + fuse)), set = new Set(this.coverCells(st, pc, R));
      return { name: 'ambush', cells: [...set], maxT: T.ambushT, ok: i => set.has(i), score: (i, t, v) => -t + v * .001, move: this.nearCell(st, g, pc, danger) };
    }
    const fl = E.find(e => e.d <= T.flankDist);
    if (fl) {
      const p = fl.p, v = DIR4[p.dir4] || DIR4.front, spots = [[-v.x, -v.y], [v.y, -v.x], [-v.y, v.x]].map(([a, b]) => cellOf(st, Math.max(0, Math.min(N - .01, p.x + a * T.flankBack)), Math.max(0, Math.min(N - .01, p.y + b * T.flankBack))));
      if (spots.some(c => Math.hypot(c % N + .5 - me.x, ((c / N) | 0) + .5 - me.y) <= 1.2)) return null;
      let best = -1, bt = Infinity; for (const c of spots) { const m = this.nearCell(st, g, c, danger); if (m >= 0 && g.T[m] < bt) { bt = g.T[m]; best = m; } }
      if (best >= 0) return { name: 'flank', cells: null, move: best };
    }
    return null;
  }
  // ---------- 固有技(一斉起爆 S03):当たる見込みで決める(既存は満タンなら使う) ----------
  skillChoice(st, me, out) {
    if (!me.skill || !skillReady(st, me)) return;
    const d = SKILLS[me.skill.id]; if (d.willFail && d.willFail(st, me)) return;
    if (me.skill.id !== 'S03') { super.skillChoice(st, me, out); return; }
    const hit = new Set(); for (const f of st.fws) if (!f.det) for (const c of f.cells) hit.add(c.i);
    let score = 0;
    for (const q of st.players) {
      if (isGhost(q) || q.stun > 0 || q.inv > 0 || !hit.has(cellOf(st, q.x, q.y))) continue;
      if (q.id === me.id) score -= me.hp <= 1 ? 3 : 1.2;
      else if (q.team === me.team) score -= 1;
      else score += q.hp <= 1 ? 2.5 : 1;
    }
    const late = st.timeLeft < 4;
    if (score >= this.P.skillMin || (late && score > 0)) { out.skill = true; this.stat.skillUse++; } else this.stat.skillHold++;
  }
  // ---------- パリィ(NORMAL 以上。EASY は P.parry=0 で使わない) ----------
  /* 足元が爆風に入る花火が 0.55 秒以内に弾けるとき、避けきれなければ P.parry、避けられても敵の花火なら P.parryActive の確率で構える。
     押す時刻は爆発の parryLead 秒前 ＋ ばらつき(parrySd)。外れると受付(0.3 秒)の外になり、被弾する。押した後は parryRest 秒、次を考えない。
     正面±PARRY_RULE.halfAngle(2026-12-21 から±135°。以前は±45°)の外(背面90度)では防げないので、構えるまでの刻みに花火のほうへ小さく向きを変える(移動量はごくわずか) */
  parryStep(st) {
    const me = st.players[this.id], P = this.P;
    if (!P.parry || me.parry.slide || st.rules.hit === 'none' || st.rules.hit === 'fx') { this.parryPlan = null; return null; }
    let pp = this.parryPlan;
    if (!pp) {
      if (this.parryRest > 0 || me.parry.at !== null || st.t + 1e-9 < me.parry.readyAt || this.rollAct) return null;
      const threat = this.parryThreat(st); if (!threat || threat.f.id === this.parrySkip) return null;
      this.parrySkip = threat.f.id;
      const enemy = st.players[threat.f.owner].team !== me.team, need = !this.canOutrun(st, threat.tb);
      if (this.srng() >= (need ? P.parry : enemy ? P.parryActive : 0)) return null;
      const lead = Math.max(-.1, Math.min(.4, P.parryLead + (this.srng() + this.srng() + this.srng() - 1.5) * 2 * P.parrySd));
      pp = this.parryPlan = { x: threat.f.cx + .5, y: threat.f.cy + .5, at: st.t + threat.tb - lead, until: st.t + threat.tb + .2 };
      if (need) this.stat.parryNeed++; else this.stat.parryActive++;
      this.path = []; this.goal = -1; this.itemGoal = 0; this.mode = 'seek'; this.think = 0;
    }
    if (st.t > pp.until) { this.parryPlan = null; return null; }
    const out = { mx: 0, my: 0, place: false }, dx = pp.x - me.x, dy = pp.y - me.y, l = Math.hypot(dx, dy), v = DIR4[me.dir4] || DIR4.front;
    if (l > 1e-6 && (dx * v.x + dy * v.y) / l < Math.cos(PARRY_RULE.halfAngle) + .02) {
      const a = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
      out.mx = a.x * .05; out.my = a.y * .05;
    }
    if (st.t + 1e-9 >= pp.at) {
      out.parry = ++this.parrySeq; this.stat.parryPress++; this.parryPlan = null;
      this.parryRest = P.parryRest[0] + this.srng() * (P.parryRest[1] - P.parryRest[0]);
    }
    return out;
  }
  // 足元に最も早く届く爆発の花火と残り秒。足元の花火(向きが決まらない)と、残りが 0.55 秒より長いものは対象外
  parryThreat(st) {
    const me = st.players[this.id], ci = cellOf(st, me.x, me.y), danger = this.danger(st);
    if (!Number.isFinite(danger[ci]) || danger[ci] > .55) return null;
    let best = null;
    for (const f of st.fws) {
      if (!f.set.has(ci) || f.roll) continue;
      const tb = f.det ? 0 : Math.max(0, fwRemain(st, f));
      if (Math.hypot(f.cx + .5 - me.x, f.cy + .5 - me.y) < .45) continue;
      if (!best || tb < best.tb) best = { f, tb };
    }
    if (best && Math.abs(best.tb - danger[ci]) > .25) best.tb = danger[ci]; // 連鎖で早まる分は危険の地図の秒を使う
    return best && best.tb <= .55 ? best : null;
  }
  // いまの逃げ道で、爆発までに危険の無いマスへ着けるか
  canOutrun(st, tb) {
    const me = st.players[this.id], danger = this.danger(st);
    if (this.mode !== 'flee' || !this.path.length) return false;
    let t = 0, from = me;
    for (const w of this.path) { t += Math.hypot(w.x - from.x, w.y - from.y) / speedOf(st, me); from = w; if (danger[cellOf(st, w.x, w.y)] === Infinity) return t < tb - .05; }
    return false;
  }
  // ---------- 転がし(プレイヤーと同じ fire の押下・離し) ----------
  /* 置けるときに、上下左右の一直線 2〜8 マス先に相手がいて、間に壁・花火が無ければ、P.roll の確率で転がす。
     溜めの秒は相手までの距離に合う段階(0.3 秒=2 マス … 1 秒=8 マス)。溜めている間は止まり、足元が危険になったら取り消す */
  rollStart(st, out) {
    const me = st.players[this.id], N = st.N, cx = Math.floor(me.x), cy = Math.floor(me.y);
    if (st.fws.filter(f => f.owner === me.id && !f.remote).length >= me.perf.maxFw || fwAt(st, cx, cy) || placeLock(st, me) > 0 || me.remote) return false;
    const danger = this.danger(st); if (danger[cy * N + cx] !== Infinity) return false;
    for (const a of STD_AXES) for (let k = 1; k <= 8; k++) {
      const x = cx + a.x * k, y = cy + a.y * k;
      if (x < 0 || y < 0 || x >= N || y >= N || st.wall[y * N + x] || fwAt(st, x, y)) break;
      const opp = st.players.find(p => p.id !== me.id && !isGhost(p) && Math.floor(p.x) === x && Math.floor(p.y) === y);
      if (!opp) continue;
      if (opp.team === me.team || k < 2 || opp.stun > 0 || opp.inv > me.perf.fuse) break;
      this.actWait = .6;
      if (this.srng() >= this.P.roll) return false;
      const stage = ROLL_RULE.stages.find(s => s.distance >= k) || ROLL_RULE.stages[ROLL_RULE.stages.length - 1];
      this.rollAct = { a, until: st.t + stage.sec + .03, phase: 0 };
      out.mx = out.my = 0; out.fire = ['down']; out.place = false; this.stat.roll++;
      return true;
    }
    return false;
  }
  rollStep(st) {
    const r = this.rollAct, me = st.players[this.id], out = { mx: 0, my: 0, place: false };
    if (this.danger(st)[cellOf(st, me.x, me.y)] !== Infinity || !me.fire.held || me.fire.cancelled) {
      out.fire = ['cancel']; this.rollAct = null; this.stat.rollCancel++; this.path = []; this.think = 0; this.actWait = .5; return out;
    }
    if (st.t + 1e-9 >= r.until) { out.fire = ['up']; out.mx = r.a.x; out.my = r.a.y; this.rollAct = null; this.path = []; this.goal = -1; this.think = 0; this.actWait = .5; }
    return out;
  }
  // ---------- 押し込み(プレイヤーと同じ「花火へ向かう移動」) ----------
  /* 上下左右の正面 0.6 マス以内にある花火を 1〜3 マス押すと、相手(今の位置か爆発の時刻の先読み。最大 0.7 秒先)が爆風に入り(今の花火の位置では入らない)、
     近づいて押し終えた後も 0.8 秒以上残るとき、P.push の確率で押す(近づく移動のまま押す)。
     仲間が入るときは押さない。押し終えたら既存の判断へ戻り、足元の危険から逃げる */
  pushStart(st, out) {
    const me = st.players[this.id], N = st.N, sp = speedOf(st, me) * (fxOn(me, 'pushSpeed') ? ITEMS.pushSpeed.mul : PUSH_RULE.speed);
    for (const f of st.fws) {
      if (f.roll || f.push || f.det) continue;
      const fx = f.cx + .5, fy = f.cy + .5, rem = fwRemain(st, f);
      for (const a of STD_AXES) {
        const along = (fx - me.x) * a.x + (fy - me.y) * a.y, across = Math.abs((fx - me.x) * a.y - (fy - me.y) * a.x);
        if (along < C.PR + .5 - .02 || along > C.PR + .5 + .6 || across > .3) continue;
        const reachT = Math.max(0, along - C.PR - .5) / speedOf(st, me);
        for (let k = 1; k <= 3; k++) {
          const x = f.cx + a.x * k, y = f.cy + a.y * k;
          if (x < 0 || y < 0 || x >= N || y >= N || st.wall[y * N + x] || fwAt(st, x, y) || rem - reachT - k / sp < .8) break;
          const now = f.set, cells = blastCells(st, x, y, f.R), next = new Set(cells.map(c => c.i));
          let gain = 0, bad = false;
          for (const q of st.players) {
            if (q.id === me.id || isGhost(q) || q.stun > 0 || q.inv >= rem) continue;
            const look = Math.min(.7, rem), qi = cellOf(st, Math.max(0, Math.min(N - .01, q.x + q.vx * look)), Math.max(0, Math.min(N - .01, q.y + q.vy * look))), q0 = cellOf(st, q.x, q.y);
            if (!(next.has(qi) && !now.has(qi)) && !(next.has(q0) && !now.has(q0))) continue;
            if (q.team === me.team) bad = true; else gain++;
          }
          if (!gain || bad) continue;
          this.actWait = .6;
          if (this.srng() >= this.P.push) return false;
          this.pushAct = { a, fid: f.id, until: st.t + reachT + k / sp + .05 };
          out.mx = a.x; out.my = a.y; out.place = false; this.stat.push++;
          return true;
        }
      }
    }
    return false;
  }
  pushStep(st) {
    const p = this.pushAct, me = st.players[this.id];
    if (st.t > p.until || !st.fws.some(f => f.id === p.fid) || this.danger(st)[cellOf(st, me.x, me.y)] < .6) { this.pushAct = null; this.path = []; this.goal = -1; this.think = 0; return null; }
    return { mx: p.a.x, my: p.a.y, place: false };
  }
}
// CPU を作る(通常対戦・DEBUG・LAB・cpu_bench)。opts.brain === 'std' なら新標準CPU、ほかは既存の思考
function newCPU(id, level, seed, opts = {}) { return opts.brain === 'std' ? new StdCPU(id, level, seed, opts) : new CPU(id, level, seed, opts); }

// ===== 4b. 性能検証用の自動対戦(v0.10。検証画面 #lab と Web Worker で共用。描画・効果音・待ち時間なし) =====
/* 条件 cond の書き方
   { name:'速度Lv5 24×24', map:'l', rules:{ 既定ルールとの差分 },   ← v0.14 map はステージID・'random'(おまかせ)・古い 'l' / 's' games:100, seed:1000, rotate:true,
     entries:[ { label:'検証', lv:{ speed:5 }, cpu:'normal', useInv:false }, { label:'基準', lv:{} } ] }
   entriesは4人分固定。lv に書かない性能は Lv.3。cpu の既定は 'normal'。
   rotate:true のとき、同じ乱数の種で開始位置を回した試合を人数分行う(2人なら左右を入れ替えた2試合で1組)。
   試合 m の種は seed + floor(m / 人数)(rotate のとき)または seed + m。条件が違っても同じ種の列になる。 */
const LAB_BASE_RULES = { ...composeRules('standard'), size: 'mid', fuse: 'mid', sound: 'off', players: 4 }; // v0.12:標準ルール(スタンダード)を土台にする
/* v0.13 チーム戦の条件:cond.team = 'off' / '2v2'(entries は4人分。枠の並び=プレイヤー番号。枠1から あなたのチーム → あいてのチーム)。
   チーム戦の rotate は「開始位置の入れ替え」:同じ種で、そのままの位置と180度回した位置(チームの左右が入れ替わる)の2試合で1組。所属チームは変えない */
function labMatchSetup(cond, m) {
  if (cond.entries.length !== 4 || (cond.team && !['off','2v2'].includes(cond.team))) throw new Error('現行LABは4人個人戦・2対2のみ。旧形式は分離した検証環境で実行してください');
  const team = !!teamFormatOf(cond), rotN = team ? 2 : cond.entries.length, n = cond.entries.length, rot = cond.rotate !== false ? m % rotN : 0;
  const seed = (cond.seed || 1000) + (cond.rotate !== false ? Math.floor(m / rotN) : m);
  const at = cond.entries.map((_, e) => team ? e : (e + rot) % n); // at[e] = 枠eのキャラが入るプレイヤー番号(個人戦は開始位置も)
  const byId = []; at.forEach((id, e) => { byId[id] = e; });
  return { n, rot, seed, at, byId };
}
/* v0.13 被弾ペナルティの指定:cond.penalty = 'standard'(新標準。省略時) / 'legacy'(旧標準=v0.12相当)、cond.rules で9項目を個別に上書きできる。
   v0.12 までの条件の書き方 rules:{ invPlace:'forbid' } は、原因別の設置の指定が無ければ3つの原因すべてに当てはめる */
function labPenRules(cond) {
  const r = { ...(cond.penalty && PEN_PRESETS[cond.penalty] || {}), ...(cond.rules || {}) };
  if (r.invPlace && !PEN_CAUSES.some(c => (cond.rules || {})['place' + PEN_SUFFIX[c]] !== undefined)) for (const c of PEN_CAUSES) r['place' + PEN_SUFFIX[c]] = placeModeOf(r.invPlace);
  return r;
}
// 行動パターンの表示名(名前・重みのオブジェクト・省略=既存CPU)
function styleName(s) { if (!s || s === 'legacy') return '既存'; if (typeof s === 'string') return CPU_STYLES[s] ? CPU_STYLES[s].label : s; return s.label || '独自'; }
// 1試合を最後まで進め、枠(entries)ごとの結果の行を返す
function runMatch(cond, m) {
  const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
  const { n, rot, seed, at, byId } = labMatchSetup(cond, m);
  const tf = teamFormatOf(cond);
  const rules = { ...LAB_BASE_RULES, ...labPenRules(cond), map: cond.map || 'l', players: n, team: tf ? cond.team : 'off', ...(tf && rot ? { swap: true } : {}) };
  if (tf && n !== 4) throw new Error(`「${cond.name}」:チーム戦の entries は4人分`);
  const st = newState(rules, seed, null, byId.map(e => cond.entries[e].lv || {}), byId.map(e => cond.entries[e].passive || null), byId.map(e => cond.entries[e].skill || null)); st.started = true; // v0.38 2-2 passive:枠ごとのパッシブ 2-3A-2 skill:枠ごとの技
  byId.forEach((e, id) => { if (ABILITIES_ENABLED && cond.entries[e].skillFull) fillSkillGauge(st.players[id]); }); // 旧開始時満タン設定の休止を維持。
  const cpus = byId.map((e, id) => { const en = cond.entries[e]; return newCPU(id, en.cpu || 'normal', seed, { useInv: !!en.useInv, style: en.style, fix: en.fix, brain: en.brain, tactic: en.tactic, focus: en.focus, target: en.target, lead: en.lead }); }); // v0.27 fix:共通判断処理の切り替え(検証用。省略=v0.27)
  while (!st.ended) { step(st, cpus.map(c => c.input(st, FIXED)), FIXED); st.events = []; }
  const ms = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
  return cond.entries.map((en, e) => {
    const id = at[e], p = st.players[id];
    return {
      cond: cond.name, match: m, seed, rot, players: n, map: st.stageId, entry: e, label: en.label || `枠${e + 1}`, pos: id, // v0.14 map は実際に使ったステージID
      cpu: en.cpu || 'normal', useInv: !!en.useInv, fix: en.fix ? (typeof en.fix === 'string' ? en.fix : JSON.stringify(en.fix)) : '', lv: PERF_KEYS.map(k => p.perf.lv[k]).join(''),
      style: styleName(en.style), raw: Object.keys(p.perf.raw).length ? JSON.stringify(p.perf.raw) : '', pen: PEN_PRESET_LABEL[penPresetOf(rules)],
      ...playerStats(st, id), ms, // ms:この試合の処理時間(枠ごとに同じ値)
    };
  });
}
// 1人分の戦績(自動対戦の行とデバッグ対戦の詳細表示で共用。v0.11で runMatch から切り出した。値の意味は v0.10 と同じ)
// seekT / fleeT / walkT / goal* はCPUの判断の記録なので、人は0のまま(デバッグ表示では「対象外」と出す)
// fans/fanRatioは個人、scoreRatio/scoreUnitsと勝敗・順位は所属チーム(個人戦では本人)。旧塗装用の分析キーは0で保全。
function playerStats(st, id) {
  const cnt = counts(st), rk = ranksOf(cnt), all = cnt.reduce((x, y) => x + y, 0), share = cnt.map(c => all ? c / all * 100 : 0); // 加算型:share は全員の獲得人数に占める割合(%)
  const p = st.players[id], L = p.log, tm = p.team, others = share.filter((_, k) => k !== tm), T = st.rules.time;
  const top = rk[tm] === 1, tie = top && rk.filter(r => r === 1).length > 1;
  return {
    result: tie ? '分' : top ? '勝' : '負', rank: rk[tm], cells: 0, share: share[tm], diff: share[tm] - Math.max(...others),
    hp: p.hp, knockouts: p.knockouts, defeats: p.defeats, returns: p.returns,
    fanRatio: all ? audienceScores(st).players[id] / all : 0, fans: audienceScores(st).players[id], scoreRatio: all ? cnt[tm] / all : 0, scoreUnits: scoreUnits(cnt[tm]), fanTotal: all,
    ...Object.fromEntries(FAN_PARTS.map(k => ['fan_' + k, st.audience.parts[id][k]])), // 加算型:獲得理由別の人数
    unpainted: 0,
    dist: L.dist, enemyT: L.enemyT, repaint: L.repaint, walkPaint: L.walkPaint, placed: p.placed, maxConc: L.maxConc,
    conc: L.conc.map(c => c / T), capHits: L.capHits, denyFull: L.denyFull, chainStart: L.chainStart, chained: L.chained,
    hitTaken: L.hitTaken, hitDealt: L.hitDealt, selfHit: L.selfHit, stunT: L.stunT,
    invT: L.invT, invDist: L.invDist, invPaint: L.invPaint, invPlace: L.invPlace, invBlock: L.invBlock,
    burstPaint: L.burstPaint, invGain: L.invGain, gainRate: (L.walkPaint + L.burstPaint) / T, cellsRate: 0,
    gap: L.gapN ? L.gapSum / L.gapN : 0, gapN: L.gapN, goalN: L.goalN, goalDist: L.goalN ? L.goalDist / L.goalN : 0, goalT: L.goalN ? L.goalT / L.goalN : 0,
    seekT: L.seekT, fleeT: L.fleeT, walkT: L.walkT, denyInv: L.denyInv, invCancel: L.invCancel, atkT: L.atkT, // v0.15 atkT:攻撃モードの秒
    objHit: L.objHit, breakN: L.breakN, // v0.16 壊せる物
    passive: p.passives.join('+'), p03Hit: L.p03Hit, p04Ext: L.p04Ext, // v0.38 2-2
    skill: p.skill ? p.skill.id : '', skUse: L.skUse, skOk: L.skOk, skFail: L.skFail, skGain: L.skGain, skSpent: L.skSpent, skWarp: L.skWarp, // v0.38 2-3A-2 技('' = なし)と技の戦績
    skCells: L.skCells, skPaint: L.skPaint, skRepaint: L.skRepaint, // v0.38 2-3B 技の塗り
    skDet: L.skDet, skBurstPaint: L.skBurstPaint, skSelfStun: L.skSelfStun, skSelfStunT: L.skSelfStunT, // v0.38 2-3C
    // パッシブ('' = なし)・P03 の当たり数・P04 の延長回数
    retake: L.retake, ...Object.fromEntries(Object.entries(L.ai).map(([k, v]) => ['ai_' + k, v])), // v0.21 奪い返したマス・CPUの判断の記録(ai_ で始まる。newAiLog を参照)
    // v0.17 アイテム:itemGet 取った数 itemT 効果が効いていた秒の合計 kicks 蹴った数 itemSeekT CPUが取りに向かった秒 ig_種類/it_種類 種類ごと
    // itemSpawn / is_種類 / itemExpired:その試合に出た数・消えた数(試合ごと。全員の行で同じ値)
    itemGet: L.itemGet, itemT: ITEM_KINDS.reduce((a, k) => a + L.itemT[k], 0), kicks: L.kicks, itemSeekT: L.itemSeekT,
    ...Object.fromEntries(ITEM_KINDS.flatMap(k => [['ig_' + k, L.itemGetK[k]], ['it_' + k, L.itemT[k]], ['is_' + k, st.itemStats.spawn[k]]])),
    itemSpawn: (st.itemStats.spawn.mystery||0)+ITEM_KINDS.reduce((a, k) => a + st.itemStats.spawn[k], 0), itemExpired: st.itemStats.expired,
    // v0.13 被弾原因別
    allyHitTaken: L.allyHitTaken, allyHitDealt: L.allyHitDealt, stunEnemyT: L.stunEnemyT, stunAllyT: L.stunAllyT, stunSelfT: L.stunSelfT, lockT: L.lockT,
    // チーム。teamMode=チーム戦の形式(個人戦は '')、team=チーム番号(0=あなたのチーム)
    teamMode: st.teamFmt || '', team: tm,
    ...(st.teamFmt ? teamStats(st, tm) : {}),
  };
}
// v0.13 CSV のチームの列(デバッグ対戦・自動検証で共用。個人戦の行は空欄)
const TEAM_STAT_COLS = [['チームの結果', 't_result'], ['チームの人数', 't_size'], ['チームのファン数', 't_fans'], ['チームの支持比率(%)', r => r.t_share == null ? '' : r.t_share.toFixed(2)],
  ['チームの花火設置回数', 't_placed'], ['チームの自爆回数', 't_selfHit'], ['チームが敵を被弾させた回数', 't_enemyHitDealt'], ['チームが敵から被弾した回数', 't_enemyHitTaken'],
  ['チームの同士討ち回数', 't_friendly'], ['チームの停止時間(秒)', r => r.t_stunT == null ? '' : r.t_stunT.toFixed(2)], ['チームの設置禁止時間(秒)', r => r.t_lockT == null ? '' : r.t_lockT.toFixed(2)],
  ['チームの歩行塗りマス数', 't_walkPaint'], ['チームの花火塗りマス数', 't_burstPaint'], ['チームの塗り替えマス数', 't_repaint']];
// v0.13 チーム全体の戦績(項目名は t_ で始まる)。同士討ち(t_friendly)は仲間を被弾させた回数の合計(被弾した側では数えないので二重に数えない)
function teamStats(st, tm) {
  const cnt = counts(st), rk = ranksOf(cnt), all = cnt.reduce((x, y) => x + y, 0), tie = rk[tm] === 1 && rk.filter(r => r === 1).length > 1, mem = st.teams[tm].members.map(id => st.players[id]);
  const sum = f => mem.reduce((a, p) => a + f(p), 0);
  return {
    t_size: mem.length, t_cells: 0, t_fans: cnt[tm], t_fanRatio: all ? cnt[tm] / all : 0, t_share: all ? cnt[tm] / all * 100 : 0, t_result: tie ? '分' : rk[tm] === 1 ? '勝' : '負',
    t_placed: sum(p => p.placed), t_selfHit: sum(p => p.log.selfHit), t_enemyHitDealt: sum(p => p.log.hitDealt), t_enemyHitTaken: sum(p => p.log.hitTaken),
    t_friendly: sum(p => p.log.allyHitDealt), t_stunT: sum(p => p.log.stunT), t_lockT: sum(p => p.log.lockT),
    t_walkPaint: sum(p => p.log.walkPaint), t_burstPaint: sum(p => p.log.burstPaint), t_repaint: sum(p => p.log.repaint),
  };
}
// Web Worker の中で動くときの受け口({ job, cond, from, to } を受け取り、行をまとめて返す)
if (typeof window === 'undefined' && typeof self !== 'undefined' && typeof postMessage === 'function') {
  self.onmessage = e => {
    const { job, cond, from, to } = e.data, rows = [];
    try { for (let m = from; m < to; m++) rows.push(...runMatch(cond, m)); postMessage({ job, rows }); }
    catch (err) { postMessage({ job, error: String(err && err.stack || err) }); }
  };
}

