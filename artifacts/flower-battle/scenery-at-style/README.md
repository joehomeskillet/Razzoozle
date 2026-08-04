# Flower Battle — Team Plant Visual "After" Set (plant-render-contract Module 3)

Snapshot of the team plant rendering **after** the plant-render-contract
redesign (docs/sdd/flower-battle-plant-render-contract.md), so it can be
judged against the "before" baseline in `artifacts/flower-battle/plant-baseline/`.

- Captured: 2026-08-04T21:35:49.442Z
- Commit: `8f8992c03f073f6da885fc65ee322453f6305b8c`
- Playwright: 1.61.1 (chromium, headless)
- Viewport: 1920x1080
- Renderer: **PixiJS `SkeletonPlantView`** (procedural Graphics, plant-
  render-contract Module 2/3) — NOT the retired `AssetPlantView` Sprite path
  and NOT the `DummyPlantView` fallback. Verified per captured frame (not
  assumed) via `scene.getE2EIdentity()`: every `actor-plant-N` container in
  the live scene graph contains descendants labeled `plant-stem` and
  `plant-blooms` (SkeletonPlantView's Graphics parts) and none contain
  `plant-sprite` (the retired AssetPlantView texture sprite). See
  `manifest.json` for the raw per-frame `renderer` + asset-diagnostics
  payload.

## Images

| File | Teams | Stage | URL (captured against) | Renderer |
|---|---|---|---|---|
| teams-2-stage-00.png | 2 | 0 | http://127.0.0.1:37149/garden-preview.html?teams=2&stage=0 | SkeletonPlantView (confirmed) |
| teams-4-stage-00.png | 4 | 0 | http://127.0.0.1:37149/garden-preview.html?teams=4&stage=0 | SkeletonPlantView (confirmed) |
| teams-2-stage-02.png | 2 | 2 | http://127.0.0.1:37149/garden-preview.html?teams=2&stage=2 | SkeletonPlantView (confirmed) |
| teams-4-stage-02.png | 4 | 2 | http://127.0.0.1:37149/garden-preview.html?teams=4&stage=2 | SkeletonPlantView (confirmed) |
| teams-2-stage-05.png | 2 | 5 | http://127.0.0.1:37149/garden-preview.html?teams=2&stage=5 | SkeletonPlantView (confirmed) |
| teams-4-stage-05.png | 4 | 5 | http://127.0.0.1:37149/garden-preview.html?teams=4&stage=5 | SkeletonPlantView (confirmed) |
| teams-2-stage-07.png | 2 | 7 | http://127.0.0.1:37149/garden-preview.html?teams=2&stage=7 | SkeletonPlantView (confirmed) |
| teams-4-stage-07.png | 4 | 7 | http://127.0.0.1:37149/garden-preview.html?teams=4&stage=7 | SkeletonPlantView (confirmed) |
| teams-2-stage-10.png | 2 | 10 | http://127.0.0.1:37149/garden-preview.html?teams=2&stage=10 | SkeletonPlantView (confirmed) |
| teams-4-stage-10.png | 4 | 10 | http://127.0.0.1:37149/garden-preview.html?teams=4&stage=10 | SkeletonPlantView (confirmed) |

## Contact sheet

`contact-sheet.png` — rows = growth stage (0/2/5/7/10), columns =
team count (2/4).

`bird-frame.png` — extra capture (teams=4 stage=8) taken after a bird sprite
is visible in `skyLifeForeground`, so atmosphere birds appear in the set.

## Regenerate

```
PLANT_CAPTURE_RENDERER=skeleton PLANT_CAPTURE_OUT_DIR=artifacts/flower-battle/scenery-at-style \
  node scripts/assets/capture-plant-baseline.mjs
```

Run from the repo root. Spins up its own throwaway Vite dev server on a free
localhost port (never the running :3011/:3012 instance — its growth stage
can't be pinned) and tears it down when done.
