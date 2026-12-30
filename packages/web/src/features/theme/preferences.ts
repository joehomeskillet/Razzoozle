// Ton und Bewegung: Welle 0 behält das heutige Verhalten, Teil 03 füllt beide aus dem Design.

/** Faktor für die Lautstärke aller Töne. */
export function soundGain(): number {
  return 1
}

/** true, wenn Bewegung reduziert werden soll. Ohne `matchMedia` false. */
export function isMotionReduced(): boolean {
  return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
}
