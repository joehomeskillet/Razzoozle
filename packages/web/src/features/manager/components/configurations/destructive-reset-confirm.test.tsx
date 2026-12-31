import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { ACHIEVEMENTS_REGISTRY } from "@razzoozle/common/achievements"
import { EVENTS } from "@razzoozle/common/constants"
import AlertDialog from "@razzoozle/web/components/AlertDialog"
import Button from "@razzoozle/web/components/Button"
import { ActionFooterCompact } from "@razzoozle/web/components/ui"
import {
  Children,
  isValidElement,
  type ComponentProps,
  type ElementType,
  type MouseEvent,
  type ReactNode,
} from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import BadgeRow from "./ConfigAchievements/BadgeRow"
import ConfigAchievements from "./ConfigAchievements/ConfigAchievements"
import ConfigSkeleton, { restoreResetFocus } from "./ConfigSkeleton"

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => ({ status: "idle" }) }))

// Node SSR has no DOM. A state bag keeps useState across direct renders so the
// real click handlers can be called without jsdom.
interface RenderState {
  values: unknown[]
  index: number
}

const mocks = vi.hoisted(() => ({
  emit: vi.fn(),
  emitWithAck: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  theme: {
    customCssEnabled: false,
    customJsEnabled: false,
    backgrounds: { animatedCss: "body{}" },
  },
  state: undefined as RenderState | undefined,
  achievements: [] as Array<{
    id: string
    enabled: boolean
    name: string
    description: string
    threshold: number | null
    bonus: number
  }>,
}))

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>()
  return {
    ...react,
    useState<T>(initial: T | (() => T)) {
      const state = mocks.state
      if (!state) return react.useState(initial)
      const index = state.index++
      if (!(index in state.values)) {
        state.values[index] =
          typeof initial === "function" ? (initial as () => T)() : initial
      }
      return [
        state.values[index],
        (next: T | ((previous: T) => T)) => {
          const current = state.values[index] as T
          state.values[index] =
            typeof next === "function"
              ? (next as (previous: T) => T)(current)
              : next
        },
      ]
    },
    useRef<T>(initial: T) {
      const state = mocks.state
      if (!state) return react.useRef(initial)
      const index = state.index++
      if (!(index in state.values)) {
        state.values[index] = { current: initial }
      }
      return state.values[index] as { current: T }
    },
  }
})

const i18n = vi.hoisted(() => ({
  t: (key: string, options?: { defaultValue?: string }) =>
    options?.defaultValue ?? key,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "de" },
    t: (key: string, options?: { defaultValue?: string }) => i18n.t(key, options),
  }),
}))

vi.mock("react-hot-toast", () => ({
  default: { success: mocks.toastSuccess, error: mocks.toastError },
}))

vi.mock("motion/react", () => ({
  useReducedMotion: () => false,
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: {
      connected: true,
      emit: mocks.emit,
      timeout: () => ({ emitWithAck: mocks.emitWithAck }),
    },
  }),
  useEvent: () => undefined,
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ achievements: mocks.achievements }),
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({ theme: mocks.theme }),
}))

function renderComponent(state: RenderState, component: () => ReactNode) {
  let tree: ReactNode
  function Probe() {
    state.index = 0
    mocks.state = state
    try {
      tree = component()
    } finally {
      mocks.state = undefined
    }
    return null
  }
  renderToStaticMarkup(<Probe />)
  return tree
}

function mount(component: () => ReactNode) {
  const state: RenderState = { values: [], index: 0 }
  return () => renderComponent(state, component)
}

function findAll<T extends ElementType>(
  tree: ReactNode,
  type: T,
): ComponentProps<T>[] {
  const found: ComponentProps<T>[] = []
  for (const child of Children.toArray(tree)) {
    if (!isValidElement<{ children?: ReactNode }>(child)) continue
    if (child.type === type) found.push(child.props as ComponentProps<T>)
    found.push(...findAll(child.props.children, type))
  }
  return found
}

function propsOf<T extends ElementType>(
  tree: ReactNode,
  type: T,
  match: (props: ComponentProps<T>) => boolean = () => true,
): ComponentProps<T> {
  const props = findAll(tree, type).find(match)
  if (!props) throw new Error("Expected component was not rendered")
  return props
}

function click(onClick: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined) {
  if (!onClick) throw new Error("Expected a click handler")
  onClick({} as MouseEvent<HTMLButtonElement>)
}

