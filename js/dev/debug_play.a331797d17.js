// tric crac js/dev/debug_play.js — DEBUG対戦・試合の記録(v0.35 の UI スクリプト 7549〜7805 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 6d. 人間試遊用のデバッグ対戦(v0.11) =====
/* タイトル右下の DEBUG から開く。通常の対戦とは別の設定(DEBUG.cfg)を持ち、端末に別のキーで保存する。
   対戦中だけ RULES と selection をデバッグ設定に差し替え、メニューの画面に戻るときに通常の設定へ戻す(enterDebug / exitDebug)。
   ゲームの処理(newState / step / CPU)は通常の対戦・自動検証と同じものを使う */
// v0.25 追加修正:DEBUG ボタンは URL の末尾に #debug を付けたときだけタイトルに出す(ふだんは出さない)。#lab の検証画面はこれまでどおり
const showDebugBtn = () => location.hash === '#debug';
window.addEventListener('hashchange', () => { $('tDebug').style.display = showDebugBtn() ? '' : 'none'; });
// 保存のキー。v0.14 のキーが無ければ v0.13 → v0.12 → v0.11 の順に設定と記録を読んで引き継ぐ(古いキーは消さないので、古い版もそのまま使える)
const DBG_KEY = 'tric_crac_debug_v014', DBG_HIST_KEY = 'tric_crac_debug_hist_v014', DBG_HIST_MAX = 2000; // 記録は最大2000行(1試合=人数分の行)
const DBG_KEYS_OLD = ['tric_crac_debug_v013', 'tric_crac_debug_v012', 'tric_crac_debug_v011'], DBG_HIST_KEYS_OLD = ['tric_crac_debug_hist_v013', 'tric_crac_debug_hist_v012', 'tric_crac_debug_hist_v011'];
const DBG_PATTERNS = ['legacy', 'cautious', 'territory', 'balance', 'invader', 'harass', 'chain', 'reckless', 'innocent', 'bold', 'unyielding', 'rational']; // v0.21 キャラの性格3つ
const DBG_COMPARE = ['legacyT15', 'legacyT2', 'legacyT3']; // 既存CPUの見直し案(比較用)
const DBG_LEVELS = [['weak', 'EASY'], ['normal', 'NORMAL'], ['strong', 'HARD'], ['master', 'MASTER']];
const DBG_RULE_KEYS = [...RULE_GROUPS.match.filter(k => k !== 'cpu'), ...RULE_GROUPS.game]; // デバッグ設定が持つルール(人数・試合時間・盤面と詳細ルール。v0.13 は被弾ペナルティ9項目を含む)
// v0.38 2-2 パッシブ(参加者ごと。'none'=パッシブなし)。DEBUG対戦だけで使い、通常の対戦には渡さない(全員パッシブなし。正式な割り当ては 2-4)
const DBG_PASSIVES = ['none', ...PASSIVE_IDS];
const passiveLabel = v => !v || v === 'none' ? 'なし' : String(v).split('+').map(id => isPassiveId(id) ? `${id} ${PASSIVES[id].name}` : id).join('・');
const dbgPassivesFor = n => DEBUG.cfg.passives.slice(0, n).map(v => v === 'none' ? null : v); // newState に渡す形
// v0.38 2-3A-2 技(参加者ごと。'none'=技なし)。パッシブと同じく DEBUG対戦だけで使う。skillFull:開始時から満タン('off'・'me'=あなた・'all'=全員)
const DBG_SKILLS = ['none', ...SKILL_IDS], DBG_SKILL_FULL = [['off', 'しない'], ['me', 'あなただけ'], ['all', '全員']];
const skillLabel = v => !v || v === 'none' ? 'なし' : isSkillId(v) ? `${v} ${SKILLS[v].name}` : String(v); // v0.38 2-3B 表に自分で持つ ID だけ(toString などは名前を引かない)
const dbgSkillsFor = n => DEBUG.cfg.skills.slice(0, n).map(v => v === 'none' ? null : v);
// 開始時の満タン:設定(skillFull)。満たした人を返す(決定 9.19。対戦途中の満タンは別の操作として提案中)
/* v0.38 2-3A-2 DEBUG対戦中の技ゲージ満タン(報告書 第6章 案A。開発者が採用)。
   DEBUG対戦の試合中(phase 'play'。カウントダウン・結果を除く)で技を持つ人がいるときだけ、HUD の ↻ の左に「技満」を出す。押すと「あなた/全員/閉じる」。
   試合は止めず・やり直さず、選んだ人(技を持つ人だけ)の pl.skill.gauge を満たす(fillSkillGauge)。通常の対戦では出さず、押しても何もしない。
   記録:DEBUG.match.skFillOps(操作の回数 { me, all })と skFillN[プレイヤー](満たされた回数)。戦績の行と CSV に出す */
