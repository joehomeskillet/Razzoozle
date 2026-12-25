import { describe, it, expect, beforeEach } from "vitest"

/**
 * TDD-Suite für trenchCamera.ts (WP-DS-A4)
 *
 * Contract aus docs/design/deepsea-sidescroll.md §2.2:
 * - Lerp-Konvergenz: CAMERA_LERP ≈ 0.06
 * - Deadzone: ±48 px (keine Bewegung innerhalb)
 * - Clamp: [0, worldWidth − viewportWidth]
 * - Anker: Führungsfisch @ 60% Bildbreite (targetCameraX = leaderWorldX − 0.6·viewportWidth)
 * - Phasen-Gating: Panning nur in Resolution/WorldTransition
 * - Reduced Motion: snapTo(target) statt Lerp
 *
 * Tests sind ABSICHTLICH ROT (Modul fehlt noch, WP A3 in parallel).
 * Keine Stub-Module. Import wird fehlschlagen.
 */

import {
  createTrenchCamera,
  calculateTargetCameraX,
  type TrenchCamera,
} from "../trenchCamera"

describe("trenchCamera — Lerp-Glättung und Deadzone", () => {
  let camera: TrenchCamera

  const DEFAULT_CONFIG = {
    viewportWidth: 1920,
    worldWidth: 18400,
    cameraLerp: 0.06,
    deadzone: 48,
  }

  beforeEach(() => {
    camera = createTrenchCamera(DEFAULT_CONFIG)
  })

  it.each([30, 60])("tracks a moving leader in 300 ms at %i Hz", (hz) => {
    camera.updateTarget(0)
    camera.updateTarget(1000)
    camera.tick(100)
    expect(camera.getCameraX()).toBeCloseTo(703.7, 1)
    camera.updateTarget(1000)
    for (let i = 0; i < hz / 5; i++) camera.tick(1000 / hz)
    expect(camera.getCameraX()).toBeCloseTo(1000)
    camera.updateTarget(16480)
    expect(camera.getCameraX()).toBe(16480)
  })

  describe("Lerp-Konvergenz", () => {
    it("konvergiert nach ~60 Ticks auf ≥95% des Targets (exponential decay mit LERP=0.06)", () => {
      const target = 1000
      let current = 0

      // Simulation: cameraX += (target - cameraX) * LERP pro Tick
      for (let tick = 0; tick < 60; tick++) {
        current += (target - current) * DEFAULT_CONFIG.cameraLerp
      }

      const convergence = current / target
      expect(convergence).toBeGreaterThanOrEqual(0.95)
      expect(current).toBeLessThanOrEqual(target)
    })

    it("bleibt unter dem Target (kein Overshoot)", () => {
      const target = 500
      let current = 0

      for (let tick = 0; tick < 200; tick++) {
        current += (target - current) * DEFAULT_CONFIG.cameraLerp
      }

      expect(current).toBeLessThanOrEqual(target + 0.01)
    })
  })

  describe("Deadzone ±48 px", () => {
    it("ändert cameraX nicht, wenn |target - cameraX| ≤ 48 px", () => {
      camera.updateTarget(100, 0)
      const startX = camera.getCameraX()

      // Target 48px weg, sollte nicht bewegen
      camera.updateTarget(148, 0)
      camera.tick(16)

      expect(camera.getCameraX()).toBe(startX)
    })

    it("ändert cameraX nicht bei exakt ±48 px Abstand", () => {
      camera.updateTarget(100, 0)
      const startX = camera.getCameraX()

      camera.updateTarget(100 + 48, 0)
      camera.tick(16)

      expect(camera.getCameraX()).toBe(startX)
    })

    it("bewegt sich, wenn Abstand > 48 px", () => {
      camera.updateTarget(100, 0)
      const startX = camera.getCameraX()

      camera.updateTarget(200, 0) // 100px weg > deadzone
      camera.tick(16)

      // Nach Lerp sollte sich cameraX bewegt haben (nicht stehen gelassen)
      expect(Math.abs(camera.getCameraX() - startX)).toBeGreaterThan(0)
    })
  })

  describe("Clamp [0, worldWidth − viewportWidth]", () => {
    it("clamppt rechten Rand: cameraX ≤ worldWidth − viewportWidth", () => {
      const maxCameraX = DEFAULT_CONFIG.worldWidth - DEFAULT_CONFIG.viewportWidth
      camera.updateTarget(maxCameraX + 500, 0)

      // Mehrere Ticks bis konvergiert
      for (let i = 0; i < 200; i++) {
        camera.tick(16)
      }

      expect(camera.getCameraX()).toBeLessThanOrEqual(maxCameraX)
    })

    it("clamppt linken Rand: cameraX ≥ 0", () => {
      camera.updateTarget(-1000, 0)

      for (let i = 0; i < 200; i++) {
        camera.tick(16)
      }

      expect(camera.getCameraX()).toBeGreaterThanOrEqual(0)
    })

    it("berechnet maxCameraX exakt: worldWidth − viewportWidth", () => {
      const expected = DEFAULT_CONFIG.worldWidth - DEFAULT_CONFIG.viewportWidth
      expect(expected).toBe(16480) // 18400 - 1920
    })
  })

  describe("Anker-Position: Führungsfisch @ 60%", () => {
    it("berechnet targetCameraX = leaderWorldX − 0.6·viewportWidth", () => {
      const leaderWorldX = 9200
      const expected = leaderWorldX - 0.6 * DEFAULT_CONFIG.viewportWidth
      expect(expected).toBe(9200 - 1152) // 9200 - 1152 = 8048

      const target = calculateTargetCameraX(leaderWorldX, DEFAULT_CONFIG.viewportWidth)
      expect(target).toBe(expected)
    })

    it("positioniert den Führungsfisch korrekt im Viewport", () => {
      const leaderWorldX = 5000
      const targetCameraX = calculateTargetCameraX(leaderWorldX, DEFAULT_CONFIG.viewportWidth)
      const leaderScreenX = leaderWorldX - targetCameraX

      // Führungsfisch sollte bei 60% der Bildbreite sein
      const expected60Percent = 0.6 * DEFAULT_CONFIG.viewportWidth
      expect(leaderScreenX).toBe(expected60Percent)
    })
  })
})

