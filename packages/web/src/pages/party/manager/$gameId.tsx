import * as AlertDialog from "@radix-ui/react-alert-dialog"
import { EVENTS } from "@razzoozle/common/constants"
import type { RecapProgress } from "@razzoozle/common/types/game/socket"
import { STATUS } from "@razzoozle/common/types/game/status"
import Button from "@razzoozle/web/components/Button"
import LoadingScreen from "@razzoozle/web/components/LoadingScreen"
import { ExperienceDisplay } from "@razzoozle/web/features/game/components/display/ExperienceDisplay"
import { ExperiencePauseNotice } from "@razzoozle/web/features/game/components/display/ExperiencePauseNotice"
import GameWrapper from "@razzoozle/web/features/game/components/GameWrapper"
import {
  useClockSync,
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useBackConfirmation } from "@razzoozle/web/features/game/hooks/useBackConfirmation"
import Podium from "@razzoozle/web/features/game/components/states/Podium"
import { useManagerGameSession } from "@razzoozle/web/features/game/hooks/useManagerGameSession"
import { AutoModeContext } from "@razzoozle/web/features/game/audience"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"
import { monoNow } from "@razzoozle/web/features/game/utils/monoNow"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import ExperienceStartWarning from "@razzoozle/web/features/manager/components/configurations/ExperienceStartWarning"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { isKeyOf } from "@razzoozle/web/features/game/utils/constants"
import { MANAGER_SKIP_EVENTS } from "@razzoozle/web/features/game/utils/presenterStates"
import { sceneFromExperience, sceneFromStatus, useScene } from "@razzoozle/web/features/theme/scene"
import type { ConsoleSearch } from "@razzoozle/web/pages/manager/-configSearch"
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"
import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

// The server deadline may already be partway through when the toolbar gets its acknowledgement.
type HostWait = { gameId: string; screen: string; deadlineAtServerMs: number; latestEnd: number }

