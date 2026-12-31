# Razzoozle Living Design System Specifications

> **Auto-generated living documentation.** Generated automatically from [`design.tokens.json`] (W3C DTCG Format) via `pnpm tokens:doc`. DO NOT EDIT DIRECTLY.

---

## Token Sets Overview

### Group: `brand`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `brand.accent` | `--brand-accent` | `#FFD264` | `color` | Yellow accent default. RUNTIME-themeable. Canonical default is set in packages/common/types/theme.ts + validators/theme.ts |
| `brand.primary` | `--brand-primary` | `#0C3149` | `color` | Night blue brand color. Primary CTA, pinned in console. White text OK. |
| `brand.secondary` | `--brand-secondary` | `#00696C` | `color` | Teal. Pinned in console. |

### Group: `fields`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `fields.cream` | `--color-field-cream` | `#E3EDF1` | `color` | Hover and drop surface. STATIC (:root-only). The ground behind the content is --scene-bg. |
| `fields.ink` | `--color-field-ink` | `#0F2639` | `color` | Ink on surfaces. STATIC (:root-only). Text on the ground is --scene-fg. |

### Group: `scene`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `scene.bg` | `--scene-bg` | `#CFE7F0` | `color` | Ground behind the content: no scene, question and work. data-scene on <html> picks the others. |
| `scene.fg` | `--scene-fg` | `#0F2639` | `color` | Text on every light ground. |
| `scene.fg-muted` | `--scene-fg-muted` | `#314A5A` | `color` | Quiet text on every light ground. |

### Group: `sceneNight`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `sceneNight.bg` | `--scene-night-bg` | `#18445F` | `color` | Ground in start and lobby. |
| `sceneNight.fg` | `--scene-night-fg` | `#FFFFFF` | `color` | Text in start and lobby. |
| `sceneNight.fg-muted` | `--scene-night-fg-muted` | `#CBE0E9` | `color` | Quiet text in start and lobby. |

### Group: `sceneRanking`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `sceneRanking.bg` | `--scene-ranking-bg` | `#D8E8EB` | `color` | Ground in reveal and ranking. |

### Group: `scenePodium`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `scenePodium.bg` | `--scene-podium-bg` | `#BBD6E4` | `color` | Ground in podium, the darkest light one. |

### Group: `sceneConsole`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `sceneConsole.bg` | `--scene-console-bg` | `#F5F8F8` | `color` | Ground of the console (data-surface). |

### Group: `figure`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `figure.cream` | `--figure-cream` | `#FFF3D5` | `color` | Eyes of Raz and Zoo, outline of the team heads. |
| `figure.gold` | `--figure-gold` | `#FFCA3D` | `color` | Irises, rays and props. |
| `figure.line` | `--figure-line` | `#0D3046` | `color` | Pupils and dark lines. Invisible on the night blue main colour. |
| `figure.raz` | `--figure-raz` | `#2AB6B1` | `color` | --raz in index.css. Body of Raz. The same in every scene and theme. Only on night, a dark main colour or white. |
| `figure.zoo` | `--figure-zoo` | `#FF9A49` | `color` | --zoo in index.css. Body of Zoo. Same rules as for Raz. |

### Group: `surfaces`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `surfaces.board-right` | `--surfaces-board-right` | `#007353` | `color` | Band of the right answer. STATIC, a themed state color does not change it. |
| `surfaces.board-right-fg` | `--surfaces-board-right-fg` | `#FFFFFF` | `color` | Text on the band of the right answer. STATIC. |
| `surfaces.border-hairline` | `--surfaces-border-hairline` | `#BDCCD1` | `color` | 1px answer-tile ring separator (WCAG 1.4.11 distinction). STATIC (:root-only). |
| `surfaces.overlay` | `--surfaces-overlay` | `rgb(15 38 57 / 0.6)` | `color` | Layer over a scene that waits, e.g. without a connection. STATIC. |
| `surfaces.shadow-flat` | `--surfaces-shadow-flat` | `none` | `shadow` | Surfaces carry no shadow. STATIC (:root-only). |
| `surfaces.surface` | `--surfaces-surface` | `#FFFFFF` | `color` | Card/surface fills on the scene ground. STATIC (:root-only). |

