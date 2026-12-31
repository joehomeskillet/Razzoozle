import { EVENTS } from "@razzoozle/common/constants"
import type { SharedResult } from "@razzoozle/common/types/game"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import Background, { Brand } from "@razzoozle/web/components/Background"
import Button, { buttonClass } from "@razzoozle/web/components/Button"
import { FigureScene } from "@razzoozle/web/components/FigureScene"
import GithubIcon from "@razzoozle/web/components/GithubIcon"
import Loader from "@razzoozle/web/components/Loader"
import { useCharactersOn } from "@razzoozle/web/features/characters/useCharacters"
import { dispatchCelebration } from "@razzoozle/web/experiences/shared/celebration/ConfettiAdapter"
import RecapSequence from "@razzoozle/web/features/game/components/RecapSequence"
import TeamLeaderboard from "@razzoozle/web/features/game/components/TeamLeaderboard"
import TrophySticker from "@razzoozle/web/features/game/components/TrophySticker"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { Board } from "@razzoozle/web/features/game/phone/Board"
import { useScene } from "@razzoozle/web/features/theme/scene"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { safeHex } from "@razzoozle/web/features/game/utils/color"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import { gameNumberFormat } from "@razzoozle/web/features/game/utils/score"
import useStickerExport from "@razzoozle/web/features/game/utils/useStickerExport"
import { useNavigate } from "@tanstack/react-router"
import clsx from "clsx"
import { Share2, Sticker } from "lucide-react"
import { useReducedMotion } from "motion/react"
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PropsWithChildren, type ReactNode } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

/**
 * Full-screen award-reveal condition — kept as a named export so the SSR
 * regression suite (SharePage.test.tsx) can assert it directly: `result`
 * only ever becomes non-null via a socket event, which never fires during
 * renderToStaticMarkup, so the trigger can't be exercised via a component
 * render.
 */
export function shouldFireAwardReveal(
  hasResult: boolean,
  reducedMotion: boolean | null | undefined,
): boolean {
  return hasResult && !reducedMotion
}

interface Props {
  id: string
}

// ─── Winner sticker (opt-in, rank 1 only) ─────────────────────────────────────
// Mirrors PlayerFinished's ShareStickerButton: an off-screen <TrophySticker/>
// capture root + an opt-in button that snapshots it to PNG via useStickerExport.

const WinnerStickerButton = ({
  name,
  points,
  subject,
  playerCount,
}: {
  name: string
  points: number
  subject: string
  playerCount: number
}) => {
  const { t } = useTranslation()
  const theme = useThemeStore((s) => s.theme)
  const captureRef = useRef<HTMLDivElement>(null)
  const { exportSticker, isExporting } = useStickerExport()

  const onCreate = async () => {
    const node = captureRef.current
    if (!node) return
    try {
      const outcome = await exportSticker(node, {
        backgroundColor: safeHex(theme.accentColor, DEFAULT_THEME.accentColor),
      })
      toast.success(t(`game:recap.sticker.${outcome}`))
    } catch (err) {
      // User cancelled the native share sheet — not an error, stay silent.
      if (err instanceof Error && err.name === "AbortError") return
      toast.error(t("game:recap.sticker.error"))
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="stage"
        size="lg"
        onClick={onCreate}
        disabled={isExporting}
      >
        <Sticker aria-hidden />
        {isExporting
          ? t("game:recap.sticker.creating")
          : t("results:share.createSticker")}
      </Button>

      {/* Off-screen capture root for useStickerExport. */}
      <div
        ref={captureRef}
        aria-hidden
        style={{ position: "fixed", left: -99999, top: 0 }}
      >
        <TrophySticker
          rank={1}
          name={name}
          points={points}
          subject={subject}
          playerCount={playerCount}
        />
      </div>
    </>
  )
}

// The frame of the board: it owns the height and the safe areas and paints the ground.
export const SharedFrame = ({
  theme,
  children,
}: PropsWithChildren<{ theme: Parameters<typeof Brand>[0]["theme"] }>) => (
  <section
    className="relative flex h-dvh flex-col bg-(--scene-bg) pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-(--scene-fg)"
    style={{ "--game-fg": "var(--scene-fg)" } as CSSProperties}
  >
    <h1 className="mx-auto flex h-14 w-40 shrink-0 items-center justify-center py-3 font-bold">
      <Brand theme={theme} />
    </h1>
    {children}
  </section>
)

// Names and points of everyone on one board: the best three stand on the edge.
export const SharedBoard = ({
  title,
  dated,
  players,
  teams,
  actions,
}: {
  title: string
  dated: string
  players: { username: string; points: number }[]
  teams?: ReactNode
  actions: ReactNode
}) => {
  const { i18n } = useTranslation()
  const format = gameNumberFormat(i18n.language)
  const ranks = competitionRanks(players)
  const rows = (from: number, to?: number) => (
    <ol className="phone-row -mx-5 flex shrink-0 flex-col">
      {players.slice(from, to).map((player, index) => (
        <li key={player.username + index} className={clsx(
          "flex min-h-11 flex-wrap items-center gap-x-3 border-t-2 border-ink px-5 py-1.5",
          ranks[from + index] <= 3 && "bg-accent text-accent-contrast-text",
        )}>
          <span className="min-w-8 shrink-0 tabular-nums slashed-zero">{ranks[from + index]}.</span>
          <span className="min-w-16 flex-1 wrap-anywhere">{player.username}</span>
          <span className="ml-auto shrink-0 tabular-nums slashed-zero">{format(player.points)}</span>
        </li>
      ))}
    </ol>
  )

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col">
      <Board
        tone="empty"
        above={
          <>
            <header className="mb-auto">
              <h2 className="phone-question wrap-anywhere hyphens-auto">{title}</h2>
              <p className="phone-text mt-2">{dated}</p>
            </header>
            {teams}
            {rows(0, 3)}
          </>
        }
        below={
          <div className="phone-bleed flex flex-col px-5 pb-5">
            {players.length > 3 && rows(3)}
            <div className="-mx-5 flex flex-col gap-3 border-t-2 border-ink px-5 pt-3">
              {actions}
            </div>
          </div>
        }
      />
    </div>
  )
}