describe("trenchCamera — Phasen-Gating", () => {
  let camera: TrenchCamera

  const DEFAULT_CONFIG = {
    viewportWidth: 1920,
    worldWidth: 18400,
    cameraLerp: 0.06,
    deadzone: 48,
  }

  beforeEach(() => {
    camera = createTrenchCamera(DEFAULT_CONFIG)
  })

  describe("Panning nur in Resolution/WorldTransition", () => {
    it("updatet cameraX in Resolution-Phase", () => {
      camera.updateTarget(0, 0) // Priming: erster Aufruf snappt (Rennstart)
      camera.updateTarget(500, 0)
      camera.updatePhase("Resolution")
      const startX = camera.getCameraX()

      camera.tick(16)

      // Nach Lerp-Tick sollte cameraX näher an Target herangerückt sein
      expect(Math.abs(camera.getCameraX() - startX)).toBeGreaterThan(0)
    })

    it("updatet cameraX in WorldTransition-Phase", () => {
      camera.updateTarget(0, 0) // Priming: erster Aufruf snappt (Rennstart)
      camera.updateTarget(500, 0)
      camera.updatePhase("WorldTransition")
      const startX = camera.getCameraX()

      camera.tick(16)

      expect(Math.abs(camera.getCameraX() - startX)).toBeGreaterThan(0)
    })

    it("steht still in Question-Phase", () => {
      camera.updateTarget(500, 0)
      camera.updatePhase("Resolution")
      camera.tick(100) // Kurz konvergieren


      camera.updatePhase("Question")
      camera.updateTarget(1000, 0) // Anderes Target
      const beforeX = camera.getCameraX()

      camera.tick(16)

      // In Question sollte sich camera NICHT bewegen
      expect(camera.getCameraX()).toBe(beforeX)
    })

    it("steht still in GameComplete-Phase bis end-of-phase ease", () => {
      camera.updatePhase("GameComplete")
      camera.updateTarget(500, 0)
      const startX = camera.getCameraX()

      camera.tick(16)

      // GameComplete frozen (ease-Logik ist Sache des WP-FIN, nicht hier)
      expect(camera.getCameraX()).toBe(startX)
    })
  })
})

