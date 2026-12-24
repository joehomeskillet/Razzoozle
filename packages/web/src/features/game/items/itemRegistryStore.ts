/**
 * Item registry store (WP p0-add-items-skeleton).
 *
 * Thin Zustand wrapper around the pure {@link ItemRegistry} module. Holds
 * the per-(gameId, playerId) inventory map and exposes `consume`,
 * `restore`, `resetForGame`, and `seedIfNeeded` actions. NO socket / network
 * calls here — the Pyramid HUD button emits the wire event itself; this store
 * is only the inventory state machine. The `restore` action is called when
 * player:itemResult arrives with accepted=false.
 *
 * Kept module-local (no persist middleware) on purpose: the inventory
 * resets at every game start, so reloading mid-game should NOT restore
 * a stale count. A new (gameId, playerId) tuple seeds itself on first
 * access.
 */

import { create } from "zustand"

import type { ItemTypeId } from "@razzoozle/common/types/game/socket"

import {
  consumeItem,
  countOf,
  createEmptyInventoryMap,
  ensureInventory,
  grantItem,
  resetOtherGames,
  restoreItem,
  type ConsumeResult,
  type GrantResult,
} from "@razzoozle/web/experiences/shared/items/ItemRegistry"
import { inventoryKey, type InventoryMap } from "@razzoozle/web/experiences/shared/items/itemTypes"

interface ItemRegistryStore {
  /** Source of truth for every per-(gameId, playerId) row. */
  inventories: InventoryMap

  /**
   * Make sure `(gameId, playerId)` exists; seeds the skeleton starting
   * budget on first sight. Always called on game entry.
   */
  seedIfNeeded: (gameId: string, playerId: string) => void

  /**
   * Attempt to consume `itemId` for `(gameId, playerId)`. Returns the
   * raw `ConsumeResult` so callers (the HUD button) can decide what to
   * do when `consumeOk=false`. The store state is only updated on a
   * successful consume.
   */
  consume: (
    gameId: string,
    playerId: string,
    itemId: ItemTypeId,
    targetTeamId?: string | null,
  ) => ConsumeResult

  /**
   * Restore (increment) `itemId` for `(gameId, playerId)` — rollback after
   * server denial (player:itemResult with accepted=false). Companion to
   * `consume`.
   */
  restore: (
    gameId: string,
    playerId: string,
    itemId: ItemTypeId,
  ) => ConsumeResult

  /**
   * Grant (increment) `itemId` for `(gameId, playerId)` from server-authoritative
   * grant event (player:item:granted, W3-D). Returns `GrantResult` so callers
   * can react to success/failure (e.g. show toast).
   */
  grant: (
    gameId: string,
    playerId: string,
    itemId: ItemTypeId,
    amount?: number,
  ) => GrantResult

  /**
   * Set the count of `itemId` for `(gameId, playerId)` to an exact value
   * (used for reconnect resync, R-6). Server is authoritative; this forces
   * the inventory count to match the server's version.
   */
  setCount: (
    gameId: string,
    playerId: string,
    itemId: ItemTypeId,
    count: number,
  ) => void

  /**
   * Drop every inventory row that does NOT belong to `gameId`. Called
   * at round / game boundaries so a previous session can never leak.
   */
  resetForGame: (gameId: string) => void

  /** Read-only count helper — selectors use this to keep their
   *  subscription tight to the (gameId, playerId, itemId) triple. */
  countFor: (gameId: string, playerId: string, itemId: ItemTypeId) => number
}

export const useItemRegistryStore = create<ItemRegistryStore>((set, get) => ({
  inventories: createEmptyInventoryMap(),

  seedIfNeeded: (gameId, playerId) => {
    const current = get().inventories
    const next = ensureInventory(current, gameId, playerId)
    if (next !== current) {
      set({ inventories: next })
    }
  },

  consume: (gameId, playerId, itemId, targetTeamId) => {
    const current = get().inventories
    const result = consumeItem(current, gameId, playerId, itemId, targetTeamId)
    if (result.consumeOk) {
      set({ inventories: result.next })
    }
    return result
  },

  restore: (gameId, playerId, itemId) => {
    const current = get().inventories
    const result = restoreItem(current, gameId, playerId, itemId)
    if (result.consumeOk) {
      set({ inventories: result.next })
    }
    return result
  },

  grant: (gameId, playerId, itemId, amount = 1) => {
    const current = get().inventories
    const result = grantItem(current, gameId, playerId, itemId, amount)
    if (result.grantOk) {
      set({ inventories: result.next })
    }
    return result
  },

  setCount: (gameId, playerId, itemId, count) => {
    const inventories = new Map(ensureInventory(get().inventories, gameId, playerId))
    const key = inventoryKey(gameId, playerId)
    const inventory = inventories.get(key)
    if (inventory) {
      const next = { ...inventory, [itemId]: Math.max(0, count) }
      inventories.set(key, next)
      set({ inventories })
    }
  },

  resetForGame: (gameId) => {
    const current = get().inventories
    const next = resetOtherGames(current, gameId)
    if (next !== current) {
      set({ inventories: next })
    }
  },

  countFor: (gameId, playerId, itemId) =>
    countOf(get().inventories, gameId, playerId, itemId),
}))
