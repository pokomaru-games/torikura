// tric crac キャラクターデータ:視認性設定(爆発予告色・爆発範囲の文字・ギフト取得マークの背景色)(data/char_look.js)
// キャラクター管理ツール(tools/char_editor/)で編集する。手で直してもよい(形式は docs/char_data_format.md)。
// JSON_BEGIN と JSON_END の印の間は JSON(コメント・末尾のカンマは不可)。直したら python -B tools/char_data.py --check で確かめる。
(window.TC_CHAR_DATA = window.TC_CHAR_DATA || {}).look = /*JSON_BEGIN*/
{
  "shiro": {"warnColor": "#1FA3E5"},
  "mememe": {"giftBg": "#4E3232"},
  "miriri": {"giftBg": "#F7EDBB"},
  "setsuna": {"warnColor": "#9ACD32", "giftBg": "#535554"},
  "staff_newbie": {"giftBg": "#3D3D3D"}
}
/*JSON_END*/;
