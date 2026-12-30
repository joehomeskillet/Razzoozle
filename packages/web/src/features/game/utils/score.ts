/**
 * Written answers, the most frequent first. Names decide between equal counts, in
 * one fixed order: the host and the beamer receive the same answers in any order
 * and may run in different languages.
 */
export const rankTextResponses = (
  textResponses: Record<string, number> | undefined,
): [text: string, count: number][] =>
  Object.entries(textResponses ?? {}).sort(
    ([textA, a], [textB, b]) => b - a || textA.localeCompare(textB, "de"),
  )

export const calculatePercentages = (
  objectResponses: Record<string, number>,
): Record<string, string> => {
  const keys = Object.keys(objectResponses)
  const values = Object.values(objectResponses)

  if (!values.length) {
    return {}
  }

  const totalSum = values.reduce(
    (accumulator, currentValue) => accumulator + currentValue,
    0,
  )

  const result: Record<string, string> = {}

  keys.forEach((key) => {
    result[key] = `${((objectResponses[key] / totalSum) * 100).toFixed()}%`
  })

  return result
}
