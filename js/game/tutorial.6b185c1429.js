// tric crac js/game/tutorial.js — 「ゲーム説明」メニューとチュートリアル(2026-12-29 に試作し、2026-12-30 の本人指示で正式な公開対象にした。旧 js/dev/tutorial.js)
'use strict';
/* js/game/story.js のあと、js/main.js の直前に読む。iframe の中では動かさない。
   台詞・順番・分岐は js/game/tutorial_script.js、見た目は css/91_tutorial.css、従業員の素材は assets/characters/staff_*(tools/build_tutorial_staff.py)。
   開発用の「途中から始める」は js/dev/screen_check.js が足す(公開物には入らない)。
   しくみ:対戦の本体は変えず、ストーリー(js/game/story.js)と同じくグローバルの関数を包む。チュートリアル中(T.on)でなければ元の関数をそのまま呼ぶ。
     試合は通常対戦の newState(4人)を2人(0=新人・1=先輩)に切り詰めたもの。時間は無制限。成績・ストーリーの進み具合は保存しない。
   保存するもの:途中記録(PROG_KEY。項目単位)と、新人従業員の解放(UNLOCK_KEY)。設定は「決定」を押したものだけ既存の保存へ
   進み方の状態 T.mode … talk:会話(試合は止める。demo があるときだけ見本を動かす) / task:実技(本人の操作を通す)
   操作UI(第二次試作):台本の ui に書いたものだけを見せ(css の .tutOn)、書いていない操作は step の手前で落とす(filterInput)
   仮の仕様(AI の判断。採否は本人の試遊後)… 会話窓の位置・濃さ・立ち絵、文字送り、エリアの配置とゴミ箱の絵、見本の動き、実技のやり直し方・相手の強さ、終わったあとの戻り先、蓋絵の時間 */
