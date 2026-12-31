import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { Question, QuizzWithId } from "@razzoozle/common/types/game"
import { readQuizCover } from "@razzoozle/common/validators/quizz"
import {
  BOOLEAN_LOCALE_LABELS,
  buildTypePatch,
  type QuestionTypeKey,
  type VokabelDraft,
} from "@razzoozle/web/features/quizz/questionTypeTransition"
import i18n from "i18next"
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react"
import { v7 as uuid } from "uuid"

export type QuestionWithId = Question & {
  id: string
  /** Editor-only: stored in local drafts, dropped by projectQuestionForSave. */
  vokabel?: VokabelDraft
  /** Pending text for the sequencing editor, excluded from the saved quiz. */
  sequencingDraft?: string
  /** Typed sentence whose chunks are not updated yet, excluded from the saved quiz. */
  sentenceDraft?: string
  /** Non-empty chunks before the first manual edit while a sentence draft is open. */
  sentenceDraftChunks?: string[]
  /** Typed link awaiting a media type, excluded from the saved quiz. */
  mediaUrlDraft?: string
}

interface QuizzEditorContextType {
  /** Server id of the quiz; null until a new quiz has been saved once. */
  quizzId: string | null
  /** Server version of the last loaded/saved state; null if the server sends none. */
  updatedAt: string | null
  /**
   * True for manager-side editor mounts, false for the public /submit page.
   * Gates manager-only affordances (e.g. the media-library picker, which
   * relies on the withAuth-gated MEDIA.LIST event).
   */
  isManager: boolean
  subject: string
  setSubject: (_subject: string) => void
  themeId: string
  setThemeId: (_themeId: string) => void
  cover?: string | null
  setCover: (cover: string | null) => void
  questions: QuestionWithId[]
  currentIndex: number
  currentQuestion: QuestionWithId
  setCurrentIndex: (_index: number) => void
  addQuestion: (type?: QuestionTypeKey) => void
  applyToQuestions: (target: "all" | readonly string[], patch: QuestionSettings) => number
  isStartQuestion: boolean
  restoreQuestions: (questions: Question[], currentIndex?: number) => void
  undoKind?: "delete" | "deleteMany" | "type" | "move" | "duplicate" | "settings" | "cover"
  /** Current position of the (first) question that undo() brings back. */
  undoIndex?: number
  undo: (scope?: "list") => void
  removeQuestion: (_index: number) => void
  removeQuestions: (_indices: number[]) => void
  reorderQuestions: (_from: number, _to: number) => void
  /** `blank` marks a type change of a question without any content, so it needs no undo. */
  updateQuestion: (_index: number, _updates: Partial<QuestionWithId>, _blank?: boolean) => void
  /**
   * Patch a question by its editor id, for async results that may land after
   * the selection or order changed. No-op if the question is gone.
   */
  updateQuestionById: (_id: string, _patch: Partial<Omit<QuestionWithId, "id">>) => void
  /** Patch a question with content from the AI. Its form starts over, without older offers to undo. */
  applySuggestion: (_id: string, _patch: Partial<Omit<QuestionWithId, "id">>) => void
  /** Changes with every suggestion taken over. */
  suggestionCount: number
  /**
   * Insert complete questions at `index` with fresh editor ids (never merged
   * with the defaults) and select the first inserted one.
   */
  insertQuestions: (_index: number, _questions: Question[]) => void
  /**
   * Replace one question with one or more complete questions in a single state
   * update. Selects the first replacement if the replaced question was
   * selected, otherwise the selection stays on the same question. An empty list
   * or an unknown id is a no-op. Every replacement gets a fresh id, so nothing
   * kept for the old question reaches it. Returns the id of the first one.
   */
  replaceQuestionWithMany: (_id: string, _questions: Question[]) => string | undefined
  /** Copy a question directly behind itself and select the copy. */
  duplicateQuestion: (_id: string) => void
  /**
   * Silent update: applies a patch to a question without marking the editor as dirty.
   * Used for internal normalization (e.g., self-healing posSet on mount) where the
   * change should not trigger beforeunload prompts.
   *
   * IMPORTANT: Only updates the saved snapshot if the editor is currently pristine.
   * This prevents accidentally absorbing unrelated unsaved edits from other questions.
   * If already dirty, leaves the snapshot unchanged so beforeunload protection remains
   * active and user changes are not silently lost.
   */
  silentUpdateQuestion: (_index: number, _updates: Partial<QuestionWithId>) => void
  /** True when the editor state diverges from the last-saved snapshot. */
  isDirty: boolean
  /**
   * Opaque snapshot of the state this render sees. Take it together with the
   * data being sent and hand it to markSaved() once the server confirms.
   * Pass `questions` and `subject` if the save itself changes them in the same step.
   */
  createSnapshot: (_questions?: QuestionWithId[], _subject?: string) => string
  /**
   * Re-baseline the dirty snapshot after a successful save. Pass the `snapshot`
   * taken when the request was sent: edits made while it was in flight then stay
   * unsaved. Without a snapshot the current state becomes the baseline.
   * Pass the corresponding question IDs to confirm a pending type change.
   * `id`/`updatedAt` adopt the server's values; omitted ones are kept.
   */
  markSaved: (_saved?: SavedState) => void
}

