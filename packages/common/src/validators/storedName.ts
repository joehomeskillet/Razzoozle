/** Trims like Rust's str::trim(): NEL is whitespace, BOM is not. */
export const trimWhiteSpace = (value: string): string =>
  (/\P{White_Space}(?:.*\P{White_Space})?/su.exec(value))?.[0] ?? ""

export const USERNAME_MIN_LENGTH = 2
export const USERNAME_MAX_LENGTH = 20

/** Count Unicode scalars like Rust's str::chars().count(). */
export function playerNameScalarLength(value: string): number {
  let count = 0
  for (const _ of value) count += 1
  return count
}

/** Issues for a trimmed name in a VARCHAR(100) column. */
export function storedNameIssues(name: string): string[] {
  const issues: string[] = []
  const length = playerNameScalarLength(name)
  if (length === 0) issues.push("game:usernameRequired")
  else if (length < USERNAME_MIN_LENGTH) issues.push("errors:auth.usernameTooShort")
  else if (length > 100) issues.push("errors:auth.nameTooLong")
  // PostgreSQL text cannot hold U+0000.
  if (name.includes("\0")) issues.push("errors:auth.nameInvalidCharacter")
  return issues
}
