import { EVENTS } from "@razzoozle/common/constants"
import type { ReactNode } from "react"
import { act } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import ConfigResults from "./ConfigResults"
import {
  mount,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
  unmount,
} from "./testHarness"

const ui = vi.hoisted(() => ({
  views: {} as Record<string, { active: boolean; onClick: () => void }>,
  assignments: vi.fn(() => null),
  toggleAll: () => {},
  toggleRow: {} as Record<string, () => void>,
  openBulk: () => {},
  description: null as ReactNode,
  dialogs: {} as Record<string, () => void>,
  bulkDisabled: false,
  openRow: () => {},
  rowActions: [] as { key: string; onClick: () => void }[],
  selectConsoleTab: vi.fn(),
  emptyAction: undefined as undefined | { label: string; onClick: () => void },
  results: [] as Array<{ id: string; subject: string; date: string; playerCount: number }>,
}))
const results = vi.hoisted(() =>
  Array.from({ length: 250 }, (_, index) => ({
    id: `r${index}`,
    subject: `Quiz ${index}`,
    date: "2026-12-24T10:00:00Z",
    playerCount: 1,
  })),
)

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("./testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("./testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ results: ui.results, klassenEnabled: false }),
}))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => ui.selectConsoleTab,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: { title: string; onConfirm: () => void; open: boolean; description: ReactNode }) => {
    ui.dialogs[props.title.split("=")[0]] = props.onConfirm
    if (props.open) ui.description = props.description
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/SelectAllControl", () => ({
  default: (props: { onToggleAll: () => void }) => {
    ui.toggleAll = props.onToggleAll
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/BulkActionToolbar", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("@razzoozle/web/components/Button", () => ({
  default: (props: { disabled?: boolean; onClick: () => void }) => {
    ui.bulkDisabled = Boolean(props.disabled)
    ui.openBulk = props.onClick
    return null
  },
}))
vi.mock("@razzoozle/web/components/DateInput", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({
  default: ({ action }: { action: ReactNode }) => action,
}))
vi.mock("@razzoozle/web/components/manager/FilterPill", () => ({
  default: (props: { children: string; active: boolean; onClick: () => void }) => {
    ui.views[props.children] = props
    return null
  },
}))
vi.mock("./assignments/AssignmentList", () => ({ default: ui.assignments }))
vi.mock("@razzoozle/web/features/manager/components/ResultModal", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: (props: { action?: { label: string; onClick: () => void } }) => {
    ui.emptyAction = props.action
    return null
  },
  ListRow: (props: {
    actions: typeof ui.rowActions
    onClick: () => void
    title: string
    selection: { props: { onChange: () => void } }
  }) => {
    ui.toggleRow[props.title] = props.selection.props.onChange
    ui.rowActions = props.actions
    ui.openRow = props.onClick
    return null
  },
  SearchField: () => null,
}))
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
}))

const ids = (from: number, to: number) => results.slice(from, to).map(({ id }) => id)

const deleteAll = async () => {
  await act(async () => ui.toggleAll())
  await act(async () => ui.dialogs["manager:result.bulkDeleteTitle"]())
}

beforeEach(() => {
  ui.results = results
  ui.emptyAction = undefined
  ui.selectConsoleTab.mockReset()
  return mount(<ConfigResults />)
})
afterEach(resetHarness)

it("switches to assignments with class management off and keeps game selection on return", async () => {
  expect(ui.views["manager:assignments.gamesTab"]?.active).toBe(true)
  expect(ui.assignments).not.toHaveBeenCalled()
  await act(async () => ui.toggleRow["Quiz 1"]())
  await act(async () => ui.views["manager:assignments.listTitle"].onClick())
  expect(ui.assignments).toHaveBeenCalled()
  expect(ui.views["manager:assignments.listTitle"].active).toBe(true)
  await act(async () => ui.views["manager:assignments.gamesTab"].onClick())
  await act(async () => ui.openBulk())
  expect(renderToStaticMarkup(ui.description)).toContain("Quiz 1")
})

