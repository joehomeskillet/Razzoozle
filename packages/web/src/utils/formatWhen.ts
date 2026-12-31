const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

/** A date-only ISO value is UTC midnight; keep that calendar day in the local zone. */
function parseWhen(iso: string | number): Date | null {
  const day = typeof iso === "string" ? DATE_ONLY.exec(iso) : null
  const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

function sameDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate()
}

function sameYearLabel(date: Date, locale: string): string {
  const formatted = new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date)
  // de writes "Mo., 21. Dez."; the console shows "Mo, 21. Dez."
  if (locale.toLowerCase().startsWith("de")) return formatted.replace(/^([^,]+)\./u, "$1")
  return formatted
}

/** heute, gestern, a short day in the same year, otherwise a numeric date. Calendar days are local. */
export function formatDay(iso: string | number, locale: string, now?: Date): string {
  const date = parseWhen(iso)
  if (!date) return ""
  const today = now ?? new Date()
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" })
  if (sameDay(date, today)) return relative.format(0, "day")
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (sameDay(date, yesterday)) return relative.format(-1, "day")
  if (date.getFullYear() === today.getFullYear()) return sameYearLabel(date, locale)
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date)
}

/** Day and time in full, or short for rows with little room. */
export function formatMoment(iso: string | number, locale: string, length: "long" | "short" = "long"): string {
  const date = parseWhen(iso)
  if (!date) return ""
  const day = new Intl.DateTimeFormat(locale, {
    weekday: length === "long" ? "long" : undefined,
    day: "numeric",
    month: length,
    year: "numeric",
  }).format(date)
  const time = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
  return `${day}, ${time}`
}
