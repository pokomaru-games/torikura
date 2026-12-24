// tric crac js/game/flow.js — 設定の持ち方(OPTIONS・NORMAL)・試合の開始と片付け(reset・newMatch・beginPlay)(v0.35 の UI スクリプト 4507〜4674 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 6b. 画面とゲーム進行 =====
/* 画面の流れ: title → mode(対戦モード) → select → countdown → play → finish → result
   phase の値: 'title' | 'mode' | 'select' | 'countdown' | 'play' | 'finish' | 'result'
   タイマーは setTimeout を使わず、ループ内の残り時間(cdT)と経過時間(rs.t)で進める。画面を切り替えると reset() で全部捨てる */
let S = null, seed = Date.now() % 100000;
/* ===== v0.12 設定の持ち方 =====
   OPTIONS … 表示・操作・サウンド(通常の対戦とDEBUG対戦で共通)。NORMAL … 通常の対戦の設定(CPUの強さ・試合時間・盤面。人数は対戦モード MATCH_MODES で決める)
   どちらも端末に保存し、次に開いたときに戻す。保存できない開き方でも、そのまま遊べる。
   ゲームルールは標準ルール(RULESET_DEFS.standard)で固定。DEBUG対戦だけ DEBUG.cfg.rules で上書きする。
   RULES は syncRules() で「いまのモード」に合わせて組み立て直す画面用の値(標準ルールの定義は書き換えない) */
// v0.14 通常の対戦の設定は新しいキーに保存する(盤面の値が 'l' / 's' からステージIDに変わったため。v0.12 のキーは読むだけで消さない)
const OPT_KEY = 'tric_crac_options_v012', MATCH_KEY = 'tric_crac_match_v014', MATCH_KEYS_OLD = ['tric_crac_match_v012'];
function storeSet(key, val) { try { if (val === undefined) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(val)); return true; } catch (_) { return false; } }
function storeGet(key) { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (_) { return null; } }
// v0.35 廃止した表示設定の固定値(旧 localStorage に別値が残っていても常に固定仕様を適用。コア SET_DEF / OPTION_DEFAULT は無変更)
// v0.38 2-1:BGM・効果音(SE)・ボイスの「あり／なし」も廃止し、常に「あり」。旧保存値が「なし」でも「あり」に移す。
//   消すときは、サウンドタブの個別ミュート(bgmMuted・soundMuted・voiceMuted)か一括ミュートを使う
const FIXED_OPTIONS = Object.freeze({ view: 'cam', minimap: 'off', warn: 'blink', sound: 'on', bgm: 'on', voice: 'on' });
const FIXED_OPTION_KEYS = new Set(Object.keys(FIXED_OPTIONS));
const OPTION_KEYS = [...RULE_GROUPS.display, ...RULE_GROUPS.control, ...RULE_GROUPS.sound].filter(k => !FIXED_OPTION_KEYS.has(k));
// v0.33 ボイス専用の独立設定(コア SET_DEF には触れず UI 側で管理。既定値は 'on')
// v0.38 2-1 ボイスの「あり／なし」は廃止(FIXED_OPTIONS で常に 'on')
const UI_SET_EXTRA = [
  // v0.38 アナウンスボイスの声(Kenney Voiceover Pack #1)。既定は女性。旧設定(項目なし)から移るときも女性
  { key: 'voiceType', g: 'sound', label: 'アナウンスボイス', opts: [['female', '女性★'], ['male', '男性']] },
];
const UI_EXTRA_KEYS = UI_SET_EXTRA.map(d => d.key);
const VOICE_TYPE_DEFAULT = 'female';
const _savedOpt = storeGet(OPT_KEY);
const OPTIONS = { ...OPTION_DEFAULT, ...pickValid(_savedOpt, OPTION_KEYS), ...FIXED_OPTIONS,
  voiceType: (_savedOpt && (_savedOpt.voiceType === 'female' || _savedOpt.voiceType === 'male')) ? _savedOpt.voiceType : VOICE_TYPE_DEFAULT };
