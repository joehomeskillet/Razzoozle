import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import Avatar from "./Avatar"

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
