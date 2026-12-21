// tric crac js/ui/screens.js — 画面切り替え showScreen・ステージ選択(v0.35 の UI スクリプト 5197〜5273 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== 画面切り替え(タイトル・モード・キャラ選択・対戦設定) =====
const isMenu = name => name === 'title' || name === 'mode' || name === 'select' || name === 'setup' || name === 'debug' || name === 'howto' || name === 'news' || name === 'credit' || name === 'about'; // v0.25/v0.33/v0.38
const TITLE_SUB = ['howto', 'news', 'credit', 'about']; // v0.25 タイトルから開いて、タイトルへ戻るだけの画面(行き来で試合の状態を作り直さない)
const FLOW_SCREENS = ['mode', 'select', 'setup']; // v0.33 準備フロー内の行き来では選択状態を保持し不要な reset() を行わない
function showScreen(name) {
  if (name === 'select') name = 'setup'; // 2026-12-15 キャラ選択画面は対戦設定へ統合(旧い呼び出し・テストの 'select' は対戦設定を開く)
  if (typeof castPickOpen === 'function' && castPickOpen()) closeCastPick(false); // 画面を移るときは、開いているキャラクター選択を取り消して閉じる
  if(isMenu(name)&&typeof dismissBattlePause==='function')dismissBattlePause();
  stopTrackPreview(false);
  if (typeof resetLoopGuard === 'function') resetLoopGuard();
  if (typeof cancelMatchLoad === 'function') cancelMatchLoad();
  jingleStop(); voiceStop(); // 画面遷移時にリザルトジングル・ボイス・歓声を停止
  if (typeof crowdStop === 'function') crowdStop();
  if (isMenu(name)) exitDebug(); // デバッグ対戦から出るときは、通常の対戦の設定に戻す
  $('title').style.display = name === 'title' ? 'block' : 'none';
  $('mode').style.display = name === 'mode' ? 'flex' : 'none';
  $('setup').style.display = name === 'setup' ? 'flex' : 'none';
  $('debug').style.display = name === 'debug' ? 'block' : 'none';
  $('howto').style.display = name === 'howto' ? 'block' : 'none'; // v0.25
  $('news').style.display = name === 'news' ? 'block' : 'none'; // v0.25 追加修正
  $('credit').style.display = name === 'credit' ? 'block' : 'none'; // v0.25 追加修正
  $('about').style.display = name === 'about' ? 'block' : 'none'; // v0.38 本作品について
  if (name === 'howto') { buildHowList(); showHowList(); } // 2026-12-20 あそびかたのデモ(説明用の動き)を削除したので、止める処理(howStop)も無くした
  $('tDebug').style.display = showDebugBtn() ? '' : 'none';
  $('app').style.visibility = isMenu(name) ? 'hidden' : 'visible'; // 裏の対戦画面を読み上げ・操作の対象から外す
  $('app').classList.toggle('fontIdle',isMenu(name)); // 非表示HUDの文字で未使用のフォントを取得しない。
  // 戦闘の状態・演出・入力を残さない。v0.25 タイトル⇔あそびかた、v0.33 モード⇔キャラ選択⇔対戦設定の行き来では状態を保持する
  if (isMenu(name)) {
    const was = phase; phase = name;
    const keepState = (TITLE_SUB.includes(name) && was === 'title') || (name === 'title' && TITLE_SUB.includes(was))
      || (FLOW_SCREENS.includes(name) && FLOW_SCREENS.includes(was));
    if (!keepState) reset();
  }
  if (name === 'title' && typeof syncTitleAudioUI === 'function') syncTitleAudioUI();
  if (typeof titleFxSync === 'function') titleFxSync(); // 2026-12-17 タイトルの動的演出:タイトルでだけ動かす(離れたら止める)
  if (name === 'news') buildNews();
  if (name === 'credit') { $('credit').scrollTop = 0; const fr = $('credit').querySelector('.paperFrame'); if (fr) fr.scrollTop = 0; } // v0.38 2-1 本文だけスクロールする
  if (name === 'about') { $('about').scrollTop = 0; const fr = $('about').querySelector('.paperFrame'); if (fr) fr.scrollTop = 0; } // v0.38 2-1 本文だけスクロールする
  if (name === 'mode') buildMode();
  if (name === 'setup') buildSetup();
  if (name === 'debug') buildDebug();
  // v0.32/v0.33 画面別 BGM(タイトル/モードは OP 曲継続、キャラ選択/対戦設定/ステージ選択はセレクト曲継続)
  const sk = screenBgmKey(name);
  if (sk) bgmSetLoop(sk, BGM.fadeSwitch);
  else bgmStop(BGM.fadeSwitch);
}
/* ===== v0.14 ステージ選択 =====
   名前・大きさ・地形の小さな絵・説明を並べた一覧(別の画面)。選ぶと閉じて呼び出し元に知らせる。
   ステージを変えても、キャラやチーム編成はそのまま */