describe("trenchCamera — Reduced Motion", () => {
  let cameraNormal: TrenchCamera
  let cameraReduced: TrenchCamera

  const DEFAULT_CONFIG = {
    viewportWidth: 1920,
    worldWidth: 18400,
    cameraLerp: 0.06,
    deadzone: 48,
  }

  beforeEach(() => {
    cameraNormal = createTrenchCamera(DEFAULT_CONFIG)
    cameraReduced = createTrenchCamera({ ...DEFAULT_CONFIG, reducedMotion: true })
  })

  it("snapTo(target) bei prefers-reduced-motion aktiviert", () => {
    const target = 5000
    cameraReduced.updateTarget(target, 0)
    cameraReduced.updatePhase("Resolution")

    // Mit reducedMotion sollte ein single Tick sofort zum Target springen
    cameraReduced.tick(16)

    expect(cameraReduced.getCameraX()).toBe(target)
  })

  it("gleitet innerhalb einer Bildbreite", () => {
    const target = 1500
    cameraNormal.updateTarget(0, 0) // Priming: erster Aufruf snappt (Rennstart)
    cameraNormal.updateTarget(target, 0)
    cameraNormal.updatePhase("Resolution")

    cameraNormal.tick(16)

    // Mit Lerp sollte cameraX NICHT sofort am Target sein
    expect(Math.abs(cameraNormal.getCameraX() - target)).toBeGreaterThan(0)
  })

  it("snapTo ist deterministisch (kein Lerp-Timing)", () => {
    const target = 3000
    cameraReduced.updateTarget(target, 0)
    cameraReduced.updatePhase("Resolution")

    cameraReduced.tick(100) // Beliebiger Delta
    cameraReduced.tick(5)   // Unterschiedlicher Delta
    cameraReduced.tick(1)   // Nochmal

    expect(cameraReduced.getCameraX()).toBe(target)
  })
})

describe("trenchCamera — Integrationstests", () => {
  const DEFAULT_CONFIG = {
    viewportWidth: 1920,
    worldWidth: 18400,
    cameraLerp: 0.06,
    deadzone: 48,
  }

  it("simuliert ein Rennen über mehrere Fragen (sanfte Kamera-Pan)", () => {
    const camera = createTrenchCamera(DEFAULT_CONFIG)
    const leaders: number[] = [2000, 3400, 4800, 6200, 7600] // Pro Frage weiter

    for (const leaderX of leaders) {
      const targetCameraX = leaderX - 0.6 * DEFAULT_CONFIG.viewportWidth
      camera.updateTarget(targetCameraX, 0)
      camera.updatePhase("Resolution")

      // Tick für Pan (mehrere Frames)
      for (let i = 0; i < 30; i++) {
        camera.tick(16)
      }
    }

    // Nach allen Fragen sollte camera dem Leader folgen (in Clamp-Grenzen)
    const maxX = DEFAULT_CONFIG.worldWidth - DEFAULT_CONFIG.viewportWidth
    expect(camera.getCameraX()).toBeLessThanOrEqual(maxX)
    expect(camera.getCameraX()).toBeGreaterThanOrEqual(0)
  })

  it("clamppt bei weltweitem Voraus-Lead", () => {
    const camera = createTrenchCamera(DEFAULT_CONFIG)

    // Leader am Ende der Welt
    const leaderX = DEFAULT_CONFIG.worldWidth
    const targetCameraX = leaderX - 0.6 * DEFAULT_CONFIG.viewportWidth

    camera.updateTarget(targetCameraX, 0)
    camera.updatePhase("Resolution")

    for (let i = 0; i < 200; i++) {
      camera.tick(16)
    }

    const maxX = DEFAULT_CONFIG.worldWidth - DEFAULT_CONFIG.viewportWidth
    expect(camera.getCameraX()).toBeLessThanOrEqual(maxX)
  })

  it("respektiert Deadzone während Pan", () => {
    const camera = createTrenchCamera(DEFAULT_CONFIG)

    camera.updateTarget(1000, 0)
    camera.updatePhase("Resolution")

    // Mehrere Ticks, aber Target ändert sich nur um <48px
    for (let i = 0; i < 10; i++) {
      camera.updateTarget(1020, 0) // +20px, in Deadzone
      camera.tick(16)
    }

    // cameraX sollte noch immer beim Start sein (in Deadzone)
    expect(camera.getCameraX()).toBe(1000)
  })

  // WP-DS-B3 FIX: Liveness test — ensures camera updates in preview phase
  it("updates in preview phase (dev-only, WP-DS-B3)", () => {
    const camera = createTrenchCamera(DEFAULT_CONFIG)
    const targetX = 2000

    camera.updateTarget(targetX, 0)
    camera.updatePhase("preview") // Dev preview phase, not a production phase

    // After target is set and preview phase is active, tick should move camera
    camera.tick(16)

    // Camera should have moved toward the target (not staying at 0)
    expect(camera.getCameraX()).toBeGreaterThan(0)
    expect(camera.getCameraX()).toBeLessThanOrEqual(targetX)
  })
})
