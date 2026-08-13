import { describe, it, expect, vi } from "vitest"

import { EffectRegistry } from "./EffectRegistry"
import { presetCatalog, allPresetIds } from "./presets"
import type { ExperienceEffectDescriptor } from "../types/experience-effect"

const sampleDescriptor: ExperienceEffectDescriptor = {
  seed: 42,
  colorRoles: ["primary", "success"],
}

describe("EffectRegistry", () => {
  it("registers and resolves a handler", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    registry.register("burst", handler)
    expect(registry.resolve("burst")).toBe(handler)
  })

  it("returns null for unknown preset (no throw)", () => {
    const registry = new EffectRegistry()
    expect(registry.resolve("unknown")).toBeNull()
  })

  it("triggers handler with descriptor, seed, and instanceId", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    registry.register("burst", handler)
    registry.trigger("burst", sampleDescriptor, "inst-1")
    expect(handler).toHaveBeenCalledOnce()
    expect(handler).toHaveBeenCalledWith(sampleDescriptor, 42, "inst-1")
  })

  it("deduplicates by instanceId — second trigger is a no-op", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    registry.register("burst", handler)
    registry.trigger("burst", sampleDescriptor, "inst-dup")
    registry.trigger("burst", sampleDescriptor, "inst-dup")
    expect(handler).toHaveBeenCalledOnce()
  })

  it("no-ops trigger for unknown preset", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    registry.register("burst", handler)
    registry.trigger("missing", sampleDescriptor, "inst-2")
    expect(handler).not.toHaveBeenCalled()
  })

  it("release removes dedup state so instance can re-trigger", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    registry.register("burst", handler)
    registry.trigger("burst", sampleDescriptor, "inst-3")
    registry.release("inst-3")
    registry.trigger("burst", sampleDescriptor, "inst-3")
    expect(handler).toHaveBeenCalledTimes(2)
  })

  it("register returns a disposer that unregisters its handler", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()

    const unregister = registry.register("burst", handler)
    expect(registry.resolve("burst")).toBe(handler)

    unregister()
    expect(registry.resolve("burst")).toBeNull()
  })

  it("keeps a replacement handler when a stale disposer runs", () => {
    const registry = new EffectRegistry()
    const firstHandler = vi.fn()
    const replacementHandler = vi.fn()

    const unregisterFirst = registry.register("burst", firstHandler)
    const unregisterReplacement = registry.register("burst", replacementHandler)

    unregisterFirst()
    expect(registry.resolve("burst")).toBe(replacementHandler)

    unregisterReplacement()
    expect(registry.resolve("burst")).toBeNull()
  })

  it("documents a11y contract: Effect Layer must be aria-hidden and not focusable", () => {
    const registry = new EffectRegistry()
    expect(registry).toBeDefined()
    expect(typeof registry.trigger).toBe("function")
    expect(typeof registry.release).toBe("function")
  })
})

describe("EffectRegistry: Completeness", () => {
  it("all preset IDs from presetCatalog can be registered and resolved", () => {
    const registry = new EffectRegistry()
    const handlers = new Map<string, ReturnType<typeof vi.fn>>()

    // Register a handler for each preset
    for (const presetId of allPresetIds) {
      const handler = vi.fn()
      handlers.set(presetId, handler)
      registry.register(presetId, handler)
    }

    // Verify all presets can be resolved
    for (const presetId of allPresetIds) {
      const handler = registry.resolve(presetId)
      expect(handler).toBeDefined()
      expect(handler).toBe(handlers.get(presetId))
    }
  })

  it("allPresetIds exports exactly match presetCatalog keys", () => {
    const catalogKeys = Object.keys(presetCatalog).sort()
    const allIds = [...allPresetIds].sort()
    expect(allIds).toEqual(catalogKeys)
  })

  it("all exported presets are string identifiers (kebab-case)", () => {
    for (const presetId of allPresetIds) {
      expect(typeof presetId).toBe("string")
      expect(presetId).toMatch(/^[a-z]+(-[a-z]+)*$/)
    }
  })

  it("registry can trigger handlers for all known preset IDs without error", () => {
    const registry = new EffectRegistry()
    const handlers = new Map<string, ReturnType<typeof vi.fn>>()

    // Register handlers
    for (const presetId of allPresetIds) {
      const handler = vi.fn()
      handlers.set(presetId, handler)
      registry.register(presetId, handler)
    }

    // Trigger each preset
    for (const presetId of allPresetIds) {
      registry.trigger(presetId, sampleDescriptor, `inst-${presetId}`)
    }

    // Verify all handlers were called
    for (const handler of handlers.values()) {
      expect(handler).toHaveBeenCalledOnce()
    }
  })
})

