export function isIos(): boolean {
  if (typeof navigator === "undefined") return false
  return /iP(ad|hone|od)/.test(navigator.userAgent) ||
    // iPadOS 13+ reports as Mac but has touch points.
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
}
