import { EVENTS } from "@razzoozle/common/constants"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import Input from "@razzoozle/web/components/Input"
import Badge from "@razzoozle/web/components/manager/Badge"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import type { ChangeEvent, ComponentProps, EffectCallback, ElementType, KeyboardEvent, ReactNode } from "react"
import { Children, isValidElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import toast from "react-hot-toast"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import ConfigProfile from "./ConfigProfile"

const mocks = vi.hoisted(() => ({
  socket: { emit: vi.fn() },
  requests: [] as Array<{
    event: string
    payload: unknown
    resolve: (data: unknown) => void
    reject: (error: Error) => void
  }>,
  listeners: new Map<string, (data: unknown) => void>(),
  hooks: [] as unknown[],
  index: 0,
  effect: undefined as EffectCallback | undefined,
}))

// The web suite runs in Node. Preserve hook values between server renders
// so tests exercise the real component callbacks without a DOM dependency.
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  return {
    ...react,
    useEffect(effect: EffectCallback) {
      mocks.effect = effect
    },
    useState<T>(initial: T) {
      const index = mocks.index++
      if (!(index in mocks.hooks)) mocks.hooks[index] = initial
      return [
        mocks.hooks[index] as T,
        (next: T | ((previous: T) => T)) => {
          mocks.hooks[index] =
            typeof next === "function"
              ? (next as (previous: T) => T)(mocks.hooks[index] as T)
              : next
        },
      ]
    },
    useRef(initial: unknown) {
      const index = mocks.index++
      if (!(index in mocks.hooks)) mocks.hooks[index] = { current: initial }
      return mocks.hooks[index]
    },
  }
})

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: {
      ...mocks.socket,
      timeout: () => ({
        emitWithAck: (event: string, payload: unknown) =>
          new Promise((resolve, reject) => {
            mocks.requests.push({ event, payload, resolve, reject })
          }),
      }),
    },
    isConnected: true,
  }),
  useEvent: (event: string, callback: (data: unknown) => void) => {
    mocks.listeners.set(event, callback)
  },
}))
vi.mock("@razzoozle/web/features/game/stores/manager", () => ({
  useManagerStore: Object.assign(
    () => ({ username: "test-user" }),
    { getState: () => ({ token: "test-token" }) },
  ),
}))
vi.mock("react-i18next", () => {
  const t = (key: string, options?: { defaultValue?: string; label?: string }) =>
    key === "manager:profile.aiKeys.removeConfirmTitle" ? `${key} ${options?.label}`
      : key.includes(":") ? key : (options?.defaultValue ?? key)
  const translation = { t, i18n: { t } }
  return { useTranslation: () => translation }
})
vi.mock("react-hot-toast", () => ({
  default: { error: vi.fn(), success: vi.fn() },
}))

function profile() {
  let tree: ReactNode
  function Probe() {
    mocks.index = 0
    tree = ConfigProfile()
    return null
  }
  renderToStaticMarkup(<Probe />)
  return tree
}

function findProps<T extends ElementType>(
  tree: ReactNode,
  type: T,
  match: (props: ComponentProps<T>) => boolean,
): ComponentProps<T> | undefined {
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue
    if (child.type === type && match(child.props as ComponentProps<T>)) {
      return child.props as ComponentProps<T>
    }
    const nested = findProps(child.props.children, type, match)
    if (nested) return nested
  }
}

function receive(event: string, data: unknown) {
  mocks.listeners.get(event)?.(data)
}

function mountProfile() {
  mocks.hooks = []
  mocks.effect = undefined
  mocks.listeners.clear()
  profile()
  const effect = mocks.effect as EffectCallback | undefined
  if (!effect) throw new Error("Profile did not register a mount effect")
  const unmount = effect()
  receive(EVENTS.USER.EXTERNAL_PROVIDERS, {
    providers: [{ id: "external", label: "Test provider" }],
  })
  return unmount
}

function request(event: string, index = 0) {
  const pending = mocks.requests.filter((call) => call.event === event)[index]
  if (!pending) throw new Error(`Missing acknowledged request for ${event}`)
  return pending
}

async function ack(event: string, data: unknown, index = 0) {
  request(event, index).resolve(data)
  await flushReply()
}

async function flushReply() {
  await Promise.resolve()
  await Promise.resolve()
}

const keyInput = () =>
  findProps(profile(), Input, (props) => props.id === "profile-ai-key-external")
const saveButton = () =>
  findProps(
    profile(),
    Button,
    (props) => props.children === "manager:ai.saveKey",
  )
const removeDialog = () => findProps(profile(), AlertDialog, () => true)
const removeButton = () => {
  const trigger = removeDialog()?.trigger
  return isValidElement<ComponentProps<typeof Button>>(trigger) ? trigger.props : undefined
}
const confirmRemoval = () => removeDialog()?.onConfirm()
const configuredStatus = () =>
  findProps(
    profile(),
    Badge,
    (props) => Children.toArray(props.children).includes("manager:profile.aiKeys.configured"),
  )

function typeKey() {
  keyInput()?.onChange?.({
    target: { value: "test-api-key" },
  } as ChangeEvent<HTMLInputElement>)
}

