// tric crac js/game/flow.js — 設定の持ち方(OPTIONS・NORMAL)・試合の開始と片付け(reset・newMatch・beginPlay)(v0.35 の UI スクリプト 4507〜4674 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 6b. 画面とゲーム進行 =====
/* 画面の流れ: title → mode(対戦モード) → select → countdown → play → finish → result
   phase の値: 'title' | 'mode' | 'select' | 'loading' | 'intro' | 'countdown' | 'play' | 'finish' | 'result'(intro: 2026-12-14 ロケ地紹介。js/game/stage_intro.js)
   タイマーは setTimeout を使わず、ループ内の残り時間(cdT)と経過時間(rs.t)で進める。画面を切り替えると reset() で全部捨てる */
let S = null, seed = Date.now() % 100000;
/* ===== v0.12 設定の持ち方 =====
   OPTIONS … 表示・操作・サウンド(通常の対戦とDEBUG対戦で共通)。NORMAL … 通常の対戦の設定(CPUの強さ・試合時間・盤面。人数は対戦モード MATCH_MODES で決める)
   どちらも端末に保存し、次に開いたときに戻す。保存できない開き方でも、そのまま遊べる。
   ゲームルールは標準ルール(RULESET_DEFS.standard)で固定。DEBUG対戦だけ DEBUG.cfg.rules で上書きする。
   RULES は syncRules() で「いまのモード」に合わせて組み立て直す画面用の値(標準ルールの定義は書き換えない) */
// v0.14 通常の対戦の設定は新しいキーに保存する(盤面の値が 'l' / 's' からステージIDに変わったため。v0.12 のキーは読むだけで消さない)
const OPT_KEY = 'tric_crac_options_v012', MATCH_KEY = 'tric_crac_match_v014', MATCH_KEYS_OLD = ['tric_crac_match_v012'];
// 2026-12-29 「ゲームデータの初期化」(js/ui/settings.js)で消すキー。同じ場所(オリジン)のほかのゲームの保存を消さないよう、とりくらのキーだけを名指しで並べる(前方一致・全消去はしない)。
//   新しいキーで保存する機能を足したら、その場所で SAVE_KEYS.push(キー) する(tests/verify_data_reset.py が、ソースの全部のキーと照らし合わせる)
const SAVE_KEYS = [OPT_KEY, MATCH_KEY, ...MATCH_KEYS_OLD];
function eraseSaveData() { try { for (const k of SAVE_KEYS) localStorage.removeItem(k); return SAVE_KEYS.every(k => localStorage.getItem(k) === null); } catch (_) { return false; } }
function storeSet(key, val) { try { if (val === undefined) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val)); return true; } catch (_) { return false; } }
function storeGet(key) { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (_) { return null; } }
// v0.35 廃止した表示設定の固定値(旧 localStorage に別値が残っていても常に固定仕様を適用。コア SET_DEF / OPTION_DEFAULT は無変更)
// v0.38 2-1:BGM・効果音(SE)・ボイスの「あり／なし」も廃止し、常に「あり」。旧保存値が「なし」でも「あり」に移す。
//   消すときは、サウンドタブの個別ミュート(bgmMuted・soundMuted・voiceMuted)か一括ミュートを使う
// 2026-12-20 オプション整理(開発者の指示書):移動操作は A(ドラッグ)、花火の置き方はボタンに固定し、設定の項目をなくした。
//   旧保存値の B・C・tap は読み込み時に A・button へ移す(下の OPTIONS の組み立てで FIXED_OPTIONS が上書きし、次の保存で固定値が書かれる)。ほかの保存値はそのまま
const FIXED_OPTIONS = Object.freeze({ view: 'cam', minimap: 'off', warn: 'blink', sound: 'on', bgm: 'on', voice: 'on', move: 'A', place: 'button' });
const FIXED_OPTION_KEYS = new Set(Object.keys(FIXED_OPTIONS));
const OPTION_KEYS = [...RULE_GROUPS.display, ...RULE_GROUPS.control, ...RULE_GROUPS.sound].filter(k => !FIXED_OPTION_KEYS.has(k));
// 第五弾: 男女アナウンス切替(voiceType)を廃止し、日本語女性アナウンスに一本化(旧保存データの voiceType は無視)
// 2026-12-19 配信コメント欄(試作):表示だけの設定なのでゲームコアの SET_DEF ではなくここに置く(対戦のルール・CPU・検証基盤に影響しない)。
//   保存は既存のオプションと同じ OPT_KEY(tric_crac_options_v012)の chat。初期設定は半透明型(overlay)
const UI_SET_EXTRA = [
  // 2026-12-19 オプションの文言修正で説明文を削除(開発者の指示書)。半透明=盤面の右側に重ねる/コンパクト=盤面の外(操作の近く)
  { key: 'chat', g: 'display', label: '配信コメント欄', def: 'overlay', opts: [['overlay', '半透明★'], ['compact', 'コンパクト'], ['off', '非表示']] },
  // 2026-12-22 Ver.0.2.4 第四弾:CRAC爆発演出の比較試作（花火型=B案／電脳花火型=D案。初期値は花火型）
  { key: 'burstFx', g: 'display', label: '爆発演出', def: 'firework', opts: [['firework', '花火型★'], ['cyber', '電脳花火型']] },
  { key: 'walkMotion', g: 'display', label: '歩行モーション', def: 'on', opts: [['on', '有効★'], ['off', '無効']] }, // 2026-12-27 正式採用(js/render/char_walk.js)
  // 2026-12-20 ボタン配置(指示書「スマホ操作ボタン配置切替」。テスターDの提案):スマホ縦・横の操作ボタンの並び。縦横で共通。
  //   A=現行(花火の上にパリィ、左に固有技) / B=逆くの字(左上に固有技・左下にパリィ、右の中ほどに花火)。PC には出さず、PC の並びも変えない(touchOnly)
  //   2026-12-21 初期設定を A から B へ(指示書「オープニング演出・操作初期値変更」。テスターが新配置を試しやすくするため)。保存値に btnLayout があればそのまま(下の読み込み)
  { key: 'btnLayout', g: 'control', label: 'ボタン配置', def: 'B', touchOnly: true, opts: [['A', 'タイプA'], ['B', 'タイプB★']] },
];
const UI_EXTRA_KEYS = UI_SET_EXTRA.map(d => d.key);
const _savedOpt = storeGet(OPT_KEY);
const OPTIONS = { ...OPTION_DEFAULT, ...pickValid(_savedOpt, OPTION_KEYS), ...FIXED_OPTIONS };
for (const d of UI_SET_EXTRA) OPTIONS[d.key] = d.opts.some(([v]) => v === (_savedOpt && _savedOpt[d.key])) ? _savedOpt[d.key] : d.def; // 選択肢にない保存値は初期設定に戻す
// 2026-12-20 旧保存値の移行:保存に移動操作・花火の置き方の固定値と違う値(B・C・tap)があれば、その 2 つだけを固定値に書き換えて保存し直す(ほかのキーは保存されたまま)
if (_savedOpt && typeof _savedOpt === 'object' && ['move', 'place'].some(k => k in _savedOpt && _savedOpt[k] !== FIXED_OPTIONS[k]))
  storeSet(OPT_KEY, { ..._savedOpt, move: FIXED_OPTIONS.move, place: FIXED_OPTIONS.place });
