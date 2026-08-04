# Flower Battle — Team Plant Visual Baseline

Snapshot of the **current** team plant rendering, captured before the plant
redesign, so "after" can be judged against real evidence.

- Captured: 2026-08-04T14:37:20.577Z
- Commit: `7995cb3e27a1f245385b49edce861dcd39d8319c`
- Playwright: 1.61.1 (chromium, headless)
- Viewport: 1920x1080
- Renderer: **PixiJS `AssetPlantView`** (real Fluent plant textures) — NOT
  the `DummyPlantView`/DOM fallback. Verified per captured frame (not
  assumed) via `scene.getE2EIdentity()`: every `actor-plant-N` container in
  the live scene graph contains a descendant labeled `plant-sprite`
  (AssetPlantView's texture sprite) and none contain `plant-stem-graphics`
  (DummyPlantView's procedural-draw marker). See `manifest.json` for the
  raw per-frame `renderer` + asset-diagnostics payload.

## Images

| File | Teams | Stage | URL (captured against) | Renderer |
|---|---|---|---|---|
| teams-2-stage-00.png | 2 | 0 | http://127.0.0.1:42791/garden-preview.html?teams=2&stage=0 | AssetPlantView (confirmed) |
| teams-4-stage-00.png | 4 | 0 | http://127.0.0.1:42791/garden-preview.html?teams=4&stage=0 | AssetPlantView (confirmed) |
| teams-2-stage-02.png | 2 | 2 | http://127.0.0.1:42791/garden-preview.html?teams=2&stage=2 | AssetPlantView (confirmed) |
| teams-4-stage-02.png | 4 | 2 | http://127.0.0.1:42791/garden-preview.html?teams=4&stage=2 | AssetPlantView (confirmed) |
| teams-2-stage-05.png | 2 | 5 | http://127.0.0.1:42791/garden-preview.html?teams=2&stage=5 | AssetPlantView (confirmed) |
| teams-4-stage-05.png | 4 | 5 | http://127.0.0.1:42791/garden-preview.html?teams=4&stage=5 | AssetPlantView (confirmed) |
| teams-2-stage-07.png | 2 | 7 | http://127.0.0.1:42791/garden-preview.html?teams=2&stage=7 | AssetPlantView (confirmed) |
| teams-4-stage-07.png | 4 | 7 | http://127.0.0.1:42791/garden-preview.html?teams=4&stage=7 | AssetPlantView (confirmed) |
| teams-2-stage-10.png | 2 | 10 | http://127.0.0.1:42791/garden-preview.html?teams=2&stage=10 | AssetPlantView (confirmed) |
| teams-4-stage-10.png | 4 | 10 | http://127.0.0.1:42791/garden-preview.html?teams=4&stage=10 | AssetPlantView (confirmed) |

## Contact sheet

`contact-sheet.png` — rows = growth stage (0/2/5/7/10), columns =
team count (2/4).

## Regenerate

```
node scripts/assets/capture-plant-baseline.mjs
```

Run from the repo root. Spins up its own throwaway Vite dev server on a free
localhost port (never the running :3011/:3012 instance — its growth stage
can't be pinned) and tears it down when done.
