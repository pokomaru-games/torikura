// tric crac js/ui/keyconfig.js — オプション画面のPC用キーコンフィグタブ UI
'use strict';

const kcState = {
  capture: null,      // { actionId, slotIdx } | null
  confirmReset: false,
  notice: null,       // { kind: 'info'|'ok'|'error'|'waiting', text: string } | null
};

// 既存のPC／スマートフォン判定（主ポインタの coarse 判定）を再利用。画面幅だけで判定しない。
function isKeyConfigAvailable() {
  if (typeof isTouchBattleHud === 'function') return !isTouchBattleHud();
  return !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
}

function isKeyConfigCapturing() {
  return !!kcState.capture && settingsOpen() && setTab === 'control';
}

function cancelKeyConfigCapture(reasonText = '') {
  const was = !!kcState.capture;
  kcState.capture = null;
  if (reasonText) kcState.notice = { kind: 'info', text: reasonText };
  else if (was && kcState.notice && kcState.notice.kind === 'waiting') kcState.notice = null;
  if (was && settingsOpen() && setTab === 'control') buildSettings();
  return was;
}

function startKeyConfigCapture(actionId, slotIdx) {
  const def = INPUT_ACTION_MAP[actionId];
  if (!def) return;
  kcState.confirmReset = false;
  if (kcState.capture && kcState.capture.actionId === actionId && kcState.capture.slotIdx === slotIdx) {
    cancelKeyConfigCapture('入力待ちをキャンセルしました');
    return;
  }
  kcState.capture = { actionId, slotIdx };
  kcState.notice = { kind: 'waiting', text: 'キーを入力してください（キャンセルボタンまたは再クリックで中止）' };
  buildSettings();
}

function onKeyConfigCapture(e) {
  if (!isKeyConfigCapturing()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat) return;
  const cap = kcState.capture;
  const judged = classifyCaptureKey(e);
  if (judged.kind === 'cancel') {
    cancelKeyConfigCapture('入力待ちをキャンセルしました');
    return;
  }
  if (judged.kind === 'reject') {
    kcState.notice = { kind: 'error', text: judged.message };
    buildSettings();
    return;
  }
  const def = INPUT_ACTION_MAP[cap.actionId];
  const res = setKeyBinding(cap.actionId, cap.slotIdx, judged.code);
  kcState.capture = null;
  if (res.ok) {
    kcState.notice = {
      kind: 'ok',
      text: res.unchanged
        ? `「${def.label}」の割り当ては「${formatKeyCode(judged.code)}」のままです`
        : `「${def.label}」に「${formatKeyCode(judged.code)}」を登録しました`,
    };
  } else {
    kcState.notice = { kind: 'error', text: res.message };
  }
  buildSettings();
  const focusBtn = $('setRows') && $('setRows').querySelector(`.kcKeyBtn[data-action="${cap.actionId}"][data-slot="${cap.slotIdx}"]`);
  if (focusBtn) focusBtn.focus({ preventScroll: true });
}

window.addEventListener('keydown', onKeyConfigCapture, true);
window.addEventListener('blur', () => { if (kcState.capture) cancelKeyConfigCapture('フォーカスが外れたため入力待ちをキャンセルしました'); });

function buildKeyConfigSlot(def, slotIdx) {
  const keys = KEY_CONFIG[def.id] || [];
  const code = keys[slotIdx] || null;
  const waiting = !!(kcState.capture && kcState.capture.actionId === def.id && kcState.capture.slotIdx === slotIdx);
  const canClear = !!code && keys.length > def.min;

  const wrap = document.createElement('div');
  wrap.className = 'kcSlotWrap' + (waiting ? ' waiting' : '') + (!code ? ' empty' : '');

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'kcKeyBtn' + (waiting ? ' waiting' : '') + (!code ? ' empty' : '');
  btn.dataset.action = def.id;
  btn.dataset.slot = String(slotIdx);
  btn.setAttribute('aria-pressed', String(waiting));
  if (waiting) {
    btn.textContent = '入力待ち…';
    btn.setAttribute('aria-label', `${def.label} 枠${slotIdx + 1} 入力待ち`);
  } else if (code) {
    btn.textContent = formatKeyCode(code);
    btn.setAttribute('aria-label', `${def.label} 枠${slotIdx + 1} 現在 ${formatKeyCode(code)}（押して変更）`);
  } else {
    btn.textContent = '未設定';
    btn.setAttribute('aria-label', `${def.label} 枠${slotIdx + 1} 未設定（押して追加）`);
  }
  btn.onclick = () => startKeyConfigCapture(def.id, slotIdx);
  wrap.appendChild(btn);

  if (canClear && !waiting) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'kcClearBtn';
    clr.dataset.action = def.id;
    clr.dataset.clearSlot = String(slotIdx);
    clr.textContent = '×';
    clr.title = `${formatKeyCode(code)} を解除`;
    clr.setAttribute('aria-label', `${def.label} の ${formatKeyCode(code)} を解除`);
    clr.onclick = e => {
      e.stopPropagation();
      kcState.capture = null;
      kcState.confirmReset = false;
      const res = clearKeyBinding(def.id, slotIdx);
      kcState.notice = res.ok
        ? { kind: 'ok', text: `「${def.label}」の「${formatKeyCode(code)}」を解除しました` }
        : { kind: 'error', text: res.message };
      buildSettings();
    };
    wrap.appendChild(clr);
  }
  return wrap;
}

