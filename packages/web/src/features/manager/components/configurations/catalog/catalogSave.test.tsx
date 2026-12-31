// Drives useCatalogManager + CatalogQuestionModal together, as ConfigCatalog does.
import { EVENTS } from "@razzoozle/common/constants"
import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import {
  button,
  byLabel,
  choice,
  cleanup,
  click,
  dispatchAt,
  emitted,
  find,
  findAll,
  fire,
  perform,
  render,
  setConnected,
} from "@razzoozle/web/features/quizz/components/__tests__/editorHarness"
import QuestionEditorDropPin from "@razzoozle/web/features/quizz/components/QuestionEditor/QuestionEditorDropPin"
import { QuestionTypeSelector } from "@razzoozle/web/features/quizz/components/QuestionTypeSelector"
import { useQuizzEditor } from "@razzoozle/web/features/quizz/contexts/quizz-editor-context"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CatalogQuestionModal } from "./CatalogQuestionModal"
import ConfigCatalog from "./ConfigCatalog"
import { setupCatalogDom } from "./catalogTestDom"
import { useCatalogManager } from "./useCatalogManager"

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
const dialog = vi.hoisted(() => ({
  modal: undefined as boolean | undefined,
  onOpenChange: (_open: boolean) => {},
  onCloseAutoFocus: (_event: { preventDefault: () => void }) => {},
}))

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
vi.mock("@razzoozle/web/components/manager/DialogPanel", () => ({
  default: ({ open, children }: { open: boolean; children: ReactNode }) => open ? children : null,
}))
vi.mock("@radix-ui/react-select", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@radix-ui/react-select")>()),
  Root: () => null,
}))
vi.mock("@radix-ui/react-dialog", () => ({
  Root: ({
    children,
    modal = true,
    onOpenChange,
  }: {
    children: ReactNode
    modal?: boolean
    onOpenChange: (_open: boolean) => void
  }) => {
    dialog.modal = modal
    dialog.onOpenChange = onOpenChange

    return children
  },
  Portal: ({ children }: { children: ReactNode }) => children,
  Overlay: () => null,
  Content: ({
    children,
    onCloseAutoFocus,
  }: {
    children: ReactNode
    onCloseAutoFocus: typeof dialog.onCloseAutoFocus
  }) => {
    dialog.onCloseAutoFocus = onCloseAutoFocus

    return (
      <div role="dialog" data-dialog>
        {children}
      </div>
    )
  },
  Title: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: ({
    open,
    onConfirm,
    onOpenChange,
  }: {
    open: boolean
    onConfirm: () => void
    onOpenChange: (_open: boolean) => void
  }) =>
    open ? (
      <>
        <button data-discard onClick={onConfirm} />
        <button data-keep onClick={() => onOpenChange(false)} />
      </>
    ) : null,
}))

