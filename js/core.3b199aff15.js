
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
   爆発が当たるたびに耐久力(hp。ステージの定義。省略は1)が1減り、0で床になる。壊したマスは爆発の持ち主のチームの色に塗られる */
const isBreakCh = (m, ch) => !!(m.objects && m.objects[ch] && m.objects[ch].type === 'breakable');
/* v0.17 アイテム。効果量・持続秒・出現の決まりは下の定数で変えられる
   出現:壊せる物が壊れたマスに breakChance の確率/試合開始から interval 秒ごとに床のどこかに1個(warn 秒前に場所を予告)。
   種類は ITEM_KINDS から同じ確率で選ぶ(st.itemRng。ゲームのほかの乱数とは別の列なので、アイテムを切ってもほかの結果は変わらない)。
   取るまで種類は見えない(画面は「?」)。触れたら取って、すぐ効く。life 秒取られなければ消える。爆発では消えない。
   効果は種類ごとに残り秒を持つ(pl.fx[種類])。同じ種類を取り直すと残り秒が持続秒に戻る(効果量は重ならない)。被弾しても消えない */
const ITEM_KINDS = ['speed', 'radius', 'noLock', 'minimap', 'float', 'walkPaint', 'kick'];
const ITEMS = {
  speed: { name: 'スピード強化', short: 'スピード', dur: 15, mul: 1.25 },        // 移動速度×1.25(敵陣地の鈍化はそのまま効く)
  radius: { name: '爆発範囲強化', short: '爆発範囲', dur: 15, add: 0.5 },         // 爆破半径+0.5マス(置いた時点で決まる。効果が切れても置いた花火はそのまま)
  noLock: { name: '花火配置制限無効', short: '配置制限なし', dur: 20 },          // 敵の花火で被弾した後の「置けない」を無くす(停止・無敵の秒は変えない)
  minimap: { name: 'ミニマップ表示', short: 'ミニマップ', dur: 20 },             // ミニマップを出す(画面だけ。CPU の判断は変えない)
  float: { name: '浮遊', short: '浮遊', dur: 15, mul: 0.8 },                      // 移動速度×0.8、敵陣地の鈍化を受けない
  walkPaint: { name: '敵陣地歩行塗装', short: '歩いて塗り替え', dur: 10 },        // 歩いて敵の色を塗り替えられる(敵陣地の鈍化はそのまま効く)
  kick: { name: '花火キック', short: 'キック', dur: 15, dist: 5 },                // 触れた花火を進む向きに最大 dist マス動かす
};
const ITEM_RULE = { breakChance: 0.3, interval: 10, warn: 2, life: 15 };
const itemsOn = st => st.rules.items !== 'off'; // rules.items === 'off'(検証用)でアイテムなし(v0.16 と同じ結果)
const fxOn = (pl, k) => pl.fx[k] > 0;
const itemSpeedMul = pl => (fxOn(pl, 'speed') ? ITEMS.speed.mul : 1) * (fxOn(pl, 'float') ? ITEMS.float.mul : 1); // 2つ取れば掛け算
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
  P03: Object.freeze({ id: 'P03', name: '花火範囲抽選', desc: '花火設置時に10%の確率で爆発範囲を＋1する', chance: 0.1, add: 1 }),
  P04: Object.freeze({ id: 'P04', name: 'アイテム効果すごい延長されるかもしれない', desc: '時間制の強化アイテムの効果時間を2秒延長する', itemAdd: 2 }),
});
const PASSIVE_IDS = Object.freeze(Object.keys(PASSIVES));
const hasPassive = (pl, id) => !!(pl.passives && pl.passives.includes(id));
// 渡された値(ID 1つ・ID の配列・null)を、知っている ID だけの凍結した配列にする(重なりは1つに)
// v0.38 2-3B 登録 ID の判定:表に自分で持つ名前だけ(toString・constructor・__proto__ など、オブジェクトの元から来る名前は ID ではない)
const ownId = (tbl, v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(tbl, v);
const isPassiveId = v => ownId(PASSIVES, v);
const normPassives = v => Object.freeze([...new Set((Array.isArray(v) ? v : v ? [v] : []).filter(isPassiveId))]);
// 相手の色の上での速さの倍率(床ルール「遅くなる」のとき)。P01 は鈍化量(1 − 倍率)を ×0.90 にする
const enemyFloorMul = pl => hasPassive(pl, 'P01') ? 1 - (1 - pl.perf.enemy) * PASSIVES.P01.groundSlowMul : pl.perf.enemy;
// 時間制のアイテムを取ったときの効果時間(P04 は +2秒)
const itemDurOf = (pl, k) => ITEMS[k].dur + (hasPassive(pl, 'P04') ? PASSIVES.P04.itemAdd : 0);
/* v0.38 2-3A-2 技(共通技)。パッシブと同じく、キャラクターとは分けて参加者ごとに1つ持つ(newState の skills。pl.skill = { id, gauge, max } / 技なしは null)。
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
  S03: Object.freeze({ id: 'S03', name: '一斉起爆', desc: '置かれている全員の花火を同時に起爆する', cost: 50, stunOK: true,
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
  game: ['enemyFloor', 'ownFloor', 'walkRepaint', 'hit', 'selfHit', 'steal', 'passFw', 'size', 'fuse', 'chain', 'hide',
    // v0.13 被弾原因別ペナルティ(敵の花火・仲間の花火・自分の花火ごとに 停止秒・無敵秒・無敵中の設置)
    'stunEnemy', 'invEnemy', 'placeEnemy', 'stunAlly', 'invAlly', 'placeAlly', 'stunSelf', 'invSelf', 'placeSelf'],
  display: ['view', 'minimap', 'warn', 'motion'],
  control: ['move', 'place'],
  sound: ['sound', 'bgm'], // v0.24 bgm
});
const RULESET_DEFS = {
  // スタンダード:v0.11 までの既定ルールをそのまま暫定の標準とする(v0.12)
  standard: { label: 'スタンダード', parent: null, perfOverride: {}, rules: {
    enemyFloor: 'slow', ownFloor: 'normal', walkRepaint: 'off',
    hit: 'stun', selfHit: 'stun', steal: 'off', passFw: 'pass',
    size: 'mid', fuse: 'mid', chain: 'all',
    hide: 20, // v0.6で追加。終盤に塗り割合を隠す残り秒('off'で隠さない)。集計と勝敗は変わらないが、終盤の情報量を左右するのでゲームルールとして扱う(v0.12で開発者が決定)
    // v0.13:被弾原因別ペナルティ(新しい標準。v0.12 までの invPlace:'allow' と全員共通の停止1.5秒・無敵2秒は「旧標準」として PEN_PRESETS.legacy に残す)
    stunEnemy: 1.6, invEnemy: 2, placeEnemy: 'forbid',
    stunAlly: 1.5, invAlly: 2, placeAlly: 'forbid',
    stunSelf: 1.2, invSelf: 1, placeSelf: 'allow',
  } },
  // 例(未実装):matsuri: { label: 'お祭りバトル', parent: 'standard', perfOverride: {}, rules: { size: 'large' } }
};
// ルールセットを親からたどって解決する(結果は凍結した新しいオブジェクト)
function rulesetOf(id = 'standard') {
  const d = RULESET_DEFS[id]; if (!d) throw new Error('ルールセットが無い:' + id);
  const p = d.parent ? rulesetOf(d.parent) : { rules: {}, perfOverride: {} };
  return Object.freeze({ id, label: d.label, rules: Object.freeze({ ...p.rules, ...d.rules }), perfOverride: Object.freeze({ ...p.perfOverride, ...(d.perfOverride || {}) }) });
}
const MATCH_DEFAULT = Object.freeze({ players: 2, team: 'off', cpu: 'normal', time: 90, map: STAGE_DATA.default }); // v0.14 map はステージID('random'=おまかせ)
/* v0.13 チーム編成(チームバトル。合計4人・2チーム)。sizes=[あなたのチームの人数, あいてのチームの人数]
   プレイヤー番号は「あなたのチーム(0がリーダー=人)→ あいてのチーム(最初の人がリーダー)」の順に並べる。
   人数差による性能・難易度の補正はしない(1 VS 3 は難しい形、3 VS 1 は有利な形としてそのまま遊ぶ) */
const TEAM_FORMATS = Object.freeze({
  '3v1': Object.freeze({ label: '3 VS 1', sizes: Object.freeze([3, 1]), note: 'あなたのチームが有利' }),
  '2v2': Object.freeze({ label: '2 VS 2', sizes: Object.freeze([2, 2]), note: '同じ人数' }),
  '1v3': Object.freeze({ label: '1 VS 3', sizes: Object.freeze([1, 3]), note: 'むずかしい' }),
});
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
  Object.freeze({ id: 'duel', label: 'ふたりでバトル', desc: '1対1の真剣勝負！', cast: 'あなた＋CPU1人', ruleset: 'standard', match: Object.freeze({ players: 2 }) }),
  Object.freeze({ id: 'party', label: 'みんなでバトル', desc: '4人でわいわい陣取り勝負！', cast: 'あなた＋CPU3人', ruleset: 'standard', match: Object.freeze({ players: 4 }) }),
  // v0.13 チームでバトル:人数は4人で固定。チーム編成(TEAM_FORMATS のどれか)は teamFormats から選ぶ。初めて選んだときは teamDefault
  Object.freeze({ id: 'team', label: 'チームでバトル', desc: '仲間と協力して陣取り勝負！', cast: 'あなた＋CPU3人(2チーム)', ruleset: 'standard', match: Object.freeze({ players: 4 }),
    teamFormats: Object.freeze(['3v1', '2v2', '1v3']), teamDefault: '2v2', icon: 'team' }),
  // v0.13 ストーリーモード:メニューに出すだけ(準備中。選べない)
  Object.freeze({ id: 'story', label: 'ストーリーモード', desc: 'いまは準備中です', cast: '', ruleset: 'standard', match: Object.freeze({ players: 2 }), disabled: true, icon: 'story' }),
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
   キャラの性能(PERF の stun / inv)は「Lv.3 との差」をこの値に足す(radius・fuse と同じ考え方)。いまは全員 Lv.3 なので差は0で、二重には掛からない。
   ルールにこれらの値が無いとき(古い検証コードが直接 newState に渡すルール)は v0.12 までと同じ:停止=性能の stun、無敵=性能の inv、設置=invPlace */
function pickKeys(o, keys) { const r = {}; for (const k of keys) if (o && o[k] !== undefined) r[k] = o[k]; return r; }
const PEN_CAUSES = ['enemy', 'ally', 'self']; // 優先順(同じ刻みの被弾)
const PEN_SUFFIX = { enemy: 'Enemy', ally: 'Ally', self: 'Self' };
const PEN_LABEL = { enemy: '敵の花火', ally: '仲間の花火', self: '自分の花火' };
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
    out.push({ key: 'place' + S, g: 'game', label: `${PEN_LABEL[c]}:無敵中の花火の設置`, opts: PLACE_MODES.map(([v, t]) => [v, t + (v === std['place' + S] ? '★' : '')]) });
  }
  return out;
}
// 設定画面の項目。g=区分(RULE_GROUPS)。h=見出し
const SET_DEF = [
  { h: '対戦', g: 'match' },
  { key: 'players', g: 'match', label: '人数', opts: [[2, '1対1★'], [3, '3人(CPU2人)'], [4, '4人(CPU3人)']],
    note: '3人・4人は四隅から始まり、全員ちがうキャラになります。3人のときは空いた角が1つあるため、完全には公平ではありません。' },
  { key: 'team', g: 'match', label: 'チーム編成', opts: [['off', '個人戦★'], ['3v1', '3 VS 1'], ['2v2', '2 VS 2'], ['1v3', '1 VS 3']],
    note: 'チーム戦は4人・2チーム(人数の設定より優先)。チームの色はリーダー(各チームの最初の人)のキャラの色です。' },
  { key: 'cpu', g: 'match', label: 'CPU難易度', opts: [['weak', 'EASY'], ['normal', 'NORMAL'], ['strong', 'HARD'], ['master', 'MASTER']] },
  { key: 'time', g: 'match', label: '試合時間', opts: [[60, '60秒'], [90, '90秒★'], [120, '120秒']] },
  // v0.14 戦場の広さ → ステージ(stage_list.json の順。★=既定)。おまかせは試合開始のときに選ぶ
  { key: 'map', g: 'match', label: 'ステージ', stage: true, opts: [...STAGE_IDS.map(id => [id, MAPS[id].name + (id === STAGE_DATA.default ? '★' : '')]), [STAGE_RANDOM, 'おまかせ']] },
  { h: '床のルール', g: 'game' },
  { key: 'enemyFloor', g: 'game', label: '相手の色の上', opts: [['slow', '遅くなる(60%)★'], ['normal', '普通'], ['block', '歩けない']] },
  { key: 'ownFloor', g: 'game', label: '自分の色の上', opts: [['normal', '普通★'], ['fast', '少し速い(115%)']] },
  { key: 'walkRepaint', g: 'game', label: '相手の色を歩いて塗り替え', opts: [['off', 'できない(花火だけ)★'], ['on', 'できる']],
    note: '「できる」にすると、相手の色の上で遅くなる効果がほぼ無くなります。' },
  { h: '花火のルール', g: 'game' },
  { key: 'hit', g: 'game', label: '相手(敵・仲間)の花火に巻き込まれたら', opts: [['stun', '停止+無敵★'], ['slow', '2秒減速'], ['none', '何も起きない']],
    note: '「停止+無敵」の秒数と無敵中の設置は、下の「被弾ペナルティ」で原因ごとに決まります。' },
  { key: 'selfHit', g: 'game', label: '自分の花火に巻き込まれたら', opts: [['stun', '停止+無敵★'], ['fx', '演出だけ'], ['none', '何も起きない']] },
  { key: 'steal', g: 'game', label: '巻き込まれた人の周りの床', opts: [['off', '変わらない★'], ['on', '相手の色になる']], note: '敵の花火に巻き込まれたときだけ。' },
  // v0.13 被弾原因別ペナルティ。sel:選択肢が多いので、設定画面ではボタンではなくリストで選ぶ
  { h: '被弾ペナルティ', g: 'game' },
  ...penDefs(),
  { key: 'passFw', g: 'game', label: '置いた花火の上', opts: [['pass', '通れる★'], ['block', '通れない']] },
  { key: 'size', g: 'game', label: '花火の広さ', opts: [['small', '小'], ['mid', '中★'], ['large', '大']] },
  { key: 'fuse', g: 'game', label: '弾けるまでの時間', opts: [['short', '0.9秒'], ['mid', '1.5秒★'], ['long', '2.2秒']] },
  { key: 'chain', g: 'game', label: '花火の連鎖(範囲内の花火も弾ける)', opts: [['off', '連鎖しない'], ['own', '自分の花火だけ'], ['all', '自分と相手の花火★']],
    note: '連鎖した花火は0.1秒ずつ遅れて弾けます。同じ連鎖の中で範囲が重なったマスは、先に弾けた花火の色になります。' },
  { h: '終盤のルール', g: 'game' },
  { key: 'hide', g: 'game', label: '終盤に塗り割合を隠す', opts: [['off', '隠さない'], [10, '残り10秒'], [20, '残り20秒★'], [30, '残り30秒']],
    note: '上のゲージが「? VS ?」になり、最後まで勝ち負けが分からなくなります。集計と勝敗は普段どおりです。' },
  { h: '表示', g: 'display' },
  { key: 'view', g: 'display', label: '画面の見せ方', opts: [['cam', '自分を追いかける★'], ['full', '全体表示']],
    note: '「自分を追いかける」では、画面外のCPUの方向を矢印で示します。' },
  { key: 'minimap', g: 'display', label: '小さな全体地図(ミニマップ)', opts: [['off', '出さない★'], ['on', '出す']],
    note: '「自分を追いかける」のときだけ右上に表示されます。終盤に塗り割合を隠している間は消えます。' },
  { key: 'warn', g: 'display', label: '弾ける直前の範囲の知らせ', opts: [['blink', '赤白の点滅★'], ['static', '点滅しない']],
    note: '点滅がまぶしいときは「点滅しない」にしてください(赤い外周で表示します)。' },
  { key: 'motion', g: 'display', label: '結果発表の動き', opts: [['full', 'ふつう★'], ['less', '控えめ']],
    note: '「控えめ」では、終了後のズームを短いフェードに置き換え、勝ったキャラの上下の動きを止めます。端末で「視差効果を減らす」をオンにしていると最初から控えめです。' },
  { h: '操作', g: 'control' },
  { key: 'move', g: 'control', label: '移動操作(スマートフォン)', opts: [['A', 'A:ドラッグ★'], ['B', 'B:スワイプで壁まで'], ['C', 'C:タップした場所へ']],
    note: 'PCでは、矢印キー/WASDで移動、Spaceで花火(Cはクリックした場所へ移動)。' },
  { key: 'place', g: 'control', label: '花火の置き方(スマートフォン)', opts: [['button', 'ボタン(両手)★'], ['tap', '短くタップ(片手)']],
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
const PERF_KEYS = Object.keys(PERF);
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
   mark: 仮の推しマーク(絵文字)。markAlt: 絵文字が端末で出ないとき用の仮の記号(USE_EMOJI_MARK=falseで切替)。
   stats: 5段階評価。全員3=v0.4の既定性能。1・2・4・5の実数値と「耐久」の意味は未決定のため、コアはまだ参照しない。 */
const CHARACTERS = [
  { id: 'cherry',   name: 'チェリー', color: '#FD3980', sub: null, mark: '🍒', markAlt: '♥', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, cpuStyle: 'unyielding' }, // v0.21 負けず嫌い型
  { id: 'lemon',    name: 'レモン',   color: '#00D8B8', sub: null, mark: '🍋', markAlt: '◆', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, cpuStyle: 'bold' }, // v0.21 大胆挑戦型
  { id: 'mushroom', name: 'キノコ',   color: '#22CAFB', sub: null, mark: '🍄', markAlt: '▲', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, cpuStyle: 'innocent' }, // v0.15 通常対戦のCPUは天真爛漫型
  { id: 'ant',      name: 'アリ',     color: '#C2A9E5', sub: null, mark: '🐜', markAlt: '●', stats: { speed: 3, blastRange: 3, durability: 3, placementCount: 3 }, cpuStyle: 'rational' }, // v0.21 合理達成型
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
const newSkillState = id => id ? { id, gauge: 0, max: SKILLS[id].cost } : null;
// 事前条件。満たさなければ発動しない(ボタンは非活性・消費なし)。発動後の失敗の見込みは含めない(押せて、失敗なら半額)
function skillReady(st, pl) {
  const s = pl && pl.skill; if (!s || !st.started || st.ended) return false;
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
  const s = pl.skill; if (!s || n <= 0) return 0;
  const add = Math.min(n, s.max - s.gauge); if (add > 0) { s.gauge += add; pl.log.skGain += add; }
  return Math.max(0, add);
}
// 検証用(DEBUG・自動対戦):技のゲージを満タンにする
function fillSkillGauge(pl) { if (pl.skill) pl.skill.gauge = pl.skill.max; }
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
  for (const c of cells) st.waves.push({ i: c.i, at: st.t + c.d * waveSec, o: pl.team, p: pl.id, b: 0, sk, cat: 'skill' }); // cat:'skill' 戦績は技の塗り(skPaint)
  pl.log.skCells += cells.length + extra; // extra:この発動で壊す箱の跡のマス(resolveBreaks が波を出す。v0.38 2-3C レビュー指摘 1)
  return cells.length;
}
function skillLinePaint(st, pl) {
  const cells = linePaintCells(st, pl);
  skillPaintWaves(st, pl, cells, 'S02');
  const v = DIR4[pl.dir4] || DIR4.front;
  st.events.push({ type: 'skLine', id: pl.id, x: Math.floor(pl.x) + .5, y: Math.floor(pl.y) + .5, dx: v.x, dy: v.y, n: cells.length });
  return { ok: true };
}
/* v0.38 2-3C S03 一斉起爆。予約の無い花火すべてに f.det を付ける(弾けるのは同じ刻みの step の「弾ける花火」)。
   起因の決め方(burstCause):弾ける時点で、導火線が尽きていれば通常の起爆(予約より優先)、連鎖の予定時刻なら連鎖を入れた爆発の起因、どちらでもなく予約だけなら技起爆 */
function skillDetonateAll(st, pl) {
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
  pl.inv = 0; pl.stun = pen.stun * sp.stunMul; pl.penInv = pen.inv * sp.invMul; pl.invMode = sp.place || pen.place; pl.hitCause = sp.base; pl.penSrc = skId; pl.stunBy = pl.id;
  pl.vx = pl.vy = 0; pl.log.skSelfStun++;
  st.events.push({ type: 'skSelf', id: pl.id, sk: skId, stun: pl.stun });
}
function skillSelfBlast(st, pl) {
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
// chars: プレイヤーごとのキャラクターID(省略時は既定)。性能には使わない(性能は perfLv で渡す)
// perfLv: プレイヤーごとの性能の段階 [{ speed:5 }, {}](省略・書かない項目は Lv.3)
// passives(v0.38 2-2): プレイヤーごとのパッシブ能力 [['P01'], 'P03', null, …](ID 1つか配列。省略・null は「パッシブなし」)。キャラクターとは別に渡す
// skills(v0.38 2-3A-2): プレイヤーごとの技の ID ['S01', null, …](省略・null・知らない ID は「技なし」)。キャラクターとは別に渡す
function newState(rules, seed, chars, perfLv, passives, skills) {
  const stageId = resolveStageId(rules.map, seed), m = MAPS[stageId], N = m.rows.length, wall = new Uint8Array(N * N);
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
      penInv: perf.inv, invMode: 'allow', hitCause: '', perf, log: newLog(), lastHit: null, // v0.21 lastHit:applyHit の記録
      fx: {}, kickTouch: new Set(), passives: normPassives(passives && passives[id]),
      skill: newSkillState(normSkill(skills && skills[id])), warpN: 0, skHalt: false, dir4: 'front', penSrc: '' }; }; // v0.38 2-3A-2 skill:技の状態 warpN:テレポートで移った回数(CPU が道を作り直す合図) // v0.17 fx:アイテムの効果の残り秒 kickTouch:キックで蹴らない花火(置いた直後・取った時点・止まった先で触れていたもの。離れるまで)
  const players = starts.map((s, id) => mk(id, s));
  // チームの一覧。leader=各チームの最初の人(チームの色はリーダーのキャラの色。性能の補正は無い)
  const teams = []; for (const p of players) { if (!teams[p.team]) teams[p.team] = { id: p.team, members: [], leader: p.id }; teams[p.team].members.push(p.id); }
  return {
    // paintable(占有率の分母)= 壁でないマス。壊せる物のマスは試合の始めから含める(v0.16)
    rules, stageId, N, wall, paintable: N * N - nWall, seed: seed || 1,
    // v0.16 objMax:最初の耐久力(描画用) nObj:残っている数 objHitQ:この刻みに爆発が当たった壊せる物(刻みの最後にまとめて反映)
    // breaks:壊れた記録(onObjectBroken) terrainVer:地形が変わるたびに増える(CPUが選び直す合図) objCache:blastObjs の結果
    obj, objMax: Uint8Array.from(obj), nObj, objHitQ: [], breaks: [], terrainVer: 0, objCache: new Map(),
    // v0.17 アイテム:items:出ているアイテム itemWarn:時間で出る予告 { i, at } itemNext:次に時間で出る時刻 itemRng:アイテム専用の乱数 itemStats:検証用の集計
    items: [], itemWarn: null, itemNext: ITEM_RULE.interval, itemSeq: 0, fwSeq: 0, itemRng: rng32((((seed || 1) * 2246822519) ^ 0x2545f491) >>> 0),
    skillRng: rng32((((seed || 1) * 2654435761) ^ 0x5bd1e995) >>> 0), // v0.38 2-3A-2 技専用の乱数(テレポートの行き先。技が乱数を使うときだけ引く)
    passRng: rng32((((seed || 1) * 3266489917) ^ 0x7f4a7c15) >>> 0), // v0.38 2-2 パッシブ専用の乱数(P03 の抽選。P03 を持つ人が置いたときだけ引く)
    itemStats: { spawn: Object.fromEntries(ITEM_KINDS.map(k => [k, 0])), got: Object.fromEntries(ITEM_KINDS.map(k => [k, 0])), byBreak: 0, byTime: 0, expired: 0 },
    paint: new Uint8Array(N * N), // 0=なし, 1〜4=チーム0〜3(色ではなく番号で管理。個人戦はチーム=プレイヤー)
    paintPrev: new Uint8Array(N * N), // v0.21 いまの色になる前の色(0=なし)。奪い返しの記録(log.retake)とCPUの判断にだけ使う。ルールには使わない
    players, teams, teamFmt: tf ? rules.team : '',
    fws: [], waves: [], bursts: new Map(), burstSeq: 0, t: 0, frame: 0, timeLeft: rules.time, started: false, ended: false,
    hitQ: new Map(), // v0.13 同じ刻みの「停止」の被弾の候補(プレイヤー番号→{ cause, owner })。刻みの最後に1つに決めて反映する
    events: [], rng: rng32(seed || 1), blastCache: new Map(),
    chains: new Map(), chainSeq: 0, // 連鎖ごとの記録 { n:弾けた数, claims:マス→塗る権利 }
  };
}
// 連鎖の設定。'all'=自分と相手の花火、'own'=自分の花火だけ、それ以外(未指定を含む)=連鎖なし
const chainMode = st => st.rules.chain === 'all' || st.rules.chain === 'own' ? st.rules.chain : 'off';
// 花火gが花火fの爆発で連鎖するか(壁の遮りは f.set=爆破範囲 に反映済み)。将来、キャラの能力で条件を変えるときはここ
function chainsTo(st, mode, fOwner, fSet, g) {
  if (mode === 'off' || !fSet.has(g.cy * st.N + g.cx)) return false;
  return mode === 'all' || g.owner === fOwner;
}
// 弾けるまでの残り秒(連鎖で早まった分を含む)
const fwRemain = (st, f) => Math.min(f.fuse - f.t, f.chainAt - st.t);
const cellOf = (st, x, y) => Math.floor(y) * st.N + Math.floor(x);
const fwAt = (st, cx, cy) => st.fws.find(f => f.cx === cx && f.cy === cy);
// 人数(2〜4。未指定は2=1対1)。プレイヤー0が人、1以降がCPU
// v0.13:チーム編成があるときは4人
function playerCount(rules) { if (teamFormatOf(rules)) return 4; const n = +rules.players; return n === 3 || n === 4 ? n : 2; }
// 床の値 v が「自分のチーム以外の色」か(v0.13 から盤面の値はチーム番号+1。個人戦はチーム=プレイヤーなので従来と同じ)
const isEnemyPaint = (v, team) => v !== 0 && v !== team + 1;

function blockCell(st, pl, cx, cy) {
  const N = st.N;
  if (cx < 0 || cy < 0 || cx >= N || cy >= N) return true;
  const i = cy * N + cx;
  if (st.wall[i]) return true;
  if (st.rules.passFw === 'block' && fwAt(st, cx, cy)) return true;
  if (st.rules.enemyFloor === 'block' && isEnemyPaint(st.paint[i], pl.team)) return true;
  return false;
}
function overlaps(x, y, cx, cy) { return x + C.PR > cx && x - C.PR < cx + 1 && y + C.PR > cy && y - C.PR < cy + 1; }
// 今いるマスは、花火や相手の色で塞がれても抜け出せるように通行可とする
function collides(st, pl, x, y) {
  const x0 = Math.floor(x - C.PR), x1 = Math.floor(x + C.PR), y0 = Math.floor(y - C.PR), y1 = Math.floor(y + C.PR);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
    if (!blockCell(st, pl, cx, cy)) continue;
    const N = st.N;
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
function speedOf(st, pl) {
  const v = st.paint[cellOf(st, pl.x, pl.y)];
  let m = 1;
  if (isEnemyPaint(v, pl.team) && st.rules.enemyFloor === 'slow' && !fxOn(pl, 'float')) m = enemyFloorMul(pl); // v0.17 浮遊中は敵陣地で遅くならない(v0.38 2-2 P01)
  if (v === pl.team + 1 && st.rules.ownFloor === 'fast') m = C.OWN_FAST;
  if (pl.slow > 0) m *= 0.5;
  return pl.perf.speed * m * itemSpeedMul(pl); // v0.17 アイテムの速さ(無ければ ×1)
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
// 原因ごとの被弾ペナルティ { stun, inv, place }。性能の Lv.3 との差を足す。原因別の値の無いルールでは v0.12 までと同じ
function penaltyFor(st, pl, cause) {
  const R = st.rules, S = PEN_SUFFIX[cause];
  const sm = hasPassive(pl, 'P02') ? PASSIVES.P02.stunMul : 1; // v0.38 2-2 P02:停止の秒だけ ×0.80(無敵の秒・設置は変えない)
  if (R['stun' + S] == null) return { stun: pl.perf.stun * sm, inv: pl.perf.inv, place: invPlaceMode(st) };
  return { stun: Math.max(0.05, R['stun' + S] + (pl.perf.stun - PERF.stun.lv[2])) * sm, inv: Math.max(0, R['inv' + S] + (pl.perf.inv - PERF.inv.lv[2])), place: placeModeOf(R['place' + S]) };
}
// いま無敵のせいで置けない残り秒(受けている被弾ペナルティが「置けない」のときだけ。置けるなら0)
// v0.17 花火配置制限無効:敵の花火で被弾した後の「置けない」だけを無くす(仲間・自分の花火の後は変えない。停止・無敵の秒も変えない)
const placeLock = (st, pl) => pl.invMode === 'forbid' && pl.stun <= 0 && pl.inv > 0 && !(fxOn(pl, 'noLock') && pl.hitCause === 'enemy') ? pl.inv : 0;
function tryPlace(st, pl) {
  const cx = Math.floor(pl.x), cy = Math.floor(pl.y);
  if (placeLock(st, pl) > 0) { pl.log.denyInv++; st.events.push({ type: 'deny', id: pl.id, why: 'inv' }); return false; } // 設置数・戦績は増やさない
  const mine = st.fws.filter(f => f.owner === pl.id).length;
  if (mine >= pl.perf.maxFw || fwAt(st, cx, cy)) { if (mine >= pl.perf.maxFw) pl.log.denyFull++; st.events.push({ type: 'deny', id: pl.id }); return false; }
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
  for (const q of st.players) if (fxOn(q, 'kick') && touchesCell(q, cx, cy)) q.kickTouch.add(f.id); // 置いた花火の上にいる人は、離れるまで蹴らない
  pl.placed++;
  if (mine + 1 >= pl.perf.maxFw) pl.log.capHits++;
  if (pl.inv > 0 && pl.stun <= 0) { pl.log.invPlace++; if (pl.invMode === 'cancel') { pl.inv = 0; pl.log.invCancel++; } }
  if (pl.log.lastPlaceT >= 0) { pl.log.gapSum += st.t - pl.log.lastPlaceT; pl.log.gapN++; } pl.log.lastPlaceT = st.t;
  st.events.push({ type: 'place', id: pl.id });
  return true;
}
/* 連鎖の規則
   ・弾けた花火の範囲内(壁の遮りあり)にある、まだ連鎖の予定が無い花火を、C.CHAIN秒後に弾けさせる。元の残り時間が短ければそちらが先
   ・連鎖は続く。同じ花火は一度しか弾けない(弾けた時点で st.fws から外れるため)
   ・同じ連鎖の中では「先に弾けた花火」がマスを塗る権利を持つ(claims)。同じ刻みに同じ連鎖で弾けた別の持ち主同士は、重なるマスを相殺
   ・この権利は同じ連鎖の塗りにだけ効く。ほかの花火・連鎖の塗りは従来どおり(同じ刻みに届けば相殺、後なら塗り替え)
   ・停止などの判定は通常の花火と同じ */
function burst(st, f) {
  if (!f.objs) f.objs = blastObjs(st, f.cx, f.cy, f.R); // v0.16 tryPlace を通らずに作った花火(テストなど)にも、当たる壊せる物を付ける
  const id = ++st.burstSeq, mode = chainMode(st);
  const sk = f.sk = burstCause(st, f); // v0.38 2-3C 起因(技起爆なら 'S03'。通常は '')。波・箱・連鎖の先・被弾の周りの床へ受け渡す
  const targets = mode === 'off' ? [] : st.fws.filter(g => g.chainAt === Infinity && chainsTo(st, mode, f.owner, f.set, g));
  if (f.chainAt !== Infinity && f.t < f.fuse) st.players[f.owner].log.chained++; // 連鎖で(導火線が尽きる前に)弾けた
  if (!f.chain && targets.length) { f.chain = ++st.chainSeq; st.chains.set(f.chain, { n: 0, claims: new Map() }); st.players[f.owner].log.chainStart++; }
  const ch = f.chain ? st.chains.get(f.chain) : null, team = st.players[f.owner].team; // 塗りの持ち主はチーム(v0.13。個人戦は本人)
  if (ch) {
    ch.n++;
    for (const c of f.cells) {
      const cl = ch.claims.get(c.i);
      if (!cl) ch.claims.set(c.i, { t: st.t, o: team, bs: new Set([id]) });
      else if (cl.t === st.t) { if (cl.o !== team) cl.o = -1; else cl.bs.add(id); } // 同じ段階:別のチームなら相殺、同じチーム(仲間)なら相殺しない
    }
    for (const c of f.objs) { // v0.16 壊せる物のマスも同じ規則(壊れたときに塗る波が使う)
      const cl = ch.claims.get(c.i);
      if (!cl) ch.claims.set(c.i, { t: st.t, o: team, bs: new Set([id]) });
      else if (cl.t === st.t) { if (cl.o !== team) cl.o = -1; else cl.bs.add(id); }
    }
    for (const g of targets) {
      g.chain = f.chain; g.chainAt = st.t + C.CHAIN; g.chainSk = sk; // v0.38 2-3C 連鎖の予定を入れた爆発の起因
      st.events.push({ type: 'chainLink', x1: f.cx + .5, y1: f.cy + .5, x2: g.cx + .5, y2: g.cy + .5, owner: g.owner });
    }
  }
  st.bursts.set(id, { owner: f.owner, team, x: f.cx + .5, y: f.cy + .5, pending: f.cells.length, gain: 0 });
  // 波:o=塗るチーム(相殺の判定に使う)、p=設置した人(記録用)
  for (const c of f.cells) st.waves.push(sk ? { i: c.i, at: st.t + c.d * C.WAVE, o: team, p: f.owner, b: id, c: f.chain, sk } : { i: c.i, at: st.t + c.d * C.WAVE, o: team, p: f.owner, b: id, c: f.chain });
  // v0.16 壊せる物に当たった記録。耐久力を減らすのは、この刻みの花火をすべて弾けさせた後(resolveBreaks。同時の爆発は壊れる前の地形で判定する)
  for (const c of f.objs) st.objHitQ.push({ i: c.i, d: c.d, owner: f.owner, team, b: id, c: f.chain, sk });
  st.events.push({ type: 'burst', x: f.cx + .5, y: f.cy + .5, owner: f.owner, R: f.R, chain: ch ? ch.n : 0, cid: f.chain, cx: f.cx, cy: f.cy, t: st.t });
  for (const pl of st.players) {
    if (!f.set.has(cellOf(st, pl.x, pl.y))) continue;
    const cause = hitCause(st, pl, f.owner), self = cause === 'self', mode = self ? st.rules.selfHit : st.rules.hit;
    if (mode === 'none') continue;
    if (mode === 'fx') { st.events.push({ type: 'splat', id: pl.id, self }); continue; }
    if (pl.stun > 0 || pl.inv > 0) { if (pl.inv > 0 && pl.stun <= 0) pl.log.invBlock++; continue; } // 停止中は延長・上書きなし、無敵中は無効
    if (mode === 'stun') { // 停止は刻みの最後にまとめて決める(同じ刻みの被弾は 敵>仲間>自分、同じ原因なら設置者の番号が小さい方)
      const q = st.hitQ.get(pl.id), pr = PEN_CAUSES.indexOf(cause);
      if (!q || pr < PEN_CAUSES.indexOf(q.cause) || (pr === PEN_CAUSES.indexOf(q.cause) && f.owner < q.owner)) st.hitQ.set(pl.id, { cause, owner: f.owner, sk });
      continue;
    }
    if (mode === 'slow') pl.slow = C.SLOWHIT; // 減速(DEBUG用)は従来どおりその場で反映する
    applyHit(st, pl, cause, f.owner, mode, sk);
  }
}
// 被弾を数え、イベントと「周りの床」(steal)を出す
function applyHit(st, pl, cause, owner, mode, sk) { // sk(v0.38 2-3C):当てた爆発の起因。周りの床の波へ受け渡す
  pl.hits++;
  pl.lastHit = { by: owner, cause, t: st.t, i: cellOf(st, pl.x, pl.y) }; // v0.21 最後に被弾したときの記録(だれの花火か・原因・時刻・マス)。CPU の判断にだけ使う
  const lg = pl.log, ol = st.players[owner].log;
  if (cause === 'self') lg.selfHit++; else if (cause === 'ally') { lg.allyHitTaken++; ol.allyHitDealt++; } else { lg.hitTaken++; ol.hitDealt++; }
  st.events.push({ type: 'hit', id: pl.id, self: cause === 'self', cause, mode });
  if (cause === 'enemy' && st.rules.steal === 'on') {
    const N = st.N, px = Math.floor(pl.x), py = Math.floor(pl.y), team = st.players[owner].team;
    for (let y = py - 2; y <= py + 2; y++) for (let x = px - 2; x <= px + 2; x++) {
      if (x < 0 || y < 0 || x >= N || y >= N || st.wall[y * N + x]) continue;
      if (Math.hypot(x - px, y - py) <= 1.6) st.waves.push(sk ? { i: y * N + x, at: st.t + .1, o: team, p: owner, b: 0, sk } : { i: y * N + x, at: st.t + .1, o: team, p: owner, b: 0 });
    }
  }
}
/* ===== v0.17 アイテム ===== */
const ITEM_PICKUP_R = 0.65; // v0.31 アイテム中心からの取得拡張半径(現行マスとの和集合。0.65 < √2/2 のため斜め隣接マスへは広がらない)
const ITEM_PICKUP_R2 = (ITEM_PICKUP_R + 1e-9) * (ITEM_PICKUP_R + 1e-9); // 半径0.65ちょうどの丸め誤差(例:3.15-2.5)を許容
function itemPickupTier(st, pl, it) {
  // 戻り値: 1 = 現行範囲(同マス), 2 = 拡張範囲(上下左右の隣接非壁マスで中心距離<=0.65), 0 = 取得不可
  if (cellOf(st, pl.x, pl.y) === it.i) return 1;
  const dx = pl.x - (it.x + .5), dy = pl.y - (it.y + .5);
  if (dx * dx + dy * dy > ITEM_PICKUP_R2) return 0;
  const N = st.N, cx = Math.floor(pl.x), cy = Math.floor(pl.y);
  if (cx < 0 || cy < 0 || cx >= N || cy >= N || st.wall[cy * N + cx]) return 0;
  if (cx !== it.x && cy !== it.y) return 0; // 斜め隣接マス禁止
  return 2;
}
function spawnItem(st, i, from) {
  const kind = ITEM_KINDS[Math.floor(st.itemRng() * ITEM_KINDS.length)]; // 7種類を同じ確率で
  const it = { id: ++st.itemSeq, i, x: i % st.N, y: (i / st.N) | 0, kind, born: st.t, until: st.t + ITEM_RULE.life, from };
  st.items.push(it); st.itemStats.spawn[kind]++; if (from === 'break') st.itemStats.byBreak++; else st.itemStats.byTime++;
  st.events.push({ type: 'itemSpawn', x: it.x, y: it.y, from });
  return it;
}
// 刻みごと(全員が動いた後):取る → 消える → 時間で出す(予告→出現)
function itemStep(st) {
  const N = st.N;
  if (st.items.length) {
    // 取る:現行範囲(同マス)優先 → 拡張範囲(中心半径0.65・上下左右の非壁マスのみ)。同階層に2人以上いれば中心に近い人、同距離ならアイテム乱数で抽選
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
      st.items.splice(st.items.indexOf(it), 1); giveItem(st, pl, it);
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
  const k = it.kind, was = fxOn(pl, k);
  pl.fx[k] = itemDurOf(pl, k); // 取り直しは残り秒を戻すだけ(v0.38 2-2 P04 は +2秒)
  if (hasPassive(pl, 'P04')) pl.log.p04Ext++;
  if (k === 'kick' && !was) { pl.kickTouch.clear(); for (const f of st.fws) if (touchesCell(pl, f.cx, f.cy)) pl.kickTouch.add(f.id); } // いま触れている花火は、離れるまで蹴らない
  pl.log.itemGet++; pl.log.itemGetK[k]++; st.itemStats.got[k]++;
  st.events.push({ type: 'itemGet', id: pl.id, kind: k, x: it.x, y: it.y, again: was });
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
   ・0 になったら床にする。壊したマスには、当たった爆発ごとに塗りの波を出す(ふつうのマスと同じ:弾けた時刻+距離×C.WAVE に届き、
     同じ刻みに別のチームの波が届けば相殺、連鎖の中では塗る権利 claims に従う)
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
    for (const h of hs) { const w = { i, at: st.t + h.d * C.WAVE, o: h.team, p: h.owner, b: h.b, c: h.c }; if (h.sk) w.sk = h.sk; if (h.cat) w.cat = h.cat; st.waves.push(w); const b = st.bursts.get(h.b); if (b) b.pending++; } // v0.38 2-3C 箱の跡にも起因 sk・戦績の分類 cat を受け渡す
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
  if (itemsOn(st) && st.itemRng() < ITEM_RULE.breakChance) spawnItem(st, info.i, 'break'); // v0.17 壊れたマスにアイテム(壊した人に優先権は無い)
  st.players[info.owner].log.breakN++;
  st.events.push({ type: 'break', ...info });
}
// 同じ刻みの「停止」の被弾を反映する(burst をすべて処理した後に呼ぶ。花火の処理順に左右されない)
function resolveHits(st) {
  if (!st.hitQ.size) return;
  for (const [id, h] of [...st.hitQ].sort((a, b) => a[0] - b[0])) {
    const pl = st.players[id], pen = penaltyFor(st, pl, h.cause);
    pl.stun = pen.stun; pl.penInv = pen.inv; pl.invMode = pen.place; pl.hitCause = h.cause; pl.stunBy = h.owner; pl.penSrc = '';
    applyHit(st, pl, h.cause, h.owner, 'stun', h.sk);
  }
  st.hitQ.clear();
}
// 連鎖の中の塗る権利を持つ波か(連鎖に属さない波は常に有効)
function waveOK(st, w) {
  if (!w.c) return true;
  const ch = st.chains.get(w.c); if (!ch) return true;
  const cl = ch.claims.get(w.i);
  return !!cl && cl.o === w.o && cl.bs.has(w.b);
}
// 塗りの波を反映する。同じフレームに同じマスへ別々の持ち主の塗りが届いたら、どちらも塗らない(相打ち)
// 連鎖の中で権利の無い波は塗らない(弾けた花火の獲得数の集計には数えない)
// all:届く時刻を見ずに残りの波をすべて同時に扱う(v0.21 までの時間切れの処理。v0.22 からは使わない。比べるテストのために残す)
// quiet(v0.22):加算表示のイベント(gain)を出さない(時間切れの残りの波 flushWaves)
function applyWaves(st, all, quiet = false) {
  if (!st.waves.length) return;
  const now = new Map(), rest = [];
  for (const w of st.waves) {
    if (!all && w.at > st.t) { rest.push(w); continue; }
    const prev = now.get(w.i);
    if (prev === undefined) now.set(w.i, [w]);
    else prev.push(w);
  }
  st.waves = rest;
  const useClaims = st.chains.size > 0;
  for (const [i, ws] of now) {
    const ok = useClaims ? ws.map(w => waveOK(st, w)) : null;
    // o はチーム番号。同じチーム(仲間)の波は相殺しない。塗った記録は、そのチームの最初の有効な波の設置者に付ける
    let o = -2, pw = null; // -2=塗る波なし、-1=相打ち
    for (let k = 0; k < ws.length; k++) if (!ok || ok[k]) { if (o === -2) pw = ws[k]; o = o === -2 || o === ws[k].o ? ws[k].o : -1; }
    for (let k = 0; k < ws.length; k++) {
      const w = ws[k], b = w.b && st.bursts.get(w.b);
      if (b) {
        // v0.22 加算表示:塗れたマスは、戦績(burstPaint)と同じく、そのチームの最初の有効な波(pw)の花火にだけ数える。
        // v0.21 までは、仲間の波が同じ刻みに同じマスへ届くと、両方の花火に数えていた(表示だけの重複。戦績・勝敗には使っていない)
        if (o >= 0 && w === pw && st.paint[i] !== o + 1) b.gain++;
        if (--b.pending === 0) { if (!all && !quiet) st.events.push({ type: 'gain', x: b.x, y: b.y, owner: b.owner, gain: b.gain }); st.bursts.delete(w.b); }
      }
    }
    if (o >= 0) { const pv = st.paint[i]; if (pv !== o + 1) { const po = st.players[pw.p != null ? pw.p : o]; if (pw.cat === 'skill') { po.log.skPaint++; if (pv) po.log.skRepaint++; } else { po.log.burstPaint++; if (pw.sk) po.log.skBurstPaint++; else if (po.skill) addSkillGauge(po, 1); if (pv) po.log.repaint++; if (po.inv > 0 && po.stun <= 0) po.log.invGain++; if (pv && st.paintPrev[i] === o + 1) po.log.retake++; } st.paintPrev[i] = pv; } st.paint[i] = o + 1; } // v0.21 paintPrev・retake は記録。v0.38 2-3B/2-3C 戦績の分類は cat('skill'=技の塗り skPaint・skRepaint。無し=花火の塗り)、ゲージは起因 sk(技が起こした塗りは増やさない)で分ける
  }
}
/* v0.22 時間切れのとき、弾けた花火の残りの塗りの波を反映する。
   試合が続いていたときと同じく、届く時刻の順に、1刻み(dt)ごとにまとめて反映する(同じ刻みに届く波どうしだけを同時として相殺・塗り替えを決める)。
   プレイヤーの移動・設置・アイテム・まだ弾けていない花火は進めない(st.t は最後に元に戻す)。
   v0.21 までは applyWaves(st, true) で残りの波をすべて同時として扱っていたため、届く時刻の違う波どうしが相殺されたり、後から届く波の色にならなかったりした */
function flushWaves(st, dt) {
  const t0 = st.t; let t = st.t;
  for (let n = 0; st.waves.length && n < 100000; n++) { t += dt; st.t = t; applyWaves(st, false, true); }
  st.t = t0;
}
// チームごとのマス数(配列の長さ=チーム数。個人戦はチーム=プレイヤーなので人数)
function counts(st) { const c = st.teams.map(() => 0); for (const v of st.paint) if (v) c[v - 1]++; return c; }
// 順位(1始まり)。自分より多く塗った人(チーム)の数+1。同じマス数は同じ順位
const ranksOf = cs => cs.map(a => 1 + cs.filter(b => b > a).length);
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
  // 処理順を毎回ずらして、先に処理される側の有利を無くす(1対1では [0,1] と [1,0] の交代で従来と同じ)
  const np = st.players.length, k0 = (st.frame + 1) % np, order = st.players.map((_, j) => (k0 + j) % np);
  // 歩いて塗るマス(値はチーム番号+1)。同じ刻みに別のチームが同じマスを塗ろうとしたら、どちらも塗らない。仲間どうしは相殺しない
  const claims = new Map(), claimBy = new Map(); // claimBy:記録を付ける人(そのマスを最初に塗ろうとした人)
  const kicks = []; // v0.17 この刻みに蹴る花火の候補
  for (const k of order) {
    const pl = st.players[k], ox = pl.x, oy = pl.y;
    const lg = pl.log;
    // 停止が終わった時点から、被弾の原因に応じた無敵(penInv)が始まる
    if (pl.stun > 0) { lg.stunT += dt; if (pl.penSrc) lg.skSelfStunT += dt; else if (pl.hitCause) lg['stun' + PEN_SUFFIX[pl.hitCause] + 'T'] += dt; pl.stun -= dt; if (pl.stun <= 0) { pl.stun = 0; pl.inv = pl.penInv; } }
    else if (pl.inv > 0) { const k = Math.min(dt, pl.inv); lg.invT += k; if (placeLock(st, pl) > 0) lg.lockT += k; pl.inv = Math.max(0, pl.inv - dt); }
    if (pl.slow > 0) pl.slow = Math.max(0, pl.slow - dt);
    for (const k in pl.fx) if (pl.fx[k] > 0) { lg.itemT[k] += Math.min(dt, pl.fx[k]); pl.fx[k] -= dt; if (pl.fx[k] <= 1e-9) { pl.fx[k] = 0; st.events.push({ type: 'itemEnd', id: pl.id, kind: k }); } } // v0.17 効果の残り秒
    const inp = inputs[pl.id] || {};
    pl.moved = false; pl.skHalt = false;
    if (inp.skill && pl.skill) { const r = useSkill(st, pl); if (r && r.halt) { pl.vx = pl.vy = 0; pl.skHalt = true; continue; } } // v0.38 2-3A-2 技(停止中に使える技があるので、停止の判定より前)。skHalt:この刻みは技で移動を省いた(壁などで止まった moved=false と区別する。人の操作・CPU が読む)
    if (pl.stun > 0) { pl.vx = pl.vy = 0; continue; }
    if (inp.place) tryPlace(st, pl);
    let mx = inp.mx || 0, my = inp.my || 0; const l = Math.hypot(mx, my); if (l > 1) { mx /= l; my /= l; }
    let sp = 0; // この刻みに進める量(v0.17 キックの「進もうとした位置」にも使う)
    if (mx || my) {
      sp = speedOf(st, pl) * dt;
      moveBy(st, pl, mx * sp, my * sp, sp);
      if (inp.lane) { if (mx && !my) nudgeLane(st, pl, 'y', 3 * dt); else if (my && !mx) nudgeLane(st, pl, 'x', 3 * dt); }
      pl.face = { x: mx, y: my };
    }
    if (fxOn(pl, 'kick')) { kickCheck(st, pl, mx, my, ox, oy, mx * sp, my * sp, kicks); } // v0.17 花火キック(蹴るのはこの刻みの全員が動いた後)
    const mv = Math.hypot(pl.x - ox, pl.y - oy);
    pl.moved = mv > 0.001;
    if (pl.moved) pl.dir4 = nextDir4(pl.dir4, pl.face); // v0.38 2-3B 4 方向(動いた刻みだけ。絵と技の向きに使う)
    lg.dist += mv; if (pl.inv > 0) lg.invDist += mv;
    if (isEnemyPaint(st.paint[cellOf(st, pl.x, pl.y)], pl.team)) lg.enemyT += dt;
    pl.vx = (pl.x - ox) / dt; pl.vy = (pl.y - oy) / dt;
    const N = st.N, cx = Math.floor(pl.x), cy = Math.floor(pl.y), own = pl.team + 1;
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const i = y * N + x;
      if (st.wall[i] || Math.hypot(x + .5 - pl.x, y + .5 - pl.y) >= C.WALK_R) continue;
      if (st.paint[i] === 0 || ((st.rules.walkRepaint === 'on' || fxOn(pl, 'walkPaint')) && st.paint[i] !== own)) { // v0.17 敵陣地歩行塗装
        claims.set(i, claims.has(i) && claims.get(i) !== own ? -1 : own); if (!claimBy.has(i)) claimBy.set(i, pl.id);
      }
    }
  }
  for (const [i, o] of claims) if (o > 0) {
    const by = st.players[claimBy.get(i)], lg = by.log, pv = st.paint[i];
    lg.walkPaint++; if (pv && pv !== o) lg.repaint++; if (by.inv > 0) { lg.invPaint++; lg.invGain++; }
    if (pv !== o) { if (pv && st.paintPrev[i] === o) lg.retake++; st.paintPrev[i] = pv; } // v0.21 記録
    st.paint[i] = o;
  }
  if (kicks.length) resolveKicks(st, kicks); // v0.17
  if (itemsOn(st)) itemStep(st); // v0.17 アイテムを取る・消える・時間で出る
  for (const f of st.fws) f.t += dt;
  // 弾ける花火:導火線が尽きた、または連鎖の予定時刻になった。同じ刻みに弾ける花火どうしは連鎖させず「同時爆破」として扱う
  const due = f => f.t >= f.fuse || st.t >= f.chainAt - 1e-9 || f.det; // v0.38 2-3C det:S03 の起爆の予約(同じ刻みに同時爆破)
  const done = st.fws.filter(due); st.fws = st.fws.filter(f => !due(f));
  done.forEach(f => burst(st, f));
  resolveBreaks(st); // v0.16 壊せる物
  resolveHits(st);
  applyWaves(st, false);
  { const c = st.players.map(() => 0); for (const f of st.fws) c[f.owner]++; // 同時に出ている花火の数(検証用の記録)
    for (const pl of st.players) { const k = Math.min(5, c[pl.id]); pl.log.conc[k] += dt; if (k > pl.log.maxConc) pl.log.maxConc = k; } }
  // 終わった連鎖の記録を消す(塗る権利はその連鎖の間だけ)
  if (st.chains.size) for (const id of [...st.chains.keys()]) if (!st.fws.some(f => f.chain === id) && !st.waves.some(w => w.c === id)) st.chains.delete(id);
  if (st.timeLeft <= 0) {
    // 時間切れ:弾ける前の花火は塗らない(連鎖の予定が入っていて、まだ弾けていない花火も同じ)。弾けた後の塗り広がりは反映する
    st.timeLeft = 0;
    flushWaves(st, dt); // v0.22 届く時刻の順に反映する(前は applyWaves(st, true) ですべて同時)
    for (const f of st.fws) st.events.push({ type: 'fizzle', x: f.cx + .5, y: f.cy + .5 });
    st.unburst = st.fws.filter(f => f.owner === 0).length; st.fws = [];
    st.ended = true; st.events.push({ type: 'end' });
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
/* v0.30 難易度再設計(強さの違いは性能ではなく判断の質で付ける。全難易度で修正A・C維持、立ち止まり hesitate=0、aware=true)
   weak   (EASY)  : 評価のブレ(jitter)・時間見積もりの甘さ(tauAdd)が大きく、逃げ確認も甘い。不自然な立ち止まり無しで v0.26 よわい相当
   normal (NORMAL): 適度なブレと時間見積もりの甘さ、ときどきの逃げミス。基本操作と陣取りで勝てる中級水準(v0.26 ふつうより明確に弱い)
   strong (HARD)  : 正確な評価・確実な安全確認(修正A・Cのみ、Bなし)。v0.26 つよい相当
   master (MASTER): 修正B(逃げ先位置取り posW:0.45)＋高頻度見直し＋上位集中(pickPow)・終盤敵陣下限(enemyLateFloor) */
const LEVELS = {
  weak:   { think: 1.0,  timeW: 2.5, jitter: 38,  enemyW: 1.0, enemyLate: 1.0, hitBonus: 0, flee: 0.50, minVal: 2, escape: 0.30, margin: 0.15, aware: true, hesitate: 0, tauAdd: 3.5, fix: { escPos: 'nearest' } },
  normal: { think: 0.65, timeW: 6.0, jitter: 16,  enemyW: 1.2, enemyLate: 1.2, hitBonus: 0, flee: 0.88, minVal: 4, escape: 0.78, margin: 0.25, aware: true, hesitate: 0, tauAdd: 1.2, fix: { escPos: 'nearest' } },
  strong: { think: 0.20, timeW: 7.5, jitter: 0.5, enemyW: 1.2, enemyLate: 2.0, hitBonus: 5, flee: 1.00, minVal: 5, escape: 1.00, margin: 0.30, aware: true, hesitate: 0, rate: 0.8, fix: { escPos: 'nearest' } },
  master: { think: 0.15, timeW: 7.5, jitter: 0,   enemyW: 1.2, enemyLate: 2.0, hitBonus: 5, flee: 1.00, minVal: 5, escape: 1.00, margin: 0.30, aware: true, hesitate: 0, rate: 0.8, pickPow: 8.0, enemyLateFloor: 1.35, fix: { escPos: 'pos', posW: 0.45 } },
};
/* ===== 4a. CPUの行動パターン(v0.10) =====
   難易度(LEVELS)=判断の質(考え直す間隔・ムラ・逃げの確実さ・床の速さを読むか)。行動パターン(CPU_STYLES)=何を重く見るか。2つは独立して組み合わせる。
   パターンを指定しない(style 省略・'legacy')と、v0.9までの既存CPUと同じ動き(難易度ごとに決まった重み)になる。
   重みはデータなので、表に足すか、検証画面で重みのオブジェクトを渡せば独自のパターンを作れる(将来はキャラごとの性格に使う)。
   花火を置く場所の点数
     V = wEmpty×空きマス + wEnemy×(残り30秒からは×wEnemyLate)×相手の色のマス   …自分の未爆発の花火と重なるマスは数えない
       + wHit×(弾ける時刻に範囲にいそうな相手の人数。相手の動きを hitLook 秒まで先読み)
       + wNear×Σ(nearR マス以内の相手の近さ。正=相手に近づく、負=相手から離れる)
       + wChain×(連鎖でつながる花火の数。自分の花火、連鎖設定が「自分と相手」なら相手の花火も)
       + wTrap×(囲い込める相手の人数。置いた花火と出ている自分の花火の範囲から、相手が弾ける前に抜け出せない)
     点数 = mode 'linear':V − wTime×移動秒 / 'rate':V ÷ (移動秒 + tau) × 3(1秒あたりの獲得)
     V が minVal 未満の場所には置かない
   安全
     escape:置く前に逃げ切れるか調べる / margin:逃げるのに必要な余裕(秒。難易度の値に足す) / pad:花火の範囲の周り何マスまで危険と見るか
     riskK:逃げ切れなくても置く条件。V ≥ riskK × 自爆の損(自分の塗る速さ[マス/秒] × 自爆の停止秒)なら置く。Infinity=逃げ切れない場所には置かない
     flee:危険なマスにいたら逃げる / safeFlee:逃げる道も、途中で弾ける範囲を避ける(既存CPUは最短の安全なマスへまっすぐ逃げる)
     ignoreDanger:花火の危険をまったく見ない(検証用)
     slack:出ている花火の範囲の中でも、弾けるまで slack 秒以上あれば置きに行ってよい(連鎖を作るため。0=範囲の中には入らない)。
       slack があるパターンは、置いた直後にすぐ逃げず、まず続けて置ける場所を探す(見つからなければ逃げる)
   v0.15 天真爛漫型(innocent:true)だけが使う値
     atkR:攻撃モードに入る敵の距離(マス。自分と敵のマスの中心の直線距離)。この範囲に止まっていない敵(仲間は除く)が1人でもいれば攻撃モード
     攻撃モードの点数 V = (いつもの塗りの点数) + atkHit×(弾ける時刻に範囲にいそうな、範囲内の敵の人数。先読みは hitLook 秒まで)
                         + atkTrap×(囲い込める範囲内の敵の人数) + atkNear×Σ(atkR マス以内の敵の近さ 1−距離/atkR)
       塗りより敵への被弾を優先するため atkHit・atkTrap を塗りの点数(1マス=1)より十分大きくする。攻撃モードでは点数の一番高い場所を選ぶ
     pick:攻撃モードでないとき、点数の順位1位〜n位の候補を選ぶ確率。候補が n 件より少なければ、ある候補の確率を合計1に直して選ぶ
     行動先は既存の判断周期(目標が無効になったとき・難易度の think 秒ごとの見直し)でだけ選び直す。見直しのときに攻撃モードへ切り替わったら、目標を選び直す
   v0.21 キャラの性格(大胆挑戦型・負けず嫌い型・合理達成型)で使う値。既定の値(下の CPU_STYLE_BASE)では何もしない(ほかの思考の動きは変わらない)
     bigFrom・bigW:塗りの見込み(空き+敵の色のマス)が bigFrom を超えた分に bigW を掛けて足す(大きな塗りを好む)
     riskMinV:逃げ切れない場所に置くのは、点数 V が riskMinV 以上のときだけ(riskK の条件と両方を満たすとき)
     itemMul:アイテムを取りに行く価値の倍率 / itemTimeW:取りに行く道のりの損の倍率(大きいほど遠いアイテムを取らない)
     misRate・misDur:置きに向かって歩いている間、1秒あたり misRate の確率で、misDur 秒だけ違う向き(ほかの3方向から乱数)に歩く
     hitPaintMin:wHit・wTrap(相手を巻き込む加点)は、その場所の塗りの見込みが hitPaintMin マス以上のときだけ付ける(陣取りに得なときだけ攻撃する)
     commit:目標を簡単には変えない(合理達成型)
       見直しで目標をやめるのは、目標が弾ける時刻が着く時刻より後(着いたときに危ない)・目標に花火がある・上限・点数が minVal×commitKeep 未満・道の途中が危ない、のどれか
       0.4秒動けないときは、同じ目標への道を選び直す(迂回。commitReroute 回まで)。目標に commitMaxT 秒かかっても着かなければあきらめ、そのマスを banT 秒は選ばない
     wRetake・retakeMem:自分のチームの色だったのに相手に取られたマス(取られてから retakeMem 秒以内)を、範囲に1マス入れるごとに wRetake を足す
     revT・revR・revHit・revTrap・revNear:敵の花火で被弾したら、その敵を revT 秒「仕返しの相手」にする。相手が revR マス以内にいるとき、
       弾ける時刻に範囲にいそうなら revHit、囲い込めるなら revTrap、近さ(1−距離/revR)×revNear を足す。仲間の花火・自分の花火での被弾では決めない
     spotN・spotR・spotMem・spotCost:spotMem 秒以内に、同じ場所(spotR マス以内)で spotN 回被弾したら、その周り spotR マスを目標にせず、
       通るときは1マス spotCost 秒の遠回りとして道を選ぶ(別経路を検討する)
     behindGap・behindEnemyMul:自分のチームのマス数が、いちばん多い相手のチームより behindGap マス以上少ない(劣勢)ときは、敵の色のマスの重みを behindEnemyMul 倍にする */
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
  cautious:  { label: '慎重型', group: 'パターン', note: '被弾回避を最優先。逃げの余裕を大きく取り、花火の周り1マスも危険と見て、相手から離れる',
               wTime: 6, wEnemy: 1.0, margin: 0.15, pad: 1, wNear: -1.5, minVal: 5, safeFlee: true },
  territory: { label: '陣取り特化型', group: 'パターン', note: '1秒あたりの獲得を最大にする。逃げの余裕は小さく、得が大きければ自爆も受け入れる',
               mode: 'rate', tau: 0.6, wEnemy: 1.1, margin: -0.2, riskK: 0.7, minVal: 3 },
  balance:   { label: 'バランス型', group: 'パターン', note: '獲得と移動時間を比べる。逃げ切れない場所は、得が自爆の損の2倍以上のときだけ選ぶ',
               mode: 'rate', tau: 0.8, wEnemy: 1.2, wEnemyLate: 1.5, wHit: 3, riskK: 2 },
  invader:   { label: '敵陣侵攻型', group: 'パターン', note: '相手の色の塗り替えを強く狙う。空きマスの価値は低め',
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
  innocent:  { label: '天真爛漫型', group: 'パターン', note: '被弾を気にしない。近く(5マス)に敵がいれば塗りより敵を巻き込む場所を狙い、いなければ被弾無視型の上位5か所から確率で選ぶ',
               mode: 'rate', tau: 0.6, escape: false, flee: false, ignoreDanger: true, minVal: 3,
               innocent: true, atkR: 5, atkHit: 30, atkTrap: 30, atkNear: 3, pick: [0.40, 0.25, 0.15, 0.10, 0.10] },
  // --- v0.21 キャラの性格(通常対戦でキャラに割り当てる。値はすべて暫定。勝率での調整はしていない) ---
  bold:       { label: '大胆挑戦型', group: 'パターン', note: '小さな塗りより大きな塗り・連鎖を狙う。得が大きければ逃げ切れない場所にも置く。アイテムを積極的に取る。被弾しても慎重にならない。ときどき歩く向きを間違える',
                mode: 'rate', tau: 0.8, wEnemy: 1.3, minVal: 10, bigFrom: 14, bigW: 1.5, wChain: 6, slack: 1.0,
                riskK: 1.0, riskMinV: 14, margin: -0.1, itemMul: 2.0, misRate: 0.06, misDur: 0.3 },
  unyielding: { label: '負けず嫌い型', group: 'パターン', note: 'バランス型がもと。取られた自分の陣地を奪い返し、自分を被弾させた敵を狙う。同じ場所で何度も被弾したら別の道を通る。劣勢なら敵の陣地を強く狙う',
                mode: 'rate', tau: 0.8, wEnemy: 1.2, wEnemyLate: 1.5, wHit: 3, riskK: 2,
                wRetake: 1.5, retakeMem: 20, revT: 15, revR: 6, revHit: 20, revTrap: 20, revNear: 4,
                spotN: 2, spotR: 1, spotMem: 30, spotCost: 0.6, behindGap: 5, behindEnemyMul: 2.0 },
  rational:   { label: '合理達成型', group: 'パターン', note: '塗れる見込みと移動時間から効率の良い目標を選び、決めた目標は簡単に変えない。逃げの余裕を大きく取り、相手から少し離れる。陣取りに得なときだけ敵を狙う。道が塞がれたら迂回する',
                mode: 'rate', tau: 0.8, wEnemy: 1.2, wEnemyLate: 1.3, margin: 0.15, safeFlee: true, wNear: -1, nearR: 4,
                wHit: 4, wTrap: 8, hitPaintMin: 6, itemTimeW: 1.3,
                commit: true, commitKeep: 0.5, commitReroute: 2, commitMaxT: 8, banT: 5 },
  // --- 評価方式の比較用(基準=バランスに近い直線評価から、1つの観点だけを強める) ---
  evalGain:   { label: '評価:獲得マス数重視', group: '評価方式', wTime: 1 },
  evalTime:   { label: '評価:移動時間重視', group: '評価方式', wTime: 14 },
  evalRate:   { label: '評価:単位時間効率重視', group: '評価方式', mode: 'rate', tau: 0.8 },
  evalEnemy:  { label: '評価:敵陣の塗り替え重視', group: '評価方式', wEmpty: 0.8, wEnemy: 3 },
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
  if (chainMode(st) !== 'off') { fillDanger(d, chainForecast(st), id, R); return d; } // 連鎖で早まる爆破も危険として見る
  for (const f of st.fws) {
    const hurts = f.owner === id ? R.selfHit === 'stun' || R.selfHit === 'slow' : R.hit !== 'none';
    if (!hurts) continue;
    const rem = f.fuse - f.t; for (const c of f.cells) if (rem < d[c.i]) d[c.i] = rem;
  }
  return d;
}
// 1マス進むのにかかる秒数(床の種類で変わる)
function cellTime(st, pl, i, aware = true) {
  if (!aware) return 1 / (pl.perf.speed * itemSpeedMul(pl));
  const v = st.paint[i]; let m = 1;
  if (isEnemyPaint(v, pl.team) && st.rules.enemyFloor === 'slow' && !fxOn(pl, 'float')) m = enemyFloorMul(pl); // v0.17 浮遊(v0.38 2-2 P01)
  if (v === pl.team + 1 && st.rules.ownFloor === 'fast') m = C.OWN_FAST;
  if (pl.slow > 0) m *= 0.5;
  return 1 / (pl.perf.speed * m * itemSpeedMul(pl)); // v0.17 アイテムの速さ
}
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
/* v0.17 CPU のアイテムの取り方(全CPU共通・効率重視)
   取る前は種類が分からないので、7種類の「見込みの得(塗れるマス数に直した値)」の平均を、取りに行く価値 V とする。
   取りに行く道のりの秒 t のあいだ塗る量が減る損を t × rate(この試合のここまでの1秒あたりの塗り。下限 minRate)と見て、
   V − t × rate > 0 のときだけ取りに行く(いちばん得の大きいアイテム)。消えるまでに着けないアイテムは見ない。
   value は効果が持続秒いっぱい効いたときの見込み(調整用の定数)。すでに効いている種類は残り秒の分だけ得を減らす。
   ミニマップは画面だけの効果なので 0(CPU の考える力は変えない)。
   キャラごとの好み:CHARACTERS の itemPref:{ 種類: 倍率 }(省略は1)を見込みに掛ける(いまは どのキャラも設定なし) */
const ITEM_CPU = { value: { speed: 9, radius: 10, noLock: 3, minimap: 0, float: 2, walkPaint: 8, kick: 1 }, minRate: 1.5 };
const charItemPref = (pl, k) => { const c = CHARACTERS.find(c => c.id === pl.char); return c && c.itemPref && c.itemPref[k] != null ? c.itemPref[k] : 1; };
// v0.16 出ている花火が当たる予定の回数(壊せる物のマス → 回数)。同じ刻み・同じ花火の数のあいだは作り直さない
function pendObjDmg(st) {
  const c = st._pod; if (c && c.frame === st.frame && c.n === st.fws.length && c.tv === st.terrainVer) return c.map;
  const map = new Map(); for (const f of st.fws) for (const o of f.objs || NO_OBJ) map.set(o.i, (map.get(o.i) || 0) + 1);
  st._pod = { frame: st.frame, n: st.fws.length, tv: st.terrainVer, map }; return map;
}
/* ===== 4c. v0.27 CPU共通判断処理の改善(全CPU共通。キャラの思考・難易度の値は変えない) =====
   A escBound  :逃げ切り判定を「安全なマスの境目に入る秒」で測る(当たり判定はプレイヤーの中心がいるマスで決まるため)。
                 範囲から最後に出るマスの境目まで(出た後に範囲へ戻る道なら、最後に出るところ)。安全の余裕(難易度+思考の margin)は変えない
   B escPos    :逃げ先の選び方。'nearest'=v0.26 まで(いちばん早く着ける安全なマス)
                 'pos'=間に合う安全なマスの中から「着く秒 − posW × 周りの塗れるマスの割合」が小さいマスを選ぶ(逃げた後に前へ残る)。
                 周り=逃げ先から posR マス以内(壁は除く)。塗れるマス=空き・相手の色で、自分の花火・仲間の花火が塗る予定のマスは除く。
                 時刻の安全は今までどおり床の速さを読んだ道と時刻で確かめる。間に合う候補が無いときは v0.26 と同じ(いちばん早いマス)
                 比べた別の方法(検証用):'cells'=マス数が少ない道 / 'stay'=置いた場所に近い / 'noHome'=自分の床の逃げ先に posHome 秒の損
   C pauseStuck:迷って立ち止まっている間(hesitate)は「動けない」と数えない(目標を捨てて選び直さない)。hesitate の値は変えない
   検証用:new CPU(…, { fix }) か #lab の entries の fix で一部を切れる。fix:'v26' は A・B・C をすべて v0.26 の処理にする */
const CPU_FIX = Object.freeze({ escBound: true, escPos: 'pos', pauseStuck: true, posW: 0.6, posR: 2, posHome: 0.3 });
const CPU_FIX_V26 = Object.freeze({ ...CPU_FIX, escBound: false, escPos: 'nearest', pauseStuck: false });
function resolveFix(f) { return f === 'v26' ? CPU_FIX_V26 : f && typeof f === 'object' ? { ...CPU_FIX, ...f } : CPU_FIX; }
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
    this.seenHit = null; this.rev = null; this.hitLog = []; this.spotCostMap = null; this.avoid = null; this.lostAt = null; this.behind = false; // 負けず嫌い型
  }
  // v0.17 取りに行くアイテム(説明は ITEM_CPU の上)。g:いまの位置からの移動時間(危険を避けた道)
  itemPlan(st, g) {
    if (!st.items.length) return null;
    const me = st.players[this.id], rate = Math.max(ITEM_CPU.minRate, (me.log.walkPaint + me.log.burstPaint) / Math.max(st.t, 10));
    let V = 0; for (const k of ITEM_KINDS) V += ITEM_CPU.value[k] * charItemPref(me, k) * (1 - (fxOn(me, k) ? me.fx[k] / itemDurOf(me, k) : 0)); // v0.38 2-2 P04 の延長分も持続秒に含める
    V /= ITEM_KINDS.length;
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
  /* v0.23 地形が変わった後の道の探し直し(目標は変えない)。いまの道の行き先へ、いまの地形で最短の道を探す。
     目標の番号・目標を決めた時刻・各回数・行動を選ぶ乱数(rng)は変えない(乱数は道専用の prng を使う)。着けなければ false(既存の決まりで目標を選び直す) */
  repath(st, danger) {
    const me = st.players[this.id], N = st.N, ci = cellOf(st, me.x, me.y), last = this.path[this.path.length - 1], to = cellOf(st, last.x, last.y);
    const g = dijkstra(st, me, ci, danger, 0, null, this.L.aware, this.prng, this.S ? this.spotCostMap : null), p = pathFrom(st, g, to);
    if (!p) { me.log.ai.repathFail++; return false; }
    this.path = p; me.log.ai.repath++; return true;
  }
  /* v0.23 天真爛漫型:見直しのときの攻撃モード。近くに敵が来て攻撃モードでなければ true(目標を選び直す)。離れたら攻撃モードを解く(目標はそのまま)。
     v0.22 までは true にしても、後のアイテム・目標・歩きの判断で上書きされ、選び直さなかった */
  atkReview(st) { const near = this.atkTargets(st).length > 0; if (near && !this.atk) return true; this.atk = near; return false; }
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
  fleeCheck(st, danger) {
    const sig = this.dangerSig(st), keep = () => { this.fleeSig = sig; this.fleeD = Float64Array.from(danger); this.fleeDT = st.t; };
    if (this.path !== this.fleeRef) { this.fleeRef = this.path; keep(); return; } // 道を作ったばかり(いまの危険で作った)
    if (sig === this.fleeSig) return;
    const D0 = this.fleeD, el = st.t - this.fleeDT; keep(); const me = st.players[this.id]; me.log.ai.fleeChk++;
    if (this.pathSafe(st, danger, i => danger[i] < D0[i] - el - 1e-3)) return;
    if (this.rng() <= (this.S && !this.S.flee ? -1 : this.L.flee)) { const p = this.path; this.flee(st, danger); if (this.path !== p) me.log.ai.reflee++; this.fleeRef = this.path; }
  }
  goItem(st, g, ip) { this.goal = -1; this.itemGoal = ip.it.id; this.path = pathFrom(st, g, ip.it.i) || []; st.players[this.id].log.ai.itemGo++; }
  /* v0.16 花火を (x, y) に置いたとき、この爆発で壊れる壊せる物の数(壊したマスは自分のチームの色になるので、空きマスと同じ点にする)。
     耐久力 − 出ている花火が当たる数 = 1 のものだけ(ほかの花火で壊れる予定のもの・まだ壊れないものは数えない)。仲間の花火が当たる予定のマスは数えない */
  objGain(st, x, y, R, ownPend) {
    const os = blastObjs(st, x, y, R); if (!os.length) return 0;
    const pd = pendObjDmg(st); let n = 0;
    for (const c of os) if (!ownPend.has(c.i) && st.obj[c.i] - (pd.get(c.i) || 0) === 1) n++;
    return n;
  }
  enemyW(st) { return st.timeLeft < 30 ? this.L.enemyLate : this.L.enemyW; }
  minVal() { return this.S ? this.S.minVal : this.L.minVal; }
  margin() { return this.S ? this.L.margin + this.S.margin : this.L.margin; }
  value(st, i, ownPend, arrive) {
    if (this.S) return this.valueS(st, i, ownPend, arrive);
    const me = st.players[this.id], N = st.N, cells = blastCells(st, i % N, (i / N) | 0, radiusOf(me)), ew = this.enemyW(st); // v0.17 半径はアイテム込み
    let v = 0;
    // 空き床は1、自分以外の誰かの床は ew(多人数でも、どの相手の床も同じ価値)
    for (const c of cells) { if (ownPend.has(c.i)) continue; const p = st.paint[c.i]; v += p === 0 ? 1 : isEnemyPaint(p, me.team) ? ew : 0; }
    if (st.nObj) v += this.objGain(st, i % N, (i / N) | 0, radiusOf(me), ownPend); // v0.16 壊せる物は空きマスと同じ1点
    if (this.L.hitBonus) {
      // 相手の進行方向を読む:弾ける時刻に相手がいそうなマス(多人数ではだれか1人でも巻き込めそうなら加点。加点は1回)
      const tb = (arrive || 0) + me.perf.fuse;
      for (const opp of st.players) {
        if (opp.team === me.team || opp.stun > 0 || opp.inv >= tb) continue; // v0.13 自分と仲間は狙わない
        const px = Math.max(0, Math.min(N - .01, opp.x + opp.vx * Math.min(tb, 1.2))), py = Math.max(0, Math.min(N - .01, opp.y + opp.vy * Math.min(tb, 1.2)));
        const pi = cellOf(st, px, py);
        if (cells.some(c => c.i === pi)) { v += this.L.hitBonus; break; }
      }
    }
    /* 連鎖で相手の花火を誘爆させる狙いは入れていない。導火線の長さが全員同じなので、後から置いた花火が
       先に置かれた花火より先に弾けることは無く、自分から相手の花火を早めることはできないため(相手が自分の花火の
       範囲に置いたときは自動で誘爆する)。将来、能力で導火線の長さが変わるときに検討する */
    return v;
  }
  // 行動パターンの点数 V(移動時間を引く前)。式は CPU_STYLES の説明を参照
  valueS(st, i, ownPend, arrive) {
    const S = this.S, me = st.players[this.id], N = st.N, x = i % N, y = (i / N) | 0, cells = blastCells(st, x, y, radiusOf(me)); // v0.17 半径はアイテム込み
    let empty = 0, enemy = 0;
    for (const c of cells) { if (ownPend.has(c.i)) continue; const p = st.paint[c.i]; if (p === 0) empty++; else if (isEnemyPaint(p, me.team)) enemy++; }
    if (st.nObj) empty += this.objGain(st, x, y, radiusOf(me), ownPend); // v0.16 壊せる物は空きマスと同じ扱い
    const lateW = st.timeLeft < 30 ? Math.max(S.wEnemyLate, this.L.enemyLateFloor || 1) : 1; // v0.30 MASTER: 終盤の敵陣重み下限
    const ew = S.wEnemy * lateW;
    let v = S.wEmpty * empty + (this.behind ? ew * S.behindEnemyMul : ew) * enemy; // v0.21 負けず嫌い型:劣勢なら敵の色を重く見る
    if (S.bigW && empty + enemy > S.bigFrom) v += S.bigW * (empty + enemy - S.bigFrom); // v0.21 大胆挑戦型:大きな塗り
    if (S.wRetake && this.lostAt) v += S.wRetake * this.lostCount(st, cells, ownPend); // v0.21 負けず嫌い型:奪い返し
    const atkOK = !S.hitPaintMin || empty + enemy >= S.hitPaintMin; // v0.21 合理達成型:陣取りに得なときだけ相手を狙う
    if (S.wHit && atkOK) {
      const tb = (arrive || 0) + me.perf.fuse;
      for (const opp of st.players) {
        if (opp.team === me.team || opp.stun > 0 || opp.inv >= tb) continue; // v0.13 自分と仲間は狙わない
        const k = Math.min(tb, S.hitLook), px = Math.max(0, Math.min(N - .01, opp.x + opp.vx * k)), py = Math.max(0, Math.min(N - .01, opp.y + opp.vy * k));
        const pi = cellOf(st, px, py); if (cells.some(c => c.i === pi)) v += S.wHit;
      }
    }
    if (S.wNear) for (const opp of st.players) {
      if (opp.team === me.team) continue;
      const d = Math.hypot(opp.x - x - .5, opp.y - y - .5); if (d < S.nearR) v += S.wNear * (1 - d / S.nearR);
    }
    if (S.wTrap && atkOK) v += S.wTrap * this.trapCount(st, x, y, cells, arrive || 0);
    if (S.innocent && this.atk) v += this.atkValue(st, x, y, cells, arrive || 0);
    if (this.rev) v += this.revValue(st, x, y, cells, arrive || 0); // v0.21 負けず嫌い型:仕返しの相手
    if (S.wChain) {
      const mode = chainMode(st);
      if (mode !== 'off') {
        let links = 0; const has = j => cells.some(c => c.i === j);
        for (const f of st.fws) { if (mode === 'own' && f.owner !== this.id) continue; if (f.set.has(i) || has(f.cy * N + f.cx)) links++; }
        v += S.wChain * links;
      }
    }
    return v;
  }
  // v0.15 天真爛漫型:攻撃モードの対象(atkR マス以内の、止まっていない敵。仲間は対象にしない)
  atkTargets(st) {
    const me = st.players[this.id], R = this.S.atkR;
    return st.players.filter(o => o.team !== me.team && o.stun <= 0 && Math.hypot(o.x - me.x, o.y - me.y) <= R);
  }
  // v0.15 天真爛漫型:攻撃モードの加点(説明は CPU_STYLES の上)。囲い込みは範囲内の敵だけを数える
  atkValue(st, x, y, cells, arrive) {
    const S = this.S, me = st.players[this.id], N = st.N, tg = this.atkTargets(st); if (!tg.length) return 0;
    const tb = arrive + me.perf.fuse; let v = 0;
    for (const opp of tg) {
      const d = Math.hypot(opp.x - x - .5, opp.y - y - .5); if (d < S.atkR) v += S.atkNear * (1 - d / S.atkR);
      if (opp.inv >= tb) continue;
      const k = Math.min(tb, S.hitLook), px = Math.max(0, Math.min(N - .01, opp.x + opp.vx * k)), py = Math.max(0, Math.min(N - .01, opp.y + opp.vy * k));
      const pi = cellOf(st, px, py); if (cells.some(c => c.i === pi)) v += S.atkHit;
    }
    if (S.atkTrap) v += S.atkTrap * this.trapCount(st, x, y, cells, arrive, tg); // 範囲外の敵は数えない
    return v;
  }
  // v0.21 負けず嫌い型:範囲に入る「取られた自分の陣地」のマス数(取られてから retakeMem 秒以内。いまも敵の色のもの)
  lostCount(st, cells, ownPend) {
    const me = st.players[this.id], lim = st.t - this.S.retakeMem; let n = 0;
    for (const c of cells) if (!ownPend.has(c.i) && isEnemyPaint(st.paint[c.i], me.team) && this.lostAt[c.i] >= lim) n++;
    return n;
  }
  // v0.21 負けず嫌い型:仕返しの相手を狙う加点(説明は CPU_STYLES の上)。相手が止まっている・revR マスより遠いときは0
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
  // v0.21 負けず嫌い型:場所を選ぶ前に、盤面と自分の被弾を見て記憶を更新する(劣勢か・取られた陣地・仕返しの相手・避ける場所)
  observe(st) {
    const S = this.S, me = st.players[this.id], N = st.N, A = me.log.ai;
    if (S.behindGap) { const cs = counts(st); let mx = 0; cs.forEach((c, k) => { if (k !== me.team && c > mx) mx = c; }); this.behind = mx - cs[me.team] >= S.behindGap; }
    if (S.wRetake) {
      if (!this.lostAt) this.lostAt = new Float64Array(N * N).fill(-Infinity);
      for (let i = 0; i < N * N; i++) {
        const lost = isEnemyPaint(st.paint[i], me.team) && st.paintPrev[i] === me.team + 1; // 自分のチームの色から敵の色に変わったマス
        if (!lost) this.lostAt[i] = -Infinity; else if (this.lostAt[i] === -Infinity) this.lostAt[i] = st.t; // 時刻は気づいたとき
      }
    }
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
  // 囲い込み:候補の花火と出ている自分の花火の範囲から、弾ける前に抜け出せない相手の人数
  // 弾ける時刻は連鎖で早まる分も入れる(出ている花火の範囲に置くと、その花火の0.1秒後に弾ける)。導火線どおりでは相手はほぼ必ず歩いて抜け出せる
  // 相手は床の速さを無視した最短の歩数で逃げるものとして数える(相手の判断は読まない)
  trapCount(st, x, y, cells, arrive, only = null) { // only(v0.15):数える相手を限る(天真爛漫型の攻撃対象)
    const N = st.N, me = st.players[this.id]; let n = 0, blocked = null, tb = -1;
    for (const opp of st.players) {
      if (opp.team === me.team || opp.stun > 0 || (only && !only.includes(opp))) continue;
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
  // 逃げ切れない場所でも置いてよいか(行動パターンの riskK)。自爆の損 = 自分の塗る速さ × 自爆の停止秒
  riskOK(st, v) {
    const S = this.S, me = st.players[this.id];
    if (!S || S.riskK === Infinity) return false;
    if (S.riskMinV && v < S.riskMinV) return false; // v0.21 大胆挑戦型:得が大きいときだけ危険を受け入れる
    // v0.13:自爆の停止は原因別ペナルティの「自分の花火」の値(旧ルールでは性能の stun)
    const selfStun = st.rules.selfHit === 'stun' ? penaltyFor(st, me, 'self').stun : st.rules.selfHit === 'slow' ? C.SLOWHIT * 0.5 : 0;
    if (!selfStun) return true;
    let mine = 0; for (const p of st.paint) if (p === me.team + 1) mine++; // v0.13 チームの床
    const pace = Math.max(1.5, mine / Math.max(5, st.t)); // マス/秒
    return v >= S.riskK * pace * selfStun;
  }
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
  // v0.29: 設置可否確認の入口(chooseS / chooseL 専用。escapeFrom を経由してフック互換も維持)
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
  /* v0.27 B:逃げ先の点数(小さいほど良い)。tt=着く秒(同じ秒は乱数で散らした値)。方法は CPU_FIX.escPos(説明は CPU_FIX の上) */
  escScorer(st, pi, set, g) {
    const F = this.fix, me = st.players[this.id], N = st.N;
    if (F.escPos === 'cells') { const steps = new Map(); const len = i => { if (i === g.start) return 0; if (steps.has(i)) return steps.get(i); const v = len(g.prev[i]) + 1; steps.set(i, v); return v; }; return (i, tt) => len(i) * 10 + tt; }
    if (F.escPos === 'stay') { const px = pi % N, py = (pi / N) | 0; return (i, tt) => Math.hypot(i % N - px, ((i / N) | 0) - py) + tt * 0.01; }
    if (F.escPos === 'noHome') return (i, tt) => { const p = st.paint[i]; return tt + (p !== 0 && !isEnemyPaint(p, me.team) ? F.posHome : 0); };
    // 'pos':周り posR マスの塗れるマスの割合(この花火・自分と仲間の花火が塗る予定のマスは除く)
    const own = this.ownPending(st), R = F.posR;
    return (i, tt) => {
      const x = i % N, y = (i / N) | 0; let n = 0, k = 0;
      for (let yy = Math.max(0, y - R); yy <= Math.min(N - 1, y + R); yy++) for (let xx = Math.max(0, x - R); xx <= Math.min(N - 1, x + R); xx++) {
        const j = yy * N + xx; if (st.wall[j]) continue; n++;
        if (set.has(j) || own.has(j)) continue; const p = st.paint[j]; if (p === 0 || isEnemyPaint(p, me.team)) k++;
      }
      return tt - F.posW * (n ? k / n : 0);
    };
  }
  // 無敵が続く残り秒(useInv がオフ、または停止中なら0)
  // v0.11:ルール「無敵解除」では置いた時点で無敵が切れるため、無敵を当てにしない(置く前の移動も含めて従来の危険の見方)
  // v0.13:無敵中の設置は受けている被弾ペナルティ(原因別)で決まる
  invLeft(st) { const me = st.players[this.id]; return this.useInv && me.stun <= 0 && me.invMode !== 'cancel' ? me.inv : 0; }
  // 無敵のうちに弾ける花火の範囲を「危険なし」にする
  maskInv(st, d) { const v = this.invLeft(st) - 0.05; if (v <= 0) return d; for (let i = 0; i < d.length; i++) if (d[i] < v) d[i] = Infinity; return d; }
  // v0.13 仲間の花火が塗る予定のマスも「自分の床になる予定」と見る(仲間の床は自分の床と同じ扱い)
  ownPending(st) { const s = new Set(), tm = st.players[this.id].team; for (const f of st.fws) if (st.players[f.owner].team === tm) { f.cells.forEach(c => s.add(c.i)); (f.objs || NO_OBJ).forEach(c => s.add(c.i)); } return s; } // v0.16 壊せる物のマスも
  checkEscape() { if (this.S && !this.S.escape) return false; return this.rng() < this.L.escape; }
  // 目標を決めたときの記録(検証用。動きには使わない)
  logGoal(st, g, i) { const lg = st.players[this.id].log; lg.goalN++; lg.goalDist += this.path.length; lg.goalT += g.T[i]; if (this.S) this.logGoalS(st, i); }
  // v0.21 目標の中身の記録(newAiLog の説明を参照。動きには使わない。乱数も使わない)
  logGoalS(st, i) {
    const S = this.S, me = st.players[this.id], A = me.log.ai, N = st.N, cells = blastCells(st, i % N, (i / N) | 0, radiusOf(me)), own = this.ownPending(st);
    let paint = 0, enemy = 0; for (const c of cells) { if (own.has(c.i)) continue; const p = st.paint[c.i]; if (p === 0) paint++; else if (isEnemyPaint(p, me.team)) { paint++; enemy++; } }
    A.goalPaint += paint;
    if (this.rev && this.revValue(st, i % N, (i / N) | 0, cells, 0) > 0) A.revGoal++;
    if (S.wRetake && this.lostAt && this.lostCount(st, cells, own) > 0) A.retakeGoal++;
    const cs = counts(st); let mx = 0; cs.forEach((c, k) => { if (k !== me.team && c > mx) mx = c; });
    if (mx - cs[me.team] >= (S.behindGap || 5)) { A.behindGoal++; A.behindEnemy += enemy; } else { A.aheadGoal++; A.aheadEnemy += enemy; }
  }
  // 行動パターンでの場所選び(既存CPUの choose と同じ流れで、点数と安全の判断だけを重みで決める)
  chooseS(st, danger) {
    const me = st.players[this.id], N = st.N, ci = cellOf(st, me.x, me.y), S = this.S, L = this.L;
    if (S.innocent) this.atk = this.atkTargets(st).length > 0; // v0.15 選ぶときに攻撃モードかを決め直す
    if (S.behindGap || S.wRetake || S.revT || S.spotN) this.observe(st); // v0.21 負けず嫌い型
    if (this.rng() < L.hesitate) this.pause = 0.4 + this.rng() * 0.6;
    const g = dijkstra(st, me, ci, danger, 0, null, L.aware, this.rng, this.spotCostMap); // v0.21 spotCostMap は負けず嫌い型だけ(ほかは null)
    const ban = this.ban && st.t < this.ban.until ? this.ban.i : -1, avoid = this.avoid; // v0.21 合理達成型があきらめたマス・負けず嫌い型が避ける場所
    this.itemGoal = 0; { const ip = this.itemPlan(st, g); if (ip) { this.goItem(st, g, ip); return; } } // v0.17 取る価値のあるアイテムがあれば先に取る
    const ownPend = this.ownPending(st), full = st.fws.filter(f => f.owner === this.id).length >= me.perf.maxFw;
    const lock = placeLock(st, me); // v0.11 設置禁止:無敵が切れるまで置けないので、置ける時刻=到着と無敵切れの遅い方(0なら従来どおり)
    const cand = [];
    if (!full) for (let i = 0; i < N * N; i++) {
      const t = g.T[i]; if (t === Infinity || fwAt(st, i % N, (i / N) | 0)) continue;
      if (i === ban || (avoid && avoid.has(i))) continue;
      if (danger[i] !== Infinity && danger[i] > t - 0.1 && !(S.slack && danger[i] - t >= S.slack)) continue;
      const ta = Math.max(t, lock);
      const v = this.valueS(st, i, ownPend, ta); if (v < S.minVal) continue;
      const tau = S.tau + (L.tauAdd || 0); // v0.30 難易度別の移動効率の見積もり余裕
      const base = S.mode === 'rate' ? v / (ta + tau) * 3 : v - ta * S.wTime;
      cand.push({ i, v, s: base + this.rng() * L.jitter + this.rng() * 0.01 });
    }
    cand.sort((a, b) => b.s - a.s);
    this.lateOK = false;
    // v0.15 天真爛漫型:攻撃モードでなければ、上位の候補から pick の確率で1つ選ぶ(逃げ道は調べない設定なので、選んだ候補にそのまま向かう)
    if (S.pick && !this.atk && cand.length) {
      const k = Math.min(S.pick.length, cand.length), pp = L.pickPow || 1;
      const w = pp === 1 ? S.pick.slice(0, k) : S.pick.slice(0, k).map(x => Math.pow(x, pp)), tot = w.reduce((a, b) => a + b, 0);
      let r = this.rng() * tot, j = 0; while (j < k - 1 && r >= w[j]) { r -= w[j]; j++; }
      const c = cand[j]; this.goal = c.i; this.path = pathFrom(st, g, c.i) || []; this.logGoal(st, g, c.i); return;
    }
    for (const c of cand.slice(0, 10)) {
      let ok = !S.escape || !this.checkEscape() || this.canEscape(st, c.i, Math.max(g.T[c.i], lock), danger);
      if (!ok && this.riskOK(st, c.v)) { ok = true; this.lateOK = true; } // 得が自爆の損を上回るなら、逃げ切れなくても置く
      if (!ok) continue;
      this.goal = c.i; this.path = pathFrom(st, g, c.i) || []; this.logGoal(st, g, c.i); return;
    }
    // 置ける場所が無い:空き床へ歩いて塗る(既存CPUと同じ考え方。移動時間の重みは wTime)
    let best = -1, bs = -Infinity;
    const wp = fxOn(me, 'walkPaint'); // v0.17
    for (let i = 0; i < N * N; i++) {
      const t = g.T[i]; if (t === Infinity || i === ci) continue;
      if (danger[i] !== Infinity && danger[i] > t - 0.1) continue;
      let v = 0; const x = i % N, y = (i / N) | 0;
      for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (xx >= 0 && yy >= 0 && xx < N && yy < N && !st.wall[yy * N + xx] && (st.paint[yy * N + xx] === 0 || (wp && isEnemyPaint(st.paint[yy * N + xx], me.team)))) v++; // v0.17 歩いて塗り替えられる間は敵の床も
      const sc = (v ? v : -5) - t * S.wTime + this.rng() * L.jitter + this.rng() * 0.01;
      if (sc > bs) { bs = sc; best = i; }
    }
    this.goal = -1; this.path = best >= 0 ? pathFrom(st, g, best) || [] : [];
  }
  // 目標を選ぶ(v0.21:記録 goalSet・goalChg を数えるために、既存CPUの中身を chooseL に分けた。中身は変えていない)
  choose(st, danger) {
    const g0 = this.goal, enRoute = g0 >= 0 && this.path.length > 0;
    if (this.S) this.chooseS(st, danger); else this.chooseL(st, danger);
    const A = st.players[this.id].log.ai;
    if (this.goal >= 0 && (this.goal !== g0 || !enRoute)) { A.goalSet++; this.goalT0 = st.t; this.reroutes = 0; }
    if (enRoute && this.goal !== g0) A.goalChg++;
  }
  chooseL(st, danger) {
    const me = st.players[this.id], N = st.N, ci = cellOf(st, me.x, me.y);
    if (this.rng() < this.L.hesitate) this.pause = 0.4 + this.rng() * 0.6; // 迷って立ち止まる
    const g = dijkstra(st, me, ci, danger, 0, null, this.L.aware, this.rng);
    this.itemGoal = 0; { const ip = this.itemPlan(st, g); if (ip) { this.goItem(st, g, ip); return; } } // v0.17
    const ownPend = this.ownPending(st), full = st.fws.filter(f => f.owner === this.id).length >= me.perf.maxFw, L = this.L;
    const lock = placeLock(st, me); // v0.11 設置禁止:置ける時刻=到着と無敵切れの遅い方(0なら従来と同じ計算)
    const cand = [];
    if (!full) for (let i = 0; i < N * N; i++) {
      const t = g.T[i]; if (t === Infinity || fwAt(st, i % N, (i / N) | 0)) continue;
      if (danger[i] !== Infinity && danger[i] > t - 0.1) continue;
      const ta = Math.max(t, lock);
      const v = this.value(st, i, ownPend, ta); if (v < L.minVal) continue;
      // rate:1秒あたりに塗れる量で選ぶ(強いCPU)。timeMul は見直し案だけ1以外(1のときは従来と同じ計算)
      const base = L.rate ? v / (ta + L.rate / this.timeMul) * 3 : v - ta * L.timeW * this.timeMul;
      cand.push({ i, v, s: base + this.rng() * L.jitter + this.rng() * 0.01 });
    }
    cand.sort((a, b) => b.s - a.s);
    this.lateOK = false;
    for (const c of cand.slice(0, 10)) {
      if (this.checkEscape() && !this.canEscape(st, c.i, Math.max(g.T[c.i], lock), danger)) continue; // 逃げ切れない場所には置かない
      this.goal = c.i; this.path = pathFrom(st, g, c.i) || []; this.logGoal(st, g, c.i); return;
    }
    // どこに置いても逃げ切れない設定(花火が大きく、弾けるのが早い等)では、自滅を覚悟で一番良い場所に置く
    if (cand.length) { const c = cand[0]; this.goal = c.i; this.path = pathFrom(st, g, c.i) || []; this.lateOK = true; this.logGoal(st, g, c.i); return; }
    // 置く場所が無い/花火が無い:空き床へ歩いて塗る
    let best = -1, bs = -Infinity;
    const wp = fxOn(me, 'walkPaint'); // v0.17
    for (let i = 0; i < N * N; i++) {
      const t = g.T[i]; if (t === Infinity || i === ci) continue;
      if (danger[i] !== Infinity && danger[i] > t - 0.1) continue;
      let v = 0; const x = i % N, y = (i / N) | 0;
      for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (xx >= 0 && yy >= 0 && xx < N && yy < N && !st.wall[yy * N + xx] && (st.paint[yy * N + xx] === 0 || (wp && isEnemyPaint(st.paint[yy * N + xx], me.team)))) v++; // v0.17 歩いて塗り替えられる間は敵の床も
      const sc = (v ? v : -5) - t * L.timeW * this.timeMul + this.rng() * L.jitter + this.rng() * 0.01;
      if (sc > bs) { bs = sc; best = i; }
    }
    this.goal = -1; this.path = best >= 0 ? pathFrom(st, g, best) || [] : [];
  }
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
  placeAndGo(st, out, esc) {
    out.place = true; this.path = esc ? esc.path : []; this.mode = esc ? 'flee' : 'seek'; this.goal = -1; this.think = 0; this.itemGoal = 0;
    // 連鎖を狙うパターン:続けて置ける場所を次の刻みで探す(逃げ道は残しておき、見つからなければ使う)
    if (this.S && this.S.slack && esc) { this.chainEsc = esc.path; this.mode = 'seek'; this.path = []; }
  }
  // v0.38 2-3A-2(独立レビューの指摘で直した)テレポートの後:前の場所で決めた道・目標・取りに行くアイテム・逃げ道(連鎖狙いの chainEsc を含む)・
  // 迷い・向き違いを捨てて、着いた場所から判断し直す。あきらめたマス(ban)は場所に結びつくので残す。乱数は使わない
  afterWarp(me) {
    this.warpN = me.warpN; this.path = []; this.mode = 'seek'; this.goal = -1; this.itemGoal = 0; this.chainEsc = null; this.lateOK = false;
    this.think = 0; this.stuck = 0; this.pause = 0; this.ignoreDanger = false; this.reroutes = 0; this.fleeRef = null; this.fleeSig = -1; this.mis = 0; this.misD = null;
  }
  // v0.23 道を作り直したら、そのときの地形の版を覚える(同じ地形の変化で何度も探し直さないため)
  input(st, dt) {
    const me = st.players[this.id];
    if (me.warpN !== this.warpN) this.afterWarp(me); // v0.38 2-3A-2 テレポートで移ったら、着いた場所から判断し直す
    const out = this.input0(st, dt);
    if (me.skill && skillReady(st, me)) { const d = SKILLS[me.skill.id]; if (!(d.willFail && d.willFail(st, me))) out.skill = true; } // v0.38 2-3A-2 満タンで使える。失敗が確定しているときだけ避ける(温存はしない)
    if (this.path !== this.pathRef) { this.pathRef = this.path; this.pathTv = st.terrainVer; } return out;
  }
  input0(st, dt) {
    const out = { mx: 0, my: 0, place: false }, me = st.players[this.id];
    if (st.ended || me.stun > 0) { this.path = []; this.mode = 'seek'; return out; }
    const N = st.N, ci = cellOf(st, me.x, me.y), L = this.L;
    let danger = this.maskInv(st, dangerMap(st, this.id));
    if (this.S) { if (this.S.ignoreDanger) danger.fill(Infinity); else danger = padDanger(st, danger, this.S.pad, this.id); }
    const slack = this.S ? this.S.slack : 0; // 連鎖を作るために、まだ時間のある危険なマスには留まってよい
    this.think -= dt; this.stuck = me.moved || me.skHalt || !this.path.length || (this.fix.pauseStuck && this.pause > 0 && this.mode === 'seek') ? 0 : this.stuck + dt; // v0.27 C:迷って立ち止まっている間は「動けない」と数えない
    const mine = st.fws.filter(f => f.owner === this.id).length;
    if (danger[ci] !== Infinity && this.mode !== 'flee' && !this.ignoreDanger && !(slack && danger[ci] >= slack)) {
      if (this.rng() <= (this.S && !this.S.flee ? -1 : L.flee)) this.flee(st, danger); else this.ignoreDanger = true; // 弱いCPUはときどき逃げ遅れる
    }
    if (danger[ci] === Infinity) this.ignoreDanger = false;
    if (this.mode === 'flee' && (!this.path.length || this.stuck > 0.4)) { this.mode = 'seek'; this.think = 0; this.path = []; }
    if (this.mode === 'flee') this.fleeCheck(st, danger); // v0.23 逃げ道が危険になったら逃げ先を探し直す
    if (this.mode === 'seek') {
      const lock = placeLock(st, me); // v0.11 設置禁止:無敵が切れるまで置けない。目標に着いていたら、その場で待つ
      const canHere = mine < me.perf.maxFw && !fwAt(st, Math.floor(me.x), Math.floor(me.y)) && !lock;
      const arrived = this.goal === ci && !this.path.length, waiting = arrived && lock > 0 && this.goal >= 0;
      if (arrived && canHere) {
        const esc = this.checkEscape() ? this.escapeFrom(st, ci, 0, danger, this.lateOK) : { path: [] };
        if (esc || this.lateOK) me.log.ai.goalHit++; // v0.21 記録:目標に着いて置いた
        if (esc) { this.placeAndGo(st, out, esc.path.length ? esc : null); }
        else if (this.lateOK) this.placeAndGo(st, out, null); // 逃げ道が無くても置く(直後に危険を察知して逃げる)
        else this.choose(st, danger);
      }
      if (!out.place && this.chainEsc) { // 置いた直後(連鎖を狙うパターン):続けて置く場所を探し、無ければ逃げる
        const esc = this.chainEsc; this.chainEsc = null; this.choose(st, danger);
        if (this.goal < 0 && esc.length) { this.path = esc; this.mode = 'flee'; this.think = L.think; }
      }
      if (!out.place) {
        // 目標は無効になるまで追い続ける(毎回選び直すと迷って動かなくなるため)
        const S = this.S;
        // v0.21 合理達成型:0.4秒動けないときは、目標を変えずに道だけ選び直す(迂回。commitReroute 回まで)
        if (S && S.commit && this.goal >= 0 && !arrived && !waiting && this.stuck > 0.4 && this.reroutes < S.commitReroute) {
          const p = pathFrom(st, dijkstra(st, me, ci, danger, 0, null, L.aware, this.rng), this.goal);
          if (p && p.length) { this.path = p; this.stuck = 0; this.reroutes++; me.log.ai.reroute++; }
        }
        let invalid = !waiting && (arrived || this.stuck > 0.4 || !this.path.length);
        // v0.21 合理達成型:目標に commitMaxT 秒かかっても着かなければあきらめ、そのマスを banT 秒は選ばない(固執して動けなくなるのを防ぐ)
        if (!invalid && S && S.commit && this.goal >= 0 && !waiting && st.t - this.goalT0 > S.commitMaxT) { invalid = true; this.ban = { i: this.goal, until: st.t + S.banT }; me.log.ai.giveUp++; }
        else if (invalid && S && S.commit && this.goal >= 0 && !arrived && this.stuck > 0.4) { this.ban = { i: this.goal, until: st.t + S.banT }; me.log.ai.giveUp++; } // 迂回しても動けない(回数切れ)
        if (!invalid && this.think <= 0) {
          this.think = L.think;
          // v0.23 force:後の判断で上書きしない「選び直す」(v0.22 までは地形の変化・天真爛漫型の攻撃モードの true が、後の判断で上書きされていた)
          let force = false;
          const tvChanged = this.tv !== st.terrainVer; if (tvChanged) this.tv = st.terrainVer;
          // v0.23 地形が変わった(壊せる物が壊れた):目標は変えずに、いまの行き先への道だけ探し直す(アイテム・置く場所・歩き塗り。道を作った後に変わったときだけ)
          if (this.pathTv !== st.terrainVer && this.path.length) { this.pathTv = st.terrainVer; if (!this.repath(st, danger)) force = true; }
          // v0.15 天真爛漫型:見直しのときに近くに敵が来ていれば、攻撃モードに切り替えて目標を選び直す
          if (this.S && this.S.innocent && this.atkReview(st)) force = true;
          if (this.itemGoal) invalid = this.itemReview(st, tvChanged); // v0.17 アイテムを取りに向かう途中:そのアイテムが無くなったら選び直す
          else if (this.goal >= 0) {
            const gx = this.goal % N, gy = (this.goal / N) | 0;
            if (S && S.commit) { // v0.21 合理達成型:着く前に弾けて消える危険・点数が少し下がった程度では目標を変えない
              let eta = 0; for (const w of this.path) eta += cellTime(st, me, cellOf(st, w.x, w.y));
              invalid = (danger[this.goal] !== Infinity && danger[this.goal] > eta - 0.2) || !!fwAt(st, gx, gy) || mine >= me.perf.maxFw || this.value(st, this.goal, this.ownPending(st), 0) < this.minVal() * S.commitKeep;
            } else
            invalid = (danger[this.goal] !== Infinity && !(slack && danger[this.goal] >= slack)) || !!fwAt(st, gx, gy) || mine >= me.perf.maxFw || this.value(st, this.goal, this.ownPending(st), 0) < this.minVal();
          } else invalid = mine < me.perf.maxFw;
          if (force) invalid = true; // v0.23
          if (!invalid) { let t = 0; for (const w of this.path) { const wi = cellOf(st, w.x, w.y); t += cellTime(st, me, wi); if (inBlastWindow(danger[wi], t)) { invalid = true; break; } } }
        }
        if (invalid) { this.stuck = 0; this.choose(st, danger); }
      }
    }
    // 検証用の記録:花火を置きに向かう時間・逃げる時間・歩いて塗りに行く時間(動きには使わない)
    if (this.mode === 'flee') me.log.fleeT += dt; else if (this.itemGoal) me.log.itemSeekT += dt; else if (this.goal >= 0) me.log.seekT += dt; else me.log.walkT += dt; // v0.17 アイテムを取りに向かった秒は walkT と別に数える
    if (this.atk) me.log.atkT += dt; // v0.15 攻撃モードの秒
    if (this.pause > 0 && this.mode === 'seek') { this.pause -= dt; return out; }
    const v = follow(me, this.path); out.mx = v.mx; out.my = v.my;
    // v0.21 大胆挑戦型:置きに向かって歩いている間、ときどき違う向きに少し歩く(逃げているときはしない)
    if (this.S && this.S.misRate) {
      if (this.mode !== 'seek' || !this.path.length) this.mis = 0;
      else if (this.mis > 0) { this.mis -= dt; out.mx = this.misD[0]; out.my = this.misD[1]; }
      else if ((out.mx || out.my) && this.rng() < this.S.misRate * dt) {
        const D = [[1, 0], [-1, 0], [0, 1], [0, -1]], k = D.reduce((b, d, j) => d[0] * out.mx + d[1] * out.my > D[b][0] * out.mx + D[b][1] * out.my ? j : b, 0); // いま向かっている向きに一番近い方向
        const others = D.filter((_, j) => j !== k); this.misD = others[Math.floor(this.rng() * 3)]; this.mis = this.S.misDur - dt;
        out.mx = this.misD[0]; out.my = this.misD[1]; me.log.ai.misstep++;
      }
    }
    return out;
  }
}

// ===== 4b. 性能検証用の自動対戦(v0.10。検証画面 #lab と Web Worker で共用。描画・効果音・待ち時間なし) =====
/* 条件 cond の書き方
   { name:'速度Lv5 24×24', map:'l', rules:{ 既定ルールとの差分 },   ← v0.14 map はステージID・'random'(おまかせ)・古い 'l' / 's' games:100, seed:1000, rotate:true,
     entries:[ { label:'検証', lv:{ speed:5 }, cpu:'normal', useInv:false }, { label:'基準', lv:{} } ] }
   entries の数=人数(2〜4)。lv に書かない性能は Lv.3。cpu の既定は 'normal'。
   rotate:true のとき、同じ乱数の種で開始位置を回した試合を人数分行う(2人なら左右を入れ替えた2試合で1組)。
   試合 m の種は seed + floor(m / 人数)(rotate のとき)または seed + m。条件が違っても同じ種の列になる。 */
const LAB_BASE_RULES = { ...composeRules('standard'), size: 'mid', fuse: 'mid', sound: 'off', players: 2 }; // v0.12:標準ルール(スタンダード)を土台にする
/* v0.13 チーム戦の条件:cond.team = '3v1' / '2v2' / '1v3'(entries は4人分。枠の並び=プレイヤー番号。枠1から あなたのチーム → あいてのチーム)。
   チーム戦の rotate は「開始位置の入れ替え」:同じ種で、そのままの位置と180度回した位置(チームの左右が入れ替わる)の2試合で1組。所属チームは変えない */
function labMatchSetup(cond, m) {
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
  byId.forEach((e, id) => { if (cond.entries[e].skillFull) fillSkillGauge(st.players[id]); }); // v0.38 2-3A-2 skillFull:開始時から満タン(検証用)
  const cpus = byId.map((e, id) => { const en = cond.entries[e]; return new CPU(id, en.cpu || 'normal', seed, { useInv: !!en.useInv, style: en.style, fix: en.fix }); }); // v0.27 fix:共通判断処理の切り替え(検証用。省略=v0.27)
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
// v0.13:陣地はチームのもの。勝敗・順位・マス数・占有率・差は所属チームの値(個人戦はチーム=本人なので v0.12 と同じ値)
function playerStats(st, id) {
  const cnt = counts(st), rk = ranksOf(cnt), share = cnt.map(c => c / st.paintable * 100);
  const p = st.players[id], L = p.log, tm = p.team, others = share.filter((_, k) => k !== tm), T = st.rules.time;
  const top = rk[tm] === 1, tie = top && rk.filter(r => r === 1).length > 1;
  return {
    result: tie ? '分' : top ? '勝' : '負', rank: rk[tm], cells: cnt[tm], share: share[tm], diff: share[tm] - Math.max(...others),
    unpainted: (st.paintable - cnt.reduce((a, b) => a + b, 0)) / st.paintable * 100,
    dist: L.dist, enemyT: L.enemyT, repaint: L.repaint, walkPaint: L.walkPaint, placed: p.placed, maxConc: L.maxConc,
    conc: L.conc.map(c => c / T), capHits: L.capHits, denyFull: L.denyFull, chainStart: L.chainStart, chained: L.chained,
    hitTaken: L.hitTaken, hitDealt: L.hitDealt, selfHit: L.selfHit, stunT: L.stunT,
    invT: L.invT, invDist: L.invDist, invPaint: L.invPaint, invPlace: L.invPlace, invBlock: L.invBlock,
    burstPaint: L.burstPaint, invGain: L.invGain, gainRate: (L.walkPaint + L.burstPaint) / T, cellsRate: cnt[id] / T,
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
    itemSpawn: ITEM_KINDS.reduce((a, k) => a + st.itemStats.spawn[k], 0), itemExpired: st.itemStats.expired,
    // v0.13 被弾原因別
    allyHitTaken: L.allyHitTaken, allyHitDealt: L.allyHitDealt, stunEnemyT: L.stunEnemyT, stunAllyT: L.stunAllyT, stunSelfT: L.stunSelfT, lockT: L.lockT,
    // v0.13 チーム。teamMode=チーム戦の形式(個人戦は '')、team=チーム番号(0=あなたのチーム)、leader=チームのリーダーか
    teamMode: st.teamFmt || '', team: tm, leader: st.teams[tm].leader === id,
    ...(st.teamFmt ? teamStats(st, tm) : {}),
  };
}
// v0.13 CSV のチームの列(デバッグ対戦・自動検証で共用。個人戦の行は空欄)
const TEAM_STAT_COLS = [['チームの結果', 't_result'], ['チームの人数', 't_size'], ['チームのマス数', 't_cells'], ['チームの占有率(%)', r => r.t_share == null ? '' : r.t_share.toFixed(2)],
  ['チームの花火設置回数', 't_placed'], ['チームの自爆回数', 't_selfHit'], ['チームが敵を被弾させた回数', 't_enemyHitDealt'], ['チームが敵から被弾した回数', 't_enemyHitTaken'],
  ['チームの同士討ち回数', 't_friendly'], ['チームの停止時間(秒)', r => r.t_stunT == null ? '' : r.t_stunT.toFixed(2)], ['チームの設置禁止時間(秒)', r => r.t_lockT == null ? '' : r.t_lockT.toFixed(2)],
  ['チームの歩行塗りマス数', 't_walkPaint'], ['チームの花火塗りマス数', 't_burstPaint'], ['チームの塗り替えマス数', 't_repaint']];
// v0.13 チーム全体の戦績(項目名は t_ で始まる)。同士討ち(t_friendly)は仲間を被弾させた回数の合計(被弾した側では数えないので二重に数えない)
function teamStats(st, tm) {
  const cnt = counts(st), rk = ranksOf(cnt), tie = rk[tm] === 1 && rk.filter(r => r === 1).length > 1, mem = st.teams[tm].members.map(id => st.players[id]);
  const sum = f => mem.reduce((a, p) => a + f(p), 0);
  return {
    t_size: mem.length, t_cells: cnt[tm], t_share: cnt[tm] / st.paintable * 100, t_result: tie ? '分' : rk[tm] === 1 ? '勝' : '負',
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

