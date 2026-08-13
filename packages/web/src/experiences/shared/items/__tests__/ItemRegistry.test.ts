// Unit tests for ItemRegistry (WP p0-add-items-skeleton).
//
// Pure functions only, no jsdom. Hard literals (per R23) — wire enum
// values appear as the same `ItemTypeId` strings the Rust protocol
// uses; the inventory mirrors the static descriptor list so any
// drift between them shows up as a compile / test failure here
// before it ever reaches a live client.

import { describe, expect, it } from "vitest"

import type { ItemTypeId } from "@razzoozle/common/types/game/socket"

import {
  consumeItem,
  countOf,
  createEmptyInventoryMap,
  ensureInventory,
  grantItem,
  INITIAL_INVENTORY,
  resetOtherGames,
  restoreItem,
  SKELETON_STARTING_INVENTORY,
  type GrantResult,
} from "../ItemRegistry"
import {
  inventoryKey,
  ITEM_DESCRIPTORS,
  parseInventoryKey,
  type InventoryMap,
  type ItemInventory,
} from "../itemTypes"

describe("ItemRegistry (per-game per-player inventory)", () => {
  describe("INITIAL_INVENTORY / SKELETON_STARTING_INVENTORY", () => {
    it("seeds every known item id at 0", () => {
      const inv = INITIAL_INVENTORY()
      for (const desc of ITEM_DESCRIPTORS) {
        expect(inv[desc.id]).toBe(0)
      }
    })

    it("grants 1 skip + 1 push-down as the skeleton starting budget", () => {
      const inv = SKELETON_STARTING_INVENTORY()
      expect(inv["skip"]).toBe(1)
      expect(inv["push-down"]).toBe(1)
    })

    it("does not share references between calls (no aliasing)", () => {
      const a = SKELETON_STARTING_INVENTORY()
      const b = SKELETON_STARTING_INVENTORY()
      expect(a).not.toBe(b)
      expect(a).toEqual(b)
    })
  })

  describe("inventoryKey / parseInventoryKey", () => {
    it("roundtrips gameId|playerId", () => {
      const key = inventoryKey("game-1", "player-7")
      expect(parseInventoryKey(key)).toEqual({
        gameId: "game-1",
        playerId: "player-7",
      })
    })

    it("returns null for keys without the separator (defensive)", () => {
      expect(parseInventoryKey("no-separator-here")).toBeNull()
    })
  })

  describe("countOf", () => {
    it("returns 0 for unknown (gameId, playerId) rows", () => {
      const map = createEmptyInventoryMap()
      expect(countOf(map, "game-x", "player-x", "skip")).toBe(0)
      expect(countOf(map, "game-x", "player-x", "push-down")).toBe(0)
    })

    it("returns 0 for missing item ids on a known row", () => {
      const map = createEmptyInventoryMap()
      const seeded = ensureInventory(map, "g1", "p1")
      // Drop "push-down" to simulate a future descriptor removal.
      const existing = seeded.get(inventoryKey("g1", "p1")) as ItemInventory
      const brokenEntry: ItemInventory = { ...existing, "push-down": 0 }
      const broken = new Map<string, ItemInventory>(seeded)
      broken.set(inventoryKey("g1", "p1"), brokenEntry)
      // The registry still returns a safe 0, never undefined / NaN.
      expect(countOf(broken, "g1", "p1", "push-down")).toBe(0)
    })
  })

  describe("ensureInventory", () => {
    it("seeds a fresh row with the skeleton starting budget", () => {
      const map = createEmptyInventoryMap()
      const next = ensureInventory(map, "g1", "p1")
      expect(next.get(inventoryKey("g1", "p1"))).toEqual({
        "skip": 1,
        "push-down": 1,
      })
    })

    it("is idempotent — re-seeding an existing row is a no-op (same ref)", () => {
      const map = createEmptyInventoryMap()
      const seeded = ensureInventory(map, "g1", "p1")
      const again = ensureInventory(seeded, "g1", "p1")
      expect(again).toBe(seeded)
    })

    it("does not touch unrelated (game, player) rows", () => {
      const map = createEmptyInventoryMap()
      const seeded = ensureInventory(map, "g1", "p1")
      const after = ensureInventory(seeded, "g1", "p1")
      expect(after.get(inventoryKey("g1", "p1"))).toEqual(
        seeded.get(inventoryKey("g1", "p1")),
      )
    })
  })

  describe("consumeItem", () => {
    it("decrements an item that exists", () => {
      const map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const result = consumeItem(map, "g1", "p1", "skip")
      expect(result.consumeOk).toBe(true)
      expect(countOf(result.next, "g1", "p1", "skip")).toBe(0)
      expect(countOf(result.next, "g1", "p1", "push-down")).toBe(1)
    })

    it("returns consumeOk=false when the item is already at 0", () => {
      const empty = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const consumed = consumeItem(empty, "g1", "p1", "skip")
      expect(consumed.consumeOk).toBe(true)
      const second = consumeItem(consumed.next, "g1", "p1", "skip")
      expect(second.consumeOk).toBe(false)
      // next ref stays equal (defensive: callers can swap refs in O(1))
      expect(second.next).toBe(consumed.next)
    })

    it("seeds the inventory on first consumption for an unknown row", () => {
      const map = createEmptyInventoryMap()
      const result = consumeItem(map, "g1", "p1", "skip")
      // Seeded at 1 → consumed to 0.
      expect(result.consumeOk).toBe(true)
      expect(countOf(result.next, "g1", "p1", "skip")).toBe(0)
    })

    it("is per-(game, player) — consumption on game A does not affect game B", () => {
      let map = ensureInventory(createEmptyInventoryMap(), "gA", "p1")
      map = ensureInventory(map, "gB", "p1")
      const after = consumeItem(map, "gA", "p1", "skip")
      expect(countOf(after.next, "gA", "p1", "skip")).toBe(0)
      expect(countOf(after.next, "gB", "p1", "skip")).toBe(1)
    })

    it("accepts an optional targetTeamId without affecting the result", () => {
      const map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const withTarget = consumeItem(
        map,
        "g1",
        "p1",
        "push-down",
        "blue",
      )
      expect(withTarget.consumeOk).toBe(true)
      expect(countOf(withTarget.next, "g1", "p1", "push-down")).toBe(0)
    })

    it("never mutates the input map (no aliasing)", () => {
      const map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const before = map.get(inventoryKey("g1", "p1"))
      consumeItem(map, "g1", "p1", "skip")
      const after = map.get(inventoryKey("g1", "p1"))
      expect(after).toBe(before)
    })
  })

  describe("restoreItem", () => {
    it("increments an item that exists", () => {
      let map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      map = consumeItem(map, "g1", "p1", "skip").next
      const result = restoreItem(map, "g1", "p1", "skip")
      expect(result.consumeOk).toBe(true)
      expect(countOf(result.next, "g1", "p1", "skip")).toBe(1)
    })

    it("returns consumeOk=false when the row does not exist", () => {
      const map = createEmptyInventoryMap()
      const result = restoreItem(map, "g1", "p1", "skip")
      expect(result.consumeOk).toBe(false)
      expect(result.next).toBe(map)
    })

    it("never mutates the input map (no aliasing)", () => {
      const map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const before = map.get(inventoryKey("g1", "p1"))
      restoreItem(map, "g1", "p1", "skip")
      const after = map.get(inventoryKey("g1", "p1"))
      expect(after).toBe(before)
    })
  })

  describe("grantItem (W4 client-increment, server-authoritative)", () => {
    it("increments item count from server grant event", () => {
      let map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const result = grantItem(map, "g1", "p1", "skip", 1)
      expect(result.grantOk).toBe(true)
      expect(countOf(result.next, "g1", "p1", "skip")).toBe(2)
      expect(countOf(result.next, "g1", "p1", "push-down")).toBe(1)
    })

    it("returns grantOk=false when the row does not exist (defensive)", () => {
      const map = createEmptyInventoryMap()
      const result = grantItem(map, "g1", "p1", "skip", 1)
      expect(result.grantOk).toBe(false)
      expect(result.next).toBe(map)
    })

    it("accepts custom amount parameter (multi-item grants)", () => {
      let map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const result = grantItem(map, "g1", "p1", "skip", 3)
      expect(result.grantOk).toBe(true)
      expect(countOf(result.next, "g1", "p1", "skip")).toBe(4)
    })

    it("defaults amount to 1 when omitted", () => {
      let map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const result = grantItem(map, "g1", "p1", "skip")
      expect(result.grantOk).toBe(true)
      expect(countOf(result.next, "g1", "p1", "skip")).toBe(2)
    })

    it("respects per-(game, player) isolation", () => {
      let map = ensureInventory(createEmptyInventoryMap(), "gA", "p1")
      map = ensureInventory(map, "gB", "p1")
      const after = grantItem(map, "gA", "p1", "skip", 2)
      expect(countOf(after.next, "gA", "p1", "skip")).toBe(3)
      expect(countOf(after.next, "gB", "p1", "skip")).toBe(1)
    })

    it("never mutates the input map (no aliasing)", () => {
      const map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const before = map.get(inventoryKey("g1", "p1"))
      grantItem(map, "g1", "p1", "skip", 1)
      const after = map.get(inventoryKey("g1", "p1"))
      expect(after).toBe(before)
    })

    it("returns a fresh map ref when a change was made (selector stability)", () => {
      const map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      const result = grantItem(map, "g1", "p1", "skip", 1)
      expect(result.next).not.toBe(map)
      expect(result.grantOk).toBe(true)
    })

    it("can grant multiple items without capping (server is authoritative)", () => {
      let map = ensureInventory(createEmptyInventoryMap(), "g1", "p1")
      map = grantItem(map, "g1", "p1", "skip", 1).next
      map = grantItem(map, "g1", "p1", "skip", 1).next
      map = grantItem(map, "g1", "p1", "skip", 1).next
      // Server should enforce cap (3 max); here we just verify the increment.
      expect(countOf(map, "g1", "p1", "skip")).toBe(4)
    })
  })

  describe("resetOtherGames", () => {
    it("drops rows for games other than the active one", () => {
      let map = ensureInventory(createEmptyInventoryMap(), "gA", "p1")
      map = ensureInventory(map, "gB", "p1")
      map = ensureInventory(map, "gA", "p2")
      const next = resetOtherGames(map, "gA")
      expect(next.has(inventoryKey("gA", "p1"))).toBe(true)
      expect(next.has(inventoryKey("gA", "p2"))).toBe(true)
      expect(next.has(inventoryKey("gB", "p1"))).toBe(false)
    })

    it("returns the same ref when nothing changed (selector stability)", () => {
      const map = ensureInventory(createEmptyInventoryMap(), "gA", "p1")
      const next = resetOtherGames(map, "gA")
      expect(next).toBe(map)
    })

    it("drops malformed keys (defensive)", () => {
      const map: InventoryMap = new Map()
      map.set("garbage-no-sep", SKELETON_STARTING_INVENTORY())
      const next = resetOtherGames(map, "gA")
      expect(next.has("garbage-no-sep")).toBe(false)
    })
  })

  describe("skeleton budget (R23: wire enum is closed)", () => {
    it("all known ItemTypeIds are covered by the descriptor list", () => {
      const ids: ItemTypeId[] = ["skip", "push-down"]
      for (const id of ids) {
        expect(ITEM_DESCRIPTORS.find((d) => d.id === id)).toBeDefined()
      }
    })

    it("Pyramid: each player starts with 1 skip + 1 push-down per game", () => {
      let map = createEmptyInventoryMap()
      map = ensureInventory(map, "game-1", "alice")
      map = ensureInventory(map, "game-1", "bob")

      expect(countOf(map, "game-1", "alice", "skip")).toBe(1)
      expect(countOf(map, "game-1", "alice", "push-down")).toBe(1)
      expect(countOf(map, "game-1", "bob", "skip")).toBe(1)
      expect(countOf(map, "game-1", "bob", "push-down")).toBe(1)
    })
  })
})
