export type NoticeId =
  | "late" | "otherTab" | "kicked" | "ended" | "gone" | "paused"
  | "full" | "locked" | "notFound" | "crash"

// Shown when the common namespace has not loaded. Same sentences as de/common.json.
export const publicNoticeText = {
  notFound: {
    lead: "Diese Seite gibt es",
    word: "nicht.",
    description: "Der Link ist alt oder falsch abgetippt.",
    action: "PIN eingeben",
  },
  crash: {
    lead: "Hier ist etwas",
    word: "schiefgegangen.",
    description: "Lade die Seite neu. Deine Punkte bleiben.",
    action: "Neu laden",
  },
} as const

export const noticeActions: Partial<Record<NoticeId, string>> = {
  otherTab: "game:phone.notices.actions.resume",
  kicked: "game:phone.notices.actions.newPin",
  ended: "game:phone.notices.actions.newPin",
  gone: "game:phone.notices.actions.newPin",
  full: "game:phone.notices.actions.retry",
  locked: "game:phone.notices.actions.retry",
  notFound: "common:phone.notices.actions.pin",
  crash: "common:phone.notices.actions.reload",
}
