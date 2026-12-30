// Mobile drawer keyboard navigation, portal token pinning and heading outline.
// Vitest env is node (no jsdom): Radix is stubbed as always-open pass-throughs
// and the keyboard test mounts through the shared DOM shim.

import { act, type HTMLAttributes, type PropsWithChildren } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { Play } from "lucide-react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import PageHeader from "@razzoozle/web/components/manager/PageHeader"
import {
  createDomDocument,
  type DomDocument,
  type DomElement,
} from "@razzoozle/web/experiences/shared/test-utils/dom-shim"
import ConsoleShell from "@razzoozle/web/features/manager/components/console/ConsoleShell"
import { listMotion } from "../listMotion"
import { useManagerStore } from "@razzoozle/web/features/game/stores/manager"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("motion/react", () => ({
  useReducedMotion: () => true,
  motion: {
    section: ({ children, className }: HTMLAttributes<HTMLElement>) => (
      <section className={className}>{children}</section>
    ),
  },
}))

vi.mock("@radix-ui/react-dialog", () => {
  const Pass = ({ children }: PropsWithChildren) => <>{children}</>
  return {
    Root: Pass,
    Trigger: Pass,
    Portal: Pass,
    Overlay: () => null,
    Title: Pass,
    Close: Pass,
    Content: ({ children, className }: HTMLAttributes<HTMLElement>) => (
      <div data-testid="drawer" className={className}>
        {children}
      </div>
    ),
  }
})

vi.mock("@radix-ui/react-dropdown-menu", () => {
  const Pass = ({ children }: PropsWithChildren) => <>{children}</>
  return {
    Root: Pass,
    Trigger: Pass,
    Portal: Pass,
    Label: Pass,
    Item: Pass,
    Content: ({ children, className }: HTMLAttributes<HTMLElement>) => (
      <div data-testid="admin-menu" className={className}>
        {children}
      </div>
    ),
  }
})

const NAV = ["play", "running", "results", "quiz", "design"].map((key) => ({
  key,
  label: key,
  icon: Play,
}))

const shell = (activeKey = "play") => (
  <ConsoleShell
    brand="Brand"
    title="Manager"
    nav={NAV}
    activeKey={activeKey}
    onSelect={() => {}}
  >
    <PageHeader title="Page" />
  </ConsoleShell>
)

let doc: DomDocument
let isDesktop = false

const elements = (node: DomElement): DomElement[] =>
  node.children
    .filter(
      (child): child is DomElement =>
        typeof child === "object" && child !== null && "tagName" in child,
    )
    .flatMap((child) => [child, ...elements(child)])