// 2026-12-20 ボタン配置:#app に padB を付け外しする(見た目は css/05_battle_hud.css の末尾。スマホ縦 hudPortrait・横 hudLand のときだけ効き、PC の hudPc には効かない)
function applyBtnLayout() { const app = document.getElementById('app'); if (app) app.classList.toggle('padB', OPTIONS.btnLayout === 'B'); }
applyBtnLayout();
// 個別ミュート(bgmMuted・soundMuted・voiceMuted・crowdMuted)。初期値は OFF。音量の値は変えない。一括ミュート(muted)とは独立
const MIX_CHANNELS = Object.freeze(['bgm', 'sound', 'voice', 'crowd']);
const MIX_DEFAULT = Object.freeze({ bgmVolume: 100, soundVolume: 100, voiceVolume: 100, crowdVolume: 100, muted: false, bgmMuted: false, soundMuted: false, voiceMuted: false, crowdMuted: false });
function readMix(saved) {
  const mix = { ...MIX_DEFAULT, muted: saved?.muted === true };
  for (const ch of MIX_CHANNELS) mix[ch + 'Muted'] = saved?.[ch + 'Muted'] === true;
  for (const ch of MIX_CHANNELS) {
    const key = ch + 'Volume';
    if (Number.isFinite(saved?.[key])) mix[key] = Math.max(0, Math.min(100, Math.round(saved[key] / 5) * 5));
  }
  return mix;
}
Object.assign(OPTIONS, readMix(_savedOpt));
function saveMix(change) {
  Object.assign(OPTIONS, readMix({ ...OPTIONS, ...change }));
  storageOK = storeSet(OPT_KEY, OPTIONS);
  updateAudioOutputs();
  if (typeof onMixChange === 'function') onMixChange(); // 消音にしたら勝敗ジングルをやめて結果 BGM へ
  if (typeof syncTitleAudioUI === 'function') syncTitleAudioUI(); // タイトルの SOUND ON/OFF と同期
}
// 通常の対戦でプレイヤーが選ぶ項目:対戦の設定のうち、対戦モードが決めない項目(v0.31: CPU難易度・ステージ。試合時間は通常対戦90秒固定のため含めず、旧保存設定の time も読まない)。
// 人数・チーム編成・試合時間は通常対戦の設定に保存しない(自動テスト・計測・DEBUG の時間指定は維持)
const NORMAL_KEYS = RULE_GROUPS.match.filter(k => k !== 'players' && k !== 'team' && k !== 'time' && !MATCH_MODES.some(m => k in m.match));
const NORMAL = (() => { // v0.14 新しいキーが無ければ v0.12 のキーを読み、盤面の古い値をステージIDに直す
  let o = storeGet(MATCH_KEY); for (const k of MATCH_KEYS_OLD) if (!o) o = storeGet(k);
  if (o && typeof o === 'object' && 'map' in o) o = { ...o, map: migrateStage(o.map) };
  return { ...pickKeys(MATCH_DEFAULT, NORMAL_KEYS), ...pickValid(o, NORMAL_KEYS) };
})();
/* CPU-4 通常対戦の CPU の思考:'std'=新標準CPU(試作。既定)、'legacy'=既存の思考(キャラごとの性格)。対戦設定画面の「CPU難易度」の横のボタンで切り替える。
   対戦の設定(MATCH_KEY)とは別のキーに保存する(既存の保存データの形は変えない。キーを消すと既定の新標準に戻る) */
