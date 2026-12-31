import { isUnscoredQuestionType } from "@razzoozle/common/constants"
import type { SoloCheckAnswerResponse } from "@razzoozle/common/types/game"
import Markdown from "@razzoozle/web/components/Markdown"
import { RichText } from "@razzoozle/web/components/RichText"
import { Check, X } from "lucide-react"
import { useEffect, useMemo, useRef, type ComponentProps } from "react"
import { useTranslation } from "react-i18next"
import type { PinPoint } from "../../components/answers/HotspotImage"
import { usePinImageFailure } from "../../components/answers/imageContain"
import { posLabel } from "../../components/stage/AnswerRevealPanel"
import { formatGameSolution, gameNumberFormat, gameValueFormat } from "../../utils/score"
import type { DraftValue, PhoneAnswerProps, PhoneQuestion } from "../answers/types"
import { FitText } from "../FitText"
import { PhoneFigure } from "../PhoneFigure"
import { AnswerBoard, type PhoneQuestionBoard } from "../PhoneQuestionBoard"
import { solutionIndices, wrongParts, type Verdict } from "../resultModel"
import { PinSolution } from "../states/solutions/PinSolution"
import { chunksOf } from "./useSoloAnswer"

const TONES = { right: "right", partial: "half", wrong: "empty", missed: "empty", unscored: "scene" } as const

function verdictOf(question: PhoneQuestion, result: SoloCheckAnswerResponse, missed?: boolean): Verdict {
  // The server can also leave a single question of any other type unscored.
  if (result.poll || isUnscoredQuestionType(question.type)) return "unscored"
  if (result.correct) return "right"
  if (missed) return "missed"
  // Assignments and older servers only put a partial in the points.
  return result.partial || result.points > 0 ? "partial" : "wrong"
}

/** The parts of an answer that are right, as the field counts them. null = the solution is only a text and does not tell. */
function rightParts(q: PhoneQuestion, value: DraftValue, solution: string): number[] | null {
  const own = Array.isArray(value) ? value : []
  const compare = (texts: string[], steps: { own: number | null; options: readonly string[] }[]) => {
    const wrong = texts.length === steps.length
      ? wrongParts(steps.map((step, index) => ({ ...step, right: texts[index] })))
      : null
    return wrong && steps.flatMap((_, index) => wrong.includes(index) ? [] : [index])
  }
  switch (q.type) {
    case "matching": {
      const items = q.matchItems ?? []
      const texts = solution.split(" · ").map((pair, index) => {
        const label = `${items[index]?.label} → `
        return pair.startsWith(label) ? pair.slice(label.length) : ""
      })
      return compare(texts, items.map(({ options }, index) => ({ own: own[index] ?? null, options })))
    }
    case "fill-blank":
      return compare(solution.split(" · "), (q.slotOptions ?? []).map((options, index) => ({ own: own[index] ?? null, options })))
    case "wortarten": {
      const asked = own.filter((_, index) => !q.disabledTokens?.includes(index))
      return compare(solution.split(", "), asked.map(index => ({ own: index, options: q.posSet ?? [] })))
    }
    case "sequencing": {
      const labels = (q.shuffledItems ?? []).map(({ label }) => label)
      const places = compare(solution.split(" → "), own.map(index => ({ own: index, options: labels })))
      return places && places.flatMap(place => own[place] ?? [])
    }
    case "sentence-builder": {
      // The server compares the text: of two equal words, either one is right.
      const chunks = q.shuffledChunks ?? []
      const right = chunksOf(chunks, solution)
      return right && own.flatMap((index, place) => index !== null && chunks[index] === chunks[right[place]] ? [index] : [])
    }
    default:
      return solutionIndices(q.answers, solution)
  }
}

interface SoloVerdictOptions {
  /** The time ran out without an entry. */
  missed?: boolean
  /** Nothing was handed in to a question without a right answer. */
  empty?: boolean
  /** An assignment keeps the solution back until it is closed. */
  hidden?: boolean
  /** Practice and assignments show no points. */
  scored?: boolean
}