let modalEditor: ReturnType<typeof useQuizzEditor>
vi.mock(
  "@razzoozle/web/features/game/components/answers/imageContain",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useObjectContainBox: () => ({
      content: { x: 400, y: 0, width: 200, height: 500 },
      frame: { width: 1000, height: 500 },
      ready: true,
      measure: () => {},
    }),
  }),
)
vi.mock("@razzoozle/web/features/quizz/components/QuestionEditor", () => ({
  // The form hands its tags and labels to the editor as children.
  default: ({ children }: { children?: ReactNode }) => {
    modalEditor = useQuizzEditor()

    return (
      <>
        {modalEditor.currentQuestion.type === "drop-pin" ? (
          <QuestionEditorDropPin />
        ) : (
          <QuestionTypeSelector currentType="choice" onTypeChange={vi.fn()} />
        )}
        {children}
      </>
    )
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
      opener={manager.opener}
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
const labelButton = () => byLabel("Bio")
const toggleLabel = () => click(labelButton())

beforeEach(() => {
  setupCatalogDom()
  render(<Catalog />)
  fire(CATALOG.DATA, [entry])
})
afterEach(cleanup)

describe("a catalog that cannot be read", () => {
  it("times out an unanswered scope and can retry", () => {
    vi.useFakeTimers()
    try {
      perform(() => manager.setScope("own"))
      expect(manager.loadState).toBe("loading")
      perform(() => vi.advanceTimersByTime(8000))
      expect(manager.loadState).toBe("error")
      perform(() => manager.requestCatalog())
      expect(emitted(CATALOG.LIST).slice(-2)).toEqual([{ scope: "own" }, { scope: "own" }])
      fire(CATALOG.DATA, [entry])
      perform(() => vi.advanceTimersByTime(8000))
      expect(manager.loadState).toBe("ready")
    } finally {
      vi.useRealTimers()
    }
  })

  it("reports a vanished question as missing and keeps its draft", () => {
    perform(() => manager.openEditModal(entry))
    perform(() => modalEditor.updateQuestion(0, choice("Igel im Winter?")))
    fire(CATALOG.DATA, [])
    save()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:catalog.notFound")
    expect(emitted(CATALOG.UPDATE)).toEqual([])
    expect(isOpen()).toBe(true)
  })
  it("is reported and does not end a save that still waits for its reply", () => {
    perform(() => manager.openAddModal())
    perform(() => modalEditor.updateQuestion(0, choice("Winterschlaf?")))
    save()

    fire(CATALOG.ERROR, "errors:catalog.loadFailed")
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:catalog.loadFailed")
    expect(isOpen()).toBe(true)
    expect(button("common:save").disabled).toBe(true)

    fire(CATALOG.ADD_SUCCESS, { id: "winterschlaf" })
    expect(isOpen()).toBe(false)
  })

  it("still confirms the deletion it was requested for", () => {
    fire(CATALOG.DATA, [entry])
    perform(() => manager.setPendingDelete({ id: "igel", question: "Igel?" }))
    perform(() => manager.handleDelete())
    expect(manager.deleting).toBe(true)

    fire(CATALOG.ERROR, "errors:catalog.loadFailed", "igel")
    expect(manager.deleting).toBe(false)
    expect(manager.entries).toEqual([])
    expect(toast.success).toHaveBeenCalledExactlyOnceWith("manager:catalog.deleted")
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("does not count against the next deletion", () => {
    fire(CATALOG.DATA, [entry, { ...entry, id: "fuchs" }])
    perform(() => manager.selection.toggleAll())
    perform(() => manager.handleBulkDelete())

    // The server refuses the first entry, then fails to read the list again.
    fire(CATALOG.ERROR, "errors:catalog.notFound", "igel")
    fire(CATALOG.ERROR, "errors:catalog.loadFailed")
    expect(manager.deleting).toBe(true)
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:catalog.loadFailed")

    fire(CATALOG.DATA, [], "fuchs")
    expect(manager.deleting).toBe(false)
    expect(toast.error).toHaveBeenLastCalledWith(
      "manager:bulk.resultSucceeded 1 · manager:bulk.resultFailed 1 · errors:catalog.notFound",
    )
  })
})

describe("saving a catalog question", () => {
  it("drops blank answers and sends a double click only once", () => {
    perform(() => manager.openAddModal())
    perform(() =>
      modalEditor.updateQuestion(0, {
        question: "Winterschlaf?",
        answers: ["Igel", "Fuchs", "", ""],
        solutions: [0],
      }),
    )
    const saveButton = button("common:save")

    // Both clicks hit the handler of the same render.
    perform(() => {
      saveButton.onClick()
      saveButton.onClick()
    })

    expect(emitted(CATALOG.ADD)).toHaveLength(1)
    expect(emitted(CATALOG.ADD)[0].entry.question.answers).toEqual(["Igel", "Fuchs"])
    expect(button("common:save").disabled).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()

    fire(CATALOG.ADD_SUCCESS, { id: "winterschlaf" })
    expect(isOpen()).toBe(false)
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.saved",
    )
  })

  it("takes a typed sequencing item along that was not added yet", () => {
    perform(() => manager.openAddModal())
    const items = [{ id: "a", label: "Ei" }, { id: "b", label: "Raupe" }]
    perform(() =>
      modalEditor.updateQuestion(0, {
        question: "Schmetterling?", type: "sequencing", answers: undefined, solutions: undefined,
        items, correctOrder: ["a", "b"], sequencingDraft: "Raupe",
      }),
    )
    save()
    expect(emitted(CATALOG.ADD)).toEqual([])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:quizz.sequencingDuplicateLabel")

    perform(() => modalEditor.updateQuestion(0, { sequencingDraft: "Puppe" }))
    save()
    const [{ entry: sentEntry }] = emitted(CATALOG.ADD)
    expect(sentEntry.question.items).toEqual([...items, { id: expect.any(String), label: "Puppe" }])
    expect(modalEditor.currentQuestion.items).toEqual(sentEntry.question.items)
  })

  it("shows the reason for an incomplete question and sends nothing", () => {
    perform(() => manager.openAddModal())

    save()

    expect(emitted(CATALOG.ADD)).toEqual([])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "errors:quizz.questionEmpty",
    )
  })

  it("assigns the labels only after the reply for this add", () => {
    perform(() => manager.openAddModal())
    perform(() => modalEditor.updateQuestion(0, choice("Winterschlaf?")))
    toggleLabel()
    save()

    const [{ clientRef }] = emitted(CATALOG.ADD)
    expect(clientRef).toEqual(expect.any(String))
    fire(CATALOG.ADD_SUCCESS, { id: "other", clientRef: "other" })
    fire(CATALOG.ADD_SUCCESS, {})
    expect(isOpen()).toBe(true)
    expect(button("common:save").disabled).toBe(true)
    expect(emitted(LABEL.ASSIGN)).toEqual([])

    fire(CATALOG.ADD_SUCCESS, { id: "winterschlaf", clientRef })
    expect(isOpen()).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
    expect(emitted(LABEL.ASSIGN)).toEqual([
      { entityType: "catalog", entityId: "winterschlaf", labelIds: [7] },
    ])

    fire(LABEL.ASSIGNED, {
      entityType: "catalog",
      entityId: "winterschlaf",
      labelIds: [7],
    })
    expect(isOpen()).toBe(false)
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.saved",
    )
  })

  it("can be repeated after an error or a lost connection", () => {
    perform(() => manager.openEditModal(entry))
    save()
    fire(CATALOG.ERROR, "errors:catalog.saveFailed")
    expect(isOpen()).toBe(true)

    save()
    setConnected(false, () => manager.setSearch("x"))
    setConnected(true, () => manager.setSearch(""))
    expect(toast.error).toHaveBeenCalledTimes(2)

    save()
    expect(emitted(CATALOG.UPDATE)).toHaveLength(3)
  })

  describe("when the reply to a new entry is lost with the connection", () => {
    const reconnect = () => {
      setConnected(false, () => manager.setSearch("x"))
      setConnected(true, () => manager.setSearch(""))
    }

    beforeEach(() => {
      perform(() => manager.openAddModal())
      perform(() => modalEditor.updateQuestion(0, choice("Winterschlaf?")))
      toggleLabel()
      save()
      reconnect()
    })

    it("repeats the same request and finishes on its reply", () => {
      save()
      const [first, second, ...more] = emitted(CATALOG.ADD)
      expect(second).toEqual(first)
      expect(more).toEqual([])

      // Lost once more: the server still recognises the request.
      reconnect()
      expect(emitted(CATALOG.ADD)).toEqual([first, first, first])
      expect(isOpen()).toBe(true)
      expect(toast.error).not.toHaveBeenCalled()

      fire(CATALOG.ADD_SUCCESS, {
        id: "winterschlaf",
        clientRef: first.clientRef,
      })
      expect(isOpen()).toBe(true)
      expect(toast.success).not.toHaveBeenCalled()
      fire(LABEL.ASSIGNED, {
        entityType: "catalog",
        entityId: "winterschlaf",
        labelIds: [7],
      })
      expect(isOpen()).toBe(false)
      expect(toast.success).toHaveBeenCalledExactlyOnceWith(
        "manager:catalog.saved",
      )
      expect(emitted(LABEL.ASSIGN)).toEqual([
        { entityType: "catalog", entityId: "winterschlaf", labelIds: [7] },
      ])

      reconnect()
      expect(emitted(CATALOG.ADD)).toHaveLength(3)
    })

    it("leaves the labels of an equal entry from another tab alone", () => {
      const [{ entry: sent, clientRef }] = emitted(CATALOG.ADD)
      fire(CATALOG.DATA, [
        {
          ...entry,
          id: "winterschlaf",
          question: sent.question,
          labelIds: [8],
        },
      ])

      expect(emitted(LABEL.ASSIGN)).toEqual([])
      expect(isOpen()).toBe(true)

      fire(CATALOG.ADD_SUCCESS, { id: "winterschlaf-2", clientRef })
      expect(emitted(LABEL.ASSIGN)).toEqual([
        { entityType: "catalog", entityId: "winterschlaf-2", labelIds: [7] },
      ])
    })

    it("reuses the request after a temporary database error on replay", () => {
      const [first] = emitted(CATALOG.ADD)
      fire(CATALOG.ERROR, "errors:catalog.saveFailed")

      expect(button("common:save").disabled).toBe(false)
      expect(emitted(LABEL.ASSIGN)).toEqual([])
      save()
      expect(emitted(CATALOG.ADD)).toEqual([first, first, first])

      fire(CATALOG.ADD_SUCCESS, { id: "winterschlaf", clientRef: first.clientRef })
      expect(isOpen()).toBe(true)
      fire(LABEL.ASSIGNED, {
        entityType: "catalog",
        entityId: "winterschlaf",
        labelIds: [7],
      })
      expect(isOpen()).toBe(false)
      expect(emitted(LABEL.ASSIGN)).toEqual([
        { entityType: "catalog", entityId: "winterschlaf", labelIds: [7] },
      ])
    })

    it("keeps the question when the entry was deleted in the meantime", () => {
      const [{ clientRef }] = emitted(CATALOG.ADD)
      fire(CATALOG.ERROR, "errors:catalog.notFound")

      expect(isOpen()).toBe(true)
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "errors:catalog.notFound",
      )
      expect(emitted(LABEL.ASSIGN)).toEqual([])

      // Saving again is a new request, not a repetition of the refused one.
      save()
      expect(emitted(CATALOG.ADD)).toHaveLength(3)
      expect(emitted(CATALOG.ADD)[2].clientRef).not.toBe(clientRef)
    })

    it("sends nothing an older server would save again", () => {
      // Such a server needs the question at the top level.
      expect(emitted(CATALOG.ADD)[1]).not.toHaveProperty("question")

      fire(CATALOG.ERROR, "errors:catalog.invalid")
      expect(emitted(CATALOG.ADD)).toHaveLength(2)
      expect(isOpen()).toBe(true)
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "errors:catalog.saveFailed",
      )
    })
  })

  describe("with an older server that refuses the repeatable form", () => {
    beforeEach(() => {
      perform(() => manager.openAddModal())
      perform(() => modalEditor.updateQuestion(0, choice("Winterschlaf?")))
      save()
      fire(CATALOG.ERROR, "errors:catalog.invalid")
    })

    it("saves in the flat form", () => {
      const [{ entry: sent, clientRef }, second, ...more] = emitted(CATALOG.ADD)
      expect(second).toEqual({ ...sent, clientRef })
      expect(more).toEqual([])
      expect(toast.error).not.toHaveBeenCalled()

      fire(CATALOG.ADD_SUCCESS, { id: "winterschlaf", clientRef })
      expect(isOpen()).toBe(false)
    })

    it("does not repeat the flat form when the reply is lost", () => {
      setConnected(false, () => manager.setSearch("x"))
      setConnected(true, () => manager.setSearch(""))

      expect(emitted(CATALOG.ADD)).toHaveLength(2)
      expect(isOpen()).toBe(true)
      expect(button("common:save").disabled).toBe(false)
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "errors:catalog.saveFailed",
      )
    })

    it("reports a question that is refused in both forms", () => {
      fire(CATALOG.ERROR, "errors:catalog.invalid")

      expect(emitted(CATALOG.ADD)).toHaveLength(2)
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "errors:catalog.invalid",
      )
    })
  })

  it("keeps the dialog open while the request is running", () => {
    perform(() => manager.openEditModal(entry))
    save()

    escape()

    expect(isOpen()).toBe(true)
  })

  it("ignores tag and label edits while the save is in flight", () => {
    perform(() => manager.openEditModal(entry))
    save()

    const tags = find((props) => props.id === "catalog-tags")
    expect(tags.disabled).toBe(true)
    expect(tags.readOnly).toBe(true)
    perform(() => tags.onChange({ target: { value: "neu" } }))
    expect(find((props) => props.id === "catalog-tags").value).toBe("tiere")

    const label = labelButton()
    expect(label.disabled).toBe(true)
    click(label)
    expect(labelButton()["aria-pressed"]).toBe(false)

    expect(find((props) => props["aria-disabled"] === true).disabled).toBe(true)
  })

  it("keeps a drop-pin zone unchanged while the save is in flight", () => {
    const zone = { x: 0.2, y: 0.2, w: 0.2, h: 0.2 }
    const dropPin = {
      ...entry,
      id: "karte",
      question: {
        type: "drop-pin" as const,
        question: "Wo?",
        media: { type: "image" as const, url: "/media/karte.webp" },
        hotspotSpace: "image" as const,
        hotspots: [zone],
        cooldown: 5,
        time: 20,
      },
    }
    fire(CATALOG.DATA, [dropPin])
    perform(() => manager.openEditModal(dropPin))
    save()
    expect(button("common:save").disabled).toBe(true)

    const at: (id: string) => Parameters<typeof dispatchAt>[0] =
      (id) => (props) =>
        props["data-testid"] === id
    const pointer = (clientX: number, clientY: number) => ({
      clientX,
      clientY,
      pointerId: 1,
    })

    dispatchAt(at("drop-pin-zone-0-resize-s"), "pointerdown", pointer(460, 200))
    dispatchAt(at("drop-pin-canvas"), "pointermove", pointer(460, 250))
    dispatchAt(at("drop-pin-canvas"), "pointerup", pointer(460, 250))
    dispatchAt(at("drop-pin-zone-0"), "keydown", {
      key: "ArrowRight",
      shiftKey: false,
      altKey: false,
    })
    dispatchAt(at("drop-pin-zone-0"), "keydown", {
      key: "Enter",
      shiftKey: false,
      altKey: false,
    })

    expect(modalEditor.currentQuestion.hotspots).toEqual([zone])
  })
})

