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
import { describe, expect, it, vi } from "vitest"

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

describe("QuizzList narrow actions", () => {
  it("keeps duplicate in the narrow overflow menu and at most two actions visible", async () => {
    const i18n = await german()
    const similar = ["ABCDEFGHIJ Nord", "ABCDEFGHIJ Sued"]
    const props: ComponentProps<typeof QuizzList> = {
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
    const tree = captureList(i18n, () => QuizzList(props))
    const rows = findAll(tree, ListRow)

    expect(rows.map((row) => row.title)).toEqual([
      "ABCDEFGHIJ Nord",
      "ABCDEFGHIJ Sued",
      "Archiviertes Quiz",
    ])

    for (const row of rows) {
      const shown = (row.actions ?? []).filter(
        (action) => !action.className?.includes("max-sm:hidden"),
      )
      expect(shown.length).toBeLessThanOrEqual(2)
    }

    const active = rows[0]
    expect(
      active?.actions?.find((action) => action.key === "duplicate")?.className,
    ).toContain("max-sm:hidden")

    const menuKeys = (node: ReactNode) =>
      findAll(node, OverflowMenu).map((menu) =>
        menu.actions.map((action) => action.key),
      )

    expect(menuKeys(active?.overflow)).toEqual([
      ["export", "archive", "delete"],
      ["duplicate", "export", "archive", "delete"],
    ])
    const archived = rows[2]
    expect(menuKeys(archived?.overflow)).toEqual([
      ["delete"],
      ["export", "delete"],
    ])
  })
})