### Group: `radius`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `radius.compact` | `--radius-compact` | `8px` | `dimension` | Compact radius for chips, badges, tightly-spaced UI. |
| `radius.theme` | `--radius-theme` | `16px` | `dimension` | Standard corner radius. RUNTIME-themeable. |

### Group: `text`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `text.accent-contrast-text` | `--text-accent-contrast-text` | `#0F2639` | `color` | Ink text on accent fills. STATIC (:root-only). Never white-on-accent on cream surfaces. |
| `text.answer-text` | `--text-answer-text` | `#0B0B12` | `color` | Uniform ink label on answer tiles (all 4 colors). RUNTIME-themeable. Runtime default is ink #0B0B12; previously drifted to white. |
| `text.game-fg` | `--text-game-fg` | `var(--scene-fg)` | `color` | In-game foreground text on the scene ground. STATIC (no theme field). Text on a surface is --color-field-ink. |
| `text.stage-hero` | `--text-stage-hero` | `clamp(3rem, min(12vh, 7vw), 12rem)` | `dimension` | Titles, pause headings and featured names in stage recaps. |
| `text.stage-number` | `--text-stage-number` | `min(72vh, 40vw)` | `dimension` | Countdown numeral on the stage board. |
| `text.stage-question` | `--text-stage-question` | `clamp(2.5rem, min(9vh, 5.6vw), 9rem)` | `dimension` | Stage board questions of up to 64 characters without media. |
| `text.stage-row` | `--text-stage-row` | `clamp(1.5rem, min(7vh, 4vw), 7rem)` | `dimension` | Short answers, ranking rows and counters on the stage board. |
| `text.stage-solution` | `--text-stage-solution` | `min(34vh, 22vw)` | `dimension` | Numeric solutions and short calculations on the stage board. |

### Group: `console`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `console.accent-contrast` | `--console-accent-contrast` | `color-mix(in srgb, color-mix(in srgb, var(--color-primary), black 34%), #1f2937 12%)` | `color` | Derived from themed primary. RUNTIME-themeable. |
| `console.accent-tint` | `--console-accent-tint` | `#D9EFEE` | `color` | Selected rows and tabs. STATIC, the same in the console and the game. |
| `console.ink` | `--console-ink` | `#0F2639` | `color` | Console primary text color. STATIC. |
| `console.ink-faint` | `--console-ink-faint` | `#485E6E` | `color` | Console faint text color. STATIC. |
| `console.ink-medium` | `--console-ink-medium` | `#3D5565` | `color` | Console medium text color. STATIC. |
| `console.ink-muted` | `--console-ink-muted` | `#314A5A` | `color` | Console muted text color. STATIC. |
| `console.ink-subtle` | `--console-ink-subtle` | `#485E6E` | `color` | Console subtle text color. STATIC. |
| `console.line` | `--console-line` | `#D0DBDF` | `color` | Hairline borders, dividers (ListRow separator, form boundaries). STATIC (:root-only). Contrast on surface-3 = 1.19:1 (fails WCAG for meaning-bearing; acceptable as decorative divider). |
| `console.ring-selected` | `--console-ring-selected` | `rgb(255 255 255 / 0.8)` | `color` | Focus ring on dark backgrounds (rarely used in light console). STATIC (:root-only). |
| `console.status-offline-bg` | `--console-status-offline-bg` | `#fee2e2` | `color` | Offline status background color. STATIC. |
| `console.status-offline-text` | `--console-status-offline-text` | `#991b1b` | `color` | Offline status text color. Contrast 6.8:1 (AA). STATIC. |
| `console.status-online-bg` | `--console-status-online-bg` | `#dcfce7` | `color` | Online status background color. STATIC. |
| `console.status-online-text` | `--console-status-online-text` | `#166534` | `color` | Online status text color. Contrast 6.5:1 (AA). STATIC. |
| `console.status-pending-bg` | `--console-status-pending-bg` | `#fef3c7` | `color` | Pending status background color. STATIC. |
| `console.status-pending-text` | `--console-status-pending-text` | `#92400e` | `color` | Pending status text color. Contrast 6.4:1 (AA). STATIC. |
| `console.surface-2` | `--console-surface-2` | `#F5F8F8` | `color` | Console surface level 2. STATIC. |
| `console.surface-3` | `--console-surface-3` | `#E3EDF1` | `color` | Console surface level 3. STATIC. |
| `console.surface-4` | `--console-surface-4` | `#D0DBDF` | `color` | Console surface level 4. STATIC. |
| `console.surface-5` | `--console-surface-5` | `#BDCCD1` | `color` | Console surface level 5. STATIC. Used for toggle/hover steps. |

