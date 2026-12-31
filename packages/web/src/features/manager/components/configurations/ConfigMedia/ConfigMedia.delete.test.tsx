import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  acknowledge,
  FakeFileReader,
  mount,
  reply,
  resetHarness,
  sent,
  setConnected,
  toast,
  unmount,
} from "../testHarness"
import ConfigMedia from "./ConfigMedia"

const ui = vi.hoisted(() => ({
  remove: undefined as (() => void) | undefined,
  labelIds: undefined as number[] | undefined,
  labelsBusy: false,
  changeLabels: (_labelIds: number[]) => {},
  actions: {} as Record<string, () => void>,
  cards: {} as Record<string, () => void>,
  select: {} as Record<string, () => void>,
  confirmBulk: undefined as (() => void) | undefined,
  confirmDisabled: false,
  total: 0,
  toggleAll: () => {},
  openBulk: () => {},
  bulkNames: [] as string[],
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("../testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("../testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("../testHarness")).toast }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ klassenEnabled: false }),
}))
vi.mock("../labels/useLabelManager", () => ({ useLabelManager: () => ({ labels: [] }) }))
vi.mock("../../console/workspace/WorkspaceSplit", () => ({
  WorkspaceSplit: ({ children, detail }: { children: (open: () => void) => ReactNode; detail: ReactNode }) =>
    <>{children(() => {})}{detail}</>,
}))
vi.mock("./MediaInfoDialog", () => ({
  default: ({ danger, item, labelsBusy, onLabelsChange }: {
    danger?: { onClick: () => void }
    item: { labelIds?: number[] }
    labelsBusy: boolean
    onLabelsChange: typeof ui.changeLabels
  }) => {
    ui.remove = danger?.onClick
    ui.labelIds = item.labelIds
    ui.labelsBusy = labelsBusy
    ui.changeLabels = onLabelsChange
    return null
  },
}))
vi.mock("../../console/workspace/WorkspaceTabs", () => ({
  WorkspaceTabs: ({ children, actions, tabs, onChange }: {
    children: ReactNode; actions: ReactNode; tabs: { label: string; key: string }[]; onChange: (key: string) => void
  }) => {
    for (const tab of tabs) ui.actions[tab.label] = () => onChange(tab.key)
    return <>{actions}{children}</>
  },
}))
vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({ children, onClick }: { children: ReactNode; onClick: () => void }) => {
    for (const child of [children].flat()) if (typeof child === "string") ui.actions[child] = onClick
    return null
  },
}))
vi.mock("@razzoozle/web/components/Loader", () => ({ default: () => null }))
vi.mock("lucide-react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("lucide-react")>()),
  Filter: () => null,
}))
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
}))
vi.mock("./MediaCard", () => ({
  default: (props: {
    item: { id: string }
    onOpen: () => void
    handleCardSelect: (id: string) => (event: { shiftKey: boolean }) => void
  }) => {
    ui.cards[props.item.id] = props.onOpen
    ui.select[props.item.id] = () => props.handleCardSelect(props.item.id)({ shiftKey: false })
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/SelectionBar", () => ({
  SelectionBar: ({ selectedCount, totalCount, onToggleAll, actions }: {
    actions: { onClick: (event: { currentTarget: null }) => void }[]
    selectedCount: number
    totalCount: number
    onToggleAll: () => void
  }) => {
    ui.total = totalCount
    ui.toggleAll = onToggleAll
    ui.openBulk = () => actions[0].onClick({ currentTarget: null })
    return selectedCount > 0 ? <p data-selection-count={String(selectedCount)} /> : null
  },
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: { onConfirm: () => void; open: boolean; confirmDisabled: boolean; description: ReactNode }) => {
    ui.confirmBulk = props.open ? props.onConfirm : undefined
    ui.confirmDisabled = props.confirmDisabled
    return props.description
  },
}))
// The real preview needs closest(), which the DOM shim does not have.
vi.mock("@razzoozle/web/components/manager/BulkNamePreview", () => ({
  default: (props: { items: { id: string }[]; getName: (item: { id: string }) => ReactNode }) => {
    ui.bulkNames = props.items.map((item) => renderToStaticMarkup(<>{props.getName(item)}</>))
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/ui", () => ({ ActionFooterCompact: () => null }))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: ({ headline, action }: { headline: string; action?: { label: string; onClick: () => void } }) => {
    if (action) ui.actions[action.label] = action.onClick
    return <p data-headline={headline} />
  },
  SearchField: () => null,
}))

