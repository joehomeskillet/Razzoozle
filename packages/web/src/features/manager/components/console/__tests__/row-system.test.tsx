// Unit tests for Manager Row System API contract (console row components).
//
// Tests verify:
// 1. rowStyles.ts: shared row classes match the console design rules.
//    Measured geometry and colours: __tests__/e2e/listRowHitAreas.spec.ts.
// 2. ListRow.tsx: Interface properties match spec §3.2 (Contract frozen).
// 3. SelectableRow.tsx: role="radio", aria-checked, semantics.
// 4. Badge.tsx: TONES mapping, assignTriggerClass structure; rendered markup (R8).
// 5. FilterPill.tsx: Base classes, aria-pressed, count span; rendered markup (R10).
// 6. assignTriggerClass: Contains required pseudo-element and hover classes.
//
// NOTE: vitest env is 'node' (no jsdom). Assertions verify imports, type signatures,
// class string content, and rendered HTML structure (Badge/FilterPill via
// renderToStaticMarkup). Component implementations (esp. ListRow new props: density,
// selected, expanded, disabled, details, hoverable) are frozen in spec §3.2
// and tested post-W2a/W2b merge. See SDD docs/specs/manager-row-system.md §11.

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import type { ListRowAction, ListRowProps } from "@razzoozle/web/features/manager/components/console"
import {
  rowShellBase,
  rowRestState,
  rowHoverState,
  rowSelectedState,
  rowDisabledState,
  rowFocusState,
  rowBodyFocusState,
  rowTitleClass,
  rowMetaClass,
  rowActionGroupClass,
  rowActionBase,
} from "@razzoozle/web/features/manager/components/console"

import { EmptyState, ListRow, SelectableRow } from "@razzoozle/web/features/manager/components/console"
import type { SelectableRowProps } from "@razzoozle/web/features/manager/components/console/SelectableRow"

import type { BadgeTone } from "@razzoozle/web/components/manager/Badge"
import Badge, { chipBase, assignTriggerClass } from "@razzoozle/web/components/manager/Badge"

import FilterPill from "@razzoozle/web/components/manager/FilterPill"

import { Check as CheckIcon } from "lucide-react"

describe("rowStyles Contract (SDD §3.1, R13)", () => {
  it("rowShellBase contains the transition and no radius: rows share one surface", () => {
    expect(rowShellBase).not.toContain("rounded")
    expect(rowShellBase).toContain("transition-colors")
  })

  it("rowShellBase does NOT contain background or outline-color", () => {
    // State colors (BG/outline) branch exclusively per §3.1, not in base.
    expect(rowShellBase).not.toContain("bg-")
    expect(rowShellBase).not.toContain("outline-")
  })

  it("rowRestState is the plain surface, the lines belong to the list", () => {
    expect(rowRestState).toBe("bg-surface")
  })

  it("rowHoverState only changes the interactive row surface", () => {
    expect(rowHoverState).toBe("enabled:not-aria-disabled:hover:bg-surface-2")
  })

  it("rowSelectedState contains accent-tint bg and an ink bar (exclusive, not additive)", () => {
    expect(rowSelectedState).toContain("bg-accent-tint")
    expect(rowSelectedState).toContain("before:bg-ink")
    expect(rowSelectedState).not.toContain("outline")
    // Selected state is EXCLUSIVE, not layered on rowRestState.
    expect(rowSelectedState).not.toContain("hover:")
  })

  it("rowDisabledState contains opacity-60", () => {
    expect(rowDisabledState).toBe("opacity-60")
  })

  it("rowFocusState and rowBodyFocusState handle focus ring (spec §5)", () => {
    expect(rowFocusState).toContain("focus-visible:outline-2")
    expect(rowFocusState).toContain("focus-visible:outline-brand-primary")
    expect(rowFocusState).toContain("focus-visible:outline-offset-2")

    expect(rowBodyFocusState).toContain("focus-visible:outline-2")
    expect(rowBodyFocusState).toContain("focus-visible:-outline-offset-2")
    expect(rowBodyFocusState).toContain("focus-visible:outline-brand-primary")
  })

  it("rowTitleClass wraps to two lines below sm and truncates from sm (design.md D13)", () => {
    const classes = rowTitleClass.split(" ")
    expect(classes).toContain("max-sm:line-clamp-2")
    expect(classes).toContain("max-sm:break-words")
    expect(classes).toContain("sm:truncate")
    // An unprefixed truncate would force a single line on phones again.
    expect(classes).not.toContain("truncate")
    expect(classes).toContain("min-w-0")
  })

  it("rowTitleClass contains text size and color", () => {
    expect(rowTitleClass).toContain("text-sm")
    expect(rowTitleClass).toContain("font-semibold")
    expect(rowTitleClass).toContain("text-ink")
  })

  it("rowMetaClass contains text-xs and ink-subtle", () => {
    expect(rowMetaClass).toContain("text-xs")
    expect(rowMetaClass).toContain("font-normal")
    expect(rowMetaClass).toContain("text-ink-subtle")
  })

  it("rowActionGroupClass contains flex, shrink-0, and gap-2", () => {
    expect(rowActionGroupClass).toContain("flex")
    expect(rowActionGroupClass).toContain("shrink-0")
    expect(rowActionGroupClass).toContain("items-center")
    expect(rowActionGroupClass).toContain("gap-2")
  })

  it("rowActionBase contains shrink-0 and ink-muted", () => {
    expect(rowActionBase).toContain("shrink-0")
    expect(rowActionBase).toContain("text-ink-muted")
  })
})

