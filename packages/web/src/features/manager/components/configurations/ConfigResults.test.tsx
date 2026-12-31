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
  toggleBulk: () => {},
  search: (_value: string) => {},
  selectedCount: 0,
  bulkTitle: "",
  confirmDisabled: false,
  toggleRow: {} as Record<string, () => void>,
  openBulk: () => {},
  description: null as ReactNode,
  dialogs: {} as Record<string, () => void>,
  bulkDisabled: false,
  openRow: () => {},
  rowActions: [] as { key: string; onClick: () => void }[],
  selectConsoleTab: vi.fn(),
  emptyAction: undefined as undefined | { label: string; onClick: () => void },
  klassenEnabled: false,
  notice: null as ReactNode,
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
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  ...(await import("./testHarness")).router,
}))
vi.mock("@razzoozle/web/components/manager/InlineNotice", () => ({
  InlineNotice: ({ children }: { children: ReactNode }) => {
    ui.notice = children
    return null
  },
}))
vi.mock("react-i18next", async () => (await import("./testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ quizz: [], results: ui.results, klassenEnabled: ui.klassenEnabled }),
}))
vi.mock("@razzoozle/web/features/manager/contexts/select-console-tab", () => ({
  useSelectConsoleTab: () => ui.selectConsoleTab,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: { title: string; onConfirm: () => void; open: boolean; description: ReactNode; confirmDisabled?: boolean }) => {
    ui.dialogs[props.title.split("=")[0]] = props.onConfirm
    if (props.open) {
      ui.description = props.description
      ui.bulkTitle = props.title
      ui.confirmDisabled = Boolean(props.confirmDisabled)
    }
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/SelectionBar", () => ({
  SelectionBar: (props: { selectedCount: number; onToggleAll: () => void; actions: { disabled?: boolean; onClick: () => void }[] }) => {
    ui.selectedCount = props.selectedCount
    ui.toggleAll = props.onToggleAll
    ui.bulkDisabled = Boolean(props.actions[0].disabled)
    ui.openBulk = props.actions[0].onClick
    return null
  },
}))
vi.mock("@razzoozle/web/components/DateInput", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/Button", () => ({
  default: (props: { "aria-expanded"?: boolean; onClick: () => void }) => {
    if (props["aria-expanded"] !== undefined) ui.toggleBulk = props.onClick
    return null
  },
}))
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
vi.mock("@razzoozle/web/features/manager/components/console/workspace", () => ({
  WorkspacePage: ({ children }: { children: ReactNode }) => children,
  WorkspaceList: ({ children }: { children: ReactNode }) => children,
  WorkspaceSplit: ({ children }: { children: (open: () => void) => ReactNode }) => children(() => {}),
  WorkspaceDetail: () => null,
  CoverImage: () => null,
  WorkspaceRow: (props: { title: string; multiple: boolean; actions?: typeof ui.rowActions; onSelect: () => void }) => {
    if (props.multiple) {
      ui.toggleRow[props.title] = props.onSelect
      return null
    }
    ui.rowActions = props.actions!
    ui.openRow = props.onSelect
    return null
  },
}))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: (props: { action?: { label: string; onClick: () => void } }) => {
    ui.emptyAction = props.action
    return null
  },
  SearchField: (props: { onChange: (value: string) => void }) => {
    ui.search = props.onChange
    return null
  },
}))
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
}))

const ids = (from: number, to: number) => results.slice(from, to).map(({ id }) => id)
const enterBulk = () => act(async () => ui.toggleBulk())

const deleteAll = async () => {
  await enterBulk()
  await act(async () => ui.toggleAll())
  await act(async () => ui.dialogs["manager:result.bulkDeleteTitle"]())
}

beforeEach(() => {
  ui.results = results
  ui.emptyAction = undefined
  ui.klassenEnabled = false
  ui.notice = null
  ui.views = {}
  ui.selectConsoleTab.mockReset()
  return mount(<ConfigResults />)
})
afterEach(resetHarness)

it("offers no assignments with class management off", () => {
  expect(ui.views).toEqual({})
  expect(ui.assignments).not.toHaveBeenCalled()
})

