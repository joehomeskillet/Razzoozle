import z from "zod"

/** Trims like Rust's str::trim(): NEL is whitespace, BOM is not. */
export const trimWhiteSpace = (value: string): string =>
  value.match(/\P{White_Space}(?:.*\P{White_Space})?/su)?.[0] ?? ""

/** Name in a VARCHAR(100) column. Mirrors http/submit.rs and http/solo.rs. */
export const storedNameValidator = z
  .string()
  .overwrite(trimWhiteSpace)
  .min(1, "game:usernameRequired")
  .refine((name) => [...name].length <= 100, "errors:auth.nameTooLong")
  // PostgreSQL text cannot hold U+0000.
  .refine((name) => !name.includes("\0"), "errors:auth.nameInvalidCharacter")

export const inviteCodeValidator = z
  .string()
  .length(6, "errors:auth.invalidInviteCode")
