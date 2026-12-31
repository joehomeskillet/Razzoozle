import { act, type ReactNode } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import ConfigUsers from "./ConfigUsers"
import { mount, resetHarness, toast } from "./testHarness"
import type { ManagedUser } from "./users/userManagementApi"
import type { FocusTriggerEvent } from "@razzoozle/web/features/manager/hooks/useDeleteFocus"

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
  toggleUserActiveApi: vi.fn<() => Promise<Response>>(),
  bulkUserActionApi: vi.fn(),
  buttons: new Map<string, (() => void) | undefined>(),
  confirmBulk: undefined as (() => Promise<void>) | undefined,
  confirmLabel: undefined as string | undefined,
  confirmVariant: undefined as string | undefined,
  selection: undefined as
    | { toggle: (id: number) => void; selected: Set<number> }
    | undefined,
  listed: 0,
  toggleActive: (_user: ManagedUser, _event?: FocusTriggerEvent): void => {},
  search: (_value: string) => {},
  title: "",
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
  toggleUserActiveApi: mocks.toggleUserActiveApi,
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
        mocks.title = props.title ?? ""
        mocks.confirmLabel = props.confirmLabel
        mocks.confirmVariant = props.confirmVariant ?? "danger"
      }
    }
    return null
  },
}))
vi.mock("@razzoozle/web/components/Button", () => ({
  default: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => {
    const label = Array.isArray(children) ? children.at(-1) : children
    if (typeof label === "string") mocks.buttons.set(label, onClick)
    return <button type="button">{children}</button>
  },
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({ default: () => null }))
vi.mock("@razzoozle/web/components/ui", () => ({ ActionFooterCompact: () => null }))
vi.mock("./users/UserFilterPanel", () => ({
  default: (props: { onSearchChange: (value: string) => void }) => {
    mocks.search = props.onSearchChange
    return null
  },
}))
vi.mock("./users/CreateUserDialog", () => ({ default: () => null }))
vi.mock("./users/ResetPasswordDialog", () => ({ default: () => null }))
vi.mock("./users/UserManagementList", () => ({
  default: (props: {
    filteredUsers: ManagedUser[]
    children: ReactNode
    selection: { toggle: (id: number) => void; selected: Set<number> }
    onToggleActive: (user: ManagedUser, event?: FocusTriggerEvent) => void
  }) => {
    mocks.listed = props.filteredUsers.length
    mocks.selection = props.selection
    mocks.toggleActive = props.onToggleActive
    return props.children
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
  mocks.fetchUsers.mockResolvedValue([admin, { ...admin, id: 2, username: "ben" }])
  mocks.toggleUserActiveApi.mockReset()
  mocks.bulkUserActionApi.mockReset()
  mocks.bulkUserActionApi.mockResolvedValue({
    succeeded: [],
    skipped: [{ id: 2, reason: "last_admin" }],
    failed: [],
  })
})

afterEach(resetHarness)

it("moves focus to the user list only after a successful status change", async () => {
  const user = { ...admin, id: 2, username: "ben" }
  mocks.fetchUsers.mockResolvedValue([admin, user])
  await mount(<ConfigUsers />)
  const focus = vi.fn()
  const trigger = document.createElement("button")
  Object.assign(document, { activeElement: trigger })
  Object.assign(document, { getElementById: (id: string) => id === "users-heading" ? { focus } : null })

  let reply!: (response: Response) => void
  mocks.toggleUserActiveApi.mockReturnValueOnce(new Promise((resolve) => { reply = resolve }))
  await act(async () => { mocks.toggleActive(user, { currentTarget: trigger }) })
  expect(focus).not.toHaveBeenCalled()
  await act(async () => reply(new Response(null, { status: 409 })))
  expect(focus).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalledExactlyOnceWith("manager:users.toggleFailed")
  expect(mocks.fetchUsers).toHaveBeenCalledOnce()

  mocks.toggleUserActiveApi.mockResolvedValueOnce(new Response(null, { status: 204 }))
  await act(async () => mocks.toggleActive(user, { currentTarget: trigger }))
  expect(focus).toHaveBeenCalledOnce()
  expect(focus.mock.invocationCallOrder[0]).toBeLessThan(mocks.fetchUsers.mock.invocationCallOrder[1])
})

it("keeps focus in the search field while a status change finishes", async () => {
  const user = { ...admin, id: 2, username: "ben" }
  mocks.fetchUsers.mockResolvedValue([admin, user])
  await mount(<ConfigUsers />)
  const trigger = document.createElement("button")
  const search = document.createElement("input")
  Object.assign(document, {
    activeElement: trigger,
    getElementById: () => ({ focus: () => Object.assign(document, { activeElement: null }) }),
  })

  let reply!: (response: Response) => void
  mocks.toggleUserActiveApi.mockReturnValueOnce(new Promise((resolve) => { reply = resolve }))
  await act(async () => { mocks.toggleActive(user, { currentTarget: trigger }) })
  Object.assign(document, { activeElement: search })
  await act(async () => mocks.search("ben"))
  await act(async () => reply(new Response(null, { status: 204 })))

  expect(mocks.fetchUsers).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(search)
})

it("finds an account by its words in any order and without accents", async () => {
  mocks.fetchUsers.mockResolvedValue([admin, { ...admin, id: 2, username: "zoé.müller" }])
  await mount(<ConfigUsers />)
  await act(async () => mocks.search("muller zoe "))
  expect(mocks.listed).toBe(1)
  await act(async () => mocks.search(" "))
  expect(mocks.listed).toBe(2)
})

it("keeps a skipped account selected and does not report success", async () => {
  await mount(<ConfigUsers />)
  await act(async () => {
    await mocks.fetchUsers.mock.results[0]?.value
  })
  expect(mocks.listed).toBe(2)

  await act(async () => mocks.buttons.get("manager:users.select")?.())
  await act(async () => mocks.selection?.toggle(2))
  expect(mocks.selection?.selected.has(2)).toBe(true)

  await act(async () => mocks.buttons.get("manager:bulk.deleteSelected")?.())
  await act(async () => {
    await mocks.confirmBulk?.()
  })

  expect(toast.success).not.toHaveBeenCalled()
  expect(toast.error).toHaveBeenCalled()
  expect(mocks.selection?.selected.has(2)).toBe(true)
})

it("keeps accounts selected that the search hides, and counts them before deleting", async () => {
  mocks.fetchUsers.mockResolvedValue([admin, { ...admin, id: 2, username: "ben" }, { ...admin, id: 3, username: "ann" }])
  await mount(<ConfigUsers />)
  await act(async () => {
    await mocks.fetchUsers.mock.results[0]?.value
  })
  await act(async () => mocks.buttons.get("manager:users.select")?.())
  await act(async () => mocks.selection?.toggle(3))
  await act(async () => mocks.selection?.toggle(2))
  await act(async () => mocks.search("nobody"))
  expect(mocks.listed).toBe(0)

  await act(async () => mocks.buttons.get("manager:bulk.deleteSelected")?.())
  expect(mocks.title).toBe("manager:users.bulkConfirmTitleDelete=2")
  await act(async () => {
    await mocks.confirmBulk?.()
  })
  expect(mocks.bulkUserActionApi).toHaveBeenCalledExactlyOnceWith("delete", [2, 3])
})

it("labels the activate dialog with primary Aktivieren and the deactivate dialog with Deaktivieren", async () => {
  await mount(<ConfigUsers />)
  await act(async () => {
    await mocks.fetchUsers.mock.results[0]?.value
  })
  await act(async () => mocks.buttons.get("manager:users.select")?.())
  await act(async () => mocks.selection?.toggle(2))

  await act(async () => mocks.buttons.get("manager:bulk.activate")?.())
  expect(mocks.confirmLabel).toBe("manager:bulk.activate")
  expect(mocks.confirmVariant).toBe("primary")

  await act(async () => mocks.buttons.get("manager:bulk.deactivate")?.())
  expect(mocks.confirmLabel).toBe("manager:bulk.deactivate")
  expect(mocks.confirmVariant).toBe("primary")
})