describe("ConfigProfile personal AI keys", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requests = []
  })

  it("Schlüssel nicht nutzbar: kein Eingabefeld", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { error: "errors:ai.userKeysUnavailable" })

    expect(findProps(profile(), Input, (props) => String(props.id).startsWith("profile-ai-key-")))
      .toBeUndefined()
    expect(findProps(profile(), "p", (props) => props.children === "manager:profile.aiKeys.unavailable"))
      .toBeDefined()
  })

  it("shows why the fields are gone and avoids an error toast when keys become unavailable", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: { external: true } })
    confirmRemoval()
    receive(EVENTS.AI.ERROR, "errors:ai.userKeysUnavailable")
    await ack(EVENTS.USER.DELETE_AI_KEY, {
      error: "errors:ai.userKeysUnavailable",
    })

    const hint = findProps(
      profile(),
      "p",
      (props) =>
        props.role === "status" &&
        props.children === "manager:profile.aiKeys.unavailable",
    )
    expect(hint).toBeDefined()
    for (const control of [keyInput(), saveButton(), removeButton()]) {
      expect(control).toBeUndefined()
    }
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("keeps the configured status and draft when a delayed status precedes a failed rotation", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: { external: true } })
    expect(configuredStatus()).toBeDefined()
    typeKey()
    saveButton()?.onClick?.({} as never)

    receive(EVENTS.USER.AI_KEY_STATUS, { external: true })
    expect(toast.success).not.toHaveBeenCalled()
    expect(saveButton()?.disabled).toBe(true)
    await ack(EVENTS.USER.SET_AI_KEY, {
      error: "errors:ai.userKeyOperationFailed",
    })

    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "errors:ai.userKeyOperationFailed",
    )
    expect(keyInput()?.value).toBe("test-api-key")
    expect(configuredStatus()).toBeDefined()
    expect(saveButton()?.disabled).toBe(false)
  })

  it("waits for the request acknowledgement before showing save success or clearing the input", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: {} })
    typeKey()
    saveButton()?.onClick?.({} as never)

    expect(request(EVENTS.USER.SET_AI_KEY).payload).toEqual({
      providerId: "external",
      key: "test-api-key",
    })
    expect(toast.success).not.toHaveBeenCalled()
    expect(configuredStatus()).toBeUndefined()
    expect(keyInput()?.value).toBe("test-api-key")
    expect(saveButton()?.disabled).toBe(true)

    mocks.listeners.get(EVENTS.AI.SETTINGS)?.({})
    expect(toast.success).not.toHaveBeenCalled()

    receive(EVENTS.USER.AI_KEY_STATUS, { external: true })
    expect(toast.success).not.toHaveBeenCalled()
    await ack(EVENTS.USER.SET_AI_KEY, { status: { external: true } })

    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:profile.aiKeys.saved",
    )
    expect(configuredStatus()).toBeDefined()
    expect(keyInput()?.value).toBe("")
  })

  it("releases a pending save when the returned status does not confirm it", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: {} })
    typeKey()
    saveButton()?.onClick?.({} as never)

    await ack(EVENTS.USER.SET_AI_KEY, { status: {} })

    expect(keyInput()?.value).toBe("test-api-key")
    expect(saveButton()?.disabled).toBe(false)
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("keeps the input and permits retry if the server rejects a save", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: {} })
    typeKey()
    saveButton()?.onClick?.({} as never)

    receive(EVENTS.AI.ERROR, "errors:ai.userKeyOperationFailed")
    await ack(EVENTS.USER.SET_AI_KEY, {
      error: "errors:ai.userKeyOperationFailed",
    })

    expect(keyInput()?.value).toBe("test-api-key")
    expect(saveButton()?.disabled).toBe(false)
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "errors:ai.userKeyOperationFailed",
    )
  })

  it("waits for the key status and the acknowledgement before confirming removal", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: { external: true } })
    confirmRemoval()

    expect(request(EVENTS.USER.DELETE_AI_KEY).payload).toEqual({
      providerId: "external",
    })
    expect(toast.success).not.toHaveBeenCalled()
    expect(configuredStatus()).toBeDefined()
    expect(removeButton()?.disabled).toBe(true)

    receive(EVENTS.USER.AI_KEY_STATUS, {})
    expect(toast.success).not.toHaveBeenCalled()
    await ack(EVENTS.USER.DELETE_AI_KEY, { status: {} })

    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:profile.aiKeys.removed",
    )
    expect(removeButton()).toBeUndefined()
  })

  it("asks with the provider's name before it removes a stored key", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: { external: true } })
    const button = removeButton() ?? findProps(profile(), Button, (props) =>
      Children.toArray(props.children).includes("manager:profile.aiKeys.remove"))
    button?.onClick?.({} as never)

    expect(mocks.requests.filter(({ event }) => event === EVENTS.USER.DELETE_AI_KEY)).toEqual([])
    expect(removeDialog()?.title).toBe("manager:profile.aiKeys.removeConfirmTitle Test provider")
    expect(removeDialog()?.confirmDisabled).toBe(false)
    confirmRemoval()
    expect(request(EVENTS.USER.DELETE_AI_KEY).payload).toEqual({ providerId: "external" })
    expect(removeDialog()?.confirmDisabled).toBe(true)
  })

  it("does not display raw errors from an older server", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { error: "Database unavailable" })

    expect(findProps(profile(), "p", (props) => props.role === "alert")?.children)
      .toBe("manager:profile.aiKeys.statusLoadFailed")
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("offers an inline retry after the first key status request times out", async () => {
    mountProfile()
    request(EVENTS.USER.GET_AI_KEY_STATUS).reject(new Error("operation has timed out"))
    await flushReply()

    expect(keyInput()?.disabled).toBe(true)
    expect(findProps(profile(), "p", (props) => props.role === "alert")?.children)
      .toBe("manager:profile.aiKeys.statusLoadFailed")
    const retry = findProps(profile(), Button, (props) =>
      props.children === "manager:profile.aiKeys.retryStatus")
    expect(retry).toBeDefined()
    retry?.onClick?.({} as never)
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: { external: true } }, 1)

    expect(configuredStatus()).toBeDefined()
    expect(keyInput()?.disabled).toBe(false)
  })

  it("ignores a delayed initial status after remount while rotating a configured key", async () => {
    const unmount = mountProfile()
    expect(unmount).toBeTypeOf("function")
    unmount?.()
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: { external: true } }, 1)
    typeKey()
    saveButton()?.onClick?.({} as never)

    receive(EVENTS.USER.AI_KEY_STATUS, { external: true })
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: { external: true } })

    expect(keyInput()?.value).toBe("test-api-key")
    expect(saveButton()?.disabled).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()

    await ack(EVENTS.USER.SET_AI_KEY, { status: { external: true } })
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:profile.aiKeys.saved",
    )
  })

  it("preserves the draft and enables retry after a mutation acknowledgement times out", async () => {
    mountProfile()
    await ack(EVENTS.USER.GET_AI_KEY_STATUS, { status: {} })
    typeKey()
    saveButton()?.onClick?.({} as never)
    receive(EVENTS.USER.AI_KEY_STATUS, { external: true })
    request(EVENTS.USER.SET_AI_KEY).reject(new Error("operation has timed out"))
    await flushReply()

    expect(keyInput()?.value).toBe("test-api-key")
    expect(saveButton()?.disabled).toBe(false)
    expect(configuredStatus()).toBeUndefined()
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      "errors:ai.userKeyOperationFailed",
    )
  })
})

