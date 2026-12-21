// tric crac js/main.js — 初期化(最後に読む)(v0.35 の UI スクリプト 8146〜8146 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// v0.36 読み込みの見張り(index.html の window.__tcBoot)が失敗を記録していたら初期化しない(ゲームを始めない)。
// 初期化の途中で例外が出たときも失敗として扱い、読み込み失敗の表示にする。
(() => {
  const B = window.__tcBoot;
  if (B && (B.failed || (typeof B.beginInit === 'function' && !B.beginInit()))) return;
  try {
    syncRules(); applyChars(); if (typeof syncKeyBindingLabels === 'function') syncKeyBindingLabels(); showScreen('title'); initLab(); scheduleLoop();
  } catch (e) {
    if (B) B.fail('初期化の失敗: ' + (e && e.message || e));
    throw e;
  }
  if (B) B.done();
})();
