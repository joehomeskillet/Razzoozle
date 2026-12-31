import { EVENTS, TEAMS } from "@razzoozle/common/constants"
import type { ExperienceMode } from "@razzoozle/common/types/game/socket"
import Button from "@razzoozle/web/components/Button"
import Select from "@razzoozle/web/components/Select"
import { LabelRow, Segmented, ToggleField } from "@razzoozle/web/components/ui"
import { TeamHead } from "@razzoozle/web/features/game/utils/teams"
import { setLowLatencyPref } from "@razzoozle/web/features/game/utils/lowLatencyPref"
import { CoverImage, WorkspaceDetail, WorkspacePage, WorkspaceTabs } from "@razzoozle/web/features/manager/components/console/workspace"
import { useSelectConsoleTab } from "@razzoozle/web/features/manager/contexts/select-console-tab"
import clsx from "clsx"
import { Check, Play } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useConfig } from "@razzoozle/web/features/manager/contexts/config-context"
import { useTranslation } from "react-i18next"
import toast from "react-hot-toast"

import {
  isGameConfigSaveError,
  useOptimisticConfigToggle,
} from "./useOptimisticConfigToggle"
import { useAckQueue } from "./useAckQueue"

import { EXPERIENCE_MODES, experienceOf, unlockedExperienceModes } from "./play/playOptions"
import "./game-mode.css"

type Group = "flow" | "worlds" | "endScreen" | "school"

const VALID_END_SCREEN_MODES = ["full", "top3", "private"] as const

/**
 * Parse comma-separated modes string into a set of valid modes.
 * Ignores unknown tokens (robustness for legacy data).
 */
const parseModes = (str: string): Set<string> => {
  return new Set(
    str
      .split(",")
      .map((m) => m.trim())
      .filter((m) => (VALID_END_SCREEN_MODES as readonly string[]).includes(m)),
  )
}

/**
 * Reconstruct comma-separated modes string in canonical order.
 */
const stringifyModes = (modes: Set<string>): string => {
  return VALID_END_SCREEN_MODES.filter((m) => modes.has(m)).join(",")
}

// WP-EXP-05 / WP-FLB-18: the experience-modes availability toggle maps onto
// the CSV allow-list `experienceModesEnabled` (games_config.experience_modes_
// enabled). ON unlocks all four launch modes; OFF writes the empty string
// (none unlocked). flowerbattle joined the toggleable set in WP-FLB-18 —
// making it selectable end-to-end (ConfigSelectQuizz's radio + this toggle
// together) was called out as playability-critical for that WP.
const VALID_EXPERIENCE_MODES = EXPERIENCE_MODES.map(({ mode }) => mode.toLowerCase())

// Keep the threshold options in sync with the server whitelist.
const FLOWER_BATTLE_DEFAULT_POWERUP_THRESHOLD = 3
const FLOWER_BATTLE_POWERUP_THRESHOLD_OPTIONS = [1, 2, 3, 4, 5] as const

/**
 * Manager toggle for team mode. Emits `manager:setGameConfig { teamMode }`
 * so the server persists the flag. Mirrors the pattern used by
 * `lowLatencyMode.enabled` (config/game.json, zod-defaulted). The initial value
 * comes from the persisted ManagerConfig (via useConfig) so the toggle reflects
 * the saved state instead of always starting off.
 *
 * Settings use ToggleField / LabelRow SettingRow slots (restartBadge,
 * statusMessage, disabledReason). Saves are optimistic per-field — no bulk
 * dirty form / ActionFooter.
 */