function buildKeyConfigRow(def, useShortLabel) {
  const row = document.createElement('div');
  row.className = 'kcRow';
  row.dataset.kcAction = def.id;
  const lbl = document.createElement('span');
  lbl.className = 'kcLabel';
  lbl.textContent = useShortLabel ? def.shortLabel : def.label;
  const slots = document.createElement('div');
  slots.className = 'kcSlots';
  for (let i = 0; i < def.max; i++) slots.appendChild(buildKeyConfigSlot(def, i));
  row.append(lbl, slots);
  return row;
}

function buildKeyConfig(box) {
  const root = document.createElement('div');
  root.className = 'kcRoot';

  // ステータス／エラー／待機案内バー
  const status = document.createElement('div');
  const kind = kcState.notice ? kcState.notice.kind : 'info';
  status.className = 'kcStatus ' + kind;
  status.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  status.setAttribute('aria-live', 'polite');
  const stText = document.createElement('span');
  stText.className = 'kcStatusText';
  stText.textContent = kcState.notice
    ? kcState.notice.text
    : '登録欄を押して割り当てたいキーを入力してください（1操作につき最大2キー・最低1キー必須）。';
  status.appendChild(stText);
  if (kcState.capture) {
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'tc-btn tc-btn--back tc-btn--sm kcCancelBtn';
    cancelBtn.textContent = 'キャンセル';
    cancelBtn.onclick = () => cancelKeyConfigCapture('入力待ちをキャンセルしました');
    status.appendChild(cancelBtn);
  }
  root.appendChild(status);

  // カード1: 移動キー（2列配置：上/下、左/右）
  const moveCard = document.createElement('section');
  moveCard.className = 'kcCard kcMoveCard';
  const moveH = document.createElement('h3');
  moveH.textContent = '移動キー';
  const moveGrid = document.createElement('div');
  moveGrid.className = 'kcGrid kcMoveGrid';
  for (const id of ['moveUp', 'moveDown', 'moveLeft', 'moveRight']) {
    moveGrid.appendChild(buildKeyConfigRow(INPUT_ACTION_MAP[id], true));
  }
  moveCard.append(moveH, moveGrid);
  root.appendChild(moveCard);

  // カード2: アクションキー（2列配置）
  const actCard = document.createElement('section');
  actCard.className = 'kcCard kcActionCard';
  const actH = document.createElement('h3');
  actH.textContent = 'アクションキー';
  const actGrid = document.createElement('div');
  actGrid.className = 'kcGrid kcActionGrid';
  for (const id of ['fire', 'aux', 'skill', 'superchat', 'pause']) {
    actGrid.appendChild(buildKeyConfigRow(INPUT_ACTION_MAP[id], false));
  }
  actCard.append(actH, actGrid);
  root.appendChild(actCard);

  // カード3: 初期設定に戻す（確認付き）
  const resetCard = document.createElement('section');
  resetCard.className = 'kcCard kcResetCard';
  if (!kcState.confirmReset) {
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'kcResetBtn';
    resetBtn.dataset.kcReset = 'trigger';
    resetBtn.textContent = '初期設定に戻す';
    resetBtn.onclick = () => {
      kcState.capture = null;
      kcState.confirmReset = true;
      buildSettings();
    };
    const hint = document.createElement('span');
    hint.className = 'kcResetHint';
    hint.textContent = '変更は即時保存されます。';
    resetCard.append(resetBtn, hint);
  } else {
    const confirmWrap = document.createElement('div');
    confirmWrap.className = 'kcConfirmWrap';
    const msg = document.createElement('span');
    msg.className = 'kcConfirmMsg';
    msg.textContent = 'キー設定をすべて初期設定に戻しますか？';
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'kcResetBtn confirm';
    okBtn.dataset.kcReset = 'confirm';
    okBtn.textContent = '初期設定に戻す';
    okBtn.onclick = () => {
      resetKeyConfig();
      kcState.confirmReset = false;
      kcState.notice = { kind: 'ok', text: 'キー設定を初期設定に戻しました' };
      buildSettings();
    };
    const noBtn = document.createElement('button');
    noBtn.type = 'button';
    noBtn.className = 'tc-btn tc-btn--back tc-btn--sm kcCancelBtn';
    noBtn.dataset.kcReset = 'cancel';
    noBtn.textContent = 'キャンセル';
    noBtn.onclick = () => {
      kcState.confirmReset = false;
      buildSettings();
    };
    confirmWrap.append(msg, okBtn, noBtn);
    resetCard.appendChild(confirmWrap);
  }
  root.appendChild(resetCard);

  box.appendChild(root);
}