describe("focus", () => {
  it("can open the type picker from the modal catalog editor", () => {
    perform(() => manager.openAddModal())
    expect(dialog.modal).toBe(true)

    click(find((p) => p["data-testid"] === "question-type-trigger"))

    expect(findAll((p) => p.role === "listbox")).toHaveLength(1)
  })

  // Safari does not focus a clicked button, so activeElement is another control.
  const control = () =>
    Object.assign(Object.create(HTMLElement.prototype), { focus: vi.fn() })

  it.each([
    ["new", (event: { currentTarget: HTMLElement }) => manager.openAddModal(event)],
    ["edit", (event: { currentTarget: HTMLElement }) => manager.openEditModal(entry, event)],
  ])("returns to the clicked control (%s)", (_mode, open) => {
    const opener = control()
    perform(() => open({ currentTarget: opener }))

    const preventDefault = vi.fn()
    perform(() => dialog.onCloseAutoFocus({ preventDefault }))

    expect(preventDefault).toHaveBeenCalledOnce()
    expect(opener.focus).toHaveBeenCalledOnce()
  })

  it.each(["header", "footer"])(
    "returns to the clicked %s button when closing is called off",
    (place) => {
      const closer = control()
      perform(() => manager.openEditModal(entry))
      perform(() => modalEditor.updateQuestion(0, { question: "Neu?" }))
      click(
        place === "header" ? byLabel("common:cancel") : button("common:cancel"),
        { currentTarget: closer },
      )
      expect(closer.focus).not.toHaveBeenCalled()

      click(find((p) => "data-keep" in p))

      expect(isOpen()).toBe(true)
      expect(closer.focus).toHaveBeenCalledOnce()
    },
  )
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

    expect(isOpen()).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
    expect(emitted(LABEL.ASSIGN)).toEqual([
      { entityType: "catalog", entityId: "igel", labelIds: [7] },
    ])

    fire(LABEL.ASSIGNED, {
      entityType: "catalog",
      entityId: "igel",
      labelIds: [7],
    })
    expect(isOpen()).toBe(false)
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.updated",
    )
  })

  it("stays open when the label assignment is refused", () => {
    perform(() => manager.openEditModal(entry))
    toggleLabel()
    save()
    fire(CATALOG.ADD_SUCCESS, {})

    expect(isOpen()).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
    fire(LABEL.ASSIGNED, {
      entityType: "catalog",
      entityId: "other",
      labelIds: [7],
    })
    fire(LABEL.ERROR, { message: "errors:label.assignFailed" })

    expect(isOpen()).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
    expect(button("common:save").disabled).toBe(false)
    expect(labelButton()["aria-pressed"]).toBe(true)
  })

  const addWithLabel = (open = () => perform(() => manager.openAddModal())) => {
    open()
    perform(() => modalEditor.updateQuestion(0, choice("Winterschlaf?")))
    toggleLabel()
    save()

    const [{ clientRef }] = emitted(CATALOG.ADD)
    fire(CATALOG.ADD_SUCCESS, { id: "winterschlaf", clientRef })

    return clientRef as string
  }

  it("updates the stored entry when the label assignment is refused", () => {
    const clientRef = addWithLabel()
    fire(LABEL.ERROR, { message: "errors:label.assignFailed" })
    expect(isOpen()).toBe(true)

    perform(() =>
      find((props) => props.id === "catalog-tags").onChange({
        target: { value: "wald" },
      }),
    )
    save()

    expect(emitted(CATALOG.ADD)).toHaveLength(1)
    expect(emitted(CATALOG.ADD)[0].clientRef).toBe(clientRef)
    expect(emitted(CATALOG.UPDATE)).toEqual([
      expect.objectContaining({ id: "winterschlaf", tags: ["wald"] }),
    ])
  })

  it.each([false, true])(
    "lists the stored entry after a refused label assignment (initial list read failed: %s)",
    (readFailed) => {
      render(<ConfigCatalog />)
      fire(CATALOG.DATA, [])
      addWithLabel(() => click(byLabel("manager:catalog.addManual")))
      expect(emitted(LABEL.ASSIGN)).toEqual([
        { entityType: "catalog", entityId: "winterschlaf", labelIds: [7] },
      ])
      const stored = { ...entry, id: "winterschlaf", question: choice("Winterschlaf?") }
      const isStoredRow = (props: Record<string, unknown>) =>
        props["data-testid"] === "catalog-row-winterschlaf"
      const listRequests = emitted(CATALOG.LIST).length

      if (readFailed) {
        fire(CATALOG.ERROR, "errors:catalog.loadFailed")
        expect(findAll(isStoredRow)).toHaveLength(0)
      } else {
        fire(CATALOG.DATA, [stored])
      }
      fire(LABEL.ERROR, { message: "errors:label.assignFailed" })
      cancel()
      click(find((props) => "data-discard" in props))

      if (readFailed && emitted(CATALOG.LIST).length > listRequests) {
        fire(CATALOG.DATA, [stored])
      }
      expect(isOpen()).toBe(false)
      expect(findAll(isStoredRow)).toHaveLength(1)
    },
  )

  it("updates the stored entry when the connection drops during label assignment", () => {
    const clientRef = addWithLabel()
    setConnected(false, () => manager.setSearch("x"))
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:catalog.saveFailed")
    expect(isOpen()).toBe(true)
    expect(button("common:save").disabled).toBe(false)
    setConnected(true, () => manager.setSearch(""))
    expect(emitted(CATALOG.ADD)).toHaveLength(1)
    expect(emitted(CATALOG.ADD)[0].clientRef).toBe(clientRef)

    perform(() =>
      find((props) => props.id === "catalog-tags").onChange({
        target: { value: "wald" },
      }),
    )
    save()

    expect(emitted(CATALOG.ADD)).toHaveLength(1)
    expect(emitted(CATALOG.UPDATE)).toEqual([
      expect.objectContaining({ id: "winterschlaf", tags: ["wald"] }),
    ])
  })

  it.each(["add", "edit"])("replaces unconfirmed labels with an empty selection on %s retry", (mode) => {
    const entityId = mode === "add" ? "winterschlaf" : entry.id
    if (mode === "add") {
      addWithLabel()
    } else {
      perform(() => manager.openEditModal(entry))
      toggleLabel()
      save()
      fire(CATALOG.ADD_SUCCESS, {})
    }
    expect(emitted(LABEL.ASSIGN)).toEqual([
      { entityType: "catalog", entityId, labelIds: [7] },
    ])

    setConnected(false, () => manager.setSearch("x"))
    setConnected(true, () => manager.setSearch(""))
    toggleLabel()
    save()
    expect(emitted(CATALOG.UPDATE).at(-1)).toMatchObject({ id: entityId })
    fire(CATALOG.ADD_SUCCESS, {})

    expect(emitted(LABEL.ASSIGN)).toEqual([
      { entityType: "catalog", entityId, labelIds: [7] },
      { entityType: "catalog", entityId, labelIds: [] },
    ])
    expect(isOpen()).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
    fire(LABEL.ASSIGNED, { entityType: "catalog", entityId, labelIds: [] })
    expect(isOpen()).toBe(false)
    expect(toast.success).toHaveBeenCalledOnce()
  })

  it("adds a new entry after that dialog is closed", () => {
    const clientRef = addWithLabel()
    fire(LABEL.ERROR, { message: "errors:label.assignFailed" })

    cancel()
    click(find((props) => "data-discard" in props))
    expect(isOpen()).toBe(false)

    perform(() => manager.openAddModal())
    perform(() => modalEditor.updateQuestion(0, choice("Fuchs?")))
    save()

    expect(emitted(CATALOG.UPDATE)).toEqual([])
    expect(emitted(CATALOG.ADD)).toHaveLength(2)
    expect(emitted(CATALOG.ADD)[1].clientRef).not.toBe(clientRef)
  })
})

