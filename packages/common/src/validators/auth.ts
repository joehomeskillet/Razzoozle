import z from "zod"

/** Unicode scalar values. Same count as Rust `str::chars().count()`, not UTF-16. */
export function playerNameScalarLength(value: string): number {
  let count = 0
  for (const _ of value) count += 1
  return count
}

export const usernameValidator = z
  .string()
  .trim()
  .max(20, "errors:auth.usernameTooLong")
  .refine(
    (value) => playerNameScalarLength(value) >= 2,
    "errors:auth.usernameTooShort",
  )

export const inviteCodeValidator = z
  .string()
  .length(6, "errors:auth.invalidInviteCode")