it("routes from the empty state to the play tab", async () => {
  await unmount()
  ui.results = []
  await mount(<ConfigResults />)

  expect(ui.emptyAction?.label).toBe("manager:runningGames.goToPlayTab")
  ui.emptyAction?.onClick()
  expect(ui.selectConsoleTab).toHaveBeenCalledExactlyOnceWith("play")
})

it("previews five of six selected results with dates and the remaining count", async () => {
  await act(async () => {
    for (const result of results.slice(1, 7)) ui.toggleRow[result.subject]()
  })
  await act(async () => ui.openBulk())
  const html = renderToStaticMarkup(ui.description)
  for (const result of results.slice(1, 6)) expect(html).toContain(`${result.subject} · `)
  expect(html).not.toContain("Quiz 0")
  expect(html).not.toContain("Quiz 6")
  expect(html).toContain("2026")
  expect(html).toContain("manager:bulk.andNMore=1")
})

it("deletes 250 results in blocks of at most 200", async () => {
  await deleteAll()
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toEqual([{ ids: ids(0, 200) }])
  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ids(0, 200), failed: [] })
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toEqual([
    { ids: ids(0, 200) },
    { ids: ids(200, 250) },
  ])
  expect(ui.bulkDisabled).toBe(true)
  expect(toast.success).not.toHaveBeenCalled()

  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ids(200, 250), failed: [] })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:bulk.resultSucceeded=250")
})

it("shows a server error and unlocks the delete button", async () => {
  await deleteAll()
  await reply(EVENTS.RESULTS.BULK_DELETED, {
    succeeded: ids(0, 199),
    failed: [{ id: "r199", reason: "notFound" }],
  })
  await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.bulkFailed")

  expect(toast.error).toHaveBeenCalledExactlyOnceWith(
    "manager:bulk.resultSucceeded=199 · manager:bulk.resultFailed=51 · errors:results.bulkFailed",
  )
  expect(ui.bulkDisabled).toBe(false)
})

it("reports a missing result read without ending the pending delete block", async () => {
  await act(async () => ui.openRow())
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["r249"])
  await deleteAll()
  await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.notFound")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:results.notFound")
  expect(ui.bulkDisabled).toBe(true)

  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ["r0"], failed: [] })
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toEqual([{ ids: ids(0, 200) }])

  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ids(0, 200), failed: [] })
  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ids(200, 250), failed: [] })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:bulk.resultSucceeded=250")
})

it("unlocks the delete button on a disconnect", async () => {
  await deleteAll()
  expect(ui.bulkDisabled).toBe(true)
  await setConnected(false)
  expect(ui.bulkDisabled).toBe(false)
  expect(toast.error).toHaveBeenCalledOnce()
})

it("reports a single delete only after a reply that names the result", async () => {
  await act(async () => ui.rowActions.find(({ key }) => key === "delete")?.onClick())
  await act(async () => ui.dialogs["manager:result.delete"]())
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toEqual([{ ids: ["r249"] }])

  // A failed read on the server looks like an empty list.
  await reply(EVENTS.MANAGER.CONFIG, { results: [] })
  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ["r1"], failed: [] })
  expect(toast.success).not.toHaveBeenCalled()

  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ["r249"], failed: [] })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:result.deleted")
})

it("reports a single delete the server refuses", async () => {
  await act(async () => ui.rowActions.find(({ key }) => key === "delete")?.onClick())
  await act(async () => ui.dialogs["manager:result.delete"]())
  await reply(EVENTS.RESULTS.BULK_DELETED, {
    succeeded: [],
    failed: [{ id: "r249", reason: "not_found" }],
  })
  await reply(EVENTS.MANAGER.CONFIG, { results: [] })

  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:results.notFound")
})

it("deletes the second block and reports the outcome after the tab is left", async () => {
  await deleteAll()
  await unmount()
  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ids(0, 200), failed: [] })
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toHaveLength(2)
  await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.bulkFailed")

  expect(toast.error).toHaveBeenCalledExactlyOnceWith(
    "manager:bulk.resultSucceeded=200 · manager:bulk.resultFailed=50 · errors:results.bulkFailed",
  )
})
