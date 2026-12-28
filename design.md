# Razzoozle Design System

> **Canonical design-system reference.** Read this at the start of EVERY UI task and check every UI change against it. This document exists to stop "design drift" — the recurring class of bugs where text rendered white on cream, dark/glass surfaces leaked onto the flat design, wrong text colors appeared on filled chips, and hardcoded hex was used instead of tokens.

---

## 1. North Star

Flat design. Three fields serve distinct parts of the app.

- **Entry** — `--entry-field: #f2efff`. Public PIN and teacher login, including connection and name steps.
- **Cream (front-of-house)** — `--color-field-cream: #F4F1EA`. Lobby, player phone, trophies, shared result `/r/:id`.
- **Ink (stage)** — `--color-field-ink: #0E1120`. Text color on cream; no longer the field of the shared result `/r/:id`. **NOTE (ground truth):** manager / display / podium / recap are now **CREAM-converted** — `GameWrapper` forces ink `--game-fg` (`#0E1120`, `GameWrapper.tsx:229`) and a fixed `h-dvh overflow-hidden` frame for **both player and manager** (`GameWrapper.tsx:222-224`; the legacy `.cream-field` underlay was removed from `GameWrapper`, while `.cream-field { background: transparent }` stays in `index.css:541-543` for display/submission pages). The older "manager/kiosk stays dark, `--game-fg` = white" model is **superseded**.

### Doppelblick

The two o’s in Razzoozle form a pair of eyes. Use the full wordmark for entry, lobby and display. Use the eyes alone in narrow headers and the app icon. The approved normal, inverse and monochrome vectors live in `branding/`. Keep their proportions and clear space. Leave the field around them empty.

- **Entry layout.** Use one flat, opaque field on `/` and `/manager`. Keep the game backdrop, shadows and extra cards off these routes. Centre the six white PIN cells in two groups of three, up to 448 px wide. Use Rubik with tabular figures and a slashed zero. Login has visible labels and a maximum width of 390 px. Use `--radius-theme` for fields and a pill for the primary action.
- **Motion.** Inline the bundled `src/assets/logo.svg`. Only the PIN step moves the pupils, following the focused cell with a 170 ms `transform` transition. Switch instantly with reduced motion. Keep the wordmark still elsewhere.
- **School themes.** An uploaded logo replaces the full mark, including the eyes. Render uploads as images and fall back to the trimmed school name on failure. A school name alone also replaces the mark. Keep the entry field light even with a dark game backdrop. Version and source follow `showBranding`.
- **Contrast.** Use `--entry-ink` for text and `--game-fg`, `--entry-muted` for secondary links, `--entry-line` for field outlines and `--entry-error` for errors. Pair `--color-primary` with `--primary-contrast-text`. For bright primaries, `--entry-focus` switches digits and focus to ink and `--entry-edge` outlines the action. Maintain 4.5:1 for text, 3:1 for control boundaries and a single visible focus indicator.
- **Small screens.** Keep interactive targets at least 44 px. Fit the PIN, message and action in the visual viewport with the keyboard open at 375 × 667. Support Chrome 100 and iOS 16.0.
- **Primary actions.** Centre the action labels on the PIN and teacher login screens. Reserve status icons for feedback while the action is running.
- **Static assets.** Generate launcher PNGs from `public/icon.svg` and the maskable PNG from `public/icon-maskable.svg`. The offline page embeds the bundled wordmark at build time. These assets and link previews use the default brand.

**Canonical accent = AMBER `#ff9900`.** Both the `index.css` (`@theme { --color-accent }`) seed and the `packages/common` theme defaults (`types/theme.ts` + `validators/theme.ts` → `accentColor`) use amber `#ff9900`, applied at runtime by `applyTheme`. (Decision: amber stays.)

---

## 2. The Non-Negotiable Guardrails

Check these on every change. The three load-bearing ones first.

- [ ] **1. No `backdrop-blur` / `backdrop-filter` / `@supports backdrop-filter` anywhere in shipped code.** It breaks on cream, on mobile, and on Pi. A code review MUST grep for it and reject any hit.
      `grep -rniE 'backdrop-blur|backdrop-filter|@supports.*backdrop' packages/web/src`
- [ ] **2. No hardcoded hex colors in components.** Every color flows from a CSS custom property / theme token (see §3). Hardcoded `bg-[#...]`, `text-white` on a colored fill, `border-gray-300`, `bg-black/30` are drift.
- [ ] **3. Every answer tile carries a 1px hairline ring** (`border: 1px solid var(--border-hairline)`). The bright answer fills fail WCAG 1.4.11 against cream — the ring + shape icon are the non-color separators. No ring = drift.

Then the rest:

- [ ] **4. In-game foreground text uses `var(--game-fg)`.** `--game-fg` is **STATIC (no theme field)** and is set by the **shell**. The shipped game shells — `GameWrapper` (player **and** manager) and `solo.tsx` — force `--game-fg: #0E1120` (dark ink) because manager/display/podium/recap are now cream-converted. The bare `:root` default is WHITE (`#ffffff`), so any NEW shell that shows text on cream and forgets to set `--game-fg` renders invisible white text. (This exact bug hit solo mode.) **Always set `--game-fg: #0E1120` on a new cream game shell.** A Radix portal renders outside the shell: a dialog whose content reads `--game-fg` (e.g. `CircularTimer`) sets it on its own `Content`.
- [ ] **5. Pair the themeable primary fill with the contrast token.** Use `bg-brand-primary text-primary-contrast-text` for text and icons on the primary fill. Use `Button` or the shared `button-primary` styles for hover and press. `applyTheme` keeps the same foreground at **4.5:1 or higher** across those states, including browsers without `color-mix()`. On cream and white, use `text-primary-readable` for themed links, labels and icons. It uses the darker accent when the primary fails 4.5:1 against the darkest cream gradient stop, falling back to field ink if needed. On full state fills use `text-state-correct-text` / `text-state-wrong-text`; on their soft variants use `text-field-ink`. `--answer-text` follows the theme and may be white, so it never goes on a state fill. On tier gold/silver/diamant and amber accent fills, use ink for labels.
- [ ] **6. No dark surfaces on the cream field.** On cream use `bg-surface shadow-flat`; on ink use the stage surface. Never `bg-black/X` on an **in-flow cream surface/card**. **Carve-out:** `bg-black/X` is allowed on `position: fixed` full-screen **modal/dialog overlay scrims**.
- [ ] **7. Scrim must be 0 in flat** (`--bg-scrim`). The legacy black scrim over a gradient murks the cream.

---

## 3. Color Tokens

**Source of truth:** `packages/web/src/index.css` (`:root` + `@theme`) + `packages/common/src/validators/theme.ts`.
Components must read the CSS var — **never the literal**.

**RUNTIME-themeable vs STATIC.** Two classes of token exist:

- **RUNTIME-themeable (manager-tunable, applied by `applyTheme`):** brand primary / secondary / text / **accent**, answer fills + answer text, `--radius-theme`, `--bg-scrim`, teams, tiers, state, rank, `--timer-urgent`, streak, `--surface-muted`, footer. Defaults live in `packages/common` (`types/theme.ts` + `validators/theme.ts`); `apply.ts` writes the served theme over the `:root` defaults at runtime.
- **STATIC — `:root`-only, NOT manager-tunable:** `--surface`, `--border-hairline`, `--shadow-flat`, `--color-field-cream`, `--color-field-ink`, `--accent-contrast-text`, `--game-fg`. These have **no theme field**; they are fixed in `index.css` (`--game-fg` is set by the shell — see §3 *Brand / Fields* + §1). Tagged **STATIC** in the tables below.

### Brand / Fields

| Token | Value | Use / Rule |
|---|---|---|
| `--color-primary` | `#7c3aed` | Themeable primary CTA fill. Pair with `--primary-contrast-text`. |
| `--primary-contrast-text` | `white` by default | Text on the primary fill, derived from the active primary colour by `applyTheme`. Use `text-primary-contrast-text`. |
| `--primary-readable` | Field ink until theme apply | Primary foreground for light surfaces. Use `text-primary-readable`. |
| `--color-secondary` | `#2e1065` | Dark ink, headings. |
| `--color-accent` (amber) | `#ff9900` | **RUNTIME-themeable.** Canonical accent default `#ff9900` (set in `index.css @theme`, `packages/common`, and `applyTheme`). Use ink/contrast text on accent fills (`--accent-contrast-text`); **NEVER white-on-accent on cream surfaces** (podium/stage white-on-accent is an accepted STAGE convention — see §7). ⚠️ |
| `--color-field-cream` | `#F4F1EA` | **STATIC (`:root`-only).** Front-of-house background. |
| `--color-field-ink` | `#0E1120` | **STATIC (`:root`-only).** Stage background. |
| `--game-fg` | `:root` default `#ffffff`; **shell sets `#0E1120`** | **STATIC (no theme field).** Set by the shell, not the theme. `GameWrapper` (player **and** manager) and `solo.tsx` force `--game-fg: #0E1120` (ink) for the cream-converted game surfaces. Any NEW cream shell MUST set `--game-fg: #0E1120` itself — the bare `:root` default is white and renders invisible on cream. ⚠️ |

### Surfaces

| Token | Value | Use / Rule |
|---|---|---|
| `--surface` | `#FFFFFF` | **STATIC (`:root`-only).** Cards / surfaces on cream. |
| `--border-hairline` | `#E2DDD2` | **STATIC (`:root`-only).** The WCAG 1.4.11 separator (answer-tile ring). ⚠️ |
| `--shadow-flat` | (recipe) | **STATIC (`:root`-only).** Single shadow rung — a recipe, **not** a ladder of elevations. |
| `--radius-theme` | `16px` | **RUNTIME-themeable.** Standard corner radius. See D9. |
| `--bg-scrim` | `0` (in flat) | **RUNTIME-themeable.** Keep at 0; legacy scrim murks cream. |
| `--accent-contrast-text` | `#0E1120` | **STATIC (`:root`-only).** Ink text on accent fills. |