interface SavedState {
  id?: string
  updatedAt?: string
  snapshot?: string
  questionIds?: readonly string[]
}

const QuizzEditorContext = createContext<QuizzEditorContextType | null>(null)

const defaultQuestion = (): QuestionWithId => ({
  id: uuid(),
  question: "",
  // Default to four answer slots (A–D), the classic quiz layout. The editor
  // caps answers at [2,4]; "Remove answer" drops unwanted slots down to 2.
  answers: ["", "", "", ""],
  solutions: [],
  cooldown: 5,
  time: 20,
})

/**
 * Saving stores 0 for the unused words of a Wortarten question. Here that is no
 * choice (-1): switched on again, such a word must not pass as the first class.
 */
const withoutPlaceholders = (q: Question): Question => {
  if (q.type !== "wortarten" || !q.solutions || !q.disabledTokens?.length) return q
  const unused = new Set(q.disabledTokens)

  return {
    ...q,
    solutions: q.solutions.map((solution, i) =>
      solution === 0 && unused.has(i) ? -1 : solution,
    ),
  }
}

const toQuestionWithId = (q: Question): QuestionWithId => ({
  ...withoutPlaceholders(q),
  id: uuid(),
})

/**
 * Stable serialization of the editor state used for dirty-tracking. The
 * editor-local `id` on each question is regenerated on load and carries no
 * persisted meaning, so it is stripped to avoid false-positive dirtiness.
 */
const snapshotOf = (
  subject: string,
  themeId: string,
  questions: QuestionWithId[],
  cover?: string | null,
): string =>
  JSON.stringify({
    subject,
    themeId,
    cover: cover ?? undefined,
    questions: questions.map(({ id: _id, ...rest }) => rest),
  })

const settingKeys = ["time", "cooldown", "bonus", "practice"] as const
type QuestionSettings = Partial<Pick<Question, (typeof settingKeys)[number]>>
const scoringMode = ({ bonus, practice }: QuestionSettings) => practice ? "none" : bonus ? "double" : "normal"

// Questions and selection change together, so they live in one state: every
// operation computes both from the same latest list, never from a stale render.
interface Deck {
  questions: QuestionWithId[]
  currentIndex: number
  // A move or copy can coexist with the explicit offer to restore a question's type.
  listChange?: { kind: "move" | "duplicate"; from: number; to: number }
  // A deletion ends with the next structural change, so its positions stay valid.
  // A type change is found by the id of its question. It ends with the next edit
  // of that question, which undo would lose, and once it is saved.
  previous?: {
    kind: "delete" | "type"
    entries: { index: number; question: QuestionWithId }[]
  } | {
    kind: "cover"
    before: string | null
  } | {
    kind: "settings"
    byId: Map<string, { before: QuestionSettings; after: QuestionSettings }>
  }
}

