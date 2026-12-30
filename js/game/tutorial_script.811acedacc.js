// tric crac js/game/tutorial_script.js — チュートリアルの台本データ(Ver.0.3.2 試作。2026-12-29 第三次試作で第1章、第四次試作で第2章、第五次試作で第3章・エンディングを差し替え。2026-12-30 正式公開対象へ移行。動かす側は js/game/tutorial.js)
'use strict';
/* 第1章(W01)は本人の確定台本(第三次試作の セリフ.md。23発言)。順序・話者・全文・句読点・色を変えない(数値も台本の文字のまま。90秒・5秒・残り10秒は現行の値と一致)。
   第2章(O01〜O08)は本人の確定台本(第四次試作の Ver032_第四次試作_セリフ_第2章.md。タッチ23発言・PC/コントローラー22発言)。端末で変わるのは《》の操作名だけ。
   第3章・エンディング(P00〜P03・END・EDN・EDE)は第五次試作の Ver032_第五次試作_セリフ_第3章_ED.md。本人原文のほか、P00〜P02 の口調修正と P01 の hits は管理側の試作文案(区別は同ファイル)。《》は、いまの設定・コードの値で埋める場所。
   ここにはデータだけを書く(プログラムの文字列は書かない)。書き方:
     文中の改行 … \n(同じ発言の中の段落)
     文中の色 … [黄:重要なルール・数値] [水:操作ボタン・キー] [赤:禁止・注意] [緑:ネタ・演出] 。色なしは白。必要なところだけに使う
     section … id / name / chapter:[番号, 章名](始まりに蓋絵を自動で出す) / chapterSkip(蓋絵の左上の「章をスキップ」の行き先) / skip(窓の「スキップ」の行き先) / next(終わったあとの行き先。'ED'=記録の分岐で EDN・EDE のどちらか) / branch(分岐の先。開発用の一覧に出さない) / crates(ゴミ箱を箱に替えた盤面)
               scene:'park'=遊園地の背景・会話窓は下(無ければ従業員エリア・会話窓は上) / ui:見せる操作UI・使える操作の一覧 / again:最後の行に「もう一度見る」を出す / only:'touch'(タッチ環境だけ)
     line …… id / who:'senior'|'newbie'|'narr'(話者名・顔なし) / text / demo:見本の名前 / focus:強調する場所の名前の列 / panel:案内板 / side:案内板を見本の人からよけて置く / shot:対戦の画像の名前の列 / marks:画像の上の強調枠[左, 上, 幅, 高さ](%) / full:全身の立ち絵
             ui:この行から項目の終わりまで足す操作UI / chat:コメント欄を出す('show'=非表示の設定でも説明のために出す) / task:実技
             compare:{ key:設定名, options:[[値, 表示名]] }(何度でも見比べられる。「決定」を押すまで保存しない) / end:最後の行のボタンの文字 / unlock:ここで新人従業員を解放する */
