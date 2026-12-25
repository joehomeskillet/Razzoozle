import { createDomDocument, type DomElement, flushAct } from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { Edit } from "lucide-react"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, expect, it, vi } from "vitest"
import OverflowMenu from "./OverflowMenu"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const descendants = (node: DomElement): DomElement[] =>
  node.children
    .filter((child): child is DomElement => !!child && typeof child === "object" && "tagName" in child)
    .flatMap((child) => [child, ...descendants(child)])

const propsOf = (node: DomElement) => {
  const key = Object.keys(node).find((key) => key.startsWith("__reactProps$"))!
  return Reflect.get(node, key)
}

afterEach(() => vi.unstubAllGlobals())

it.each([true, false])("opens, runs actions and restores focus (native popover: %s)", async (native) => {
  const doc = createDomDocument()
  const showPopover = vi.fn()
  const createElement = doc.createElement
  const rect = { top: 150, bottom: 194, left: 176, right: 220 }
  let triggerVisible = true
  doc.createElement = (tag) => {
    const node = createElement(tag)
    Object.defineProperty(node, "parentElement", { get: () => node.parentNode })
    return Object.assign(node, {
      ...(native && { showPopover }),
      contains: (target: unknown) => node === target || descendants(node).some((child) => child === target),
      closest: (selector: string) => {
        for (let parent = node.parentNode; parent; parent = parent.parentNode) {
          if (selector === "[role=dialog]" && parent.getAttribute("role") === "dialog") return parent
        }
        return null
      },
      querySelectorAll: () => descendants(node).filter((child) =>
        child.getAttribute("role") === "menuitem" && !child.hasAttribute("disabled")),
      focus: () => { doc.activeElement = node },
      getClientRects: () => triggerVisible ? [rect] : [],
      getBoundingClientRect: () => tag === "button" ? rect : { top: 100, bottom: 500, left: 36, right: 354 },
      scrollHeight: 44,
      offsetHeight: 46,
      clientHeight: 44,
      offsetWidth: 160,
      clientTop: 1,
      clientLeft: 1,
      scrollTop: 0,
      scrollLeft: 0,
    })
  }
  Object.assign(doc, {
    createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
    createTextNode: (value: string) => ({ nodeType: 3, nodeValue: value }),
  })
  Object.assign(doc.defaultView, { innerWidth: 390, innerHeight: 844 })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("getComputedStyle", () => ({ overflowY: "visible" }))
  const onAction = vi.fn()
  const outside = doc.createElement("div")
  const host = doc.createElement("div")
  host.setAttribute("role", "dialog")
  doc.body.appendChild(host)
  doc.body.appendChild(outside)
  const root = createRoot(host as unknown as HTMLElement)
  try {
    await flushAct(() => root.render(
      <OverflowMenu actions={[{ key: "edit", label: "Edit", icon: Edit, onClick: onAction }]} />,
    ))
    const trigger = descendants(host).find((node) => node.getAttribute("aria-haspopup") === "menu")!
    const open = () => act(() => propsOf(trigger).onClick())
    const currentMenu = () => descendants(host).find((node) => node.getAttribute("role") === "menu")
    const checkClosed = () => {
      expect(currentMenu()).toBeUndefined()
      expect(doc.activeElement).toBe(trigger)
    }

    open()
    const menu = currentMenu()!
    const action = descendants(menu).find((node) => node.getAttribute("role") === "menuitem")!
    expect(showPopover).toHaveBeenCalledTimes(native ? 1 : 0)
    expect(doc.activeElement).toBe(action)
    if (!native) {
      expect(menu.parentNode).toBe(host)
      expect(menu.style).toMatchObject({ top: "97px", left: "23px" })
    }
    act(() => propsOf(action).onClick())
    expect(onAction).toHaveBeenCalledOnce()
    checkClosed()

    open()
    if (native) {
      act(() => propsOf(currentMenu()!).onToggle({ newState: "closed", currentTarget: currentMenu() }))
    } else {
      const [, onPointerDown] = vi.mocked(doc.addEventListener).mock.calls.filter(([event]) => event === "pointerdown").at(-1)!
      act(() => Reflect.apply(onPointerDown, null, [{ target: currentMenu() }]))
      expect(currentMenu()).toBeDefined()
      act(() => Reflect.apply(onPointerDown, null, [{ target: outside }]))
    }
    checkClosed()

    open()
    const [, onKeyDown] = vi.mocked(doc.defaultView.addEventListener).mock.calls.filter(([event]) => event === "keydown").at(-1)!
    const stopPropagation = vi.fn()
    act(() => Reflect.apply(onKeyDown, null, [{
      key: "Escape", target: doc.activeElement, preventDefault: vi.fn(), stopPropagation,
    }]))
    expect(stopPropagation).toHaveBeenCalledOnce()
    checkClosed()

    open()
    triggerVisible = false
    const [, onResize] = vi.mocked(doc.defaultView.addEventListener).mock.calls.filter(([event]) => event === "resize").at(-1)!
    act(() => Reflect.apply(onResize, null, [{ target: doc.defaultView }]))
    expect(Boolean(currentMenu())).toBe(false)
  } finally {
    act(() => root.unmount())
  }
})
