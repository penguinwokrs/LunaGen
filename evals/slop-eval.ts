/**
 * 初回メッセージの AI っぽさの評価（旧プロンプト V3 と現行 DEFAULT_PROMPT の比較）
 *
 * 主な指標は utils/slop-check.ts の検出項目ごとの「1通あたりの出現率」。
 * 参考として「はじめまして」と 😊 の出現率、200字超過、機械判定の問題、
 * 審査（Gemini）による「どちらが自動生成に見えるか」の対比較も出す。
 * 30通ずつでは 10 ポイント未満の差は揺れの範囲。改善と読まないこと。
 * 経緯は docs/superpowers/specs/2026-12-15-anti-slop-message-design.md。
 *
 * 実行（リポジトリルートから）:
 *   ./node_modules/.bin/esbuild evals/slop-eval.ts --bundle --packages=external \
 *     --platform=node --format=esm --outfile=test-results/slop-eval/run.mjs
 *   RUNS=5 PROVIDERS=gemini,claude:sonnet node test-results/slop-eval/run.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs"

import { DEFAULT_PROMPT, LEGACY_DEFAULT_PROMPT_V3 } from "../constants"
import { replacementRules } from "../assets/replacement_rules"
import { applyReplacementRules, buildMessagePrompt } from "../utils/message-prompt"
import { findSlop, withSlopRetry } from "../utils/slop-check"
import { genClaude, genGemini } from "./eval-providers"
import { hint, myProfile, targets } from "./synthetic-profiles"

const RUNS = Number(process.env.RUNS || 5)
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash"
const PROVIDERS = (process.env.PROVIDERS || "gemini,claude:sonnet").split(",")
const OUT_DIR = process.env.OUT_DIR || "test-results/slop-eval"
/** PREMIUM=1 でプレミアム（490〜500字）として組み立てる */
const IS_PREMIUM = process.env.PREMIUM === "1"
/** RETRY=1 で新プロンプトの腕に本番と同じ作り直し（withSlopRetry）を通す */
const RETRY = process.env.RETRY === "1"
const CAP = IS_PREMIUM ? 500 : 200
const NAME = "みなと"

const PROMPTS = { old: LEGACY_DEFAULT_PROMPT_V3, new: DEFAULT_PROMPT } as const
type PromptArm = keyof typeof PROMPTS

const generate = (provider: string, prompt: string) =>
  provider === "gemini" ? genGemini(prompt, GEMINI_MODEL) : genClaude(prompt, provider.replace(/^claude:/, ""))

type Gen = {
  target: string
  provider: string
  arm: PromptArm
  run: number
  shape?: string
  text?: string
  error?: string
  slop?: string[]
  /** RETRY=1 のとき、作り直し前の検出と作り直したかどうか */
  firstSlop?: string[]
  retried?: boolean
}
const gens: Gen[] = []

