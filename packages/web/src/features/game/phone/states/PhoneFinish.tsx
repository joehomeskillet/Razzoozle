import { TEAMS } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { buttonClass } from "@razzoozle/web/components/Button"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { readStoredAchievements } from "../../components/TrophyGallery"
import TrophySticker from "../../components/TrophySticker"
import { usePlayerStore } from "../../stores/player"
import { ACHIEVEMENT_META } from "../../utils/achievements"
import { persistAchievements } from "../../utils/achievementsStore"
import { competitionRanks } from "../../utils/rank"
import { gameNumberFormat } from "../../utils/score"
import useStickerExport from "../../utils/useStickerExport"
import { Board } from "../Board"
import { FitText } from "../FitText"
import { finishKind, teamRows } from "../finishModel"
import { PhoneFigure } from "../PhoneFigure"
import { useKeyboard } from "../useKeyboard"
import { FinishDetails } from "./FinishDetails"
import { FinishRanking } from "./FinishRanking"
import { FinishTeams } from "./FinishTeams"
import { FinishTrophies } from "./FinishTrophies"

type View = "details" | "ranking" | "trophies"
type Finished = CommonStatusDataMap["FINISHED"]
const link = "inline-flex min-h-11 min-w-11 items-center font-semibold underline underline-offset-4"

/** The least important way on. It goes where the board would have to roll for it. */
function SuggestLink() {
  const { t } = useTranslation()
  const element = useRef<HTMLAnchorElement>(null)
  const measure = () => {
    const node = element.current
    const field = node?.closest(".phone-board-below")
    if (!node || !field) return
    node.hidden = false
    // In a low window the two fields roll together.
    node.hidden = [field, field.parentElement!].some(({ scrollHeight, clientHeight }) => scrollHeight > clientHeight + 1)
  }
  useLayoutEffect(measure)
  useLayoutEffect(() => {
    const field = element.current?.closest(".phone-board-below")
    if (!field) return
    const observer = new ResizeObserver(measure)
    for (const part of [field, ...field.children]) observer.observe(part)
    return () => observer.disconnect()
  }, [])
  return <a ref={element} className={link} href="/submit">{t("submit:form.title")}</a>
}

