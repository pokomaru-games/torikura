// tric crac キャラクターデータ:負け台詞(data/char_lines.js)
// キャラクター管理ツール(tools/char_editor/)で編集する。手で直してもよい(形式は docs/char_data_format.md)。
// JSON_BEGIN と JSON_END の印の間は JSON(コメント・末尾のカンマは不可)。直したら python -B tools/char_data.py --check で確かめる。
(window.TC_CHAR_DATA = window.TC_CHAR_DATA || {}).lines = /*JSON_BEGIN*/
{
  "cherry": {
    "common": ["くやしいー！！", "もう一回！！", "ちえりは負けてないもん！"],
    "vs": {
      "lemon": "すずちゃん！？",
      "mushroom": "イオリン！？",
      "ant": "ピノちゃん強い！",
      "shiro": "シロちゃん！？",
      "ubiba": "ウソでしょ馬Ｐ！？",
      "mememe": "めめめぇ！"
    }
  },
  "lemon": {
    "common": ["おかしいなぁ！？", "なんでぇ！？", "いやいやいやいや！"],
    "vs": {
      "cherry": "ちえりさん！！",
      "mushroom": "イオリさぁん！！",
      "ant": "ピノさん！？",
      "shiro": "シロさん！！",
      "ubiba": "プロデューサー！？",
      "mememe": "めめめさぁん！"
    }
  },
  "mushroom": {
    "common": ["あれぇ～？", "楽しかったぁ！", "もっかいやろー！"],
    "vs": {
      "cherry": "ちえりちゃーん！",
      "lemon": "すずちゃーん！",
      "ant": "ピノちゃーん！",
      "shiro": "シロちゃぁん！",
      "ubiba": "大人げないこの人～！",
      "mememe": "めめめぇ！"
    }
  },
  "ant": {
    "common": ["ぐぬぬぬ……！", "そんなはずでは！", "次は負けませんから！"],
    "vs": {
      "cherry": "ちえりお姉ちゃん！",
      "lemon": "すずお姉ちゃん！？",
      "mushroom": "ヤマトイオリィ！！",
      "shiro": "シロおねえちゃん！？",
      "ubiba": "おうまさん！？",
      "mememe": "めめめおねえちゃん！！"
    }
  },
  "shiro": {
    "common": ["ね゛え゛え゛！！", "はぁあああ！？", "クソですわ～！", "この試合で感じたうっぷんは日常生活にも生かしていこうと思う"],
    "vs": {
      "cherry": "ちえり？",
      "lemon": "すずちゃんッ！",
      "mushroom": "イオリちゃん！？",
      "ant": "ピノちゃん！",
      "ubiba": "え待って馬おかしくない！？",
      "mememe": ["めめめ？", "めめめはやりおるまん！"]
    }
  },
  "ubiba": {
    "common": ["えぐ～！", "やばーしやばーし！", "ウビバ！"],
    "vs": {
      "cherry": "ちえりん！？",
      "lemon": "すずすずー！！",
      "mushroom": "イオリンが優勝！？",
      "ant": "ぴーぴー！？",
      "shiro": "シロちゃん！？",
      "mememe": "めめめめ～！！"
    }
  },
  "mememe": {
    "common": ["まだ負けたわけじゃない！", "あ\"あ\"あ\"あ\"あ\"あ\"あ\"！", "このラザニア野郎！", "次は絶対に勝つ！"],
    "vs": {
      "cherry": "ちえりぃ！！",
      "lemon": "すーちゃん！！",
      "mushroom": "イオリンが！？",
      "ant": "ピノちゃん！？",
      "shiro": ["シロちゃん！！", "ｸﾞｪｰ！！", "シ、シロちゃん！？"],
      "ubiba": "うまぴー！？"
    },
    "vsOnly": ["shiro"]
  }
}
/*JSON_END*/;
