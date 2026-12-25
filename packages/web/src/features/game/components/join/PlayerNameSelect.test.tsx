import {
  createDomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import { act } from "react"
import { createRoot } from "react-dom/client"
import { expect, it, vi } from "vitest"
import PlayerNameSelect from "./PlayerNameSelect"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

function descendants(node: DomElement): DomElement[] {
  return node.children
    .filter((child): child is DomElement => !!child && typeof child === "object" && "tagName" in child)
    .flatMap((child) => [child, ...descendants(child)])
}

function propsOf(node: DomElement) {
  const key = Object.keys(node).find((key) => key.startsWith("__reactProps$"))!
  return Reflect.get(node, key)
}

it("navigates joined names, leaves with Escape and selects the keyboard row after hover", () => {
  const doc = createDomDocument()
  const createElement = doc.createElement
  Object.assign(doc, {
    createTextNode: (value: string) => ({ nodeType: 3, nodeValue: value }),
    createElement: (tag: string) => {
      const node = createElement(tag)
      return Object.assign(node, { focus: () => { doc.activeElement = node } })
    },
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  const container = doc.createElement("div")
  const root = createRoot(container as unknown as HTMLElement)
  const onChange = vi.fn()

  try {
    act(() => root.render(
      <PlayerNameSelect
        roster={[
          { studentId: 10, displayName: "Ada", alreadyJoined: false },
          { studentId: 20, displayName: "Ben", alreadyJoined: true },
          { studentId: 30, displayName: "Cleo", alreadyJoined: false },
        ]}
        value={null}
        onChange={onChange}
      />,
    ))

    const nodes = descendants(container)
    const search = nodes.find((node) => node.tagName === "INPUT")!
    const list = nodes.find((node) => node.getAttribute("role") === "listbox")!
    const [first, joined, last] = descendants(list).filter(
      (node) => node.getAttribute("role") === "option",
    )
    const focusList = () => act(() => {
      doc.activeElement = list
      propsOf(list).onFocus()
    })
    const press = (key: string) => act(() => propsOf(list).onKeyDown({
      key,
      target: list,
      currentTarget: list,
      preventDefault: vi.fn(),
    }))
    const activeId = () => list.getAttribute("aria-activedescendant")

    focusList()
    expect(activeId()).toBe(first.getAttribute("id"))
    press("ArrowDown")
    expect(activeId()).toBe(joined.getAttribute("id"))
    expect(joined.getAttribute("aria-disabled")).toBe("true")
    press("Enter")
    expect(onChange).not.toHaveBeenCalled()
    expect(doc.activeElement).toBe(list)

    press("Escape")
    expect(activeId()).toBeNull()
    expect(doc.activeElement).toBe(search)

    focusList()
    press("ArrowUp")
    expect(activeId()).toBe(last.getAttribute("id"))
    act(() => propsOf(first).onMouseEnter?.({ target: first }))
    expect(activeId()).toBe(last.getAttribute("id"))
    press("Enter")
    expect(onChange.mock.calls).toEqual([[30]])
    // The next step gets the focus, see Username.
    expect(doc.activeElement).not.toBe(search)
    expect(descendants(container)).not.toContain(list)
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
