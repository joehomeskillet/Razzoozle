import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { v7 as uuid } from "uuid"
import { matchesWords } from "@razzoozle/web/utils/searchWords"

export interface StudentClassRef {
  id: number
  name: string
  // Present on the wire since WP-E1 (class:list carries `active`); optional
  // because older payloads may omit it. `active !== false` counts as active.
  active?: boolean
}

export interface SchuelerStudent {
  id: number
  displayName: string
  firstName?: string | null
  lastName?: string | null
  classes: StudentClassRef[]
  // ADDENDUM (birthdate): optional, only present once the parallel contract
  // WP lands the field on the wire. Structurally optional so this hook
  // compiles cleanly against today's contract and picks the value up for
  // free the moment the server starts sending it.
  birthdate?: string | null
  // ADDENDUM (active): student active/inactive status (WP-F1, migration
  // 022). Optional exactly like `birthdate` — the field lands on the wire
  // with the parallel backend WP; `active !== false` counts as active.
  active?: boolean
}

export interface StudentName {
  firstName: string
  lastName: string
}

export interface PinView {
  studentId: number
  pin: string
  labels: string[]
  // ADDENDUM (symbols): optional grapheme-safe array of the 4 emoji, index
  // -aligned with `labels`. Some emoji in the set are multi-codepoint (base
  // + U+FE0F variation selector), so `pin` alone can't be split reliably on
  // the client — only present once the parallel Rust WP lands it on the
  // wire. Structurally optional so this hook compiles cleanly either way.
  symbols?: string[]
  studentName?: string
}

/** Compose display name from firstName/lastName with displayName fallback. */
export const getComposedStudentName = (student: {
  displayName: string
  firstName?: string | null
  lastName?: string | null
}): string => {
  if (student.firstName) {
    return student.lastName
      ? `${student.firstName} ${student.lastName}`
      : student.firstName
  }
  return student.displayName
}

// ADDENDUM (birthdate) — widened locally so we never need `as`/`any` casts;
// an object with all of a narrower contract type's required fields plus an
// extra OPTIONAL field is structurally assignable both ways, so this stays
// compatible whether or not the server already sends birthdate.
// ADDENDUM (N2): dual-payload pattern sends computed displayName alongside
// firstName/lastName so the wire works with both today's contract (uses displayName)
// and future v3 (server prefers firstName/lastName, falls back to displayName).
interface CreateStudentPayload {
  displayName: string
  firstName?: string
  lastName?: string
  classIds?: number[]
  birthdate?: string
}

interface UseSchuelerManagerOptions {
  /** Called after a bulk op settles (success or partial failure ack). Pattern E5. */
  onBulkSettled?: () => void
  onCreateSucceeded?: () => void
}

const BULK_TIMEOUT_MS = 8_000
const CREATE_TIMEOUT_MS = 10_000
const LOAD_TIMEOUT_MS = 10_000

// Create replies carry no request id. These errors settle the one pending create.
const CREATE_STUDENT_FAILURES = new Set([
  "errors:class.createStudentFailed",
  "errors:class.invalidName",
  "errors:class.invalidBirthdate",
  "errors:class.birthdateInFuture",
  "errors:class.classNotOwned",
  "errors:class.unauthorized",
])

type PendingCreate = {
  key: string
  /** The content that was sent. Key of its entry in `unconfirmedCreates`. */
  content: string
  generation: number
  order: number
  timeout: ReturnType<typeof setTimeout>
  dismissed?: boolean
  /** Set for a name from a list: gets the new id, or null when it was not confirmed. */
  onSettled?: (id: number | null) => void
}

// Class membership is loaded separately on the server and can be missing from a reply.
const studentIdentityKey = (
  firstName?: string | null,
  lastName?: string | null,
  birthdate?: string | null,
): string =>
  [
    firstName?.trim() ?? "",
    lastName?.trim() ?? "",
    birthdate ?? "",
  ].join("\0")

