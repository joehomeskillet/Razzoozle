import { EVENTS } from "@razzoozle/common/constants"
import type { DomElement } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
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
vi.mock("lucide-react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("lucide-react")>()),
  Filter: () => null,
}))
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
}))
vi.mock("./MediaCard", () => ({
  default: (props: { item: { id: string }; handleDelete: (id: string) => void }) => {
    ui.cards[props.item.id] = () => props.handleDelete(props.item.id)
    return null
  },
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({ default: () => null }))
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
  const container = await mount(<ConfigMedia />)
  mediaRoot = container.children[0] as DomElement
  Object.assign(mediaRoot, {
    insertBefore(child: DomElement, sibling: DomElement) {
      child.parentNode = mediaRoot
      mediaRoot.children.splice(mediaRoot.children.indexOf(sibling), 0, child)
    },
  })
  await reply(EVENTS.MEDIA.DATA, [own, shared])
})
afterEach(resetHarness)

it("confirms a delete only with the unfiltered list that lacks the item", async () => {
  await remove("own")
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([{ id: "own", scope: "all" }])
  await reply(EVENTS.MEDIA.DATA, [own, shared])
  expect(toast.success).not.toHaveBeenCalled()
  await reply(EVENTS.MEDIA.DATA, [shared])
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

  await reply(EVENTS.MEDIA.DATA, [shared])
  await reply(EVENTS.MEDIA.ERROR, "errors:media.saveFailed")
  expect(listPlaceholder("data-headline")?.getAttribute("data-headline")).toBe(
    "errors:media.saveFailed",
  )

  await showGlobal()
  expect(sent(EVENTS.MEDIA.LIST)).toEqual([
    { scope: "all" },
    { scope: "global" },
    { scope: "global" },
  ])
  expect(loadingText()).toBe("common:loading")

  await reply(EVENTS.MEDIA.DATA, [])
  expect(loadingText()).toBeUndefined()
  expect(listPlaceholder("data-headline")?.getAttribute("data-headline")).toBe(
    "manager:media.emptyHeadline",
  )
})

it("does not take a filtered list for the confirmation of a refused delete", async () => {
  await remove("own")
  await showGlobal()
  // The filtered list lacks the item anyway, so it waits for the delete.
  expect(sent(EVENTS.MEDIA.LIST)).toEqual([{ scope: "all" }])

  await reply(EVENTS.MEDIA.ERROR, "errors:media.saveFailed")
  expect(sent(EVENTS.MEDIA.LIST)).toContainEqual({ scope: "global" })
  await reply(EVENTS.MEDIA.DATA, [shared])

  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.saveFailed")
})

it("discards stale media actions while a filter change is pending", async () => {
  await showGlobal()
  await remove("own")
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])
  await reply(EVENTS.MEDIA.DATA, [shared])
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([])
  await remove("shared")
  expect(sent(EVENTS.MEDIA.DELETE)).toEqual([{ id: "shared", scope: "all" }])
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
  await reply(EVENTS.MEDIA.DATA, [own])
  expect(Object.keys(ui.cards)).not.toEqual(["own"])
  expect(sent(EVENTS.MEDIA.LIST).slice(2)).toEqual([{ scope: "global" }])
  ui.cards = {}
  await reply(EVENTS.MEDIA.DATA, [foreign])
  expect(Object.keys(ui.cards)).toEqual(["foreign"])
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(3)
})

it("fails a missing item once its list has arrived", async () => {
  await remove("own")
  await reply(EVENTS.MEDIA.ERROR, "errors:media.notFound")
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(1)
  await reply(EVENTS.MEDIA.DATA, [shared])

  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(2)
  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.notFound")
})

it("confirms a delete whose list could not be read", async () => {
  await remove("own")
  ui.cards = {}
  await reply(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")

  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:bulk.resultSucceeded=1")
  expect(toast.error).not.toHaveBeenCalled()
  expect(Object.keys(ui.cards)).toEqual(["shared"])

  // The list is read again and reports its own error.
  expect(sent(EVENTS.MEDIA.LIST)).toHaveLength(2)
  await reply(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.loadFailed")
})

it("keeps a delete refused when the list after the refusal cannot be read", async () => {
  await remove("own")
  await reply(EVENTS.MEDIA.ERROR, "errors:media.notFound")
  await reply(EVENTS.MEDIA.ERROR, "errors:media.loadFailed")

  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.notFound")
})

it("reports a refused delete after the tab is left", async () => {
  await remove("own")
  await unmount()
  await reply(EVENTS.MEDIA.ERROR, "errors:media.saveFailed")
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:media.saveFailed")
})

it("reloads the list after a reconnect", async () => {
  await setConnected(false)
  await setConnected(true)
  expect(sent(EVENTS.MEDIA.LIST)).toEqual([{ scope: "all" }, { scope: "all" }])
})
