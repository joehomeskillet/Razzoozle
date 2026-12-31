// Unit tests for FillBlankDisplay component.
//
// Tests verify:
// 1. Renders correct options when provided
// 2. GUARD: Returns null (no output) when correctOptions is undefined or empty
// 3. Applies correct styling classes to options and container
// 4. Renders label with correct styling
// 5. Options arranged in flex wrap container with correct spacing
//
// NOTE: vitest env is 'node' (no jsdom). Uses React's server renderer.

import { createInstance } from "i18next"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import gameDe from "@razzoozle/web/locales/de/game.json"

import { FillBlankDisplay } from "./FillBlankDisplay"

const renderWithI18n = async (component: React.ReactNode) => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["game"],
    resources: {
      de: {
        game: gameDe,
      },
    },
  })

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>{component}</I18nextProvider>,
  )
}

describe("FillBlankDisplay — Value Display Component", () => {
  it("restores word boundaries in the stage sentence from a snapshot", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay stage correctOptions={["Bern", "Schweiz"]} segments={["Es ist", "(", ")."]} />,
    )
    expect(markup).toContain("Es ist Bern (Schweiz).")
  })

  it("separates consecutive blanks in the stage sentence", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay stage correctOptions={["Guten", "Morgen"]} segments={["", "", "!"]} />,
    )
    expect(markup).toContain(">Guten Morgen!<")
  })

  it("renders the whole stage sentence with single spaces and the authored punctuation", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay stage correctOptions={["Bern ", " Schweiz"]} segments={["", " liegt in der ", "."]} />,
    )
    expect(markup).toContain("Bern liegt in der Schweiz.")
  })

  it("preserves separate options for an incomplete stored sentence", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay stage correctOptions={["Bern", "Schweiz"]} segments={["In "]} />,
    )
    expect(markup).toContain("Bern")
    expect(markup).toContain("Schweiz")
    expect(markup).not.toContain("In ")
  })

  it("renders correct options", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay correctOptions={["apple", "orange", "banana"]} />,
    )

    expect(markup).toContain("Richtige Lösungen")
    expect(markup).toContain("apple")
    expect(markup).toContain("orange")
    expect(markup).toContain("banana")
  })

  it("renders single correct option", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay correctOptions={["answer"]} />,
    )

    expect(markup).toContain("Richtige Lösungen")
    expect(markup).toContain("answer")
  })

  it("GUARD: returns no output when correctOptions is undefined", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay />,
    )

    expect(markup.trim()).toBe("")
  })

  it("GUARD: returns no output when correctOptions is empty array", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay correctOptions={[]} />,
    )

    expect(markup.trim()).toBe("")
  })

  it("applies correct styling classes to options", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay correctOptions={["test"]} />,
    )

    expect(markup).toContain("text-state-correct-text")
    expect(markup).toContain("inline-flex")
    expect(markup).toContain("items-center")
    expect(markup).toContain("bg-state-correct")
  })

  it("applies correct styling to container", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay correctOptions={["test"]} />,
    )

    expect(markup).toContain("w-full")
    expect(markup).toContain("bg-surface")
    expect(markup).toContain("text-center")
  })

  it("renders label with correct styling", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay correctOptions={["test"]} />,
    )

    expect(markup).toContain("Richtige Lösungen")
    expect(markup).toContain("text-sm")
    expect(markup).toContain("font-semibold")
  })

  it("renders options in flex wrap container", async () => {
    const markup = await renderWithI18n(
      <FillBlankDisplay correctOptions={["opt1", "opt2"]} />,
    )

    expect(markup).toContain("flex")
    expect(markup).toContain("flex-wrap")
    expect(markup).toContain("justify-center")
    expect(markup).toContain("gap-2")
  })
})
