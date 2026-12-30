/** Every word must occur. Case, accents, ß, hyphens (Unicode dashes too) and underscores do not count. */
const fold = (value: string): string =>
  value
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\p{Pd}\u2212_\s]+/gu, " ")
    .trim()

/** Prepared query. Null matches everything and skips haystack work. */
export function wordMatcher(query: string): ((...texts: (string | undefined)[]) => boolean) | null {
  const foldedQuery = fold(query)
  if (!foldedQuery) return null
  const words = foldedQuery.split(" ")
  return (...texts) => {
    const haystack = fold(texts.join(" "))
    return words.every((word) => haystack.includes(word))
  }
}

export function matchesWords(query: string, ...texts: (string | undefined)[]): boolean {
  return wordMatcher(query)?.(...texts) ?? true
}
