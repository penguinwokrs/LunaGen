import { describe, expect, it } from "vitest"

import {
  CONTINUOUS_CONVERSATION_PROMPT,
  DEFAULT_PROMPT,
  FOCUS_TOPIC_INSTRUCTION,
  LEGACY_CONTINUOUS_PROMPT_V1,
  LEGACY_DEFAULT_PROMPT_V1,
  LEGACY_DEFAULT_PROMPT_V2,
  LEGACY_DEFAULT_PROMPT_V3
} from "./constants"

// プロンプトが具体トピックを名指しすると、LLMは素材が無くてもその話題へ逃げる。
// 【重要】禁止文の中で例示するのも同じ罠。旧プロンプトの「食事・飲みの誘いは禁止
// （食の好みに触れるのはOK）」という"禁止"の1行が、実際に食べ物への逃げを生んでいた。
// このテストが厳しすぎると感じても、緩める前に必ずこの経緯を確認すること。
// 食べ物の混入はこれが原因だったので、具体名詞の再混入をテストで縛る。
const CONCRETE_TOPIC_WORDS = [
  "食事", "ご飯", "ごはん", "飲みに", "グルメ", "料理", "レストラン",
  "カフェ", "ランチ", "ディナー", "お酒", "居酒屋",
  // 禁止文の中で例として挙げるのも同じ罠。2026-08-02、捏造を禁じる行に
  // 「好きな店や食べ物など」と書いてしまい、名指しを1つ増やしかけた。
  "食べ物", "食べ歩き"
]

describe("DEFAULT_PROMPT", () => {
  it("具体的な話題を名指ししない", () => {
    for (const word of CONCRETE_TOPIC_WORDS) {
      expect(DEFAULT_PROMPT, `「${word}」が含まれている`).not.toContain(word)
    }
  })

  it("素材外の話題を禁止する行を持つ", () => {
    expect(DEFAULT_PROMPT).toContain("相手のプロフィールに無い話題を持ち出すこと")
  })

  // 2026-12-15: ステップ1〜3の順番の指定が、相手が誰でも同じ骨組みの文を生んでいた。
  // 形はコードのくじ（utils/message-shape.ts）で決めるので、プロンプトで順番を決め直さないこと。
  it("書く内容と、今回の形の差し込み位置を持つ", () => {
    expect(DEFAULT_PROMPT).toContain("# 書く内容")
    expect(DEFAULT_PROMPT).toContain("{message_shape}")
    expect(DEFAULT_PROMPT).not.toContain("# ステップ1")
  })

  // 癖の元になっていた指示。戻すと「〜が気になりました」「どちらですか？」「文末の😊」が戻る
  it("癖の元になっていた指示を持たない", () => {
    expect(DEFAULT_PROMPT).not.toContain("1語でも拾って")
    expect(DEFAULT_PROMPT).not.toContain("選択肢を2つ示す")
    expect(DEFAULT_PROMPT).not.toContain("絵文字（\u{1F60A}")
  })

  it("自分のプロフィールの文を言い直させ、事実は足させない", () => {
    expect(DEFAULT_PROMPT).toContain("自分のプロフィールの文をそのまま使わず、自分の言葉で言い直す")
    expect(DEFAULT_PROMPT).toContain("新しい事実は足さない")
  })

  it("自由記述が少ない相手のフォールバックを持つ", () => {
    expect(DEFAULT_PROMPT).toContain("# 相手の自由記述が少ない場合")
    expect(DEFAULT_PROMPT).toContain("- ほぼ無い: 自分の開示1つと")
  })

  it("プレースホルダを両方持つ", () => {
    expect(DEFAULT_PROMPT).toContain("{my_info_clean}")
    expect(DEFAULT_PROMPT).toContain("{target_info_clean}")
  })

  it("プレミアム加工が効く文字数指定の文面を持つ", () => {
    // utils/premium.ts の applyPremiumPrompt が置換対象にする文面
    expect(DEFAULT_PROMPT).toContain("200文字以内")
  })

  it("名前からの連想を禁止する行を持つ", () => {
    // 実害報告: 相手の名前に「ぴの」が入っていると「アイスが好きですね」
    // （ピノ＝アイスクリームの商品名）という、プロフィールに無い話題を
    // 名前から連想して作り出してしまう問題への対処
    expect(DEFAULT_PROMPT).toContain("名前")
    expect(DEFAULT_PROMPT).toContain("連想")
  })
})

