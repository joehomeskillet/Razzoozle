import {
  type AnimationTokens,
  useReveal,
} from "@razzoozle/web/features/game/animation/presets"
import { SectionCard } from "@razzoozle/web/features/manager/components/console"
import Button from "@razzoozle/web/components/Button"
import LabelRow from "@razzoozle/web/components/ui/LabelRow"
import { Gauge, RefreshCw } from "lucide-react"
import { motion } from "motion/react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

export interface AnimationControlsProps {
  /** The draft animation tokens, read from the parent's editable Theme. */
  value: AnimationTokens
  /** Persist a single token change back into the draft Theme. */
  onChange: (next: AnimationTokens) => void
}

// Slider bounds mirror the zod themeValidator (animation block) exactly so the
// editor can never produce a value the server would reject. Keep in sync with
// packages/common/src/validators/theme.ts.
const SLIDERS: Array<{
  key: keyof AnimationTokens
  min: number
  max: number
  step: number
}> = [
  { key: "springStiffness", min: 50, max: 1000, step: 10 },
  { key: "springDamping", min: 5, max: 60, step: 1 },
  { key: "durationScale", min: 0.25, max: 3, step: 0.05 },
  { key: "staggerScale", min: 0, max: 3, step: 0.05 },
]

// Range styling — strip the native track/thumb and redraw both for every engine
// so the slider reads as a themed control on the light console surface instead of
// the raw browser default. Arbitrary variants keep it scoped to this input (no
// global CSS), `accent-color` is dropped since we paint the thumb ourselves.
const RANGE_CLASS = [
  "h-11 w-full cursor-pointer appearance-none bg-transparent",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]",
  // WebKit / Blink track + thumb
  "[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[var(--surface-4)]",
  "[&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[var(--color-primary)] [&::-webkit-slider-thumb]:shadow-sm",
  // Firefox / Gecko track + thumb
  "[&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-[var(--surface-4)]",
  "[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[var(--color-primary)] [&::-moz-range-thumb]:shadow-sm",
].join(" ")

// Static mock rows for the live preview — no game state, no secrets.
const PREVIEW_ROWS = [1, 2, 3, 4, 5]

/**
 * AnimationControls — four range sliders that tune the draft theme's
 * `animation` tokens (spring feel, duration + stagger scale), plus a live
 * preview list that re-reveals via `useReveal(value)` so the manager feels the
 * change immediately. A "replay" button remounts the list (key bump) to
 * re-trigger the reveal without persisting anything.
 *
 * The preview drives the DRAFT tokens through `useReveal`'s override argument,
 * so it reflects the sliders without ever touching the document root or the
 * saved theme — the parent's existing handleSave (MANAGER.SET_THEME) carries
 * these fields when the manager saves.
 */
const AnimationControls = ({ value, onChange }: AnimationControlsProps) => {
  const { t } = useTranslation()
  // Bumping this remounts the preview list, re-firing the reveal animation.
  const [replayKey, setReplayKey] = useState(0)
  const replay = () => setReplayKey((k) => k + 1)
  const reveal = useReveal(value)

  const setToken = (key: keyof AnimationTokens) => (next: number) =>
    onChange({ ...value, [key]: next })

  return (
    <SectionCard
      icon={<Gauge className="size-5" />}
      title={t("manager:theme.animation.title")}
      description={t("manager:theme.animation.description")}
    >
      {SLIDERS.map(({ key, min, max, step }) => {
        const current = value[key]
        const label = t(`manager:theme.animation.${key}`, {
          defaultValue: key,
        })

        return (
          <LabelRow
            key={key}
            label={`${label} (${current})`}
            htmlFor={`theme-anim-${key}`}
          >
            <input
              id={`theme-anim-${key}`}
              type="range"
              min={min}
              max={max}
              step={step}
              value={current}
              aria-label={label}
              aria-valuetext={String(current)}
              onChange={(e) => setToken(key)(Number(e.target.value))}
              onPointerUp={replay}
              onKeyUp={(event) => {
                if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) replay()
              }}
              className={RANGE_CLASS}
            />
          </LabelRow>
        )
      })}

      {/* ── Live-Vorschau ──────────────────────────────────────────────
        Re-reveals with the DRAFT tokens (useReveal(value)). Remounting via
        `replayKey` re-triggers the reveal. Scoped to this box — never writes
        to the document root or the saved theme. */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--ink-subtle)]">
          {t("manager:theme.animation.previewLabel")}
        </span>
        <Button
          variant="secondary"
          size="md"
          type="button"
          onClick={replay}
          className="text-[var(--color-primary)] outline-1 -outline-offset-1 outline-[var(--border-hairline)]"
        >
          <RefreshCw className="size-4" aria-hidden />
          {t("manager:theme.animation.replay")}
        </Button>
      </div>

      <motion.ul
        key={replayKey}
        className="flex flex-col gap-2"
        variants={reveal.container()}
        initial="hidden"
        animate="visible"
      >
        {PREVIEW_ROWS.map((row) => (
          <motion.li
            key={row}
            variants={reveal.item()}
            transition={row === PREVIEW_ROWS.length ? reveal.tween() : reveal.spring}
            className="flex min-h-11 items-center gap-3 rounded-lg bg-[var(--surface-2)] px-3 outline-1 -outline-offset-1 outline-[var(--border-hairline)]"
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--color-primary)] text-xs font-bold text-white"> {/* token-ok: white-on-primary, AA per design.md §8·B D6 */}
              {row}
            </span>
            <span className="h-2 flex-1 rounded-full bg-[var(--surface-4)]" aria-hidden />
          </motion.li>
        ))}
      </motion.ul>
    </SectionCard>
  )
}

export default AnimationControls
