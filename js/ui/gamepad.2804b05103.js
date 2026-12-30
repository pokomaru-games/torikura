// tric crac js/ui/gamepad.js — コントローラー操作(対戦・メニュー・ボタン設定。1 人プレイ。2026-12-25 試作を正式な部品にした)。
'use strict';
/* 方式:ブラウザ標準の Gamepad API。操作の処理は作らず、読み取った状態を既存の入口へ渡す。
     対戦:js/input.js の beginFire・beginAux・queueSkill・superchatTakeByInput(js/ui/superchat.js)とスティック human.stick。1 刻みごとの操作の読み取り(js/render/board.js の humanInput)の直前と、毎フレームの 2 か所で読む。
     対戦以外:画面にあるボタンの位置から、上下左右の移動先を選ぶ(画面ごとの一覧は持たない)。決定は、そのボタンの click をそのまま呼ぶ。
   動くのは、ブラウザがコントローラーを見つけてから外れるまでだけ(gamepadconnected で始める)。無いときは、毎フレームの処理をしない。
   ボタン設定:オプションの「操作」に、コントローラーを見つけたときだけ欄を足す(js/ui/settings.js の buildSettings が settings を呼ぶ)。変えられるのは対戦の CRAC・パリィ・固有技・スパチャ取得・一時停止。
     移動(左スティック・十字キー)と、メニューの決定(下)・戻る(右)は固定(設定を間違えても、操作できなくならないように)。
   見た目は css/73_gamepad.css。確認は tests/verify_gamepad.py(擬似入力)。 */
