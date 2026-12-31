import clsx from "clsx"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { useWholeRankingRows } from "@razzoozle/web/features/game/hooks/useWholeRankingRows"
import { ANSWERS_COLORS, ANSWER_TILE_SURFACE } from "@razzoozle/web/features/game/utils/answers"

export interface WordCloudItem {
  text: string
  count: number
}

export interface WordCloudDisplayProps {
  words: WordCloudItem[]
  examples?: boolean
  maxWords?: number
  testIdPrefix?: string
  className?: string
  stage?: boolean
}

export function WordCloudDisplay({
  words,
  maxWords = 50,
  testIdPrefix = "",
  className,
  examples = false,
  stage,
}: WordCloudDisplayProps) {
  const { t } = useTranslation()
  const displayedWords = useMemo(() => words.slice(0, maxWords), [words, maxWords])
  const maxCount = examples ? 1 : Math.max(1, ...words.map((w) => w.count))
  const { viewport, list, hint, onScroll, visibleRows, overflows } = useWholeRankingRows(displayedWords, !!stage, 0, true)
  const capped = displayedWords.length < words.length
  const visible = Math.min(displayedWords.length, Math.max(1, visibleRows))
  const remaining = words.length - visible

  // Without examples and without the input, an empty card would remain.
  if (examples && displayedWords.length === 0) return null

  const cloud = (
    <div
      ref={stage ? list : undefined}
      className={clsx(
        "flex w-full min-w-0 flex-wrap gap-3",
        stage ? "relative min-h-full content-around items-end pb-1" : [ANSWER_TILE_SURFACE, "mx-auto max-w-4xl items-center justify-center p-4 sm:p-6"],
        className,
      )}
      data-testid={`${testIdPrefix}word-cloud-container`}
    >
      {examples && displayedWords.length > 0 && (
        <p className={clsx("w-full font-semibold text-field-ink", stage ? "text-stage-label" : "text-center text-sm lg:text-stage-label")}>
          {t("game:examples")}
        </p>
      )}

      {displayedWords.length === 0 ? !examples && (
        <p
          className="text-center text-sm font-medium text-scene-fg-muted lg:text-stage-label"
          data-testid={`${testIdPrefix}word-cloud-empty`}
        >
          {t("game:wordCloud.emptyHint", {
            defaultValue: "Warten auf Antworten der Spieler...",
          })}
        </p>
      ) : (
        displayedWords.map((item, idx) => {
          // Scale font size by count, then shrink overly long words/ideas so they fit mobile viewports.
          const hasCount = !examples && item.count > 0
          const weightRatio = hasCount ? item.count / maxCount : 0
          const lengthScale = item.text.length > 18 ? 18 / item.text.length : 1
          const largest = stage ? `${0.35 + 0.65 * weightRatio * lengthScale}em`
            : `calc(var(--text-stage-label) * ${(1 + weightRatio * 0.75 * lengthScale).toFixed(2)})`
          const longest = Math.max(1, ...item.text.split(/\s+/).map((word) => word.length))
          const colorClass = stage ? "text-field-ink" : examples
            ? "border-2 border-hairline bg-field-cream text-field-ink"
            : ANSWERS_COLORS[idx % ANSWERS_COLORS.length]

          return (
            <span
              key={item.text}
              data-ranking-row={stage || undefined}
              style={!examples ? { fontSize: `clamp(var(--text-stage-label), calc((100vw - 10rem) / ${0.63 * longest}), ${largest})` } : undefined}
              className={clsx(
                "inline-flex max-w-full min-w-0 items-center gap-1.5 font-bold",
                stage ? clsx("px-1 py-1 leading-tight", examples && "border-b-2 border-hairline")
                  : "rounded-theme px-4 py-2 text-center leading-snug",
                colorClass,
                stage && idx >= visible && "invisible",
                examples && "text-stage-label",
              )}
              data-testid={`${testIdPrefix}word-cloud-item-${item.text}`}
              role={hasCount ? "img" : undefined}
              aria-label={hasCount ? t("game:wordCloud.wordAria", {
                text: item.text,
                count: item.count,
              }) : undefined}
            >
              <span className="min-w-0 wrap-anywhere">{item.text}</span>
              {hasCount && <span className="shrink-0 text-stage-label">({item.count})</span>}
            </span>
          )
        })
      )}
    </div>
  )
  if (!stage) return cloud
  return (
    <>
      <div ref={viewport} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto text-stage-hero">{cloud}</div>
      <p ref={capped ? undefined : hint} className={clsx("h-12 shrink-0 text-stage-label font-medium", !capped && !overflows && "-mt-12", !remaining && "invisible")}>
        {remaining > 0 && t("game:reveal.andMore", { count: remaining })}
      </p>
    </>
  )
}