const SharePage = ({ id }: Props) => {
  const figures = useCharactersOn("notice")
  const navigate = useNavigate()
  const { connect, isConnected, socket } = useSocket()
  const { t, i18n } = useTranslation()
  const reducedMotion = useReducedMotion()
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function"

  const [loaded, setLoaded] = useState<SharedResult | null>(null)
  const [notFoundId, setNotFoundId] = useState<string | null>(null)
  const [timedOutId, setTimedOutId] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const result = loaded?.id === id ? loaded : null
  const notFound = !result && notFoundId === id
  const timedOut = timedOutId === id

  // The ground of a finished game. Loading and errors keep theirs.
  useScene(result ? "podium" : "work", "phone")
  const theme = useThemeStore((s) => s.theme)

  // Post-game recap reveal — mirror the live Podium pattern: when the shared
  // result carries superlatives, play the RecapSequence overlay BEFORE the
  // podium and gate the podium's fade-in until it completes. No recap ⇒ podium
  // shows immediately (recapDone starts true). hasRecap is recomputed from the
  // latest `result`; recapDone is synced via the effect below once data arrives.
  const recap = result?.recap
  const hasRecap = !!recap && recap.superlatives.length > 0
  const [recapDone, setRecapDone] = useState(false)
  useEffect(() => {
    // Start the recap gate closed only when there IS a recap; otherwise the
    // podium is free to show right away (matches today's behaviour).
    setRecapDone(!hasRecap)
  }, [hasRecap])

  useEffect(() => {
    connect()
  }, [connect])

  const handleSharedData = useCallback(
    (data: SharedResult) => {
      if (data && data.id === id) {
        setLoaded(data)
      }
    },
    [id],
  )

  useEvent(EVENTS.RESULTS.SHARED_DATA, handleSharedData)
  useEvent(EVENTS.RESULTS.SHARED_NOT_FOUND, (missingId) => {
    if (missingId === id) setNotFoundId(id)
  })

  // Award-reveal confetti — fires once via the shared celebration adapter
  // instead of mounting a persistent react-confetti canvas. `result` only
  // ever transitions null → object once per share-page load.
  useEffect(() => {
    if (shouldFireAwardReveal(!!result, reducedMotion)) {
      void dispatchCelebration(
        { id: "share-award-reveal", kind: "award-reveal", zIndex: 50 },
        !!reducedMotion,
      )
    }
  }, [result, reducedMotion])

  useEffect(() => {
    if (result || notFound) return
    setTimedOutId(null)
    if (isConnected) socket.emit(EVENTS.RESULTS.GET_SHARED, id)
    const timer = setTimeout(() => setTimedOutId(id), 6000)
    return () => clearTimeout(timer)
  }, [id, result, notFound, isConnected, socket, attempt])

  const formattedDate = useMemo(() => {
    if (!result?.date) return ""
    try {
      const date = new Date(result.date)
      return new Intl.DateTimeFormat(i18n.language, {
        day: "2-digit",
        month: "long",
        year: "numeric",
      }).format(date)
    } catch {
      return result.date
    }
  }, [result?.date, i18n.language])

  const copyToClipboard = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      toast.success(t("results:share.copied"))
    } catch {
      toast.error(t("manager:result.share.copyFailed"))
    }
  }

  const handleShareClick = async () => {
    if (canShare) {
      try {
        await navigator.share({
          title: result?.subject || t("results:share.shareTitle", { defaultValue: "Standings" }),
          url: window.location.href,
        })
      } catch (err) {
        if (err instanceof Error && err.name !== "AbortError") {
          await copyToClipboard()
        }
      }
    } else {
      await copyToClipboard()
    }
  }

  if (!result && (notFound || timedOut)) {
    return (
      <Background field="light" scrollable>
        <div className="flex w-full max-w-md flex-col gap-4 text-scene-fg">
          {notFound && figures !== "off" && (
            <div className="relative -mt-10 h-48 [@media(height<34rem)]:hidden"><FigureScene figures="duo" question /></div>
          )}
          <p role="alert" className="text-xl font-semibold">
            {t(notFound ? "results:share.notFound" : "results:share.timeout")}
          </p>
          {notFound ? (
            <Button onClick={() => navigate({ to: "/" })}>{t("common:home")}</Button>
          ) : (
            <Button onClick={() => {
              if (!isConnected) connect()
              setAttempt((previous) => previous + 1)
            }}>{t("common:offlinePage.retry")}</Button>
          )}
        </div>
      </Background>
    )
  }

  if (!result) {
    return (
      <Background field="light">
        <div className="z-10 flex flex-col items-center gap-4">
          <Loader className="h-20" />
          <p className="text-xl font-bold lg:text-stage-value">
            {t("results:share.loading")}
          </p>
        </div>
      </Background>
    )
  }

  const players = result.players ?? []
  const winner = players[0]
  const recapPending = hasRecap && !!recap && !recapDone

  return (
    <SharedFrame theme={theme}>
      {recapPending ? (
        // Older browsers can centre an overflowing recap despite `safe center`.
        <div className="relative flex min-h-0 flex-1 flex-col items-center max-md:*:justify-start!">
          <RecapSequence
            superlatives={recap.superlatives}
            onComplete={() => setRecapDone(true)}
          />
        </div>
      ) : (
        <SharedBoard
          title={result.subject}
          dated={
            formattedDate
              ? t("results:share.datedTitle", { date: formattedDate })
              : t("results:share.title")
          }
          players={players}
          teams={recap?.flowerBattleStandings && <TeamLeaderboard standings={recap.flowerBattleStandings} />}
          actions={
            <>
              <Button type="button" variant="stage" size="lg" className="phone-button shrink-0" onClick={handleShareClick}>
                <Share2 aria-hidden />
                {t(canShare ? "results:share.shareLink" : "results:share.copyLink")}
              </Button>

              {winner && (
                <WinnerStickerButton
                  name={winner.username}
                  points={winner.points}
                  subject={result.subject}
                  playerCount={players.length}
                />
              )}

              {/* ── Host-conversion CTA ── A stranger landing on /r/:id can spin up
                  their own game (primary) or self-host the project (quiet). */}
              <a href="/" className={clsx(buttonClass("primary", "lg"), "phone-button shrink-0")}>
                {t("results:share.playSelf")}
              </a>

              <a
                href="https://github.com/joehomeskillet/Razzoozle"
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center self-start text-base font-semibold underline decoration-2 underline-offset-4"
              >
                {t("results:share.hostYourOwn")}
              </a>

              {theme.showBranding && (
                <a
                  href="https://github.com/joehomeskillet/Razzoozle"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 self-start text-base font-semibold underline decoration-2 underline-offset-4"
                >
                  <GithubIcon size={16} />
                  {/* oxlint-disable-next-line no-undef */}
                  Razzoozle - v{__APP_VERSION__}
                </a>
              )}
            </>
          }
        />
      )}
    </SharedFrame>
  )
}

export default SharePage