### Toast / overlay cards

Score and bonus cards use a white theme-rounded surface, a hairline border, a 4px left accent border and ink text. The verdict (`text-sm font-bold`) and the points of `ScoreToast` stay `text-field-ink` with no wash behind them. Achievement rows use the trophy card in §8·D. Global `Toaster` notifications (`components/Toaster.tsx:3-24`) wrap `<ToasterRaw>` in one `<div aria-live="polite">` and pass empty `ariaProps` (`NO_LIVE_REGION`) to each `<ToastBar>`, keeping toasts audible while an open Radix dialog sets `aria-hidden` on outside siblings without double announcement.

### Answer Tiles

**Rule:** 1px hairline ring + shape icon + ink label on every tile.

| Token | Value | Use / Rule |
|---|---|---|
| `--answer-1` | `#E69F00` | Tile fill. |
| `--answer-2` | `#56B4E9` | Tile fill. |
| `--answer-3` | `#3DBFA0` | Tile fill. |
| `--answer-4` | `#CC79A7` | Tile fill. |
| `--answer-text` | `#0B0B12` | **RUNTIME-themeable.** Uniform ink label across all tiles. Runtime default is now ink `#0B0B12` (`packages/common` `answerTextColor`), matching the static `index.css` `--answer-text`; previously drifted to white. ⚠️ |

**On stage reveal**, keep each tile in place with its shape, visible letter and hairline ring. Correct tiles use `bg-state-correct text-state-correct-text`, a checkmark and `reveal.pop()` with its reduced-motion variant. Incorrect tiles use `bg-surface-3 text-ink-muted` and a small `text-state-wrong` cross. In the chart, correct bars keep full colour and show a checkmark beside the count. Incorrect bars use `opacity-55` while their labels keep full contrast. With no marked solution, tiles and bars keep their answer colours. During the open answer phase, the stage keeps the answer colours and presents the answers without interaction or keyboard focus.

**Player feedback** uses `--state-correct` or `--state-wrong` with the corresponding contrast text and the hairline ring. **Locked answer fields** use opaque `bg-surface-3 text-ink-muted`, and the player's own choice keeps `ring-2` in ink. A wrong multiple-select answer marks no single tile, because some of them may be right.

**Solution cards** use a centred heading with a green check badge. Solution chips pair `bg-state-correct` with `text-state-correct-text` and keep the hairline border. Use the stage type scale for presenter headings and chips so they remain readable at a distance.

### Teams

Derived from each team base in sRGB: `-ring` mixes in 32% black, `-text` mixes in 55% black, and `-soft` mixes in 85% white. Use `bg-team-{red,blue,green,yellow}-soft` for tinted backgrounds.

| Team | Base | Use / Rule |
|---|---|---|
| red | `#ef4444` | Team color; use derived `-text` for labels. |
| blue | `#3b82f6` | Team color; use derived `-text` for labels. |
| green | `#22c55e` | Team color; use derived `-text` for labels. |
| yellow | `#facc15` | Team color; use derived `-text` for labels. |

### Tiers — CRITICAL label colors

**Never white on gold / silver / diamant.**

| Tier | Fill | Label | Contrast |
|---|---|---|---|
| bronze | `#b45309` | **WHITE** label | 5.02:1 ✅ |
| silver | `#9ca3af` | **INK** label | 7.39:1 ✅ ⚠️ |
| gold | `#eab308` | **INK** label | 9.78:1 ✅ ⚠️ |
| diamant | `#38bdf8` | **INK** label | 8.75:1 ✅ ⚠️ |

| Gold token | Derivation from `--tier-gold` in sRGB | Use |
|---|---|---|
| `--tier-gold-light` | 18% white | Highlight gradient start. |
| `--tier-gold-dark` | 22% black | Highlight gradient end. |
| `--tier-gold-border` | 35% white | Highlight border. |
| `--tier-gold-ink` | 55% black | Highlight text, mapped as `text-tier-gold-ink`. |

### State — ink text only

| State | Fill | Rule |
|---|---|---|
| correct | `#22c55e` | **INK text.** White fails (2.28:1). ⚠️ |
| wrong | `#ef4444` | **INK text.** White fails (3.76:1). ⚠️ |

`--state-correct-soft` / `--state-wrong-soft` (`color-mix`, 78% transparent) are the soft washes for distribution bars and backgrounds. On answer reveal the tile fill itself switches to the solid state colors — see **Answer Tiles** above.

### Rank / Misc

| Token | Value | Use / Rule |
|---|---|---|
| `--rank-up` | `#10b981` | Rank-improved indicator. |
| `--rank-down` | `#f43f5e` | Rank-dropped indicator. |
| `--timer-urgent` | `#ff3b30` | Timer urgency color. |
| `--streak-color` | `#b45309` | Streak indicator. |
| `--surface-muted` | `#374151` | Muted surface. |
| `--footer-bg` | `#ffffff` | Footer background. |
| `--footer-text` | `#1f2937` | Footer text. |

---

## 3·B Component Inventory (Tailwind)

Pre-planned components — **compose UI from these, never freehand.** Every class is
a **Tailwind 4 utility bound to a §3 token** (no `tailwind.config`; tokens live in
`index.css @theme` + `:root`). Use mapped names such as `bg-answer-1` (D2).

**Buttons**

Use `Button` for `primary`, `secondary` (console), `stage` (game), `ghost` and `danger`. The component owns colour, hover (D4), radius, type and height. Callers set position and width. Buttons use `rounded-lg font-semibold`, `size-5` icons, `gap-2`, no shadow and no movement.

| Size | Classes |
|---|---|
| `sm` | `min-h-11 px-3 py-2 text-sm` |
| `md` | `min-h-11 px-4 py-2 text-base` |
| `lg` | `min-h-12 px-6 py-2 text-lg` |
| `icon` | `size-11 p-0` and an accessible name |

A link that looks like a button stays a link and takes its classes from `buttonClass(variant, size)`. Each view has one `primary` action, buttons in a group share one size.

**Cards and spacing**

- Stage and editor `Card` uses `flex flex-col gap-4 rounded-theme border border-hairline bg-surface p-4 shadow-flat`. On stage use `text-game-fg`.
- Console `SectionCard` uses `rounded-theme bg-surface p-4 outline-1 -outline-offset-1 outline-line` without a shadow. Inner surfaces use `p-3`.
- One element owns each gap. Use `gap-4` below the page header, between cards and between fields, `gap-6` between titled groups, `mt-1` between a label and its field, and `gap-2` between buttons.

**Toast / overlay card** — portal solo cards to `document.body`, fixed at the top centre. Below `sm`, `ScoreToast` is a 44px one-line card under the header row. `SoloShell` keeps that strip free so it covers neither the question counter, the mode badge nor the question. Trophy cards sit below it.

**Answer tile** — `relative flex items-center gap-3 px-4 py-3 rounded-theme bg-answer-N text-answer-text border border-hairline` + a shape icon (the non-color separator). On reveal: swap to `bg-state-correct text-state-correct-text` / `bg-state-wrong text-state-wrong-text` **in place**, keep the ring — never animate out. Long words break inside the tile and icons keep their size (`min-w-0 flex-1 wrap-anywhere`, icon `shrink-0`). `ConfidenceSelector` uses the same tiles in three equal columns.

**Answer submit** — every board sends with `SubmitButton`, also the two forms (`form` prop). It fills its `StageAction`, which owns the width cap (`max-w-xl`) and the side padding.

**Field message** — `FIELD_ERROR` with a leading `AlertTriangle size-4`, so colour is not the only sign.

**Input** uses the shared field rules in D15. Large game fields keep `text-lg`. Use `tabular-nums` for PINs.

**Dialogs and popovers** use `rounded-theme shadow-flat`. Dialogs use a fixed `bg-black/40` scrim, `p-6`, 1rem side clearance, `max-h-dvh` with the Chrome 100 fallback, and `console-scroll overflow-y-auto`. Leave 24px before the `flex flex-wrap justify-end gap-2` footer.

**Loading screen** — `LoadingScreen` fills the page while a connection, a quiz or a score is on its way: loader `h-20`, text `text-xl font-bold`, from `lg` `text-stage-value`. Do not draw a second one.

**Leaderboard row** — `flex items-center justify-between px-4 py-2 rounded-theme bg-surface border border-hairline text-game-fg tabular-nums`. A player's own row has `border-2 border-field-ink` instead, without a fill or a star. Rank deltas use the `--rank-up` and `--rank-down` tokens.

**Tier badge** — `inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold` + fill per §3 tier token: bronze → `text-white`; silver / gold / diamant → `text-answer-text` (ink, **never white**).

**Team chip** — Use the team fill and its derived ink label from §3 Teams.

**Timer** uses `tabular-nums` and changes to the urgent timer colour when time runs short.

**Footer** — Use the `--footer-bg` and `--footer-text` pair.

> Mockups (`stack-plan` §4) compose **only** from this list, in Tailwind, using
> these token-bound classes — so a wireframe is on-brand and on-spec by
> construction. New component? Add it here first (token-bound, guardrail-clean),
> then use it. The idea is BeerCSS / DaisyUI "every element ready" — but
> self-hosted, your tokens, your guardrails. The libraries are the *example*,
> not a dependency.

---

## 4. Typography

