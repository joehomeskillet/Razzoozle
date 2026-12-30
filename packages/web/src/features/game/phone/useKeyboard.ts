import { useLayoutEffect, useState } from "react"

// Chrome before 108 on Android takes its keyboard off the window as well. The height the
// window had without a focused text field tells there how much is covered.
let uncovered: { width?: number; height: number } = { height: 0 }

function measureKeyboard() {
  if (typeof window === "undefined") return { height: 0, open: false }
  const { innerWidth: width, innerHeight, visualViewport } = window
  if ((visualViewport?.scale ?? 1) > 1.01) return { height: innerHeight, open: false }
  const typing = /^(?:INPUT|TEXTAREA)$/.test(globalThis.document?.activeElement?.tagName ?? "")
  if (!typing || width !== uncovered.width || innerHeight > uncovered.height) uncovered = { width, height: innerHeight }
  const height = visualViewport?.height ?? innerHeight
  return { height, open: uncovered.height - height >= 120 }
}

export function useKeyboard() {
  const [keyboard, setKeyboard] = useState(measureKeyboard)
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const resize = () => setKeyboard(measureKeyboard())
    viewport?.addEventListener("resize", resize)
    window.addEventListener("resize", resize)
    return () => {
      viewport?.removeEventListener("resize", resize)
      window.removeEventListener("resize", resize)
    }
  }, [])
  return keyboard
}
