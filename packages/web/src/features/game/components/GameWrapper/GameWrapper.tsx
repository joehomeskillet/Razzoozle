import { EVENTS } from "@razzoozle/common/constants"
import type { Status } from "@razzoozle/common/types/game/status"
import { STATUS } from "@razzoozle/common/types/game/status"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
import { setHideConnectionLoading } from "@razzoozle/web/components/Toaster"
import DisplayControl from "@razzoozle/web/features/manager/components/DisplayControl"
import DisplayStatusCard from "@razzoozle/web/features/manager/components/DisplayStatusCard"
import SimControl from "@razzoozle/web/features/manager/components/SimControl"
import AvToggles from "./AvToggles"
import RejoinQrDialog from "./RejoinQrDialog"
import GameControlPanel from "./GameControlPanel"
import LowLatencyHealth from "@razzoozle/web/features/game/components/LowLatencyHealth"
import { getLowLatencyPref } from "@razzoozle/web/features/game/utils/lowLatencyPref"
import { preloadFirstCorrectSound } from "@razzoozle/web/features/game/utils/firstCorrectSound"
import { usePodiumSoundPreload } from "@razzoozle/web/features/game/utils/sfx"
import { useAudioUnlock } from "@razzoozle/web/features/game/hooks/useAudioUnlock"
import { useHostCommand } from "@razzoozle/web/features/game/hooks/useHostCommand"
import { useWakeLock } from "@razzoozle/web/features/game/hooks/useWakeLock"
import {
  useEvent,
  useSocket,
} from "@razzoozle/web/features/game/contexts/socket-context"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { MANAGER_SKIP_BTN } from "@razzoozle/web/features/game/utils/constants"
import {
  AutoModeContext,
  GameAudienceContext,
} from "../../audience"
import clsx from "clsx"
import { LogOut, Maximize } from "lucide-react"
import {
  type MouseEvent,
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
} from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

type PresenterLayout = "normal" | "experience-immersive"

/** Quieter than the main action beside it, and not within a slip of the hand. */
const EXIT_BUTTON = "ml-1 shrink-0 border-transparent font-medium sm:ml-2"

type Props = PropsWithChildren & {
  statusName: Status | undefined
  // WP-958F-W: when set, pins the animated content subtree key so experience
  // scenes (Flower/Pixi) survive Question → Result → next Question. When omitted,
  // falls back to statusName (classic remount / re-animation behavior).
  contentTransitionKey?: string
  // Resolves to true once the server has confirmed the advance. Until then the
  // host may repeat it.
  onNext?: (event: MouseEvent<HTMLButtonElement>) => Promise<boolean | null> | undefined
  onBack?: (event?: MouseEvent<HTMLButtonElement>) => void
  exitButtonRef?: RefObject<HTMLButtonElement | null>
  /** Extra phase action, rendered next to the exit button. */
  toolbarAction?: ReactNode
  /** Keep the host's countdown outside the scene and its scrolling content. */
  countdown?: ReactNode
  manager?: boolean
  controls?: boolean
  /**
   * Satellite/display kiosk: no toolbar. The content is laid out as on the host:
   * classic views keep their margin, only a scene goes to every edge.
   */
  managerKioskFullBleed?: boolean
  /**
   * Presenter layout variant driven by live experience state (not CSS/URL).
   * `experience-immersive` keeps manager controls as floating overlays over a
   * full-bleed game surface; `normal` keeps the toolbar above the content.
   */
  presenterLayout?: PresenterLayout
  /**
   * FB-HUD4: keep the flow toolbar visible AND let the content area fill the
   * remaining viewport (no padding, no overflow). Used by flower-battle
   * presenter where the toolbar should sit on top of a full-bleed canvas.
   * Independent of `presenterLayout` so flow chrome + full-bleed canvas can
   * coexist without flipping into immersive mode.
   */
  fullBleedCanvas?: boolean
}

