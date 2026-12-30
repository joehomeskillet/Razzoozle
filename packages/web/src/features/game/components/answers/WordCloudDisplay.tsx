import clsx from "clsx"
import { useTranslation } from "react-i18next"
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
}

export function WordCloudDisplay({
  words,
  maxWords = 50,
  testIdPrefix = "",
  className,
  examples = false,
}: WordCloudDisplayProps) {
  const { t } = useTranslation()
  const displayedWords = words.slice(0, maxWords)
  const maxCount = examples ? 1 : Math.max(1, ...words.map((w) => w.count))

  // Without examples and without the input, an empty card would remain.
  if (examples && displayedWords.length === 0) return null

  return (
    <div
      className={clsx(
        ANSWER_TILE_SURFACE,
        "mx-auto flex w-full min-w-0 max-w-4xl flex-wrap items-center justify-center gap-3 p-4 sm:p-6",
        className,
      )}
      data-testid={`${testIdPrefix}word-cloud-container`}
    >
      {examples && displayedWords.length > 0 && (
        <p className="w-full text-center text-sm font-semibold text-field-ink lg:text-stage-label">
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
          const largest = `calc(var(--text-stage-label) * ${(1 + weightRatio * 0.75 * lengthScale).toFixed(2)})`
          const longest = Math.max(1, ...item.text.split(/\s+/).map((word) => word.length))
          const colorClass = examples
            ? "border border-hairline bg-field-cream text-field-ink"
            : ANSWERS_COLORS[idx % ANSWERS_COLORS.length]

          return (
            <span
              key={item.text}
              style={!examples ? { fontSize: `clamp(var(--text-stage-label), calc((100vw - 10rem) / ${0.63 * longest}), ${largest})` } : undefined}
              className={clsx(
                "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-theme px-4 py-2 text-center leading-snug font-bold",
                colorClass,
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
}
