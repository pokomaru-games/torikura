// tric crac js/ui/match_setup.js — 対戦モード・対戦設定(2026-12-15 キャラ選択を対戦設定へ統合。参加キャラのカード4枚＋キャラクター選択ポップアップ＋おまかせ)(v0.35 の UI スクリプト 5274〜5668 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
// ===== v0.33 対戦準備フロー状態管理(表示と選択状態・内部処理を分離) =====
// 2026-12-15 おまかせ:設定上のおまかせ(pickRandom)と実際の対戦キャラ(selection)を分けて持つ。
//   selection[k] は固定枠なら選んだキャラ、おまかせ枠なら仮のキャラ(固定キャラと重ならない先頭)。対戦開始(newMatch)のたびに
//   おまかせ枠だけを、固定キャラを除いた全キャラから等確率・重複なしで抽選して selection に入れる(drawMatchPicks)。
let selSlot = 0; // 現在編集中の参加枠インデックス(0=1P, 1..3=CPU1..CPU3)
const RANDOM_PICK = '?';
const pickRandom = [false, false, false, false];
const rosterIds = () => CHARACTERS.map(c => c.id);
// 固定枠を前から優先して重複を除き、おまかせ枠には固定キャラと重ならない仮のキャラを入れる(配列をその場で直す)
function normalizePicks(sel, rnd, n) {
  const ids = rosterIds(), used = [];
  for (let k = 0; k < n; k++) {
    if (rnd[k]) continue;
    if (!ids.includes(sel[k]) || used.includes(sel[k])) {
      const later = sel.slice(k + 1, n).filter((v, j) => !rnd[k + 1 + j]);
      const alt = ids.find(id => !used.includes(id) && !later.includes(id)) || ids.find(id => !used.includes(id));
      if (alt) sel[k] = alt;
    }
    used.push(sel[k]);
  }
  for (let k = 0; k < n; k++) {
    if (!rnd[k]) continue;
    if (!ids.includes(sel[k]) || used.includes(sel[k])) { const alt = ids.find(id => !used.includes(id)); if (alt) sel[k] = alt; }
    used.push(sel[k]);
  }
}
// 固定キャラの持ち主(おまかせ枠の仮のキャラは数えない)
const fixedOwnerOf = (sel, rnd, n, charId) => { for (let k = 0; k < n; k++) if (!rnd[k] && sel[k] === charId) return k; return -1; };
// 参加枠へキャラ(または RANDOM_PICK)を入れる。使用中の固定キャラは枠同士で入れ替え(元の枠がおまかせなら相手の枠がおまかせになる)。
// おまかせの選択は入れ替えをしない(複数の枠をおまかせにできる)
function assignPick(sel, rnd, n, slot, charId) {
  if (slot < 0 || slot >= n) return false;
  if (charId === RANDOM_PICK) {
    if (rnd[slot]) return false;
    rnd[slot] = true; normalizePicks(sel, rnd, n); return true;
  }
  if (!rosterIds().includes(charId)) return false;
  const owner = fixedOwnerOf(sel, rnd, n, charId);
  if (owner === slot) return false;
  if (owner >= 0) { if (rnd[slot]) rnd[owner] = true; else sel[owner] = sel[slot]; }
  sel[slot] = charId; rnd[slot] = false;
  normalizePicks(sel, rnd, n);
  return true;
}
// おまかせ枠の抽選:固定キャラを除いた全キャラを等確率で並べ替え、おまかせ枠へ前から入れる(4人に重複なし)
function drawRandomPicks(sel, rnd, n, rng = Math.random) {
  const fixed = []; for (let k = 0; k < n; k++) if (!rnd[k]) fixed.push(sel[k]);
  const pool = rosterIds().filter(id => !fixed.includes(id));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  let p = 0; for (let k = 0; k < n; k++) if (rnd[k] && p < pool.length) sel[k] = pool[p++];
  return sel;
}
// 通常対戦の開始・再戦(newMatch)で呼ぶ。DEBUG対戦・練習場では呼ばない
function drawMatchPicks() {
  const n = nPlayers();
  if (!pickRandom.slice(0, n).some(Boolean)) return false;
  drawRandomPicks(selection, pickRandom, n);
  return true;
}
const MATCH_SETUP_STATE = {
  getMode: () => modeById(modeId),
  getTeamFormat: () => teamFormatOf(RULES),
  getSlotCount: () => nPlayers(),
  getActiveSlot: () => { const n = nPlayers(); if (selSlot < 0 || selSlot >= n) selSlot = 0; return selSlot; },
  selectSlot(slot) {
    const n = nPlayers();
    selSlot = Math.max(0, Math.min(n - 1, slot | 0));
    return selSlot;
  },
  getCharOwner(charId) { return fixedOwnerOf(selection, pickRandom, nPlayers(), charId); },
  isRandom: slot => !!pickRandom[slot],
  // キャラ選択では全モード(2人・4人・チーム)で重複選択不可(固定枠どうし。おまかせ枠は対戦開始時に重複なしで抽選)
  ensureNoDuplicates() { normalizePicks(selection, pickRandom, nPlayers()); },
  // 選択中枠へ即時反映。使用中キャラを選んだ場合は枠同士で入れ替え(重複不可)。charId に RANDOM_PICK でおまかせ
  assignCharToSlot(slot, charId) { return assignPick(selection, pickRandom, nPlayers(), slot, charId); },
  // CPU全員おまかせ:1P は変えず、CPU の枠だけおまかせにする
  setCpuAllRandom() { const n = nPlayers(); for (let k = 1; k < n; k++) pickRandom[k] = true; normalizePicks(selection, pickRandom, n); },
  getSelectSlots() {
    this.ensureNoDuplicates();
    return slotInfos(selection, pickRandom);
  },
  setTeamRatio(fmt) {
    const teamMode = modeById('team');
    if (teamMode.teamFormats && teamMode.teamFormats.includes(fmt)) {
      teamFmtSel = fmt;
      if (modeId === 'team') syncRules();
    }
  },
  enterMode(id) {
    const m = modeById(id);
    if (m.disabled) return false;
    setMode(m.id, !!m.teamFormats);
    if (selSlot >= nPlayers()) selSlot = 0;
    this.ensureNoDuplicates();
    return true;
  },
  setDifficulty(v) { setNormal('cpu', v); },
  toggleCpuBrain() { setCpuBrain(cpuBrain === 'std' ? 'legacy' : 'std'); },
  setStage(id) { setNormal('map', id); },
  cycleStage(dir) {
    const all = [...STAGE_IDS, STAGE_RANDOM];
    const idx = Math.max(0, all.indexOf(NORMAL.map));
    const next = all[(idx + dir + all.length) % all.length];
    setNormal('map', next);
    return next;
  },
};
// 参加枠の表示用情報(対戦設定のカード・ポップアップのタブで共用。sel/rnd は本体またはポップアップの仮状態)
function slotInfos(sel, rnd) {
  const n = nPlayers(), tf = teamFormatOf(RULES);
  const t0Size = tf ? tf.sizes[0] : 0;
  return Array.from({ length: n }, (_, slot) => {
    const teamIndex = tf ? (slot < t0Size ? 0 : 1) : -1;
    return {
      slot,
      isHuman: slot === 0,
      isRandom: !!rnd[slot],
      shortLabel: slot === 0 ? '1P' : 'CPU' + slot,
      label: slot === 0 ? '1P (あなた)' : 'CPU' + slot,
      charId: sel[slot],
      char: charById(sel[slot]),
      teamIndex,
      teamLabel: teamIndex === 0 ? 'あなたのチーム' : teamIndex === 1 ? 'あいてのチーム' : '',
      teamColor: teamIndex >= 0 ? teamColorOf(teamIndex) : null,
    };
  });
}
const charMarkOf = ch => USE_EMOJI_MARK ? ch.mark : ch.markAlt;
const charMarkCls = ch => [...charMarkOf(ch).replace(/\ufe0f/g, '')].length > 1 ? ' mkWide' : ''; // 2026-12-25 絵文字2つ以上の推しマークは、丸の中で折り返さず小さく1行に
const teamRatioText = fmt => fmt === '3v1' ? '3 : 1' : fmt === '2v2' ? '2 : 2' : fmt === '1v3' ? '1 : 3' : (TEAM_FORMATS[fmt] ? TEAM_FORMATS[fmt].label : fmt);
function segs(n) { let s = ''; for (let k = 1; k <= 5; k++) s += `<i class="${k <= n ? 'on' : ''}"></i>`; return s; }

