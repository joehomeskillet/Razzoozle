import { avatarArt } from "@razzoozle/web/features/characters/art/avatar"
import * as dicebear from "@razzoozle/web/features/game/utils/dicebear"
import { cleanup, find, findAll, hasText, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { act } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import Avatar from "./Avatar"

it("renders local figures without DiceBear and falls back to initials for unknown costumes", async () => {
  const generate = vi.spyOn(dicebear, "generateAvatar")
  const show = async (src: string) => {
    await render(<Avatar name="Ada Lovelace" src={src} />)
    await act(() => vi.dynamicImportSettled())
  }
  setupDom()
  try {
    for (const { figure, costume, src } of avatarArt) {
      await show(`dicebear:${figure}:${costume}`)
      expect(find(p => p.src === src).alt).toBe("")
    }
    for (const id of ["dicebear:raz:bee", "dicebear:zoo:unknown", "dicebear:raz:cat:extra"]) {
      await show(id)
      expect(findAll(p => p.src)).toHaveLength(0)
      expect(hasText("AL")).toBe(true)
    }
    expect(generate).not.toHaveBeenCalled()
    await show("dicebear:people:old:seed")
    expect(generate).toHaveBeenCalledWith("people", "old:seed")
    expect(find(p => p.alt === "Ada Lovelace").src).toMatch(/^data:image\/svg\+xml/u)
  } finally {
    generate.mockRestore()
    cleanup()
  }
})

const initialsFor = (name: string) => {
  const html = renderToStaticMarkup(<Avatar name={name} />)
  const match = />([^<]*)<\/div>$/.exec(html)
  return match?.[1] ?? ""
}

describe("Avatar fallback initials", () => {
  it.each([
    ["Spielerin 1", "1"],
    ["Spielerin 10", "10"],
    ["Spielerin 18", "18"],
    ["Spielerin 29", "29"],
    ["DZ-Alessandra", "DA"],
    ["DZ-Béatrice", "DB"],
    ["DZ-Harald Zimmermann", "DZ"],
    ["Maximiliane", "MA"],
    ["Jo", "JO"],
    ["🦊 Max", "🦊M"],
    ["🦊", "🦊"],
    ["", "?"],
  ])("derives %s -> %s", (name, expected) => {
    expect(initialsFor(name)).toBe(expected)
  })
})
