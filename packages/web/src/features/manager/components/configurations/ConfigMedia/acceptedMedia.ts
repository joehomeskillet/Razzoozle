/** Formats that infer_type_and_validate_mime in rust/server accepts. */
const MANAGER_MEDIA_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/ogg",
]

export const MANAGER_MEDIA_ACCEPT = MANAGER_MEDIA_MIME_TYPES.join(",")

export const isAcceptedManagerMedia = (mime: string): boolean =>
  MANAGER_MEDIA_MIME_TYPES.includes(mime)

/** The file name to show: uploads from the quiz editor carry a UUID in front (useMediaGeneration.ts). */
export const mediaDisplayName = (filename: string): string =>
  filename.replace(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}-(?=.)/i, "")
