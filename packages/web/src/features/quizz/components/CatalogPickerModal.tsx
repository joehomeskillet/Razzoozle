import { mathToPlain } from "@razzoozle/common/utils/mathText"
import { RichText } from "@razzoozle/web/components/RichText"
import { EVENTS } from "@razzoozle/common/constants"
import type { CatalogEntry } from "@razzoozle/common/types/catalog"
import type { Question } from "@razzoozle/common/types/game"
import Button from "@razzoozle/web/components/Button"
import Checkbox from "@razzoozle/web/components/Checkbox"
import Input from "@razzoozle/web/components/Input"
import Loader from "@razzoozle/web/components/Loader"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import FilterPill from "@razzoozle/web/components/manager/FilterPill"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuizRefusalRequestId } from "@razzoozle/web/features/quizz/components/QuizzEditorHeader"
import { solutionLine } from "@razzoozle/web/features/quizz/components/QuestionPreview"
import EmptyState from "@razzoozle/web/features/manager/components/console/EmptyState"
import { CATALOG_LOAD_FAILED } from "@razzoozle/web/features/manager/components/configurations/catalog/useCatalogSave"
import {
  ACK_TIMEOUT_MS,
  useAckQueue,
} from "@razzoozle/web/features/manager/components/configurations/useAckQueue"
import { TYPE_META_BY_ID } from "@razzoozle/web/lib/questionTypeMeta"
import { ArrowLeft, Library, SearchX } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

const QUIZ_LOAD_TIMEOUT_MS = 15_000

interface CatalogPickerModalProps {
  open: boolean
  onClose: () => void
  /** The ticked questions, without ids, in the order they were ticked. */
  onPick: (questions: Question[]) => void
  /** The questions of the open quiz, to mark the ones it already has. */
  existing: readonly Question[]
  /** The open quiz is not offered as a source for itself. */
  openQuizId?: string | null
}

/** One quiz of "Meine Quizze": loading until it has questions or an error. */
interface LoadedQuiz {
  questions?: Question[]
  error?: string
}

const sameQuestion = (a: Question, b: Question) =>
  a.question.trim() === b.question.trim() &&
  (a.type ?? "choice") === (b.type ?? "choice")

