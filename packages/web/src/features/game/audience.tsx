import { createContext, useContext, useLayoutEffect, type Context } from "react"

export type GameAudience = "player" | "presenter" | "display"

export const GameAudienceContext: Context<GameAudience> = createContext<GameAudience>("player")

export const StickyActionsContext: Context<(active: boolean) => void> = createContext<(active: boolean) => void>(() => {})

export function useStickyActions(active: boolean): void {
  const register = useContext(StickyActionsContext)
  useLayoutEffect(() => {
    if (!active) return
    register(true)
    return () => register(false)
  }, [active, register])
}

export function useGameAudience(): GameAudience {
  return useContext(GameAudienceContext)
}

export function audienceFromWrapperProps(
  manager?: boolean,
  controls?: boolean
): GameAudience {
  if (manager && controls !== false) {
    return "presenter"
  }
  if (manager && controls === false) {
    return "display"
  }
  return "player"
}
