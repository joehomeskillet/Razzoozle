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

it("leaves a number field on the wheel, which would change its value", () => {
  const blur = vi.fn()
  Input({ type: "number" }).props.onWheel({ currentTarget: { blur } })
  expect(blur).toHaveBeenCalledOnce()
  expect(Input({}).props.onWheel).toBeUndefined()
})

it("shows placeholders lighter than entered text", () => {
  expect(classes()).toEqual(expect.arrayContaining(["font-semibold", "placeholder:font-normal"]))
})
