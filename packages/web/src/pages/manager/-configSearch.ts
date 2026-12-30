export interface ConsoleSearch {
  again?: string
  ended?: string
  result?: string
  person?: string
  view?: "personen"
}

export function validateConsoleSearch(input: Record<string, unknown>): ConsoleSearch {
  const search: ConsoleSearch = {}
  for (const key of ["again", "ended", "result", "person"] as const) {
    const value = input[key]
    if (typeof value === "string") search[key] = value
    else if (typeof value === "number" && Number.isFinite(value)) search[key] = String(value)
  }
  if (input.view === "personen") search.view = input.view
  return search
}