const skFillOn = () => !!(DEBUG.on && S && phase === 'play' && !S.ended && DEBUG.match && S.players.some(p => p.skill)); // 試合中だけ(開始前のカウントダウン・結果では出さない)
function closeSkFillMenu() { const m = $('skFillMenu'), b = $('btnSkFill'); if (m) m.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); }
function updateSkFillUI(inRes) {
  const b = $('btnSkFill'); if (!b) return;
  const on = !inRes && skFillOn();
  if (b.hidden === on) b.hidden = !on;
  if (!on) { closeSkFillMenu(); return; }
  const m = $('skFillMenu'); if (!m.hidden) m.querySelector('[data-v="me"]').disabled = !S.players[0].skill;
}
function dbgFillNow(v) {
  if (!skFillOn() || (v !== 'me' && v !== 'all')) return 0;
  const targets = S.players.filter(p => p.skill && (v === 'all' || p.id === 0));
  if (!targets.length) return 0;
  const M = DEBUG.match; M.skFillOps = M.skFillOps || { me: 0, all: 0 }; M.skFillN = M.skFillN || S.players.map(() => 0);
  M.skFillOps[v]++; for (const p of targets) { fillSkillGauge(p); M.skFillN[p.id]++; }
  return targets.length;
}
$('btnSkFill').onclick = e => {
  const b = e.currentTarget, byKey = e.detail === 0; // detail 0:キー(Enter・Space)で押した
  b.blur(); // マウス・タッチで押したあとにフォーカスを残さない(次の Space・Enter は花火など盤面の操作)
  if (!skFillOn()) return;
  const m = $('skFillMenu'), open = m.hidden; m.hidden = !open; b.setAttribute('aria-expanded', String(open));
  if (open) {
    const me = m.querySelector('[data-v="me"]'); me.disabled = !S.players[0].skill;
    if (byKey) (me.disabled ? m.querySelector('[data-v="all"]') : me).focus(); // キーで開いたら選択肢へ(Tab で移れる)
  }
};
$('skFillMenu').onclick = e => {
  const t = e.target.closest('button'); if (!t) return; t.blur(); // 選んだら閉じてフォーカスを外す(Space で花火・V で技に戻る)
  if (t.dataset.v !== 'close') dbgFillNow(t.dataset.v);
  closeSkFillMenu();
};
function dbgApplySkillFill(st) {
  const m = DEBUG.cfg.skillFull;
  return st.players.map(p => { const on = !!p.skill && (m === 'all' || (m === 'me' && p.id === 0)); if (on) fillSkillGauge(p); return on; });
}
const dbgStyleLabel = s => s === 'legacy' ? '既存CPU' : CPU_STYLES[s] ? CPU_STYLES[s].label : s;
const dbgLevelLabel = l => (DBG_LEVELS.find(o => o[0] === l) || [, l])[1];
// 初期値=新しい標準ルール(「デバッグ設定を初期化」もここに戻る)
function dbgDefault() {
  return { rules: { ...pickKeys({ ...MATCH_DEFAULT, ...rulesetOf('standard').rules }, DBG_RULE_KEYS) }, chars: ['cherry', 'lemon', 'mushroom', 'ant'],
    cpus: [0, 1, 2].map(() => ({ style: 'legacy', level: 'normal' })), useInv: false, passives: ['none', 'none', 'none', 'none'], // v0.38 2-2 passives:プレイヤー1〜4
    skills: ['none', 'none', 'none', 'none'], skillFull: 'off' }; // v0.38 2-3A-2
}
// 保存した値を読み、範囲外・未知の値は初期値に戻す(古い版や手で書き換えた値で壊れないように)
function dbgSanitize(o) {
  const d = dbgDefault(); if (!o || typeof o !== 'object') return d;
  const r = { ...d.rules, ...pickValid(o.rules && 'map' in o.rules ? { ...o.rules, map: migrateStage(o.rules.map) } : o.rules, DBG_RULE_KEYS) }; // v0.14 盤面の 'l' / 's' はステージIDに直す // v0.11 の設定にあった表示・操作・サウンドは、共通のオプションに移ったので読まない
  // v0.12・v0.11 の設定(全員共通の停止秒 stun・無敵秒 inv・無敵中の設置 rules.invPlace)は、3つの原因すべてに引き継ぐ
  if (!PEN_KEYS.some(k => o.rules && o.rules[k] !== undefined) && (o.stun !== undefined || o.inv !== undefined || (o.rules && o.rules.invPlace))) {
    for (const c of PEN_CAUSES) {
      const S = PEN_SUFFIX[c], old = pickValid({ ['stun' + S]: o.stun, ['inv' + S]: o.inv, ['place' + S]: (o.rules && o.rules.invPlace) || 'allow' }, ['stun' + S, 'inv' + S, 'place' + S]);
      Object.assign(r, old);
    }
  }
  const ids = CHARACTERS.map(c => c.id), chars = d.chars.map((c, k) => o.chars && ids.includes(o.chars[k]) ? o.chars[k] : c);
  const okStyle = s => s === 'legacy' || !!CPU_STYLES[s], okLv = l => !!LEVELS[l];
  const cpus = d.cpus.map((c, k) => { const x = o.cpus && o.cpus[k] || {}; return { style: okStyle(x.style) ? x.style : c.style, level: okLv(x.level) ? x.level : c.level }; });
  const passives = d.passives.map((v, k) => o.passives && DBG_PASSIVES.includes(o.passives[k]) ? o.passives[k] : v); // v0.38 2-2 知らない値・無い値は「なし」
  const skills = d.skills.map((v, k) => o.skills && DBG_SKILLS.includes(o.skills[k]) ? o.skills[k] : v); // v0.38 2-3A-2 知らない値・無い値は「なし」
  const skillFull = DBG_SKILL_FULL.some(x => x[0] === o.skillFull) ? o.skillFull : d.skillFull;
  return { rules: r, chars, cpus, useInv: !!o.useInv, passives, skills, skillFull };
}
// 端末への保存(使えない開き方では保存しないで続ける)
const dbgStore = storeSet, dbgLoad = storeGet;
const DEBUG = (() => {
  const firstOf = keys => { for (const k of keys) { const v = dbgLoad(k); if (v) return { k, v }; } return null; };
  const c = firstOf([DBG_KEY, ...DBG_KEYS_OLD]), h = firstOf([DBG_HIST_KEY, ...DBG_HIST_KEYS_OLD]);
  return { on: false, cfg: dbgSanitize(c && c.v), restored: !!c, migrated: c && c.k !== DBG_KEY ? c.k.slice(-4).replace('v0', 'v0.') : '', backup: null, match: null, lastRows: null,
    hist: h && Array.isArray(h.v) ? h.v : [], saveOK: true };
})();
function dbgSave() { DEBUG.saveOK = dbgStore(DBG_KEY, DEBUG.cfg); }
// 3〜4人では全員ちがうキャラにする(前の人を優先し、重なった人は空いているキャラへ)
function dbgFixChars() {
  const n = playerCount(DEBUG.cfg.rules), ch = DEBUG.cfg.chars; if (n <= 2) return;
  for (let k = 1; k < n; k++) { const before = ch.slice(0, k); if (before.includes(ch[k])) ch[k] = CHARACTERS.map(c => c.id).find(id => !before.includes(id) && !ch.slice(k + 1, n).includes(id)); }
}
// v0.12:ルールは syncRules() で組み立て直す(DEBUGの詳細ルール+共通のオプション)。キャラの選択だけ一時的に差し替える
function enterDebug() {
  dbgFixChars();
  DEBUG.backup = { sel: selection.slice() };
  DEBUG.cfg.chars.forEach((c, k) => { selection[k] = c; });
  DEBUG.on = true; syncRules();
}
function exitDebug() {
  if (!DEBUG.on) return;
  DEBUG.cfg.chars = selection.slice(); dbgSave();
  DEBUG.backup.sel.forEach((c, k) => { selection[k] = c; });
  DEBUG.on = false; DEBUG.backup = null; syncRules();
}
/* v0.26 試合の記録(通常の対戦とDEBUGで共通の作り方)
   { version:ゲームの版, debug:DEBUG対戦か, when:日時, seed:乱数の種, players:人数, teamFmt:チーム戦の形式, stageId, mapSel:ステージの選び方, time:試合時間,
     preset:被弾ペナルティ, rows:[1人1行の詳細戦績(DEBUGのCSVと同じ項目)] }
   通常の対戦では LAST_RECORD に持つだけ(画面に出さない・保存しない・送らない)。将来CSVや送信を足すときはこれを使う */
