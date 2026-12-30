import { act, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import ConfigUsers from "./ConfigUsers"
import { mount, resetHarness, toast } from "./testHarness"
import type { ManagedUser } from "./users/userManagementApi"

const admin: ManagedUser = {
  id: 1,
  username: "admin",
  role: "admin",
  active: true,
  created_at: "2026-01-01T00:00:00Z",
}

const mocks = vi.hoisted(() => ({
  t: (key: string, options?: { count?: number }) =>
    options?.count === undefined ? key : `${key}=${options.count}`,
  fetchUsers: vi.fn(async (): Promise<ManagedUser[]> => []),
  bulkUserActionApi: vi.fn(),
  buttons: new Map<string, (() => void) | undefined>(),
  confirmBulk: undefined as (() => Promise<void>) | undefined,
  confirmLabel: undefined as string | undefined,
  confirmVariant: undefined as string | undefined,
  selection: undefined as
    | { toggle: (id: number) => void; selected: Set<number> }
    | undefined,
  listed: 0,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t }),
}))
vi.mock("react-hot-toast", async () => ({
  default: (await import("./testHarness")).toast,
}))
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (selector: (state: { username: string }) => unknown) =>
    selector({ username: "admin" }),
}))
vi.mock("./users/userManagementApi", () => ({
  bulkUserActionApi: mocks.bulkUserActionApi,
  createUserApi: vi.fn(),
  deleteUserApi: vi.fn(),
  fetchUsers: mocks.fetchUsers,
  resetUserPasswordApi: vi.fn(),
  toggleUserActiveApi: vi.fn(),
}))
vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: {
    open?: boolean
    title?: string
    confirmLabel?: string
    confirmVariant?: "primary" | "danger"
    onConfirm?: () => Promise<void>
  }) => {
    if (String(props.title ?? "").startsWith("manager:users.bulkConfirm")) {
      mocks.confirmBulk = props.onConfirm
      if (props.open) {
        mocks.confirmLabel = props.confirmLabel
        mocks.confirmVariant = props.confirmVariant ?? "danger"
      }
    }
    return null
  },
}))
vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => {
    if (typeof children === "string") mocks.buttons.set(children, onClick)
    return <button type="button">{children}</button>
  },
}))
vi.mock("@razzoozle/web/components/manager/BulkActionToolbar", () => ({
  default: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/manager/SelectAllControl", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/ui", () => ({ ActionFooterCompact: () => null }))
vi.mock("./users/UserFilterPanel", () => ({ default: () => null }))
vi.mock("./users/CreateUserDialog", () => ({ default: () => null }))
vi.mock("./users/ResetPasswordDialog", () => ({ default: () => null }))
vi.mock("./users/UserManagementList", () => ({
  default: (props: {
    filteredUsers: ManagedUser[]
    selection: { toggle: (id: number) => void; selected: Set<number> }
  }) => {
    mocks.listed = props.filteredUsers.length
    mocks.selection = props.selection
    return null
  },
}))

beforeEach(() => {
  mocks.buttons.clear()
  mocks.confirmBulk = undefined
  mocks.confirmLabel = undefined
  mocks.confirmVariant = undefined
  mocks.selection = undefined
  mocks.listed = 0
  mocks.fetchUsers.mockReset()
  mocks.fetchUsers.mockResolvedValue([admin])
  mocks.bulkUserActionApi.mockReset()
  mocks.bulkUserActionApi.mockResolvedValue({
    succeeded: [],
    skipped: [{ id: 1, reason: "self" }],
    failed: [],
  })
})

afterEach(resetHarness)

it("keeps a skipped account selected and does not report success", async () => {
  await mount(<ConfigUsers />)
  await act(async () => {
    await mocks.fetchUsers.mock.results[0]?.value
  })
  expect(mocks.listed).toBe(1)

  await act(async () => mocks.selection?.toggle(1))
  expect(mocks.selection?.selected.has(1)).toBe(true)

  await act(async () => mocks.buttons.get("manager:bulk.deleteSelected")?.())
  await act(async () => {
    await mocks.confirmBulk?.()
  })

  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalled()
  expect(mocks.selection?.selected.has(1)).toBe(true)
})

it("labels the activate dialog with primary Aktivieren and the deactivate dialog with Deaktivieren", async () => {
  await mount(<ConfigUsers />)
  await act(async () => {
    await mocks.fetchUsers.mock.results[0]?.value
  })
  await act(async () => mocks.selection?.toggle(1))

  await act(async () => mocks.buttons.get("manager:bulk.activate")?.())
  expect(mocks.confirmLabel).toBe("manager:bulk.activate")
  expect(mocks.confirmVariant).toBe("primary")

  await act(async () => mocks.buttons.get("manager:bulk.deactivate")?.())
  expect(mocks.confirmLabel).toBe("manager:bulk.deactivate")
  expect(mocks.confirmVariant).toBe("danger")
})
