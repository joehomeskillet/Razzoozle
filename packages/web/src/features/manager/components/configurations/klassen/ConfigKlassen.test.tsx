import { EVENTS } from "@razzoozle/common/constants"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DateInput from "@razzoozle/web/components/DateInput"
import Input from "@razzoozle/web/components/Input"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import { SelectionBar } from "@razzoozle/web/components/manager/SelectionBar"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import { EmptyState, SearchField } from "@razzoozle/web/features/manager/components/console"
import ListRow from "@razzoozle/web/features/manager/components/console/ListRow"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import { Children, isValidElement, useEffect, type ComponentProps, type EffectCallback, type ElementType, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import toast from "react-hot-toast"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ConfigSchueler from "../schueler/ConfigSchueler"
import CreateStudentDialog from "../schueler/CreateStudentDialog"
import StudentList from "../schueler/StudentList"
import ClassList from "./ClassList"
import ConfigKlassen from "./ConfigKlassen"
import type { Student } from "./useClassManager"

interface RenderState {
  values: unknown[]
  index: number
  effects: Array<{ deps: readonly unknown[]; cleanup?: () => void }>
  pendingEffects: Array<() => void>
}

const mocks = vi.hoisted(() => ({
  state: undefined as RenderState | undefined,
  listeners: new Map<string, Set<(data: unknown, classId?: number) => void>>(),
  reconnect: vi.fn(),
  socket: {
    connected: true,
    emit: vi.fn(),
    on: vi.fn((event: string, handler: (data: unknown) => void) => {
      const listeners = mocks.listeners.get(event) ?? new Set()
      listeners.add(handler)
      mocks.listeners.set(event, listeners)
    }),
    off: vi.fn((event: string, handler: (data: unknown) => void) => {
      mocks.listeners.get(event)?.delete(handler)
    }),
  },
}))

// Vitest runs in Node. Keep state between SSR renders so the real component
// callbacks can be exercised without adding a DOM dependency.
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  return {
    ...react,
    useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: readonly unknown[]) {
      const state = mocks.state
      if (!state) return react.useCallback(callback, deps)
      const index = state.index++
      const previous = state.values[index] as { callback: T; deps: readonly unknown[] } | undefined
      if (previous && deps.every((dep, i) => Object.is(dep, previous.deps[i]))) {
        return previous.callback
      }
      state.values[index] = { callback, deps }
      return callback
    },
    useRef(initial: unknown) {
      const state = mocks.state
      if (!state) return react.useRef(initial)
      const index = state.index++
      state.values[index] ??= { current: initial }
      return state.values[index]
    },
    useEffect(effect: EffectCallback, deps: readonly unknown[] = []) {
      const state = mocks.state
      if (!state) return react.useEffect(effect, deps)
      const index = state.index++
      const previous = state.effects[index]
      if (!previous || deps.some((dep, i) => !Object.is(dep, previous.deps[i]))) {
        state.pendingEffects.push(() => {
          previous?.cleanup?.()
          state.effects[index] = { deps, cleanup: effect() || undefined }
        })
      }
    },
    useState<T>(initial: T | (() => T)) {
      const state = mocks.state
      if (!state) return react.useState(initial)
      const index = state.index++
      if (!(index in state.values)) {
        state.values[index] = typeof initial === "function" ? (initial as () => T)() : initial
      }
      return [
        state.values[index],
        (next: T | ((previous: T) => T)) => {
          state.values[index] = typeof next === "function"
            ? (next as (previous: T) => T)(state.values[index] as T)
            : next
        },
      ]
    },
  }
})

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: mocks.socket, isConnected: mocks.socket.connected, reconnect: mocks.reconnect }),
  useEvent: (event: string, handler: (data: unknown) => void) => {
    useEffect(() => {
      mocks.socket.on(event, handler)
      return () => { mocks.socket.off(event, handler) }
    }, [event, handler])
  },
}))
vi.mock("../labels/useLabelManager", () => ({ useLabelManager: () => ({ labels: [] }) }))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      key === "manager:schueler.deleteImpactNote" ? managerDe.schueler.deleteImpactNote
      : key === "manager:classes.studentCount" && options?.count !== undefined
        ? `${key}#${options.count}`
        : key,
  }),
}))
vi.mock("react-hot-toast", () => ({ default: { error: vi.fn(), success: vi.fn() } }))

const createState = (): RenderState => ({ values: [], index: 0, effects: [], pendingEffects: [] })

function renderComponent(state: RenderState, component: () => ReactNode) {
  let tree: ReactNode
  function Probe() {
    state.index = 0
    mocks.state = state
    try {
      tree = component()
    } finally {
      mocks.state = undefined
    }
    return null
  }
  renderToStaticMarkup(<Probe />)
  for (const effect of state.pendingEffects.splice(0)) effect()
  return tree
}

function findProps<T extends ElementType>(
  tree: ReactNode,
  type: T,
  match: (props: ComponentProps<T>) => boolean = () => true,
): ComponentProps<T> | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue
    if (child.type === type && match(child.props as ComponentProps<T>)) {
      return child.props as ComponentProps<T>
    }
    const nested = findProps(child.props.children, type, match)
    if (nested) return nested
  }
}

function propsOf<T extends ElementType>(
  tree: ReactNode,
  type: T,
  match?: (props: ComponentProps<T>) => boolean,
): ComponentProps<T> {
  const props = findProps(tree, type, match)
  if (!props) throw new Error("Expected component was not rendered")
  return props
}

