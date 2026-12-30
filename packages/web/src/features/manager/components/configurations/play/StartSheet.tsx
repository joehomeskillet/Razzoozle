import type { QuizzMeta } from "@razzoozle/common/types/game"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import Button from "@razzoozle/web/components/Button"
import { Segmented, type SegmentedProps } from "@razzoozle/web/components/ui"
import { SettingRowDescription } from "@razzoozle/web/components/ui/SettingRowMeta"
import { useId, type JSX } from "react"
import { useTranslation } from "react-i18next"

import { allowedEndScreens, experienceOf, summarizeOptions, type PlayOptions } from "./playOptions"

/** The button that opens the dialog; it gets the focus back. */
export const ALL_OPTIONS_BUTTON_ID = "start-sheet-all-options"

interface ChoiceFieldProps<T extends string | number> extends Omit<SegmentedProps<T>, "hideLabel" | "describedBy"> {
  /** Explains the choice, below it. */
  note?: string
  /** A row of the sheet: the label moves beside the choice once there is room. */
  row?: boolean
}

const rowClass = "py-3 xl:grid xl:grid-cols-[8rem_minmax(0,1fr)] xl:gap-x-2"
const rowLabelClass = "block text-sm font-medium text-ink-muted max-xl:mb-1"

export function ChoiceField<T extends string | number>({ note, row, ...choice }: ChoiceFieldProps<T>) {
  const noteId = useId()
  const field = (
    <div className="flex min-w-0 flex-col gap-1">
      <Segmented {...choice} hideLabel={row} describedBy={note ? noteId : undefined} />
      {note && <SettingRowDescription description={note} descId={noteId} />}
    </div>
  )
  if (!row) return field

  return (
    <div className={`border-b border-line ${rowClass}`}>
      <span aria-hidden className={`${rowLabelClass} xl:py-3`}>{choice.label}</span>
      {field}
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

export function TeamsFields({ options, config, onChange, row }: FieldProps) {
  const { t } = useTranslation()
  const prescribed = experienceOf(options.experienceMode).teams
  const teams = prescribed ?? options.teams
  // A world without teams leaves nothing to choose.
  if (config.teamMode !== true || prescribed === "none") return null

  const fields = (
    <>
      <ChoiceField
        row={row}
        testId={row ? "start-sheet-teams" : "play-team-mode"}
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
          row={row}
          testId={row ? "start-sheet-team-count" : "play-team-count"}
          label={t("manager:play.teamCount")}
          value={options.teamCount}
          onChange={(next) => onChange({ teamCount: next })}
          options={[{ value: 2, label: "2" }, { value: 3, label: "3" }, { value: 4, label: "4" }]}
        />
      )}
    </>
  )
  // One cell of the dialog: the number must not push the other options into the next column.
  return row ? fields : <div className="flex min-w-0 flex-col gap-5">{fields}</div>
}

export function LeaderboardField({ options, onChange, row }: FieldProps) {
  const { t } = useTranslation()
  // The game worlds show their own standings.
  if (options.experienceMode !== "classic") return null

  return (
    <ChoiceField
      row={row}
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
      row={row}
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
}

/**
 * What counts for the next game, in the open beside the quiz list. Every
 * change is in force at once. Below `lg` there is no room for it: there the
 * page names the options in one sentence and they change in the dialog.
 */
export function StartSheet({ quiz, options, config, onChange, onOpenAll }: StartSheetProps): JSX.Element {
  const { t } = useTranslation()
  const titleId = useId()
  // Without the team mode the rows are missing, but such a world still forms teams.
  const hiddenTeams = config.teamMode !== true && experienceOf(options.experienceMode).teams === "auto"
  const fields: FieldProps = {
    row: true,
    options,
    config,
    onChange: (patch) => onChange({ ...options, ...patch }),
  }

  return (
    <div data-testid="start-sheet" className="hidden border-l border-line pl-6 lg:block">
      {/* Stays in place while the list scrolls. 8rem are the header and the action bar of the console. */}
      <section
        aria-labelledby={titleId}
        className="console-scroll sticky top-0 max-h-[calc(100vh-8rem)] overflow-y-auto pr-1 pb-1"
      >
        {/* Room for both lines, so nothing below moves when a quiz is chosen. */}
        <div className="min-h-12">
          <h2 id={titleId} className="text-lg font-semibold wrap-anywhere hyphens-auto text-ink">
            {quiz ? quiz.subject : t("manager:play.nextGame")}
          </h2>
          {quiz?.questionCount != null && (
            <p className="text-sm text-ink-subtle">
              {t("manager:selectQuizz.meta.questions", { count: quiz.questionCount })}
            </p>
          )}
        </div>
        <div className="mt-3 border-t border-line">
          <TeamsFields {...fields} />
          <LeaderboardField {...fields} />
          <EndScreenField {...fields} />
          <div className={rowClass}>
            <p className={rowLabelClass}>{t("manager:play.more")}</p>
            <div className="min-w-0">
              <p className="text-sm text-ink">{summarizeOptions(options, t, hiddenTeams ? [...FURTHER_OPTIONS, "teams"] : FURTHER_OPTIONS)}</p>
              <Button id={ALL_OPTIONS_BUTTON_ID} type="button" variant="secondary" size="sm" className="mt-2" onClick={onOpenAll}>
                {t("manager:play.allOptions")}
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
