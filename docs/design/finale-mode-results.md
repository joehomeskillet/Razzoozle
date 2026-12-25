# Native Finale Mode Results — Design Spec

Status: implemented and wired into the presenter shell (`FinalePresenter.tsx`,
`ExperienceDisplay.tsx`, `pages/party/manager/$gameId.tsx`, `pages/display/play.tsx`,
`pages/satellite/$gameId.tsx`).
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
- DeepSea: players form an ordered multi-column grid (`sm:grid-cols-2 lg:grid-cols-4`,
  or single-column `max-w-2xl` below 4 players) in normal reading order with
  first place at the top left (`DeepSeaFinalResults.tsx:22,55`).

This is one deliberate visual gesture per mode. No confetti, gradients, glass
cards, decorative charts, or replay animation. Transition ownership remains in
the presenter shell.

## Project tokens

No literal colors or unmapped arbitrary hex/color syntax. `FlowerBattleFinalResults`
and `PyramidFinalResults` use the registered Tailwind theme utilities, while
`DeepSeaFinalResults` (`DeepSeaFinalResults.tsx:61`) uses the `LeaderboardRow`
tokens from `design.md` §3·B (`rounded-[var(--radius-theme)] border border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--game-fg)]`):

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
  `game:teams.${teamId}`. Winner IDs missing from `teamStandings` appear with
  zero points, including winning teams with no members. It falls back to
  `displayResults` only when neither `teamStandings` nor `winnerTeamIds`
  contains an entry (`FlowerBattleFinalResults.tsx:29-58`).
- PyramidClimb uses `teamStandings` when present, otherwise
  `displayResults`; team rows sort by `points` descending with a deterministic
  raw-`teamId` ascending tie-break and localized displayed team names
  (`PyramidFinalResults.tsx:31-47`).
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

Presenter-shell integration is covered in
`packages/web/src/pages/__tests__/finale.test.tsx` (SSR/DOM unit tests for Classic, FlowerBattle, PyramidClimb, and DeepSeaEscape; `it.todo` remains open for top-3 in experience modes at `:557`). Visual stage and E2E checks cover **DeepSeaEscape** in
`packages/web/src/__tests__/e2e/stageBounds.spec.ts` (`:461,556`) and **Classic** + **DeepSeaEscape** player rows in `e2e/game-end.spec.ts` (`e2e/flower-battle.spec.ts:621-646` and `e2e/pyramid.spec.ts:181-203` only smoke-check container/canvas visibility). Visual **Beamer** acceptance for `FlowerBattleFinalResults` and `PyramidFinalResults` remains open.
Required project gates: web tsc, full web Vitest, `tokens:validate`,
`tokens:hex-lint`, then the complete UI governance chain before final merge.
