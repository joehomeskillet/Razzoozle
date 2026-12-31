import { getCustomAppTitle, getCustomLogo, type Theme } from "@razzoozle/common/types/theme"
import { useThemeStore } from "@razzoozle/web/features/theme/store"
import { useRouterState } from "@tanstack/react-router"

type Place = "entry" | "lobby" | "pause" | "notice" | "empty" | "moment"
type Surface = "phone" | "stage"

export function resolveCharacterMode(theme: Pick<Theme, "characterMode" | "logo" | "appTitle">) {
  return theme.characterMode ?? (getCustomLogo(theme.logo) || getCustomAppTitle(theme.appTitle) ? "off" : "full")
}

export function resolveCharacters(theme: Theme, place: Place, surface: Surface): "off" | "still" | "full" {
  if (place === "entry" || place === "lobby") {
    const slot = surface === "stage" ? "managerGame" : "playerGame"
    if (theme.backgrounds.animated[slot].type === "none") return "off"
  }

  const mode = resolveCharacterMode(theme)
  return mode === "reduced" ? (place === "moment" ? "off" : "still") : mode
}

/** For a view that only ever stands on one surface, or whose place ignores it: needs no router. */
export function useCharactersOn(place: Place, surface: Surface = "phone") {
  return useThemeStore(({ theme }) => resolveCharacters(theme, place, surface))
}

export function useCharacters(place: Place): "off" | "still" | "full" {
  const surface = useRouterState({
    select: ({ location }) => /^\/(?:party\/manager|display|satellite)(?:\/|$)/.test(location.pathname) ? "stage" : "phone",
  })
  return useThemeStore(({ theme }) => resolveCharacters(theme, place, surface))
}