### Group: `answer-tiles`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `answer-tiles.answer-1` | `--answer-tiles-answer-1` | `#E69F00` | `color` | Tile fill (orange). Recolors to state-correct (green) or state-wrong (red) on reveal. Ring + ink label retained. |
| `answer-tiles.answer-2` | `--answer-tiles-answer-2` | `#56B4E9` | `color` | Tile fill (blue). Recolors on reveal. |
| `answer-tiles.answer-3` | `--answer-tiles-answer-3` | `#22B189` | `color` | Tile fill (teal). Recolors on reveal. |
| `answer-tiles.answer-4` | `--answer-tiles-answer-4` | `#CC79A7` | `color` | Tile fill (pink). Recolors on reveal. |

### Group: `teams`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `teams.blue-base` | `--teams-blue-base` | `#2858A7` | `color` | Blue team base color. |
| `teams.blue-contrast` | `--teams-blue-contrast` | `#FFFFFF` | `color` | Text on the blue team color. applyTheme picks black or white for a themed color. |
| `teams.blue-ring` | `--teams-blue-ring` | `color-mix(in srgb, var(--team-blue), black 32%)` | `color` | Blue team derived ring color (black 32%). |
| `teams.blue-text` | `--teams-blue-text` | `color-mix(in srgb, var(--team-blue), black 55%)` | `color` | Blue team derived text color (black 55%). |
| `teams.green-base` | `--teams-green-base` | `#46545F` | `color` | Green team base color. |
| `teams.green-contrast` | `--teams-green-contrast` | `#FFFFFF` | `color` | Text on the green team color. applyTheme picks black or white for a themed color. |
| `teams.green-ring` | `--teams-green-ring` | `color-mix(in srgb, var(--team-green), black 32%)` | `color` | Green team derived ring color (black 32%). |
| `teams.green-text` | `--teams-green-text` | `color-mix(in srgb, var(--team-green), black 55%)` | `color` | Green team derived text color (black 55%). |
| `teams.red-base` | `--teams-red-base` | `#A32E2E` | `color` | Red team base color. |
| `teams.red-contrast` | `--teams-red-contrast` | `#FFFFFF` | `color` | Text on the red team color. applyTheme picks black or white for a themed color. |
| `teams.red-ring` | `--teams-red-ring` | `color-mix(in srgb, var(--team-red), black 32%)` | `color` | Red team derived ring color (black 32%). |
| `teams.red-text` | `--teams-red-text` | `color-mix(in srgb, var(--team-red), black 55%)` | `color` | Red team derived text color (black 55%). |
| `teams.yellow-base` | `--teams-yellow-base` | `#855510` | `color` | Yellow team base color. |
| `teams.yellow-contrast` | `--teams-yellow-contrast` | `#FFFFFF` | `color` | Text on the yellow team color. applyTheme picks black or white for a themed color. |
| `teams.yellow-ring` | `--teams-yellow-ring` | `color-mix(in srgb, var(--team-yellow), black 32%)` | `color` | Yellow team derived ring color (black 32%). |
| `teams.yellow-text` | `--teams-yellow-text` | `color-mix(in srgb, var(--team-yellow), black 55%)` | `color` | Yellow team derived text color (black 55%). |

