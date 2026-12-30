// tric crac js/ui/title_news.js — 版の値(APP_VERSION・RELEASE_VERSION)・更新履歴・タイトルのボタン(v0.35 の UI スクリプト 6116〜6254 行目を機械的に切り出し。docs/architecture.md 参照)
'use strict';
/* ===== v0.30 公開バージョン管理 & プレイヤー向け更新履歴 =====
   APP_VERSION: 開発バージョン(HTMLファイル名・開発資料・テスト・DEBUG/CSV で使用)
   RELEASE_VERSION: 公開バージョン(メジャー.マイナー.パッチ。タイトル画面・プレイヤー向け更新履歴・DEBUG/CSV で使用)
     v0.36 から:公開成果物を変えるたびに上げる。メジャー=正式版への移行・互換性を失う大きな変更、マイナー=新機能・新しいゲーム要素、
     パッチ=不具合修正・軽い UI や文言の変更・内部の改善。上の区分を上げたら下の区分は 0 に戻す(AGENTS.md「版の作り方」)
   RELEASE_NOTES: プレイヤー画面(#news)に表示する公開バージョン単位の更新履歴(公開日は実際の公開日に設定。RELEASE_VERSION と一緒に更新する)
   CHANGELOG: 従来の開発バージョン単位の履歴(開発資料として保持) */
