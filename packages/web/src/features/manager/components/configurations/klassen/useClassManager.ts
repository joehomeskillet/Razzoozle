import { EVENTS } from "@razzoozle/common/constants"
import type { UpdateStudentPayload } from "@razzoozle/common/types/game/socket"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { matchesWords } from "@razzoozle/web/utils/searchWords"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

interface Class {
  id: number
  name: string
  createdAt: string
  studentCount?: number
  students?: Student[]
  studentsError?: boolean
  ownerName?: string
  labelIds?: number[]
  active?: boolean
}

export interface Student {
  id: number
  active?: boolean
  displayName: string
  firstName?: string | null
  lastName?: string | null
  createdAt?: string
  birthdate?: string | null
}

export interface AllStudent {
  id: number
  active?: boolean
  displayName: string
  firstName?: string | null
  lastName?: string | null
  classes: Array<{ id: number; name: string }>
  birthdate?: string | null
}

interface UseClassManagerOptions {
  onBulkSettled?: (success: boolean) => void
  // A create or edit was answered with the saved form, or a class error
  //  arrived that may belong to another action. `id`: the saved student.
  onFormSettled?: (saved?: "create" | "edit" | "student", error?: string, id?: number) => void
}

// Older servers may leave a failed class list request unanswered.
const LOAD_TIMEOUT_MS = 10_000

