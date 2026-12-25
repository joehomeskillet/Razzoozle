const withoutLinkDestinations = (text: string): string =>
  text.replace(/\[([^\]\n]+)\]\([^()\n]*\)/g, "$1")

const wordKey = (token: string): string =>
  withoutLinkDestinations(token)
    .replace(/(\*{1,3}|~{2}|`+)(\S+?)\1/g, "$2")
    .replace(/^[\p{P}`~]+|[\p{P}`~]+$/gu, "")

export const tokenizeSentence = (sentence: string): string[] =>
  (withoutLinkDestinations(sentence).match(/\S+/g) ?? []).filter(wordKey)

export const tokensMatchSentence = (sentence: string, tokens: readonly string[]): boolean => {
  const words = tokenizeSentence(sentence).map(wordKey)
  const savedWords = tokens.map(wordKey).filter(Boolean)
  return words.length === savedWords.length && words.every((word, i) => word === savedWords[i])
}

type WordList = {
  sentence: string
  tokens: readonly string[]
  solutions: readonly number[]
  disabledTokens: readonly number[]
}

export const reconcileWortartenTokens = (previous: WordList, sentence: string) => {
  const tokens = tokenizeSentence(sentence)
  const oldWords = previous.tokens
    .map((token, index) => ({ key: wordKey(token), index }))
    .filter(({ key }) => key)
  const oldKeys = oldWords.map(({ key }) => key)
  const newKeys = tokens.map(wordKey)
  const previousSentenceTokens = tokensMatchSentence(previous.sentence, previous.tokens)
    ? tokenizeSentence(previous.sentence)
    : undefined
  const oldDisabled = new Set(previous.disabledTokens)
  const solutions = tokens.map(() => -1)
  const disabledTokens: number[] = []
  const keepWord = (oldIndex: number, newIndex: number) => {
    const { index } = oldWords[oldIndex]
    const oldToken = previous.tokens[index]
    // Keep legacy spellings such as a template word saved without its trailing punctuation.
    if (previousSentenceTokens && oldKeys[oldIndex] === newKeys[newIndex]
      && oldToken !== previousSentenceTokens[oldIndex]) {
      tokens[newIndex] = oldToken
    }
    solutions[newIndex] = previous.solutions[index] ?? -1
    if (oldDisabled.has(index)) disabledTokens.push(newIndex)
  }

  const sharedLength = Math.min(oldKeys.length, newKeys.length)
  let prefix = 0
  while (prefix < sharedLength && oldKeys[prefix] === newKeys[prefix]) prefix++

  let suffix = 0
  while (suffix < sharedLength && oldKeys.at(-1 - suffix) === newKeys.at(-1 - suffix)) {
    suffix++
  }

  // If the two anchors overlap at repeated words, keep the longer context.
  if (suffix > prefix) {
    prefix = Math.min(prefix, sharedLength - suffix)
  } else {
    suffix = Math.min(suffix, sharedLength - prefix)
  }
  const oldEnd = oldKeys.length - suffix
  const newEnd = newKeys.length - suffix
  for (let i = 0; i < prefix; i++) keepWord(i, i)

  // Align unchanged occurrences before treating equal-sized gaps as edits in place.
  const oldLength = oldEnd - prefix
  const newLength = newEnd - prefix
  if (oldLength > 0 && newLength > 0) {
    const lengths = Array.from({ length: oldLength + 1 }, () => new Uint32Array(newLength + 1))
    for (let i = oldLength - 1; i >= 0; i--) {
      for (let j = newLength - 1; j >= 0; j--) {
        lengths[i][j] = oldKeys[prefix + i] === newKeys[prefix + j]
          ? 1 + lengths[i + 1][j + 1]
          : Math.max(lengths[i + 1][j], lengths[i][j + 1])
      }
    }

    let i = 0
    let j = 0
    let oldGapStart = 0
    let newGapStart = 0
    const keepReplacements = (oldGapEnd: number, newGapEnd: number) => {
      const gapLength = oldGapEnd - oldGapStart
      if (!previousSentenceTokens || gapLength !== newGapEnd - newGapStart) return

      for (let offset = 0; offset < gapLength; offset++) {
        keepWord(prefix + oldGapStart + offset, prefix + newGapStart + offset)
      }
    }

    while (i < oldLength && j < newLength) {
      if (oldKeys[prefix + i] === newKeys[prefix + j]) {
        keepReplacements(i, j)
        keepWord(prefix + i, prefix + j)
        i++
        j++
        oldGapStart = i
        newGapStart = j
      } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
        i++
      } else {
        j++
      }
    }
    keepReplacements(oldLength, newLength)
  }

  for (let i = newEnd; i < tokens.length; i++) {
    keepWord(oldEnd + i - newEnd, i)
  }

  return {
    tokens,
    solutions,
    disabledTokens: disabledTokens.length === tokens.length ? [] : disabledTokens,
  }
}
