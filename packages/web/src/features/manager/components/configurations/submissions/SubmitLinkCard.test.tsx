import { renderToStaticMarkup } from "react-dom/server"
import {
  type AnyRoute, createMemoryHistory, createRootRoute, createRouter, Outlet, RouterProvider,
} from "@tanstack/react-router"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { Route } from "@razzoozle/web/pages/submit/index"
import { SubmitLinkCard } from "./SubmitLinkCard"

vi.mock("@razzoozle/web/features/submission/SubmitPage", () => ({
  default: ({ token }: { token?: string }) => <output>{JSON.stringify({ token })}</output>,
}))
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ submitToken: "a_B-3" }),
}))

beforeEach(() => {
  vi.stubGlobal("window", { origin: "https://quiz.test", location: { origin: "https://quiz.test" } })
})
afterEach(() => vi.unstubAllGlobals())

const open = async (history: ReturnType<typeof createMemoryHistory>) => {
  const root = createRootRoute({ component: Outlet })
  // As the generated route tree wires the file route.
  const submit = (Route as unknown as { update: (options: object) => AnyRoute })
    .update({ id: "/submit/", path: "/submit/", getParentRoute: () => root })
  const router = createRouter({ routeTree: root.addChildren([submit]), history, isServer: false })
  await router.load()
  const html = renderToStaticMarkup(<RouterProvider router={router} />)
  const props = /<output>(.*)<\/output>/.exec(html)?.[1]?.replaceAll("&quot;", '"')
  return { address: history.location.href, props: JSON.parse(props!) as { token?: string } }
}
const visit = (path: string) => {
  const history = createMemoryHistory({ initialEntries: [path] })
  return open(history).then((page) => ({ ...page, history }))
}

it("links to the form with the token in the fragment, which no request carries", async () => {
  const link = />(https:[^<]+)</.exec(renderToStaticMarkup(<SubmitLinkCard />))?.[1]
  const url = new URL(link!)
  expect(url.pathname + url.search).toBe("/submit")

  const { address, props, history } = await visit(url.pathname + url.hash)
  expect(props).toEqual({ token: "a_B-3" })
  expect(address).toBe("/submit")
  expect(history.length).toBe(1)
  // A reload finds the clean address and must not turn into a guest submission.
  expect(await open(history)).toEqual({ address: "/submit", props: { token: "a_B-3" } })
})

it.each([
  ["/submit", {}],
  ["/submit?token=a_B-3", { token: "a_B-3" }],
  // A damaged token stays, so that the server refuses it.
  ["/submit?token=", { token: "" }],
  ["/submit?token=123", { token: "123" }],
  ["/submit#token=", { token: "" }],
])("opens %s and cleans the address", async (path, expected) => {
  const { address, props } = await visit(path)
  expect(props).toEqual(expected)
  expect(address).toBe("/submit")
})