describe("ConfigProfile password change", () => {
  const passwordInput = (id: string) =>
    findProps(profile(), Input, (props) => props.id === id)
  const saveAction = () =>
    findProps(profile(), ActionFooterCompact, () => true)?.actions.find(
      (action) => action.key === "profile-save",
    )

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requests = []
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("Enter im letzten Passwortfeld speichert", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    mountProfile()
    for (const [id, value] of [
      ["current-password", "x"],
      ["new-password", "abcdef"],
      ["confirm-password", "abcdef"],
    ] as const) {
      passwordInput(id)?.onChange?.({
        target: { value },
      } as ChangeEvent<HTMLInputElement>)
    }

    passwordInput("confirm-password")?.onKeyDown?.({
      key: "Enter",
      repeat: false,
      nativeEvent: { isComposing: false },
    } as KeyboardEvent<HTMLInputElement>)
    await flushReply()

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/profile/change-password",
      expect.objectContaining({ method: "POST" }),
    )
  })

  it("enforces minLength=6 on new and confirm password fields without restricting currentPassword", () => {
    mountProfile()

    expect(passwordInput("current-password")?.minLength).toBeUndefined()
    expect(passwordInput("new-password")?.minLength).toBe(6)
    expect(passwordInput("confirm-password")?.minLength).toBe(6)
  })

  it("rejects a new password shorter than 6 characters before sending a request", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    mountProfile()

    passwordInput("current-password")?.onChange?.({
      target: { value: "x" },
    } as ChangeEvent<HTMLInputElement>)
    passwordInput("new-password")?.onChange?.({
      target: { value: "ab" },
    } as ChangeEvent<HTMLInputElement>)
    passwordInput("confirm-password")?.onChange?.({
      target: { value: "ab" },
    } as ChangeEvent<HTMLInputElement>)

    await saveAction()?.onClick?.()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it("allows changing from an existing short current password to a 6-character password", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)
    mountProfile()

    passwordInput("current-password")?.onChange?.({
      target: { value: "x" },
    } as ChangeEvent<HTMLInputElement>)
    passwordInput("new-password")?.onChange?.({
      target: { value: "abcdef" },
    } as ChangeEvent<HTMLInputElement>)
    passwordInput("confirm-password")?.onChange?.({
      target: { value: "abcdef" },
    } as ChangeEvent<HTMLInputElement>)

    await saveAction()?.onClick?.()

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/profile/change-password",
      expect.objectContaining({ method: "POST" }),
    )
    expect(toast.success).toHaveBeenCalledExactlyOnceWith(
      "manager:profile.changePassword.success",
    )
  })
})
