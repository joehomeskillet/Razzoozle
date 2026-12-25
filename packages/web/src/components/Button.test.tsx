import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import Button, { type ButtonVariant } from "./Button"

it("uses the game primary at rest and derives only interaction colours", () => {
  const html = renderToStaticMarkup(<Button>Go</Button>)
  expect(html).toContain("bg-brand-primary")
  expect(html).toContain("text-primary-contrast-text")
  expect(html).toContain("hover:bg-primary-hover")
  expect(html).toContain("active:bg-primary-pressed")
})

describe("Button focus ring", () => {
  it.each<ButtonVariant>(["primary", "secondary", "danger", "ghost", "stage"])(
    "uses the shared accent outline for %s",
    (variant) => {
      const html = renderToStaticMarkup(<Button variant={variant}>Go</Button>)

      expect(html).toContain("focus-visible:outline-[var(--color-primary)]")
      expect(html).not.toContain("focus-visible:outline-white")
    },
  )
})