// 専用素材の一覧。URL を組み立てて使うので、公開物へ入れるもの(tools/check_assets.py が集める)をここに全部書く。素材を足したらここにも足す
// (新人従業員の四方向の絵は js/render/stage_assets.js、ダウンの声は data/char_voice.js)
const TUTORIAL_ASSETS = Object.freeze([
  "assets/characters/staff_senior_front.webp",
  "assets/characters/staff_senior_back.webp",
  "assets/characters/staff_senior_right.webp",
  "assets/characters/staff_senior_left.webp",
  "assets/characters/staff_senior_head.webp",
  "assets/characters/staff_senior_full.webp",
  "assets/characters/staff_newbie_head.webp",
  "assets/characters/staff_newbie_full.webp",
  "assets/ui/tut_shot_battle.webp",
  "assets/ui/tut_shot_chain.webp",
  "assets/ui/tut_shot_result.webp",
  "assets/ui/tut_shot_down.webp",
  "assets/ui/tut_shot_field_office.webp",
  "assets/ui/tut_shot_field_cafe.webp",
  "assets/ui/tut_shot_field_house.webp",
  "assets/ui/tut_shot_title_pc.webp",
  "assets/ui/tut_shot_title_land.webp",
  "assets/ui/tut_shot_title_port.webp",
  "assets/ui/tutorial_bg_landscape.webp",
  "assets/ui/tutorial_bg_portrait.webp",
  "assets/ui/tutorial_cover_landscape.webp",
  "assets/ui/tutorial_cover_portrait.webp",
  "assets/bgm/bgm_tutorial.mp3",
]);
(() => {
  if (window.top !== window.self || window.__tutorial) return;
  const DATA = window.TC_TUTORIAL; if (!DATA) return;
  const AREA = 'staff_area', AREA2 = 'staff_area_crates', IDS = Object.freeze(['staff_newbie', 'staff_senior']), NAMES = Object.freeze({ senior: '先輩従業員', newbie: '新人従業員' });
  const RULE = Object.freeze({ charMs: 28, guardMs: 150, lineMs: 220, demoRest: 1, p01Back: 1.1, p02First: 1.2, p02Every: 3.4, doneWait: 1.1, coverSec: 3, coverGuardMs: 600, taskGuardMs: 450, bubbleSec: 2.8, cueSec: PARRY_RULE.windowSec }); // 仮:文字送り・連打よけ・見本のくり返しの間・ゴミ箱を戻すまで・先輩が置く間隔・達成から台詞まで・章の蓋絵を出す時間・蓋絵のスキップの連打よけ・実技の直後の台詞の連打よけ・頭上の吹き出しの秒数
  const T = { on: false, mode: '', sec: null, idx: -1, line: null, demo: null, chat: false, base: null, pick: null, ui: [], fromMenu: false, task: null, cover: null, field: null, prog: null, aside: null, bubble: null, bursts: [], serial: 0, camUp: 0, log: [] };
  const wrap = (orig, fn) => function (...a) { return fn(orig, ...a); };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  const live = st => T.on && !!st && st === S && !!st.tut;

  /* ===== 従業員(先輩はチュートリアル専用で、キャラクターの一覧 CHARACTERS には入れない。選択画面・おまかせ・CPU には出ない。新人の見た目は js/render/board.js) ===== */
  const VIS = { staff_senior: { name: NAMES.senior, anchors: { front: [.4983, 1], back: [.5, 1], left: [.446, 1], right: [.5442, 1] } } };
  const ART = (id, kind) => `assets/characters/${id}_${kind}.webp`, SHOT = k => `assets/ui/tut_shot_${k}.webp`; // 世界観説明で見せる、通常対戦の画像
  const UI_KEYS = ['move', 'fire', 'aux', 'skill', 'item', 'gift', 'hp', 'fans', 'task'];
  for (const id in VIS) { CHAR_VISUAL[id] = { assetId: id, scale: .936, ...VIS[id] }; ASSETS.characters[id] = Object.fromEntries(CHAR_DIRS.map(d => [d, ART(id, d)])); }
  let artOn = false; // 絵(約1.7MB)は、ゲームを開いたときには読まず、「ゲーム説明」を開いたときに1度だけ先読みする
  function preloadArt() { if (artOn) return; artOn = true; preloadCharAssets(); for (const u of TUTORIAL_ASSETS) if (u.endsWith('.webp')) new Image().src = u; for (const f of Object.values(fulls)) f.src = f.dataset.src; } // 遊園地の背景と章の蓋絵の出し分けは css
  const BGM_KEY = 'tutorial'; ASSETS.bgm[BGM_KEY] = 'assets/bgm/bgm_tutorial.mp3'; BGM.trackVol[BGM_KEY] = .91; // 平均の大きさ(RMS -18.14dB)を選択画面の曲(-18.22dB・倍率0.92)にそろえる
  function staffStyle(i) { // CRAC の色(仮):新人=ピンク、先輩=黄
    const c = ['#ff5c9a', '#f2b632'][i], lt = hexRgb(shade(c, -.2));
    return { ...makeStyle(CHARACTERS[0].id, false), id: IDS[i], name: [NAMES.newbie, NAMES.senior][i], main: c, sub: shade(c, -.3), body: shade(c, -.28), paint: [c, shade(c, -.06), shade(c, .08)], light: `rgba(${lt.join(',')},`, glyph: '', dot: shade(c, .35), mark: '従', fwFill: shade(c, .55), fwStroke: shade(c, -.5), lightCc: isLightCc(c) };
  }

  /* ===== 新人従業員の解放(エクセレントエンドの解放通知で端末に保存する。解放した端末だけ、通常対戦の一覧 CHARACTERS に足す) =====
     能力とパッシブは js/core.js の UNLOCK_CHARACTERS、名前・色・印・アイコンの位置・ダウンの声などは data/char_*.js(2026-12-30 からキャラクター管理ツールで直せる)。
     色・印・パッシブ・90%の範囲は 2026-12-29 本人確定(第六次試作)。色は花京院ちえり #FD3980 の各成分に 0x10 を足したもの */
  const PROG_KEY = 'tric_crac_tutorial_v1', UNLOCK_KEY = 'tric_crac_unlock_v1', NEWBIE = IDS[0]; SAVE_KEYS.push(PROG_KEY, UNLOCK_KEY); const AT = CHARACTERS.length; // AT:正式キャラのすぐ後ろ(開発限定キャラの前)。解放した直後も、次に開いたときも同じ並び
  const unlocked = () => { const o = storeGet(UNLOCK_KEY); return !!o && o.v === 1 && Array.isArray(o.chars) && o.chars.includes(NEWBIE); };
  function addNewbie() {
    if (CHARACTERS.some(c => c.id === NEWBIE)) return;
    CHARACTERS.splice(AT, 0, UNLOCK_CHARACTERS.find(c => c.id === NEWBIE)); $('practiceChar').replaceChildren(); if (S && S.practice) updatePracticeUI();
  }
  function unlock() { if (!unlocked()) { const o = storeGet(UNLOCK_KEY), had = o && o.v === 1 && Array.isArray(o.chars) ? o.chars.filter(c => typeof c === 'string') : []; storeSet(UNLOCK_KEY, { v: 1, chars: [...new Set([...had, NEWBIE])] }); } addNewbie(); }
  if (unlocked()) addNewbie();

  /* ===== 途中記録(項目単位)。sec:続きから始める項目 done:達成した実技 skip:スキップした項目・章 ex:エクセレントクリア ed:'N'|'E'(エンディングに入ったときに決まる。エンディングの途中でやめたら、共通の導入 END から同じ結末へ) =====
     盤面・途中の CRAC・達成前の回数は残さない。形の合わない記録は無いものとして扱う */
  const newProg = sec => ({ v: 1, sec, done: [], skip: [], ex: false, ed: '' });
  function readProg() {
    const o = storeGet(PROG_KEY), list = (a, ok) => Array.isArray(a) && a.every(ok); if (!o || typeof o !== 'object' || o.v !== 1 || !DATA.sections.some(s => s.id === o.sec) || o.sec === DATA.first) return null;
    if (!list(o.done, k => typeof k === 'string' && !!DATA.tasks[k]) || !list(o.skip, k => typeof k === 'string') || typeof o.ex !== 'boolean' || !['', 'N', 'E'].includes(o.ed)) return null;
    if (o.ex && !o.done.includes('P01') || o.ed === 'E' && !o.ex || o.sec === 'EDE' && o.ed !== 'E' || o.sec === 'EDN' && o.ed !== 'N') return null;
    return { v: 1, sec: secOf(o.sec).branch ? 'END' : o.sec, done: [...new Set(o.done)], skip: [...new Set(o.skip)], ex: o.ex, ed: o.ed };
  }
  function saveProg() { // いまの項目。その項目の実技を達成済みなら、次の項目
    const p = T.prog; if (!p || !T.sec) return; const t = T.sec.lines.find(l => l.task); p.sec = t && p.done.includes(t.task) ? T.sec.next : T.sec.branch ? 'END' : T.sec.id; storeSet(PROG_KEY, p.sec === DATA.first ? undefined : p);
  }

  /* ===== 従業員エリア(18×18=事務所(小)と同じ広さ。STAGE_IDS には入れないので、通常対戦の一覧・おまかせには出ない) =====
     ゴミ箱は 3 マスおきの等間隔。b=青(こわせる・1回) #=黒(こわせない)。4 個にかこまれた真ん中に置くと、4 個すべてに爆発が届く */
  const BINS = Object.freeze({ 4: 'bb#b', 7: '#bb#', 10: 'b#bb', 13: 'bb#b' }), COLS = Object.freeze([4, 7, 10, 13]), N = 18;
  { const rows = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => BINS[y] && COLS.includes(x) ? BINS[y][COLS.indexOf(x)] : '.').join(''));
    const c = [[8, 2], [11, 2], [8, 15], [11, 15]].map(startCell);
    MAPS[AREA] = { id: AREA, name: '従業員エリア', N, rows, sprites: [], starts: c.slice(0, 2), startSets: { 4: c, team: c },
      objects: { '.': { type: 'floor', color: '#e9e4d8', name: '床' }, '#': { type: 'block', color: '#2b2f38', image: 'tut_bin_black', name: '黒いゴミ箱' }, b: { type: 'breakable', hp: 1, color: '#2f7fe0', image: 'tut_bin_blue', name: '青いゴミ箱' } } };
    // パリィ・1vs1 の実技は、同じ配置・同じ通行と破壊の決まりのまま、ゴミ箱を既存の箱(通常対戦の段ボール箱・練習場の壁と同じ描き方)に替える
    MAPS[AREA2] = { ...MAPS[AREA], id: AREA2, objects: { '.': MAPS[AREA].objects['.'], '#': { type: 'block', color: '#53647a', name: '壊せない箱' }, b: { type: 'breakable', hp: 1, color: '#c8a06a', name: '段ボール箱' } } };
  }
  function drawBin(key, body, dark, lid, back) { // ポリバケツの仮の絵(素材が無いので、ここで描く)
    const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 128;
    if (back) { g.fillStyle = back; g.fillRect(0, 0, 128, 128); }
    g.lineJoin = 'round'; g.lineWidth = 5; g.strokeStyle = '#14161c';
    g.fillStyle = 'rgba(0,0,0,.22)'; g.beginPath(); g.ellipse(64, 116, 44, 9, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = body; g.beginPath(); g.moveTo(22, 42); g.lineTo(106, 42); g.lineTo(96, 116); g.quadraticCurveTo(64, 124, 32, 116); g.closePath(); g.fill(); g.stroke();
    g.strokeStyle = dark; g.lineWidth = 6; for (const x of [44, 64, 84]) { g.beginPath(); g.moveTo(x, 58); g.lineTo(64 + (x - 64) * .85, 108); g.stroke(); }
    g.strokeStyle = '#14161c'; g.lineWidth = 5; g.fillStyle = lid; g.beginPath(); g.ellipse(64, 36, 50, 18, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = dark; g.beginPath(); g.roundRect(48, 16, 32, 13, 6); g.fill(); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(46, 33, 16, 5, -.15, 0, Math.PI * 2); g.fill();
    STAGE_ASSETS[key] = c.toDataURL(); stageImg(key);
  }
  drawBin('tut_bin_blue', '#2f86ea', '#1b5cae', '#58a6ff', '');
  drawBin('tut_bin_black', '#3a3f4a', '#1d2028', '#555b69', '#dfd9cb');

  /* ===== 試合 ===== */
  let making = false;
  playerCount = wrap(playerCount, (orig, rules) => T.on && !making ? 2 : orig(rules));
  newState = wrap(newState, (orig, rules, seed, chars, ...rest) => {
    if (!T.on || rest[3]) return orig(rules, seed, chars, ...rest);
    making = true; let st; try { st = orig({ ...rules, map: AREA, team: 'off', items: 'off' }, seed, [...IDS, ...IDS], ...rest); } finally { making = false; }
    const a = st.audience; st.players.length = 2; st.teams.length = 2; for (const k of ['fans', 'parts', 'streak', 'liveT', 'livePaid', 'maxChain']) a[k].length = 2;
    st.rules.time = Infinity; st.timeLeft = Infinity; st.itemNext = Infinity; for (const p of st.players) p.skill = null; // 時間無制限・アイテムの自動出現なし・固有技は説明と実技3のときだけ setField で渡す(全キャラ共通の S03)
    for (const p of st.players) delete p.trait; delete a.fanPct; // 研修中は、解放した新人従業員のパッシブを効かせない
    st.tut = { wall: st.wall.slice(), obj: st.obj.slice(), nObj: st.nObj }; return st;
  });
  applyChars = wrap(applyChars, orig => { orig(); if (T.on) { STYLE = [staffStyle(0), staffStyle(1)]; TSTYLE = STYLE; } });
  drawMatchPicks = wrap(drawMatchPicks, orig => T.on ? false : orig());
  const cellBusy = (st, i) => st.players.some(p => !isGhost(p) && Math.abs(p.x - (i % N + .5)) < C.PR + .5 && Math.abs(p.y - (((i / N) | 0) + .5)) < C.PR + .5);
  function bins(st) { // こわれたゴミ箱を元に戻す。上に人がいたら、その人は開けた通路へ
    const b = st.tut; if (st.nObj === b.nObj) return;
    for (let i = 0; i < N * N; i++) if (b.obj[i] && !st.obj[i]) for (const p of st.players) if (cellBusy(st, i)) { if (Math.abs(p.x - (i % N + .5)) < 1 && Math.abs(p.y - (((i / N) | 0) + .5)) < 1) { p.x = 8.5; p.y = 2.5 + p.id * 13; } }
    st.wall.set(b.wall); st.obj.set(b.obj); st.nObj = b.nObj; st.terrainVer++; st.blastCache.clear(); st.objCache.clear();
    for (const f of st.fws) { f.cells = blastCells(st, f.cx, f.cy, f.R); f.set = new Set(f.cells.map(c => c.i)); f.objs = blastObjs(st, f.cx, f.cy, f.R); }
  }
  // 場面の作り直し:箱・CRAC・アイテム・HP・ファン・入力・CPU をすべて初めの状態へ。field = { a:[x,y,向き], b:[x,y,向き], hp, items }
  function setField(f) {
    const st = S; T.field = f; T.bubble = null; clearBattleInputs(); st.stageId = T.sec && T.sec.crates ? AREA2 : AREA; st.fws = []; st.items = []; st.itemWarn = null; st.itemNext = Infinity; st.rules.items = f.items ? 'on' : 'off'; st.hitQ.clear(); st.objHitQ = []; st.breaks = []; st.chains.clear(); st.events = [];
    [f.a, f.b].forEach(([x, y, dir], id) => { const p = st.players[id], v = DIR4[dir || 'front'];
      Object.assign(p, { x, y, vx: 0, vy: 0, face: { x: v.x, y: v.y }, dir4: dir || 'front', hp: !id && f.hp || HP_RULE.max, outUntil: 0, stun: 0, inv: 0, slow: 0, moved: false, penInv: 0, invMode: 'allow', lockRest: 0, hitCause: '', damageFrame: -1, parry: newParry(), fire: newFire(), pushing: null, fx: {}, skill: !id && f.skill ? newSkillState('S03') : null });
      p.remote = null; p.auxEpoch++; p.auxHeld = false; p.kickTouch.clear(); if (p.skill) p.skill.gauge = p.skill.max; }); // S03 は既存の全キャラ共通の技
    bins(st); resetPlayerDirs(); st.players.forEach(p => { p.dir4 = f[p.id ? 'b' : 'a'][2] || 'front'; });
    const a = st.audience; for (const k of ['fans', 'streak', 'liveT', 'livePaid', 'maxChain']) a[k].fill(0); for (const p of a.parts) for (const k in p) p[k] = 0;
    a.hits.length = a.defeats.length = a.parries.length = a.downs.length = 0; a.chains.clear(); a.chainOf.clear(); fanHud.values.clear();
    for (const it of f.items || []) st.items.push({ id: ++st.itemSeq, i: it[2] * N + it[1], x: it[1], y: it[2], kind: it[0], born: st.t, until: Infinity, from: 'practice' });
    Object.assign(fx, { parts: [], floats: [], rings: [], bursts: [], links: [], shake: 0 }); fx.kicks.clear(); hideItemUI(); clearSkillFx(); cpus = []; T.bursts = []; acc = 0;
  }
  function crac(st, owner, cx, cy) { // 決まった場所に置く(持ち主の近くでなくてもよい。練習場のパリィ設備と同じ作り方)
    if (st.wall[cy * N + cx] || fwAt(st, cx, cy)) return null; const R = radiusOf(st.players[owner]), cells = blastCells(st, cx, cy, R);
    const f = { id: ++st.fwSeq, owner, cx, cy, t: 0, fuse: st.players[owner].perf.fuse, R, cells, set: new Set(cells.map(c => c.i)), objs: blastObjs(st, cx, cy, R), chain: 0, chainAt: Infinity };
    st.fws.push(f); st.events.push({ type: 'place', id: owner }); return f;
  }

  /* ===== 見本(デモ) =====
     field:始めの形 len:長さ(秒。終わったら少し待ってくり返す) go:[いつから, だれ, x, y] その場所まで歩く at:[いつ, すること] を順に */
  const F = C.FUSE.mid, far = [15.5, 1.5, 'left'], parry = () => ({ parry: 'tut' + ++T.serial }), place = () => ({ place: true });
  const gift = () => { if (!scTarget(S, true)) scSpawn(S, 'idol', 'tutorial'); }, take = () => { const it = scTarget(S, true); if (it) scTake(it); };
  // 見本の説明の文字(盤面に重ねる):cap = [いつから, いつまで, 文] を p0 の頭の上に、mark = [いつから, x, y, 文] をその床に出す
  const DEMOS = {
    move: { field: { a: [6.5, 2.5, 'right'], b: far }, len: 4, go: [[.3, 0, 10.5, 2.5], [1.4, 0, 10.5, 1.5], [1.9, 0, 6.5, 1.5], [3, 0, 6.5, 2.5]] },
    place: { field: { a: [8.5, 2.5, 'front'], b: far }, len: 3, at: [[.5, place]], go: [[.9, 0, 4.5, 2.5]] },
    self: { field: { a: [8.5, 3.5, 'front'], b: far }, len: 4, at: [[.5, place]] },
    hide: { field: { a: [10.5, 3.5, 'front'], b: [1.5, 15.5, 'back'] }, len: 4, at: [[.5, place]], go: [[.7, 0, 11.6, 3.5], [1.02, 0, 11.6, 5.5], [1.55, 0, 10.5, 5.5]], cap: [[2, 3.8, '届かない！']] }, // 黒いゴミ箱(10,4)のうしろへ
    chain: { field: { a: [8.5, 6.5, 'back'], b: far }, len: 3.6, at: [[.3, st => crac(st, 0, 5, 2)], [.5, st => crac(st, 0, 7, 1)], [.7, st => crac(st, 0, 9, 2)], [.9, st => crac(st, 0, 11, 1)]] },
    down: { field: { a: [8.5, 2.5, 'right'], b: [14.5, 2.5, 'left'], hp: 1 }, len: 8.2, at: [[.3, st => crac(st, 1, 10, 2)]] },
    roll: { field: { a: [3.5, 2.5, 'right'], b: [15.5, 15.5, 'back'] }, len: 6.6, at: [[.4, () => ({ fire: ['down'] })], [.78, () => ({ fire: ['up'] })], [3.4, () => ({ fire: ['down'] })], [4, () => ({ fire: ['up'] })]], go: [[.95, 0, 1.2, 2.5], [2.5, 0, 3.5, 2.5]],
      cap: [[.4, 1.3, '短い長押し'], [3.4, 4.7, '長い長押し']], mark: [[1.1, 5, 2, '短'], [4.7, 7, 2, '長']] }, // 0.3秒以上=2マス、0.5秒以上=4マス(ROLL_RULE.stages)
    guard: { field: { a: [8.5, 2.5, 'right'], b: [15.5, 15.5, 'back'] }, len: 7.2, at: [[.3, st => crac(st, 1, 10, 2)], [.3 + F - .2, parry], [3.7, st => crac(st, 1, Math.floor(st.players[0].x) - 2, 2)], [3.7 + F - .2, parry]],
      cap: [[.3, .3 + F, '正面から'], [.3 + F, 3.4, '防げた！'], [3.7, 3.7 + F, '背後から'], [3.7 + F, 7.1, '防げない！']] },
    parry: { field: { a: [8.5, 2.5, 'right'], b: [14.5, 2.5, 'left'] }, len: 3, at: [[.3, st => crac(st, 1, 10, 2)], [.3 + F - .2, parry]] },
    just: { field: { a: [8.5, 2.5, 'right'], b: [14.5, 2.5, 'left'] }, len: 3, at: [[.3, st => crac(st, 1, 10, 2)], [.3 + F - .04, parry]] },
    skillReady: { field: { a: [8.5, 2.5, 'front'], b: far, skill: true }, len: 0 },
    skill: { field: { a: [8.5, 2.5, 'front'], b: far, skill: true }, len: 3.8, at: [[.3, st => crac(st, 0, 3, 2)], [.3, st => crac(st, 1, 5, 5)], [.3, st => crac(st, 0, 12, 5)], [.3, st => crac(st, 1, 14, 2)], [1.3, () => ({ skill: true })]] },
    item: { field: { a: [6.5, 2.5, 'right'], b: far, items: [['speed', 9, 2]] }, len: 3.4, go: [[.6, 0, 11.5, 2.5]] },
    gift: { field: { a: [8.5, 2.5, 'front'], b: far }, len: 6, at: [.6, 2, 3, 4, 5].map(t => [t, gift]) },
    giftTake: { field: { a: [8.5, 2.5, 'front'], b: far }, len: 5, at: [[.5, gift], [1.9, gift], [3.8, take]] },
  };
  const FIELDS = { P01: { a: [8.5, 2.5, 'front'], b: [15.5, 16.5, 'back'] }, P02: { a: [6.5, 1.5, 'right'], b: [12.5, 1.5, 'left'] }, P03: { a: [5.5, 1.5, 'right'], b: [11.5, 2.5, 'left'], skill: true }, talk: { a: [7.5, 2.5, 'right'], b: [9.5, 2.5, 'left'] } };
  for (const k of ['P01', 'P02', 'P03']) DEMOS[k.toLowerCase()] = { field: FIELDS[k], len: 0 };
  function startDemo(name) {
    const d = DEMOS[name]; T.demo = null; if (T.demoName !== name || d && d.len) setField(d ? d.field : FIELDS.talk); T.demoName = name;
    if (d && d.len) T.demo = { d, t: 0, n: 0, to: [null, null] };
  }
  function walk(p, to) { if (!to) return {}; const dx = to[0] - p.x, dy = to[1] - p.y, L = Math.hypot(dx, dy); return L < .05 ? {} : { mx: dx / L * Math.min(1, L * 8), my: dy / L * Math.min(1, L * 8) }; }
  function demoInputs(st, dt) {
    const m = T.demo, d = m.d; m.t += dt;
    if (m.t >= d.len + RULE.demoRest) { setField(d.field); m.t = 0; m.n = 0; m.to = [null, null]; return [{}, {}]; }
    for (const [at, who, x, y] of d.go || []) if (m.t >= at && m.t - dt < at) m.to[who] = [x, y];
    const inp = [walk(st.players[0], m.to[0]), walk(st.players[1], m.to[1])];
    while (d.at && m.n < d.at.length && m.t >= d.at[m.n][0]) { const r = d.at[m.n++][1](st); if (r && (r.place || r.parry || r.fire || r.skill)) Object.assign(inp[0], r); }
    return inp;
  }

  /* ===== 実技 ===== */
  const TASKS = {
    // 新人が置いた1発の CRAC で、青いゴミ箱を3個以上。ほかの起爆・連鎖の合計は数えない
    // 隠し条件:この挑戦でゴミ箱を1つも壊さずに、先輩に3回当てる(当たったと成立した被弾だけ。無敵中は数えない)。先輩はダウンさせない。同じ刻みの爆発と破壊をすべて処理したあとに判定し、通常の達成を先にする
    P01: { init(k) { k.breaks = 0; k.hits = 0; }, step(k, st, ev) {
      const broken = new Set(ev.filter(e => e.type === 'break').map(e => e.i)), sec = secOf('P01'), hit = ev.some(e => e.type === 'hit' && e.id === 1); k.breaks += broken.size; st.players[1].hp = HP_RULE.max;
      for (const b of T.bursts) if (b.owner === 0) { const n = b.objs.filter(i => broken.has(i)).length; k.n = n; k.at = st.t; if (n >= 3) { win(k, st); return; } k.miss = n; }
      if (hit) {
        k.hits++; if (k.hits < 3) T.bubble = { text: sec.hits[k.hits - 1], until: st.t + RULE.bubbleSec };
        else if (k.hits === 3) { T.bubble = null; if (k.breaks) aside(sec.broken); else { T.prog.ex = true; k.ex = sec.excellent; win(k, st, 'EXCELLENT!!'); } return; }
      }
      if (k.at != null && !st.fws.length && st.t - k.at > RULE.p01Back) { k.at = null; if (st.nObj < st.tut.nObj) { bins(st); say(`${k.miss}個でした。ゴミ箱を元に戻しました。`); } k.n = 0; }
    } },
    // 先輩の CRAC を、通常・ジャストを問わず合計3回パリィ(続けてでなくてよい)
    P02: { init(k, st) { k.next = st.t + RULE.p02First; }, step(k, st, ev) {
      if (st.t >= k.next) { k.next = st.t + RULE.p02Every; const p = st.players[0], f = !isGhost(p) && crac(st, 1, 8, 1); if (f && !f.set.has((p.y | 0) * N + (p.x | 0))) say('爆発が届かない場所です。点線の印まで戻ろう'); }
      if (ev.some(e => e.type === 'parry' && e.id === 0)) { k.n++; if (k.n >= 3) { win(k, st); st.fws = []; return; } say(`パリィ成功！ あと${3 - k.n}回`); }
      else if (ev.some(e => e.type === 'hit' && e.id === 0)) say(DATA.sections.find(s => s.id === 'P02').lines.find(l => l.task).hint, 'senior');
    } },
    // 新人が先輩を1回ダウンさせる。先輩の自滅は数えない
    // 先輩の CRAC でも、新人の起爆(連鎖・一斉起爆)で爆発したものは新人の手柄にする。ゲーム本体の記録では持ち主の自滅になり、倒しても終わらない原因だった(2026-12-29)
    P03: { init(k) { cpus = [newCPU(1, 'weak', ++T.serial, { brain: 'std' })]; }, step(k, st, ev) {
      const down = ev.find(e => e.type === 'defeat' && e.id === 1), cell = down && (down.y | 0) * N + (down.x | 0);
      if (down && (down.owner === 0 || T.bursts.some(b => b.by === 0 && b.set.has(cell)))) { k.n = 1; win(k, st); } else if (ev.some(e => e.type === 'defeat' && e.id === 0)) say(`ダウンしました。${HP_RULE.outSec}秒で復帰できます。`);
    } },
  };
  function win(k, st, label = '達成！') { if (k.done) return; k.done = st.t; cpus = []; T.bubble = null; if (!T.prog.done.includes(k.id)) T.prog.done.push(k.id); saveProg(); say(label, 'win'); sfx('item'); taskBar(); }
  // 実技の途中で会話の窓を開く(盤面は止まるだけで、そのまま続きから)
  function aside(l) { T.aside = { line: T.line, ui: T.ui }; $bar.hidden = true; enter(l); }
  function endAside() { const a = T.aside; T.aside = null; T.line = a.line; T.lineNo++; T.mode = 'task'; showUi(a.ui); closeLayer(); $bar.hidden = false; }
  function startTask(id) {
    if (T.aside) endAside(); T.demo = null; T.demoName = ''; closeLayer(); T.mode = 'task'; setField(FIELDS[id]);
    T.task = { id, n: 0, done: 0, at: null }; const t = TASKS[id]; if (t.init) t.init(T.task, S); taskBar(true); requestAnimationFrame(layout);
  }
  function filterInput(inp) { // 画面に出していない操作は効かせない(P02 はパリィだけ、など)
    const on = k => T.ui.includes(k), o = {}; if (T.task.done) return o;
    if (on('move')) { o.mx = inp.mx; o.my = inp.my; if (inp.lane) o.lane = inp.lane; }
    if (on('fire')) { o.place = inp.place; o.fire = inp.fire; }
    if (on('aux')) { o.parry = inp.parry; o.aux = inp.aux; }
    if (on('skill')) o.skill = inp.skill;
    return o;
  }
  step = wrap(step, (orig, st, inputs, dt) => {
    if (!live(st)) return orig(st, inputs, dt);
    if (T.mode === 'talk' && !T.demo) return;
    inputs = T.mode === 'talk' ? demoInputs(st, dt) : [filterInput(inputs[0] || {}), T.task.done ? {} : inputs[1] || {}];
    T.bursts = []; const from = st.events.length; orig(st, inputs, dt);
    if (T.mode !== 'task') return; const k = T.task, ev = st.events.slice(from);
    if (!k.done) { TASKS[k.id].step(k, st, ev); if (T.task === k) taskBar(); } else if (st.t - k.done > RULE.doneWait) { T.task = null; $bar.hidden = true; if (k.ex) { T.idx = T.sec.lines.length - 1; enter(k.ex); } else next(); }
  });
  // by:その爆発を起こした人(導火線が尽きた=持ち主、一斉起爆=使った人、連鎖=はじめの爆発を起こした人)
  const chainBy = new WeakMap();
  burst = wrap(burst, (orig, st, f) => {
    if (!live(st)) { orig(st, f); return; }
    const by = f.t >= f.fuse ? f.owner : st.t >= f.chainAt - 1e-9 ? chainBy.get(f) ?? f.owner : f.det ? f.detBy ?? f.owner : f.owner, set = f.set, wait = st.fws.filter(g => g.chainAt === Infinity);
    orig(st, f); for (const g of wait) if (g.chainAt !== Infinity) chainBy.set(g, by); T.bursts.push({ owner: f.owner, by, set, objs: (f.objs || []).map(o => o.i) });
  });

  /* ===== 会話の窓(位置・大きさは画面の大きさだけで決まり、話者や台詞では変わらない) ===== */
  const $layer = el('div'); $layer.id = 'tut'; $layer.hidden = true; $layer.setAttribute('role', 'dialog'); $layer.setAttribute('aria-label', 'チュートリアル');
  const $park = el('div', 'tutPark'), $cover = el('div', 'tutCover'), $spots = el('div', 'tutSpots'), $panel = el('div', 'tutPanel'), $full = el('div', 'tutFull'), $box = el('div', 'tutBox'), $face = el('img', 'tutFace'), $top = el('div', 'tutTop'), $name = el('span', 'tutName'), $where = el('span', 'tutWhere'),
    $text = el('p', 'tutText'), $sr = el('span', 'tutSr'), $note = el('p', 'tutNote'), $choices = el('div', 'tutChoices'), $foot = el('div', 'tutFoot'), $quit = el('button', 'tutBtn tutQuit', '中断'), $skip = el('button', 'tutBtn tutSkip', 'スキップ'), $again = el('button', 'tutBtn tutAgain', 'もう一度見る'), $next = el('button', 'tutBtn tutNext', '次へ');
  const $cskip = el('button', 'tutBtn tutCoverSkip', '章をスキップ'), $chold = el('button', 'tutCoverHold'); $cskip.id = 'tutCoverSkip'; $chold.tabIndex = -1; $chold.setAttribute('aria-hidden', 'true'); // hold:コントローラーがはじめに選ぶ、何もしない点(決定の連打で章を飛ばさないため)
  const fulls = {};
  for (const [who, id] of [['senior', IDS[1]], ['newbie', IDS[0]]]) { const f = fulls[who] = el('img', who); f.dataset.src = ART(id, 'full'); f.alt = ''; f.draggable = false; $full.append(f); }
  $face.alt = ''; $face.draggable = false;
  $sr.setAttribute('aria-live', 'polite'); $text.setAttribute('aria-hidden', 'true'); $quit.id = 'tutQuit'; $skip.id = 'tutSkip'; $again.id = 'tutAgain'; $next.id = 'tutNext';
  $top.append($name, $where); $foot.append($quit, $skip, $again, $next); $box.append($face, $top, $text, $sr, $note, $choices, $foot); $cover.setAttribute('role', 'status'); $layer.append($park, $spots, $full, $panel, $box, $cover); document.body.append($layer);
  // 実技の札
  const $bar = el('div'); $bar.id = 'tutBar'; $bar.hidden = true; const $barT = el('strong'), $barN = el('span', 'tutBarN'), $barS = el('span', 'tutBarSay'), $barB = el('span', 'tutBarBtns');
  $barS.setAttribute('role', 'status'); let sayT = 0;
  for (const [label, run] of [['やり直す', () => { if (!T.task.done) startTask(T.task.id); }], ['スキップ', () => { if (!T.task.done) skipTo(T.sec.id, T.sec.skip); }], ['中断', () => ask()]]) { const b = el('button', 'tutBtn', label); b.tabIndex = -1; b.addEventListener('click', () => { b.blur(); if (T.on && T.task && !battlePaused() && ready()) run(); }); $barB.append(b); }
  $bar.append($barT, $barN, $barB, $barS); document.body.append($bar);
  function say(text, kind = '') { $barS.textContent = (kind === 'senior' ? '先輩「' + text + '」' : text); $barS.dataset.kind = kind; sayT = performance.now() + 2600; }
  function taskBar(first) {
    const k = T.task, d = DATA.tasks[k.id]; if (first) { $barS.textContent = ''; $barT.textContent = d.title; $bar.hidden = false; }
    const text = `${d.label} ${Math.min(k.n, d.need)}／${d.need}${d.unit}`; if ($barN.textContent !== text) $barN.textContent = text; $bar.classList.toggle('done', !!k.done);
    if (sayT && performance.now() > sayT && !k.done) { sayT = 0; $barS.textContent = ''; }
  }
  let actAt = 0; const ready = () => { const n = performance.now(); if (n - actAt < RULE.guardMs) return false; actAt = n; return true; };

  /* 〈現行値〉:いまの操作方法・設定・数値から作る */
  const usingPad = () => padInput.state.index !== null && (padInput.state.last === 'pad' || padInput.nav.on), touch = () => isTouchBattleHud();
  const act = (id, btn) => usingPad() ? `コントローラーの「${padInput.label(id)}」ボタン` : touch() ? `${btn}ボタン` : `${formatActionKeys(id)}キー`;
  const VALUES = {
    move: () => usingPad() ? '左スティックか十字キー' : touch() ? '画面を指でなぞって' : formatMoveKeysSummary(), fire: () => act('fire', 'CRAC'), aux: () => act('aux', 'パリィ'), skill: () => act('skill', '固有技'),
    de: () => !usingPad() && touch() ? '' : 'で', giftHow: () => usingPad() ? act('superchat') : touch() ? 'タッチ' : `クリックか${formatActionKeys('superchat')}キー`,
  };
  const fill = s => s.replace(/《(\w+)》/g, (m, k) => VALUES[k] ? VALUES[k]() : m);

  // 文字送り。最初から全文の場所をとっておき、まだ出していない文字を見えなくする(窓の大きさが変わらない)
  const type = { parts: [], n: 0, len: 0, at: 0 };
  const TONE = { 黄: 'ty', 水: 'tc', 赤: 'tr', 緑: 'tg' };
  function setText(s) {
    type.parts = []; let at = 0; const add = (t, c) => { if (t) type.parts.push({ t: fill(t), a: el(c ? 'em' : 'span', c || ''), b: el('span', 'tutHid') }); };
    for (const m of s.matchAll(/\[(黄|水|赤|緑):([^\]]*)\]/g)) { add(s.slice(at, m.index)); add(m[2], TONE[m[1]]); at = m.index + m[0].length; } add(s.slice(at));
    type.len = type.parts.reduce((v, p) => v + p.t.length, 0); type.n = calm() ? type.len : 0; type.at = performance.now();
    $text.replaceChildren(...type.parts.flatMap(p => [p.a, p.b])); $sr.textContent = type.parts.map(p => p.t).join(''); paintText();
  }
  function paintText() { let n = type.n; for (const p of type.parts) { const k = Math.max(0, Math.min(p.t.length, n)); n -= p.t.length; if (p.k !== k) { p.k = k; p.a.textContent = p.t.slice(0, k); p.b.textContent = p.t.slice(k); } } $layer.classList.toggle('typing', type.n < type.len); }
  const typing = () => type.n < type.len;

  /* 案内板 */
  const TITLE_MARK = { pc: [[36.25, 62.99, 27.5, 9.17]], land: [[62.76, 52.95, 33.41, 14.36]], port: [[4.87, 56.52, 90.26, 7.82]] }; // タイトル画面の「オプション」の場所(%)。画面の向きで画像を替える(css)
  const PANELS = {
    shot: l => { const d = el('div', 'tutShots n' + l.shot.length), one = (k, marks, cls = '') => { const c = el('div', 'tutShot' + cls), i = el('img'); i.src = SHOT(k); i.alt = k.startsWith('field') ? 'バトルフィールド' : k.startsWith('title') ? 'タイトル画面' : '対戦の画面'; i.draggable = false; c.append(i); for (const [x, y, w, h] of marks || []) { const m = el('i'); m.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%`; c.append(m); } d.append(c); };
      for (const k of l.shot) if (k === 'title') { one(touch() ? 'title_land' : 'title_pc', TITLE_MARK[touch() ? 'land' : 'pc'], ' red wide'); one('title_port', TITLE_MARK.port, ' red tall'); } else one(k, l.marks); return d; },
    awards: () => cards('特別賞', [['撃破王', '撃破数が最多', 'ko'], ['サバイバー', '被弾が最少', 'survivor'], ['連鎖王', '1回の連鎖の本数が最大', 'chain']].map(([n, t, k]) => [n, t, `＋${FAN_RULE.award[k].toLocaleString('ja-JP')}人`])),
    items: () => { const d = cards('アイテム', ITEM_KINDS.map(k => [ITEMS[k].name, k === 'remote' ? '好きなタイミングで爆発させられる' : HOWTO_ITEM_TEXT[k]().split('。')[0], ITEMS[k].dur === Infinity ? '1回防御' : ITEMS[k].dur + '秒', ITEM_ICON[k] && ITEM_ICON[k].src]));
      const p = el('p', 'tutCardsN'); p.append(el('span', '', `リモコン：${act('aux', 'パリィ')}で設置、もう一度で起爆`), el('strong', '', '持っている間はパリィが使えない')); d.append(p); return d; },
    gifts: () => cards('応援ギフト', Object.keys(SC_KINDS).map(k => [(SC_KINDS[k].rainbow ? '虹色ギフト ' : '') + SC_KINDS[k].name, SC_KINDS[k].desc, '', '', 'gk-' + k])),
    arc: () => { // パリィで防げる向き(現行の値から描く)
      const deg = Math.round(PARRY_RULE.halfAngle * 180 / Math.PI), r = 64, a = PARRY_RULE.halfAngle, p = s => `${80 + Math.cos(s) * r},${74 + Math.sin(s) * r}`, d = el('div', 'tutArc');
      d.innerHTML = `<svg viewBox="0 0 160 148" role="img" aria-label="正面から左右${deg}度まで防げます"><circle cx="80" cy="74" r="${r}" fill="rgba(255,60,90,.35)" stroke="#ff5c7a" stroke-width="2"/><path d="M80,74 L${p(-a)} A${r},${r} 0 1 1 ${p(a)} Z" fill="rgba(0,240,255,.4)" stroke="#00f0ff" stroke-width="2"/><image href="${ART(IDS[0], 'right')}" x="60" y="36" width="40" height="76"/><text x="124" y="78" text-anchor="middle">防げる</text><text x="35" y="78" text-anchor="middle">背後</text></svg>`;
      const t = el('div'); t.append(el('b', '', '向いている方向が大事'), el('span', '', `正面から左右${deg}度まで防げます。`), el('span', '', `受付は押してから${PARRY_RULE.windowSec.toFixed(1)}秒。${PARRY_RULE.justSec.toFixed(1)}秒以内ならジャストパリィです。`)); d.append(t); return d; },
  };
  function cards(title, list) { const d = el('div', 'tutCards n' + list.length); d.append(el('b', 'tutCardsT', title)); for (const [n, t, v, src, cls] of list) { const c = el('div', 'tutCard' + (cls ? ' ' + cls : '')); if (src) { const i = el('img'); i.src = src; i.alt = ''; c.append(i); } const x = el('div'); x.append(el('b', '', n), el('span', '', t)); c.append(x, el('em', '', v)); d.append(c); } return d; }

  /* 強調する場所 */
  const SPOT = { move: ['#moveKeys', '#stickGuide'], fire: ['#fireBtn'], aux: ['#parryBtn'], skill: ['#skillBtn'], chat: ['#streamChat'], gift: ['#giftBox', '#streamChat'], buttons: ['#fireBtn', '#parryBtn', '#skillBtn'] };
  const seen = e => { if (!e) return null; const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > .05 ? r : null; };
  function rectOf(k) { const l = SPOT[k].map(q => seen(document.querySelector(q))).filter(Boolean); return k === 'buttons' ? l : l.slice(0, 1); }
  let placeKey = '';
  function arrange() { // 操作説明・実技の窓は盤面の上端(観客席の上)、遊園地の場面の窓は画面の下端(位置は css)に固定。画面の大きさだけで決める。案内板・画像・立ち絵は残りの空きに置く
    const park = T.sec.scene === 'park', side = !!T.line.side, k = `${innerWidth}x${innerHeight}|${$('app').dataset.hud}|${park}|${side}|${!$choices.hidden}`;
    if (k !== placeKey && park) {
      placeKey = k; $layer.classList.remove('narrow'); $box.style.left = $box.style.width = $box.style.top = ''; const r = $box.getBoundingClientRect(); for (const e of [$panel, $full]) Object.assign(e.style, { top: '8px', bottom: innerHeight - r.top + 8 + 'px', left: r.left + 'px', width: r.width + 'px' });
    } else if (k !== placeKey) {
      $panel.style.bottom = $full.style.bottom = '';
      const r = $('stageWrap').getBoundingClientRect(), pc = isPcBattleHud(), land = isLandscapeMobile(), narrow = pc && r.width > 0 && r.width < 480, left = land || narrow ? 6 : Math.max(6, r.left), right = narrow ? $('battleRight').getBoundingClientRect().left - 8 : land && r.width ? r.right : r.width ? Math.min(innerWidth - 6, r.right) : innerWidth - 6; if (r.width) placeKey = k;
      $box.style.left = left + 'px'; $box.style.width = right - left + 'px'; $box.style.top = (pc && !narrow ? Math.max(6, r.top + 6) : 6) + 'px'; $layer.classList.toggle('narrow', narrow); // 盤面が狭い PC(800×600 など)は、盤面の上の空きに横長で置く
      const top = $box.getBoundingClientRect().bottom + 8; $panel.style.top = $full.style.top = top + 'px'; $panel.style.left = $full.style.left = left + 'px'; $panel.style.width = $full.style.width = right - left + 'px';
      $('app').style.setProperty('--tut-chat-top', Math.max(0, top - r.top) + 'px'); // スマホ縦の半透明のコメント欄は、窓より下から始める(css)
      T.camUp = Math.max(0, top - r.top) / 2;
      if (side && r.width) { // 見本の人は盤面の真ん中にいるので、PC・スマホ横は盤面の右、スマホ縦は盤面の下のほうへ
        const R = pc ? $('battleRight').getBoundingClientRect() : land ? { left: r.right + 8, right: innerWidth - 6, top: 6 } : { left, right, top: Math.max(top, r.top + r.height * .66) };
        Object.assign($panel.style, { left: R.left + 'px', width: R.right - R.left + 'px', top: Math.max(6, R.top) + 'px' });
      }
    }
    const list = (T.line.focus || []).flatMap(rectOf).filter((r, i, a) => a.findIndex(q => q.left === r.left && q.top === r.top) === i);
    while ($spots.children.length < list.length) $spots.append(el('i')); while ($spots.children.length > list.length) $spots.lastChild.remove();
    list.forEach((r, i) => { const m = 5, x = Math.max(3, r.left - m), y = Math.max(3, r.top - m); $spots.children[i].style.cssText = `left:${x}px;top:${y}px;width:${Math.min(innerWidth - 3, r.right + m) - x}px;height:${Math.min(innerHeight - 3, r.bottom + m) - y}px`; });
  }
  let raf = 0;
  let tickAt = 0;
  function tick(now) { raf = 0; if ($layer.hidden) return; const dt = Math.min(.1, Math.max(0, (now - tickAt) / 1000)); tickAt = now; if (!battlePaused()) { if (T.cover && !coverHeld() && $quitBox.hidden && (T.cover.left -= dt) <= 0) { closeCover(); next(); } if (typing()) { type.n = Math.min(type.len, Math.floor((now - type.at) / RULE.charMs)); paintText(); } if (T.line && T.on) arrange(); } raf = requestAnimationFrame(tick); }
  function openLayer() { if ($layer.hidden) { $layer.hidden = false; clearBattleInputs(); } if (!raf) raf = requestAnimationFrame(tick); }
  function closeLayer() { $layer.hidden = true; $quitBox.hidden = true; $layer.classList.remove('asking'); if ($layer.contains(document.activeElement)) document.activeElement.blur(); clearBattleInputs(); }

  /* ===== 進行 ===== */
  const secOf = id => DATA.sections.find(s => s.id === id);
  const skipped = l => l.only === 'touch' && !touch();
  function peekSet(p) { for (const [k, v] of Object.entries(p)) if (OPTIONS[k] !== v) { OPTIONS[k] = v; if (k === 'btnLayout') applyBtnLayout(); } } // 一時表示だけ。保存しない
  function restore() { if (T.base) peekSet(T.base); }
  function showUi(list) { T.ui = list; const c = $('app').classList; for (const k of UI_KEYS) c.toggle('ui-' + k, list.includes(k)); c.toggle('ui-any', ['move', 'fire', 'aux', 'skill'].some(k => list.includes(k))); }
  function go(id) {
    restore(); T.task = null; T.aside = null; T.bubble = null; $bar.hidden = true; if (id === 'END' && !T.prog.ed) T.prog.ed = T.prog.ex ? 'E' : 'N'; if (id === 'ED') id = T.prog.ed === 'E' ? 'EDE' : 'EDN';
    let s = secOf(id); while (s && skipped(s)) s = secOf(s.next); if (!s) { quit(); return; }
    T.sec = s; T.idx = -1; saveProg(); if (s.chapter) openCover(s); else { closeCover(); next(); }
  }
  function skipTo(from, to) { if (!T.prog.skip.includes(from)) T.prog.skip.push(from); go(to); }
  // 章の蓋絵:決まった時間だけ出して、自動で次へ進む。出ている間に押せるのは左上の「章をスキップ」だけ(前の台詞からの連打は coverGuardMs で受け付けない。時間は tick が数える。一時停止・画面が隠れている間は進まない)
  // 「章をスキップ」に触れている・選んでいる間は、残り時間を止める(離すと続きから。2026-12-29 本人決定)。マウスは、ボタンの上で動かしたときに触れたとみなす(たまたまその場所にマウスを置いている人を止めないため)
  const coverHeld = () => T.cover.touch || document.activeElement === $cskip;
  function openCover(s) {
    T.mode = 'talk'; T.demo = null; T.line = null; T.pick = null; showUi([]); $spots.replaceChildren(); $cover.replaceChildren(el('small', '', s.chapter[0]), el('strong', '', s.chapter[1]), $chold, $cskip); T.cover = { left: RULE.coverSec, at: performance.now(), ok: false, touch: false, no: T.serial++ }; $layer.classList.add('cover'); $layer.dataset.line = '';
    tickAt = performance.now(); openLayer(); if ($layer.contains(document.activeElement)) document.activeElement.blur();
  }
  function closeCover() { T.cover = null; $layer.classList.remove('cover'); $cover.replaceChildren(); }
  const isLast = () => T.idx >= T.sec.lines.length - 1;
  function next() { T.idx++; if (T.idx >= T.sec.lines.length) { T.sec.next ? go(T.sec.next) : finish(); return; } enter(T.sec.lines[T.idx]); }
  function enter(l) {
    const S0 = T.sec; T.line = l; T.lineNo = (T.lineNo || 0) + 1; T.lineAt = performance.now() + (T.mode === 'task' ? RULE.taskGuardMs : 0); T.log.push(l.id); if (l.unlock) unlock(); T.pick = null;
    showUi([...new Set([...(l.task ? ['task'] : []), ...S0.ui, ...S0.lines.slice(0, T.idx + 1).flatMap(x => x.ui || [])])]);
    if (l.task) { startTask(l.task); return; }
    T.mode = 'talk'; T.chat = !!l.chat; restore(); if (l.chat === 'show' && OPTIONS.chat === 'off') peekSet({ chat: 'overlay' });
    if (T.aside) { /* 実技の盤面をそのまま残す */ } else if (l.demo && l.demo === T.demoName && T.demo) { /* 同じ見本が続くときは、止めずに流し続ける */ } else startDemo(l.demo || '');
    openLayer(); $layer.dataset.line = l.id;
    const park = S0.scene === 'park'; $layer.classList.toggle('park', park); $layer.classList.toggle('full', !!l.full); $layer.classList.toggle('newbie', l.who === 'newbie'); $layer.classList.toggle('narr', l.who === 'narr');
    $face.src = ART(l.who === 'newbie' ? IDS[0] : IDS[1], 'head'); $name.textContent = NAMES[l.who] || ''; $where.textContent = S0.name; setText(l.text);
    const note = l.chat === 'show' && T.base.chat === 'off' ? '※いまの設定は「非表示」です。説明のため、一時的に表示しています。' : ''; $note.textContent = note; $note.hidden = !note;
    const kind = l.shot ? 'shot' : l.panel, shotKey = JSON.stringify([l.shot, l.marks]); if (kind !== 'shot' || $panel.dataset.shot !== shotKey) $panel.replaceChildren(...(kind ? [PANELS[kind](l)] : [])); $panel.dataset.shot = kind === 'shot' ? shotKey : '';
    $choices.replaceChildren(...(l.compare ? l.compare.options.map(([v, label], i) => { const b = el('button', 'tutBtn tutChoice', label); b.id = `tutC${i}`; b.dataset.value = v; if (T.base[l.compare.key] === v) b.append(el('small', '', '今の設定')); b.addEventListener('click', e => { if (pressed(e)) pick(v); }); return b; }) : [])); $choices.hidden = !l.compare;
    if (l.compare) pick(T.base[l.compare.key]);
    $quit.hidden = !!l.end; $skip.hidden = !S0.skip || !!T.aside || isLast() && !l.compare; $again.hidden = !(S0.again && isLast()) || !!T.aside; $next.textContent = l.compare ? '決定' : l.end || '次へ';
    arrange(); home();
  }
  // はじめに選ばれているもの:設定の比較はいまの案、それ以外は「次へ」
  const home = () => ($choices.querySelector('[aria-pressed=true]') || $next).focus({ preventScroll: true });
  function finishText() { type.n = type.len; paintText(); }
  // 見比べる:その場で表示だけを切り替える(保存しない)
  function pick(v) { T.pick = v; peekSet({ [T.line.compare.key]: v }); for (const b of $choices.children) b.setAttribute('aria-pressed', String(b.dataset.value === v)); }
  // ボタンを受け付けてよいか:前の台詞のときに触り始めたもの、台詞が替わった直後、連打は受け付けない
  let downNo = -1; const pressed = e => !(e && e.detail > 0 && downNo !== T.lineNo) && performance.now() - (T.lineAt || 0) >= RULE.lineMs && ready();
  function advance() { // 「次へ」「決定」「終了」。文字送りの途中なら、まず全文を出す
    if (typing()) { finishText(); return; } if (T.aside) { endAside(); return; } const c = T.line.compare;
    if (c) { const v = T.pick; restore(); if (OPTIONS[c.key] !== v) setOption(c.key, v); T.base[c.key] = v; } // ここで初めて保存する(既存の設定保存)
    next();
  }
  const coverTouch = () => { const c = T.cover, n = performance.now(); if (!c) return; c.ok = n - c.at >= RULE.coverGuardMs; if (!c.ok) c.at = n; }; // 蓋絵が出てから・前に押してから、間があいた1回だけを受け付ける
  $cskip.addEventListener('click', e => { if (!T.cover) return; if (!e.detail) coverTouch(); if (T.cover.ok && ready()) { if (T.sec.id === 'P00') T.prog.ed = 'N'; skipTo('章:' + T.sec.id, T.sec.chapterSkip); } }); // 第3章の章スキップは、いつもノーマルエンド
  const coverHold = on => { if (T.cover) T.cover.touch = on; };
  $cskip.addEventListener('pointerdown', () => coverHold(true)); $cskip.addEventListener('mousedown', e => e.preventDefault()); // 押しただけでは選んだことにしない(離したあとも止まり続けるため)
  $cskip.addEventListener('pointermove', e => { if (T.cover && e.pointerType === 'mouse' && (e.movementX || e.movementY) && performance.now() - T.cover.at >= RULE.coverGuardMs) coverHold(true); });
  for (const t of ['pointerleave', 'pointercancel']) $cskip.addEventListener(t, () => coverHold(false));
  $cskip.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') coverHold(false); });
  // 中断の確認
  const $quitBox = el('div', 'tutAsk'); $quitBox.hidden = true; { const p = el('div'), row = el('div', 'tutChoices'), a = el('button', 'tutBtn tutChoice', '続ける'), b = el('button', 'tutBtn tutChoice', '中断する'); a.id = 'tutStay'; b.id = 'tutLeave'; p.append(el('strong', '', '研修を中断しますか？'), el('span', '', '進み具合と決定した設定が残ります。あとで続きから受け直せます。'), row); row.append(a, b); $quitBox.append(p); $layer.append($quitBox);
    a.addEventListener('click', () => { if (ready()) stay(); }); b.addEventListener('click', () => { if (ready()) { saveProg(); quit(); } }); }
  function ask() { if (!$quitBox.hidden) return; T.held = T.mode; T.mode = 'talk'; const d = T.demo; T.demo = null; T.heldDemo = d; $layer.classList.add('asking'); $quitBox.hidden = false; openLayer(); $('tutStay').focus({ preventScroll: true }); }
  function stay() { T.mode = T.held; T.demo = T.heldDemo; $quitBox.hidden = true; $layer.classList.remove('asking'); if (T.mode === 'task') closeLayer(); else if (!T.cover) home(); }
  // 一時停止の「終了」(js/ui/battle_pause.js)。会話・実技の「中断」と同じ確認を出す。「続ける」なら止めたところから
  function pauseExit() { if (!T.on) return false; dismissBattlePause(); bgmVisible(true); if (T.line || T.cover) ask(); else quit(); return true; }
  $quit.addEventListener('click', e => { if (pressed(e)) ask(); }); $skip.addEventListener('click', e => { if (pressed(e)) skipTo(T.sec.id, T.sec.skip); }); $again.addEventListener('click', e => { if (pressed(e)) go(T.sec.id); }); $next.addEventListener('click', e => { if (pressed(e)) advance(); });
  $box.addEventListener('click', e => { if (!e.target.closest('button') && downNo === T.lineNo && typing()) finishText(); }); // 本文のタップは全文表示だけ。窓の外は何もしない
  $layer.addEventListener('pointerdown', e => { downNo = T.lineNo; coverTouch(); if (T.cover && e.target !== $cskip) $cskip.blur(); }, true); $layer.addEventListener('mousedown', e => { if (!e.target.closest('button')) e.preventDefault(); });
  for (const t of ['pointerdown', 'pointerup', 'pointermove']) $layer.addEventListener(t, e => e.stopPropagation());
  $bar.addEventListener('pointerdown', e => e.stopPropagation());

  function begin(from = DATA.first, prog = newProg(from)) { preloadArt();
    ensureAudio(); closeMenu(); exitDebug(); syncRules(); resetLoopGuard(); if (typeof cancelMatchLoad === 'function') cancelMatchLoad();
    T.on = true; T.prog = prog; T.log = []; T.base = { chat: OPTIONS.chat, btnLayout: OPTIONS.btnLayout }; T.demoName = null; T.mode = 'talk'; T.demo = null; $('app').classList.add('tutOn');
    reset(); phase = 'play'; S.started = true; showScreen('play'); clearCd(); clearBannerFx(); voiceStop(); scReset(S); go(from); layout(); updateHUD(); syncKeyBindingLabels(); render(S, clock);
  }
  function leave() { // どこから抜けても必ず通る片付け。確定した設定だけが残る
    if (!T.on) return; restore(); T.on = false; T.mode = ''; T.task = null; T.demo = null; T.line = null; T.base = null; T.chat = false; T.prog = null; T.aside = null; T.bubble = null; T.sec = null; cpus = []; closeCover(); closeLayer(); $bar.hidden = true; $spots.replaceChildren(); $panel.replaceChildren(); fanHud.values.clear(); applyBtnLayout(); showUi([]); $('app').classList.remove('tutOn');
  }
  function finish() { T.prog = null; storeSet(PROG_KEY, undefined); quit(); } // 終わりまで見たら途中記録を消す(解放・設定は残る)
  function quit() { leave(); showScreen('title'); openMenu(); } // 戻り先は「ゲーム説明」(仮)
  showScreen = wrap(showScreen, (orig, name) => { if (T.on && isMenu(name)) leave(); if (name !== 'title') closeMenu(); const back = name === 'title' && phase === 'howto' && T.fromMenu; T.fromMenu = name === 'howto' && T.fromMenu; const r = orig(name); if (back) openMenu(); return r; });
  newMatch = wrap(newMatch, (orig, o) => { if (!T.on) return orig(o); if (T.task) { if (!T.task.done) startTask(T.task.id); } else if (T.line) enter(T.line); bgmVisible(true); }); // 一時停止の「やり直す」

  /* ===== 表示・音のつなぎ ===== */
  timeGaugeState = wrap(timeGaugeState, (orig, st = S) => { if (!live(st)) return orig(st); const left = 90, r = 1, red = left <= HUD_FX.time.dangerSec; return { total: 90, left, ratio: r, pct: Math.round(r * 100), zone: red ? 'red' : 'green', color: red ? HUD_FX.time.colorRed : HUD_FX.time.colorGreen }; });
  chatActive = wrap(chatActive, (orig, st) => live(st) ? T.chat && orig(st) : orig(st));
  scTrigger = wrap(scTrigger, (orig, st, cause) => { if (!live(st)) orig(st, cause); });      // 応援ギフトは見本のときだけ
  voiceOnDefeats = wrap(voiceOnDefeats, (orig, ids) => orig(T.on ? ids.filter(id => id === NEWBIE) : ids)); // 研修中に声があるのは新人だけ(先輩の声は無い)
  screenBgmKey = wrap(screenBgmKey, (orig, name) => T.on && !isMenu(name) ? BGM_KEY : orig(name)); // 専用の曲(本人が用意)。始めから終わりまで1曲をくり返す
  function drawBubble(p, text) { // 先輩の頭上の吹き出し。盤面の端では、画面の中に収まるようにずらす
    ctx.save(); ctx.setTransform(DPR, 0, 0, DPR, 0, 0); const fs = Math.max(13, Math.min(18, W / 26)), pad = 8; ctx.font = `800 ${fs}px TricBIZUDGothic, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const rows = []; let row = ''; for (const c of text) { if (row && ctx.measureText(row + c).width > W * .5) { rows.push(row); row = ''; } row += c; } rows.push(row);
    const w = Math.max(...rows.map(s => ctx.measureText(s).width)) + pad * 2, h = rows.length * fs * 1.35 + pad * 1.2, px = (p.x - cam.x) * CS, top = (p.y - cam.y) * CS - charTopOffset(p.char, CS) - CS * .2, x = Math.max(4, Math.min(W - w - 4, px - w / 2)), y = Math.max(4, Math.min(W - h - 12, top - h - 8)), tip = Math.max(x + 14, Math.min(x + w - 14, px));
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.moveTo(tip - 8, y + h - 1); ctx.lineTo(tip, y + h + 9); ctx.lineTo(tip + 8, y + h - 1); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#172031'; ctx.lineWidth = 3; ctx.stroke(); ctx.fill();
    ctx.fillStyle = '#172031'; rows.forEach((s, i) => ctx.fillText(s, x + pad, y + pad * .6 + fs * 1.35 * (i + .5))); ctx.restore();
  }
  // 実技の盤面の印:P02 の立つ場所と、パリィの受付に合わせて縮む輪
  drawPlayerStatus = wrap(drawPlayerStatus, (orig, st, t) => {
    if (live(st) && T.mode === 'task' && T.task.id === 'P02') {
      ctx.save(); ctx.lineWidth = Math.max(2, CS * .08); ctx.strokeStyle = 'rgba(41,121,255,.9)'; ctx.setLineDash([CS * .2, CS * .14]); ctx.strokeRect(6.06 * CS, 1.06 * CS, CS * .88, CS * .88); ctx.setLineDash([]);
      for (const f of st.fws) if (f.owner === 1) { const left = Math.max(0, f.fuse - f.t), hot = left <= RULE.cueSec; ctx.strokeStyle = hot ? '#ffd23a' : 'rgba(255,255,255,.85)'; ctx.lineWidth = CS * (hot ? .16 : .08); ctx.beginPath(); ctx.arc((f.cx + .5) * CS, (f.cy + .5) * CS, CS * (.5 + left * 1.3), 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
    }
    if (!live(st) || T.ui.includes('hp')) orig(st, t); // HP・復帰の表示
    if (live(st) && T.bubble) { if (st.t < T.bubble.until) drawBubble(st.players[1], T.bubble.text); else T.bubble = null; }
    if (live(st) && T.mode === 'talk' && T.demo && (T.demo.d.cap || T.demo.d.mark)) { // 見本の説明の文字
      const m = T.demo, p = st.players[0], tag = (s, x, y, k) => { ctx.font = `900 ${CS * k}px TricBIZUDGothic, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ctx.lineWidth = CS * .16; ctx.strokeStyle = '#0a1128'; ctx.strokeText(s, x, y); ctx.fillStyle = '#ffd84a'; ctx.fillText(s, x, y); };
      ctx.save();
      for (const [at, x, y, s] of m.d.mark || []) if (m.t >= at) { ctx.lineWidth = CS * .09; ctx.strokeStyle = '#ffd84a'; ctx.setLineDash([CS * .2, CS * .14]); ctx.strokeRect((x + .06) * CS, (y + .06) * CS, CS * .88, CS * .88); ctx.setLineDash([]); tag(s, (x + .5) * CS, (y + 1.4) * CS, .62); }
      for (const [a, b, s] of m.d.cap || []) if (m.t >= a && m.t < b) tag(s, p.x * CS, (p.y + 1.15) * CS, .62);
      ctx.restore();
    }
  });
  // スマホ横は窓が盤面の上半分にかかるので、見本の人と体力が見えるよう、窓の下の空きの真ん中へずらす
  updateCam = wrap(updateCam, (orig, dt) => { orig(dt); if (live(S) && T.mode === 'talk' && T.demo && (isLandscapeMobile() || $layer.classList.contains('narrow'))) cam.y -= T.camUp / CS; });
  drawOffscreenArrow = wrap(drawOffscreenArrow, (orig, st) => { if (!live(st) || T.mode === 'task') orig(st); });
  window.addEventListener('blur', () => { held.clear(); });

  /* ===== キーボード・コントローラー =====
     会話の間は、ここで受けて後ろの対戦へ渡さない。会話中に押したキーは、離して押し直すまで実技の操作に使わない */
  const held = new Set(), open = () => !$layer.hidden && T.on && !battlePaused() || !$menu.hidden;
  const root = () => !$menu.hidden ? ($resume.hidden ? $menu : $resume) : !$quitBox.hidden ? $quitBox : $layer;
  const btns = () => [...root().querySelectorAll('button')].filter(b => seen(b) && (!$quitBox.hidden || !$quitBox.contains(b)));
  window.addEventListener('keydown', e => {
    if (!open()) { if (held.has(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); } return; }
    if (e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.code)) return;
    e.stopImmediatePropagation(); e.preventDefault(); const first = !e.repeat && !held.has(e.code); held.add(e.code); if (!first) return;
    const l = btns(), i = l.indexOf(document.activeElement), a = actionForKeyCode(e.code), move = d => { if (l.length) l[(i + d + l.length) % l.length].focus({ preventScroll: true }); };
    if (T.cover && $menu.hidden && i < 0 && $quitBox.hidden && (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space' || a === 'fire')) return; // 蓋絵では、選んでから決定したときだけ
    if (T.cover && $menu.hidden && $quitBox.hidden && i >= 0 && e.code !== 'Enter' && e.code !== 'Space' && a !== 'fire') { if (e.code === 'Escape' || e.code === 'Tab' || e.code.startsWith('Arrow') || /^move/.test(a || '')) l[i].blur(); return; } // もう一度動かすと、選ぶのをやめる
    if (e.code === 'Escape') { if (!$resume.hidden) closeResume(); else if (!$menu.hidden) closeMenu(); else if (!$quitBox.hidden) $('tutStay').click(); else $quit.click(); }
    else if (e.code === 'Tab') move(e.shiftKey ? -1 : 1);
    else if (a === 'moveLeft' || a === 'moveUp' || e.code === 'ArrowLeft' || e.code === 'ArrowUp') move(-1);
    else if (a === 'moveRight' || a === 'moveDown' || e.code === 'ArrowRight' || e.code === 'ArrowDown') move(1);
    else if (e.code === 'Enter' || e.code === 'Space' || a === 'fire') { if (i >= 0) l[i].click(); else if ($menu.hidden && $quitBox.hidden) home(); }
  }, true);
  window.addEventListener('keyup', e => { if (held.delete(e.code)) e.preventDefault(); }, true);
  // コントローラーの処理（js/ui）が、会話・メニューの操作先として読む
  const layer = () => { if (!open()) return null; if (!$resume.hidden) return { key: 'tutResume', el: $resume, start: '#tutCont', back: '#tutResumeBack' }; if (!$menu.hidden) return { key: 'tutMenu', el: $menu, start: '#tutGo', back: '#tutMenuBack' }; if (!$quitBox.hidden) return { key: 'tutAsk', el: $quitBox, start: '#tutStay', back: '#tutStay' }; if (T.cover) return { key: 'tutCover-' + T.cover.no, el: $cover, start: '', back: '' }; const c = T.line && T.line.compare; return { key: c ? 'tut-' + T.line.id : 'tut', el: $box, start: c ? '.tutChoice[aria-pressed=true]' : '#tutNext', back: '#tutQuit' }; };

  /* ===== タイトルの「ゲーム説明」(元の「練習場」「あそびかた」のボタンは、かくすだけで残す) ===== */
  const $menu = el('div'); $menu.id = 'tutMenu'; $menu.hidden = true; $menu.setAttribute('role', 'dialog'); $menu.setAttribute('aria-label', 'ゲーム説明'); {
    const box = el('div', 'tutMenuBox'), item = (id, label, sub, run, cls = 'tc-btn--neon') => { const b = el('button', 'tc-btn tutItem ' + cls); b.id = id; b.append(el('b', '', label)); if (sub) b.append(el('small', '', sub)); b.addEventListener('click', () => { if (ready()) run(); }); return b; };
    const h = el('h2', 'tc-title', 'ゲーム説明');
    box.append(h, item('tutGo', 'チュートリアル', '新人従業員としてTricCracを学んでいこう！', () => { if (readProg()) openResume(); else begin(); }), item('tutHow', 'あそびかた', 'ルールと操作の説明を読む', () => { closeMenu(); T.fromMenu = true; $('tHow').click(); }), item('tutFree', '自由練習場', 'キャラを選んで自由に動かす', () => { closeMenu(); $('tPractice').click(); }), item('tutMenuBack', '← もどる', '', () => closeMenu(), 'tc-btn--back')); $menu.append(box); document.body.append($menu);
  }
  // 途中記録があるときだけ、続きからか最初からかを選ぶ
  const $resume = el('div', 'tutAsk'); $resume.id = 'tutResume'; $resume.hidden = true; $resume.setAttribute('role', 'dialog'); $resume.setAttribute('aria-label', 'チュートリアルの続き'); {
    const p = el('div'), b = (id, label, run) => { const e = el('button', 'tutBtn tutChoice', label); e.id = id; e.addEventListener('click', () => { if (ready()) run(); }); return e; };
    p.append(el('strong', '', '前回の続きがあります'), b('tutCont', '続きから', () => { const o = readProg(); if (o) begin(o.sec, o); else begin(); }), b('tutFresh', '最初から', () => { storeSet(PROG_KEY, undefined); begin(); }), b('tutResumeBack', 'もどる', () => closeResume())); $resume.append(p); $menu.append($resume);
  }
  function openResume() { $resume.hidden = false; $('tutCont').focus({ preventScroll: true }); }
  function closeResume() { $resume.hidden = true; $('tutGo').focus({ preventScroll: true }); }
  function openMenu() { ensureAudio(); preloadArt(); $menu.hidden = false; $resume.hidden = true; $('tutGo').focus({ preventScroll: true }); }
  function closeMenu() { if ($menu.hidden) return; $menu.hidden = $resume.hidden = true; const g = $('tGuide'); if (phase === 'title' && g) g.focus({ preventScroll: true }); }
  { const g = $('tHow').cloneNode(true); g.id = 'tGuide'; for (const n of [...g.childNodes]) if (n.nodeType === 3) n.textContent = 'ゲーム説明'; g.addEventListener('click', openMenu); $('tPractice').before(g); for (const id of ['tPractice', 'tHow']) $(id).style.display = 'none'; }

  window.__tutorial = { T, begin, go, quit, layer, openMenu, closeMenu, pauseExit, readProg, saveProg, unlocked, PROG_KEY, UNLOCK_KEY, DEMOS, RULE, setField, crac, next, advance, pick };
})();
