import { EVENTS } from "@razzoozle/common/constants"
import type { GameSummary, QuizzMeta } from "@razzoozle/common/types/game"
import { STATUS } from "@razzoozle/common/types/game/status"
import { InlineNotice } from "@razzoozle/web/components/manager/InlineNotice"
import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import {
  EmptyState,
  SearchField,
  SelectableRow,
} from "@razzoozle/web/features/manager/components/console"
import { listMotion } from "@razzoozle/web/features/manager/components/console/listMotion"
import { rowListClass } from "@razzoozle/web/features/manager/components/console/rowStyles"
import { useClassManager } from "@razzoozle/web/features/manager/components/configurations/klassen/useClassManager"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { formatDay } from "@razzoozle/web/utils/formatWhen"
import { matchesWords } from "@razzoozle/web/utils/searchWords"
import { useNavigate, useSearch } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import AssignmentCreateDialog from "./assignments/AssignmentCreateDialog"
import { OptionsDialog } from "./play/OptionsDialog"
import {
  defaultPlayOptions,
  loadPlayOptions,
  normalizePlayOptions,
  savePlayOptions,
  summarizeOptions,
  toSelectedModes,
  type PlayOptions,
} from "./play/playOptions"
import { ALL_OPTIONS_BUTTON_ID, StartSheet } from "./play/StartSheet"
import { compareQuizzes, QuizSortSelect, useQuizSort } from "./quizzes/quizSort"

const SEARCH_ID = "play-quizz-search"
const OPTIONS_BUTTON_ID = "play-options-panel-trigger"

/**
 * The start that was sent or interrupted without an answer, kept across a tab
 * change. The next one asks for the running games first. Exactly the same start
 * keeps its number, so the server opens one game for both.
 */
let unanswered: { start?: string; requestId?: number; socketId?: string } | undefined

