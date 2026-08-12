# PowerUp Icons — Blüten-Battle Presenter Animations

## Source Files

Generated on **2026-08-12** for WP-3 (Gitea #1346) from the existing
hand-drawn comic SVGs under
`packages/web/src/assets/experiences/flower-battle/optimized/fixed/`.

| Icon | Source SVG | Dimensions | Tool |
|------|-----------|------------|------|
| acid_rain.png | acid-cloud.svg | 64×64 | rsvg-convert |
| sunbeam.png | sunbeam.svg | 64×64 | rsvg-convert |
| umbrella_shield.png | umbrella.svg | 64×64 | rsvg-convert |

## Processing Pipeline

1. **currentColor → white** so Pixi `sprite.tint` (theme tokens) fully
   controls color at runtime — RGB stays white, alpha carries the silhouette.
2. **Static visibility:** SVG animation groups that default to `opacity="0"`
   (droplets) are lifted to `opacity="0.85"` so the static PNG reads as a
   complete motif on the presenter canvas.
3. **rsvg-convert** at 64×64 with `--background-color none` (RGBA, freigestellt).
4. **Alpha cleanup:** pixels with alpha &lt; 8 forced fully transparent.

## Runtime

Loaded by `PowerupEffectController` from `/items/PowerUps/<kind>.png`.
If a texture is missing (node tests, failed load), the controller bakes a
soft white silhouette fallback — never both paths at once (LESSON R11).

Tints (theme tokens, resolved by GardenScene):
- acid_rain → `--flower-battle-ink` (negative, dark)
- sunbeam → `--flower-battle-sun` (positive, warm)
- umbrella_shield → `--flower-battle-cloud` (protect, soft)

## Output Verification

| Icon | Size | Mode | Notes |
|------|------|------|-------|
| acid_rain.png | 64×64 | RGBA | freigestellt |
| sunbeam.png | 64×64 | RGBA | freigestellt |
| umbrella_shield.png | 64×64 | RGBA | freigestellt |
