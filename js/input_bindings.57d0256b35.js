// tric crac js/input_bindings.js — PC用キーコンフィグ定義・保存・物理キー/アクション分離管理
'use strict';

const KEYCFG_KEY = 'tric_crac_keyconfig_v1'; SAVE_KEYS.push(KEYCFG_KEY);

// アクション定義（将来的なゲームパッド入力でも同じアクションIDを共有できる構造）
const INPUT_ACTIONS = Object.freeze([
  Object.freeze({ id: 'moveUp',    group: 'move',   label: '上移動',           shortLabel: '上',       defaults: Object.freeze(['KeyW', 'ArrowUp']),    min: 1, max: 2 }),
  Object.freeze({ id: 'moveDown',  group: 'move',   label: '下移動',           shortLabel: '下',       defaults: Object.freeze(['KeyS', 'ArrowDown']),  min: 1, max: 2 }),
  Object.freeze({ id: 'moveLeft',  group: 'move',   label: '左移動',           shortLabel: '左',       defaults: Object.freeze(['KeyA', 'ArrowLeft']),  min: 1, max: 2 }),
  Object.freeze({ id: 'moveRight', group: 'move',   label: '右移動',           shortLabel: '右',       defaults: Object.freeze(['KeyD', 'ArrowRight']), min: 1, max: 2 }),
  Object.freeze({ id: 'fire',      group: 'action', label: 'CRAC設置・転がし', shortLabel: 'CRAC',     defaults: Object.freeze(['Space']),              min: 1, max: 2 }),
  Object.freeze({ id: 'aux',       group: 'action', label: 'パリィ／リモコン', shortLabel: 'パリィ',   defaults: Object.freeze(['KeyF']),               min: 1, max: 2 }),
  Object.freeze({ id: 'skill',     group: 'action', label: '固有技',           shortLabel: '固有技',   defaults: Object.freeze(['KeyV']),               min: 1, max: 2 }),
  // spare:この操作が無かったころの保存に足すとき、初期キーがほかの操作で使われていたら、空いているものを順に使う(保存済みの割り当ては変えない)
  Object.freeze({ id: 'superchat', group: 'action', label: '応援ギフト取得',   shortLabel: '応援ギフト', defaults: Object.freeze(['KeyR']),               min: 1, max: 2, spare: Object.freeze([...'EQCGTXZBHYNUJMIKOLP'].map(c => 'Key' + c)) }),
  Object.freeze({ id: 'pause',     group: 'action', label: '一時停止',         shortLabel: '一時停止', defaults: Object.freeze(['Escape']),             min: 1, max: 2 }),
]);
const INPUT_ACTION_MAP = Object.freeze(Object.fromEntries(INPUT_ACTIONS.map(a => [a.id, a])));
const INPUT_ACTION_IDS = Object.freeze(INPUT_ACTIONS.map(a => a.id));

// 登録を許可する KeyboardEvent.code のホワイトリスト（修飾キー・ブラウザ予約キー・IME専用キーを除外）
const ALLOWED_KEY_CODES = (() => {
  const s = new Set([
    'Space', 'Escape', 'Enter', 'Backspace',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash',
    'Semicolon', 'Quote', 'Comma', 'Period', 'Slash', 'Backquote',
    'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown',
    'NumpadEnter', 'NumpadAdd', 'NumpadSubtract', 'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal',
  ]);
  for (let c = 65; c <= 90; c++) s.add('Key' + String.fromCharCode(c));
  for (let d = 0; d <= 9; d++) { s.add('Digit' + d); s.add('Numpad' + d); }
  return Object.freeze(s);
})();

const MODIFIER_KEY_CODES = new Set([
  'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight',
  'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight',
  'CapsLock', 'NumLock', 'ScrollLock', 'ContextMenu', 'Fn', 'FnLock',
]);
const IME_KEY_CODES = new Set([
  'Convert', 'NonConvert', 'KanaMode', 'Lang1', 'Lang2', 'Lang3', 'Lang4', 'Lang5',
]);

