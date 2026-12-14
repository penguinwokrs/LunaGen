/**
 * 生成文に出た AI っぽい決まり文句を見つける（純粋関数）
 *
 * 一覧はプロンプトには書かない。書くと能力の低いモデルほど一覧の語を本文に写し、
 * 禁じた語も言い換えで逃げられる（「気になりました」→「目が留まりました」）。
 * いまは評価（evals/slop-eval.ts）でだけ使う。再試行につなぐかは出現率を測ってから決める。
 * 経緯は docs/superpowers/specs/2026-12-15-anti-slop-message-design.md。
 */

const PATTERNS: [string, RegExp][] = [
  ["着目の表明", /気になりました|目が(留|止)まりました|印象に残りました|手が止まりました|腑に落ち/],
  ["2択の問い", /どちら(に|が)/],
  ["自分の型の説明", /(ほう|タイプ)(です|なの|なん)/]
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
