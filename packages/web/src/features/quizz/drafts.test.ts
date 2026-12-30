import { afterEach, expect, it, vi } from "vitest"

import { listDrafts, readDraft, removeUnchangedDraft } from "./drafts"

afterEach(() => vi.unstubAllGlobals())

it.each([
  { savedAt: 2, instance: "original", checkOwner: true, removed: false },
  { savedAt: 1, instance: "different", checkOwner: true, removed: false },
  { savedAt: 1, instance: "original", checkOwner: true, removed: true },
  { savedAt: 1, instance: "different", checkOwner: false, removed: true },
  { savedAt: 1, instance: undefined, checkOwner: true, removed: true },
])("removes only the confirmed draft ($savedAt, $instance, owner check $checkOwner)", ({
  savedAt, instance, checkOwner, removed,
}) => {
  const draft = { savedAt: 1, updatedAt: null, subject: "Draft", themeId: "", questions: [] }
  const removeItem = vi.fn()
  vi.stubGlobal("localStorage", {
    getItem: () => JSON.stringify({ ...draft, savedAt, instance }),
    removeItem,
  })

  const expectedOwner = checkOwner ? { instance: "original" } : undefined
  expect(removeUnchangedDraft({ key: "draft-key", draft }, expectedOwner)).toBe(removed)
  if (removed) expect(removeItem).toHaveBeenCalledExactlyOnceWith("draft-key")
  else expect(removeItem).not.toHaveBeenCalled()
})

it("listDrafts keeps the newest draft per saved quiz and every unsaved quiz", () => {
  const entries = new Map<string, string>()
  const add = (suffix: unknown[], savedAt: number, username = "ada") => {
    const key = JSON.stringify(["razzoozle:editor-draft", username, ...suffix])
    entries.set(key, JSON.stringify({ savedAt, updatedAt: null, subject: `Draft ${savedAt}`, themeId: "", questions: [] }))
    return key
  }
  add(["quiz", "saved"], 1)
  const latest = add(["quiz", "saved", "tab-2"], 5)
  const firstNew = add(["quiz", null, "tab-3"], 3)
  const secondNew = add(["quiz", null], 7)
  add(["template", "saved", "tab-4"], 8)
  entries.set(add(["quiz", "broken", "tab-5"], 9), "invalid JSON")
  add(["quiz", "other", "tab-6"], 10, "bob")
  add(["quiz", 42, "tab-7"], 11)
  vi.stubGlobal("localStorage", {
    length: entries.size,
    key: (index: number) => [...entries.keys()][index],
    getItem: (key: string) => entries.get(key),
  })

  expect(listDrafts("ada")).toMatchObject([
    { key: secondNew, quizzId: null, draft: { savedAt: 7 } },
    { key: latest, quizzId: "saved", draft: { savedAt: 5 } },
    { key: firstNew, quizzId: null, draft: { savedAt: 3 } },
  ])
})

it("skips drafts whose finite timestamp lies outside the JavaScript date range", () => {
  const entries = new Map<string, string>()
  const validKey = JSON.stringify(["razzoozle:editor-draft", "ada", "quiz", null, "ok"])
  const tooLargeKey = JSON.stringify(["razzoozle:editor-draft", "ada", "quiz", null, "huge"])
  const tooSmallKey = JSON.stringify(["razzoozle:editor-draft", "ada", "quiz", "saved-1", "tiny"])
  entries.set(validKey, JSON.stringify({ savedAt: 1000, updatedAt: null, subject: "Gültig", themeId: "", questions: [] }))
  entries.set(tooLargeKey, JSON.stringify({ savedAt: 1e16, updatedAt: null, subject: "Kaputt hoch", themeId: "", questions: [] }))
  entries.set(tooSmallKey, JSON.stringify({ savedAt: -1e16, updatedAt: "v1", subject: "Kaputt tief", themeId: "", questions: [] }))
  vi.stubGlobal("localStorage", {
    length: entries.size,
    key: (index: number) => [...entries.keys()][index],
    getItem: (key: string) => entries.get(key) ?? null,
  })

  expect(readDraft(tooLargeKey)).toBeNull()
  expect(readDraft(tooSmallKey)).toBeNull()
  expect(listDrafts("ada")).toMatchObject([{ key: validKey, quizzId: null, draft: { savedAt: 1000 } }])
})

it("listDrafts returns an empty list when storage is blocked", () => {
  vi.stubGlobal("localStorage", {
    get length() { throw new DOMException("Storage blocked", "SecurityError") },
  })

  expect(listDrafts("ada")).toEqual([])
})
