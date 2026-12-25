// Teachers type the parts around a blank without edge spaces. A space goes in,
// except where a bracket, quote or punctuation mark belongs to the word.
const OPENS_WORD = /(?:[([{'’„]|(?:^|\s)["“«‘])$/
const CLOSES_WORD = /^(?:[.,;:!?…)\]}、。，！？；：'’»]|["“”](?!\p{L}))/u

export const fillBlankSpace = (segment: string | undefined, side: "before" | "after"): string =>
  (side === "before" ? OPENS_WORD : CLOSES_WORD).test(segment ?? "") ? "" : " "
