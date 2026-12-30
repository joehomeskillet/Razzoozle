// Every locked button of the action bar says why. The real pages supply the
// actions, the real IconBarDock renders them.
import { EVENTS } from "@razzoozle/common/constants"
import type { ActionFooterCompact, CompactIconBarAction } from "@razzoozle/web/components/ui"
import { IconBarDock } from "@razzoozle/web/components/ui/ActionFooter.primitives"
import { act, type ComponentProps, type ComponentType } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import ConfigAchievements from "../ConfigAchievements"
import ConfigAI from "../ConfigAI"
import ConfigCatalog from "../ConfigCatalog"
import ConfigProfile from "../ConfigProfile"
import ConfigSelectQuizz from "../ConfigSelectQuizz"
import ConfigLabels from "../labels/ConfigLabels"
import { io, mount, reply, resetHarness } from "../testHarness"

type Click = (event?: unknown) => void

const ui = vi.hoisted(() => ({
  actions: [] as readonly CompactIconBarAction[],
  confirm: {} as Record<string, () => void>,
  fields: {} as Record<string, (event: { target: { value: string } }) => void>,
  rows: {} as Record<string, Record<string, Click>>,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("react-i18next", async (importOriginal) => {
  const { t } = (await import("../testHarness")).i18n.useTranslation()
  return {
    ...(await importOriginal<typeof import("react-i18next")>()),
    useTranslation: () => ({ t, i18n: { language: "de" } }),
  }
})
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  useNavigate: () => vi.fn(),
  useSearch: () => ({}),
}))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ quizz: [{ id: "q1", subject: "Brüche" }], klassenEnabled: true }),
}))
vi.mock("@razzoozle/web/lib/api", () => ({ fetchWithAuth: () => new Promise(() => {}) }))
vi.mock("@razzoozle/web/components/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/components/ui")>()),
  ActionFooterCompact: ({ actions }: ComponentProps<typeof ActionFooterCompact>) => {
    ui.actions = actions
    return null
  },
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ title, onConfirm }: { title: string; onConfirm: () => void }) => {
    ui.confirm[title] = onConfirm
    return null
  },
}))
vi.mock("@razzoozle/web/components/Input", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/components/Input")>()),
  default: ({ id = "", placeholder = "", onChange }: ComponentProps<"input">) => {
    ui.fields[id || placeholder] = onChange as (typeof ui.fields)[string]
    return null
  },
}))
vi.mock("@razzoozle/web/features/manager/components/console", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@razzoozle/web/features/manager/components/console")>()),
  ListRow: ({ title, actions = [] }: { title: string; actions?: { key: string; onClick: Click }[] }) => {
    ui.rows[title] = Object.fromEntries(actions.map(({ key, onClick }) => [key, onClick]))
    return null
  },
  SelectableRow: ({ title, onClick }: { title: string; onClick: Click }) => {
    ui.rows[title] = { select: onClick }
    return null
  },
}))
vi.mock("../ConfigAchievements/BadgeRow", () => ({ default: () => null }))
vi.mock("../ai/TextProviderSection", () => ({ default: () => null }))
vi.mock("../ai/ImageSection", () => ({ default: () => null }))
vi.mock("../ai/QuizGenSection", () => ({ default: () => null }))

/** The locked buttons as rendered, each with the text its aria-describedby points to. */
const lockedButtons = () => {
  const html = renderToStaticMarkup(<IconBarDock actions={ui.actions} />)
  const attribute = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1]
  return Object.fromEntries(
    [...html.matchAll(/<button[^>]*aria-disabled="true"[^>]*>/g)].map(([tag]) => {
      const id = attribute(tag, "aria-describedby")
      const reason = id ? new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html)?.[1] : undefined
      return [attribute(tag, "data-action-key"), reason]
    }),
  )
}
// Not awaited: some handlers wait for an answer that never comes here.
const press = (key: string) =>
  act(async () => {
    void ui.actions.find((action) => action.key === key)?.onClick()
  })
const type = (field: string, value: string) =>
  act(async () => ui.fields[field]({ target: { value } }))
const open = (Page: ComponentType) => mount(<Page />)

beforeEach(() => {
  Object.assign(ui, { actions: [], confirm: {}, fields: {}, rows: {} })
  // The server never answers: what waits for it stays locked.
  Object.assign(io, { emitWithAck: () => new Promise(() => {}) })
})
afterEach(resetHarness)

it("Spielen: ohne Quiz und während der Warteraum aufgeht", async () => {
  await open(ConfigSelectQuizz)
  const reason = "manager:quizz.pleaseSelect"
  expect(lockedButtons()).toEqual({
    "play-copy": reason,
    "play-copy-study": reason,
    "play-assignment": reason,
    "play-start": reason,
  })

  await act(async () => ui.rows["Brüche"].select())
  expect(lockedButtons()).toEqual({})
  await press("play-start")
  expect(lockedButtons()).toEqual({ "play-start": "manager:reasons.busy" })
})

it("Profil: leere Felder und während des Speicherns", async () => {
  await open(ConfigProfile)
  expect(lockedButtons()).toEqual({ "profile-save": "manager:reasons.passwordFields" })

  await type("current-password", "altes-passwort")
  await type("new-password", "neues-passwort")
  expect(lockedButtons()).toEqual({ "profile-save": "manager:reasons.passwordFields" })
  await type("confirm-password", "neues-passwort")
  expect(lockedButtons()).toEqual({})
  await press("profile-save")
  expect(lockedButtons()).toEqual({ "profile-save": "manager:reasons.busy" })
})

it("KI: nichts geändert", async () => {
  await open(ConfigAI)
  await reply(EVENTS.AI.SETTINGS, {
    text: { activeProvider: "off", providers: [] },
    image: { activeProvider: "off", providers: [] },
  })
  expect(lockedButtons()).toEqual({ save: "manager:reasons.noChanges" })
})

it("Katalog: während ein Eintrag gelöscht wird", async () => {
  await open(ConfigCatalog)
  await reply(EVENTS.CATALOG.DATA, [{
    id: "c1",
    addedAt: "2026-12-24T10:00:00Z",
    question: { question: "1 + 1?", answers: ["1", "2"], solutions: [1], cooldown: 5, time: 20 },
  }])
  expect(lockedButtons()).toEqual({})

  await act(async () => ui.rows["1 + 1?"].delete())
  await act(async () => ui.confirm["manager:catalogPage.deleteTitle"]())
  expect(lockedButtons()).toEqual({ create: "manager:reasons.busy" })
})

it("Trophäen: nichts geändert und während des Zurücksetzens", async () => {
  await open(ConfigAchievements)
  expect(lockedButtons()).toEqual({ "achievements-save": "manager:achievementsConfig.saved" })

  await act(async () => {
    void ui.confirm["manager:trophies.resetTitle"]()
  })
  expect(lockedButtons()).toEqual({
    "achievements-reset": "manager:reasons.busy",
    "achievements-save": "manager:achievementsConfig.saved",
  })
})

it("Fächer: ohne Namen und während das Fach entsteht", async () => {
  await open(ConfigLabels)
  expect(lockedButtons()).toEqual({ "labels-create": "manager:reasons.name" })

  await type("manager:labels.namePlaceholder", "Mathematik")
  expect(lockedButtons()).toEqual({})
  await press("labels-create")
  expect(lockedButtons()).toEqual({ "labels-create": "manager:reasons.busy" })
})
