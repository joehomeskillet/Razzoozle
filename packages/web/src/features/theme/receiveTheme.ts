import type { Theme } from "@razzoozle/common/types/theme"

import { applyTheme, parseTheme } from "./apply"
import { useThemeStore } from "./store"

let received = 0
let applied = 0
let reading: Promise<unknown> = Promise.resolve()

/**
 * Takes over a design the server has sent, pushed or as the answer to a save.
 * Parsing is asynchronous: a design never replaces one that arrived after it.
 * Resolves to whether the design is a valid one.
 */
export function receiveTheme(value: unknown): Promise<boolean> {
  const order = ++received
  const taken = parseTheme(value).catch(() => undefined).then((theme) => {
    if (!theme) return false
    if (order < applied) return true
    applied = order
    useThemeStore.getState().setTheme(theme)
    applyTheme(useThemeStore.getState().theme)
    return true
  })
  reading = Promise.all([reading, taken]).then(() => undefined)
  return taken
}

/** The design in force once everything the server has sent so far is read. A save builds on it. */
export async function latestTheme(): Promise<Theme> {
  let read
  do {
    read = reading
    await read
  } while (read !== reading)
  return useThemeStore.getState().theme
}
