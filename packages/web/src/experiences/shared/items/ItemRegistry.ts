/**
 * ItemRegistry — pure, deterministic per-(game, player) inventory state
 * machine (WP p0-add-items-skeleton).
 *
 * Design contract:
 * - Every public function returns a NEW `InventoryMap`; the input is
 *   never mutated. Callers can hold snapshots (refs, react state, tests)
 *   without worrying about accidental aliasing.
 * - No side-effects, no I/O, no time. Pure functions only — easy to test.
 * - Inventory starts at `{ skip: 1, push-down: 1 }` per game (the
 *   skeleton budget). Future WPs (P0-3 first, then item generation
 *   rules) can change the initial count by replacing `INITIAL_INVENTORY`.
 * - `consumeItem` is the only state-mutating op. It returns
 *   `consumeOk: boolean` so the caller can decide what to do on failure
 *   (UI: re-enable the button; analytics: log a denied emit).
 *
 * This file does NOT know about sockets, React, or DOM. The store
 * wrapper (`features/game/items/itemRegistryStore.ts`) is responsible
 * for translating a click into a `consumeItem` call + a socket emit.
 */

import type { ItemTypeId } from "@razzoozle/common/types/game/socket"

import {
  findItemDescriptor,
  inventoryKey,
  parseInventoryKey,
  type InventoryMap,
  type ItemInventory,
} from "./itemTypes"

/**
 * Build the starting inventory from the static descriptor list. Always
 * materialises every known item so `count(id)` is a guaranteed O(1)
 * lookup even for items the player never receives in the future.
 */
export const INITIAL_INVENTORY = (): ItemInventory => {
  const inventory = {} as ItemInventory
  for (const descriptor of [
    findItemDescriptor("skip"),
    findItemDescriptor("push-down"),
  ]) {
    if (descriptor) inventory[descriptor.id] = 0
  }
  return inventory
}

/**
 * Grant the skeleton starting budget (1× skip + 1× push-down). Kept as
 * a separate function so future WPs can change "1 + 1" without
 * touching every callsite that wants `INITIAL_INVENTORY`.
 */
export const SKELETON_STARTING_INVENTORY = (): ItemInventory => ({
  "skip": 1,
  "push-down": 1,
})

/** Empty inventory-map. Useful for tests + initial Zustand state. */
export const createEmptyInventoryMap = (): InventoryMap => new Map()

export interface ConsumeResult {
  /** True iff the inventory had ≥1 of the requested item and we
   *  decremented it. False when the item was already at 0 (caller
   *  should NOT emit the socket event in that case). */
  readonly consumeOk: boolean
  /** The new inventory map (always fresh). Equal to the input map when
   *  nothing changed (consumeOk=false), so callers can swap refs in
   *  O(1). */
  readonly next: InventoryMap
}

export interface GrantResult {
  /** True iff the grant succeeded (row existed and item was incremented). */
  readonly grantOk: boolean
  /** The new inventory map (always fresh). Equal to the input map when
   *  nothing changed (grantOk=false), so callers can swap refs in O(1). */
  readonly next: InventoryMap
}

/** Lookup helper — never throws, returns 0 for unknown ids. */
export const countOf = (
  map: Readonly<InventoryMap>,
  gameId: string,
  playerId: string,
  itemId: ItemTypeId,
): number => {
  const inventory = map.get(inventoryKey(gameId, playerId))
  if (!inventory) return 0
  const raw = inventory[itemId]
  return Number.isFinite(raw) ? Math.max(0, raw) : 0
}

/**
 * Make sure the (gameId, playerId) row exists in the map, seeded with
 * the skeleton starting budget on first sight. Idempotent — re-calling
 * for an existing row is a no-op.
 *
 * Returning the same `InventoryMap` reference when no change was made
 * keeps React effects / selectors stable.
 */
export const ensureInventory = (
  map: Readonly<InventoryMap>,
  gameId: string,
  playerId: string,
): InventoryMap => {
  const key = inventoryKey(gameId, playerId)
  if (map.has(key)) return map as InventoryMap
  const next = new Map(map)
  next.set(key, SKELETON_STARTING_INVENTORY())
  return next
}