const ConfigSelectQuizz = () => {
  const { socket, isConnected } = useSocket()
  const config = useConfig()
  const navigate = useNavigate()
  const { again, ended } = useSearch({ strict: false })
  const { classes } = useClassManager()
  const { t, i18n } = useTranslation()
  const username = useManagerStore((state) => state.username)
  const setGameId = useManagerStore((state) => state.setGameId)
  const setInviteCode = useManagerStore((state) => state.setInviteCode)
  const setStatus = useManagerStore((state) => state.setStatus)
  const [selectedId, setSelected] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const { sortKey, setSortKey } = useQuizSort()
  const [optionsOpen, setOptionsOpen] = useState(false)
  const optionsOpener = useRef(OPTIONS_BUTTON_ID)
  const [assignmentQuiz, setAssignmentQuiz] = useState<QuizzMeta | null>(null)
  const [running, setRunning] = useState<GameSummary>()
  const [classesLoaded, setClassesLoaded] = useState(false)
  // True from the start until the server answers it.
  const [isOpeningLobby, setIsOpeningLobby] = useState(false)
  /** Why the lobby did not open. */
  const [startError, setStartError] = useState<string | null>(null)
  /** The own running game held a start back. */
  const [heldBack, setHeldBack] = useState(false)
  // The create request that waits for its answer. `only`: no other start of this
  // connection can still be answered.
  const openRequest = useRef<{ requestId: number; only: boolean }>(undefined)
  // The quiz that waits for the list of running games.
  const quizToCheck = useRef<string>(undefined)
  // After «Spielen» in a list the class may already wait in a lobby. A second
  // game would leave it behind, so the next start asks first.
  const mayRunAlready = useRef(false)

  const list = useMemo(
    () => config.quizz.filter((quiz) => !quiz.archived).sort(compareQuizzes(sortKey)),
    [config.quizz, sortKey],
  )
  const filteredList = useMemo(
    () => list.filter((quiz) => matchesWords(search, quiz.subject)),
    [list, search],
  )
  const selectedQuiz = filteredList.find((quiz) => quiz.id === selectedId) ?? null
  const selected = selectedQuiz?.id ?? null

  useEffect(() => {
    if (selectedId && !selected) setSelected(null)
  }, [selectedId, selected])

  // The last choice of this account. Checked again whenever an admin changes
  // the settings, so a game never starts with something no longer allowed.
  const [choice, setChoice] = useState<{ username: string | null; options: PlayOptions }>()
  const knownClasses = classesLoaded ? classes : null
  const options = useMemo(() => {
    if (choice?.username === username) return normalizePlayOptions(choice.options, config, knownClasses)
    return username ? loadPlayOptions(username, config, knownClasses) : defaultPlayOptions(config)
  }, [choice, username, config, knownClasses])
  // A game must not open without the remembered class, only because its list is late.
  const checkingClass = options.classId !== null && !classesLoaded
  const changeOptions = (next: PlayOptions) => {
    const allowed = normalizePlayOptions(next, config, knownClasses)
    setChoice({ username, options: allowed })
    if (username) savePlayOptions(username, allowed)
  }
  const openOptions = (opener: string) => {
    optionsOpener.current = opener
    setOptionsOpen(true)
  }

  const handleSelect = (id: string) => () => {
    setSelected(id)
    setStartError(null)
    setHeldBack(false)
  }

  const handleQuizListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key, currentTarget, target } = event
    const forward = key === "ArrowRight" || key === "ArrowDown"
    const backward = key === "ArrowLeft" || key === "ArrowUp"
    if (!forward && !backward) return

    const radios = Array.from(currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]'))
    const index = radios.findIndex((radio) => radio === target)
    if (index < 0) return

    event.preventDefault()
    const next = radios[(index + (forward ? 1 : -1) + radios.length) % radios.length]
    if (next === target) return
    next.focus()
    next.click()
  }

  // Reads only the options in force, never the draft of the open dialog.
  const createGame = (quizzId: string) => {
    const request = {
      quizzId,
      selectedModes: toSelectedModes(options, config),
      classId: options.classId === null ? undefined : Number(options.classId),
    }
    const start = JSON.stringify(request)
    const earlier = unanswered
    const requestId = (earlier?.start === start && earlier.requestId) ||
      crypto.getRandomValues(new Uint32Array(1))[0]
    mayRunAlready.current = false
    unanswered = { start, requestId, socketId: socket.id }
    openRequest.current = { requestId, only: !earlier || earlier.socketId !== socket.id }
    socket.emit(EVENTS.GAME.CREATE, { ...request, requestId })
  }

  const openLobby = (quizzId: string) => {
    if (isOpeningLobby) return
    setHeldBack(false)
    if (!list.some((quiz) => quiz.id === quizzId)) {
      setStartError(t("errors:quizz.notFound"))
      return
    }
    // The socket would keep the request and open a lobby at some later moment.
    if (!isConnected) {
      mayRunAlready.current = true
      setStartError(t("errors:connection.offline"))
      return
    }

    setStartError(null)
    setIsOpeningLobby(true)
    if (mayRunAlready.current || unanswered) {
      quizToCheck.current = quizzId
      socket.emit(EVENTS.MANAGER.LIST_GAMES)
    } else {
      createGame(quizzId)
    }
  }

  // The server refuses a create (hourly limit, inactive class) with this event.
  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message, params) => {
    unanswered = undefined
    openRequest.current = undefined
    quizToCheck.current = undefined
    setIsOpeningLobby(false)
    setStartError(t(message, params))
  })

  useEvent(EVENTS.MANAGER.GAME_CREATED, ({ gameId, inviteCode, teamCount, requestId }) => {
    const open = openRequest.current
    // An older server names no request, so its answer has to fit without doubt.
    if (!open || (requestId === undefined ? !open.only : requestId !== open.requestId)) {
      if (open && requestId === undefined) {
        // It may have been the answer to this start. Do not wait for another.
        openRequest.current = undefined
        setIsOpeningLobby(false)
      }
      // Not the start this page waits for: offer the game as running instead.
      socket.emit(EVENTS.MANAGER.LIST_GAMES)
      return
    }
    unanswered = undefined
    openRequest.current = undefined
    setGameId(gameId)
    setInviteCode(inviteCode)
    setStatus(STATUS.SHOW_ROOM, {
      text: "game:waitingForPlayers",
      inviteCode,
      teamCount,
    })
    void navigate({ to: "/party/manager/$gameId", params: { gameId } })
  })

  // The answer to a request sent before the connection dropped never arrives.
  useEffect(() => {
    if (isConnected || !isOpeningLobby) return
    unanswered ??= {}
    openRequest.current = undefined
    quizToCheck.current = undefined
    setIsOpeningLobby(false)
    setStartError(t("errors:connection.interrupted"))
  }, [isConnected, isOpeningLobby, t])

  useEvent(EVENTS.CLASS.DATA, useCallback(() => setClassesLoaded(true), []))

  // "Nochmals spielen" and «Spielen» in the quiz list (?again=<quizId>) open the
  // lobby once per visit of the address, unless an own game still runs. The ref
  // holds the quiz until the parameter is gone, so neither a second render nor a
  // refusal starts it again.
  const startedAgain = useRef<string>(undefined)
  useEffect(() => {
    if (startedAgain.current === again) return
    // Losing the connection ends the wait as well: openLobby then names the reason.
    if (again && checkingClass && isConnected) return
    startedAgain.current = again
    if (!again) return

    void navigate({
      to: "/manager/config/$tab",
      params: { tab: "play" },
      search: (previous) => ({ ...previous, again: undefined }),
      replace: true,
    })
    setSearch("")
    setSelected(again)
    mayRunAlready.current = true
    openLobby(again)
  })

  useEvent(EVENTS.MANAGER.GAMES_DATA, (games) => {
    // An admin gets every game. Another person's class is not to be taken over here.
    const newest = games.filter((game) => game.own).reduce<GameSummary | undefined>(
      (latest, game) => (latest && latest.createdAt >= game.createdAt ? latest : game),
      undefined,
    )
    setRunning(newest)

    const quizzId = quizToCheck.current
    if (quizzId === undefined) return
    quizToCheck.current = undefined
    if (newest) {
      setIsOpeningLobby(false)
      setHeldBack(true)
    } else {
      createGame(quizzId)
    }
  })
  useEffect(() => {
    if (isConnected) socket.emit(EVENTS.MANAGER.LIST_GAMES)
  }, [isConnected, socket])

  const resumeGame = ({ gameId, inviteCode }: GameSummary) => {
    setGameId(gameId)
    setInviteCode(inviteCode)
    void navigate({ to: "/party/manager/$gameId", params: { gameId } })
  }

  const handleCopyLink = async (mode: "solo" | "study") => {
    if (!selected) {
      return
    }

    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/quizz/${encodeURIComponent(selected)}/${mode}`,
      )
      if (mode === "solo") {
        toast.success(t("common:copied"))
        return
      }
      // Two sentences to read, so they get their own lines and more time.
      toast.success(
        <span>
          <span className="block">{t("common:copied")}</span>
          <span className="block font-normal">{t("manager:selectQuizz.studyLinkHint")}</span>
        </span>,
        { duration: 8000 },
      )
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  const quizMeta = ({ questionCount, updatedAt }: QuizzMeta) => {
    const day = updatedAt && formatDay(updatedAt, i18n.language)
    return [
      questionCount != null && t("manager:selectQuizz.meta.questions", { count: questionCount }),
      day && t("manager:quizList.edited", { day }),
    ].filter(Boolean).join(" · ")
  }

  /** One sentence and one way on, instead of the list and the sheet. */
  const empty =
    config.quizz.length === 0
      ? {
          headline: t("manager:play.empty"),
          action: { label: t("manager:play.create"), onClick: () => void navigate({ to: "/manager/quizz" }) },
        }
      : list.length === 0
        ? {
            headline: t("manager:play.onlyArchived"),
            action: {
              label: t("manager:play.openArchive"),
              onClick: () => void navigate({ to: "/manager/config/$tab", params: { tab: "quiz" } }),
            },
          }
        : filteredList.length === 0
          ? {
              headline: t("manager:play.nothing", { query: search.trim() }),
              action: {
                label: t("manager:play.clearSearch"),
                onClick: () => {
                  setSearch("")
                  // The button disappears together with the message.
                  document.getElementById(SEARCH_ID)?.focus()
                },
              },
            }
          : null

  const selectQuizReason = selected ? undefined : t("manager:quizz.pleaseSelect")
  const assignmentActions = config.klassenEnabled === true ? [{
    key: "play-assignment",
    iconName: "Assign",
    intent: "secondary",
    showLabelOnLaptop: true,
    testId: "play-assignment-btn",
    label: t("manager:assignments.createTitle"),
    onClick: () => setAssignmentQuiz(selectedQuiz),
    disabled: !selected,
    disabledReason: selectQuizReason,
    popup: {
      hasPopup: "dialog",
      controls: "play-assignment-panel",
      expanded: assignmentQuiz !== null,
    },
  } as const] : []

  return (
    <>
      <div data-testid="play-page" className="flex flex-1 flex-col">
        <div className="mb-4 flex shrink-0 flex-col gap-3">
          <div>
            <PageHeader title={t("manager:tabs.play")} />
            {!empty && (
              <p data-testid="play-summary" className="mt-1 text-sm leading-6 text-ink-subtle lg:hidden">
                {t("manager:play.summary", { options: summarizeOptions(options, t) })}
              </p>
            )}
          </div>
          {startError && <InlineNotice tone="error">{startError}</InlineNotice>}
          {ended !== undefined && (
            <InlineNotice
              tone={ended ? "ok" : "info"}
              action={ended ? {
                label: t("manager:after.result"),
                onClick: () => void navigate({
                  to: "/manager/config/$tab",
                  params: { tab: "results" },
                  search: { result: ended },
                }),
              } : undefined}
            >
              {ended ? t("manager:after.ended") : t("manager:after.endedNoResult")}
            </InlineNotice>
          )}
          {running && (
            <InlineNotice
              tone={heldBack ? "error" : "info"}
              action={{ label: t("manager:play.resume"), onClick: () => resumeGame(running) }}
            >
              {t("manager:play.running", { name: running.subject })}
            </InlineNotice>
          )}
        </div>

        {/* Without a hit the columns stay, so the search field keeps its width while typing. */}
        <div className={list.length === 0 ? "flex flex-1 flex-col" : "flex-1 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-x-6"}>
          <div className={list.length === 0 ? "flex flex-1 flex-col justify-center" : "min-w-0"}>
            {list.length > 0 && (
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-start">
                <SearchField
                  id={SEARCH_ID}
                  value={search}
                  onChange={setSearch}
                  placeholder={t("manager:quizz.searchPlaceholder")}
                  label={t("manager:quizz.search")}
                  className="relative min-w-0 flex-1"
                />
                <QuizSortSelect value={sortKey} onChange={setSortKey} />
              </div>
            )}
            {empty ? <EmptyState {...empty} /> : (
              <div
                role="radiogroup"
                aria-label={t("manager:quizz.startGame")}
                onKeyDown={handleQuizListKeyDown}
                className={rowListClass}
                ref={listMotion("play", filteredList.length)}
              >
                {filteredList.map((quiz, index) => (
                  <div key={quiz.id}>
                    <SelectableRow
                      data-testid={`quizz-row-${quiz.id}`}
                      title={quiz.subject}
                      meta={quizMeta(quiz)}
                      selected={selected === quiz.id}
                      tabIndex={(selected ? selected === quiz.id : index === 0) ? 0 : -1}
                      onClick={handleSelect(quiz.id)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
          {!empty && (
            <StartSheet
              quiz={selectedQuiz}
              options={options}
              config={config}
              onChange={changeOptions}
              onOpenAll={() => openOptions(ALL_OPTIONS_BUTTON_ID)}
            />
          )}
        </div>
      </div>

      <OptionsDialog
        open={optionsOpen}
        options={options}
        config={config}
        classes={classes}
        onApply={changeOptions}
        onClose={() => setOptionsOpen(false)}
        returnFocusTo={() => optionsOpener.current}
      />

      {assignmentQuiz && (
        <AssignmentCreateDialog
          quiz={assignmentQuiz}
          classes={classes}
          onClose={() => {
            setAssignmentQuiz(null)
            requestAnimationFrame(() => document.getElementById("play-assignment-panel-trigger")?.focus())
          }}
        />
      )}

      <ActionFooterCompact
        instanceId="play"
        actions={list.length === 0 ? assignmentActions : [
          {
            key: "play-copy",
            iconName: "Copy",
            intent: "secondary",
            testId: "play-copy-btn",
            label: t("manager:selectQuizz.copySoloLink"),
            onClick: () => void handleCopyLink("solo"),
            disabled: !selected,
            disabledReason: selectQuizReason,
          },
          {
            key: "play-copy-study",
            iconName: "Eye",
            intent: "secondary",
            testId: "play-copy-study-btn",
            label: t("manager:selectQuizz.copyStudyLink"),
            onClick: () => void handleCopyLink("study"),
            disabled: !selected,
            disabledReason: selectQuizReason,
          },
          ...assignmentActions,
          {
            key: "play-options",
            iconName: "SlidersHorizontal",
            intent: "secondary",
            testId: "play-options-btn",
            label: t("manager:selectQuizz.optionsTitle"),
            onClick: () => openOptions(OPTIONS_BUTTON_ID),
            popup: {
              hasPopup: "dialog",
              controls: "play-options-panel",
              expanded: optionsOpen,
            },
          },
          {
            key: "play-start",
            iconName: "Play",
            intent: "primary",
            testId: "quizz-start-btn",
            label: t("manager:quizz.openLobby"),
            onClick: () => {
              if (selected) openLobby(selected)
            },
            disabled: isOpeningLobby || checkingClass || !selected,
            disabledReason: selectQuizReason ?? t("manager:reasons.busy"),
          },
        ]}
      />
    </>
  )
}

export default ConfigSelectQuizz