const AutoAdvanceCountdown = ({ wait, offset }: { wait: HostWait; offset: number | null }) => {
  const { t } = useTranslation()
  const [{ deadline, ms }] = useState(() => {
    const now = Date.now()
    const correction = offset === null ? 0 : now - monoNow() - offset
    const deadline = Math.min(wait.latestEnd, Math.round(wait.deadlineAtServerMs + correction))
    return { deadline, ms: deadline - now }
  })
  const [seconds, setSeconds] = useState(Math.ceil(ms / 1000))

  useEffect(() => {
    // Anchor to wall-clock so the number stays accurate even if a timer is late.
    let id = 0
    const tick = () => {
      const left = Math.max(0, deadline - Date.now())
      setSeconds(Math.ceil(left / 1000))

      if (left > 0) {
        id = window.setTimeout(tick, left % 1000 || 1000)
      }
    }
    tick()

    return () => window.clearTimeout(id)
  }, [deadline])

  if (seconds <= 0) {
    return null
  }

  const fraction = Math.min(1, (seconds * 1000) / ms)

  return (
    <div className="pointer-events-none shrink-0 self-center py-2">
      <div className="flex min-w-48 flex-col items-center gap-1 rounded-theme border border-hairline bg-surface px-4 py-2 shadow-md">
        <span className="text-sm font-semibold text-field-ink tabular-nums lg:text-stage-label">
          {t("manager:auto.nextIn", {
            seconds,
            defaultValue: "Weiter in {{seconds}}s",
          })}
        </span>
        <div
          className="h-1.5 w-full overflow-hidden rounded-full bg-hairline"
          role="progressbar"
          aria-label={t("manager:auto.countdownLabel", {
            defaultValue: "Auto-advance countdown",
          })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
        >
          {/* One CSS run over the whole time. Without motion the bar steps with
              the seconds. */}
          <div
            key={ms}
            className="animate-countdown-bar h-full origin-left rounded-full bg-accent motion-reduce:animate-none"
            style={{
              animationDuration: `${ms}ms`,
              transform: `scaleX(${fraction})`,
            }}
          />
        </div>
      </div>
    </div>
  )
}

const AutoAdvance = ({ wait }: { wait: HostWait }) => {
  const autoOn = useContext(AutoModeContext)
  const offset = useLowLatencyStore((s) => s.synced ? s.offsetMs : null)

  return autoOn && (
    <AutoAdvanceCountdown key={`${wait.deadlineAtServerMs}-${offset}`} wait={wait} offset={offset} />
  )
}

const SESSION_CHECK_TIMEOUT_MS = 5_000
// The server can wait up to five seconds for the result to be saved.
const RESULT_ID_TIMEOUT_MS = 10_000

type ConsoleTarget =
  | { to: "/manager/config" }
  | { to: "/manager/config/$tab"; params: { tab: "play" | "results" }; search: ConsoleSearch }

const ManagerGamePage = () => {
  const navigate = useNavigate()
  const { gameId: gameIdParam } = useParams({ from: "/party/manager/$gameId" })
  const { socket, isConnected } = useSocket()
  const { ready, sendCommand, sendNow } = useHostCommand()
  const { gameId, reset, setGameId, setAwaitingSync, terminalView } = useManagerStore()
  const { setQuestionStates } = useQuestionStore()
  const { t } = useTranslation()
  const [confirmExit, setConfirmExit] = useState(false)
  const [exitingGame, setExitingGame] = useState<string | null>(null)
  const exiting = exitingGame === gameIdParam
  const exitOpenerRef = useRef<HTMLElement | null>(null)
  const exitButtonRef = useRef<HTMLButtonElement>(null)
  const startButtonRef = useRef<HTMLButtonElement | null>(null)
  const exitPendingRef = useRef<{ ended: boolean } | null>(null)
  const activeGameRef = useRef<string | null>(gameIdParam)
  const checkingSessionRef = useRef(false)
  const hasLeft = () => activeGameRef.current !== gameIdParam

  // Subscribe before the first status mounts the toolbar, including on cold reconnect.
  useClockSync(true)
  const [advance, setAdvance] = useState<HostWait | null>(null)
  useEvent(EVENTS.GAME.STATUS, () => setAdvance(null))
  useEvent("disconnect", () => setAdvance(null))
  useEvent(EVENTS.MANAGER.AUTO_ADVANCE_STATUS, ({ gameId, screen, remainingMs, deadlineAtServerMs }) => {
    if (gameId !== gameIdParam) return
    setAdvance(remainingMs > 0 && Number.isFinite(remainingMs) && Number.isFinite(deadlineAtServerMs)
      ? { gameId, screen, deadlineAtServerMs, latestEnd: Date.now() + remainingMs }
      : null)
  })

  // An acknowledgement can outlive this page or belong to the previous game.
  useEffect(() => {
    activeGameRef.current = gameIdParam
    exitPendingRef.current = null
    checkingSessionRef.current = false
    return () => { activeGameRef.current = null }
  }, [gameIdParam])

  const { status, CurrentComponent, experienceTransition, recapProgress } =
    useManagerGameSession(gameIdParam, {
    requestControl: true,
    // Returning to a running game (browser Forward, "take over") never re-fires
    // `connect`, so ask for the current state on mount.
    reconnectIfConnected: true,
    onReset: (message, endedGameId, retainedGameId) => {
      // Until the server has switched this socket over, the end of the game the
      // host left for the console can still arrive here.
      if (hasLeft() || (endedGameId ?? gameIdParam) !== gameIdParam) {
        return
      }

      if (message === "errors:game.managerAlreadyConnected" && retainedGameId) {
        toast.error(t(message))
        setGameId(retainedGameId)
        setAwaitingSync(false)
        afterHeldBack(() => {
          void navigate({
            to: "/party/manager/$gameId",
            params: { gameId: retainedGameId },
            replace: true,
          })
        })
        return
      }

      // END_GAME sends RESET before its acknowledgement. Keep the RESET as
      // confirmation in case the acknowledgement is lost.
      if (exitPendingRef.current) {
        if (endedGameId === gameIdParam) exitPendingRef.current.ended = true
        return
      }

      toast.error(t(message))
      afterHeldBack(leaveToConsole)
    },
  })

  const isGameComplete = status?.name === STATUS.FINISHED
  const getResultId = useCallback(() => new Promise<string | null>((resolve) => {
    if (!socket.connected) {
      resolve(null)
      return
    }
    socket.timeout(RESULT_ID_TIMEOUT_MS).emit(
      EVENTS.MANAGER.GET_RESULT_ID,
      { gameId: gameIdParam },
      (error, id) => resolve(error ? null : id ?? null),
    )
  }), [socket, gameIdParam])

  const [result, setResult] = useState<{ gameId: string; id: string } | null>(null)
  useEffect(() => {
    if (!isGameComplete || !isConnected || gameId !== gameIdParam) return
    let active = true
    void getResultId().then((id) => {
      if (active) setResult(id ? { gameId: gameIdParam, id } : null)
    })
    return () => { active = false }
  }, [isGameComplete, isConnected, gameId, gameIdParam, getResultId])

  // Displays follow the card of the final awards. `ready` sends it again on a
  // new connection.
  const [shownRecap, setShownRecap] = useState<(RecapProgress & { gameId: string }) | null>(null)
  const handleRecapProgress = useCallback(
    (progress: RecapProgress) => setShownRecap({ gameId: gameIdParam, ...progress }),
    [gameIdParam],
  )
  useEffect(() => {
    if (ready && socket.connected && shownRecap?.gameId === gameIdParam) {
      socket.emit(EVENTS.DISPLAY.SET_RECAP, shownRecap)
    }
  }, [ready, socket, shownRecap, gameIdParam])

  // The server refuses a lost session, but also a second window of a host who is
  // still signed in. Only the acknowledgement of GET_CONFIG tells the two apart:
  // further refusals can arrive while it is pending.
  const checkSession = () => {
    if (hasLeft() || checkingSessionRef.current) {
      return
    }

    checkingSessionRef.current = true
    socket
      .timeout(SESSION_CHECK_TIMEOUT_MS)
      .emit(EVENTS.MANAGER.GET_CONFIG, (error, signedIn) => {
        if (hasLeft()) return
        checkingSessionRef.current = false

        // No answer: the next refusal is checked again.
        if (error) {
          return
        }

        if (signedIn) {
          toast.error(t("errors:game.managerAlreadyConnected"))

          return
        }

        // The login page explains itself and leads back to this game.
        activeGameRef.current = null
        navigate({
          to: "/manager",
          search: { redirect: `/party/manager/${gameIdParam}` },
          replace: true,
        })
      })
  }
  useEvent(EVENTS.MANAGER.UNAUTHORIZED, checkSession)

  const backConfirmation = useBackConfirmation(Boolean(status))
  const resetBack = backConfirmation.reset
  const resetBackRef = useRef(resetBack)
  const backRestorationRef = useRef<Promise<void> | null>(null)
  useLayoutEffect(() => {
    resetBackRef.current = resetBack
  }, [resetBack])

  // Browser Back can be held before the click or while the server answers.
  // Wait for the history entry to be restored before pushing the console.
  const restoreHeldBack = () => {
    if (backRestorationRef.current) return backRestorationRef.current
    const resetHeldBack = resetBackRef.current
    if (!resetHeldBack) return null
    resetBackRef.current = undefined
    const restoration = new Promise<void>((resolve) => {
      window.addEventListener("popstate", () => resolve(), { once: true })
    })
    backRestorationRef.current = restoration
    resetHeldBack()
    void restoration.then(() => { backRestorationRef.current = null })
    return restoration
  }

  const afterHeldBack = (next: () => void) => {
    const restoration = restoreHeldBack()
    if (restoration) void restoration.then(next)
    else next()
  }

  const leaveToConsole = (target: ConsoleTarget = { to: "/manager/config" }) => {
    if (hasLeft()) return
    activeGameRef.current = null
    void navigate(target)
    reset()
    setQuestionStates(null)
  }

  const performExit = async ({
    keepRunning = false,
    to,
  }: { keepRunning?: boolean; to?: () => Promise<ConsoleTarget> } = {}) => {
    if (exitPendingRef.current || hasLeft()) return false
    const exit = { ended: false }
    exitPendingRef.current = exit
    setExitingGame(gameIdParam)
    setConfirmExit(false)
    const restoration = restoreHeldBack()
    if (restoration) await restoration
    if (hasLeft() || exitPendingRef.current !== exit) return false

    const gameEnded = () => exit.ended
    const done = keepRunning
      ? await sendNow(EVENTS.MANAGER.LEAVE, { detachGameId: gameIdParam }, gameEnded)
      : await sendNow(EVENTS.MANAGER.END_GAME, { gameId: gameIdParam }, gameEnded)
    if (hasLeft() || exitPendingRef.current !== exit) return done

    if (done) {
      const target = to ? await to() : undefined
      if (!hasLeft() && exitPendingRef.current === exit) {
        afterHeldBack(() => {
          if (exitPendingRef.current === exit) leaveToConsole(target)
        })
      }
    } else {
      exitPendingRef.current = null
      setExitingGame(null)
      if (done === null) checkSession()
    }

    return done
  }

  const exitOpen = !exiting && (confirmExit || backConfirmation.status === "blocked")

  const handleExitDialogChange = (open: boolean) => {
    setConfirmExit(open)
    // Radix closes the dialog on the same click that already reset Back.
    if (!open && !exitPendingRef.current) restoreHeldBack()
  }

  const restoreManagerFocus = (opener: HTMLElement | null) => {
    const target = opener?.isConnected &&
      opener !== document.body &&
      opener !== document.documentElement &&
      !opener.matches(":disabled") &&
      opener.getClientRects().length > 0
      ? opener
      : exitButtonRef.current
    target?.focus({ preventScroll: true })
  }

  const handleSkip = (event: MouseEvent<HTMLButtonElement>) => {
    if (!status) {
      return
    }

    if (status.name === STATUS.FINISHED) {
      return performExit()
    }

    if (!gameId) {
      return
    }

    if (isKeyOf(MANAGER_SKIP_EVENTS, status.name)) {
      if (status.name === STATUS.SHOW_ROOM) startButtonRef.current = event.currentTarget
      return sendCommand(MANAGER_SKIP_EVENTS[status.name], { gameId })
    }
  }

  // WP-FIN-SHELL: Der Server bestätigt die gewählte Ansicht in der nächsten Transition.
  const handleShowLeaderboard = () => {
    if (!gameId) {
      return
    }
    void sendCommand(EVENTS.MANAGER.SHOW_LEADERBOARD, {
      gameId,
      terminalView: isInLeaderboard ? "final_results" : "recap_leaderboard",
    })
  }

  const showsExperience = status && status.name !== STATUS.PAUSED && status.name !== STATUS.SHOW_ROUND_RECAP
  useScene(
    showsExperience && experienceTransition
      ? sceneFromExperience(experienceTransition, status.name)
      : sceneFromStatus(status?.name),
    "stage",
  )

  if (!status) {
    return <LoadingScreen text={t("common:connecting")} />
  }

  // Real experience state (not URL/CSS): non-classic envelope → FLOW
  // toolbar (matches the classic manager screen) instead of the floating
  // overlay toolbar. The flower-battle canvas already paints full-bleed via
  // the host's absolute inset-0 canvas inside its own `.display-stage`
  // container, so the FLOW toolbar pushes no extra space below — it sits
  // above the canvas via its own flex item, not via letterbox math.
  const isExperienceImmersive = false

  const isInLeaderboard = terminalView === "recap_leaderboard"
  const finished = status.name === STATUS.FINISHED ? status.data : undefined
  const quizId = finished?.quizId
  const resultId = isConnected && result?.gameId === gameIdParam ? result.id : null

  return (
    // WP-958D: this route mounts no display-kiosk-style ancestor (unlike
    // /display/play.tsx, which gets a definite height from `.display-kiosk`
    // in pages/display/layout.tsx), so GameWrapper's former `min-h-dvh` section
    // only ever had a height *floor* to work with — never a definite one.
    // With an experience scene inside, that let the whole h-full/flex-1
    // chain fall back to content-driven sizing, overflowing the viewport
    // (measured: constant +304px on both 1366x768 and 1920x1080, live
    // deploy e4788ec04). A `flex h-dvh` wrapper here gives GameWrapper's
    // section a definite cross-size to stretch into (align-items: stretch
    // is the flex default, and the section's own height is otherwise
    // `auto`), so its existing `flex-1 min-h-0 overflow-y-auto` content
    // area can finally size against real available space instead of
    // hugging its content.
    // GK-09: GameWrapper's section is `h-dvh` itself by now, for the manager
    // and for the player route; both scroll inside, the page never grows.
    <div className="flex h-dvh w-full">
      <GameWrapper
        statusName={status.name}
        // WP-958F-W: keep the experience scene (Flower/Pixi) mounted across
        // Question → Result → next Question. Classic / no envelope keeps the
        // default statusName key so classic remount/re-animation is unchanged.
        contentTransitionKey={
          experienceTransition && experienceTransition.mode !== "classic"
            ? experienceTransition.mode
            : undefined
        }
        presenterLayout={
          isExperienceImmersive ? "experience-immersive" : "normal"
        }
        // FB-HUD4: flower-battle wants the flow toolbar visible AND the canvas
        // full-bleed (no cream gap between them). Decouples the two from
        // the immersive layout so the chips stay normal-looking.
        // At the finale there is no canvas left; the toolbar would cover the
        // heading of the results.
        fullBleedCanvas={
          experienceTransition?.mode === "flowerBattle" && !terminalView
        }
        onNext={handleSkip}
        countdown={
          advance?.gameId === gameIdParam && advance.screen === status.name &&
          <AutoAdvance wait={advance} />
        }
        exitButtonRef={exitButtonRef}
        onBack={(event) => {
          if (exitPendingRef.current) return
          if (isGameComplete) {
            void performExit()
            return
          }
          exitOpenerRef.current = event?.currentTarget ?? null
          setConfirmExit(true)
        }}
        toolbarAction={
          isGameComplete && (
            <>
              {quizId && (
                <Button
                  variant="primary"
                  size="sm"
                  className="min-w-0 max-sm:px-2"
                  disabled={exiting}
                  onClick={() => void performExit({
                    to: async () => ({
                      to: "/manager/config/$tab", params: { tab: "play" }, search: { again: quizId },
                    }),
                  })}
                >
                  {t("manager:after.again")}
                </Button>
              )}
              {resultId && (
                <Button
                  variant="stage"
                  size="sm"
                  className="min-w-0 max-sm:px-2 focus-visible:outline-field-ink"
                  disabled={exiting}
                  onClick={() => void performExit({
                    to: async () => ({
                      to: "/manager/config/$tab", params: { tab: "results" }, search: { result: resultId },
                    }),
                  })}
                >
                  {t("manager:after.result")}
                </Button>
              )}
              <Button
                variant="stage"
                size="sm"
                className="min-h-11 focus-visible:outline-field-ink"
                disabled={exiting}
                onClick={handleShowLeaderboard}
              >
                {isInLeaderboard
                  ? t("manager:backToFinale", { defaultValue: "Zurück" })
                  : t(finished?.endScreen === "top3" ? "manager:after.top3" : "manager:after.allPlaces")}
              </Button>
            </>
          )
        }
        manager
      >
        {/* WP #1357: SHOW_ROUND_RECAP is a manager-only interstitial that must render
            CurrentComponent (recap page) even when experienceTransition exists. */}
        {status?.name === STATUS.SHOW_ROUND_RECAP ? (
          CurrentComponent && <CurrentComponent data={status.data as never} />
        ) : experienceTransition ? (
          <ExperienceDisplay data={experienceTransition} />
        ) : (
          // The paused screen of the children has no button to resume.
          status.name !== STATUS.PAUSED && CurrentComponent && (
            <CurrentComponent
              {...(CurrentComponent === Podium
                ? { stickers: true, recapProgress, onRecapProgress: handleRecapProgress }
                : {})}
              data={status.data as never}
            />
          )
        )}
        {status.name === STATUS.PAUSED && (
          <ExperiencePauseNotice
            onResume={() => sendCommand(EVENTS.MANAGER.RESUME_GAME, { gameId: gameIdParam })}
          />
        )}
      </GameWrapper>

      {/* E-11rev/E-12rev soft start gates (experience modes, WP #879). */}
      <ExperienceStartWarning
        gameId={gameId}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          restoreManagerFocus(startButtonRef.current)
          startButtonRef.current = null
        }}
      />

      <AlertDialog.Root
        open={exitOpen}
        onOpenChange={handleExitDialogChange}
      >
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="data-[state=open]:animate-overlay-in data-[state=closed]:animate-overlay-out data-[state=closed]:pointer-events-none! fixed inset-0 z-50 bg-overlay" />
          <AlertDialog.Content
            onOpenAutoFocus={() => {
              if (
                !exitOpenerRef.current &&
                document.activeElement instanceof HTMLElement
              ) {
                exitOpenerRef.current = document.activeElement
              }
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              restoreManagerFocus(exitOpenerRef.current)
              exitOpenerRef.current = null
            }}
            className="data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out data-[state=closed]:pointer-events-none! dialog-center fixed z-50 w-[min(90vw,37rem)] rounded-theme border border-hairline bg-surface p-6 text-field-ink shadow-flat"
          >
            <AlertDialog.Title className="text-lg font-semibold">
              {t("manager:after.exitTitle")}
            </AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-field-ink/70">
              {t("manager:after.exitText")}
            </AlertDialog.Description>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button
                type="button"
                variant="stage"
                disabled={!exitOpen}
                onClick={() => {
                  if (exitOpen) void performExit({ keepRunning: true })
                }}
              >
                {t("manager:after.keepRunning")}
              </Button>
              <AlertDialog.Cancel asChild>
                <Button type="button" variant="stage">
                  {t("common:cancel", { defaultValue: "Abbrechen" })}
                </Button>
              </AlertDialog.Cancel>
              <AlertDialog.Action
                asChild
                // The button keeps the focus during the fade-out: Enter must
                // not end the game after Escape.
                disabled={!exitOpen}
                onClick={() => {
                  if (!exitOpen) return
                  void performExit(isGameComplete ? {} : {
                    to: async () => ({
                      to: "/manager/config/$tab",
                      params: { tab: "play" },
                      search: { ended: (await getResultId()) ?? "" },
                    }),
                  })
                }}
              >
                <Button type="button" variant="danger" className="disabled:bg-button-danger!">
                  {t("manager:after.exit")}
                </Button>
              </AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>
  )
}

export const Route = createFileRoute("/party/manager/$gameId")({
  component: ManagerGamePage,
})
