/**
 * 初回メッセージの「今回の形」のくじ引き（純粋関数）
 *
 * 2026-12-15 の実測で、旧プロンプト（ステップ1〜3）は相手が誰でも同じ骨組みを生んだ。
 * 「〜が気になりました」で始め、自分の話を1つ添え、「AとB、どちらですか？」で締める形である。
 * モデルに「毎回変えて」と頼んでも変わらないので、形はコードが乱数で選び、その回の形を1つだけ指示する。
 *
 * くじの初版は、自分の話から入る候補が書き出しと問いの両方にあり、半分以上の回で
 * 「(名前)さん、自分は〜なのですが、(名前)さんは〜ですか？」という1文の新しい型を生んだ。
 * 自分から入る候補は書き出しの1つだけにし、自分の話と問いは文を分けさせている。
 * 経緯は docs/superpowers/specs/2026-12-15-anti-slop-message-design.md。
 */

/** テンプレート内で「今回の形」を差し込む位置 */
export const MESSAGE_SHAPE_PLACEHOLDER = "{message_shape}"

const REACTION_OPENER =
  "相手の一節に出てくる具体的な事柄に、短い相づちで触れて入る。相手が書いた内容を言い直して確かめる形にはしない"
const SELF_OPENER = "自分のことから入る。自分の話は独立した1文にし、問いとは文を分ける"

/**
 * 話題の軸。v1.21.0 のくじでは、相手が嗜好を書いていても自己紹介の趣味（サウナ、ライブ遠征等）
 * ばかりを選び、嗜好のマッチングサイトとして踏み込みが弱かった。半分の回は嗜好から選ばせる。
 */
const KINK_TOPIC =
  "相手の嗜好（【嗜好】の本文、好みのカード、求める関係・役割）から一節を選ぶ。自分の話を入れるなら、自分の嗜好・役割から選ぶ"
const FREE_TOPIC = "相手の一節は、自己紹介・嗜好・求める条件のどこから選んでもよい"

const QUESTIONS = [
  "選択肢を並べず、相手が自由に答えられる問いにする",
  "相手が書いたことの理由やきっかけを聞く",
  "相手が書いたことについて、最近あったことや、ある日の一場面を聞く"
]

/**
 * 今回の形の指示文を返す。rand の呼び出し順は固定（自分の話、書き出し、問い、挨拶、名前、長さ、話題）。
 *
 * 自分の話を入れない回（1/3）は、自分から入る書き出しを選ばない。
 * プレミアムは 490〜500 字を目指して「自分の開示を厚く」と指示されるので、
 * 自分の話は必ず入れ、長さのくじは引かない（utils/premium.ts と矛盾させないため）。
 */
export function pickMessageShape(rand: () => number = Math.random, { isPremium = false } = {}): string {
  const withSelf = isPremium || rand() >= 1 / 3
  const selfFirst = rand() < 0.5
  const question = QUESTIONS[Math.floor(rand() * QUESTIONS.length)]
  const withGreeting = rand() < 0.5
  const withName = rand() < 0.5
  const longer = rand() < 0.5
  const kinkTopic = rand() < 0.5

  const lines = [
    "# 今回の形（文の組み立てについては、他の指示よりこれを優先する）",
    `- 話題: ${kinkTopic ? KINK_TOPIC : FREE_TOPIC}`,
    `- 書き出し: ${withSelf && selfFirst ? SELF_OPENER : REACTION_OPENER}`,
    `- 問い: ${question}`,
    withSelf
      ? "- 自分の話: 自分の事実を1つ入れる"
      : "- 自分の話: 今回は入れない。相手の一節と問いだけで書く",
    withGreeting ? "- 挨拶: 冒頭に短く入れる" : "- 挨拶: 入れず、すぐ本題に入る",
    withName ? "- 名前: 1回だけ呼びかける" : "- 名前: 呼びかけない"
  ]
  if (!isPremium) {
    lines.push(`- 長さ: ${longer ? "100〜150字" : "60〜100字"}を目安にする（上限は変わらない）`)
  }
  return lines.join("\n")
}
