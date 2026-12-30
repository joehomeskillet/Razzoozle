import { Children, isValidElement, type ReactElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { Segmented } from "./Segmented"

const options = [
  { value: 2, label: "Two" },
  { value: 3, label: "Three", disabled: true },
] as const

type Props = Record<string, unknown> & { children?: ReactNode }

/** The elements Segmented returns for the number 3, in document order. */
const elements = (onChange: (value: 2 | 3) => void) => {
  const found: ReactElement<Props>[] = []
  const collect = (node: ReactNode) =>
    Children.forEach(node, (child) => {
      if (!isValidElement<Props>(child)) return
      found.push(child)
      collect(child.props.children)
    })
  const Probe = () => {
    collect(Segmented<2 | 3>({ label: "Teams", value: 3, options, onChange }))
    return null
  }
  renderToStaticMarkup(<Probe />)
  return found
}
const classesOf = (element: ReactElement<Props>) => String(element.props.className).split(" ")

describe("Segmented", () => {
  it("keeps a hidden legend accessible and supports disabling the whole group", () => {
    const html = renderToStaticMarkup(
      <Segmented label="Teams" hideLabel value={2} options={options} onChange={vi.fn()} disabled testId="teams" />,
    )

    expect(html).toMatch(/<fieldset\b[^>]* disabled=""/)
    expect(html).toContain('data-testid="teams"')
    expect(html).toContain('<legend class="sr-only">Teams</legend>')
  })

  it("uses a tinted surface and ink border for the selected option only", () => {
    const [two, three] = elements(vi.fn()).filter(({ type }) => type === "span").map(classesOf)

    expect(three).toEqual(expect.arrayContaining(["border-2", "border-ink", "bg-accent-tint"]))
    expect(three).not.toContain("bg-brand-primary")
    expect(two).toContain("border-ink-subtle")
    expect(two).not.toContain("border-ink")
    expect(two).not.toContain("bg-accent-tint")
  })

  it("reports the number 2, not its text", () => {
    const onChange = vi.fn()
    const radios = elements(onChange).filter(({ type }) => type === "input")

    expect(radios.map(({ props }) => props.checked)).toEqual([false, true])
    ;(radios[0].props.onChange as () => void)()
    expect(onChange).toHaveBeenCalledExactlyOnceWith(2)
  })

  it("shows one focus ring, on the visible option, and changes colours at once", () => {
    const all = elements(vi.fn())
    const [radio] = all.filter(({ type }) => type === "input").map(classesOf)
    const [option] = all.filter(({ type }) => type === "span").map(classesOf)

    expect(radio).toContain("focus-visible:outline-none")
    expect(option).toContain("peer-focus-visible:outline-2")
    expect(option.filter((name) => name.startsWith("transition"))).toEqual([])
  })
})