// Always yields a usable array index: fractions are cut like slice() does and
// NaN becomes 0.
const clamp = (value: number, max: number): number =>
  Math.min(Math.max(0, Math.trunc(value) || 0), max)

const typeChangeIndex = ({ questions, previous }: Deck): number =>
  previous?.kind === "type" ? questions.findIndex((q) => q.id === previous.entries[0].question.id) : -1

/** The deck after questions were added, moved or replaced. */
const restructured = (
  { previous }: Deck, questions: QuestionWithId[], currentIndex: number, listChange?: Deck["listChange"],
): Deck => {
  const next = { questions, currentIndex, listChange, previous }
  return typeChangeIndex(next) < 0 ? { questions, currentIndex, listChange } : next
}

type QuizzEditorProviderProps = PropsWithChildren<{
  initialData?: QuizzWithId & { updatedAt?: string }
  isManager?: boolean
}>

type QuizzEditorStateProps = QuizzEditorProviderProps & {
  onServerId: (_id: string) => void
}

const QuizzEditorState = ({
  children,
  initialData,
  isManager = true,
  onServerId,
}: QuizzEditorStateProps) => {
  const [quizzId, setQuizzId] = useState(initialData?.id ?? null)
  const [updatedAt, setUpdatedAt] = useState(initialData?.updatedAt ?? null)
  const initialSubject = initialData?.subject ?? ""
  const [subject, setSubject] = useState(initialSubject)
  const [themeId, setThemeId] = useState(initialData?.themeId ?? "")
  const [cover, setCoverValue] = useState<string | null | undefined>(() => readQuizCover.safeParse(initialData?.cover).data)
  const [deck, setDeck] = useState<Deck>(() => ({
    questions: initialData?.questions.length
      ? initialData.questions.map(toQuestionWithId)
      : [defaultQuestion()],
    currentIndex: 0,
  }))
  const { questions, currentIndex, previous, listChange } = deck
  const [suggestionCount, setSuggestionCount] = useState(0)
  const [startQuestion] = useState(() => !initialData ? questions[0] : undefined)

  // Last-saved baseline. Seeded from initialData (or the default new-quizz
  // state) on first render and re-baselined on save-success via markSaved().
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    snapshotOf(
      initialSubject,
      initialData?.themeId ?? "",
      questions,
      cover,
    ),
  )

  const isDirty = useMemo(
    () => snapshotOf(subject, themeId, questions, cover) !== savedSnapshot,
    [subject, themeId, questions, cover, savedSnapshot],
  )

  // Only clear a saved choice. Undoing a temporary choice must preserve a newer, unknown motif.
  const coverForWrite = useMemo(
    () => cover === null && !JSON.parse(savedSnapshot).cover ? undefined : cover,
    [cover, savedSnapshot],
  )

  const createSnapshot = useCallback(
    (list = questions, title = subject) => snapshotOf(title, themeId, list, cover),
    [subject, themeId, questions, cover],
  )

  const markSaved = useCallback(
    (saved: SavedState = {}) => {
      setSavedSnapshot(saved.snapshot ?? createSnapshot())
      const sentQuestions = saved.snapshot && saved.questionIds
        ? (JSON.parse(saved.snapshot) as { questions: Question[] }).questions
        : undefined
      setDeck((prev) => {
        const retyped = prev.questions[typeChangeIndex(prev)]
        if (!retyped) return prev
        if (saved.snapshot) {
          const { id, ...content } = retyped
          const sentIndex = saved.questionIds?.indexOf(id) ?? -1
          if (JSON.stringify(sentQuestions?.[sentIndex]) !== JSON.stringify(content)) return prev
        }
        return { ...prev, previous: undefined }
      })

      if (saved.id !== undefined) {
        setQuizzId(saved.id)
        onServerId(saved.id)
      }

      if (saved.updatedAt !== undefined) {
        setUpdatedAt(saved.updatedAt)
      }
    },
    [createSnapshot, onServerId],
  )

  // Clamp at read so currentQuestion is NEVER undefined, even if a caller sets
  // an out-of-range index — consumers read currentQuestion.type directly.
  const currentQuestion = questions[clamp(currentIndex, questions.length - 1)]

  const setCurrentIndex = useCallback((index: number) => {
    setDeck((prev) => ({ ...prev, currentIndex: index }))
  }, [])

  const addQuestion = (type?: QuestionTypeKey) => {
    const defaults = defaultQuestion()
    const labels = type === "boolean"
      ? BOOLEAN_LOCALE_LABELS[(i18n.resolvedLanguage ?? i18n.language ?? "").split("-")[0]]
      : undefined
    const fresh = type ? {
      ...defaults,
      ...buildTypePatch(defaults, type, labels && { booleanAnswers: [labels.true, labels.false] }),
    } : defaults

    setDeck((prev) => {
      const { questions: list } = prev
      const current = clamp(prev.currentIndex, list.length - 1)
      const { cooldown, time, bonus, practice, type: sourceType } = list[current]
      const scoring = isUnscoredQuestionType(fresh.type) || isUnscoredQuestionType(sourceType) ? {} : { bonus, practice }
      const added = { ...fresh, cooldown, time, ...scoring }
      if (type && !quizzId && list.length === 1 && list[0] === startQuestion) {
        return restructured(prev, [added], 0)
      }
      const at = current + 1
      return restructured(prev, [...list.slice(0, at), added, ...list.slice(at)], at)
    })
  }

  const applyToQuestions = (target: "all" | readonly string[], patch: QuestionSettings) => {
    const ids = target === "all" ? null : new Set(target)
    const changedKeys = (question: QuestionWithId) => {
      if (ids && !ids.has(question.id)) return []
      const scoringChanged = !isUnscoredQuestionType(question.type) &&
        scoringMode(question) !== scoringMode({ ...question, ...patch })
      return settingKeys.filter((key) =>
        key === "bonus" || key === "practice"
          ? scoringChanged
          : Object.hasOwn(patch, key) && patch[key] !== question[key],
      )
    }
    const count = questions.filter((question) => changedKeys(question).length > 0).length
    if (!count) return 0

    setDeck((prev) => {
      const byId = new Map<string, { before: QuestionSettings; after: QuestionSettings }>()
      const next = prev.questions.map((question) => {
        const keys = changedKeys(question)
        if (!keys.length) return question
        const before = Object.fromEntries(keys.map((key) => [key, question[key]]))
        const after = Object.fromEntries(keys.map((key) => [key, Object.hasOwn(patch, key) ? patch[key] : question[key]]))
        byId.set(question.id, { before, after })
        return { ...question, ...after }
      })
      if (!byId.size) return prev
      return { questions: next, currentIndex: prev.currentIndex, previous: { kind: "settings", byId } }
    })
    return count
  }

  const restoreQuestions = (draft: Question[], index = 0) => {
    if (draft.length) setDeck({ questions: draft.map(toQuestionWithId), currentIndex: clamp(index, draft.length - 1) })
  }

  const setCover = (next: string | null) => {
    if (next === (cover ?? null)) return
    setCoverValue(next)
    setDeck((prev) => ({ ...prev, listChange: undefined, previous: { kind: "cover", before: cover ?? null } }))
  }

  const undo = (scope?: "list") => {
    if (previous?.kind === "cover") {
      setCoverValue(previous.before)
      setDeck((prev) => ({ ...prev, previous: undefined }))
      return
    }
    setDeck((prev) => {
      if (prev.listChange && (scope === "list" || !prev.previous)) {
        const { kind, from, to } = prev.listChange
        const restored = [...prev.questions]
        const [question] = restored.splice(to, 1)
        if (kind === "move") restored.splice(from, 0, question)
        return restructured(prev, restored, from)
      }
      if (!prev.previous || prev.previous.kind === "cover" || (scope === "list" && prev.previous.kind === "type")) return prev
      const { kind } = prev.previous
      if (kind === "settings") {
        const { byId } = prev.previous
        const restored = prev.questions.map((question) => {
          const change = byId.get(question.id)
          if (!change) return question
          const sameScoring = scoringMode(question) === scoringMode(change.after)
          const keys = settingKeys.filter((key) => Object.hasOwn(change.after, key) &&
            (key === "bonus" || key === "practice" ? sameScoring : question[key] === change.after[key]))
          return { ...question, ...Object.fromEntries(keys.map((key) => [key, change.before[key]])) }
        })
        return { questions: restored, currentIndex: prev.currentIndex }
      }
      const { entries } = prev.previous
      const restored = [...prev.questions]
      if (kind === "type") {
        const at = typeChangeIndex(prev)
        restored[at] = entries[0].question
        return { questions: restored, currentIndex: at }
      }
      for (const { index, question } of entries) restored.splice(index, 0, question)
      return { questions: restored, currentIndex: entries[0].index }
    })
  }

  const insertQuestions = (index: number, added: Question[]) => {
    if (added.length === 0) {
      return
    }

    const inserted = added.map(toQuestionWithId)

    setDeck((prev) => {
      const { questions: list } = prev
      const at = clamp(index, list.length)

      return restructured(prev, [...list.slice(0, at), ...inserted, ...list.slice(at)], at)
    })
  }

  const replaceQuestionWithMany = (id: string, replacements: Question[]) => {
    // An empty replacement could leave the quiz without any question.
    if (replacements.length === 0) {
      return undefined
    }

    const inserted = replacements.map(toQuestionWithId)

    setDeck((prev) => {
      const at = prev.questions.findIndex((q) => q.id === id)

      if (at === -1) {
        return prev
      }

      return restructured(
        prev,
        [
          ...prev.questions.slice(0, at),
          ...inserted,
          ...prev.questions.slice(at + 1),
        ],
        prev.currentIndex > at
          ? prev.currentIndex + inserted.length - 1
          : prev.currentIndex,
      )
    })

    return inserted[0].id
  }

  const duplicateQuestion = (id: string) => {
    const copyId = uuid()

    setDeck((prev) => {
      const at = prev.questions.findIndex((q) => q.id === id)

      if (at === -1) {
        return prev
      }

      return restructured(
        prev,
        [
          ...prev.questions.slice(0, at + 1),
          { ...prev.questions[at], id: copyId },
          ...prev.questions.slice(at + 1),
        ],
        at + 1,
        { kind: "duplicate", from: at, to: at + 1 },
      )
    })
  }

  const removeQuestions = (indices: number[]) => {
    setDeck((prev) => {
      const { questions: list, currentIndex: current } = prev
      const removalSet = new Set(
        indices.filter((i) => Number.isInteger(i) && i >= 0 && i < list.length),
      )

      // Never remove every question (quizzValidator requires >=1): if the
      // selection would empty the quiz, keep its lowest-index slide.
      if (removalSet.size >= list.length) {
        removalSet.delete(Math.min(...removalSet))
      }

      if (removalSet.size === 0) {
        return prev
      }

      // How many removed entries sit at or before the current slide — shifts
      // currentIndex so it tracks the same logical slide (or its predecessor
      // when the current slide itself was removed).
      const removedBeforeOrAt = [...removalSet].filter(
        (i) => i <= current,
      ).length

      return {
        previous: {
          kind: "delete",
          entries: list.flatMap((question, index) => removalSet.has(index) ? [{ question, index }] : []),
        },
        questions: list.filter((_, i) => !removalSet.has(i)),
        currentIndex: clamp(
          current - removedBeforeOrAt,
          list.length - removalSet.size - 1,
        ),
      }
    })
  }

  const removeQuestion = (index: number) => {
    removeQuestions([index])
  }

  const reorderQuestions = (from: number, to: number) => {
    setDeck((prev) => {
      const next = [...prev.questions]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)

      return restructured(prev, next, to, { kind: "move", from, to })
    })
  }

  const updateQuestion = (target: number | string, updates: Partial<QuestionWithId>, blank = false) => {
    setDeck((prev) => {
      const index = typeof target === "number" ? target : prev.questions.findIndex((q) => q.id === target)
      const question = prev.questions[index]
      if (!question) return prev
      const next = { ...question, ...updates, id: question.id }
      // Without the field, the answer counts roughly as before it existed.
      if (next.precision === undefined) delete next.precision
      const changedType = (question.type ?? "choice") !== (next.type ?? "choice")
      return {
        ...prev,
        // Undoing a copy after editing it would silently discard the edits.
        listChange: prev.listChange?.kind === "duplicate" && prev.listChange.to === index
          ? undefined : prev.listChange,
        previous: changedType && !blank
          ? { kind: "type", entries: [{ question, index }] }
          : typeChangeIndex(prev) === index ? undefined : prev.previous,
        questions: prev.questions.map((q, i) => i === index ? next : q),
      }
    })
  }

  const applySuggestion = (id: string, patch: Partial<QuestionWithId>) => {
    updateQuestion(id, patch)
    setSuggestionCount((count) => count + 1)
  }

  const silentUpdateQuestion = (index: number, updates: Partial<QuestionWithId>) => {
    // Apply the patch to the questions state
    const updatedQuestions = questions.map((q, i) =>
      i === index ? { ...q, ...updates } : q
    )
    setDeck((prev) => ({ ...prev, questions: updatedQuestions }))
    // Only update the saved snapshot if the editor is currently pristine.
    // This allows mount-normalization to fix structural issues (#28) without
    // absorbing unrelated user edits. If already dirty, leave the snapshot alone
    // so beforeunload remains sharp and preserves pending user changes.
    if (!isDirty) {
      setSavedSnapshot(snapshotOf(subject, themeId, updatedQuestions, cover))
    }
  }

  return (
    <QuizzEditorContext.Provider
      value={{
        quizzId,
        updatedAt,
        isManager,
        subject,
        setSubject,
        themeId,
        setThemeId,
        cover: coverForWrite,
        setCover,
        questions,
        currentIndex,
        currentQuestion,
        setCurrentIndex,
        addQuestion,
        applyToQuestions,
        isStartQuestion: !quizzId && questions.length === 1 && currentQuestion === startQuestion,
        restoreQuestions,
        undoKind: previous?.kind === "delete" && previous.entries.length > 1 ? "deleteMany" : previous?.kind ?? listChange?.kind,
        undoIndex: previous?.kind === "type" ? typeChangeIndex(deck) : previous?.kind === "delete" ? previous.entries[0].index : listChange?.to,
        undo,
        removeQuestion,
        removeQuestions,
        reorderQuestions,
        updateQuestion,
        updateQuestionById: updateQuestion,
        applySuggestion,
        suggestionCount,
        insertQuestions,
        replaceQuestionWithMany,
        duplicateQuestion,
        silentUpdateQuestion,
        isDirty,
        createSnapshot,
        markSaved,
      }}
    >
      {children}
    </QuizzEditorContext.Provider>
  )
}

