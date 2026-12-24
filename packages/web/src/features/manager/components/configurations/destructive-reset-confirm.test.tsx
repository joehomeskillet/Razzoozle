import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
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

import ConfigAchievements from "./ConfigAchievements/ConfigAchievements"
import ConfigDev from "./ConfigDev/ConfigDev"
import ConfigSkeleton from "./ConfigSkeleton"

// Node SSR has no DOM. A state bag keeps useState across direct renders so the
// real click handlers can be called without jsdom.
interface RenderState {
  values: unknown[]
  index: number
}

const mocks = vi.hoisted(() => ({
  emit: vi.fn(),
  setTheme: vi.fn(),
  theme: {
    customCssEnabled: false,
    customJsEnabled: false,
    backgrounds: { animatedCss: "body{}" },
  },
  state: undefined as RenderState | undefined,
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
    t: (key: string, options?: { defaultValue?: string }) => i18n.t(key, options),
  }),
}))

vi.mock("react-hot-toast", () => ({
  default: { success: () => undefined, error: () => undefined },
}))

vi.mock("motion/react", () => ({
  useReducedMotion: () => false,
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
}))

vi.mock("@razzoozle/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: mocks.emit } }),
  useEvent: () => undefined,
}))

vi.mock("@razzoozle/web/features/manager/contexts/config-context", () => ({
  useConfig: () => ({ achievements: [] }),
}))

vi.mock("@razzoozle/web/features/theme/store", () => ({
  useThemeStore: () => ({ theme: mocks.theme, setTheme: mocks.setTheme }),
}))

