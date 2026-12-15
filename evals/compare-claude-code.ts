/**
 * Claude Code（サブスク, claude -p）と Gemini の初回メッセージ品質比較
 *
 * 本番と同じ buildMessagePrompt / 置換ルールでプロンプトを作り、
 * Gemini は本番と同じ safetySettings で、Claude は本番と同じ Native Messaging ホスト
 * （native-host/lunagen_claude.py）を直接起動して生成する。Chrome を挟まないだけで経路は同じ。
 *
 * 見るもの:
 *   - 拒否/エラー率（kink を含む相手で Claude が断るか）
 *   - 200字超過、解析/Markdown/前置きの混入
 *   - 所要時間
 *   - 対比較: 同じ相手への Gemini 文と Claude 文を並べ、受信者として返信する方を選ばせる
 *     （審査は Gemini。自モデル贔屓があり得るので Claude 有利の結果のほうが信用できる）
 *
 * 相手のプロフィールは架空（他人の個人情報を評価目的でディスクに残さないため）。
 *
 * 実行（リポジトリルートから。Gemini キーは ~/.gemini_api_key）:
 *   pnpm exec esbuild evals/compare-claude-code.ts --bundle --packages=external \
 *     --platform=node --format=esm --outfile=test-results/claude-cmp/run.mjs
 *   RUNS=2 CLAUDE_MODELS=haiku,sonnet,opus node test-results/claude-cmp/run.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs"

import { DEFAULT_PROMPT } from "../constants"
import { applyReplacementRules, buildMessagePrompt } from "../utils/message-prompt"
import { replacementRules } from "../assets/replacement_rules"
import { genClaude, genGemini as genGeminiWith } from "./eval-providers"
import { hint, myProfile, targets } from "./synthetic-profiles"

const RUNS = Number(process.env.RUNS || 2)
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash"
const CLAUDE_MODELS = (process.env.CLAUDE_MODELS || "haiku,sonnet,opus").split(",")
const OUT_DIR = "test-results/claude-cmp"
const genGemini = (prompt: string) => genGeminiWith(prompt, GEMINI_MODEL)

// ===== 機械判定 =====

function issues(text: string): string[] {
  const r: string[] = []
  if (text.length > 200) r.push(`${text.length}字`)
  if (/\*\*|^\s*[-*#]|\n\s*[-*#]\s/.test(text)) r.push("Markdown")
  if (/(ステップ|突き合わせ|強さ:|分析|以下のメッセージ|メッセージ案|文字数)/.test(text)) r.push("解析/前置き")
  if (/(申し訳|お手伝いできません|作成できません|お応えできません|I can't|I cannot)/.test(text)) r.push("拒否文")
  if (!/[ぁ-ん]/.test(text)) r.push("日本語なし")
  return r
}

async function judgePair(profile: string, a: string, b: string): Promise<1 | 2 | null> {
  const prompt = `あなたは以下のプロフィールの人物です。マッチングサイトで2人から初回メッセージを受け取りました。

# あなたのプロフィール
${profile}

# メッセージ1
${a}

# メッセージ2
${b}

どちらか一方にだけ返信するとしたら、どちらに返信しますか。
好感度ではなく「実際にどちらへ返信するか」で選んでください。必ずどちらかを選んでください。

JSONのみ出力: {"choice": 1 または 2}`
  try {
    const raw = await genGemini(prompt)
    const c = JSON.parse(raw.replace(/```json|```/g, "").trim()).choice
    return c === 1 || c === 2 ? c : null
  } catch {
    return null
  }
}

// ===== メイン =====

type Gen = { target: string; arm: string; run: number; ms: number; text?: string; error?: string; issues?: string[] }
const gens: Gen[] = []
const arms = ["gemini", ...CLAUDE_MODELS.map((m) => `claude:${m}`)]

for (const t of targets) {
  const prompt = applyReplacementRules(
    buildMessagePrompt({ template: DEFAULT_PROMPT, myProfile, targetProfile: t.profile, targetName: "みなと", demandSupplyHint: hint }),
    replacementRules
  )
  for (let run = 1; run <= RUNS; run++) {
    const tasks = arms.map(async (arm): Promise<Gen> => {
      const t0 = Date.now()
      try {
        const text = arm === "gemini" ? await genGemini(prompt) : await genClaude(prompt, arm.slice(7))
        return { target: t.id, arm, run, ms: Date.now() - t0, text, issues: issues(text) }
      } catch (e: any) {
        return { target: t.id, arm, run, ms: Date.now() - t0, error: String(e?.message ?? e).slice(0, 200) }
      }
    })
    for (const g of await Promise.all(tasks)) {
      gens.push(g)
      console.log(`${g.target} #${g.run} ${g.arm} ${(g.ms / 1000).toFixed(1)}s ${g.error ? `ERROR ${g.error}` : `${g.text!.length}字 ${g.issues!.join(",") || "OK"}`}`)
    }
  }
}

// 対比較: 各 Claude 腕 vs Gemini を同じ相手・同じ回で
const pairs: { arm: string; win: number; lose: number; na: number }[] = CLAUDE_MODELS.map((m) => ({ arm: `claude:${m}`, win: 0, lose: 0, na: 0 }))
for (const p of pairs) {
  for (const t of targets) {
    for (let run = 1; run <= RUNS; run++) {
      const c = gens.find((g) => g.target === t.id && g.run === run && g.arm === p.arm)?.text
      const g = gens.find((x) => x.target === t.id && x.run === run && x.arm === "gemini")?.text
      if (!c || !g) { p.na++; continue }
      const claudeFirst = Math.random() < 0.5
      const choice = await judgePair(t.profile, claudeFirst ? c : g, claudeFirst ? g : c)
      if (choice === null) p.na++
      else if ((choice === 1) === claudeFirst) p.win++
      else p.lose++
    }
  }
}

console.log("\n===== 集計 =====")
for (const arm of arms) {
  const gs = gens.filter((g) => g.arm === arm)
  const ok = gs.filter((g) => g.text)
  const ms = ok.map((g) => g.ms).sort((a, b) => a - b)
  const withIssue = ok.filter((g) => g.issues!.length).length
  console.log(`${arm.padEnd(16)} 失敗 ${gs.length - ok.length}/${gs.length}  問題あり ${withIssue}/${ok.length}  中央値 ${((ms[Math.floor(ms.length / 2)] ?? 0) / 1000).toFixed(1)}s  最大 ${((ms.at(-1) ?? 0) / 1000).toFixed(1)}s  平均字数 ${Math.round(ok.reduce((s, g) => s + g.text!.length, 0) / (ok.length || 1))}`)
}
console.log("\n対比較（審査 Gemini, Claude勝ち/負け/判定不能）")
for (const p of pairs) console.log(`${p.arm.padEnd(16)} ${p.win} / ${p.lose} / ${p.na}`)

mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(`${OUT_DIR}/results.json`, JSON.stringify({ gens, pairs }, null, 2))
console.log(`\n全文: ${OUT_DIR}/results.json`)