- Body and headings use Rubik Variable (`--font-display`). Preload only Latin. Local Arial and Roboto use adjusted metrics, followed by CJK system fonts.
- Use 400 for body text, 500 for labels, 600 for buttons and card headings, 700 for titles, questions and scores, 800 for PINs, final scores and awards. Reserve uppercase for console group headings.
- Counters, scores, timers, ranks and PINs use `tabular-nums`. Rubik lacks a slashed zero. Use `wrap-anywhere hyphens-auto text-balance` on questions and titles. Keep PINs together.
- Host and projector text uses `text-stage-title` (2.5–6rem at 6vh, line height 1.2), `text-stage-value` (1.5–2.5rem at 3vh) and `text-stage-label` (1–1.75rem at 2.2vh). Nothing but the toolbar is smaller than 2.2 % of the screen height. Titles share `STAGE_TITLE`; beside a picture or beyond 100 characters the question shrinks to 4.8vh, beyond 180, 300 and 450 further down to `text-stage-label`, before an answer leaves the screen (`stageQuestionSize`), from `md` on, so also on a Full HD projector at 200 % scaling (960×540). A hard line break counts as a whole line. In the reveal the bars give up height next. Below 40rem the presenter clock is `5rem` and drops its label. Keep the toolbar compact.
- Components combining classes import `twMerge` from `@razzoozle/web/utils/twMerge` so theme radii, stage type sizes and flat shadows replace their defaults.

---

## 5. Tailwind 4 Note

There is **no `tailwind.config` file** — config lives in the `@theme` block in `packages/web/src/index.css`. New brand colors go **there** or as `:root` custom properties — **not inline**.

---

## 6. Glass System — Removed (flat only)

The violet liquid-glass theme system has been **fully removed** (2026-07-17, deep-removal; SDD `docs/sdd/manager-ui-ux-refactor/`). What was deleted:

- the gated `[data-theme-style="glass"]` CSS block in `index.css` (`.glass`, `.glass-1/2/3`, `.glass-bg`, `.glass-interactive`, frost tokens);
- the theme `style` field (validator enum + `DEFAULT_THEME`) — a `Theme` no longer has `.style`;
- the glass treatment + glass docs in the skeleton engine (`skeleton-demo.ts` / `skeleton-doc.ts`);
- the dead `manager.theme.style` (flat/glass) picker labels in all 6 locales.

**Flat is the only style.** `applyTheme` keeps a **constant** `document.documentElement.dataset.themeStyle = "flat"` on `<html>` — a stable, documented `[data-theme-style="flat"]` author hook that matches the constant the skeleton demo/doc emit. There is no glass value or toggle anywhere.

**Back-compat:** an old persisted `theme.json` carrying `style: "glass"` still parses — zod strips the now-unknown key (no `.strict()`) — and renders flat. Verified by `packages/common/src/validators/theme.test.ts`.

