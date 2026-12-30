// tric crac js/game/story.js — ストーリーモード「ばあちゃる20万人への道」(2026-12-27 に試作し、2026-12-28 の本人指示で Ver.0.3.1 の応援企画・簡易版として正式な公開対象にした。旧 js/dev/story.js)
'use strict';
/* 本体のほかの js のあと、js/main.js の直前に読む。見た目は css/90_story.css。iframe の中では動かさない。
   しくみ:対戦の本体は変えず、グローバルの関数を包む。包んだ関数は、ストーリーの試合(S.story)・ストーリー中(run.on)でなければ元の関数をそのまま呼ぶ。
     通常対戦の試合を「1人・味方もCPUもなし」に切り詰め、敵(S.story.mobs)を別に持つ。
     黒CRAC は本体の CRAC の仕組みにそのまま乗せる。持ち主は番号 -1 の「敵」(st.players[-1]。配列の長さや繰り返しには入らない)なので、
     被弾の原因は「敵のCRAC」になり、パリィ・バリア・連鎖・押し込みが通常対戦と同じに働く。
     観客の計算は閉じる(audience.closed)。生存報酬(1秒200人)などを足すと、倒さなくても目標に届くため。登録者は撃破と、スパチャ「絶対偶像」だけで増える。

   決定事項(本人の指示)… TYPES の HP・速さ・報酬と攻撃の種類、STAGES の目標・敵の種類・時間、累積、解放、黒CRAC の範囲 2、画面の流れ、
     タイトルの動き・BGM、OP の台詞と「バナナお」での打ち切り、エンディングの文
   仮の仕様(AI の判断。採否は本人の試遊後)… 出現数・割合・位置、攻撃の間隔・予備動作、蛇行、ボスの予告・間・距離・召喚の上限、奇跡体現の出る頻度、接触の扱い、見た目、結果画面、
     エンディングの中身、進み具合の保存。HANDOVER.md に一覧がある */
