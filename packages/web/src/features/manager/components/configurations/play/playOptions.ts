import type {
  EndScreen,
  ExperienceMode,
  LeaderboardMode,
  SelectedModes,
  TeamCount,
} from "@razzoozle/common/types/game/socket"
import type { ManagerConfig } from "@razzoozle/common/types/manager"
import type { TFunction } from "i18next"

/** What the teacher chose for the next game, remembered per account. */
export interface PlayOptions {
  scoringMode: "speed" | "accuracy"
  teams: "none" | "self" | "auto"
  teamCount: TeamCount
  leaderboard: LeaderboardMode
  endScreen: EndScreen
  timeLimit: boolean
  roundRecap: boolean
  participantCap: number | null
  experienceMode: ExperienceMode
  classId: string | null
}

/** Null while the list is still loading. */
type Classes = readonly { id: number; active?: boolean }[] | null

const END_SCREENS: readonly EndScreen[] = ["full", "top3", "private"]

/** The game worlds in the order of the select. `key` names their texts, `teams` is what a world prescribes. */
export const EXPERIENCE_MODES: readonly {
  mode: ExperienceMode
  key: string
  teams?: PlayOptions["teams"]
}[] = [
  { mode: "classic", key: "classic" },
  { mode: "pyramidClimb", key: "pyramid_climb", teams: "auto" },
  { mode: "deepSeaEscape", key: "deep_sea_escape", teams: "none" },
  { mode: "flowerBattle", key: "flower_battle", teams: "auto" },
]

export const experienceOf = (mode: ExperienceMode) =>
  EXPERIENCE_MODES.find((entry) => entry.mode === mode) ?? EXPERIENCE_MODES[0]

const list = (csv: string) => csv.split(",").map((entry) => entry.trim())

/** The worlds an admin has unlocked. None means the choice is locked. */
export const unlockedExperienceModes = (config: ManagerConfig): ExperienceMode[] => {
  const tokens = list((config.experienceModesEnabled ?? "").toLowerCase())
  return EXPERIENCE_MODES.map(({ mode }) => mode).filter((mode) => tokens.includes(mode.toLowerCase()))
}

export const allowedEndScreens = (config: ManagerConfig): EndScreen[] =>
  config.endScreenModes === undefined
    ? [...END_SCREENS]
    : list(config.endScreenModes).filter((mode): mode is EndScreen => END_SCREENS.includes(mode as EndScreen))

export function defaultPlayOptions(config: ManagerConfig): PlayOptions {
  return {
    scoringMode: config.scoringMode ?? "speed",
    teams: "none",
    teamCount: 4,
    leaderboard: "top5",
    endScreen: allowedEndScreens(config)[0] ?? "full",
    timeLimit: true,
    roundRecap: false,
    participantCap: null,
    experienceMode: "classic",
    classId: null,
  }
}

/**
 * The only check, before options are shown, saved or sent. What was remembered
 * can be broken, or no longer allowed since an admin changed the settings.
 */
export function normalizePlayOptions(options: unknown, config: ManagerConfig, classes: Classes): PlayOptions {
  const defaults = defaultPlayOptions(config)
  const saved = (options ?? {}) as Partial<Record<keyof PlayOptions, unknown>>
  const pick = <K extends keyof PlayOptions>(key: K, allowed: readonly PlayOptions[K][]): PlayOptions[K] =>
    allowed.find((value) => value === saved[key]) ?? defaults[key]

  const experienceMode = pick("experienceMode", unlockedExperienceModes(config))
  const timeLimit = pick("timeLimit", [true, false])
  const cap = saved.participantCap
  // Before the list is there, the remembered class stays; the start waits for the check.
  const classId = typeof saved.classId === "string" && saved.classId !== "" &&
    (classes === null || classes.some(({ id, active }) => active !== false && String(id) === saved.classId))
    ? saved.classId
    : null

  return {
    experienceMode,
    timeLimit,
    // Without a time limit there is no speed to count.
    scoringMode: timeLimit ? pick("scoringMode", ["speed", "accuracy"]) : "accuracy",
    teams: config.teamMode === true
      ? (experienceOf(experienceMode).teams ?? pick("teams", ["none", "self", "auto"]))
      : "none",
    teamCount: config.teamMode === true ? pick("teamCount", [2, 3, 4]) : defaults.teamCount,
    leaderboard: pick("leaderboard", ["top5", "all"]),
    endScreen: pick("endScreen", allowedEndScreens(config)),
    roundRecap: pick("roundRecap", [true, false]),
    participantCap: typeof cap === "number" && Number.isInteger(cap) && cap >= 1 && cap <= 200 ? cap : null,
    classId: config.klassenEnabled === true ? classId : null,
  }
}