describe("deleting", () => {
  it("keeps the selection when a bulk delete cannot start", () => {
    fire(CATALOG.DATA, [entry, { ...entry, id: "fuchs" }])
    perform(() => manager.selection.toggleAll())
    setConnected(false, () => manager.setBulkDeleteOpen(true))

    perform(() => manager.handleBulkDelete())

    expect([...manager.selected].sort()).toEqual(["fuchs", "igel"])
    expect(manager.bulkDeleteOpen).toBe(true)
    expect(emitted(CATALOG.DELETE)).toEqual([])
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("errors:catalog.deleteFailed")
  })

  it("reports success only when the server confirms the entry", () => {
    fire(CATALOG.DATA, [entry])
    perform(() => manager.setPendingDelete({ id: "igel", question: "Igel?" }))
    perform(() => manager.handleDelete())

    // The late answer to another filter does not contain the entry either.
    perform(() => manager.setScope("global"))
    fire(CATALOG.DATA, [])
    fire(CATALOG.DATA, [], "other")
    expect(toast.success).not.toHaveBeenCalled()

    fire(CATALOG.DATA, [], "igel")
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:catalog.deleted",
    )
  })

  it("reports several deletions once all are confirmed", () => {
    fire(CATALOG.DATA, [entry, { ...entry, id: "fuchs" }])
    perform(() => manager.selection.toggleAll())
    perform(() => manager.handleBulkDelete())

    fire(CATALOG.DATA, [], "igel")
    expect(toast.success).not.toHaveBeenCalled()

    fire(CATALOG.DATA, [], "fuchs")
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:bulk.resultSucceeded 2",
    )
  })

  // Older servers refuse without an id.
  it.each([["igel"], []])("reports only the error when the server refuses (%s)", (...id) => {
    perform(() => manager.setPendingDelete({ id: "igel", question: "Igel?" }))
    perform(() => manager.handleDelete())

    fire(CATALOG.ERROR, "errors:catalog.deleteFailed", ...id)
    fire(CATALOG.DATA, [])

    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it("counts a refused deletion and a confirmed one in one message", () => {
    fire(CATALOG.DATA, [entry, { ...entry, id: "fuchs" }])
    perform(() => manager.selection.toggleAll())
    perform(() => manager.handleBulkDelete())

    expect(emitted(CATALOG.DELETE)).toEqual([{ id: "igel" }])
    fire(CATALOG.ERROR, "errors:catalog.notFound")
    expect(emitted(CATALOG.DELETE)).toEqual([{ id: "igel" }, { id: "fuchs" }])
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()

    fire(CATALOG.DATA, [], "fuchs")
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "manager:bulk.resultSucceeded 1 · manager:bulk.resultFailed 1 · errors:catalog.notFound",
    )
  })

  it("asks for the list again after the connection returns", () => {
    const lists = () => emitted(CATALOG.LIST).length
    const before = lists()

    setConnected(false, () => manager.setSearch("x"))
    expect(lists()).toBe(before)
    expect(toast.error).not.toHaveBeenCalled()

    setConnected(true, () => manager.setSearch(""))
    expect(lists()).toBe(before + 1)
  })
})

