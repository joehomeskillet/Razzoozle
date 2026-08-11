/**
 * WP-VOTE-EXPIRED (Issue 1377) — stille Guards bei `cooldownSec <= 0` und
 * fehlenden Komponenten-Props. Reine Logik-Prüfung der Guards ohne DOM-Renderer,
 * ohne @testing-library, Node-Vitest-Umgebung.
 *
 * Previous: WP-VOTE-TOKEN (Issue 1376) — der fehlende `player_token`.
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

/**
 * Spiegelt die Countdown-Guard aus FlowerPowerupVote.tsx:269-270.
 * Gibt true zurück wenn Selection erlaubt, false wenn blocked.
 */
const selectGuard = (
  cardsDisabled: boolean,
  warn: (msg: string) => void
): boolean => {
  if (cardsDisabled) {
    warn("[FlowerPowerupVote.handleSelect] Guard rejected selection: cardsDisabled=true")
    return false
  }
  return true
}

/**
 * Spiegelt die Submit-Guard aus FlowerPowerupVote.tsx:280-281.
 * Gibt true zurück wenn Submit erlaubt, false wenn blocked.
 */
const submitGuard = (
  selected: boolean,
  cardsDisabled: boolean,
  gameId: string | null,
  storage: StorageLike,
  warn: (msg: string) => void,
  setStatusMessage: (msg: string) => void
): boolean => {
  // Guard 1: Check selection, cardsDisabled, gameId (lines 280-281)
  if (!selected || cardsDisabled || !gameId) {
    warn(
      `[FlowerPowerupVote.handleSubmit] Guard rejected submission: selected=${selected}, cardsDisabled=${cardsDisabled}, gameId=${gameId}`
    )
    return false
  }

  // Guard 2: Check playerToken (lines 285-299)
  const playerToken = storage.getItem(`player_token:${gameId}`)
  if (!playerToken) {
    warn(
      `[FlowerPowerupVote] Missing playerToken for gameId="${gameId}". ` +
        `Checked key="player_token:${gameId}". ` +
        `Available localStorage keys: ${storage.keys().join(", ")}`
    )
    setStatusMessage("Verbindungsfehler — bitte neuladen")
    return false
  }

  return true
}

/**
 * Berechnet den verbleibenden Countdown-Sekunden-Wert.
 * Spiegelt remainingSecondsUntil aus FlowerPowerupVote.tsx:27-31.
 */
const remainingSecondsUntil = (
  expiresAtMs: number,
  offsetMs: number,
  monoNowMs: number
): number => {
  const serverNowEstimate = monoNowMs + (offsetMs || 0)
  const remainingMs = expiresAtMs - serverNowEstimate
  return Number.isFinite(remainingMs) ? Math.max(0, Math.ceil(remainingMs / 1000)) : 0
}

describe("FlowerPowerupVote — playerToken-Guard (WP-VOTE-TOKEN, Issue 1376)", () => {
  it("warnt sichtbar statt still abzubrechen, wenn der Token fehlt", () => {
    const warn = vi.fn()
    const setStatusMessage = vi.fn()

    const proceeded = submitGuard(
      true,
      false,
      "test-game-123",
      fakeStorage({}),
      warn,
      setStatusMessage
    )

    expect(proceeded).toBe(false)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Missing playerToken")
    )
    expect(setStatusMessage).toHaveBeenCalledWith(
      expect.stringContaining("Verbindungsfehler")
    )
  })

  it("nennt in der Warnung die vorhandenen Storage-Schlüssel (Diagnosewert)", () => {
    const warn = vi.fn()

    submitGuard(
      true,
      false,
      "test-game-123",
      fakeStorage({ "player_token:andere-runde": "abc" }),
      warn,
      vi.fn()
    )

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("player_token:andere-runde")
    )
  })

  it("lässt den Vote durch, sobald der Token vorliegt", () => {
    const warn = vi.fn()
    const setStatusMessage = vi.fn()

    const proceeded = submitGuard(
      true,
      false,
      "test-game-123",
      fakeStorage({ "player_token:test-game-123": "tok-1" }),
      warn,
      setStatusMessage
    )

    expect(proceeded).toBe(true)
    expect(warn).not.toHaveBeenCalled()
    expect(setStatusMessage).not.toHaveBeenCalled()
  })
})

