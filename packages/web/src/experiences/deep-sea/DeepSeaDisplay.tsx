/**
 * DeepSea presenter display — content-free (never question text).
 * Reads only the race projection from the game:experience envelope.
 * Design: docs/design/tiefsee-fischrennen-design.md §3.
 *
 * This wave renders the DOM shell + a static fish-standings strip fed from
 * `data.payload.data.players` (name, rank, progress as a horizontal position
 * percentage). The Pixi canvas mounts in a later wave once the TrenchScene
 * exists (see FlowerBattleDisplay for the eventual canvas-host pattern).
 */
import type {
  DeepSeaPlayerState,
  ExperienceTransition,
} from "@razzoozle/common/types/game/experience"

export interface DeepSeaDisplayProps {
  data: ExperienceTransition
}

export function DeepSeaDisplay({ data }: DeepSeaDisplayProps) {
  const players: DeepSeaPlayerState[] = data.payload?.data?.players ?? []

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      data-testid="deep-sea-display"
      style={{
        background: "var(--deep-sea-water-mid)",
        ["--experience-safe-top" as string]: "var(--experience-safe-top, 4rem)",
        ["--experience-safe-bottom" as string]:
          "var(--experience-safe-bottom, 4rem)",
      }}
    >
      <div aria-hidden className="absolute inset-0" data-testid="deep-sea-canvas-slot" />
      <ol
        className="absolute inset-x-8 bottom-[var(--experience-safe-bottom)] z-20"
        data-testid="deep-sea-standings"
      >
        {players.map((p) => (
          <li key={p.playerId} data-progress={p.progress} data-rank={p.rank}>
            <span
              className="inline-block"
              style={{ marginInlineStart: `${Math.round(p.progress * 100)}%` }}
            >
              {p.name}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export default DeepSeaDisplay
