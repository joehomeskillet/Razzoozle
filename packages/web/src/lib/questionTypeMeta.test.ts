import { describe, it, expect } from "vitest"
import {
  TYPE_META,
  TYPE_META_BY_ID,
  TYPE_GROUPS,
  type QuestionTypeKey,
} from "./questionTypeMeta"
import { QUESTION_TYPES } from "@razzoozle/common/constants"

describe("questionTypeMeta", () => {
  it("TYPE_META contains exactly 18 entries", () => {
    // 17 canonical types + vokabelliste pseudo type
    expect(TYPE_META.length).toBe(18)
  })

  it("every QUESTION_TYPES entry has a TYPE_META entry", () => {
    const typeIds = new Set(TYPE_META.map((m) => m.id))
    for (const questionType of QUESTION_TYPES) {
      expect(typeIds.has(questionType)).toBe(true)
    }
  })

  it("vokabelliste pseudo type is in TYPE_META", () => {
    const typeIds = new Set(TYPE_META.map((m) => m.id))
    expect(typeIds.has("vokabelliste")).toBe(true)
  })

  it("TYPE_META contains no unknown IDs", () => {
    const knownTypes = new Set([...QUESTION_TYPES, "vokabelliste"] as const)
    for (const meta of TYPE_META) {
      expect(knownTypes.has(meta.id as QuestionTypeKey)).toBe(true)
    }
  })

  it("TYPE_META_BY_ID is derived correctly from TYPE_META", () => {
    expect(Object.keys(TYPE_META_BY_ID).length).toBe(TYPE_META.length)
    for (const meta of TYPE_META) {
      expect(TYPE_META_BY_ID[meta.id]).toEqual(meta)
    }
  })

  it("all TYPE_META entries have required fields", () => {
    for (const meta of TYPE_META) {
      expect(meta.id).toBeDefined()
      expect(meta.icon).toBeDefined()
      expect(meta.labelKey).toBeDefined()
      expect(meta.descKey).toBeDefined()
    }
  })

  it("requiresKlassen is set only for mathematik, wortarten, vokabelliste", () => {
    const requiresKlassenIds = new Set(
      TYPE_META.filter((m) => m.requiresKlassen).map((m) => m.id),
    )
    expect(requiresKlassenIds).toEqual(
      new Set(["mathematik", "wortarten", "vokabelliste"]),
    )
  })

  it("isPseudoType is set only for vokabelliste", () => {
    const pseudoTypes = TYPE_META.filter((m) => m.isPseudoType)
    expect(pseudoTypes.length).toBe(1)
    expect(pseudoTypes[0]?.id).toBe("vokabelliste")
  })

  it("groups every type once, in the specified column order", () => {
    expect(TYPE_GROUPS.map((column) => column.map(({ id }) => id))).toEqual([
      ["common"], ["arrange", "language"], ["collect"],
    ])
    const groupedTypes = TYPE_GROUPS.flatMap((column) => column.flatMap(({ types }) => types))
    expect(groupedTypes).toEqual([
      "choice", "multiple-select", "boolean", "type-answer", "slider",
      "matching", "sequencing", "drop-pin", "fill-blank", "sentence-builder", "wortarten", "vokabelliste", "mathematik",
      "poll", "word-cloud", "brainstorm", "confidence", "micro-lesson",
    ])
    expect([...groupedTypes].sort()).toEqual(TYPE_META.map(({ id }) => id).sort())
  })
})
