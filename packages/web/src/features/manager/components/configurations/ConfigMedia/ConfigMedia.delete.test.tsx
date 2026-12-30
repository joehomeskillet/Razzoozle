import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  acknowledge,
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
  filters: {} as Record<string, () => void>,
  cards: {} as Record<string, () => void>,
  select: {} as Record<string, () => void>,
  confirmBulk: undefined as (() => void) | undefined,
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
vi.mock("@razzoozle/web/components/manager/FilterPill", () => ({
  default: (props: { children: string; onClick: () => void }) => {
    ui.filters[props.children] = props.onClick
    return null
  },
}))
// The DOM shim has no createElementNS.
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
    handleDelete: (id: string) => void
    handleCardSelect: (id: string) => (event: { shiftKey: boolean }) => void
  }) => {
    ui.cards[props.item.id] = () => props.handleDelete(props.item.id)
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
  default: (props: { onConfirm: () => void; description: ReactNode }) => {
    ui.confirmBulk = props.onConfirm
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
  EmptyState: ({ headline }: { headline: string }) => <p data-headline={headline} />,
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
const remove = (id: string) => act(async () => ui.cards[id]())
const showOwn = () => act(async () => ui.filters["manager:media.scope.own"]())
const showGlobal = () => act(async () => ui.filters["manager:media.scope.global"]())
let mediaRoot: DomElement

const listPlaceholder = (attribute: string, value?: string) =>
  (mediaRoot.children as DomElement[])
    .flatMap((child) => [child, ...(child.children as DomElement[])])
    .find((child) => value
      ? child.getAttribute?.(attribute) === value
      : child.hasAttribute?.(attribute))

const loadingText = () =>
  (listPlaceholder("role", "status") as (DomElement & { textContent?: string }) | undefined)
    ?.textContent

beforeEach(async () => {
  ui.cards = {}
  ui.select = {}
  const container = await mount(<ConfigMedia />)
  mediaRoot = container.children[0] as DomElement
  Object.assign(mediaRoot, {
    insertBefore(child: DomElement, sibling: DomElement) {
      child.parentNode = mediaRoot
      mediaRoot.children.splice(mediaRoot.children.indexOf(sibling), 0, child)
    },
  })
  await acknowledge(EVENTS.MEDIA.LIST, [own, shared])
})
afterEach(resetHarness)

it("keeps both pictures selected when a bulk delete is offline", async () => {
  await act(async () => ui.select.own())
  await act(async () => ui.select.shared())
  expect(listPlaceholder("data-selection-count", "2")).toBeDefined()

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
  await act(async () => ui.select.own())
  await act(async () => ui.select.shared())
  await act(async () => ui.openBulk())

  expect(ui.bulkNames).toHaveLength(2)
  expect(ui.bulkNames[0]).toMatch(/^own<span class="[^"]*text-xs[^"]*">own.webp<\/span>$/)
})

it("selects all pictures of the current filter and clears them again", async () => {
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
  await act(async () => ui.select.shared())
  await remove("own")
  await acknowledge(EVENTS.MEDIA.DELETE, true)
  expect(listPlaceholder("data-selection-count", "1")).toBeDefined()

  await acknowledge(EVENTS.MEDIA.LIST, "errors:media.loadFailed")
  expect(listPlaceholder("data-headline", "errors:media.loadFailed")).toBeDefined()
  expect(listPlaceholder("data-selection-count")).toBeUndefined()

  await act(async () => ui.filters["manager:media.scope.all"]())
  await acknowledge(EVENTS.MEDIA.LIST, [shared])
  expect(listPlaceholder("data-selection-count", "1")).toBeDefined()
})

it("keeps a selected upload when the AI filter hides it, and deletes it after the question named it", async () => {
  await act(async () => ui.select.own())
  await act(async () => ui.filters["manager:media.filters.ai"]())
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
  await act(async () => ui.select.own())
  await act(async () => ui.select.shared())
  await showOwn()
  await acknowledge(EVENTS.MEDIA.LIST, [own])
  expect(ui.total).toBe(1)
  expect(listPlaceholder("data-selection-count", "2")).toBeDefined()
  await act(async () => ui.openBulk())
  expect(ui.bulkNames).toHaveLength(2)

  // The complete list no longer has the shared one.
  await act(async () => ui.filters["manager:media.scope.all"]())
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

it("reports a delete attempted after the connection drops", async () => {
  await setConnected(false)
  await remove("own")

  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:connection.offline")
  await setConnected(true)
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

  await showGlobal()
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