describe("FOCUS_TOPIC_INSTRUCTION", () => {
  it("{focus_topic}プレースホルダを持つ", () => {
    expect(FOCUS_TOPIC_INSTRUCTION).toContain("{focus_topic}")
  })

  it("旧見出し名「需給マッチ分析」を含まない", () => {
    expect(FOCUS_TOPIC_INSTRUCTION).not.toContain("需給マッチ分析")
  })

  it("新見出し名「プロフィール項目の突き合わせ」を含む", () => {
    expect(FOCUS_TOPIC_INSTRUCTION).toContain("プロフィール項目の突き合わせ")
  })

  it("素材外の話題を禁止する制約に対する例外である旨を持つ", () => {
    expect(FOCUS_TOPIC_INSTRUCTION).toContain(
      "この話題はユーザーの明示指定なので、「相手のプロフィールに無い話題を持ち出さない」制約の例外として扱う"
    )
  })
})

describe("DEFAULT_PROMPT: 研究知見にもとづく要素", () => {
  // Huang et al. (2017, JPSP) — フォローアップ質問が second date を増やす。
  // 機序は responsiveness（聞いている・理解していると伝わること）の知覚。
  it("問いが相手の言葉を受けた形であることを求める", () => {
    expect(DEFAULT_PROMPT).toContain("相手が書いた言葉を受けたことが伝わる形にする")
  })

  // Khan & Chaudhry (2015) は genuine compliments を有効要素に挙げるが、
  // Bruch & Newman (2018) は男性が肯定語を増やすと返信率が下がると報告している。
  // 称賛は1点だけ・検証可能な具体に限る、という形で両立させている。
  it("具体的な称賛を1つだけ許し、一般的な賛辞は禁じる", () => {
    expect(DEFAULT_PROMPT).toContain("検証可能な具体1点に限る")
    expect(DEFAULT_PROMPT).toContain("称賛や肯定的な言葉を重ねること")
  })

  // Khan & Chaudhry (2015) — avoidance of criticism
  it("相手の選択や書き方への批判・訂正を禁じる", () => {
    expect(DEFAULT_PROMPT).toContain("相手の選択・考え方・書き方を評価したり訂正したりすること")
  })

  // Ante (2026) — persona-to-person gap。整いすぎた文面は本人と一致せず初対面が気まずくなる。
  // 目標は「うまい文章」ではなく「本人が書けたはずの文章」。
  it("本人が書けたはずの範囲に収めることを求める", () => {
    expect(DEFAULT_PROMPT).toContain("自分のプロフィールの書きぶりに合わせる")
    expect(DEFAULT_PROMPT).toContain("文章の巧拙は目標にしない")
  })

  // Irrational Labs (2024) のフィールド実験でユーモアが約12%効く。
  // ただし相手をいじる笑いは avoidance of criticism と衝突するので対象を自分に限る。
  it("ユーモアは自分に向けたものに限る", () => {
    expect(DEFAULT_PROMPT).toContain("笑いの対象は自分に限る")
  })
})

describe("LEGACY プロンプト定数", () => {
  it("旧デフォルトは新デフォルトと異なる", () => {
    expect(LEGACY_DEFAULT_PROMPT_V1).not.toBe(DEFAULT_PROMPT)
  })

  it("旧デフォルトは食に関する行を持つ（移行判定の対象そのもの）", () => {
    expect(LEGACY_DEFAULT_PROMPT_V1).toContain("食事・飲みの誘いは禁止")
  })

  it("V2は現行のDEFAULT_PROMPTと異なる（V2は変更前のスナップショット）", () => {
    expect(LEGACY_DEFAULT_PROMPT_V2).not.toBe(DEFAULT_PROMPT)
  })

  it("V2はV1とも異なる（別世代のスナップショット）", () => {
    expect(LEGACY_DEFAULT_PROMPT_V2).not.toBe(LEGACY_DEFAULT_PROMPT_V1)
  })

  it("V3は現行のDEFAULT_PROMPTと異なり、旧手順を持つ", () => {
    expect(LEGACY_DEFAULT_PROMPT_V3).not.toBe(DEFAULT_PROMPT)
    expect(LEGACY_DEFAULT_PROMPT_V3).toContain("# ステップ1: 主役にする一節を選ぶ")
  })

  it("旧継続プロンプトは新継続プロンプトと異なる", () => {
    expect(LEGACY_CONTINUOUS_PROMPT_V1).not.toBe(CONTINUOUS_CONVERSATION_PROMPT)
  })
})