const storageKey = (username: string) => `razzoozle_play_options_v1:${username}`

export function loadPlayOptions(username: string, config: ManagerConfig, classes: Classes): PlayOptions {
  let saved: unknown
  try {
    saved = JSON.parse(localStorage.getItem(storageKey(username)) ?? "null")
  } catch {
    // Storage may be disabled or its content broken: start from the defaults.
  }
  return normalizePlayOptions(saved, config, classes)
}

export function savePlayOptions(username: string, options: PlayOptions): void {
  try {
    localStorage.setItem(storageKey(username), JSON.stringify(options))
  } catch {
    // The choice still counts for this visit.
  }
}

/** The modes for `game:create`. Leaves out what this server does not offer or the game world does not have. */
export function toSelectedModes(options: PlayOptions, config: ManagerConfig): SelectedModes {
  const modes: SelectedModes = {}

  if (config.scoringMode !== undefined) modes.scoringMode = options.scoringMode
  if (!options.timeLimit) modes.timeLimit = false
  if (unlockedExperienceModes(config).includes(options.experienceMode)) modes.experienceMode = options.experienceMode
  if (options.experienceMode === "classic") {
    modes.leaderboard = options.leaderboard
    if (options.roundRecap) modes.roundRecap = true
  }
  if (config.teamMode === true) {
    modes.teamMode = options.teams !== "none"
    if (options.teams !== "none") {
      modes.teamAssignment = options.teams
      modes.teamCount = options.teamCount
    }
  }
  if (config.klassenEnabled === true) modes.klassen = options.classId !== null
  // Always: without it the server picks its first one, and «Privat» would show the ranking.
  modes.endScreen = options.endScreen
  if (options.participantCap !== null) modes.participantCap = options.participantCap

  return modes
}

/** The options as one sentence. `only` limits it to some of them. */
export function summarizeOptions(
  options: PlayOptions,
  t: TFunction,
  only?: readonly (keyof PlayOptions)[],
): string {
  const world = experienceOf(options.experienceMode)
  const classic = world.mode === "classic"
  const teams = {
    none: () => t("manager:play.short.teamsNone"),
    self: () => t("manager:play.short.teamsSelf", { teams: options.teamCount }),
    auto: () => t("manager:play.short.teamsAuto", { teams: options.teamCount }),
  }
  const parts: [keyof PlayOptions, string | false][] = [
    ["experienceMode", t(`manager:selectQuizz.experienceMode.options.${world.key}.name`)],
    ["scoringMode", t(`manager:play.short.${options.scoringMode}`)],
    // The server follows the world even while the team mode is off.
    ["teams", teams[world.teams ?? options.teams]()],
    ["leaderboard", classic && t(`manager:play.short.${options.leaderboard}`)],
    ["endScreen", t(`manager:play.short.${options.endScreen}`)],
    ["timeLimit", options.timeLimit ? t("manager:play.withLimit") : t("manager:play.withoutLimit")],
    ["roundRecap", classic && options.roundRecap && t("manager:play.short.recap")],
    ["participantCap", options.participantCap !== null && t("manager:play.short.cap", { max: options.participantCap })],
    ["classId", options.classId !== null && t("manager:play.short.classList")],
  ]

  return parts.flatMap(([key, text]) => text && (!only || only.includes(key)) ? [text] : []).join(", ")
}