// 専用素材の一覧。URL を組み立てて使うので、公開物へ入れるもの(tools/check_assets.py が集める)をここに全部書く。素材を足したらここにも足す
const STORY_ASSETS = Object.freeze([
  "assets/ui/story_bg_landscape.webp",
  "assets/ui/story_bg_portrait.webp",
  "assets/ui/story_logo.webp",
  "assets/ui/story_ubiba.webp",
  "assets/ui/story_gorilla.webp",
  "assets/ui/story_cover.webp",
  "assets/ui/story_btn_ubiba.webp",
  "assets/ui/story_mob_a_front.webp",
  "assets/ui/story_mob_a_right.webp",
  "assets/ui/story_mob_a_back.webp",
  "assets/ui/story_mob_a_left.webp",
  "assets/ui/story_mob_b_front.webp",
  "assets/ui/story_mob_b_right.webp",
  "assets/ui/story_mob_b_back.webp",
  "assets/ui/story_mob_b_left.webp",
  "assets/ui/story_mob_c_front.webp",
  "assets/ui/story_mob_c_right.webp",
  "assets/ui/story_mob_c_back.webp",
  "assets/ui/story_mob_c_left.webp",
  "assets/ui/story_mob_d_front.webp",
  "assets/ui/story_mob_d_right.webp",
  "assets/ui/story_mob_d_back.webp",
  "assets/ui/story_mob_d_left.webp",
  "assets/ui/story_mob_boss_front.webp",
  "assets/ui/story_mob_boss_right.webp",
  "assets/ui/story_mob_boss_back.webp",
  "assets/ui/story_mob_boss_left.webp",
  "assets/bgm/story_op.mp3",
  "assets/bgm/story_battle.mp3",
  "assets/bgm/story_boss.mp3",
  "assets/se/story_se_miracle.mp3",
  "assets/voice/ja/location_last.mp3",
  "assets/voice/ja/story_voice_chemical_boss.mp3",
  "assets/voice/ja/story_voice_chemical_enemy_a.mp3",
  "assets/voice/ja/story_voice_chemical_enemy_b.mp3",
  "assets/voice/ja/story_voice_chemical_enemy_c.mp3",
  "assets/voice/ja/story_voice_chemical_enemy_d.mp3",
  "assets/voice/ja/story_voice_chemical_intro.mp3",
  "assets/voice/ja/story_voice_chemical_laser.mp3",
  "assets/voice/ja/story_voice_torikura_boss.mp3",
  "assets/voice/ja/story_voice_torikura_clear.mp3",
  "assets/voice/ja/story_voice_torikura_down.mp3",
  "assets/voice/ja/story_voice_torikura_intro.mp3",
  "assets/voice/ja/story_voice_torikura_laser.mp3",
  "assets/voice/ja/story_voice_torikura_question.mp3",
  "assets/voice/ja/story_voice_torikura_sad.mp3",
  "assets/voice/ja/story_voice_torikura_start.mp3",
]);
(() => {
  if (window.top !== window.self || window.__story) return;
  // 敵。speed は C.SPEED(通常キャラの基準の速さ)に対する割合
  const TYPES = Object.freeze({
    a: Object.freeze({ hp: 1, speed: .8, reward: 1000 }),
    b: Object.freeze({ hp: 1, speed: .8, reward: 4000 }),
    c: Object.freeze({ hp: 3, speed: .8, reward: 6000 }),
    d: Object.freeze({ hp: 2, speed: 1.2, reward: 8000 }),
    boss: Object.freeze({ hp: 10, speed: .5, reward: 0 }),
  });
  // debut:実況・解説が紹介する、そのステージで初めて出る敵
  // goal:累積の登録者目標(null はボス撃破) mix:出る割合 first:最初の数 max:同時に出る上限 respawn:倒してから次が出るまでの秒 every:倒さなくても増える間隔(秒)
  const stage = o => Object.freeze({ char: 'ubiba', map: 'office_large', hp: 3, time: 90, spawnMin: 8, spawnMax: 18, ...o });
  const STAGES = Object.freeze([
    stage({ id: '1-1', goal: 10000, mix: { a: 1 }, debut: 'a', first: 4, max: 5, respawn: 1, every: 15 }),
    stage({ id: '1-2', goal: 50000, mix: { a: 1, b: 4 }, debut: 'b', first: 4, max: 5, respawn: .8, every: 10 }),
    stage({ id: '1-3', goal: 100000, mix: { a: 1, b: 3, c: 3 }, debut: 'c', first: 4, max: 5, respawn: .8, every: 10 }),
    stage({ id: '1-4', goal: 200000, mix: { a: 1, b: 2, c: 3, d: 5 }, debut: 'd', first: 4, max: 6, respawn: .7, every: 8 }),
    stage({ id: '1-5', goal: null, boss: true, map: 'story_arena', time: Infinity, mix: { a: 2, b: 1 }, first: 1, max: 2, respawn: 4, every: 10 }),
  ]);
  const ATK = Object.freeze({
    blackR: 2,                                          // 黒CRAC の爆破範囲(マス)。決定
    sight: 5, legMin: 2, legMax: 5,                     // A・C:中心どうしの直線で 5 マス以内なら追う(決定。壁越しも含む)。それ以外は徘徊で、同じ向きへ 2〜5 マス歩くごとに向きを選び直す
    bStepMin: 1, bStepMax: 2,                           // B:追って 1〜2 歩(マス)進むごとに、歩ける向きから無作為に 1 歩はさむ(増やすのは決定、頻度は仮。前は 3〜4 歩ごと)
    bGap: 3.7, bNear: 5,                                // B:置く間隔(一般NPC「ふつう」の実測の平均 3.67 秒)。近く(歩いて 5 マス以内)にいるときだけ置く
    cGap: 3.5, cAim: .7, fireSpeed: C.SPEED * ROLL_RULE.speed, fireHit: .3, // C:撃つ間隔、構え(向きを固定して赤い線を出す)秒、火球の速さ(通常CRAC の転がりと同じ)、当たりの半径
    dChase: 1, dRoam: 2, dTurn: .5,                     // D:追う秒・ランダムに動く秒(どちらも決定)。ランダムの間は dTurn 秒ごとに向きを選び直す(仮)。相手の位置は見ない
    dSway: 1.35, dHz: .55,                              // D:追うとき、進む向きを左右へ振る角度(ラジアン)と 1 秒あたりの往復
    // ボス(赤ピーマンくん)。行動の順番と stunSec・backSpeed・レーザーの値・8 個と 12 個は指示。ほかの秒数・距離・上限は仮
    bossLead: 3, bossHalf: .85,                         // 開始から最初の行動まで(登場の実況と、最初のレーザーの実況を重ねないための間)、本体の当たりの半分の幅
    ringAim: .6, ringRest: 1, ringDist: 7,              // 八方向:予告、撃った後の間、飛ぶ距離の目安(マス。落ちる先が障害物・盤外なら、近い床へずらす)
    callAim: .8, callRest: .6, callMax: 6, callHold: .5, // 召喚:予告、呼んだ後の間、雑魚の合計の上限(超える分は呼ばない)、出た直後に動かない秒
    backSpeed: 1.5, warnSec: 1.5, beamSec: 1, beamHalf: 2, // 中央への移動の速さ、レーザーの予告、照射、半分の幅
    stunSec: 4,                                         // 硬直
    rollAim: .6, rollRest: 1.5, rollDist: [3, 6, 9], rollJit: 1, // 四方向:予告、転がした後の間、3 個それぞれの距離(マス)と、足すばらつき
    guardSec: 1, recoil: .8, recoilR: 2.5,              // パリィ・バリアで防がれた敵が止まる秒数。当てた敵とその近く(マス)は、相手の停止が解けてから recoil 秒まで止まる(続けて倒されないための猶予)
  });
    /* ===== ボス専用アリーナ(1-5 だけ。STAGE_IDS には入れないので、通常対戦の一覧・おまかせには出ない) =====
     座席は「壊せない壁」なので通常の CRAC では壊れない。レーザーだけが breakSeats で床に変える。地図は試合ごとに作り直す */
  const ARENA = 'story_arena', HOME = Object.freeze({ x: 16, y: 3 }), CENTER = Object.freeze({ x: 16, y: 16 }); // HOME:ボスの初期位置(2×2 の中心) CENTER:レーザーを撃つ盤面の中央
  function resetArena() {
    const N = 32, rows = Array.from({ length: N }, () => Array(N).fill('.'));
    for (let y = 7; y < N - 2; y += 3) for (const [a, b] of [[3, 7], [10, 13], [18, 21], [24, 28]]) if (y !== 16 || a === 3 || a === 24) for (let x = a; x <= b; x++) rows[y][x] = 's'; // 列の間は 2 マス、中央の通路は 4 マス
    const c = [[1, 1], [30, 30], [30, 1], [1, 30]].map(startCell);
    MAPS[ARENA] = { id: ARENA, name: 'ボスアリーナ', N, rows: rows.map(r => r.join('')), sprites: [], starts: c.slice(0, 2), startSets: { 4: c, team: c },
      objects: { '.': { type: 'floor', color: '#d5d3e4', name: '床' }, s: { type: 'block', color: '#a8324a', image: 'story_seat', name: '座席' } } };
  }
  resetArena();
  ASSETS.voice.location[ARENA] = 'assets/voice/ja/location_last.mp3'; // 2026-12-30 1-5 の場面紹介の実況(ほかのステージと同じ仕組みで流す)
  { // 座席の絵(素材ファイルは使わず、ここで描く)
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 96; const box = (col, x, y, w, h, r) => { g.fillStyle = col; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
    g.fillStyle = '#c4c1d8'; g.fillRect(0, 0, 96, 96); box('#3a1420', 6, 8, 84, 84, 14); box('#c23b57', 14, 10, 68, 46, 12); box('#dd5b75', 20, 14, 56, 12, 6); box('#8c2338', 16, 58, 64, 24, 8); box('#5b1a2a', 6, 46, 12, 40, 5); box('#5b1a2a', 78, 46, 12, 40, 5);
    STAGE_ASSETS.story_seat = c.toDataURL(); stageImg('story_seat');
  }
  const TITLE = 'ばあちゃる20万人への道', END = 'storyEnd', END_WAIT = .8, BOSS_WAIT = 2.6;
  // OP の台詞(本人の提供。一字一句このまま)。1 文字ずつ出し、OP_CUT まで出たら打ち切って暗転する(読み切らせないのが演出)
  const OP_TEXT = 'ばあちゃるさんが登録者数20万人を目指す素敵なシンデレラストーリー。君の手でばあちゃるさんのゲーム内の登録者数を20万人にするんだ。バナナおいしい';
  const OP_CUT = OP_TEXT.indexOf('バナナお') + 4, OP_CHAR_MS = 30, OP_LEAD = 250, OP_FADE = 450; // 仮:1 文字・話し始めるまで・暗転の長さ(ms)
  const ENDING_TEXT = '20万人おめでとう！'; // 本人の指定(2026-12-30 変更。20万人達成)
  const TAP_GUARD = 500;                                // 仮:タイトルが出た直後、カードの連打をそのまま「開始」と受けない時間(ms)
  const BGM_KEY = 'storyOp'; ASSETS.bgm[BGM_KEY] = 'assets/bgm/story_op.mp3'; BGM.trackVol[BGM_KEY] = .89; // 平均の大きさ(RMS -17.88dB)をモード選択の曲(-18.35dB・倍率0.94)にそろえる
  // 戦闘曲(本人提供)。倍率は、既存の対戦曲(RMS -19.07dB・倍率1.00)に大きさをそろえる仮の値。cover はサウンドトラック用
  const COVER = 'assets/ui/story_cover.webp', SE_MIRACLE = 'assets/se/story_se_miracle.mp3';
  const SONGS = Object.freeze([{ id: BGM_KEY, name: '勇気の挑戦', url: ASSETS.bgm[BGM_KEY], duration: 79.96, cover: COVER }, { id: 'storyBattle', name: '馬面英雄譚', url: 'assets/bgm/story_battle.mp3', duration: 89.56, cover: COVER }, { id: 'storyBoss', name: 'The Road to a Miracle', url: 'assets/bgm/story_boss.mp3', duration: 305, cover: COVER }].map(Object.freeze));
  BGM.trackVol.storyBattle = .97; BGM.trackVol.storyBoss = .93;
  const run = { going: '', on: false, stage: 0, making: false, saved: null, view: '', timer: 0, seq: 0, endT: 0, shown: false, shownAt: 0, pad: 0, gone: [] };
  const people = n => Math.round(n).toLocaleString('ja-JP') + '人';
  const el = (tag, cls, html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
  // 元の関数を包む。fn(元の関数, ...引数)
  const wrap = (orig, fn) => function (...a) { return fn(orig, ...a); };

  /* ===== 進み具合(この端末だけ。通常対戦の保存とは別の名前) ===== */
  const SAVE = 'tric_crac_story'; SAVE_KEYS.push(SAVE);
  const progress = { cleared: 0, totals: [] };          // cleared:続けてクリアしたステージ数 totals[i]:そのステージをクリアしたときの累積登録者
  try { const d = JSON.parse(localStorage.getItem(SAVE) || 'null'); if (d) { progress.cleared = Math.max(0, Math.min(STAGES.length, d.cleared | 0)); progress.totals = STAGES.map((_, i) => +(d.totals || [])[i] || 0); } } catch (_) {}
  const save = () => { try { localStorage.setItem(SAVE, JSON.stringify(progress)); } catch (_) {} };
  const unlocked = i => i <= progress.cleared;
  // そのステージを始めるときの登録者数:前のステージをクリアしたときの人数(記録がなければ前の目標)
  const baseOf = i => i ? Math.max(progress.totals[i - 1] || 0, STAGES[i - 1].goal) : 0;
  function record(i, subs) { progress.totals[i] = Math.max(progress.totals[i] || 0, subs); progress.cleared = Math.max(progress.cleared, i + 1); save(); }

  /* ===== 試合(描画に依存しない) ===== */
  const cellAt = (st, o) => Math.floor(o.y) * st.N + Math.floor(o.x);
  const blocked = (st, i, fw = true) => !!st.wall[i] || fw && !!fwAt(st, i % st.N, (i / st.N) | 0);
  const ground = m => m.type !== 'd' && m.type !== 'boss';  // 床を歩く敵(D は障害物を無視、ボスは 2×2)
  const bossCells = (st, m) => { const x = Math.round(m.x), y = Math.round(m.y), N = st.N; return [(y - 1) * N + x - 1, (y - 1) * N + x, y * N + x - 1, y * N + x]; }; // 中心は 4 マスの角
  function around(st, i) { const N = st.N, x = i % N, y = (i / N) | 0, o = []; if (x > 0) o.push(i - 1); if (x < N - 1) o.push(i + 1); if (y > 0) o.push(i - N); if (y < N - 1) o.push(i + N); return o; }
  function flood(st, from, ok) {
    const d = new Int16Array(st.N * st.N).fill(-1), q = from.slice(); for (const i of q) d[i] = 0;
    for (let h = 0; h < q.length; h++) for (const j of around(st, q[h])) if (d[j] < 0 && ok(j)) { d[j] = d[q[h]] + 1; q.push(j); }
    return d;
  }
  // プレイヤーのマスからの歩数(-1:届かない)。fw:CRAC を壁とみなすか
  const field = (st, fw) => flood(st, [cellAt(st, st.players[0])], j => !blocked(st, j, fw));
  // 2×2 が入る左上のマスか
  const roomy = (st, i) => { const N = st.N, x = i % N, y = (i / N) | 0; return x < N - 1 && y < N - 1 && !st.wall[i] && !st.wall[i + 1] && !st.wall[i + N] && !st.wall[i + N + 1]; };
  function pickType(y, mix) { let n = 0; for (const k in mix) n += mix[k]; n *= y.rng(); for (const k in mix) { n -= mix[k]; if (n < 0) return k; } return Object.keys(mix)[0]; }
  function addMob(st, type, x, z) {
    const y = st.story, now = st.started ? st.t : 0;
    const m = { id: ++y.seq, type, x, y: z, tx: x, ty: z, hp: TYPES[type].hp, bornAt: st.started ? st.t : -1, holdUntil: 0, hurtAt: -9, moved: false, aim: null, sway: y.rng() * Math.PI * 2,
      next: now + ({ b: .6 + y.rng() * 1.5, c: 1.2 + y.rng() * 1.5 }[type] || 0) };
    if (type === 'boss') Object.assign(m, { mode: 'wait', beam: null, plan: null, from: now, until: now + ATK.bossLead });
    y.mobs.push(m); return m;
  }
  function spawnMob(st, type = pickType(st.story, st.story.def.mix)) {
    const y = st.story, M = y.def, N = st.N, d = field(st, false), used = new Set(y.mobs.flatMap(m => m.type === 'boss' ? bossCells(st, m) : [cellAt(st, m), Math.floor(m.ty) * N + Math.floor(m.tx)]));
    const all = []; for (let i = 0; i < d.length; i++) if (d[i] > 0 && !blocked(st, i) && !used.has(i)) all.push(i);
    let c = all.filter(i => d[i] >= M.spawnMin && d[i] <= M.spawnMax);
    if (!c.length) { const far = Math.max(...all.map(i => d[i])); c = all.filter(i => d[i] >= Math.min(M.spawnMin, far)); }
    if (!c.length) return false;
    // ほかの敵からも離れた場所を選ぶ(候補を 6 つ引いて、いちばん離れたもの)
    let best = -1, low = -1; const off = .5;
    for (let k = 0; k < 6; k++) { const i = c[Math.floor(y.rng() * c.length)], x = i % N + off, z = ((i / N) | 0) + off, gap = Math.min(99, ...y.mobs.map(m => Math.hypot(m.x - x, m.y - z))); if (gap > low) { low = gap; best = i; } }
    addMob(st, type, best % N + off, ((best / N) | 0) + off); return true;
  }
  // 開始位置:盤面の中央にいちばん近い「安全な床」。まわりが開けていて(3 方向以上へ歩ける)、近く(6 歩以内)に 20 マス以上の逃げ場があるマスだけを選ぶ
  function startAt(st) {
    const N = st.N, mid = N / 2, ok = i => !st.wall[i], list = [];
    for (let i = 0; i < N * N; i++) if (ok(i)) list.push([Math.hypot(i % N + .5 - mid, ((i / N) | 0) + .5 - mid), i]);
    list.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const safe = i => around(st, i).filter(ok).length >= 3 && flood(st, [i], ok).filter(d => d >= 0 && d <= 6).length >= 20;
    return (list.find(a => safe(a[1])) || list[0])[1];
  }
  // 通常の newState が作った 4 人の試合を、ストーリー用(1人)に切り詰める
  function toStory(st) {
    const a = st.audience, def = STAGES[run.stage], base = baseOf(run.stage); st.players.length = 1; st.teams.length = 1;
    a.fans.length = 1; a.parts.length = 1; a.fans[0] = base; a.closed = true;
    { const p = st.players[0], i = startAt(st); p.hp = def.hp; p.x = i % st.N + .5; p.y = ((i / st.N) | 0) + .5; } // 敵は歩いて 8 マス以上離れた所に出るので重ならない
    st.players[-1] = { id: -1, team: 1, x: -99, y: -99, vx: 0, vy: 0, hp: 1, stun: 0, inv: 0, fx: {}, knockouts: 0, perf: resolvePerf(st.rules, null), log: newLog(), remote: null }; // 黒CRAC の持ち主
    if (def.time === Infinity) { st.rules.time = Infinity; st.timeLeft = Infinity; }
    st.story = { def, stage: def.id, mobs: [], waits: [], fires: [], fireSeq: 0, kills: 0, base, subs: base, seq: 0, over: null, more: def.every, rng: rng32((((st.seed || 1) * 1597334677) ^ 0x51ab3c7d) >>> 0) };
    if (def.boss) addMob(st, 'boss', HOME.x, HOME.y);
    for (let k = 0; k < def.first; k++) spawnMob(st);
    return st;
  }
  const minions = y => y.mobs.filter(m => m.type !== 'boss').length;
  // 自分の CRAC の爆発を敵へ。1 発につき 1 ダメージ(同時に 2 発当たれば 2)。黒CRAC は敵に効かない
  function killMobs(st, bursts) {
    const y = st.story, a = st.audience; bursts = bursts.filter(e => e.owner === 0); if (!bursts.length) return;
    const sets = bursts.map(e => new Set(e.cells.map(c => c.i)));
    y.mobs = y.mobs.filter(m => {
      let at = [cellAt(st, m)]; if (m.type === 'boss') at = bossCells(st, m); else if (m.type === 'd' && st.wall[at[0]]) at = around(st, at[0]); // D が壁や箱の上にいるときは、隣のマスまで届いた爆発が当たる
      const dmg = sets.filter(s => at.some(i => s.has(i))).length; if (!dmg) return true;
      m.hp -= dmg; m.hurtAt = st.t;
      if (m.hp > 0) { st.events.push({ type: 'storyHurt', x: m.x, y: m.y, boss: m.type === 'boss' }); return true; }
      const n = TYPES[m.type].reward * (y.koMul || 1); if (n) y.koMul = 1; y.kills++; // koMul:スパチャ「一発逆転」。次の 1 体だけ
      y.subs += n; a.fans[0] = y.subs; a.parts[0].ko += n;
      if (m.type === 'boss') y.bossDown = true; else if (!m.called) y.waits.push(st.t + y.def.respawn);
      st.events.push({ type: 'storyKill', x: m.x, y: m.y, n, mob: m.type });
      return false;
    });
  }
  // 黒CRAC を置く。roll を渡すとその向きへ dist マス転がす(速さは通常の転がりと同じ)。pierce:障害物の上も通り抜けて飛ぶ(斜めも可)
  function blackCrac(st, cx, cy, roll = null, { dist = 8, pierce = false, mute = false } = {}) {
    if (cx < 0 || cy < 0 || cx >= st.N || cy >= st.N || !pierce && (st.wall[cy * st.N + cx] || fwAt(st, cx, cy))) return false;
    const R = ATK.blackR, cells = blastCells(st, cx, cy, R);
    const f = { owner: -1, cx, cy, t: 0, fuse: st.players[-1].perf.fuse, R, cells, set: new Set(cells.map(c => c.i)), chain: 0, chainAt: Infinity, objs: blastObjs(st, cx, cy, R), id: ++st.fwSeq, boost: false };
    if (roll && dist > 0) { f.rolled = true; f.maxRoll = dist; f.pierce = pierce; f.roll = { dx: roll.x, dy: roll.y, speed: C.SPEED * ROLL_RULE.speed / Math.hypot(roll.x, roll.y), fromX: cx, fromY: cy, progress: 0, remaining: dist, ignoreOwner: false, bornFrame: st.frame }; }
    st.fws.push(f); if (!mute) st.events.push({ type: 'storyPlace' }); return true;
  }
  rollBlocked = wrap(rollBlocked, (orig, st, f, cx, cy) => f.pierce ? cx < 0 || cy < 0 || cx >= st.N || cy >= st.N : orig(st, f, cx, cy));
  // C:同じ行か列にいて、間に壁が無いときの向き
  function inLine(st, m, p) {
    const mx = Math.floor(m.x), my = Math.floor(m.y), px = Math.floor(p.x), py = Math.floor(p.y); if ((mx !== px) === (my !== py)) return null;
    const dx = Math.sign(px - mx), dy = Math.sign(py - my); for (let x = mx + dx, y = my + dy; x !== px || y !== py; x += dx, y += dy) if (st.wall[y * st.N + x]) return null;
    return { x: dx, y: dy };
  }
  // 攻撃。構えている間(aim)は止まり、時刻が来たら出す
  function attackMobs(st, near) {
    const y = st.story, p = st.players[0];
    for (const m of y.mobs) {
      if (st.t < m.holdUntil) { m.aim = null; continue; }
      if (m.type === 'b' && st.t >= m.next) {
        const c = cellAt(st, m), d = near[c]; if (d >= 0 && d <= ATK.bNear && blackCrac(st, c % st.N, (c / st.N) | 0)) m.next = st.t + ATK.bGap;
      } else if (m.type === 'c') {
        if (m.aim) { if (st.t >= m.aim.at) { const v = m.aim.dirs[0]; y.fires.push({ id: ++y.fireSeq, x: m.x + v.x * .5, y: m.y + v.y * .5, dx: v.x, dy: v.y }); m.aim = null; m.next = st.t + ATK.cGap; st.events.push({ type: 'storyFire' }); } }
        else if (st.t >= m.next) { const v = inLine(st, m, p); if (v) { m.x = Math.floor(m.x) + .5; m.y = Math.floor(m.y) + .5; m.tx = m.x; m.ty = m.y; m.aim = { at: st.t + ATK.cAim, dirs: [v] }; } }
      }
    }
  }
  /* ===== ボス「赤ピーマンくん」の行動(2026-12-28 本人指示。この順番を繰り返す) =====
     wait(最初だけ)→ ring 八方向へ黒CRAC → call 東西南北から敵A → dash 盤面の中央へ高速移動 → warn 予告 → beam レーザー → stun 硬直 → roll 四方向へ 12 個 → ring …
     ring・call・roll は、予告の始めに行き先(m.plan)を決めて見せ、時刻(m.until)が来たらそのとおりに出す。出し終えると plan は null で、次までの間になる。
     中央から動く行動が無いので、2 周目からの dash はその場で終わる。
     レーザーは予告の始めに向きを固定し、盤面の端まで届く。範囲は inBeam ひとつで決め、当たり・座席・雑魚・描画がすべてこれと同じ帯を使う */
  const inBeam = (b, x, y, pad = 0) => { const dx = x - b.x, dy = y - b.y, c = Math.cos(b.a), s = Math.sin(b.a); return dx * c + dy * s >= -pad && Math.abs(dy * c - dx * s) <= ATK.beamHalf + pad; };
  const DIR8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([x, y]) => Object.freeze({ x, y }));
  const inside = (st, x, y) => x >= 0 && y >= 0 && x < st.N && y < st.N, floorAt = (st, x, y) => inside(st, x, y) && !st.wall[y * st.N + x];
  function ringPlan(st, m) { // 本体のすぐ外の 8 マスから。落ちる先は、距離の目安にいちばん近い空いた床
    const x0 = Math.round(m.x) - 1, y0 = Math.round(m.y) - 1, used = new Set(), at = (o, v) => v > 0 ? o + 2 : v < 0 ? o - 1 : o + Math.floor(st.story.rng() * 2);
    return DIR8.map(v => {
      const x = at(x0, v.x), y = at(y0, v.y), want = ATK.ringDist / Math.hypot(v.x, v.y), c = []; for (let k = 0; k <= ATK.ringDist + 4; k++) { const X = x + v.x * k, Y = y + v.y * k; if (floorAt(st, X, Y) && !used.has(Y * st.N + X) && !fwAt(st, X, Y)) c.push(k); }
      c.sort((a, b) => Math.abs(a - want) - Math.abs(b - want)); const n = c.length ? c[0] : 0; used.add((y + v.y * n) * st.N + x + v.x * n); return { x, y, v, n };
    });
  }
  function rollPlan(st, m) { // 本体のまわりを風車の形に使い、12 個の出発点を重ねない。各向きの 3 個は、近・中・遠を無作為に割り当てる
    const x0 = Math.round(m.x) - 1, y0 = Math.round(m.y) - 1, y = st.story, out = [];
    for (const [v, sx, sy] of [[DIR8[0], x0 + 2, y0 - 1], [DIR8[2], x0, y0 + 2], [DIR8[4], x0 - 1, y0], [DIR8[6], x0 - 1, y0 - 1]]) {
      const d = [...ATK.rollDist]; for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(y.rng() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
      d.forEach((n, i) => out.push({ x: sx + (v.x ? 0 : i), y: sy + (v.x ? i : 0), v, n: n + Math.floor(y.rng() * (ATK.rollJit + 1)) }));
    }
    return out;
  }
  function callPlan(st) { // 東西南北の端。プレイヤーの近く(4 マス以内)は避けて、端に沿ってずらす
    const N = st.N, p = st.players[0], c = N / 2, busy = new Set(st.story.mobs.map(m => cellAt(st, m)));
    return [[N - 2, -1], [1, -1], [-1, N - 2], [-1, 1]].map(([fx, fy]) => { for (let k = 0; k < N - 2; k++) { const o = Math.floor(c) + (k % 2 ? -1 : 1) * Math.ceil(k / 2), x = fx < 0 ? o : fx, y = fy < 0 ? o : fy; if (floorAt(st, x, y) && !busy.has(y * N + x) && !fwAt(st, x, y) && Math.hypot(x + .5 - p.x, y + .5 - p.y) >= 4) return { x, y }; } return null; }).filter(Boolean);
  }
  function stepBoss(st, dt) {
    const p = st.players[0], y = st.story;
    for (const m of y.mobs) if (m.type === 'boss') {
      if (m.soft && !touching(m, p)) m.soft = false;
      if (m.mode === 'dash') continue;
      if (m.mode === 'warn' && !m.beam) { m.beam = { x: m.x, y: m.y, a: Math.atan2(p.y - m.y, p.x - m.x), from: st.t, at: st.t + ATK.warnSec, end: st.t + ATK.warnSec + ATK.beamSec, hit: false }; m.dir = dirOf(Math.cos(m.beam.a), Math.sin(m.beam.a)); st.events.push({ type: 'storyWarn' }); }
      const go = (mode, sec, plan = null) => { m.mode = mode; m.from = st.t; m.until = st.t + sec; m.plan = plan; }, rest = sec => { m.plan = null; m.from = st.t; m.until = st.t + sec; };
      const b = m.beam;
      if (b) {
        if (m.mode === 'warn' && st.t + 1e-9 >= b.at) { m.mode = 'beam'; breakSeats(st, b); st.events.push({ type: 'storyLaser' }); }
        if (m.mode !== 'beam') continue;
        if (st.t + 1e-9 >= b.end) { m.beam = null; go('stun', ATK.stunSec); st.events.push({ type: 'storyStun', x: m.x, y: m.y }); continue; }
        if (!b.hit && canHurt(st, p) && inBeam(b, p.x, p.y)) { b.hit = true; strike(st, [{ x: m.x, y: m.y }], true); } // 1 回の照射で当たるのは 1 度だけ。パリィはできず、バリアは効く
        y.mobs = y.mobs.filter(o => { if (o.type === 'boss' || !inBeam(b, o.x, o.y)) return true; if (!o.called) y.waits.push(st.t + y.def.respawn); st.events.push({ type: 'storyVanish', mob: { ...o } }); return false; }); // 巻き込まれた雑魚はすぐ消える(プレイヤーの撃破ではないので、人数・撃破数は増えない)
        continue;
      }
      if (st.t < m.holdUntil) { m.until += dt; m.from += dt; continue; } // 相手に当てた・防がれた直後のひるみの分だけ、次の行動が遅れる
      if (st.t + 1e-9 < m.until) continue;
      const face = () => { m.dir = dirOf(p.x - m.x, p.y - m.y); };
      if (m.mode === 'wait') { face(); go('ring', ATK.ringAim, ringPlan(st, m)); }
      else if (m.mode === 'ring') {
        if (m.plan) { for (const q of m.plan) blackCrac(st, q.x, q.y, q.v, { dist: q.n, pierce: true, mute: true }); st.events.push({ type: 'storyVolley' }); rest(ATK.ringRest); }
        else go('call', ATK.callAim, callPlan(st));
      } else if (m.mode === 'call') {
        if (m.plan) { // 雑魚の合計が上限を超える分は呼ばない(プレイヤーから遠い所を優先)
          const far = q => Math.hypot(q.x + .5 - p.x, q.y + .5 - p.y), list = [...m.plan].sort((a, c) => far(c) - far(a)).slice(0, Math.max(0, ATK.callMax - minions(y)));
          for (const q of list) if (!blocked(st, q.y * st.N + q.x)) { const o = addMob(st, 'a', q.x + .5, q.y + .5); o.called = true; o.holdUntil = st.t + ATK.callHold; st.events.push({ type: 'storyCall', x: o.x, y: o.y }); } rest(ATK.callRest);
        } else { m.mode = 'dash'; m.tx = CENTER.x; m.ty = CENTER.y; }
      } else if (m.mode === 'stun') { face(); go('roll', ATK.rollAim, rollPlan(st, m)); }
      else if (m.mode === 'roll') {
        if (m.plan) { // 出発点に CRAC があるときは、同じ列の隣のマスから
          for (const q of m.plan) for (const k of [0, -1, 1, 2]) if (blackCrac(st, q.x + q.v.x * k, q.y + q.v.y * k, q.v, { dist: Math.max(1, q.n - k), mute: true })) break; st.events.push({ type: 'storyVolley' }); rest(ATK.rollRest);
        } else { face(); go('ring', ATK.ringAim, ringPlan(st, m)); }
      }
    }
  }
  function breakSeats(st, b) {
    const m = MAPS[st.stageId], N = st.N, gone = []; for (let i = 0; i < N * N; i++) if (st.wall[i] && !st.obj[i] && inBeam(b, i % N + .5, ((i / N) | 0) + .5)) gone.push(i);
    if (!gone.length) return;
    for (const i of gone) { const x = i % N, y = (i / N) | 0; st.wall[i] = 0; if (m.rows[y][x] === 's') m.rows[y] = m.rows[y].slice(0, x) + '.' + m.rows[y].slice(x + 1); }
    st.terrainVer++; st.blastCache.clear(); st.objCache.clear();
    for (const f of st.fws) { f.cells = blastCells(st, f.cx, f.cy, f.R); f.set = new Set(f.cells.map(c => c.i)); f.objs = blastObjs(st, f.cx, f.cy, f.R); }
    st.events.push({ type: 'storySeats', cells: gone });
  }
  const between = (y, a, b) => a + Math.floor(y.rng() * (b - a + 1));
  // 床を歩く敵の次の 1 マス(無ければ -1 = 待つ)。d:プレイヤーまでの歩数
  function nextCell(st, m, c, d, taken) {
    const y = st.story, p = st.players[0], pick = l => l.length ? l[Math.floor(y.rng() * l.length)] : -1;
    const free = around(st, c).filter(j => !blocked(st, j) && !taken.has(j)), closer = free.filter(j => d[j] >= 0 && d[j] < d[c]);
    if ((m.type === 'a' || m.type === 'c') && Math.hypot(p.x - m.x, p.y - m.y) > ATK.sight) { // 徘徊:行き止まり以外では引き返さない
      if (!(m.leg > 0) || !free.includes(c + m.way)) { const on = free.filter(j => j - c !== -m.way), j = pick(on.length ? on : free); if (j < 0) return -1; m.way = j - c; m.leg = between(y, ATK.legMin, ATK.legMax); }
      m.leg--; return c + m.way;
    }
    m.leg = 0;
    if (m.type === 'b') {
      if (m.steps === undefined) m.steps = between(y, ATK.bStepMin, ATK.bStepMax);
      if (m.steps <= 0) { const j = pick(free); if (j >= 0) m.steps = between(y, ATK.bStepMin, ATK.bStepMax); return j; }
      const j = pick(closer); if (j >= 0) m.steps--; return j;
    }
    return pick(closer);
  }
  function moveMobs(st, dt, near) {
    const y = st.story, p = st.players[0], pc = cellAt(st, p), N = st.N; let open = null;
    for (const m of y.mobs) {
      m.moved = false; if (st.t < m.holdUntil || m.aim || m.type === 'boss' && m.mode !== 'dash') continue;
      const dash = m.mode === 'dash'; let rem = C.SPEED * (dash ? ATK.backSpeed : TYPES[m.type].speed) * dt; const x0 = m.x, y0 = m.y;
      if (m.type === 'd' && (st.t - Math.max(0, m.bornAt)) % (ATK.dChase + ATK.dRoam) >= ATK.dChase) { // ランダム移動:相手の位置は使わない。端に当たる向きは選び直す
        const to = () => { m.head = y.rng() * Math.PI * 2; }, nx = () => m.x + Math.cos(m.head) * rem, ny = () => m.y + Math.sin(m.head) * rem, off = () => nx() < .4 || ny() < .4 || nx() > N - .4 || ny() > N - .4;
        if (!m.roam) { m.roam = true; m.turnAt = st.t; } if (st.t + 1e-9 >= m.turnAt) { to(); m.turnAt += ATK.dTurn; } for (let k = 0; k < 40 && off(); k++) to();
        if (!off()) { const a = nx(), b = ny(); m.x = a; m.y = b; } m.tx = m.x; m.ty = m.y; m.dir = dirOf(Math.cos(m.head), Math.sin(m.head));
      } else if (m.type === 'd') { m.roam = false; // 追跡:障害物を無視し、向きを左右に振りながら寄る(実際の速さは常に 120%。近づく速さは振れの分だけ遅くなる)
        const a = Math.atan2(p.y - m.y, p.x - m.x), L = Math.hypot(p.x - m.x, p.y - m.y), b = a + Math.sin(st.t * ATK.dHz * Math.PI * 2 + m.sway) * ATK.dSway * Math.min(1, L), s = Math.min(rem, L);
        m.x = Math.max(.4, Math.min(N - .4, m.x + Math.cos(b) * s)); m.y = Math.max(.4, Math.min(N - .4, m.y + Math.sin(b) * s)); m.tx = m.x; m.ty = m.y;
        { const ax = p.x - m.x, ay = p.y - m.y, side = m.dir === 'left' || m.dir === 'right'; m.dir = m.dir ? dirOf(side ? ax * 1.3 : ax, side ? ay : ay * 1.3) : dirOf(ax, ay); } // 絵の向きは相手のいる側(揺れでちらつかせない。縦横は 1.3 倍の差がつくまで入れ替えない)
      } else if (dash) { // 中央への高速移動:座席を通り抜けてまっすぐ進み、着いたらすぐレーザーの予告へ。soft:着いたとき重なっていたら、一度離れるまで触れても当たらない
        const dx = CENTER.x - m.x, dy = CENTER.y - m.y, L = Math.hypot(dx, dy); if (L <= rem) { m.x = CENTER.x; m.y = CENTER.y; m.mode = 'warn'; m.soft = true; } else { m.x += dx / L * rem; m.y += dy / L * rem; } m.tx = m.x; m.ty = m.y;
      } else for (let guard = 0; guard < 4 && rem > 1e-9; guard++) {
        const c = cellAt(st, m), t = Math.floor(m.ty) * N + Math.floor(m.tx);
        if (c === pc) { m.tx = p.x; m.ty = p.y; guard = 9; }       // 同じマスまで来たら本人へまっすぐ
        else {
          if (t !== c && blocked(st, t)) { m.tx = c % N + .5; m.ty = ((c / N) | 0) + .5; } // 行き先に CRAC を置かれた:今のマスへ戻る
          if (Math.hypot(m.tx - m.x, m.ty - m.y) < 1e-6) {
            let d = near; if (d[c] < 0) d = open || (open = field(st, false)); // CRAC で塞がれているときは、CRAC が無いとみなした道で近づいて手前で待つ
            const taken = new Set(y.mobs.filter(o => o !== m && ground(o)).map(o => Math.floor(o.ty) * N + Math.floor(o.tx)));
            const j = nextCell(st, m, c, d, taken); if (j < 0) break; // 前がつかえていれば待つ(重ならない)
            m.tx = j % N + .5; m.ty = ((j / N) | 0) + .5;
          }
        }
        const dx = m.tx - m.x, dy = m.ty - m.y, L = Math.hypot(dx, dy), s = Math.min(L, rem); if (L < 1e-9) break;
        m.x += dx / L * s; m.y += dy / L * s; rem -= s;
      }
      if (ground(m) && cellAt(st, m) === pc) { m.tx = m.x; m.ty = m.y; }
      m.moved = Math.hypot(m.x - x0, m.y - y0) > 1e-4; if (m.moved && m.type !== 'd') m.dir = dirOf(m.x - x0, m.y - y0);
    }
  }
  // 敵の攻撃を当てる。通常対戦の「敵の CRAC に当たった」と同じ処理(停止・無敵・バリア・パリィ)を使う。報酬は無い
  parryFront = wrap(parryFront, (orig, st, pl, h) => !h.noParry && orig(st, pl, h));
  function strike(st, from, noParry = false) {
    const p = st.players[0], hp = p.hp, near = from.slice().sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    st.hitQ.set(0, [{ cause: 'enemy', owner: -1, sk: '', mode: 'stun', x: near.x, y: near.y, rolled: false, noParry }]);
    resolveHits(st); return p.hp < hp;
  }
  const miracle = st => !!st.story && st.t < (st.story.miracleUntil || 0); // 「奇跡体現」の間は、どの被弾も成り立たない
  const canHurt = (st, p) => !(isGhost(p) || p.stun > 0 || p.inv > 0 || miracle(st));
  resolveHits = wrap(resolveHits, (orig, st) => { if (miracle(st)) st.hitQ.clear(); return orig(st); });
  const touching = (m, p) => m.type === 'boss' ? Math.max(Math.abs(m.x - p.x), Math.abs(m.y - p.y)) < ATK.bossHalf + C.PR : Math.hypot(m.x - p.x, m.y - p.y) < C.PR * 2;
  function touchPlayer(st) {
    const p = st.players[0]; if (!canHurt(st, p)) return;
    const hits = st.story.mobs.filter(m => st.t >= m.holdUntil && m.mode !== 'dash' && !m.soft && touching(m, p)); // 高速移動中のボスは触れても当たらない
    if (!hits.length) return;
    if (strike(st, hits)) for (const m of st.story.mobs) { if (Math.hypot(m.x - p.x, m.y - p.y) <= ATK.recoilR) m.holdUntil = st.t + p.stun + ATK.recoil; }
    else for (const h of hits) h.holdUntil = st.t + ATK.guardSec;
  }
  // 火球:壁・箱まで直進して消える(箱は壊さない。CRAC の上は素通り)。防がれても当たっても消える。停止・無敵の間はすり抜ける
  function moveFires(st, dt) {
    const y = st.story, p = st.players[0], reach = C.PR + ATK.fireHit;
    y.fires = y.fires.filter(f => {
      const n = 4, s = ATK.fireSpeed * dt / n;
      for (let k = 0; k < n; k++) {
        f.x += f.dx * s; f.y += f.dy * s; const cx = Math.floor(f.x), cy = Math.floor(f.y);
        if (cx < 0 || cy < 0 || cx >= st.N || cy >= st.N || st.wall[cy * st.N + cx]) { st.events.push({ type: 'storyPuff', x: f.x, y: f.y }); return false; }
        if (canHurt(st, p) && Math.hypot(f.x - p.x, f.y - p.y) < reach) { strike(st, [{ x: f.x - f.dx * .5, y: f.y - f.dy * .5 }]); st.events.push({ type: 'storyPuff', x: f.x, y: f.y }); return false; }
      }
      return true;
    });
  }
  function refill(st) {
    const y = st.story, D = y.def;
    y.waits = y.waits.filter(at => !(st.t + 1e-9 >= at && minions(y) < D.max && spawnMob(st)));
    if (st.t + 1e-9 >= y.more) { y.more += D.every; if (minions(y) + y.waits.length < D.max) spawnMob(st); } // 上限まで少しずつ増える
  }
  function stepStory(orig, st, inputs, dt) {
    const y = st.story; if (y.over || st.ended || !st.started) return;
    const last = st.timeLeft - dt <= 1e-9, from = st.events.length;
    if (last) st.timeLeft += 1;                                     // 通常対戦の終了処理(特別賞・順位・結果画面)へ入れない
    orig(st, inputs, dt);
    if (last) st.timeLeft = 0;
    killMobs(st, st.events.slice(from).filter(e => e.type === 'burst'));
    if (y.def.boss ? y.bossDown : y.subs >= y.def.goal) { y.over = 'clear'; return; } // 到達を最優先(同じ瞬間のダウン・時間切れより先)
    if (isGhost(st.players[0])) { y.over = 'down'; return; }
    if (last) { y.over = 'time'; return; }
    refill(st);
    const near = field(st, true); attackMobs(st, near); moveMobs(st, dt, near); stepBoss(st, dt); moveFires(st, dt); touchPlayer(st);
    if (isGhost(st.players[0])) y.over = 'down';
  }
  step = wrap(step, (orig, st, inputs, dt) => st.story ? stepStory(orig, st, inputs, dt) : orig(st, inputs, dt));
  // 転がした CRAC は、通常対戦の相手と同じ幅で敵にも当たって止まる(黒CRAC は敵を素通り)
  rollContact = wrap(rollContact, (orig, st, f, distance, ...rest) => {
    if (f.pierce) { // 飛んでいる黒CRAC:プレイヤーに触れたらその手前で止まる。障害物の上では止まらない
      const r = f.roll, p = st.players[0]; if (st.wall[r.fromY * st.N + r.fromX]) return false;
      const x = r.fromX + .5 + r.dx * r.progress, y = r.fromY + .5 + r.dy * r.progress, L2 = r.dx * r.dx + r.dy * r.dy, k = Math.max(0, Math.min(distance, ((p.x - x) * r.dx + (p.y - y) * r.dy) / L2)); return Math.hypot(x + r.dx * k - p.x, y + r.dy * k - p.y) < C.PR + .34;
    }
    if (orig(st, f, distance, ...rest)) return true;
    if (!st.story || f.owner < 0) return false;
    const r = f.roll, x = r.fromX + .5 + r.dx * r.progress, z = r.fromY + .5 + r.dy * r.progress;
    return st.story.mobs.some(m => { const reach = (m.type === 'boss' ? ATK.bossHalf : C.PR) + .34, along = (m.x - x) * r.dx + (m.y - z) * r.dy, across = (m.x - x) * r.dy - (m.y - z) * r.dx; return Math.abs(across) <= reach && along + reach >= -1e-9 && along - reach <= distance + 1e-9; });
  });
  playerCount = wrap(playerCount, (orig, rules) => run.on && !run.making ? 1 : orig(rules));
  newState = wrap(newState, (orig, rules, seed, chars, ...rest) => {
    if (!run.on || rest[3]) return orig(rules, seed, chars, ...rest);
    const c = STAGES[run.stage].char; if (STAGES[run.stage].map === ARENA) resetArena(); run.making = true; try { return toStory(orig(rules, seed, [c, c, c, c], ...rest)); } finally { run.making = false; }
  });

  /* ===== 始める・終える ===== */
  // 通常対戦の設定(選んだキャラ・ルール)は控えておき、ストーリーを出るときに戻す。保存データには書かない
  function startStage(i, intro) {
    closeMenu(); hideEnd(); primeArt();
    if (!run.on) run.saved = { char: selection[0] };
    run.on = true; run.stage = i; run.endT = 0; run.gone = []; const D = STAGES[i];
    syncRules(); RULES.map = D.map; RULES.team = 'off'; selection[0] = D.char;
    showScreen('battle'); baseNewMatch({ intro }); scReset(S);
    STYLE[-1] = { ...STYLE[0], id: '', name: '', main: '#2a2036', sub: '#000000', body: '#120d1a', light: 'rgba(96,0,60,', glyph: '', fwFill: '#2a2036', fwStroke: '#000000' }; // 黒CRAC の色
    heading(true);
  }
  function leave() {
    if (!run.on) return; run.on = false; hideEnd(); heading(false);
    selection[0] = run.saved.char; run.saved = null; syncRules();
  }
  let headText = null;
  function heading(on) { const h = $('fanHeading'), g = $('fanScores'); if (on) { if (headText === null) headText = [h.textContent, g.getAttribute('aria-label')]; g.setAttribute('aria-label', '登録者数'); showGoal(); } else if (headText) { h.textContent = headText[0]; g.setAttribute('aria-label', headText[1]); headText = null; } $('app').classList.toggle('storyPlay', on); devButtons(on); }
  function showGoal() {
    const D = STAGES[run.stage], boss = D.boss && S && S.story && S.story.mobs.find(m => m.type === 'boss');
    const text = D.boss ? `${D.id} ボス HP ${boss ? boss.hp : 0}/${TYPES.boss.hp}` : `${D.id} 目標 ${people(D.goal)}`; if ($('fanHeading').textContent !== text) $('fanHeading').textContent = text;
    run.badge = $('fanHeading').getClientRects().length ? '' : text; // スマホの配置では見出しが出ないので、盤面の左上に描く
  }
  const baseNewMatch = newMatch;
  newMatch = opts => run.on ? startStage(run.stage, false) : baseNewMatch(opts); // 一時停止の「やり直す」
  drawMatchPicks = wrap(drawMatchPicks, orig => run.on ? false : orig());
  showScreen = wrap(showScreen, (orig, name) => { closeMenu(); if (isMenu(name) || name === 'select') leave(); return orig(name); });
  // 時間無制限(1-5):時計は満タンのまま「∞」
  const endless = st => !!(st && st.story && st.story.def.time === Infinity);
  timeGaugeState = wrap(timeGaugeState, (orig, st = S) => endless(st) ? { total: 1, left: 1, ratio: 1, pct: 100, zone: 'green', color: HUD_FX.time.colorGreen } : orig(st));
  updateBattleReadouts = wrap(updateBattleReadouts, orig => { orig(); if (endless(S)) $('pcClockText').textContent = $('mobileClockText').textContent = '∞'; });
  // 戦闘曲:1-1〜1-4 は「馬面英雄譚」、1-5 は「The Road to a Miracle」(繰り返し)。通常対戦の曲の順番(bgmQueue)には触らない
  const song = () => SONGS[STAGES[run.stage].boss ? 2 : 1], songLen = () => { const e = bgmCache.get(SONGS[2].url); return e && e.buf ? e.buf.duration : SONGS[2].duration; };
  bgmPickNextBattle = wrap(bgmPickNextBattle, orig => { if (!run.on) return orig(); bgmMatchSeq++; return bgmCurBattle = song(); });
  bgmBattleUrl = wrap(bgmBattleUrl, orig => run.on ? song().url : orig());
  bgmBattleKey = wrap(bgmBattleKey, orig => run.on ? song().id : orig());
  isBattleUrl = wrap(isBattleUrl, (orig, url) => orig(url) || url === SONGS[1].url || url === SONGS[2].url);
  bgmBattleOffset = wrap(bgmBattleOffset, orig => endless(S) ? Math.max(0, S.t) % songLen() : orig());
  bgmStartNode = wrap(bgmStartNode, (orig, e, o) => { orig(e, o); if (o.mode === 'battle' && o.url === SONGS[2].url && bgmActive && bgmActive.url === o.url) bgmActive.src.loop = true; });
  // サウンドトラック:ストーリーの 3 曲を最後に足す
  soundtrackTracks = wrap(soundtrackTracks, orig => [...orig(), ...SONGS.map(s => ({ ...s }))]);

  /* ===== 実況・解説の音声(本人の素材 assets/voice/ja/story_voice_*.mp3。ファイルは変えない) =====
     1 本ずつ順番に流す。ダウン・クリアは割り込む。読み込み(voiceLoadUrl)・音量・消音は既存のボイスと同じ。読めない音声は飛ばして次へ進む */
  const VO = k => `assets/voice/ja/story_voice_${k}.mp3`, VO_VOL = .65, DUCK = .35, VO_WAIT = 3000, VO_LATE = 4; // 仮:音量の倍率(既存の VOICE.vol と同じ)、BGM を下げる割合、読み込みを待つ上限(ms)、レーザーの実況がこの秒数(試合時間)より遅れたら流さない
  const VO_TUNE = { torikura_sad: 1.6, chemical_enemy_d: 1.25 };                    // 仮:録音が小さい 2 本だけ、ほかの音声の大きさへ近づける(ファイルはそのまま)
  const LINES = Object.freeze({ open: ['torikura_start', 'torikura_intro', 'chemical_intro'], ...Object.fromEntries(['a', 'b', 'c', 'd'].map(k => [k, ['torikura_question', 'chemical_enemy_' + k]])), boss: ['torikura_boss', 'chemical_boss'], laser: ['torikura_laser', 'chemical_laser', 'torikura_sad'], down: ['torikura_down'], clear: ['torikura_clear'] });
  const vo = { match: null, said: new Set(), q: [], cur: null, log: [] };
  const linesOf = i => { const D = STAGES[i]; return [...(i ? [] : LINES.open), ...(D.boss ? [...LINES.boss, ...LINES.laser] : [...LINES[D.debut], ...LINES.clear]), ...LINES.down]; };
  function duck(on) { const n = audioOutputs.bgm; if (!n || !actx) return; const v = OPTIONS.muted || OPTIONS.bgmMuted ? 0 : OPTIONS.bgmVolume / 100; try { n.gain.cancelScheduledValues(actx.currentTime); n.gain.setTargetAtTime(v * (on ? DUCK : 1), actx.currentTime, .1); } catch (_) {} vo.ducked = on; }
  function hush() { const c = vo.cur; vo.cur = null; if (!c) return; clearTimeout(c.timer); if (c.src) { c.src.onended = null; try { c.src.stop(); c.src.disconnect(); c.gain.disconnect(); } catch (_) {} } }
  function quiet() { hush(); vo.q = []; if (vo.ducked) duck(false); }          // 止めて、残りも捨てる
  function hold() { const k = vo.cur && vo.cur.key; hush(); if (k) vo.q.unshift(k); if (vo.ducked) duck(false); } // 一時停止・画面が隠れた:戻ったら同じ音声から続ける
  function tell(name, first = false) { if (vo.said.has(name)) return; vo.said.add(name); if (first) { quiet(); voiceStopActive(); } vo.q.push(...LINES[name]); pump(); }
  function pump() {
    if (vo.cur || !run.on) return;
    if (!vo.q.length) { if (vo.ducked) duck(false); return; }
    if (battlePaused() || document.hidden || settingsOpen() || voiceCurrentInfo()) return; // 「すたーと！」などの既存のボイスが終わるのを待つ
    if (!voiceIsOn() || !audioCanRun()) { quiet(); return; }
    if (vo.q[0] === LINES.laser[0] && S && S.t - vo.laserAt > VO_LATE) { vo.q.splice(0, LINES.laser.length); vo.said.delete('laser'); pump(); return; } // 前の音声が長引いて場面が過ぎた。次のレーザーで流す
    const key = vo.q.shift(), c = vo.cur = { key, src: null }, next = () => { if (vo.cur !== c) return; hush(); pump(); };
    c.timer = setTimeout(() => { vo.log.push({ key, how: 'skip' }); next(); }, VO_WAIT);
    const go = e => {
      if (vo.cur !== c) return; clearTimeout(c.timer); if (!e || !e.buf || !audioCanRun()) { vo.log.push({ key, how: 'skip' }); next(); return; }
      try {
        const s = c.src = actx.createBufferSource(), g = c.gain = actx.createGain(); s.buffer = e.buf; g.gain.value = VO_VOL * (VO_TUNE[key] || 1); s.connect(g).connect(audioOutput('voice')); s.onended = next; s.start();
        c.timer = setTimeout(next, e.buf.duration * 1000 + 1500); duck(true); vo.log.push({ key, how: 'play', at: performance.now(), sec: e.buf.duration }); // 終わりの知らせが来ないときの保険
      } catch (_) { vo.log.push({ key, how: 'skip' }); next(); }
    };
    const e = voiceCache.get(VO(key)); if (e && e.buf) go(e); else Promise.resolve(voiceLoadUrl(VO(key))).then(go, () => go(null));
  }
  // 試合の様子から、流す音声を決める(どれも 1 試合に 1 回まで)
  function narrate(st, events) {
    if (vo.match !== st) { quiet(); vo.match = st; vo.said.clear(); vo.log = []; }
    const y = st.story; if (!st.started) return;
    if (y.over) { if (y.over === 'down') tell('down', true); else if (y.over === 'clear' && !y.def.boss) tell('clear', true); else if (!vo.said.has('end')) { vo.said.add('end'); quiet(); } return; }
    if (!run.stage) tell('open'); if (y.def.boss) tell('boss'); else if (y.mobs.some(m => m.type === y.def.debut)) tell(y.def.debut);
    if (events.some(e => e.type === 'storyLaser')) { if (!vo.said.has('laser')) vo.laserAt = st.t; tell('laser'); }
  }
  updateAudioOutputs = wrap(updateAudioOutputs, orig => { orig(); if (vo.cur && !voiceIsOn()) quiet(); else if (vo.ducked) duck(true); });
  voiceStop = wrap(voiceStop, orig => { orig(); if (battlePaused() || document.hidden) hold(); else quiet(); });          // 画面の移動・やり直し・一時停止
  voiceStopActive = wrap(voiceStopActive, (orig, ...a) => { orig(...a); if (battlePaused() || document.hidden) hold(); }); // 画面が隠れたとき
  voiceCue = wrap(voiceCue, (orig, key, se = null) => { if (!run.on || !vo.cur) return orig(key, se); if (se) sfx(se); return se ? 'se' : 'none'; }); // 実況の間は秒読みなどのボイスを重ねない(文字と効果音は出る)
  voiceOnDefeats = wrap(voiceOnDefeats, (orig, ids) => run.on ? 'none' : orig(ids));                                      // ストーリーのダウンは実況の音声
  collectMatchPreloadTasks = wrap(collectMatchPreloadTasks, orig => { const l = orig(); if (run.on && actx && voiceIsOn()) for (const k of linesOf(run.stage)) if (!(voiceCache.get(VO(k)) || {}).buf) l.push(() => voiceLoadUrl(VO(k))); if (run.on && actx) l.push(() => voiceLoadUrl(SE_MIRACLE)); return l; });

  /* ===== 試合中の表示 ===== */
  const MINE = ['storyKill', 'storyHurt', 'storyPlace', 'storyFire', 'storyPuff', 'storyWarn', 'storyLaser', 'storySeats', 'storyVolley', 'storyCall', 'storyStun', 'storyVanish', 'storyMiracle'];
  const spray = (x, y, n, v0, cols, s = .1) => { for (let k = 0; k < n; k++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * v0; fx.parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: .5, col: cols[k % cols.length], s }); } };
  consumeEvents = wrap(consumeEvents, (orig, st) => {
    if (!st.story) return orig(st);
    const mine = st.events.filter(e => MINE.includes(e.type)); st.events = st.events.filter(e => !MINE.includes(e.type));
    for (const e of mine) {
      if (e.type === 'storyKill') {
        const boss = e.mob === 'boss'; for (let k = 0; k < (boss ? 3 : 1); k++) fx.rings.push({ x: e.x, y: e.y, R: boss ? 1.5 + k : .7, t: 0 });
        fx.floats.push({ x: e.x, y: e.y - .6, text: boss ? 'ボス撃破！' : `+${people(e.n)}`, t: 0, col: '#d6336c', parry: false });
        spray(e.x, e.y, boss ? 90 : 18, boss ? 9 : 4, ['#ffcf3f', '#ffffff', '#8b6bff'], boss ? .16 : .1);
        if (st === S && chatActive(st) && chatState.match === st) chatQueue('ko', { foeId: 0 });
      } else if (e.type === 'storyHurt') { spray(e.x, e.y, 8, 3, ['#ffffff', '#ff8a8a']); fx.floats.push({ x: e.x, y: e.y - (e.boss ? 1.2 : .6), text: 'HIT!', t: 0, col: '#e0244f', parry: false }); }
      else if (e.type === 'storyPlace') sfx('place', .5);
      else if (e.type === 'storyFire') sfx('pop', .5);
      else if (e.type === 'storyWarn') sfx('skill', .8);
      else if (e.type === 'storyLaser') { sfx('pop', 1.2); sfx('crack'); if (!calm()) fx.shake = Math.max(fx.shake, .5); }
      else if (e.type === 'storyVolley') { sfx('place'); sfx('kick'); }
      else if (e.type === 'storyCall') { spray(e.x, e.y, 14, 3, ['#548ddb', '#ffffff']); fx.rings.push({ x: e.x, y: e.y, R: .8, t: 0 }); sfx('pop', .4); }
      else if (e.type === 'storyStun') fx.floats.push({ x: e.x, y: e.y - 1.4, text: 'チャンス！', t: 0, col: '#e08a00', parry: false });
      else if (e.type === 'storyVanish') { run.gone.push({ m: e.mob, at: clock }); spray(e.mob.x, e.mob.y, 22, 5, ['#ffe066', '#ff7a5c', '#ffffff']); fx.rings.push({ x: e.mob.x, y: e.mob.y, R: .7, t: 0 }); sfx('crack'); }
      else if (e.type === 'storyMiracle') { for (let k = 0; k < 3; k++) fx.rings.push({ x: e.x, y: e.y, R: 1 + k * .6, t: 0 }); spray(e.x, e.y, 50, 6, RAINBOW, .12); }
      else if (e.type === 'storySeats') for (const i of e.cells) spray(i % st.N + .5, ((i / st.N) | 0) + .5, 5, 4, ['#c23b57', '#8c2338', '#ffffff']);
      else spray(e.x, e.y, 8, 2, ['#ff7a1a', '#ffe066']);
    }
    if (mine.some(e => e.type === 'storyKill')) crowdPlay('large');
    run.mine = mine; try { orig(st); } finally { run.mine = null; }
    if (st === S) { showGoal(); narrate(st, mine); }
    if (st === S && st.story.over && phase === 'play') { phase = END; run.endT = 0; releaseInputs(); bgmStop(.3); if (!(st.story.over === 'clear' && st.story.def.boss)) resultAudioPreload(st.story.over === 'clear' ? 'win' : 'lose'); }
  });
  updatePhase = wrap(updatePhase, (orig, dt) => {
    pump(); if (phase !== END) return orig(dt);
    const boss = S.story.def.boss && S.story.over === 'clear'; run.endT += dt;
    if (!run.shown && run.endT >= (boss ? BOSS_WAIT : END_WAIT)) { if (boss) { record(run.stage, S.story.subs); run.last = { subs: S.story.subs }; toMenu('ending'); return; } showEnd(); }
    if (run.shown) padEnd();
  });
  // ジングルの途中(読み込み待ちを含む)で画面を離れたら、戻ったときに結果の BGM を鳴らす。本体の bgmVisible は、通常対戦の結果画面だけをそうする(2026-12-28 独立レビューの指摘)
  bgmVisible = wrap(bgmVisible, (orig, on) => {
    const cut = !on && !!(jingleActive || jinglePending) && run.on && run.shown && phase === END; orig(on);
    if (cut && !bgmTarget && ASSETS.bgm.result) { bgmTarget = { mode: 'loop', key: 'result', url: ASSETS.bgm.result, vol: bgmVolFor('result') }; bgmPaused = { ...bgmTarget, offset: 0 }; }
  });
  isResultRevealed = wrap(isResultRevealed, orig => orig() || run.on && run.shown && phase === END && !settingsOpen()); // 勝敗のジングルと結果の BGM を流用
  // コメント欄:相手の呼び名は「モンスター」(敵の名前は未定)
  chatFill = wrap(chatFill, (orig, st, text, v) => orig(st, st.story ? text.replace(/\{foe\}/g, 'モンスター') : text, v));
  /* ===== スパチャ =====
     出る条件・確率・間隔・取り方・1 試合の上限は通常対戦と同じ(js/ui/superchat.js)。ここで決めるのは、ストーリーで成り立つ種類と効果だけ。
       一発逆転:次に倒す 1 体の報酬 ×3／起死回生:HP 全回復／絶対偶像:登録者 ＋20,000 人／七転八起:出ない(ダウン=失敗のため)
       ボス戦では、登録者に関わる 2 つは意味が無いので出さない。絶対偶像は、それ 1 つで目標に届くステージ(1-1)でも出さない(仮)
     虹色の枠(通常対戦ではキャラ専用の 'cyber')は、ストーリーでは「奇跡体現」。取ると既存の虹色スパチャと同じカットインの後、MIRACLE.sec 秒の完全無敵 */
  const MIRACLE = Object.freeze({ name: '奇跡体現', sec: 10, every: 45, chance: .5, from: 15, to: 40 }); // sec は指示(暫定)。ほかは仮:every 秒ごとに 1 度、chance の確率で、その区間の from〜to 秒のどこかに出る
  const MIRACLE_DESC = `${MIRACLE.sec} 秒間 完全無敵`, RAINBOW = ['#ff5a7a', '#ffb23f', '#ffe45c', '#56e39f', '#4fc3ff', '#8f7bff', '#ff6fd8'];
  superChatUsable = wrap(superChatUsable, (orig, st, pl, kind) => {
    if (!st || !st.story) return orig(st, pl, kind); const y = st.story, D = y.def; if (!pl || isGhost(pl) || y.over || st.ended || !st.started) return false;
    return kind === 'revive' || kind === 'cyber' || !D.boss && (kind === 'reversal' || kind === 'idol' && D.goal - y.base > SC_FX_RULE.idolFans);
  });
  applySuperChat = wrap(applySuperChat, (orig, st, pl, kind) => {
    if (!st || !st.story) return orig(st, pl, kind); if (!superChatUsable(st, pl, kind)) return false; const y = st.story;
    if (kind === 'reversal') y.koMul = SC_FX_RULE.koMul;
    else if (kind === 'revive') pl.hp = y.def.hp;
    else if (kind === 'idol') { y.subs += SC_FX_RULE.idolFans; st.audience.fans[0] = y.subs; }
    else { y.miracleUntil = st.t + MIRACLE.sec; if (pl.stun > 0) pl.stun = 0; st.events.push({ type: 'storyMiracle', x: pl.x, y: pl.y }); } // 停止中に取ったら、すぐ動ける
    st.events.push({ type: 'superchat', id: pl.id, kind: kind === 'cyber' ? 'miracle' : kind }); return true;
  });
  // 効果の抽選:重みは通常対戦と同じ。その場で成り立たないものが当たったら出さない(ほかの種類が増えないように)
  scPickKind = wrap(scPickKind, (orig, st) => {
    if (!st.story) return orig(st); const w = Object.entries(SC_RULE.weights).filter(([k]) => k !== 'rise'), p = st.players[0]; let r = scRnd() * w.reduce((a, [, n]) => a + n, 0), pick = w[0][0];
    for (const [k, n] of w) { r -= n; if (r < 0) { pick = k; break; } } return superChatUsable(st, p, pick) && !(pick === 'revive' && p.hp >= st.story.def.hp) ? pick : null;
  });
  // 名前と説明:行・独立取得欄・カットインのどれも scGiftInfo から取るので、ここだけで替わる(2026-12-30 独立レビューの指摘)
  scGiftInfo = wrap(scGiftInfo, (orig, st, kind) => st && st.story && kind === 'cyber' ? { name: MIRACLE.name, title: MIRACLE.name, desc: MIRACLE_DESC } : orig(st, kind));
  scSpawn = wrap(scSpawn, (orig, st, kind, cause) => {
    const it = orig(st, kind, cause); if (it && st.story && kind === 'cyber') { it.el.dataset.kind = 'miracle'; it.el.classList.add('scs-miracle'); } return it;
  });
  // 発動の音:専用の SE だけ。虹色スパチャのファンファーレ(ジングル)は鳴らさない
  scPlayJingle = wrap(scPlayJingle, orig => {
    if (!S || !S.story) return orig(); run.seLog = (run.seLog || 0) + 1;
    try {
      if (!audioCanRun() || RULES.sound !== 'on' || jingleSilenced()) return null; const e = voiceCache.get(SE_MIRACLE); if (!e || !e.buf) { voiceLoadUrl(SE_MIRACLE); return null; }
      const s = actx.createBufferSource(), g = actx.createGain(); s.buffer = e.buf; g.gain.value = .6; s.connect(g).connect(audioOutput('sound')); s.onended = () => { try { s.disconnect(); g.disconnect(); } catch (_) {} }; s.start(); return s; // 音量の倍率は仮
    } catch (_) { return null; }
  });
  superchatOnEvents = wrap(superchatOnEvents, (orig, st) => { orig(st); if (st.story && run.mine && run.mine.some(e => e.type === 'storyKill' && e.mob !== 'boss')) scTrigger(st, 'ko'); });
  updateSuperchat = wrap(updateSuperchat, (orig, dt) => {
    orig(dt); const st = S; if (!st || !st.story || !scOn(st) || st.story.over) return; const y = st.story, k = Math.floor(st.t / MIRACLE.every);
    if (k !== y.miracleTurn) { y.miracleTurn = k; y.miracleAt = scRnd() < MIRACLE.chance ? k * MIRACLE.every + MIRACLE.from + scRnd() * (MIRACLE.to - MIRACLE.from) : null; }
    if (y.miracleAt != null && st.t >= y.miracleAt && chatActive(st)) { y.miracleAt = null; scSpawn(st, 'cyber', 'rainbow'); }
  });
  // 一時停止メニューの「スパチャを出す(開発用)」:ストーリーの間だけ、虹の名前を替え、出ない七転八起を隠す
  function devButtons(on) { for (const b of document.querySelectorAll('#pauseDevSc button')) { if (b.dataset.kind === 'cyber') b.textContent = `${on ? MIRACLE.name : SC_KINDS.cyber.name}（虹）`; if (b.dataset.kind === 'rise') b.hidden = on; } }
  // 奇跡体現の見た目:足元の虹の輪(残り時間の分だけ残る)と、体を包むオーラ。残り 2 秒は点滅
  function drawMiracle(st, pl, t, front) {
    if (!miracle(st)) return; const left = st.story.miracleUntil - st.t, still = calm(), x = pl.x * CS, y = pl.y * CS, spin = still ? 0 : t * 2.4; if (left < 2 && !still && Math.floor(t * 8) % 2) return;
    ctx.save();
    if (!front) { const r = CS * (1.05 + (still ? 0 : .08 * Math.sin(t * 7))), g = ctx.createRadialGradient(x, y - CS * .3, CS * .1, x, y - CS * .3, r); g.addColorStop(0, 'rgba(255,255,255,.95)'); RAINBOW.forEach((c, i) => g.addColorStop(.3 + i * .09, c + 'aa')); g.addColorStop(1, 'rgba(255,111,216,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y - CS * .3, r, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.lineWidth = Math.max(3, CS * .11); const n = RAINBOW.length * 2, on = Math.ceil(n * left / MIRACLE.sec); for (let i = 0; i < on; i++) { ctx.strokeStyle = RAINBOW[i % RAINBOW.length]; ctx.beginPath(); ctx.arc(x, y - CS * .2, CS * .95, spin + i * Math.PI * 2 / n, spin + (i + .86) * Math.PI * 2 / n); ctx.stroke(); } }
    ctx.restore();
  }

  // 敵の絵(本人提供の四面図。tools/build_story_enemies.py)。読めないときは色の丸。値は足元の中心の左右の位置(0〜1)。向きは動く向き、構えているときは狙う向き
  const SHEET = { a: { front: .5128, right: .4303, back: .5099, left: .5693 }, b: { front: .5069, right: .4245, back: .4966, left: .5755 }, c: { front: .5065, right: .4549, back: .5032, left: .5451 }, d: { front: .5032, right: .4671, back: .5031, left: .5329 }, boss: { front: .4974, right: .5359, back: .4936, left: .4485 } };
  const artKeys = k => Object.keys(SHEET[k]).map(d => `${k}_${d}`);
  const art = {}; function primeArt() { for (const k in TYPES) for (const n of artKeys(k)) if (!art[n]) { art[n] = new Image(); art[n].src = `assets/ui/story_mob_${n}.webp`; } }
  const LIKE = { a: ['ant', 225, .8], b: ['ubiba', 242, 1], c: ['ubiba', 242, 1], d: ['ubiba', 242, 1] }, BOSS_H = 2.7; // 盤面のキャラの正面の絵の高さ(px)と倍率。A はピノの 0.8 倍、B はばあちゃると同じ(どちらも決定)。C・D も同じにした(仮)。ボスの高さ(マス)は仮
  const dirOf = (x, y) => Math.abs(x) >= Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'back' : 'front';
  function mobSize(m) { // 描く大きさ(px)
    if (m.type === 'boss') return CS * BOSS_H; const l = LIKE[m.type]; return l[1] * charVisualOf(l[0]).scale * CS * CHAR_DRAW.baseTileHeight * CHAR_DRAW.globalScale / CHAR_DRAW.refSpriteH * l[2];
  }
  const FALLBACK = { a: '#548ddb', b: '#ffd23a', c: '#6b666c', d: '#c07845', boss: '#e5322d' };
  function drawMob(st, m, t) {
    const boss = m.type === 'boss', sheet = SHEET[m.type], dir = m.aim ? dirOf(m.aim.dirs[0].x, m.aim.dirs[0].y) : m.dir || 'front', img = art[`${m.type}_${dir}`], ok = !!(img && img.complete && img.naturalWidth);
    const base = art[`${m.type}_front`], H = mobSize(m), h = ok && base.naturalHeight ? H * img.naturalHeight / base.naturalHeight : H, w = ok ? h * img.naturalWidth / img.naturalHeight : h, left = -w * sheet[dir], pr = CS * C.PR * (boss ? 2.6 : 1.1), x = m.x * CS, foot = (m.y + (boss ? .95 : .36)) * CS;
    const hold = st.t < m.holdUntil, k = Math.max(0, Math.min(1, (st.t - m.bornAt) / .3)), hurt = st.t - m.hurtAt < .25, still = calm();
    const hop = still || m.beam ? 0 : m.type === 'd' ? (.18 + Math.sin(t * 4 + m.id) * .08) * CS : m.moved ? Math.abs(Math.sin(t * (boss ? 6 : 11) + m.id)) * CS * (boss ? .06 : .09) : 0, stun = m.mode === 'stun', shake = still ? 0 : stun ? Math.sin(t * 46) * CS * .09 : m.aim || m.plan || m.mode === 'warn' ? Math.sin(t * 60) * CS * .03 : 0;
    ctx.save(); ctx.globalAlpha = k * (hold ? .6 : 1);
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(x, foot, pr * .95, pr * .34, 0, 0, Math.PI * 2); ctx.fill();
    drawTeamRing(ctx, x, foot, pr, '#e0244f');
    ctx.translate(x + shake, foot - hop);
    if (ok) { ctx.drawImage(img, left, -h, w, h); if (hurt && Math.floor(t * 20) % 2 === 0) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha *= .6; ctx.drawImage(img, left, -h, w, h); } }
    else { ctx.fillStyle = FALLBACK[m.type]; ctx.beginPath(); ctx.arc(0, -h / 2, w * .4, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    if (stun) for (let i = 0; i < 3; i++) { const a = (still ? 0 : t * 4) + i * Math.PI * 2 / 3, sx = x + Math.cos(a) * CS * .8, sy = foot - h * .98 + Math.sin(a) * CS * .22; ctx.save(); ctx.translate(sx, sy); ctx.fillStyle = '#ffd23a'; ctx.strokeStyle = '#7a4b00'; ctx.lineWidth = 1.5; ctx.beginPath(); for (let k = 0; k < 10; k++) { const r = CS * (k % 2 ? .1 : .22), b = k * Math.PI / 5 - Math.PI / 2; ctx.lineTo(Math.cos(b) * r, Math.sin(b) * r); } ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
    if (TYPES[m.type].hp > 1) { const n = TYPES[m.type].hp, bw = CS * (boss ? 2 : .8), bh = Math.max(4, CS * (boss ? .16 : .1)), bx = x - bw / 2, by = foot - hop - h * 1.02 - bh; ctx.fillStyle = 'rgba(10,8,24,.8)'; ctx.fillRect(bx - 1.5, by - 1.5, bw + 3, bh + 3); ctx.fillStyle = m.hp <= n / 2 ? '#ff4d6d' : '#5dff9b'; ctx.fillRect(bx, by, bw * m.hp / n, bh); }
  }
  // レーザーに巻き込まれた雑魚の消滅:白く光りながら、浮いて薄れる
  const GONE_SEC = .6;
  function drawGone(t) {
    run.gone = run.gone.filter(g => t - g.at < GONE_SEC);
    for (const { m, at } of run.gone) { const k = Math.max(0, (t - at) / GONE_SEC), dir = m.dir || 'front', img = art[`${m.type}_${dir}`]; if (!img || !img.naturalWidth) continue; const h = mobSize(m) * (1 + (calm() ? 0 : k * .35)), w = h * img.naturalWidth / img.naturalHeight, x = m.x * CS - w * SHEET[m.type][dir], y = (m.y + .36 - (calm() ? 0 : k * .8)) * CS - h; ctx.save(); ctx.globalAlpha = 1 - k; ctx.drawImage(img, x, y, w, h); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(img, x, y, w, h); ctx.drawImage(img, x, y, w, h); ctx.restore(); }
  }
  // 床の上の予告:C の火球と、ボスの黒CRAC・召喚・レーザー
  function drawAims(st, t) {
    for (const m of st.story.mobs) if (m.plan) {
      const k = Math.max(0, Math.min(1, (st.t - m.from) / Math.max(.01, m.until - m.from))), a = calm() ? .5 : .35 + .25 * Math.abs(Math.sin(t * 14)), call = m.mode === 'call'; ctx.save(); ctx.strokeStyle = call ? `rgba(63,134,240,${a + .3})` : `rgba(255,40,60,${a})`; ctx.fillStyle = call ? `rgba(63,134,240,${a * .5})` : `rgba(255,40,60,${a * .45})`; ctx.lineCap = 'round';
      for (const q of m.plan) {
        const x = (q.x + .5) * CS, y = (q.y + .5) * CS; if (call) { ctx.lineWidth = CS * .1; ctx.beginPath(); ctx.arc(x, y, CS * .7, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x, y, CS * .7, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2); ctx.stroke(); continue; }
        let n = q.n; if (m.mode === 'roll') { n = 0; while (n < q.n && floorAt(st, q.x + q.v.x * (n + 1), q.y + q.v.y * (n + 1))) n++; } // 転がりは障害物の手前まで
        const X = x + q.v.x * n * CS, Y = y + q.v.y * n * CS; ctx.lineWidth = CS * .3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(X, Y); ctx.stroke(); ctx.lineWidth = CS * .08; ctx.beginPath(); ctx.arc(X, Y, CS * .45, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      } ctx.restore();
    }
    for (const m of st.story.mobs) if (m.beam) { // レーザー:inBeam と同じ帯(本体の中心から盤面の端まで、幅 4 マス)
      const b = m.beam, on = m.mode === 'beam', L = st.N * 1.5 * CS, H = ATK.beamHalf * CS, still = calm(); ctx.save(); ctx.beginPath(); ctx.rect(0, 0, st.N * CS, st.N * CS); ctx.clip(); ctx.translate(b.x * CS, b.y * CS); ctx.rotate(b.a);
      if (!on) { const k = Math.max(0, Math.min(1, (st.t - b.from) / ATK.warnSec)); ctx.fillStyle = `rgba(255,30,60,${still ? .28 : .2 + .12 * Math.sin(t * (12 + k * 20))})`; ctx.fillRect(0, -H, L, H * 2); ctx.fillStyle = 'rgba(255,60,80,.35)'; ctx.fillRect(0, -H * k, L, H * k * 2); ctx.strokeStyle = '#ff2446'; ctx.lineWidth = Math.max(2, CS * .1); ctx.strokeRect(0, -H, L, H * 2); }
      else for (const [c, k] of [['#ff2446', 1], ['#ff7a5c', .8], ['#ffe066', .56], ['#ffffff', .3]]) { const w = H * (k === 1 || still ? k : k * (1 + .08 * Math.sin(t * 50))); ctx.fillStyle = c; ctx.fillRect(0, -w, L, w * 2); }
      ctx.restore();
    }
    for (const m of st.story.mobs) if (m.aim) for (const v of m.aim.dirs) {
      let n = 0, x = Math.floor(m.x + v.x * .5), y = Math.floor(m.y + v.y * .5); while (n < st.N && x + v.x >= 0 && y + v.y >= 0 && x + v.x < st.N && y + v.y < st.N && !st.wall[(y + v.y) * st.N + x + v.x]) { x += v.x; y += v.y; n++; }
      const half = .28; ctx.fillStyle = `rgba(255,40,40,${calm() ? .3 : .22 + .16 * Math.sin(t * 24)})`;
      const L = n + .5; if (v.x) ctx.fillRect((v.x > 0 ? m.x : m.x - L) * CS, (m.y - half) * CS, L * CS, half * 2 * CS); else ctx.fillRect((m.x - half) * CS, (v.y > 0 ? m.y : m.y - L) * CS, half * 2 * CS, L * CS);
    }
  }
  function drawFire(f, t) {
    ctx.save(); ctx.translate(f.x * CS, f.y * CS); ctx.rotate(Math.atan2(f.dy, f.dx)); const r = CS * .3 * (1 + (calm() ? 0 : .08 * Math.sin(t * 40)));
    for (const [c, k, tail] of [['#d9340b', 1, 2.6], ['#ff8a1f', .74, 1.9], ['#ffe88a', .42, 1.1]]) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, r * k, -Math.PI / 2, Math.PI / 2); ctx.quadraticCurveTo(-r * tail * .5, r * k * .8, -r * tail, 0); ctx.quadraticCurveTo(-r * tail * .5, -r * k * .8, 0, -r * k); ctx.fill(); }
    ctx.restore();
  }
  const drawSide = (st, t, front) => { const p = st.players[0]; for (const m of st.story.mobs.filter(m => m.type !== 'd').sort((a, b) => a.y - b.y)) if (m.y > p.y === front) drawMob(st, m, t); };
  drawItems = wrap(drawItems, (orig, st, t) => { if (st.story) drawAims(st, t); orig(st, t); if (st.story) drawSide(st, t, false); });
  drawPlayer = wrap(drawPlayer, (orig, st, pl, t) => { const me = st.story && st === S && pl.id === 0; if (me) drawMiracle(st, pl, t, false); orig(st, pl, t); if (me) { drawMiracle(st, pl, t, true); drawSide(st, t, true); for (const f of st.story.fires) drawFire(f, t); for (const m of st.story.mobs) if (m.type === 'd') drawMob(st, m, t); drawGone(clock); } });
  const MARK = { a: '#3f86f0', b: '#ffd23a', c: '#2b272e', d: '#a4521c', boss: '#f0202a' }; // 画面外の矢印・ミニマップの印
  drawOffscreenArrow = wrap(drawOffscreenArrow, (orig, st) => {
    orig(st); if (!st.story) return;
    if (run.badge) { ctx.save(); ctx.font = `800 ${Math.max(12, Math.round(W * .038))}px ${canvasFontFamily || 'system-ui, sans-serif'}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; const w = ctx.measureText(run.badge).width, h = Math.max(20, W * .062); ctx.fillStyle = 'rgba(10,14,40,.82)'; ctx.fillRect(6, 6, w + 14, h); ctx.fillStyle = '#FFE27A'; ctx.fillText(run.badge, 13, 6 + h / 2); ctx.restore(); }
    for (const m of st.story.mobs) {
      const ox = (m.x - cam.x) * CS, oy = (m.y - cam.y) * CS; if (ox >= 0 && oy >= 0 && ox <= W && oy <= W) continue;
      const a = Math.atan2(oy - W / 2, ox - W / 2), r = W / 2 - 14, s = Math.min(r / Math.abs(Math.cos(a) || 1e-6), r / Math.abs(Math.sin(a) || 1e-6)), z = m.type === 'boss' ? 1.7 : 1;
      ctx.save(); ctx.translate(W / 2 + Math.cos(a) * s, W / 2 + Math.sin(a) * s); ctx.rotate(a); ctx.scale(z, z); ctx.fillStyle = MARK[m.type]; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-8, -8); ctx.lineTo(-8, 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
  });
  drawMinimap = wrap(drawMinimap, (orig, st, ...rest) => {
    orig(st, ...rest); if (!st.story) return;
    const M = Math.round(Math.min(96, Math.max(64, W * .26))), k = M / st.N; ctx.save(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; // 寸法は drawMinimap と同じ
    for (const m of st.story.mobs) { ctx.fillStyle = MARK[m.type]; ctx.beginPath(); ctx.arc(W - M - 8 + m.x * k, 8 + m.y * k, m.type === 'boss' ? 5 : 3, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); } ctx.restore();
  });

  /* ===== 結果(簡易) ===== */
  const endBox = el('div', '', '<div class="stEndCard tc-panel"><div class="stEndHead"></div><div class="stEndWhy"></div><dl class="stEndList"></dl><div class="stEndBtns"></div></div>');
  endBox.id = 'storyEnd'; endBox.hidden = true; endBox.setAttribute('role', 'dialog'); endBox.setAttribute('aria-modal', 'true'); document.body.appendChild(endBox);
  function hideEnd() { run.shown = false; endBox.hidden = true; }
  function showEnd() {
    const y = S.story, n = run.stage, ok = y.over === 'clear', q = s => endBox.querySelector(s); if (ok) record(n, y.subs);
    q('.stEndHead').textContent = `${y.def.id} ${ok ? 'クリア！' : '失敗…'}`; endBox.classList.toggle('clear', ok);
    q('.stEndWhy').textContent = ok ? `登録者が${people(y.def.goal)}に到達しました` : y.over === 'down' ? 'ダウンしてしまいました' : '時間切れです';
    q('.stEndList').innerHTML = [['登録者', people(y.subs) + (y.def.goal && !ok ? ` / ${people(y.def.goal)}` : '')], ['倒した数', y.kills + '体'], ['かかった時間', Math.min(y.def.time, S.t).toFixed(1) + '秒']].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    const box = q('.stEndBtns'); box.innerHTML = '';
    const add = (key, text, cls, go) => { const b = el('button', 'tc-btn ' + cls, text); b.type = 'button'; b.dataset.go = key; b.onclick = () => { if (performance.now() - run.shownAt < 400) return; ensureAudio(); go(); }; box.appendChild(b); }; // 出た直後 0.4 秒は、連打の押し間違いを受けない
    const next = ['next', `次へ（${(STAGES[n + 1] || {}).id}）`, () => toMenu('select', n)], retry = ['retry', 'もう一度', () => startStage(n, false)], pick = ['select', 'ステージ選択へ', () => toMenu('select')];
    for (const [i, [k, s, go]] of (ok ? [next, retry] : [retry, pick]).entries()) add(k, s, i ? 'tc-btn--secondary' : 'tc-btn--primary', go);
    add('title', 'タイトルへ', 'tc-btn--back', () => toMenu('title'));
    run.shown = true; run.shownAt = performance.now(); run.pad = -1; endBox.hidden = false; box.firstChild.focus({ preventScroll: true });
    resultAudioStart(ok ? 'win' : 'lose');
  }
  // コントローラー:本体の操作の仕組み(js/ui/gamepad.js)はこの画面を知らないので、選ぶ・決定だけをここで読む。
  // どの 1 台を使うか、画面から離れた・戻った・つなぎ直したときに押しっぱなしを数えない決まりは、本体の状態(padInput.state)に従う(2026-12-28 独立レビューの指摘)
  function padEnd() {
    const P = padInput.state, g = padInput.on && !P.away && P.prev && !appSuspended && !document.hidden && [...navigator.getGamepads()].find(x => x && x.connected && x.index === P.index);
    if (!g || run.padNo !== g.index) { run.pad = -1; run.padNo = g ? g.index : -1; if (!g) return; } // 読み始めは、押しているものを覚えるだけ
    const b = i => g.buttons[i] && g.buttons[i].pressed, ax = g.axes[0] || 0, ay = g.axes[1] || 0, now = (b(0) ? 1 : 0) | (b(14) || b(12) || ax < -.6 || ay < -.6 ? 2 : 0) | (b(15) || b(13) || ax > .6 || ay > .6 ? 4 : 0);
    const down = run.pad < 0 || performance.now() < P.wake ? 0 : now & ~run.pad & (P.still ? 1 : 7); run.pad = now; if (!down) return; // still:戻ったときに倒れていた移動は、中央へ戻すまで使わない
    const all = [...endBox.querySelectorAll('button')], i = Math.max(0, all.indexOf(document.activeElement));
    if (down & 6) all[(i + (down & 4 ? 1 : all.length - 1)) % all.length].focus(); else { P.prev = null; all[i].click(); } // 同じ一押しを、次に開いた画面でもう一度数えない
  }

  /* ===== ストーリーを選ぶ(2026-12-30) → 専用タイトル → OP → ステージ選択、エンディング(モード選択 #mode の中に重ねる。コントローラーはモード選択のまま) ===== */
  // 画像は、モード選択を開いたときに先読みする(data-src → src)。背景は画面の向きに合うほうだけ読む
  const bg = '<picture class="stBg"><source media="(orientation: portrait)" data-srcset="assets/ui/story_bg_portrait.webp"><img data-src="assets/ui/story_bg_landscape.webp" alt=""></picture>';
  const menu = el('div', '', `
    <section class="stView" data-view="pick"><div class="festInner"><div class="modeHead fHead"><h2 class="fTitle tc-title--gold"><span class="star tc-title__mark" aria-hidden="true">★</span>ストーリーをえらぶ<span class="star tc-title__mark" aria-hidden="true">★</span></h2></div>
      <div class="stBooks"><button type="button" class="stBook" data-story="ubiba" aria-label="${TITLE}"><img data-src="assets/ui/story_btn_ubiba.webp" alt=""></button><div class="stBook soon" aria-disabled="true"><span>Coming Soon...</span></div></div>
      <div class="fNav"><button type="button" class="tc-btn tc-btn--back fNavBtn stBack">← もどる</button></div></div></section>
    <section class="stView" data-view="title">${bg}<img class="stLogo" data-src="assets/ui/story_logo.webp" alt="${TITLE}"><img class="stHero" data-src="assets/ui/story_ubiba.webp" alt="ばあちゃる">
      <button type="button" class="stPush"><span>TOUCH TO START</span></button>
      <button type="button" class="tc-btn tc-btn--back stBack">← もどる</button></section>
    <section class="stView" data-view="op">${bg}<img class="stGorilla" data-src="assets/ui/story_gorilla.webp" alt="バナナを食べるゴリラ"><p class="stTalk"><span></span><span class="stRest"></span></p></section>
    <section class="stView" data-view="select"><h2 class="stHead">ステージをえらぶ</h2><div class="stPick"><button type="button" class="stArrow" data-step="-1" aria-label="前のステージ"></button><div class="stWindow"><div class="stReel"></div></div><button type="button" class="stArrow" data-step="1" aria-label="次のステージ"></button></div>
      <p class="stInfo"><span>登録者はステージをまたいで積み重なります</span></p>
      <button type="button" class="tc-btn tc-btn--back stBack">← もどる</button></section>
    <section class="stView" data-view="ending">${bg}<div class="stRoll"><img class="stRollLogo" data-src="assets/ui/story_logo.webp" alt="${TITLE}">
      <div class="stCast">${Object.keys(TYPES).map(k => `<img data-src="assets/ui/story_mob_${artKeys(k)[0]}.webp" alt="">`).join('')}</div><p class="stTotal"></p><p>あそんでくれてありがとう！</p>
      <div class="stFinal"><img data-src="assets/ui/story_ubiba.webp" alt="ばあちゃる"><h2></h2></div></div>
      <button type="button" class="tc-btn tc-btn--back stBack">タイトルへ</button></section>
    <div class="stCurtain" aria-hidden="true"></div>`);
  menu.id = 'story'; menu.hidden = true; menu.querySelector('.stFinal h2').textContent = ENDING_TEXT; $('mode').appendChild(menu);
  const part = s => menu.querySelector(s), viewOf = v => part(`[data-view="${v}"]`), curtain = part('.stCurtain');
  function prime() {
    for (const e of menu.querySelectorAll('[data-srcset]')) { e.srcset = e.dataset.srcset; e.removeAttribute('data-srcset'); }
    for (const e of menu.querySelectorAll('[data-src]')) { e.src = e.dataset.src; e.removeAttribute('data-src'); }
    if (!run.fonts && document.fonts) { run.fonts = true; document.fonts.load(`900 20px ${getComputedStyle(menu).fontFamily}`, OP_TEXT).catch(() => {}); }
  }
  // その画面の絵がそろってから動かす(読めない・遅いときも 1.5 秒で始める)
  function whenReady(view, go) {
    const seq = run.seq; let done = false; const once = () => { if (done || seq !== run.seq) return; done = true; go(); };
    Promise.all([...viewOf(view).querySelectorAll('img')].map(i => i.decode().catch(() => {}))).then(once); setTimeout(once, 1500);
  }
  function closeMenu() { clearTimeout(run.timer); run.seq++; run.sliding = false; part('.stReel').replaceChildren(); const w = part('.stWalker'); if (w) w.remove(); /* Canvas はステージ選択を開いている間だけ置く(モード選択には置かない決まり) */ run.view = ''; menu.hidden = true; $('mode').classList.remove('storyOpen'); curtain.className = 'stCurtain'; menu.querySelectorAll('.stView').forEach(v => v.classList.remove('go')); menu.querySelectorAll('.stBack').forEach(b => b.removeAttribute('id')); }
  function open(view, from = -1) { // from:クリアしたばかりのステージ(ステージ選択だけ。次のステージへ自動で進む)
    closeMenu(); prime(); run.view = view; run.openAt = performance.now(); menu.hidden = false; menu.classList.toggle('calm', calm()); $('mode').classList.add('storyOpen'); $('mode').scrollTop = 0;
    for (const v of menu.querySelectorAll('.stView')) v.hidden = v.dataset.view !== view;
    if (view === 'title') whenReady(view, () => viewOf(view).classList.add('go'));
    if (view === 'op') { say(0); whenReady(view, () => { viewOf(view).classList.add('go'); talk(run.seq, performance.now() + OP_LEAD); }); }
    if (view === 'select') { run.pick = from >= 0 ? from : Math.min(run.lastFail ?? progress.cleared, STAGES.length - 1); run.lastFail = undefined; buildStages(); if (from >= 0) { const seq = run.seq; run.timer = setTimeout(() => { if (seq === run.seq) slide(1); }, AUTO_WAIT); } }
    if (view === 'ending') { part('.stTotal').textContent = `登録者 ${people(run.last ? run.last.subs : baseOf(STAGES.length - 1))}`; whenReady(view, () => viewOf(view).classList.add('go')); }
    const bk = part(`[data-view="${view}"] .stBack`); if (bk) bk.id = 'modeBack'; // 開いている間だけ同じ id を付け、コントローラーの「戻る」(#modeBack のうち見えているもの)で押せるようにする
    const f = part(`[data-view="${view}"] .stBook:not(.soon), [data-view="${view}"] .stPush, [data-view="${view}"] .stStage.now:not(:disabled), [data-view="ending"]:not([hidden]) .stBack`); if (f) f.focus({ preventScroll: true });
    bgmSetLoop(screenBgmKey('mode'), BGM.fadeSwitch);
  }
  /* ステージ選択:中央に 1 つだけ出し、左右の三角で隣へ動かす。右へ進むときは、ばあちゃるの右向きの歩き(既存の 8 枚・1 周ぶん)に合わせて、表示が右から左へ流れる。戻るときは左右が逆 */
  const SLIDE_MS = 1000, AUTO_WAIT = 500; // 仮:1 ステージ分の長さ(歩き 1 周ぶんのコマを割り当てる)、クリア後に動き出すまで
  const walk = {}; for (const [k, src] of Object.entries({ right: CHAR_WALK.ubiba.sheets.right, left: CHAR_WALK.ubiba.sheets.left, standRight: 'assets/characters/ubiba_right.webp', standLeft: 'assets/characters/ubiba_left.webp' })) walk[k] = { src, img: null };
  function drawWalker(dir, slot = -1) { // slot:歩きのコマ(-1 は立ち絵)
    const c = part('.stWalker'), g = c.getContext('2d'), W0 = CHAR_WALK.ubiba, w = walk[slot < 0 ? (dir > 0 ? 'standRight' : 'standLeft') : dir > 0 ? 'right' : 'left'], im = w.img; run.walker = { dir, slot };
    if (!im || !im.complete || !im.naturalWidth) { if (im && !im.onload) im.onload = () => { if (run.view === 'select') drawWalker(run.walker.dir, run.walker.slot); }; return; }
    g.clearRect(0, 0, 320, 320); if (slot >= 0) g.drawImage(im, slot * W0.canvas[0], 0, W0.canvas[0], W0.canvas[1], 0, 0, 320, 320); else { const h = W0.bodyHeight, k = h / im.naturalHeight; g.drawImage(im, W0.foot[0] - im.naturalWidth * k / 2, W0.foot[1] - h, im.naturalWidth * k, h); }
  }
  function place(x) { part('.stReel').style.transform = `translateX(${-100 * x}%)`; }
  function settle() { // 止まっているときの状態。中央の 1 つだけを押せるようにする
    run.sliding = false; place(run.pick); const all = [...menu.querySelectorAll('.stStage')]; all.forEach((b, i) => { b.classList.toggle('now', i === run.pick); });
    for (const a of menu.querySelectorAll('.stArrow')) { const i = run.pick + +a.dataset.step; a.disabled = i < 0 || i >= STAGES.length; }
    const f = document.activeElement; if (!f || f === document.body || f.disabled || f.classList.contains('stStage') || f.classList.contains('stArrow') && f.disabled) { const b = all[run.pick]; (b.disabled ? part('.stArrow:not(:disabled)') : b).focus({ preventScroll: true }); }
  }
  function slide(step) {
    const from = run.pick, to = from + step; if (run.view !== 'select' || run.sliding || to < 0 || to >= STAGES.length) return false;
    run.pick = to; if (calm()) { drawWalker(step); settle(); return true; }
    run.sliding = true; const seq = run.seq, t0 = performance.now(); menu.querySelectorAll('.stStage').forEach((b, i) => b.classList.toggle('now', i === from || i === to));
    const tick = () => { if (seq !== run.seq) return; const p = Math.min(1, (performance.now() - t0) / SLIDE_MS); if (p >= 1) { drawWalker(step); settle(); return; } place(from + step * p); drawWalker(step, Math.floor(p * CHAR_WALK.ubiba.count)); requestAnimationFrame(tick); };
    tick(); return true;
  }
  for (const a of menu.querySelectorAll('.stArrow')) a.onclick = () => slide(+a.dataset.step);
  function stageMap(id) { // 盤面の小さな絵
    const m = MAPS[id], c = document.createElement('canvas'), g = c.getContext('2d'), k = 4; c.width = c.height = m.rows.length * k; c.className = 'stMap';
    m.rows.forEach((r, y) => [...r].forEach((ch, x) => { const o = m.objects[ch] || {}; g.fillStyle = o.color || (o.type === 'floor' ? '#dde1ea' : '#4b5470'); g.fillRect(x * k, y * k, k, k); })); return c;
  }
  function buildStages() {
    for (const w of Object.values(walk)) if (!w.img) { w.img = new Image(); w.img.src = w.src; }
    part('.stReel').replaceChildren(...STAGES.map((D, i) => {
      const can = unlocked(i), done = i < progress.cleared, b = el('button', 'stStage' + (done ? ' done' : ''), `<b>${D.id}</b><span class="stName">${MAPS[D.map].name}</span><small class="stGoal"><i>クリア条件：</i>${D.boss ? '<i>ボスを倒す</i><i>（時間無制限）</i>' : `<i>${D.time}秒以内に</i><i>登録者 ${D.goal / 10000}万人</i>`}</small><small class="stState">${done ? 'クリア済み' : can ? '挑戦できます' : `未解放（${STAGES[i - 1].id}クリアで解放）`}</small><span class="stGo">${can ? 'スタート' : '🔒'}</span>`);
      b.querySelector('.stName').after(stageMap(D.map));
      b.type = 'button'; b.dataset.stage = D.id; b.disabled = !can; if (can) b.onclick = () => { if (run.sliding || run.pick !== i) return; ensureAudio(); startStage(i, true); }; return b; }));
    if (!part('.stWalker')) { const c = el('canvas', 'stWalker'); c.width = c.height = 320; c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'ばあちゃる'); part('.stPick').after(c); }
    drawWalker(1); settle();
  }
  // 吹き出しの大きさと折り返しが動かないよう、まだ出していない文字も見えない形で置いておく
  function say(n) { const [a, b] = part('.stTalk').children; a.textContent = OP_TEXT.slice(0, n); b.textContent = OP_TEXT.slice(n); run.said = n; }
  function talk(seq, from) {
    if (seq !== run.seq) return;
    const n = Math.min(OP_CUT, Math.max(0, Math.floor((performance.now() - from) / OP_CHAR_MS))); if (n !== run.said) say(n);
    if (n < OP_CUT) { run.timer = setTimeout(talk, 15, seq, from); return; }
    curtain.classList.add('close'); // 「バナナお」で言葉を切って暗転 → ステージ選択
    run.timer = setTimeout(() => { if (seq !== run.seq) return; open('select'); curtain.classList.add('lift'); }, OP_FADE);
  }
  function toMenu(view, from = -1) { if (view === 'select' && from < 0 && run.on) run.lastFail = run.stage; run.going = view; try { showScreen('mode'); } finally { run.going = ''; } open(view, from); }
  const back = () => { if (run.view === 'select') open('title'); else if (run.view === 'ending') open('title'); else if (run.view === 'title') open('pick'); else if (run.view === 'pick') { showScreen('mode'); const c = $('modeList').querySelector('.modeCard[data-mode="story"]'); if (c) c.focus({ preventScroll: true }); } }; // OP は数秒で進むので戻らない
  for (const b of menu.querySelectorAll('.stBack')) b.onclick = back;
  part('.stBook:not(.soon)').onclick = () => { if (performance.now() - run.openAt < TAP_GUARD) return; ensureAudio(); open('title'); }; // カードの連打で、選ぶ画面を飛ばさない
  part('.stPush').onclick = () => { if (performance.now() - run.openAt < TAP_GUARD) return; ensureAudio(); open('op'); }; // ボタンが画面全体を覆うので、どこを押しても始まる
  // BGM:ストーリーを選ぶ画面はモード選択の曲のまま。専用タイトル・OP・ステージ選択・エンディングは専用の曲。モード選択は従来の曲
  screenBgmKey = wrap(screenBgmKey, (orig, name) => name === 'mode' && ['title', 'op', 'select', 'ending'].includes(run.going || run.view) ? BGM_KEY : orig(name));
  window.addEventListener('keydown', e => { if (run.view === 'select' && phase === 'mode' && !settingsOpen() && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) { e.preventDefault(); e.stopImmediatePropagation(); slide(e.code === 'ArrowRight' ? 1 : -1); return; } if (e.code === 'Escape' && run.view && phase === 'mode' && !settingsOpen()) { e.preventDefault(); e.stopImmediatePropagation(); back(); } }, true);

  // モード選択のカード:ここでだけ選べるようにする
  buildMode = wrap(buildMode, orig => {
    orig(); prime(); const c = $('modeList').querySelector('.modeCard[data-mode="story"]'); if (!c) return;
    c.classList.remove('soon'); c.classList.add('storyOn'); c.removeAttribute('aria-disabled'); c.setAttribute('role', 'button'); c.tabIndex = 0;
    const tag = c.querySelector('.soonTag'); if (tag) tag.remove(); c.querySelector('.ds').textContent = 'さまざまな物語を楽しもう！'; // 2026-12-30 本人指示(以前は題名)
    const go = () => { ensureAudio(); open('pick'); };
    c.onclick = go; c.onkeydown = e => { if (e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } };
  });
  window.__story = { TYPES, STAGES, ATK, OP_TEXT, OP_CUT, OP_CHAR_MS, OP_FADE, ENDING_TEXT, BGM_KEY, SAVE, TITLE, run, progress, open, startStage, toMenu, field, bossCells, roomy, mobSize, spawnMob, addMob, blackCrac, baseOf, art, ARENA, HOME, CENTER, SONGS, COVER, SE_MIRACLE, MIRACLE, miracle, ringPlan, rollPlan, callPlan, inBeam, startAt, LINES, VO, vo, pump, narrate, slide, SLIDE_MS };
  if (phase === 'mode') buildMode();
})();
