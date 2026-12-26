export interface LabelColor {
  slug: string
  label: string
  dot: string
  bg: string
}

export const LABEL_PALETTE: LabelColor[] = [
  { slug: "red", label: "Rot", dot: "bg-label-red", bg: "bg-label-red-bg" },
  { slug: "blue", label: "Blau", dot: "bg-label-blue", bg: "bg-label-blue-bg" },
  { slug: "green", label: "Grün", dot: "bg-label-green", bg: "bg-label-green-bg" },
  { slug: "yellow", label: "Gelb", dot: "bg-label-yellow", bg: "bg-label-yellow-bg" },
  { slug: "purple", label: "Violett", dot: "bg-label-purple", bg: "bg-label-purple-bg" },
  { slug: "pink", label: "Rosa", dot: "bg-label-pink", bg: "bg-label-pink-bg" },
  { slug: "indigo", label: "Indigo", dot: "bg-label-indigo", bg: "bg-label-indigo-bg" },
  { slug: "gray", label: "Grau", dot: "bg-label-gray", bg: "bg-label-gray-bg" },
]

export function getLabelColor(slug: string): LabelColor {
  return LABEL_PALETTE.find(c => c.slug === slug) || LABEL_PALETTE[LABEL_PALETTE.length - 1]
}