export const useClassManager = (options: UseClassManagerOptions = {}) => {
  const { socket, isConnected } = useSocket()
  const { onBulkSettled, onFormSettled } = options
  const { t } = useTranslation()

  const [classes, setClasses] = useState<Class[]>([])
  // Older servers omit the class id on errors.
  const rosterRequests = useRef(new Set<number>())
  // Member counts of the last class list, until a roster has been checked against them.
  const listedCounts = useRef(new Map<number, number>())
  const [allStudents, setAllStudents] = useState<AllStudent[]>([])
  const [search, setSearch] = useState("")
  // Until the first list arrives, an empty one says nothing about the classes.
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading")

  useEffect(() => {
    if (loadState !== "loading" || !isConnected) return
    const timeout = setTimeout(() => setLoadState("error"), LOAD_TIMEOUT_MS)
    return () => clearTimeout(timeout)
  }, [loadState, isConnected])

  const [pendingDeleteClass, setPendingDeleteClass] = useState<{
    id: number
    name: string
  } | null>(null)
  const [pendingDeleteStudent, setPendingDeleteStudent] = useState<{
    studentId: number
    studentName: string
    classId: number
  } | null>(null)

  const filteredClasses = useMemo(
    () =>
      classes.filter((c) => {
        if (matchesWords(search, c.name)) return true
        // A class that was never opened has no roster: the list of everyone says who is in it.
        const members = c.students ?? allStudents.filter((s) => s.classes.some((k) => k.id === c.id))
        return members.some((s) => matchesWords(search, s.displayName, c.name))
      }),
    [classes, allStudents, search],
  )

  useEvent(EVENTS.CLASS.DATA, (data: Class[]) => {
    setLoadState("ready")
    for (const c of data) {
      if (c.studentCount !== undefined) listedCounts.current.set(c.id, c.studentCount)
    }
    setClasses((prev) =>
      data.map((c) => {
        const previous = prev.find((p) => p.id === c.id)
        const countChanged = c.studentCount !== undefined && c.studentCount !== previous?.students?.length
        return {
          ...c,
          // The list has a count only. Keep a roster that already arrived.
          students: c.students ?? (countChanged ? undefined : previous?.students),
          studentsError: previous?.studentsError,
        }
      }),
    )
  })

  useEvent(
    EVENTS.CLASS.STUDENTS_DATA,
    (data: { classId: number; students: Student[] }) => {
      rosterRequests.current.delete(data.classId)
      setClasses((prev) =>
        prev.map((c) =>
          c.id === data.classId
            ? { ...c, students: data.students, studentsError: false }
            : c
        )
      )
      // These names can be older than the list. Ask again, but only once per list:
      // they can also be newer than its count.
      const listed = listedCounts.current.get(data.classId)
      listedCounts.current.delete(data.classId)
      if (listed !== undefined && listed !== data.students.length) handleFetchStudents(data.classId)
    }
  )

  useEvent(
    EVENTS.CLASS.CREATE_SUCCESS,
    (data: { id: number; name: string }) => {
      const newClass: Class = {
        id: data.id,
        name: data.name,
        createdAt: new Date().toISOString(),
        students: [],
      }
      setClasses((prev) => [newClass, ...prev])
      toast.success(t("manager:classes.created"))
      onFormSettled?.("create")
    }
  )

  useEvent(EVENTS.CLASS.UPDATE_SUCCESS, () => {
    socket.emit(EVENTS.CLASS.LIST)
    toast.success(t("manager:classes.updated"))
    onFormSettled?.("edit")
  })

  useEvent(EVENTS.CLASS.DELETE_SUCCESS, (data: { id: number }) => {
    setClasses((prev) => prev.filter((c) => c.id !== data.id))
    setPendingDeleteClass(null)
    toast.success(t("manager:classes.deleted"))
  })

  useEvent(EVENTS.CLASS.ALL_STUDENTS_DATA, (data: { students: AllStudent[] }) => {
    setAllStudents(data.students)
  })

  useEvent(
    EVENTS.CLASS.STUDENT_ADDED,
    (data: { id: number; displayName: string; firstName?: string | null; lastName?: string | null; classId: number }) => {
      setClasses((prev) =>
        prev.map((c) => {
          if (c.id !== data.classId) return c
          const student = {
            id: data.id,
            displayName: data.displayName,
            firstName: data.firstName,
            lastName: data.lastName,
            createdAt: new Date().toISOString(),
          }
          if (c.students === undefined) {
            return { ...c, studentCount: (c.studentCount ?? 0) + 1 }
          }
          return {
            ...c,
            studentCount: (c.studentCount ?? c.students.length) + 1,
            students: [...c.students, student],
          }
        })
      )
      toast.success(t("manager:classes.studentAdded"))
    }
  )

  useEvent(EVENTS.CLASS.STUDENT_REMOVED, (data: { studentId: number }) => {
    setClasses((prev) =>
      prev.map((c) => {
        if (c.students === undefined) return c
        const hadStudent = c.students.some((s) => s.id === data.studentId)
        return {
          ...c,
          studentCount: hadStudent
            ? Math.max(0, (c.studentCount ?? c.students.length) - 1)
            : c.studentCount,
          students: c.students.filter((s) => s.id !== data.studentId),
        }
      })
    )
    setPendingDeleteStudent(null)
    toast.success(t("manager:classes.studentRemoved"))
  })

  // Class view unlinks this class only (`class:removeFromClass`). The student
  // row and every other class stay. Permanent delete is the student screen.
  useEvent(
    EVENTS.CLASS.REMOVED_FROM_CLASS,
    (data: { studentId: number; classId: number }) => {
      setClasses((prev) =>
        prev.map((c) => {
          if (c.id !== data.classId || c.students === undefined) {
            return c
          }
          const hadStudent = c.students.some((s) => s.id === data.studentId)
          return {
            ...c,
            studentCount: hadStudent
              ? Math.max(0, (c.studentCount ?? c.students.length) - 1)
              : c.studentCount,
            students: c.students.filter((s) => s.id !== data.studentId),
          }
        }),
      )
      setAllStudents((prev) =>
        prev.map((s) =>
          s.id === data.studentId
            ? { ...s, classes: s.classes.filter((c) => c.id !== data.classId) }
            : s,
        ),
      )
      setPendingDeleteStudent(null)
      // The add-student picker is the permission-filtered roster. A foreign
      // student with no shared class left must disappear; only the reload knows.
      socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
      toast.success(t("manager:schueler.removedFromClass"))
    },
  )

  useEvent(
    EVENTS.CLASS.STUDENT_MOVED,
    (data: { studentId: number; classId: number; joinedAt: string }) => {
      const name = classes.find((c) => c.id === data.classId)?.name ?? ""
      setAllStudents((prev) =>
        prev.map((s) =>
          s.id === data.studentId && !s.classes.some((c) => c.id === data.classId)
            ? { ...s, classes: [...s.classes, { id: data.classId, name }] }
            : s,
        ),
      )
      setClasses((prev) =>
        prev.map((c) => {
          if (c.id !== data.classId) {
            return c
          }
          const roster = c.students
          if (!roster) {
            return { ...c, studentCount: (c.studentCount ?? 0) + 1 }
          }
          if (roster.some((s) => s.id === data.studentId)) {
            return c
          }
          // A move names one student. Only append to a complete roster.
          const student = allStudents.find((s) => s.id === data.studentId)
          return {
            ...c,
            studentCount: (c.studentCount ?? roster.length) + 1,
            students: [
              ...roster,
              {
                id: data.studentId,
                active: student?.active,
                displayName: student?.displayName ?? "",
                firstName: student?.firstName,
                lastName: student?.lastName,
                birthdate: student?.birthdate,
                createdAt: data.joinedAt,
              },
            ],
          }
        })
      )
    }
  )

  useEvent(
    EVENTS.CLASS.STUDENT_UPDATED,
    (data: { id: number; displayName: string; firstName?: string | null; lastName?: string | null; birthdate?: string | null }) => {
      const changes = {
        displayName: data.displayName,
        firstName: data.firstName,
        lastName: data.lastName,
        ...(data.birthdate !== undefined ? { birthdate: data.birthdate } : {}),
      }
      setClasses((prev) =>
        prev.map((c) => ({
          ...c,
          students: c.students?.map((s) =>
            s.id === data.id ? { ...s, ...changes } : s
          ),
        }))
      )
      setAllStudents((prev) =>
        prev.map((s) => s.id === data.id ? { ...s, ...changes } : s)
      )
      toast.success(t("manager:classes.studentUpdated"))
      onFormSettled?.("student", undefined, data.id)
    }
  )

  useEvent(
    EVENTS.LABEL.ASSIGNED,
    (data: { entityType: string; entityId: string }) => {
      if (data.entityType === "class") {
        socket.emit(EVENTS.CLASS.LIST)
      }
    }
  )

  useEvent(EVENTS.CLASS.BULK_ACTIVE_SET, (data: { succeeded: number[]; failed: Array<{ id: number; reason: string }> }) => {
    const totalSucceeded = data.succeeded.length
    const totalFailed = data.failed.length
    if (totalSucceeded > 0) {
      toast.success(t("manager:bulk.resultSucceeded", { count: totalSucceeded }))
    }
    if (totalFailed > 0) {
      toast.error(t("manager:bulk.resultFailed", { count: totalFailed }))
    }
    socket.emit(EVENTS.CLASS.LIST)
    onBulkSettled?.(true)
  })

  useEvent(EVENTS.CLASS.BULK_DELETED, (data: { succeeded: number[]; failed: Array<{ id: number; reason: string }> }) => {
    const totalSucceeded = data.succeeded.length
    const totalFailed = data.failed.length
    if (totalSucceeded > 0) {
      toast.success(t("manager:bulk.resultSucceeded", { count: totalSucceeded }))
    }
    if (totalFailed > 0) {
      toast.error(t("manager:bulk.resultFailed", { count: totalFailed }))
    }
    socket.emit(EVENTS.CLASS.LIST)
    onBulkSettled?.(true)
  })

  useEvent(EVENTS.CLASS.ERROR, (message: string, failedClassId?: number) => {
    // The list says it itself. An open form has not failed.
    if (message === "manager:classes.loadFailed") {
      setLoadState("error")
      return
    }
    if (message === "errors:class.studentsFailed") {
      const pending = rosterRequests.current
      const classId = failedClassId ?? (pending.size === 1 ? pending.values().next().value : undefined)
      if (classId !== undefined && pending.delete(classId)) {
        setClasses((prev) =>
          prev.map((c) => (c.id === classId ? { ...c, studentsError: true } : c)),
        )
      }
    }
    toast.error(t(message))
    onFormSettled?.(undefined, message)
    if ([
      "errors:class.bulkEmpty",
      "errors:class.bulkTooMany",
      "errors:class.updateFailed",
      "errors:class.deleteFailed",
    ].includes(message)) {
      onBulkSettled?.(false)
    }
  })

  const reloadClasses = useCallback(() => {
    setLoadState("loading")
    socket.emit(EVENTS.CLASS.LIST)
  }, [socket])

  useEffect(() => {
    if (!isConnected) return
    reloadClasses()
    socket.emit(EVENTS.CLASS.LIST_ALL_STUDENTS)
  }, [isConnected, reloadClasses, socket])

  const handleFetchStudents = useCallback((classId: number) => {
    rosterRequests.current.add(classId)
    setClasses((prev) =>
      prev.map((c) => (c.id === classId ? { ...c, studentsError: false } : c)),
    )
    socket.emit(EVENTS.CLASS.GET_STUDENTS, classId)
  }, [socket])

  const handleCreateClass = (name: string): void => {
    if (!name.trim()) {
      toast.error(t("manager:classes.errorEmptyName"))
      return
    }
    socket.emit(EVENTS.CLASS.CREATE, { name })
  }

  const handleUpdateClass = (id: number, name: string): void => {
    if (!name.trim()) {
      toast.error(t("manager:classes.errorEmptyName"))
      return
    }
    socket.emit(EVENTS.CLASS.UPDATE, { id, name })
  }

  const handleDeleteClass = (): void => {
    if (pendingDeleteClass) {
      socket.emit(EVENTS.CLASS.DELETE, pendingDeleteClass.id)
    }
  }

  const handleMoveStudent = useCallback(
    (studentId: number, classId: number): void => {
      socket.emit(EVENTS.CLASS.MOVE_STUDENT, { studentId, classId })
    },
    [socket],
  )

  const handleDeleteStudent = (): void => {
    if (pendingDeleteStudent) {
      socket.emit(EVENTS.CLASS.REMOVE_FROM_CLASS, {
        studentId: pendingDeleteStudent.studentId,
        classId: pendingDeleteStudent.classId,
      })
    }
  }

  const handleUpdateStudent = ({ id, ...changes }: Pick<UpdateStudentPayload, "id" | "firstName" | "lastName" | "birthdate">): void => {
    if (changes.firstName !== undefined && !changes.firstName?.trim()) {
      toast.error(t("manager:classes.errorEmptyName"))
      return
    }
    if (Object.keys(changes).length > 0) {
      socket.emit(EVENTS.CLASS.UPDATE_STUDENT, { id, ...changes })
    }
  }

  const handleAssignLabels = useCallback(
    (classId: number, labelIds: number[]): void => {
      socket.emit(EVENTS.LABEL.ASSIGN, {
        entityType: "class",
        entityId: String(classId),
        labelIds,
      })
    },
    [socket],
  )

  return {
    classes: filteredClasses,
    /** Without the search. */
    allClasses: classes,
    hasClasses: classes.length > 0,
    loadState,
    reloadClasses,
    allStudents,
    search,
    setSearch,
    pendingDeleteClass,
    setPendingDeleteClass,
    pendingDeleteStudent,
    setPendingDeleteStudent,
    handleCreateClass,
    handleUpdateClass,
    handleDeleteClass,
    handleMoveStudent,
    handleDeleteStudent,
    handleUpdateStudent,
    handleFetchStudents,
    handleAssignLabels,
  }
}
