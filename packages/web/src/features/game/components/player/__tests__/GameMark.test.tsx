import { zeichenArt } from "@razzoozle/web/features/characters/art/zeichen"
import { cleanup, find, render, setupDom } from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { afterEach, expect, it } from "vitest"
import { GameMark } from "../GameMark"

afterEach(cleanup)

it.each([["streak", "flamme"], ["up", "auf"], ["down", "ab"]] as const)(
  "renders the approved %s tile and its monochrome form",
  (kind, key) => {
    setupDom()
    render(<GameMark kind={kind} />)
    expect(find(props => props.src === zeichenArt[key]).alt).toBe("")
    render(<GameMark kind={kind} monochrome />)
    const mark = find(props => props.style?.mask)
    expect(mark.style.mask).toContain(zeichenArt[`form-${key}`])
    expect(mark.style.WebkitMask).toBe(mark.style.mask)
  },
)
