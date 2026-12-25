import { renderToStaticMarkup } from "react-dom/server"
import { expect, it } from "vitest"

import Input from "./Input"

const classes = (className?: string) =>
  /class="([^"]*)"/.exec(renderToStaticMarkup(<Input className={className} />))![1].split(" ")

it("lets the classes of the caller replace the defaults", () => {
  const search = classes("rounded-xl pl-10 text-base")
  expect(search).toEqual(expect.arrayContaining(["rounded-xl", "pl-10", "text-base"]))
  expect(search).not.toContain("rounded-[var(--radius-theme)]")
  expect(search).not.toContain("text-lg")
})

it("shows placeholders lighter than entered text", () => {
  expect(classes()).toEqual(expect.arrayContaining(["font-semibold", "placeholder:font-normal"]))
})
