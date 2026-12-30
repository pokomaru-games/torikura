// tric crac js/ui/settings.js — オプション画面（一般・サウンド・サントラ）
'use strict';
// 共通設定は一般・サウンド、音楽プレイヤーはサントラ、PC専用でキーコンフィグ。DEBUG対戦では一般に詳細ルールを加える。
// 2026-12-20 UI追加調整:「操作」タブを新設(一般の次)。スマホはボタン配置(プレビュー)、PC は既存のキーコンフィグ(旧「キーコンフィグ」タブ)を出す。
//   PC でキーコンフィグを使えないとき(読み込み失敗など)は、中身が無いのでタブを出さない(旧 pcOnly と同じ扱い)
const SET_TABS_BASE = [
  { id: 'general', label: '一般', groups: ['display'] },
  { id: 'control', label: '操作', groups: ['control'], control: true },
  { id: 'sound', label: 'サウンド', groups: ['sound'] },
  { id: 'tracks', label: 'サントラ', groups: [] },
];
const setIsTouch = () => typeof isTouchBattleHud === 'function' && isTouchBattleHud();
let setTab = 'general';
function getSetTabs() {
  if(setFrom==='pause')return SET_TABS_BASE.filter(t=>t.id==='sound');
  const pcOk = typeof isKeyConfigAvailable === 'function' ? isKeyConfigAvailable() : true;
  const tabs = SET_TABS_BASE.filter(t => !t.control || setIsTouch() || pcOk);
  if (DEBUG.on && setFrom === 'battle') tabs[0] = { ...tabs[0], groups: [...tabs[0].groups, 'match', 'game'] };
  return tabs;
}
function selectSettingsTab(tabId, { focusTab = false } = {}) {
  const tabs = getSetTabs();
  const next = tabs.some(t => t.id === tabId) ? tabId : tabs[0].id;
  const changed = setTab !== next;
  if (changed && typeof cancelKeyConfigCapture === 'function') { cancelKeyConfigCapture(); kcState.confirmReset = false; kcState.notice = null; }
  if (changed && setTab === 'tracks') stopTrackPreview();
  setTab = next;
  buildSettings({ focusTabId: focusTab ? next : null });
  if (changed && $('setBody')) $('setBody').scrollTop = 0;
}
function buildSettings({ focusTabId = null } = {}) {
  const root = $('settings'), tabBox = $('setTabs'), box = $('setRows'), body = $('setBody');
  const tabs = getSetTabs();
  if (!tabs.some(t => t.id === setTab)) setTab = tabs[0].id;
  const curTab = tabs.find(t => t.id === setTab) || tabs[0];
  let focusSel = focusTabId ? `.setTab[data-tab="${focusTabId}"]` : null;
  if (!focusSel && root) {
    const ae = document.activeElement;
    if (ae && root.contains(ae)) {
      if (ae.classList.contains('setTab') && ae.dataset.tab) focusSel = `.setTab[data-tab="${ae.dataset.tab}"]`;
      else if (ae.classList.contains('opt') && ae.dataset.key != null && ae.dataset.val != null) focusSel = `.opt[data-key="${ae.dataset.key}"][data-val="${ae.dataset.val}"]`;
      else if (ae.tagName === 'SELECT' && ae.dataset.key) focusSel = `select[data-key="${ae.dataset.key}"]`;
    }
  }
  root.dataset.tab=curTab.id;
  tabBox.innerHTML = '';
  for (let i = 0; i < tabs.length; i++) {
    const t = tabs[i], active = t.id === curTab.id;
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.className = 'tc-tab setTab' + (active ? ' on' : ''); // 2026-12-17 第三弾:共通のタブ(選択中は aria-selected で共通の見た目)
    tb.id = 'setTab_' + t.id;
    tb.dataset.tab = t.id;
    tb.setAttribute('role', 'tab');
    tb.setAttribute('aria-selected', String(active));
    tb.setAttribute('aria-controls', 'setBody');
    tb.tabIndex = active ? 0 : -1;
    tb.textContent = t.label;
    tb.onclick = () => selectSettingsTab(t.id, { focusTab: true });
    tb.onkeydown = e => {
      let idx = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') idx = (i + 1) % tabs.length;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') idx = (i - 1 + tabs.length) % tabs.length;
      else if (e.key === 'Home') idx = 0;
      else if (e.key === 'End') idx = tabs.length - 1;
      if (idx >= 0) { e.preventDefault(); selectSettingsTab(tabs[idx].id, { focusTab: true }); }
    };
    tabBox.appendChild(tb);
  }
  if (body) body.setAttribute('aria-labelledby', 'setTab_' + curTab.id);

  box.innerHTML = '';
  const dbgRules = DEBUG.on && setFrom === 'battle';
  const groups = curTab.groups;
  // UI 専用の項目(UI_SET_EXTRA)は、同じ群(g)の SET_DEF の最後の項目の直後に並べる(2026-12-19 配信コメント欄:表示の群にまとめる)
  const setRowsDef = [...SET_DEF];
  for (const d of UI_SET_EXTRA) { let at = -1; setRowsDef.forEach((x, i) => { if (x.g === d.g) at = i; }); setRowsDef.splice(at < 0 ? setRowsDef.length : at + 1, 0, d); }
  for (const d of setRowsDef) {
    if (!groups.includes(d.g) || (dbgRules && d.key === 'cpu')) continue; // DEBUGのCPUの強さはCPUごとの設定を使う
    if (d.key && FIXED_OPTION_KEYS.has(d.key)) continue; // v0.35 廃止済み表示設定は出さない
    if (d.touchOnly && !(typeof isTouchBattleHud === 'function' && isTouchBattleHud())) continue; // 2026-12-20 ボタン配置:スマホ(タッチ操作)だけに出す
    if (d.h) {
      if (dbgRules && ['game', 'match'].includes(d.g)) { const h = document.createElement('h3'); h.textContent = `${d.h}(DEBUG)`; box.appendChild(h); }
      continue;
    }
    const isOpt = OPTION_KEYS.includes(d.key) || UI_EXTRA_KEYS.includes(d.key), cur = isOpt ? OPTIONS[d.key] : DEBUG.cfg.rules[d.key];
    const row = document.createElement('div'); row.className = 'row'; row.dataset.setting=d.key;
    const isTouch = typeof isTouchBattleHud === 'function' && isTouchBattleHud();
    const noteText = d.key === 'move'
      ? (isTouch ? '' : (typeof formatMoveKeysSummary === 'function' ? `PCでは、${formatMoveKeysSummary()}で移動、${formatActionKeys('fire')}でCRAC(Cはクリックした場所へ移動)。` : d.note))
      : d.note;
    row.innerHTML = `<label>${d.label}</label><div class="opts"></div>` + (noteText ? `<div class="note">${noteText}</div>` : '');
    if (d.stage) { box.appendChild(stageRow(cur, v => { DEBUG.cfg.rules[d.key] = v; dbgSave(); syncRules(); buildSettings(); })); continue; } // v0.14 ステージは一覧の画面で選ぶ
    if (d.sel) { // 選択肢の多い項目(v0.13 被弾の秒数)はリストで選ぶ
      const s = document.createElement('select'); s.className = 'optSel'; s.dataset.key = d.key;
      for (const [v, t] of d.opts) s.appendChild(new Option(t, String(v), false, v === cur));
      s.onchange = () => { DEBUG.cfg.rules[d.key] = +s.value; dbgSave(); syncRules(); buildSettings(); };
      row.querySelector('.opts').appendChild(s); box.appendChild(row); continue;
    }
    for (const [v, t] of d.opts) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tc-btn tc-btn--toggle opt' + (cur === v ? ' on' : ''); b.textContent = optText(d, v, t); // 第三弾:共通の選ぶボタン(aria-pressed)
      b.dataset.key = d.key; b.dataset.val = String(v);
      b.setAttribute('aria-pressed', String(cur === v));
      if (d.key === 'btnLayout') { b.classList.add('btnLayoutPick'); b.setAttribute('aria-label', optText(d, v, t).replace('★', '(初期設定)') + 'の配置'); b.innerHTML = btnLayoutPreview(v, optText(d, v, t)); } // 2026-12-20 ボタン配置:配置のプレビューごと選ぶ
      b.onclick = () => { if (isOpt) setOption(d.key, v); else { DEBUG.cfg.rules[d.key] = v; dbgSave(); syncRules(); } buildSettings(); };
      row.querySelector('.opts').appendChild(b);
    }
    box.appendChild(row);
  }
  if (setTab === 'sound') buildMixControls(box);
  if (setTab === 'tracks') buildTrackList(box);
  if (setTab === 'control' && !setIsTouch() && typeof buildKeyConfig === 'function') buildKeyConfig(box); // PC の操作タブ=キーコンフィグ
  padInput.settings(box); // コントローラーがあるときだけ、操作タブの先頭にボタン設定を足す(js/ui/gamepad.js)
  if (!storageOK) { const n = document.createElement('div'); n.className = 'note'; n.textContent = 'この開き方では端末に保存できません(ページを閉じると元に戻ります)。'; box.appendChild(n); }
  if (setTab === 'general') buildDataReset(box);
  if (focusSel && root) {
    const target = root.querySelector(focusSel);
    if (target) target.focus({ preventScroll: true });
  }
}
/* 2026-12-29 ゲームデータの初期化(指示書「Ver.0.3.2 第六次試作」)。一般タブの最下部のボタン → 確認の窓 → とりくらの保存(SAVE_KEYS)だけを消して、ページを読み込み直す(初めて起動したときと同じ状態)。
   はじめに選ばれているのは「キャンセル」。窓が出た直後の続けて押した分は受け付けない */
