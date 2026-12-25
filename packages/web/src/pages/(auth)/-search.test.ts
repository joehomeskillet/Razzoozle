import assert from "node:assert/strict"
import { defaultParseSearch } from "@tanstack/react-router"
import { expect, it } from "vitest"
import { Route } from "./layout"

it("keeps numeric and zero-prefixed PINs and ignores invalid search values", () => {
  const validateSearch = Route.options.validateSearch
  assert(typeof validateSearch === "function")
  expect(validateSearch(defaultParseSearch("?pin=123456"))).toMatchObject({ pin: "123456" })
  expect(validateSearch(defaultParseSearch("?pin=001234&redirect=%2Fmanager%2Fconfig%2Fplay"))).toEqual({
    pin: "001234",
    redirect: "/manager/config/play",
  })

  expect(validateSearch(defaultParseSearch("?pin=%7B%7D&redirect=false"))).toEqual({
    pin: undefined,
    redirect: undefined,
  })
})
