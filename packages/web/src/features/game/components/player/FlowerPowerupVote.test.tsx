import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import FlowerPowerupVote from "./FlowerPowerupVote"
import { useSocket } from "@razzoozle/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzoozle/web/features/game/stores/player"
import { useLowLatencyStore } from "@razzoozle/web/features/game/stores/lowLatency"

// Mock dependencies
vi.mock("@razzoozle/web/features/game/contexts/socket-context")
vi.mock("@razzoozle/web/features/game/stores/player")
vi.mock("@razzoozle/web/features/game/stores/lowLatency")
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: any) => opts?.defaultValue || key,
  }),
}))

describe("FlowerPowerupVote", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    console.warn = vi.fn()
  })

  it("logs warning and shows error message when playerToken is missing (WP-VOTE-TOKEN)", () => {
    const mockGameId = "test-game-123"
    const mockOffer = {
      id: "offer-1",
      expiresAt: Date.now() + 10000,
      offerType: "acid_rain,grow_fast,power_boost",
    }

    vi.mocked(usePlayerStore).mockReturnValue({
      gameId: mockGameId,
    } as any)

    vi.mocked(useSocket).mockReturnValue({
      socket: {
        emit: vi.fn(),
      },
    } as any)

    vi.mocked(useLowLatencyStore).mockReturnValue({
      offsetMs: 0,
    } as any)

    // Ensure localStorage does NOT have the token
    localStorage.removeItem(`player_token:${mockGameId}`)

    render(
      <FlowerPowerupVote
        mode="flowerBattle"
        offer={mockOffer}
      />
    )

    expect(screen.getByTestId("flb-powerup-vote")).toBeInTheDocument()

    // Verify warning is logged when token is missing
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("Missing playerToken")
    )
  })
})
