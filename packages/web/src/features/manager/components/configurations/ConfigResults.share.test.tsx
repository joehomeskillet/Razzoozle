import { readFileSync } from "node:fs"

import type { ReactNode } from "react"
import { act } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import ConfigResults from "./ConfigResults"
import { mount, resetHarness, toast } from "./testHarness"

const ui = vi.hoisted(() => ({
  share: null as null | {
    open?: boolean
    title: string
    description: string
    confirmLabel?: string
    onConfirm: () => void | Promise<void>
    onOpenChange?: (open: boolean) => void
  },
  rowActions: [] as { key: string; onClick: () => void }[],
}))

const results = vi.hoisted(() => [
  {
    id: "result-1",
    subject: "Brüche",
    date: "2026-12-24T10:00:00Z",
    playerCount: 2,
  },
])

const writeText = vi.fn(() => Promise.resolve())

vi.mock("@razzoozle/web/features/game/contexts/socket-context", async () => (await import("./testHarness")).socketContext)
vi.mock("react-i18next", async () => (await import("./testHarness")).i18n)
vi.mock("react-hot-toast", async () => ({ default: (await import("./testHarness")).toast }))
vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ results }),
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: NonNullable<typeof ui.share>) => {
    if (props.title === "manager:result.share.confirmTitle") ui.share = props
    return null
  },
}))
vi.mock("@razzoozle/web/components/manager/SelectAllControl", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/BulkActionToolbar", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}))
vi.mock("@razzoozle/web/components/Button", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/DateInput", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/ResultModal", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/components/console", () => ({
  EmptyState: () => null,
  ListRow: (props: { actions: typeof ui.rowActions }) => {
    ui.rowActions = props.actions
    return null
  },
  SearchField: () => null,
}))
vi.mock("motion/react", () => ({
  motion: { div: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
}))

const deManager = JSON.parse(
  readFileSync(new URL("../../../../locales/de/manager.json", import.meta.url), "utf8"),
) as { result: { share: Record<string, string> } }

const shareAction = () => ui.rowActions.find((action) => action.key === "share")

const openShare = async (trigger: { focus: () => void }) => {
  Object.assign(document, { activeElement: trigger })
  await act(async () => shareAction()?.onClick())
  const dialog = ui.share
  if (!dialog?.open) throw new Error("share dialog did not open")
  return dialog
}

const flushFocus = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

beforeEach(async () => {
  writeText.mockClear()
  await mount(<ConfigResults />)
  Object.assign(window, { location: { origin: "https://quiz.example" } })
  vi.stubGlobal("navigator", { clipboard: { writeText } })
})

afterEach(resetHarness)

it("keeps the public-result warning in German", () => {
  expect(deManager.result.share).toMatchObject({
    confirmTitle: "Ergebnis teilen?",
    confirmDescription: "Alle mit diesem Link sehen Namen und Punkte, ohne Anmeldung.",
    confirmAction: "Link kopieren",
  })
})

it("copies nothing when sharing is cancelled and returns focus to the row action", async () => {
  const trigger = { focus: vi.fn() }
  const dialog = await openShare(trigger)

  expect(writeText).not.toHaveBeenCalled()
  expect(dialog).toMatchObject({
    title: "manager:result.share.confirmTitle",
    description: "manager:result.share.confirmDescription",
    confirmLabel: "manager:result.share.confirmAction",
  })

  Object.assign(document, { activeElement: null })
  await act(async () => dialog.onOpenChange?.(false))
  await flushFocus()

  expect(writeText).not.toHaveBeenCalled()
  expect(toast.success).not.toHaveBeenCalled()
  expect(trigger.focus).toHaveBeenCalledOnce()
})

it("copies the public link once after confirmation and returns focus", async () => {
  const trigger = { focus: vi.fn() }
  const dialog = await openShare(trigger)

  Object.assign(document, { activeElement: null })
  await act(async () => {
    await dialog.onConfirm()
    dialog.onOpenChange?.(false)
  })
  await flushFocus()

  expect(writeText).toHaveBeenCalledExactlyOnceWith("https://quiz.example/r/result-1")
  expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:result.share.copied")
  expect(trigger.focus).toHaveBeenCalledOnce()
})
