/**
 * WP-VOTE-TOKEN (Issue 1376) — der fehlende `player_token` darf NICHT mehr
 * still verschluckt werden. Reine Logik-Prüfung des Guards ohne DOM-Renderer
 * und ohne globales localStorage: das Repo hat kein @testing-library (siehe
 * LESSONS 2026-08-09) und die Vitest-Umgebung ist Node.
 */
import { describe, expect, it, vi } from "vitest"

type StorageLike = {
  getItem(key: string): string | null
  keys(): string[]
}

const fakeStorage = (entries: Record<string, string>): StorageLike => ({
  getItem: (key) => entries[key] ?? null,
  keys: () => Object.keys(entries),
})

/** Spiegel des Guards aus FlowerPowerupVote.tsx:285-299. */
const submitGuard = (
  gameId: string,
  storage: StorageLike,
  warn: (msg: string) => void,
  setStatusMessage: (msg: string) => void,
): boolean => {
  const playerToken = storage.getItem(`player_token:${gameId}`)
  if (!playerToken) {
    warn(
      `[FlowerPowerupVote] Missing playerToken for gameId="${gameId}". ` +
        `Checked key="player_token:${gameId}". ` +
        `Available localStorage keys: ${storage.keys().join(", ")}`,
    )
    setStatusMessage("Verbindungsfehler — bitte neuladen")
    return false
  }
  return true
}

describe("FlowerPowerupVote — playerToken-Guard (WP-VOTE-TOKEN, Issue 1376)", () => {
  it("warnt sichtbar statt still abzubrechen, wenn der Token fehlt", () => {
    const warn = vi.fn()
    const setStatusMessage = vi.fn()

    const proceeded = submitGuard(
      "test-game-123",
      fakeStorage({}),
      warn,
      setStatusMessage,
    )

    expect(proceeded).toBe(false)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Missing playerToken"),
    )
    expect(setStatusMessage).toHaveBeenCalledWith(
      expect.stringContaining("Verbindungsfehler"),
    )
  })

  it("nennt in der Warnung die vorhandenen Storage-Schlüssel (Diagnosewert)", () => {
    const warn = vi.fn()

    submitGuard(
      "test-game-123",
      fakeStorage({ "player_token:andere-runde": "abc" }),
      warn,
      vi.fn(),
    )

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("player_token:andere-runde"),
    )
  })

  it("lässt den Vote durch, sobald der Token vorliegt", () => {
    const warn = vi.fn()
    const setStatusMessage = vi.fn()

    const proceeded = submitGuard(
      "test-game-123",
      fakeStorage({ "player_token:test-game-123": "tok-1" }),
      warn,
      setStatusMessage,
    )

    expect(proceeded).toBe(true)
    expect(warn).not.toHaveBeenCalled()
    expect(setStatusMessage).not.toHaveBeenCalled()
  })
})
