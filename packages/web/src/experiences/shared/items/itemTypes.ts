/**
 * Item types (WP p0-add-items-skeleton).
 *
 * Wire-stable: the literal `ItemTypeId` values mirror
 * `razzoozle_protocol::player::ItemTypeId` (rust-bindings). Adding a new
 * item is a backwards-incompatible change on both sides — keep in sync
 * (R23).
 */

import type { ItemTypeId } from "@razzoozle/common/types/game/socket"

/**
 * Per-player inventory entry — how many of each item a player owns in a
 * given game. Pure data, no methods, no rendering. Consumed by
 * `ItemRegistry.ts` (pure state machine) and the store wrapper.
 */
export interface ItemInventory {
  readonly [K in ItemTypeId]: number
}

/**
 * Per-game, per-player inventory record. `Map` is intentional (not a
 * plain object) so lookups stay deterministic and the registry can be
 * snapshotted for tests without serialisation surprises. The keys are
 * `${gameId}:${playerId}` (see {@link inventoryKey}).
 */
export type InventoryMap = Map<string, ItemInventory>

export type ItemDescriptor = {
  readonly id: ItemTypeId
  /** Localised, accessibility-friendly short name (English fallback only;
   *  UI sites should pass the `t(...)` translation through their own layer). */
  readonly label: string
  /** Optional helper text — what the item does in one short sentence. */
  readonly description: string
  /** Initial per-player grant at game start. `1` for both skeleton items. */
  readonly initialCount: number
  /** When TRUE, the item requires a target team (e.g. Push-Down). The
   *  UI must surface a team-picker before letting the player tap "use". */
  readonly requiresTarget: boolean
  /** Asset URL (PNG, 64×64) for the icon displayed in the item button. */
  readonly assetUrl: string
}

/**
 * The two skeleton items. Order is intentional and stable — the HUD
 * renders them in this order (Skip first, then Push-Down).
 */
export const ITEM_DESCRIPTORS: ReadonlyArray<ItemDescriptor> = [
  {
    id: "skip",
    label: "Skip",
    description: "Skip the current question for yourself.",
    initialCount: 1,
    requiresTarget: false,
    assetUrl: "/items/bow.png",
  },
  {
    id: "push-down",
    label: "Push Down",
    description: "Pick another team and push them down one step.",
    initialCount: 1,
    requiresTarget: true,
    assetUrl: "/items/slingshot.png",
  },
]

/** Lookup helper. Returns `undefined` for unknown ids (defensive). */
export const findItemDescriptor = (
  id: ItemTypeId,
): ItemDescriptor | undefined =>
  ITEM_DESCRIPTORS.find((descriptor) => descriptor.id === id)

/**
 * Stable composite key for the inventory map. Colon-separated to avoid
 * collisions when `gameId`/`playerId` ever contain colons themselves
 * (UUIDs do not, but collisions are still possible for short slugs).
 *
 * `gameId + "|" + playerId` was chosen over `gameId + ":" + playerId`
 * because `|` is reserved in URL query strings but never appears in our
 * ids, keeping the key both readable and unambiguously parseable.
 */
export const inventoryKey = (gameId: string, playerId: string): string =>
  `${gameId}|${playerId}`

/** Parse an inventory key back into its parts. Pure / total — returns
 *  `null` when the key does not contain the separator (defensive against
 *  foreign keys accidentally inserted into the map). */
export const parseInventoryKey = (
  key: string,
): { gameId: string; playerId: string } | null => {
  const separatorIndex = key.indexOf("|")
  if (separatorIndex < 0) return null
  return {
    gameId: key.slice(0, separatorIndex),
    playerId: key.slice(separatorIndex + 1),
  }
}
