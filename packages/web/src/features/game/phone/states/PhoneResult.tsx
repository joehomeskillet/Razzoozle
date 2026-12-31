import type { MergedAchievement } from "@razzoozle/common/achievements"
import type { Team } from "@razzoozle/common/constants"
import type { CommonStatusDataMap } from "@razzoozle/common/types/game/status"
import { RichText } from "@razzoozle/web/components/RichText"
import { useMotionReduced } from "@razzoozle/web/features/theme/preferences"
import type { TFunction } from "i18next"
import { Check, X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import AchievementBadge from "../../achievements/AchievementBadge"
import { usePinImageFailure } from "../../components/answers/imageContain"
import { dropPinAnswer } from "../../components/stage/DropPinReveal"
import { posLabel } from "../../components/stage/AnswerRevealPanel"
import { usePlayerStore } from "../../stores/player"
import { loadAchievementMeta } from "../../utils/achievements"
import { gameNumberFormat, gameValueFormat } from "../../utils/score"
import { normalizeText } from "../../utils/text-match"
import { trophyName } from "../../utils/trophyName"
import { Board } from "../Board"
import { FitText } from "../FitText"
import { PhoneFigure } from "../PhoneFigure"
import { usePhoneGame } from "../phoneGame"
import { solutionIndices, wrongParts, type Extra, type ResultModel, type Verdict } from "../resultModel"
import { useResultEffects } from "../useResultEffects"
import { GroupChoice } from "./solutions/GroupChoice"
import { OrderList } from "./solutions/OrderList"
import { OwnAnswer } from "./solutions/OwnAnswer"
import { PairList, type SolutionPair } from "./solutions/PairList"
import { PinSolution } from "./solutions/PinSolution"
import { SolutionBand } from "./solutions/SolutionBand"

type Data = CommonStatusDataMap["SHOW_RESULT"]
type Own = ReturnType<typeof usePhoneGame.getState>["own"]
type Translate = (key: string, options?: Record<string, unknown>) => string
type Solution = { lead?: string; spoken?: string; above?: ReactNode; content?: ReactNode }
const confidenceLevels = ["high", "medium", "low"] as const
const tones = { right: "right", partial: "half", wrong: "empty", missed: "empty" } as const

export interface PhoneResultProps {
  data: Data
  questionNumber: number
  band?: Team
  world?: Extra
}

function pairSolution(data: Data, own: Own, t: Translate, translate: TFunction): Solution | undefined {
  const q = own?.data
  const submitted = Array.isArray(own?.value) ? own.value : []
  let pairs: readonly SolutionPair[] | undefined
  let steps: readonly { label: string; options: readonly string[]; position: number }[] = []
  let kind = "pairs"
  if (data.correctMatchPairs?.length || data.correctMatches?.length) {
    steps = (q?.matchItems ?? []).map((item, position) => ({ ...item, position }))
    pairs = data.correctMatchPairs?.length ? data.correctMatchPairs
      : steps.length === data.correctMatches?.length
        ? steps.map(({ label }, index) => [label, data.correctMatches![index]])
        : undefined
  } else if (data.correctOptions?.length) {
    kind = "gaps"
    const label = (index: number) => translate("game:phone.steps.blankName", { n: index + 1 })
    pairs = data.correctOptions.map((right, index) => [label(index), right])
    steps = (q?.slotOptions ?? []).map((options, position) => ({ label: label(position), options, position }))
  } else if (data.correctTokenPos?.length) {
    kind = "words"
    pairs = data.correctTokenPos.map(({ token, pos }) => [token, pos])
    steps = (q?.tokens ?? []).flatMap((label, position) => q?.disabledTokens?.includes(position)
      ? [] : [{ label, options: q?.posSet ?? [], position }])
  }
  if (!pairs?.length) return
  const wrong = steps.length === pairs.length && steps.every(({ label }, i) => label === pairs[i][0])
    ? wrongParts(steps.map(({ position, options }, i) => {
        const index = submitted[position]
        return { own: index != null && options[index] !== undefined ? index : null, options, right: pairs[i][1] }
      }))
    : null
  // A complete or unprovable comparison shows the whole solution.
  const filtered = wrong?.length ? wrong.map(i => pairs[i]) : pairs
  const shown = kind === "words" ? filtered.map(([word, pos]) => [word, posLabel(pos, translate)] as const) : filtered
  const lead = wrong?.length && wrong.length < pairs.length
    ? t(`${kind}Count`, { count: pairs.length - wrong.length, total: pairs.length })
    : t(kind)
  return {
    spoken: shown.map(([label, right]) => `${label}: ${right}`).join(", "),
    content: <><p className="phone-text">{lead}</p><PairList pairs={shown} segments={kind === "gaps" && !wrong?.length ? q?.segments : undefined} /></>,
  }
}

function scoredSolution(
  data: Data, own: Own, verdict: Verdict, t: Translate, translate: TFunction, lang: string,
  pinImage: ReturnType<typeof usePinImageFailure>,
): Solution {
  const pairs = pairSolution(data, own, t, translate)
  if (pairs) return pairs
  const order = data.correctOrder?.map(id => data.items?.find(item => item.id === id)?.label)
  const items = order?.length && order.every((item): item is string => item !== undefined)
    ? order : data.correctChunks?.filter(Boolean)
  if (items?.length) {
    return {
      lead: t(order?.length ? "order" : "sentence"),
      spoken: items.join(", "),
      content: <OrderList items={items} />,
    }
  }
  if (data.dropPin) {
    const pin = { ...data.dropPin, playerPin: verdict === "missed" ? undefined : data.dropPin.playerPin }
    if (pin.hotspots.length || pin.playerPin) {
      const lead = pin.hotspots.length && !pinImage.imageFailed ? t(pin.hotspots.length === 1 ? "pinArea" : "pinZones") : undefined
      return {
        lead,
        spoken: lead,
        above: <PinSolution {...pin} imageFailure={pinImage} />,
        content: !pinImage.imageFailed && pin.playerPin && <p className="phone-text">{t("yourPin")}</p>,
      }
    }
  }
  const raw = data.correctAnswer
  const fallback = data.correctHotspotIndex == null ? raw
    : raw ? dropPinAnswer(raw, translate) : `#${data.correctHotspotIndex + 1}`
  const options = own?.data.answers
  const indices = solutionIndices(options, raw, data.correctIndices)
  const choices = indices && options ? indices.map(index => ({ index, text: options[index] })) : []
  const numeric = own?.data.type === "slider" || own?.data.type === "mathematik"
  const value = numeric && typeof own?.value === "string" ? Number(own.value.replace(",", ".")) : own?.value
  const [solution, ...unit] = numeric && raw ? raw.split(" ") : []
  const solutionNumber = Number(solution)
  const format = gameValueFormat(lang)
  const withUnit = (value: number, suffix: string) => t("valueWithUnit", { value: format(value), unit: suffix }).trim()
  const spoken = choices.length ? choices.map(({ text }) => text).join(", ")
    : solution && Number.isFinite(solutionNumber) ? withUnit(solutionNumber, unit.join(" ").trim()) : fallback
  const submitted = numeric && raw && typeof value === "number" && Number.isFinite(value) && value !== solutionNumber
    ? withUnit(value, (own?.data.unit ?? unit.join(" ")).trim()) : undefined
  if (own?.data.type === "slider" && verdict === "right" && submitted && spoken) {
    return {
      spoken,
      content: <><p className="phone-row"><RichText text={t("exact", { value: spoken })} /></p><OwnAnswer numeric value={submitted} /></>,
    }
  }
  if ((verdict === "right" && own && !submitted) || !spoken) return { spoken }
  const plural = (data.correctIndices?.length ?? choices.length) > 1
  return {
    lead: t(plural ? "solutions" : "solution"),
    spoken,
    content: <>
      <div className={choices.length
        ? "-mx-5 -mt-5 divide-y-2 divide-ink [@media(min-height:700px)]:-mt-6.5"
        : "-mx-5"}>
        {choices.length ? choices.map(({ index, text }) => <SolutionBand key={index} index={index} text={text} />)
          : <SolutionBand text={spoken} />}
      </div>
      {submitted && <OwnAnswer numeric value={submitted} />}
      {own?.data.type === "type-answer" && typeof own.value === "string" &&
        <OwnAnswer value={own.value.trim()} />}
    </>,
  }
}

function unscoredBoard(data: Data, own: Own, questionNumber: number, t: Translate, translate: TFunction, lang: string) {
  const confidence = own?.data.type === "confidence" || data.message.startsWith("game:confidence.")
  const labels = confidence ? confidenceLevels.map(level => translate(`game:phone.question.confidence.${level}`)) : own?.data.answers
  const responses = data.responses
  const answered = ["game:pollThanks", "game:confidence.thanks", "game:wordCloud.thanks", "game:brainstorm.thanks", "game:microLesson.done"].includes(data.message)
  const value = answered ? own?.value : undefined
  if (responses?.length && labels?.length === responses.length) {
    return {
      above: <FitText as="h1" text={t("group")} max={40} min={26} className="mb-4 font-bold leading-tight" />,
      below: <GroupChoice labels={labels} responses={responses} own={typeof value === "number" ? value : undefined} shapes={!confidence} />,
    }
  }
  const entries = Object.entries(data.textResponses ?? {}).sort(([a, n], [b, m]) => m - n || a.localeCompare(b, lang))
  const type = own?.data.type ?? (data.message.startsWith("game:wordCloud.") ? "word-cloud" : undefined)
  const submitted = typeof value === "string" ? value.trim() : ""
  // The player payload is limited to the 50 leading groups.
  const complete = entries.length < 50
  if (submitted && entries.length && type === "brainstorm") {
    const total = entries.reduce((sum, [, count]) => sum + count, 0)
    const [start, end] = t("ideaCount", { count: total, value: "\uFFFC" }).split("\uFFFC")
    const number = t("number", { value: total })
    return {
      above: <h1 className="phone-word mb-4">{complete ? <>{start}<strong>{number}</strong>{end}</> : t("ideaSaved")}</h1>,
      below: <><p className="phone-text wrap-anywhere">{submitted}</p><p className="phone-text mt-3">{t("look")}</p></>,
    }
  }
  if (entries.length && type === "word-cloud") {
    const ownCount = submitted && entries.find(([text]) => normalizeText(text) === normalizeText(submitted))?.[1]
    const others = ownCount ? ownCount - 1 : undefined
    const [start, end] = others !== undefined
      ? t(others ? "wordOthers" : "wordOnly", { count: others, value: "\uFFFC" }).split("\uFFFC")
      : []
    const frequent = entries.slice(0, 3).map(([text, count]) => t("wordAndCount", { text, count }))
    return {
      above: start !== undefined
        ? <h1 className="phone-word mb-4 wrap-anywhere">{start}<strong>{submitted}{end}</strong></h1>
        : <FitText as="h1" text={t("wordCloud")} max={40} min={26} className="mb-4 font-bold leading-tight" />,
      below: <p className="phone-text wrap-anywhere">{t("frequent", { list: frequent.join(t("separator")) })}</p>,
    }
  }
  const { answered: progress, playerCount } = usePhoneGame.getState()
  const total = data.playerCount ?? playerCount
  return {
    waiting: true,
    above: <>
      {answered && <p className="phone-text flex items-center gap-2"><Check aria-hidden />{t("saved")}</p>}
      <FitText as="h1" text={t("look")} max={60} min={32} className="mb-4 font-bold leading-none" />
    </>,
    below: total != null && progress?.question === questionNumber
      ? <p className="phone-text">{t("answered", { current: progress.count, total, count: progress.count })}</p> : undefined,
  }
}

function resultStanding(model: ResultModel, t: Translate, trophyLabel: string | undefined, compact: boolean, collected?: string) {
  const rank = model.rank && (model.rank.from === undefined
    ? t("rank", { rank: model.rank.to }) : t("rankUp", { from: model.rank.from, to: model.rank.to }))
  const extra = collected && model.extra?.kind !== "trophy" ? undefined : model.extra
  let detail: string | undefined
  switch (extra?.kind) {
    case "trophy": detail = t("newTrophy", { name: trophyLabel }); break
    case "points": detail = t("total", { count: extra.points }); break
    case "ahead": detail = extra.name ? t("ahead", { name: extra.name }) : undefined; break
    case "swimAhead": detail = extra.name ? t("swimAhead", { name: extra.name }) : t("swimFirst"); break
    case "flower":
    case "pyramid": detail = t(extra.kind, extra); break
  }
  if (!rank && !detail && !collected) return null
  if (rank && detail && extra?.kind === "points" && compact) {
    return <p className="phone-text">{rank}{t("separator")}{detail}</p>
  }
  return <div className="space-y-1">
    {rank && <FitText as="p" text={rank} max={32} min={20} className="font-bold leading-tight" />}
    {detail && (collected
      ? <FitText as="p" text={detail} max={22} min={16} className="phone-text" />
      : <p className="phone-text wrap-anywhere">{detail}</p>)}
    {collected && <div role="status"><FitText as="p" text={collected} max={22} min={16} className="phone-text" /></div>}
  </div>
}

function ResultPoints({ points, reduced, format }: { points: number; reduced: boolean; format: (value: number) => string }) {
  const [count, setCount] = useState(points)
  useLayoutEffect(() => {
    if (reduced) return
    const start = performance.now()
    setCount(0)
    let frame = requestAnimationFrame(function tick(now) {
      const progress = Math.min(1, (now - start) / 600)
      setCount(Math.round(points * progress))
      if (progress < 1) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [points, reduced])
  return <div aria-hidden data-testid="phone-result-points" data-counting={(!reduced && count !== points) || undefined}><FitText text={`+${format(reduced ? points : count)}`} max={60} min={32} className="font-bold leading-none tabular-nums" /></div>
}

export function PhoneResult({ data, questionNumber, band, world }: PhoneResultProps) {
  const { t: translate, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? i18n.language
  const number = gameNumberFormat(lang)
  const t: Translate = (key, options) => translate(`game:phone.result.${key}`, {
    ...options,
    ...Object.fromEntries(Object.entries(options ?? {}).flatMap(([name, value]) => typeof value === "number"
      ? [[name === "count" ? "n" : name, number(value)]] : [])),
  })
  const latest = usePhoneGame(s => s.own)
  const grants = usePhoneGame(s => s.grants?.question === questionNumber ? s.grants.counts : null)
  const items = Object.entries(grants ?? {}).map(([id, amount]) => `${translate(`game:pyramid.item.${id}.label`)} ${number(amount)}`)
  const collected = items.length ? t("jokers", { items: items.join(t("separator")) }) : undefined
  const own = latest?.question === questionNumber ? latest : null
  const late = usePhoneGame(s => s.late === questionNumber)
  const ranOut = usePhoneGame(s => s.ranOut === questionNumber)
  const hideRank = usePlayerStore(s => s.flowerBattlePlayerStatus?.victoryResolved === false)
  const model = useResultEffects(data, questionNumber, { late, ranOut, hideRank, world })
  const pinImage = usePinImageFailure(data.dropPin?.imageUrl)
  const trophy = model.extra?.kind === "trophy" ? model.extra.id : undefined
  const [catalog, setCatalog] = useState<MergedAchievement[]>([])
  useEffect(() => {
    if (!trophy) return
    let active = true
    void loadAchievementMeta().then(list => {
      if (active) setCatalog(list)
    })
    return () => { active = false }
  }, [trophy])
  const trophyMeta = catalog.find(item => item.id === trophy)
  const trophyLabel = trophy ? trophyName(trophy, trophyMeta, translate, lang) : undefined
  const [showMedal, setShowMedal] = useState(false)
  const resultContent = useRef<HTMLDivElement>(null)
  const medalSpace = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const content = resultContent.current
    const space = medalSpace.current
    const field = content?.closest<HTMLElement>(".phone-board-below")
    if (!field || !content || !space) return
    const measure = () => {
      const { paddingTop, paddingBottom } = getComputedStyle(field)
      const available = field.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
      const required = content.offsetHeight + space.offsetHeight + parseFloat(getComputedStyle(space).marginTop)
      setShowMedal(window.innerHeight >= 480 && Math.floor(available) >= required)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(field)
    observer.observe(content)
    observer.observe(space)
    return () => observer.disconnect()
  }, [trophy, model.verdict])
  const reduced = useMotionReduced()
  const wait = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const sheet = wait.current
    if (!sheet) return
    if (!sheet.animate) {
      sheet.hidden = true
      return
    }
    const motion = sheet.animate(
      [{ transform: "translateY(0)" }, { transform: "translateY(100%)" }],
      { duration: 280, easing: "cubic-bezier(.5,0,.9,.4)", fill: "forwards" },
    )
    return () => motion?.cancel()
  }, [questionNumber, reduced, model.verdict])

  if (model.verdict === "unscored") {
    const { above, below, waiting } = unscoredBoard(data, own, questionNumber, t, translate, lang)
    return (
      <div className={`flex min-h-0 flex-1 flex-col ${waiting ? "scene-preview" : ""}`} data-scene={waiting ? "lobby" : undefined}>
        <Board tone="scene" band={band} above={above} below={below} testId="answer-result" />
      </div>
    )
  }

  const { verdict, points, lead } = model
  const solution = scoredSolution(data, verdict === "missed" && own ? { ...own, value: null } : own, verdict, t, translate, lang, pinImage)
  const standing = resultStanding(model, t, trophyLabel, verdict !== "right" && Boolean(solution.spoken), collected)
  const headline = t(verdict)
  const leads = [lead && t(lead), solution.lead].filter(Boolean).join(" ")
  const announcement = [
    headline,
    points && t("earned", { count: points }),
    solution.spoken && (solution.spoken === solution.lead ? t("spokenPin") : t("spokenSolution", { value: solution.spoken })),
  ].filter(Boolean).join(t("separator")) + t("stop")
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="sr-only" role="status" aria-atomic="true"><RichText text={announcement} /></div>
      <Board
        tone={tones[verdict]}
        band={band}
        testId="answer-result"
        // The tile of a new trophy is the picture of this board.
        figure={!trophy && <PhoneFigure name={verdict === "missed" ? "wrong" : verdict} />}
        above={
          <div className="space-y-3 pb-5">
            <div className="flex items-center gap-2" data-testid={verdict === "right" ? "correct-answer-highlight" : undefined}>
              {verdict === "right" && <Check aria-hidden className="size-7 shrink-0" />}
              {verdict === "wrong" && <X aria-hidden className="size-6 shrink-0" />}
              <FitText as="h1" text={headline} max={40} min={26} className="font-semibold leading-tight" />
            </div>
            {data.practice && <p className="phone-text">{translate("game:scoring.practice")}</p>}
            {points !== undefined && <ResultPoints key={questionNumber} points={points} reduced={reduced} format={number} />}
            {leads && <p className="phone-text">{leads}</p>}
            {solution.above}
          </div>
        }
        below={
          <div ref={resultContent} className="relative flex flex-col gap-3">
            {solution.content}
            {standing}
            {trophy && (
              <div ref={medalSpace} aria-hidden className={`left-0 mt-2 size-20 ${showMedal ? "absolute top-full" : "invisible fixed top-0"}`}>
                {showMedal && <AchievementBadge id={trophy} size="xl" threshold={trophyMeta?.threshold} />}
              </div>
            )}
          </div>
        }
      />
      {!reduced && <div ref={wait} aria-hidden data-testid="phone-result-wait"
        className="scene-preview pointer-events-none absolute inset-0 bg-scene-bg" data-scene="lobby" />}
    </div>
  )
}