// 対戦モード選択(v0.12追加改修 / v0.33再構成:チーム人数比率もここで指定)
function buildMode() {
  const list = $('modeList');
  let focusSel = null;
  const ae = document.activeElement;
  if (ae && list.contains(ae)) {
    const c = ae.closest('.modeCard'), md = c && c.dataset.mode;
    if (md) {
      if (ae.classList.contains('teamFmtBtn') && ae.dataset.fmt) focusSel = `.modeCard[data-mode="${md}"] .teamFmtBtn[data-fmt="${ae.dataset.fmt}"]`;
      else if (ae.classList.contains('modeTeamGo')) focusSel = `.modeCard[data-mode="${md}"] .modeTeamGo`;
      else if (ae === c) focusSel = `.modeCard[data-mode="${md}"]`;
    }
  }
  list.innerHTML = '';
  for (const m of MATCH_MODES) {
    const n = m.match.players, dot = c => {
      const ic = charIconImg(c.id);
      return `<i data-char-icon="${c.id}" style="background-color:${c.color}">${ic ? `<img src="${ic.src}" alt="">` : ''}</i>`;
    };
    let icon;
    if (m.icon === 'team') {
      const [a, b2, c, d] = CHARACTERS.slice(0, 4), tm = (x, y, col) => `<span class="tm" style="background:${col}44;border:1px solid ${col}">${dot(x)}${dot(y)}</span>`;
      icon = `<span class="dots team">${tm(a, b2, teamColorOf(0))}<span class="vs">VS</span>${tm(c, d, teamColorOf(1))}</span>`;
    } else if (m.icon === 'story') icon = '<span class="dots story">📖</span>';
    else if (m.icon === 'challenge') icon = '<svg class="trophy" viewBox="0 0 48 48"><path d="M13 11H5v5c0 6 4 10 10 10M35 11h8v5c0 6-4 10-10 10" fill="none" stroke="#E0A52E" stroke-width="3.5"/><path d="M12 6h24v12c0 9-5 15-12 15S12 27 12 18z" fill="#FFD866" stroke="#B87A16" stroke-width="2"/><path d="M17 10v8c0 5 1.5 8 4 10" fill="none" stroke="#FFF6CF" stroke-width="3" stroke-linecap="round"/><path d="M21.5 33h5v5h-5z" fill="#E0A52E"/><path d="M14 38h20v5H14z" fill="#FFD866" stroke="#B87A16" stroke-width="2"/></svg>';
    else { const dots = CHARACTERS.slice(0, n).map(dot); if (n === 2) dots.splice(1, 0, '<span class="vs">VS</span>'); icon = `<span class="dots n${n}">${dots.join('')}</span>`; }
    const card = document.createElement('div');
    card.className = 'modeCard' + (m.disabled ? ' soon' : '') + (!m.disabled && modeId === m.id ? ' cur' : '');
    card.dataset.mode = m.id;
    if (!m.disabled) { card.setAttribute('role', 'button'); card.tabIndex = 0; }
    else card.setAttribute('aria-disabled', 'true');
    card.innerHTML =
      `<div class="modeCardTop">` +
        `<span class="modeIcon" aria-hidden="true">${icon}</span>` +
        `<span class="modeText">${m.disabled ? '' : `<span class="modeKind">${m.teamFormats ? 'チーム戦' : '個人戦'}</span>`}<span class="nm">${m.label}${m.disabled && !m.cast ? '<span class="soonTag">準備中</span>' : ''}</span>${m.desc ? `<span class="ds">${m.desc}</span>` : ''}${m.cast ? `<span class="cast">${m.cast}</span>` : ''}</span>` +
      `</div>`;
    if (m.teamFormats && m.teamFormats.length > 1) {
      const bar = document.createElement('div'); bar.className = 'modeTeamBar';
      bar.innerHTML = `<span class="modeTeamLbl">チーム編成</span><div class="modeTeamBtns"></div>`;
      const btns = bar.querySelector('.modeTeamBtns');
      for (const fmt of m.teamFormats) {
        const fb = document.createElement('button');
        fb.type = 'button';
        fb.className = 'tc-btn tc-btn--toggle tc-btn--sm teamFmtBtn' + (teamFmtSel === fmt ? ' on' : '');
        fb.dataset.fmt = fmt;
        fb.textContent = teamRatioText(fmt);
        fb.setAttribute('aria-pressed', String(teamFmtSel === fmt));
        fb.onclick = e => {
          e.stopPropagation();
          ensureAudio();
          MATCH_SETUP_STATE.setTeamRatio(fmt);
          buildMode();
        };
        btns.appendChild(fb);
      }
      const goBtn = document.createElement('button');
      goBtn.type = 'button'; goBtn.className = 'tc-btn tc-btn--primary tc-btn--sm modeTeamGo'; goBtn.textContent = 'この編成で設定へ ≫';
      goBtn.onclick = e => {
        e.stopPropagation();
        ensureAudio();
        if (MATCH_SETUP_STATE.enterMode(m.id)) showScreen('setup');
      };
      bar.appendChild(goBtn);
      card.appendChild(bar);
    }
    if (!m.disabled) {
      const go = () => { ensureAudio(); if (MATCH_SETUP_STATE.enterMode(m.id)) showScreen('setup'); };
      card.onclick = go;
      card.onkeydown = e => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(); } };
    }
    list.appendChild(card);
  }
  if (focusSel) {
    const target = list.querySelector(focusSel);
    if (target) target.focus({ preventScroll: true });
  }
}

