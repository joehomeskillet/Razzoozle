import AlertDialog from "@razzoozle/web/components/AlertDialog"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { ListRow } from "@razzoozle/web/features/manager/components/console"
import { captureFocusTrigger } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"
import {
  isDraftStorageKey,
  listDrafts,
  lockDraftId,
  readDraft,
  releaseDraft,
  removeUnchangedDraft,
  type StoredDraft,
} from "@razzoozle/web/features/quizz/drafts"
import { formatMoment } from "@razzoozle/web/utils/formatWhen"
import { useNavigate } from "@tanstack/react-router"
import clsx from "clsx"
import { SquarePen, Trash2 } from "lucide-react"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { rowListClass } from "../../console/rowStyles"

export function formatDraftDate(savedAt: number, locale: string): string {
  if (typeof savedAt !== "number" || !Number.isFinite(savedAt)) return ""
  const date = new Date(savedAt)
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}

export function useDraftRevision(): () => void {
  const [, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision((count) => count + 1), [])

  useEffect(() => {
    if (typeof window === "undefined") return
    const onStorage = (event?: Event) => {
      const key = event && "key" in event ? (event as { key?: unknown }).key : null
      if (typeof key === "string" && !isDraftStorageKey(key)) return
      refresh()
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [refresh])

  return refresh
}

const QuizzDrafts = () => {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const username = useManagerStore((state) => state.username ?? null)
  const refreshDrafts = useDraftRevision()
  const [pendingDelete, setPendingDelete] = useState<StoredDraft | null>(null)
  const [pendingCopy, setPendingCopy] = useState<string | null>(null)
  const copyTrigger = useRef<HTMLElement | null>(null)
  const statusId = useId()
  const triggerRef = useRef<HTMLElement | null>(null)
  const sectionRef = useRef<HTMLElement | null>(null)
  const mounted = useRef(true)
  const resuming = useRef<string | null>(null)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const drafts = listDrafts(username).filter((item) => item.quizzId === null)
  if (drafts.length === 0 && !pendingDelete && !pendingCopy) return null

  const locale = i18n?.language || "de"
  const openDraft = (key: string) => {
    void navigate({ to: "/manager/quizz", state: { aiQuizDraftKey: key } })
  }

  const resumeDraft = async (item: StoredDraft) => {
    if (resuming.current === item.key) return
    resuming.current = item.key
    const trigger = typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)
    try {
      const owner = (readDraft(item.key) ?? item.draft).instance
      let held = false
      if (owner && typeof navigator !== "undefined" && navigator.locks) {
        await lockDraftId(owner, () => releaseDraft(item.key, owner), () => { held = true }).catch(() => {})
      }
      if (!mounted.current) return
      // The editor would open a copy, which saves as a second quiz: say so first.
      if (held) {
        copyTrigger.current = trigger
        setPendingCopy(item.key)
      } else {
        openDraft(item.key)
      }
    } finally {
      if (resuming.current === item.key) resuming.current = null
    }
  }

  const focusList = () => {
    const section = sectionRef.current
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => section?.focus())
    } else {
      section?.focus()
    }
  }

  // Another tab may have gone on with the draft while the question was open.
  const deleteDraft = async (item: StoredDraft) => {
    const removeUnchanged = () => {
      if (!removeUnchangedDraft(item)) {
        toast.error(t("quizz:draft.removeChanged"))
        refreshDrafts()
        return
      }
      if (!mounted.current) return
      triggerRef.current = null
      refreshDrafts()
      focusList()
    }
    const owner = readDraft(item.key)?.instance
    if (owner && typeof navigator !== "undefined" && navigator.locks) {
      await lockDraftId(owner, removeUnchanged, () => { toast.error(t("quizz:draft.removeOpen")) })
        .catch(removeUnchanged)
    } else {
      removeUnchanged()
    }
  }

  return (
    <>
      {drafts.length > 0 && (
        <div className={clsx(rowListClass, "workspace-list mb-3")}>
          {drafts.map((item, index) => {
            const title = item.draft.subject.trim() || t("quizz:draft.untitled")
            const date = formatDraftDate(item.draft.savedAt, locale)
            return (
              <div key={item.key}>
                <ListRow
                  title={title}
                  bodyLabel={title}
                  bodyDescribedBy={date ? `${statusId}-${index}` : undefined}
                  onClick={() => { void resumeDraft(item) }}
                  meta={
                    date ? (
                      <span id={`${statusId}-${index}`} title={formatMoment(item.draft.savedAt, locale)}>
                        {t("quizz:draft.never", { date })}
                      </span>
                    ) : undefined
                  }
                  actions={[
                    {
                      key: "resume",
                      icon: SquarePen,
                      label: t("quizz:draft.resume"),
                      showLabel: true,
                      onClick: () => { void resumeDraft(item) },
                    },
                  ]}
                  overflow={
                    <OverflowMenu
                      actions={[
                        {
                          key: "delete",
                          icon: Trash2,
                          label: t("quizz:leave.remove"),
                          destructive: true,
                          onClick: (event) => {
                            captureFocusTrigger(triggerRef, event)
                            const trigger = event?.currentTarget as { closest?: (selector: string) => HTMLElement | null } | null
                            sectionRef.current = trigger?.closest?.("section") ?? null
                            setPendingDelete(item)
                          },
                        },
                      ]}
                    />
                  }
                />
              </div>
            )
          })}
        </div>
      )}

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null)
        }}
        title={t("quizz:leave.removeTitle")}
        description={t("quizz:leave.removeText")}
        confirmLabel={t("quizz:leave.removeConfirm")}
        onConfirm={() => {
          if (!pendingDelete) return
          setPendingDelete(null)
          void deleteDraft(pendingDelete)
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          const target = triggerRef.current
          triggerRef.current = null
          if (target?.isConnected) target.focus()
          else sectionRef.current?.focus()
        }}
      />

      <AlertDialog
        open={pendingCopy !== null}
        onOpenChange={(open) => {
          if (!open) setPendingCopy(null)
        }}
        title={t("quizz:draft.copyTitle")}
        description={t("quizz:draft.copyText")}
        confirmLabel={t("quizz:draft.openCopy")}
        confirmVariant="primary"
        onConfirm={() => {
          if (!pendingCopy) return
          setPendingCopy(null)
          openDraft(pendingCopy)
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (copyTrigger.current?.isConnected) copyTrigger.current.focus()
          copyTrigger.current = null
        }}
      />
    </>
  )
}

export default QuizzDrafts