// v0.38 2-1 個別ミュート(bgmMuted・soundMuted・voiceMuted)。初期値は OFF。音量の値は変えない。一括ミュート(muted)とは独立
const MIX_CHANNELS = Object.freeze(['bgm', 'sound', 'voice']);
const MIX_DEFAULT = Object.freeze({ bgmVolume: 100, soundVolume: 100, voiceVolume: 100, muted: false, bgmMuted: false, soundMuted: false, voiceMuted: false });
function readMix(saved) {
  const mix = { ...MIX_DEFAULT, muted: saved?.muted === true };
  for (const ch of MIX_CHANNELS) mix[ch + 'Muted'] = saved?.[ch + 'Muted'] === true;
  for (const key of ['bgmVolume', 'soundVolume', 'voiceVolume']) {
    if (Number.isFinite(saved?.[key])) mix[key] = Math.max(0, Math.min(100, Math.round(saved[key] / 5) * 5));
  }
  return mix;
}
Object.assign(OPTIONS, readMix(_savedOpt));
function saveMix(change) {
  Object.assign(OPTIONS, readMix({ ...OPTIONS, ...change }));
  storageOK = storeSet(OPT_KEY, OPTIONS);
  updateAudioOutputs();
  if (typeof onMixChange === 'function') onMixChange(); // v0.38 2-1 レビュー対応:消音にしたら勝敗ジングルをやめて結果 BGM へ
  if (typeof voicePreloadAll === 'function' && actx) voicePreloadAll(); // v0.38 2-1 ボイスの個別ミュートを解いたら先読み(鳴らせないときは何もしない)
  if (typeof syncTitleAudioUI === 'function') syncTitleAudioUI(); // v0.38 タイトルの SOUND ON/OFF と同期
}
// 通常の対戦でプレイヤーが選ぶ項目:対戦の設定のうち、対戦モードが決めない項目(v0.31: CPU難易度・ステージ。試合時間は通常対戦90秒固定のため含めず、旧保存設定の time も読まない)。
// 人数・チーム編成・試合時間は通常対戦の設定に保存しない(自動テスト・計測・DEBUG の時間指定は維持)
const NORMAL_KEYS = RULE_GROUPS.match.filter(k => k !== 'players' && k !== 'team' && k !== 'time' && !MATCH_MODES.some(m => k in m.match));
const NORMAL = (() => { // v0.14 新しいキーが無ければ v0.12 のキーを読み、盤面の古い値をステージIDに直す
  let o = storeGet(MATCH_KEY); for (const k of MATCH_KEYS_OLD) if (!o) o = storeGet(k);
  if (o && typeof o === 'object' && 'map' in o) o = { ...o, map: migrateStage(o.map) };
  return { ...pickKeys(MATCH_DEFAULT, NORMAL_KEYS), ...pickValid(o, NORMAL_KEYS) };
})();
let modeId = MATCH_MODES[0].id; // いま選んでいる対戦モード(キャラ選択・再戦・結果画面からのキャラ選択で引き継ぐ)
let teamFmtSel = '2v2'; // v0.13 チームでバトルの編成。モード選択で選び直すたびに既定(2 VS 2)へ戻す。再戦・キャラ選択へ戻るときは引き継ぐ。保存しない
let storageOK = true; // 直近の保存ができたか(設定画面の表示用)
function setOption(k, v) {
  if (FIXED_OPTION_KEYS.has(k)) { OPTIONS[k] = FIXED_OPTIONS[k]; return; }
  OPTIONS[k] = v; Object.assign(OPTIONS, FIXED_OPTIONS);
  storageOK = storeSet(OPT_KEY, OPTIONS); syncRules();
  if (typeof onAudioOptionChange === 'function') onAudioOptionChange(k, v);
  if (typeof syncTitleAudioUI === 'function') syncTitleAudioUI();
}
function setNormal(k, v) { NORMAL[k] = v; storageOK = storeSet(MATCH_KEY, pickKeys(NORMAL, NORMAL_KEYS)); syncRules(); }
function setMode(id, keepTeam = false) { const m = modeById(id); modeId = m.id; if (m.teamFormats && !keepTeam) teamFmtSel = m.teamDefault; syncRules(); }
function setTeamFmt(v) { if (modeById(modeId).teamFormats && modeById(modeId).teamFormats.includes(v)) { teamFmtSel = v; syncRules(); } }
function syncRules() {
  const mode = modeById(modeId);
  const opt = { ...OPTIONS, ...FIXED_OPTIONS };
  const r = DEBUG.on
    ? composeRules('standard', pickKeys(DEBUG.cfg.rules, RULE_GROUPS.match), opt, pickKeys(DEBUG.cfg.rules, RULE_GROUPS.game))
    : composeRules(mode.ruleset, { ...pickKeys(NORMAL, NORMAL_KEYS), ...mode.match, team: mode.teamFormats ? teamFmtSel : 'off' }, opt); // モードの決めた値が優先
  for (const k of Object.keys(RULES)) delete RULES[k];
  Object.assign(RULES, r);
}
// 全員の性能をルールとして上書きする値(ルールセットの perfOverride。標準ルールでは空=各キャラの性能のまま)
// v0.13:DEBUGの被弾停止・無敵の秒数は、性能の上書きではなく原因別のルール(stunEnemy など)で持つ
function activePerfOverride() { return rulesetOf(RULES.ruleset).perfOverride; }
// 被弾ペナルティの短い説明(画面用)。例「敵1.6秒停止+2秒無敵・設置不可」
const PLACE_SHORT = { allow: '設置可', forbid: '設置不可', cancel: '設置で無敵解除' };
function penText(R, causes = PEN_CAUSES) {
  return causes.map(c => { const S = PEN_SUFFIX[c]; return `${{ enemy: '敵', ally: '仲間', self: '自分' }[c]}${R['stun' + S]}秒停止+${R['inv' + S]}秒無敵・${PLACE_SHORT[placeModeOf(R['place' + S])]}`; }).join(' / ');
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
  human.keys.clear(); ptrs.clear(); human.stick.active = false; human.stick.vx = human.stick.vy = 0; showStick(false);
  fireBtn.classList.remove('down'); if (typeof skillBtn !== 'undefined') skillBtn.classList.remove('down');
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
  const tf = teamFormatOf(RULES); // v0.13 チームの色=リーダーのキャラの色(リーダーが変わると変わる)
  TSTYLE = tf ? [STYLE[0], STYLE[tf.sizes[0]]] : STYLE;
  const nb = TSTYLE.length;
  buildBars($('gBars'), nb, 'gS');
  $('gQ').textContent = ''; // v0.38 シャッターの文字(1対1・チーム戦の「? VS ?」、4人戦の「? 順位はヒミツ ?」)は廃止し、全形式で空欄にそろえる(残り11秒から HURRY UP! を出す)
}
function reset() {
  applyChars();
  const n = nPlayers();
  // デバッグ対戦(v0.11):被弾停止・無敵の秒数を全員に同じ値で入れる(ほかの性能は Lv.3 のまま)
  // ルールで全員の性能を上書きするとき(DEBUGの被弾停止・無敵の秒数)だけ、その値を全員に入れる。ほかの性能は各キャラの値(いまは全員 Lv.3)
  const po = activePerfOverride();
  // v0.38 2-2 パッシブ:DEBUG対戦だけ、DEBUG設定のプレイヤーごとの値を渡す。通常の対戦は全員パッシブなし(DEBUG の設定は使わない。正式な割り当ては 2-4)
  const pas = DEBUG.on ? dbgPassivesFor(n) : undefined;
  // v0.38 2-3A-2 技:パッシブと同じく DEBUG対戦だけ渡す(通常の対戦は全員技なし。正式な割り当ては 2-4)
  const sks = DEBUG.on ? dbgSkillsFor(n) : undefined;
  S = newState({ ...RULES }, ++seed, selection.slice(0, n), Object.keys(po).length ? Array.from({ length: n }, () => ({ raw: { ...po } })) : undefined, pas, sks);
  const skFill = DEBUG.on ? dbgApplySkillFill(S) : S.players.map(() => false); // DEBUG:開始時から技ゲージ満タン(設定)
  // キャラに cpuStyle(行動パターン名)があればそれを使う。v0.15 キノコ=天真爛漫型。v0.21 チェリー=負けず嫌い型・レモン=大胆挑戦型・アリ=合理達成型。未設定のキャラ=既存CPU
  // デバッグ対戦ではCPUごとに選んだ思考パターンと難易度を使う
  cpus = []; for (let k = 1; k < n; k++) {
    const dc = DEBUG.on ? DEBUG.cfg.cpus[k - 1] : null;
    cpus.push(dc ? new CPU(k, dc.level, seed, { style: dc.style === 'legacy' ? undefined : dc.style, useInv: !!DEBUG.cfg.useInv })
      : new CPU(k, RULES.cpu, seed, { style: charById(S.players[k].char).cpuStyle }));
  }
  if (DEBUG.on) DEBUG.match = { seed, n, team: S.teamFmt || '', cpus: DEBUG.cfg.cpus.slice(0, n - 1).map(c => ({ ...c })), pen: pickKeys(S.rules, PEN_KEYS),
    preset: penPresetOf(S.rules), useInv: !!DEBUG.cfg.useInv, passives: S.players.map(p => p.passives.join('+')), skills: S.players.map(p => p.skill ? p.skill.id : ''), skFill,
    skFillOps: { me: 0, all: 0 }, skFillN: S.players.map(() => 0) }; // v0.38 2-3A-2 対戦中の「技満」の記録(試合ごと)
  // v0.26 試合の条件(戦績の記録に使う)。DEBUGは上の DEBUG.match と同じもの。通常の対戦は、キャラの思考パターンと設定のCPUの強さ
  MATCH_META = DEBUG.on ? DEBUG.match : { seed, n, team: S.teamFmt || '', pen: pickKeys(S.rules, PEN_KEYS), preset: penPresetOf(S.rules), useInv: false, passives: S.players.map(() => ''), skills: S.players.map(() => ''), skFill,
    cpus: Array.from({ length: n - 1 }, (_, k) => ({ style: charById(S.players[k + 1].char).cpuStyle || 'legacy', level: RULES.cpu })) };
  LAST_RECORD = null;
  Object.assign(human, { dir: { x: 0, y: 0 }, path: [], target: null, placeQ: false, skillQ: false, stuck: 0 });
  releaseInputs();
  fx.parts = []; fx.floats = []; fx.rings = []; fx.links = []; fx.shake = 0; fx.cdShake.t = 0; fx.cdShake.dur = 0; fx.cdShake.amp = 0; fx.kicks.clear(); shadeArr = null; hideItemUI(); clearSkillFx(); closeSkFillMenu(); // hideItemUI(v0.20) clearSkillFx(v0.38 2-3A-2 カットインを消す)
  resetPlayerDirs(); // v0.34 試合開始時の初期方向は全員正面
  clearResultFx(); clearCd(); voiceStop(); cdFx = { num: 0, t: 0, fallback: false }; clearBannerFx(); $('stageTag').className = '';
  shutterClosed = false; $('gauge').classList.remove('slam', 'secret', 'hurry'); $('gShutter').style.transform = 'translateY(-100%)';
  cdT = 0; cdShown = 0; endShown = 0; hurryOn = false; showAll = false;
  peekT = 0; VIEW = targetView = baseView();
  const p0 = S.players[0]; cam.x = Math.max(0, Math.min(S.N - VIEW, p0.x - VIEW / 2)); cam.y = Math.max(0, Math.min(S.N - VIEW, p0.y - VIEW / 2));
  layout(); updateHUD();
}
// 新しい試合:盤面を作り直して開始カウントダウンから(再戦・設定を閉じたとき・↻も同じ)。v0.38 READY!(4)・3・2・1 の4秒(1秒ずつ)
function newMatch() { if (typeof resetLoopGuard === 'function') resetLoopGuard(); jingleStop(); voiceStop(); bgmStop(0.15); applyChars(); reset(); phase = 'countdown'; cdT = 4; cdShown = 0; showStageTag(); bgmPickNextBattle(); bgmPreload(); voicePreloadAll(); preloadShutterSe(); } // v0.24/v0.32/v0.33 カウントダウン中は無音・次試合の対戦BGM/ボイス/シャッターSEを先読み
// v0.14 試合開始のときにステージ名を出す(カウントダウンの間。おまかせのときは選ばれたステージ)
function showStageTag() {
  const el = $('stageTag'), m = MAPS[S.stageId]; el.className = ''; void el.offsetWidth;
  el.innerHTML = `<span>${RULES.map === STAGE_RANDOM ? 'おまかせ:' : ''}${m ? m.name : S.stageId}</span>`; el.className = 'show';
}
// カウントダウンが終わった瞬間。開始前にためた「設置・スワイプ・タップ移動」は捨て、押しっぱなしのキーとドラッグ中のスティックは有効のまま
function beginPlay() {
  Object.assign(human, { dir: { x: 0, y: 0 }, path: [], target: null, placeQ: false, skillQ: false, stuck: 0 });
  cdFx = { num: 0, t: 0, fallback: false }; fx.cdShake.t = 0; fx.cdShake.dur = 0; fx.cdShake.amp = 0; // v0.33 カウントダウン演出をクリアし START! で暗転解除
  S.started = true; phase = 'play'; triggerBannerFx('start'); voiceCue('go', 'go'); bgmPlay(); // v0.38 GO!(ボイスか既存 SE のどちらか) // v0.24/v0.33 すたーと！画像演出・BGM・START!ボイスは START! から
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

