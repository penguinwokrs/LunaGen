import { describe, expect, it } from "vitest"

import { isNewerVersion, shouldReload } from "./self-reload"

describe("isNewerVersion", () => {
  it("数字の大小で比べる（文字列の辞書順ではない）", () => {
    expect(isNewerVersion("1.22.10", "1.22.9")).toBe(true)
    expect(isNewerVersion("1.23.0", "1.22.9")).toBe(true)
    expect(isNewerVersion("2.0.0", "1.99.99")).toBe(true)
  })

  it("同じか古ければ false", () => {
    expect(isNewerVersion("1.22.1", "1.22.1")).toBe(false)
    expect(isNewerVersion("1.22.0", "1.22.1")).toBe(false)
  })

  it("桁数が違っても比べられる", () => {
    expect(isNewerVersion("1.22.1", "1.22")).toBe(true)
    expect(isNewerVersion("1.22", "1.22.0")).toBe(false)
  })
})

describe("shouldReload", () => {
  const base = { installType: "development", runningVersion: "1.22.1", diskVersion: "1.23.0", busy: false }

  it("unpacked で、ディスクの版が新しければ読み込み直す", () => {
    expect(shouldReload(base)).toBe(true)
  })

  it("CRX やストアで入れた拡張では読み込み直さない", () => {
    expect(shouldReload({ ...base, installType: "normal" })).toBe(false)
  })

  it("生成中は見送る", () => {
    expect(shouldReload({ ...base, busy: true })).toBe(false)
  })

  it("ディスクの版が読めない・同じなら読み込み直さない", () => {
    expect(shouldReload({ ...base, diskVersion: null })).toBe(false)
    expect(shouldReload({ ...base, diskVersion: "1.22.1" })).toBe(false)
  })
})