// 保存データのキーコード検証（Escape も通常の登録可能キーとして扱う）
function isValidSavedKeyCode(code) {
  if (typeof code !== 'string' || !code) return false;
  return ALLOWED_KEY_CODES.has(code);
}

function classifyCaptureKey(e) {
  const code = e && typeof e.code === 'string' ? e.code : '';
  if (e && (e.isComposing || e.key === 'Process' || e.keyCode === 229) || IME_KEY_CODES.has(code)) {
    return { kind: 'reject', message: 'IME入力中のキーは割り当てできません（半角英数にして入力してください）' };
  }
  if (MODIFIER_KEY_CODES.has(code)) {
    return { kind: 'reject', message: '修飾キー（Shift・Ctrl・Alt など）は割り当てできません' };
  }
  if (/^F([1-9]|1[0-2])$/.test(code) || code === 'Tab' || /^(Browser|Media|Audio|Launch)/.test(code) || code === 'PrintScreen' || code === 'Pause') {
    return { kind: 'reject', message: 'ブラウザ・OSの予約キー（Tab・F1〜F12 など）は割り当てできません' };
  }
  if (!ALLOWED_KEY_CODES.has(code)) {
    return { kind: 'reject', message: 'このキーは割り当てできません' };
  }
  return { kind: 'ok', code };
}

