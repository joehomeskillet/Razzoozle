import type { Question } from "@razzoozle/common/types/game"
import cases from "@razzoozle/common/validators/__fixtures__/preview-cases.json"
import { expect, it } from "vitest"
import { localPreview } from "./localPreview"

it("local_preview_matches_the_server", () => {
  expect(cases).toHaveLength(11)
  for (const { question, select } of cases) {
    const actual = localPreview(question as Question)
    actual.shuffledChunks?.sort()
    select.shuffledChunks?.sort()
    expect(actual, question.type).toEqual(select)
  }
})