window.TC_TUTORIAL = Object.freeze({
  first: 'W01',
  sections: [
    { id: 'W01', name: '世界観説明', chapter: ['第1章', '世界観説明'], chapterSkip: 'O01', next: 'O01', scene: 'park', ui: [], lines: [
      { id: 'W01-01', who: 'senior', full: true, text: '新人従業員のみなさん！ [緑:ちえりーらんど電脳TCアリーナ出張所]の勤務へようこそ！\nこれから[緑:ちえりちゃん]のために働く皆さんに、この[緑:電脳TCアリーナ]での勤務内容をお伝えします！' },
      { id: 'W01-02', who: 'newbie', full: true, text: '先輩、質問です！ この[緑:電脳TCアリーナ]は何をする場所なのですか？' },
      { id: 'W01-03', who: 'senior', full: true, text: 'はい、いい質問だね。この[緑:電脳TCアリーナ]は、アップランドの皆さんが[緑:TricCrac]というeスポーツで競い合う場所なんだ。' },
      { id: 'W01-04', who: 'newbie', full: true, text: 'どうして皆さんは競い合ってるんですか？' },
      { id: 'W01-05', who: 'senior', full: true, text: 'それはね、三度の飯より無茶ぶりが大好きな[緑:アップランドTV]という血も涙もない人たちに、[赤:登録者数累計100億人]という無茶ぶりを強いられているからなんだ。' },
      { id: 'W01-06', who: 'newbie', full: true, text: 'え？ あの[緑:毎月第1・第3金曜日を基本日程として20時から放送されているアップランドTV]ですか？' },
      { id: 'W01-07', who: 'senior', full: true, text: 'そう。キラキラ輝くVTuberたちに宇宙規模の無茶ぶりを浴びせて、その可能性を探るという、壮大な観測型バラエティ番組だね。' },
      { id: 'W01-08', who: 'newbie', full: true, text: 'オープニングのナレーション、[緑:立木文彦さん]なんですよね！ 私、大ファンなんです！' },
      { id: 'W01-09', who: 'senior', full: true, text: 'そうだね。詳しくは[緑:アップランドTV #3]をチェックだね！' },
      { id: 'W01-10', who: 'senior', full: true, text: 'さて、この[緑:電脳TCアリーナ]には、様々な[黄:バトルフィールド]が存在しているんだ。' },
      { id: 'W01-11', who: 'senior', shot: ['field_office', 'field_cafe', 'field_house'], text: '例えば、アップランドの事務所を模したフィールドや、ぶいぱいのカフェに寄せたフィールド、個人宅に似せたフィールドなんかもあるんだよ。' },
      { id: 'W01-12', who: 'senior', full: true, text: '僕たち従業員の仕事は、試合が終わった後のバトルフィールドの[緑:ゴミ箱を運ぶ事]さ。' },
      { id: 'W01-13', who: 'newbie', full: true, text: 'ちなみに先輩、TricCracってどんな競技なんですか？' },
      { id: 'W01-14', who: 'senior', shot: ['battle'], text: '[黄:CRAC（クラック）]と呼ばれる特殊な設置型花火を使って、互いの技を競い合う競技なんだ。' },
      { id: 'W01-15', who: 'newbie', shot: ['battle'], text: 'なるほど、[緑:ボン〇ーマン]ですね。' },
      { id: 'W01-16', who: 'senior', shot: ['battle'], text: '[赤:おっとそこまでだ。]確かにやり方は似ているけれど、TricCracは[黄:倒すよりも観客を盛り上げることが重要]なんだ。' },
      { id: 'W01-17', who: 'senior', shot: ['chain'], text: '花火の[黄:連鎖]や[黄:パリィ]、相手を被弾させたり[黄:ダウン]させたりすることで観客を盛り上げて、[黄:自分のファンを増やしていく]んだよ。' },
      { id: 'W01-18', who: 'senior', shot: ['result'], marks: [[6, 23, 34, 52], [54.5, 2.5, 43.5, 95]], text: '試合時間は[黄:90秒]。個人戦ではファン数が一番多い人、チーム戦ではファン数の合計が一番多いチームが勝ちだよ。' },
      { id: 'W01-19', who: 'senior', shot: ['down'], text: '体力がなくなるとダウンするけど、[黄:5秒で復帰]できるんだよ。' },
      { id: 'W01-20', who: 'senior', shot: ['down'], text: '試合終了まで[黄:残り10秒]を切ってから相手をダウンさせると、特別なボーナスがもらえるんだ。' },
      { id: 'W01-21', who: 'senior', panel: 'awards', text: 'さらに試合終了後には、活躍に応じた[黄:特別賞]もあるから、[赤:最後の最後まで誰が勝つか分からない]んだよ。' },
      { id: 'W01-22', who: 'newbie', full: true, text: 'なんだか面白そうですね。私もやってみたいです！' },
      { id: 'W01-23', who: 'senior', full: true, text: 'お、興味があるのかい？ じゃあ、せっかくだから操作方法も教えようか。' },
    ] },
    { id: 'O01', name: '移動', chapter: ['第2章', '操作説明'], chapterSkip: 'P00', skip: 'O02', next: 'O02', ui: ['move'], lines: [
      { id: 'O01-01', who: 'senior', demo: 'move', focus: ['move'], text: 'まずは移動。[水:《move》]《de》操作。' },
    ] },
    { id: 'O02', name: 'CRAC', skip: 'O03', next: 'O03', ui: ['move', 'fire'], again: true, lines: [
      { id: 'O02-01', who: 'senior', demo: 'place', focus: ['fire'], text: '次はCRAC。[水:《fire》]で足元に花火を設置できる。' },
      { id: 'O02-02', who: 'senior', demo: 'place', text: '一定時間で爆発する。[黄:床の色が付いた範囲]に届くから、安全な場所へ移動するんだ。' },
      { id: 'O02-03', who: 'newbie', demo: 'self', ui: ['hp'], text: '自分の花火にも当たっちゃうんですか？' },
      { id: 'O02-04', who: 'senior', demo: 'hide', text: 'うん、だから[赤:自分の花火にも気を付ける]こと。[黄:障害物のうしろなら、爆発は届かない]よ。' },
      { id: 'O02-05', who: 'senior', demo: 'chain', text: '近くのCRACに爆発が届くと[黄:連鎖]する。[黄:連鎖]をつなげれば観客も盛り上がるんだ。' },
      { id: 'O02-07', who: 'senior', demo: 'roll', focus: ['fire'], text: '[水:《fire》を長押しして離す]と、CRACを[黄:転がし]て、離れたところへ送り込める。[黄:長押しの長さで転がす距離が変わる]から上手く利用してね。' },
    ] },
    { id: 'O03', name: 'パリィ', skip: 'O04', next: 'O04', ui: ['move', 'fire', 'aux'], again: true, lines: [
      { id: 'O03-01', who: 'senior', demo: 'parry', focus: ['aux'], text: 'CRACから逃げきれないときは、[黄:パリィ]を使おう。[水:《aux》]で爆発を受け流せるよ。' },
      { id: 'O03-02', who: 'newbie', demo: 'parry', text: 'それなら逃げなくても平気なんですか？' },
      { id: 'O03-03', who: 'senior', demo: 'guard', ui: ['hp'], panel: 'arc', side: true, text: '[黄:タイミングと向き]が重要だよ。[赤:背後からの爆発は防げない]から気を付けてね。' },
      { id: 'O03-04', who: 'senior', demo: 'just', text: '爆発の直前に合わせると[黄:ジャストパリィ]！難しい技術だから[黄:盛り上がってファンが増える]かも' },
    ] },
    { id: 'O04', name: '固有技', skip: 'O05', next: 'O05', ui: ['move', 'fire', 'aux', 'skill'], again: true, lines: [
      { id: 'O04-01', who: 'senior', demo: 'skillReady', focus: ['skill'], text: 'それと、みんなはそれぞれ[黄:固有技]があるんだ。時間でたまる[黄:ゲージが満タン]になったら、[水:《skill》]で発動できるよ。' },
      { id: 'O04-02', who: 'senior', demo: 'skill', focus: ['skill'], text: 'これは固有技のひとつ、「一斉起爆」。[黄:全員のCRACをまとめて爆発]させる技だ。ここぞというときに使おう。' },
    ] },
    { id: 'O05', name: 'ボタン配置', only: 'touch', skip: 'O06', next: 'O06', ui: ['move', 'fire', 'aux', 'skill'], lines: [
      { id: 'O05-03', who: 'senior', demo: 'skillReady', focus: ['buttons'], text: 'ボタン配置は2種類あるよ。遊びやすい方を選んでね。[水:決定]を押すと設定が保存されるよ。', compare: { key: 'btnLayout', options: [['A', 'タイプA'], ['B', 'タイプB']] } },
    ] },
    { id: 'O06', name: 'アイテム', skip: 'O07', next: 'O07', ui: ['move', 'fire', 'aux', 'item'], again: true, lines: [
      { id: 'O06-01', who: 'senior', demo: 'item', text: '戦っているとアイテムが出現する。[黄:近づいて取得]すれば、戦いを有利に進められるんだ。' },
      { id: 'O06-02', who: 'senior', panel: 'items', text: 'アイテムにはこれだけ種類があるんだ。詳しくは「あそびかた」で確認してね。' },
    ] },
    { id: 'O07', name: 'コメント欄', skip: 'O08', next: 'O08', ui: ['move', 'fire', 'aux'], lines: [
      { id: 'O07-01', who: 'senior', chat: 'show', focus: ['chat'], text: 'ちなみに、この競技は配信されていて、活躍すれば配信も盛り上がっていくんだよ。' },
      { id: 'O07-07', who: 'senior', chat: true, focus: ['chat'], text: '見やすい表示を選んでね。[水:決定]を押すと設定が保存されるよ。', compare: { key: 'chat', options: [['overlay', '半透明'], ['compact', 'コンパクト'], ['off', '非表示']] } },
    ] },
    { id: 'O08', name: '応援ギフト・オプション', skip: 'P00', next: 'P00', ui: ['move', 'fire', 'aux'], again: true, lines: [
      { id: 'O08-01', who: 'senior', chat: 'show', demo: 'gift', focus: ['chat', 'gift'], text: '配信が盛り上がると、[黄:応援ギフト]なんかも飛んでくるわけだ。' },
      { id: 'O08-02', who: 'newbie', chat: 'show', demo: 'gift', text: '私たちのお給金でも送れますか？\n[緑:※注：従業員の時給 200円]' },
      { id: 'O08-03', who: 'senior', panel: 'gifts', text: '大丈夫！ギフトはお金じゃないから！これだけの種類があるから、その時の推しにとっての助けになるギフトを贈ろう！' },
      { id: 'O08-08', who: 'senior', chat: true, demo: 'giftTake', ui: ['gift'], focus: ['gift'], text: 'ギフトが飛んできたら、表示されている間なら[水:《giftHow》]で取得するんだ。だから、視聴者数が多くてコメント欄が早い状態の場合、すぐに消えちゃうかもね。' },
      { id: 'O08-10', who: 'senior', shot: ['title'], text: 'ボタン配置やコメント欄の表示は、タイトルの[水:オプション]からいつでも変更できるよ。操作や音量、花火の演出なんかも調整できるからね。' },
    ] },
    { id: 'P00', name: '簡単な実践', chapter: ['第3章', '実技'], chapterSkip: 'END', next: 'P01', ui: [], lines: [
      { id: 'P00-01', who: 'senior', text: 'さて、説明はここまで。実際にやってみようか！' },
    ] },
    { id: 'P01', name: '実技1 CRAC', skip: 'P02', next: 'P02', ui: ['move', 'fire'], lines: [
      { id: 'P01-01', who: 'senior', demo: 'p01', text: 'まずはCRACの使い方だよ！[黄:一度の爆発で青いゴミ箱を3個]破壊してみよう！' },
      { id: 'P01-02', who: 'senior', demo: 'p01', text: '[赤:黒いゴミ箱は壊せない]からね。どこに置けばいいか考えてみよう。' },
      { id: 'P01-03', who: 'newbie', demo: 'p01', text: 'ゴミ箱を壊していいんですか！？' },
      { id: 'P01-04', who: 'senior', demo: 'p01', text: '訓練用だから問題ないよ。[緑:たぶん。]' },
      { id: 'P01-T', task: 'P01' },
      { id: 'P01-05', who: 'senior', text: 'いいね！ お見事！' },
    ],
      // 隠しリアクション(事前に案内しない)。hits:1・2回目の頭上の吹き出し(管理側の試作文案) / excellent・broken:3回目(本人原文)
      hits: ['おっと、僕じゃなくてゴミ箱だよ？', '……わざとじゃないよね？'],
      excellent: { id: 'P01-E', who: 'senior', text: 'エクセレント！そうだ！僕らはゴミ箱を破壊しちゃいけない！ゴミ箱はちえりちゃんの大切な宝物なんだ！よくぞ…よくぞ貫いた！' },
      broken: { id: 'P01-B', who: 'senior', text: 'ゴミ箱を破壊したくないのかい？でもさ、[赤:キミはすでに１つ以上ゴミ箱を破壊してしまっている]じゃないか。' } },
    { id: 'P02', name: '実技2 パリィ', skip: 'P03', next: 'P03', crates: true, ui: ['move', 'aux', 'hp'], lines: [
      { id: 'P02-01', who: 'senior', demo: 'p02', focus: ['aux'], text: '次は防御訓練だよ。僕が設置するCRACを[黄:3回パリィ]してみてね！' },
      { id: 'P02-T', task: 'P02', hint: '爆発の直前だよ！' },
      { id: 'P02-03', who: 'senior', text: 'いいね！ これで少しは安心だね。' },
    ] },
    { id: 'P03', name: '実技3 1vs1', skip: 'END', next: 'END', crates: true, ui: ['move', 'fire', 'aux', 'skill', 'hp', 'fans'], lines: [
      { id: 'P03-01', who: 'senior', demo: 'p03', text: '最後は実戦だよ！ 遠慮しなくていいから、僕をダウンさせてみてね！' },
      { id: 'P03-02', who: 'newbie', demo: 'p03', text: 'ヒャッハー！！覚悟しろやパイセンよォ～～！！！' },
      { id: 'P03-03', who: 'senior', demo: 'p03', text: '（戦闘狂！？）' },
      { id: 'P03-T', task: 'P03' },
      { id: 'P03-04', who: 'senior', text: 'ふふ…も、もう、教える事は…ない…ガクッ' },
    ] },
    { id: 'END', name: '研修終了', scene: 'park', next: 'ED', ui: [], lines: [
      { id: 'ED-C01', who: 'senior', full: true, text: '…という感じなのが、TricCracって訳さ。' },
      { id: 'ED-C02', who: 'newbie', full: true, text: 'なるほど～！よくわかりました！' },
      { id: 'ED-C03', who: 'senior', full: true, text: 'また分からなくなったら、「あそびかた」を見ると、細かい部分が載っているので、読んでみるといいよ！' },
      { id: 'ED-C04', who: 'newbie', full: true, text: 'はい先輩！' },
    ] },
    { id: 'EDN', name: '研修終了', branch: true, scene: 'park', ui: [], lines: [
      { id: 'ED-N01', who: 'senior', full: true, text: 'よし、じゃあ…' },
      { id: 'ED-N02', who: 'senior', full: true, text: '今からちえりちゃんに叱られに行こうか。' },
      { id: 'ED-N03', who: 'newbie', full: true, text: 'えっ' },
      { id: 'ED-N04', who: 'senior', full: true, text: 'そりゃゴミ箱爆破しちゃったし。まぁ、次のキミは上手くやってくれることでしょう。' },
      { id: 'ED-N05', who: 'newbie', full: true, text: 'えっえっ' },
      { id: 'ED-N06', who: 'senior', full: true, text: 'お疲れ様。入って早々に残機が減る子は初めてかもね♪' },
      { id: 'ED-N07', who: 'newbie', full: true, text: 'えっえっえっ' },
      { id: 'ED-N08', who: 'narr', text: 'その後、新人従業員は新人従業員（２）として新たな仕事に就くのであった…\n\n～ ノーマル　エンド～', end: '終了' },
    ] },
    { id: 'EDE', name: '研修終了', branch: true, scene: 'park', ui: [], lines: [
      { id: 'ED-E01', who: 'senior', full: true, text: 'さぁ、分かったら推し達のために、今日も元気にゴミ箱を運ぼう！' },
      { id: 'ED-E02', who: 'senior', full: true, text: '今日もちえりちゃんは～？' },
      { id: 'ED-E03', who: 'newbie', full: true, text: 'かわいい～！！' },
      { id: 'ED-E04', who: 'narr', text: 'その後、新人従業員は稀有な時給201円従業員として頭角を現すのだが、\nそれはまた、別のお話…\n\n～エクセレントエンド～' },
      { id: 'ED-E05', who: 'narr', unlock: true, text: '解放：新人従業員プレイアブル！', end: '終了' },
    ] },
  ],
  // 実技の表示(仮)
  tasks: {
    P01: { title: '1回の爆発で、青いゴミ箱を3個こわそう', need: 3, unit: '個', label: '今の爆発' },
    P02: { title: '先輩のCRACを3回パリィしよう', need: 3, unit: '回', label: '成功' },
    P03: { title: '先輩を1回ダウンさせよう', need: 1, unit: '回', label: 'ダウン' },
  },
});