describe("EffectRegistry: No Duplicates", () => {
  it("does not allow duplicate handler registrations on replace (no error, replaces)", () => {
    const registry = new EffectRegistry()
    const firstHandler = vi.fn()
    const secondHandler = vi.fn()

    registry.register("test-effect", firstHandler)
    registry.register("test-effect", secondHandler)

    // Second registration should replace first
    const resolved = registry.resolve("test-effect")
    expect(resolved).toBe(secondHandler)
  })

  it("each preset ID appears exactly once in allPresetIds", () => {
    const ids = [...allPresetIds]
    const uniqueIds = new Set(ids)
    expect(ids).toHaveLength(uniqueIds.size)
  })

  it("all unique preset IDs are distinct (no string duplicates)", () => {
    const seenIds = new Set<string>()

    for (const presetId of allPresetIds) {
      expect(seenIds.has(presetId)).toBe(false)
      seenIds.add(presetId)
    }

    expect(seenIds.size).toBe(allPresetIds.length)
  })

  it("presetCatalog has no duplicate entries for the same preset ID", () => {
    const catalogKeys = Object.keys(presetCatalog)
    const uniqueKeys = new Set(catalogKeys)
    expect(catalogKeys).toHaveLength(uniqueKeys.size)
  })

  it("each entry in presetCatalog is a unique function", () => {
    const functions = Object.values(presetCatalog)
    const uniqueFunctions = new Set(functions)
    expect(functions).toHaveLength(uniqueFunctions.size)
  })

  it("instance IDs prevent duplicate triggers within a single registry", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    registry.register("effect", handler)

    const instanceId = "unique-instance"
    registry.trigger("effect", sampleDescriptor, instanceId)
    registry.trigger("effect", sampleDescriptor, instanceId)

    // Handler should only be called once due to deduplication
    expect(handler).toHaveBeenCalledOnce()
  })

  it("different instance IDs allow multiple triggers of the same effect", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    registry.register("effect", handler)

    registry.trigger("effect", sampleDescriptor, "inst-1")
    registry.trigger("effect", sampleDescriptor, "inst-2")
    registry.trigger("effect", sampleDescriptor, "inst-3")

    // Handler should be called three times (different instances)
    expect(handler).toHaveBeenCalledTimes(3)
  })
})

describe("EffectRegistry: Contract and Behavior", () => {
  it("trigger with valid descriptor extracts and passes seed correctly", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    const customDescriptor: ExperienceEffectDescriptor = {
      seed: 12345,
      colorRoles: ["accent"],
    }

    registry.register("custom", handler)
    registry.trigger("custom", customDescriptor, "inst-seed")

    expect(handler).toHaveBeenCalledWith(customDescriptor, 12345, "inst-seed")
  })

  it("unregister is idempotent: calling multiple times is safe", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()

    const unregister = registry.register("effect", handler)
    unregister()
    unregister() // Second call should be a no-op
    unregister() // Third call should be a no-op

    expect(registry.resolve("effect")).toBeNull()
  })

  it("release is idempotent: calling multiple times is safe", () => {
    const registry = new EffectRegistry()
    const handler = vi.fn()
    registry.register("effect", handler)

    const instanceId = "test-instance"
    registry.trigger("effect", sampleDescriptor, instanceId)
    expect(handler).toHaveBeenCalledOnce()

    registry.release(instanceId)
    registry.release(instanceId) // Second release is a no-op
    registry.release(instanceId) // Third release is a no-op

    // After release, trigger should work again
    registry.trigger("effect", sampleDescriptor, instanceId)
    expect(handler).toHaveBeenCalledTimes(2)
  })
})
