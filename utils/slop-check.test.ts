import { describe, expect, it } from "vitest"

import { findSlop, withSlopRetry } from "./slop-check"

const myProfile = "リードする側。言葉で少しずつ追い詰めていくのが好きです。"
const targetProfile = "甘やかされながら、ちゃんと叱ってもらえる関係が理想。"

describe("findSlop", () => {
  it("決まり文句を検出する", () => {
    expect(findSlop("写真展の話が気になりました。")).toEqual(["着目の表明"])
    expect(findSlop("そこに目が留まりました")).toEqual(["着目の表明"])
    expect(findSlop("書くのは会場と家、どちらが多いですか？")).toEqual(["2択の問い"])
    expect(findSlop("焦らず進めたいほうです。")).toEqual(["自分の型の説明"])
    expect(findSlop("具体的にどんな場面が好きですか？")).toEqual(["面接調の問い"])
    expect(findSlop("どういったきっかけですか？")).toEqual(["面接調の問い"])
  })

  it("相手の文を8字以上そのまま「」で引用したら検出する", () => {
    expect(findSlop("「ちゃんと叱ってもらえる」のところ、", { targetProfile })).toEqual(["長い引用"])
  })

  it("7字以下の引用と、相手が書いていない語句の「」は検出しない", () => {
    expect(findSlop("「ちゃんと」の重み、", { targetProfile })).toEqual([])
    expect(findSlop("「ちゃんと叱られたい気持ち」は", { targetProfile })).toEqual([])
  })

  it("自分のプロフィールと12字以上一致したら検出する", () => {
    expect(findSlop("僕は言葉で少しずつ追い詰めていくのが好きで", { myProfile })).toEqual(["自分プロフィールの丸写し"])
  })

  it("11字以下の一致は検出しない", () => {
    expect(findSlop("言葉で少しずつ追い詰め方を", { myProfile })).toEqual([])
  })

  it("何も無ければ空", () => {
    expect(findSlop("夜勤明けのサウナ、そのまま寝ちゃいますか？", { myProfile, targetProfile })).toEqual([])
  })
})

describe("findSlop: 自分の型の説明の言い換え", () => {
  it("「〜なほうなのですが」「〜タイプなんですが」も検出する", () => {
    expect(findSlop("好きなほうなのですが、")).toEqual(["自分の型の説明"])
    expect(findSlop("じっくりいくタイプなんですが")).toEqual(["自分の型の説明"])
  })
})

describe("withSlopRetry", () => {
  const ctx = {}
  const id = (s: string) => s

  it("引っかからなければ作り直さない", async () => {
    let called = 0
    const r = await withSlopRetry("夜勤明けのサウナ、そのまま寝ますか？", async () => (called++, "x"), id, ctx)
    expect(r.retried).toBe(false)
    expect(called).toBe(0)
  })

  it("作り直しの指示に引っかかった項目を伝え、検出の少ないほうを採る", async () => {
    let note = ""
    const r = await withSlopRetry(
      "写真展が気になりました。会場と家、どちらが多いですか？",
      async (n) => ((note = n), "写真展のあと、どこで書くんですか？"),
      id,
      ctx
    )
    expect(note).toContain("前置き")
    expect(note).toContain("選択肢を並べない")
    expect(r.result).toBe("写真展のあと、どこで書くんですか？")
    expect(r.retried).toBe(true)
  })

  it("作り直しても減らなければ1回目を採る", async () => {
    const first = "気になりました。どちらが多いですか？"
    const r = await withSlopRetry(first, async () => "目が留まりました。どちらが好きですか？", id, ctx)
    expect(r.result).toBe(first)
  })

  it("作り直しが空なら1回目を採る", async () => {
    const first = "気になりました"
    const r = await withSlopRetry(first, async () => "", id, ctx)
    expect(r.result).toBe(first)
  })
})
