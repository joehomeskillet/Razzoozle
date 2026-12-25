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
  tokens: readonly string[]
  solutions: readonly number[]
  disabledTokens: readonly number[]
}

export const reconcileWortartenTokens = (previous: WordList, sentence: string) => {
  const tokens = tokenizeSentence(sentence)
  const oldKeys = previous.tokens.map(wordKey)
  const newKeys = tokens.map(wordKey)
  const oldDisabled = new Set(previous.disabledTokens)
  const solutions = tokens.map(() => 0)
  const disabledTokens: number[] = []
  const keepWord = (oldIndex: number, newIndex: number) => {
    tokens[newIndex] = previous.tokens[oldIndex]
    solutions[newIndex] = previous.solutions[oldIndex] ?? 0
    if (oldDisabled.has(oldIndex)) disabledTokens.push(newIndex)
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

  // Align the changed span by longest common subsequence, consuming each
  // occurrence once and leaving genuinely new words active at solution 0.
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
    while (i < oldLength && j < newLength) {
      if (oldKeys[prefix + i] === newKeys[prefix + j]) {
        keepWord(prefix + i, prefix + j)
        i++
        j++
      } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
        i++
      } else {
        j++
      }
    }
  }

  for (let i = newEnd; i < tokens.length; i++) {
    keepWord(oldEnd + i - newEnd, i)
  }

  return { tokens, solutions, disabledTokens }
}
