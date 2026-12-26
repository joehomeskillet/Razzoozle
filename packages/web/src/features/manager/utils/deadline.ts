const twoDigits = (value: number) => String(value).padStart(2, "0")

/** Values for the native date and time inputs, in the device's time zone. */
export const deadlineFields = (timestamp: number) => {
  const local = new Date(timestamp)
  const year = String(local.getFullYear()).padStart(4, "0")
  return {
    date: `${year}-${twoDigits(local.getMonth() + 1)}-${twoDigits(local.getDate())}`,
    time: `${twoDigits(local.getHours())}:${twoDigits(local.getMinutes())}`,
  }
}

/** Epoch milliseconds, or null for invalid input or a local time in a DST gap. */
export const parseDeadline = (date: string, time: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000") || !/^\d{2}:\d{2}$/.test(time)) {
    return null
  }

  // Date chooses the earlier instant in a repeated local hour. The round trip
  // rejects calendar overflows and times that Date shifts across a DST gap.
  const timestamp = new Date(`${date}T${time}:00`).getTime()
  const local = deadlineFields(timestamp)
  return local.date === date && local.time === time ? timestamp : null
}

export const defaultDeadline = (now = new Date()) => {
  const deadline = new Date(now.getTime())
  deadline.setDate(deadline.getDate() + 7)
  deadline.setHours(18, 0, 0, 0)
  return deadlineFields(deadline.getTime())
}

export const formatDeadline = (timestamp: number, locale: string) =>
  new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp)