// 全身の正面画像(カード・ポップアップ共用)。表示の大きさは CSS の --u(入れ物の大きさから決める1単位)× --hh。
// --hh = 画像の高さ × CHAR_VISUAL.scale ÷ refSpriteH なので、正式採用の表示身長の比率(標準155.3px・小柄135.1px)を保つ
// 2026-12-20 Ver.0.2.0 おまかせの画像(ASSETS.ui.omakase。黒フードに白い「？」)。読み込めるまで・読めないときは従来の「？」の丸を出す。
//   全身の表示:背丈 hh=0.95(画像の高さ 247px ÷ 基準 260px。既存 7 人の表示上の背丈 0.78〜1.04 の中ほど)、足元 ax・ay は tools/build_omakase_assets.py で測った値
//   (docs/release_v020_logs/omakase_build.json)。抽選の処理・キャラクターの登録は変えていない(確定後は実際のキャラクターの画像になる)
const OMAKASE_VIS = { hh: 247 / 260, ax: 0.4863, ay: 1 };
const omakaseImg = (() => {
  const o = ASSETS.ui && ASSETS.ui.omakase, mk = src => { if (!src) return null; const im = new Image(); im.decoding = 'async'; im.src = src;
    im.addEventListener('load', () => { if (phase === 'setup') buildSetup(); if (castPickOpen()) buildCastPick(); }); return im; };
  return { front: mk(o && o.front), icon: mk(o && o.icon) };
})();
const omakaseReady = im => !!(im && im.complete && im.naturalWidth);
function castHeroHtml(charId, isRandom, alt) {
  if (isRandom) return omakaseReady(omakaseImg.front)
    ? `<img class="castSpr castRndSpr" src="${omakaseImg.front.src}" alt="${alt || ''}" style="--hh:${OMAKASE_VIS.hh.toFixed(4)};--ax:${OMAKASE_VIS.ax};--ay:${OMAKASE_VIS.ay}" draggable="false">`
    : `<div class="castOrb castRnd" aria-hidden="true">?</div>`;
  const ch = charById(charId), vis = charVisualOf(charId), spr = vis ? charSpriteImg(charId, 'front') : null;
  if (spr && vis) {
    const hh = spr.naturalHeight * vis.scale / CHAR_DRAW.refSpriteH;
    const [ax, ay] = (vis.anchors && vis.anchors.front) || [0.5, 0.99];
    return `<img class="castSpr" src="${spr.src}" alt="${alt || ''}" style="--hh:${hh.toFixed(4)};--ax:${ax};--ay:${ay}" draggable="false">`;
  }
  return `<div class="castOrb" aria-hidden="true"><span class="${ch ? charMarkCls(ch).trim() : ''}">${ch ? charMarkOf(ch) : '?'}</span></div>`;
}
const RANDOM_NAME = 'おまかせ';
// 対戦設定画面(v0.33 新設 / 2026-12-15 キャラ選択を統合:参加キャラのカード4枚・CPU全員おまかせ。モード・難易度・ステージは従来どおり)
function buildSetup() {
  const setupRoot = $('setup');
  let focusSel = null;
  const ae = document.activeElement;
  if (ae && setupRoot && setupRoot.contains(ae)) {
    if (ae.classList.contains('diffBtn') && ae.dataset.diff) focusSel = `.diffBtn[data-diff="${ae.dataset.diff}"]`;
    else if (ae.id === 'setupStagePickBtn') focusSel = '#setupStagePickBtn';
    else if (ae.id === 'setupCpuRandom') focusSel = '#setupCpuRandom';
    else if (ae.classList.contains('castCard') && ae.dataset.slot != null) focusSel = `.castCard[data-slot="${ae.dataset.slot}"]`;
    else if (ae.classList.contains('setupArrow')) focusSel = `.setupArrow[aria-label="${ae.getAttribute('aria-label')}"]`;
  }
  const slots = MATCH_SETUP_STATE.getSelectSlots();
  const mode = MATCH_SETUP_STATE.getMode();
  const tf = MATCH_SETUP_STATE.getTeamFormat();

  // 対戦モード・チーム編成の確認表示(変更はモード選択で)
  $('setupModeVal').innerHTML = tf
    ? `<span class="setupModeName">${mode.label}</span><span class="setupModeSub">チーム編成 ${TEAM_FORMATS[RULES.team].label}</span>`
    : `<span class="setupModeName">${mode.label}</span><span class="setupModeSub">${mode.cast}</span>`;

  // 参加キャラクター:全身カード4枚(カード全体を押すとポップアップ)
  const castBox = $('setupCast');
  castBox.innerHTML = '';
  castBox.style.setProperty('--slot-n', String(slots.length));
  castBox.classList.toggle('hasTeam', !!tf);
  for (const s of slots) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'castCard tc-slot-' + s.slot + (s.isHuman ? ' p1' : '') + (s.isRandom ? ' rnd' : '');
    b.dataset.slot = String(s.slot);
    const cc = s.isRandom ? '#ffffff' : s.char.color;
    b.style.setProperty('--cc', cc);
    if (!s.isRandom && isLightCc(cc)) b.classList.add('lightCc');
    if (tf && s.teamColor) b.style.setProperty('--tc', s.teamColor);
    const nm = s.isRandom ? RANDOM_NAME : charDisplayName(s.charId);
    b.setAttribute('aria-label', `${s.label} ${nm}${tf ? ' ' + s.teamLabel : ''}（押すとキャラクターを変更）`);
    b.innerHTML =
      (s.isHuman ? '<span class="castWho">あなた</span>' : '') +
      (tf ? `<span class="castTeam" style="background:${s.teamColor}">${s.teamIndex === 0 ? 'あなた側' : 'あいて側'}</span>` : '') +
      `<span class="castVis" aria-hidden="true"><span class="castSpot"></span><span class="castRing"></span>${castHeroHtml(s.charId, s.isRandom, '')}<span class="castSpotFront"></span></span>` +
      `<span class="castNm">${nm}</span>`;
    b.onclick = () => { ensureAudio(); openCastPick(s.slot); };
    castBox.appendChild(b);
  }
  const cpuRnd = $('setupCpuRandom');
  cpuRnd.hidden = slots.length < 2;
  cpuRnd.onclick = () => { ensureAudio(); MATCH_SETUP_STATE.setCpuAllRandom(); buildSetup(); };

  // CPU-4 CPUの思考の切替(新標準CPUの試作 ⇔ 既存の思考)。押すたびに切り替わり、次の試合から使う
  const brainBtn = $('setupCpuBrain');
  brainBtn.textContent = cpuBrain === 'std' ? '思考：新標準' : '思考：従来';
  brainBtn.title = 'CPUの思考（新標準は試作）。押すと切り替え';
  brainBtn.setAttribute('aria-label', `CPUの思考：${cpuBrain === 'std' ? '新標準（試作）' : '従来'}（押すと切り替え）`);
  brainBtn.onclick = () => { ensureAudio(); MATCH_SETUP_STATE.toggleCpuBrain(); buildSetup(); };

  // CPU難易度選択(EASY / NORMAL / HARD / MASTER)
  const diffBox = $('setupDiff');
  diffBox.innerHTML = '';
  const cpuDef = SET_BY_KEY.cpu;
  for (const [v, t] of cpuDef.opts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tc-btn tc-btn--toggle diffBtn' + (NORMAL.cpu === v ? ' on' : '');
    b.dataset.diff = v;
    b.textContent = t;
    b.setAttribute('aria-pressed', String(NORMAL.cpu === v));
    b.onclick = () => { MATCH_SETUP_STATE.setDifficulty(v); buildSetup(); };
    diffBox.appendChild(b);
  }

  // ステージ選択・既存ステージプレビュー(前後切替 + 既存一覧モーダル)
  const stBox = $('setupStage');
  stBox.innerHTML = '';
  const curId = NORMAL.map;
  const m = MAPS[curId];
  const prevBtn = document.createElement('button');
  prevBtn.type = 'button'; prevBtn.className = 'tc-btn tc-btn--secondary setupArrow'; prevBtn.setAttribute('aria-label', '前のステージ'); prevBtn.textContent = '‹';
  prevBtn.onclick = () => { MATCH_SETUP_STATE.cycleStage(-1); buildSetup(); };
  const nextBtn = document.createElement('button');
  nextBtn.type = 'button'; nextBtn.className = 'tc-btn tc-btn--secondary setupArrow'; nextBtn.setAttribute('aria-label', '次のステージ'); nextBtn.textContent = '›';
  nextBtn.onclick = () => { MATCH_SETUP_STATE.cycleStage(1); buildSetup(); };
  const card = document.createElement('button');
  card.type = 'button'; card.className = 'setupStageCard'; card.id = 'setupStagePickBtn';
  card.innerHTML =
    (m ? '<canvas></canvas>' : '<div class="stRnd">?</div>') +
    `<div class="setupStageInfo">` +
      `<div class="setupStageNm">${stageName(curId)}</div>` +
      `<div class="setupStageMeta">${m ? `${m.N}×${m.N}・床 ${m.floor + (m.breakable || 0)}マス` : `全${STAGE_IDS.length}ステージから毎回ランダム`}</div>` +
      `<div class="setupStagePickLbl">タップして一覧からえらぶ ▸</div>` +
    `</div>`;
  if (m) drawStagePreview(card.querySelector('canvas'), curId, 72);
  card.onclick = () => openStagePick(NORMAL.map, v => { MATCH_SETUP_STATE.setStage(v); buildSetup(); });
  stBox.append(prevBtn, card, nextBtn);

  if (focusSel && setupRoot) {
    const target = setupRoot.querySelector(focusSel);
    if (target) target.focus({ preventScroll: true });
  }
}