### Group: `tiers`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `tiers.bronze-fill` | `--tiers-bronze-fill` | `#b45309` | `color` | Bronze tier fill color. WHITE label OK on bronze (only tier that takes white). Contrast 5.02:1 (AA+). |
| `tiers.bronze-label` | `--tiers-bronze-label` | `#FFFFFF` | `color` | Bronze tier label color (white). Unique to bronze. |
| `tiers.diamant-fill` | `--tiers-diamant-fill` | `#38bdf8` | `color` | Diamant tier fill color. INK label (never white on diamant). Contrast 8.75:1 (AAA). |
| `tiers.diamant-label` | `--tiers-diamant-label` | `#0B0B12` | `color` | Diamant tier label color (ink). |
| `tiers.gold-fill` | `--tiers-gold-fill` | `#eab308` | `color` | Gold tier fill color. INK label (never white on gold). Contrast 9.78:1 (AAA). |
| `tiers.gold-label` | `--tiers-gold-label` | `#0B0B12` | `color` | Gold tier label color (ink). |
| `tiers.silver-fill` | `--tiers-silver-fill` | `#9ca3af` | `color` | Silver tier fill color. INK label (never white on silver). Contrast 7.39:1 (AA+). |
| `tiers.silver-label` | `--tiers-silver-label` | `#0B0B12` | `color` | Silver tier label color (ink). |

### Group: `state`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `state.correct-fill` | `--state-correct-fill` | `#007353` | `color` | Correct answer fill color. WHITE text. Soft wash: color-mix transparent 78%. Contrast 5.87:1 (AA). |
| `state.correct-text` | `--state-correct-text` | `#FFFFFF` | `color` | Correct answer text color. applyTheme picks black or white for a themed fill. |
| `state.wrong-fill` | `--state-wrong-fill` | `#9C2632` | `color` | Wrong answer fill color. WHITE text. Soft wash: color-mix transparent 78%. Contrast 7.67:1 (AAA). |
| `state.wrong-text` | `--state-wrong-text` | `#FFFFFF` | `color` | Wrong answer text color. applyTheme picks black or white for a themed fill. |

### Group: `misc`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `misc.danger-bg` | `--misc-danger-bg` | `color-mix(in srgb, var(--state-wrong), black 10%)` | `color` | Destructive action background (darkened state-wrong). |
| `misc.footer-bg` | `--misc-footer-bg` | `#0C3149` | `color` | Footer background. |
| `misc.footer-text` | `--misc-footer-text` | `#CBE0E9` | `color` | Footer text. |
| `misc.rank-down` | `--misc-rank-down` | `#9C2632` | `color` | Rank-dropped indicator. |
| `misc.rank-up` | `--misc-rank-up` | `#007353` | `color` | Rank-improved indicator. |
| `misc.streak-color` | `--misc-streak-color` | `#b45309` | `color` | Streak indicator. |
| `misc.surface-muted` | `--misc-surface-muted` | `#CEDCDE` | `color` | Muted surface. |
| `misc.timer-track` | `--misc-timer-track` | `#9AB3BE` | `color` | Time bar track. STATIC. |
| `misc.timer-urgent` | `--misc-timer-urgent` | `#8F201A` | `color` | Timer urgency color. |