const CPU_BRAIN_KEY = 'tric_crac_cpu_brain_v1', CPU_BRAINS = ['std', 'legacy']; SAVE_KEYS.push(CPU_BRAIN_KEY);
let cpuBrain = CPU_BRAINS.includes(storeGet(CPU_BRAIN_KEY)) ? storeGet(CPU_BRAIN_KEY) : 'std';
function setCpuBrain(v) { if (!CPU_BRAINS.includes(v)) return; cpuBrain = v; storageOK = storeSet(CPU_BRAIN_KEY, v); }
let modeId = MATCH_MODES[0].id; // いま選んでいる対戦モード(キャラ選択・再戦・結果画面からのキャラ選択で引き継ぐ)
let teamFmtSel = '2v2'; // v0.13 チームでバトルの編成。モード選択で選び直すたびに既定(2 VS 2)へ戻す。再戦・キャラ選択へ戻るときは引き継ぐ。保存しない
let storageOK = true; // 直近の保存ができたか(設定画面の表示用)
function setOption(k, v) {
  if (FIXED_OPTION_KEYS.has(k)) { OPTIONS[k] = FIXED_OPTIONS[k]; return; }
  OPTIONS[k] = v; Object.assign(OPTIONS, FIXED_OPTIONS);
  storageOK = storeSet(OPT_KEY, OPTIONS); syncRules();
  if (k === 'btnLayout') applyBtnLayout();
  if (typeof onAudioOptionChange === 'function') onAudioOptionChange(k, v);
  if (typeof syncTitleAudioUI === 'function') syncTitleAudioUI();
}
function setNormal(k, v) { NORMAL[k] = v; storageOK = storeSet(MATCH_KEY, pickKeys(NORMAL, NORMAL_KEYS)); syncRules(); }
function setMode(id, keepTeam = false) {
  const m = modeById(id);
  modeId = m.disabled ? MATCH_MODES[0].id : m.id;
  const cur = modeById(modeId);
  if (cur.teamFormats) {
    if (!keepTeam || !cur.teamFormats.includes(teamFmtSel)) teamFmtSel = cur.teamDefault;
  }
  syncRules();
}
function setTeamFmt(v) { if (modeById(modeId).teamFormats && modeById(modeId).teamFormats.includes(v)) { teamFmtSel = v; syncRules(); } }
function syncRules() {
  const mode = modeById(modeId);
  const opt = { ...OPTIONS, ...FIXED_OPTIONS };
  const normalTeam = mode.teamFormats ? (mode.teamFormats.includes(teamFmtSel) ? teamFmtSel : mode.teamDefault) : 'off';
  const r = DEBUG.on
    ? composeRules('standard', pickKeys(DEBUG.cfg.rules, RULE_GROUPS.match), opt, pickKeys(DEBUG.cfg.rules, RULE_GROUPS.game))
    : composeRules(mode.ruleset, { ...pickKeys(NORMAL, NORMAL_KEYS), ...mode.match, players: 4, team: normalTeam }, opt); // モードの決めた値が優先(通常対戦は常に4人・2v2または個人戦)
  for (const k of Object.keys(RULES)) delete RULES[k];
  Object.assign(RULES, r, {players:4,time:90,team:r.team==='2v2'?'2v2':'off'});
}
// 全員の性能をルールとして上書きする値(ルールセットの perfOverride。標準ルールでは空=各キャラの性能のまま)
// v0.13:DEBUGの被弾停止・無敵の秒数は、性能の上書きではなく原因別のルール(stunEnemy など)で持つ
function activePerfOverride() { return rulesetOf(RULES.ruleset).perfOverride; }
// 被弾ペナルティの短い説明(画面用)。例「敵1.6秒停止+2秒無敵・1秒設置不可」
const PLACE_SHORT = { allow: '設置可', forbid: '設置不可', cancel: '設置で無敵解除' };
function penText(R, causes = PEN_CAUSES) {
  return causes.map(c => { const S = PEN_SUFFIX[c]; const mode = placeModeOf(R['place' + S]), lock = RULESET_DEFS.standard.rules['lock' + S]; return `${{ enemy: '敵', ally: '仲間', self: '自分' }[c]}${R['stun' + S]}秒停止+${R['inv' + S]}秒無敵・${mode === 'forbid' && lock != null ? Math.min(lock, R['inv' + S]) + '秒' : ''}${PLACE_SHORT[mode]}`; }).join(' / ');
}
// 選択肢の表示名(v0.12 では被弾の秒数を入れていた。v0.13 は原因別の項目で秒数を出すので、そのまま)
function optText(d, v, t) { return t; }
let hurryOn = false; // v0.38 残り11秒の HURRY UP! を出したか(TIME OVER! まで出し続ける)
let phase = 'title', cdT = 0, cdShown = 0, endShown = 0, setFrom = 'title', showAll = false; // showAll: 試合終了後に戦場全体を映す
// プレイヤー0〜3のキャラクターID。1対1だけ同じキャラを選べる。3〜4人は全員ちがうキャラ
const selection = ['cherry', 'lemon', 'mushroom', 'ant'];
let cpus = []; // プレイヤー1以降を動かすCPU
const $ = id => document.getElementById(id);
const settingsOpen = () => $('settings').style.display === 'block';
const nPlayers = () => playerCount(RULES);

