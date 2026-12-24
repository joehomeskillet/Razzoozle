// Drives useCatalogManager + CatalogQuestionModal together, as ConfigCatalog does.
import { EVENTS } from "@razzoozle/common/constants"
import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import {
  button,
  choice,
  cleanup,
  click,
  connection,
  emitted,
  find,
  findAll,
  fire,
  perform,
  render,
  setupDom,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CatalogQuestionModal } from "./CatalogQuestionModal"
import { useCatalogManager } from "./useCatalogManager"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const dialog = vi.hoisted(() => ({ onOpenChange: (_open: boolean) => {} }))

vi.mock("react-hot-toast", () => ({ default: toast }))
vi.mock(
  "react-i18next",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).i18nMock,
)
vi.mock(
  "@razzoozle/web/features/game/contexts/socket-context",
  async () =>
    (
      await import("@razzoozle/web/features/quizz/components/__tests__/editorHarness")
    ).socketContextMock,
)
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (select: (_state: unknown) => unknown) =>
    select({ config: { klassenEnabled: true } }),
}))
vi.mock(
  "@razzoozle/web/features/manager/components/configurations/labels/useLabelManager",
  () => ({ useLabelManager: () => ({ labels: [{ id: 7, name: "Bio" }] }) }),
)
vi.mock("@razzoozle/web/components/labels/LabelChip", () => ({
  default: ({ label }: { label: { name: string } }) => label.name,
}))
vi.mock("@radix-ui/react-dialog", () => ({
  Root: ({
    children,
    onOpenChange,
  }: {
    children: ReactNode
    onOpenChange: (_open: boolean) => void
  }) => {
    dialog.onOpenChange = onOpenChange

    return children
  },
  Content: ({ children }: { children: ReactNode }) => (
    <div data-dialog>{children}</div>
  ),
  Title: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) =>
    open ? <button data-discard onClick={onConfirm} /> : null,
}))

let modalEditor: ReturnType<typeof useQuizzEditor>
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor", () => ({
  default: () => {
    modalEditor = useQuizzEditor()

    return null
  },
}))

let manager: ReturnType<typeof useCatalogManager>

const Catalog = () => {
  manager = useCatalogManager()

  return (
    <CatalogQuestionModal
      open={manager.modalOpen}
      mode={manager.modalMode}
      editingEntry={manager.editingEntry}
      onClose={manager.closeModal}
      onSaveStart={manager.startSave}
      saving={manager.saving}
    />
  )
}

const { CATALOG, LABEL } = EVENTS
const entry: CatalogEntry = {
  id: "igel",
  question: choice("Igel?"),
  tags: ["tiere"],
  labelIds: [],
} as unknown as CatalogEntry

const isOpen = () => findAll((p) => "data-dialog" in p).length > 0
const save = () => click(button("common:save"))
const cancel = () => click(button("common:cancel"))
const escape = () => perform(() => dialog.onOpenChange(false))
const toggleLabel = () =>
  click(
    find(
      (p) =>
        p.onClick && p.type === "button" && /rounded-full/.test(p.className),
    ),
  )

beforeEach(() => {
  setupDom()
  render(<Catalog />)
})
afterEach(cleanup)

describe("saving a catalog question", () => {
  it("drops blank answers and sends a double click only once", () => {
    perform(() => manager.openAddModal())
    perform(() =>
      modalEditor.updateQuestion(0, {
        question: "Winterschlaf?",
        answers: ["Igel", "Fuchs", "", ""],
      }),
    )
    const saveButton = button("common:save")

    // Both clicks hit the handler of the same render.
    perform(() => {
      saveButton.onClick()
      saveButton.onClick()
    })

    expect(emitted(CATALOG.ADD)).toHaveLength(1)
    expect(emitted(CATALOG.ADD)[0].question.answers).toEqual(["Igel", "Fuchs"])
    expect(button("common:save").disabled).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()

    fire(CATALOG.ADD_SUCCESS, { id: "winterschlaf" })
    expect(isOpen()).toBe(false)
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.saved",
    )
  })

  it("shows the reason for an incomplete question and sends nothing", () => {
    perform(() => manager.openAddModal())

    save()

    expect(emitted(CATALOG.ADD)).toEqual([])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "errors:quizz.questionEmpty",
    )
  })

  it("can be repeated after an error or a lost connection", () => {
    perform(() => manager.openEditModal(entry))
    save()
    fire(CATALOG.ERROR, "errors:catalog.saveFailed")
    expect(isOpen()).toBe(true)

    save()
    connection.isConnected = false
    perform(() => manager.setSearch("x"))
    connection.isConnected = true
    perform(() => manager.setSearch(""))
    expect(toast.error).toHaveBeenCalledTimes(2)

    save()
    expect(emitted(CATALOG.UPDATE)).toHaveLength(3)
  })

  it("keeps the dialog open while the request is running", () => {
    perform(() => manager.openEditModal(entry))
    save()

    escape()

    expect(isOpen()).toBe(true)
  })
})

describe("closing the dialog", () => {
  it("closes at once without changes", () => {
    perform(() => manager.openEditModal(entry))
    escape()
    expect(isOpen()).toBe(false)
  })

  it("asks before dropping changes", () => {
    perform(() => manager.openEditModal(entry))
    perform(() => modalEditor.updateQuestion(0, { question: "Neu?" }))

    escape()
    expect(isOpen()).toBe(true)

    click(find((p) => "data-discard" in p))
    expect(isOpen()).toBe(false)
  })
})

describe("labels", () => {
  it("are discarded on cancel", () => {
    perform(() => manager.openEditModal(entry))
    toggleLabel()

    cancel()
    click(find((p) => "data-discard" in p))

    expect(emitted(LABEL.ASSIGN)).toEqual([])
  })

  it("are assigned once the edited entry is saved", () => {
    perform(() => manager.openEditModal(entry))
    toggleLabel()
    save()
    expect(emitted(LABEL.ASSIGN)).toEqual([])

    // UPDATE confirms without an id.
    fire(CATALOG.ADD_SUCCESS, {})

    expect(emitted(LABEL.ASSIGN)).toEqual([
      { entityType: "catalog", entityId: "igel", labelIds: [7] },
    ])
  })
})

describe("deleting", () => {
  it("reports success when the server's list no longer has the entry", () => {
    fire(CATALOG.DATA, [entry])
    perform(() => manager.setPendingDelete({ id: "igel", question: "Igel?" }))
    perform(() => manager.handleDelete())

    fire(CATALOG.DATA, [entry])
    expect(toast.success).not.toHaveBeenCalled()

    fire(CATALOG.DATA, [])
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.deleted",
    )
  })

  it("reports only the error when the server refuses", () => {
    perform(() => manager.setPendingDelete({ id: "igel", question: "Igel?" }))
    perform(() => manager.handleDelete())

    fire(CATALOG.ERROR, "errors:catalog.deleteFailed")
    fire(CATALOG.DATA, [])

    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })
})