describe("entries the signed-in person may not change", () => {
  const locked = { ...entry, id: "welt", canEdit: false }

  it("M08 selects only permitted hits and drops revoked rights before confirmation", () => {
    fire(CATALOG.DATA, [entry, locked])
    perform(() => manager.setSearch("Igel"))
    perform(() => manager.selection.toggleAll())
    expect([...manager.selected]).toEqual(["igel"])
    perform(() => manager.setBulkDeleteOpen(true))
    fire(CATALOG.DATA, [{ ...entry, canEdit: false }, locked])
    expect(manager.selectionCount).toBe(0)
    expect(manager.bulkDeleteOpen).toBe(false)
    perform(() => manager.handleBulkDelete())
    expect(emitted(CATALOG.DELETE)).toEqual([])
  })

  it("clears the previous scope immediately and ignores late permissions", () => {
    fire(CATALOG.DATA, [entry], null, "all")
    perform(() => manager.selection.toggleAll())
    perform(() => manager.setScope("own"))
    expect(manager.entries).toEqual([])
    expect(manager.selectionCount).toBe(0)
    fire(CATALOG.DATA, [entry], null, "own")
    perform(() => manager.selection.toggleAll())
    fire(CATALOG.DATA, [], null, "all")
    expect(manager.filteredEntries).toEqual([entry])
    expect([...manager.selected]).toEqual(["igel"])
  })

  it("never sends an old delete or label assignment for an entry that disappeared", () => {
    fire(CATALOG.DATA, [entry])
    perform(() => manager.setPendingDelete({ id: entry.id, question: "Igel?" }))
    fire(CATALOG.DATA, [])
    perform(() => manager.handleDelete())
    perform(() => manager.handleLabelAssign(entry.id, [7]))
    expect(emitted(CATALOG.DELETE)).toEqual([])
    expect(emitted(LABEL.ASSIGN)).toEqual([])
  })

  it("stays out of the selection and cannot be edited or deleted", () => {
    fire(CATALOG.DATA, [entry, locked])
    perform(() => manager.selection.toggleAll())
    expect([...manager.selected]).toEqual(["igel"])

    perform(() => manager.handleBulkDelete())
    expect(emitted(CATALOG.DELETE)).toEqual([{ id: "igel" }])
    fire(CATALOG.DATA, [entry, locked], "igel")

    perform(() => manager.setPendingDelete({ id: "welt", question: "Welt?" }))
    perform(() => manager.handleDelete())
    expect(emitted(CATALOG.DELETE)).toEqual([{ id: "igel" }])

    perform(() => manager.openEditModal(locked))
    expect(manager.modalMode).toBe("view")
    expect(isOpen()).toBe(true)
    expect(find((props) => props["aria-disabled"] === true).disabled).toBe(true)
    expect(findAll((props) => props.children === "common:save")).toHaveLength(0)

    perform(() =>
      manager.startSave({
        entryId: "welt",
        question: entry.question,
        tags: [],
        labelIds: [],
        labelsChanged: false,
      }),
    )
    expect(emitted(CATALOG.UPDATE)).toEqual([])
    perform(() => manager.handleLabelAssign("welt", [7]))
    expect(emitted(LABEL.ASSIGN)).toEqual([])

    perform(() => manager.openEditModal(entry))
    expect(manager.modalMode).toBe("edit")
  })
})