function releaseInputs() { // 押しっぱなしのキー・指・スティックを解除
  human.fireQ.length=0;human.fireSources.clear();if(S&&S.players[0].fire.held)cancelFire(S.players[0],true);
  human.parryQ = 0;
  human.auxQ.length=0;human.auxSources.clear();human.auxToken=null;
  if(S){const p=S.players[0];p.auxHeld=false;if(p.remote)cancelFire(p,true,p.remote.charge);}
  if (typeof clearAllActionSources === 'function') clearAllActionSources();
  human.keys.clear(); ptrs.clear(); human.stick.active = false; human.stick.vx = human.stick.vy = 0; showStick(false);
  fireBtn.classList.remove('down'); if (typeof skillBtn !== 'undefined') skillBtn.classList.remove('down');
  if (typeof parryBtn !== 'undefined') parryBtn.classList.remove('down');
}
// 3〜4人でキャラが重なっていたら、まだ使われていないキャラに置き換える(前の人を優先。キャラ選択UI側の重複禁止は MATCH_SETUP_STATE.ensureNoDuplicates で全モード適用)
function fixSelection() {
  const n = nPlayers(); if (n <= 2) return;
  for (let k = 1; k < n; k++) {
    const before = selection.slice(0, k);
    if (!before.includes(selection[k])) continue;
    const alt = CHARACTERS.map(c => c.id).find(id => !before.includes(id) && !selection.slice(k + 1, n).includes(id));
    if (alt) selection[k] = alt;
  }
}
const barBg = s => s.hatch ? `repeating-linear-gradient(45deg, ${s.main} 0 6px, ${shade(s.main, 0.35)} 6px 9px)` : s.main;
// 塗り割合のゲージ。1対1は [自分][空き][相手](従来どおり)、多人数は [自分][CPU1][CPU2][CPU3][空き]
// v0.13 チーム戦は1対1と同じ形 [あなたのチーム][空き][あいてのチーム]。色はチームの色(TSTYLE。個人戦は STYLE と同じ)
function buildBars(box, n, prefix) {
  box.innerHTML = '';
  for (const k of n === 2 ? [0, 'gap', 1] : [...Array(n).keys(), 'gap']) {
    const d = document.createElement('div');
    if (k === 'gap') d.className = 'gap'; else { d.id = prefix + k; d.style.background = barBg(TSTYLE[k]); d.style.width = '0%'; }
    box.appendChild(d);
  }
}
function applyChars() {
  fixSelection();
  const n = nPlayers(), same = n === 2 && selection[0] === selection[1];
  STYLE = selection.slice(0, n).map((id, k) => makeStyle(id, k === 1 && same));
  const tf = teamFormatOf(RULES); // チーム戦は固定チームカラー、個人戦は各キャラの色
  TSTYLE = tf ? [makeTeamStyle(0), makeTeamStyle(1)] : STYLE;
  const nb = TSTYLE.length;
  $('fanScores').innerHTML = ''; // ファン数の一覧はupdateHUDで構築する。
}
const cpuLevelOf = k => (S.players[k].trait && S.players[k].trait.cpu) || RULES.cpu; // CPU の強さが決まっているキャラ(trait.cpu)だけ、設定によらず固定
function reset(practiceChar = null) {
  if(typeof dismissBattlePause==='function')dismissBattlePause();
  applyChars();
  const n = nPlayers();
  // デバッグ対戦(v0.11):被弾停止・無敵の秒数を全員に同じ値で入れる(ほかの性能は Lv.3 のまま)
  // ルールで全員の性能を上書きするとき(DEBUGの被弾停止・無敵の秒数)だけ、その値を全員に入れる。ほかの性能は各キャラの値(いまは全員 Lv.3)
  const po = activePerfOverride();
  // v0.38 2-2 パッシブ:DEBUG対戦だけ、DEBUG設定のプレイヤーごとの値を渡す。通常の対戦は全員パッシブなし(DEBUG の設定は使わない。正式な割り当ては 2-4)
  const pas = DEBUG.on ? dbgPassivesFor(n) : undefined;
  // 旧DEBUGの引数は互換用。現行の固有技はnewState内でキャラクター設定から割り当てる。
  const sks = DEBUG.on ? dbgSkillsFor(n) : undefined;
  S = practiceChar ? newPracticeState(RULES,++seed,practiceChar) : newState({ ...RULES }, ++seed, selection.slice(0, n), Object.keys(po).length ? Array.from({ length: n }, () => ({ raw: { ...po } })) : undefined, pas, sks);
  $('app').classList.toggle('practicing',!!S.practice);$('practiceBar').hidden=!S.practice;
  if(S.practice){STYLE=S.players.map(p=>makeStyle(p.char,false));TSTYLE=STYLE;}
  const skFill = DEBUG.on ? dbgApplySkillFill(S) : S.players.map(() => false); // DEBUG:開始時から技ゲージ満タン(設定)
  // キャラに cpuStyle(行動パターン名)があればそれを使う。v0.15 キノコ=天真爛漫型。v0.21 チェリー=負けず嫌い型・レモン=大胆挑戦型・アリ=合理達成型。未設定のキャラ=既存CPU
  // デバッグ対戦ではCPUごとに選んだ思考パターンと難易度を使う
  cpus = []; for (let k = 1; k < n && !S.practice; k++) {
    const dc = DEBUG.on ? DEBUG.cfg.cpus[k - 1] : null;
    // CPU-4 通常対戦は「CPUの思考」の設定(cpuBrain)で新標準CPU(試作)か既存の思考(キャラの性格)を選ぶ。DEBUG は思考パターン 'std' が新標準
    cpus.push(dc ? newCPU(k, dc.level, seed, dc.style === 'std' ? { brain: 'std', useInv: !!DEBUG.cfg.useInv } : { style: dc.style === 'legacy' ? undefined : dc.style, useInv: !!DEBUG.cfg.useInv })
      : newCPU(k, cpuLevelOf(k), seed, cpuBrain === 'std' ? { brain: 'std' } : { style: charById(S.players[k].char).cpuStyle }));
  }
  if (DEBUG.on) DEBUG.match = { seed, n, team: S.teamFmt || '', cpus: DEBUG.cfg.cpus.slice(0, n - 1).map(c => ({ ...c })), pen: pickKeys(S.rules, PEN_KEYS),
    preset: penPresetOf(S.rules), useInv: !!DEBUG.cfg.useInv, passives: S.players.map(p => p.passives.join('+')), skills: S.players.map(p => p.skill ? p.skill.id : ''), skFill,
    skFillOps: { me: 0, all: 0 }, skFillN: S.players.map(() => 0) }; // v0.38 2-3A-2 対戦中の「技満」の記録(試合ごと)
  // v0.26 試合の条件(戦績の記録に使う)。DEBUGは上の DEBUG.match と同じもの。通常の対戦は、キャラの思考パターンと設定のCPUの強さ
  MATCH_META = DEBUG.on ? DEBUG.match : { seed, n, team: S.teamFmt || '', pen: pickKeys(S.rules, PEN_KEYS), preset: penPresetOf(S.rules), useInv: false, passives: S.players.map(() => ''), skills: S.players.map(p => p.skill ? p.skill.id : ''), skFill,
    cpus: Array.from({ length: n - 1 }, (_, k) => ({ style: cpuBrain === 'std' ? 'std' : charById(S.players[k + 1].char).cpuStyle || 'legacy', level: cpuLevelOf(k + 1) })) };
  LAST_RECORD = null;
  Object.assign(human, { dir: { x: 0, y: 0 }, path: [], target: null, placeQ: false, skillQ: false, parryQ: 0, stuck: 0 });
  releaseInputs();
  fx.parts = []; fx.floats = []; fx.rings = []; fx.bursts = []; fx.links = []; fx.shake = 0; fx.cdShake.t = 0; fx.cdShake.dur = 0; fx.cdShake.amp = 0; fx.kicks.clear(); shadeArr = null; hideItemUI(); clearSkillFx(); closeSkFillMenu(); // hideItemUI(v0.20) clearSkillFx(v0.38 2-3A-2 カットインを消す)
  resetPlayerDirs(); // v0.34 試合開始時の初期方向は全員正面
  if (typeof stopStageIntro === 'function') stopStageIntro(); // 2026-12-14 ロケ地紹介の環境音・表示・HUD非表示を片付ける
  clearResultFx(); clearCd(); voiceStop(); if (typeof crowdStop === 'function') crowdStop(); cdFx = { num: 0, t: 0, fallback: false }; clearBannerFx(); $('stageTag').className = '';
  shutterClosed = false; $('gauge').classList.remove('slam', 'secret'); $('gShutter').style.transform = 'translateY(-100%)';
  cdT = 0; cdShown = 0; endShown = 0; hurryOn = false; showAll = false;
  peekT = 0; VIEW = targetView = baseView();
  const p0 = S.players[0];
  cam.x = VIEW >= S.N - 0.01 ? 0 : p0.x - VIEW / 2;
  cam.y = VIEW >= S.N - 0.01 ? 0 : p0.y - VIEW / 2;
  layout(); updateHUD();
  if (typeof syncKeyBindingLabels === 'function') syncKeyBindingLabels();
}
let matchLoadSeq = 0;
// 2026-12-20 開発環境だけ(index.html の __tcBoot.minShowMs)、ページを開いてから最初の対戦の読み込み中の画面を最低 5 秒出す(開発者回答:起動と対戦開始の各 1 回だけ。デザインの確認用)。
//   読み込みそのものは待たない(終わったあとに画面の表示だけを残す)。2 回目以降(再戦・やり直し・次の対戦)は待たせない
//   → 2026-12-20 Ver.0.2.0 の指示書で撤廃(minShowMs は常に 0。下の holdMs は 0 になる)
let matchHoldUsed = false;
let matchLoadTimer = null;
const MATCH_PRELOAD_TIMEOUT_MS = 8000;
const MATCH_PRELOAD_CONCURRENCY = 2;