it("switches to assignments with class management on and keeps game selection on return", async () => {
  await unmount()
  ui.klassenEnabled = true
  await mount(<ConfigResults />)
  expect(ui.views["manager:assignments.gamesTab"]?.active).toBe(true)
  expect(ui.assignments).not.toHaveBeenCalled()
  await enterBulk()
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

it("lists all selected results with their dates", async () => {
  await enterBulk()
  await act(async () => {
    for (const result of results.slice(1, 7)) ui.toggleRow[result.subject]()
  })
  await act(async () => ui.openBulk())
  const html = renderToStaticMarkup(ui.description)
  for (const result of results.slice(1, 7)) expect(html).toContain(`${result.subject} · `)
  expect(html).not.toContain("Quiz 0")
  expect(html).toContain("2026")
})

it("keeps hidden results selected and names all of them before deleting", async () => {
  await enterBulk()
  for (const name of ["Quiz 1", "Quiz 2"]) await act(async () => ui.toggleRow[name]())
  await act(async () => ui.search("Quiz 24"))
  expect(ui.selectedCount).toBe(2)
  // «Alle» adds the visible rows: 24, 124, 224 and 240 to 249.
  await act(async () => ui.toggleAll())
  expect(ui.selectedCount).toBe(15)
  await act(async () => ui.toggleAll())
  expect(ui.selectedCount).toBe(2)

  await act(async () => ui.openBulk())
  expect(ui.bulkTitle).toBe("manager:result.bulkDeleteTitle=2")
  const html = renderToStaticMarkup(ui.description)
  expect(html).toContain("Quiz 1 · ")
  expect(html).toContain("Quiz 2 · ")
  // Two results outside the filter: naming it would promise too little.
  expect(html).not.toContain("manager:result.bulkDeleteFilterHint")
  await act(async () => ui.dialogs["manager:result.bulkDeleteTitle"]())
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toEqual([{ ids: ["r1", "r2"] }])
})

it("asks for the phrase when all results are selected, also behind a filter", async () => {
  await enterBulk()
  await act(async () => ui.toggleAll())
  await act(async () => ui.search("Quiz 24"))
  await act(async () => ui.openBulk())
  expect(ui.bulkTitle).toBe("manager:result.bulkDeleteTitle=250")
  expect(ui.confirmDisabled).toBe(true)
})

it.each([19, 20])("sets the confirmation threshold when deleting all %i results", async (count) => {
  await unmount()
  ui.results = results.slice(0, count)
  await mount(<ConfigResults />)
  await enterBulk()
  await act(async () => ui.toggleAll())
  await act(async () => ui.openBulk())
  expect(ui.confirmDisabled).toBe(count === 20)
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

it("drops the 200 confirmed results even when the config refresh is delayed", async () => {
  await unmount()
  ui.results = results.slice(0, 201)
  await mount(<ConfigResults />)
  await deleteAll()
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toEqual([{ ids: ids(0, 200) }])
  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ids(0, 200), failed: [] })
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toEqual([{ ids: ids(0, 200) }, { ids: ["r200"] }])
  await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.bulkFailed")
  expect(ui.selectedCount).toBe(1)
  expect(toast.success).not.toHaveBeenCalled()
})

it("reports a missing result read without ending the pending delete block", async () => {
  await act(async () => ui.openRow())
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["r249"])
  await deleteAll()
  await reply(EVENTS.MANAGER.ERROR_MESSAGE, "errors:results.notFound")
  expect(ui.notice).toBe("errors:results.notFound")
  expect(toast.error).not.toHaveBeenCalled()
  expect(ui.bulkDisabled).toBe(true)

  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ["r0"], failed: [] })
  expect(sent(EVENTS.RESULTS.BULK_DELETE)).toEqual([{ ids: ids(0, 200) }])

  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ids(0, 200), failed: [] })
  await reply(EVENTS.RESULTS.BULK_DELETED, { succeeded: ids(200, 250), failed: [] })
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:bulk.resultSucceeded=250")
})

it("reports a read without a reply and lets the row be opened again", async () => {
  vi.useFakeTimers()
  await act(async () => ui.openRow())
  await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
  await act(async () => ui.openRow())
  await setConnected(true)
  expect(sent(EVENTS.RESULTS.GET)).toEqual(["r249", "r249"])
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
