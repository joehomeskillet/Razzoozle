import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import ConfigUsers from "../ConfigUsers"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))


vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (selector: (state: { username: string }) => unknown) =>
    selector({ username: "admin" }),
}))

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/users/userManagementApi",
  () => ({
    bulkUserActionApi: vi.fn(),
    createUserApi: vi.fn(),
    deleteUserApi: vi.fn(),
    fetchUsers: vi.fn(async () => []),
    parseErrorMessage: vi.fn(),
    resetUserPasswordApi: vi.fn(),
    toggleUserActiveApi: vi.fn(),
  }),
)

vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: () => null,
}))
vi.mock("../users/UserFilterPanel", () => ({ default: () => null }))
vi.mock("../users/UserManagementList", () => ({ default: () => null }))
vi.mock("../users/CreateUserDialog", () => ({ default: () => null }))
vi.mock("../users/ResetPasswordDialog", () => ({ default: () => null }))
vi.mock("@razzoozle/web/features/manager/hooks/useEntitySelection", () => ({
  useEntitySelection: () => ({
    selected: new Set<number>(),
    selectionActive: false,
    allSelected: false,
    someSelected: false,
    clear: vi.fn(),
    toggleAll: vi.fn(),
  }),
}))

vi.mock("react-hot-toast", () => ({
  default: { error: vi.fn(), success: vi.fn() },
}))

const render = (node: ReactNode) => renderToStaticMarkup(node)

describe("ConfigUsers page header", () => {
  it("keeps a single labelled create button beside the heading, with no action dock", () => {
    const html = render(<ConfigUsers />)
    expect(html.match(/data-testid="users-create-btn"/g)).toHaveLength(1)
    expect(html).toContain('id="users-heading"')
    expect(html).toContain("manager:users.create")
    expect(html).toContain("bg-brand-primary")
    expect(html).not.toContain("action-footer-compact")
    expect(html.match(/<button/g)).toHaveLength(1)
  })
})
