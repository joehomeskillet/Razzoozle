export const AVATAR_STYLES = ["bottts", "thumbs", "fun", "people"] as const

export type AvatarStyle = (typeof AVATAR_STYLES)[number]
