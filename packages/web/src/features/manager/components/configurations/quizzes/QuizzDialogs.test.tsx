import type { QuizzMeta } from "@razzoozle/common/types/game"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import ListRow from "@razzoozle/web/features/manager/components/console/ListRow"
import commonDe from "@razzoozle/web/locales/de/common.json"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import { createInstance, type i18n as I18nInstance } from "i18next"
import {
  Children,
  isValidElement,
  type ComponentProps,
  type ElementType,
  type ReactNode,
} from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { afterEach, describe, expect, it, vi } from "vitest"

import QuizzDialogs from "./QuizzDialogs"
import QuizzList from "./QuizzList"

vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({
    open,
    description,
  }: {
    open?: boolean
    description?: ReactNode
  }) => (open ? <div>{description}</div> : null),
}))

vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: () => null,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: vi.fn() } }),
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ klassenEnabled: false }),
}))

const subjects = [
  "Nordlicht",
  "Ostwind",
  "Suedstern",
  "Westbach",
  "Mittelweg",
  "Inselhafen",
  "Bergwacht",
]

const german = async () => {
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager", "common"],
    resources: { de: { manager: managerDe, common: commonDe } },
    interpolation: { escapeValue: false },
  })
  return i18n
}

const renderDialog = async (selectedSubjects: readonly string[]) => {
  const i18n = await german()
  const props: ComponentProps<typeof QuizzDialogs> = {
    pendingDelete: null,
    setPendingDelete: () => undefined,
    handleDelete: () => undefined,
    bulkDeleteOpen: true,
    setBulkDeleteOpen: () => undefined,
    selectionCount: selectedSubjects.length,
    selectedSubjects,
    handleBulkDelete: () => undefined,
    pendingDuplicate: null,
    setPendingDuplicate: () => undefined,
    handleDuplicate: () => undefined,
    importPreview: null,
    confirmImport: () => undefined,
    dismissImportPreview: () => undefined,
  }

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <QuizzDialogs {...props} />
    </I18nextProvider>,
  )
}

describe("QuizzDialogs bulk delete", () => {
  it("names the first five of seven quizzes and says und 2 weitere", async () => {
    const html = await renderDialog(subjects)
    const named = subjects.slice(0, 5)
    const omitted = subjects.slice(5)

    for (const title of named) {
      expect(html).toContain(title)
    }
    expect(html).toContain("und 2 weitere")
    for (const title of omitted) {
      expect(html).not.toContain(title)
    }
  })

  it("caps and wraps a preview of five long titles", async () => {
    const longTitles = Array.from(
      { length: 5 },
      (_, index) => `${"Nordlichter".repeat(20)}${index}`,
    )
    const html = await renderDialog(longTitles)

    expect(html).toContain('class="block max-h-40 overflow-y-auto break-words"')
    const firstTitle = longTitles[0]
    if (!firstTitle) throw new Error("missing title")
    expect(html).toContain(firstTitle)
    expect(html.indexOf("max-h-40")).toBeLessThan(html.indexOf("dauerhaft"))
    expect(html).not.toContain("weitere")
  })
})

const findAll = <T extends ElementType>(
  tree: ReactNode,
  type: T,
): ComponentProps<T>[] => {
  const found: ComponentProps<T>[] = []
  const visit = (node: ReactNode) => {
    for (const child of Children.toArray(node)) {
      if (!isValidElement<{ children?: ReactNode }>(child)) continue
      if (child.type === type) found.push(child.props as ComponentProps<T>)
      visit((child.props as { children?: ReactNode }).children)
    }
  }
  visit(tree)
  return found
}

const quiz = (id: string, subject: string): QuizzMeta => ({
  id,
  subject,
  questionCount: 4,
})

const captureList = (i18n: I18nInstance, node: () => ReactNode) => {
  let tree: ReactNode = null
  function Probe() {
    tree = node()
    return null
  }
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <Probe />
    </I18nextProvider>,
  )
  return tree
}

