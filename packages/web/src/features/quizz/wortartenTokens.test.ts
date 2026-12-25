import { describe, expect, it } from "vitest"

import { reconcileWortartenTokens, tokenizeSentence, tokensMatchSentence } from "./wortartenTokens"

describe("Wortarten token comparison", () => {
  it("splits words on whitespace and keeps punctuation attached", () => {
    expect(tokenizeSentence("  Paul\t rennt.\n")).toEqual(["Paul", "rennt."])
  })

  it("accepts the punctuation-free tokens of the German template", () => {
    expect(tokensMatchSentence(
      "Der schnelle Hund rennt freudig davon.",
      ["Der", "schnelle", "Hund", "rennt", "freudig", "davon"],
    )).toBe(true)
  })

  it("ignores inline Markdown and word-edge punctuation", () => {
    expect(tokensMatchSentence(
      "«**Der schnelle** [Hund rennt](https://example.test).» — ~~davon~~!",
      ["Der", "schnelle", "Hund", "rennt", "davon"],
    )).toBe(true)
    expect(tokensMatchSentence("E-Mail", ["EMail"])).toBe(false)
    expect(tokensMatchSentence("Paul **ren**nt", ["Paul", "rennt"])).toBe(true)
  })

  it("rejects a different word list and a different word order", () => {
    expect(tokensMatchSentence("Paul rennt", ["Anna", "singt"])).toBe(false)
    expect(tokensMatchSentence("Paul rennt", ["rennt", "Paul"])).toBe(false)
  })
})

describe("Wortarten token reconciliation", () => {
  const previous = {
    sentence: "Paul rennt schnel weiter",
    tokens: ["Paul", "rennt", "schnel", "weiter"],
    solutions: [1, 2, 3, 4],
    disabledTokens: [1, 2, 3],
  }

  it("keeps the assignment and disabled state of a corrected word", () => {
    expect(reconcileWortartenTokens(previous, "Paul rennt schnell weiter.")).toEqual({
      tokens: ["Paul", "rennt", "schnell", "weiter."],
      solutions: [1, 2, 3, 4],
      disabledTokens: [1, 2, 3],
    })
  })

  it.each([
    ["Paul court vit ?", ["Paul", "court", "vit", "?"], [1, 2, 3, 0], 2],
    ["Paul court — vit ?", ["Paul", "court", "—", "vit", "?"], [1, 2, 0, 3, 0], 3],
  ])("ignores standalone punctuation when aligning a correction in %s", (sentence, tokens, solutions, disabledIndex) => {
    expect(tokensMatchSentence(sentence, tokens)).toBe(true)
    expect(reconcileWortartenTokens({
      sentence, tokens, solutions, disabledTokens: [disabledIndex],
    }, "Paul court vite ?")).toEqual({
      tokens: ["Paul", "court", "vite"],
      solutions: [1, 2, 3],
      disabledTokens: [2],
    })
  })

  it.each([
    ["Paul rennt.", ["Paul", "rennt."], "Paul rennt?", ["Paul", "rennt?"]],
    ["Paul, rennt", ["Paul,", "rennt"], "Paul rennt", ["Paul", "rennt"]],
    ["**Paul** rennt", ["**Paul**", "rennt"], "Paul rennt", ["Paul", "rennt"]],
    ["Paul rennt.", ["Paul", "rennt"], "Paul rennt?", ["Paul", "rennt"]],
  ])("updates word text that followed the old sentence %s", (sentence, tokens, nextSentence, nextTokens) => {
    expect(reconcileWortartenTokens({
      sentence, tokens, solutions: [1, 2], disabledTokens: [1],
    }, nextSentence)).toEqual({
      tokens: nextTokens,
      solutions: [1, 2],
      disabledTokens: [1],
    })
  })

  it("shifts assignments and disabled positions on insertion in the middle", () => {
    expect(reconcileWortartenTokens(previous, "Paul rennt heute schnel weiter")).toEqual({
      tokens: ["Paul", "rennt", "heute", "schnel", "weiter"],
      solutions: [1, 2, -1, 3, 4],
      disabledTokens: [1, 3, 4],
    })
  })

  it("drops only the removed word and its assignment on deletion", () => {
    expect(reconcileWortartenTokens(previous, "Paul schnel weiter")).toEqual({
      tokens: ["Paul", "schnel", "weiter"],
      solutions: [1, 3, 4],
      disabledTokens: [1, 2],
    })
  })

  it("preserves both occurrences separately when changing the words between them", () => {
    const repeated = {
      sentence: "die Katze und die Maus",
      tokens: ["die", "Katze", "und", "die", "Maus"],
      solutions: [1, 2, 3, 4, 5],
      disabledTokens: [3],
    }
    expect(reconcileWortartenTokens(repeated, "die Katze jagt die Maus")).toEqual({
      tokens: ["die", "Katze", "jagt", "die", "Maus"],
      solutions: [1, 2, 3, 4, 5],
      disabledTokens: [3],
    })
    expect(reconcileWortartenTokens(repeated, "die Maus")).toEqual({
      tokens: ["die", "Maus"],
      solutions: [4, 5],
      disabledTokens: [0],
    })
  })

  it("finds an unchanged word between edits and clears all state on empty input", () => {
    expect(reconcileWortartenTokens(previous, "Anna rennt heute viel schneller")).toEqual({
      tokens: ["Anna", "rennt", "heute", "viel", "schneller"],
      solutions: [1, 2, -1, -1, -1],
      disabledTokens: [1],
    })
    expect(reconcileWortartenTokens(previous, " ")).toEqual({
      tokens: [],
      solutions: [],
      disabledTokens: [],
    })
  })

  it("keeps assignments at the start when the same words are appended", () => {
    expect(reconcileWortartenTokens({
      sentence: "die Katze",
      tokens: ["die", "Katze"],
      solutions: [1, 2],
      disabledTokens: [1],
    }, "die Katze und die Katze")).toEqual({
      tokens: ["die", "Katze", "und", "die", "Katze"],
      solutions: [1, 2, -1, -1, -1],
      disabledTokens: [1],
    })
  })

  it("leaves newly split words unassigned (-1)", () => {
    expect(reconcileWortartenTokens({
      sentence: "",
      tokens: [],
      solutions: [],
      disabledTokens: [],
    }, "Die kleine Katze schläft.")).toEqual({
      tokens: ["Die", "kleine", "Katze", "schläft."],
      solutions: [-1, -1, -1, -1],
      disabledTokens: [],
    })
  })
})
