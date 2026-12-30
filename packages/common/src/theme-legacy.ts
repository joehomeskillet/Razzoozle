import { DEFAULT_THEME, type Theme } from "./types/theme"

const animated = { type: "creamBackdrop", speed: 1, intensity: 1, iconCount: 12, color: "" } as const

// Frozen copy of the design bundled up to 9.3: never follow DEFAULT_THEME here.
type LegacyTheme = Omit<Theme, "soundMode" | "motionMode">

export const LEGACY_THEME_DEFAULTS: Readonly<LegacyTheme> = {
  colorPrimary: "#7c3aed",
  colorSecondary: "#2e1065",
  colorText: "#ffffff",
  answerColors: ["#E69F00", "#56B4E9", "#009E73", "#CC79A7"],
  answerTextColor: "#0B0B12",
  accentColor: "#ff9900",
  radius: 16,
  scrim: 0,
  appTitle: null,
  logo: null,
  showBranding: true,
  backgrounds: {
    auth: null,
    managerGame: null,
    playerGame: null,
    animated: { auth: animated, managerGame: animated, playerGame: animated },
    animatedCss: "",
  },
  teamColors: { red: "#ef4444", blue: "#3b82f6", green: "#22c55e", yellow: "#facc15" },
  tierColors: { bronze: "#b45309", silver: "#9ca3af", gold: "#eab308", diamant: "#38bdf8" },
  stateColors: { correct: "#22c55e", wrong: "#ef4444" },
  rankColors: { up: "#10b981", down: "#f43f5e" },
  timerUrgent: "#ff3b30",
  streakColor: "#b45309",
  surfaceMuted: "#374151",
  footerColors: { bg: "#ffffff", text: "#1f2937" },
  animation: { springStiffness: 300, springDamping: 24, durationScale: 1, staggerScale: 1 },
  sounds: {
    answersMusic: null,
    answersSound: null,
    podiumThree: null,
    podiumSecond: null,
    podiumFirst: null,
    podiumSnearRoll: null,
    results: null,
    show: null,
    boump: null,
    tierBronze: null,
    tierSilver: null,
    tierGold: null,
    tierDiamant: null,
    flowerFertilizer: null,
    flowerSunbeam: null,
    flowerAcidRain: null,
  },
  customCssEnabled: false,
  customJsEnabled: false,
  skeletonVersion: 0,
}

// Defaults that were also shipped, by dot path.
const ALSO_SHIPPED: Record<string, string> = { "answerColors.2": "#3DBFA0" }

const comparable = (value: unknown) =>
  typeof value === "string" && value.startsWith("#")
    ? value.toLowerCase().replace(/^#([\da-f])([\da-f])([\da-f])$/, "#$1$1$2$2$3$3")
    : value

type Node = Record<string, unknown> | undefined

const isLegacy = (value: unknown, legacy: unknown, path = "") =>
  [legacy, ALSO_SHIPPED[path]].map(comparable).includes(comparable(value))

function replaceLegacy(value: unknown, legacy: unknown, current: unknown, path: string): unknown {
  if (value !== null && typeof value === "object") {
    const next = Object.entries(value).map(([key, field]) => [
      key,
      replaceLegacy(field, (legacy as Node)?.[key], (current as Node)?.[key], path ? `${path}.${key}` : key),
    ])
    return Array.isArray(value) ? next.map(([, field]) => field) : Object.fromEntries(next)
  }

  if (legacy === undefined || current === undefined) return value
  // A field whose bundled default is still an old one keeps what was stored.
  return isLegacy(value, legacy, path) && !isLegacy(current, legacy, path) ? current : value
}

/** What a stored design leaves out has the default of the release that saved it. */
export const themeDefaults = (stored: { designVersion?: unknown }): Readonly<LegacyTheme> =>
  stored.designVersion === undefined ? LEGACY_THEME_DEFAULTS : DEFAULT_THEME

/**
 * Every field of an old design still holding an old bundled default gets today's.
 * A design with a version was saved since: an old colour in it is a choice.
 */
export function dropLegacyDefaults(theme: Theme): Theme {
  if (theme.designVersion !== undefined) return theme
  // Ground and text are only readable as a pair.
  const { bg, text } = LEGACY_THEME_DEFAULTS.footerColors
  const oldFooter = isLegacy(theme.footerColors.bg, bg) && isLegacy(theme.footerColors.text, text)
  return {
    ...(replaceLegacy(theme, LEGACY_THEME_DEFAULTS, DEFAULT_THEME, "") as Theme),
    footerColors: oldFooter ? DEFAULT_THEME.footerColors : theme.footerColors,
    designVersion: DEFAULT_THEME.designVersion,
  }
}
