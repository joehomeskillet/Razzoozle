import type { KeyboardEvent } from "react"

// Safari can finish composition before delivering the confirming keydown.
export const isComposingKey = (event: KeyboardEvent) =>
  event.nativeEvent?.isComposing || event.keyCode === 229
