export const splitGraphemes = (value: string): string[] => {
  if (typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" })
    return Array.from(segmenter.segment(value), (segment) => segment.segment)
  }
  // shortcut: the PIN catalog uses single code points with optional VS16, expand if it adds other sequences
  return value.match(/[\s\S]\uFE0F?/gu) ?? []
}