vi.mock("./ConfigDev/useDevTelemetry", () => ({
  useDevTelemetry: () => ({
    socket: { emit: mocks.emit },
    isConnected: true,
    withToken: (url: string) => url,
    games: [],
    displays: [],
    snapshot: null,
    apiInfo: null,
    now: 0,
  }),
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
    mocks.setTheme.mockClear()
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

  it("does not overwrite achievement config until the dialog is confirmed", () => {
    const render = mount(() => ConfigAchievements())
    let tree = render()
    const title = "manager:achievementsConfig.resetTitle"

    expect(propsOf(tree, AlertDialog, (dialog) => dialog.title === title).open).toBe(false)
    propsOf(tree, ActionFooterCompact)
      .actions.find((action) => action.key === "achievements-reset")
      ?.onClick()

    tree = render()
    const dialog = propsOf(tree, AlertDialog, (item) => item.title === title)
    expect(dialog.open).toBe(true)
    expect(mocks.emit).not.toHaveBeenCalled()

    dialog.onConfirm()
    expect(mocks.emit).toHaveBeenCalledTimes(1)
    expect(mocks.emit).toHaveBeenCalledWith(
      EVENTS.MANAGER.SET_ACHIEVEMENTS_CONFIG,
      expect.objectContaining({ config: expect.any(Object) }),
    )
  })

  it("does not clear animated CSS until the dialog is confirmed", () => {
    const render = mount(() => ConfigDev())
    let tree = render()
    const title = "dev.animatedCss.resetTitle"

    expect(propsOf(tree, AlertDialog, (dialog) => dialog.title === title).open).toBe(false)
    propsOf(tree, ActionFooterCompact)
      .actions.find((action) => action.key === "dev-reset")
      ?.onClick()

    tree = render()
    const dialog = propsOf(tree, AlertDialog, (item) => item.title === title)
    expect(dialog.open).toBe(true)
    expect(mocks.emit).not.toHaveBeenCalled()
    expect(mocks.setTheme).not.toHaveBeenCalled()

    dialog.onConfirm()
    expect(mocks.setTheme).toHaveBeenCalledWith(
      expect.objectContaining({
        backgrounds: expect.objectContaining({ animatedCss: "" }),
      }),
    )
    expect(mocks.emit).toHaveBeenCalledTimes(1)
    expect(mocks.emit).toHaveBeenCalledWith(
      EVENTS.MANAGER.SET_THEME,
      expect.objectContaining({
        backgrounds: expect.objectContaining({ animatedCss: "" }),
      }),
    )
  })
})

const RESET_COPY: Record<string, string[]> = {
  de: ["Schwellenwerte", "Namen", "Beschreibungen", "Bonuspunkte", "Deaktivierte"],
  en: ["Thresholds", "names", "descriptions", "bonus", "Disabled"],
  es: ["umbrales", "nombres", "descripciones", "bonificación", "desactivados"],
  fr: ["seuils", "noms", "descriptions", "bonus", "désactivés"],
  it: ["Soglie", "nomi", "descrizioni", "bonus", "disattivati"],
  zh: ["阈值", "名称", "描述", "奖励", "停用"],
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

function installTrigger(): { focus: ReturnType<typeof vi.fn>; restore: () => void } {
  class TriggerElement {
    isConnected = true
    focus = vi.fn()
  }

  const previousDocument = globalThis.document
  const previousElement = globalThis.HTMLElement
  const trigger = new TriggerElement()
  globalThis.HTMLElement = TriggerElement as unknown as typeof HTMLElement
  globalThis.document = { activeElement: trigger } as unknown as Document

  return {
    focus: trigger.focus,
    restore() {
      globalThis.document = previousDocument
      globalThis.HTMLElement = previousElement
    },
  }
}

async function flushFocusRestore(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("reset dialogs return focus and name every consequence", () => {
  beforeEach(() => {
    mocks.emit.mockClear()
    mocks.setTheme.mockClear()
    i18n.t = (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key
  })

  async function expectFocusOnDismiss(
    render: () => ReactNode,
    openDialog: (tree: ReactNode) => void,
    title: string,
  ) {
    const closed = render()
    const trigger = installTrigger()
    try {
      openDialog(closed)
      trigger.restore()
      const dialog = propsOf(render(), AlertDialog, (item) => item.title === title)
      expect(dialog.open).toBe(true)
      if (!dialog.onOpenChange) throw new Error("missing onOpenChange")
      dialog.onOpenChange(false)
      await flushFocusRestore()
      expect(trigger.focus).toHaveBeenCalledTimes(1)
      expect(mocks.emit).not.toHaveBeenCalled()
      expect(mocks.setTheme).not.toHaveBeenCalled()
    } finally {
      trigger.restore()
    }
  }

  it("returns focus when the skeleton reset dialog is dismissed", async () => {
    const render = mount(() => ConfigSkeleton())
    await expectFocusOnDismiss(
      render,
      (tree) => {
        click(findAll(tree, Button).find((button) => button.variant === "danger")?.onClick)
      },
      "manager:skeleton.reset.title",
    )
  })

  it("returns focus when the achievement reset dialog is dismissed", async () => {
    const render = mount(() => ConfigAchievements())
    await expectFocusOnDismiss(
      render,
      (tree) => {
        propsOf(tree, ActionFooterCompact)
          .actions.find((action) => action.key === "achievements-reset")
          ?.onClick()
      },
      "manager:achievementsConfig.resetTitle",
    )
  })

  it("returns focus when the animated-css reset dialog is dismissed", async () => {
    const render = mount(() => ConfigDev())
    await expectFocusOnDismiss(
      render,
      (tree) => {
        propsOf(tree, ActionFooterCompact)
          .actions.find((action) => action.key === "dev-reset")
          ?.onClick()
      },
      "dev.animatedCss.resetTitle",
    )
  })

  it("shows that reset re-enables achievements and overwrites bonuses", () => {
    for (const [locale, markers] of Object.entries(RESET_COPY)) {
      const description = managerCopy(locale).achievementsConfig.resetDescription
      for (const marker of markers) {
        expect(description, locale).toContain(marker)
      }
    }

    const german = managerCopy("de").achievementsConfig.resetDescription
    i18n.t = (key: string, options?: { defaultValue?: string }) =>
      key === "manager:achievementsConfig.resetDescription"
        ? german
        : (options?.defaultValue ?? key)

    const render = mount(() => ConfigAchievements())
    let tree = render()
    propsOf(tree, ActionFooterCompact)
      .actions.find((action) => action.key === "achievements-reset")
      ?.onClick()
    tree = render()
    expect(
      propsOf(
        tree,
        AlertDialog,
        (item) => item.title === "manager:achievementsConfig.resetTitle",
      ).description,
    ).toBe(german)
  })
})