/**
 * Holds the draft of one quiz. Loading a quiz with another id starts over with
 * its data; the same id delivered again keeps the draft. That includes an id
 * adopted through markSaved(): the first save of a new quiz keeps the draft
 * even when the caller then passes the saved quiz as initialData.
 */
export const QuizzEditorProvider = (props: QuizzEditorProviderProps) => {
  const loadedId = props.initialData?.id
  // `key` identifies the draft, `serverId` the quiz it currently belongs to.
  const [draft, setDraft] = useState({ key: 0, loadedId, serverId: loadedId })

  if (loadedId !== draft.loadedId) {
    setDraft({
      key: loadedId === draft.serverId ? draft.key : draft.key + 1,
      loadedId,
      serverId: loadedId,
    })
  }

  // A late confirmation for a draft that was already left must not count.
  const onServerId = useCallback(
    (serverId: string) => {
      setDraft((prev) =>
        prev.key === draft.key ? { ...prev, serverId } : prev,
      )
    },
    [draft.key],
  )

  return <QuizzEditorState key={draft.key} {...props} onServerId={onServerId} />
}

export const useQuizzEditor = () => {
  const ctx = useContext(QuizzEditorContext)

  if (!ctx) {
    throw new Error("useQuizzEditor must be used inside QuizzEditorProvider")
  }

  return ctx
}