describe("tags of an entry that can only be viewed", () => {
  it("can be reached by keyboard outside of any disabled control", () => {
    perform(() => manager.openEditModal({ ...entry, canEdit: false, tags: ["tiere", "winter"] }))

    const tags = find((props) => props.id === "catalog-tags")
    expect(tags.role).toBe("textbox")
    expect(tags["aria-readonly"]).toBe(true)
    expect(tags.tabIndex).toBe(0)
    expect(tags.children).toBe("tiere, winter")
    // The form itself stays locked.
    expect(find((props) => props["aria-disabled"] === true).disabled).toBe(true)

    for (const labelProps of [
      find((props) => props.id === "catalog-tags-label"),
      find((props) => props.children === "manager:labels.assignLabel"),
    ]) {
      expect(labelProps.className).toBe("block text-sm font-medium text-ink-muted")
    }

    const labelButton = byLabel("Bio")
    expect(labelButton).toBeDefined()
    const groups = findAll(({ children }) =>
      children?.[0]?.props?.id === "catalog-tags-label" ||
      children?.[0]?.props?.children === "manager:labels.assignLabel",
    )
    expect(groups).toHaveLength(2)
    for (const group of groups) expect(group.className).not.toContain("border-hairline")
  })
})

describe("visibility scope filter", () => {
  it("requests each scope from the server and keeps server entries and edit rights intact", () => {
    expect(emitted(CATALOG.LIST)).toEqual([{ scope: "all" }])

    perform(() => manager.setScope("own"))
    expect(emitted(CATALOG.LIST)).toEqual([{ scope: "all" }, { scope: "own" }])
    fire(CATALOG.DATA, [{ ...entry, id: "admin-own", canEdit: true }])
    expect(manager.filteredEntries.map((item) => item.id)).toEqual(["admin-own"])

    perform(() => manager.setScope("global"))
    expect(emitted(CATALOG.LIST)).toEqual([
      { scope: "all" },
      { scope: "own" },
      { scope: "global" },
    ])
    fire(CATALOG.DATA, [{ ...entry, id: "teacher-global", canEdit: false }])
    expect(manager.filteredEntries.map((item) => ({ id: item.id, canEdit: item.canEdit }))).toEqual([
      { id: "teacher-global", canEdit: false },
    ])
  })
})