const bulkAction = (tree: ReactNode, name: string) => propsOf(tree, SelectionBar).actions.find(({ key }) => key === name)!

const class5a = { id: 1, name: "5a", createdAt: "2026-01-01", studentCount: 1 }
const student = {
  id: 7,
  displayName: "Anna Maria Müller",
  firstName: "Anna Maria",
  lastName: "Müller",
  birthdate: "2014-05-06",
}

function receive(event: string, data: unknown, classId?: number) {
  const listeners = mocks.listeners.get(event)
  if (!listeners?.size) throw new Error(`No handler for ${event}`)
  for (const handler of listeners) handler(data, classId)
}

function mountClasses(state = createState()) {
  const render = () => renderComponent(state, ConfigKlassen)
  render()
  receive(EVENTS.CLASS.DATA, [class5a])
  return render
}

function submitDialog(dialog: ComponentProps<typeof DialogPanel>, action: string) {
  const form = propsOf(dialog.children, "form")
  expect(propsOf(form.children, Button, (p) => p.children === action).type).toBe("submit")
  form.onSubmit?.({ preventDefault() {} } as never)
}

function openStudent(render: ReturnType<typeof mountClasses>, data: Student) {
  const state = createState()
  const renderList = (page = render()) =>
    renderComponent(state, () => ClassList(propsOf(page, ClassList)))
  propsOf(renderList(), ListRow, (row) => row.title === "5a").actions?.find(
    (action) => action.label === "common:expand",
  )?.onClick()
  renderList()
  expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.GET_STUDENTS, 1)
  receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 1, students: [data] })
  const details = propsOf(renderList(), ListRow, (row) => row.title === "5a").details
  propsOf(details, ListRow, (row) => row.title === data.displayName).actions?.find(
    (action) => action.label === "manager:classes.editStudent",
  )?.onClick()
  const dialog = () => propsOf(render(), DialogPanel, (p) => p.titleId === "edit-student-dialog-title")
  expect(dialog().open).toBe(true)
  return dialog
}