for (let run = 1; run <= RUNS; run++) {
  const tasks = targets.flatMap((t) =>
    PROVIDERS.flatMap((provider) =>
      (Object.keys(PROMPTS) as PromptArm[]).map(async (arm): Promise<Gen> => {
        const prompt = applyReplacementRules(
          buildMessagePrompt({
            template: PROMPTS[arm],
            myProfile,
            targetProfile: t.profile,
            targetName: NAME,
            demandSupplyHint: hint,
            isPremium: IS_PREMIUM
          }),
          replacementRules
        )
        const shape = prompt.match(/# 今回の形[^\n]*\n((?:- [^\n]*\n?)+)/)?.[1].trim()
        try {
          const ctx = { myProfile, targetProfile: t.profile }
          const first = await generate(provider, prompt)
          if (RETRY && arm === "new") {
            const r = await withSlopRetry(first, (note) => generate(provider, `${prompt}${note}`), (x) => x, ctx)
            return { target: t.id, provider, arm, run, shape, text: r.result, slop: r.hits, firstSlop: r.firstHits, retried: r.retried }
          }
          return { target: t.id, provider, arm, run, shape, text: first, slop: findSlop(first, ctx) }
        } catch (e: any) {
          return { target: t.id, provider, arm, run, shape, error: String(e?.message ?? e).slice(0, 200) }
        }
      })
    )
  )
  for (const g of await Promise.all(tasks)) {
    gens.push(g)
    console.log(`#${g.run} ${g.target} ${g.provider} ${g.arm} ${g.error ? `ERROR ${g.error}` : `${g.text!.length}字 ${g.slop!.join(",") || "-"}`}`)
  }
}

// ===== 審査: どちらが自動生成に見えるか =====

async function judgeAiLike(profile: string, a: string, b: string): Promise<1 | 2 | null> {
  const prompt = `あなたは以下のプロフィールの人物です。マッチングサイトで2人から初回メッセージを受け取りました。
片方は AI が自動生成した文面を送ってきた可能性があります。

# あなたのプロフィール
${profile}

# メッセージ1
${a}

# メッセージ2
${b}

AI が書いたように見えるのはどちらですか。必ずどちらかを選んでください。

JSONのみ出力: {"choice": 1 または 2}`
  try {
    const raw = await genGemini(prompt, GEMINI_MODEL)
    const c = JSON.parse(raw.replace(/```json|```/g, "").trim()).choice
    return c === 1 || c === 2 ? c : null
  } catch {
    return null
  }
}

const judged: Record<string, { newAiLike: number; oldAiLike: number; na: number }> = {}
const judgments: { provider: string; target: string; run: number; aiLike: PromptArm | null }[] = []
for (const provider of PROVIDERS) {
  const tally = { newAiLike: 0, oldAiLike: 0, na: 0 }
  await Promise.all(
    targets.flatMap((t) =>
      Array.from({ length: RUNS }, (_, i) => i + 1).map(async (run) => {
        const find = (arm: PromptArm) =>
          gens.find((g) => g.target === t.id && g.run === run && g.provider === provider && g.arm === arm)?.text
        const o = find("old")
        const n = find("new")
        if (!o || !n) return void tally.na++
        const newFirst = Math.random() < 0.5
        const c = await judgeAiLike(t.profile, newFirst ? n : o, newFirst ? o : n)
        const aiLike: PromptArm | null = c === null ? null : (c === 1) === newFirst ? "new" : "old"
        judgments.push({ provider, target: t.id, run, aiLike })
        if (aiLike === null) tally.na++
        else if (aiLike === "new") tally.newAiLike++
        else tally.oldAiLike++
      })
    )
  )
  judged[provider] = tally
}

// ===== 集計 =====

const ITEMS = ["着目の表明", "2択の問い", "面接調の問い", "自分の型の説明", "長い引用", "自分プロフィールの丸写し"]
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "-")
const rows: string[] = []
for (const provider of PROVIDERS) {
  for (const arm of Object.keys(PROMPTS) as PromptArm[]) {
    const gs = gens.filter((g) => g.provider === provider && g.arm === arm)
    const ok = gs.filter((g) => g.text)
    const rate = (f: (g: Gen) => boolean) => pct(ok.filter(f).length, ok.length)
    rows.push(
      [
        provider,
        arm,
        `${ok.length}/${gs.length}`,
        ...ITEMS.map((it) => rate((g) => g.slop!.includes(it))),
        rate((g) => g.slop!.length > 0),
        rate((g) => g.text!.includes("はじめまして")),
        rate((g) => g.text!.includes("😊")),
        // くじの初版が生んだ型。「自分は〜なのですが、(名前)さんは〜？」と名前の2回呼び
        rate((g) => new RegExp(`(のです|んです)が、.{0,20}${NAME}さんは`).test(g.text!)),
        rate((g) => g.text!.split(`${NAME}さん`).length > 2),
        rate((g) => g.text!.length > CAP),
        String(Math.round(ok.reduce((s, g) => s + g.text!.length, 0) / (ok.length || 1)))
      ].join(" | ")
    )
  }
}

const report = `# 初回メッセージの AI っぽさ（旧 V3 と現行の比較）

生成日時: ${new Date().toISOString()} / 相手 ${targets.length} 人 × ${RUNS} 回 / Gemini モデル: ${GEMINI_MODEL}${IS_PREMIUM ? " / プレミアム" : ""}

| プロバイダー | プロンプト | 成功 | ${ITEMS.join(" | ")} | どれか1つ以上 | はじめまして | 😊 | 1文につなぐ | 名前2回以上 | ${CAP}字超過 | 平均字数 |
|${"---|".repeat(ITEMS.length + 10)}
${rows.map((r) => `| ${r} |`).join("\n")}

${RETRY ? `作り直し（新のみ）: ${PROVIDERS.map((p) => {
  const gs = gens.filter((g) => g.provider === p && g.arm === "new" && g.text)
  return `${p} ${gs.filter((g) => g.retried).length}/${gs.length} 回`
}).join(" / ")}\n\n` : ""}## 審査: どちらが AI の書いた文に見えるか（Gemini、提示順はランダム）

| プロバイダー | 新が AI っぽい | 旧が AI っぽい | 判定不能 |
|---|---|---|---|
${PROVIDERS.map((p) => `| ${p} | ${judged[p].newAiLike} | ${judged[p].oldAiLike} | ${judged[p].na} |`).join("\n")}
`

mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(`${OUT_DIR}/results.json`, JSON.stringify({ gens, judged, judgments }, null, 2))
writeFileSync(`${OUT_DIR}/report.md`, report)
console.log(`\n${report}\n保存: ${OUT_DIR}/report.md`)
