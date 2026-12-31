// The pause gesture plays for a pause this screen saw begin. After a reload or a
// lost connection the game may have been paused for a while: then the still stands.
let running = false
let paused = false
let witnessed = false

/** A live state of the game: is it paused? Call before the view hears of it. */
export function observePause(nowPaused: boolean) {
  if (nowPaused && !paused) witnessed = running
  paused = nowPaused
  running = !nowPaused
}

/** The connection is gone, or the state is a replayed one: nothing was seen to begin. */
export function forgetPause() {
  running = false
  paused = false
  witnessed = false
}

export const isPauseWitnessed = () => witnessed
