import type { ManagerConfig } from "@razzoozle/common/types/manager"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import DialogPanel from "@razzoozle/web/components/manager/DialogPanel"
import Select from "@razzoozle/web/components/Select"
import { LabelRow, ToggleField } from "@razzoozle/web/components/ui"
import { CharacterArt } from "@razzoozle/web/features/characters/CharacterArt"
import { worldArt, worldRatio } from "@razzoozle/web/features/characters/art/world"
import { useSoundStore } from "@razzoozle/web/features/game/stores/sound"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import {
  applyOptionsDraft,
  buildOptionsDraft,
  hasOptionsDraftChanges,
  withKlassenModeSelection,
  type OptionsDraft,
} from "../ConfigSelectQuizz.optionsDraft"
import { ParticipantCapSetting } from "../ParticipantCapSetting"
import { EXPERIENCE_MODES, experienceOf, unlockedExperienceModes, type PlayOptions } from "./playOptions"
import { ChoiceField, EndScreenField, LeaderboardField, TeamsFields } from "./StartSheet"

export interface OptionsDialogProps {
  open: boolean
  options: PlayOptions
  config: ManagerConfig
  classes: readonly { id: number; name: string; active?: boolean }[]
  onApply: (next: PlayOptions) => void
  onClose: () => void
  /** Id of the button that gets the focus back. */
  returnFocusTo: () => string
}

