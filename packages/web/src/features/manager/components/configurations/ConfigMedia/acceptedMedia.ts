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

/** Fold case, umlauts/diacritics, ß, hyphens and underscores to match uploaded filenames. */
const normalizeMediaSearch = (value: string): string =>
  value
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-_\s]+/g, " ")
    .trim()

/** Match every normalized search word against the displayed filename and category. */
export const mediaSearchFilter = (query: string) => {
  const normalizedQuery = normalizeMediaSearch(query)
  if (!normalizedQuery) return () => true
  const words = normalizedQuery.split(" ")
  return ({ filename, category }: { filename: string; category: string }) => {
    const haystack = `${normalizeMediaSearch(mediaDisplayName(filename))} ${normalizeMediaSearch(category)}`
    return words.every((word) => haystack.includes(word))
  }
}