describe("ListRow — API contract (SDD §3.2, R12)", () => {
  it("ListRowAction interface has required key, icon, label, onClick", () => {
    const action: ListRowAction = {
      key: "test",
      icon: CheckIcon,
      label: "Test action",
      onClick: () => {},
    }
    expect(action.key).toBeDefined()
    expect(action.icon).toBeDefined()
    expect(action.label).toBeDefined()
    expect(action.onClick).toBeDefined()
  })

  it("ListRowAction accepts optional disabled, title, destructive, className, aria-expanded", () => {
    const action: ListRowAction = {
      key: "edit",
      icon: CheckIcon,
      label: "Edit",
      onClick: () => {},
      disabled: false,
      title: "Edit this item",
      destructive: false,
      className: "hidden sm:inline-flex",
      "aria-expanded": true,
    }
    expect(action.disabled).toBe(false)
    expect(action.title).toBe("Edit this item")
    expect(action.destructive).toBe(false)
    expect(action.className).toBe("hidden sm:inline-flex")
    expect(action["aria-expanded"]).toBe(true)
  })

  it("ListRowProps has required title and optional meta, selection, leading, actions, footer", () => {
    const props: ListRowProps = {
      title: "Quiz title",
      meta: "5 questions",
      selection: null,
      leading: null,
      actions: [],
      footer: null,
    }
    expect(props.title).toBe("Quiz title")
    expect(props.meta).toBe("5 questions")
  })

  it("ListRowProps accepts new optional props: hoverable, selected, expanded, disabled, details, onClick, bodyLabel", () => {
    const props: ListRowProps = {
      title: "Test",
      hoverable: true,
      selected: true,
      expanded: false,
      disabled: false,
      details: null,
      onClick: () => {},
      bodyLabel: "Open quiz",
    }
    expect(props.hoverable).toBe(true)
    expect(props.selected).toBe(true)
    expect(props.expanded).toBe(false)
    expect(props.disabled).toBe(false)
    expect(props.details).toBeNull()
    expect(props.onClick).toBeDefined()
    expect(props.bodyLabel).toBe("Open quiz")
  })

  it("ListRowProps.footer remains backward-compat (full width under title/meta)", () => {
    const props: ListRowProps = {
      title: "With footer",
      footer: <div>Footer content</div>,
    }
    expect(props.footer).toBeDefined()
  })
})

describe("SelectableRow — Radio selection (SDD §3.2, R12)", () => {
  it("SelectableRowProps extends button HTML attributes", () => {
    const props: SelectableRowProps = {
      title: "Quiz option",
      selected: false,
      disabled: false,
    }
    expect(props.title).toBe("Quiz option")
    expect(props.selected).toBe(false)
  })

  it("SelectableRow accepts meta (secondary line)", () => {
    const props: SelectableRowProps = {
      title: "Quiz A",
      meta: "15 questions",
      selected: false,
    }
    expect(props.meta).toBe("15 questions")
  })
})

