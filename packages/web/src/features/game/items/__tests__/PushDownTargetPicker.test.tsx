/**
 * Unit tests for PushDownTargetPicker — target selection UI for pyramid pushdown item.
 *
 * B3-B5-WP: Tests verify the picker component renders with correct props and
 * that team selection callbacks fire. Full flow testing (modal open/close)
 * is covered by integration tests on the PyramidItemButtons level.
 */

import { render, screen, fireEvent } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import type { FlowerTeamView } from "@razzoozle/web/features/game/components/player/flower-battle.types"
import { PushDownTargetPicker } from "../PushDownTargetPicker"

describe("PushDownTargetPicker", () => {
  const mockTeams: FlowerTeamView[] = [
    { name: "Red", effects: [], previousAttackerTeamId: undefined },
    { name: "Blue", effects: [], previousAttackerTeamId: undefined },
    { name: "Green", effects: [], previousAttackerTeamId: undefined },
  ]

  it("renders with provided candidates", () => {
    const onSelect = vi.fn()
    render(
      <PushDownTargetPicker candidates={mockTeams} onSelect={onSelect} />
    )
    
    // TargetTeamChips renders a title and team options
    expect(screen.getByRole("radiogroup")).toBeInTheDocument()
  })

  it("fires onSelect callback when a team is selected", async () => {
    const onSelect = vi.fn()
    render(
      <PushDownTargetPicker candidates={mockTeams} onSelect={onSelect} />
    )
    
    // Click the first team option
    const redButton = screen.getByTestId("flb-target-option-Red")
    fireEvent.click(redButton)
    
    expect(onSelect).toHaveBeenCalledWith("Red")
  })

  it("renders all candidates", () => {
    const onSelect = vi.fn()
    render(
      <PushDownTargetPicker candidates={mockTeams} onSelect={onSelect} />
    )
    
    expect(screen.getByTestId("flb-target-option-Red")).toBeInTheDocument()
    expect(screen.getByTestId("flb-target-option-Blue")).toBeInTheDocument()
    expect(screen.getByTestId("flb-target-option-Green")).toBeInTheDocument()
  })

  it("handles empty candidates gracefully", () => {
    const onSelect = vi.fn()
    render(
      <PushDownTargetPicker candidates={[]} onSelect={onSelect} />
    )
    
    const radiogroup = screen.getByRole("radiogroup")
    expect(radiogroup).toBeInTheDocument()
    // No team options rendered
    expect(screen.queryByTestId("flb-target-option-Red")).not.toBeInTheDocument()
  })
})
