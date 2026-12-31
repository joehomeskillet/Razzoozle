import type { QuizzMeta } from "@razzoozle/common/types/game"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import Button from "@razzoozle/web/components/Button"
import { Segmented, type SegmentedProps } from "@razzoozle/web/components/ui"
import { SettingRowDescription } from "@razzoozle/web/components/ui/SettingRowMeta"
import { useId, type JSX, type ReactNode } from "react"
import { SlidersHorizontal } from "lucide-react"
import { duoReady, duoCurious } from "@razzoozle/web/features/characters/art/duo"
import { WorkspaceDetail } from "../../console/workspace"
import { useTranslation } from "react-i18next"

import { allowedEndScreens, experienceOf, summarizeOptions, type PlayOptions } from "./playOptions"

/** The button that opens the dialog; it gets the focus back. */
export const ALL_OPTIONS_BUTTON_ID = "start-sheet-all-options"

interface ChoiceFieldProps<T extends string | number> extends Omit<SegmentedProps<T>, "hideLabel" | "describedBy"> {
  /** Explains the choice, below it. */
  note?: string
}

export function ChoiceField<T extends string | number>({ note, ...choice }: ChoiceFieldProps<T>) {
  const noteId = useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Segmented {...choice} hideLabel={false} describedBy={note ? noteId : undefined} />
      {note && <SettingRowDescription description={note} descId={noteId} />}
    </div>
  )
}

/** The choices that stand both in the sheet and in the dialog. */
interface FieldProps {
  options: Pick<PlayOptions, "teams" | "teamCount" | "leaderboard" | "endScreen" | "experienceMode">
  config: ManagerConfig
  onChange: (patch: Partial<PlayOptions>) => void
  row?: boolean
}

export function TeamsFields({ options, config, onChange }: FieldProps) {
  const { t } = useTranslation()
  const prescribed = experienceOf(options.experienceMode).teams
  const teams = prescribed ?? options.teams
  // A world without teams leaves nothing to choose.
  if (config.teamMode !== true || prescribed === "none") return null

  // One cell of the dialog: the number must not push the other options into the next column.
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <ChoiceField
        testId="play-team-mode"
        label={t("manager:play.teams")}
        value={teams}
        disabled={prescribed !== undefined}
        note={prescribed && t("manager:play.worldTeams")}
        onChange={(next) => onChange({ teams: next })}
        options={[
          { value: "none", label: t("manager:play.teamsNone") },
          { value: "self", label: t("manager:play.teamsSelf") },
          { value: "auto", label: t("manager:play.teamsAuto") },
        ]}
      />
      {teams !== "none" && (
        <ChoiceField
          testId="play-team-count"
          label={t("manager:play.teamCount")}
          value={options.teamCount}
          onChange={(next) => onChange({ teamCount: next })}
          options={[{ value: 2, label: "2" }, { value: 3, label: "3" }, { value: 4, label: "4" }]}
        />
      )}
    </div>
  )
}

export function LeaderboardField({ options, onChange, row }: FieldProps) {
  const { t } = useTranslation()
  // The game worlds show their own standings.
  if (options.experienceMode !== "classic") return null

  return (
    <ChoiceField
      testId={row ? "start-sheet-leaderboard" : "leaderboard-select"}
      label={t("manager:play.ranking")}
      value={options.leaderboard}
      onChange={(next) => onChange({ leaderboard: next })}
      options={[
        { value: "top5", label: t("manager:play.rankingTop5") },
        { value: "all", label: t("manager:play.rankingAll") },
      ]}
    />
  )
}

export function EndScreenField({ options, config, onChange, row }: FieldProps) {
  const { t } = useTranslation()
  const modes = allowedEndScreens(config)
  if (modes.length <= 1) return null

  return (
    <ChoiceField
      testId={row ? "start-sheet-end-screen" : "endscreen-select"}
      label={t("manager:play.endScreen")}
      value={options.endScreen}
      // Only «Privat» leaves open who sees what.
      note={!row && options.endScreen === "private" ? t("manager:gameMode.endScreenModeDescription.private") : undefined}
      onChange={(next) => onChange({ endScreen: next })}
      options={modes.map((mode) => ({ value: mode, label: t(`manager:gameMode.endScreenMode.${mode}`) }))}
    />
  )
}

const FURTHER_OPTIONS = [
  "experienceMode",
  "scoringMode",
  "timeLimit",
  "roundRecap",
  "participantCap",
  "classId",
] as const satisfies readonly (keyof PlayOptions)[]

export interface StartSheetProps {
  quiz: QuizzMeta | null
  options: PlayOptions
  config: ManagerConfig
  onChange: (next: PlayOptions) => void
  onOpenAll: () => void
  children?: ReactNode
  optionsOpen?: boolean
}

/**
 * What counts for the next game, in the open beside the quiz list. Every
 * change is in force at once, including in the mobile sheet.
 */
export function StartSheet({ quiz, options, config, onChange, onOpenAll, optionsOpen, children }: StartSheetProps): JSX.Element {
  const { t } = useTranslation()
  const teams = experienceOf(options.experienceMode).teams ?? options.teams
  const fields: FieldProps = {
    row: true,
    options,
    config,
    onChange: (patch) => onChange({ ...options, ...patch }),
  }

  return (
    <WorkspaceDetail
      eyebrow={t("manager:quizList.next")}
      title={quiz ? quiz.subject : t("manager:quizList.choose")}
      meta={quiz ? quiz.questionCount != null && t("manager:selectQuizz.meta.questions", { count: quiz.questionCount }) : t("manager:quizz.pleaseSelect")}
      figure={quiz ? duoReady : duoCurious}
    >
      <div data-testid="start-sheet" className="flex min-w-0 flex-col gap-4">
        <LeaderboardField {...fields} />
        <EndScreenField {...fields} />
        <p data-testid="play-summary" className="text-sm text-ink-subtle">
          {summarizeOptions(options, t, teams === "none" ? FURTHER_OPTIONS : [...FURTHER_OPTIONS, "teams"])}
        </p>
        <Button id={ALL_OPTIONS_BUTTON_ID} data-testid="play-options-btn" type="button" variant="secondary"
          size="sm" aria-haspopup="dialog" aria-controls="play-options-panel" aria-expanded={!!optionsOpen} onClick={onOpenAll}>
          <SlidersHorizontal aria-hidden />
          {t("manager:play.allOptions")}
        </Button>
      </div>
      {children}
    </WorkspaceDetail>
  )
}
