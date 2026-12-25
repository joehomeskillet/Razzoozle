import { renderToStaticMarkup } from "react-dom/server"
import { defaultParseSearch } from "@tanstack/react-router"
import { afterEach, expect, it, vi } from "vitest"

import { Route } from "@razzoozle/web/pages/submit/index"
import { SubmitLinkCard } from "./SubmitLinkCard"

vi.mock("@razzoozle/web/features/submission/SubmitPage", () => ({ default: () => null }))
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ submitToken: "a_B-3" }),
}))

afterEach(() => vi.unstubAllGlobals())

const readToken = (search: string) => {
  const { validateSearch } = Route.options
  if (typeof validateSearch !== "function") throw new Error("the submit page reads no search")
  return validateSearch(defaultParseSearch(search))
}

it("links to the submission form, which reads the teacher's token", () => {
  vi.stubGlobal("window", { location: { origin: "https://quiz.test" } })
  const link = />(https:[^<]+)</.exec(renderToStaticMarkup(<SubmitLinkCard />))?.[1]
  const url = new URL(link!)
  expect(url.pathname).toBe("/submit")
  expect(readToken(url.search)).toEqual({ token: "a_B-3" })
})

it("keeps a damaged token, so that the server refuses it", () => {
  expect(readToken("")).toEqual({})
  expect(readToken("?token=")).toEqual({ token: "" })
  expect(readToken("?token=123")).toEqual({ token: "123" })
})