describe("Rows below sm — readable title, stable height (design.md D13)", () => {
  const action = { key: "edit", icon: CheckIcon, label: "Edit", onClick: () => {} }
  const classesBefore = (markup: string, text: string) =>
    [...markup.slice(0, markup.indexOf(text)).matchAll(/class="([^"]*)"/g)].map((m) =>
      m[1].split(" "),
    )

  it("reserves two title lines in both rows, whatever the title length", () => {
    // The block around title and meta reserves the height, not the title itself.
    for (const Row of [ListRow, SelectableRow]) {
      const block = (markup: string) => classesBefore(markup, "Kurz").at(-2)
      expect(block(renderToStaticMarkup(<Row title="Kurz" meta="1 Frage" />))).toContain("max-sm:min-h-14")
      expect(block(renderToStaticMarkup(<Row title="Kurz" />))).toContain("max-sm:min-h-10")
    }
  })

  it("Wort-Aktion ist nicht gefüllt", () => {
    const markup = renderToStaticMarkup(
      <ListRow title="Quiz" actions={[{ ...action, label: "Join", showLabel: true }, action]} />,
    )
    expect(markup).toContain("<span>Join</span>")
    expect(markup).toContain('aria-label="Join"')
    expect(markup).not.toContain("button-primary")
    // Border and word, the other actions stay plain icons.
    expect(markup.match(/button-secondary/g)).toHaveLength(1)
    expect(markup.match(/button-ghost/g)).toHaveLength(1)
    expect(markup).not.toContain("<span>Edit</span>")
  })

  it("Zeile zeigt kein Symbol vor dem Titel", () => {
    const markup = renderToStaticMarkup(<ListRow title="Quiz" leading={<i>Symbol</i>} />)
    expect(markup).toContain("Quiz")
    expect(markup).not.toContain("Symbol")
    expect(markup).not.toContain("leading")
  })

  it("Löschtaste ist in Ruhe ein graues Symbol und behält Namen und testId", () => {
    const markup = renderToStaticMarkup(
      <ListRow title="Quiz" actions={[{ ...action, label: "Löschen", destructive: true, testId: "row-delete" }]} />,
    )
    expect(markup).toContain('aria-label="Löschen"')
    expect(markup).toContain('data-testid="row-delete"')
    expect(markup).toContain("button-ghost")
    expect(markup).not.toContain("button-danger")

    // A locked button names the reason.
    const locked = renderToStaticMarkup(
      <ListRow title="Quiz" actions={[{ ...action, label: "Löschen", title: "Gehört der Schule", destructive: true, disabled: true }]} />,
    )
    expect(locked).toContain('aria-label="Gehört der Schule"')
    expect(locked).toContain('title="Gehört der Schule"')
    expect(locked).toContain("disabled")
  })

  it("keeps a minimum body width and lets the actions wrap", () => {
    const plain = classesBefore(
      renderToStaticMarkup(<ListRow title="Quiz" actions={[action]} />),
      "Quiz",
    )
    expect(plain.some((c) => c.includes("max-sm:flex-wrap"))).toBe(true)
    expect(plain.some((c) => c.includes("max-sm:min-w-36"))).toBe(true)

    const clickable = classesBefore(
      renderToStaticMarkup(<ListRow title="Quiz" onClick={() => {}} actions={[action]} />),
      "Quiz",
    )
    expect(clickable.some((c) => c.includes("max-sm:min-w-40"))).toBe(true)
  })
})