describe("destructive resets wait for AlertDialog", () => {
  beforeEach(() => {
    mocks.emit.mockClear()
    mocks.emitWithAck.mockReset().mockResolvedValue(true)
    mocks.toastSuccess.mockClear()
    mocks.toastError.mockClear()
    mocks.achievements = []
  })

  it("does not reset skeleton scripts until the dialog is confirmed", () => {
    const render = mount(() => ConfigSkeleton())
    let tree = render()
    const title = "manager:skeleton.reset.title"

    expect(propsOf(tree, AlertDialog, (dialog) => dialog.title === title).open).toBe(false)
    click(findAll(tree, Button).find((button) => button.variant === "danger")?.onClick)

    tree = render()
    const dialog = propsOf(tree, AlertDialog, (item) => item.title === title)
    expect(dialog.open).toBe(true)
    expect(mocks.emit).not.toHaveBeenCalled()

    dialog.onConfirm()
    expect(mocks.emit).toHaveBeenCalledTimes(1)
    expect(mocks.emit).toHaveBeenCalledWith(EVENTS.MANAGER.RESET_SKELETON)
  })

  it("waits for the clipboard and reports a rejected copy", async () => {
    let reject!: (error: Error) => void
    const writeText = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    try {
      const render = mount(() => ConfigSkeleton())
      const tree = render()
      const fields = findAll(tree, "textarea")
      expect(fields.map((field) => field.id)).toEqual(["skeleton-css", "skeleton-js"])
      expect(findAll(tree, "label").map((label) => label.htmlFor)).toEqual(fields.map((field) => field.id))
      click(findAll(tree, Button).find((button) =>
        Children.toArray(button.children).includes("common:copy"),
      )?.onClick)
      expect(writeText).toHaveBeenCalledOnce()
      expect(mocks.toastSuccess).not.toHaveBeenCalled()

      reject(new Error("Clipboard denied"))
      await Promise.resolve()
      expect(mocks.toastError).toHaveBeenCalledExactlyOnceWith("manager:skeleton.toast.copyFailed")
      expect(mocks.toastSuccess).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("does not overwrite achievement config until the dialog is confirmed", () => {
    const render = mount(() => ConfigAchievements())
    let tree = render()
    const title = "manager:trophies.resetTitle"

    expect(propsOf(tree, AlertDialog, (dialog) => dialog.title === title).open).toBe(false)
    propsOf(tree, ActionFooterCompact)
      .actions.find((action) => action.key === "achievements-reset")
      ?.onClick()

    tree = render()
    const dialog = propsOf(tree, AlertDialog, (item) => item.title === title)
    expect(dialog.open).toBe(true)
    expect(mocks.emit).not.toHaveBeenCalled()

    dialog.onConfirm()
    expect(mocks.emitWithAck).toHaveBeenCalledTimes(1)
    expect(mocks.emitWithAck).toHaveBeenCalledWith(
      EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG,
      expect.objectContaining({ config: expect.any(Object) }),
    )
  })

  it.each([true, false, new Error("socket has been disconnected")])(
    "reports achievement reset success only for its successful acknowledgement (%s)",
    async (reply) => {
      let settle!: () => void
      mocks.emitWithAck.mockReturnValue(new Promise((resolve, reject) => {
        settle = () => reply instanceof Error ? reject(reply) : resolve(reply)
      }))
      const render = mount(() => ConfigAchievements())
      propsOf(render(), ActionFooterCompact).actions
        .find((action) => action.key === "achievements-reset")?.onClick()
      propsOf(render(), AlertDialog, (item) => item.title === "manager:trophies.resetTitle").onConfirm()

      expect(mocks.toastSuccess).not.toHaveBeenCalled()
      expect(mocks.emitWithAck).toHaveBeenCalledWith(
        EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG,
        expect.objectContaining({ config: expect.any(Object) }),
      )
      expect(propsOf(render(), ActionFooterCompact).actions.find(
        (action) => action.key === "achievements-reset",
      )?.disabled).toBe(true)

      settle()
      await Promise.resolve()
      await Promise.resolve()
      expect(mocks.toastSuccess).toHaveBeenCalledTimes(reply === true ? 1 : 0)
      expect(mocks.toastError).toHaveBeenCalledTimes(reply === true ? 0 : 1)
      expect(propsOf(render(), ActionFooterCompact).actions.find(
        (action) => action.key === "achievements-reset",
      )?.disabled).toBe(false)
    },
  )

  it("resets thresholds, activation and descriptions while preserving names and bonuses", () => {
    mocks.achievements = [
      {
        id: "streak_3",
        enabled: false,
        name: "Pokal",
        description: "Alt",
        threshold: 12,
        bonus: 999,
      },
    ]
    const render = mount(() => ConfigAchievements())
    let tree = render()
    propsOf(tree, ActionFooterCompact)
      .actions.find((action) => action.key === "achievements-reset")
      ?.onClick()

    tree = render()
    propsOf(
      tree,
      AlertDialog,
      (item) => item.title === "manager:trophies.resetTitle",
    ).onConfirm()

    const sent = mocks.emitWithAck.mock.calls[0]?.[1] as unknown
    const wire = JSON.parse(JSON.stringify(sent)) as {
      config: Record<
        string,
        { name?: string; description?: string; enabled?: boolean; bonus?: number }
      >
    }
    expect(wire.config.streak_3).toEqual({ enabled: true, threshold: 3, description: "" })

    for (const entry of ACHIEVEMENTS_REGISTRY) {
      const row = wire.config[entry.id]
      expect(row).toEqual(
        "threshold" in entry
          ? { enabled: true, threshold: entry.threshold.default, description: "" }
          : { enabled: true, description: "" },
      )
    }
  })
})

describe("focus after a confirmed reset", () => {
  const control = (disabled: boolean, ariaDisabled: boolean) => ({
    isConnected: true,
    tabIndex: 0,
    disabled,
    getAttribute: () => (ariaDisabled ? "true" : null),
    focus: vi.fn(),
    parentElement: null as unknown,
  })

  it.each([
    { name: "an aria-disabled button", disabled: false, returns: true },
    { name: "a disabled button", disabled: true, returns: false },
  ])("handles $name that waits for the server", ({ disabled, returns }) => {
    vi.useFakeTimers()
    const trigger = control(disabled, true)
    const sibling = control(false, false)
    trigger.parentElement = {
      querySelectorAll: () => [trigger, sibling],
      parentElement: null,
    }

    restoreResetFocus(trigger as unknown as HTMLElement)
    vi.runAllTimers()
    vi.useRealTimers()

    expect(trigger.focus).toHaveBeenCalledTimes(returns ? 1 : 0)
    expect(sibling.focus).toHaveBeenCalledTimes(returns ? 0 : 1)
  })
})

const RESET_COPY: Record<string, string[]> = {
  de: ["Schwellenwerte", "Namen", "Beschreibungen", "Bonuspunkte", "ausgeschaltete", "bleiben erhalten"],
  en: ["Thresholds", "names", "descriptions", "bonus", "disabled", "are preserved"],
  es: ["umbrales", "nombres", "descripciones", "bonificación", "desactivados", "Se conservan"],
  fr: ["seuils", "noms", "descriptions", "bonus", "désactivés", "sont conservés"],
  it: ["soglie", "nomi", "descrizioni", "bonus", "disattivati", "vengono mantenuti"],
  zh: ["阈值", "名称", "描述", "奖励", "停用", "将保留"],
}

function managerCopy(locale: string): { achievementsConfig: { resetDescription: string } } {
  return JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(`../../../../locales/${locale}/manager.json`, import.meta.url),
      ),
      "utf8",
    ),
  ) as { achievementsConfig: { resetDescription: string } }
}