const NARROW_LIST_QUERY = "(width < 40rem)"

const stubNarrowList = (matches: boolean) => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === NARROW_LIST_QUERY ? matches : false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

const listProps = (): ComponentProps<typeof QuizzList> => {
  const similar = ["ABCDEFGHIJ Nord", "ABCDEFGHIJ Sued"]
  return {
    quizz: similar.map((subject, index) => quiz(`q${index}`, subject)),
    hasMatches: true,
    activeQuizz: similar.map((subject, index) => quiz(`q${index}`, subject)),
    archivedQuizz: [quiz("arch", "Archiviertes Quiz")],
    selected: new Set(),
    showArchived: true,
    navigate: vi.fn() as ComponentProps<typeof QuizzList>["navigate"],
    toggleSelect: () => undefined,
    handleExport: () => undefined,
    handleArchived: () => undefined,
    setPendingDelete: () => undefined,
    setPendingDuplicate: () => undefined,
    setShowArchived: () => undefined,
    labels: [],
  }
}

const menuKeys = (node: ReactNode) =>
  findAll(node, OverflowMenu).map((menu) =>
    menu.actions.map((action) => action.key),
  )

// Inline buttons with max-sm:hidden are not on screen below sm. The menu
// trigger is a real control, so it counts toward the D13 limit of two.
const visibleControlCount = (row: ComponentProps<typeof ListRow>) => {
  const inline = (row.actions ?? []).filter(
    (action) => !action.className?.includes("max-sm:hidden"),
  )
  return inline.length + findAll(row.overflow, OverflowMenu).length
}

describe("QuizzList narrow actions", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("keeps at most two controls visible, including the menu button", async () => {
    stubNarrowList(true)
    const i18n = await german()
    const tree = captureList(i18n, () => QuizzList(listProps()))
    const rows = findAll(tree, ListRow)

    expect(rows.map((row) => row.title)).toEqual([
      "ABCDEFGHIJ Nord",
      "ABCDEFGHIJ Sued",
      "Archiviertes Quiz",
    ])

    for (const row of rows) {
      expect(findAll(row.overflow, OverflowMenu)).toHaveLength(1)
      expect(visibleControlCount(row)).toBeLessThanOrEqual(2)
    }

    const active = rows[0]
    expect(
      (active?.actions ?? [])
        .filter((action) => !action.className?.includes("max-sm:hidden"))
        .map((action) => action.key),
    ).toEqual(["edit"])
    expect(menuKeys(active?.overflow)).toEqual([
      ["duplicate", "export", "archive", "delete"],
    ])

    const archived = rows[2]
    expect(
      (archived?.actions ?? [])
        .filter((action) => !action.className?.includes("max-sm:hidden"))
        .map((action) => action.key),
    ).toEqual(["edit"])
    expect(menuKeys(archived?.overflow)).toEqual([
      ["export", "restore", "delete"],
    ])
    if (!archived) throw new Error("missing archived row")
    expect(visibleControlCount(archived)).toBe(2)
  })

  it("keeps one wide menu and leaves restore inline", async () => {
    stubNarrowList(false)
    const i18n = await german()
    const tree = captureList(i18n, () => QuizzList(listProps()))
    const rows = findAll(tree, ListRow)
    const active = rows[0]
    const archived = rows[2]

    expect(findAll(active?.overflow, OverflowMenu)).toHaveLength(1)
    expect(menuKeys(active?.overflow)).toEqual([["export", "archive", "delete"]])
    expect(active?.actions?.map((action) => action.key)).toEqual([
      "edit",
      "duplicate",
    ])
    expect(findAll(archived?.overflow, OverflowMenu)).toHaveLength(1)
    expect(menuKeys(archived?.overflow)).toEqual([["delete"]])
    expect(archived?.actions?.map((action) => action.key)).toEqual([
      "edit",
      "export",
      "restore",
    ])
  })
})
