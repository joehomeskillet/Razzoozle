# Items — Asset Spec (PyramidClimb)

> Status: **spec only — no PNG/SVG generated yet**. The skeleton WP ships the
> data layer, the buttons, and the wire event; the actual pixel assets are a
> separate WP. This file is the contract that the asset-generation WP must
> satisfy. Anyone consuming an asset (PyramidScene, item-flight sprite,
> particle FX) reads the names + sizes here, never the raw folder.

## Scope

Two items ship in the skeleton:

| Item id       | UI label   | What it does                                      | Requires target? |
| ------------- | ---------- | ------------------------------------------------- | ---------------- |
| `skip`        | Skip       | Skips the current question for the current player | no               |
| `push-down`   | Push Down  | Picks another team and pushes them down one step   | yes              |

The skeleton budget is **1× skip + 1× push-down per player per game** (see
`ItemRegistry.ts: SKELETON_STARTING_INVENTORY`). The HUD button flips to
`disabled` the moment the inventory drops to 0.

## Visual Style (matches `docs/design/pyramid-maya-design.md §1`)

- Flat cartoon, dark outline (~2 px @ 256 px source).
- Maya palette: muted ochre, jade, terracotta, slate, deep turquoise; **no
  neon, no glassmorphism**.
- Items MUST NOT carry any team color (R20). Skip is monochrome sand; the
  Push-Down icon is monochrome slate with a small ochre arrow. No
  team-tinted pixels anywhere on the icon.
- All assets are PNG with alpha-transparent background. No JPEG.

## File Layout

```
packages/web/src/experiences/shared/items/
├── ASSETS.md                    # this file
├── ItemRegistry.ts              # pure state machine (no assets)
├── PyramidItemButtons.tsx       # HUD mount point (no assets)
├── itemTypes.ts                 # descriptor list (labels only)
├── assets/                      # ← generated PNGs live here
│   ├── skip-token-256.png
│   ├── skip-token-512.png
│   ├── arrow-bow-idle-256.png
│   ├── arrow-bow-fire-256.png
│   ├── arrow-flight-{1..4}-128.png
│   └── flight-atlas.json        # Pixijs sprite-sheet manifest (later)
└── __tests__/
    ├── ItemRegistry.test.ts     # done (this WP)
    └── PyramidItemButtons.test.tsx  # done (this WP)
```

`assets/` is intentionally empty in this WP — the asset-generation WP
creates the PNGs and the sprite-sheet manifest.

## Sizing Convention

| Asset role          | Source size | Notes                                                                  |
| ------------------- | ----------- | ---------------------------------------------------------------------- |
| HUD icon            | 256 × 256   | Smallest size that survives a 24-px CSS render at 3× DPR (R20-class)    |
| Canvas sprite       | 512 × 512   | Used for the in-canvas item-flight render (when the engine lands)      |
| Sprite-sheet frame  | 128 × 128   | Four frames per push-down flight arc; stacked vertically in `flight-atlas.json` |

Owner approval needed on the in-canvas rendering: the current WP only mounts
the HUD buttons; the in-canvas "Skip sand over the climber" / "Push-Down
arrow flies between climbers" effects land with the engine wiring WP. The
sizes above are sized for that follow-up; resizing mid-stream is cheap,
renaming mid-stream is not.

## Item Sketches (wireframe only — for the asset-generation WP)

### Skip

```
   skip-token-256.png
   ┌────────────────────────────┐
   │     ┌──────┐               │
   │     │ hour- │               │
   │     │ glass │               │
   │     │ icon  │               │
   │     └──────┘               │
   │  monochrome sand on        │
   │  transparent background    │
   └────────────────────────────┘
```

Iconography: an hourglass with sand mid-fall. Maya glyph read: "time-passed,
move on". Alternative glyph: a feathered arrow pointing right; the asset WP
chooses.

### Push-Down — bow + arrow

```
   arrow-bow-idle-256.png            arrow-bow-fire-256.png
   ┌─────────────────────────┐       ┌─────────────────────────┐
   │   ◁ bow                 │       │   ◁ bow (relaxed)       │
   │      ──── arrow nocked  │       │      ──── empty string  │
   │                         │       │            ↘ flight line │
   └─────────────────────────┘       └─────────────────────────┘
```

Four-frame `arrow-flight-{1..4}-128.png` is the in-canvas arc from the
attacker-climber to the target-climber. Owner-blessed asset: bow + arrow
(the WP brief allowed either bow+arrow OR sling+stone; the asset WP picks
one and we record the choice in `assets/MANIFEST.md`).

## Tokens Used (HUD button styles)

The HUD buttons themselves (in `PyramidItemButtons.tsx`) use the same
established token classes as `PyramidPresenterHud` / `PyramidPlayerStatus`:

- `bg-surface text-ink` for the chip background + label
- `border-[var(--border-hairline)]` for the 1-px outline (matches the rank
  pills)
- `text-ink-subtle` for hover affordance
- No hex literals anywhere (R23 / design governance).

The asset PNGs themselves do NOT bake any colors — the HUD label is the
text source. The in-canvas sprite rendering, when it lands, reads
`getThemeTokenCssVar("--color-accent")` etc. via the JS bridge
(`packages/web/src/common/theme-tokens`).

## Acceptance Criteria for the Asset WP

- [ ] All five asset files exist in `packages/web/src/experiences/shared/items/assets/`
      with the exact filenames listed above (R23 — every consumer imports
      these names; renames break downstream WPs silently).
- [ ] PNGs are transparent (alpha channel != 0 around the motif).
- [ ] No asset contains a team color (R20 — visual hex-sweep on each file).
- [ ] A `assets/MANIFEST.md` records the iconography choice (hourglass vs
      feather-arrow for skip; bow+arrow vs sling+stone for push-down) so
      later WPs can reference the asset set without re-deciding.
- [ ] The asset WP runs `pnpm tokens:hex-lint` against the `assets/` folder
      and exits clean.

## Out of Scope for the Asset WP (lives elsewhere)

- Audio cues (`fireFeedback("item-use")` — see R4 / sound lane in
  P0-1 / CLAUDE-CODE-NEXT §3).
- In-canvas flight animations (engine-state WP that replaces the
  `socket/items.rs` NO-OP).
- The "Skip verbraucht" toast UI.
- HUD button design polish (current buttons are intentionally minimal —
  visual polish is a follow-up).