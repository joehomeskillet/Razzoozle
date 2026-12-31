import { act, type ReactNode, type SyntheticEvent } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import ConfigUsers from "./ConfigUsers"
import { mount, resetHarness, toast } from "./testHarness"
import type { ManagedUser } from "./users/userManagementApi"

const mocks = vi.hoisted(() => ({
  t: (key: string) => key,
  createUserApi: vi.fn(),
  deleteUserApi: vi.fn(),
  resetUserPasswordApi: vi.fn(),
  fetchUsers: vi.fn(async (): Promise<ManagedUser[]> => []),
  createDialogProps: null as null | {
    usernameTaken: boolean
    onUsernameChange: (v: string) => void
    onPasswordChange: (v: string) => void
    onSubmit: (e: SyntheticEvent) => void
  },
  resetDialogProps: null as null | {
    newPassword: string
    onClose: () => void
    onPasswordChange: (v: string) => void
    onSubmit: (user: ManagedUser) => void
  },
  listProps: null as null | {
    onOpenDelete: (user: ManagedUser) => void
    onOpenResetPassword: (user: ManagedUser) => void
  },
  confirmDelete: null as null | (() => Promise<void>),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t }),
}))

vi.mock("react-hot-toast", async () => ({
  default: (await import("./testHarness")).toast,
}))

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom")
  return { ...actual, createPortal: (children: ReactNode) => children }
})

vi.mock(
  "@razzoozle/web/features/manager/contexts/action-footer-host-context",
  () => ({
    useActionFooterHostOptional: () => ({
      target: {} as HTMLElement,
      register: vi.fn(() => () => undefined),
    }),
  }),
)

vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: (selector: (state: { username: string }) => unknown) =>
    selector({ username: "admin" }),
}))

vi.mock(
  "@razzoozle/web/features/manager/components/configurations/users/userManagementApi",
  async (original) => ({
    ...await original<typeof import("./users/userManagementApi")>(),
    createUserApi: mocks.createUserApi,
    deleteUserApi: mocks.deleteUserApi,
    fetchUsers: mocks.fetchUsers,
    resetUserPasswordApi: mocks.resetUserPasswordApi,
  }),
)

vi.mock("@razzoozle/web/components/AlertDialog", () => ({
  default: (props: { open: boolean; onConfirm: () => Promise<void> }) => {
    if (props.open) mocks.confirmDelete = props.onConfirm
    return null
  },
}))
vi.mock("@razzoozle/web/components/ui", () => ({
  ActionFooterCompact: () => null,
}))
vi.mock("@razzoozle/web/components/manager/PageHeader", () => ({
  default: () => null,
}))
vi.mock("@razzoozle/web/components/manager/SelectionBar", () => ({ SelectionBar: () => null }))
vi.mock("./users/UserFilterPanel", () => ({ default: () => null }))
vi.mock("./users/UserManagementList", () => ({
  default: (props: typeof mocks.listProps) => {
    mocks.listProps = props
    return null
  },
}))
vi.mock("./users/CreateUserDialog", () => ({
  default: (props: typeof mocks.createDialogProps) => {
    mocks.createDialogProps = props
    return null
  },
}))
vi.mock("./users/ResetPasswordDialog", () => ({
  default: (props: typeof mocks.resetDialogProps) => {
    mocks.resetDialogProps = props
    return null
  },
}))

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

const SAMPLE_USER: ManagedUser = {
  id: 7,
  username: "alice",
  role: "user",
  active: true,
  created_at: "2026-08-01T00:00:00Z",
}

describe("ConfigUsers password length validation", () => {
  beforeEach(() => {
    mocks.createDialogProps = null
    mocks.resetDialogProps = null
    mocks.listProps = null
    mocks.confirmDelete = null
    mocks.createUserApi.mockReset()
    mocks.resetUserPasswordApi.mockReset()
    mocks.deleteUserApi.mockReset()
    mocks.fetchUsers.mockResolvedValue([SAMPLE_USER])
  })

  afterEach(resetHarness)

  it.each([
    [409, "manager:users.usernameTaken"],
    [500, "manager:users.createFailed"],
  ])("translates a create failure with HTTP %s", async (status, message) => {
    mocks.createUserApi.mockResolvedValue(new Response('{"error":"server detail"}', { status }))
    await mount(<ConfigUsers />)
    await act(async () => {
      mocks.createDialogProps?.onUsernameChange("alice")
      mocks.createDialogProps?.onPasswordChange("example")
    })
    await act(async () => {
      mocks.createDialogProps?.onSubmit({ preventDefault: () => undefined } as SyntheticEvent)
    })
    if (status === 409) {
      expect(mocks.createDialogProps?.usernameTaken).toBe(true)
      await act(async () => mocks.createDialogProps?.onUsernameChange("bob"))
      expect(mocks.createDialogProps?.usernameTaken).toBe(false)
    } else {
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(message)
    }
  })

  it("translates a rejected deletion without displaying the server message", async () => {
    mocks.deleteUserApi.mockResolvedValue(new Response('{"error":"server detail"}', { status: 403 }))
    await mount(<ConfigUsers />)
    await act(async () => mocks.listProps?.onOpenDelete(SAMPLE_USER))
    await act(async () => mocks.confirmDelete?.())
    expect(mocks.deleteUserApi).toHaveBeenCalledExactlyOnceWith(SAMPLE_USER.id)
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("manager:users.deleteFailed")
  })

  it("rejects creating a user with fewer than 6 characters before calling the API", async () => {
    await mount(<ConfigUsers />)

    await act(async () => {
      mocks.createDialogProps?.onUsernameChange("bob")
      mocks.createDialogProps?.onPasswordChange("abc")
    })
    await act(async () => {
      mocks.createDialogProps?.onSubmit({
        preventDefault: () => undefined,
      } as SyntheticEvent)
    })

    expect(mocks.createUserApi.mock.calls.length).toBe(0)
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it("discards the reset input when the dialog closes", async () => {
    await mount(<ConfigUsers />)
    await act(async () => mocks.listProps?.onOpenResetPassword(SAMPLE_USER))
    await act(async () => mocks.resetDialogProps?.onPasswordChange("x"))
    expect(Boolean(mocks.resetDialogProps?.newPassword)).toBe(true)
    await act(async () => mocks.resetDialogProps?.onClose())
    expect(mocks.resetDialogProps?.newPassword.length).toBe(0)
    expect(mocks.resetUserPasswordApi.mock.calls.length).toBe(0)
  })

  it("rejects resetting a password to fewer than 6 characters before calling the API", async () => {
    await mount(<ConfigUsers />)

    await act(async () => {
      mocks.listProps?.onOpenResetPassword(SAMPLE_USER)
      mocks.resetDialogProps?.onPasswordChange("x")
    })
    await act(async () => {
      mocks.resetDialogProps?.onSubmit(SAMPLE_USER)
    })

    expect(mocks.resetUserPasswordApi.mock.calls.length).toBe(0)
    expect(toast.error).toHaveBeenCalledTimes(1)
  })
})