// ===== 2026-12-15 キャラクター選択ポップアップ =====
// 開いている間の変更は仮状態(castPick.sel / rnd)に持ち、「決定」で全参加枠を一括反映、「キャンセル」「×」・Esc で全部捨てる
const castPick = { open: false, slot: 0, sel: null, rnd: null, from: 0 };
const castPickOpen = () => castPick.open;
function openCastPick(slot) {
  const n = nPlayers();
  MATCH_SETUP_STATE.ensureNoDuplicates();
  castPick.open = true;
  castPick.sel = selection.slice(); castPick.rnd = pickRandom.slice();
  castPick.slot = Math.max(0, Math.min(n - 1, slot | 0)); castPick.from = castPick.slot;
  selSlot = castPick.slot;
  const box = $('castPick');
  box.hidden = false;
  $('setup').inert = true; // 背面の画面を操作・読み上げの対象から外す(タップ貫通・Tab 移動の防止)
  $('castPickScroll').scrollTop = 0;
  buildCastPick();
  const tab = box.querySelector(`.cpTab[data-slot="${castPick.slot}"]`);
  if (tab) tab.focus({ preventScroll: true });
}
function closeCastPick(apply) {
  if (!castPick.open) return;
  if (apply) {
    for (let k = 0; k < castPick.sel.length; k++) { selection[k] = castPick.sel[k]; pickRandom[k] = !!castPick.rnd[k]; }
    MATCH_SETUP_STATE.ensureNoDuplicates();
  }
  castPick.open = false; castPick.sel = castPick.rnd = null;
  $('castPick').hidden = true;
  $('setup').inert = false;
  if (phase === 'setup') {
    buildSetup();
    const card = $('setupCast').querySelector(`.castCard[data-slot="${castPick.from}"]`);
    if (card) card.focus({ preventScroll: true });
  }
}
function buildCastPick() {
  if (!castPick.open) return;
  const n = nPlayers(), tf = MATCH_SETUP_STATE.getTeamFormat();
  const slots = slotInfos(castPick.sel, castPick.rnd);
  const act = slots[castPick.slot];
  const box = $('castPick');
  // 参加枠タブ
  const tabs = $('castPickTabs');
  const fa = document.activeElement, tabFocus = fa && tabs.contains(fa) ? fa.dataset.slot : null;
  tabs.innerHTML = '';
  for (const s of slots) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tc-tab cpTab tc-slot-' + s.slot + (s.slot === castPick.slot ? ' on' : '') + (s.isHuman ? ' p1' : '');
    b.dataset.slot = String(s.slot);
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(s.slot === castPick.slot));
    b.style.setProperty('--cc', s.isRandom ? '#8f9cc8' : s.char.color);
    if (tf && s.teamColor) b.style.setProperty('--tc', s.teamColor);
    b.innerHTML = `${s.shortLabel}<span class="cpTabNow">${s.slot === castPick.slot ? '（選択中）' : ''}</span>`;
    b.setAttribute('aria-label', `${s.label}${s.slot === castPick.slot ? '（選択中）' : ''} ${s.isRandom ? RANDOM_NAME : charDisplayName(s.charId)}`);
    b.onclick = () => { castPick.slot = s.slot; selSlot = s.slot; buildCastPick(); };
    tabs.appendChild(b);
  }
  if (tabFocus != null) { const t = tabs.querySelector(`.cpTab[data-slot="${tabFocus}"]`); if (t) t.focus({ preventScroll: true }); }
  // 詳細(全身・名前・参加枠・固有技・パッシブ)
  const det = $('castPickDetail');
  const cc = act.isRandom ? '#8f9cc8' : act.char.color;
  det.style.setProperty('--cc', cc);
  const nm = act.isRandom ? RANDOM_NAME : charDisplayName(act.charId);
  let info;
  if (act.isRandom) {
    info = `<div class="cpSec"><div class="cpSecHd">おまかせ</div><div class="cpSecTx">バトル開始時に、ほかの枠で選ばれていないキャラクターから等確率で決まります。もう一回のたびに選び直します。</div></div>`;
  } else {
    const sk = SKILLS[act.char.skillId];
    const pas = act.char.trait || (ABILITIES_ENABLED && act.char.passive ? act.char.passive : null);
    info =
      `<div class="cpSec"><div class="cpSecHd">固有技</div>` +
        (sk ? `<div class="cpSecNm">${sk.name}</div><div class="cpSecTx">${sk.desc}<br>40秒で満タン・満タン時に発動。</div>` : `<div class="cpSecNm">なし</div>`) + `</div>` +
      `<div class="cpSec"><div class="cpSecHd">パッシブ</div>` +
        (pas ? `<div class="cpSecNm">${pas.name}</div><div class="cpSecTx">${pas.desc || ''}</div>` : `<div class="cpSecNm">なし</div>`) + `</div>`;
  }
  det.innerHTML =
    `<div class="cpHero"><span class="castVis" aria-hidden="true"><span class="castRing"></span>${castHeroHtml(act.charId, act.isRandom, '')}</span></div>` +
    `<div class="cpInfo">` +
      // 2026-12-17 軽微UI一括改修③:参加枠ラベルを名前の上の行に分け、名前の長さで位置が動かないようにした(高さは CSS で固定)
      `<div class="cpNameRow"><div class="cpPills"><span class="cpSlotPill tc-slot-${act.slot}${act.isHuman ? ' p1' : ''}">${act.label.replace(' (あなた)', '（あなた）')}</span>` +
        (tf ? `<span class="cpTeamPill" style="background:${act.teamColor}">${act.teamLabel}</span>` : '') + `</div><span class="cpName">${nm}</span></div>` +
      info +
    `</div>`;
  // 一覧(先頭に「？／おまかせ」。名前は出さず、推し色・割当ラベル・選択対象の強調)
  const scroll = $('castPickScroll'), keep = scroll.scrollTop;
  const grid = $('castPickGrid');
  const gf = document.activeElement && grid.contains(document.activeElement) ? document.activeElement.dataset.char : null;
  grid.innerHTML = '';
  const mkTile = (id, isRnd) => {
    const owners = isRnd ? slots.filter(s => s.isRandom) : slots.filter(s => !s.isRandom && s.charId === id);
    const isOn = isRnd ? act.isRandom : (!act.isRandom && act.charId === id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cpTile' + (isRnd ? ' rnd' : '') + (isOn ? ' on' : '') + (owners.length && !isOn ? ' used' : '');
    b.dataset.char = isRnd ? RANDOM_PICK : id;
    const ch = isRnd ? null : charById(id);
    b.style.setProperty('--cc', isRnd ? '#8f9cc8' : ch.color);
    if (ch && isLightCc(ch.color)) b.classList.add('lightCc');
    b.setAttribute('aria-pressed', String(isOn));
    b.setAttribute('aria-label', (isRnd ? RANDOM_NAME : charDisplayName(id)) + (owners.length ? '（' + owners.map(o => o.shortLabel).join('・') + '）' : ''));
    const tags = owners.map(o => `<span class="cpOwner tc-slot-${o.slot}${o.slot === castPick.slot ? ' cur' : ''}"${tf && o.teamColor ? ` style="--tc:${o.teamColor}"` : ''}>${o.shortLabel}</span>`).join('');
    const ic = ch ? charIconImg(id) : null;
    b.innerHTML =
      (tags ? `<span class="cpOwners">${tags}</span>` : '') +
      (isRnd
        ? (omakaseReady(omakaseImg.icon) ? `<span class="cpFace hasFace cpRndFace" aria-hidden="true"><img class="charFaceImg" src="${omakaseImg.icon.src}" alt=""></span>` : `<span class="cpFace cpQ" aria-hidden="true">?</span>`) + `<span class="cpRndLbl">おまかせ</span>`
        : `<span class="cpFace${ic ? ' hasFace' : ''}" data-char-face="${id}" aria-hidden="true">${ic ? `<img class="charFaceImg" src="${ic.src}" alt="">` : ''}<span class="mk${charMarkCls(ch)}">${charMarkOf(ch)}</span></span>`) +
      `<span class="cpBar" aria-hidden="true"></span>`;
    b.onclick = () => { if (assignPick(castPick.sel, castPick.rnd, n, castPick.slot, isRnd ? RANDOM_PICK : id)) buildCastPick(); };
    return b;
  };
  grid.appendChild(mkTile(RANDOM_PICK, true));
  for (const ch of CHARACTERS) grid.appendChild(mkTile(ch.id, false));
  scroll.scrollTop = keep;
  updateCastPickBar();
  if (gf) { const t = grid.querySelector(`.cpTile[data-char="${gf}"]`); if (t) t.focus({ preventScroll: true }); }
  box.classList.toggle('hasTeam', !!tf);
}
// 2026-12-25 一覧のスクロールバー(スマホ)。端末の標準のバーは触るまで見えない(iPhone は見た目も変えられない)ので、はみ出すときだけ自前のバーを出す。
// 人数ではなく実際の高さで決める(少人数・PC では出ない)。一覧の余白に重ねるので、並び・大きさは変わらない
function updateCastPickBar() {
  const s = $('castPickScroll'), bar = $('castPickBar'), max = s.scrollHeight - s.clientHeight;
  bar.hidden = !castPick.open || max <= 1;
  if (bar.hidden) return;
  bar.style.top = s.offsetTop + 'px'; bar.style.height = s.clientHeight + 'px';
  const h = Math.max(28, s.clientHeight * s.clientHeight / s.scrollHeight), k = Math.max(0, Math.min(1, s.scrollTop / max));
  bar.firstElementChild.style.height = h + 'px';
  bar.firstElementChild.style.transform = `translateY(${(s.clientHeight - h) * k}px)`;
}
{
  const s = $('castPickScroll');
  // スクロール操作での誤選択の防止:指が動いた・一覧が動いた・惰性で動いている一覧を止めただけ、のときの click は選択にしない(キーボードの決定は detail 0 で対象外)
  let from = null, lastScroll = -1e9;
  s.addEventListener('scroll', () => { lastScroll = performance.now(); updateCastPickBar(); }, { passive: true });
  s.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') { from = null; return; }
    from = { x: e.clientX, y: e.clientY, top: s.scrollTop, moved: performance.now() - lastScroll < 80 };
  }, { passive: true });
  s.addEventListener('pointermove', e => { if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) from.moved = true; }, { passive: true });
  s.addEventListener('pointercancel', () => { if (from) from.moved = true; });
  s.addEventListener('click', e => {
    const f = from; from = null;
    if (e.detail && f && (f.moved || Math.abs(s.scrollTop - f.top) > 2)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(updateCastPickBar); ro.observe(s); ro.observe($('castPickGrid')); }
}
bindModalTapAction($('castPickOk'), { active: castPickOpen, run: () => closeCastPick(true) });
bindModalTapAction($('castPickCancel'), { active: castPickOpen, run: () => closeCastPick(false) });
bindModalTapAction($('castPickClose'), { active: castPickOpen, run: () => closeCastPick(false) });
// 背景(暗幕)を押しても閉じない(押し間違いで変更が消えないように)。Esc はキャンセル
$('castPick').addEventListener('click', e => { if (e.target === $('castPick')) e.stopPropagation(); });
window.addEventListener('keydown', e => {
  if (!castPick.open) return;
  if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeCastPick(false); return; }
  if (e.key === 'Tab') { // フォーカスをポップアップの中に留める
    const f = [...$('castPick').querySelectorAll('button:not([disabled])')].filter(x => x.offsetParent !== null);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
  }
}, true);
window.__uiFlow = {
  state: MATCH_SETUP_STATE,
  buildMode, buildSetup, buildCastPick, openCastPick, closeCastPick,
  get castPick() { return castPick; },
  pickRandom, normalizePicks, assignPick, drawRandomPicks, drawMatchPicks,
  getSnapshot: () => ({
    phase, modeId, teamFmtSel, selSlot,
    selection: selection.slice(0, nPlayers()),
    random: pickRandom.slice(0, nPlayers()),
    normal: { ...NORMAL },
    rules: { players: RULES.players, team: RULES.team, cpu: RULES.cpu, map: RULES.map, time: RULES.time },
  }),
};
