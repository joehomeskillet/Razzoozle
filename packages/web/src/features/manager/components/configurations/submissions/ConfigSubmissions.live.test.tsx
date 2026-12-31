import { EVENTS } from "@razzoozle/common/constants"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { Submission, SubmissionMeta } from "@razzoozle/common/types/submission"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { ConfigProvider } from "@razzoozle/web/features/manager/contexts/config-context"
import { mergeSubmissions, useManagerConfig } from "@razzoozle/web/features/manager/hooks/useManagerConfig"
import type { ReactNode } from "react"
import { afterEach, expect, it, vi } from "vitest"

import { mount, reply, resetHarness, sent } from "../testHarness"
import ConfigSubmissions from "./ConfigSubmissions"

const shown = vi.hoisted(() => ({ cards: [] as unknown[], empty: false }))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: () => {
    shown.empty = true
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("../../console/workspace", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../console/workspace")>(),
  WorkspaceSplit: ({ children }: { children: (_open: () => void) => ReactNode }) => children(() => undefined),
  WorkspaceTabs: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("./SubmitLinkDialog", () => ({ SubmitLinkDialog: () => null }))
vi.mock("./SubmissionList", () => ({
  reviewTitle: () => "",
  reviewCategory: () => undefined,
  SubmissionList: ({ rows }: { rows: { entry: SubmissionMeta }[] }) => {
    shown.cards.push(...rows.map(({ entry }) => entry))
    return null
  },
}))

const Console = () => {
  const { config } = useManagerConfig()
  return config ? <ConfigProvider data={config}><ConfigSubmissions /></ConfigProvider> : null
}

afterEach(async () => {
  await resetHarness()
  useManagerStore.setState(useManagerStore.getInitialState())
  shown.empty = false
})

it("higher_version_wins", async () => {
  const rejected = {
    id: "s1", submittedBy: "Mia", submittedAt: "2026-12-24T10:00:00Z",
    status: "rejected" as const, version: 1, question: "Which city?",
  }
  const reopened = { ...rejected, status: "pending" as const, version: 2 }
  const approved = { ...reopened, status: "approved" as const, version: 3 }
  const full = (row: SubmissionMeta): Submission => ({
    ...row, question: { question: row.question, cooldown: 5, time: 20 },
  })
  const config = { quizz: [], results: [], submissions: [rejected] }
  useManagerStore.getState().setConfig(config as unknown as ManagerConfig)
  await mount(<Console />)

  await reply(EVENTS.MANAGER.SUBMISSIONS_DATA, [full(rejected)])
  await reply(EVENTS.MANAGER.SUBMISSIONS_DATA, [full(reopened)])
  expect(useManagerStore.getState().config?.submissions).toEqual([reopened])
  await reply(EVENTS.MANAGER.CONFIG, { ...config, submissions: [approved] })
  await reply(EVENTS.MANAGER.SUBMISSIONS_DATA, [full(reopened)])
  await reply(EVENTS.MANAGER.CONFIG, config)
  expect(useManagerStore.getState().config?.submissions).toEqual([approved])

  const fullList = mergeSubmissions([full(approved)], [full(reopened)])
  expect(mergeSubmissions(fullList, [full(rejected)])).toEqual([full(approved)])
  const equalVersion = { ...full(approved), category: "history" as const }
  expect(mergeSubmissions(fullList, [equalVersion])).toEqual([equalVersion])
})

it.each(["approved", "rejected"])("keeps %s when older lists arrive late", async (status) => {
  const meta = { id: "s1", submittedBy: "Mia", submittedAt: "2026-12-24T10:00:00Z", status, question: "Final?", version: 1 }
  const config = { quizz: [], results: [], submissions: [meta] }
  useManagerStore.getState().setConfig(config as unknown as ManagerConfig)
  await mount(<Console />)
  await reply(EVENTS.MANAGER.SUBMISSIONS_DATA, [
    { ...meta, status: "pending", question: { question: "Old?" }, version: 0 },
  ])
  expect(useManagerStore.getState().config?.submissions).toEqual([meta])
  await reply(EVENTS.MANAGER.CONFIG, { ...config, submissions: [{ ...meta, status: "pending", version: 0 }] })
  expect(useManagerStore.getState().config?.submissions).toEqual([meta])
  await reply(EVENTS.MANAGER.CONFIG, { quizz: [] })
  expect(useManagerStore.getState().config?.submissions).toEqual([meta])
})

it("waits for the first list reply before showing the empty state", async () => {
  useManagerStore.getState().setConfig({ quizz: [], results: [], submissions: [] } as unknown as ManagerConfig)
  await mount(<Console />)
  expect(sent(EVENTS.MANAGER.LIST_SUBMISSIONS)).toHaveLength(1)
  expect(shown.empty).toBe(false)

  await reply(EVENTS.MANAGER.SUBMISSIONS_DATA, [])
  expect(shown.empty).toBe(true)
})

it("shows a question that was submitted after the console was opened", async () => {
  useManagerStore.getState().setConfig({ quizz: [], results: [], submissions: [] } as unknown as ManagerConfig)
  await mount(<Console />)

  const meta = { id: "s1", submittedBy: "Mia", submittedAt: "2026-12-24T10:00:00Z", status: "pending", version: 0 }
  await reply(EVENTS.MANAGER.SUBMISSIONS_DATA, [
    { ...meta, category: "history", question: { question: "Neu?", answers: ["A", "B"] } },
  ])

  expect(shown.empty).toBe(false)
  expect(shown.cards.at(-1)).toEqual({ ...meta, question: "Neu?" })
  // The number next to the tab reads the same list.
  expect(useManagerStore.getState().config?.submissions).toHaveLength(1)
})