const APP_VERSION = '0.38';
const RELEASE_VERSION = '0.3.2'; // 公開日は 2026-12-30(本人の指示で確定)。実際の公開日が違えば、日付を直して公開前起動検査からやり直す。
const RELEASE_NOTES = [
  // 2026-12-30 Ver.0.3.2(公開候補。文面は本人の指示のまま。項目を足さない・分けない。公開日も本人の指示で確定)
  {
    ver: '0.3.2',
    date: '2026-12-30',
    sections: [
      { title: '新規コンテンツ', items: [
        'ぶいぱい1期生6名が新たに参戦！',
        'チュートリアル「新人従業員研修」を追加しました。',
      ] },
      { title: '機能追加・改善', items: [
        'ストーリー選択画面を追加しました。',
        '応援ギフトの表示・操作性を改善しました。',
        '一部キャラクターの爆発予告や応援ギフトの視認性を改善しました。',
        'ゲームデータの初期化機能を追加しました。',
      ] },
      { title: 'その他', items: [
        'ばあちゃるさん、登録者数20万人達成おめでとうございます！',
        'チャレンジモード鋭意製作中！',
        'その他、細かな改善・不具合修正を行いました。',
      ] },
    ],
  },
  // 2026-12-28 Ver.0.3.1(公開候補。文面は AI の案で、本人の確認待ち。日付は公開準備の日)
  {
    ver: '0.3.1',
    date: '2026-12-28',
    items: [
      { t: '応援企画「ストーリーモード」を追加！', sub: ['「ばあちゃる20万人への道」全5ステージ'] },
      'サウンドトラックに、ストーリーモードの曲を3曲追加。',
      'ダウンしてから復帰するまでの時間を、10秒から5秒に短くしました。',
      '試合中に取れる特別なコメントの名前を「応援ギフト」に変更しました。',
      '「本作品について」に、ゲーム内の登録者数についての説明を追加。',
    ],
    note: '※現在も開発中のため、ゲームバランスや各種仕様は今後変更される場合があります。',
  },
  // 2026-12-27 Ver.0.3.0(公開候補。文面は AI の案で、本人の確認待ち。日付は公開準備の日)
  {
    ver: '0.3.0',
    date: '2026-12-27',
    items: [
      { t: 'プレイアブルキャラクターを3名追加！', sub: ['七星みりり', 'リクム', 'ルルン・ルルリカ'] },
      '全キャラクターに歩くモーションを追加。オプションで切り替えられます。',
      'ゲームコントローラーに対応。ボタンの割り当ても変えられます。',
      '応援ギフトを、キーボード（Rキー）やコントローラー（RBボタン）でも取れるようにしました。',
      '敵や味方のCRACに当たったあと、CRACを置けない時間を1秒短くしました。',
      '配信コメント・負けたときの台詞・ダウン時のボイスを追加。',
      '花京院ちえり・電脳少女シロのグラフィックを更新。',
      'キャラクター選択の一覧を、スワイプで動かせるようにしました。',
      'その他、細かな調整・不具合修正。',
    ],
    note: '※現在も開発中のため、ゲームバランスや各種仕様は今後変更される場合があります。',
  },
  // 2026-12-24 Ver.0.2.4（既存の Ver.0.2 に集約し、今回の項目を先頭に追記）
  {
    ver: '0.2.4',
    date: '2026-12-24',
    items: [
      'オープニングからタイトルへの切り替わりを滑らかにし、長押しで早送りできるようにしました。',
      'CRACの見た目と爆発演出を刷新。オプションで2種類の爆発演出を選べます。',
      '爆発音を追加し、明るい色の爆発や火花を見やすくしました。',
      '爆発時に表示される範囲を修正しました。',
      '溜め転がし中のCRACの表示を改善しました。',
      '被弾時の汚れ表現をなくしました。',
      '応援ギフト取得時の表示をキャラクターの推しマークに変更しました。',
      '競技用具の呼び名を「CRAC」に統一しました。',
      'リンクを共有したときの画像を更新しました。',
      '画面表示や説明を調整し、細かな不具合を修正しました。',
    ],
  },
  // 2026-12-22 Ver.0.2.3(Ver.0.2 に集約。パッチ版は単独ページを作らず先頭に追記)
  {
    ver: '0.2.3',
    date: '2026-12-22',
    items: [
      '対戦カメラを改善し、ステージ外側に観客席の演出を追加。',
      '対戦設定画面と勝利発表のライブ演出を強化。',
      'リモコン花火・押し込み速度強化のアイテムアイコンと特別賞メダルを追加。',
      'タイトル・あそびかた・操作ボタン等の共通アイコンを刷新。',
      'タイマー・HP・応援ファン表示・戦績や特別賞パネルの視認性を改善。',
      '画像素材を軽量化。',
    ],
  },
  // 2026-12-21 Ver.0.2.2(指示書「公開環境移行 第三弾」:Ver.0.2 に集約し、公開URLの変更を追記。文言は AI の案)。日付は公開予定日(実際の公開日が違えば直して公開前起動検査からやり直す)
  {
    ver: '0.2.2',
    date: '2026-12-21',
    items: [
      '公開URLを変更。',
    ],
  },
  // 2026-12-21 Ver.0.2.1(指示書「Ver.0.2.1 最終実装・公開準備」の掲載内容。文末の「。」は Ver.0.2.0 の記載にそろえた)。
  // 更新履歴はマイナー版(Ver.0.2)単位で 1 ページにまとめる(groupReleaseNotes)。パッチ版は単独のページを作らず、同じ版の先頭に足す:
  // 表示は Ver.0.2 の 1 ページで、この版の項目が先頭、続いて Ver.0.2.0 の項目と注記。日付は最終公開更新日(この版の date)
  {
    ver: '0.2.1',
    date: '2026-12-21',
    items: [
      'プレイアンケート機能を追加。',
      'オープニングストーリーを追加。',
      'スマホのボタン配置切替機能を追加。',
      'スマホ横画面のUIを改善。',
      'アイテムの取得判定範囲を拡大。',
      'パリィの有効範囲を270度に拡大。',
      'ファン人数表示を改善。',
      'オプションに「操作」タブを追加。',
      '「あそびかた」の説明を修正。',
    ],
  },
  // 2026-12-20 Ver.0.2.0(指示書の文面のまま)。items の要素は文字列か { t: 本文, sub: [下の段の箇条] }。note は箇条の後に出す注記。
  // 日付は公開準備の日。実際の公開日が違えば直して、公開前起動検査からやり直す(AGENTS.md「版の作り方」)
  {
    ver: '0.2.0',
    date: '2026-12-20',
    items: [
      { t: 'プレイアブルキャラクターを3名追加！', sub: ['電脳少女シロ', 'ばあちゃる', 'もこ田めめめ'] },
      'キャラクターグラフィックをリニューアル。',
      'ファン獲得ルールを刷新。',
      '撃破王・サバイバー・連鎖王の特別賞を追加。',
      'CPUの思考回路を改善。',
      '配信コメント機能を追加。',
      '応援ギフトを押すと特殊効果が発動します。',
      'キャラクター固有の虹色ギフトを試験実装（電脳少女シロ）。',
      '各種画面デザイン・操作性を改善。',
      'その他、細かな調整・不具合修正。',
    ],
    note: '※現在も開発中のため、ゲームバランスや各種仕様は今後変更される場合があります。',
  },
  // 新方式（観客獲得方式）の最初の公開版として Ver.0.1 から新規開始。旧陣取り版の履歴は掲載対象外。
  {
    ver: '0.1.0',
    date: '2026-12-13',
    lead: 'ゲームシステムを大幅にリニューアルしました！',
    items: [
      '陣取り方式から観客獲得方式へ変更',
      '新しいアクション・アイテムの実装',
      'キャラクター固有技の追加',
      '自由練習場の追加',
      'キーコンフィグ機能の追加',
      '対戦画面・オプション画面のリニューアル',
      'BGM・SE・VOICEなどの音響演出の刷新',
      'スマートフォンでの操作性・動作安定性の改善',
    ],
  },
];
const CHANGELOG = [
  { ver: '0.38', date: '2026-12-10', items: [
    // v0.38 第二弾 2-2
    '共通パッシブ 4 種類(P01 地面鈍化軽減・P02 被弾硬直軽減・P03 花火範囲抽選・P04 アイテム効果すごい延長されるかもしれない)を追加しました。',
    'DEBUG対戦で、参加者ごとにパッシブを選べるようにしました(通常の対戦は全員パッシブなし)。',
    // v0.38 第二弾 2-1
    '標準フォントを BIZ UDゴシックにしました。',
    'BGM・SE・VOICE の「あり／なし」をやめ、スピーカーのボタンで個別に消音できるようにしました。',
    'クレジットと「本作品について」で、見出しともどるを固定し、本文だけをスクロールするようにしました。',
    'キャラクター選択の一覧から名前を外しました。',
    'クレジットの制作関係者の表記を変えました。',
    '利用者向けの更新履歴を整理しました。',
    // v0.38 第一弾
    '更新履歴を Ver.0.1・0.2・0.3 ごとにまとめました。',
    'タイトル画面の音の切り替えを「SOUND ON/OFF」の1つにまとめました。',
    'クレジットと「本作品について」を別の画面に分けました。',
    '開始・終了のアナウンスボイスを新しくし、女性・男性を選べるようにしました。',
    '開始と終了の演出に READY!・GO!・HURRY UP!・TIME OVER! を追加しました。',
  ] },
  { ver: '0.37', date: '2026-12-10', items: ['音量を個別に調整できるようになりました。', 'オプションにサントラと文字の見比べを追加しました。'] },
  { ver: '0.36', date: '2026-12-09', items: [
    'ゲームのファイルを役割ごとに分割し、開発・保守性の向上と、更新時の再取得ファイルの削減を図りました。',
    '読み込み中の表示と、読み込みに失敗したときの案内を追加しました。',  ] },
  { ver: '0.35', date: '2026-12-09', items: [
    'タイトル画面から BGM・SE・VOICE の ON/OFF を切り替えられるようにしました。',
    'スマホ横画面でのタイトル画面・バトルモード選択画面の配置を見やすく調整しました。',
    '対戦設定画面の不要な表示を整理し、見やすくしました。',
    'オプション画面を表示・操作・サウンドの3タブ構成にし、設定項目を整理しました。',
  ] },
  { ver: '0.34', date: '2026-12-08', items: [
    'キャラクター4人を花京院ちえり・神楽すず・ヤマトイオリ・カルロ・ピノの4方向ドット絵に刷新しました。',
    '対戦中の向き切り替え・足元陣営リングと、各画面の名称・アイコン表示に対応しました。',
  ] },
  { ver: '0.33', date: '2026-12-08', items: [
    '対戦開始時の 3・2・1 カウントダウン演出を強化しました。',
    '対戦画面上部の不要な説明文を削除し、盤面を見やすくしました。',
  ] },
  { ver: '0.32', date: '2026-12-07', items: [
    'タイトル・キャラクター選択・リザルトなどの各画面に BGM を追加しました。',
    '対戦 BGM を全 5 曲にし、試合ごとにシャッフル再生されるようにしました。',
    'リザルト画面に勝利・敗北・引き分けのジングルを追加しました。',
  ] },
  { ver: '0.31', date: '2026-12-07', items: [
    'アイテムを取りやすくするため、上下左右の取得判定を広げました。',
    '通常の対戦時間を 90 秒固定にしました。',
    'スマホでのドラッグ移動の操作性（原点追従・感度・軸補助・左下ガイド）を改善しました。',
    'スマホ横画面での対戦画面とリザルト画面を見やすくしました。',
  ] },
  { ver: '0.30', date: '2026-12-07', items: [
    'CPU の難易度を EASY / NORMAL / HARD / MASTER の4段階に見直しました。',
    'キャラクター選択画面・難易度選択のデザインを刷新しました。',
    '公開バージョン管理（Ver.0.2.0）と公開版単位の更新履歴に対応しました。',
  ] },
  { ver: '0.29', date: '2026-12-07', items: [
    '対戦中の CPU の動きの計算を軽くしました。',
  ] },
  { ver: '0.28', date: '2026-12-06', items: [
    'BGM や画像などの読み込みを見直し、ゲームのページを軽くしました。',
  ] },
  { ver: '0.27', date: '2026-12-06', items: [
    'CPU が花火から逃げるときの判断を見直しました。逃げ切れる場所に置けるようになり、逃げた後に前へ残りやすくなりました。',
    '「よわい」CPU が、迷って立ち止まったあとに、行き先を何度も変えることが減りました。',
  ] },
  { ver: '0.26', date: '2026-12-06', items: [
    'リザルト画面を新しくしました。勝ったキャラクターが画面の真ん中に大きく出ます。',
    '負けたキャラクターが、くやしい気持ちを台詞にして飛ばすようになりました。自分が負けたときは、花火ボタン(Space キー)で飛ばせます。',
    'リザルト画面の表示を、勝者・陣地の割合・グラフにしぼって見やすくしました。',
  ] },
  { ver: '0.25', date: '2026-12-06', items: [
    '「あそびかた」の画面を追加しました。ルールや操作を、動く小さな盤面といっしょに確かめられます。',
    'タイトル画面から更新履歴を見られるようにしました。',
    '対戦モードを選ぶ画面の見出しを「バトルモードをえらぶ」に変えました。',
    'URL を SNS で共有したときに、タイトルの画像と紹介文が表示されるようにしました。',
    '2つのステージの名前を「ウマの家」「どこかのカフェ」に変えました。',
    'タイトル画面から、作品についての説明と素材の情報(クレジット)を見られるようにしました。',
  ] },
];
const newsDate = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || ''); return m ? `${+m[1]}年${+m[2]}月${+m[3]}日` : ''; };
// 更新履歴の 1 ページの単位。Ver.0.3.2 以降はパッチ版ごとに 1 ページ(2026-12-30 本人の指示)。
// それより前(Ver.0.3.1 まで)は、従来どおりマイナー版(Ver.0.1・Ver.0.2・Ver.0.3)にまとめたまま。日付は、まとめた中でいちばん新しい公開日。
const newsPageOf = ver => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(ver); if (!m) return ver;
  const [a, b, c] = m.slice(1).map(Number);
  return a > 0 || b > 3 || (b === 3 && c >= 2) ? ver : `${a}.${b}`;
};
// 必要に応じて sections([{ title: '新機能', items: [...] }]) による分類表示にも対応する。
function groupReleaseNotes(notes = RELEASE_NOTES) {
  const groups = [];
  for (const e of notes) {
    const key = newsPageOf(e.ver);
    let g = groups.find(x => x.ver === key);
    if (!g) { g = { ver: key, date: '', lead: '', items: [], sections: [], from: [], note: '' }; groups.push(g); }
    if (e.note && !g.note) g.note = e.note; // 2026-12-20 注記(箇条の後)
    if (!e.tentative && e.date && (!g.date || e.date > g.date)) g.date = e.date;
    if (e.lead && !g.lead) g.lead = e.lead;
    g.from.push(e.ver);
    if (Array.isArray(e.items)) {
      for (const t of e.items) if (!g.items.includes(t)) g.items.push(t);
    }
    if (Array.isArray(e.sections)) {
      for (const sec of e.sections) {
        if (!sec || !sec.title || !Array.isArray(sec.items)) continue;
        let sg = g.sections.find(x => x.title === sec.title);
        if (!sg) { sg = { title: sec.title, items: [] }; g.sections.push(sg); }
        for (const t of sec.items) if (!sg.items.includes(t)) sg.items.push(t);
      }
    }
  }
  return groups;
}
let newsGroups = [], newsIdx = 0;
function renderNewsPage() {
  const box = $('newsList'), verEl = $('newsVerText'), dtEl = $('newsDateText');
  const prevBtn = $('newsPrev'), nextBtn = $('newsNext'), body = $('newsBody');
  box.innerHTML = '';
  const e = newsGroups[newsIdx];
  if (verEl) verEl.textContent = e ? 'Ver.' + e.ver : '';
  if (dtEl) {
    const formatted = e ? newsDate(e.date) : '';
    dtEl.textContent = formatted;
    dtEl.dateTime = (e && e.date) ? e.date : '';
    dtEl.hidden = !formatted;
  }
  const canPrev = newsIdx < newsGroups.length - 1; // 古い版へ
  const canNext = newsIdx > 0;                     // 新しい版へ
  if (prevBtn) { prevBtn.disabled = !canPrev; prevBtn.setAttribute('aria-disabled', String(!canPrev)); }
  if (nextBtn) { nextBtn.disabled = !canNext; nextBtn.setAttribute('aria-disabled', String(!canNext)); }
  if (!e) return;
  const it = document.createElement('section'); it.className = 'newsItem';
  if (e.lead) {
    const p = document.createElement('p'); p.className = 'newsLead'; p.textContent = e.lead;
    it.appendChild(p);
  }
  if (e.items.length) {
    const ul = document.createElement('ul');
    for (const t of e.items) {
      const li = document.createElement('li');
      if (t && typeof t === 'object') { // 2026-12-20 下の段の箇条つき({ t, sub })
        li.textContent = t.t;
        if (Array.isArray(t.sub) && t.sub.length) { const sub = document.createElement('ul'); sub.className = 'newsSub'; for (const s of t.sub) { const sl = document.createElement('li'); sl.textContent = s; sub.appendChild(sl); } li.appendChild(sub); }
      } else li.textContent = t;
      ul.appendChild(li);
    }
    it.appendChild(ul);
  }
  for (const sec of e.sections) {
    const h = document.createElement('h3'); h.className = 'newsSec'; h.textContent = sec.title;
    const ul = document.createElement('ul');
    for (const t of sec.items) { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }
    it.append(h, ul);
  }
  if (e.note) { const p = document.createElement('p'); p.className = 'newsNote'; p.textContent = e.note; it.appendChild(p); } // 2026-12-20
  box.appendChild(it);
  if (body) body.scrollTop = 0;
  $('news').scrollTop = 0;
}
function stepNews(delta) {
  // delta: -1 は古い版へ(左矢印)、+1 は新しい版へ(右矢印)
  const next = newsIdx - delta;
  if (next < 0 || next >= newsGroups.length) return false;
  newsIdx = next;
  renderNewsPage();
  return true;
}
function buildNews(notes = RELEASE_NOTES) {
  newsGroups = groupReleaseNotes(notes);
  newsIdx = 0; // 初期表示は最新の版
  renderNewsPage();
}
if ($('newsPrev')) $('newsPrev').onclick = () => stepNews(-1);
if ($('newsNext')) $('newsNext').onclick = () => stepNews(1);
window.__news = {
  buildNews, groupReleaseNotes, stepNews,
  getState: () => ({
    idx: newsIdx,
    count: newsGroups.length,
    ver: newsGroups[newsIdx] ? newsGroups[newsIdx].ver : '',
    prevDisabled: !!($('newsPrev') && $('newsPrev').disabled),
    nextDisabled: !!($('newsNext') && $('newsNext').disabled),
  }),
};
$('tVer').textContent = 'Ver.' + RELEASE_VERSION;
// 2026-12-20 Ver.0.2.0 開発用の画面確認メニュー(js/dev/screen_check.js):開発用サーバー(8776。__tcBoot.isDevHost)を「ローカル＋LAN」で起動しているときだけ読み込む。
// 起動の形はサーバーの /__devinfo(tools/serve_dev.py。LAN で待ち受けているかの真偽だけ)で知る。公開版(ポート・ホストが違う)と「ローカルのみ」では読み込まない。
// 読み込む先は index.html から参照しないので、公開用の書き出し(tools/check_assets.py)には入らない
(function loadDevScreenCheck() {
  try {
    if (!(window.__tcBoot && __tcBoot.isDevHost && __tcBoot.isDevHost(location.hostname, location.port))) return;
    fetch('/__devinfo', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
      if (!j || j.lan !== true) return;
      const s = document.createElement('script'); s.src = 'js/dev/screen_check.js'; s.dataset.devOnly = '1'; document.head.appendChild(s);
    }).catch(() => {});
  } catch (_) {}
})();
if ($('dbgVer')) $('dbgVer').textContent = `公開版 Ver.${RELEASE_VERSION} ／ 開発版 v${APP_VERSION}`;
$('tNews').onclick = () => { ensureAudio(); showScreen('news'); };
bindModalTapAction($('newsBack'), { active: () => phase === 'news', run: () => showScreen('title') });
$('tCredit').onclick = () => { ensureAudio(); showScreen('credit'); }; // クレジット
bindModalTapAction($('creditBack'), { active: () => phase === 'credit', run: () => showScreen('title') });
$('tAbout').onclick = () => { ensureAudio(); showScreen('about'); }; // 本作品について
bindModalTapAction($('aboutBack'), { active: () => phase === 'about', run: () => showScreen('title') });
window.addEventListener('keydown', e => { if ((phase === 'news' || phase === 'credit' || phase === 'about') && e.code === 'Escape') { e.preventDefault(); showScreen('title'); } }); // 更新履歴・クレジット・本作品についても Esc でタイトルへ
$('tPlay').onclick = () => { ensureAudio(); if (typeof sePlayUi === 'function') sePlayUi('gameStart'); showScreen('mode'); if (typeof voicePlayMenu === 'function') voicePlayMenu('play_start'); };
$('tSet').onclick = () => { ensureAudio(); openSettings('title'); };
// 2026-12-21 アンケート(指示書「アンケート導線追加・オープニングBGM修正」):タイトル「ご意見・ご感想」とリザルト「アンケートにご協力ください」から、
// Google フォームを別のタブで開く(ゲームの画面・状態は変えない。回答は任意。自動では開かない)。URL はここだけで管理する。
// 押下の中で target=_blank・rel=noopener の a を押す(新しいタブとして開く。window.open の機能指定で小窓になる環境を避ける)
const SURVEY_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSeYnrrxXPmfVxHxuynr9Eq8F5BNuBW-7Ghi68dgYmFkYCUQ1w/viewform?usp=header';
function openSurvey() {
  try { const a = document.createElement('a'); a.href = SURVEY_URL; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); } catch (_) {}
}
$('tSurvey').onclick = openSurvey;
$('bnSurvey').onclick = openSurvey;
// v0.38 タイトル画面の音の切り替えは「SOUND ON/OFF」1つ。オプションの一括ミュート(OPTIONS.muted)と同じ値を切り替える
// (v0.35 の BGM・SE・VOICE 個別ボタンは廃止。個別の ON/OFF はオプションのサウンドタブで変える)
function syncTitleAudioUI() {
  const btn = $('tSound');
  if (!btn) return;
  const on = !OPTIONS.muted;
  btn.classList.toggle('is-on', on);
  btn.classList.toggle('is-off', !on);
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.setAttribute('aria-label', on ? 'SOUND ON(押すとすべての音を消します)' : 'SOUND OFF(押すと音を出します)');
  const ic = btn.querySelector('.taIcon'), val = btn.querySelector('.taVal');
  if (ic) ic.innerHTML = typeof tcIconHtml === 'function' ? tcIconHtml(on ? 'speaker-on' : 'speaker-off') : (on ? '🔊' : '🔇');
  if (val) val.textContent = on ? 'ON' : 'OFF';
}
// v0.38 レビュー対応:OFF にする操作では音を解禁しない(最初の操作が SOUND OFF でも OP を鳴らし始めない)。ON にしたときだけ解禁して OP を始める
$('tSound').onclick = () => { saveMix({ muted: !OPTIONS.muted }); if (!OPTIONS.muted) ensureAudio(); };
syncTitleAudioUI();
$('modeBack').onclick = () => showScreen('title');
$('setupBack').onclick = () => showScreen('mode'); // 2026-12-15 キャラ選択を対戦設定へ統合:もどるは対戦モード選択へ(キャラ・難易度・ステージの選択は保持)
$('setupGo').onclick = () => { ensureAudio(); showScreen('battle'); newMatch({ intro: true }); }; // 2026-12-14 通常対戦の開始だけロケ地紹介を挟む
$('bnAgain').onclick = () => { if (!canRematch()) return; ensureAudio(); newMatch(); }; // 表示直後の押し間違いは無視
$('banner').addEventListener('click', e => { if (phase === 'finish' && !e.target.closest('button')) skipResult(); });
$('bnSelect').onclick = () => showScreen('setup'); // 2026-12-15 キャラ選択は対戦設定の中
$('bnTitle').onclick = () => showScreen('title');

