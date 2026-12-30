# Theming

Razzoozle ships a manager-driven theming engine. Open `/manager` → the **Design** tab.

## What you can change

- **Colors** — primary, secondary, accent, text, and the four answer-tile colors (kept color-blind-safe). Plus game-specific tokens for teams, tiers, state (correct/wrong), rank (up/down), timer, streak, and footer; `applyTheme` updates state and team text contrast dynamically when colors change.
- **Logo and app title.**
- **Landscape** — independent toggles for the Tagwerk mountain-lake landscape on the projector stage and player phones, plus optional custom CSS (kept off the entry and sign-in pages).
- **Animation timing** — spring stiffness, damping, duration scale, and stagger scale.
- **Sounds** — custom audio for music tracks and event cues.

Changes preview live and apply via CSS custom properties over the active scene ground (`html[data-scene]` / `html[data-surface]`) — no rebuild needed.

## Templates

Save your own theme templates and restore them at any time. Templates are stored as JSON files (`config/theme-templates/*.json`) and can be imported, exported, and managed through the Design tab's template card; when loading an older unversioned template, `dropLegacyDefaults` replaces any legacy bundled default values with Tagwerk defaults while preserving your customized values (versioned themes keep their stored colors).

## Local AI imagery

With the AI provider set to **local ComfyUI** (Z-Image), generate question and theme imagery on-device — no external service, keys stay server-side. Generated images are stored as WebP under the media volume.
