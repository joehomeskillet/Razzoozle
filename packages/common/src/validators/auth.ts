import z from "zod"
import { storedNameIssues, trimWhiteSpace } from "./storedName"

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
