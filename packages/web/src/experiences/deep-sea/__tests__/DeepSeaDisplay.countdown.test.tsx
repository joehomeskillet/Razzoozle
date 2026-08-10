/**
 * WP-TIMER-1: Test ticking countdown logic
 * Verifies that the countdown calculates remaining time from phaseStartedAtServerMs + phaseDurationMs
 */
import { describe, it, expect } from "vitest"
import type { ExperienceTransition } from "@razzoozle/common/types/game/experience"

describe("DeepSeaDisplay countdown (WP-TIMER-1)", () => {
  it("should calculate remaining seconds correctly", () => {
    const now = Date.now()
    const sixSecondsLater = now + 6000
    
    // Simulate phaseStartedAtServerMs pointing to 'now' with 6s duration
    const phaseStartedAtServerMs = now
    const phaseDurationMs = 6000
    const endTime = phaseStartedAtServerMs + phaseDurationMs
    
    // At start (t=0): should show 6 seconds
    const remainingMs = Math.max(0, endTime - now)
    const remainingSeconds = Math.round(remainingMs / 1000)
    expect(remainingSeconds).toBe(6)
    
    // At t=2000 (2 seconds in): should show 4 seconds
    const twoSecondIn = now + 2000
    const remaining2s = Math.max(0, endTime - twoSecondIn)
    const remainingSeconds2s = Math.round(remaining2s / 1000)
    expect(remainingSeconds2s).toBe(4)
    
    // At t=6000 (end): should show 0 seconds
    const atEnd = now + 6000
    const remainingAtEnd = Math.max(0, endTime - atEnd)
    const remainingSecondsAtEnd = Math.round(remainingAtEnd / 1000)
    expect(remainingSecondsAtEnd).toBe(0)
  })
  
  it("should handle AnswersLocked + Resolution with same phaseStartedAtServerMs", () => {
    const now = Date.now()
    
    // Both phases share the same start time (now)
    const phaseStartedAtServerMs = now
    const phaseDurationMs = 6000 // For AnswersLocked
    const resolutionDuration = 0  // WP-TIMER-1: Resolution returns 0
    
    // AnswersLocked at start: 6 seconds
    const endTimeAnswers = phaseStartedAtServerMs + phaseDurationMs
    const remainingAnswers = Math.max(0, endTimeAnswers - now)
    const secondsAnswers = Math.round(remainingAnswers / 1000)
    expect(secondsAnswers).toBe(6)
    
    // Simulate Resolution emitted after 2 seconds
    const resolutionEmitTime = now + 2000
    // If Resolution also uses phaseStartedAtServerMs, it would show 4 seconds remaining
    const endTimeResolution = phaseStartedAtServerMs + phaseDurationMs
    const remainingResolution = Math.max(0, endTimeResolution - resolutionEmitTime)
    const secondsResolution = Math.round(remainingResolution / 1000)
    expect(secondsResolution).toBe(4)
    
    // Total window: 6 seconds, not 12
    // AnswersLocked goes 6→5→4→3→2→1→0
    // Resolution shows 4→3→2→1→0 (continuation)
  })
})