function buildDataReset(box) {
  const row = document.createElement('div'); row.className = 'row dataResetRow';
  row.innerHTML = '<label>ゲームデータの初期化</label><div class="opts"></div><div class="note">設定や進み具合を消して、初めて起動したときの状態に戻します。</div>';
  const b = document.createElement('button'); b.type = 'button'; b.id = 'dataResetOpen'; b.className = 'tc-btn dataResetBtn'; b.textContent = '初期化する…'; b.onclick = openDataReset;
  row.querySelector('.opts').appendChild(b); box.appendChild(row);
}
const dataReset = { el: null, at: 0 };
const dataResetOpen = () => !!(dataReset.el && !dataReset.el.hidden);
function openDataReset() {
  if (!dataReset.el) {
    const el = dataReset.el = document.createElement('div'); el.id = 'dataReset'; el.hidden = true;
    el.innerHTML = '<div class="tc-modal drBox" role="alertdialog" aria-modal="true" aria-labelledby="drTitle" aria-describedby="drText"><h2 id="drTitle">ゲームデータを初期化しますか？</h2>'
      + '<div id="drText"><p>この端末に保存した次のデータをすべて消します。</p><ul><li>オプション・音量・キーやボタンの割り当て</li><li>対戦の設定</li><li>進み具合と、解放した要素</li></ul><p class="drWarn">この操作は取り消せません。</p></div>'
      + '<p class="drError" role="alert" hidden>初期化できませんでした。ブラウザの設定で、保存が禁止されていないか確かめてください。</p>'
      + '<div class="drBtns"><button type="button" class="tc-btn tc-btn--back" id="dataResetCancel">キャンセル</button><button type="button" class="tc-btn drGo" id="dataResetGo">初期化する</button></div></div>';
    $('settings').appendChild(el);
    $('dataResetCancel').onclick = closeDataReset;
    $('dataResetGo').onclick = () => { if (performance.now() - dataReset.at < 500) return; if (eraseSaveData()) location.reload(); else el.querySelector('.drError').hidden = false; };
    window.addEventListener('keydown', e => { // 窓が出ている間は、後ろの画面へ渡さない
      if (!dataResetOpen()) return; const l = [$('dataResetCancel'), $('dataResetGo')], i = l.indexOf(document.activeElement), arrow = /^Arrow/.test(e.code);
      e.stopPropagation(); if (e.code === 'Escape') { e.preventDefault(); closeDataReset(); } else if (e.code === 'Tab' || arrow) { e.preventDefault(); l[i === 0 ? 1 : 0].focus(); } else if (i < 0 || e.repeat) e.preventDefault();
    }, true);
  }
  dataReset.el.querySelector('.drError').hidden = true; dataReset.el.hidden = false; dataReset.at = performance.now(); $('dataResetCancel').focus({ preventScroll: true });
}
function closeDataReset() { if (!dataResetOpen()) return; dataReset.el.hidden = true; const b = $('dataResetOpen'); if (b) b.focus({ preventScroll: true }); }
/* 2026-12-20 ボタン配置のプレビュー(指示書「タイプA・Bそれぞれの配置プレビューを横並び。実際のゲーム内のボタンアイコン。全体をタップして選択。選択中は枠線・チェック」)。
   盾の絵は試合のパリィボタン(#parryBtn)の SVG をそのまま写す。色・文字は css/70_settings_stage.css の .blpBtn(試合のボタンの色に合わせた)。
   プレビューはオプション画面の中のただの絵(ボタンの id・入力の処理を持たない)なので、押してもゲームの操作は起きない(選ぶボタンの 1 回のクリックだけ) */
