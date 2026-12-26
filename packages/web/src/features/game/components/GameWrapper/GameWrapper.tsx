import { EVENTS } from "@razzoozle/common/constants"
import type { Status } from "@razzoozle/common/types/game/status"
import { STATUS } from "@razzoozle/common/types/game/status"
import Button from "@razzoozle/web/components/Button"
import Loader from "@razzoozle/web/components/Loader"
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
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"
import { useQuestionStore } from "@razzoozle/web/features/game/stores/question"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { MANAGER_SKIP_BTN } from "@razzoozle/web/features/game/utils/constants"
import {
  GameAudienceContext,
  StickyActionsContext,
  audienceFromWrapperProps,
} from "../../audience"
import clsx from "clsx"
import { LogOut, Maximize } from "lucide-react"
import {
  type MouseEvent,
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
} from "react"
import toast, { useToasterStore } from "react-hot-toast"
import { useTranslation } from "react-i18next"

type PresenterLayout = "normal" | "experience-immersive"

type Props = PropsWithChildren & {
  statusName: Status | undefined
  hidePlayerPoints?: boolean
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
  manager?: boolean
  controls?: boolean
  /**
   * Satellite/display kiosk: suppress manager chrome and pad so the experience
   * canvas owns the full content box (no interactive toolbar).
   */
  managerKioskFullBleed?: boolean
  /**
   * Presenter layout variant driven by live experience state (not CSS/URL).
   * `experience-immersive` keeps manager controls as floating overlays over a
   * full-bleed game surface; `normal` keeps the classic cream + toolbar flow.
   */
  presenterLayout?: PresenterLayout
  /**
   * FB-HUD4: keep the flow toolbar visible AND let the content area fill the
   * remaining viewport (no padding, no overflow). Used by flower-battle
   * presenter where the classic cream chips should sit on top of a
   * full-bleed canvas. Independent of `presenterLayout` so flow chrome +
   * full-bleed canvas can coexist without flipping into immersive mode.
   */
  fullBleedCanvas?: boolean
}

// The second click of a double-click still arrives after the next view has
// unlocked the button. A later single click is kept.
const DOUBLE_CLICK_MS = 500