const media = (id: string) => ({
  id,
  filename: `${id}.webp`,
  url: `/media/generated/${id}.webp`,
  category: "generated",
  source: "upload",
  type: "image",
})
const [own, shared] = [media("own"), media("shared")]
let mediaRoot: DomElement
const listPlaceholder = (attribute: string, value?: string, root = mediaRoot): DomElement | undefined => {
  if (value ? root.getAttribute(attribute) === value : root.hasAttribute(attribute)) return root
  for (const child of root.children as DomElement[]) {
    if (child.nodeType !== 1) continue
    const found = listPlaceholder(attribute, value, child)
    if (found) return found
  }
}
const click = (key: string) => act(async () => ui.actions[key]())
const change = (control: DomElement, target: { value: string; files?: File[] }) => act(async () => {
  const key = Object.keys(control).find(name => name.startsWith("__reactProps$"))!
  Reflect.get(control, key).onChange({ target })
})
const scope = (value: string) => change(listPlaceholder("aria-label", "manager:media.scope.label")!, { value })
const showOwn = () => scope("own")
const showGlobal = () => scope("global")
const remove = async (id: string) => {
  if (!ui.cards[id]) return
  await act(async () => ui.cards[id]())
  await act(async () => ui.remove?.())
  await act(async () => ui.confirmBulk?.())
}


const loadingText = () =>
  (listPlaceholder("role", "status") as (DomElement & { textContent?: string }) | undefined)
    ?.textContent

beforeEach(async () => {
  ui.cards = {}
  ui.select = {}
  const container = await mount(<ConfigMedia />)
  mediaRoot = container.children[0] as DomElement
  await acknowledge(EVENTS.MEDIA.LIST, [own, shared])
})
afterEach(async () => {
  // The wait for a label change outlives the page and ends with the connection.
  await setConnected(false)
  await resetHarness()
})

it("reports a successful upload separately when reloading the library fails", async () => {
  vi.stubGlobal("FileReader", FakeFileReader)
  const file = new File(["png"], "photo.png", { type: "image/png" })
  await change(listPlaceholder("accept")!, { value: file.name, files: [file] })
  await vi.waitFor(() => expect(sent(EVENTS.MEDIA.UPLOAD)).toHaveLength(1))
  await acknowledge(EVENTS.MEDIA.UPLOAD, true)
  await acknowledge(EVENTS.MEDIA.LIST, "errors:media.loadFailed")
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:media.uploaded")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.loadFailed")
  expect(listPlaceholder("data-headline", "errors:media.loadFailed")).toBeDefined()
})

it("queues a single delete during an upload without sending it twice", async () => {
  vi.stubGlobal("FileReader", FakeFileReader)
  const file = new File(["png"], "photo.png", { type: "image/png" })
  await change(listPlaceholder("accept")!, { value: file.name, files: [file] })
  await vi.waitFor(() => expect(sent(EVENTS.MEDIA.UPLOAD)).toHaveLength(1))
  await remove("own")
  await remove("own")
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])
  await acknowledge(EVENTS.MEDIA.UPLOAD, true)
  if (sent(EVENTS.MEDIA.DELETE).length === 0) await acknowledge(EVENTS.MEDIA.LIST, [own, shared])
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([{ id: "own" }])
  await acknowledge(EVENTS.MEDIA.DELETE, true)
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([{ id: "own" }])
})

it("keeps both pictures selected when a bulk delete is offline", async () => {
  await click("manager:media.select")
  await act(async () => ui.select.own())
  await act(async () => ui.select.shared())
  expect(listPlaceholder("data-selection-count", "2")).toBeDefined()

  await act(async () => ui.openBulk())
  await setConnected(false)
  await act(async () => ui.confirmBulk?.())

  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])
  expect(toast.error).toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()

  await setConnected(true)
  await acknowledge(EVENTS.MEDIA.LIST, [own, shared])
  expect(listPlaceholder("data-selection-count", "2")).toBeDefined()
})