describe("EmptyState — ein Satz, ein Knopf", () => {
  it("EmptyState zeigt genau einen Satz und höchstens einen Knopf", () => {
    const props = { icon: CheckIcon, headline: "Noch keine Klassen.", hint: "Zweiter Satz." }
    const plain = renderToStaticMarkup(<EmptyState {...props} />)
    expect(plain.replace(/<[^>]*>/g, "")).toBe("Noch keine Klassen.")
    expect(plain).not.toContain("<svg")
    expect(plain).not.toContain("<button")

    const withAction = renderToStaticMarkup(
      <EmptyState {...props} action={{ label: "Klasse anlegen", onClick: () => {} }} />,
    )
    expect(withAction.replace(/<[^>]*>/g, "")).toBe("Noch keine Klassen.Klasse anlegen")
    expect(withAction.match(/<button/g)).toHaveLength(1)
    // The footer keeps the one filled button of the page.
    expect(withAction).not.toContain("button-primary")
  })
})

describe("Badge — Tone system & markup (SDD §7, R8)", () => {
  it("Badge component accepts tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger'", () => {
    const toneNeutral: BadgeTone = "neutral"
    const tonePrimary: BadgeTone = "primary"
    const toneSuccess: BadgeTone = "success"
    const toneWarning: BadgeTone = "warning"
    const toneDanger: BadgeTone = "danger"

    expect([toneNeutral, tonePrimary, toneSuccess, toneWarning, toneDanger]).toContain("neutral")
  })

  it("chipBase contains padding, radius, text scale (shared with LabelChip)", () => {
    expect(chipBase).toContain("inline-flex")
    expect(chipBase).toContain("items-center")
    expect(chipBase).toContain("rounded-full")
    expect(chipBase).toContain("px-2.5")
    expect(chipBase).toContain("py-0.5")
    expect(chipBase).toContain("text-xs")
    expect(chipBase).toContain("font-semibold")
  })

  it("Badge renders with tone=primary: accent-tint bg + accent-contrast text", () => {
    const markup = renderToStaticMarkup(
      <Badge tone="primary">Label</Badge>
    )
    expect(markup).toContain("inline-flex")
    expect(markup).toContain("rounded-full")
    expect(markup.includes("bg-accent-tint") || markup.includes("bg-[var(--accent-tint)]")).toBe(true)
    expect(markup).toContain("text-accent-contrast")
  })

  it("Badge renders with tone=neutral: surface-4 bg + ink-muted text", () => {
    const markup = renderToStaticMarkup(
      <Badge tone="neutral">Neutral</Badge>
    )
    expect(markup).toContain("bg-surface-4")
    expect(markup).toContain("text-ink-muted")
  })

  it("Badge renders with tone=success: status-online colors", () => {
    const markup = renderToStaticMarkup(
      <Badge tone="success">Online</Badge>
    )
    expect(markup.includes("bg-status-online-bg") || markup.includes("bg-[var(--status-online-bg)]")).toBe(true)
    expect(markup.includes("text-status-online-text") || markup.includes("text-[var(--status-online-text)]")).toBe(true)
  })

  it("Badge with tone=danger renders red state colors", () => {
    const markup = renderToStaticMarkup(
      <Badge tone="danger">Error</Badge>
    )
    expect(markup.includes("bg-status-offline-bg") || markup.includes("bg-[var(--status-offline-bg)]")).toBe(true)
    expect(markup.includes("text-status-offline-text") || markup.includes("text-[var(--status-offline-text)]")).toBe(true)
  })

  it("Badge without tone uses defaultTone (surface-4 bg)", () => {
    const markup = renderToStaticMarkup(
      <Badge>Unspecified</Badge>
    )
    expect(markup).toContain("bg-surface-4")
    expect(markup).toContain("text-ink-muted")
  })

  it("Badge with className (and no tone) preserves className, ignores defaultTone", () => {
    const markup = renderToStaticMarkup(
      <Badge className="custom-class">Custom</Badge>
    )
    expect(markup).toContain("custom-class")
    // className replaces defaultTone per spec §7 legacy behavior.
  })
})

