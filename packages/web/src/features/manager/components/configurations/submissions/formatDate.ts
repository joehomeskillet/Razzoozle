export const formatDate = (iso: string, locale?: string) => {
  const d = new Date(iso)

  return `${d.toLocaleDateString(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })} · ${d.toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  })}`
}
