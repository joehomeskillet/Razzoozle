// Display only. Swiss German uses an apostrophe for groups and keeps the quiz's decimal comma.
function numberFormat(language: string | undefined, groupFrom: number) {
  const german = language?.startsWith("de")
  const locale = german ? "de-CH" : language
  const grouped = new Intl.NumberFormat(locale, { maximumFractionDigits: 20 })
  const plain = new Intl.NumberFormat(locale, { maximumFractionDigits: 20, useGrouping: false })
  return (value: number) => {
    const text = (Math.abs(value) >= groupFrom ? grouped : plain).format(value)
    return german ? text.replaceAll("'", "’").replace(".", ",") : text
  }
}

/** Points, ranks and counts: always grouped. */
export const gameNumberFormat = (language?: string) => numberFormat(language, 0)

/** Values of a question are grouped from 10’000 on, so the year 1291 stays 1291. */
export const gameValueFormat = (language?: string) => numberFormat(language, 10_000)

/** Older games send the solution as text, sometimes followed by a unit. */
export function formatGameSolution(answer: number | string, format: (value: number) => string) {
  if (typeof answer === "number") return format(answer)
  const [value, ...unit] = answer.split(" ")
  const number = Number(value)
  return value && Number.isFinite(number) ? [format(number), ...unit].join(" ") : answer
}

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
