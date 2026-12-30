import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import Avatar from "@razzoozle/web/components/Avatar"
import { Brand } from "@razzoozle/web/components/Background"
import { Landscape } from "@razzoozle/web/components/Landscape"
import AnswerButton from "@razzoozle/web/features/game/components/AnswerButton"
import CircularTimer from "@razzoozle/web/features/game/components/CircularTimer"
import { ANSWERS_LABELS } from "@razzoozle/web/features/game/utils/answers"
import { primaryContrast } from "@razzoozle/web/features/theme/apply"
import { sanitizeAnimatedCss } from "@razzoozle/web/features/theme/sanitizeAnimatedCss"
import type { Scene } from "@razzoozle/web/features/theme/scene"
import clsx from "clsx"
import { Eye } from "lucide-react"
import type { CSSProperties, ReactNode } from "react"
import { useTranslation } from "react-i18next"

export interface ThemePreviewPanelProps {
  /** The unsaved draft theme to preview. Read-only — never persisted here. */
  theme: Theme
  className?: string
}

// Static mock data — NO game state, sockets, player names or secrets. Pure
// cosmetics so the admin sees how the draft theme reads before saving.
const MOCK_PODIUM: Array<{ rank: number; score: number }> = [
  { rank: 1, score: 980 },
  { rank: 2, score: 740 },
  { rank: 3, score: 610 },
]

const MockCard = ({
  label,
  scene,
  landscape,
  children,
}: {
  label: string
  scene: Scene
  landscape?: "phone" | "stage"
  children: ReactNode
}) => (
  <div className="overflow-hidden rounded-theme outline-2 -outline-offset-2 outline-line">
    <p className="bg-surface-2 px-3 py-1.5 text-xs font-semibold text-ink-subtle">
      {label}
    </p>
    <div className="scene-preview game-field flex flex-col text-scene-fg" data-scene={scene}>
      <div className="flex min-h-28 flex-col items-center justify-center gap-2 px-4 py-3 sm:px-16">
        {children}
      </div>
      {landscape && (
        <div className={landscape === "phone" ? "h-16 sm:h-18" : "h-10 sm:h-14"}>
          <Landscape surface={landscape} />
        </div>
      )}
    </div>
  </div>
)

/**
 * A preview of the draft theme. Renders three small mock
 * screens (join / question / leaderboard) using ONLY the theme cosmetics.
 *
 * Isolation: every theme CSS var is scoped to this component's own wrapper via
 * an inline `style` — it NEVER writes to document.documentElement and NEVER
 * calls applyTheme, so the live app chrome is untouched while the admin
 * previews an unsaved draft.
 */
const ThemePreviewPanel = ({ theme, className }: ThemePreviewPanelProps) => {
  const { t } = useTranslation()

  const [a1, a2, a3, a4] = theme.answerColors

  // Per-screen animated configs. Old themes may predate `animated`; fall back to
  // the shipped default.
  const animPlayer =
    theme.backgrounds.animated?.playerGame ??
    DEFAULT_THEME.backgrounds.animated.playerGame
  const animManager =
    theme.backgrounds.animated?.managerGame ??
    DEFAULT_THEME.backgrounds.animated.managerGame

  const customCss = sanitizeAnimatedCss(theme.backgrounds.animatedCss)

  // All theme vars live here and nowhere else — read by the var() refs below.
  const scopeStyle = {
    "--color-primary": theme.colorPrimary,
    ...primaryContrast(theme.colorPrimary),
    "--color-secondary": theme.colorSecondary,
    "--color-accent": theme.accentColor,
    "--game-fg": "var(--scene-fg)",
    "--answer-1": a1,
    "--answer-2": a2,
    "--answer-3": a3,
    "--answer-4": a4,
    "--answer-text": theme.answerTextColor,
    "--radius-theme": `${theme.radius}px`,
  } as CSSProperties

  return (
    <div
      style={scopeStyle}
      className={clsx("flex w-full flex-col gap-3", className)}
    >
      {/* Reflect the editor's custom backdrop CSS inside the preview. Manager-
          trusted CSS, same trust model as the skeleton custom CSS. */}
      {customCss && <style>{customCss}</style>}
      <div className="overflow-hidden rounded-theme bg-surface p-4 shadow-sm outline-2 -outline-offset-2 outline-line">
        <div className="mb-3 flex items-center gap-2">
          <Eye className="size-4 text-ink-subtle" aria-hidden />
          <h2 className="text-base font-semibold text-ink">
            {t("manager:theme.preview.title")}
          </h2>
        </div>

        <div className="flex flex-col gap-3">
          {/* ── (1) Beitritt / Join ──────────────────────────────── */}
          <MockCard
            label={t("manager:theme.preview.join")}
            scene="start"
            landscape={animPlayer.type === "creamBackdrop" ? "phone" : undefined}
          >
            <div className="entry-preview flex flex-col items-center justify-center gap-2">
              <div className="flex h-7 w-36 items-center justify-center font-bold">
                <Brand theme={theme} />
              </div>
              <div className="rounded-md bg-surface px-3 py-1 text-sm font-bold tracking-widest text-ink">
                123 456
              </div>
              <span className="rounded-full bg-brand-primary px-4 py-1.5 text-sm font-semibold text-primary-contrast-text">
                {t("join:join.play")}
              </span>
            </div>
          </MockCard>

          {/* ── (2) Frage / Question ─────────────────────────────── */}
          <MockCard
            label={t("manager:theme.preview.question")}
            scene="question"
          >
            <div className="flex items-center gap-2 text-center text-sm font-bold">
              <p>{t("manager:theme.preview.sampleQuestion")}</p>
              <CircularTimer seconds={15} total={20} size={32} paused />
            </div>
            <div className="grid w-full max-w-7xl grid-cols-2 gap-1.5 font-bold">
              {ANSWERS_LABELS.map((label, index) => (
                <AnswerButton key={label} colorIndex={index} compact>
                  {t("manager:theme.preview.sampleAnswer", { label })}
                </AnswerButton>
              ))}
            </div>
          </MockCard>

          {/* ── (3) Rangliste / Leaderboard ──────────────────────── */}
          <MockCard
            label={t("manager:theme.preview.leaderboard")}
            scene="ranking"
            landscape={animManager.type === "creamBackdrop" ? "stage" : undefined}
          >
            <div className="flex w-full max-w-7xl flex-col gap-1">
              {MOCK_PODIUM.map(({ rank, score }) => {
                const name = t("manager:themePreview.playerName", { rank })
                return (
                  <div key={rank} className="leaderboard-row flex items-center gap-2 px-2 py-1 text-xs">
                    <span className="tabular-nums">{rank}</span>
                    <Avatar name={name} size={18} />
                    <span className="flex-1 truncate text-left">{name}</span>
                    <span className="tabular-nums">{score}</span>
                  </div>
                )
              })}
            </div>
          </MockCard>
        </div>
      </div>
    </div>
  )
}

export default ThemePreviewPanel