function drawStagePreview(cv, id, px) {
  const m = MAPS[id], N = m.N || m.rows.length, k = Math.max(1, Math.floor(px / N)), sz = k * N, dpr = window.devicePixelRatio || 1;
  cv.width = sz * dpr; cv.height = sz * dpr; const c = cv.getContext('2d'); c.scale(dpr, dpr);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (m.objects || {})[m.rows[y][x]], blk = isBlockCh(m, m.rows[y][x]), brk = isBreakCh(m, m.rows[y][x]);
    c.fillStyle = blk ? (o && o.color) || '#4b5470' : (o && o.color) || '#dde1ea'; c.fillRect(x * k, y * k, k, k);
    if (brk) { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x * k, y * k, k, k); c.fillStyle = o.color || '#c8a06a'; c.fillRect(x * k + k * .15, y * k + k * .15, k * .7, k * .7); } // v0.16 壊せる物
  }
  const ss = m.startSets && m.startSets['4'] || [];
  c.fillStyle = '#ff7a59'; for (const p of ss) { c.beginPath(); c.arc(p.x * k, p.y * k, Math.max(1.5, k * .7), 0, Math.PI * 2); c.fill(); }
}
let stagePickCb = null, stagePickInert = [], stagePickOpener = null, stagePickOpenerId = '', stagePickOpenerBox = '';
function restoreStagePickFocus() {
  const target = (stagePickOpener && stagePickOpener.isConnected)
    ? stagePickOpener
    : (stagePickOpenerId && $(stagePickOpenerId))
      || (stagePickOpenerBox && document.querySelector('#' + stagePickOpenerBox + ' [data-stage-pick-trigger]'))
      || null;
  stagePickOpener = null; stagePickOpenerId = ''; stagePickOpenerBox = '';
  if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
}
function openStagePick(cur, cb) {
  stagePickCb = cb;
  const ae = document.activeElement;
  stagePickOpener = (ae && ae !== document.body && !$('stagePick').contains(ae)) ? ae : null;
  stagePickOpenerId = stagePickOpener && stagePickOpener.id ? stagePickOpener.id : '';
  const box = stagePickOpener && stagePickOpener.closest ? stagePickOpener.closest('#debug, #settings, #setup') : null;
  stagePickOpenerBox = box ? box.id : '';
  const list = $('stageList'); list.innerHTML = '';
  for (const id of [...STAGE_IDS, STAGE_RANDOM]) {
    const b = document.createElement('button'); b.className = 'stCard' + (cur === id ? ' on' : ''); b.setAttribute('aria-pressed', cur === id);
    const m = MAPS[id];
    b.innerHTML = (m ? '<canvas></canvas>' : '<div class="rnd">?</div>') + `<div><div class="nm">${id === STAGE_RANDOM ? 'おまかせ' : m.name}${id === STAGE_DATA.default ? ' ★' : ''}<span class="sz">${m ? `${m.N}×${m.N}・床マス ${m.floor + (m.breakable || 0)}${m.breakable ? `(壊せる物 ${m.breakable})` : ''}` : `${STAGE_IDS.length}つから試合ごとに選ぶ`}</span></div>`
      + `<div class="ds">${m ? m.description : '試合が始まるときに、全部のステージから同じ確率で1つ選びます(もう一回のたびに選び直し)。'}</div></div>`;
    if (m) drawStagePreview(b.querySelector('canvas'), id, 72);
    b.onclick = () => { const fn = stagePickCb; closeStagePick(false); if (fn) fn(id); restoreStagePickFocus(); };
    list.appendChild(b);
  }
  const modal = $('stagePick');
  for (const el of stagePickInert) el.inert = false;
  stagePickInert = [];
  for (const el of document.body.children) {
    if (el !== modal && !el.inert) { el.inert = true; stagePickInert.push(el); }
  }
  modal.style.display = 'block'; modal.scrollTop = 0;
  const first = list.querySelector('.stCard.on') || list.querySelector('.stCard') || $('stageBack');
  if (first && typeof first.focus === 'function') {
    first.focus({ preventScroll: true });
    if (typeof first.scrollIntoView === 'function') first.scrollIntoView({ block: 'center' });
  }
}
function closeStagePick(restoreFocus = true) {
  for (const el of stagePickInert) el.inert = false;
  stagePickInert = [];
  $('stagePick').style.display = 'none';
  if (restoreFocus) restoreStagePickFocus();
}
$('stageBack').onclick = () => closeStagePick(true);
// 設定の行(キャラ選択・DEBUG・設定画面で共用):いまのステージの小さな絵と名前のボタン。押すと一覧を開く
function stageRow(cur, onPick) {
  const row = document.createElement('div'); row.className = 'row';
  row.innerHTML = `<label>ステージ</label><div class="stageCur">${MAPS[cur] ? '<canvas></canvas>' : ''}<button class="opt on" data-stage-pick-trigger="1"></button></div>`;
  const b = row.querySelector('button'); b.textContent = MAPS[cur] ? `${stageName(cur)}(${MAPS[cur].N}×${MAPS[cur].N})  ▸ 変える` : `${stageName(cur)}  ▸ 変える`;
  b.onclick = () => openStagePick(cur, onPick);
  if (MAPS[cur]) drawStagePreview(row.querySelector('canvas'), cur, 40);
  return row;
}
// モーダル閉鎖・遷移ボタン共通のタップ貫通防止ヘルパー（オプション・一時停止メニューで共用）
// iOS Safari では pointerup でモーダルを即座に非表示にすると、後続のタッチ由来合成 click が背面要素へ貫通する。
// 1) タッチは touchend で preventDefault() して合成 click 生成自体を抑止する
// 2) 万一同一座標へ合成 click が後発しても、次の pointerdown/touchstart/keydown までの1発だけをキャプチャで吸収する
// 3) マウス・キーボード・プログラム click は標準 click で処理し二重実行を防ぐ
const _modalGhostGuard = { active: false, x: 0, y: 0 };
(() => {
  const clear = () => { _modalGhostGuard.active = false; };
  for (const type of ['pointerdown', 'touchstart', 'keydown']) {
    document.addEventListener(type, clear, { capture: true, passive: true });
  }
  document.addEventListener('click', e => {
    if (!_modalGhostGuard.active) return;
    if (e.detail === 0) { _modalGhostGuard.active = false; return; }
    if (Math.hypot((e.clientX || 0) - _modalGhostGuard.x, (e.clientY || 0) - _modalGhostGuard.y) <= 36) {
      _modalGhostGuard.active = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
})();
function bindModalTapAction(button, { active, run }) {
  if (!button) return;
  const pressed = new Set();
  const inRect = (x, y) => {
    const r = button.getBoundingClientRect();
    return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  button.addEventListener('click', e => {
    if (!active()) return;
    run();
  });
  button.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || !active()) return;
    pressed.add(e.pointerId);
    try { button.setPointerCapture(e.pointerId); } catch (_) {}
  });
  button.addEventListener('touchend', e => {
    if (!pressed.size || !active()) return;
    const t = e.changedTouches && e.changedTouches[0];
    if (t && inRect(t.clientX, t.clientY)) e.preventDefault();
  }, { passive: false });
  button.addEventListener('pointerup', e => {
    if (!pressed.delete(e.pointerId) || !active()) return;
    if (!inRect(e.clientX, e.clientY)) return;
    e.preventDefault();
    _modalGhostGuard.active = true;
    _modalGhostGuard.x = e.clientX;
    _modalGhostGuard.y = e.clientY;
    run();
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, e => pressed.delete(e.pointerId));
  }
}
