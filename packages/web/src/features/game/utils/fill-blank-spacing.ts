// Teachers type the parts around a blank without edge spaces. A space goes in,
// except where a bracket, quote or punctuation mark belongs to the word.
const OPENS_WORD = /(?:[([{'’„]|(?:^|\s)["“«‘])$/
const CLOSES_WORD = /^(?:[.,;:!?…)\]}、。，！？；：'’»]|["“”](?!\p{L}))/u

export const fillBlankSpace = (segment: string | undefined, side: "before" | "after"): string =>
  (side === "before" ? OPENS_WORD : CLOSES_WORD).test(segment ?? "") ? "" : " "

export function formatFillBlankSentence(segments: string[], answers: (string | undefined)[]): string {
  let sentence = ""
  let afterAnswer = false
  for (const [index, segment] of segments.entries()) {
    if (afterAnswer && segment && !/^\s/.test(segment)) sentence += fillBlankSpace(segment, "after")
    sentence += segment

    const answer = answers[index]?.trim() ?? ""
    if (answer && sentence && !/\s$/.test(sentence)) sentence += fillBlankSpace(segment, "before")
    sentence += answer
    afterAnswer = answer !== ""
  }
  return sentence
}
