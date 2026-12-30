import { wordMatcher } from "@razzoozle/web/utils/searchWords"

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

/**
 * The file name to show: without the UUID that uploads from the quiz editor carry in front
 * (useMediaGeneration.ts), the short upload ID and the extension.
 */
export const mediaDisplayName = (filename: string): string =>
  filename
    .replace(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}-(?=.)/i, "")
    // shortcut: numerals can be dates or upload IDs, strip them only when provenance is available.
    // No lookbehind on iOS 16.0.
    .replace(/^(.+?)(?:-(?=[\da-f]*[a-f])[\da-f]{8})?\.[a-z\d]+$/i, "$1")

type MediaSearchItem = { filename: string; category: string }

/** Match every search word against the displayed name, the full file name and the category. */
export const mediaSearchFilter = (query: string): ((item: MediaSearchItem) => boolean) => {
  const matches = wordMatcher(query)
  if (!matches) return () => true
  return ({ filename, category }) => matches(mediaDisplayName(filename), filename, category)
}