/** All options of the next game. Nothing counts before "Optionen übernehmen". */
export function OptionsDialog({ open, options, config, classes, onApply, onClose, returnFocusTo }: OptionsDialogProps) {
  const { t } = useTranslation()
  const muted = useSoundStore((state) => state.localMuted)
  const committed = buildOptionsDraft(options, !muted)
  const [draft, setDraft] = useState<OptionsDraft>(committed)
  const [asking, setAsking] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    setAsking(false)
    // Closing keeps the draft, so nothing jumps while the dialog fades out.
    if (open) setDraft(committed)
  }

  const change = (patch: Partial<OptionsDraft>) => setDraft((current) => ({ ...current, ...patch }))
  const unlocked = unlockedExperienceModes(config)
  const world = experienceOf(draft.experienceMode)
  const classic = world.mode === "classic"
  const shared = { options: draft, config, onChange: change }
  const worldNote =
    unlocked.length === 0
      ? t("manager:selectQuizz.experienceMode.lockedHint")
      : classic
        ? undefined
        : t(`manager:selectQuizz.experienceMode.options.${world.key}.description`)

  const activeClasses = classes.filter(({ active }) => active !== false)
  // Also when the remembered class is gone or its list is still loading.
  const classMissing = draft.klassenMode && !activeClasses.some(({ id }) => String(id) === draft.classId)
  const next = classMissing ? null : applyOptionsDraft(draft)
  const apply = () => {
    if (!next) return
    // The next game takes the sound over as its initial value (GameWrapper).
    if (draft.sound === muted) useSoundStore.getState().toggle()
    onApply(next)
    onClose()
  }
  const requestClose = () => {
    if (hasOptionsDraftChanges(draft, committed)) setAsking(true)
    else onClose()
  }

  return (
    <>
      <DialogPanel
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) requestClose()
        }}
        size="l"
        titleId="play-options-title"
        contentId="play-options-panel"
        contentTestId="play-options-panel"
        title={t("manager:selectQuizz.optionsTitle")}
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          document.getElementById(returnFocusTo())?.focus()
        }}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={requestClose} data-testid="play-options-cancel-btn">
              {t("common:cancel")}
            </Button>
            <Button type="button" variant="primary" onClick={apply} disabled={!next} data-testid="play-options-apply-btn">
              {t("manager:selectQuizz.applyOptions")}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 items-start gap-x-8 gap-y-5 pt-2 sm:grid-cols-2">
          {config.scoringMode !== undefined && (
            <ChoiceField
              testId="play-scoring-mode"
              label={t("manager:play.points")}
              value={draft.timeLimit ? draft.scoringMode : "accuracy"}
              disabled={!draft.timeLimit}
              note={draft.timeLimit ? undefined : t("manager:play.timeLimitOff")}
              onChange={(scoringMode) => change({ scoringMode })}
              options={[
                { value: "speed", label: t("manager:play.pointsSpeed") },
                { value: "accuracy", label: t("manager:play.pointsAccuracy") },
              ]}
            />
          )}

          <ToggleField
            id="play-time-limit"
            layout="stacked"
            label={t("manager:play.timeLimit")}
            checked={draft.timeLimit}
            onChange={(timeLimit) => change({ timeLimit })}
          />

          {/* Visible but locked while the admin has not unlocked the worlds
              (crit-1 c): the hint names the switch instead of hiding the option. */}
          <LabelRow
            id="play-experience-mode-label"
            layout="stacked"
            label={t("manager:selectQuizz.experienceMode.label")}
            htmlFor="play-experience-mode"
            disabled={unlocked.length === 0}
            description={worldNote}
          >
            <Select
              id="play-experience-mode"
              value={world.key}
              disabled={unlocked.length === 0}
              onChange={(event) =>
                change({ experienceMode: EXPERIENCE_MODES.find(({ key }) => key === event.target.value)?.mode })
              }
              aria-describedby={worldNote && "play-experience-mode-label-desc"}
              data-testid="experience-mode-select"
              className="sm:w-full"
            >
              {EXPERIENCE_MODES.map(({ mode, key }) => (
                <option key={key} value={key} disabled={!unlocked.includes(mode)}>
                  {t(`manager:selectQuizz.experienceMode.options.${key}.name`)}
                </option>
              ))}
            </Select>
            {/* The teacher-only preview explains the world regardless of the character setting. */}
            <div className="mt-2 h-24 sm:h-40 [@media(max-height:479px)]:hidden">
              <CharacterArt
                key={world.mode}
                src={worldArt[world.mode]}
                ratio={worldRatio}
                loading="lazy"
                className="h-full w-auto max-w-full rounded-theme object-contain"
              />
            </div>
          </LabelRow>

          <TeamsFields {...shared} />

          {config.klassenEnabled === true && (
            <ChoiceField
              testId="play-klassen-mode"
              label={t("manager:selectQuizz.playWithClassList")}
              value={draft.klassenMode ? "on" : "off"}
              note={t("manager:selectQuizz.playWithClassListDescription")}
              onChange={(value) => setDraft((current) => withKlassenModeSelection(current, value === "on"))}
              options={[
                { value: "off", label: t("common:off") },
                { value: "on", label: t("common:on") },
              ]}
            />
          )}

          {config.klassenEnabled === true && draft.klassenMode && (
            <LabelRow
              id="play-class-label"
              layout="stacked"
              label={t("manager:selectQuizz.selectClass")}
              htmlFor="class-select"
              statusMessage={
                classMissing
                  ? { text: t("manager:selectQuizz.klassenModeNeedsClass"), tone: "pending" }
                  : undefined
              }
            >
              <Select
                id="class-select"
                value={draft.classId ?? ""}
                onChange={(event) => change({ classId: event.target.value || null })}
                aria-describedby={classMissing ? "play-class-label-status" : undefined}
                data-testid="class-select"
                className="min-w-0 sm:w-full"
              >
                <option value="">{t("manager:assignments.chooseClass")}</option>
                {activeClasses.map(({ id, name }) => (
                  <option key={id} value={String(id)}>{name}</option>
                ))}
              </Select>
            </LabelRow>
          )}

          <ToggleField
            id="play-round-recap"
            layout="stacked"
            label={t("manager:play.recap")}
            description={classic ? undefined : t("manager:play.recapClassicOnly")}
            checked={classic && draft.roundRecap}
            disabled={!classic}
            onChange={(roundRecap) => change({ roundRecap })}
          />

          <LeaderboardField {...shared} />
          <EndScreenField {...shared} />

          <ParticipantCapSetting
            value={draft.participantCap}
            onChange={(participantCap) => change({ participantCap })}
            testIdPrefix="select-quizz-"
          />

          <ToggleField
            id="play-sound"
            layout="stacked"
            label={t("manager:play.sound")}
            checked={draft.sound}
            onChange={(sound) => change({ sound })}
          />
        </div>
      </DialogPanel>

      <AlertDialog
        open={open && asking}
        onOpenChange={setAsking}
        title={t("manager:selectQuizz.discardChangesDialog.title")}
        description={t("manager:selectQuizz.discardChangesDialog.description")}
        extraAction={{ label: t("manager:selectQuizz.discardChangesDialog.discard"), onClick: onClose }}
        confirmLabel={t("manager:selectQuizz.discardChangesDialog.apply")}
        confirmVariant="primary"
        confirmDisabled={!next}
        onConfirm={apply}
      />
    </>
  )
}
