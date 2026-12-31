// MediaUsageEntry.ts — Tracks where a media item is used in quizzes
// Part of MediaMeta.usage field (populated server-side)

export type MediaUsageEntry = {
  // Absent for a quiz. A newer server may send kinds this client does not know.
  kind?:
    | "cover"
    | "assignment"
    | "result"
    | "catalog"
    | "submission"
    | "design"
    | "revision"
    | "template"
    | "restricted"
  quizId: string
  quizTitle: string
  questionIndex: number
  questionLabel: string
}
