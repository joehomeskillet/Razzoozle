import {
  createElement,
  type ComponentProps,
  type ComponentPropsWithoutRef,
  type PropsWithChildren,
} from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import CreateUserDialog from "./CreateUserDialog"
import ResetPasswordDialog from "./ResetPasswordDialog"

const radixState = vi.hoisted(() => ({
  onOpenChange: undefined as ((open: boolean) => void) | undefined,
}))

vi.mock("@radix-ui/react-dialog", async () => {
  const React = await vi.importActual<typeof import("react")>("react")

  const Root = ({
    children,
    open,
    onOpenChange,
  }: PropsWithChildren<{
    open?: boolean
    onOpenChange?: (open: boolean) => void
  }>) => {
    radixState.onOpenChange = onOpenChange
    return open ? children : null
  }

  const Portal = ({ children }: PropsWithChildren) => children
  const Overlay = (props: ComponentPropsWithoutRef<"div">) =>
    React.createElement("div", { "data-radix-overlay": "", ...props })
  const Content = (props: ComponentPropsWithoutRef<"section">) =>
    React.createElement("section", { role: "dialog", ...props })
  const Title = (props: ComponentPropsWithoutRef<"h2">) =>
    React.createElement("h2", props)
  const Close = ({ children }: PropsWithChildren<{ asChild?: boolean }>) =>
    children

  return { Close, Content, Overlay, Portal, Root, Title }
})

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const noop = () => undefined

const createUserDefaults: ComponentProps<typeof CreateUserDialog> = {
  isOpen: true,
  onClose: noop,
  username: "alice",
  onUsernameChange: noop,
  password: "secret-passphrase",
  onPasswordChange: noop,
  role: "user",
  onRoleChange: noop,
  creating: false,
  copySourceId: null,
  onSubmit: noop,
}

const resetPasswordDefaults: ComponentProps<typeof ResetPasswordDialog> = {
  user: {
    id: 7,
    username: "alice",
    role: "user",
    active: true,
    created_at: "2026-08-01T00:00:00Z",
  },
  isOpen: true,
  onClose: noop,
  newPassword: "new-secret-passphrase",
  onPasswordChange: noop,
  resetting: false,
  onSubmit: noop,
}

const renderCreateUserDialog = (
  overrides: Partial<ComponentProps<typeof CreateUserDialog>> = {},
) =>
  renderToStaticMarkup(
    createElement(CreateUserDialog, { ...createUserDefaults, ...overrides }),
  )

const renderResetPasswordDialog = (
  overrides: Partial<ComponentProps<typeof ResetPasswordDialog>> = {},
) =>
  renderToStaticMarkup(
    createElement(ResetPasswordDialog, {
      ...resetPasswordDefaults,
      ...overrides,
    }),
  )

const expectOpaqueDialogChrome = (
  markup: string,
  titleId: string,
  iconClass: string,
) => {
  const dialogTag = /<section[^>]*role="dialog"[^>]*>/.exec(markup)?.[0]
  const overlayTag = /<div[^>]*data-radix-overlay=""[^>]*>/.exec(markup)?.[0]

  expect(dialogTag).toBeDefined()
  expect(dialogTag).toContain(`aria-labelledby="${titleId}"`)
  expect(dialogTag).toContain("bg-surface")
  expect(overlayTag).toContain("bg-overlay")
  expect(markup).not.toContain("backdrop-blur")
  expect(markup).toContain(`id="${titleId}"`)
  // Kein Titelsymbol: es sagt nichts, was der Titel nicht sagt.
  expect(markup).not.toContain(iconClass)
  expect(markup).toContain('aria-label="common:close"')
}

describe("manager user dialog chrome", () => {
  it("renders Create User on the shared opaque surface", () => {
    const markup = renderCreateUserDialog()

    expectOpaqueDialogChrome(
      markup,
      "create-user-dialog-title",
      "lucide-user-plus",
    )
    expect(markup).toContain("manager:users.createTitle")
  })

  it("renders Reset Password on the shared opaque surface", () => {
    const markup = renderResetPasswordDialog()

    expectOpaqueDialogChrome(
      markup,
      "reset-user-password-dialog-title",
      "lucide-key",
    )
    expect(markup).toContain("manager:users.resetPasswordTitle")
    expect(markup).toContain(">alice<")
  })

  it("Anlegen: Stufe M, Name und Passwort nebeneinander, Knöpfe in der Fusszeile", () => {
    const markup = renderCreateUserDialog()
    const dialogTag = /<section[^>]*role="dialog"[^>]*>/.exec(markup)?.[0]

    expect(dialogTag).toContain("dialog-sized dialog-m")
    expect(markup).toMatch(
      /<div class="grid gap-4 sm:grid-cols-2"><div><label[^>]*for="create-user-username"[\s\S]*?<\/div><div><label[^>]*for="create-user-password"/,
    )
    const formId = /<form[^>]*id="([^"]+)"/.exec(markup)?.[1]
    expect(formId).toBeDefined()
    // Ausserhalb des Formulars stehend, muss "Anlegen" es trotzdem absenden.
    expect(markup.indexOf("</form>")).toBeLessThan(markup.indexOf('type="submit"'))
    expect(markup).toMatch(new RegExp(`<button[^>]*type="submit"[^>]*form="${formId}"`))
  })

  it("keeps Create User labels, autocomplete, role options and form actions", () => {
    const markup = renderCreateUserDialog()

    expect(markup).toContain('for="create-user-username"')
    expect(markup).toContain('id="create-user-username"')
    expect(markup).toContain('autoComplete="username"')
    expect(markup).toContain('for="create-user-password"')
    expect(markup).toContain('id="create-user-password"')
    expect(markup).toContain('autoComplete="new-password"')
    expect(markup).toContain('for="create-user-role"')
    expect(markup).toContain('id="create-user-role"')
    expect(markup).toContain('<option value="user"')
    expect(markup).toContain('<option value="lehrkraft"')
    expect(markup).toContain('<option value="admin"')
    expect(markup).toMatch(/<button[^>]*type="button"/)
    expect(markup).toMatch(/<button[^>]*type="submit"/)
  })

  it("keeps Reset Password labelled, autocomplete-safe and disabled without input", () => {
    const markup = renderResetPasswordDialog({ newPassword: "" })

    expect(markup).toContain('for="reset-user-password"')
    expect(markup).toContain('id="reset-user-password"')
    expect(markup).toContain('autoComplete="new-password"')
    expect(markup).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/)
  })

  it("enforces minLength=6 on create and reset password inputs", () => {
    const createMarkup = renderCreateUserDialog()
    const resetMarkup = renderResetPasswordDialog()

    expect(createMarkup).toMatch(
      /<input[^>]*id="create-user-password"[^>]*minLength="6"/i,
    )
    expect(resetMarkup).toMatch(
      /<input[^>]*id="reset-user-password"[^>]*minLength="6"/i,
    )
  })

  it.each([
    ["Create User", renderCreateUserDialog],
    ["Reset Password", renderResetPasswordDialog],
  ] as const)("forwards Radix dismissal for %s", (_, renderDialog) => {
    const onClose = vi.fn()
    renderDialog({ onClose })

    radixState.onOpenChange?.(true)
    expect(onClose).not.toHaveBeenCalled()

    radixState.onOpenChange?.(false)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it("does not render Reset Password without a selected user", () => {
    expect(renderResetPasswordDialog({ user: null })).toBe("")
  })
})