describe("FilterPill — Active/inactive markup (SDD §7, R10)", () => {
  it("FilterPill renders with aria-pressed reflecting active state", () => {
    const markupActive = renderToStaticMarkup(
      <FilterPill active onClick={() => {}} count={5}>Filter</FilterPill>
    )
    expect(markupActive).toContain('aria-pressed="true"')
    expect(markupActive.includes("bg-accent-tint") || markupActive.includes("bg-[var(--accent-tint)]")).toBe(true)
    expect(markupActive).toContain("text-accent-contrast")
    expect(markupActive).toContain("outline-2")
    expect(markupActive).toContain("-outline-offset-2")
    expect(markupActive).toContain("outline-brand-primary")
  })

  it("FilterPill inactive renders surface-3 bg with surface-4 hover", () => {
    const markup = renderToStaticMarkup(
      <FilterPill active={false} onClick={() => {}} count={0}>Inactive</FilterPill>
    )
    expect(markup).toContain('aria-pressed="false"')
    expect(markup).toContain("bg-surface-3")
    expect(markup).toContain("text-ink-medium")
    expect(markup).toContain("hover:bg-surface-4")
  })

  it("FilterPill renders count in tabular-nums span when count is defined", () => {
    const markup = renderToStaticMarkup(
      <FilterPill active={false} onClick={() => {}} count={42}>Label</FilterPill>
    )
    expect(markup).toContain("tabular-nums")
    expect(markup).toContain(">42<")
  })

  it("FilterPill without count renders no number span", () => {
    const markup = renderToStaticMarkup(
      <FilterPill active={false} onClick={() => {}}>NoCount</FilterPill>
    )
    expect(markup).not.toContain("tabular-nums")
  })

  it("FilterPill min-h-9 (36px baseline per toolbar-density token-ok, R10)", () => {
    const markup = renderToStaticMarkup(
      <FilterPill active={false} onClick={() => {}}>Height</FilterPill>
    )
    expect(markup).toContain("min-h-9")
    expect(markup).toContain("inline-flex")
  })

  it("FilterPill custom activeClassName replaces default active colors", () => {
    const markup = renderToStaticMarkup(
      <FilterPill active activeClassName="bg-surface-3" onClick={() => {}}>Custom</FilterPill>
    )
    expect(markup).toContain("bg-surface-3")
    // When activeClassName is set, it replaces the default accent colors.
  })
})

describe("assignTriggerClass — Pseudo-element structure (SDD §7, R9)", () => {
  it("assignTriggerClass string is a valid Tailwind class sequence", () => {
    expect(typeof assignTriggerClass).toBe("string")
    expect(assignTriggerClass.length).toBeGreaterThan(0)
  })

  it("assignTriggerClass does not contain min-h-11 (touch area via before:, not padding)", () => {
    // Touch target is 44px but achieved via before pseudo-element inset,
    // not via min-h padding. Ensures tight visual + large hit area (R9).
    expect(assignTriggerClass).not.toContain("min-h-11")
  })

  it("assignTriggerClass contains text-ink-medium and font-medium", () => {
    expect(assignTriggerClass).toContain("text-ink-medium")
    expect(assignTriggerClass).toContain("font-medium")
  })

  it("assignTriggerClass contains relative, border, gap-1, and hover colors", () => {
    expect(assignTriggerClass).toContain("relative")
    expect(assignTriggerClass).toContain("inline-flex")
    expect(assignTriggerClass).toContain("items-center")
    expect(assignTriggerClass).toContain("gap-1")
    expect(assignTriggerClass).toContain("rounded-full")
    expect(assignTriggerClass).toContain("border")
    expect(assignTriggerClass).toContain("border-hairline")
    expect(assignTriggerClass).toContain("px-2")
    expect(assignTriggerClass).toContain("py-0.5")
    expect(assignTriggerClass).toContain("text-xs")
    expect(assignTriggerClass.includes("hover:bg-accent-tint") || assignTriggerClass.includes("hover:bg-[var(--accent-tint)]")).toBe(true)
    expect(assignTriggerClass).toContain("hover:text-accent-contrast")
  })

  it("assignTriggerClass extends the touch target without making a single row taller", () => {
    expect(assignTriggerClass).toContain("before:absolute")
    expect(assignTriggerClass).toContain("before:-inset-y-3")
    expect(assignTriggerClass).not.toContain("my-3")
    expect(assignTriggerClass).toContain("before:content-['']")
  })

  it("assignTriggerClass inherits the shared focus outline", () => {
    expect(assignTriggerClass).not.toContain("focus-visible:outline")
  })
})