const ConfigGameMode = () => {
  const { t, i18n } = useTranslation()
  const config = useConfig()
  const selectTab = useSelectConsoleTab()
  const [group, setGroup] = useState<Group>("flow")
  const [preview, setPreview] = useState<ExperienceMode>("pyramidClimb")
  const [pendingEndScreenMode, setPendingEndScreenMode] = useState<string | null>(null)
  // The one row that says «Gespeichert»: the last change the server confirmed.
  const [savedRow, setSavedRow] = useState<string | null>(null)
  const savedEndScreenRow = useRef("")
  const latestRow = useRef("")
  const markRow = (row: () => string) => (saved: boolean) => {
    // An earlier echo must not mark the page saved while a later write can still fail.
    if (!saved) {
      latestRow.current = row()
      setSavedRow(null)
    } else if (latestRow.current === row()) {
      setSavedRow(row())
    }
  }

  useAckQueue(EVENTS.MANAGER.ERROR_MESSAGE, (message) => {
    if (isGameConfigSaveError(message)) toast.error(t(message))
  })

  const teamModeToggle = useOptimisticConfigToggle({
    fallback: false,
    patchKey: "teamMode",
    onSaved: markRow(() => "setting-team-mode"),
    toastMessage: (next) =>
      next
        ? t("manager:gameMode.teamModeEnabled")
        : t("manager:gameMode.teamModeDisabled"),
  })
  const handleToggle = teamModeToggle.commit

  // Mirrors the choice into localStorage so the in-game manager chrome
  // (GameWrapper, outside ConfigProvider) can gate the LowLatencyHealth
  // widget without re-reading the server config.
  const lowLatencyToggle = useOptimisticConfigToggle({
    fallback: false,
    patchKey: "lowLatencyEnabled",
    onSaved: markRow(() => "setting-low-latency"),
    sideEffect: setLowLatencyPref,
    toastMessage: (next) =>
      next
        ? t("manager:gameMode.lowLatencyEnabled")
        : t("manager:gameMode.lowLatencyDisabled"),
  })
  const handleLowLatencyToggle = lowLatencyToggle.commit

  const joinLockedToggle = useOptimisticConfigToggle({
    fallback: false,
    patchKey: "joinLocked",
    onSaved: markRow(() => "setting-lobby-locked"),
    toastMessage: (next) =>
      next
        ? t("manager:gameMode.lobbyLocked")
        : t("manager:gameMode.lobbyUnlocked"),
  })
  const handleJoinLockedToggle = joinLockedToggle.commit

  const randomizeAnswersToggle = useOptimisticConfigToggle({
    fallback: false,
    patchKey: "randomizeAnswers",
    onSaved: markRow(() => "setting-randomize-answers"),
    toastMessage: (next) =>
      next
        ? t("manager:gameMode.randomizeAnswersEnabled")
        : t("manager:gameMode.randomizeAnswersDisabled"),
  })
  const handleRandomizeAnswersToggle = randomizeAnswersToggle.commit

  const scoringModeToggle = useOptimisticConfigToggle({
    fallback: "speed",
    patchKey: "scoringMode",
    onSaved: markRow(() => "setting-scoring-mode"),
    toastMessage: (next) =>
      next === "accuracy"
        ? t("manager:gameMode.accuracyMode")
        : t("manager:gameMode.speedMode"),
  })
  const handleScoringModeChange = scoringModeToggle.commit

  const klassenToggle = useOptimisticConfigToggle({
    fallback: false,
    patchKey: "klassenEnabled",
    onSaved: markRow(() => "setting-klassen-mode"),
    toastMessage: (next) =>
      next
        ? t("manager:gameMode.klassenEnabled")
        : t("manager:gameMode.klassenDisabled"),
  })
  const handleKlassenToggle = klassenToggle.commit

  const endScreenToggle = useOptimisticConfigToggle({
    fallback: "full,top3,private",
    patchKey: "endScreenModes",
    onSaved: markRow(() => savedEndScreenRow.current),
    toastMessage: () =>
      t("manager:gameMode.endScreenModesUpdated"),
  })

  // Availability toggle for experience modes. The persisted field is the CSV
  // allow-list (not a boolean): the boolean toggle commits the full launch set
  // or the empty string, mirroring the endScreenModes CSV handling above.
  const experienceModesToggle = useOptimisticConfigToggle({
    fallback: "",
    patchKey: "experienceModesEnabled",
    onSaved: markRow(() => "setting-experience-modes"),
    toastMessage: (next) =>
      next
        ? t("manager:gameMode.experienceModesEnabled")
        : t("manager:gameMode.experienceModesDisabled"),
  })
  const handleExperienceModesToggle = (next: boolean) =>
    experienceModesToggle.commit(next ? VALID_EXPERIENCE_MODES.join(",") : "")

  const flowerBattlePowerupsToggle = useOptimisticConfigToggle({
    fallback: true,
    patchKey: "flowerBattlePowerupsEnabled",
    onSaved: markRow(() => "setting-flower-battle-powerups"),
    toastMessage: (next) =>
      next
        ? t("manager:gameMode.flowerBattle.powerupsOn")
        : t("manager:gameMode.flowerBattle.powerupsOff"),
  })

  const flowerBattleAcidRainToggle = useOptimisticConfigToggle({
    fallback: true,
    patchKey: "flowerBattleAcidRainEnabled",
    onSaved: markRow(() => "setting-flower-battle-acid-rain"),
    toastMessage: (next) =>
      next
        ? t("manager:gameMode.flowerBattle.acidRainOn")
        : t("manager:gameMode.flowerBattle.acidRainOff"),
  })

  const flowerBattlePowerupThresholdToggle = useOptimisticConfigToggle({
    fallback: FLOWER_BATTLE_DEFAULT_POWERUP_THRESHOLD,
    patchKey: "flowerBattlePowerupThreshold",
    onSaved: markRow(() => "setting-flower-battle-powerup-threshold"),
    toastMessage: (next) =>
      t("manager:gameMode.flowerBattle.powerupThresholdSaved", {
        threshold: next,
      }),
  })
  const handleFlowerBattlePowerupThresholdChange = (next: string) =>
    flowerBattlePowerupThresholdToggle.commit(Number(next))

  const { value: teamMode } = teamModeToggle
  const { value: lowLatency } = lowLatencyToggle
  const { value: joinLocked } = joinLockedToggle
  const { value: randomizeAnswers } = randomizeAnswersToggle
  const { value: scoringMode } = scoringModeToggle
  const { value: klassenEnabled } = klassenToggle
  const { value: endScreenModes } = endScreenToggle
  const { value: experienceModes } = experienceModesToggle
  // Blüten-Battle MVP options (WP-FLB-18). Defaults: target level 10 (UI-only
  // concept, no server constant yet); threshold 3 mirrors engine::
  // flower_battle::powerups::OFFER_THRESHOLD.
  const { value: flowerBattlePowerupsEnabled } = flowerBattlePowerupsToggle
  const { value: flowerBattleAcidRainEnabled } = flowerBattleAcidRainToggle
  const { value: flowerBattlePowerupThreshold } = flowerBattlePowerupThresholdToggle

  useEffect(() => {
    if (!endScreenToggle.saving) setPendingEndScreenMode(null)
  }, [endScreenToggle.saving])

  const handleEndScreenModeToggle = useCallback(
    (mode: string) => {
      // Prevent clicks while saving
      if (endScreenToggle.saving) {
        return
      }

      const current = parseModes(endScreenModes)
      const isActive = current.has(mode)
      const isLastActive = current.size === 1 && isActive

      // No-op: can't deselect the last active mode
      if (isLastActive) {
        return
      }

      setPendingEndScreenMode(mode)
      savedEndScreenRow.current = `setting-end-screen-${mode}`
      const next = new Set(current)
      if (isActive) {
        next.delete(mode)
      } else {
        next.add(mode)
      }

      endScreenToggle.commit(stringifyModes(next))
    },
    [endScreenModes, endScreenToggle],
  )

  const activeModes = useMemo(
    () => parseModes(endScreenModes),
    [endScreenModes],
  )

  /**
   * Parse the experience-modes CSV allow-list into the set of known tokens.
   * Unknown tokens are ignored for display but preserved server-side.
   */
  const worlds = unlockedExperienceModes({ ...config, experienceModesEnabled: experienceModes })
  const world = worlds.includes(preview) ? preview : worlds[0]

  // Mode names shared with the play-tab RadioGroup (manager:selectQuizz) so
  // the same mode reads identically in both places — mirrors how
  // ConfigSelectQuizz reuses manager:gameMode.* keys.
  const worldName = (mode: ExperienceMode) =>
    t(`manager:selectQuizz.experienceMode.options.${experienceOf(mode).key}.name`)

  const tabs = [
    { key: "flow", label: t("manager:gameMode.sections.flow"), testId: "gamemode-flow" },
    { key: "worlds", label: t("manager:gameMode.experienceModesTitle"), testId: "gamemode-worlds" },
    { key: "endScreen", label: t("manager:gameMode.sections.endScreen"), testId: "gamemode-endScreen" },
    { key: "school", label: t("manager:gameMode.sections.school"), testId: "gamemode-school" },
  ] as const
  const onOff = (value: boolean) => t(value ? "common:on" : "common:off")
  const facts = [
    { label: t("manager:gameMode.availableWorlds"), value: worlds.length.toLocaleString(i18n.language) },
    { label: t("manager:gameMode.teamMode"), value: onOff(teamMode) },
    { label: t("manager:runningGames.phase.lobby"), value: t(joinLocked ? "manager:gameMode.locked" : "manager:gameMode.open") },
    { label: t("manager:gameMode.endScreens"), value: activeModes.size.toLocaleString(i18n.language) },
  ]
  if (group === "flow") facts.push(
    { label: t("manager:gameMode.lowLatency"), value: onOff(lowLatency) },
    { label: t("manager:gameMode.randomizeAnswersTitle"), value: onOff(randomizeAnswers) },
    { label: t("manager:gameMode.scoringTitle"), value: t(`manager:gameMode.${scoringMode}Mode`) },
  )
  if (group === "worlds") facts.push(
    { label: t("manager:gameMode.flowerBattle.powerupsEnabled.label"), value: onOff(flowerBattlePowerupsEnabled) },
    { label: t("manager:gameMode.flowerBattle.acidRainEnabled.label"), value: onOff(flowerBattleAcidRainEnabled) },
    { label: t("manager:gameMode.flowerBattle.powerupThreshold.label"), value: flowerBattlePowerupThreshold.toLocaleString(i18n.language) },
  )
  if (group === "school") facts.push({ label: t("manager:gameMode.klassenTitle"), value: onOff(klassenEnabled) })

  /** Status slot of one row: saving, then confirmed by the server. */
  const rowStatus = (row: string, saving: boolean) => {
    if (saving) return { text: t("common:loading"), tone: "pending" as const }
    if (savedRow === row)
      return { text: t("manager:design.saved"), tone: "success" as const }
    return undefined
  }

  return (
    <div className="game-defaults">
      <WorkspacePage title={t("manager:tabs.gamemode")}>
        <div role="status" className="game-save flex items-center gap-2 text-sm text-ink-muted">
          {savedRow && <><Check aria-hidden className="size-4" strokeWidth={4} />{t("manager:gameMode.autoSaved")}</>}
        </div>
        <div className="game-columns grid min-w-0 items-start gap-6">
          <div className="min-w-0">
            <WorkspaceTabs<Group> label={t("manager:tabs.gamemode")} tabs={tabs} value={group} onChange={setGroup}>
              <p className="pt-4 text-sm leading-5 text-ink-subtle">
                {group === "endScreen" && activeModes.size !== 1
                  ? t("manager:gameMode.endScreenMinOneActive")
                  : t("manager:gameMode.note")}
              </p>
              {/* Section 1: Spielablauf (Team-Modus, Low-Latency, Lobby-Sperre, Antwortreihenfolge) */}
              <div hidden={group !== "flow"}>
                <div className="game-illustrated" data-testid="gamemode-teams">
                  {/* 1. Team-Modus */}
                  <ToggleField
                    id="setting-team-mode"
                    label={t("manager:gameMode.teamMode")}
                    description={t("manager:gameMode.description")}
                    checked={teamMode}
                    onChange={handleToggle}
                    pending={teamModeToggle.saving}
                    statusMessage={rowStatus(
                      "setting-team-mode",
                      teamModeToggle.saving,
                    )}
                  />
                  {teamMode && (
                    <ul className="grid grid-cols-2 gap-3 pb-5 text-sm font-semibold sm:flex sm:flex-wrap sm:gap-6">
                      {TEAMS.map(team => (
                        <li key={team} className="flex items-center gap-2">
                          <TeamHead team={team} className="size-9" />
                          {t(`game:teams.${team}`)}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* 2. Low-Latency-Modus */}
                <ToggleField
                  id="setting-low-latency"
                  label={t("manager:gameMode.lowLatency")}
                  description={t("manager:gameMode.lowLatencyDescription")}
                  checked={lowLatency}
                  onChange={handleLowLatencyToggle}
                  pending={lowLatencyToggle.saving}
                  statusMessage={rowStatus(
                    "setting-low-latency",
                    lowLatencyToggle.saving,
                  )}
                />

                {/* 3. Lobby gesperrt */}
                <ToggleField
                  id="setting-lobby-locked"
                  label={t("manager:gameMode.lobbyTitle")}
                  description={t("manager:gameMode.lobbyDescription")}
                  checked={joinLocked}
                  onChange={handleJoinLockedToggle}
                  pending={joinLockedToggle.saving}
                  statusMessage={rowStatus(
                    "setting-lobby-locked",
                    joinLockedToggle.saving,
                  )}
                />

                {/* 4. Randomize Answers */}
                <ToggleField
                  id="setting-randomize-answers"
                  label={t("manager:gameMode.randomizeAnswersTitle")}
                  description={t("manager:gameMode.randomizeAnswersDescription")}
                  checked={randomizeAnswers}
                  onChange={handleRandomizeAnswersToggle}
                  pending={randomizeAnswersToggle.saving}
                  statusMessage={rowStatus(
                    "setting-randomize-answers",
                    randomizeAnswersToggle.saving,
                  )}
                />
                {/* Section 4: Wertung (Scoring Mode). No heading, so extra space keeps
                    the row apart from the Blüten-Battle settings above. */}
                <LabelRow
                  layout="stacked"
                  className="border-b border-line py-5"
                  id="setting-scoring-mode"
                  label={t("manager:gameMode.scoringTitle")}
                  description={t("manager:gameMode.scoringDescription")}
                  disabled={scoringModeToggle.saving}
                  statusMessage={rowStatus(
                    "setting-scoring-mode",
                    scoringModeToggle.saving,
                  )}
                >
                  <Segmented
                    hideLabel
                    label={t("manager:gameMode.scoringTitle")}
                    describedBy="setting-scoring-mode-desc"
                    value={scoringMode}
                    disabled={scoringModeToggle.saving}
                    onChange={handleScoringModeChange}
                    options={[
                      { value: "speed", label: t("manager:gameMode.speedMode") },
                      { value: "accuracy", label: t("manager:gameMode.accuracyMode") },
                    ]}
                  />
                </LabelRow>
              </div>

              {/* Section 2: Experience-Modi (Verfügbarkeits-Toggle, WP #879 EXP-05) */}
              <div hidden={group !== "worlds"}>
                <div className="game-illustrated" data-testid="gamemode-world-list">
                  <ToggleField
                    id="setting-experience-modes"
                    label={t("manager:gameMode.unlockWorlds")}
                    description={t("manager:gameMode.experienceModesDescription")}
                    checked={worlds.length > 0}
                    onChange={handleExperienceModesToggle}
                    pending={experienceModesToggle.saving}
                    statusMessage={rowStatus(
                      "setting-experience-modes",
                      experienceModesToggle.saving,
                    )}
                  />
                  {worlds.length > 0 && (
                    <div className="grid grid-cols-2 gap-2 pb-5 sm:gap-4">
                      {worlds.map(mode => (
                        <button type="button" key={mode} aria-pressed={mode === world}
                          onClick={() => setPreview(mode)}
                          className={clsx("min-w-0 rounded-sm border-2 p-1 text-sm font-semibold wrap-anywhere",
                            mode === world ? "border-ink bg-accent-tint" : "border-ink-subtle hover:bg-surface-2")}>
                          <CoverImage motif={mode} />
                          {/* No tick: a click changes the preview, not a setting. */}
                          <span className="block py-1 text-center">{worldName(mode)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section 3: Blüten-Battle Moduskarte (WP-FLB-18) */}
                <h2 className="pt-5 text-xl font-bold">{t("manager:gameMode.flowerBattle.name")}</h2>
                <p className="mt-2 text-sm leading-5 text-ink-subtle">
                  {t("manager:gameMode.flowerBattle.description")}{" "}
                  {t("manager:selectQuizz.experienceMode.teamsRequiredHint")}
                </p>
                <ToggleField
                  id="setting-flower-battle-powerups"
                  label={t(
                    "manager:gameMode.flowerBattle.powerupsEnabled.label",
                  )}
                  description={t(
                    "manager:gameMode.flowerBattle.powerupsEnabled.description",
                  )}
                  checked={flowerBattlePowerupsEnabled}
                  onChange={flowerBattlePowerupsToggle.commit}
                  pending={flowerBattlePowerupsToggle.saving}
                  statusMessage={rowStatus(
                    "setting-flower-battle-powerups",
                    flowerBattlePowerupsToggle.saving,
                  )}
                />

                <ToggleField
                  id="setting-flower-battle-acid-rain"
                  label={t(
                    "manager:gameMode.flowerBattle.acidRainEnabled.label",
                  )}
                  description={t(
                    "manager:gameMode.flowerBattle.acidRainEnabled.description",
                  )}
                  checked={flowerBattleAcidRainEnabled}
                  onChange={flowerBattleAcidRainToggle.commit}
                  pending={flowerBattleAcidRainToggle.saving}
                  statusMessage={rowStatus(
                    "setting-flower-battle-acid-rain",
                    flowerBattleAcidRainToggle.saving,
                  )}
                />

                <LabelRow
                  id="setting-flower-battle-powerup-threshold"
                  htmlFor="flower-battle-powerup-threshold"
                  label={t(
                    "manager:gameMode.flowerBattle.powerupThreshold.label",
                  )}
                  description={t(
                    "manager:gameMode.flowerBattle.powerupThreshold.description",
                  )}
                  statusMessage={rowStatus(
                    "setting-flower-battle-powerup-threshold",
                    flowerBattlePowerupThresholdToggle.saving,
                  )}
                >
                  <Select
                    id="flower-battle-powerup-threshold"
                    value={String(flowerBattlePowerupThreshold)}
                    onChange={(event) =>
                      handleFlowerBattlePowerupThresholdChange(
                        event.target.value,
                      )
                    }
                    disabled={flowerBattlePowerupThresholdToggle.saving}
                  >
                    {FLOWER_BATTLE_POWERUP_THRESHOLD_OPTIONS.map(
                      (threshold) => (
                        <option key={threshold} value={threshold}>
                          {threshold.toLocaleString(i18n.language)}
                        </option>
                      ),
                    )}
                  </Select>
                </LabelRow>
              </div>
              {/* Section 6: Endbildschirm (End Screen Modes as ToggleFields) */}
              <div hidden={group !== "endScreen"}>
                {VALID_END_SCREEN_MODES.map((mode) => {
                  const isActive = activeModes.has(mode)
                  const isLastActive = activeModes.size === 1 && isActive
                  return (
                    <ToggleField
                      key={mode}
                      id={`setting-end-screen-${mode}`}
                      label={t(`manager:gameMode.endScreenMode.${mode}`)}
                      description={t(`manager:gameMode.endScreenModeDescription.${mode}`)}
                      checked={isActive}
                      onChange={() => handleEndScreenModeToggle(mode)}
                      disabled={isLastActive || endScreenToggle.saving}
                      disabledReason={
                        isLastActive
                          ? t("manager:gameMode.endScreenMinOneActive")
                          : undefined
                      }
                      pending={endScreenToggle.saving && pendingEndScreenMode === mode}
                      statusMessage={rowStatus(
                        `setting-end-screen-${mode}`,
                        endScreenToggle.saving && pendingEndScreenMode === mode,
                      )}
                    />
                  )
                })}
              </div>
              {/* Section 5: Schule (Klassen-Modus) */}
              <div hidden={group !== "school"}>
                <ToggleField
                  id="setting-klassen-mode"
                  label={t("manager:gameMode.klassenTitle")}
                  description={t("manager:gameMode.klassenDescription")}
                  checked={klassenEnabled}
                  onChange={handleKlassenToggle}
                  pending={klassenToggle.saving}
                  statusMessage={rowStatus(
                    "setting-klassen-mode",
                    klassenToggle.saving,
                  )}
                />
              </div>
            </WorkspaceTabs>
          </div>
          <aside aria-label={t("manager:gameMode.preview")} className="min-w-0">
            <WorkspaceDetail
              eyebrow={t("manager:gameMode.preview")}
              title={world ? worldName(world) : t("manager:gameMode.experienceModesDisabled")}
              cover={world && <CoverImage motif={world} />}
              facts={facts}
              extraActions={
                <Button type="button" variant="secondary" className="w-full" onClick={() => selectTab("play")}>
                  <Play aria-hidden />{t("manager:gameMode.myQuizzes")}
                </Button>
              }
            >
              {worlds.length > 1 && (
                <div className="flex flex-wrap">
                  {worlds.map(mode => (
                    <button type="button" key={mode} aria-label={worldName(mode)} title={worldName(mode)}
                      aria-pressed={mode === world} onClick={() => setPreview(mode)}
                      className="grid size-11 place-items-center">
                      <span aria-hidden className={clsx("h-2.5", mode === world ? "w-6 bg-ink" : "w-2.5 bg-ink-subtle")} />
                    </button>
                  ))}
                </div>
              )}
            </WorkspaceDetail>
          </aside>
        </div>
      </WorkspacePage>
    </div>
  )
}

export default ConfigGameMode
