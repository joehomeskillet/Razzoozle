import { EVENTS } from "@razzoozle/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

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
}

const BULK_TIMEOUT_MS = 8_000

export const useSchuelerManager = (
  options: UseSchuelerManagerOptions = {},
) => {
  const { onBulkSettled } = options
  const { socket, isConnected, reconnect } = useSocket()
  const { t } = useTranslation()

  const [students, setStudents] = useState<SchuelerStudent[]>([])
  const [classes, setClasses] = useState<StudentClassRef[]>([])
  const [search, setSearch] = useState("")
  // SDD §3.2 status filter pills: null = all, otherwise active/inactive.
  // `active !== false` counts as active (field optional until WP-F1 lands).
  const [statusFilter, setStatusFilter] = useState<
    null | "active" | "inactive"
  >(null)

  // The currently-visible PIN dialog content. Populated by a STUDENT_CREATED
  // that is still the newest request, by STUDENT_PIN_DATA for the latest pin
  // query, and kept in sync by PIN_REGENERATED. The name is stored here when
  // the reply is accepted; later list updates must not rename the dialog.
  const [pinView, setPinView] = useState<PinView | null>(null)
  const pinRequestRef = useRef<{ studentId: number; studentName?: string } | null>(null)
  // Bumped on every pin query. A create records the value at send time.
  const pinSeq = useRef(0)
  // Send-order seqs of creates that have not been answered yet. Replies have
  // no request id, so a reply pairs with the oldest unanswered create.
  const pendingCreateSeqs = useRef<number[]>([])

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

  useEffect(() => {
    socket.on("disconnect", resetBulk)
    return () => { socket.off("disconnect", resetBulk) }
  }, [socket, resetBulk])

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

    const query = search.trim().toLowerCase()
    if (query.length === 0) {
      return list
    }
    return list.filter(
      (s) =>
        s.displayName.toLowerCase().includes(query) ||
        s.classes.some((c) => c.name.toLowerCase().includes(query)),
    )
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
        ...prev,
      ])
      // A create sent before the latest pin query only updates the list.
      const sentAt = pendingCreateSeqs.current.shift()
      const olderThanPinQuery = sentAt !== undefined && sentAt < pinSeq.current
      if (!olderThanPinQuery) {
        const studentName = getComposedStudentName(data)
        pinRequestRef.current = { studentId: data.id, studentName }
        setPinView({
          studentId: data.id,
          pin: data.pin,
          labels: data.labels,
          symbols: data.symbols,
          studentName,
        })
      }
      toast.success(t("manager:schueler.created"))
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
      const request = pinRequestRef.current
      if (!request || request.studentId !== data.studentId) return
      setPinView({ ...data, studentName: request.studentName })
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
      const request = pinRequestRef.current
      if (!request || request.studentId !== data.studentId) return
      setPinView({ ...data, studentName: request.studentName })
    },
  )

  useEvent(EVENTS.CLASS.ERROR, (message: string) => {
    toast.error(t(message))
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

  const handleCreateStudent = useCallback(
    (firstName: string, lastName?: string | null, classIds?: number[], birthdate?: string): void => {
      if (!firstName.trim()) {
        toast.error(t("manager:classes.errorEmptyName"))
        return
      }
      // Dual-payload pattern: send computed displayName alongside firstName/lastName
      // so wire works with today's contract (uses displayName) and future v3 (uses firstName/lastName).
      const computedDisplayName = [firstName.trim(), lastName?.trim()]
        .filter(Boolean)
        .join(" ")
      const payload: CreateStudentPayload = {
        displayName: computedDisplayName,
        firstName: firstName.trim(),
        ...(lastName && lastName.trim() ? { lastName: lastName.trim() } : {}),
        ...(classIds && classIds.length > 0 ? { classIds } : {}),
        ...(birthdate ? { birthdate } : {}),
      }
      pendingCreateSeqs.current.push(pinSeq.current)
      socket.emit(EVENTS.CLASS.CREATE_STUDENT, payload)
    },
    [socket, t],
  )

  const handleShowPin = useCallback(
    (studentId: number): void => {
      // Name is fixed at the click. Accepting the reply must not read the list
      // again, or a later list update would rename the open dialog.
      const student = students.find((s) => s.id === studentId)
      pinSeq.current += 1
      pinRequestRef.current = {
        studentId,
        studentName: student ? getComposedStudentName(student) : undefined,
      }
      socket.emit(EVENTS.CLASS.STUDENT_PIN, { studentId })
    },
    [socket, students],
  )

  const handleRegenPin = useCallback((): void => {
    if (pendingRegenPin) {
      const studentName =
        pinRequestRef.current?.studentId === pendingRegenPin.studentId
          ? pinRequestRef.current.studentName
          : undefined
      pinSeq.current += 1
      pinRequestRef.current = {
        studentId: pendingRegenPin.studentId,
        studentName,
      }
      socket.emit(EVENTS.CLASS.REGEN_PIN, { studentId: pendingRegenPin.studentId })
    }
  }, [socket, pendingRegenPin])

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
    pinRequestRef.current = null
    setPinView(null)
  }, [])

  return {
    allStudents: students,
    students: filteredStudents,
    filteredStudents,
    hasStudents: students.length > 0,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    classes: sortedClasses,
    pinView,
    clearPinView,
    pendingDeleteStudent,
    setPendingDeleteStudent,
    pendingRemoveFromClass,
    setPendingRemoveFromClass,
    pendingRegenPin,
    setPendingRegenPin,
    handleCreateStudent,
    handleShowPin,
    handleRegenPin,
    handleDeleteStudent,
    handleRemoveFromClass,
    handleAddToClass,
    handleSetStudentActive,
    bulkOperationLoading,
    bulkActionsDisabled: bulkOperationLoading || !isConnected,
    handleBulkSetStudentActive,
    handleBulkDeleteStudents,
    handleBulkAssignStudents,
    handleBulkRemoveStudents,
  }
}