describe("FlowerPowerupVote — Countdown-Guard (WP-VOTE-EXPIRED, Issue 1377)", () => {
  describe("selectGuard — handleSelect (Z.269-270)", () => {
    it("blockiert Selection wenn cardsDisabled=true (expired oder locked)", () => {
      const warn = vi.fn()
      const allowed = selectGuard(true, warn)

      expect(allowed).toBe(false)
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("Guard rejected selection")
      )
    })

    it("erlaubt Selection wenn cardsDisabled=false", () => {
      const warn = vi.fn()
      const allowed = selectGuard(false, warn)

      expect(allowed).toBe(true)
      expect(warn).not.toHaveBeenCalled()
    })
  })

  describe("submitGuard — first guard (Z.280-281)", () => {
    it("blockiert wenn selected=false", () => {
      const warn = vi.fn()
      const allowed = submitGuard(false, false, "game-1", fakeStorage({}), warn, vi.fn())

      expect(allowed).toBe(false)
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("Guard rejected submission")
      )
    })

    it("blockiert wenn cardsDisabled=true (expired oder locked)", () => {
      const warn = vi.fn()
      const allowed = submitGuard(true, true, "game-1", fakeStorage({}), warn, vi.fn())

      expect(allowed).toBe(false)
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("cardsDisabled=true")
      )
    })

    it("blockiert wenn gameId=null", () => {
      const warn = vi.fn()
      const allowed = submitGuard(true, false, null, fakeStorage({}), warn, vi.fn())

      expect(allowed).toBe(false)
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("gameId=null")
      )
    })

    it("blockiert wenn gameId=empty string", () => {
      const warn = vi.fn()
      const allowed = submitGuard(true, false, "", fakeStorage({}), warn, vi.fn())

      expect(allowed).toBe(false)
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("gameId=")
      )
    })
  })

  describe("remainingSecondsUntil — countdown calculation", () => {
    it("berechnet korrekt mit gültigem offsetMs", () => {
      // Server: jetzt = 1000ms, expiresAt = 5000ms → 4s remaining
      // offset = 0
      const remaining = remainingSecondsUntil(5000, 0, 1000)
      expect(remaining).toBe(4)
    })

    it("rundet auf bei Millisekunden-Rest", () => {
      // Server: jetzt = 1000ms, expiresAt = 3500ms → 2.5s → ceil = 3s
      const remaining = remainingSecondsUntil(3500, 0, 1000)
      expect(remaining).toBe(3)
    })

    it("gibt 0 zurück wenn Zeit abgelaufen", () => {
      // Server: jetzt = 5000ms, expiresAt = 3000ms → negativ → max(0, ceil(...)) = 0
      const remaining = remainingSecondsUntil(3000, 0, 5000)
      expect(remaining).toBe(0)
    })

    it("berücksichtigt offsetMs korrekt bei Uhr-Sync", () => {
      // Wenn offsetMs negativ ist (Client-Uhr zu schnell), wird Countdown vergrößert
      // Beispiel: expiresAt=5000, monoNow=1000, offsetMs=-500 (Server ist 500ms früher)
      // serverNowEstimate = 1000 + (-500) = 500, remainingMs = 5000 - 500 = 4500 → 5s
      const remaining = remainingSecondsUntil(5000, -500, 1000)
      expect(remaining).toBe(5)
    })

    it("gibt 0 zurück bei nicht-endlichem remainingMs", () => {
      const remaining = remainingSecondsUntil(Infinity, 0, 1000)
      expect(remaining).toBe(0)
    })
  })

  describe("submitGuard — integration tests", () => {
    it("lässt den Vote durch wenn alle Bedingungen erfüllt sind", () => {
      const warn = vi.fn()
      const setStatusMessage = vi.fn()

      const allowed = submitGuard(
        true, // selected
        false, // cardsDisabled (not expired, not locked)
        "game-123",
        fakeStorage({ "player_token:game-123": "valid-token" }),
        warn,
        setStatusMessage
      )

      expect(allowed).toBe(true)
      expect(warn).not.toHaveBeenCalled()
      expect(setStatusMessage).not.toHaveBeenCalled()
    })

    it("blockiert komplett wenn mehrere Guards fehlschlagen (first guard wins)", () => {
      const warn = vi.fn()
      const setStatusMessage = vi.fn()

      // selected=false, cardsDisabled=true, gameId=null, token missing
      const allowed = submitGuard(
        false,
        true,
        null,
        fakeStorage({}),
        warn,
        setStatusMessage
      )

      expect(allowed).toBe(false)
      // Sollte die erste fehlgeschlagene Guard melden (selected=false)
      expect(warn).toHaveBeenCalledOnce()
    })
  })
})
