import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"
import { STATUS } from "@razzoozle/common/types/game/status"
import { useLayoutEffect, useState } from "react"

import { applyScene, registerScene, sceneRoutes, type Scene, type SceneAttributes, type Surface } from "./apply"
export type { Scene, Surface } from "./apply"

export function sceneFromStatus(status: string | undefined): Scene {
  switch (status) {
    case STATUS.WAIT:
    case STATUS.SHOW_ROOM:
    case STATUS.SHOW_START:
    case STATUS.PAUSED:
      return "lobby"
    case STATUS.SHOW_PREPARED:
    case STATUS.SHOW_QUESTION:
    case STATUS.SELECT_ANSWER:
    case "question":
    case "answering":
      return "question"
    case STATUS.SHOW_RESULT:
    case STATUS.SHOW_RESPONSES:
    case STATUS.SHOW_ROUND_RECAP:
    case "result":
      return "reveal"
    case STATUS.SHOW_LEADERBOARD:
      return "ranking"
    case STATUS.FINISHED:
    case "finished":
      return "podium"
    default:
      return "work"
  }
}

export function sceneFromExperience(transition: ExperienceTransition, status?: string): Scene {
  if (transition.terminalView) return "podium"

  switch (transition.phase) {
    case "intro":
      return "lobby"
    case "question":
      return "question"
    case "answers_locked":
    case "resolution":
      return "reveal"
    case "world_transition":
    case "level_complete":
      return "ranking"
    case "game_complete":
    case "game_failed":
      return "podium"
    default:
      return sceneFromStatus(status)
  }
}

export function useScene(scene: Scene, surface: Surface): void {
  const [entry] = useState<SceneAttributes>(() => [scene, surface])
  // Keep a route's place across phase changes.
  useLayoutEffect(() => {
    entry[0] = scene
    entry[1] = surface
    const html = globalThis.document?.documentElement
    if (html && sceneRoutes.at(-1) === entry) applyScene(html)
  }, [entry, scene, surface])
  useLayoutEffect(() => registerScene(entry), [entry])
}