### Group: `labels`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `labels.blue` | `--labels-blue` | `#3b82f6` | `color` | Blue label color. |
| `labels.blue-bg` | `--labels-blue-bg` | `color-mix(in srgb, var(--label-blue), white 92%)` | `color` | Blue label background (white 92% tint). |
| `labels.gray` | `--labels-gray` | `#6b7280` | `color` | Gray label color. |
| `labels.gray-bg` | `--labels-gray-bg` | `color-mix(in srgb, var(--label-gray), white 92%)` | `color` | Gray label background (white 92% tint). |
| `labels.green` | `--labels-green` | `#22c55e` | `color` | Green label color. |
| `labels.green-bg` | `--labels-green-bg` | `color-mix(in srgb, var(--label-green), white 92%)` | `color` | Green label background (white 92% tint). |
| `labels.indigo` | `--labels-indigo` | `#6366f1` | `color` | Indigo label color. |
| `labels.indigo-bg` | `--labels-indigo-bg` | `color-mix(in srgb, var(--label-indigo), white 92%)` | `color` | Indigo label background (white 92% tint). |
| `labels.pink` | `--labels-pink` | `#ec4899` | `color` | Pink label color. |
| `labels.pink-bg` | `--labels-pink-bg` | `color-mix(in srgb, var(--label-pink), white 92%)` | `color` | Pink label background (white 92% tint). |
| `labels.purple` | `--labels-purple` | `#a855f7` | `color` | Purple label color. |
| `labels.purple-bg` | `--labels-purple-bg` | `color-mix(in srgb, var(--label-purple), white 92%)` | `color` | Purple label background (white 92% tint). |
| `labels.red` | `--labels-red` | `#ef4444` | `color` | Red label color. |
| `labels.red-bg` | `--labels-red-bg` | `color-mix(in srgb, var(--label-red), white 92%)` | `color` | Red label background (white 92% tint). |
| `labels.yellow` | `--labels-yellow` | `#facc15` | `color` | Yellow label color. |
| `labels.yellow-bg` | `--labels-yellow-bg` | `color-mix(in srgb, var(--label-yellow), white 92%)` | `color` | Yellow label background (white 92% tint). |

### Group: `typography`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `typography.console-heading-h1` | `--typography-console-heading-h1` | `lg + bold` | `typography` | Console H1 (page titles). Linear scale. |
| `typography.console-heading-h2` | `--typography-console-heading-h2` | `base + semibold` | `typography` | Console H2 (section titles). Linear scale. |
| `typography.console-heading-h3` | `--typography-console-heading-h3` | `sm + semibold` | `typography` | Console H3 (card/group titles). Linear scale. |
| `typography.font-body` | `--typography-font-body` | `ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` | `fontFamily` | Body text. Tailwind default sans stack. |
| `typography.font-display` | `--typography-font-display` | `Rubik Variable` | `fontFamily` | Display, headings, stage marquee (weight 800). NOT serif, NOT Inter/Roboto/Helvetica. Source: @fontsource-variable/rubik |
| `typography.numerals` | `--typography-numerals` | `font-variant-numeric: tabular-nums slashed-zero` | `typography` | All numerals (score, timer, rank, PIN) to prevent reflow on update. |

### Group: `spacing`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `spacing.note` | `--spacing-note` | `Tailwind defaults apply. No custom spacing ladder defined in tokens. Console row density: default p-4 / compact px-4 py-2.` | `other` | Spacing note. |

### Group: `stage`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `stage.line` | `--stage-line` | `max(3px, .4vh)` | `dimension` | Thickness of the ink dividers on a stage board. |
| `stage.pad` | `--stage-pad` | `clamp(1rem, 4vw, 6rem)` | `dimension` | Horizontal inset for content inside a stage board field. |

### Group: `scrim`

| Token Name | CSS Custom Property | Value | Type | Description |
|---|---|---|---|---|
| `scrim.overlay` | `--scrim-overlay` | `0` | `other` | Dialog/modal overlay scrim. RUNTIME-themeable. MUST stay 0 in flat (legacy black scrim murks cream). bg-black/40 is the only sanctioned dark fill (on position:fixed full-screen modal overlays only). |

---
> Generated from W3C design.tokens.json. Do not edit manually.