it("nennt in der Sammelrückfrage zu jedem Medium den vollen Dateinamen", async () => {
  await click("manager:media.select")
  await act(async () => ui.select.own())
  await act(async () => ui.select.shared())
  await act(async () => ui.openBulk())

  expect(ui.bulkNames).toHaveLength(2)
  expect(ui.bulkNames[0]).toMatch(/^own<span class="[^"]*text-sm[^"]*">own.webp<\/span>$/)
})

it("selects all pictures of the current filter and clears them again", async () => {
  await click("manager:media.select")
  expect(ui.total).toBe(2)
  await act(async () => ui.select.own())
  await act(async () => ui.toggleAll())
  expect(listPlaceholder("data-selection-count", "2")).toBeDefined()
  await act(async () => ui.toggleAll())
  expect(listPlaceholder("data-selection-count")).toBeUndefined()

  // A list that is still loading offers nothing to select.
  await showGlobal()
  expect(ui.total).toBe(0)
})

it("offers no selection while the list cannot be loaded and keeps it for the next try", async () => {
  await click("manager:media.select")
  await act(async () => ui.select.shared())
  await reply(EVENTS.LABEL.ASSIGNED, { entityType: "media" })
  expect(listPlaceholder("data-selection-count", "1")).toBeDefined()

  await acknowledge(EVENTS.MEDIA.LIST, "errors:media.loadFailed")
  expect(listPlaceholder("data-headline", "errors:media.loadFailed")).toBeDefined()
  expect(listPlaceholder("data-selection-count")).toBeUndefined()

  await click("quizz:editor.reload")
  await acknowledge(EVENTS.MEDIA.LIST, [shared])
  expect(listPlaceholder("data-selection-count", "1")).toBeDefined()
})

it("keeps a selected upload when the AI filter hides it, and deletes it after the question named it", async () => {
  await click("manager:media.select")
  await act(async () => ui.select.own())
  await click("manager:media.filters.ai")
  expect(ui.total).toBe(0)
  expect(listPlaceholder("data-selection-count", "1")).toBeDefined()

  await act(async () => ui.openBulk())
  expect(ui.bulkNames).toHaveLength(1)
  await act(async () => ui.confirmBulk?.())
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([{ id: "own" }])
  await acknowledge(EVENTS.MEDIA.DELETE, true)
  expect(listPlaceholder("data-selection-count")).toBeUndefined()
})

it("keeps the selection across own and shared pictures until a picture is gone", async () => {
  await click("manager:media.select")
  await act(async () => ui.select.own())
  await act(async () => ui.select.shared())
  await showOwn()
  await acknowledge(EVENTS.MEDIA.LIST, [own])
  expect(ui.total).toBe(1)
  expect(listPlaceholder("data-selection-count", "2")).toBeDefined()
  await act(async () => ui.openBulk())
  expect(ui.bulkNames).toHaveLength(2)

  // The complete list no longer has the shared one.
  await scope("all")
  await acknowledge(EVENTS.MEDIA.LIST, [own])
  expect(listPlaceholder("data-selection-count", "1")).toBeDefined()
})

it("confirms a delete from its acknowledgement", async () => {
  await remove("own")
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([{ id: "own" }])
  await reply(EVENTS.MEDIA.DATA, [shared])
  expect(toast.success).not.toHaveBeenCalled()
  await acknowledge(EVENTS.MEDIA.DELETE, true)
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:bulk.resultSucceeded=1")
})

it("disables an open single delete confirmation while offline", async () => {
  await act(async () => ui.cards.own())
  await act(async () => ui.remove?.())
  expect(ui.confirmBulk).toBeDefined()
  expect(ui.confirmDisabled).toBe(false)

  await setConnected(false)
  expect(ui.confirmBulk).toBeDefined()
  expect(ui.confirmDisabled).toBe(true)
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])

  await setConnected(true)
  await acknowledge(EVENTS.MEDIA.LIST, [own, shared])
  expect(ui.confirmBulk).toBeDefined()
  expect(ui.confirmDisabled).toBe(false)
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])
})

