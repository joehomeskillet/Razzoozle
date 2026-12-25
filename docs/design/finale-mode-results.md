# Native Finale Mode Results — Design Spec

Status: the three standalone result components are implemented for Issue #1349.
Consumer wiring into the presenter shell is intentionally outside this branch.
Contract source: `docs/design/finale-wire-contract.md`.

## Single job

Replace the still-mounted, hidden Pixi scene with one readable 16:9 result view
for FlowerBattle, PyramidClimb, or DeepSea. The view consumes only
`FinalResultsProjection`; it never reads `FinishedData` or reconstructs game
state.

## Direction

Use each experience's own spatial metaphor as the signature, while keeping the
ranking quiet and legible:

- FlowerBattle: team rows sit on shallow garden beds; rank is the dominant
  marker and score is secondary.
- PyramidClimb: team rows form an ascending stepped silhouette, with first place
  highest. Do not render a generic medal podium.
- DeepSea: players form a horizontal finish-order current; first place leads on
  the right, later finishers trail left.

This is one deliberate visual gesture per mode. No confetti, gradients, glass
cards, decorative charts, or replay animation. Transition ownership remains in
the presenter shell.

## Project tokens

No literal colors or arbitrary token syntax. Use the currently registered
Tailwind theme utilities (`bg-surface` and `text-ink` are not emitted by the
current `@theme` mapping):

| Role | Utilities |
| --- | --- |
| Stage | `bg-secondary`, `text-text` |
| Quiet panel | `bg-primary/20`, `border-primary/40` |
| Primary emphasis | `bg-primary`, `text-text` |
| Secondary copy | `text-text/80` |
| Ranking accent | `text-accent` |
| Focus | existing project `focus-visible:*` token utilities |

Typography stays on existing display/body families. Rank uses tabular numerals;
names truncate only after the accessible full name remains available.

## Component inventory and scaffolding

Scaffold before implementation:

```text
pnpm g:display FlowerBattleFinalResults
pnpm g:display PyramidFinalResults
pnpm g:display DeepSeaFinalResults
```

Keep each generated component and generated Vitest file. Shared helpers are
allowed only when two components need identical sorting or projection guards;
prefer one small pure function over a new abstraction layer.

Each component accepts:

```text
projection: FinalResultsProjection
heading: string
className?: string
```

Expected data:

- FlowerBattle ranks `winnerTeamIds` first, then sorts `teamStandings` by score
  descending, stable by raw
  `teamId`, then localizes the displayed team name through
  `game:teams.${teamId}`. Empty or absent standings falls back to
  `displayResults`.
- PyramidClimb uses `teamStandings` when present, otherwise
  `displayResults`; displayed order is rank/score order from projection, with a
  deterministic raw-`teamId` tie fallback and localized displayed team names.
- DeepSea uses `displayResults` only and sorts exactly by one-based `rank`
  ascending, then `username` ascending. Points are never a tie-breaker.
- Components never mutate, enrich, or persist projection data.

## Markup contract

```text
section[aria-labelledby]
  header
    h2 <- heading prop
  ol[aria-live="polite"]
    li x visible result
      localized rank semantics + visible rank
      name
      localized points semantics + visible score
```

- Use semantic `ol`/`li`; do not emulate list semantics with generic divs.
- One `aria-live="polite"` region per view, not per row.
- Rank and points numbers keep their compact visual form while `sr-only` text
  exposes the existing localized `game:leaderboard.place` and
  `game:podium.points` semantics to screen readers.
- Decorative bed, step, current, plant, mountain, or fish marks are
  `aria-hidden="true"`.
- Respect `prefers-reduced-motion`; components themselves do not start entrance
  animations.
- Empty projection renders a stable empty list region, never throws and never
  invents placeholder contestants.

## Layout

Target kiosk canvas, landscape first:

```text
+----------------------------------------------------------+
|                         HEADING                          |
|                                                          |
|   MODE-SPECIFIC SPATIAL RANKING, centered and bounded    |
|                                                          |
|      rank     full name                         score    |
+----------------------------------------------------------+
```

- Stage fills available presenter slot (`h-full w-full`) and stays readable at
  1280x720 and 1920x1080.
- Content maximum width uses existing mapped width utilities. Do not add custom
  media queries or absolute pixel positioning for names.
- Long names truncate visually without hiding full accessible text.
- More than eight entries remains vertically bounded; compact rows rather than
  overflow outside the stage.

## Tests and visual acceptance

Generated Vitest files must cover:

1. correct sort and deterministic tie order;
2. Flower/Pyramid team data versus DeepSea player data;
3. missing `teamStandings` fallback;
4. empty projection;
5. semantic ordered list and full accessible name.

Visual proof requires one screenshot per mode from a real preview or app route,
plus crops covering the full ranking area. Fake static HTML is not evidence.
This proof is **BLOCKED until presenter-shell integration** because this branch
deliberately adds no consumer wiring and therefore has no real application
route that can render the components. No screenshot claim belongs to this
branch.
Required project gates: web tsc, full web Vitest, `tokens:validate`,
`tokens:hex-lint`, then the complete UI governance chain before final merge.
