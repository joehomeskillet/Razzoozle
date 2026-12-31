import { DEFAULT_THEME, type Theme } from "@razzoozle/common/types/theme"
import { expect, it } from "vitest"

import { resolveCharacters } from "./useCharacters"

const places = ["entry", "lobby", "pause", "notice", "empty", "moment"] as const
const schoolLogo = "/theme/school.svg"

it.each([
  [{}, ["full", "full", "full", "full", "full", "full"]],
  [{ logo: "/theme/razzoozle-logo.svg" }, ["full", "full", "full", "full", "full", "full"]],
  [{ logo: schoolLogo }, ["off", "off", "off", "off", "off", "off"]],
  [{ appTitle: " Schule Seeblick " }, ["off", "off", "off", "off", "off", "off"]],
  [{ appTitle: " razzoozle " }, ["full", "full", "full", "full", "full", "full"]],
  [{ characterMode: "off" }, ["off", "off", "off", "off", "off", "off"]],
  [{ characterMode: "reduced", logo: schoolLogo }, ["still", "still", "still", "still", "still", "off"]],
  [{ characterMode: "full", logo: schoolLogo, motionMode: "off" }, ["full", "full", "full", "full", "full", "full"]],
  [{ characterMode: "full", appTitle: "Schule Seeblick" }, ["full", "full", "full", "full", "full", "full"]],
] satisfies [Partial<Theme>, string[]][])("resolves every place for %j", (settings, expected) => {
  const theme = { ...DEFAULT_THEME, ...settings }
  expect(places.map((place) => resolveCharacters(theme, place, "phone"))).toEqual(expected)
})

it.each([
  ["playerGame", "phone", "stage"],
  ["managerGame", "stage", "phone"],
] as const)("honours the old %s switch only on its surface and at the entry or lobby", (slot, hidden, visible) => {
  const theme: Theme = structuredClone(DEFAULT_THEME)
  theme.characterMode = "full"
  theme.backgrounds.animated[slot].type = "none"
  expect(places.map((place) => resolveCharacters(theme, place, hidden))).toEqual(["off", "off", "full", "full", "full", "full"])
  expect(places.map((place) => resolveCharacters(theme, place, visible))).toEqual(["full", "full", "full", "full", "full", "full"])
})
