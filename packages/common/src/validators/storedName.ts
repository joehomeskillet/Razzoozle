/** Trims like Rust's str::trim(): NEL is whitespace, BOM is not. */
export const trimWhiteSpace = (value: string): string =>
  value.match(/\P{White_Space}(?:.*\P{White_Space})?/su)?.[0] ?? ""

/** Issues for a trimmed name in a VARCHAR(100) column. */
export function storedNameIssues(name: string): string[] {
  const issues: string[] = []
  if (name.length === 0) issues.push("game:usernameRequired")
  if ([...name].length > 100) issues.push("errors:auth.nameTooLong")
  // PostgreSQL text cannot hold U+0000.
  if (name.includes("\0")) issues.push("errors:auth.nameInvalidCharacter")
  return issues
}