// Request id by content, until the server confirms the student. A repeat after a
// lost reply sends the same id and gets the same student instead of a second one.
// Module scope, so it survives a change of tab. The server separates ids by account.
const unconfirmedCreates = new Map<string, string>()

export const useSchuelerManager = (
  options: UseSchuelerManagerOptions = {},
) => {
  const { onBulkSettled, onCreateSucceeded } = options
  const { socket, isConnected, reconnect } = useSocket()
  const { t } = useTranslation()

  const [students, setStudents] = useState<SchuelerStudent[]>([])
  // Until the first list arrives, an empty one says nothing about the students.
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading")

  useEffect(() => {
    if (loadState !== "loading" || !isConnected) return
    const timeout = setTimeout(() => setLoadState("error"), LOAD_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  }, [loadState, isConnected])
  const [classes, setClasses] = useState<StudentClassRef[]>([])
  const [search, setSearch] = useState("")
  // SDD §3.2 status filter pills: null = all, otherwise active/inactive.
  // `active !== false` counts as active (field optional until WP-F1 lands).
  const [statusFilter, setStatusFilter] = useState<
    null | "active" | "inactive"
  >(null)

  // The currently-visible PIN dialog content. The name is stored when a reply
  // is accepted; later list updates must not rename the dialog.
  const [pinView, setPinView] = useState<PinView | null>(null)
  // Outstanding class:studentPin query. A reply applies only while its nonce
  // is current, so a late reply cannot replace a newer query, create, or regen.
  const pinNonce = useRef(0)
  const pinQueryRef = useRef<{
    studentId: number
    studentName?: string
    nonce: number
  } | null>(null)
  // Bumped for every pin query and regen. A create stores the value at send
  // time; a smaller value must not take the dialog.
  const requestGeneration = useRef(0)
  // Only one create may wait for a reply, even when its dialog was dismissed.
  const createOrder = useRef(0)
  const pendingCreate = useRef<PendingCreate | null>(null)
  const [createPending, setCreatePending] = useState(false)
  const [firstNameInvalid, setFirstNameInvalid] = useState(false)
  // Highest create order whose PIN is already on screen.
  const shownCreateOrder = useRef(0)
  // Survives closing the dialog: a confirmed regen still shows its new PIN
  // unless a newer pin query or a newer create has taken over.
  const regenRef = useRef<{
    studentId: number
    studentName?: string
    generation: number
    createOrder: number
  } | null>(null)

  const [pendingDeleteStudent, setPendingDeleteStudent] = useState<{
    id: number
    displayName: string
  } | null>(null)
  const [pendingRemoveFromClass, setPendingRemoveFromClass] = useState<{
    studentId: number
    displayName: string
    classId: number
    className: string
  } | null>(null)
  const [pendingRegenPin, setPendingRegenPin] = useState<{
    studentId: number
  } | null>(null)

  const [bulkOperationLoading, setBulkOperationLoading] = useState(false)
  const pendingBulk = useRef<{
    reply: string
    error: string
    remaining: number
    rejected: boolean
  } | null>(null)

  const startBulk = useCallback((reply: string, error: string, count = 1) => {
    if (!isConnected || !socket.connected || pendingBulk.current || count === 0) return false
    pendingBulk.current = { reply, error, remaining: count, rejected: false }
    setBulkOperationLoading(true)
    return true
  }, [isConnected, socket])

  const resetBulk = useCallback(() => {
    pendingBulk.current = null
    setBulkOperationLoading(false)
  }, [])

  const settleBulkReply = (reply: string, rejected = false) => {
    const pending = pendingBulk.current
    if (!pending || pending.reply !== reply) return
    pending.rejected ||= rejected
    pending.remaining -= 1
    if (pending.remaining > 0) return
    resetBulk()
    if (!pending.rejected) onBulkSettled?.()
  }

  const resetCreate = useCallback((createdId: number | null = null) => {
    const pending = pendingCreate.current
    if (!pending) return null
    clearTimeout(pending.timeout)
    pendingCreate.current = null
    setCreatePending(false)
    if (createdId !== null) unconfirmedCreates.delete(pending.content)
    pending.onSettled?.(createdId)
    return pending
  }, [])

  useEffect(() => {
    const onDisconnect = () => {
      resetBulk()
      resetCreate()
    }
    socket.on("disconnect", onDisconnect)
    return () => {
      socket.off("disconnect", onDisconnect)
      const abandoned = pendingCreate.current
      if (!abandoned) return
      clearTimeout(abandoned.timeout)
      pendingCreate.current = null
      abandoned.onSettled?.(null)
      // The next tab mount must not receive the old request's reply.
      if (socket.connected) reconnect()
    }
  }, [socket, resetBulk, resetCreate, reconnect])

  useEffect(() => {
    if (!bulkOperationLoading) return
    const timeout = setTimeout(() => {
      if (!pendingBulk.current) return
      resetBulk()
      toast.error(t("errors:connection.timeout"))
      // Bulk replies have no request ID. Reconnect before allowing a retry.
      reconnect()
    }, BULK_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  }, [bulkOperationLoading, reconnect, resetBulk, t])

  const filteredStudents = useMemo(() => {
    let list = students
    if (statusFilter === "active") {
      list = list.filter((s) => s.active !== false)
    } else if (statusFilter === "inactive") {
      list = list.filter((s) => s.active === false)
    }

    return list.filter((s) => matchesWords(search, s.displayName, ...s.classes.map((c) => c.name)))
  }, [students, search, statusFilter])

  const sortedClasses = useMemo(
    () => [...classes].sort((a, b) => a.name.localeCompare(b.name)),
    [classes],
  )

  // ---- Incoming events ----

  useEvent(
    EVENTS.CLASS.ALL_STUDENTS_DATA,
    (data: { students: SchuelerStudent[] }) => {
      setStudents(data.students)
      setLoadState("ready")
    },
  )

  useEvent(
    EVENTS.CLASS.DATA,
    (data: Array<{ id: number; name: string; active?: boolean }>) => {
      setClasses(data.map((c) => ({ id: c.id, name: c.name, active: c.active })))
    },
  )

  useEvent(
    EVENTS.CLASS.STUDENT_CREATED,
    (data: {
      id: number
      displayName: string
      firstName?: string | null
      lastName?: string | null
      pin: string
      labels: string[]
      classes: StudentClassRef[]
      birthdate?: string | null
      symbols?: string[]
      active?: boolean
    }) => {
      setStudents((prev) => [
        {
          id: data.id,
          displayName: data.displayName,
          firstName: data.firstName,
          lastName: data.lastName,
          classes: data.classes,
          birthdate: data.birthdate,
          active: data.active,
        },
        // A repeated create returns a student that the reloaded list has already.
        ...prev.filter((s) => s.id !== data.id),
      ])
      const key = studentIdentityKey(
        data.firstName,
        data.lastName,
        data.birthdate,
      )
      const matched = pendingCreate.current?.key === key ? resetCreate(data.id) : null
      // A list of names gets one summary and the printed codes at the end.
      if (matched?.onSettled) return
      // A create sent before the latest pin query, or before a create that is
      // already on screen, only updates the list.
      if (
        matched &&
        matched.generation >= requestGeneration.current &&
        matched.order >= shownCreateOrder.current
      ) {
        shownCreateOrder.current = matched.order
        pinNonce.current += 1
        pinQueryRef.current = null
        const studentName = getComposedStudentName(data)
        setPinView({
          studentId: data.id,
          pin: data.pin,
          labels: data.labels,
          symbols: data.symbols,
          studentName,
        })
      }
      toast.success(t("manager:schueler.created"))
      if (matched && !matched.dismissed) onCreateSucceeded?.()
    },
  )

  useEvent(EVENTS.CLASS.STUDENT_REMOVED, (data: { studentId: number }) => {
    setStudents((prev) => prev.filter((s) => s.id !== data.studentId))
    setPendingDeleteStudent(null)
    toast.success(t("manager:schueler.deleted"))
  })

  // Single active-toggle ack (WP-F2). Confirmed state, applied locally so the
  // badge/toggle flips immediately; the server re-list keeps it consistent.
  useEvent(EVENTS.CLASS.STUDENT_ACTIVE_SET, (data: {
    studentId: number
    active: boolean
  }) => {
    setStudents((prev) =>
      prev.map((s) =>
        s.id === data.studentId ? { ...s, active: data.active } : s,
      ),
    )
  })

  // Bulk acks (WP-F2c / Pattern E5): toast partial results, re-list, settle.
  useEvent(EVENTS.CLASS.BULK_STUDENT_ACTIVE_SET, (data: {
    succeeded: number[]
    failed: Array<{ id: number; reason: string }>
  }) => {
    if (data.succeeded.length > 0) {
      toast.success(
        t("manager:bulk.resultSucceeded", { count: data.succeeded.length }),
      )
    }
    if (data.failed.length > 0) {
      toast.error(
        t("manager:bulk.resultFailed", { count: data.failed.length }),
      )
    }
    socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
    settleBulkReply(EVENTS.CLASS.BULK_STUDENT_ACTIVE_SET)
  })

  useEvent(EVENTS.CLASS.BULK_STUDENT_DELETED, (data: {
    succeeded: number[]
    failed: Array<{ id: number; reason: string }>
  }) => {
    if (data.succeeded.length > 0) {
      toast.success(
        t("manager:bulk.resultSucceeded", { count: data.succeeded.length }),
      )
    }
    if (data.failed.length > 0) {
      toast.error(
        t("manager:bulk.resultFailed", { count: data.failed.length }),
      )
    }
    socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
    settleBulkReply(EVENTS.CLASS.BULK_STUDENT_DELETED)
  })

  // Bulk class-assign ack (WP-F2d): toast succeeded; skip "skipped" (already_member)
  // from the error toast — only real failures surface as error.
  useEvent(EVENTS.CLASS.BULK_STUDENT_ASSIGNED, (data: {
    succeeded: number[]
    skipped: Array<{ id: number; reason: string }>
    failed: Array<{ id: number; reason: string }>
  }) => {
    if (data.succeeded.length > 0) {
      toast.success(
        t("manager:bulk.resultSucceeded", { count: data.succeeded.length }),
      )
    }
    if (data.failed.length > 0) {
      toast.error(
        t("manager:bulk.resultFailed", { count: data.failed.length }),
      )
    }
    socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
    settleBulkReply(EVENTS.CLASS.BULK_STUDENT_ASSIGNED)
  })

  useEvent(EVENTS.CLASS.BULK_STUDENT_REMOVED, (data: {
    succeeded: number[]
    failed: Array<{ id: number; reason: string }>
  }) => {
    if (data.succeeded.length > 0) {
      toast.success(
        t("manager:bulk.resultSucceeded", { count: data.succeeded.length }),
      )
    }
    if (data.failed.length > 0) {
      toast.error(
        t("manager:bulk.resultFailed", { count: data.failed.length }),
      )
    }
    socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
    settleBulkReply(EVENTS.CLASS.BULK_STUDENT_REMOVED)
  })

  useEvent(
    EVENTS.CLASS.STUDENT_MOVED,
    (data: { studentId: number; classId: number; joinedAt: string }) => {
      setStudents((prev) =>
        prev.map((s) => {
          if (s.id !== data.studentId) {
            return s
          }
          if (s.classes.some((c) => c.id === data.classId)) {
            return s
          }
          const targetClass = classes.find((c) => c.id === data.classId)
          return {
            ...s,
            classes: [
              ...s.classes,
              { id: data.classId, name: targetClass?.name ?? "" },
            ],
          }
        }),
      )
      toast.success(t("manager:classes.studentAdded"))
    },
  )

  useEvent(
    EVENTS.CLASS.REMOVED_FROM_CLASS,
    (data: { studentId: number; classId: number; studentDeleted: boolean }) => {
      if (data.studentDeleted) {
        setStudents((prev) => prev.filter((s) => s.id !== data.studentId))
      } else {
        setStudents((prev) =>
          prev.map((s) =>
            s.id === data.studentId
              ? {
                  ...s,
                  classes: s.classes.filter((c) => c.id !== data.classId),
                }
              : s,
          ),
        )
      }
      setPendingRemoveFromClass(null)
      toast.success(t("manager:schueler.removedFromClass"))
    },
  )

  useEvent(
    EVENTS.CLASS.STUDENT_PIN_DATA,
    (data: {
      studentId: number
      pin: string
      labels: string[]
      symbols?: string[]
    }) => {
      const query = pinQueryRef.current
      if (
        !query ||
        query.nonce !== pinNonce.current ||
        query.studentId !== data.studentId
      ) {
        return
      }
      setPinView({ ...data, studentName: query.studentName })
    },
  )

  useEvent(
    EVENTS.CLASS.PIN_REGENERATED,
    (data: {
      studentId: number
      pin: string
      labels: string[]
      symbols?: string[]
    }) => {
      setPendingRegenPin(null)
      toast.success(t("manager:schueler.regenerated"))
      const regen = regenRef.current
      if (!regen || regen.studentId !== data.studentId) return
      regenRef.current = null
      if (regen.generation !== requestGeneration.current) return
      if (shownCreateOrder.current > regen.createOrder) return
      pinNonce.current += 1
      pinQueryRef.current = null
      setPinView({ ...data, studentName: regen.studentName })
    },
  )

  useEvent(EVENTS.CLASS.ERROR, (message: string) => {
    if (message === "errors:class.listAllStudentsFailed") {
      setLoadState((state) => (state === "loading" ? "error" : state))
    }
    const failed = CREATE_STUDENT_FAILURES.has(message)
      ? resetCreate()
      : null
    if (failed && message === "errors:class.invalidName") {
      if (failed.onSettled) toast.error(t("manager:schueler.firstNameInvalid"))
      else if (!failed.dismissed) setFirstNameInvalid(true)
    } else {
      toast.error(t(message))
    }
    const pending = pendingBulk.current
    if (!pending) return
    const isClassMembershipAction = pending.reply === EVENTS.CLASS.BULK_STUDENT_ASSIGNED ||
      pending.reply === EVENTS.CLASS.BULK_STUDENT_REMOVED
    if (message === pending.error || message === "errors:class.bulkEmpty" ||
      message === "errors:class.bulkTooMany" ||
      (isClassMembershipAction && message === "errors:class.invalidClassId")) {
      settleBulkReply(pending.reply, true)
      socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
    }
  })

  // Initial loads — gated on isConnected (namespace-connected + authed), never
  // on socket existence (repo gotcha).
  useEffect(() => {
    if (!isConnected) return

    socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
    socket.emit(EVENTS.CLASS.LIST)
  }, [isConnected, socket])

  // ---- Handlers ----

  const dismissCreateForm = () => {
    if (pendingCreate.current) pendingCreate.current.dismissed = true
    setFirstNameInvalid(false)
  }

  const handleCreateStudent = useCallback(
    (
      firstName: string,
      lastName?: string | null,
      classIds?: number[],
      birthdate?: string,
      onSettled?: PendingCreate["onSettled"],
    ): void => {
      if (pendingCreate.current || !isConnected || !socket.connected) {
        onSettled?.(null)
        return
      }
      const givenName = firstName.trim()
      // The Rust handler limits the trimmed name in bytes.
      if (!givenName || new TextEncoder().encode(givenName).length > 255) {
        if (onSettled) {
          toast.error(t("manager:schueler.firstNameInvalid"))
          onSettled(null)
        } else {
          setFirstNameInvalid(true)
        }
        return
      }
      // Dual-payload pattern: send computed displayName alongside firstName/lastName
      // so wire works with today's contract (uses displayName) and future v3 (uses firstName/lastName).
      const computedDisplayName = [givenName, lastName?.trim()]
        .filter(Boolean)
        .join(" ")
      const payload: CreateStudentPayload = {
        displayName: computedDisplayName,
        firstName: givenName,
        ...(lastName && lastName.trim() ? { lastName: lastName.trim() } : {}),
        ...(classIds && classIds.length > 0 ? { classIds } : {}),
        ...(birthdate ? { birthdate } : {}),
      }
      const content = JSON.stringify(payload)
      const requestId = unconfirmedCreates.get(content) ?? uuid()
      unconfirmedCreates.set(content, requestId)
      pendingCreate.current = {
        content,
        key: studentIdentityKey(
          payload.firstName,
          payload.lastName,
          payload.birthdate,
        ),
        generation: requestGeneration.current,
        order: ++createOrder.current,
        timeout: setTimeout(() => {
          resetCreate()
          toast.error(t("errors:connection.timeout"))
          // Reconnect before a retry can receive the old request's reply.
          reconnect()
        }, CREATE_TIMEOUT_MS),
        onSettled,
      }
      setCreatePending(true)
      socket.emit(EVENTS.CLASS.CREATE_STUDENT, { ...payload, requestId })
    },
    [isConnected, socket, t, reconnect, resetCreate],
  )

  // One name after the other, because a reply carries no request id.
  const handleCreateStudents = useCallback(
    async (names: StudentName[], classId: number): Promise<number[]> => {
      const ids: number[] = []
      for (const { firstName, lastName } of names) {
        const id = await new Promise<number | null>((resolve) =>
          handleCreateStudent(firstName, lastName, [classId], undefined, resolve),
        )
        if (id === null) break
        ids.push(id)
      }
      // The server sorts the list and names every class.
      if (ids.length > 0 && socket.connected) {
        socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
      }
      return ids
    },
    [handleCreateStudent, socket],
  )

  const handleShowPin = useCallback(
    (studentId: number): void => {
      // Name is fixed at the click. Accepting the reply must not read the list
      // again, or a later list update would rename the open dialog.
      const student = students.find((s) => s.id === studentId)
      requestGeneration.current += 1
      pinNonce.current += 1
      pinQueryRef.current = {
        studentId,
        studentName: student ? getComposedStudentName(student) : undefined,
        nonce: pinNonce.current,
      }
      socket.emit(EVENTS.CLASS.STUDENT_PIN, { studentId })
    },
    [socket, students],
  )

  const handleRegenPin = useCallback((): void => {
    if (!pendingRegenPin) return
    // Name already stored on the open dialog. The reply must not read the list.
    const studentName =
      pinView?.studentId === pendingRegenPin.studentId
        ? pinView.studentName
        : undefined
    requestGeneration.current += 1
    pinNonce.current += 1
    pinQueryRef.current = null
    regenRef.current = {
      studentId: pendingRegenPin.studentId,
      studentName,
      generation: requestGeneration.current,
      createOrder: createOrder.current,
    }
    socket.emit(EVENTS.CLASS.REGEN_PIN, { studentId: pendingRegenPin.studentId })
  }, [socket, pendingRegenPin, pinView])

  const handleDeleteStudent = useCallback((): void => {
    if (pendingDeleteStudent) {
      socket.emit(EVENTS.CLASS.REMOVE_STUDENT, pendingDeleteStudent.id)
    }
  }, [socket, pendingDeleteStudent])

  const handleRemoveFromClass = useCallback((): void => {
    if (pendingRemoveFromClass) {
      socket.emit(EVENTS.CLASS.REMOVE_FROM_CLASS, {
        studentId: pendingRemoveFromClass.studentId,
        classId: pendingRemoveFromClass.classId,
      })
    }
  }, [socket, pendingRemoveFromClass])

  const handleAddToClass = useCallback(
    (studentId: number, classId: number): void => {
      socket.emit(EVENTS.CLASS.MOVE_STUDENT, { studentId, classId })
    },
    [socket],
  )

  const handleSetStudentActive = useCallback(
    (studentId: number, active: boolean): void => {
      socket.emit(EVENTS.CLASS.SET_STUDENT_ACTIVE, {
        studentId,
        active,
      })
    },
    [socket],
  )

  const handleBulkSetStudentActive = useCallback(
    (ids: number[], active: boolean): void => {
      if (!startBulk(EVENTS.CLASS.BULK_STUDENT_ACTIVE_SET, "errors:class.updateStudentFailed")) return
      socket.emit(EVENTS.CLASS.BULK_SET_STUDENT_ACTIVE, {
        studentIds: ids,
        active,
      })
    },
    [socket, startBulk],
  )

  const handleBulkDeleteStudents = useCallback(
    (ids: number[]): void => {
      if (!startBulk(EVENTS.CLASS.BULK_STUDENT_DELETED, "errors:class.removeStudentFailed")) return
      socket.emit(EVENTS.CLASS.BULK_DELETE_STUDENT, { studentIds: ids })
    },
    [socket, startBulk],
  )

  // WP-F2d: one emit per classId (server contract is single classId per call).
  const handleBulkAssignStudents = useCallback(
    (studentIds: number[], classIds: number[]): void => {
      if (!startBulk(EVENTS.CLASS.BULK_STUDENT_ASSIGNED, "errors:class.moveStudentFailed", classIds.length)) return
      for (const classId of classIds) {
        socket.emit(EVENTS.CLASS.BULK_ASSIGN_STUDENT, { studentIds, classId })
      }
    },
    [socket, startBulk],
  )

  const handleBulkRemoveStudents = useCallback(
    (studentIds: number[], classIds: number[]): void => {
      if (!startBulk(EVENTS.CLASS.BULK_STUDENT_REMOVED, "errors:class.removeFromClassFailed", classIds.length)) return
      for (const classId of classIds) {
        socket.emit(EVENTS.CLASS.BULK_REMOVE_STUDENT, { studentIds, classId })
      }
    },
    [socket, startBulk],
  )

  const clearPinView = useCallback(() => {
    pinNonce.current += 1
    pinQueryRef.current = null
    setPinView(null)
  }, [])

  return {
    allStudents: students,
    students: filteredStudents,
    filteredStudents,
    hasStudents: students.length > 0,
    loadState,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    classes: sortedClasses,
    // CLASS.DATA is newest-first. Dropdowns use the sorted list; the print
    // dialog keeps this order so the preselected class stays the latest one.
    classesByRecency: classes,
    pinView,
    clearPinView,
    pendingDeleteStudent,
    setPendingDeleteStudent,
    pendingRemoveFromClass,
    setPendingRemoveFromClass,
    pendingRegenPin,
    setPendingRegenPin,
    createPending,
    firstNameInvalid,
    clearFirstNameError: () => setFirstNameInvalid(false),
    dismissCreateForm,
    handleCreateStudent,
    handleCreateStudents,
    handleShowPin,
    handleRegenPin,
    handleDeleteStudent,
    handleRemoveFromClass,
    handleAddToClass,
    handleSetStudentActive,
    bulkOperationLoading,
    bulkActionsDisabled: bulkOperationLoading || !isConnected,
    isConnected,
    handleBulkSetStudentActive,
    handleBulkDeleteStudents,
    handleBulkAssignStudents,
    handleBulkRemoveStudents,
  }
}
