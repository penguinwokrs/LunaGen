/**
 * 評価ハーネス用の生成呼び出し
 *
 * Gemini は本番と同じ safetySettings で、Claude は本番と同じ Native Messaging ホスト
 * （native-host/lunagen_claude.py）を直接起動して生成する。Chrome を挟まないだけで経路は同じ。
 * Gemini のキーは ~/.gemini_api_key。
 */
import { generateText } from "ai"
import { createGoogleGenerativeAI } from "@ai-sdk/google"
import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { homedir } from "node:os"

const google = createGoogleGenerativeAI({ apiKey: readFileSync(`${homedir()}/.gemini_api_key`, "utf8").trim() })
const SAFETY = [
  { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
  { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" }
]

export async function genGemini(prompt: string, model: string): Promise<string> {
  const { text } = await generateText({
    model: google(model),
    prompt,
    providerOptions: { google: { safetySettings: SAFETY } as any }
  })
  return (text || "").trim()
}

/** 本番と同じホストを Native Messaging の形式で叩く */
export function genClaude(prompt: string, model: string): Promise<string> {
  const body = Buffer.from(JSON.stringify({ prompt, model }), "utf8")
  const len = Buffer.alloc(4)
  len.writeUInt32LE(body.length)
  return new Promise((resolve, reject) => {
    const p = spawn("python3", ["native-host/lunagen_claude.py"])
    const chunks: Buffer[] = []
    let err = ""
    p.stdout.on("data", (c) => chunks.push(c))
    p.stderr.on("data", (c) => (err += c))
    p.on("close", () => {
      const out = Buffer.concat(chunks)
      if (out.length < 4) return reject(new Error(`host no output: ${err.slice(0, 200)}`))
      const res = JSON.parse(out.subarray(4, 4 + out.readUInt32LE(0)).toString("utf8"))
      res.error ? reject(new Error(res.error)) : resolve(res.text)
    })
    p.stdin.end(Buffer.concat([len, body]))
  })
}
