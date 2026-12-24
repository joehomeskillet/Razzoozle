/** MIME types rust/server media validate actually accepts (image + audio). */
export const MANAGER_MEDIA_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/ogg",
] as const

export const MANAGER_MEDIA_ACCEPT = MANAGER_MEDIA_MIME_TYPES.join(",")

export function isAcceptedManagerMedia(mime: string): boolean {
  return (MANAGER_MEDIA_MIME_TYPES as readonly string[]).includes(mime)
}