function cancelMatchLoad() {
  matchLoadSeq++;
  if (matchLoadTimer) { clearTimeout(matchLoadTimer); matchLoadTimer = null; }
  document.documentElement.classList.remove('tc-loading');
}
function startMatchCountdown() {
  phase = 'countdown'; cdT = 4; cdShown = 0; showStageTag();
}
function collectMatchPreloadTasks() {
  const tasks = [];
  if (!actx || isLabOpen()) return tasks;
  if (RULES.bgm === 'on') {
    const bu = bgmBattleUrl();
    if (bu) {
      bgmCurUrl = bu;
      const e = bgmCache.get(bu);
      if (!(e && e.buf)) tasks.push(() => audioLoadUrl(bu, true));
    }
  }
  if (typeof voiceIsOn === 'function' && voiceIsOn() && typeof voiceMissingBattleUrls === 'function') {
    const chars = S && S.players ? S.players.map(p => p.char) : [];
    for (const u of voiceMissingBattleUrls(chars)) tasks.push(() => voiceLoadUrl(u));
  }
  if (typeof crowdIsOn === 'function' && crowdIsOn() && typeof crowdMissingUrls === 'function') {
    for (const u of crowdMissingUrls()) tasks.push(() => crowdLoadUrl(u));
  }
  if (typeof seUiIsOn === 'function' && seUiIsOn() && ASSETS.se && ASSETS.se.burst && typeof seLoadSample === 'function') {
    const be = typeof seSampleCache !== 'undefined' && seSampleCache.get(ASSETS.se.burst);
    if (!(be && be.buf)) tasks.push(() => seLoadSample(ASSETS.se.burst));
  }
  if (typeof stageIntroPreloadTasks === 'function') tasks.push(...stageIntroPreloadTasks()); // 2026-12-14 ロケ地紹介の音声・環境音(紹介する試合だけ)
  return tasks;
}
function runTasksLimited(tasks, limit, isCancelled) {
  let idx = 0;
  const worker = async () => {
    while (idx < tasks.length) {
      if (isCancelled()) return;
      const fn = tasks[idx++];
      try { await fn(); } catch (_) {}
    }
  };
  const n = Math.max(1, Math.min(limit, tasks.length));
  return Promise.all(Array.from({ length: n }, () => worker()));
}
// 新しい試合: 今回使う対戦BGM1曲・歓声・対戦用VOICEを既存の読み込み画面(#bootMsg)中に事前デコードしてからカウントダウンへ進む
// 2026-12-14 opts.intro=true(通常対戦の開始だけ)のときは、読み込み後にロケ地紹介(phase 'intro')を挟む。再戦・やり直し・DEBUG対戦は従来どおり
function startAfterMatchLoad() {
  if (typeof introWanted !== 'undefined' && introWanted && S && !S.practice && !DEBUG.on && typeof startStageIntro === 'function') startStageIntro();
  else startMatchCountdown();
}
function newMatch(opts = {}) {
  cancelMatchLoad();
  if (typeof resetLoopGuard === 'function') resetLoopGuard();
  jingleStop(); voiceStop(); if (typeof crowdStop === 'function') crowdStop(); bgmStop(0.15);
  if (!DEBUG.on && typeof drawMatchPicks === 'function') drawMatchPicks(); // 2026-12-15 おまかせ枠だけを毎試合(再戦も)抽選。固定キャラはそのまま
  applyChars(); reset();
  if (typeof introWanted !== 'undefined') introWanted = !!opts.intro && !DEBUG.on; // reset() の後に決める(reset は紹介の予約を取り消す)
  bgmPickNextBattle();
  if (typeof bgmPruneForMatch === 'function') bgmPruneForMatch();
  preloadShutterSe();
  const walkWait = charWalkPrepare(S.players.map(p => p.char)); // 2026-12-27 歩行モーションの画像を読み始める(出るキャラの分だけ)
  const tasks0 = collectMatchPreloadTasks();
  if (tasks0.length) for (const id of walkWait) tasks0.push(() => charWalkLoad(id)); // 読み込み画面を出す試合では、いっしょに待つ(上限は同じ)。出さない試合は待たず、そろうまで静止画
  // 2026-12-20 Ver.0.2.0 ローディング画面:準備の済んだ割合をバー(#bootMsg の --bm-p)に出す(1 つ終わるごとに伸びる)
  const bm = document.getElementById('bootMsg'); let bmDone = 0;
  const bmSet = v => { if (bm) bm.style.setProperty('--bm-p', String(Math.max(0, Math.min(1, v)))); };
  const tasks = tasks0.map(fn => async () => { try { return await fn(); } finally { bmDone++; bmSet(bmDone / tasks0.length); } });
  if (!tasks.length) {
    startAfterMatchLoad();
    return;
  }
  phase = 'loading';
  bmSet(0);
  const mySeq = ++matchLoadSeq;
  document.documentElement.classList.add('tc-loading');
  const holdMs = !matchHoldUsed && window.__tcBoot && __tcBoot.minShowMs > 0 ? __tcBoot.minShowMs : 0, loadAt = Date.now();
  if (holdMs) matchHoldUsed = true;
  let finished = false;
  let myTimer = null;
  const finishLoad = () => {
    if (finished) return;
    finished = true;
    if (myTimer) { clearTimeout(myTimer); if (matchLoadTimer === myTimer) matchLoadTimer = null; myTimer = null; }
    if (mySeq !== matchLoadSeq) return;
    const go = () => {
      if (mySeq !== matchLoadSeq) return;
      if (matchLoadTimer && rest > 0) matchLoadTimer = null;
      document.documentElement.classList.remove('tc-loading');
      if (phase === 'loading') startAfterMatchLoad();
    };
    const rest = holdMs ? loadAt + holdMs - Date.now() : 0;
    if (rest > 0) matchLoadTimer = setTimeout(go, rest); // 開発環境の最初の 1 回だけ:足りない分だけ画面を残す(cancelMatchLoad で取り消せる)
    else go();
  };
  myTimer = setTimeout(finishLoad, MATCH_PRELOAD_TIMEOUT_MS);
  matchLoadTimer = myTimer;
  runTasksLimited(tasks, MATCH_PRELOAD_CONCURRENCY, () => mySeq !== matchLoadSeq || finished).then(finishLoad);
}
// v0.14 試合開始のときにステージ名を出す(カウントダウンの間。おまかせのときは選ばれたステージ)
function showStageTag() { $('stageTag').textContent='';$('stageTag').className=''; }
// カウントダウンが終わった瞬間。開始前にためた「設置・スワイプ・タップ移動」は捨て、押しっぱなしのキーとドラッグ中のスティックは有効のまま
function beginPlay() {
  Object.assign(human, { dir: { x: 0, y: 0 }, path: [], target: null, placeQ: false, skillQ: false, parryQ: 0, stuck: 0 });
  cdFx = { num: 0, t: 0, fallback: false }; fx.cdShake.t = 0; fx.cdShake.dur = 0; fx.cdShake.amp = 0; // v0.33 カウントダウン演出をクリアし START! で暗転解除
  S.started = true; phase = 'play'; triggerBannerFx('start'); voiceCue('go', 'go'); bgmPlay(); // すたーと！画像演出・BGM・START!ボイスは START! から
}
function flashCd(text, kind) { const el = $('cd'); el.className = ''; el.style.fontSize = ''; void el.offsetWidth; el.textContent = text; el.className = kind; fitCd(el); }
// v0.38 レビュー対応:画像が無いときの代替文字(READY!・GO!・TIME OVER! など)が盤面の幅を超えるときだけ、文字を縮めて収める(小さい画面 320×240 など)
const CD_FIT_RATIO = 0.9; // 盤面の幅に対する文字の幅の上限
function fitCd(el) {
  const boardW = $('cv').clientWidth || (typeof W === 'number' ? W : 0);
  if (!el.textContent || !(boardW > 0)) return;
  const sp = document.createElement('span'); sp.textContent = el.textContent; sp.style.whiteSpace = 'nowrap';
  el.textContent = ''; el.appendChild(sp);
  const w = sp.offsetWidth, maxW = boardW * CD_FIT_RATIO; // offsetWidth は拡大縮小の動き(scale)に影響されない
  el.textContent = sp.textContent;
  if (w > maxW) el.style.fontSize = (parseFloat(getComputedStyle(el).fontSize) * maxW / w).toFixed(1) + 'px';
}
function clearCd() { const el = $('cd'); el.className = ''; el.textContent = ''; el.style.fontSize = ''; }
function updatePhase(dt) {
  if (phase === 'intro') { if (typeof updateStageIntro === 'function') updateStageIntro(dt); else startMatchCountdown(); return; }
  if (phase === 'countdown') {
    cdT -= dt;
    const n = Math.ceil(cdT);
    if (cdT <= 0) beginPlay();
    else if (n !== cdShown) { cdShown = n; startCountdownStep(n); voiceCue(n === 4 ? 'ready' : String(n), 'cd'); } // v0.38 ボイスか既存 SE のどちらか
    else if (cdFx.num) cdFx.t += dt;
  } else if (phase === 'play') {
    const n = Math.ceil(S.timeLeft); // 残り10秒から、整数秒が変わるたびに1回だけ表示
    if (n <= 11 && n >= 1 && !hurryOn) { hurryOn = true; voiceCue('hurry_up'); } // v0.38 残り11秒:HURRY UP!(表示は updateHUD。ボイスだけ。対応する既存 SE は無い)
    if (n <= 10 && n >= 1 && n !== endShown) { // 残り10〜4秒は既存 SE、残り3〜1秒はボイス(VOICE OFF なら既存 SE)
      endShown = n; flashCd(String(n), 'end');
      if (n <= 3) voiceCue(String(n), 'tick'); else sfx('tick');
    }
  } else if (phase === 'finish') {
    rs.t += dt; advanceResult();
  }
}