beforeEach(() => {
  isDesktop = false
  doc = createDomDocument()
  const { createElement } = doc
  // The shim has no focus, selector or text-node support; add what this uses.
  const create = (tag: string) => {
    const element = createElement(tag)
    return Object.assign(element, {
      focus: () => {
        doc.activeElement = element
      },
      scrollTo: () => {},
      insertBefore: (child: DomElement, next: DomElement) => {
        element.children.splice(element.children.indexOf(next), 0, child)
        child.parentNode = element
      },
      querySelectorAll: (selector: string) => {
        expect(selector).toBe('[role="tab"]')
        return elements(element).filter((el) => el.getAttribute("role") === "tab")
      },
    })
  }
  Object.assign(doc, {
    createElement: create,
    createElementNS: (_namespace: string, tag: string) => create(tag),
    createTextNode: (text: string) => ({ nodeType: 3, nodeValue: text }),
  })
  Object.assign(doc.defaultView, {
    setTimeout,
    clearTimeout,
    matchMedia: () => ({
      matches: isDesktop,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  })
  vi.stubGlobal("document", doc)
  vi.stubGlobal("window", doc.defaultView)
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it("staggers only the first batch in each tab and forgets visits on logout", () => {
  const container = doc.createElement("div")
  const root = createRoot(container as unknown as HTMLElement)
  const show = (tab: string, count: number) => {
    act(() => root.render(
      <ConsoleShell brand="Brand" title="Manager" nav={NAV} activeKey={tab} onSelect={() => {}}>
        <div ref={listMotion(tab, count)}>
          {Array.from({ length: count }, (_, i) => <div data-row={i} key={i} />)}
        </div>
      </ConsoleShell>,
    ))
    return elements(container).filter((el) => el.hasAttribute("data-row"))
      .map((el) => Reflect.get(el.style, "animationDelay"))
  }
  useManagerStore.setState({ token: "session" })
  try {
    show("quiz", 0)
    expect(show("quiz", 6)).toEqual(["0ms", "30ms", "60ms", "90ms", "120ms", "120ms"])
    show("quiz", 0)
    expect(show("quiz", 1)).toEqual([undefined])
    expect(show("play", 1)).toEqual(["0ms"])
    expect(show("quiz", 1)).toEqual([undefined])
    act(() => useManagerStore.getState().logout())
    expect(show("play", 1)).toEqual(["0ms"])
  } finally {
    act(() => root.unmount())
  }
})

it("does not replay the entry animation when the same rows are sorted", () => {
  const rows = [0, 1].map(() => Object.assign(new EventTarget(), {
    style: { animation: "", animationDelay: "" },
  }))
  const list = { children: rows } as unknown as HTMLElement
  listMotion("sort", rows.length)(list)
  expect(rows.map((row) => row.style.animationDelay)).toEqual(["0ms", "30ms"])
  for (const [index, row] of rows.entries()) {
    const event = new Event(index === 0 ? "animationend" : "animationcancel")
    row.dispatchEvent(Object.assign(event, { animationName: "console-enter" }))
  }
  rows.reverse()
  listMotion("sort", rows.length)(list)
  for (const row of rows) {
    expect(row.style.animation).toBe("")
    expect(row.style.animationDelay).toBe("")
  }
})

describe("ConsoleShell mobile drawer keyboard navigation", () => {
  it("steps from the focused tab, not from the active one", () => {
    const container = doc.createElement("div")
    const root = createRoot(container as unknown as HTMLElement)
    act(() => root.render(shell()))

    const tablist = elements(container).find(
      (el) => el.getAttribute("role") === "tablist",
    )!
    const tabs = elements(tablist).filter(
      (el) => el.getAttribute("role") === "tab",
    )
    expect(tabs).toHaveLength(NAV.length)

    const propsKey = Object.keys(tablist).find((key) =>
      key.startsWith("__reactProps"),
    )!
    const press = (key: string) => {
      act(() =>
        Reflect.get(tablist, propsKey).onKeyDown({
          key,
          currentTarget: tablist,
          preventDefault: () => {},
        }),
      )
      return tabs.indexOf(doc.activeElement!)
    }

    // Nothing focused yet: start from the active tab (index 0).
    expect(press("ArrowDown")).toBe(1)
    expect(press("ArrowDown")).toBe(2)
    expect(press("ArrowDown")).toBe(3)
    expect(press("ArrowUp")).toBe(2)
    expect(press("End")).toBe(4)
    expect(press("ArrowDown")).toBe(0)
    expect(press("ArrowUp")).toBe(4)

    act(() => root.unmount())
  })
})

describe("ConsoleShell roving tab stop", () => {
  const tabStops = (html: string) =>
    [...html.matchAll(/<button[^>]*role="tab"[^>]*tabindex="0"[^>]*id="([^"]*)"/g)].map(
      (match) => match[1].split("-tab-")[1],
    )

  it.each([
    ["mobile drawer", false, "results", "results"],
    ["mobile drawer without an active entry", false, "profile", "play"],
    // Drawer content is stubbed as always open, so desktop renders both lists.
    ["desktop tabs without an active entry", true, "profile", "play"],
  ])("keeps one entry of the %s reachable", (_name, desktop, active, stop) => {
    isDesktop = desktop
    const stops = tabStops(renderToStaticMarkup(shell(active)))

    expect(stops).toEqual(desktop ? [stop, stop] : [stop])
  })
})

describe("ConsoleShell portals", () => {
  const classesOf = (html: string, testId: string) =>
    new RegExp(`data-testid="${testId}" class="([^"]*)"`)
      .exec(html)?.[1]
      .split(" ")

  it("pins the console tokens on the mobile drawer", () => {
    expect(classesOf(renderToStaticMarkup(shell()), "drawer")).toContain(
      "console-shell",
    )
  })

  it("pins the console tokens on the admin menu", () => {
    isDesktop = true
    expect(classesOf(renderToStaticMarkup(shell()), "admin-menu")).toContain(
      "console-shell",
    )
  })
})

it("is a work scene on the console surface while mounted", () => {
  const container = doc.createElement("div")
  const root = createRoot(container as unknown as HTMLElement)
  const html = doc.createElement("html")
  Object.assign(doc, { documentElement: html })
  const attributes = () => ["data-scene", "data-surface"].map((name) => html.getAttribute(name))
  const before = attributes()

  act(() => root.render(shell()))
  expect(attributes()).toEqual(["work", "console"])
  act(() => root.unmount())
  expect(attributes()).toEqual(before)
})

it("lists the drawer groups without framed boxes", () => {
  const html = renderToStaticMarkup(shell())
  const drawer = html.slice(html.indexOf('data-testid="drawer"'))
  expect(drawer).toContain("manager:tabs.groups.operations")
  expect(drawer).not.toMatch(/class="[^"]*\boutline-line\b/)
})

describe("ConsoleShell heading outline", () => {
  it.each([true, false])(
    "leaves the page title as the only h1 (desktop: %s)",
    (desktop) => {
      isDesktop = desktop
      const html = renderToStaticMarkup(shell())

      expect([...html.matchAll(/<h1[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual([
        "Page",
      ])
    },
  )
})