export function PhoneFinish({ data }: { data: Partial<Finished> }) {
  const { t, i18n } = useTranslation()
  const { height } = useKeyboard()
  const { player, gameId, experienceTransition, pyramidTeamSteps } = usePlayerStore()
  const format = gameNumberFormat(i18n.language)
  const name = player?.username ?? ""
  const recap = data.recap && "myRecap" in data.recap ? data.recap.myRecap : undefined
  const total = recap ? recap.correct + recap.wrong + (recap.partial ?? 0) + (recap.missed ?? 0) : 0
  const ids = useMemo(() => [...new Set(recap?.achievements)].filter(id => Object.hasOwn(ACHIEVEMENT_META, id)), [recap?.achievements])
  useEffect(() => {
    if (!gameId || !ids.length) return
    const stored = readStoredAchievements()
    persistAchievements(ids.filter(id => !stored[id]), `${gameId}:finished`)
  }, [ids, gameId])

  // Older snapshots can still contain all three ranks and public rows in a private game.
  const hidden = data.endScreen === "private"
  const projection = hidden ? undefined : experienceTransition?.resultsProjection
  const rank = hidden ? undefined : data.rank ?? recap?.rank ?? projection?.playerRank
  const all = data.top ?? []
  const top = hidden ? [] : data.endScreen === "top3" ? all.slice(0, 3) : all
  const ranks = competitionRanks(top)
  const projected = projection?.displayResults
  const rows = projected?.length
    ? data.endScreen === "top3" ? projected.slice(0, 3) : projected
    : top.map((row, i) => ({ ...row, rank: ranks[i] }))
  const matches = rows.filter(row => row.rank === rank && row.username === name)
  const mine = matches.length === 1 ? matches[0] : undefined
  const privateScore = hidden && all.length === 1 && all[0].username === name ? all[0].points : undefined
  const points = privateScore ?? mine?.points ?? player?.points ?? 0
  const kind = finishKind({ endScreen: data.endScreen, rank, points, playerCount: data.playerCount, correct: recap?.correct, total })
  const podium = kind === "podium"
  const showRank = podium || kind === "upper"
  const own = TEAMS.find(team => team === player?.teamId)
  const steps = experienceTransition?.mode === "pyramidClimb" ? pyramidTeamSteps : null
  const teams = projection?.teamStandings?.length && own ? teamRows(projection, own, steps ?? undefined) : []
  const teamGame = total > 0 && teams.length > 1
  const ranking = showRank && rows.length > 0
  const study = data.quizId && data.studyAllowed === true ? `/quizz/${encodeURIComponent(data.quizId)}/study` : null

  const [view, setView] = useState<View | null>(null)
  const opener = useRef<View | null>(null)
  const back = useRef<HTMLButtonElement>(null)
  const open = (next: View) => {
    window.history.pushState({ ...window.history.state, phoneFinish: next }, "")
    opener.current = next
    setView(next)
  }
  useEffect(() => {
    if (view) {
      back.current?.focus({ preventScroll: true })
      const close = () => setView(null)
      window.addEventListener("popstate", close)
      return () => window.removeEventListener("popstate", close)
    }
    if (opener.current) {
      document.getElementById(`finish-${opener.current}`)?.focus()
      opener.current = null
    }
  }, [view])

  const { exportSticker, isExporting, error } = useStickerExport()
  const capture = useRef<HTMLDivElement>(null)
  const [shared, setShared] = useState<string>()
  const share = async () => {
    if (!capture.current) return
    setShared(undefined)
    try {
      setShared(await exportSticker(capture.current))
    } catch {
      // The hook reports failures and ignores cancellation.
    }
  }
  const sticker = podium && (rank === 1 || rank === 2 || rank === 3) && !teamGame
  const trophyPrimary = showRank && !teamGame && ids.length > 0 && study
  const primary = buttonClass(podium ? "primary" : "stage", "md", "phone-button w-full phone-sideways:w-auto")
  const newGame = (main = false) => (
    <a href="/" data-testid="player-finished-new-game" className={main ? primary : link}>
      {t("game:finalResults.newGame")}
    </a>
  )
  const score = format(points)
  const count = data.playerCount ? format(data.playerCount) : undefined
  const outOf = (value: number, total: string) => t("game:phone.finish.outOf", { value: format(value), total })
  const trophyCount = { count: ids.length, value: format(ids.length) }

  if (view === "details" || (view === "ranking" && ranking) || (view === "trophies" && ids.length)) {
    const title = view === "details" ? t("game:phone.finish.detailsTitle")
      : view === "ranking" ? t("game:finalResults.standings")
      : t("game:phone.finish.trophiesTitle", { name, ...trophyCount })
    return (
      <Board
        tone={view === "trophies" ? "accent" : "empty"} edge={33} testId="finale-container"
        figure={view === "trophies" && <PhoneFigure name="trophies" />}
        above={<h1 className="phone-word mb-auto wrap-anywhere">{title}</h1>}
        below={view === "details" ? (
          <FinishDetails
            correct={recap && total ? outOf(recap.correct, format(total)) : undefined}
            points={score}
            place={rank ? count ? outOf(rank, count) : format(rank) : undefined}
            trophies={format(ids.length)}
          />
        ) : view === "ranking" ? (
          <FinishRanking rows={rows} own={mine ?? (rank ? { username: name, points, rank } : undefined)} format={format} />
        ) : <FinishTrophies ids={ids} />}
        bar={<>
          <button className={link} ref={back} type="button" onClick={event => {
            if (event.currentTarget.disabled) return
            event.currentTarget.disabled = true
            window.history.back()
          }}>{t("common:back")}</button>
          {view === "ranking" && newGame()}
        </>}
      />
    )
  }

  const trophyButton = ids.length > 0 && (
    <button id="finish-trophies" type="button" className={trophyPrimary ? primary : link} onClick={() => open("trophies")}>
      {trophyPrimary ? t("game:phone.finish.viewTrophies", trophyCount) : t("game:phone.finish.trophies")}
    </button>
  )
  const actions = (
    <div className="flex flex-wrap items-center gap-x-4 text-base">
      {sticker && (
        <button type="button" className={link} onClick={share} disabled={isExporting}>
          {isExporting ? t("game:recap.sticker.creating") : t("game:phone.finish.sticker")}
        </button>
      )}
      {!showRank && (
        <button id="finish-details" type="button" className={link} onClick={() => open("details")}>
          {t("game:phone.finish.details")}
        </button>
      )}
      {!trophyPrimary && trophyButton}
      {trophyPrimary && !podium && <a className={link} href={study}>{t("game:phone.finish.solutions")}</a>}
      {ranking && (
        <button id="finish-ranking" type="button" className={link} onClick={() => open("ranking")}>
          {t("game:finalResults.standings")}
        </button>
      )}
      {(teamGame || study) && newGame()}
      <SuggestLink />
    </div>
  )
  if (teamGame) {
    return (
      <FinishTeams rows={teams} format={format}>
        <div className="w-full wrap-anywhere phone-sideways:flex phone-sideways:items-center phone-sideways:justify-between">
          <p className="phone-text">
            {showRank && rank ? t("game:phone.finish.teamScoreRank", { name, score, rank: format(rank) })
              : t("game:phone.finish.teamScore", { name, score })}
          </p>
          {actions}
        </div>
      </FinishTeams>
    )
  }

  const lead = podium ? t("game:phone.finish.podium", { name })
    : kind === "few" ? t("game:phone.finish.thanks", { name }) : t("game:phone.finish.youGot", { name })
  const word = podium && rank ? format(rank) : kind === "upper" ? score
    : kind === "lower" && recap ? format(recap.correct) : t("game:phone.finish.joined")
  return (
    <>
      <Board
        tone={podium ? "accent" : "main"} edge={56} testId="finale-container"
        figure={<PhoneFigure name={!podium ? "finish" : rank === 1 ? "first" : "second"} end={gameId} />}
        above={
          <h1 className="flex flex-auto flex-col justify-end gap-4">
            <span className={`phone-word wrap-anywhere ${podium || kind === "lower" ? "mb-auto" : ""}`}>{lead} </span>
            <FitText text={word} max={height < 480 ? 64 : podium || kind === "lower" ? 220 : 120} min={32} className="font-extrabold leading-none tracking-tight" />
          </h1>
        }
        below={<>
          {podium && <p className="phone-word">{count
            ? t("game:phone.finish.podiumOf", { total: count, score })
            : t("game:phone.finish.podiumScore", { score })}</p>}
          {kind === "upper" && rank && <>
            <p className="phone-word">{t("game:phone.finish.points")}</p>
            <p className="phone-text mt-2">{t("game:phone.finish.position", { rank: format(rank), total: count })}</p>
          </>}
          {kind === "lower" && <>
            <p className="phone-word">{t("game:phone.finish.right", { total: format(total), count: recap?.correct })}</p>
            {!hidden && <p className="phone-text mt-2">{t("game:phone.finish.score", { score })}</p>}
          </>}
          {hidden && <p className="phone-text mt-1">{t("game:phone.finish.private")}</p>}
          {kind === "few" && study && <p className="phone-text">{total
            ? t("game:phone.finish.studyCount", { total: format(total), count: total })
            : t("game:phone.finish.studyHint")}</p>}
          {sticker && (error || shared) && <p role="status">{t(`game:recap.sticker.${error ? "error" : shared}`)}</p>}
          <div className="mt-auto pt-1 phone-sideways:flex phone-sideways:items-center phone-sideways:gap-6">
            {trophyPrimary ? trophyButton : study
              ? <a className={primary} href={study}>{t("game:phone.finish.study")}</a> : newGame(true)}
            {actions}
          </div>
        </>}
      />
      {sticker && (
        <div className="sr-only" aria-hidden="true">
          <div className="w-max whitespace-normal" ref={capture}>
            <TrophySticker rank={rank} name={name} points={points} subject={data.subject ?? ""} achievements={ids} {...{ playerCount: data.playerCount }} />
          </div>
        </div>
      )}
    </>
  )
}

export default PhoneFinish
