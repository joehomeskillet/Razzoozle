import { hashSeed } from "@razzoozle/common/utils/seededShuffle"
import { QUIZ_MOTIFS, readQuizCover } from "@razzoozle/common/validators/quizz"

// Vite emits separate SVGs. Only the images actually shown are requested.
const files = import.meta.glob<string>("../../../assets/rz/cover/*.svg", { eager: true, import: "default" })

export const suggestedCover = (id: string) => QUIZ_MOTIFS[hashSeed(id) % QUIZ_MOTIFS.length]!

/** For lists that know a quiz by its title only. The picture must not change once more is known. */
export function titleCoverUrl(title: string, quizzes: readonly { id: string; subject: string; cover?: string }[]) {
  const matches = quizzes.filter(({ subject }) => subject === title)
  // Several quizzes with this title: nothing says which one it was, so the title alone decides.
  const quiz = matches.length === 1 ? matches[0] : undefined
  return quizCoverUrl(quiz?.id ?? title, quiz?.cover)
}

export function quizCoverUrl(id: string, cover?: string): string {
  const chosen = readQuizCover.safeParse(cover).data ?? suggestedCover(id)
  if (!chosen.startsWith("rz:")) return chosen
  return files[`../../../assets/rz/cover/rz-cover-${chosen.slice(3)}.svg`]
}
