import { EVENTS } from "@razzoozle/common/constants"
import type { SharedResult } from "@razzoozle/common/types/game"
import { DEFAULT_THEME } from "@razzoozle/common/types/theme"
import Background from "@razzoozle/web/components/Background"
import Button, { buttonClass } from "@razzoozle/web/components/Button"
import Card from "@razzoozle/web/components/Card"
import Loader from "@razzoozle/web/components/Loader"
import { dispatchCelebration } from "@razzoozle/web/experiences/shared/celebration/ConfettiAdapter"
import RecapSequence from "@razzoozle/web/features/game/components/RecapSequence"
import TeamLeaderboard from "@razzoozle/web/features/game/components/TeamLeaderboard"
import TrophySticker from "@razzoozle/web/features/game/components/TrophySticker"
import { useEvent, useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { safeHex } from "@razzoozle/web/features/game/utils/color"
import { competitionRanks } from "@razzoozle/web/features/game/utils/rank"
import useStickerExport from "@razzoozle/web/features/game/utils/useStickerExport"
import { useNavigate } from "@tanstack/react-router"
import clsx from "clsx"
import { Share2, Sparkles } from "lucide-react"
import { motion, useReducedMotion } from "motion/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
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

const podiumHeights = ["90%", "75%", "60%"]

// Left to right. The winner arrives last.
const podiumColumns = [
  { place: 1, delay: 0.35 },
  { place: 0, delay: 0.6 },
  { place: 2, delay: 0.15 },
]

const medalColor = [
  {
    background: "bg-tier-gold",
    border: "border-tier-gold",
    text: "text-field-ink",
  },
  {
    background: "bg-tier-silver",
    border: "border-tier-silver",
    text: "text-field-ink",
  },
  {
    background: "bg-tier-bronze",
    border: "border-tier-bronze",
    text: "text-surface",
  },
]

const Medal = ({ rank }: { rank: number }) => {
  const color = medalColor[rank - 1]

  return (
    <div
      className={clsx(
        "relative flex aspect-square size-14 items-center justify-center overflow-hidden rounded-full border-4 text-2xl font-extrabold drop-shadow-sm md:size-20 md:border-6 md:text-4xl",
        color.background,
        color.border,
        color.text,
      )}
    >
      <div className={clsx("pointer-events-none absolute inset-0 overflow-hidden rounded-full", rank === 3 && "hidden")}>
        <div className="absolute top-[30%] left-1/2 h-6 w-[160%] -translate-x-1/2 -rotate-40 bg-surface opacity-60" />
        <div className="absolute top-[70%] left-1/2 h-3 w-[160%] -translate-x-1/2 -rotate-40 bg-surface opacity-60" />
      </div>
      <p className="relative z-10">{rank}</p>
    </div>
  )
}

// ─── Winner sticker (opt-in, rank 1 only) ─────────────────────────────────────
// Mirrors PlayerFinished's ShareStickerButton: an off-screen <TrophySticker/>
// capture root + an opt-in button that snapshots it to PNG via useStickerExport.

const WinnerStickerButton = ({
  name,
  points,
  subject,
}: {
  name: string
  points: number
  subject: string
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
        backgroundColor: safeHex(theme.colorSecondary, DEFAULT_THEME.colorSecondary),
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
        <Sparkles aria-hidden />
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
        />
      </div>
    </>
  )
}

const SharePage = ({ id }: Props) => {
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
      <Background field="cream" scrollable>
        <Card className="max-w-md items-center text-center">
          <p role="alert" className="text-base font-semibold leading-relaxed text-field-ink">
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
        </Card>
      </Background>
    )
  }

  if (!result) {
    return (
      <Background field="cream">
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
  const ranks = competitionRanks(players)
  const top3 = players.slice(0, 3)
  const restPlayers = players.slice(3)
  const winner = players[0]

  return (
    <Background field="cream" align="top">
      <div className="relative z-10 flex min-h-0 w-full flex-1 flex-col items-center">
        {/* Older browsers can centre an overflowing recap despite `safe center`. */}
        {hasRecap && recap && !recapDone && (
          <div className="max-md:*:justify-start!" style={{ "--game-fg": "var(--color-field-ink)" } as React.CSSProperties}>
            <RecapSequence
              superlatives={recap.superlatives}
              onComplete={() => setRecapDone(true)}
            />
          </div>
        )}

        <div
          className={clsx(
            "z-10 flex min-h-0 w-full max-w-3xl flex-1 flex-col items-center overflow-y-auto px-4 pt-6 pb-4 transition-opacity *:shrink-0 lg:pt-0",
            { "invisible opacity-0": hasRecap && !recapDone },
          )}
        >
          <header className="mb-8 w-full text-center lg:mb-4">
            <h2 className="max-w-full text-3xl font-extrabold tracking-tight text-balance wrap-anywhere hyphens-auto md:text-4xl">
              {result.subject}
            </h2>
            <p className="mt-2 text-sm text-field-ink/80">
              {formattedDate
                ? t("results:share.datedTitle", { date: formattedDate })
                : t("results:share.title")}
            </p>
          </header>

          {recap?.flowerBattleStandings && <TeamLeaderboard standings={recap.flowerBattleStandings} />}

          <div className="flex w-full max-w-xl h-72 md:h-80 items-end justify-center gap-2 md:gap-4 px-2">
            {podiumColumns.map(({ place, delay }) => {
              const player = top3[place]
              return (
                player && (
                  <motion.div
                    key={place}
                    initial={reducedMotion ? false : { opacity: 0, y: 80 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      reducedMotion
                        ? undefined
                        : { duration: 0.5, ease: "easeOut", delay }
                    }
                    className="flex w-1/3 max-w-40 min-w-0 flex-col items-center gap-2"
                    style={{ height: podiumHeights[ranks[place] - 1] }}
                  >
                    <p className="line-clamp-2 max-w-full shrink-0 px-1 text-center text-sm font-bold wrap-anywhere md:text-base">
                      {player.username}
                    </p>
                    <div className="flex w-full flex-1 flex-col items-center justify-between rounded-t-theme bg-brand-accent pt-4 pb-3 shadow-flat">
                      <Medal rank={ranks[place]} />
                      <p className="text-lg font-bold text-accent-contrast-text tabular-nums md:text-xl">
                        {player.points}
                      </p>
                    </div>
                  </motion.div>
                )
              )
            })}
          </div>

          {restPlayers.length > 0 && (
            <div className="mt-8 flex w-full max-w-xl flex-col gap-2 px-2">
              {restPlayers.map((player, idx) => {
                const displayRank = ranks[top3.length + idx]
                return (
                  <motion.div
                    key={player.username + idx}
                    initial={reducedMotion ? false : { opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      reducedMotion
                        ? undefined
                        : { duration: 0.3, delay: idx * 0.05 + 0.8 }
                    }
                    className="text-field-ink flex min-h-11 w-full items-center gap-4 rounded-theme border border-hairline bg-surface px-4 py-2 text-lg font-semibold"
                  >
                    <span className="min-w-10 shrink-0 font-bold tabular-nums slashed-zero">
                      {displayRank}.
                    </span>
                    <span title={player.username} className="min-w-0 flex-1 truncate">
                      {player.username}
                    </span>
                    <span className="shrink-0 font-bold tabular-nums slashed-zero">
                      {player.points}
                    </span>
                  </motion.div>
                )
              })}
            </div>
          )}

          <div className="mt-8 flex w-full max-w-xs flex-col gap-2">
            <Button type="button" variant="stage" size="lg" onClick={handleShareClick}>
              <Share2 aria-hidden />
              {t(canShare ? "results:share.shareLink" : "results:share.copyLink")}
            </Button>

            {winner && (
              <WinnerStickerButton
                name={winner.username}
                points={winner.points}
                subject={result.subject}
              />
            )}

            {/* ── Host-conversion CTA ── A stranger landing on /r/:id can spin up
                their own game (primary) or self-host the project (quiet). */}
            <a href="/" className={buttonClass("primary", "lg")}>
              {t("results:share.playSelf")}
            </a>

            <a
              href="https://github.com/joehomeskillet/Razzoozle"
              target="_blank"
              rel="noreferrer"
              className="text-primary-readable inline-flex min-h-11 items-center self-center text-sm font-semibold underline-offset-4 hover:underline"
            >
              {t("results:share.hostYourOwn")}
            </a>
          </div>
        </div>
      </div>
    </Background>
  )
}

export default SharePage