it("shows loading while the selected list waits, and retries the same filter after a failure", async () => {
  await remove("own")
  await showGlobal()
  expect(sent(EVENTS.MEDIA.LIST)).toEqual([{ scope: "all" }])
  expect(loadingText()).toBe("common:loading")
  expect(listPlaceholder("data-headline")).toBeUndefined()

  await acknowledge(EVENTS.MEDIA.DELETE, true)
  await acknowledge(EVENTS.MEDIA.LIST, "errors:media.loadFailed")
  expect(listPlaceholder("data-headline")?.getAttribute("data-headline")).toBe(
    "errors:media.loadFailed",
  )

  await click("quizz:editor.reload")
  expect(sent(EVENTS.MEDIA.LIST)).toEqual([
    { scope: "all" },
    { scope: "global" },
    { scope: "global" },
  ])
  expect(loadingText()).toBe("common:loading")

  await acknowledge(EVENTS.MEDIA.LIST, [])
  expect(loadingText()).toBeUndefined()
  expect(listPlaceholder("data-headline")?.getAttribute("data-headline")).toBe(
    "manager:media.emptyHeadline",
  )
})

it("ignores a picker reply during a refused delete", async () => {
  await remove("own")
  await showGlobal()
  // The filtered list lacks the item anyway, so it waits for the delete.
  expect(sent(EVENTS.MEDIA.LIST)).toEqual([{ scope: "all" }])

  await reply(EVENTS.MEDIA.DATA, [shared])
  await reply(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")
  expect(toast.success).not.toHaveBeenCalled()
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(1)
  await acknowledge(EVENTS.MEDIA.DELETE, "errors:media.saveFailed")
  expect(sent(EVENTS.MEDIA.LIST)).toContainEqual({ scope: "global" })
  await acknowledge(EVENTS.MEDIA.LIST, [shared])

  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.saveFailed")
})

it("discards stale media actions while a filter change is pending", async () => {
  await showGlobal()
  await remove("own")
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])
  await acknowledge(EVENTS.MEDIA.LIST, [shared])
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])
  await remove("shared")
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([{ id: "shared" }])
  expect(toast.success).not.toHaveBeenCalled()
})

it("shows only the list of the filter that is still selected", async () => {
  const foreign = media("foreign")
  await showOwn()
  await showGlobal()
  await showOwn()
  await showGlobal()
  // The first click is under way. The others share one request.
  expect(sent(EVENTS.MEDIA.LIST)).toEqual([{ scope: "all" }, { scope: "own" }])

  ui.cards = {}
  await acknowledge(EVENTS.MEDIA.LIST, [own])
  expect(Object.keys(ui.cards)).not.toEqual(["own"])
  expect(sent(EVENTS.MEDIA.LIST).slice(2)).toEqual([{ scope: "global" }])
  ui.cards = {}
  await acknowledge(EVENTS.MEDIA.LIST, [foreign])
  expect(Object.keys(ui.cards)).toEqual(["foreign"])
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(3)
})

it("reports a missing item before the list reloads", async () => {
  await remove("own")
  await acknowledge(EVENTS.MEDIA.DELETE, "errors:media.notFound")

  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(2)
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.notFound")
})

it("confirms a delete only after its acknowledgement when a picker list fails", async () => {
  await remove("own")
  ui.cards = {}
  await reply(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")

  expect(toast.success).not.toHaveBeenCalled()
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(1)

  await acknowledge(EVENTS.MEDIA.DELETE, true)
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:bulk.resultSucceeded=1")
  expect(toast.error).not.toHaveBeenCalled()
  expect(Object.keys(ui.cards)).toEqual(["shared"])

  // The list is read again and reports its own error.
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(2)
  ui.cards = {}
  await acknowledge(EVENTS.MEDIA.LIST, "errors:media.loadFailed")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.loadFailed")
  expect(listPlaceholder("data-headline")?.getAttribute("data-headline")).toBe(
    "errors:media.loadFailed",
  )
  expect(Object.keys(ui.cards)).toEqual([])
})

it("keeps a delete refused when the list after the refusal cannot be read", async () => {
  await remove("own")
  await acknowledge(EVENTS.MEDIA.DELETE, "errors:media.notFound")
  await acknowledge(EVENTS.MEDIA.LIST, "errors:media.loadFailed")

  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error.mock.calls).toEqual([["errors:media.notFound"], ["errors:media.loadFailed"]])
})

it("reports a refused delete after the tab is left", async () => {
  await remove("own")
  await unmount()
  await acknowledge(EVENTS.MEDIA.DELETE, "errors:media.saveFailed")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.saveFailed")
})

