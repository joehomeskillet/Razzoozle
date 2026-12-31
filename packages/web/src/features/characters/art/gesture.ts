import { duoRatio } from "./duo"
import { storyBreak, storyRatio } from "./story"
// Addresses instead of embedded drawings: a still is only needed without motion.
import buzz from "@razzoozle/web/assets/rz/duo/rz-duo-buzz.svg?no-inline"
import flag from "@razzoozle/web/assets/rz/full/rz-full-zoo-flag.svg?no-inline"
import idea from "@razzoozle/web/assets/rz/full/rz-full-zoo-idea.svg?no-inline"
import jump from "@razzoozle/web/assets/rz/full/rz-full-raz-jump.svg?no-inline"
import victory from "@razzoozle/web/assets/rz/story/rz-story-victory.svg?no-inline"
import wait from "@razzoozle/web/assets/rz/story/rz-story-waiting.svg?no-inline"
import wave from "@razzoozle/web/assets/rz/full/rz-full-raz-wave.svg?no-inline"

interface Gesture {
  load: () => Promise<{ default: string }>
  still: string
  ratio: number
}

/** Each gesture is a file of its own that loads when it plays. */
export const gestureArt = {
  buzz: { load: () => import("@razzoozle/web/assets/rz/gesture/rz-gesture-buzz.svg?raw"), still: buzz, ratio: duoRatio },
  flag: { load: () => import("@razzoozle/web/assets/rz/gesture/rz-gesture-flag.svg?raw"), still: flag, ratio: 1 },
  idea: { load: () => import("@razzoozle/web/assets/rz/gesture/rz-gesture-idea.svg?raw"), still: idea, ratio: 1 },
  jump: { load: () => import("@razzoozle/web/assets/rz/gesture/rz-gesture-jump.svg?raw"), still: jump, ratio: 1 },
  pause: { load: () => import("@razzoozle/web/assets/rz/gesture/rz-gesture-pause.svg?raw"), still: storyBreak, ratio: storyRatio },
  victory: { load: () => import("@razzoozle/web/assets/rz/gesture/rz-gesture-victory.svg?raw"), still: victory, ratio: storyRatio },
  wait: { load: () => import("@razzoozle/web/assets/rz/gesture/rz-gesture-wait.svg?raw"), still: wait, ratio: storyRatio },
  wave: { load: () => import("@razzoozle/web/assets/rz/gesture/rz-gesture-wave.svg?raw"), still: wave, ratio: 1 },
} satisfies Record<string, Gesture>

export type GestureName = keyof typeof gestureArt