function btnLayoutPreview(v, label) {
  const shield = (document.querySelector('#parryBtn .shieldIcon') || { outerHTML: '' }).outerHTML;
  return `<span class="blpStage" aria-hidden="true"><span class="blpBtn blpFire">CRAC</span><span class="blpBtn blpParry">${shield}<span>パリィ</span></span><span class="blpBtn blpSkill"><b>固有技</b></span></span>`
    + `<span class="blpName">${label}</span><span class="blpCheck" aria-hidden="true">✓</span>`;
}
// from: 'title'(閉じるとタイトルへ) / 'battle'(対戦は一時停止。閉じると盤面をリセットし、カウントダウンからやり直す)
function openSettings(from) {
  if (from === 'battle') { if (typeof cancelMatchLoad === 'function') cancelMatchLoad(); jingleStop(); voiceStop(); if (typeof crowdStop === 'function') crowdStop(); bgmStop(0.3); } // 対戦中に設定を開いたときは停止。タイトル・DEBUGからはOP曲を継続
  if (typeof cancelKeyConfigCapture === 'function') { kcState.capture = null; kcState.confirmReset = false; kcState.notice = null; }
  setFrom = from; setTab = 'general'; releaseInputs(); buildSettings();
  const dbg = DEBUG.on && from === 'battle';
  $('setTitle').textContent = dbg ? 'オプション・ルール(DEBUG)' : 'オプション';
  $('setNote').textContent = (from === 'battle' ? '対戦は一時停止中です。閉じると最初からやり直します(カウントダウンから)。' : '') +
    (dbg ? 'DEBUG対戦なので詳細ルールも変えられます(通常の対戦には影響しません)。' : '') + '★は初期設定です。';
  $('setToTitle').style.display = from === 'battle' ? 'block' : 'none';
  $('settings').style.display = 'block';
  if ($('setBody')) $('setBody').scrollTop = 0;
}
$('btnSet').onclick = () => { if (!isMenu(phase)) openSettings('battle'); };
function closeSettings() { if (typeof cancelKeyConfigCapture === 'function') { kcState.capture = null; kcState.confirmReset = false; kcState.notice = null; } if(setFrom==='pause'){closePauseSound();return;}stopTrackPreview(); $('settings').style.display = 'none'; if (setFrom === 'battle') newMatch(); else if (setFrom === 'debug') buildDebug(); else showScreen('title'); }
// スクロール直後に互換clickが来ない場合も閉じ、iOS Safariでの背面へのタップ貫通を抑止する共通バインド。
bindModalTapAction($('closeSet'), { active: () => settingsOpen() && setFrom !== 'pause', run: closeSettings });
$('setToTitle').onclick = () => { if (typeof cancelKeyConfigCapture === 'function') { kcState.capture = null; kcState.confirmReset = false; kcState.notice = null; } stopTrackPreview(); $('settings').style.display = 'none'; showScreen('title'); };
$('btnReset').onclick = () => { ensureAudio(); if (!isMenu(phase)) newMatch(); };