const CatalogPickerModal = ({
  open,
  onClose,
  onPick,
  existing,
  openQuizId,
}: CatalogPickerModalProps) => {
  const { socket } = useSocket()
  const { t } = useTranslation("quizz")
  // null until the first reply: "empty" must not be claimed before that.
  const [entries, setEntries] = useState<CatalogEntry[] | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">("loading")
  const [search, setSearch] = useState("")
  const loadTimeout = useRef<ReturnType<typeof setTimeout>>(undefined)

  const [tab, setTab] = useState<"catalog" | "quizzes">("catalog")
  // Kept across both tabs; the array order is the order of ticking.
  const [selected, setSelected] = useState<{ key: string; question: Question }[]>([])
  const quizList = useManagerStore((state) => state.config?.quizz)
  const [quizSearch, setQuizSearch] = useState("")
  const [quizId, setQuizId] = useState<string | null>(null)
  const [quizzes, setQuizzes] = useState<Record<string, LoadedQuiz>>({})
  const { enqueue } = useAckQueue(EVENTS.QUIZZ.ERROR)
  const getQuizRefusalRequestId = useQuizRefusalRequestId(socket)
  // Replaced on every closing, so late replies are dropped.
  const session = useRef(new AbortController())
  const reads = useRef<(() => void)[]>([])

  // A read left waiting would hold back the next save in the shared queue.
  const dropReads = useCallback(() => {
    session.current.abort()
    session.current = new AbortController()
    reads.current.splice(0).forEach((abandon) => abandon())
  }, [])
  useEffect(() => dropReads, [dropReads])

  const loadQuiz = (id: string) => {
    const { signal } = session.current
    let questions: Question[] | undefined
    setQuizzes((previous) => ({ ...previous, [id]: {} }))
    enqueue(
      [{
        send: ({ fail, abandon }) => {
          if (signal.aborted) return fail("errors:connection.interrupted")
          reads.current.push(abandon)
          socket.emit(EVENTS.QUIZZ.GET, id)
        },
        replies: {
          [EVENTS.QUIZZ.ERROR]: (message) =>
            getQuizRefusalRequestId() === undefined ? message : false,
          [EVENTS.QUIZZ.DATA]: (data) => {
            if (data.id !== id) return false
            questions = data.questions
            return true
          },
        },
        timeoutMs: QUIZ_LOAD_TIMEOUT_MS,
      }],
      ({ error }) => {
        if (signal.aborted) return
        setQuizzes((previous) => ({
          ...previous,
          [id]: error
            ? { error: error === "errors:connection.timeout" ? "quizz:editor.loadError" : error }
            : { questions },
        }))
      },
    )
  }

  const openQuiz = (id: string) => {
    setQuizId(id)
    if (!quizzes[id] || quizzes[id].error) loadQuiz(id)
  }

  const close = () => {
    dropReads()
    setTab("catalog")
    setSelected([])
    setSearch("")
    setQuizSearch("")
    setQuizId(null)
    setQuizzes({})
    onClose()
  }

  const toggle = (key: string, question: Question) => {
    const { id: _id, ...copy } = question as Question & { id?: string }
    setSelected((previous) =>
      previous.some((item) => item.key === key)
        ? previous.filter((item) => item.key !== key)
        : [...previous, { key, question: copy }],
    )
  }

  const insert = () => {
    onPick(selected.map((item) => item.question))
    close()
  }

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

  const questionRow = (key: string, question: Question, tags: string[] = []) => {
    const { icon: TypeIcon, labelKey } = TYPE_META_BY_ID[question.type ?? "choice"]
    const solution = solutionLine(question, t)
    const solutionText = solution ? t("quizz:source.solution", { solution }) : ""

    return (
      <label
        key={key}
        className="flex min-w-0 cursor-pointer items-start gap-3 rounded-theme border-2 border-hairline bg-surface p-3.75"
      >
        <Checkbox
          className="mt-0.5 shrink-0"
          checked={selected.some((item) => item.key === key)}
          onChange={() => toggle(key, question)}
        />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-semibold text-ink">
            {question.question?.includes("\\(") ? <RichText text={question.question} plainFallback /> : question.question}
          </span>
          {solution && (
            <span data-testid="catalog-solution" className="block truncate text-sm text-ink-muted" title={mathToPlain(solution)}>
              {solution.includes("\\(") ? <RichText text={solutionText} plainFallback /> : solutionText}
            </span>
          )}
          <span className="mt-2 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1 rounded-sm bg-surface-3 px-2.5 py-0.5 text-xs font-semibold text-ink-medium">
              <TypeIcon className="size-3.5" aria-hidden />
              {t(labelKey)}
            </span>
            {existing.some((other) => sameQuestion(other, question)) && (
              <span data-testid="picker-already" className="inline-flex items-center rounded-sm border-2 border-hairline px-2.25 py-0.25 text-sm font-semibold text-ink-medium">
                {t("quizz:source.already")}
              </span>
            )}
            {tags.map((tag, tagIndex) => (
              <span
                key={`${tag}-${tagIndex}`}
                className="inline-flex items-center rounded-sm bg-surface-2 px-2.5 py-0.5 text-xs font-semibold text-ink-muted"
              >
                {tag}
              </span>
            ))}
          </span>
        </span>
      </label>
    )
  }

  const catalogView = (
    <>
      <label htmlFor="catalog-picker-search" className="sr-only">
        {t("manager:catalog.search")}
      </label>
      <Input
        ref={searchRef}
        id="catalog-picker-search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={t("manager:catalog.searchPlaceholder")}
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
        <div className="grid gap-3 sm:grid-cols-2">
          {filteredEntries.map((entry) =>
            questionRow(`catalog:${entry.id}`, entry.question, entry.tags),
          )}
        </div>
      )}
    </>
  )

  // As on "Spielen", archived quizzes are not offered.
  const offered = (quizList ?? []).filter((quiz) => !quiz.archived && quiz.id !== openQuizId)
  const namedQuizzes = offered.filter((quiz) =>
    quiz.subject.toLowerCase().includes(quizSearch.trim().toLowerCase()),
  )
  const quiz = offered.find((item) => item.id === quizId)
  const loaded = quiz && quizzes[quiz.id]

  const quizView = quiz ? (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setQuizId(null)}>
          <ArrowLeft aria-hidden />
          {t("quizz:source.back")}
        </Button>
        <h3 className="min-w-0 font-semibold text-ink">{quiz.subject}</h3>
      </div>
      {loaded?.error ? (
        <div className="flex flex-col items-start gap-3 rounded-lg bg-status-offline-bg p-4 text-sm text-status-offline-text">
          <p role="alert">{t(loaded.error)}</p>
          <Button type="button" variant="secondary" onClick={() => loadQuiz(quiz.id)}>
            {t("common:offlinePage.retry")}
          </Button>
        </div>
      ) : !loaded?.questions ? (
        <Loader className="mx-auto my-8 size-10 text-ink-subtle" />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {loaded.questions.map((question, index) =>
            questionRow(`quiz:${quiz.id}:${index}`, question),
          )}
        </div>
      )}
    </>
  ) : (
    <>
      <label htmlFor="quiz-picker-search" className="sr-only">
        {t("manager:quizz.search")}
      </label>
      <Input
        id="quiz-picker-search"
        value={quizSearch}
        onChange={(event) => setQuizSearch(event.target.value)}
        placeholder={t("manager:quizz.searchPlaceholder")}
      />
      {namedQuizzes.length === 0 ? (
        <EmptyState
          icon={offered.length ? SearchX : Library}
          headline={t(offered.length ? "manager:quizz.noResults" : "manager:quizz.none")}
        />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {namedQuizzes.map((item) => (
            <Button key={item.id} type="button" variant="secondary" onClick={() => openQuiz(item.id)}>
              {item.subject}
            </Button>
          ))}
        </div>
      )}
    </>
  )

  return (
    <DialogPanel
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          close()
        }
      }}
      contentId="catalog-picker"
      titleId="catalog-picker-title"
      title={t("quizz:source.title")}
      size="xl"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={close}>
            {t("common:cancel")}
          </Button>
          <Button
            type="button"
            data-testid="picker-insert"
            disabled={selected.length === 0}
            onClick={insert}
          >
            {t("quizz:source.insert", { count: selected.length })}
          </Button>
        </>
      }
    >
      <div className="mt-2 flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <FilterPill active={tab === "catalog"} onClick={() => setTab("catalog")}>
            {t("quizz:source.catalog")}
          </FilterPill>
          <FilterPill active={tab === "quizzes"} onClick={() => setTab("quizzes")}>
            {t("quizz:source.quizzes")}
          </FilterPill>
        </div>
        {tab === "catalog" ? catalogView : quizView}
      </div>
    </DialogPanel>
  )
}

export default CatalogPickerModal
