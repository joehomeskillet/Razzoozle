# Cursor Review Pass — Razzoozle Flower Battle

You are the FOURTH reviewer in a multi-vendor cascade. AGY (Gemini 3.6 Flash)
and DeepSeek V4 Flash already produced /tmp/garden-atmosphere-review-AGY.md
and /tmp/garden-atmosphere-review-DEEPSEEK.md.

Your mandate:
- Don't repeat what AGY found
- Don't repeat what DeepSeek found
- Focus on **practical engineering debt** for a junior-mid engineer who
  will need to maintain this code in 6 months

## Read first (mandatory)

- /tmp/garden-atmosphere-review-brief.md     (task brief)
- /tmp/garden-atmosphere-review-AGY.md       (134 lines)
- /tmp/garden-atmosphere-review-DEEPSEEK.md (DeepSeek review — read first)

## Files to read

- packages/web/src/experiences/flower-battle/rendering/atmosphere/GardenAtmosphereController.ts
- packages/web/src/experiences/flower-battle/rendering/atmosphere/GardenBirdController.ts
- packages/web/src/experiences/flower-battle/rendering/atmosphere/GardenEggController.ts
- packages/web/src/experiences/flower-battle/rendering/atmosphere/GardenButterflyController.ts
- packages/web/src/experiences/flower-battle/rendering/atmosphere/GardenParticleController.ts

## Your output

Write to /tmp/garden-atmosphere-review-CURSOR.md. Sections:

### Maintainability findings
For each:
- file:line
- The pain-point a maintainer would face
- Why it's painful (concrete: e.g. "type signature requires three layers of import to read", "function does 5 things", "magic numbers")
- Concrete fix (≤ 5 lines is great)

Look specifically for:
- Long functions doing several things
- Undocumented invariants (e.g. "Why does the offset flip when direction is -1?")
- Coupling that's subtle (e.g. windline depends on particle via WindField,
  but the order matters — would a maintainer know?)
- Magic numbers without context
- Naming inconsistencies
- Type signatures that lie (e.g. optional that is always required in practice)
- Tests that don't test what they claim

### Code style notes
Same dimensions, but milder — only call out if ≥ 3 incidents of the same
pattern across files.

### Cross-vendor disagreements
Where your findings differ from AGY and DeepSeek. If all three agree,
just say so.

### Top-3 follow-ups (practical, junior-dev-friendly order)
Each ≤ 30 lines of code change. Calculate rough impact ("saves ~10 lines",
"prevents misconfig").

Be CONCISE. Aim for ≤ 120 lines.
