import { describe, expect, it } from "vitest"

import { pickMessageShape } from "./message-shape"

/** 決まった値を順に返す乱数 */
const seq = (...xs: number[]) => {
  let i = 0
  return () => xs[i++ % xs.length]
}

describe("pickMessageShape", () => {
  it("乱数を固定すると決まった形になる", () => {
    // 自分の話あり、自分から入る、最初の問い、挨拶あり、名前なし、短め
    const shape = pickMessageShape(seq(0.9, 0, 0, 0, 0.9, 0.9))
    expect(shape).toContain("書き出し: 自分のことから入る")
    expect(shape).toContain("問い: 選択肢を並べず")
    expect(shape).toContain("自分の話: 自分の事実を1つ入れる")
    expect(shape).toContain("挨拶: 冒頭に短く入れる")
    expect(shape).toContain("名前: 呼びかけない")
    expect(shape).toContain("60〜100字")
  })

  it("自分の話を入れない回は、自分から入る書き出しを選ばない", () => {
    const shape = pickMessageShape(seq(0, 0, 0, 0, 0, 0))
    expect(shape).toContain("自分の話: 今回は入れない")
    expect(shape).not.toContain("自分のことから入る")
  })

  it("自分の話を入れない回は約1/3", () => {
    let none = 0
    for (let i = 0; i < 3000; i++) if (pickMessageShape().includes("今回は入れない")) none++
    expect(none / 3000).toBeGreaterThan(0.28)
    expect(none / 3000).toBeLessThan(0.39)
  })

  it("プレミアムでは長さの指示を出さず、自分の話を必ず入れる", () => {
    const shape = pickMessageShape(seq(0, 0, 0, 0, 0, 0), { isPremium: true })
    expect(shape).not.toContain("長さ")
    expect(shape).toContain("自分の話: 自分の事実を1つ入れる")
  })

  it("乱数の端でも候補の外に出ない", () => {
    expect(pickMessageShape(() => 0.999999)).not.toContain("undefined")
    expect(pickMessageShape(() => 0)).not.toContain("undefined")
  })
})

describe("pickMessageShape: 話題の軸", () => {
  it("7番目の乱数で、嗜好から選ぶ回と自由に選ぶ回が分かれる", () => {
    expect(pickMessageShape(seq(0, 0, 0, 0, 0, 0, 0))).toContain("話題: 相手の嗜好")
    expect(pickMessageShape(seq(0, 0, 0, 0, 0, 0, 0.9))).toContain("話題: 相手の一節は、自己紹介・嗜好・求める条件のどこから")
  })

  it("嗜好から選ぶ回は約半分", () => {
    let kink = 0
    for (let i = 0; i < 3000; i++) if (pickMessageShape().includes("話題: 相手の嗜好")) kink++
    expect(kink / 3000).toBeGreaterThan(0.45)
    expect(kink / 3000).toBeLessThan(0.55)
  })
})
