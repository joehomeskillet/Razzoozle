import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"

import Input from "./Input"

const classes = (className?: string) =>
  /class="([^"]*)"/.exec(renderToStaticMarkup(<Input className={className} />))![1].split(" ")

it("lets the classes of the caller replace the defaults", () => {
  const search = classes("rounded-lg pl-10 text-base")
  expect(search).toEqual(expect.arrayContaining(["rounded-lg", "pl-10", "text-base"]))
  expect(search).not.toContain("rounded-theme")
  expect(search).not.toContain("text-lg")
})

it.each([undefined, true])("locks a number field only while the wheel turns (readOnly: %s)", (readOnly) => {
  vi.useFakeTimers()
  const keys = new Set<() => void>()
  const field = {
    readOnly: !!readOnly,
    blur: vi.fn(),
    addEventListener: (_type: string, run: () => void) => keys.add(run),
    removeEventListener: (_type: string, run: () => void) => keys.delete(run),
  }
  const { onWheel } = Input({ type: "number", readOnly }).props
  // Two turns can arrive before the first one is over.
  onWheel({ currentTarget: field })
  onWheel({ currentTarget: field })
  expect(field.readOnly).toBe(true)
  // A key pressed before that must not get lost.
  for (const run of keys) run()
  expect(field.readOnly).toBe(!!readOnly)
  onWheel({ currentTarget: field })
  vi.runAllTimers()
  vi.useRealTimers()
  expect(field.readOnly).toBe(!!readOnly)
  expect(keys.size).toBe(0)
  expect(field.blur).not.toHaveBeenCalled()
  expect(Input({}).props.onWheel).toBeUndefined()
})

it("shows placeholders lighter than entered text", () => {
  expect(classes()).toEqual(expect.arrayContaining(["font-semibold", "placeholder:font-normal"]))
})
