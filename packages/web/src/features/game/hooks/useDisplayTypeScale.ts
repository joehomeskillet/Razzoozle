import { useEffect } from "react"

// 16px at 1366x768, 22.5px at 1920x1080 and 45px at 3840x2160. The smaller side
// counts, so a portrait or ultrawide screen does not overflow, and nothing gets
// smaller than usual.
const DISPLAY_FONT_SIZE = "max(100%, min(2.0833vh, 1.1713vw))"

/**
 * A beamer is watched from afar whatever its resolution. Growing the root font
 * lets every rem value (type, cards, width limits) keep its share of the screen.
 */
export const useDisplayTypeScale = () => {
  useEffect(() => {
    const { style } = document.documentElement
    const previous = style.fontSize
    style.fontSize = DISPLAY_FONT_SIZE

    return () => {
      style.fontSize = previous
    }
  }, [])
}
