import RowSelectionControl from "@razzoozle/web/components/manager/RowSelectionControl"
import { SelectionBar } from "@razzoozle/web/components/manager/SelectionBar"
import {
  createDomDocument,
  type DomElement,
  flushAct,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import { useEntitySelection } from "@razzoozle/web/features/manager/hooks/useEntitySelection"
import managerDe from "@razzoozle/web/locales/de/manager.json"
import { createInstance } from "i18next"
import { Power, PowerOff, Trash2 } from "lucide-react"
import { act, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"

const descendants = (node: DomElement): DomElement[] =>
  node.children
    .filter((child): child is DomElement => !!child && typeof child === "object" && "tagName" in child)
    .flatMap((child) => [child, ...descendants(child)])

const propsOf = (node: DomElement) => {
  const key = Object.keys(node).find((name) => name.startsWith("__reactProps$"))!
  return Reflect.get(node, key)
}

const textOf = (node: unknown): string => {
  const { children, nodeValue, textContent } = node as DomElement & {
    nodeValue?: string
    textContent?: string
  }
  if (nodeValue) return nodeValue
  if (textContent) return textContent
  return (children ?? []).map(textOf).join("")
}

let root: Root | undefined

const mount = async (node: ReactNode, width = 1366) => {
  const doc = createDomDocument()
  const createElement = doc.createElement
  doc.createElement = (tag) => {
    const element = createElement(tag)
    Object.defineProperty(element, "parentElement", { get: () => element.parentNode })
    return Object.assign(element, {
      contains: (target: unknown) => element === target || descendants(element).some((child) => child === target),
      focus: () => { doc.activeElement = element },
      getBoundingClientRect: () => ({ top: 0, bottom: 44, left: 0, right: 44 }),
      getClientRects: () => [{}],
      querySelectorAll: () => descendants(element).filter((child) => child.getAttribute("role") === "menuitem"),
      showPopover: () => {},
    })
  }
  Object.assign(doc, {
    createElementNS: (_namespace: string, tag: string) => doc.createElement(tag),
    createTextNode: (value: string) => ({ nodeType: 3, nodeValue: value }),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
  vi.stubGlobal("getComputedStyle", () => ({ overflowY: "visible" }))
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: width >= Number(/min-width: (\d+)rem/.exec(query)![1]) * 16,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  const i18n = createInstance()
  await i18n.init({
    lng: "de",
    fallbackLng: false,
    ns: ["manager"],
    resources: { de: { manager: managerDe } },
  })
  const container = doc.createElement("div")
  root = createRoot(container as unknown as HTMLElement)
  const render = (next: ReactNode) =>
    flushAct(() => root?.render(<I18nextProvider i18n={i18n}>{next}</I18nextProvider>))
  await render(node)
  return {
    doc,
    render,
    all: () => descendants(container),
    text: () => textOf(container),
    checkbox: () => descendants(container).find((node) => node.getAttribute("id") === "select-all")!,
    toolbar: () => descendants(container).find((node) => node.getAttribute("role") === "toolbar"),
    button: (name: string) =>
      descendants(container).find((node) =>
        node.tagName === "BUTTON" && (node.getAttribute("aria-label") ?? textOf(node)) === name),
    click: (node: DomElement | undefined) => act(async () => propsOf(node!).onClick({})),
  }
}

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.unstubAllGlobals()
})

const ids = ["a", "b", "c"]
const calls = vi.fn()
const actions: ListRowAction[] = [
  { key: "activate", icon: Power, label: "Aktivieren", onClick: () => calls("activate") },
  { key: "deactivate", icon: PowerOff, label: "Deaktivieren", onClick: () => calls("deactivate") },
  { key: "delete", icon: Trash2, label: "Löschen", destructive: true, testId: "bulk-delete", onClick: () => calls("delete") },
]

const bar = (props: Partial<Parameters<typeof SelectionBar>[0]> = {}) => (
  <SelectionBar
    id="select-all"
    label="Ergebnisse"
    selectedCount={2}
    totalCount={3}
    allSelected={false}
    someSelected
    onToggleAll={() => {}}
    onClear={() => {}}
    actions={actions}
    {...props}
  />
)

const List = ({ shown = ids, existing = ids, workspace = false }: { shown?: string[]; existing?: string[]; workspace?: boolean }) => {
  const selection = useEntitySelection(shown, existing)
  return (
    <>
      {bar({
        selectedCount: selection.selected.size,
        hiddenCount: workspace ? selection.hiddenCount : undefined,
        totalCount: shown.length,
        allSelected: selection.allSelected,
        someSelected: selection.someSelected,
        onToggleAll: selection.toggleAll,
        onClear: selection.clear,
      })}
      {shown.map((id) => (
        <RowSelectionControl
          key={id}
          checked={selection.isSelected(id)}
          onChange={() => selection.toggle(id)}
          ariaLabel={id}
          data-testid={id}
        />
      ))}
    </>
  )
}

const tick = async (view: Awaited<ReturnType<typeof mount>>, id: string) => {
  const box = view.all().find((node) => node.getAttribute("data-testid") === id)!
  await act(async () => propsOf(box).onChange({}))
}

it("Teilauswahl: Kästchen ist indeterminate, ein Klick wählt alle", async () => {
  const view = await mount(<List />)
  const box = view.checkbox() as DomElement & { indeterminate?: boolean }
  expect(box.indeterminate).toBe(false)

  await tick(view, "b")
  expect(box.indeterminate).toBe(true)
  expect(box.getAttribute("aria-label")).toBe("Alle auswählen")

  await act(async () => propsOf(box).onChange({}))
  expect(propsOf(box).checked).toBe(true)
  expect(box.indeterminate).toBe(false)
  expect(view.text()).toContain("3 ausgewählt")
  expect(view.checkbox()).toBe(box)
})

it("drei Aktionen unter 640 px liegen im Mehr-Menü und lösen dieselben Aufrufe aus", async () => {
  const wide = await mount(bar())
  for (const { label } of actions) await wide.click(wide.button(label))
  const expected = calls.mock.calls.splice(0)
  expect(expected).toEqual([["activate"], ["deactivate"], ["delete"]])
  expect(wide.button("Weitere Optionen")).toBeUndefined()
  await act(async () => root?.unmount())

  const narrow = await mount(bar(), 639)
  for (const { label } of actions) {
    expect(narrow.button(label)).toBeUndefined()
    await narrow.click(narrow.button("Weitere Optionen"))
    expect(narrow.button(label)?.getAttribute("role")).toBe("menuitem")
    await narrow.click(narrow.button(label))
  }
  expect(calls.mock.calls.splice(0)).toEqual(expected)
})

it("unter 640 px steht eine einzelne Aktion als Wort", async () => {
  const view = await mount(bar({ actions: actions.slice(2) }), 390)
  expect(textOf(view.button("Löschen"))).toBe("Löschen")
  expect(view.button("Löschen")?.getAttribute("data-testid")).toBe("bulk-delete")
  expect(view.button("Weitere Optionen")).toBeUndefined()
  // The word stays as the name of the X.
  expect(view.button("Auswahl aufheben")).toBeDefined()
})

it("Auf dem Tablet stehen drei Aktionen als Wörter, vier im Mehr-Menü", async () => {
  const three = await mount(bar(), 820)
  expect(three.button("Deaktivieren")).toBeDefined()
  await act(async () => root?.unmount())

  const assign: ListRowAction = { key: "assign", icon: Power, label: "Klasse zuordnen", onClick: () => {} }
  const four = await mount(bar({ actions: [...actions, assign] }), 820)
  expect(four.button("Deaktivieren")).toBeUndefined()
  expect(four.button("Weitere Optionen")).toBeDefined()
})

it("nennt bei einer gesperrten Aktion den Grund", async () => {
  const view = await mount(bar({
    actions: [{ ...actions[2], disabled: true, title: "Einen Moment …" }],
  }))
  const button = view.button("Einen Moment …")
  expect(button?.getAttribute("title")).toBe("Einen Moment …")
  expect(propsOf(button!).disabled).toBe(true)
})

it("SelectionBar: role=\"toolbar\" erst ab 1, die Zahl steht genau einmal", async () => {
  const view = await mount(<List />)
  expect(view.toolbar()).toBeUndefined()
  // The names of the three rows follow the bar.
  expect(view.text()).toBe("Alle auswählenabc")
  expect(view.button("Löschen")).toBeUndefined()

  await tick(view, "a")
  const toolbar = view.toolbar()!
  expect(toolbar.getAttribute("aria-label")).toBe("Ergebnisse")
  expect(textOf(toolbar).match(/\d+/g)).toEqual(["1"])
  expect(textOf(toolbar)).not.toContain("Alle auswählen")
  const live = view.all().find((node) => node.getAttribute("aria-live") === "polite")!
  expect(textOf(live)).toBe("1 ausgewählt")
})

it("Filter ohne Treffer bei 2 Ausgewählten: Leiste und «Auswahl aufheben» bleiben", async () => {
  const onClear = vi.fn()
  const view = await mount(bar({ totalCount: 0, onClear }))
  expect(textOf(view.toolbar())).toContain("2 ausgewählt")
  await view.click(view.button("Auswahl aufheben"))
  expect(onClear).toHaveBeenCalledOnce()
  await act(async () => root?.unmount())

  const empty = await mount(bar({ totalCount: 0, selectedCount: 0, someSelected: false }))
  expect(empty.all()).toEqual([])
})

it("Ein Filter behält ausgeblendete Einträge, «Alle» gilt nur für die sichtbaren", async () => {
  const view = await mount(<List />)
  const show = (shown: string[], existing = ids) =>
    view.render(<List shown={shown} existing={existing} />)
  const toggleAll = () => act(async () => propsOf(view.checkbox()).onChange({}))
  await tick(view, "a")
  await tick(view, "b")

  await show([])
  expect(textOf(view.toolbar())).toContain("2 ausgewählt")
  expect(view.button("Auswahl aufheben")).toBeDefined()
  await toggleAll()
  expect(textOf(view.toolbar())).toContain("2 ausgewählt")

  await show(["c"])
  await toggleAll()
  expect(textOf(view.toolbar())).toContain("3 ausgewählt")
  await toggleAll()
  expect(textOf(view.toolbar())).toContain("2 ausgewählt")

  // "b" was deleted. Only that makes the selection smaller.
  await show(["c"], ["a", "c"])
  expect(textOf(view.toolbar())).toContain("1 ausgewählt")
})

it("zählt ausgeblendete Einträge getrennt vom Zustand der sichtbaren Auswahl", async () => {
  const view = await mount(<List workspace />)
  await tick(view, "a")
  await view.render(<List workspace shown={["b", "c"]} />)
  expect(view.text()).toContain("1 ausgeblendet")
  expect(view.checkbox().getAttribute("aria-label")).toBe("Alle sichtbaren")
  expect(propsOf(view.checkbox()).checked).toBe(false)
  expect(propsOf(view.checkbox())["aria-checked"]).toBeUndefined()
  await tick(view, "select-all")
  expect(view.text()).toContain("3 ausgewählt")
  expect(view.text()).toContain("1 ausgeblendet")
  expect(propsOf(view.checkbox()).checked).toBe(true)
  await view.render(<List workspace shown={[]} />)
  expect(propsOf(view.checkbox()).disabled).toBe(true)
  expect(view.text()).toContain("3 ausgeblendet")
})

it("Auswahl aufheben setzt den Fokus auf das Kästchen", async () => {
  const view = await mount(<List />)
  await tick(view, "a")
  await view.click(view.button("Auswahl aufheben"))
  expect(view.toolbar()).toBeUndefined()
  expect(view.doc.activeElement).toBe(view.checkbox())
})
