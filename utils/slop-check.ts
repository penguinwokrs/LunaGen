/**
 * 生成文に出た AI っぽい決まり文句を見つける（純粋関数）
 *
 * 一覧はプロンプトには書かない。書くと能力の低いモデルほど一覧の語を本文に写し、
 * 禁じた語も言い換えで逃げられる（「気になりました」→「目が留まりました」）。
 * 2026-12-16 の評価で「自分の型の説明」「丸写し」が 20% を超えて残ったので、仕様どおり
 * 初回メッセージ生成の後に1回だけの作り直しをつないだ（withSlopRetry）。
 * 経緯は docs/superpowers/specs/2026-12-15-anti-slop-message-design.md。
 */

const PATTERNS: [string, RegExp][] = [
  ["着目の表明", /気になりました|目が(留|止)まりました|印象に残りました|手が止まりました|腑に落ち/],
  ["2択の問い", /どちら(に|が)/],
  ["自分の型の説明", /(ほう|タイプ)(です|なの|なん)/],
  // v1.22.0 で嗜好の話題を増やしたら「具体的にどのような〜」の面接調が問いの4割ほどに出た
  ["面接調の問い", /具体的に|どのよう[なに]|どういった/]
]

/** 「」の中がこの字数以上で、相手のプロフィールにそのまま含まれたら引用とみなす */
const QUOTE_MIN = 8
/** 自分のプロフィールとこの字数以上連続して一致したら丸写しとみなす */
const COPY_MIN = 12

export function findSlop(text: string, { myProfile = "", targetProfile = "" } = {}): string[] {
  const hits = PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name)

  const quotes = [...text.matchAll(/「([^」]+)」/g)].map((m) => m[1])
  if (quotes.some((q) => q.length >= QUOTE_MIN && targetProfile.includes(q))) hits.push("長い引用")

  if (myProfile) {
    for (let i = 0; i + COPY_MIN <= text.length; i++) {
      if (myProfile.includes(text.slice(i, i + COPY_MIN))) {
        hits.push("自分プロフィールの丸写し")
        break
      }
    }
  }

  return hits
}

/** 検出項目ごとの作り直しの指示。一覧をプロンプト本体に書かず、引っかかった回にだけ伝える */
const RETRY_HINTS: Record<string, string> = {
  着目の表明: "どこを読んだかを説明する前置き（「〜が気になりました」の類）を書かない",
  "2択の問い": "問いに選択肢を並べない",
  面接調の問い: "「具体的に」「どのような」「どういった」を使った改まった聞き方をやめ、「どんな」「何が」のような話し言葉で聞く",
  自分の型の説明: "自分を「〜なほう」「〜なタイプ」と型で説明しない。自分の事実を1つ書くか、自分の話を書かない",
  長い引用: "相手の文を「」で長く引用しない。自分の言葉で触れる",
  自分プロフィールの丸写し: "自分のプロフィールの文をそのまま写さない。言い直すか、自分の話を書かない"
}

export function slopRetryNote(hits: string[]): string {
  const lines = hits.map((h) => `- ${RETRY_HINTS[h] ?? h}`)
  return `\n\n【作り直しの指示】前回の文には次の点がありました。ほかの指示はそのまま守り、この点だけ直して書き直してください。\n${lines.join("\n")}`
}

/**
 * 決まり文句が出たら1回だけ作り直させ、検出の少ないほうを採る（同数なら1回目）。
 * 作り直しても引っかかったら、そのまま返す。生成は止めない。
 * background.ts と評価ハーネス（evals/slop-eval.ts）が同じ処理を通るよう、生成はコールバックで受ける。
 */
export async function withSlopRetry<T>(
  first: T,
  regenerate: (note: string) => Promise<T>,
  getText: (r: T) => string,
  ctx: { myProfile?: string; targetProfile?: string }
): Promise<{ result: T; firstHits: string[]; hits: string[]; retried: boolean }> {
  const firstHits = findSlop(getText(first), ctx)
  if (firstHits.length === 0) return { result: first, firstHits, hits: firstHits, retried: false }
  const second = await regenerate(slopRetryNote(firstHits))
  const secondHits = getText(second) ? findSlop(getText(second), ctx) : firstHits
  return secondHits.length < firstHits.length
    ? { result: second, firstHits, hits: secondHits, retried: true }
    : { result: first, firstHits, hits: firstHits, retried: true }
}