const KEY_CODE_LABELS = Object.freeze({
  Space: 'Space', Escape: 'Esc', Enter: 'Enter', Backspace: 'BS',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`',
  Insert: 'Ins', Delete: 'Del', Home: 'Home', End: 'End', PageUp: 'PgUp', PageDown: 'PgDn',
  NumpadEnter: 'NumEnter', NumpadAdd: 'Num+', NumpadSubtract: 'Num-', NumpadMultiply: 'Num*', NumpadDivide: 'Num/', NumpadDecimal: 'Num.',
});

function formatKeyCode(code) {
  if (!code || typeof code !== 'string') return '';
  if (KEY_CODE_LABELS[code]) return KEY_CODE_LABELS[code];
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad') && code.length === 7) return 'Num' + code.slice(6);
  return code;
}

function defaultKeyConfig() {
  const out = {};
  for (const a of INPUT_ACTIONS) out[a.id] = [...a.defaults];
  return out;
}

// 欠損・不正・重複データから安全に復旧する
function sanitizeKeyConfig(raw) {
  const def = defaultKeyConfig();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const used = new Set(), out = {};
  for (const a of INPUT_ACTIONS) {
    const list = Array.isArray(raw[a.id]) ? raw[a.id] : null;
    const clean = [];
    if (list) {
      for (const code of list) {
        if (clean.length >= a.max) break;
        if (!isValidSavedKeyCode(code, a.id)) continue;
        if (used.has(code)) continue;
        used.add(code);
        clean.push(code);
      }
    }
    out[a.id] = clean;
  }
  // 最低1キー必須を保証。空きアクションは初期キーから未使用分を補完し、不可能なら全体初期化
  for (const a of INPUT_ACTIONS) {
    if (out[a.id].length >= a.min) continue;
    for (const d of [...a.defaults, ...(a.spare || [])]) {
      if (!used.has(d)) {
        used.add(d);
        out[a.id].push(d);
        if (out[a.id].length >= a.min) break;
      }
    }
    if (out[a.id].length < a.min) return def;
  }
  return out;
}

let KEY_CONFIG = sanitizeKeyConfig(storeGet(KEYCFG_KEY));
let keyConfigStorageOK = true;

function persistKeyConfig() {
  keyConfigStorageOK = storeSet(KEYCFG_KEY, KEY_CONFIG);
  storageOK = keyConfigStorageOK;
}

function findKeyOwner(code) {
  for (const a of INPUT_ACTIONS) {
    if (KEY_CONFIG[a.id].includes(code)) return a.id;
  }
  return null;
}

function setKeyBinding(actionId, slotIdx, code) {
  const def = INPUT_ACTION_MAP[actionId];
  if (!def || (slotIdx !== 0 && slotIdx !== 1)) return { ok: false, reason: 'invalid', message: '不正な操作枠です' };
  if (!ALLOWED_KEY_CODES.has(code)) return { ok: false, reason: 'invalid', message: 'このキーは割り当てできません' };
  const cur = KEY_CONFIG[actionId];
  if (cur[slotIdx] === code) return { ok: true, unchanged: true };
  const owner = findKeyOwner(code);
  if (owner) {
    const ownerDef = INPUT_ACTION_MAP[owner];
    return {
      ok: false, reason: 'conflict', conflictAction: owner,
      message: `「${formatKeyCode(code)}」はすでに「${ownerDef.label}」に割り当てられています`,
    };
  }
  const next = cur.slice();
  if (slotIdx < next.length) next[slotIdx] = code;
  else next.push(code);
  KEY_CONFIG[actionId] = next.slice(0, def.max);
  persistKeyConfig();
  syncKeyBindingLabels();
  return { ok: true };
}

function clearKeyBinding(actionId, slotIdx) {
  const def = INPUT_ACTION_MAP[actionId];
  if (!def) return { ok: false, reason: 'invalid', message: '不正な操作枠です' };
  const cur = KEY_CONFIG[actionId];
  if (slotIdx < 0 || slotIdx >= cur.length) return { ok: false, reason: 'empty', message: '未設定の枠です' };
  if (cur.length <= def.min) {
    return { ok: false, reason: 'min', message: `「${def.label}」は最低1つのキーが必要です` };
  }
  const next = cur.slice();
  next.splice(slotIdx, 1);
  KEY_CONFIG[actionId] = next;
  persistKeyConfig();
  syncKeyBindingLabels();
  return { ok: true };
}

function resetKeyConfig() {
  KEY_CONFIG = defaultKeyConfig();
  persistKeyConfig();
  syncKeyBindingLabels();
  return true;
}

function reloadKeyConfigFromStorage() {
  KEY_CONFIG = sanitizeKeyConfig(storeGet(KEYCFG_KEY));
  syncKeyBindingLabels();
  return KEY_CONFIG;
}

// ===== 物理キーとゲーム内アクションの分離管理 =====
const actionSources = Object.fromEntries(INPUT_ACTION_IDS.map(id => [id, new Set()]));

function pressActionSource(actionId, source) {
  const set = actionSources[actionId];
  if (!set) return false;
  const wasEmpty = set.size === 0;
  set.add(source);
  return wasEmpty;
}

function releaseActionSource(actionId, source) {
  const set = actionSources[actionId];
  if (!set || !set.delete(source)) return false;
  return set.size === 0;
}

function isActionHeld(actionId) {
  const set = actionSources[actionId];
  return !!set && set.size > 0;
}

function clearAllActionSources() {
  for (const id of INPUT_ACTION_IDS) actionSources[id].clear();
}

function actionForKeyCode(code) {
  for (const a of INPUT_ACTIONS) {
    if (KEY_CONFIG[a.id].includes(code)) return a.id;
  }
  return null;
}

function isBoundKeyCode(code) {
  return !!actionForKeyCode(code);
}

// ===== キー表記フォーマット・UI同期 =====
function formatActionKeys(actionId, sep = ' / ') {
  const list = KEY_CONFIG[actionId] || [];
  return list.map(formatKeyCode).join(sep);
}

function formatMoveKeysSummary() {
  const dirs = ['moveUp', 'moveDown', 'moveLeft', 'moveRight'];
  const slot0 = dirs.map(id => formatKeyCode(KEY_CONFIG[id][0])).filter(Boolean);
  const slot1 = dirs.map(id => formatKeyCode(KEY_CONFIG[id][1])).filter(Boolean);
  const isDefaultWasd = KEY_CONFIG.moveUp[0] === 'KeyW' && KEY_CONFIG.moveDown[0] === 'KeyS' && KEY_CONFIG.moveLeft[0] === 'KeyA' && KEY_CONFIG.moveRight[0] === 'KeyD';
  const isDefaultArrow = KEY_CONFIG.moveUp[1] === 'ArrowUp' && KEY_CONFIG.moveDown[1] === 'ArrowDown' && KEY_CONFIG.moveLeft[1] === 'ArrowLeft' && KEY_CONFIG.moveRight[1] === 'ArrowRight';
  if (isDefaultWasd && isDefaultArrow) return 'WASD / ↑↓←→';
  const parts = [];
  if (slot0.length) parts.push(slot0.join(' '));
  if (slot1.length) parts.push(slot1.join(' '));
  return parts.join(' / ');
}

function syncKeyBindingLabels() {
  const actEl = typeof $ === 'function' ? $('pcActionKeys') : null;
  if (actEl) {
    actEl.innerHTML = '';
    for (const id of ['fire', 'aux', 'skill']) {
      const kbd = document.createElement('kbd');
      kbd.dataset.action = id;
      kbd.textContent = formatActionKeys(id, '/');
      actEl.appendChild(kbd);
    }
  }
  const mvEl = typeof $ === 'function' ? $('moveKeys') : null;
  if (mvEl) {
    const dirs = ['moveUp', 'moveDown', 'moveLeft', 'moveRight'];
    const s0 = dirs.map(id => formatKeyCode(KEY_CONFIG[id][0])).filter(Boolean);
    const s1 = dirs.map(id => formatKeyCode(KEY_CONFIG[id][1])).filter(Boolean);
    mvEl.innerHTML = '';
    const k0 = document.createElement('kbd');
    k0.textContent = s0.join(' ');
    mvEl.appendChild(k0);
    if (s1.length) {
      mvEl.appendChild(document.createTextNode(' / '));
      const k1 = document.createElement('kbd');
      k1.textContent = s1.join(' ');
      mvEl.appendChild(k1);
    }
    const sp = document.createElement('span');
    sp.textContent = '移動';
    mvEl.appendChild(sp);
    const sc = document.createElement('div'); // 2026-12-27 スパチャ取得のキー
    sc.id = 'scKeyInfo';
    const ks = document.createElement('kbd'), st = document.createElement('span');
    ks.textContent = formatActionKeys('superchat');
    st.textContent = '応援ギフト取得';
    sc.append(ks, st);
    mvEl.appendChild(sc);
  }
  const skillEl = typeof $ === 'function' ? $('skillBtn') : null;
  if (skillEl) {
    const t = `固有技（${formatActionKeys('skill')}）`;
    skillEl.setAttribute('aria-label', t);
    skillEl.title = t;
  }
  const parryEl = typeof $ === 'function' ? $('parryBtn') : null;
  if (parryEl) {
    const t = `パリィ（${formatActionKeys('aux')}）`;
    parryEl.setAttribute('aria-label', t);
    parryEl.title = t;
  }
  const pauseEl = typeof $ === 'function' ? $('btnPause') : null;
  if (pauseEl) {
    const t = `一時停止（${formatActionKeys('pause')}）`;
    pauseEl.setAttribute('aria-label', t);
    pauseEl.title = t;
  }
  const pHint = typeof document !== 'undefined' ? document.querySelector('#practiceBar .practiceHint') : null;
  if (pHint) {
    pHint.textContent = `時間制限・勝敗なし。青い床で設備の方向を向いてパリィ（${formatActionKeys('aux')}）。下のアイテムは離れると再出現します。`;
  }
}

window.__keyConfig = {
  KEYCFG_KEY, INPUT_ACTIONS, ALLOWED_KEY_CODES,
  getConfig: () => Object.fromEntries(INPUT_ACTION_IDS.map(id => [id, KEY_CONFIG[id].slice()])),
  formatKeyCode, formatActionKeys, formatMoveKeysSummary,
  sanitizeKeyConfig, setKeyBinding, clearKeyBinding, resetKeyConfig, reloadKeyConfigFromStorage,
  actionForKeyCode, isBoundKeyCode, isActionHeld, syncKeyBindingLabels,
  getActionSources: () => Object.fromEntries(INPUT_ACTION_IDS.map(id => [id, [...actionSources[id]]])),
};
