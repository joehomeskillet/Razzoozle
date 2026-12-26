import type { KeyboardEvent } from "react"

const STEPS: Record<string, number | undefined> = {
  ArrowUp: -1,
  ArrowLeft: -1,
  ArrowDown: 1,
  ArrowRight: 1,
}

/** Move within the choices. The separate submit button is the only way to send a vote. */
export function moveVoteRadio(event: KeyboardEvent<HTMLDivElement>): number | undefined {
  const step = STEPS[event.key]
  if (!step) return
  const choices = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]:not(:disabled)'))
  const index = choices.findIndex((choice) => choice === event.target)
  if (index < 0) return
  event.preventDefault()
  const next = (index + step + choices.length) % choices.length
  choices[next]?.focus()
  return next
}