const padInput = (() => {
  const SRC = 'pad', DEAD = .3, SETTLE = 200; // DEAD:スティックの遊び(これより小さい傾きは無視する) SETTLE:画面に戻った直後、読み取った状態が新しくなるのを待つ時間(ミリ秒)
  const OK = 0, BACK = 1, PREV = 4, NEXT = 5, START = 9, DPAD = { up: 12, down: 13, left: 14, right: 15 };

  /* ===== ボタンの割り当て(この端末に保存) ===== */
  const CFG_KEY = 'tric_crac_gamepad_v1', TRIAL_KEY = 'tric_crac_dev_gamepad_v1', ACTS = ['fire', 'aux', 'skill', 'superchat', 'pause'];
  SAVE_KEYS.push(CFG_KEY, TRIAL_KEY);
  const DEFAULT = { fire: [0], aux: [1, 2], skill: [3], superchat: [5], pause: [9] };
  const SC_SPARE = [5, 4, 7, 6, 8, 10, 11, 3, 2, 1, 0, 9]; // スパチャ取得が無かったころの保存に足すボタンの候補(使っていない最初のもの)
  const usable = k => Number.isInteger(k) && k >= 0 && k < 32 && !(k >= 12 && k <= 16); // 十字キーとホームボタンは割り当てない
  const copy = m => Object.fromEntries(ACTS.map(a => [a, m[a].slice()]));
  function clean(raw) { // 壊れた保存・同じボタンの重複・空の操作があれば、全部を初期設定にする
    if (raw && raw.superchat === undefined) { const u = ACTS.flatMap(a => Array.isArray(raw[a]) ? raw[a] : []); raw = { ...raw, superchat: [SC_SPARE.find(k => !u.includes(k))] }; }
    const used = new Set();
    for (const a of ACTS) { const v = raw && raw[a]; if (!Array.isArray(v) || !v.length || v.length > 2) return copy(DEFAULT); for (const k of v) { if (!usable(k) || used.has(k)) return copy(DEFAULT); used.add(k); } }
    return copy(raw);
  }
  const save = () => { storeSet(CFG_KEY, map); };
  function load() { // 正式な保存が無く、試作のときの保存があれば、引き継ぐ
    const now = storeGet(CFG_KEY); if (now !== null) return clean(now);
    const old = storeGet(TRIAL_KEY); if (old === null) return copy(DEFAULT);
    const m = clean(old); storeSet(CFG_KEY, m); return m;
  }
  let map = load();
  function assign(act, slot, k) { // ほかの操作で使っているボタンを選んだら、入れ替える
    if (!usable(k)) return { ok: false, text: 'このボタンは割り当てできません。別のボタンを押してください（十字キーでやめる）' };
    const cur = map[act], old = cur[slot], name = INPUT_ACTION_MAP[act].label;
    if (old === k) return { ok: true, text: `「${name}」の割り当ては「${btn(k)}」のままです` };
    const own = ACTS.find(a => map[a].includes(k)), i = own ? map[own].indexOf(k) : -1;
    if (own === act) { if (old !== undefined) { cur[i] = old; cur[slot] = k; } return { ok: true, text: `「${btn(k)}」は、すでに「${name}」に割り当てています` }; }
    if (own && old === undefined && map[own].length < 2) return { ok: false, text: `「${btn(k)}」は「${INPUT_ACTION_MAP[own].label}」の、ただ1つのボタンです。別のボタンを押してください（十字キーでやめる）` };
    if (own) { if (old !== undefined) map[own][i] = old; else map[own].splice(i, 1); }
    if (old !== undefined) cur[slot] = k; else cur.push(k);
    save();
    return { ok: true, text: `「${name}」に「${btn(k)}」を割り当てました` + (own ? (old !== undefined ? `（「${INPUT_ACTION_MAP[own].label}」は「${btn(old)}」に入れ替え）` : `（「${INPUT_ACTION_MAP[own].label}」からは外しました）`) : '') };
  }

  /* ===== ボタンの名前(機種は、ブラウザが返す名前から見分ける) ===== */
  const NAMES = {
    xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'ビュー', 'メニューボタン', '左スティック押し込み', '右スティック押し込み'],
    ps: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'CREATE', 'OPTIONS', 'L3', 'R3'],
    nin: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '－', '＋', '左スティック押し込み', '右スティック押し込み'],
    any: ['下', '右', '左', '上', 'L1', 'R1', 'L2', 'R2', 'SELECT', 'START', 'L3', 'R3'],
  };
  const kindOf = g => { const id = g ? String(g.id) : ''; return /xbox|xinput|045e/i.test(id) ? 'xbox' : /054c|dualsense|dualshock|playstation/i.test(id) ? 'ps' : /057e|nintendo|joy-con|pro controller/i.test(id) ? 'nin' : 'any'; };
  const btn = k => NAMES[st.kind][k] || `ボタン${k + 1}`;

  // index:使っているコントローラーの番号 prev:前回の状態(null=読み始め。押したままのボタンは、離して押し直すまで数えない) last:最後に操作した機器 stick:移動をコントローラーが出しているか
  // cap:ボタン設定の入力待ち{act,slot,armed} note:ボタン設定の知らせ ask:初期設定に戻す確認
  // away:画面から離れている wake:戻ったあと、この時刻までは状態を読むだけ still・flat:戻ったときに倒れていた移動・右スティックを、中央に戻すまで使わない
  const st = { index: null, prev: null, last: '', stick: false, lost: false, kind: 'any', cap: null, note: null, ask: false, away: false, wake: 0, still: false, flat: false };

  const list = () => { try { return [...navigator.getGamepads()].filter(g => g && g.connected); } catch (_) { return []; } };
  function read(g) {
    const raw = Array.from(g.buttons, b => !!(b && b.pressed)), any = a => a.some(k => raw[k]);
    let x = (raw[DPAD.right] ? 1 : 0) - (raw[DPAD.left] ? 1 : 0), y = (raw[DPAD.down] ? 1 : 0) - (raw[DPAD.up] ? 1 : 0);
    if (!x && !y) { x = g.axes[0] || 0; y = g.axes[1] || 0; if (Math.hypot(x, y) < DEAD) x = y = 0; }
    const ry = g.mapping === 'standard' && Math.abs(g.axes[3] || 0) > DEAD ? g.axes[3] : 0;
    return { fire: any(map.fire), aux: any(map.aux), skill: any(map.skill), superchat: any(map.superchat), pause: any(map.pause), raw, x, y, ry };
  }
  const busy = n => n.raw.some(Boolean) || !!n.x || !!n.y;
  function dropStick() { if (st.stick) { st.stick = false; Object.assign(human.stick, { active: false, vx: 0, vy: 0 }); } }
  // 操作を手放す(接続が切れた・画面から離れた)。押しっぱなしの CRAC は置かずに取り消す
  function drop() { endFire(SRC, true); endAux(SRC, true); dropStick(); st.prev = null; nav.dir = ''; nav.wait = true; }
  // 2026-12-27 画面から離れた。隠れている間は更新が止まり poll が呼ばれないことがあるので、離れた瞬間に手放す(前の状態を残すと、離れている間に押したボタンを、戻ったときに新しい一押しと数えてしまう)
  function leave() { if (!on) return; drop(); st.away = true; if (st.cap) st.cap.armed = false; }

  // on:見張っている(コントローラーがある)間だけ true
  let on = false;
  const frame = () => { if (!on) return; requestAnimationFrame(frame); try { poll(); } catch (e) { console.error('[コントローラー]', e); } };
  // 別のページに埋め込まれているとき(キャラクター管理ツールの見えない画面など)は動かさない
  function start() { if (on || window.top !== window.self || (window.__tcBoot && __tcBoot.failed)) return; on = true; requestAnimationFrame(frame); }
  function poll() {
    if (!on) return;
    if (appSuspended || document.hidden) { if (!st.away) leave(); return; }
    if (st.away) { st.away = false; st.wake = performance.now() + SETTLE; st.still = st.flat = true; }
    const pads = list(); let g = pads.find(p => p.index === st.index);
    if (!g && st.index !== null) { // 使っていたコントローラーが外れた。最後の操作がコントローラーなら、試合を一時停止する
      drop(); st.index = null;
      if (st.last === SRC && canBattlePause()) { st.lost = true; if (!battlePaused()) openBattlePause(); }
    }
    // 使う 1 台を決める:いまの 1 台が何も押されていないときに、ほかの 1 台が操作されたら、そちらへ移る(最初の一押しは切り替えだけに使い、行動は出さない)
    if (!g || !busy(read(g))) { const o = pads.find(p => p !== g && busy(read(p))) || g || pads[0]; if (o && o !== g) { drop(); g = o; st.index = o.index; } }
    if (g) { st.kind = kindOf(g); st.lost = false; const now = read(g); if (performance.now() < st.wake) { st.prev = now; nav.wait = true; } else use(now); } // 戻った直後は、離れる前の古い状態が読めることがあるので、押しているものを覚えるだけにする
    showState(g);
    if (!pads.length && !st.lost) on = false; // 接続切れの知らせを出している間は、知らせを消すまで続ける
  }
  function use(now) {
    if (!now.x && !now.y) st.still = false; if (!now.ry) st.flat = false;
    if (st.still || st.flat) now = { ...now, x: st.still ? 0 : now.x, y: st.still ? 0 : now.y, ry: st.flat ? 0 : now.ry };
    const prev = st.prev || now; st.prev = now;
    if (busy(now)) st.last = SRC;
    const down = k => now[k] && !prev[k], up = k => !now[k] && prev[k], hit = k => now.raw[k] && !prev.raw[k];
    if (st.cap) { dropStick(); capture(now, hit); return; }
    if (opening()) { dropStick(); if (hit(OK) || hit(START)) $('opSkip').click(); return; } // 読み込み前・注意書きの間は、本体の決まりで飛ばせない
    if (guide()) { dropStick(); menu(now, hit); return; }
    if (isMenu(phase) || settingsOpen() || battlePaused()) {
      dropStick();
      if (battlePaused() && !settingsOpen() && down('pause')) { quiet(); resumeBattle(); return; }
      menu(now, hit); return;
    }
    if (down('pause') && canBattlePause()) { openBattlePause(); return; }
    if (phase === 'finish' || phase === 'result') { // 結果画面はキーボードと同じ(CRAC=花火キー、START=Enter)。十字キー・スティックを倒すと、ボタンを選べる
      dropStick();
      if (phase === 'result' && canRematch() && menu(now, hit)) return;
      if (down('fire') && humanIsLoser()) humanFire();
      else if (down('fire') || down('pause') || hit(START)) { if (phase === 'finish') skipResult(); else if (canRematch()) { ensureAudio(); newMatch(); } }
      return;
    }
    quiet(); nav.key = '';
    if (!inMatch()) return;
    if (down('fire')) { ensureAudio(); beginFire(SRC); }
    if (up('fire')) endFire(SRC);
    if (down('aux')) { ensureAudio(); beginAux(SRC); }
    if (up('aux')) endAux(SRC);
    if (down('skill')) { ensureAudio(); queueSkill(); }
    if (down('superchat')) { ensureAudio(); superchatTakeByInput(); }
    if (now.x || now.y) { const v = stickVector(now.x * STICK_R, now.y * STICK_R); Object.assign(human.stick, { active: true, vx: v.vx, vy: v.vy }); st.stick = true; } // 速さは傾きによらず一定・軸の補助もスマホのスティックと同じ
    else dropStick();
  }

  /* ===== 対戦以外の画面 ===== */
  // on:コントローラーで選んでいる(枠を出す) dir・at:倒している向きと次に動く時刻 wait:画面が変わった直後(中央に戻すまで動かさない) key:いまの画面 spot:画面ごとの、最後に選んだもの
  const nav = { on: false, dir: '', at: 0, wait: true, key: '', spot: {} };
  const guide = () => window.__tutorial && !settingsOpen() ? __tutorial.layer() : null; // 2026-12-29 チュートリアルの会話・メニュー(js/game/tutorial.js。iframe の中など、無ければ null)
  const opening = () => !!(window.__tcBoot && __tcBoot.opening);
  const shown = el => { if (!el || !el.isConnected || el.disabled || el.closest('[inert],[hidden]')) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  // いま操作できる画面。start:最初に選ぶもの back:戻る tabs:LB・RB で移る read:文章の画面(上下は、まずスクロールに使う)
  function screen() {
    const id = $, g = guide(); if (g) return g;
    if (id('devScr')) return { key: 'devScr', el: id('devScr'), back: '.dsClose' };
    if (castPickOpen()) return { key: 'castPick', el: id('castPick'), start: '.cpTile.on', back: '#castPickCancel', tabs: true };
    if (id('stagePick').style.display === 'block') return { key: 'stagePick', el: id('stagePick'), start: '.stCard.on', back: '#stageBack' };
    if (dataResetOpen()) return { key: 'dataReset', el: id('dataReset'), start: '#dataResetCancel', back: '#dataResetCancel' };
    if (settingsOpen()) return { key: 'settings-' + setTab, el: id('settings'), start: '.setTab.on', back: '#closeSet', tabs: true };
    if (battlePaused()) return { key: 'pause', el: id('pauseMenu'), start: '#pauseResume', back: '#pauseResume' };
    if (phase === 'result') return { key: 'result', el: id('banner'), start: '#bnAgain' };
    if (phase === 'howto') return howCur ? { key: 'how-' + howCur, el: id('howto'), start: '#howBack', back: '#howBack', pair: ['howPrev', 'howNext'], read: true } : { key: 'howto', el: id('howto'), start: '.howCard', back: '#howBackTitle' };
    if (phase === 'news') return { key: 'news', el: id('news'), start: '#newsBack', back: '#newsBack', pair: ['newsPrev', 'newsNext'], read: true };
    const S1 = { title: ['#tPlay', ''], mode: ['.modeCard', '#modeBack'], setup: ['#setupGo', '#setupBack'], debug: ['#dbgGo', '#dbgBack'], credit: ['#creditBack', '#creditBack'], about: ['#aboutBack', '#aboutBack'] }[phase];
    return S1 ? { key: phase, el: id(phase), start: S1[0], back: S1[1], read: phase === 'credit' || phase === 'about' } : null;
  }
  const PICK = 'button,input[type=range],input[type=checkbox],select,a[target=_blank],[tabindex="0"]';
  const picks = s => [...s.el.querySelectorAll(PICK)].filter(shown);
  function scroller(el, root) { for (let e = el; e && e !== document.body; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return root ? [root, ...root.querySelectorAll('*')].find(e => e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight) || null : null; }
  const roll = (e, d) => { if (!e) return false; const a = e.scrollTop; e.scrollTop += d; return Math.abs(e.scrollTop - a) > .5; };
  const sign = el => el.id || JSON.stringify(el.dataset) + el.className.replace(/\b(on|waiting|empty)\b/g, '').trim();
  function quiet() { if (nav.on) { nav.on = false; document.documentElement.classList.remove('gpNav'); } }
  function focusOn(s, el) {
    nav.on = true; document.documentElement.classList.add('gpNav');
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    nav.spot[s.key] = { sig: sign(el), i: picks(s).indexOf(el) };
  }
  // いま選んでいるもの。画面の作り直しで消えたら、同じもの(無ければ近い順番のもの)を選び直す
  function current(s) {
    const all = picks(s), a = document.activeElement; if (all.includes(a)) return a;
    const m = nav.spot[s.key];
    return (m && (all.find(e => sign(e) === m.sig) || all[Math.max(0, Math.min(m.i, all.length - 1))])) || (s.start && [...s.el.querySelectorAll(s.start)].find(shown)) || all[0] || null;
  }
  // 倒した向きで、いちばん近いもの。同じスクロール欄の中を先に探す
  function toward(s, cur, dx, dy) {
    const box = scroller(cur), rect = el => { // 別の欄の中で隠れているものは、その欄の見えている端にあるとみなす
      const r = el.getBoundingClientRect(), b = scroller(el); if (!b || b === box) return r;
      const c = b.getBoundingClientRect(), t = Math.min(Math.max(r.top, c.top), c.bottom - 1), u = Math.max(Math.min(r.bottom, c.bottom), t + 1); return { left: r.left, right: r.right, top: t, bottom: u };
    };
    const a = rect(cur), mid = r => [(r.left + r.right) / 2, (r.top + r.bottom) / 2], [ax, ay] = mid(a);
    const best = els => { let hit = null, low = 1e9; for (const el of els) {
      if (el === cur) continue;
      const r = rect(el), [x, y] = mid(r), go = (x - ax) * dx + (y - ay) * dy; if (go < 6) continue;
      const gap = Math.max(0, dx > 0 ? r.left - a.right : dx < 0 ? a.left - r.right : dy > 0 ? r.top - a.bottom : a.top - r.bottom);
      const side = dx ? Math.max(0, r.top - a.bottom, a.top - r.bottom) : Math.max(0, r.left - a.right, a.left - r.right);
      if (dx && side > 0) continue; // 左右は、同じ段の中だけ
      const v = gap + side * 2 + Math.abs(dx ? y - ay : x - ax) * .3 + go * .1; if (v < low) { low = v; hit = el; }
    } return hit; };
    const all = picks(s); return (box && best(all.filter(e => box.contains(e)))) || best(all.filter(e => !box || !box.contains(e)));
  }
  function move(s, dx, dy) {
    const cur = current(s); if (!cur) return;
    if (!nav.on) { focusOn(s, cur); return; } // 最初の操作は、どこを選んでいるかを見せるだけ
    if (dx && cur.type === 'range') { const v = +cur.value; cur.value = v + dx * (+cur.step || 1); if (+cur.value !== v) { cur.dispatchEvent(new Event('input', { bubbles: true })); cur.dispatchEvent(new Event('change', { bubbles: true })); } focusOn(s, cur); return; }
    if (dx && cur.tagName === 'SELECT') { const i = cur.selectedIndex + dx; if (i >= 0 && i < cur.options.length) { cur.selectedIndex = i; cur.dispatchEvent(new Event('change', { bubbles: true })); again(); } return; }
    if (dy && s.read && roll(scroller(null, s.el), dy * 90)) return;
    const next = toward(s, cur, dx, dy);
    if (next) focusOn(s, next); else { focusOn(s, cur); if (dy) roll(scroller(cur, s.el), dy * 90); }
  }
  // 押したあと、画面が作り直されていたら選び直す
  function again() { const s = screen(); if (s && nav.on && s.key !== 'result') { const c = current(s); if (c) focusOn(s, c); } }
  function press(el) {
    const web = el.matches('a[target=_blank]') || el.id === 'tSurvey' || el.id === 'bnSurvey';
    if (web && navigator.userActivation && !navigator.userActivation.isActive) { tip('外部のページは、マウスかキーボードで開いてください。'); return; }
    el.click(); again();
    if (!web) setTimeout(() => { if (typeof actx !== 'undefined' && actx && actx.state === 'suspended' && !OPTIONS.muted && !st.toldSound) { st.toldSound = true; tip('音を出すには、一度だけ画面をクリックするか、キーを押してください。'); } }, 700);
  }
  const clickOn = (s, sel) => { const e = sel && [...s.el.querySelectorAll(sel)].find(shown); if (e) { nav.on = true; document.documentElement.classList.add('gpNav'); press(e); } return !!e; };
  // 戻り値:入力を使ったか(結果画面で、使わなかった入力を元の操作に回すため)
  function menu(now, hit) {
    const s = screen(); if (!s) return false;
    if (s.key !== nav.key) { nav.key = s.key; nav.wait = true; if (s.key === 'result') quiet(); else if (nav.on || st.last === SRC) { nav.on = true; again(); } } // コントローラーで開いた画面は、はじめから枠を出す
    if (now.ry) roll(scroller(document.activeElement && s.el.contains(document.activeElement) ? document.activeElement : null, s.el), now.ry * 16);
    const ax = Math.abs(now.x), ay = Math.abs(now.y), dir = Math.max(ax, ay) < .5 ? '' : ax > ay ? (now.x > 0 ? 'r' : 'l') : (now.y > 0 ? 'd' : 'u'), t = performance.now();
    if (!dir) { nav.dir = ''; nav.wait = false; }
    else if (!nav.wait && (dir !== nav.dir || t >= nav.at)) { // 倒し続けると、0.4 秒のあと 0.11 秒ごとに動く
      nav.at = t + (dir !== nav.dir ? 400 : 110); nav.dir = dir; move(s, dir === 'r' ? 1 : dir === 'l' ? -1 : 0, dir === 'd' ? 1 : dir === 'u' ? -1 : 0); return true;
    }
    if (s.key === 'result') { // ボタンを選んでいるときだけ、決定・戻るを使う。選ぶ前は元の操作(負け台詞・再戦)のまま
      if (!nav.on) return false;
      if (hit(BACK)) { quiet(); if (s.el.contains(document.activeElement)) document.activeElement.blur(); return true; }
      if (hit(OK)) { const c = current(s); if (c) press(c); return true; }
      return false;
    }
    if (hit(BACK)) { clickOn(s, s.back); return true; }
    if (hit(PREV) || hit(NEXT)) {
      const d = hit(NEXT) ? 1 : -1;
      if (s.pair) clickOn(s, '#' + s.pair[d > 0 ? 1 : 0]);
      else if (s.tabs) { const tabs = [...s.el.querySelectorAll('[role=tab]')].filter(shown), i = tabs.findIndex(b => b.getAttribute('aria-selected') === 'true'), b = tabs[(i + d + tabs.length) % tabs.length]; if (b && tabs.length > 1) { nav.on = true; document.documentElement.classList.add('gpNav'); b.click(); again(); } }
      return true;
    }
    if (hit(OK)) { const c = current(s); if (c) { if (!nav.on) focusOn(s, c); else if (c.tagName !== 'SELECT' && c.type !== 'range') press(c); } return true; }
    return false;
  }

  /* ===== オプションの「操作」に足す、ボタン設定の欄 ===== */
  const inTab = () => settingsOpen() && setTab === 'control';
  function redraw(sel) { if (!inTab()) return; buildSettings(); const e = sel && $('setRows').querySelector(sel); if (e) e.focus({ preventScroll: true }); }
  const slotSel = (a, i) => `.gpBtn[data-gp="${a}"][data-slot="${i}"]`;
  function endCapture(note) { const c = st.cap; st.cap = null; if (note) st.note = note; if (c) redraw(slotSel(c.act, Math.min(c.slot, map[c.act].length))); }
  function capture(now, hit) {
    if (!inTab()) { st.cap = null; return; }
    if (!st.cap.armed) { if (!now.raw.some(Boolean)) st.cap.armed = true; return; } // 決定を押した指を離してから受け付ける
    if (now.raw.some((v, k) => v && k >= 12 && k <= 15)) { endCapture({ kind: 'info', text: '入力待ちをやめました' }); nav.wait = true; return; }
    const k = now.raw.findIndex((_, i) => hit(i)); if (k < 0) return;
    const r = assign(st.cap.act, st.cap.slot, k);
    if (r.ok) endCapture({ kind: 'ok', text: r.text }); else { st.note = { kind: 'error', text: r.text }; redraw(slotSel(st.cap.act, st.cap.slot)); }
  }
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  function buildPadConfig(box) {
    const root = make('div', 'kcRoot'); root.id = 'gpConfig';
    const card = make('section', 'kcCard'), g = list().find(p => p.index === st.index);
    card.append(make('h3', '', `コントローラー${{ xbox: '（Xbox）', ps: '（PlayStation）', nin: '（Nintendo）', any: '' }[st.kind]}`));
    const note = st.cap && !(st.note && st.note.kind === 'error') ? { kind: 'waiting', text: 'コントローラーのボタンを押してください（十字キーでやめる）' } : st.note || { kind: 'info', text: '登録欄を選んで決定し、割り当てたいボタンを押してください。使用中のボタンを選ぶと入れ替わります。' };
    const bar = make('div', 'kcStatus ' + note.kind); bar.setAttribute('role', note.kind === 'error' ? 'alert' : 'status'); bar.append(make('span', 'kcStatusText', note.text)); card.append(bar);
    const grid = make('div', 'kcGrid kcActionGrid');
    for (const a of ACTS) {
      const def = INPUT_ACTION_MAP[a], row = make('div', 'kcRow'), slots = make('div', 'kcSlots'); row.append(make('span', 'kcLabel', def.label), slots);
      for (let i = 0; i < 2; i++) {
        const k = map[a][i], has = k !== undefined, wait = !!st.cap && st.cap.act === a && st.cap.slot === i;
        const wrap = make('div', 'kcSlotWrap' + (wait ? ' waiting' : '') + (has ? '' : ' empty')), b = make('button', 'kcKeyBtn gpBtn' + (wait ? ' waiting' : '') + (has ? '' : ' empty'), wait ? '入力待ち…' : has ? btn(k) : '未設定');
        b.dataset.gp = a; b.dataset.slot = i; b.setAttribute('aria-label', `${def.label} 枠${i + 1} ${wait ? '入力待ち' : has ? '現在 ' + btn(k) : '未設定'}`);
        b.onclick = () => { st.ask = false; if (wait) { endCapture({ kind: 'info', text: '入力待ちをやめました' }); return; } st.cap = { act: a, slot: Math.min(i, map[a].length), armed: false }; st.note = null; redraw(slotSel(a, st.cap.slot)); };
        wrap.append(b);
        if (has && map[a].length > 1 && !wait) {
          const c = make('button', 'kcClearBtn', '×'); c.dataset.gpClear = a; c.dataset.slot = i; c.setAttribute('aria-label', `${def.label} の ${btn(k)} を解除`);
          c.onclick = () => { st.cap = null; map[a].splice(i, 1); save(); st.note = { kind: 'ok', text: `「${def.label}」の「${btn(k)}」を解除しました` }; redraw(slotSel(a, 0)); }; wrap.append(c);
        }
        slots.append(wrap);
      }
      grid.append(row);
    }
    const foot = make('div', 'kcConfirmWrap gpFoot');
    if (st.ask) {
      const y = make('button', 'kcResetBtn confirm', '初期設定に戻す'), n = make('button', 'tc-btn tc-btn--back tc-btn--sm kcCancelBtn', 'キャンセル'); y.id = 'gpResetYes'; n.id = 'gpResetNo';
      y.onclick = () => { map = copy(DEFAULT); save(); st.ask = false; st.note = { kind: 'ok', text: 'コントローラーのボタンを初期設定に戻しました' }; redraw('#gpReset'); };
      n.onclick = () => { st.ask = false; redraw('#gpReset'); };
      foot.append(make('span', 'kcConfirmMsg', 'コントローラーのボタンを初期設定に戻しますか？'), y, n);
    } else { const r = make('button', 'kcResetBtn', '初期設定に戻す'); r.id = 'gpReset'; r.onclick = () => { st.cap = null; st.ask = true; redraw('#gpResetNo'); }; foot.append(r, make('span', 'kcResetHint', '変更は即時保存されます。')); }
    card.append(grid, foot, make('p', 'gpFixed', `固定の操作：移動は左スティック・十字キー、決定は${btn(OK)}、戻るは${btn(BACK)}、タブの切り替えは${btn(PREV)}・${btn(NEXT)}、スクロールは右スティック`));
    if (g && g.mapping !== 'standard') card.append(make('p', 'gpFixed', '※標準の配置ではないため、ボタンの名前や位置がずれることがあります。'));
    root.append(card); box.prepend(root);
  }
  // オプションを作り直すたびに呼ばれる
  function settings(box) {
    if (setTab !== 'control') { st.cap = null; st.note = null; st.ask = false; } else if (st.index !== null) buildPadConfig(box);
  }
  // 「あそびかた」に出すボタンの名前(つないでいなければ Xbox の名前)
  const label = act => map[act].map(k => (NAMES[st.index === null ? 'xbox' : st.kind][k] || `ボタン${k + 1}`)).join('・');
  // スパチャの行に出す短い名前(最後に操作したのがコントローラーのときだけ。違えば空)
  const hint = act => st.index === null || st.last !== SRC ? '' : { 10: 'L3', 11: 'R3' }[map[act][0]] || btn(map[act][0]);

  /* ===== 表示:左の列に割り当て(コントローラーがあるときだけ)、一時停止メニューに接続切れの知らせ ===== */
  const info = make('div'); info.id = 'gpInfo'; info.hidden = true; $('pcActions').append(info);
  const lost = make('p', '', 'コントローラーの接続が切れました。'); lost.id = 'gpLost'; lost.hidden = true; lost.setAttribute('role', 'status'); $('pauseResume').before(lost);
  const tipBox = make('div'); tipBox.id = 'gpTip'; tipBox.hidden = true; tipBox.setAttribute('role', 'status'); document.body.append(tipBox);
  let tipT = 0; function tip(text) { tipBox.textContent = text; tipBox.hidden = false; clearTimeout(tipT); tipT = setTimeout(() => { tipBox.hidden = true; }, 4500); }
  let seen = '';
  function showState(g) {
    const n = a => map[a].map(btn).join('・');
    const t = g ? `コントローラー\n${n('fire')}：CRAC　${n('aux')}：パリィ\n${n('skill')}：固有技　${n('pause')}：一時停止\n${n('superchat')}：応援ギフト取得${g.mapping === 'standard' ? '' : '\n※標準の配置ではないため、ボタンがずれることがあります'}` : '';
    if (info.textContent !== t) { info.textContent = t; info.hidden = !t; }
    if (!battlePaused()) st.lost = false; // 先に消してから表示に反映する(このあと見張りをやめることがあるため)
    if (lost.hidden === st.lost) lost.hidden = !st.lost;
    const now = g ? g.index + g.id : ''; if (now !== seen) { seen = now; if (!g) { st.cap = null; quiet(); } if (inTab()) { buildSettings(); if (nav.on) again(); } } // オプションを開いたままつないだ・外したとき
  }
  for (const ev of ['keydown', 'pointerdown']) window.addEventListener(ev, e => { st.last = ''; quiet(); if (st.cap && ev === 'keydown' && e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); endCapture({ kind: 'info', text: '入力待ちをやめました' }); } }, true);

  for (const ev of ['blur', 'pagehide']) window.addEventListener(ev, leave);
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
  window.addEventListener('gamepadconnected', start);
  if (list().length) start();
  return { state: st, nav, poll, start, load, settings, label, hint, DEAD, DEFAULT, get on() { return on; }, get map() { return copy(map); }, screen: () => { const s = screen(); return s && s.key; }, toward: (el, dx, dy) => { const s = screen(); return s && toward(s, el, dx, dy); }, picks: () => { const s = screen(); return s ? picks(s) : []; } };
})();
