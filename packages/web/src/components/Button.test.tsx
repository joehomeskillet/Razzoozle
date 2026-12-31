import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import Button, { type ButtonVariant } from "./Button"

it("uses the game primary at rest and derives only interaction colours", () => {
  const html = renderToStaticMarkup(<Button>Go</Button>)
  expect(html).toContain("bg-brand-primary")
  expect(html).toContain("text-primary-contrast-text")
  expect(html).toContain("button-primary")
})

it("lets theme sizes override the default size without changing the colour", () => {
  const html = renderToStaticMarkup(
    <Button className="rounded-theme text-stage-title">Go</Button>,
  )
  expect(html).toContain("text-primary-contrast-text")
  expect(html).toContain("text-stage-title")
  expect(html).not.toContain("text-base")
  expect(html).not.toContain("rounded-lg")
})

describe("Button surface", () => {
  it("compensates for the thicker border only when the stage button has one", () => {
    const framed = renderToStaticMarkup(<Button variant="stage" size="lg">Go</Button>)
    const vote = renderToStaticMarkup(<Button variant="stage" size="lg" className="border-0 px-3">Vote</Button>)
    expect(framed).toContain("border-2")
    expect(framed).toContain("py-1.75")
    expect(vote).toContain("py-2")
    expect(vote).not.toContain("py-1.75")
  })

  it.each<ButtonVariant>(["primary", "secondary", "danger", "ghost", "stage"])(
    "keeps %s flat and inherits the shared outline",
    (variant) => {
      const html = renderToStaticMarkup(<Button variant={variant}>Go</Button>)

      expect(html).not.toContain("focus-visible:outline")
      expect(html).not.toContain("shadow-")
    },
  )
})