it("reloads the list after a reconnect", async () => {
  await setConnected(false)
  await setConnected(true)
  expect(sent(EVENTS.MEDIA.LIST)).toEqual([{ scope: "all" }, { scope: "all" }])
})

const assigned = () => (sent(EVENTS.LABEL.ASSIGN) as { entityId: string; labelIds: number[] }[])
  .map(({ entityId, labelIds }) => [entityId, labelIds])
const relabel = async (id: string, labelIds: number[]) => {
  await act(async () => ui.cards[id]())
  await act(async () => ui.changeLabels(labelIds))
}
const list = (ownLabels: number[], sharedLabels = [2, 3]) => acknowledge(EVENTS.MEDIA.LIST, [
  { ...own, labelIds: ownLabels },
  { ...shared, labelIds: sharedLabels },
])
/** Own has label 1, shared the labels 2 and 3. */
const labelled = async () => {
  await reply(EVENTS.LABEL.ASSIGNED, { entityType: "media" })
  await list([1])
}

it("sends one label change at a time, for all files and until the new list is there", async () => {
  await labelled()
  await relabel("own", [1, 4])
  await relabel("own", [1, 5])
  // Only what the server has confirmed is shown.
  expect([ui.labelIds, ui.labelsBusy]).toEqual([[1], true])
  await relabel("shared", [2])
  expect([ui.labelIds, ui.labelsBusy]).toEqual([[2, 3], true])
  // Answers to a quiz or another file do not end the wait.
  await reply(EVENTS.LABEL.ASSIGNED, { entityType: "quizz", entityId: "own", labelIds: [9] })
  await reply(EVENTS.LABEL.ASSIGNED, { entityType: "media", entityId: "shared", labelIds: [2, 3] })
  await list([1])
  await relabel("shared", [2])
  expect(assigned()).toEqual([["own", [1, 4]]])

  await reply(EVENTS.LABEL.ASSIGNED, { entityType: "media", entityId: "own", labelIds: [1, 4] })
  await relabel("own", [1, 4, 5])
  expect([ui.labelIds, ui.labelsBusy]).toEqual([[1, 4], true])
  expect(assigned()).toHaveLength(1)
  await list([1, 4])
  expect(ui.labelsBusy).toBe(false)
  await relabel("own", [1, 4, 5])
  expect(assigned().slice(1)).toEqual([["own", [1, 4, 5]]])
})

it("shows the confirmed labels after a refusal and takes the next change", async () => {
  await labelled()
  await relabel("own", [])
  const lists = sent(EVENTS.MEDIA.LIST).length
  await reply(EVENTS.LABEL.ERROR, { message: "errors:label.assignFailed" })
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(lists + 1)
  await list([1])
  expect([ui.labelIds, ui.labelsBusy]).toEqual([[1], false])
  await relabel("own", [1, 4])
  expect(assigned()).toEqual([["own", []], ["own", [1, 4]]])
})

it("asks for the list after a label change without an answer and takes the next one", async () => {
  await labelled()
  vi.useFakeTimers()
  await relabel("own", [1, 4])
  const lists = sent(EVENTS.MEDIA.LIST).length
  await act(async () => vi.advanceTimersByTime(7999))
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(lists)
  await act(async () => vi.advanceTimersByTime(1))
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.timeout")
  expect(ui.labelsBusy).toBe(true)
  // The change had reached the server, only its answer was lost.
  await list([1, 4])
  expect([ui.labelIds, ui.labelsBusy]).toEqual([[1, 4], false])
  await relabel("own", [1, 4, 5])
  expect(assigned().slice(1)).toEqual([["own", [1, 4, 5]]])
})

it("ends the wait for a label change with the connection", async () => {
  await labelled()
  await relabel("own", [1, 4])
  await setConnected(false)
  await setConnected(true)
  await list([1, 4])
  expect([ui.labelIds, ui.labelsBusy]).toEqual([[1, 4], false])
  expect(assigned()).toHaveLength(1)
})

it("waits for nothing after a look at another tab, where the answer may have come", async () => {
  await labelled()
  await relabel("own", [1, 4])
  await unmount()
  await mount(<ConfigMedia />)
  await list([1, 4])
  expect(ui.labelsBusy).toBe(false)
  await relabel("shared", [2])
  expect(ui.labelsBusy).toBe(true)
  expect(assigned()).toHaveLength(2)
})
