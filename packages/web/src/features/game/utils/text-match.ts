// Browser-safe copy of the socket-side text-match utility (see the type-answer
// spec §5.1). Pure string operations, no Node.js import, so it runs in the
// browser. The web package keeps its OWN copy rather than importing across the
// package boundary; the logic must mirror `socket/src/services/game/text-match.ts`
// exactly so the manager's results view classifies a submission identically to
// the server's authoritative scoring.

// Canonical comparison form: trim surrounding whitespace, lowercase, then strip
// combining diacritics via NFD decomposition (so "Café" === "cafe"). Used both
// for `matchMode === "normalized"` matching and for the text histogram bucket
// key, so counts stay accurate across case/accent variants.
// Fold typographic punctuation and spaces before lowercasing, as in rust/engine/src/eval.rs.
export function normalizeText(s: string): string {
  return s
    .trim()
    .replace(/[’‘ʼ´`]/g, "'")
    .replace(/[‐‑–]/g, "-")
    .replace(/[\u00a0\u202f]/g, " ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
}

// Standard Levenshtein edit distance (iterative DP, single rolling row). O(m·n)
// time / O(n) space — trivially cheap for the ≤200-char strings the validator
// caps both accepted answers and submissions at. Used only by `matchMode ===
// "fuzzy"`.
export function levenshtein(a: string, b: string): number {
  if (a === b) {
    return 0
  }

  const bChars = Array.from(b)
  let prev = Array.from({ length: bChars.length + 1 }, (_, i) => i)
  let curr = new Array<number>(bChars.length + 1)

  for (const aChar of a) {
    curr[0] = prev[0] + 1

    for (let j = 1; j <= bChars.length; j += 1) {
      const cost = aChar === bChars[j - 1] ? 0 : 1
      curr[j] = Math.min(
        prev[j] + 1, // deletion
        curr[j - 1] + 1, // insertion
        prev[j - 1] + cost, // substitution
      )
    }

    // Swap rows so the next iteration can reuse the previous row's storage.
    const previousRow = prev
    prev = curr
    curr = previousRow
  }

  return prev[bChars.length]
}

// Fuzzy tolerance: one allowed edit per 10 chars of the (normalized) accepted
// answer, with a floor of 1 so even very short answers tolerate a single typo.
const fuzzyThreshold = (s: string): number =>
  Math.max(1, Math.floor(Array.from(s).length / 10))

// Decide whether a submitted free-text answer matches ANY of the authored
// accepted answers under the given match mode. Defaults to "normalized" (the
// validator leaves matchMode optional).
export function matchAnswer(
  submitted: string,
  acceptedAnswers: string[],
  matchMode: "exact" | "normalized" | "fuzzy" = "normalized",
): boolean {
  const norm = normalizeText(submitted)

  for (const accepted of acceptedAnswers) {
    if (matchMode === "exact") {
      if (submitted.trim() === accepted.trim()) {
        return true
      }
    } else if (matchMode === "normalized") {
      if (norm === normalizeText(accepted)) {
        return true
      }
    } else {
      const normAccepted = normalizeText(accepted)

      if (levenshtein(norm, normAccepted) <= fuzzyThreshold(normAccepted)) {
        return true
      }
    }
  }

  return false
}