/**
 * Decrement `itemId` for `(gameId, playerId)`. `consumeOk=false`
 * means the inventory was already at zero — the UI should not have
 * shown the button as enabled, so this is a defensive contract only.
 *
 * Passing a `targetTeamId` is purely advisory here: registry does not
 * validate it (the server is authoritative). It exists so future
 * variants (e.g. per-target budgets) can hook in without changing
 * the signature.
 */
export const consumeItem = (
  map: Readonly<InventoryMap>,
  gameId: string,
  playerId: string,
  itemId: ItemTypeId,
  _targetTeamId?: string | null,
): ConsumeResult => {
  const key = inventoryKey(gameId, playerId)
  const inventory = map.get(key) ?? SKELETON_STARTING_INVENTORY()
  const current = inventory[itemId] ?? 0
  if (current <= 0) {
    return { consumeOk: false, next: map as InventoryMap }
  }
  const nextInventory: ItemInventory = { ...inventory, [itemId]: current - 1 }
  const next = new Map(map)
  next.set(key, nextInventory)
  return { consumeOk: true, next }
}

/**
 * Drop every inventory row that does NOT match the given gameId.
 * Used at round reset / game-over so a stale row from a previous
 * session can never leak into the next one.
 */
export const resetOtherGames = (
  map: Readonly<InventoryMap>,
  gameId: string,
): InventoryMap => {
  let touched = false
  const next = new Map(map)
  for (const key of Array.from(next.keys())) {
    const parsed = parseInventoryKey(key)
    if (!parsed || parsed.gameId !== gameId) {
      next.delete(key)
      touched = true
    }
  }
  return touched ? next : (map as InventoryMap)
}

/**
 * Increment `itemId` for `(gameId, playerId)` — rollback after server
 * denial (player:itemResult with accepted=false). Inverse of `consumeItem`.
 *
 * On success, returns `restoreOk=true` and the new inventory. On failure
 * (unknown game/player row), returns `restoreOk=false` and the input map.
 * The server is authoritative — this is purely local optimistic-update
 * rollback for UX, not a source of truth.
 */
export const restoreItem = (
  map: Readonly<InventoryMap>,
  gameId: string,
  playerId: string,
  itemId: ItemTypeId,
): ConsumeResult => {
  const key = inventoryKey(gameId, playerId)
  const inventory = map.get(key)
  if (!inventory) {
    // Row does not exist. This should never happen in normal flow
    // (the game was set up, and consumeItem() already ensured it),
    // but be defensive.
    return { consumeOk: false, next: map as InventoryMap }
  }
  const current = inventory[itemId] ?? 0
  const nextInventory: ItemInventory = { ...inventory, [itemId]: current + 1 }
  const next = new Map(map)
  next.set(key, nextInventory)
  return { consumeOk: true, next }
}

/**
 * Increment `itemId` for `(gameId, playerId)` from server-authoritative
 * grant (player:item:granted event, W3-B/W3-D). Server is authoritative
 * for inventory caps and idempotency; this is pure state-machine update.
 *
 * On success, returns `grantOk=true` and the new inventory. On failure
 * (unknown game/player row), returns `grantOk=false` and the input map.
 * This is a client-side optimistic mirror of the server's grant — no
 * local cap enforcement here, the server decides if the count is final.
 */
export const grantItem = (
  map: Readonly<InventoryMap>,
  gameId: string,
  playerId: string,
  itemId: ItemTypeId,
  amount: number = 1,
): GrantResult => {
  const key = inventoryKey(gameId, playerId)
  const inventory = map.get(key)
  if (!inventory) {
    // Row does not exist — should not happen after game init, but be defensive.
    return { grantOk: false, next: map as InventoryMap }
  }
  const current = inventory[itemId] ?? 0
  const nextInventory: ItemInventory = { ...inventory, [itemId]: current + amount }
  const next = new Map(map)
  next.set(key, nextInventory)
  return { grantOk: true, next }
}