const GameWrapper = ({
  children,
  statusName,
  hidePlayerPoints,
  contentTransitionKey,
  onNext,
  onBack,
  exitButtonRef,
  toolbarAction,
  manager,
  controls = true,
  managerKioskFullBleed = false,
  presenterLayout = "normal",
  fullBleedCanvas = false,
}: Props) => {
  const { socket, isConnected } = useSocket()
  const { ready, sendCommand } = useHostCommand()
  const { player, gameId: playerGameId, status: playerStatus } = usePlayerStore()
  const { gameId, inviteCode, status } = useManagerStore()
  const { questionStates, setQuestionStates } = useQuestionStore()
  // Host opt-in for the LowLatencyHealth diagnostic widget. Mirrors the
  // manager's persisted low-latency toggle (server config) via localStorage,
  // since GameWrapper renders outside the manager ConfigProvider. Default off.
  const [lowLatencyEnabled] = useState(getLowLatencyPref)
  const { t } = useTranslation()
  // Players cannot answer again before the server has sent the current state.
  const [playerSynced, setPlayerSynced] = useState(true)
  // After the finale there is nothing left to answer, and the server may have closed the game.
  const reconnecting = statusName === STATUS.FINISHED && !manager
    ? false
    : !isConnected || (!manager && !playerSynced)
  const { toasts } = useToasterStore()
  const duplicateNotice = !manager && reconnecting && statusName &&
    toasts.some(({ id, type }) => id === "connection-status" && type === "loading")
  useLayoutEffect(() => {
    if (duplicateNotice) toast.remove("connection-status")
  }, [duplicateNotice])
  const [isDisabled, setIsDisabled] = useState(false)
  // The first reconnect status can mount this wrapper after the event has fired.
  const [autoOn, setAutoOn] = useState(
    () => manager === true && (status?.data as { autoMode?: boolean } | undefined)?.autoMode === true,
  )
  useEvent(EVENTS.MANAGER.SUCCESS_RECONNECT, (state) => {
    if (manager && state.gameId === gameId && typeof state.autoMode === "boolean") {
      setAutoOn(state.autoMode)
    }
  })
  const [stickyActionCount, setStickyActionCount] = useState(0)
  const registerStickyAction = useCallback((active: boolean) => {
    setStickyActionCount((count) => Math.max(0, count + (active ? 1 : -1)))
  }, [])
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const suppressUntilRef = useRef(0)
  const unlockNext = useCallback(() => {
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current)
    timeoutRef.current = null
    setIsDisabled(false)
  }, [])

  // Unlock audio on first user gesture (bypass browser autoplay policy)
  useAudioUnlock()

  const screenKey = contentTransitionKey ?? statusName ?? "none"

  // Phone players may sleep once the podium is up. Host and display keep
  // the scoreboard lit while a status is on screen. A PIN satellite sits
  // outside /display and can be showing only game:experience, so the lock
  // follows that presentation too.
  const presenting = statusName != null || contentTransitionKey != null
  const keepScreenAwake =
    presenting && (manager === true || statusName !== STATUS.FINISHED)
  useWakeLock(keepScreenAwake)

  // Only the first answer counts, and only until the host presses the switch.
  const awaitingDisplayMute = useRef(false)
  useEvent(EVENTS.DISPLAY.MUTED, (data) => {
    if (!awaitingDisplayMute.current || data.gameId !== gameId) return
    awaitingDisplayMute.current = false
    useSoundStore.getState().setLocalMuted(data.muted)
  })
  useEffect(() => {
    if (!manager || !controls || !gameId) return
    return () => useSoundStore.getState().restoreLocalMuted()
  }, [manager, controls, gameId])
  const pendingDisplayMute = useRef<{ gameId: string; muted: boolean } | null>(null)
  useEffect(() => {
    if (!manager || !controls || pendingDisplayMute.current?.gameId !== gameId) {
      pendingDisplayMute.current = null
    }
    if (!manager || !controls || !ready || !gameId || !socket.connected) return

    // Only the server knows if a previous host has already set the volume. It
    // answers with the value that counts.
    awaitingDisplayMute.current = pendingDisplayMute.current === null
    socket.emit(EVENTS.DISPLAY.SET_MUTED, pendingDisplayMute.current ?? {
      gameId,
      muted: useSoundStore.getState().localMuted,
      initialize: true,
    })
    pendingDisplayMute.current = null
  }, [manager, controls, ready, gameId, socket])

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
    if (!isConnected) setPlayerSynced(false)
  }, [isConnected])

  useEvent(EVENTS.PLAYER.SUCCESS_RECONNECT, (state) => {
    if (state.gameId === playerGameId) setPlayerSynced(true)
  })

  useEffect(() => {
    // A click lost with the old connection can be repeated at once.
    suppressUntilRef.current = 0
    unlockNext()
  }, [ready, unlockNext])

  useEffect(() => {
    // The view changed, so the button may be used for the new one. The second
    // click of the double-click that caused the change stays suppressed.
    unlockNext()
    return () => {
      if (timeoutRef.current !== null) clearTimeout(timeoutRef.current)
      timeoutRef.current = null
    }
  }, [statusName, unlockNext])

  // Preload the "champions" sting while the players answer: the result that may
  // need it comes next, and the lobby stays light.
  useEffect(() => {
    if (statusName === STATUS.SELECT_ANSWER) preloadFirstCorrectSound()
  }, [statusName])

  // The podium follows the last question and may play its fanfare at once. Only
  // host and display show it, and the experience scenes have their own finale.
  usePodiumSoundPreload(
    manager === true &&
      contentTransitionKey === undefined &&
      questionStates != null &&
      questionStates.current >= questionStates.total,
  )

  const handleNext = (event: MouseEvent<HTMLButtonElement>) => {
    if (Date.now() < suppressUntilRef.current || timeoutRef.current !== null) return

    suppressUntilRef.current = Date.now() + DOUBLE_CLICK_MS
    setIsDisabled(true)
    // Arm a timeout: if no new status arrives within ~5s, re-enable the button
    // so the host can retry instead of being permanently stuck. Clear the
    // timeout if statusName changes (status effect above handles it).
    const timeout = setTimeout(unlockNext, 5000)
    timeoutRef.current = timeout
    void onNext?.(event)?.then((sent) => {
      if (!sent && timeoutRef.current === timeout) {
        suppressUntilRef.current = 0
        unlockNext()
      }
    })
  }

  const audience = audienceFromWrapperProps(manager, controls)
  const isManagerKioskFullBleed = manager && managerKioskFullBleed
  const isExperienceImmersive =
    manager && presenterLayout === "experience-immersive"
  // Full-bleed content shell: satellite kiosk OR immersive experience on the
  // phone manager — both need the game to own the entire content box.
  // FB-HUD4: `fullBleedCanvas` adds a third path that keeps the flow toolbar
  // visible AND lets the content area fill the remaining viewport.
  const isContentFullBleed =
    isManagerKioskFullBleed || isExperienceImmersive || fullBleedCanvas
  // Flow toolbar (classic cream presenter). Immersive + full-bleed kiosk both
  // skip the flow toolbar so the canvas owns the viewport; fullBleedCanvas
  // alone keeps the flow chrome visible on top of the canvas.
  const showFlowToolbar = manager && !isManagerKioskFullBleed && !isExperienceImmersive
  const showOverlayToolbar = isExperienceImmersive && controls

  // A lobby reconnect already carries question 1. Players also WAIT after answering.
  const inGameWait =
    !manager &&
    playerStatus?.name === STATUS.WAIT &&
    playerStatus.data.text !== "game:waitingForPlayers"
  const questionProgress =
    questionStates &&
    statusName &&
    statusName !== STATUS.SHOW_ROOM &&
    statusName !== STATUS.SHOW_START &&
    statusName !== STATUS.FINISHED &&
    (statusName !== STATUS.WAIT || inGameWait)
      ? `${questionStates.current} / ${questionStates.total}`
      : null

  return (
    <GameAudienceContext.Provider value={audience}>
      <section
        className={clsx(
          // WP-958E: w-full — /party/manager wraps this section in a row-flex
          // `flex h-dvh w-full` box, so as a flex item its main-axis size
          // shrink-fits to content without an explicit width, shifting
          // SHOW_START and the Flower Battle presenter HUD off the route
          // center. On the player route the section is the block-level root
          // (auto width already fills), so w-full is a no-op safeguard there.
          "relative flex w-full",
          // WP-958D: presenter/display surfaces (manager) pin the route-level
          // height chain to a definite, non-scrolling 100dvh box — the same
          // contract `.display-kiosk` establishes for the /display routes.
          // min-h-dvh only set a *minimum*, leaving the box height indefinite,
          // so every h-full/flex-1 descendant down to ExperienceViewport
          // collapsed to content height and ExperienceStage's aspect-video
          // fallback derived height from width (1080px at 1920w), pushing the
          // toolbar + HUD ~304px past the viewport fold on /party/manager.
          // With a definite root the whole chain resolves and the scene fills
          // exactly the space the presenter chrome leaves behind.
          // GK-09: the player section uses that same definite h-dvh box. The
          // old min-h-dvh growth let the page scroll, so sticky answer-actions
          // pinned to the viewport and sat under the name bar. The content
          // area now scrolls inside the box (long grids stay reachable) and
          // the name bar stays below that scroller.
          manager
            ? "h-dvh overflow-hidden"
            : "h-dvh flex-col overflow-hidden outline-none",
        )}
        // Focus target when a vote dialog closes (player/voteDialog.ts).
        tabIndex={manager ? undefined : -1}
        style={
          {
            "--game-fg": "#0E1120",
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
        {/* WP-F: the body radial-gradient is the app-wide cream field. On the
            manager presenter toolbar it bleeds through the gaps between
            buttons as a cream/grey wash (visible in classic mode AND on the
            lobby screen). The toolbar now owns its own opaque surface
            (`bg-surface`) so the cream is never visible in the toolbar band,
            and the legacy `.cream-field` underlay is removed here for
            consistency with the immersive / full-bleed branches that already
            skip it. The class itself stays defined for the display kiosk and
            submission pages that still render it intentionally. */}

        <div
          className={clsx(
            "z-10 flex w-full flex-1 flex-col",
            // Player needs min-h-0 so this column shrinks to the h-dvh section
            // and the content scroller takes the overflow. Manager full-bleed
            // already used min-h-0; classic manager keeps justify-between.
            isContentFullBleed || !manager ? "min-h-0" : "justify-between",
          )}
        >
          {!isConnected && !statusName ? (
            <div className="flex h-full w-full flex-1 flex-col items-center justify-center">
              <Loader className="h-30" />
              <h1 className="text-4xl font-bold text-game-fg">
                {t("common:connecting")}
              </h1>
            </div>
          ) : (
            <>
              {/* Persistent reconnecting banner: a mid-game socket drop (when a
                  statusName is already set, so the full-screen connecting loader
                  above no longer fires) would otherwise be invisible. Show it
                  whenever the socket is down so players/host know the game is
                  paused. For players it stays until the current state is here,
                  which is also when every answer type unlocks again. */}
              {reconnecting && statusName && (
                <div
                  role="status"
                  aria-live="polite"
                  className={clsx(
                    "flex shrink-0 items-center justify-center gap-3 bg-field-ink px-4 py-2 text-center text-sm font-bold text-white",
                    manager && "fixed inset-x-0 top-0 z-50",
                  )}
                >
                  <Loader className="h-5" />
                  {t("common:reconnecting")}
                </div>
              )}

              {/* Keep the player topbar outside the scrollable, animated content. */}
              {!manager && (
                <div
                  data-testid="game-topbar"
                  className="border-line bg-surface flex w-full items-center justify-between gap-2 border-b px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]"
                >
                  <div className="flex shrink-0 justify-start">
                    {questionProgress && (
                      <div className="flex items-center gap-1 text-sm font-semibold tabular-nums text-game-fg">
                        <span>{t("game:questionPrefix")}</span>
                        <span>{questionProgress}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <AvToggles />
                  </div>
                </div>
              )}

              {/* Presenter-Toolbar (flow): classic cream presenter only */}
              {showFlowToolbar && controls && (
                <div
                  data-testid="presenter-toolbar"
                  data-toolbar-variant="flow"
                  className={clsx(
                    "flex w-full flex-wrap items-center justify-between gap-2",
                    // FB-HUD4: fullBleedCanvas keeps the toolbar flush against
                    // the canvas (no cream margin between them). The chips
                    // still carry their own p-1 inside.
                    fullBleedCanvas ? "p-2" : "p-2 sm:p-4",
                    // WP-F: classic mode owns an opaque `bg-surface` so the
                    // body cream never bleeds through the gaps between
                    // buttons. From xl, fullBleedCanvas keeps the toolbar
                    // transparent so the canvas shows through; the cream chip wrappers
                    // (hud-chip-cream) and the cream Progress chip
                    // (bg-surface-cream) are dropped in both modes — the
                    // cream visual identity belongs to the lobby content
                    // (Room / Wait), not the toolbar.
                    fullBleedCanvas ? "bg-surface xl:bg-transparent" : "bg-surface",
                    // FB-HUD5 (WP-G): float the toolbar out of the flex flow so the
                    // content area takes the full section height and the
                    // canvas paints full-bleed behind the buttons. The scene
                    // reads through the toolbar's transparent band (no
                    // `pt-[var(--toolbar-h)]` push-down on the content area
                    // any more — FlowerBattleDisplay's `absolute inset-0`
                    // root owns the full section height, so the canvas
                    // extends behind the buttons without needing a
                    // padding-top to keep the scene clear of them).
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
                            "absolute top-0.5 size-4 rounded-full bg-white transition-[left]",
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
                        className="shrink-0"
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
                    // WP-F: same opaque surface as the controls branch so the
                    // body cream never bleeds through the gaps between
                    // buttons in the display fallback either.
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
                            "absolute top-0.5 size-4 rounded-full bg-white transition-[left]",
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
                        className="shrink-0"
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

              <div
                aria-disabled={!isConnected}
                className={clsx(
                  "flex min-h-0 flex-1 flex-col",
                  isContentFullBleed
                    ? "relative w-full overflow-hidden"
                    : manager
                      ? "justify-start overflow-y-auto px-4 pt-2 pb-4 supports-[justify-content:safe_center]:justify-center-safe"
                      // justify-center on the scrollport clips the top of a
                      // long grid. Short player screens center via my-auto
                      // on the content shell below.
                      : "overflow-y-auto px-4 pt-2",
                  // On a short phone the lobby's QR preview yields space to the
                  // toolbar. Its full-size dialog stays available above the fold.
                  showFlowToolbar && controls && statusName === STATUS.SHOW_ROOM &&
                    "[@media(height<42rem)]:max-sm:[&_section>div>button[aria-haspopup=dialog]>div:first-child]:max-w-24!",
                  // FB-HUD5 (WP-G): the toolbar is `absolute inset-x-0 top-0`
                  // AND the canvas now extends full-bleed behind it
                  // (FlowerBattleDisplay's root is `absolute inset-0`, no
                  // longer `h-full` of the content area), so the content area
                  // does NOT need a `pt-[var(--toolbar-h)]` push-down any more
                  // — the floating buttons reveal the scene through the gaps
                  // and the toolbar's vertical strip shows actual scene
                  // pixels instead of the body cream radial-gradient.
                  // Cream-chip-wrapper bg stays off in this branch (see Group
                  // A/B/C below), so the canvas reads through.
                  // The rejoin QR now lives inline in the top host-icon row (no
                  // longer a fixed bottom-left badge), so the old manager-only
                  // pb-24 pad that cleared it is gone. Manager keeps pb-4 on
                  // this scrollport. The player pad sits on the inner shell:
                  // Chromium offsets sticky bottom-0 by the scrollport's
                  // padding-bottom, which left answer-actions 16px above the
                  // name bar with tappable cards in the gap (GK-09).
                  !isConnected && "pointer-events-none opacity-60 select-none",
                )}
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
                    "animate-screen-in flex w-full flex-col",
                    // my-auto centers a short player screen and collapses
                    // when the content is taller, so the scroller starts
                    // at the top. pb-4 is the player bottom pad (see the
                    // scrollport comment): it must not live on the scroller
                    // or sticky answer-actions float above the name bar.
                    // A screen with an action row drops that pad so the row
                    // also sits on the name bar at the end of the scroll.
                    // The answer stage fills the scroller and ends with its own
                    // action row, so it needs neither centering nor a pad.
                    // Manager keeps the flex-1 height chain and its own pad.
                    manager || isContentFullBleed
                      ? "min-h-0 flex-1"
                      : statusName === STATUS.SELECT_ANSWER
                        ? "grow"
                        : clsx("my-auto justify-center", stickyActionCount > 0 ? "pb-0" : "pb-4"),
                    isContentFullBleed && "h-full",
                    manager && !isContentFullBleed && "justify-start supports-[justify-content:safe_center]:justify-center-safe",
                  )}
                >
                  <StickyActionsContext.Provider value={registerStickyAction}>
                    {children}
                  </StickyActionsContext.Provider>
                </div>
              </div>

              {!manager && player && (
                <div
                  data-testid="player-footer"
                  className="sticky bottom-0 z-50 flex shrink-0 items-center justify-between bg-[var(--footer-bg)] px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-lg font-bold text-[var(--footer-text)]"
                >
                  <p className="min-w-0 flex-1 truncate text-[var(--footer-text)]" title={player.username}>
                    {player.username}
                  </p>
                  {!hidePlayerPoints && (
                    <div className="shrink-0 rounded-lg border border-hairline bg-surface px-3 py-1 text-lg text-field-ink tabular-nums">
                      {player.points}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </GameAudienceContext.Provider>
  )
}

export default GameWrapper
