import z from "zod"
import {
  playerNameScalarLength,
  storedNameIssues,
  trimWhiteSpace,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from "./storedName"

export const usernameValidator = z
  .string()
  .overwrite(trimWhiteSpace)
  .refine(
    (value) => playerNameScalarLength(value) >= USERNAME_MIN_LENGTH,
    "errors:auth.usernameTooShort",
  )
  .refine(
    (value) => playerNameScalarLength(value) <= USERNAME_MAX_LENGTH,
    "errors:auth.usernameTooLong",
  )

export { trimWhiteSpace } from "./storedName"

/** Name in a VARCHAR(100) column. Mirrors http/submit.rs and http/solo.rs. */
export const storedNameValidator = z
  .string()
  .overwrite(trimWhiteSpace)
  .superRefine((name, context) => {
    for (const message of storedNameIssues(name)) {
      context.addIssue({ code: "custom", message })
    }
  })

export const inviteCodeValidator = z
  .string()
  .length(6, "errors:auth.invalidInviteCode")

export const PASSWORD_MIN_LENGTH = 6

export const hasMinPasswordLength = (password: string): boolean =>
  playerNameScalarLength(password) >= PASSWORD_MIN_LENGTH
