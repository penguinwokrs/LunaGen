import { describe, expect, it } from "vitest"

import { pickMessageShape } from "./message-shape"

/** 決まった値を順に返す乱数 */
const seq = (...xs: number[]) => {
  let i = 0
  return () => xs[i++ % xs.length]
}

describe("pickMessageShape", () => {
  it("乱数を固定すると決まった形になる", () => {
    // 最初の問い、挨拶あり、名前なし、短め、自由な話題
    const shape = pickMessageShape(seq(0, 0, 0.9, 0.9, 0.9))
    expect(shape).toContain("書き出し: 相手の一節に出てくる具体的な事柄に触れて入る")
    expect(shape).toContain("問い: 選択肢を並べず")
    expect(shape).toContain("挨拶: 冒頭に短く入れる")
    expect(shape).toContain("名前: 呼びかけない")
    expect(shape).toContain("110〜150字")
    expect(shape).toContain("話題: 相手の一節は、自己紹介・嗜好・求める条件のどこから")
  })

  // v1.23.0 までは半分の回で自分の話から入り、1/3 の回で自分の話を入れなかった
  it("毎回、相手の話から入って受け止めを続け、自分の話は短く後ろに置く", () => {
    for (let i = 0; i < 200; i++) {
      const shape = pickMessageShape()
      expect(shape).toContain("書き出し: 相手の一節に出てくる具体的な事柄に触れて入る")
      expect(shape).toContain("中身: 相手の一節を軸にする")
      expect(shape).toContain("自分の話: 相手の話を受けたあとに")
      expect(shape).not.toContain("自分のことから入る")
    }
  })

  it("長さは 110〜150字 か 150〜190字（上限200字の範囲）", () => {
    expect(pickMessageShape(seq(0, 0, 0, 0, 0))).toContain("150〜190字")
    expect(pickMessageShape(seq(0, 0, 0, 0.9, 0))).toContain("110〜150字")
  })

  it("プレミアムでは長さの指示を出さない", () => {
    expect(pickMessageShape(seq(0, 0, 0, 0, 0), { isPremium: true })).not.toContain("長さ")
  })

  it("乱数の端でも候補の外に出ない", () => {
    expect(pickMessageShape(() => 0.999999)).not.toContain("undefined")
    expect(pickMessageShape(() => 0)).not.toContain("undefined")
  })
})

describe("pickMessageShape: 話題の軸", () => {
  it("5番目の乱数で、嗜好から選ぶ回と自由に選ぶ回が分かれる", () => {
    expect(pickMessageShape(seq(0, 0, 0, 0, 0))).toContain("話題: 相手の嗜好")
    expect(pickMessageShape(seq(0, 0, 0, 0, 0.9))).toContain("話題: 相手の一節は、自己紹介・嗜好・求める条件のどこから")
  })

  it("嗜好から選ぶ回は約半分", () => {
    let kink = 0
    for (let i = 0; i < 3000; i++) if (pickMessageShape().includes("話題: 相手の嗜好")) kink++
    expect(kink / 3000).toBeGreaterThan(0.45)
    expect(kink / 3000).toBeLessThan(0.55)
  })
})