function settingsButton(text, run, cls = 'tc-btn tc-btn--toggle opt') { // 2026-12-17 第三弾:共通のボタン(既定は選ぶボタン)
  const button = document.createElement('button');
  button.type = 'button';
  button.className = cls;
  button.textContent = text;
  button.onclick = run;
  return button;
}
function buildMixControls(box) {
  // v0.38 2-1 各音量の百分率の右に、スピーカーの個別ミュートボタン(ON=消音 🔇 ／ OFF=消音解除 🔊)。押しても音量の値は変えない。
  // 一括ミュートとは独立(一括ミュートを解いても、個別ミュートはそのまま)
  const panel=document.createElement('section');panel.className='mixPanel';
  const heading=document.createElement('h3');heading.textContent='音量設定';panel.append(heading);box.append(panel);
  // 2026-12-19 オプションの文言修正:表示名だけ BGM→音楽・SE→効果音・VOICE→ボイス・CROWD→観客音(チャンネル名・保存キーは同じ)
  for (const [ch, title] of [['bgm','音楽'], ['sound','効果音'], ['voice','ボイス'], ['crowd','観客音']]) {
    const key = ch + 'Volume', muteKey = ch + 'Muted';
    const row = document.createElement('div');
    row.className = 'mixRow';
    row.dataset.mix = ch;
    const label = document.createElement('label');
    label.htmlFor = 'mixVol_' + ch;
    label.textContent = title; // 2026-12-20 指示書(音量表記の修正漏れ):「音楽音量」などから「音楽」「効果音」「ボイス」「観客音」へ。見出し「音量設定」の下なので「音量」を付けない
    const input = document.createElement('input');
    input.type = 'range'; input.min = 0; input.max = 100; input.step = 5; input.value = OPTIONS[key];
    input.id = 'mixVol_' + ch; input.className = 'tc-slider'; // 第三弾:共通のスライダー(埋まる幅は CSS で --level から取る)
    const output = document.createElement('output');
    output.htmlFor = input.id;
    const update = () => { output.value = input.value + '%'; input.style.setProperty('--level',input.value+'%'); };
    input.oninput = () => { saveMix({ [key]: Number(input.value) }); update(); };
    update();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tc-btn tc-btn--toggle mixMute';
    btn.dataset.mixMute = ch;
    const showBtn = () => {
      const m = OPTIONS[muteKey];
      row.classList.toggle('muted',m);
      btn.innerHTML = typeof tcIconHtml === 'function' ? tcIconHtml(m ? 'speaker-off' : 'speaker-on') : (m ? '🔇' : '🔊');
      btn.classList.toggle('on', m);
      btn.setAttribute('aria-pressed', String(m));
      btn.setAttribute('aria-label', title + 'の個別ミュート');
      btn.title = title + (m ? '：消音中（押すと消音を解除）' : '：押すと消音');
    };
    btn.onclick = () => { saveMix({ [muteKey]: !OPTIONS[muteKey] }); showBtn(); };
    showBtn();
    row.append(label, input, output, btn);
    panel.append(row);
  }
  const mixNote = document.createElement('div');
  mixNote.className = 'note';
  mixNote.textContent = 'ボイスを消音にするか 0% にすると、対戦の開始・終盤・終了は効果音で知らせます。';
  panel.append(mixNote);
  // v0.37 レビュー対応:ON/OFF を色だけでなく文字でも示す
  const showMute = () => {
    mute.textContent = '一括ミュート：' + (OPTIONS.muted ? 'ON（すべて消音中）' : 'OFF');
    mute.setAttribute('aria-pressed', OPTIONS.muted);
    mute.classList.toggle('on', OPTIONS.muted);
  };
  const mute = settingsButton('', () => { saveMix({ muted: !OPTIONS.muted }); showMute(); });
  mute.dataset.mix = 'mute';
  showMute();
  const actions=document.createElement('div');actions.className='mixActions';
  const reset=settingsButton('サウンド設定を初期化', () => { saveMix(MIX_DEFAULT); buildSettings({ focusTabId: 'sound' }); }, 'tc-btn tc-btn--back opt');
  reset.dataset.mixReset='true';actions.append(mute,reset);box.append(actions);
}
function buildTrackList(box) { mountSoundtrack(box); }

// 正式採用フォントに固定。検証用の一時適用は保存しておらず、旧設定の未知キーも読み込まない。
const SYSTEM_FONT_FAMILY = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
const STD_FONT_FAMILY = 'TricBIZUDGothic, ' + SYSTEM_FONT_FAMILY;
const canvasFontFamily = STD_FONT_FAMILY;
