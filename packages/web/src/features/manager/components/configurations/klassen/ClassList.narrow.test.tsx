import { Children, isValidElement, type ReactElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import OverflowMenu from "@razzoozle/web/components/manager/OverflowMenu"
import ListRow from "@razzoozle/web/features/manager/components/console/ListRow"
import type { ListRowAction } from "@razzoozle/web/features/manager/components/console"
import ClassList from "./ClassList"

vi.mock("../labels/useLabelManager", () => ({
  useLabelManager: () => ({ labels: [] }),
}))
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const HIDE_BELOW_600 = "max-[600px]:hidden"
const HIDE_FROM_600 = "min-[600px]:hidden"

const classes = [
  { id: 1, name: "Testklasse 3a", createdAt: "2026-01-01", studentCount: 2, active: true },
  { id: 2, name: "Testklasse 3b", createdAt: "2026-01-01", studentCount: 4, active: false },
]

type RowProps = {
  title?: ReactNode
  actions?: ListRowAction[]
  overflow?: ReactNode
}

function capture(render: () => ReactNode) {
  let tree: ReactNode
  function Probe() {
    tree = render()
    return null
  }
  renderToStaticMarkup(<Probe />)
  return tree
}

function classRows(tree: ReactNode) {
  const rows: ReactElement<RowProps>[] = []
  const walk = (node: ReactNode) => {
    Children.forEach(node, (child) => {
      if (!isValidElement(child)) return
      if (child.type === ListRow) rows.push(child as ReactElement<RowProps>)
      walk((child.props as { children?: ReactNode }).children)
    })
  }
  walk(tree)
  return rows
}

function menuOf(row: ReactElement<RowProps>) {
  const wrapper = row.props.overflow
  if (!isValidElement<{ className?: string; children?: ReactNode }>(wrapper)) {
    throw new Error("class row has no overflow menu")
  }
  const menu = Children.only(wrapper.props.children)
  if (!isValidElement<{ actions?: ListRowAction[] }>(menu) || menu.type !== OverflowMenu) {
    throw new Error("overflow is not the shared OverflowMenu")
  }
  return { wrapper, menu }
}

const handlers = () => ({
  onToggleSingleAction: vi.fn(),
  onEditClass: vi.fn(),
  onDeleteClass: vi.fn(),
  onAddStudent: vi.fn(),
  onEditStudent: vi.fn(),
  onDeleteStudent: vi.fn(),
})

describe("ClassList on a narrow screen", () => {
  it("keeps only expand inline below 600px and puts the other actions in the overflow menu", () => {
    const calls = handlers()
    const rows = classRows(capture(() => ClassList({ classes, ...calls })))

    expect(rows.map((row) => row.props.title)).toEqual(["Testklasse 3a", "Testklasse 3b"])

    for (const row of rows) {
      const actions = row.props.actions ?? []
      const inline = actions.filter((action) => action.className !== HIDE_BELOW_600)
      expect(inline.map((action) => action.label)).toEqual(["common:expand"])
      expect(inline[0]?.["aria-expanded"]).toBe(false)

      const { wrapper, menu } = menuOf(row)
      expect(wrapper.props.className).toBe(HIDE_FROM_600)
      const menuActions = menu.props.actions ?? []
      const hidden = actions.filter((action) => action.className === HIDE_BELOW_600)
      expect(menuActions.map((action) => action.label)).toEqual(hidden.map((action) => action.label))
      expect(menuActions.map((action) => action.onClick)).toEqual(hidden.map((action) => action.onClick))
      expect(menuActions.at(-1)?.destructive).toBe(true)
    }

    const active = menuOf(rows[0]!).menu.props.actions ?? []
    const inactive = menuOf(rows[1]!).menu.props.actions ?? []
    expect(active.map((action) => action.label)).toEqual([
      "manager:classes.deactivate",
      "manager:classes.editClass",
      "manager:classes.deleteClass",
    ])
    expect(inactive[0]?.label).toBe("manager:classes.activate")

    active[0]?.onClick()
    active[1]?.onClick()
    const click = { currentTarget: null }
    active[2]?.onClick(click)
    inactive[0]?.onClick()
    expect(calls.onToggleSingleAction).toHaveBeenNthCalledWith(1, 1, "deactivate")
    expect(calls.onToggleSingleAction).toHaveBeenNthCalledWith(2, 2, "activate")
    expect(calls.onEditClass).toHaveBeenCalledWith({ id: 1, name: "Testklasse 3a" })
    expect(calls.onDeleteClass).toHaveBeenCalledWith({ id: 1, name: "Testklasse 3a" }, click)
  })

  it("renders the real overflow trigger for keyboard and screen readers, closed until opened", () => {
    const html = renderToStaticMarkup(<ClassList classes={classes} {...handlers()} />)
    const buttons = html.match(/<button[^>]*>/g) ?? []
    const byLabel = (label: string) => buttons.filter((tag) => tag.includes(`aria-label="${label}"`))

    expect(byLabel("common:expand")).toHaveLength(2)
    expect(byLabel("common:expand").every((tag) => !tag.includes(HIDE_BELOW_600))).toBe(true)
    for (const label of [
      "manager:classes.deactivate",
      "manager:classes.activate",
      "manager:classes.editClass",
      "manager:classes.deleteClass",
    ]) {
      expect(byLabel(label).length).toBeGreaterThan(0)
      expect(byLabel(label).every((tag) => tag.includes(HIDE_BELOW_600))).toBe(true)
    }

    const triggers = byLabel("manager:quizz.moreActions")
    expect(triggers).toHaveLength(2)
    expect(triggers.every((tag) => tag.includes('aria-haspopup="menu"') && tag.includes('aria-expanded="false"'))).toBe(true)
    expect(html).not.toContain('role="menuitem"')
    expect(html).toContain("Testklasse 3a")
    expect(html).toContain("Testklasse 3b")
    expect(html).toContain("max-sm:line-clamp-2")
  })
})

// Viewport, keyboard and placement: e2e/class-list-narrow.spec.ts.
// The unit job stays browser-free and does not launch Chromium.