let MATCH_META = null, LAST_RECORD = null;
const recordWhen = () => { const d = new Date(), pad = x => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
function matchRows(st, M, when, no) {
  const n = st.players.length;
  return st.players.map((p, id) => {
    const c = id > 0 ? M.cpus[id - 1] : null;
    return { no, when, appVer: APP_VERSION, relVer: RELEASE_VERSION, seed: M.seed, players: n, map: st.stageId, mapSel: st.rules.map, time: st.rules.time, ...M.pen, preset: M.preset, useInv: M.useInv,
      id, who: id === 0 ? '人間' : n === 2 ? 'CPU' : 'CPU' + id, human: id === 0, char: charDisplayName(p.char),
      style: c ? dbgStyleLabel(c.style) : '', styleKey: c ? c.style : '', level: c ? dbgLevelLabel(c.level) : '', ...playerStats(st, id),
      skFill: M.skFill && M.skFill[id] ? 1 : 0, // v0.38 2-3A-2 開始時に技ゲージを満たしたか(DEBUG)
      skFillN: M.skFillN ? M.skFillN[id] || 0 : 0, skFillMe: M.skFillOps ? M.skFillOps.me : 0, skFillAll: M.skFillOps ? M.skFillOps.all : 0 }; // 対戦中の「技満」:満たされた回数(人ごと)・操作の回数(試合ごと)
  });
}
function buildMatchRecord(st) {
  const M = MATCH_META, when = recordWhen();
  return { version: APP_VERSION, releaseVersion: RELEASE_VERSION, debug: !!DEBUG.on, when, seed: M.seed, players: st.players.length, teamFmt: st.teamFmt || '', stageId: st.stageId, mapSel: st.rules.map,
    time: st.rules.time, preset: M.preset, rows: matchRows(st, M, when, null) };
}
// 試合終了時(DEBUG):詳細戦績を確定し、記録(CSV用)に足す。行は共通の記録(rec.rows)に試合番号を付けたもの
function dbgRecord(st, rec) {
  const no = (DEBUG.hist.length ? Math.max(...DEBUG.hist.map(r => r.no || 0)) : 0) + 1;
  DEBUG.lastRows = rec.rows.map(r => ({ ...r, no }));
  DEBUG.hist.push(...DEBUG.lastRows);
  if (DEBUG.hist.length > DBG_HIST_MAX) DEBUG.hist.splice(0, DEBUG.hist.length - DBG_HIST_MAX);
  dbgStore(DBG_HIST_KEY, DEBUG.hist);
}
// f1 / f2(小数の表示)は性能検証画面の節で定義したものを使う
// 詳細戦績の項目 [見出し, 値を作る関数, CPUだけの項目か]
const DBG_ITEMS = [
  ['チーム', r => `${r.team === 0 ? 'あなたのチーム' : 'あいてのチーム'}${r.leader ? '(リーダー)' : ''}`, false, 'team'],
  ['チームの結果', r => ({ 勝: '勝ち', 負: '負け', 分: '引き分け' })[r.t_result] || '―', false, 'team'],
  ['チームのマス数・占有率', r => `${r.t_cells}(${f1(r.t_share)}%)`, false, 'team'],
  ['キャラクター', r => r.char], ['パッシブ', r => passiveLabel(r.passive)], ['技', r => skillLabel(r.skill), false, 'skill'], ['操作', r => r.who], ['思考パターン', r => r.human ? '―' : r.style], ['難易度', r => r.human ? '―' : r.level],
  ['最終順位', r => `${r.rank}位`], ['最終陣地占有率', r => `${f1(r.share)}%`], ['花火設置回数', r => r.placed],
  ['花火の平均設置間隔', r => r.gapN ? `${f1(r.gap)}秒` : '―'], ['最大同時設置数', r => r.maxConc], ['連鎖起点回数', r => r.chainStart],
  ['自爆回数', r => r.selfHit], ['敵の花火による被弾回数', r => r.hitTaken], ['敵を被弾させた回数', r => r.hitDealt],
  ['仲間の花火による被弾回数', r => r.allyHitTaken ?? 0, false, 'team'], ['仲間を被弾させた回数', r => r.allyHitDealt ?? 0, false, 'team'],
  ['累計行動不能時間', r => `${f1(r.stunT)}秒`],
  ['停止時間(敵/仲間/自分)', r => `${f1(r.stunEnemyT ?? 0)}/${f1(r.stunAllyT ?? 0)}/${f1(r.stunSelfT ?? 0)}秒`],
  ['花火設置禁止の時間', r => `${f1(r.lockT ?? 0)}秒`], ['設置禁止で置けなかった回数', r => r.denyInv], ['無敵中に置いた回数', r => r.invPlace],
  ['歩行による塗装マス数', r => r.walkPaint], ['花火による塗装マス数', r => r.burstPaint],
  ['敵陣の塗り替えマス数', r => r.repaint], ['無敵時間中の陣地獲得数', r => r.invGain],
  ['置いて無敵が切れた回数', r => r.invCancel, false, 'cancel'],
  ['チーム:設置・自爆・敵を被弾させた・敵から被弾', r => `${r.t_placed}・${r.t_selfHit}・${r.t_enemyHitDealt}・${r.t_enemyHitTaken}`, false, 'team'],
  ['チーム:同士討ち(仲間を被弾させた合計)', r => r.t_friendly, false, 'team'],
  ['チーム:停止・設置禁止の時間', r => `${f1(r.t_stunT)}秒・${f1(r.t_lockT)}秒`, false, 'team'],
  ['チーム:歩行・花火・塗り替えマス数', r => `${r.t_walkPaint}・${r.t_burstPaint}・${r.t_repaint}`, false, 'team'],
  ['技:発動(成功/失敗)', r => r.skill ? `${r.skUse ?? 0}(${r.skOk ?? 0}/${r.skFail ?? 0})` : '―', false, 'skill'], // v0.38 2-3A-2
  ['技:ゲージの増加・消費', r => r.skill ? `${r.skGain ?? 0}・${r.skSpent ?? 0}${r.skFill ? '(開始時満タン)' : ''}` : '―', false, 'skill'],
  ['技:対戦中に満タンにされた回数(技満)', r => r.skill ? (r.skFillN ?? 0) : '―', false, 'skill'],
  ['技満の操作(あなた・全員。試合ごと)', r => `${r.skFillMe ?? 0}・${r.skFillAll ?? 0}`, false, 'skill'],
  ['技:テレポートで移った回数', r => r.skWarp ?? 0, false, 's01'],
  ['技:直線ペイントの塗り(波を出したマス・色が変わったマス・うち塗り替え)', r => r.skill === 'S02' ? `${r.skCells ?? 0}・${r.skPaint ?? 0}・${r.skRepaint ?? 0}` : '―', false, 's02'], // v0.38 2-3B 花火の塗りとは別に数える
  ['技:一斉起爆で予約した花火の数', r => r.skill === 'S03' ? (r.skDet ?? 0) : '―', false, 's03'], // v0.38 2-3C
  ['花火の塗りのうち、技が起こした爆発の分(ゲージは増えない)', r => r.skBurstPaint ?? 0, false, 'skb'],
  ['技:S04 の塗り(対象のマス〔箱の跡を含む〕・色が変わったマス・うち塗り替え)', r => r.skill === 'S04' ? `${r.skCells ?? 0}・${r.skPaint ?? 0}・${r.skRepaint ?? 0}` : '―', false, 's04'],
  ['技で自分が止まった回数・秒(通常の被弾とは別)', r => `${r.skSelfStun ?? 0}・${f1(r.skSelfStunT ?? 0)}秒`, false, 'sks'],
  ['P03 で範囲+1になった花火', r => r.p03Hit ?? 0, false, 'p03'], ['P04 で効果時間を延ばした回数', r => r.p04Ext ?? 0, false, 'p04'], // v0.38 2-2
  ['逃走判断の時間(CPU)', r => `${f1(r.fleeT)}秒`, true], ['置きに向かった時間(CPU)', r => `${f1(r.seekT)}秒`, true],
];
function dbgTable(rows) {
  const M = rows[0], has = { cancel: PEN_CAUSES.some(c => M['place' + PEN_SUFFIX[c]] === 'cancel'), team: !!M.teamMode,
    p03: rows.some(r => String(r.passive || '').includes('P03')), p04: rows.some(r => String(r.passive || '').includes('P04')), // v0.38 2-2 持つ人がいるときだけ
    skill: rows.some(r => r.skill), s01: rows.some(r => r.skill === 'S01'), s02: rows.some(r => r.skill === 'S02'), s03: rows.some(r => r.skill === 'S03'), s04: rows.some(r => r.skill === 'S04'),
    skb: rows.some(r => r.skBurstPaint), sks: rows.some(r => r.skSelfStun) }; // v0.38 2-3A-2 / 2-3B / 2-3C
  const items = DBG_ITEMS.filter(it => !it[3] || has[it[3]]);
  const head = `<tr><th></th>${rows.map(r => `<th>${tagOf(r.id)}${r.teamMode ? `<br><span class="pmark" style="background:${TSTYLE[r.team].main}">${r.leader ? CROWN() : ''}${r.team === 0 ? 'なかま' : 'あいて'}</span>` : ''}</th>`).join('')}</tr>`;
  const body = items.map(([h, fn, cpuOnly]) => `<tr><th>${h}</th>${rows.map(r => cpuOnly && r.human ? '<td class="na">対象外</td>' : `<td>${fn(r)}</td>`).join('')}</tr>`).join('');
  return `<div style="margin-top:8px">詳細戦績(デバッグ) ${M.teamMode ? `チーム戦 ${TEAM_FORMATS[M.teamMode].label}・` : ''}${PEN_PRESET_LABEL[M.preset] || ''}(${penText(M)})・乱数の種 ${M.seed}</div>` +
    `<div class="dbgTbl"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
}
// これまでのデバッグ対戦の記録をCSVに(1行=1試合の1人分。UTF-8 BOM付き)
function dbgCsv() {
  if (!DEBUG.hist.length) { alert('まだデバッグ対戦の記録がありません。'); return; }
  const cols = [['試合番号', 'no'], ['日時', 'when'], ['公開バージョン', r => r.relVer || ''], ['開発バージョン', r => r.appVer || ''], ['乱数の種', 'seed'], ['人数', 'players'], ['ステージ', r => stageName(r.map)], ['ステージID', r => MAPS[r.map] ? MAPS[r.map].id : r.map], ['ステージの選び方', r => r.mapSel === STAGE_RANDOM ? 'おまかせ' : '指定'], ['試合時間(秒)', 'time'],
    // v0.13 対戦形式・チーム(v0.12 までの記録は個人戦)
    ['対戦形式', r => r.teamMode ? 'チーム ' + TEAM_FORMATS[r.teamMode].label : `個人戦${r.players}人`], ['チーム', r => r.teamMode ? (r.team === 0 ? 'あなたのチーム' : 'あいてのチーム') : ''],
    ['リーダー', r => r.teamMode ? (r.leader ? 1 : 0) : ''],
    // v0.13 被弾ペナルティ(原因別)。v0.12 までの記録は全員共通の値(stun / inv / invRule)を3つの原因に入れて出す
    ['被弾ペナルティ', r => r.preset ? PEN_PRESET_LABEL[r.preset] : '(v0.12以前の記録)'],
    ...PEN_CAUSES.flatMap(c => { const S = PEN_SUFFIX[c], L = PEN_LABEL[c];
      return [[`${L}:停止(秒)`, r => r['stun' + S] ?? r.stun ?? ''], [`${L}:無敵(秒)`, r => r['inv' + S] ?? r.inv ?? ''],
        [`${L}:無敵中の設置`, r => PLACE_SHORT[r['place' + S] ?? r.invRule] || '']]; }),
    ['CPUが無敵を活かす', r => r.useInv ? 1 : 0],
    ['プレイヤー番号', r => r.id + 1], ['操作', 'who'], ['キャラクター', 'char'],
    ['パッシブ', r => r.passive == null ? '' : passiveLabel(r.passive)], ['パッシブ(ID)', r => r.passive == null ? '' : r.passive || 'none'], // v0.38 2-2(それより前の記録は空欄)
    ['P03 で範囲+1になった花火', r => r.p03Hit ?? ''], ['P04 で効果時間を延ばした回数', r => r.p04Ext ?? ''],
    // v0.38 2-3A-2 技(それより前の記録は空欄)
    ['技', r => r.skill == null ? '' : skillLabel(r.skill)], ['技(ID)', r => r.skill == null ? '' : r.skill || 'none'], ['技:開始時満タン', r => r.skill == null ? '' : r.skFill ? 1 : 0],
    ['技:発動回数', r => r.skUse ?? ''], ['技:成功', r => r.skOk ?? ''], ['技:失敗', r => r.skFail ?? ''], ['技:ゲージの増加', r => r.skGain ?? ''], ['技:ゲージの消費', r => r.skSpent ?? ''], ['技:テレポートで移った回数', r => r.skWarp ?? ''],
    ['技:塗りの波を出したマス', r => r.skCells ?? ''], ['技:塗りで色が変わったマス', r => r.skPaint ?? ''], ['技:塗りで塗り替えたマス', r => r.skRepaint ?? ''], // v0.38 2-3B(花火による塗装マス数には入れない)
    ['技:一斉起爆で予約した花火の数', r => r.skDet ?? ''], ['花火の塗りのうち技が起こした爆発の分', r => r.skBurstPaint ?? ''], ['技で自分が止まった回数', r => r.skSelfStun ?? ''], ['技で自分が止まった秒', r => r.skSelfStunT == null ? '' : f2(r.skSelfStunT)], // v0.38 2-3C
    ['技:対戦中に満タンにされた回数(技満)', r => r.skFillN ?? ''], ['技満の操作:あなた', r => r.skFillMe ?? ''], ['技満の操作:全員', r => r.skFillAll ?? ''], ['思考パターン', 'style'], ['思考パターン(内部名)', 'styleKey'], ['難易度', 'level'],
    ['結果', 'result'], ['最終順位', 'rank'], ['マス数', 'cells'], ['最終陣地占有率(%)', r => f2(r.share)], ['1位との差・2位との差(%)', r => f2(r.diff)], ['未塗装(%)', r => f2(r.unpainted)],
    ['花火設置回数', 'placed'], ['花火の平均設置間隔(秒)', r => r.gapN ? f2(r.gap) : ''], ['最大同時設置数', 'maxConc'], ['連鎖起点回数', 'chainStart'], ['連鎖で誘爆された数', 'chained'],
    ['自爆回数', 'selfHit'], ['敵の花火による被弾回数', 'hitTaken'], ['敵を被弾させた回数', 'hitDealt'],
    ['仲間の花火による被弾回数', 'allyHitTaken'], ['仲間を被弾させた回数', 'allyHitDealt'], ['累計行動不能時間(秒)', r => f2(r.stunT)],
    ['停止時間・敵の花火(秒)', r => r.stunEnemyT == null ? '' : f2(r.stunEnemyT)], ['停止時間・仲間の花火(秒)', r => r.stunAllyT == null ? '' : f2(r.stunAllyT)],
    ['停止時間・自分の花火(秒)', r => r.stunSelfT == null ? '' : f2(r.stunSelfT)], ['花火設置禁止の時間(秒)', r => r.lockT == null ? '' : f2(r.lockT)],
    ['歩行による塗装マス数', 'walkPaint'], ['花火による塗装マス数', 'burstPaint'], ['敵陣の塗り替えマス数', 'repaint'], ['無敵時間中の陣地獲得数', 'invGain'],
    ['無敵秒', r => f2(r.invT)], ['無敵中に置いた回数', 'invPlace'], ['無敵中で置けなかった回数', 'denyInv'], ['置いて無敵が切れた回数', 'invCancel'], ['無敵で防いだ爆発', 'invBlock'],
    ['上限で置けなかった回数', 'denyFull'], ['移動距離(マス)', r => f2(r.dist)], ['相手の色の上にいた秒', r => f2(r.enemyT)],
    ['逃走判断の時間(秒・CPUのみ)', r => r.human ? '対象外' : f2(r.fleeT)], ['置きに向かった時間(秒・CPUのみ)', r => r.human ? '対象外' : f2(r.seekT)],
    ['歩いて塗りに行った時間(秒・CPUのみ)', r => r.human ? '対象外' : f2(r.walkT)],
    ...TEAM_STAT_COLS];
  const rows = DEBUG.hist.map(r => cols.map(([, k]) => { const v = typeof k === 'function' ? k(r) : r[k]; return v == null ? '' : v; })); // 古い記録に無い項目は空欄
  labCsv('デバッグ対戦', cols.map(c => c[0]), rows);
}
// 設定画面の1行(ルール設定と同じ見た目の選択ボタン)
function dbgOptRow(label, opts, cur, set, note) {
  const row = document.createElement('div'); row.className = 'row';
  row.innerHTML = `<label>${label}</label><div class="opts"></div>` + (note ? `<div class="note">${note}</div>` : '');
  for (const [v, t] of opts) {
    const b = document.createElement('button'); b.className = 'opt' + (cur === v ? ' on' : ''); b.textContent = t; b.setAttribute('aria-pressed', cur === v);
    b.onclick = () => { set(v); dbgSave(); buildDebug(); }; row.querySelector('.opts').appendChild(b);
  }
  return row;
}
function dbgSelect(opts, cur, set) {
  const s = document.createElement('select');
  for (const o of opts) {
    if (o.group) { const g = document.createElement('optgroup'); g.label = o.group; for (const [v, t] of o.items) g.appendChild(new Option(t, v, false, v === cur)); s.appendChild(g); }
    else s.appendChild(new Option(o[1], o[0], false, o[0] === cur));
  }
  s.onchange = () => { set(s.value); dbgSave(); buildDebug(); };
  return s;
}
function buildDebug() {
  const cfg = DEBUG.cfg, R = cfg.rules, box = $('dbgBody'), scroll = $('debug').scrollTop; box.innerHTML = '';
  dbgFixChars();
  const h = t => { const e = document.createElement('h3'); e.textContent = t; box.appendChild(e); };
  const n = playerCount(R);
  h('基本設定');
  // v0.13 対戦形式:個人戦(2・3・4人)とチーム戦(3 VS 1・2 VS 2・1 VS 3。4人で固定)
  const fmtCur = teamFormatOf(R) ? R.team : 'p' + n;
  box.appendChild(dbgOptRow('対戦形式', [['p2', '個人戦2人'], ['p3', '個人戦3人'], ['p4', '個人戦4人'], ...Object.entries(TEAM_FORMATS).map(([k, f]) => [k, 'チーム ' + f.label])], fmtCur,
    v => { if (v[0] === 'p') { R.team = 'off'; R.players = +v.slice(1); } else { R.team = v; R.players = 4; } },
    'チーム戦は プレイヤー1(あなた)から順に あなたのチーム → あいてのチーム。リーダーは各チームの最初の人で、チームの色はリーダーのキャラの色です。'));
  box.appendChild(stageRow(R.map, v => { R.map = v; dbgSave(); buildDebug(); })); // v0.14 盤面サイズ → ステージ(一覧の画面で選ぶ)
  for (const key of ['time']) { const d = SET_DEF.find(x => x.key === key); box.appendChild(dbgOptRow(d.label, d.opts, R[key], v => { R[key] = v; })); }
  h('対戦者');
  const charOpts = CHARACTERS.map(c => [c.id, `${USE_EMOJI_MARK ? c.mark : c.markAlt} ${charDisplayName(c.id)}`]);
  const styleOpts = [{ group: '思考パターン', items: DBG_PATTERNS.map(s => [s, dbgStyleLabel(s)]) },
    { group: '比較用(既存CPUの見直し案)', items: DBG_COMPARE.map(s => [s, dbgStyleLabel(s)]) }];
  for (let k = 0; k < n; k++) {
    const p = document.createElement('div'); p.className = 'dbgP';
    const tfD = teamFormatOf(R), tmK = tfD ? (k < tfD.sizes[0] ? 0 : 1) : -1, ldK = tfD && (k === 0 || k === tfD.sizes[0]);
    p.innerHTML = `<div class="who">プレイヤー${k + 1}:${k === 0 ? '人間(あなた)' : 'CPU'}${tfD ? `・${tmK === 0 ? 'あなたのチーム' : 'あいてのチーム'}${ldK ? `<span class="leaderTag">${CROWN()} リーダー</span>` : ''}` : ''}</div><div class="sels"></div>`;
    const sels = p.querySelector('.sels'), lab = (t, el, cls) => { const l = document.createElement('label'); if (cls) l.className = cls; l.append(t, el); sels.appendChild(l); };
    lab('キャラクター', dbgSelect(charOpts, cfg.chars[k], v => {
      const other = n > 2 ? cfg.chars.slice(0, n).indexOf(v) : -1; if (other >= 0 && other !== k) cfg.chars[other] = cfg.chars[k]; // 3〜4人:使われているキャラなら入れ替える
      cfg.chars[k] = v; }));
    lab('パッシブ', dbgSelect(DBG_PASSIVES.map(v => [v, v === 'none' ? 'パッシブなし' : passiveLabel(v)]), cfg.passives[k], v => { cfg.passives[k] = v; }), 'passive'); // v0.38 2-2 人間・CPU とも
    lab('技', dbgSelect(DBG_SKILLS.map(v => [v, v === 'none' ? '技なし' : skillLabel(v)]), cfg.skills[k], v => { cfg.skills[k] = v; }), 'passive'); // v0.38 2-3A-2 人間・CPU とも(パッシブと併用できる)
    if (k > 0) {
      const c = cfg.cpus[k - 1];
      lab('思考パターン', dbgSelect(styleOpts, c.style, v => { c.style = v; }));
      lab('難易度', dbgSelect(DBG_LEVELS, c.level, v => { c.level = v; }), 'lv');
      const note = CPU_STYLES[c.style] && CPU_STYLES[c.style].note;
      if (note || c.style === 'legacy') { const d = document.createElement('div'); d.className = 'note'; d.style.width = '100%'; d.textContent = c.style === 'legacy' ? '通常の対戦と同じCPU(難易度ごとに決まった判断)' : note; sels.appendChild(d); }
    }
    box.appendChild(p);
  }
  { const d = document.createElement('div'); d.className = 'note'; // v0.38 2-2
    d.textContent = 'パッシブはDEBUG対戦だけに使います(通常の対戦は全員パッシブなし)。' + PASSIVE_IDS.map(id => `${id} ${PASSIVES[id].name}:${PASSIVES[id].desc}`).join(' ／ ');
    box.appendChild(d); }
  box.appendChild(dbgOptRow('開始時の技ゲージ', DBG_SKILL_FULL.map(([v, t]) => [v, v === 'off' ? t + '(0 から)' : t + 'を満タン']), cfg.skillFull, v => { cfg.skillFull = v; },
    '技はDEBUG対戦だけに使います(通常の対戦は全員技なし)。技のボタンは花火ボタンの左、PC は V キー。技の塗りは、花火の塗りとは別に数えます(ゲージも増えません)。' +
    SKILL_IDS.map(id => ` ${id} ${SKILLS[id].name}(消費${SKILLS[id].cost}):${SKILLS[id].desc}`).join(' ／'))); // v0.38 2-3A-2
  if (n === 2 && cfg.chars[0] === cfg.chars[1]) { const d = document.createElement('div'); d.className = 'note'; d.textContent = '同じキャラ同士です(CPU側の陣地に斜線)。'; box.appendChild(d); }
  // v0.13 被弾ペナルティ(原因別の9項目とプリセット)
  h('被弾ペナルティ(原因別)');
  const pre = penPresetOf(R);
  box.appendChild(dbgOptRow('プリセット', [['standard', '新標準ルール★'], ['legacy', '旧標準ルール(v0.12相当)'], ['custom', 'カスタム']], pre, v => {
    if (v !== 'custom') Object.assign(R, PEN_PRESETS[v]); }, '旧標準=全原因で停止1.5秒・無敵2秒・無敵中も設置可。下の値を1つでも変えると「カスタム」になります(検証用。通常の対戦はいつも新標準)。'));
  const pg = document.createElement('div'); pg.className = 'dbgP';
  const grid = document.createElement('div'); grid.className = 'penGrid';
  grid.innerHTML = '<span class="hd"></span><span class="hd">停止時間</span><span class="hd">復帰後の無敵時間</span><span class="hd">無敵中の花火の設置</span>';
  for (const c of PEN_CAUSES) {
    const S = PEN_SUFFIX[c], cell = (cls, el) => { const w = document.createElement('span'); if (cls) w.className = cls; w.append(el); grid.appendChild(w); };
    cell('cause', PEN_LABEL[c] + (c === 'ally' ? '(チーム戦)' : ''));
    for (const k of ['stun', 'inv', 'place']) {
      const d = SET_BY_KEY[k + S];
      cell(k === 'place' ? 'place' : '', dbgSelect(d.opts.map(([v, t]) => [String(v), t]), String(R[k + S]), v => { R[k + S] = k === 'place' ? v : +v; }));
    }
  }
  pg.appendChild(grid); box.appendChild(pg);
  const ck = document.createElement('label'); ck.className = 'dbgChk';
  ck.innerHTML = '<input type="checkbox"><span>CPUが無敵を活かして動く(検証用。オフ=通常の対戦と同じく、無敵中も花火の危険を避ける)</span>';
  const cb = ck.querySelector('input'); cb.checked = cfg.useInv; cb.onchange = () => { cfg.useInv = cb.checked; dbgSave(); };
  box.appendChild(ck);
  const nt = document.createElement('div'); nt.className = 'note';
  nt.textContent = 'この秒数は、下の「相手(敵・仲間)の花火」「自分の花火」が「停止+無敵」のときに使います。CPUも無敵中の設置の可否に従って動きます。';
  box.appendChild(nt);
  // 詳細ルール(通常の対戦では標準ルールで固定している項目。ここで変えた値はDEBUG対戦だけに使う)
  for (const d of SET_DEF) {
    if (d.g !== 'game' || (d.key && PEN_KEYS.includes(d.key)) || d.h === '被弾ペナルティ') continue; // 被弾ペナルティは上の表で設定
    if (d.h) { h(`${d.h}(詳細ルール)`); continue; }
    box.appendChild(dbgOptRow(d.label, d.opts.map(([v, t]) => [v, optText(d, v, t)]), R[d.key], v => { R[d.key] = v; }, d.note));
  }
  const on = document.createElement('div'); on.className = 'note'; on.style.marginTop = '10px';
  on.textContent = '表示・操作・サウンドは下の「⚙ オプション」で設定します(通常の対戦と共通)。';
  box.appendChild(on);
  const hm = new Set(DEBUG.hist.map(r => r.no)).size;
  $('dbgStatus').innerHTML = (DEBUG.saveOK ? (DEBUG.migrated ? `${DEBUG.migrated} のデバッグ設定と記録を引き継ぎました(被弾の停止・無敵・設置は3つの原因すべてに入れました)。` : DEBUG.restored ? '前回のデバッグ設定を読み込みました。' : '') + '設定は変えるたびにこの端末に保存します(通常の対戦の設定とは別)。'
    : 'この開き方では端末に保存できません(設定と記録はページを閉じると消えます)。') + `<br>記録している対戦:${hm}試合(戦績CSVで書き出せます)`;
  if (DEBUG.migrated) { DEBUG.migrated = ''; dbgSave(); } // 引き継いだ設定を v0.14 のキーに保存する(知らせは1回だけ)
  $('debug').scrollTop = scroll;
}
$('tDebug').onclick = () => { ensureAudio(); showScreen('debug'); };
$('dbgBack').onclick = () => showScreen('title');
$('dbgGo').onclick = () => { ensureAudio(); dbgSave(); enterDebug(); showScreen('battle'); newMatch(); };
$('dbgReset').onclick = () => { if (!confirm('デバッグ設定を初期値に戻しますか?(戦績の記録は消えません)')) return; DEBUG.cfg = dbgDefault(); DEBUG.restored = false; dbgSave(); buildDebug(); };
$('dbgCsv').onclick = dbgCsv;
$('dbgOpt').onclick = () => openSettings('debug');
$('dbgClear').onclick = () => { if (!DEBUG.hist.length || !confirm('記録しているデバッグ対戦の戦績をすべて消しますか?(元に戻せません)')) return; DEBUG.hist = []; dbgStore(DBG_HIST_KEY, []); buildDebug(); }; // 空の記録を保存する(消すだけだと、次に開いたとき v0.11 の記録を読み直してしまうため)
$('bnSame').onclick = () => { if (!canRematch() || !DEBUG.match) return; ensureAudio(); seed = DEBUG.match.seed - 1; newMatch(); }; // 同じ乱数の種でもう一度(人の操作は毎回ちがう)
$('bnDbg').onclick = () => showScreen('debug');
$('bnCsv').onclick = dbgCsv;

