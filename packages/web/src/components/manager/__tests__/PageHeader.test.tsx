import { BUILTIN_TABS } from "@razzoozle/web/features/manager/components/configurations"
import { isTabAllowed } from "@razzoozle/web/features/manager/components/configurations/tabRules"
import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
import { ActiveConsoleTabProvider } from "@razzoozle/web/features/manager/contexts/active-console-tab"
import { SelectConsoleTabProvider } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import { createInstance, type i18n as I18n } from "i18next"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { beforeAll, describe, expect, it, vi } from "vitest"

import PageHeader from "../PageHeader"

// Static rendering reads the initial snapshot, including the role used to choose the tabs below.
vi.mock("@razzoozle/web/features/game/stores/manager", async importOriginal => {
  const { useManagerStore } = await importOriginal<typeof import("@razzoozle/web/features/game/stores/manager")>()
  const { create } = await import("zustand")
  return { useManagerStore: create(() => ({ ...useManagerStore.getInitialState(), role: "admin" })) }
})
vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () =>
  (await import("@razzoozle/web/features/manager/components/configurations/testHarness")).socketContext)
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
  useRouter: () => ({ subscribe: vi.fn() }),
  useBlocker: () => ({ status: "idle" }),
}))

type ManagerData = ComponentProps<typeof ConfigProvider>["data"]

let i18n: I18n

beforeAll(async () => {
  i18n = createInstance()
  const namespaces = ["common", "errors", "game", "manager", "quizz"]
  const texts = await Promise.all(
    namespaces.map(async (ns) => [ns, (await import(`../../../locales/de/${ns}.json`)).default]),
  )
  await i18n.init({ lng: "de", fallbackLng: false, ns: namespaces, resources: { de: Object.fromEntries(texts) } })
})

/** Title and note of every page an admin can open. */
const headers = (data: ManagerData, klassenEnabled: boolean) =>
  Object.fromEntries(
    BUILTIN_TABS.filter((tab) => isTabAllowed(tab, { devMode: true, klassenEnabled, role: "admin" })).map((tab) => {
      const Page = tab.component
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ConfigProvider data={{ ...data, klassenEnabled }}>
            <ActiveConsoleTabProvider value={tab.key}>
              <SelectConsoleTabProvider onSelect={() => {}}>
                <Page />
              </SelectConsoleTabProvider>
            </ActiveConsoleTabProvider>
          </ConfigProvider>
        </I18nextProvider>,
      )
      const [, title, note] = /<h1[^>]*>([^<]*)<\/h1>(?:<p[^>]*>([^<]*)<\/p>)?/.exec(html) ?? []
      return [tab.key, { title, note, menu: i18n.t(tab.nameKey) }]
    }),
  )

const empty: ManagerData = { quizz: [], results: [], submissions: [] }
const filled: ManagerData = {
  quizz: [{ id: "q1", subject: "Brüche" }],
  results: [{ id: "r1", subject: "Brüche", date: "2026-12-24T10:00:00Z", playerCount: 2 }],
  submissions: [{
    id: "s1",
    submittedBy: "Mia",
    submittedAt: "2026-12-24T10:00:00Z",
    status: "pending",
    version: 0,
    question: "1 + 1?",
  }],
}

describe("Reitertitel und Menüwort", () => {
  it.each([
    [false, "leer", empty],
    [false, "gefüllt", filled],
    [true, "leer", empty],
    [true, "gefüllt", filled],
  ])("klassenEnabled %s, %s", (klassenEnabled, _state, data) => {
    const pages = headers(data, klassenEnabled)

    expect(Object.keys(pages)).toHaveLength(klassenEnabled ? 16 : 13)
    // The design draft gives these three a longer title than the narrow navigation has room for.
    const longer: Record<string, object> = {
      play: { title: "Meine Quiz", menu: "Quiz" },
      catalog: { title: "Fragenkatalog", menu: "Katalog" },
      media: { title: "Medienbibliothek", menu: "Medien" },
    }
    for (const [key, page] of Object.entries(pages)) {
      if (key in longer) expect(page).toMatchObject(longer[key])
      else expect(page.title, key).toBe(page.menu)
    }
  })
})

it("zeigt eine Notiz nur, wo sie mehr sagt als der Titel", () => {
  const notes = Object.entries(headers(empty, true)).flatMap(([key, { note }]) => note ? [[key, note]] : [])

  expect(Object.fromEntries(notes)).toEqual({
    ai: i18n.t("manager:ai.intro"),
    achievements: i18n.t("manager:trophies.hint"),
    design: i18n.t("manager:design.scope"),
    labels: i18n.t("manager:labels.description"),
  })
})

it("zeigt Titel, Notiz und Aktion", () => {
  const html = renderToStaticMarkup(
    <PageHeader title="Modus" note="Vorgaben" action={<button type="button">Neu laden</button>} />,
  )

  expect(html).toMatch(/<h1[^>]*>Modus<\/h1><p[^>]*>Vorgaben<\/p>/)
  expect(html).toContain("Neu laden")
  expect(renderToStaticMarkup(<PageHeader title="Quiz" />)).not.toContain("<p")
})