const GameWrapper = ({
  children,
  statusName,
  contentTransitionKey,
  onNext,
  onBack,
  exitButtonRef,
  toolbarAction,
  countdown,
  controls = true,
  managerKioskFullBleed = false,
  presenterLayout = "normal",
  fullBleedCanvas = false,
}: Props) => {
  const { socket, isConnected } = useSocket()
  const { ready, sendCommand } = useHostCommand()
  const { gameId, inviteCode, status } = useManagerStore()
  const { questionStates, setQuestionStates } = useQuestionStore()
  // Host opt-in for the LowLatencyHealth diagnostic widget. Mirrors the
  // manager's persisted low-latency toggle (server config) via localStorage,
  // since GameWrapper renders outside the manager ConfigProvider. Default off.
  const [lowLatencyEnabled] = useState(getLowLatencyPref)
  const { t } = useTranslation()
  // A PIN satellite sits outside /display and can be showing only
  // game:experience, so the view counts even without a classic status.
  const presenting = statusName != null || contentTransitionKey != null
  const showNotice = !isConnected && presenting
  const covered = showNotice
  useLayoutEffect(() => {
    setHideConnectionLoading(showNotice)
    return () => setHideConnectionLoading(false)
  }, [showNotice])
  const [isDisabled, setIsDisabled] = useState(false)
  // The first reconnect status can mount this wrapper after the event has fired.
  const [autoOn, setAutoOn] = useState(
    () => (status?.data as { autoMode?: boolean } | undefined)?.autoMode === true,
  )
  useEvent(EVENTS.MANAGER.SUCCESS_RECONNECT, (state) => {
    if (state.gameId === gameId && typeof state.autoMode === "boolean") {
      setAutoOn(state.autoMode)
    }
  })
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unlockNext = useCallback(() => {
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current)
    timeoutRef.current = null
    setIsDisabled(false)
  }, [])

  // Unlock audio on first user gesture (bypass browser autoplay policy)
  useAudioUnlock()

  const screenKey = contentTransitionKey ?? statusName ?? "none"

  useWakeLock(presenting)

  // Only the first answer counts, and only until the host presses the switch.
  const awaitingDisplayMute = useRef(false)
  useEvent(EVENTS.DISPLAY.MUTED, (data) => {
    if (!awaitingDisplayMute.current || data.gameId !== gameId) return
    awaitingDisplayMute.current = false
    useSoundStore.getState().setLocalMuted(data.muted)
  })
  useEffect(() => {
    if (!controls || !gameId) return
    return () => useSoundStore.getState().restoreLocalMuted()
  }, [controls, gameId])
  const pendingDisplayMute = useRef<{ gameId: string; muted: boolean } | null>(null)
  useEffect(() => {
    if (!controls || pendingDisplayMute.current?.gameId !== gameId) {
      pendingDisplayMute.current = null
    }
    if (!controls || !ready || !gameId || !socket.connected) return

    // Only the server knows if a previous host has already set the volume. It
    // answers with the value that counts.
    awaitingDisplayMute.current = pendingDisplayMute.current === null
    socket.emit(EVENTS.DISPLAY.SET_MUTED, pendingDisplayMute.current ?? {
      gameId,
      muted: useSoundStore.getState().localMuted,
      initialize: true,
    })
    pendingDisplayMute.current = null
  }, [controls, ready, gameId, socket])

  const changeDisplayMute = (muted: boolean) => {
    if (!gameId) return
    awaitingDisplayMute.current = false
    const change = { gameId, muted }
    if (ready && socket.connected) {
      socket.emit(EVENTS.DISPLAY.SET_MUTED, change)
    } else {
      pendingDisplayMute.current = change
    }
  }

  const toggleAuto = async () => {
    const nextAuto = !autoOn
    const sent = await sendCommand(EVENTS.MANAGER.SET_AUTO, {
      gameId: gameId ?? undefined,
      auto: nextAuto,
    })
    if (sent) setAutoOn(nextAuto)
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen?.()
    } else {
      void document.documentElement.requestFullscreen?.()
    }
  }
  const next = statusName ? MANAGER_SKIP_BTN[statusName] : null

  useEvent(EVENTS.GAME.UPDATE_QUESTION, ({ current, total }) => {
    setQuestionStates({
      current,
      total,
    })
  })

  useEvent(EVENTS.GAME.ERROR_MESSAGE, (message) => {
    toast.error(t(message))
    unlockNext()
  })

  // In-game reconnect feedback: when a dropped player rejoins mid-quiz the
  // server pushes PLAYER_RECONNECTED so the host sees it on the live game
  // screen (not just in the lobby roster).
  useEvent(EVENTS.MANAGER.PLAYER_RECONNECTED, ({ username }) => {
    toast.success(t("game:playerReconnected", { name: username }))
  })

  useEffect(() => {
    // The view changed or the connection was replaced, so unlock the button.
    unlockNext()
    return () => {
      if (timeoutRef.current !== null) clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
  }, [statusName, ready, unlockNext])

  // Preload the "champions" sting while the players answer: the result that may
  // need it comes next, and the lobby stays light.
  useEffect(() => {
    if (statusName === STATUS.SELECT_ANSWER) preloadFirstCorrectSound()
  }, [statusName])

  // The podium follows the last question and may play its fanfare at once. Only
  // host and display show it, and the experience scenes have their own finale.
  usePodiumSoundPreload(
      contentTransitionKey === undefined &&
      questionStates != null &&
      questionStates.current >= questionStates.total,
  )

  const handleNext = (event: MouseEvent<HTMLButtonElement>) => {
    // The browser counts repeated clicks even if the view already advanced.
    if ((event?.detail ?? 0) > 1 || timeoutRef.current !== null) return

    setIsDisabled(true)
    // Arm a timeout: if no new status arrives within ~5s, re-enable the button
    // so the host can retry instead of being permanently stuck. Clear the
    // timeout if statusName changes (status effect above handles it).
    const timeout = setTimeout(unlockNext, 5000)
    timeoutRef.current = timeout
    void onNext?.(event)?.then((sent) => {
      if (!sent && timeoutRef.current === timeout) unlockNext()
    })
  }

  const audience = controls ? "presenter" : "display"
  const isManagerKioskFullBleed = managerKioskFullBleed
  const isExperienceImmersive =
    presenterLayout === "experience-immersive"
  // The scene of an experience goes to every edge. A phone shows the classic
  // views during an experience, and the recap of a round is one on the host too.
  const isScene =
    statusName !== STATUS.SHOW_ROUND_RECAP &&
    (contentTransitionKey != null || isExperienceImmersive || fullBleedCanvas)
  // Flow toolbar (classic presenter). Immersive + full-bleed kiosk both
  // skip the flow toolbar so the canvas owns the viewport; fullBleedCanvas
  // alone keeps the flow chrome visible on top of the canvas.
  const showFlowToolbar = !isManagerKioskFullBleed && !isExperienceImmersive
  const showOverlayToolbar = isExperienceImmersive && controls

  const questionProgress =
    questionStates &&
    statusName &&
    statusName !== STATUS.SHOW_ROOM &&
    statusName !== STATUS.SHOW_START &&
    statusName !== STATUS.FINISHED &&
    statusName !== STATUS.WAIT
      ? `${questionStates.current} / ${questionStates.total}`
      : null

  // Chrome 100 does not know `inert`. Portals bubble through here as well, and an
  // open dialog must stay usable.
  const holdBack = (event: SyntheticEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.target as Node)) return
    event.preventDefault()
    event.stopPropagation()
  }

  const notice = showNotice && (
    <div
      role="status"
      aria-live="polite"
      className={clsx(
        "flex shrink-0 items-center justify-center gap-3 bg-field-ink px-4 py-2 text-center font-bold text-surface",
        "absolute inset-x-0 top-0 z-10 text-stage-label",
        // Below the toolbar that floats over the scene from xl.
        fullBleedCanvas && controls && "xl:top-15",
      )}
    >
      {/* The loader is a live region of its own. */}
      <span aria-hidden="true"><Loader className="h-6" /></span>
      {t("common:reconnecting")}
    </div>
  )

  return (
    <GameAudienceContext.Provider value={audience}>
      <section
        className="relative flex h-dvh w-full overflow-hidden"
        style={
          {
            "--game-fg": "var(--scene-fg)",
            // Experience safe-area contract (React HUD ↔ Pixi content).
            ...(isExperienceImmersive
              ? {
                  "--experience-safe-top": "4.75rem",
                  "--experience-safe-bottom": "7.5rem",
                  "--experience-safe-left": "0.75rem",
                  "--experience-safe-right": "0.75rem",
                }
              : null),
          } as React.CSSProperties
        }
        data-audience={audience}
        data-presenter-layout={
          isExperienceImmersive ? "experience-immersive" : "normal"
        }
      >
        <div
          className={clsx(
            "z-10 flex w-full flex-1 flex-col",
            isScene ? "min-h-0" : "justify-between",
          )}
        >
          {!isConnected && !presenting ? (
            <div className="flex h-full w-full flex-1 flex-col items-center justify-center">
              <Loader className="h-30" />
              <h1 className="text-4xl font-bold text-game-fg">
                {t("common:connecting")}
              </h1>
            </div>
          ) : (
            <>
              {/* Presenter-Toolbar (flow) */}
              {showFlowToolbar && controls && (
                <div
                  data-testid="presenter-toolbar"
                  data-toolbar-variant="flow"
                  className={clsx(
                    "flex w-full flex-wrap items-center justify-between gap-2",
                    fullBleedCanvas ? "p-2" : "p-2 sm:p-4",
                    // From xl the canvas shows through the toolbar.
                    fullBleedCanvas ? "bg-surface xl:bg-transparent" : "bg-surface",
                    // Out of the flex flow, so the canvas takes the full
                    // section height and paints behind the buttons.
                    // Below xl the bar takes two rows, which would cover the
                    // season and team values: there it stays in the flow.
                    fullBleedCanvas && "xl:absolute xl:inset-x-0 xl:top-0 xl:z-20",
                  )}
                >
                  {/* GROUP A: Progress + Auto-Mode */}
                  <div
                    className={clsx(
                      "flex shrink-0 items-center gap-1 p-0 sm:gap-2",
                    )}
                  >
                    {questionProgress && (
                      <div className="flex min-h-11 items-center rounded-lg bg-surface px-1 text-lg font-bold tabular-nums text-field-ink sm:px-4">
                        {questionProgress}
                      </div>
                    )}
                    <Button
                      variant="stage"
                      size="sm"
                      onClick={toggleAuto}
                      aria-pressed={autoOn}
                      className={clsx("max-sm:px-2", {
                        "border-accent-tint bg-accent-tint! text-accent-contrast hover:border-accent-contrast":
                          autoOn,
                      })}
                      title={t("game:controls.autoTitle")}
                    >
                      <span
                        className={clsx(
                          "relative h-5 w-9 rounded-full transition-colors",
                          autoOn
                            ? "bg-[var(--accent-contrast)]"
                            : "bg-surface-4 supports-[color:color-mix(in_oklab,black,white)]:bg-field-ink/20",
                        )}
                      >
                        <span
                          className={clsx(
                            "absolute top-0.5 size-4 rounded-full bg-surface transition-[left]",
                            autoOn ? "left-[18px]" : "left-0.5",
                          )}
                        />
                      </span>
                      <span className="hidden sm:inline">
                        {t("game:controls.autoMode")}
                        {/* The switch and aria-pressed carry the state. The
                            word only fits beside a paired display from 2xl. */}
                        <span className="hidden 2xl:inline">
                          {" "}
                          {autoOn
                            ? t("game:controls.autoOn")
                            : t("game:controls.autoOff")}
                        </span>
                      </span>
                    </Button>
                  </div>

                  {/* GROUP B: Media/Display Controls (Icon Buttons) */}
                  <div
                    className={clsx(
                      // Phones and tablets: keep the primary action on the first row.
                      "flex flex-1 flex-wrap items-center justify-center gap-2 p-0 max-xl:order-last max-xl:flex-none max-xl:basis-full max-sm:relative max-sm:gap-0.5",
                    )}
                  >
                    <AvToggles onMuteChange={changeDisplayMute} />
                    {statusName !== STATUS.FINISHED && lowLatencyEnabled && (
                      <LowLatencyHealth />
                    )}
                    {statusName !== STATUS.FINISHED && <DisplayControl />}
                    {statusName !== STATUS.FINISHED && <DisplayStatusCard />}
                    {statusName !== STATUS.FINISHED &&
                      statusName !== STATUS.SHOW_ROUND_RECAP && (
                        <GameControlPanel />
                      )}
                    {statusName !== STATUS.FINISHED && import.meta.env.DEV && (
                      <SimControl />
                    )}
                    <Button
                      variant="stage"
                      size="icon"
                      className="max-sm:hidden"
                      onClick={toggleFullscreen}
                      title={t("game:controls.fullscreen")}
                      aria-label={t("game:controls.fullscreen")}
                    >
                      <Maximize aria-hidden />
                    </Button>
                  </div>

                  {/* GROUP C: Phase Actions (Rejoin, Next, Exit) */}
                  <div
                    className={clsx(
                      "flex min-w-0 items-center justify-end gap-2 p-0 max-sm:flex-1 max-sm:gap-1",
                    )}
                  >
                    {statusName !== STATUS.FINISHED &&
                      inviteCode &&
                      statusName !== STATUS.SHOW_ROOM && (
                        <RejoinQrDialog inviteCode={inviteCode} statusName={statusName} />
                      )}
                    {statusName !== STATUS.FINISHED &&
                      statusName !== STATUS.SHOW_ROUND_RECAP &&
                      next && (
                        <Button
                          data-testid="next-btn"
                          variant="primary"
                          size="sm"
                          className="max-sm:px-2 aria-disabled:opacity-60"
                          aria-disabled={isDisabled}
                          onClick={handleNext}
                        >
                          {t(next)}
                        </Button>
                      )}
                    {toolbarAction}
                    {onBack && (
                      <Button
                        ref={exitButtonRef}
                        aria-label={t("common:exit")}
                        variant="stage"
                        size="sm"
                        className={EXIT_BUTTON}
                        onClick={onBack}
                      >
                        <LogOut aria-hidden />
                        <span className="sr-only sm:not-sr-only">
                          {t("common:exit")}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Display mode fallback (manager && !controls): classic flow only */}
              {showFlowToolbar && !controls && (
                <div
                  data-testid="presenter-toolbar"
                  data-toolbar-variant="flow"
                  className={clsx(
                    "flex w-full flex-wrap items-center justify-between gap-2 p-4",
                    fullBleedCanvas ? "bg-surface xl:bg-transparent" : "bg-surface",
                    // FB-HUD5: mirror the controls branch so the display
                    // fallback also floats above the canvas when the route
                    // is in fullBleedCanvas mode.
                    fullBleedCanvas && "xl:absolute xl:inset-x-0 xl:top-0 xl:z-20",
                  )}
                >
                  <div className="flex shrink-0 justify-start p-0">
                    {questionProgress && (
                      <div className="flex min-h-11 items-center rounded-lg bg-surface px-4 text-lg font-bold tabular-nums text-field-ink">
                        {questionProgress}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
                    <AvToggles />
                    {inviteCode && statusName !== STATUS.SHOW_ROOM && (
                      <RejoinQrDialog
                        inviteCode={inviteCode}
                        statusName={statusName}
                      />
                    )}
                    <Button
                      variant="stage"
                      size="icon"
                      className="max-sm:hidden"
                      onClick={toggleFullscreen}
                      title={t("game:controls.fullscreen")}
                      aria-label={t("game:controls.fullscreen")}
                    >
                      <Maximize aria-hidden />
                    </Button>
                    {statusName !== STATUS.FINISHED &&
                      statusName !== STATUS.SHOW_ROUND_RECAP &&
                      next && (
                        <Button
                          data-testid="next-btn"
                          variant="primary"
                          size="sm"
                          className="aria-disabled:opacity-60"
                          aria-disabled={isDisabled}
                          onClick={handleNext}
                        >
                          {t(next)}
                        </Button>
                      )}
                    {onBack && (
                      <Button
                        ref={exitButtonRef}
                        aria-label={t("common:exit")}
                        variant="stage"
                        size="sm"
                        onClick={onBack}
                      >
                        <LogOut aria-hidden />
                        <span className="hidden sm:inline">
                          {t("common:exit")}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Immersive experience: floating glass-chip toolbar over the game */}
              {showOverlayToolbar && (
                <div
                  data-testid="presenter-toolbar"
                  data-toolbar-variant="overlay"
                  className="pointer-events-none absolute inset-x-0 top-0 z-30 flex w-full flex-wrap items-start justify-between gap-2 p-2 sm:p-3"
                >
                  <div
                    className={clsx(
                      "pointer-events-auto flex shrink-0 items-center gap-1 p-0 sm:gap-2",
                    )}
                  >
                    {questionProgress && (
                      <div
                        className="flex min-h-11 items-center rounded-lg px-1 text-lg font-bold tabular-nums text-field-ink sm:px-4"
                      >
                        {questionProgress}
                      </div>
                    )}
                    <Button
                      variant="stage"
                      size="sm"
                      onClick={toggleAuto}
                      aria-pressed={autoOn}
                      className={clsx("max-sm:px-2", {
                        "border-accent-tint bg-accent-tint! text-accent-contrast hover:border-accent-contrast":
                          autoOn,
                      })}
                      title={t("game:controls.autoTitle")}
                    >
                      <span
                        className={clsx(
                          "relative h-5 w-9 rounded-full transition-colors",
                          autoOn
                            ? "bg-[var(--accent-contrast)]"
                            : "bg-surface-4 supports-[color:color-mix(in_oklab,black,white)]:bg-field-ink/20",
                        )}
                      >
                        <span
                          className={clsx(
                            "absolute top-0.5 size-4 rounded-full bg-surface transition-[left]",
                            autoOn ? "left-[18px]" : "left-0.5",
                          )}
                        />
                      </span>
                      <span className="hidden sm:inline">
                        {t("game:controls.autoMode")}
                        {/* The switch and aria-pressed carry the state. The
                            word only fits beside a paired display from 2xl. */}
                        <span className="hidden 2xl:inline">
                          {" "}
                          {autoOn
                            ? t("game:controls.autoOn")
                            : t("game:controls.autoOff")}
                        </span>
                      </span>
                    </Button>
                  </div>

                  <div
                    className={clsx(
                      "pointer-events-auto flex max-w-full flex-1 flex-wrap items-center justify-center gap-2 p-0 max-xl:order-last max-xl:flex-none max-xl:basis-full max-sm:relative max-sm:gap-0.5",
                    )}
                  >
                    <AvToggles onMuteChange={changeDisplayMute} />
                    {statusName !== STATUS.FINISHED && lowLatencyEnabled && (
                      <LowLatencyHealth />
                    )}
                    {statusName !== STATUS.FINISHED && <DisplayControl />}
                    {statusName !== STATUS.FINISHED && <DisplayStatusCard />}
                    {statusName !== STATUS.FINISHED &&
                      statusName !== STATUS.SHOW_ROUND_RECAP && (
                        <GameControlPanel />
                      )}
                    {statusName !== STATUS.FINISHED && import.meta.env.DEV && (
                      <SimControl />
                    )}
                    <Button
                      variant="stage"
                      size="icon"
                      className="max-sm:hidden"
                      onClick={toggleFullscreen}
                      title={t("game:controls.fullscreen")}
                      aria-label={t("game:controls.fullscreen")}
                    >
                      <Maximize aria-hidden />
                    </Button>
                  </div>

                  <div
                    className={clsx(
                      "pointer-events-auto flex min-w-0 items-center justify-end gap-2 p-0 max-sm:flex-1 max-sm:gap-1",
                    )}
                  >
                    {statusName !== STATUS.FINISHED &&
                      inviteCode &&
                      statusName !== STATUS.SHOW_ROOM && (
                        <RejoinQrDialog inviteCode={inviteCode} statusName={statusName} />
                      )}
                    {statusName !== STATUS.FINISHED &&
                      statusName !== STATUS.SHOW_ROUND_RECAP &&
                      next && (
                        <Button
                          data-testid="next-btn"
                          variant="primary"
                          size="sm"
                          className="max-sm:px-2 aria-disabled:opacity-60"
                          aria-disabled={isDisabled}
                          onClick={handleNext}
                        >
                          {t(next)}
                        </Button>
                      )}
                    {toolbarAction}
                    {onBack && (
                      <Button
                        ref={exitButtonRef}
                        aria-label={t("common:exit")}
                        variant="stage"
                        size="sm"
                        className={EXIT_BUTTON}
                        onClick={onBack}
                      >
                        <LogOut aria-hidden />
                        <span className="sr-only sm:not-sr-only">
                          {t("common:exit")}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* The landscape stands at the bottom of the screen. Everything but a scene
                  ends above it, the countdown of the auto mode included. */}
              <div
                className="relative flex min-h-0 w-full flex-1 flex-col"
                style={isScene ? undefined : { paddingBottom: "var(--landscape-h, 0px)" }}
              >
                <div
                  aria-disabled={covered}
                  onClickCapture={covered ? holdBack : undefined}
                  onKeyDownCapture={covered
                    ? (event) => { if (event.key === "Enter" || event.key === " ") holdBack(event) }
                    : undefined}
                  className={clsx(
                    "flex min-h-0 flex-1 flex-col",
                    isScene
                      ? "relative w-full overflow-hidden"
                      : clsx(
                          "justify-start px-4 pt-2 pb-4 supports-[justify-content:safe_center]:justify-center-safe",
                          isManagerKioskFullBleed ? "overflow-hidden" : "overflow-y-auto",
                        ),
                    // On a short phone the lobby's QR preview yields space to the
                    // toolbar. Its full-size dialog stays available above the fold.
                    showFlowToolbar && controls && statusName === STATUS.SHOW_ROOM &&
                      "[@media(height<42rem)]:max-sm:[&_section>div>button[aria-haspopup=dialog]>div:first-child]:max-w-24!",
                    // isolate: nothing inside may rise above the cover.
                    covered && "pointer-events-none isolate select-none",
                  )}
                  inert={covered}
                >
                  {/* Each game screen replaces the previous one in the same render
                      and fades in with CSS. The frame loop may stall (throttled
                      tab, slow phone), so no screen may need a script frame to
                      leave or to become visible. That rules out AnimatePresence
                      mode="wait" and a scripted fade here: the element itself is
                      opaque, only the keyframe starts transparent.
                      Default key is statusName so classic per-phase
                      remount/re-animation stays inside Question.tsx. Presenter
                      routes with a live non-classic experience pass
                      contentTransitionKey so the React/Pixi scene is not torn down
                      on Question → Result → next Question (WP-958F-W plant jump).
                      Reduced motion -> no fade (global rule in index.css). */}
                  <div
                    key={screenKey}
                    data-content-transition-key={screenKey}
                    className={clsx(
                      "animate-screen-in flex w-full min-h-0 flex-1 flex-col",
                      isScene ? "h-full" : "justify-start supports-[justify-content:safe_center]:justify-center-safe",
                    )}
                  >
                    <AutoModeContext.Provider value={autoOn}>{children}</AutoModeContext.Provider>
                  </div>
                </div>

                {countdown && <AutoModeContext.Provider value={autoOn}>{countdown}</AutoModeContext.Provider>}
                {covered && (
                  <div
                    data-testid="offline-cover"
                    className="absolute inset-0 z-10 bg-overlay"
                    // A tap here must not take the focus from the field being filled in.
                    onMouseDown={(event) => event.preventDefault()}
                  />
                )}
                {notice}
              </div>

            </>
          )}
        </div>
      </section>
    </GameAudienceContext.Provider>
  )
}

export default GameWrapper