/** The verdict on an answer that was given alone, as it stands on the board of its question. */
export function useSoloVerdict(
  asked: PhoneQuestion, value: DraftValue, result: SoloCheckAnswerResponse | null, { missed, empty, hidden, scored }: SoloVerdictOptions,
) {
  const { t, i18n } = useTranslation()
  const verdict = result && verdictOf(asked, result, missed)
  const solution = hidden ? undefined : result?.correctAnswer
  const zones = hidden ? undefined : result?.dropPin
  const pinImage = usePinImageFailure(zones?.imageUrl)

  /** What the answer field marks. */
  const tiles = asked.type === undefined || asked.type === "choice" || asked.type === "boolean" || asked.type === "multiple-select"
  const marks = useMemo((): PhoneAnswerProps["verdict"] => {
    if (!verdict) return undefined
    // The own choice keeps its colour, but in an assignment nothing on it looks like a verdict.
    if (verdict === "unscored") return hidden && (tiles || asked.type === "confidence") ? { correct: true, right: [] } : undefined
    if (verdict === "right") return { correct: true, right: hidden ? [] : null }
    return { correct: false, right: solution ? rightParts(asked, value, solution) : null }
  }, [verdict, hidden, solution, asked, value, tiles])
  const onTiles = tiles && Boolean(marks?.right?.length)

  // In a low window the verdict can start below the fold.
  const text = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (verdict) text.current?.scrollIntoView?.({ block: "nearest" })
  }, [verdict])

  const said = verdict === "unscored"
    ? t(empty ? "game:phone.result.missed" : "game:phone.result.saved")
    : verdict && t(`game:phone.result.${verdict}`)
  const lang = i18n.resolvedLanguage ?? i18n.language
  const points = result && result.points > 0 && verdict !== "unscored" && scored
    ? gameNumberFormat(lang)(result.points)
    : undefined
  const named = pinImage.imageFailed ? undefined : solution && asked.type === "wortarten"
    ? solution.split(", ").map(pos => posLabel(pos, t)).join(", ")
    : solution && (asked.type === "slider" || asked.type === "mathematik")
      ? formatGameSolution(solution, gameValueFormat(lang))
      : solution
  const several = asked.type === "multiple-select" && solution?.includes(", ")

  const outcome: ComponentProps<typeof PhoneQuestionBoard>["outcome"] = verdict ? {
    tone: TONES[verdict],
    figure: verdict !== "unscored" && <PhoneFigure name={verdict === "missed" ? "wrong" : verdict} />,
    text: (
      <div ref={text} className="space-y-2 pb-4">
        {(verdict !== "unscored" || asked.type !== "micro-lesson") && (
          <div data-testid="solo-note" className="flex items-center gap-2">
            {verdict === "right" && <Check aria-hidden className="size-7 shrink-0" />}
            {verdict === "wrong" && <X aria-hidden className="size-6 shrink-0" />}
            <FitText as="p" text={said ?? ""} max={40} min={26} className="font-semibold leading-tight" />
          </div>
        )}
        {points && <p className="phone-score tabular-nums">+{points}</p>}
        {named && !onTiles && (
          <p data-testid="solo-solution" className="phone-text wrap-anywhere">
            {verdict === "right"
              ? <RichText text={t("game:phone.result.exact", { value: named })} />
              : <>{t(several ? "game:phone.result.solutions" : "game:phone.result.solution")} <strong><Markdown>{named}</Markdown></strong></>}
          </p>
        )}
        {zones && (
          <>
            {!pinImage.imageFailed && <p className="phone-text">{t(zones.hotspots.length === 1 ? "game:phone.result.pinArea" : "game:phone.result.pinZones")}</p>}
            <PinSolution {...zones} imageFailure={pinImage} playerPin={(value as PinPoint | null) ?? undefined} />
          </>
        )}
      </div>
    ),
  } : undefined

  return {
    verdict,
    marks,
    outcome,
    /** Takes the place of the field where the solution is a place in the picture. */
    board: zones && <AnswerBoard edge={50} below={!pinImage.imageFailed && value !== null && <p className="phone-text">{t("game:phone.result.yourPin")}</p>} />,
    /** Stays on the page, so that the verdict is read out when it comes. */
    status: (
      <p className="sr-only" role="status">
        <RichText
          text={[said, points && `+${points}`, named && `${t("game:phone.result.solution")} ${named}`,
            zones && !pinImage.imageFailed && t("game:phone.result.spokenPin")]
            .filter(Boolean).join(t("game:phone.result.separator"))}
        />
      </p>
    ),
  }
}