describe("class management", () => {
  beforeEach(() => {
    mocks.listeners.clear()
    mocks.socket.emit.mockClear()
    mocks.socket.connected = true
    mocks.reconnect.mockClear()
    vi.useFakeTimers()
  })

  afterEach(() => { vi.useRealTimers() })

  it.each([false, true])("shows a list error and retries with cached classes: %s", (cached) => {
    const state = createState()
    const render = () => renderComponent(state, ConfigKlassen)
    render()
    if (cached) receive(EVENTS.CLASS.DATA, [class5a])

    vi.mocked(toast.error).mockClear()
    receive(EVENTS.CLASS.ERROR, "manager:classes.loadFailed")
    expect(toast.error).not.toHaveBeenCalled()
    const failed = render()
    expect(propsOf(failed, "p", (p) => p.role === "alert").children).toBe("manager:classes.loadFailed")
    expect(findProps(failed, ClassList)?.classes).toEqual(cached ? [class5a] : undefined)

    mocks.socket.emit.mockClear()
    propsOf(failed, Button, (p) => p.children === "common:offlinePage.retry").onClick?.({} as never)
    expect(mocks.socket.emit.mock.calls).toEqual([[EVENTS.CLASS.LIST]])

    receive(EVENTS.CLASS.DATA, [class5a])
    const recovered = render()
    expect(findProps(recovered, "p", (p) => p.role === "alert")).toBeUndefined()
    expect(propsOf(recovered, ClassList).classes.map((c) => c.id)).toEqual([class5a.id])
  })

  it("submits creating and renaming a class from the input form", () => {
    const render = mountClasses()
    propsOf(render(), ActionFooterCompact).actions.find((action) => action.key === "classes-create")?.onClick?.()
    const createDialog = () => propsOf(render(), DialogPanel, (p) => p.titleId === "create-class-dialog-title")
    expect(createDialog().open).toBe(true)
    propsOf(createDialog().children, Input).onChange?.({ target: { value: "6a" } } as never)
    submitDialog(createDialog(), "common:create")
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.CREATE, { name: "6a" })
    expect(createDialog().open).toBe(true)
    const waiting = JSON.stringify(createDialog().children)
    receive(EVENTS.CLASS.ERROR, "manager:classes.loadFailed")
    expect(JSON.stringify(createDialog().children)).toBe(waiting)
    receive(EVENTS.CLASS.CREATE_SUCCESS, { id: 2, name: "6a" })
    expect(createDialog().open).toBe(false)

    const page = render()
    propsOf(page, ClassList).onEditClass(class5a)
    const editDialog = () => propsOf(render(), DialogPanel, (p) => p.titleId === "edit-class-dialog-title")
    expect(editDialog().open).toBe(true)
    propsOf(editDialog().children, Input).onChange?.({ target: { value: "5b" } } as never)
    submitDialog(editDialog(), "common:save")
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.UPDATE, { id: 1, name: "5b" })
  })

  it("does not let an earlier request or a foreign error settle a reopened form", () => {
    const render = mountClasses()
    const openForm = () =>
      propsOf(render(), ActionFooterCompact).actions.find((action) => action.key === "classes-create")?.onClick?.()
    const dialog = () => propsOf(render(), DialogPanel, (p) => p.titleId === "create-class-dialog-title")
    const type = (name: string) =>
      propsOf(dialog().children, Input).onChange?.({ target: { value: name } } as never)
    const submit = () => propsOf(dialog().children, Button, (p) => p.children === "common:create")
    const created = () => mocks.socket.emit.mock.calls.filter(([event]) => event === EVENTS.CLASS.CREATE)

    openForm()
    type("6a")
    submitDialog(dialog(), "common:create")
    dialog().onOpenChange(false)
    openForm()
    type("7a")
    // One request at a time: the replies cannot be told apart.
    expect(submit().disabled).toBe(true)
    receive(EVENTS.CLASS.CREATE_SUCCESS, { id: 2, name: "6a" })
    expect(dialog().open).toBe(true)
    expect(submit().disabled).toBe(false)

    submitDialog(dialog(), "common:create")
    receive(EVENTS.CLASS.ERROR, "errors:class.deleteFailed")
    expect(submit().disabled).toBe(true)
    receive(EVENTS.CLASS.ERROR, "errors:class.createFailed")
    expect(submit().disabled).toBe(false)
    expect(dialog().open).toBe(true)
    expect(created()).toHaveLength(2)

    // No reply at all: unlock and reconnect.
    submitDialog(dialog(), "common:create")
    expect(submit().disabled).toBe(true)
    vi.advanceTimersByTime(9_999)
    expect(mocks.reconnect).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(mocks.reconnect).toHaveBeenCalledTimes(1)
    expect(submit().disabled).toBe(false)
  })

  it.each([false, true])("reconnects on tab exit only if the create is unanswered (answered: %s)", (answered) => {
    const state = createState()
    const render = mountClasses(state)
    propsOf(render(), ActionFooterCompact).actions.find((action) => action.key === "classes-create")?.onClick?.()
    const dialog = () => propsOf(render(), DialogPanel, (p) => p.titleId === "create-class-dialog-title")
    propsOf(dialog().children, Input).onChange?.({ target: { value: "6a" } } as never)
    submitDialog(dialog(), "common:create")
    render()
    if (answered) receive(EVENTS.CLASS.CREATE_SUCCESS, { id: 2, name: "6a" })

    for (const effect of state.effects) effect?.cleanup?.()
    vi.advanceTimersByTime(10_000)
    expect(mocks.reconnect).toHaveBeenCalledTimes(answered ? 0 : 1)
  })

  it("keeps the next student form open when a cancelled create is answered", () => {
    const state = createState()
    const render = () => renderComponent(state, ConfigSchueler)
    const dialog = () => propsOf(render(), CreateStudentDialog)
    const openForm = () =>
      propsOf(render(), ActionFooterCompact).actions.find((action) => action.key === "schueler-create")?.onClick?.()
    const creates = () => mocks.socket.emit.mock.calls
      .filter(([event]) => event === EVENTS.CLASS.CREATE_STUDENT)
      .map(([, payload]) => payload.firstName)
    const answer = (id: number, firstName: string) =>
      receive(EVENTS.CLASS.STUDENT_CREATED, {
        id, displayName: firstName, firstName, lastName: null, birthdate: null,
        pin: "", labels: [], classes: [],
      })

    openForm()
    dialog().onCreate("Ada")
    dialog().onClose()
    openForm()
    dialog().onCreate("Lin")
    expect(dialog().saving).toBe(true)
    expect(creates()).toEqual(["Ada"])

    answer(1, "Ada")
    expect(dialog().open).toBe(true)
    expect(dialog().saving).toBe(false)
    dialog().onCreate("Lin")
    answer(2, "Lin")
    expect(dialog().open).toBe(false)

    openForm()
    dialog().onCreate("Eva")
    dialog().onClose()
    openForm()
    dialog().onCreate("Noa")
    expect(creates()).toEqual(["Ada", "Lin", "Eva"])
    receive(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")
    expect(dialog().saving).toBe(false)
    expect(dialog().open).toBe(true)
    dialog().onCreate("Noa")
    expect(dialog().saving).toBe(true)
    receive(EVENTS.CLASS.ERROR, "errors:class.createStudentFailed")
    expect(dialog().saving).toBe(false)
    expect(creates()).toEqual(["Ada", "Lin", "Eva", "Noa"])
    expect(dialog().open).toBe(true)
  })

  it("requests an updated list after a rename succeeds", () => {
    const render = mountClasses()
    receive(EVENTS.CLASS.UPDATE_SUCCESS, {})
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.LIST)
    receive(EVENTS.CLASS.DATA, [{ ...class5a, name: "6a" }])
    expect(propsOf(render(), ClassList).classes[0]?.name).toBe("6a")
  })

  it.each(["search", "status"])("keeps both filters available with no %s matches", (filter) => {
    const render = mountClasses()
    const statusPill = (key: string) => propsOf(render(), FilterPill,
      (props) => props.children === `manager:classes.filter${key}`)
    if (filter === "search") {
      propsOf(render(), SearchField).onChange("xyz")
    } else {
      statusPill("Inactive").onClick()
    }

    const page = render()
    expect(propsOf(page, SearchField).value).toBe(filter === "search" ? "xyz" : "")
    expect(statusPill("Inactive").active).toBe(filter === "status")
    const list = createState()
    const empty = propsOf(renderComponent(list, () => ClassList(propsOf(page, ClassList))), EmptyState)
    expect(empty.headline).toBe("manager:classes.noResults")
    empty.action?.onClick()
    expect(propsOf(render(), SearchField).value).toBe("")
    expect(statusPill("All").active).toBe(true)
    expect(propsOf(render(), ClassList).classes.map((c) => c.name)).toEqual(["5a"])
  })

  it("keeps the known count and a loading row until the roster arrives", () => {
    const render = mountClasses()
    receive(EVENTS.CLASS.DATA, [{ id: 1, name: "5a", createdAt: "2026-01-01", studentCount: 3 }])
    const state = createState()
    const renderList = (page = render()) =>
      renderComponent(state, () => ClassList(propsOf(page, ClassList)))
    const row = () => propsOf(renderList(), ListRow, (entry) => entry.title === "5a")

    row().actions?.find((action) => action.label === "common:expand")?.onClick()
    const meta = renderToStaticMarkup(row().meta)
    const loading = renderToStaticMarkup(row().details)
    expect(meta).toContain("manager:classes.studentCount#3")
    expect(meta).not.toContain("manager:classes.studentCount#0")
    expect(loading).toContain("common:loading")
    expect(loading).not.toContain("manager:classes.noStudents")

    receive(EVENTS.CLASS.ERROR, "errors:class.studentsFailed")
    const failed = renderToStaticMarkup(row().details)
    expect(failed).toContain("errors:class.studentsFailed")
    expect(failed).toContain("common:offlinePage.retry")
    expect(failed).not.toContain("manager:classes.noStudents")

    mocks.socket.emit.mockClear()
    propsOf(row().details, Button, (button) => button.children === "common:offlinePage.retry").onClick?.({} as never)
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.GET_STUDENTS, 1)
    expect(renderToStaticMarkup(row().details)).toContain("common:loading")
  })

  it("reloads a cached roster only when its count changes and the class is open", () => {
    const render = mountClasses()
    const state = createState()
    const row = (page = render()) =>
      propsOf(renderComponent(state, () => ClassList(propsOf(page, ClassList))), ListRow)
    const empty = { ...class5a, studentCount: 0 }
    receive(EVENTS.CLASS.DATA, [empty])
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 1, students: [] })
    mocks.socket.emit.mockClear()
    receive(EVENTS.CLASS.DATA, [class5a])
    expect(renderToStaticMarkup(row().meta)).toContain("manager:classes.studentCount#1")
    expect(mocks.socket.emit).not.toHaveBeenCalledWith(EVENTS.CLASS.GET_STUDENTS, 1)
    row().actions?.find((a) => a.label === "common:expand")?.onClick()
    expect(renderToStaticMarkup(row().details)).toContain("common:loading")
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.GET_STUDENTS, 1)

    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 1, students: [student] })
    receive(EVENTS.CLASS.DATA, [class5a])
    expect(propsOf(row().details, ListRow).title).toBe(student.displayName)
    mocks.socket.emit.mockClear()
    receive(EVENTS.CLASS.DATA, [empty])
    expect(renderToStaticMarkup(row().meta)).toContain("manager:classes.studentCount#0")
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.GET_STUDENTS, 1)
  })

  it("loads the names again when an older reply does not fit the new member count", () => {
    const render = mountClasses()
    const state = createState()
    const row = (page = render()) =>
      propsOf(renderComponent(state, () => ClassList(propsOf(page, ClassList))), ListRow)
    const requests = () => mocks.socket.emit.mock.calls.filter(([event]) => event === EVENTS.CLASS.GET_STUDENTS)
    row().actions?.find((a) => a.label === "common:expand")?.onClick()
    row()
    expect(requests()).toHaveLength(1)

    // The names were already on their way when the list reported a second member.
    receive(EVENTS.CLASS.DATA, [{ ...class5a, studentCount: 2 }])
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 1, students: [student] })
    row()
    expect(requests()).toHaveLength(2)
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 1, students: [student, { ...student, id: 8 }] })
    expect(renderToStaticMarkup(row().meta)).toContain("manager:classes.studentCount#2")
    expect(requests()).toHaveLength(2)

    // The names can also be newer than the count. That must not repeat forever.
    receive(EVENTS.CLASS.DATA, [class5a])
    row()
    expect(requests()).toHaveLength(3)
    for (let reply = 0; reply < 3; reply += 1) {
      receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 1, students: [student, { ...student, id: 8 }] })
      row()
    }
    expect(requests()).toHaveLength(4)
  })

  it("attributes a delayed roster error to the requested class", () => {
    const render = mountClasses()
    receive(EVENTS.CLASS.DATA, [class5a, { ...class5a, id: 2, name: "6a" }])
    const list = () => propsOf(render(), ClassList)
    list().onFetchStudents?.(1)
    list().onFetchStudents?.(2)
    receive(EVENTS.CLASS.ERROR, "errors:class.studentsFailed", 1)
    expect(list().classes.map((c) => c.studentsError)).toEqual([true, false])
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 2, students: [student] })
    expect(list().classes[1].students).toEqual([student])
  })

  it("fetches the whole roster after moving a student into a class that failed to load", () => {
    const render = mountClasses()
    const state = createState()
    const row = (page = render()) =>
      propsOf(renderComponent(state, () => ClassList(propsOf(page, ClassList))), ListRow)
    const toggle = (label: string) => row().actions?.find((a) => a.label === label)?.onClick()
    toggle("common:expand")
    row()
    receive(EVENTS.CLASS.ERROR, "errors:class.studentsFailed", 1)
    receive(EVENTS.CLASS.STUDENT_MOVED, { studentId: student.id, classId: 1, joinedAt: class5a.createdAt })
    expect(renderToStaticMarkup(row().meta)).toContain("manager:classes.studentCount#2")
    toggle("common:collapse")
    mocks.socket.emit.mockClear()
    toggle("common:expand")
    row()
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.GET_STUDENTS, 1)
    expect(renderToStaticMarkup(row().details)).toContain("common:loading")
  })

  it("marks only inactive members in the expanded class and counts everyone", () => {
    const render = mountClasses()
    const state = createState()
    const row = (page = render()) =>
      propsOf(renderComponent(state, () => ClassList(propsOf(page, ClassList))), ListRow)
    row().actions?.find((a) => a.label === "common:expand")?.onClick()
    receive(EVENTS.CLASS.STUDENTS_DATA, {
      classId: 1,
      students: [student, { id: 8, displayName: "Kim", active: false }],
    })
    const { details, meta } = row()
    expect(renderToStaticMarkup(propsOf(details, ListRow, (s) => s.title === "Kim").meta))
      .toContain("manager:schueler.statusInactive")
    expect(propsOf(details, ListRow, (s) => s.title === student.displayName).meta).toBeFalsy()
    expect(renderToStaticMarkup(meta)).toContain("manager:classes.studentCount#2")
    expect(managerDe.classes.studentCount_other).toContain("Mitglieder")
  })

  it("removes a student from this class only", () => {
    const render = mountClasses()
    const class6a = { id: 2, name: "6a", createdAt: "2026-01-01", studentCount: 1 }
    receive(EVENTS.CLASS.DATA, [class5a, class6a])
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 2, students: [student] })

    const state = createState()
    const renderList = (page = render()) =>
      renderComponent(state, () => ClassList(propsOf(page, ClassList)))
    propsOf(renderList(), ListRow, (row) => row.title === "5a").actions?.find(
      (action) => action.label === "common:expand",
    )?.onClick()
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 1, students: [student] })
    const details = propsOf(renderList(), ListRow, (row) => row.title === "5a").details
    propsOf(details, ListRow, (row) => row.title === student.displayName).actions?.find(
      (action) => action.label === "manager:classes.deleteStudent",
    )?.onClick()

    const dialog = () => propsOf(render(), AlertDialog, (p) => p.title === "manager:classes.deleteStudentTitle")
    expect(dialog().open).toBe(true)
    expect(dialog().confirmLabel).toBe("manager:classes.removeStudent")
    mocks.socket.emit.mockClear()
    dialog().onConfirm()
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.REMOVE_FROM_CLASS, {
      studentId: student.id,
      classId: class5a.id,
    })
    expect(mocks.socket.emit.mock.calls.map(([event]) => event)).not.toContain(
      EVENTS.CLASS.REMOVE_STUDENT,
    )

    receive(EVENTS.CLASS.REMOVED_FROM_CLASS, {
      studentId: student.id,
      classId: class5a.id,
      studentDeleted: false,
    })
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.LIST_ALL_STUDENTS)
    const classes = propsOf(render(), ClassList).classes
    expect(classes.find((entry) => entry.id === class5a.id)?.students).toEqual([])
    expect(classes.find((entry) => entry.id === class6a.id)?.students?.map((entry) => entry.id)).toEqual([student.id])
  })

  it("opens a roster entry with the stored names and birthdate", () => {
    const render = mountClasses()
    const dialog = openStudent(render, student)()
    expect(propsOf(dialog.children, Input, (p) => p.placeholder === "manager:schueler.firstNamePlaceholder").value).toBe("Anna Maria")
    expect(propsOf(dialog.children, Input, (p) => p.placeholder === "manager:schueler.lastNamePlaceholder").value).toBe("Müller")
    expect(propsOf(dialog.children, DateInput).value).toBe(student.birthdate)
    submitDialog(dialog, "common:save")
    expect(mocks.socket.emit).not.toHaveBeenCalledWith(EVENTS.CLASS.UPDATE_STUDENT, expect.anything())
    receive(EVENTS.CLASS.STUDENT_UPDATED, {
      id: 7, displayName: student.displayName, firstName: "Anna Maria", lastName: "Müller",
    })
    expect(propsOf(render(), ClassList).classes[0]?.students?.[0]?.birthdate).toBe(student.birthdate)
  })

  it.each([null, student.birthdate])("sends only a changed first name with an initial birthdate of %s", (birthdate) => {
    const render = mountClasses()
    const dialog = openStudent(render, { ...student, birthdate, lastName: null })
    receive(EVENTS.CLASS.STUDENT_UPDATED, { ...student, lastName: "Meier", birthdate: "2014-06-07" })
    propsOf(dialog().children, Input, (p) => p.placeholder === "manager:schueler.firstNamePlaceholder")
      .onChange?.({ target: { value: " Anna " } } as never)
    submitDialog(dialog(), "common:save")
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.UPDATE_STUDENT, {
      id: 7, firstName: "Anna",
    })
  })

  it("sends only a changed surname for a student with a legacy display name", () => {
    const render = mountClasses()
    const dialog = openStudent(render, { id: 7, displayName: "Anna Müller" })
    propsOf(dialog().children, Input, (p) => p.placeholder === "manager:schueler.lastNamePlaceholder")
      .onChange?.({ target: { value: "Meier" } } as never)
    submitDialog(dialog(), "common:save")
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.UPDATE_STUDENT, { id: 7, lastName: "Meier" })
  })

  it("sends explicit clears for a surname and a stored birthdate", () => {
    const render = mountClasses()
    const entry = { ...student, firstName: "Anna", displayName: "Anna Müller" }
    const dialog = openStudent(render, entry)
    propsOf(dialog().children, Input, (p) => p.placeholder === "manager:schueler.lastNamePlaceholder")
      .onChange?.({ target: { value: "" } } as never)
    propsOf(dialog().children, DateInput).onChange?.({ target: { value: "" } } as never)
    submitDialog(dialog(), "common:save")
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.UPDATE_STUDENT, {
      id: 7, lastName: "", birthdate: null,
    })
    receive(EVENTS.CLASS.STUDENT_UPDATED, {
      id: 7, displayName: "Anna", firstName: "Anna", lastName: null, birthdate: null,
    })
    expect(propsOf(render(), ClassList).classes[0]?.students?.[0]?.birthdate).toBeNull()
  })

  it("sets a birthdate without resending the names", () => {
    const render = mountClasses()
    const dialog = openStudent(render, { ...student, birthdate: null })
    propsOf(dialog().children, DateInput).onChange?.({ target: { value: student.birthdate } } as never)
    submitDialog(dialog(), "common:save")
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.UPDATE_STUDENT, { id: 7, birthdate: student.birthdate })
  })

  it("closes the student form only once the server has saved the change", () => {
    const render = mountClasses()
    const dialog = openStudent(render, student)
    const first = () => propsOf(dialog().children, Input, (p) => p.placeholder === "manager:schueler.firstNamePlaceholder")
    const save = () => propsOf(dialog().children, Button, (p) => p.children === "common:save")
    const sent = () => mocks.socket.emit.mock.calls.filter(([event]) => event === EVENTS.CLASS.UPDATE_STUDENT)

    first().onChange?.({ target: { value: "Elif Maria" } } as never)
    submitDialog(dialog(), "common:save")
    expect(dialog().open).toBe(true)
    expect(save().disabled).toBe(true)
    expect(first().disabled).toBe(true)
    submitDialog(dialog(), "common:save")
    expect(sent()).toHaveLength(1)

    // Another action's error and another student's change answer nothing.
    receive(EVENTS.CLASS.ERROR, "errors:class.deleteFailed")
    receive(EVENTS.CLASS.STUDENT_UPDATED, { id: 8, displayName: "Kim" })
    expect(save().disabled).toBe(true)

    receive(EVENTS.CLASS.ERROR, "errors:class.updateStudentFailed")
    expect(toast.error).toHaveBeenLastCalledWith("errors:class.updateStudentFailed")
    expect(dialog().open).toBe(true)
    expect(first().value).toBe("Elif Maria")
    expect(save().disabled).toBe(false)

    submitDialog(dialog(), "common:save")
    // Rendering arms the timeout in this harness.
    expect(save().disabled).toBe(true)
    vi.advanceTimersByTime(10_000)
    expect(toast.error).toHaveBeenLastCalledWith("errors:connection.timeout")
    expect(dialog().open).toBe(true)
    expect(first().value).toBe("Elif Maria")
    expect(save().disabled).toBe(false)

    submitDialog(dialog(), "common:save")
    receive(EVENTS.CLASS.STUDENT_UPDATED, { ...student, firstName: "Elif Maria", displayName: "Elif Maria Müller" })
    expect(dialog().open).toBe(false)
    expect(sent()).toHaveLength(3)
  })

  it("finds a person in a class that was never expanded", () => {
    const render = mountClasses()
    const class6a = { ...class5a, id: 2, name: "6a" }
    receive(EVENTS.CLASS.DATA, [class5a, class6a])
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [{ ...student, classes: [class6a] }] })
    const found = (query: string) => {
      propsOf(render(), SearchField).onChange(query)
      return propsOf(render(), ClassList).classes.map((c) => c.name)
    }

    expect(found("anna")).toEqual(["6a"])
    expect(mocks.socket.emit).not.toHaveBeenCalledWith(EVENTS.CLASS.GET_STUDENTS, expect.anything())

    // Added to a class whose names are not loaded.
    receive(EVENTS.CLASS.STUDENT_MOVED, { studentId: student.id, classId: 1, joinedAt: class5a.createdAt })
    expect(found("anna")).toEqual(["5a", "6a"])

    // A loaded roster is newer than the list of everyone.
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 2, students: [] })
    expect(found("anna")).toEqual(["5a"])
  })

  it("searches classes and people by words, without accents, also both together", () => {
    const render = mountClasses()
    const zurich = { ...class5a, id: 2, name: "6a Zürich" }
    receive(EVENTS.CLASS.DATA, [class5a, zurich])
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [{ ...student, displayName: "Chloé", classes: [zurich] }] })
    const found = (query: string) => {
      propsOf(render(), SearchField).onChange(query)
      return propsOf(render(), ClassList).classes.map((c) => c.name)
    }
    const check = () => {
      expect(found("zurich ")).toEqual(["6a Zürich"])
      expect(found("chloe ")).toEqual(["6a Zürich"])
      expect(found("6a chloe")).toEqual(["6a Zürich"])
      expect(found("5a chloe")).toEqual([])
      expect(found("  ")).toEqual(["5a", "6a Zürich"])
    }

    check()
    // The same once the names of the class are loaded.
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 2, students: [{ ...student, displayName: "Chloé" }] })
    check()
  })

  it("uses the latest birthdate when adding an existing student to another class", () => {
    const render = mountClasses()
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 1, students: [] })
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [{ ...student, classes: [] }] })
    render()
    receive(EVENTS.CLASS.STUDENT_MOVED, { studentId: 7, classId: 1, joinedAt: class5a.createdAt })
    expect(propsOf(render(), ClassList).classes[0]?.students?.[0]?.birthdate).toBe(student.birthdate)

    const updated = { ...student, birthdate: "2014-06-07" }
    receive(EVENTS.CLASS.STUDENT_UPDATED, updated)
    receive(EVENTS.CLASS.DATA, [class5a, { ...class5a, id: 2, name: "6a" }])
    receive(EVENTS.CLASS.STUDENTS_DATA, { classId: 2, students: [] })
    render()
    receive(EVENTS.CLASS.STUDENT_MOVED, { studentId: 7, classId: 2, joinedAt: class5a.createdAt })
    expect(propsOf(render(), ClassList).classes[1]?.students?.[0]?.birthdate).toBe(updated.birthdate)
  })

  it("keeps classes selected that a search or the status hides, and counts them before deleting", () => {
    const render = mountClasses()
    receive(EVENTS.CLASS.DATA, [class5a, { ...class5a, id: 2, name: "6b", studentCount: 4, active: false }])
    propsOf(render(), SelectionBar).onToggleAll()
    const selected = () => { render(); return propsOf(render(), SelectionBar).selectedCount }
    propsOf(render(), SearchField).onChange("5a")
    expect(selected()).toBe(2)
    propsOf(render(), SearchField).onChange("")
    propsOf(render(), FilterPill, (p) => p.children === "manager:classes.filterActive").onClick()
    expect(selected()).toBe(2)

    bulkAction(render(), "delete").onClick()
    const dialog = propsOf(render(), AlertDialog, (p) => p.title === "manager:classes.bulkConfirmTitleDelete")
    expect(renderToStaticMarkup(<>{dialog.description}</>)).toContain("5a, 6b")
    dialog.onConfirm()
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.BULK_DELETE, { ids: [1, 2] })
  })

  it("keeps students selected that a search hides, and names them before deleting", () => {
    const state = createState()
    const render = () => renderComponent(state, ConfigSchueler)
    render()
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [{ ...student, classes: [] }, { id: 8, displayName: "Ben Kunz", firstName: "Ben", lastName: "Kunz", classes: [] }],
    })
    propsOf(render(), SelectionBar).onToggleAll()
    propsOf(render(), SearchField).onChange("Ben")
    render()
    expect(propsOf(render(), StudentList).students).toHaveLength(1)
    expect(propsOf(render(), SelectionBar).selectedCount).toBe(2)

    bulkAction(render(), "delete").onClick()
    const dialog = propsOf(render(), AlertDialog, (p) => p.title === "manager:schueler.bulkConfirmTitleDelete")
    expect(dialog.description).toContain("Anna Maria Müller")
    expect(dialog.description).toContain("Ben Kunz")
  })

  it("allows retrying a failed bulk deletion with the same selection", () => {
    const render = mountClasses()
    propsOf(render(), ClassList).onToggleSelect?.(1)
    const openConfirmation = () => bulkAction(render(), "delete").onClick()
    const confirmation = () => propsOf(render(), AlertDialog, (p) => p.title === "manager:classes.bulkConfirmTitleDelete")
    openConfirmation()
    expect(confirmation().open).toBe(true)
    confirmation().onConfirm()
    openConfirmation()
    expect(confirmation().confirmDisabled).toBe(true)
    receive(EVENTS.CLASS.ERROR, "errors:class.updateStudentFailed")
    expect(confirmation().confirmDisabled).toBe(true)
    receive(EVENTS.CLASS.ERROR, "errors:class.deleteFailed")
    expect(confirmation().confirmDisabled).toBe(false)
    expect(propsOf(render(), ClassList).selectedIds).toEqual(new Set([1]))
    confirmation().onConfirm()
    expect(mocks.socket.emit.mock.calls.filter(([event]) => event === EVENTS.CLASS.BULK_DELETE))
      .toEqual([[EVENTS.CLASS.BULK_DELETE, { ids: [1] }], [EVENTS.CLASS.BULK_DELETE, { ids: [1] }]])
  })

  it.each(["disconnect", "timeout"])("unlocks a bulk deletion after %s and reloads the list with the selection intact", (failure) => {
    const render = mountClasses()
    propsOf(render(), ClassList).onToggleSelect?.(1)
    const openConfirmation = () => bulkAction(render(), "delete").onClick()
    const confirmation = () => propsOf(render(), AlertDialog, (p) => p.title === "manager:classes.bulkConfirmTitleDelete")
    openConfirmation()
    confirmation().onConfirm()
    openConfirmation()
    expect(confirmation().confirmDisabled).toBe(true)

    if (failure === "timeout") {
      vi.advanceTimersByTime(8_000)
      expect(mocks.reconnect).toHaveBeenCalledTimes(1)
    }
    mocks.socket.connected = false
    receive("disconnect", "transport close")
    expect(confirmation().confirmDisabled).toBe(true)
    mocks.socket.emit.mockClear()
    confirmation().onConfirm()
    expect(mocks.socket.emit).not.toHaveBeenCalled()
    mocks.socket.emit.mockClear()
    mocks.socket.connected = true

    expect(confirmation().confirmDisabled).toBe(false)
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.LIST)
    receive(EVENTS.CLASS.DATA, [class5a])
    expect(propsOf(render(), ClassList).selectedIds).toEqual(new Set([1]))
    confirmation().onConfirm()
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.BULK_DELETE, { ids: [1] })
  })

  it.each(["single", "bulk"])("explains what is lost on %s student deletion", (mode) => {
    const state = createState()
    const render = () => renderComponent(state, ConfigSchueler)
    render()
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [{ ...student, classes: [] }] })
    const list = propsOf(render(), StudentList)
    if (mode === "single") {
      list.onDelete(student)
    } else {
      list.onToggleSelect?.(student.id)
      bulkAction(render(), "delete").onClick()
    }
    const description = renderToStaticMarkup(propsOf(render(), AlertDialog, (p) => p.open === true).description)
    expect(description).toContain("Auftragsversuche")
    expect(description).toContain("Spielresultate bleiben")
  })

  it.each(["disconnect", "timeout", "class:error"])("recovers a student bulk deletion after %s", (failure) => {
    const state = createState()
    const render = () => renderComponent(state, ConfigSchueler)
    const data = { students: [{ ...student, classes: [] }] }
    render()
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, data)
    propsOf(render(), StudentList).onToggleSelect?.(student.id)
    const deleteButton = () => bulkAction(render(), "delete")
    const confirmation = () => propsOf(render(), AlertDialog, (p) => p.title === "manager:schueler.bulkConfirmTitleDelete")
    deleteButton().onClick()
    expect(confirmation().open).toBe(true)
    confirmation().onConfirm()
    expect(deleteButton().disabled).toBe(true)
    mocks.socket.emit.mockClear()

    if (failure === "class:error") {
      receive(EVENTS.CLASS.ERROR, "errors:class.updateStudentFailed")
      expect(deleteButton().disabled).toBe(true)
      receive(EVENTS.CLASS.ERROR, "errors:class.removeStudentFailed")
    } else {
      if (failure === "timeout") {
        vi.advanceTimersByTime(8_000)
        expect(mocks.reconnect).toHaveBeenCalledTimes(1)
      }
      mocks.socket.connected = false
      receive("disconnect", "transport close")
      expect(deleteButton().disabled).toBe(true)
      confirmation().onConfirm()
      expect(mocks.socket.emit).not.toHaveBeenCalled()
      mocks.socket.connected = true
    }

    expect(deleteButton().disabled).toBe(false)
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.LIST_ALL_STUDENTS)
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, data)
    expect(propsOf(render(), StudentList).selectedIds).toEqual(new Set([student.id]))
    deleteButton().onClick()
    confirmation().onConfirm()
    expect(mocks.socket.emit).toHaveBeenCalledWith(EVENTS.CLASS.BULK_DELETE_STUDENT, { studentIds: [student.id] })
    receive(EVENTS.CLASS.BULK_STUDENT_DELETED, { succeeded: [student.id], failed: [] })
    expect(propsOf(render(), StudentList).selectedIds).toEqual(new Set())
  })

  it("locks the assignment button while there is no active class", () => {
    const state = createState()
    const render = () => renderComponent(state, ConfigSchueler)
    render()
    receive(EVENTS.CLASS.DATA, [{ ...class5a, active: false }])
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, { students: [{ ...student, classes: [] }] })
    propsOf(render(), StudentList).onToggleSelect?.(student.id)
    expect(bulkAction(render(), "assign").disabled).toBe(true)
  })

  it("keeps selected students when one of several class assignments is rejected", () => {
    const state = createState()
    const render = () => renderComponent(state, ConfigSchueler)
    const class6a = { ...class5a, id: 2, name: "6a" }
    render()
    receive(EVENTS.CLASS.DATA, [class5a, class6a])
    receive(EVENTS.CLASS.ALL_STUDENTS_DATA, {
      students: [{ ...student, classes: [class5a, class6a] }],
    })
    propsOf(render(), StudentList).onToggleSelect?.(student.id)
    expect(findProps(render(), Button, (p) => p.children === "manager:schueler.addToClass")).toBeUndefined()
    bulkAction(render(), "assign").onClick()
    const assign = () => propsOf(render(), Button, (p) => p.children === "common:add")
    expect(assign().disabled).toBe(false)
    assign().onClick?.({} as never)
    expect(mocks.socket.emit.mock.calls.filter(([event]) => event === EVENTS.CLASS.BULK_ASSIGN_STUDENT))
      .toEqual([class5a, class6a].map(({ id }) => [EVENTS.CLASS.BULK_ASSIGN_STUDENT, { studentIds: [student.id], classId: id }]))

    receive(EVENTS.CLASS.ERROR, "errors:class.moveStudentFailed")
    expect(assign().disabled).toBe(true)
    receive(EVENTS.CLASS.BULK_STUDENT_ASSIGNED, { succeeded: [], skipped: [], failed: [] })
    expect(assign().disabled).toBe(false)
    expect(propsOf(render(), StudentList).selectedIds).toEqual(new Set([student.id]))
  })
})