describe("achievement reset dialog copy", () => {
  it("describes which achievement settings are preserved", () => {
    for (const [locale, markers] of Object.entries(RESET_COPY)) {
      const description = managerCopy(locale).achievementsConfig.resetDescription
      for (const marker of markers) {
        expect(description.toLocaleLowerCase(locale), locale).toContain(marker.toLocaleLowerCase(locale))
      }
    }

    const german = managerCopy("de").achievementsConfig.resetDescription
    i18n.t = (key: string, options?: { defaultValue?: string }) =>
      key === "manager:achievementsConfig.resetDescription"
        ? german
        : (options?.defaultValue ?? key)

    const render = mount(() => ConfigAchievements())
    let tree = render()
    const openDialog = () => {
      propsOf(tree, ActionFooterCompact)
        .actions.find((action) => action.key === "achievements-reset")
        ?.onClick()
      tree = render()
      return propsOf(
        tree,
        AlertDialog,
        (item) => item.title === "manager:trophies.resetTitle",
      )
    }
    expect(openDialog().description).toBe("manager:trophies.resetText")

    // With unsaved edits the warning that they are lost has to stay.
    propsOf(tree, BadgeRow).onChange("streak_3", { name: "Entwurf" })
    tree = render()
    expect(openDialog().description).toBe(german)
  })
})
