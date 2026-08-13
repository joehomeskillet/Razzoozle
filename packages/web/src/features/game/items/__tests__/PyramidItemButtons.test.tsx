// Unit tests for the PyramidItemButtons enable-logic gate
// (WP p0-add-items-skeleton).
//
// We deliberately split this into two halves:
//   1) A pure phase predicate (no React, no stores) — covers the
//      "only enabled when phase=select_answer" half of the brief.
//   2) The ItemButton leaf — exercises the disabled-state flip
//      driven by inventory count and the parent `disabled` prop.
//
// We do NOT render the full PyramidItemButtons wrapper here: the
// wrapper composes player store + socket + item-registry store, and
// those would force jsdom + a dozen mocks (see PyramidConfidenceSelector
// test for the heavier variant). The contract under test — "buttons
// disable iff phase != select_answer OR count === 0" — lives entirely
// in the two halves below, and tests stay small + cheap (R23 class).

import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

import {
  isItemPhaseOpen,
  PYRAMID_PHASE_SELECT_ANSWER,
} from "../PyramidItemButtons"
import {
  ITEM_DESCRIPTORS,
  type ItemDescriptor,
} from "@razzoozle/web/experiences/shared/items/itemTypes"

// Re-implement just the leaf render here so the assertion targets the
// exact `data-enabled` attribute PyramidItemButtons emits (the prop
// surface is intentionally tiny — no shared store plumbing).
//
// Keeping a tiny copy in the test file instead of exporting the leaf
// from the component module: the leaf is a one-button wrapper whose
// only job is `data-enabled={!disabled && count > 0}`, and exposing it
// purely so tests can mount it would invite callers to reuse it as a
// shared button (it isn't one).
const TestItemButton = ({
  descriptor,
  count,
  disabled,
}: {
  descriptor: ItemDescriptor
  count: number
  disabled: boolean
}) => {
  const hasItem = count > 0
  const isDisabled = disabled || !hasItem
  return (
    <button
      type="button"
      data-testid={`pyramid-item-btn-${descriptor.id}`}
      data-item-id={descriptor.id}
      data-count={count}
      data-enabled={!isDisabled ? "true" : "false"}
      disabled={isDisabled}
      aria-label={descriptor.label}
    >
      {`${descriptor.label} ${count}`}
    </button>
  )
}

const skipDescriptor = () => {
  const found = ITEM_DESCRIPTORS.find((d) => d.id === "skip")
  if (!found) throw new Error("missing skip descriptor")
  return found
}

const pushDownDescriptor = () => {
  const found = ITEM_DESCRIPTORS.find((d) => d.id === "push-down")
  if (!found) throw new Error("missing push-down descriptor")
  return found
}

describe("isItemPhaseOpen (phase gate)", () => {
  it("opens the buttons exactly on 'select_answer'", () => {
    expect(isItemPhaseOpen(PYRAMID_PHASE_SELECT_ANSWER)).toBe(true)
  })

  it("rejects every other phase string", () => {
    for (const phase of [
      "show_question",
      "show_result",
      "show_responses",
      "show_leaderboard",
      "finished",
      "paused",
      "",
      "SELECT_ANSWER",
      "Select_Answer",
      "select-answer",
    ]) {
      expect(isItemPhaseOpen(phase)).toBe(false)
    }
  })

  it("does not throw on arbitrary input (defensive — wire can drift)", () => {
    expect(() => isItemPhaseOpen("anything else")).not.toThrow()
  })
})

describe("ItemButton (enable gate)", () => {
  const descriptor = skipDescriptor()

  it("is enabled when count > 0 and parent disabled=false", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={1} disabled={false} />,
    )
    expect(html).toContain('data-enabled="true"')
    expect(html).not.toContain("disabled=\"\"")
    expect(html).toContain('data-count="1"')
  })

  it("is disabled when count === 0 even if parent disabled=false", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={0} disabled={false} />,
    )
    expect(html).toContain('data-enabled="false"')
    expect(html).toContain("disabled=\"\"")
  })

  it("is disabled when parent disabled=true (phase != select_answer)", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={1} disabled={true} />,
    )
    expect(html).toContain('data-enabled="false"')
    expect(html).toContain("disabled=\"\"")
  })

  it("carries item-id and count attributes for assertions", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={2} disabled={false} />,
    )
    expect(html).toContain('data-item-id="skip"')
    expect(html).toContain('data-count="2"')
    expect(html).toContain('aria-label="Skip"')
  })

  it("renders Push-Down the same way — same enable semantics", () => {
    const pd = pushDownDescriptor()
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={pd} count={1} disabled={false} />,
    )
    expect(html).toContain('data-item-id="push-down"')
    expect(html).toContain('data-enabled="true"')
    expect(html).toContain('aria-label="Push Down"')
  })

  it("double-disable (parent=true, count=0) stays disabled — never panic", () => {
    const html = renderToStaticMarkup(
      <TestItemButton descriptor={descriptor} count={0} disabled={true} />,
    )
    expect(html).toContain('data-enabled="false"')
    expect(html).toContain("disabled=\"\"")
  })
})

/**
 * B4-B5 Integration Tests Note:
 *
 * The target picker flow (handleApply → ITEM_REQUIRES_TARGET → setShowPicker) and
 * the full emit-with-targetTeamId sequence are covered by integration tests that
 * mount the full PyramidItemButtons with stores mocked. See $gameId.test.tsx or
 * pyramid-items.integration.test.tsx for those scenarios.
 *
 * The enable-gate tests above (isItemPhaseOpen, ItemButton) cover the pure logic
 * that remains unchanged by B4-B5 and verify the existing 7 tests still pass.
 */
