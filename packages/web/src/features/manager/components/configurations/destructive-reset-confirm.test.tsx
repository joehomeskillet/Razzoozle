import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
  ACHIEVEMENTS_REGISTRY,
  TIER_BONUS_DEFAULT,
} from "@razzoozle/common/achievements"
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
  useConfig: () => ({ achievements: mocks.achievements }),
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

  it("sends empty names and descriptions so stored achievement text is cleared", () => {
    mocks.achievements = [
      {
        id: "first_correct",
        enabled: false,
        name: "Pokal",
        description: "Alt",
        threshold: null,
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
      (item) => item.title === "manager:achievementsConfig.resetTitle",
    ).onConfirm()

    const sent = mocks.emit.mock.calls[0]?.[1] as unknown
    const wire = JSON.parse(JSON.stringify(sent)) as {
      config: Record<
        string,
        { name?: string; description?: string; enabled?: boolean; bonus?: number }
      >
    }
    expect(JSON.stringify(wire.config.first_correct)).toContain('"name":""')
    expect(JSON.stringify(wire.config.first_correct)).toContain('"description":""')
    expect(JSON.stringify(wire)).not.toContain("Pokal")

    for (const entry of ACHIEVEMENTS_REGISTRY) {
      const row = wire.config[entry.id]
      expect(row?.name, entry.id).toBe("")
      expect(row?.description, entry.id).toBe("")
      expect(row?.enabled, entry.id).toBe(true)
      expect(row?.bonus, entry.id).toBe(TIER_BONUS_DEFAULT[entry.tier])
    }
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

type FocusDoc = { activeElement: FocusNode | null }

class FocusNode {
  isConnected = true
  disabled = false
  tabIndex = 0
  parentElement: FocusNode | null = null
  children: FocusNode[] = []
  ownerDocument: FocusDoc
  focusCount = 0

  constructor(doc: FocusDoc) {
    this.ownerDocument = doc
  }

  getAttribute(): string | null {
    return null
  }

  focus(): void {
    // A disabled control refuses focus, same as a browser button.
    if (this.disabled || this.tabIndex < 0) return
    this.focusCount += 1
    this.ownerDocument.activeElement = this
  }

  addEventListener(): void {}

  removeEventListener(): void {}

  dispatchEvent(): boolean {
    return false
  }

  querySelectorAll(): FocusNode[] {
    return this.children.flatMap((child) => [child, ...child.querySelectorAll()])
  }
}

function installFocusDom() {
  const doc: FocusDoc = { activeElement: null }
  const previousDocument = globalThis.document
  const previousElement = globalThis.HTMLElement
  globalThis.HTMLElement = FocusNode as unknown as typeof HTMLElement
  globalThis.document = doc as unknown as Document

  const node = () => new FocusNode(doc)
  return {
    doc,
    node,
    field(): FocusNode {
      const input = node()
      doc.activeElement = input
      return input
    },
    group(children: FocusNode[]): FocusNode {
      const parent = node()
      parent.children = children
      for (const child of children) child.parentElement = parent
      return parent
    },
    restore() {
      globalThis.document = previousDocument
      globalThis.HTMLElement = previousElement
    },
  }
}

function clickTarget(onClick: unknown, currentTarget: FocusNode): void {
  if (typeof onClick !== "function") throw new Error("Expected a click handler")
  ;(onClick as (event: { currentTarget: EventTarget | null }) => void)({
    currentTarget,
  })
}

async function flushFocusRestore(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("reset dialogs return focus and name every consequence", () => {
  beforeEach(() => {
    mocks.emit.mockClear()
    mocks.setTheme.mockClear()
    mocks.achievements = []
    i18n.t = (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key
  })

  async function openWithMouse(
    render: () => ReactNode,
    open: (tree: ReactNode, resetButton: FocusNode) => void,
    title: string,
  ) {
    const dom = installFocusDom()
    const field = dom.field()
    const resetButton = dom.node()
    dom.group([dom.node(), resetButton])
    try {
      const closed = render()
      open(closed, resetButton)
      const dialog = propsOf(render(), AlertDialog, (item) => item.title === title)
      expect(dialog.open).toBe(true)
      if (!dialog.onOpenChange) throw new Error("missing onOpenChange")
      dialog.onOpenChange(false)
      await flushFocusRestore()
      expect(dom.doc.activeElement).toBe(resetButton)
      expect(field.focusCount).toBe(0)
      expect(mocks.emit).not.toHaveBeenCalled()
      expect(mocks.setTheme).not.toHaveBeenCalled()
    } finally {
      dom.restore()
    }
  }

  it("returns focus to the clicked skeleton control, not the field the pointer left focused", async () => {
    const render = mount(() => ConfigSkeleton())
    await openWithMouse(
      render,
      (tree, resetButton) => {
        clickTarget(
          findAll(tree, Button).find((button) => button.variant === "danger")?.onClick,
          resetButton,
        )
      },
      "manager:skeleton.reset.title",
    )
  })

  it("focuses the nearest enabled control when the skeleton reset button is waiting on the server", async () => {
    const dom = installFocusDom()
    const render = mount(() => ConfigSkeleton())
    const field = dom.field()
    const exportButton = dom.node()
    const importButton = dom.node()
    const resetButton = dom.node()
    dom.group([exportButton, importButton, resetButton])
    try {
      let tree = render()
      clickTarget(
        findAll(tree, Button).find((button) => button.variant === "danger")?.onClick,
        resetButton,
      )
      tree = render()
      const dialog = propsOf(
        tree,
        AlertDialog,
        (item) => item.title === "manager:skeleton.reset.title",
      )
      dialog.onConfirm()
      tree = render()
      resetButton.disabled = Boolean(
        findAll(tree, Button).find((button) => button.variant === "danger")?.disabled,
      )
      expect(resetButton.disabled).toBe(true)
      dialog.onOpenChange?.(false)
      await flushFocusRestore()
      expect(dom.doc.activeElement).toBe(importButton)
      expect(resetButton.focusCount).toBe(0)
      expect(field.focusCount).toBe(0)
    } finally {
      dom.restore()
    }
  })

  it("returns focus to the clicked achievement control, not the field the pointer left focused", async () => {
    const render = mount(() => ConfigAchievements())
    await openWithMouse(
      render,
      (tree, resetButton) => {
        clickTarget(
          propsOf(tree, ActionFooterCompact).actions.find(
            (action) => action.key === "achievements-reset",
          )?.onClick,
          resetButton,
        )
      },
      "manager:achievementsConfig.resetTitle",
    )
  })

  it("returns focus to the clicked animated-css control, not the field the pointer left focused", async () => {
    const render = mount(() => ConfigDev())
    await openWithMouse(
      render,
      (tree, resetButton) => {
        clickTarget(
          propsOf(tree, ActionFooterCompact).actions.find(
            (action) => action.key === "dev-reset",
          )?.onClick,
          resetButton,
        )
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