**Do not reintroduce** `backdrop-filter`, `.glass*` classes, or a `data-theme-style="glass"` value on any surface (§2 guardrail #1 still applies).

---

## 7. Drift Anti-Patterns — Review Checklist

| Anti-pattern | Why it breaks | The rule (+ grep) |
|---|---|---|
| White text on cream (forgot `--game-fg`) | Default `--game-fg` is white → invisible text on cream (hit solo mode) | Set `--game-fg: #0E1120` on every cream shell. |
| `backdrop-blur` in shipped code | Breaks on cream, mobile, Pi | Zero hits. `grep -rniE 'backdrop-blur\|backdrop-filter' packages/web/src` |
| Hardcoded hex in component | Bypasses theme engine; can't be retuned at runtime | Read the CSS var. `grep -rnE 'bg-\[#\|text-\[#\|#[0-9a-fA-F]{6}' packages/web/src/**/*.tsx` |
| White label on gold/silver/diamant/state/coral | All fail WCAG | Ink label (`--answer-text: #0B0B12`); white only on bronze + violet primary. |
| Missing hairline on answer tiles | Bright fills fail 1.4.11 against cream | `border: 1px solid var(--border-hairline)` + shape icon on every tile. |
| Dark `bg-black/X` on an **in-flow cream surface/card** | Dark surface leaks onto flat field | `bg-surface shadow-flat` on cream; stage surface on ink. **Carve-out:** `bg-black/X` IS allowed on `position: fixed` full-screen **modal/dialog overlay scrims** — forbidden only on in-flow cream surfaces/cards. `grep -rn 'bg-black/' packages/web/src` then exclude fixed full-screen overlay scrims. |
| Unbound scrim | Legacy black scrim murks cream | `--bg-scrim: 0` in flat. |
| `glass-*` class or `data-theme-style="glass"` | The glass system is **removed** (§6) | Zero glass in shipped code. The back-compat test's `style:"glass"` input remains valid. |
| Meta/copy still saying "liquid-glass" | Stale brand language contradicts flat North Star | Describe the flat brand and its two eyes. |
| `position: fixed` overlay placed inside `SoloShell` | SoloShell's transformed / overflow-hidden wrapper becomes the containing block → the toast clips or its `z-index` is re-scoped (the in-flow achievement-badge regression) | Portal solo overlays to `document.body`, fixed top-center. Below `sm`, `ScoreToast` fades and scales within the strip under the header. The achievement stack sits just below the points card. |
| Answer tile vanishes on reveal | Tiles must recolor in place (green/red), not animate out | On reveal the tile keeps its position + ring and only swaps fill to `--state-correct` / `--state-wrong`. See §3 Answer Tiles. |

**Accepted / future-work (not drift):**
- **Podium / stage white-on-accent** is an accepted intentional **STAGE** convention (ink-text rule is for *cream* surfaces).
- **Emoji-as-icons** in recap / landing is **future work**, not a current guardrail failure.
- **Modal/dialog overlay scrims** (`bg-black/X` on `position: fixed` full-screen overlays) are allowed — only in-flow cream surfaces/cards must avoid dark fills.

---

## 8. Before You Merge UI (quick gate)

1. Set `--game-fg` on any new cream shell (`#0E1120`).
2. Grep `backdrop-blur` / `backdrop-filter` → must be **zero**.
3. No component-level hex — everything via token.
4. Answer tiles have the 1px hairline ring + shape icon.
5. Tier / state / coral use **ink** text (white only on bronze + violet primary).
6. Preview on **BOTH** cream and ink fields.
7. Verify against this document.

---

## 8·B Console (Backstage)

The admin console is the **backstage manifestation** of the same flat design language as the stage. It applies identical focus, radius, status, and spacing rules — but with its own isolated light-violet surface palette. The `.console-shell` wrapper pins the brand tokens (violet primary / secondary / amber accent) to fixed Razzoozle defaults, ensuring that uploaded game themes never recolor the admin interface.

**North Star:** Hierarchy through depth (surface layers), not glass or blur. All interactive elements follow stage guardrails. Backwards-compatible with the flat-field system (§1).

> **Normative surface contract — Manager / Console**
>
> **Allowed component families:** ListRow, SectionCard, Badge, BulkActionToolbar, LabelRow, ToggleField, FilterPill, OverflowMenu, NavItem, EmptyState
>
> **Tokens:** Console-pinned (`--color-primary` `#7c3aed`, `--color-accent` `#ff9900`), console surfaces (`--surface-*`, `--ink-*`)
>
> **Explicit prohibition:** Manager components (ListRow, console tokens, SectionCard) NEVER appear in Game views (Player, Lobby, Leaderboard, Results). Game-answer-tiles, Game-tokens (`--answer-N`, state colors) NEVER used in Manager. The two palettes are incompatible.

---

### Console Tokens

**Source of truth:** `packages/web/src/features/manager/components/console/tokens.css` (derived from `--color-primary` via `color-mix`) + `packages/web/src/index.css` (`:root` base).

**RUNTIME-themeable vs PINNED.** Two classes of token within the console:

- **RUNTIME-themeable (elsewhere in app):** `--accent-tint`, `--accent-contrast` auto-derive from the themed `--color-primary` on the stage. **Inside `.console-shell`**, these derive from the **pinned primary** and stay violet even when the design tab recolors the game.
- **STATIC (`:root`-only, never themed):** Ink family, surface family, line, ring-selected, state colors. The `.console-shell` mechanism does NOT re-pin these — they remain the console's light palette everywhere.

#### Brand / Fields (Console-Pinned)

| Token | Value | Use / Rule |
|---|---|---|
| `--color-primary` (pinned) | `#7c3aed` (fixed in `.console-shell`) | Violet, primary CTA. White text OK. **NOT themed.** |
| `--primary-contrast-text` (pinned) | white | Label on the console's pinned primary fill. |
| `--color-secondary` (pinned) | `#2e1065` (fixed in `.console-shell`) | Dark ink, headings. **NOT themed.** |
| `--color-accent` (pinned) | `#ff9900` (fixed in `.console-shell`) | Amber accent default. **NOT themed.** Use ink/contrast text on fills; white-on-amber violates §2 Guardrail #5. ⚠️ |
| `--accent-tint` | `color-mix(in srgb, var(--color-primary), white 88%)` | Soft wash for selected list rows, filters and in-page tabs. Main navigation uses neutral surfaces (D4). Header and footer stay flat on `--surface`. |
| `--accent-contrast` | `color-mix(in srgb, color-mix(in srgb, var(--color-primary), black 34%), #1f2937 12%)` | Darkened primary for legible text and icons on accent fills. Re-derived from pinned primary. |

#### Surfaces / Line (Console Palette)

| Token | Value | Use / Rule |
|---|---|---|
| `--ink` | `#111827` | **STATIC.** Primary text on all console surfaces (NavItem labels, card headings, body copy). Equivalent of `--game-fg` on stage. |
| `--ink-muted` | `#374151` | **STATIC.** Secondary labels (metadata, muted rows). |
| `--ink-medium` | `#4b5563` | **STATIC.** Mid-tone text (form hints, timestamps). |
| `--ink-subtle` | `#6b7280` | **STATIC.** Tertiary text (disabled states, footer copy). |
| `--ink-faint` | `#9ca3af` | **STATIC.** Lightest text (placeholder, very subtle accents). |
| `--surface-2` | `#f9fafb` | **STATIC.** Subtle background wash (list row hover, alternating row fills). Replaces `bg-gray-50`. |
| `--surface-3` | `#f3f4f6` | **STATIC.** Filled card surface (SectionCard base, ListRow default). Replaces `bg-gray-100`. |
| `--surface-4` | `#e5e7eb` | **STATIC.** Elevated surface (modal panels, popovers, inset cards). Replaces `bg-gray-200`. |
| `--surface-5` | `#d1d5db` | **STATIC.** Replaces `bg-gray-300` for toggle tracks and stepwise-elevation surfaces. Hover states follow D4. |
| `--line` | `#e5e7eb` | **STATIC.** Hairline borders, dividers (ListRow separator, form boundaries). ⚠️ Contrast `--line` on `--surface-3` = 1.09:1 — fails WCAG 1.4.11 for meaning-bearing distinctions; acceptable only as decorative divider. Meaning-bearing boundaries require additional spacing or fill contrast. |
| `--ring-selected` | `rgb(255 255 255 / 0.8)` | **STATIC.** Focus ring on dark backgrounds; console surfaces are light, so this is rarely needed. Replaces `ring-white/80`. |

#### State Colors (W0-2, defined in console/tokens.css)

Used for status badges, indicators, and distribution. All pass AA for normal text.

| State | Fill | Text | Contrast |
|---|---|---|---|
| Online | `--status-online-bg: #dcfce7` | `--status-online-text: #166534` | 6.5:1 ✅ |
| Offline | `--status-offline-bg: #fee2e2` | `--status-offline-text: #991b1b` | 6.8:1 ✅ |
| Pending | `--status-pending-bg: #fef3c7` | `--status-pending-text: #92400e` | 6.4:1 ✅ |

Pattern: always pair `-bg` with `-text`; never white text. `--status-*` replaces scattered `bg-green-*`, `bg-red-*`, `bg-amber-*` in the console today (F7, F8 from SDD).

**Reference:** `--state-wrong-soft` and `--state-correct-soft` from stage §3 resolve to `color-mix(in srgb, var(--state-wrong/correct), transparent 78%)` in distribution bars.

---

### Normative Design Rules (D1–D18)

**D1 — Token-only colors.** Every color in the console flows via CSS custom property. Forbidden Tailwind classes in the manager tree (grep-gated in W0-3): `*-gray-*` · `*-red-*` · `*-green-*` · `*-amber-*` · `*-blue-*` · `bg-white` · `text-white` (except documented scrims, see D10). All palette remnants migrate to token names (`--surface-*`, `--ink-*`, `--status-*`). ⚠️

**D2 — Gemappte Token-Utilities.** Verwende `bg-surface`, `text-ink`, `border-hairline`, `text-field-ink` und `text-game-fg`. Die Markennamen `brand-primary` und `brand-accent` gelten auch für Zustände wie `focus-visible:outline-brand-primary`.

**D3 — Status-token family covers all state badges.** DisplayStatusCard, StatusBadge, ConfigAI, ResultModalAnswers, and any indicator replace hardcoded green/red/amber with `bg-status-online-bg text-status-online-text` (and offline/pending variants). Status indicators must always pair fill + text (never color-only).

**D4 — Hover.** Ein aktivierbares Ziel hat genau eine optische Hover-Reaktion. Hover greift nur bei `@media (hover: hover)` und dauert 150 ms für Farben. Abmessungen, Konturstärke und Lage der Nachbarelemente bleiben stabil. Alle Aktionsknöpfe sind auf Touch sichtbar und bedienbar. Tastaturfokus behält einen eigenen `focus-visible`-Umriss. Auswahl, Fehler, Status und Sperre bleiben beim Überfahren erkennbar. Text erreicht auch im Hover mindestens 4,5:1.

| Knopfart | Eine Hover-Reaktion |
|---|---|
| Primäraktion | Oberfläche `hover:bg-primary-hover`, Textfarbe der geprüften Primärvariante beibehalten. Sehr helle Primärfarben abdunkeln, sehr dunkle aufhellen. |
| Sekundäraktion in der Konsole | Oberfläche `hover:bg-surface-2`. |
| Sekundäraktion auf der Spielbühne | Oberfläche `hover:bg-field-cream`, Text `text-field-ink`. |
| Tertiär- und Icon-Knopf | Fläche `hover:bg-surface-3` in der Konsole oder `hover:bg-field-cream` auf der Bühne. |
| Textlink | Unterstreichung `hover:underline`. |
| Destruktive Konsolenaktion | Im Normalzustand `bg-status-offline-bg text-status-offline-text`, im Hover `hover:bg-danger-hover` im Konsolenscope. |
| Destruktive Aktion auf der Spielbühne | `bg-button-danger` mit geprüftem Textkontrast, im Hover `hover:bg-danger-hover` im Spielscope. |
| Listenzeile, Tab und auswählbarer Knopf ausserhalb der Hauptnavigation | Unausgewählt neutraler `hover:bg-surface-2`. Ausgewählt bleibt `bg-accent-tint` mit persistentem Indikator. |
| Hauptnavigation der Konsole (Kopfleiste, Profil, Abmelden, Zahnrad mit Menü und mobile Schublade) | Ohne Auswahl `text-ink-medium` auf transparenter Fläche. Beim Überfahren wird nur die Schrift oder das Symbol dunkler (`hover:text-ink`). Die Auswahl behält `bg-surface-4 text-ink`, auch beim Überfahren. Keine Balken, Ringe oder Schatten. Die Zahl bleibt `bg-surface-3 text-ink-muted`. Bei erzwungenen Farben kehrt die Auswahl die Systemfarben von Text und Fläche um. |
| Spielantwort | `hover:shadow-flat` bei unveränderten Antwortfarben und Antwortindikatoren. |
| Statusknopf | Statusfarben beibehalten, im Hover nur den Rahmen hervorheben, zum Beispiel mit `hover:border-status-online-text`. |
| Gesperrter Knopf | Feste Darstellung und `cursor-not-allowed`. In der Konsole sind gesperrte Primär- und Fussleistenknöpfe ruhig grau (`bg-surface-3 text-ink-medium`), ohne gestrichelten Rahmen. Grund bei Bedarf per Fokus oder Tap zeigen. |

Wenn eine Zeile und ihr Aktionsknopf getrennte Klickziele sind, reagiert das jeweils getroffene Ziel. Statische Metadaten und Deko bleiben visuell stabil.

Bestätigungsknöpfe folgen derselben Absicht: `AlertDialog` ist standardmässig `danger`. Handlungen, die nichts löschen oder beenden (Ergebnis teilen, Quiz duplizieren, Sammel-Aktivieren, «Trotzdem starten»), setzen `confirmVariant="primary"`.

**D5 — Surface hierarchy, never `bg-white`.** Use `bg-surface` (cards, dialogs and popovers), `bg-surface-2` (list row hover), `bg-surface-3` (muted controls), and `bg-surface-4` (neutral chips). **Carve-out:** fixed modal/dialog scrims (D10) are allowed `bg-black/40`.

Rückfragen im Kopf des Quiz-Editors verwenden wie `AlertDialog` die Fläche `bg-surface` mit `border-hairline`, `p-6` und `shadow-flat`. Ihre Knöpfe stehen mobil gleich breit untereinander und ab `sm` rechts nebeneinander.

Die Hülle des Quiz-Editors schneidet mit `overflow-clip` ab, nicht mit `overflow-hidden`. Eine Fläche mit `overflow-hidden` rollt beim Fokussieren eines Fehlers trotzdem mit und schiebt den Kopf mit «Speichern» aus dem Bild. Scheitert das Speichern, liegt der Fokus auf dem Element, das den Fehler behebt, und dieses ist sichtbar markiert.

**D6 — Ink-on-fill rule (Guardrail #5 adapted for console).** Never white text on colored fills. On status badges (green/red/amber) and accent fills, use `text-ink` or the dedicated status `-text` token. White text is allowed **only** on the pinned violet primary (`--color-primary: #7c3aed`), on `--accent-contrast` (darkened primary, intentionally lowered for AA white-text legibility; see Console Tokens table), or on stage (accepted STAGE convention, not console).

**D7 — Keyboard focus.** The shared `:focus-visible` rule in `index.css` (`@layer components`) draws a 2px primary outline with 2px offset. Form controls drop the plugin shadow. Leave the outline to this rule. Keep explicit focus utilities for existing rest, selection and error outlines, clipped controls with an inward offset, and surfaces that need a different focus colour or clearance. The skip link uses field ink. Check keyboard navigation with forced colours.

**D8 — Touch targets.** Provide at least 44×44px on mobile. Buttons including `sm` and bulk actions stay at least 44px tall at every width. Only filter pills may shrink to 36px from `sm` (`token-ok: toolbar-density-36`).

**D9 — Radius.** Use `rounded-theme` for cards, dialogs, popovers, fields, list rows and answer tiles, `rounded-lg` for buttons, inner surfaces and notices, and `rounded-full` for chips, switches and avatars.

**D10 — Dialog standard = Radix Dialog + uniform scrim.** All modal/dialog overlays use Radix Dialog (focus-trap, Escape-to-close, return-focus) with `bg-black/40` scrim (the only sanctioned dark fill, fixed overlay only). In nested `DialogPanel` dialogs, overlay and content share the same stacking level so DOM order puts the newer scrim above the underlying panel. Replaces custom div + manual escape handlers + scattered `bg-black/50` / `bg-black/30` inconsistency. (See §2 Guardrail #6 carve-out.)

**D11 — Primitives mandatory.** Compose from existing inventory: ListRow (table rows), SectionCard (section containers), EmptyState (zero-state screens), FilterPill (filter/tag UI), Badge/StatusBadge (labels), PageHeader (page titles), NavItem (navigation), SubGroup (nav grouping). No handmade row lookalikes or card re-implementations. Adopt vs. refactor; migrate ClassList + StudentList to ListRow (D13, W5).

Console search uses `SearchField` with a linked label and a leading search icon. It uses `text-base`, which also keeps iOS from zooming in. Localised search placeholders end in a space followed by `…`.

**D12 — Mobile-nav grouping (IA structure).** Below 600px breakpoint: Drawer/Sheet navigation with 4 grouped sections + SubGroup primitive. **Groups + Items (exact ordering for W0-1 documentation):**
1. **Spielbetrieb/Operations** — Play, Running Games, Results, Achievements
2. **Inhalte/Content** — Quiz, Catalog, Media, Suggestions
3. **Schule/School** — Classes, Student management, Fächer (Labels)
4. **System** — Design, Mode, AI, Satellite, User Management, My Profile, Dev

The **Schule/School** group renders **only when Klassen-Modus (System → Mode) is active**; its three items (Classes, Student management, Labels) are `gated: "klassenEnabled"`, so the empty group auto-hides when the mode is off. **User Management moved to System (2026-07-17) and is ungated — always visible, independent of Klassen-Modus** (it is a general admin function, not a school-only one).

18 flat nav items collapse into this 4-group hierarchy. Desktop rail preserves grouping via SubGroup primitive.

**D13 — List-action pattern (<600px).** Rows in lists show max. 1–2 primary actions inline; overflow goes to ⋮ menu. **Title stays always visible** (`min-w-0 flex-1` + guaranteed minimum row width): below `sm` it wraps to max. two lines and breaks long words, from `sm` it truncates on one line (`rowTitleClass`). Below `sm` the block around title and meta line reserves both title lines (stable row height for one meta line, rows with chips grow with them). Title and meta always stand together. `showLabel` turns the one action a row exists for into a labelled primary button, for example «Übernehmen» in the running games. And below `sm` actions that do not fit beside the title move to their own line. Mobile screenshot in `manager-uiux-review/03-quiz--mobile.png` shows the problem (title vanished, width:0). Fixes W3-1 + W1-4.

**D14 — Primary-action placement = shell-owned ActionFooter (full-width band).** Every tab-level primary action (Create, Import, Start, Save, bulk) docks into the shared `ActionFooter` (`components/ui/ActionFooter.tsx`). The footer is **owned by `ConsoleShell`**, not by the tab panel: it is a `shrink-0` sibling of the scrollable body (Nav rail + Tabpanel), spanning the **full ConsoleShell width** like the header — from left shell edge to right shell edge, under both navigation and content. Tabs **register** footer content via a shell-local portal host (`ActionFooterHost` + context `register()` with mandatory cleanup); they do not mount their own sticky/fixed footer surface.

**Architecture (normative):**
```text
ConsoleShell
├── HeaderBand           full shell width
├── BodyGrid             NavigationRail + ScrollableTabPanel
└── ActionFooterHost     full shell width (sibling, NOT a tabpanel child)
```

**Supersedes (deprecated 2026-08-01, program #983):** The prior D14 wording that treated ActionFooter as a *direct flex child of the tabpanel* with `position: sticky`, negative margin bleed (`-mx-4 -mb-4` / `sm:-mx-6 sm:-mb-6`), and content `pb-20` / `scroll-padding-bottom` clearance. Those patterns solved W2/W3 sticky geometry but clip the nav rail and force overlay hacks. They are **forbidden** for new work (see AF-03, AF-17). Migration: WP-AF03…AF09 under parent issue #983.

**Still true from prior D14:** Top-of-list creation bars or header-corner create buttons are a D14 violation for the screen's primary action. Header actions in normal document flow remain conformant **only** for secondary/utility actions (refresh, filter, view toggles). Actions must never float **over** content (F5 regression). EmptyState recovery CTAs may stay in content when they solely fix the empty state and are not duplicated in the footer (AF-09). Origin: W3-3; re-affirmed 2026-07-17 (Quiz top creation bar); shell-band rewrite 2026-08-01 (#983 / AF-01…AF-18).

#### Manager ActionFooter Manifest (AF-01…AF-18)

Canonical console rules for the manager ActionFooter. **D17 applies:** this section lives only in `design.md` — do not add a parallel `*.manifest.md` as a second source of truth. Implementation program: Gitea #983.

##### AF-01 – Shell ownership

The manager ActionFooter belongs to `ConsoleShell`. A tab declares footer **content** (zones/slots); it does not own a sticky, fixed, or local footer surface.

##### AF-02 – Full-width band

Header and footer share the same outer shell bounds. The footer starts at the left shell edge and ends at the right shell edge. A footer that begins only to the right of the nav rail is non-conformant.

##### AF-03 – No overlay

The footer is a `shrink-0` sibling of the scrollable body. It must never cover content. Negative margin, bottom-offset, and `pb-20`-only-for-footer-clearance hacks are forbidden.

##### AF-04 – Visual hierarchy

- Footer surface: `bg-surface`
- Top divider: `border-line`
- Optional light upward shadow via existing shadow tokens only
- No inner card, no own radius, no glass, no blur
- Shell clips both bottom corners
- Same horizontal shell padding logic as the header
- Header and footer share the same flat surface; no gradient. The page title stands only in `PageHeader`, not in the header band

##### AF-05 – Four semantic zones

1. **Context:** selection, record identity, dirty/bulk state  
2. **Controls:** options that change the immediately following commit/start  
3. **Secondary/Overflow:** at most two visible secondary actions  
4. **Primary:** at most one primary action  

The API maps these zones as named props/slots. Unstructured free `children` are not allowed after migration (AF09).

##### AF-06 – Primary action

- At most one Primary Action per footer.
- Primary is last in DOM order.
- Desktop: outer right.
- Mobile: full available width or clearly strongest action.
- Save / Start / Create / Apply are Primary.
- Destructive actions are never Primary without a confirmation dialog.
- Compact footer (2026-12-25): the single primary action always shows its text label beside the icon, including at 390px. The label is visible text, not `sr-only`, and no breakpoint hides it. Secondary actions stay icon-only 44×44 (`h-11 w-11`).

##### AF-07 – What belongs in the footer

- Start, Save, Apply, Create, Import, Export primary actions  
- Bulk actions outside list views. List selections use the W6 toolbar in the content area.
- Options that change the immediately following commit/start  
- Dirty, saving, validation, or selection status  
- Wizard Back / Next / Finish  

##### AF-08 – What stays in content

- Search, filter, sort, view toggles  
- Purely informative preview  
- Row actions and their overflow menus  
- List selection actions in `BulkActionToolbar` (W6, point 10). The catalog keeps Create in the footer during selection.
- Navigation  
- Form fields that constitute the page body  
- Modal actions in the respective dialog footer  

##### AF-09 – Empty-state exception

An `EmptyState` recovery CTA may remain in content when it solely resolves the empty state. It is not duplicated in the footer. Normal page primary actions still go in the footer.

##### AF-10 – Responsive behaviour

- `≥1280`: prefer one row, max two.  
- `920–1279`: context rail + two-line action cell.  
- `600–919`: full width without rail cell.  
- `<600`: controls in a closed-by-default footer disclosure; actions stay visible.  
- No horizontal footer scroll.  
- Interactive targets ≥ 44×44 px.  
- Respect bottom safe-area inset.  

##### AF-11 – Controls

- Footer controls are compact and visibly labelled.  
- Dropdowns use the existing `Select`.  
- Toggles use existing toggle primitives.  
- No long description copy in the footer.  
- Help via accessible short description, tooltip, or dialog.  
- No large `SectionCard` / setting cards in the footer.  
- Participant limit as compact select: Unlimited, 25, 50, 100, 200, Custom (Custom reveals a compact number field with server bound).  

##### AF-12 – States

| State | Behaviour |
|---|---|
| Default | normal controls and actions |
| Selection | Context shows count; bulk actions replace normal actions where sensible |
| Dirty | explicit status; **no** global opacity dimming of the whole bar |
| Saving | status via `aria-live`; affected controls/actions disabled |
| Validation error | message next to control; focus first invalid field |
| Error | inputs retained; retry reachable |
| Success | toast or short status without lasting layout shift |

##### AF-13 – Accessibility

- Shell host is a semantic `<footer>` with translated `aria-label`.  
- Natural tab order: Controls → secondary → Primary.  
- No focus traps except inside a real Radix dialog.  
- All controls have visible labels and stable IDs.  
- Disabled reasons are not available via `title` alone.  
- Status uses `role="status"` / `aria-live="polite"`.  
- On tab switch, no stale footer actions remain focusable.  
- Respect reduced motion.  

##### AF-14 – No empty footer

Tabs without page actions reserve no footer height. No decorative empty bar. An `ActionFooter` or `ActionFooterCompact` with no action renders nothing. Status and dirty indicators appear in the band only alongside actions. The shell host uses `empty:hidden`, so an empty band is invisible and takes no space. This supersedes the 2026-08-02 decision that kept a reserved band on tabs without actions.

##### AF-15 – Explicit tab policy

Every manager tab registry entry must use one of:

```ts
type ActionFooterPolicy =
  | { actionFooter: "required" }
  | { actionFooter: "optional"; actionFooterReason: string }
  | { actionFooter: "none"; actionFooterReason: string }
```

A new tab without policy must fail typecheck. `none` and `optional` require a reason.

##### AF-16 – Runtime / test contract

- `required` without a registered footer → error in development/test  
- more than one footer → error in development/test  
- `none` with a registered footer → error in development/test  
- `optional` may be null or one instance  
- Contract re-checked when the active tab changes  

##### AF-17 – Forbidden patterns

```text
ActionFooter inside tabpanel DOM
position: sticky
position: fixed
negative mx/mb/bottom compensation
pb-20 solely as footer clearance
duplicate Primary in header and footer
empty footer bar
page-specific footer colours or shadows
unlabelled selects/toggles
multiple visible Primary buttons
large cards or long explanatory copy in the footer
global storage of React nodes/handlers
```

##### AF-18 – New tabs and generator

New manager tabs are created via a manager-tab generator (`pnpm g:manager-tab`). The generator requires a footer policy and produces:

- PageHeader / content scaffold  
- ActionFooter skeleton when `required`  
- Reason comment when `none` / `optional`  
- Unit test for the policy  
- No header primary action  

**Implementation track (not design text):** AF02 policy types → AF03 host → AF04 portal ActionFooter → AF05 zone API → AF06/07 Play → AF08.x migrations → AF09 cleanup → AF10 CI gate → AF11 generator. Parent issue #983.


**D15 — Form standard.** `Input`, `Select`, `NumberInput` and `DateInput` use D7 focus and `min-h-11 rounded-theme border border-hairline bg-surface px-3 py-2 text-base font-semibold text-ink`. Keep at least 16px text to avoid iOS zoom. Reserve `pr-9` for the select arrow. Placeholders use normal weight. Labels use `block text-sm font-medium text-ink-muted`. Hints use `text-sm` or `text-xs` with `text-ink-subtle` on white and `surface-2`, or `text-ink-medium` on `surface-3`. Reserve `ink-faint` for decoration. Native `<input type=date>` (no date-picker library). Error states use adjacent error message + `aria-invalid=true` on control + focus first invalid field. The field message is the only one: a note already standing at the field becomes that message instead of being repeated elsewhere; a toast reports a mistake only when no field can show it. Never color-only signals. Replaces custom focus-rings + divergent input heights.

**D16 — States (empty/loading/error).** Use EmptyState primitive (icon + headline + explanation + CTA) for zero-state, no results, and error screens. Loading screens carry `aria-live=polite` messaging (no dead-ends). Never leave a screen without state coverage.

**D17 — Doku canonical.** The Console (Backstage) section in `design.md` (this document, inserted before §9 Reference Docs) becomes the single source of truth for console tokens + D1–D18. Never maintain a parallel console design in CLAUDE.md or elsewhere. Judge-suggestion to put it in CLAUDE.md was **overridden** — `design.md` is the app's design constitution.

**D18 — Heading scale (linear, no skips).** Console headings follow: **h1** `text-xl leading-7 font-bold` · **h2** `base` + `semibold` · **h3** `sm` + `semibold`. No h1→h3 jumps (F17: SectionCard was h3, should be h2). Page titles = h1, section titles = h2, card/group titles = h3. Enables heading-based nav + screen-reader outline. **Carve-out:** Dialog/modal titles are a separate semantic layer (`text-lg font-semibold`) — applied app-wide via the Radix Dialog title element, outside the page-section hierarchy. Dialog headings do not participate in outline navigation and do not reset the h-level count.

---

### Enforcement

**Gate script** `scripts/check-manager-tokens.sh` (W0-3) enforces D1, D2, and D10 scrim whitelist via grep. Colors forbidden by D1 fail CI unless marked with inline `token-ok: <reason>` comment. Example:
```tsx
// On a stage modal, white-on-primary is OK:
<button className="… text-white bg-brand-primary …" /> {/* token-ok: stage-white-on-primary */}
```
Documented exceptions (D8 toolbar-density, D4 destructive-intent, etc.) require 1-line rationale + reviewer sign-off.

### W4 Amendments — Chip/Pill Canon (2026-07-16)

**D19 — Chip canon.** Every metadata chip/pill in the console is built on `Badge` (`components/manager/Badge.tsx`), whose exported `chipBase` owns structure (inline-flex, rounded-full, px-2.5 py-0.5, text-xs font-semibold). Color/tone variants pass ONLY color classes via `className` (merged, never replacing structure). Never hand-roll an inline chip `<span>` — that duplication caused the 2026-07-16 drift across Users/Catalog/Students. `LabelChip` builds on `chipBase` too (adds palette, hairline border, remove-X).

**D20 — Filter-pill canon.** Every filter pill uses `FilterPill` (`components/manager/FilterPill.tsx`). Active-state color deviations (e.g. label palettes) go through the `activeClassName` prop only; base, outline, and focus styles are fixed.

**D21 — Overflow menu canon.** Row overflow menus use the shared `OverflowMenu` (`components/manager/OverflowMenu.tsx`) — never a local copy. It owns the WAI-ARIA behavior (Escape on wrapper, focus into first menuitem on open, focus return on close).

**D28 — Scrollbar canon.** Every in-app scroll surface (console content, navigation rail, drawers, any `overflow-y-auto` panel) uses the themed scrollbar treatment (`.console-scroll` / `.nav-scroll`: `scrollbar-width: thin`, primary-tint rounded thumb, transparent track) — never the raw OS scrollbar. New scroll containers add the shared class; do not hand-roll per-container scrollbar CSS. `scrollbar-gutter: stable` only where layout-shift on overflow toggle matters (main content), not on narrow rails.

List wrappers use `space-y-3` between rows.

---

### W6 Amendments — Row-System Kanon (2026-07-22)

**Row-System-Kanon (SDD: docs/specs/manager-row-system.md R1–R27).** Vereinheitlichung aller Manager-Listenzeilen (9 Tabs) unter einheitlichen Design-Entscheidungen. Neue normative Punkte:

1. **Hover nur am Klickziel.** Der aktivierbare Zeilenkörper erhält bei Hover `bg-surface-2`. Die Hülle und passive Metadaten bleiben stabil. Die Auswahl behält `bg-accent-tint`, `outline-brand-primary` und ihren Indikator.

2. **`console/rowStyles.ts` = Single Source.** Zustandsfarben EXKLUSIV branchen. Tailwind v4 ordnet die Basis-Utilities unabhängig von der `clsx`-Reihenfolge.

3. **Zeilendichte.** `default` verwendet `p-4`, `compact` verwendet `px-4 py-2`. Titel tragen `text-sm font-semibold`, Metadaten `text-xs`. Die Ruhekontur ist `outline-1 -outline-offset-1 outline-line`, die Auswahl `outline-2 -outline-offset-2 outline-brand-primary`. Beide bleiben ohne Schatten.

4. **Leading-Icons und Aktions-Hover.** Leading-Icons verwenden `text-ink-muted` (D22a). Jeder Aktionsknopf verwendet die eigene Hover-Fläche gemäss D4.

5. **`assignTriggerClass` kompakt.** `before:-inset-y-3` erweitert die Trefferfläche auf mindestens 44 px. Bei einer Zeile reicht der freie Rand. Der Behälter nutzt `flex flex-wrap items-center gap-x-1.5 gap-y-6`, damit nur zwischen umgebrochenen Chip-Zeilen 24 px Platz bleiben. Die Chips haben keine vertikalen Aussenabstände.

6. **FilterPill und Sammelaktionen.** Sammelaktionen behalten `min-h-11` bei jeder Breite. Nur `FilterPill` darf ab `sm` auf 36 px schrumpfen (`token-ok: toolbar-density-36`).

7. **`console/listMotion.ts` = Bewegungs-Kanon.** Der Reiterinhalt blendet zentral über 140 ms ein. Listen haben keinen eigenen Container-Fade. Nur die ersten Zeilen beim ersten Besuch je Reiter und Sitzung nutzen `console-enter` (Deckkraft und 8 px, 220 ms, `cubic-bezier(0.16,1,0.3,1)`, Verzögerung `min(index, 4) * 30 ms`). Suche, Filter, Rückkehr und reduzierte Bewegung zeigen Zeilen sofort.

8. **W7-D27 wurde NICHT übernommen.** Checkbox bleibt im selection-Slot, ⋮ bleibt letzter Action-Slot — Bestand über Perfektionismus.

9. **SettingRow-Grid-Kanon.** Alle Einstellungszeilen (LabelRow/ToggleField) nutzen `sm:grid-cols-[15rem_minmax(0,1fr)]` — Label-Spalte FIX 15rem (== pl-60-Beschreibungslinie), Controls beginnen exakt dort. Mobile: Schalter stehen rechts neben dem Namen (`grid-cols-[minmax(0,1fr)_auto]`), Sperrgrund, Beschreibung und Status darunter über die ganze Breite. Andere Felder stapeln weiterhin unter ihrer Beschriftung. Verbot: `sm:max-w-60`-Label-Breiten verursachen Switch-Drift.

10. **Bulk-Toolbar-Kanon.** Genau EINE Komponente (BulkActionToolbar), rendert sich selbst mit `mb-3 w-full`. Slot IMMER direkt nach Filter-/Suchzeile, vor Select-all/Liste. Button-Reihenfolge: [Aktivieren][Deaktivieren][…][Löschen], Löschen letzte Aktion, variant="danger", Label immer manager:bulk.deleteSelected. Kein View-eigener Wrapper.

11. **Selection-Kanon.** Zeilen-Checkboxen IMMER als Sibling AUSSERHALB klickbarer Karten-/Zeilen-Wrapper (ListRow: selection-Prop bzw. Sibling-Div); die Karte daneben trägt `min-w-0 flex-1`. Header-Checkbox mit indeterminate; Auswahl-Scope = gefilterte IDs (useEntitySelection).

12. **Chip/Label-Kanon.** Zuordnungs-Chips (z.B. Klassen an Schülern) nutzen Badge-Komponente: ~28px Höhe, text-xs, px-2 py-0.5, flex-wrap. Keine 44px-Pills pro Zuordnung. Entfernen-× mit sichtbarem Fokus + aria-label.

13. **Dialog-Kanon (Bulk) & Server-Bestätigung.** AlertDialog immer mit title + description (Namens-Vorschau max 5 + manager:bulk.andNMore) + confirmDisabled während laufender Operation. Loading-Flags via Settled-Callbacks zurückgesetzt. Schreib-, Lösch-, Logout- und KI-Key-Aktionen bestätigen erst nach passender Serverantwort (`useAckQueue.ts:138-288`, `requestId` in `quizz.rs:165-193`, `clientRef`/Tuple-Bestätigung `(catalog, id)` in `catalog.rs:294,321-355`, `results:bulkDeleted` in `ConfigResults.tsx:107-135`, `emitWithAck` für persönliche KI-Keys in `ConfigProfile.tsx:26-34,119-165`); wenn ein Request (auch mit `requestId`) nach dem Timeout noch als `overdue` aussteht oder ein verworfener `requestId` wiederholt wird, wird vor dem nächsten Request neu verbunden (`useAckQueue.ts:142-170,226-234`). Das Teilen eines öffentlichen Ergebnis-Links verlangt vor dem Kopieren eine ausdrückliche `AlertDialog`-Bestätigung (`ConfigResults.tsx:177-212`), und Dialoge (`ConfigResults`, `CatalogQuestionModal`, `ConfigSkeleton`) geben den Fokus beim Schliessen an den geklickten Auslöser zurück.

    Die Sammellöschung nennt neben der Namensvorschau auch die Löschfolgen für verknüpfte Daten. Bei Lehrpersonen warnt der Dialog vor dem Mitlöschen von Klassen und Schülern. Der Bestätigungsknopf heisst «Ausgewählte löschen».

    Formulardialoge (Klasse anlegen und umbenennen, Schüler anlegen) schliessen erst nach der Erfolgsantwort. Bei einem Fehler bleiben sie mit allen Eingaben offen. Der Absendeknopf ist während der Anfrage und bei leerem Pflichtnamen gesperrt. Jedes Feld hat ein sichtbares `label`, der Platzhalter ersetzt es nicht.

14. **Select-Breiten.** Formulare/Settings-Selects nie full-width auf Desktop — `w-full sm:w-72` (bzw. max-w-sm) rechtsbündig in der Control-Spalte.

15. **i18n.** Keine neuen defaultValue-Fallbacks; Bulk-Vokabular aus manager:bulk.*.

---

**This section consolidates the manager console into the flat design system.** Read it alongside §1–7 (the stage guardrails apply equally). When in doubt, ask: "Is this token-driven? Does focus follow D7? Are ink colors on fills?" — those three gates catch 80% of drift.

---

## 8·C Game-Präsentator (Host / Display Screens)

Host/Display facing screens (Lobby, Question Display, Leaderboard, Podium/Recap) use the stage flat-design language with cream-field backgrounds. Applies identical token set and guardrails as stage (§1–§7).

### Allowed Component Families

- AnswerButton / AnswerTile (hairline ring + shape icon per §3)
- LeaderboardRow (§3·B)
- TierBadge (§3·B, ink labels only)
- TeamChip (§3·B, derived -text)
- Timer (tabular numerals, §3·B)
- Modal / Dialog (§3·B fixed scrim)
- Button (primary, stage, ghost, danger — stage versions)
- EmptyState (stage version, cream field)

### Lobby

- Up to 20 players: from `lg` and a viewport height of 720px, players float around the PIN and QR code below the toolbar (`LOBBY_SLOTS`). Floating cards allow two name lines and use smaller avatars so neighbouring names stay clear. Players stand still. On narrower or shorter viewports, or while a team warning or balancing control is visible, the scrollable roster grid follows the QR code. A paired display with balanced teams keeps its floating roster and shows the team counts beside the players. Avatars stay clear of the PIN, counter, QR code and team counts.
- From the 21st player, and then until the room closes, the same stage sizes show two calm side columns left and right of the logo, PIN, counter and QR code: three cards per row, a `size-10` to `size-12` avatar above a name of at most two lines (at least 14px, growing with the height), no floating. 36 players fit without scrolling from 1280×720. With more players the last place shows `+ n`; on the host it opens the scrollable roster grid, so every player can be removed. Below 1280px (XGA projectors, tablets held sideways) the centre narrows to at most 28rem, with a smaller logo and the PIN below the address, so ordinary first names stay on one line. A host with unbalanced teams keeps the roster grid.
- **Backdrop.** One idea on every presenter view: the two eyes of the wordmark, so large that they form the room (`StageEyes` in `CreamBackdrop.tsx`). Two light fields of view overlap in the middle, where the PIN and the QR code stand. Each half of the class sits inside one iris, `--color-primary` on the left and `--color-accent` on the right, both flat and faint. The irises wander together, a few pixels per second, without a stop, a turn back or a beat. Animate `transform` only. Add no stars, bubbles, glows or movement when somebody joins. Reduced motion shows the same picture at rest.
- From `lg` the QR code, the join text and the PIN grow with the window height. At 1366×768 the floating layout fits without scrolling.

### Dialogs of the Host

- All of them use the surface card and scrim from §3·B, `text-field-ink`, and the shared `Button`: `stage` to cancel, `danger` to remove or end.
- The display status panel uses the same viewport height limit as the pairing panel and scrolls internally. On the pairing screen, the app title and fullscreen control share a header. The pairing content scrolls between this header and the waiting message when space runs out. The address and the waiting message use `text-stage-label` in full ink. The pairing code gives back the letter spacing after its last letter, so it stands in the middle.

### Recaps

- Below `md`, the compact award card scrolls independently of the progress and controls. Keep the opaque control row below the card and its buttons at least 44 px tall. This applies to the shared result, podium and round recap.

### Podium, Standings and Pause

- **Podium with teams.** From `lg` the team ranking stands beside the podium, above the player ranking where there is one, so medals and points stay in view. A projector does so from `sm`, as nobody scrolls it. Phones keep the teams on top.
- **Leaderboard and podium ranking.** At every width a projector shows whole rows only, and `ranking-more` below them says how many follow. It takes its room from the rows only when names are missing, and never resizes the measured frame, so nothing flickers.
- **Overall standings.** Nobody scrolls the projector: its rows shrink to one line of text before players are left out. 30 fit from 960×540, 36 from 1366×657. The list measures how many rows it shows whole, and if names are missing, a last line says how many follow. The host scrolls instead.
- **Pause.** The host resumes on the paused screen itself, in classic games as in the three worlds. Projector and phones show the notice without a button.

### Token Set (Stage Only)

- Brand: `--color-primary`, `--color-secondary`, `--color-accent` (runtime-themeable, NOT console-pinned)
- Answer tiles: `--answer-1` through `--answer-4`, `--answer-text`
- State: `--state-correct`, `--state-wrong`
- Fields: `--game-fg` (set to `#0E1120` on cream shells by GameWrapper)
- All tokens via `color-mix` or CSS vars; never console tokens

### Critical Prohibition: No Console Contamination

**Manager/Console tokens and components MUST NOT appear in Presenter views.** Forbidden:

- Console tokens: `--surface-*`, `--ink-*`, `--line`, `--ring-selected`
- Console components: ListRow, SectionCard, BulkActionToolbar, LabelRow, ToggleField, FilterPill (console version), NavItem (console nav)
- Console palette / pinned tokens: `--color-primary` (console `#7c3aed` pin) is conceptually different from stage primary (runtime-themed)

### Scene Text on a Display

- Text that Pixi draws on `/display` and `/satellite` is at least 2.2 % of the screen height (`displayFontSize`), so the last row can read it. Phones and the host console keep their own sizes.
- **Deep Sea: the name stands beside its fish**, in the same lane: ahead of it, or behind it where the screen ends or another name is in the way. The lanes start below the standings, whatever the aspect ratio cuts off. Where the names do not all fit, the better rank keeps its name; ranks 1 to 3 choose first.
- **Deep Sea: the whole class stays in the picture.** The world grows with the quiz and the camera follows the leader. From the first score on, the others stand between the left edge and the leader by their share of the best score, so the order of the fish is the order of the points. Only before that is the class staggered at the start. An upright window cuts off the sides, so both ends keep 100 logical px to the part in view, also when the window turns. On the host the name stands above the fish; there, fish with equal points spread by half of that stagger, but stay short of the next better score. In an upright window equal leaders get their room first: 56 logical px per column, at most a third of the part in view.

### Answer Phase and Toolbar

- **Nothing overlaps.** `Answers` always renders `QuestionStage` with `fitContent`: question, media, HUD, tiles. The picture gives way first (at least 160px on the stage, 96px on phones). Content that is still too tall starts at the top (`justify-center-safe`), so the question is never cut off. On a phone below 40rem without media a long question scrolls together with the answers, and `stage-scroll-hint` says that more follows. It never ends in a box of its own.
- **Live player screens below 40rem high:** portrait shares a row between media and the HUD. Landscape puts the question beside the HUD and the media beside the answers. Media reserves its space before loading.
- **A child's phone held sideways** (`phone-sideways`: below 40rem high, 30rem to 64rem wide, never on the host or the beamer) without media shows the question beside the clock and the answers below, live and in solo. The clock measures 3rem and drops its label, the question is `text-xl`, the slider value `text-3xl`, the submit button 44px high. The solo bars shrink to one row each. On every player screen below 40rem the verdict icon stays at `max-h-16`, so its words are in view.
- **Tile padding follows the window height** (`lg:py-[clamp(0.75rem,2vh,2.5rem)]`), for tappable and revealed tiles alike.
- **Toolbar below `xl`:** progress, auto mode and phase actions (rejoin, advance, exit) share the first row. Media, diagnostics and display controls sit on the second row. Below `sm`, the fullscreen button is hidden and toolbar padding is `p-2`. The classic toolbar uses `p-4` from `sm`.
- **Host lobby on short phones:** the QR preview shrinks to keep its enlarge action in view. The dialog retains the full-size code.
- **Toolbar over a scene (`fullBleedCanvas`):** floats transparently from `xl`. Below `xl` it is opaque and stays in the flow, because its second row would cover season, weather and team values.

The shell (`GameWrapper.tsx`) forces `--game-fg: #0E1120` + cream background; the stage guardrails (§2 Guardrail #5, ink labels on colored tiles) apply in full.

---

## 8·D Game-Client (Player)

Player-facing game views use the same stage tokens and guardrails as the Presenter. Entry uses the field in §1.

### Allowed Component Families

- Input (PIN, username — §3·B)
- Button (primary, stage, ghost, danger — stage)
- AnswerTile (§3·B)
- Modal / Dialog (§3·B)
- TierBadge (§3·B)
- EmptyState (stage)

### Token Set (Stage, Identical to Presenter)

- Inherits all stage tokens from §3 (answer tiles, state, brand, fields)
- `--game-fg: #0E1120` set by stage shell
- Fixed viewport frame: `GameWrapper` (`GameWrapper.tsx:222-224,261-264,686-691,724-736,766`) pins the player section to `h-dvh flex-col overflow-hidden`, scrolls the content area internally (`min-h-0 flex-1 overflow-y-auto` + `my-auto`), and keeps `player-footer` (`shrink-0`) below it so answer actions stay on the name bar and reachable on short viewports (`375×667`). `SoloShell` (`SoloShell.tsx:48,76,94`) uses the same `h-dvh overflow-hidden` + internal scroller + fixed bottom bar layout. The auth layout sizes its internal scroller to the visual viewport (§1).
- **Top bar in every mode.** Sound and vibration stay visible for players, also in Flower Battle. Hide the question number at game end. In experience finales, show the personal score once. Put it beside the rank for a unique match by name and rank. If the ranking omits the player (e.g. rank 5 in Top 3) or the match is ambiguous, keep the score in the name bar. Hide it there when the separate result card shows it.
- **Answer stage** (`SELECT_ANSWER`) fills the scroller. Submit buttons go through `StageAction` into `stage-action-row`, an opaque, borderless bar spanning the visible scroller. Only live play cancels the scroller's horizontal padding. In solo, practice and assignments the padding sits outside the scroller. In portrait on phones, longer picture questions show five lines and part of the next line to signal scrolling. Below 22.5rem the check mark of a tile stands under its shape, so that short words keep their width. A slider that is not fully in view is not sent: the first tap on its button scrolls it into view, the next one sends. In a window too low for slider and button on top of each other, that tap moves the button into one row with the value and the slider, so it is never in view alone. The end of the time sends as always.
- **Answer confirmation.** Show sending or saved beside the live clock, with the counter below the message. Confirm only after acknowledgement or a confirmed reconnect. On the waiting screen the confirmation replaces the spinner. Only a saved answer gets a check in a `size-16 bg-brand-primary text-primary-contrast-text` circle with one reduced-motion-aware `reveal.pop()`. Reserve the correct-answer colour for the verdict. An open team vote takes priority over the waiting hint.
- **Trophies.** The recap, gallery and reward rows share the `AchievementBadge` disc and `trophyCardClass` frame. Earned trophies use `bg-surface`, a tier-coloured ring and a tier-filled disc with an ink ring. Put the `size-10` glyph on the disc and the name below in `text-field-ink`. Keep locked discs grey and static. On short screens keep three rewards and the rank above the footer.
- **No `:has()` for layout that must hold on Chrome 100.** The rule is dropped there. Pass a prop instead (`mediaType`).
- `EmojiPinInput` (`EmojiPinInput.tsx:16-24,64-77,163-167,354-361`): search folds accents (`NFD` + `\p{M}`) and typographic apostrophes (`\u2019` → `'`) in translated names and legacy labels. It lowercases the text before folding `ß` to `ss`, so `Fussball` matches `fußball` and `FUẞBALL`. The picker also matches emoji symbols. It shows them in a grid of five columns, so that every cell is at least 44 px wide at 320 px. The name is the accessible name of the cell; the printed login sheet shows it under each symbol. Up and down move by row, left and right by symbol once one is active. Typing a printable character on a slot opens the picker; PIN errors render in `text-field-ink` on `bg-state-wrong-soft` with `<AlertTriangle>` while `Username.tsx:310-318` suppresses the duplicate outer alert when `EmojiPinInput` is mounted.

- Join form text (`Username`, `PlayerNameSelect`, `EmojiPinInput`): `text-field-ink`, hints and placeholders `text-field-ink/70`, hover and active row `bg-field-cream`. A chosen class name stands in full above the search field; the join button only says «join» (`game:classJoin.submit` in both forms) and points at that line with `aria-describedby`. Choosing a name focuses the first empty PIN field and leaves the emoji picker closed. An empty class list shows one `role="status"` line and no controls; a search without a hit keeps the search field. With two fields both labels are visible. Only errors about the name set `aria-invalid` and sit under the name; every other error sits before the button.
- **Connection loss while joining.** The form stays with the PIN, the name, the class list and the emoji PIN. Its button is disabled and reads `common:reconnecting`. An attempt without a reply can be sent again once the connection is back. A linked PIN goes out by itself, once per connection, until the server answers or the player types another one. A late answer to a PIN the player has replaced is ignored.
- **Solo result.** The footer button names what comes next: `game:solo.next`, on the last question `game:solo.finish` («Zum Ergebnis») or `game:solo.finishAssignment`. It does not move; the celebration belongs to `ScoreToast`. On phones the finished screen shows the quiz title at `text-xl`, below the weight of the score. An empty leaderboard says «no results» only after the server answered: it reads `common:loading` while the score is on its way and is left out after a failed submission. The result stays after a reload or a visit to the study or trophy page until «Nochmal spielen»; leaving a running round keeps it too. Unanswered questions get their own tile, and the rate then takes the full row, so no tile stands alone.
- **Solo verdict.** When the answer is checked, verdict and solution scroll into view above the action row (`SoloAnswers`, `scrollIntoView` with `block: "nearest"`). Colour never carries the verdict alone: solo and assignments name it in `ScoreToast`, practice in the `solo-note` line, which holds its place from the start so the answers do not move. A slider value inside the tolerance is right, and the card still names the exact one. A missed pin shows the right zones, and the line above the picture says so.
- **Solo messages.** Load errors and the study lock use `SoloMessageCard`: the message, then the primary way on (`common:offlinePage.retry` or `game:study.checkAgain`), then the `stage` button. When an assignment could not be handed in, sending it again is the primary action.
- **Assignment (`/quizz/:id/assignment/:assignmentId`).** Sign-in, overview and result stand on one `AssignmentCard`; the parts live in `features/game/components/assignment/`. Every page has one primary button, on the overview the way on (start, continue, try again, submit) or the solutions once nothing else is left. The questions run on the solo stage: `SoloShell` shows the child's name and «sign out» (`headerAction`) instead of the mode badge and no total score. From ten minutes before the deadline the bar names the time, on phones in its lower padding above `ScoreToast`. An answer without a reply stays locked and is sent again as it was, because the first one counts. No leaderboard, no trophies. Solutions show only after the server has released them again at that moment. Each new view hands the focus to its heading or message. The solutions name each verdict in words beside the colour and keep «back» in a bar at the bottom.
- **Shared result (`/r/:id`).** The three podium columns use the same type. Steps and medals show the rank, so shared places look alike.
- The emoji picker focuses its search on opening, except when a slot is tapped on a touch screen (`pointer: coarse`): the keyboard would cover the symbols. When its data arrives, it scrolls into view only while focus remains inside or on a slot. The keyboard-active emoji keeps an inset `outline-field-ink` even when the pointer hovers over another symbol.

### Critical Prohibition: No Console or Presenter Cross-Leakage

**The Player client is strictly stage-domain.** Forbidden:

- Any console token or component (§8·B family)
- Mixing Presenter-specific logic (leaderboard, display-only views) into Client views
- Manager-facing strings or controls in Player UI

The client and Presenter share the stage design system; they differ in PURPOSE, not tokens.

---

## Surface-Family Sanity Check

| Surface | Tokens | Allowed Components | Forbidden |
|---------|--------|-------------------|-----------|
| Manager / Console | Console-pinned: `--color-primary` (#7c3aed), `--surface-*`, `--ink-*` | ListRow, SectionCard, Badge, BulkActionToolbar, NavItem, LabelRow, ToggleField, OverflowMenu | Game tokens, stage components, game-tiles |
| Presenter (Host / Display) | Stage: `--answer-N`, `--state-correct/wrong`, `--game-fg`, runtime-primary | AnswerButton, LeaderboardRow, TierBadge, Timer, Modal, Button | Console tokens, Manager components |
| Client (Player) | Stage (identical to Presenter) | Input, Button, AnswerTile, Modal, EmptyState | Console, Manager, Presenter-specific logic |

**Golden rule:** A component built for the Manager uses `--surface-*` / `--ink-*` tokens and NEVER appears in a game view. A stage component uses answer-tile tokens or state colors and NEVER imports a console component. The three families are hermetically sealed at the token level.

---

## 9. Reference Docs

This `design.md` is the **canonical summary**. The deep-dive sources live in `docs/design/`:

- `docs/design/razzoozle-flat-design-decisions.md` — D1–D8 decisions.
- `docs/design/razzoozle-flat-palette-verified.md` — WCAG contrast proofs.
- `docs/design/razzoozle-flat-design-gap-analysis.md` — audit + brand pillars.
