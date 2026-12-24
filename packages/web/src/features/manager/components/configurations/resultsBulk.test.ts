import { describe, expect, it } from "vitest"

import { chunkResultIds, RESULTS_BULK_LIMIT } from "./resultsBulk"

describe("chunkResultIds", () => {
  it("splits a selection larger than the server limit into blocks of 200", () => {
    const ids = Array.from({ length: 250 }, (_, index) => `r${index}`)
    const chunks = chunkResultIds(ids)

    expect(chunks).toHaveLength(2)
    expect(chunks[0]).toHaveLength(RESULTS_BULK_LIMIT)
    expect(chunks[1]).toHaveLength(50)
    expect(chunks[0][0]).toBe("r0")
    expect(chunks[1][0]).toBe("r200")
  })

  it("keeps a selection at the limit in one block", () => {
    const ids = Array.from({ length: RESULTS_BULK_LIMIT }, (_, index) => `${index}`)
    expect(chunkResultIds(ids)).toEqual([ids])
    expect(chunkResultIds([])).toEqual([])
  })
})
