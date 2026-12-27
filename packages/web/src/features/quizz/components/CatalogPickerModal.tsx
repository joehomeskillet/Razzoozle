import { EVENTS } from "@razzoozle/common/constants"
import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { solutionLine } from "@razzoozle/web/features/quizz/components/QuestionPreview"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import { CATALOG_LOAD_FAILED } from "@razzoozle/web/features/manager/components/configurations/catalog/useCatalogSave"
import { ACK_TIMEOUT_MS } from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import { Library, SearchX } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

interface CatalogPickerModalProps {
  open: boolean
  onClose: () => void
  onPick: (q: Question) => void
}

const CatalogPickerModal = ({
  open,
  onClose,
  onPick,
}: CatalogPickerModalProps) => {
  const { socket } = useSocket()
  const { t } = useTranslation("quizz")
  // null until the first reply: "empty" must not be claimed before that.
  const [entries, setEntries] = useState<CatalogEntry[] | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading")
  const [search, setSearch] = useState("")
  const loadTimeout = useRef<ReturnType<typeof setTimeout>>(undefined)

  const requestCatalog = useCallback(() => {
    clearTimeout(loadTimeout.current)
    setLoadState("loading")
    // Older servers deliver DATA/ERROR events without acknowledging the list request.
    loadTimeout.current = setTimeout(() => setLoadState("failed"), ACK_TIMEOUT_MS)
    socket.emit(EVENTS.CATALOG.LIST)
  }, [socket])

  useEvent(
    EVENTS.CATALOG.DATA,
    useCallback((nextEntries: CatalogEntry[]) => {
      if (!open) return
      clearTimeout(loadTimeout.current)
      setEntries(nextEntries)
      setLoadState("ready")
    }, [open]),
  )

  useEvent(
    EVENTS.CATALOG.ERROR,
    useCallback((message: string) => {
      if (open && message === CATALOG_LOAD_FAILED) {
        clearTimeout(loadTimeout.current)
        setLoadState("failed")
      }
    }, [open]),
  )

  useEffect(() => {
    if (open) {
      requestCatalog()
      return () => clearTimeout(loadTimeout.current)
    }
  }, [open, requestCatalog])

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase()

    if (!q) {
      return entries ?? []
    }

    return (entries ?? []).filter((entry) => {
      const question = entry.question.question.toLowerCase()
      const tags = entry.tags ?? []

      return (
        question.includes(q) ||
        solutionLine(entry.question, t)?.toLowerCase().includes(q) ||
        tags.some((tag) => tag.toLowerCase().includes(q))
      )
    })
  }, [entries, search, t])

  return (
    <DialogPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose()
        }
      }}
      contentId="catalog-picker"
      titleId="catalog-picker-title"
      title={t("manager:catalog.insertTitle")}
      scrollable
      footer={
        <Button type="button" variant="secondary" onClick={onClose}>
          {t("common:cancel")}
        </Button>
      }
    >
      <div className="mt-4 flex flex-col gap-3">
        <label htmlFor="catalog-picker-search" className="sr-only">
          {t("manager:catalog.search")}
        </label>
        <Input
          ref={searchRef}
          id="catalog-picker-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("manager:catalog.searchPlaceholder")}
          className="min-h-11 w-full rounded-xl bg-white"
        />

        {loadState === "failed" && (
          <div className="flex flex-col items-start gap-3 rounded-lg bg-status-offline-bg p-4 text-sm text-status-offline-text">
            <p role="alert">{t(CATALOG_LOAD_FAILED)}</p>
            <Button type="button" variant="secondary" onClick={requestCatalog}>
              {t("common:offlinePage.retry")}
            </Button>
          </div>
        )}
        {loadState === "loading" && <Loader className="mx-auto my-8 size-10 text-ink-subtle" />}
        {loadState !== "ready" && !!entries?.length && (
          <p className="text-sm text-ink-medium">{t("quizz:picker.lastLoaded")}</p>
        )}
        {(!entries?.length && loadState !== "ready") ? null : filteredEntries.length === 0 ? (
          !entries?.length ? (
            <EmptyState
              icon={Library}
              headline={t("manager:catalog.emptyHeadline")}
              hint={t("manager:catalog.empty")}
            />
          ) : (
            <EmptyState
              icon={SearchX}
              headline={t("manager:catalog.noResults")}
              action={{
                label: t("quizz:picker.clearSearch"),
                onClick: () => {
                  setSearch("")
                  searchRef.current?.focus()
                },
              }}
            />
          )
        ) : (
          <div className="space-y-3">
            {filteredEntries.map((entry) => {
              const { icon: TypeIcon, labelKey } =
                TYPE_META_BY_ID[entry.question.type ?? "choice"]
              const solution = solutionLine(entry.question, t)

              return (
                <div
                  key={entry.id}
                  className="flex flex-col gap-3 rounded-theme border border-hairline bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 font-semibold text-ink">
                      {entry.question.question}
                    </p>
                    {solution && (
                      <p data-testid="catalog-solution" className="truncate text-sm text-ink-muted" title={solution}>{solution}</p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface-3 px-2.5 py-0.5 text-xs font-semibold text-ink-medium">
                        <TypeIcon className="size-3.5" aria-hidden />
                        {t(labelKey)}
                      </span>
                      {(entry.tags ?? []).map((tag, tagIndex) => (
                        <span
                          key={`${tag}-${tagIndex}`}
                          className="inline-flex items-center rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-ink-muted"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    className="shrink-0"
                    onClick={() => {
                      onPick(entry.question)
                      onClose()
                    }}
                  >
                    {t("manager:catalog.insert")}
                  </Button>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </DialogPanel>
  )
}

export default CatalogPickerModal
