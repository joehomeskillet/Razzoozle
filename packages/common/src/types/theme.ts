import type { z } from "zod"

import type { themeValidator } from "@razzoozle/common/validators/theme"

export type AnimatedBackgroundType = "none" | "creamBackdrop"
export interface AnimatedBackgroundConfig {
  type: AnimatedBackgroundType
  speed: number
  intensity: number
  iconCount: number
  color: string
}

export interface ThemeBackgrounds {
  // Public content screens, including trophies, solo and shared results.
  auth: string | null
  // The host's big presentation screen during a game
  managerGame: string | null
  // The player's in-game screen (phone)
  playerGame: string | null
  // Per-slot animated background config (defaults reproduce the current look)
  animated: {
    auth: AnimatedBackgroundConfig
    managerGame: AnimatedBackgroundConfig
    playerGame: AnimatedBackgroundConfig
  }
  animatedCss: string
}

// Single source of truth is the zod validator: a parsed/persisted theme IS a
// `Theme`, so the type is inferred rather than hand-mirrored.
export type Theme = z.infer<typeof themeValidator>

export const getCustomAppTitle = (appTitle: Theme["appTitle"]): string | undefined => {
  const title = appTitle?.trim()
  return title && title.toLowerCase() !== "razzoozle" ? title : undefined
}

export const getCustomLogo = (logo: Theme["logo"]): Theme["logo"] =>
  logo === "/theme/razzoozle-logo.svg" ? null : logo

export const DEFAULT_THEME: Theme = {
  designVersion: 2,
  soundMode: "normal",
  motionMode: "normal",
  colorPrimary: "#0C3149",
  colorSecondary: "#00696C",
  colorText: "#ffffff",
  answerColors: ["#E69F00", "#56B4E9", "#22B189", "#CC79A7"],
  answerTextColor: "#0B0B12",
  accentColor: "#FFD264",
  radius: 16,
  scrim: 0,
  appTitle: null,
  logo: null,
  showBranding: true,
  backgrounds: {
    auth: null,
    managerGame: null,
    playerGame: null,
    animated: {
      auth: {
        type: "creamBackdrop",
        speed: 1,
        intensity: 1,
        iconCount: 12,
        color: "",
      },
      managerGame: {
        type: "creamBackdrop",
        speed: 1,
        intensity: 1,
        iconCount: 12,
        color: "",
      },
      playerGame: {
        type: "creamBackdrop",
        speed: 1,
        intensity: 1,
        iconCount: 12,
        color: "",
      },
    },
    animatedCss: "",
  },
  teamColors: {
    red: "#A32E2E",
    blue: "#2858A7",
    green: "#46545F",
    yellow: "#855510",
  },
  tierColors: {
    bronze: "#b45309",
    silver: "#9ca3af",
    gold: "#eab308",
    diamant: "#38bdf8",
  },
  stateColors: {
    correct: "#007353",
    wrong: "#9C2632",
  },
  rankColors: {
    up: "#007353",
    down: "#9C2632",
  },
  timerUrgent: "#A42620",
  streakColor: "#b45309",
  surfaceMuted: "#CEDCDE",
  footerColors: {
    bg: "#0C3149",
    text: "#CBE0E9",
  },
  animation: {
    springStiffness: 300,
    springDamping: 24,
    durationScale: 1,
    staggerScale: 1,
  },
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

// A named, savable preset of a full Theme (stored one-per-file under
// config/theme-templates/<id>.json). DATA on the wire carries the full template
// so a picker can apply it without a second fetch.
export interface ThemeTemplate {
  id: string
  name: string
  theme: Theme
}

// Lightweight listing of a template ({id,name}) — used by the design-tab picker
// and carried in ManagerConfig.themeTemplates.
export interface ThemeTemplateMeta {
  id: string
  name: string
}

// WP-18 — a captured prior theme. id is a timestamp-derived safe slug
// (e.g. `rev-${Date.now()}`); passes assertSafeId. createdAt is ISO.
export interface ThemeRevision {
  id: string
  createdAt: string
  theme: Theme
}
