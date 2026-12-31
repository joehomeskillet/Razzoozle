# Razzoozle Design System

Why: [MANIFEST.md](docs/design/MANIFEST.md), measures: this file.

> **Canonical design-system reference.** Read this at the start of EVERY UI task and check every UI change against it. This document exists to stop "design drift" — the recurring class of bugs where text rendered white on cream, dark/glass surfaces leaked onto the flat design, wrong text colors appeared on filled chips, and hardcoded hex was used instead of tokens.

---

## 1. North Star

Flat design backed by the Tagwerk colour and scene system. Instead of one purple-tinted gradient everywhere, `html[data-scene]` and `html[data-surface]` set the page ground (`--scene-bg`, `--scene-fg`). Raz and Zoo look over its lower edge at the entry and in the waiting room (`FigureScene`, §1·B), while cards, inputs, dialogs and answer tiles stay crisp opaque `--surface` (`#FFFFFF`) with `--border-hairline` (`--ink-subtle`) or `border-ink` frames.

- **Night scene (`start`, `lobby`)** — `--scene-bg: #18445F`, `--scene-fg: #FFFFFF`, `--scene-fg-muted: #CBE0E9` (with `--wort: #CBE0E9`). Used on `/` and `/manager` entry and lobby views.
- **Daylight scenes (`work`, `question`, `reveal`, `ranking`, `podium`)** — `#CFE7F0` (`work` / `question` default), `#D8E8EB` (`reveal` / `ranking`), and `#BBD6E4` (`podium`) with ink foreground `--scene-fg: #0F2639` (`--scene-fg-muted: #314A5A`). Console routes set `data-surface="console"` (`--scene-bg: #F5F8F8`).
- **Front-of-house surfaces & field tokens** — `--surface: #FFFFFF` for cards, tiles and dialogs; `--color-field-cream: #E3EDF1` for soft surface hovers and washes; `--color-field-ink: #0F2639` for ink text on light surfaces.

### Zur PIN

The two o’s in Razzoozle form a pair of eyes. Use the full wordmark for entry, lobby and display. Use the face of Raz (`src/assets/logo-mark.svg`, the same file as `public/icon.svg`) in narrow headers, in the browser tab and as the app icon. The approved vectors of the wordmark live in `branding/`, and the R with one eye beside them for print in one colour. Keep their proportions and clear space. Leave the field around them empty.

- **Entry layout.** `/` and `/manager` stand on the `start` scene (`--scene-bg: #18445F`, `--scene-fg: #FFFFFF`) with Raz and Zoo on the footer band (`--ufer: #0C3149`). Keep game shadows and extra cards off these routes. Centre the six white PIN cells in two groups of three, up to 448 px wide. Use Rubik with tabular figures and a slashed zero. Login has visible labels and a maximum width of 390 px. Use `--radius-theme` for both fields and the main button. The button pairs `--sonne` with `--ink`.
- **Motion.** Inline the bundled `src/assets/logo.svg` (`--wort` wordmark, `--sonne` eyes, `#0F2639` pupils). Only the PIN step moves the pupils, following the focused cell with a 170 ms `transform` transition. Raz and Zoo follow 60 ms later (§1·B). Switch instantly with reduced motion. Keep the wordmark still elsewhere.
- **School themes.** An uploaded logo replaces the full mark, including the eyes. Render uploads as images on a `--surface` plate and fall back to the trimmed school name on failure. A school name alone also replaces the mark. Keep custom CSS (`animatedCss`) off `/` and `/manager` so a broken sheet never locks anyone out. Version and source follow `showBranding`.
- **Contrast.** Use `--scene-fg` (`#FFFFFF`) for entry copy on `#18445F` and `--schaum` (`#CBE0E9`) for header and footer links. Light controls, dialogs and language menus use `--surface` (`#FFFFFF`) with `--ink` (`#0F2639`), `--entry-line` (`--ink-subtle`) for input borders and `--entry-error` (`#ad163f`) for invalid states. Focus rings use `--sonne` (`#FFE577`, 5 px on PIN digits, 3 px on entry controls) and `--ink` on light cards/login inputs. Maintain 4.5:1 for text, 3:1 for control boundaries and a single visible focus indicator.
- **Small screens.** Keep interactive targets at least 44 px. Fit the PIN, message and action in the visual viewport with the keyboard open at 375 × 667. Support Chrome 100 and iOS 16.0.
- **Primary actions.** Centre the action labels on the PIN and teacher login screens. Reserve status icons for feedback while the action is running.
- **Static assets.** Generate launcher PNGs from `public/icon.svg`, the maskable PNG from `public/icon-maskable.svg` and the Apple touch icon with the teal of Raz up to all four edges, because iOS cuts the corners itself. A new picture gets a new `?v=` in `index.html`, `vite.config.ts` and `e2e/boot-fallback.spec.ts`. The offline page embeds the bundled wordmark at build time. These assets and link previews use the default Tagwerk brand (`#0C3149`, `#0F2639`, `#CFE7F0`, `#18445F`).

**Canonical accent = GOLD `#FFD264`.** Both the `index.css` (`@theme { --color-accent }`) seed and the `packages/common` theme defaults (`types/theme.ts` + `validators/theme.ts` → `accentColor`) use `#FFD264` paired with `--accent-contrast-text` (`#0F2639`), applied at runtime by `applyTheme`.

---

## 1·B Tagwerk: Scenes, Raz and Zoo

### Scenes (`features/theme/scene.ts`, `index.css`)

Only routes write `data-scene` and `data-surface` on `<html>` (`registerScene` / `useScene`); design-tab preview cards isolate themselves via `.scene-preview[data-scene]`.

| Scene / Surface | Ground (`--scene-bg`) | Foreground (`--scene-fg`) | Muted (`--scene-fg-muted`) | Overrides | When active |
|---|---|---|---|---|---|
| `start` | `#18445F` | `#FFFFFF` | `#CBE0E9` | `--wort: #CBE0E9` | `/` entry and `/manager` sign-in |
| `lobby` | `#18445F` | `#FFFFFF` | `#CBE0E9` | `--wort: #CBE0E9` | `WAIT`, `SHOW_ROOM`, `SHOW_START`, `PAUSED`, experience `intro` |
| `question` | `#CFE7F0` | `#0F2639` | `#314A5A` | — | `SHOW_PREPARED`, `SHOW_QUESTION`, `SELECT_ANSWER`, experience `question` |
| `reveal` | `#D8E8EB` | `#0F2639` | `#314A5A` | — | `SHOW_RESULT`, `SHOW_RESPONSES`, `SHOW_ROUND_RECAP`, `answers_locked`, `resolution` |
| `ranking` | `#D8E8EB` | `#0F2639` | `#314A5A` | — | `SHOW_LEADERBOARD`, experience `world_transition`, `level_complete` |
| `podium` | `#BBD6E4` | `#0F2639` | `#314A5A` | — | `FINISHED`, experience `game_complete`, `game_failed` |
| `work` | `#CFE7F0` | `#0F2639` | `#314A5A` | — | `/display` pairing, `/trophies`, `/r/:id`, fallback route shell |
| `console` (`data-surface`) | `#F5F8F8` | console `--ink` (`#0F2639`) | console `--ink-muted` (`#314A5A`) | `.console-shell` pins Tagwerk tokens | Admin console routes |

### Figures at the edge (`FigureScene.tsx`, `landscapeFit.ts`, `__root.tsx`)

The class `.landscape` and `--landscape-h` keep their old names inside the code.

- **Drawing.** Inline with the figure tokens, always `preserveAspectRatio … meet`, never stretched or cut. An upright phone (`width / height < 0.6`) shows both side by side, everything else Raz in the left and Zoo in the right corner with 4 % margin. The hands lie on the edge in `--ufer`: the footer of the entry or the lower rim of the screen. Only the PIN step of a phone has the question mark. The sign-in shows straight eyes. Keep the scene on the beamer this simple.
- **Where.** `start`, `lobby` and `podium`. Never in `question`, `reveal` and `ranking`, and never on a game world.
- **Room.** `useLandscapeHeight` holds the one rule for the place: scene, view (`useLandscapeFit("none")`), window and the setting «Figures» (`resolveCharacters`). Its result is `--landscape-h`, which every view leaves free. Stage: `width × 0.1289 × 0.7` (`podium` 0.68, 21 to 36 names in the waiting room 0.54) from 1024 × 720 and below 2:1. The waiting room has no room for more: with 0.76 long names touch each other at 1366 × 768, with 0.62 six rows scroll at 1280 × 720. A seventh row or teams send the figures away.
- **Phones stay as they are.** The place is `width × 0.5488`, 65 % of it up to 768 px height, and stays free without figures too: no text of the phone client moves with the setting. The beamer and the wide entry give the place back. An upright tablet (from 640 × 900, `width × 0.2`) shows the pair only on ground that was empty before, so the entry reserves nothing there and the solo name goes without.
- **On the boards of a game** (`PhoneFigure.tsx`, [table](docs/design/CHARACTER_SYSTEM.md#phone-boards)). Large and cropped as well, from the same bodies, eyes and hands: Zoo cheers from below, Raz peeks over the solution, looks down at the score or in from the side. Both eyes stay whole. Out of the flow and never on a word, a button or a picture: without room the figure gets smaller, then it is gone. None below 480 px height, beside a new trophy or with teams.
- **Loading.** The figures wait for the global design or four seconds, unless the design of the quiz has its own choice. They never appear and go away again.
- **Gaze.** The focused PIN field sets `--gaze` on `<html>` by its index, never by its value: left, middle or right, 60 ms after the logo, 240 ms. Both eyes turn by 25° around their middle. The pupil keeps its 15 units from there and travels 6.5 of them, the iris follows with 73 %. The name step takes the value away, the eyes return to the middle.
- **Beside the words of a Beamertafel** (`StageFigure.tsx`). The quiz title (Zoo with the flag), the classic pause (Zoo with closed eyes and a mug) and a waiting projector (Raz with an hourglass) show one large figure that looks in from the right over an edge of `7vh` in `--ufer`. Its body takes 45 to 60 % of the height of the board and is cut only by the right side of the window or the edge. Both eyes stay whole. The words end where the figure begins. Never during the countdown, the preview or a question. Hidden below `md`. With figures off, a waiting projector shows the `Loader` ring there instead.
- **Entrance.** When a game is entered, both come up over the edge once in 320 ms, on a paired beamer again for the next game. Not after a reload or a new connection, not with reduced motion and not with reduced characters.
- **Theme fields.** `characterMode` decides (off, reduced, full; without a choice an own logo means off). A stored `backgrounds.animated.*.type "none"` still switches the figures off per surface (`managerGame` for the beamer, `playerGame` for phones). Custom `animatedCss` never loads on `/` or `/manager`.

### Raz and Zoo (`features/characters`)

See the [character system](docs/design/CHARACTER_SYSTEM.md) for the drawing rules, asset catalogue, placement and pose workflow.

| Condition, in order | Characters |
|---|---|
| Entry or lobby with the legacy `none` background for this surface | Off |
| The quiz template has an explicit choice | That choice |
| The global design has an explicit choice | That choice |
| The active design has a custom logo or name | Off |
| The template has no custom logo or name and the global design has one | Off |
| Otherwise | Full |

Reduced shows stills at entry, in the lobby, during pauses, in notices and in empty views. It skips gestures tied to events.

- **Colours.** `--raz: #2AB6B1`, `--zoo: #FF9A49`, `--figure-cream: #FFF3D5`, `--figure-gold: #FFCA3D` and `--figure-line: #0D3046` stay the same in every scene and theme. They are for figures drawn inline, never for text or controls. Put figures on night, a dark main colour or white (on day only from 9 rem). Never on green, yellow, a team colour or an answer colour, except for the large figures of the phone boards (§1·B). Team heads carry a cream outline and may stand on their team colour.
- **Drawings.** `src/assets/rz/<group>/rz-<group>-<key>.svg`, written by `scripts/prepare-character-art.mjs` from the character package. Do not edit them by hand. They have no names, no fixed size and no four-pointed stars, which mark AI functions here. `story/offline-light` has a light cable for dark grounds. Crests take `--crest`, `--crest-dark` and `--crest-light` when they are inline.
- **Registers.** One module per group in `features/characters/art/`. Import only the group that a view shows. There is no common index.
- **Components.** `CharacterArt` shows a drawing and gives way to `fallback` when the file is missing. `CharacterGesture` plays one of eight gestures once per `eventKey` (the id of a confirmed change of state) and shows the still when motion is off, calm or reduced by the system. Both are decoration: the text says what matters, and nothing waits for a gesture.

### `applyTheme` Rule (`features/theme/apply.ts`)

- Writes theme overrides over `:root` defaults (backfilling `DEFAULT_THEME` and setting `dataset.themeStyle = "flat"`).
- Derives `--primary-contrast-text` (`white` or `black`), `--primary-hover`, `--primary-pressed` and `--primary-readable`: tests `--color-primary` against `scenePodium.bg` (`#BBD6E4`, the darkest light scene ground so links remain `>= 4.5:1` on every light ground and card), darkening by 34% black or falling back to `var(--color-field-ink)`.
- Recomputes `--state-correct-text`, `--state-wrong-text` and `--team-{red,blue,green,yellow}-contrast` with `contrastingText()` on every theme update so custom colors stay legible.

### Sizes for 8 m Stage Distance

- Every stage text for the audience stays at least `26 px` when scaled to a `1366 px` stage width (`MIN_STAGE_PX = 26`: `fontSize * 1366 / innerWidth >= 26`). Only what the presenter operates may be smaller: `presenter-toolbar`, buttons, the auto-advance countdown and dialogs.
- Stage typography (`index.css`): `--text-stage-title` (`clamp(2.5rem, 6vh, 6rem)`, line height `1.2`), `--text-stage-value` (`clamp(1.5rem, min(4vh, 2.25vw), 3.75rem)`), `--text-stage-label` (`clamp(1rem, min(3.4vh, 1.91vw), 2.75rem)` = `26 px` at `1366×768`).
- `/display` and `/satellite` scale the root `font-size` via `useDisplayTypeScale` (`max(100%, min(2.0833vh, 1.1713vw))`: `16 px` at `1366×768`, `22.5 px` at `1920×1080`, `45 px` at `3840×2160`).
- Pixi stage scenes use `displayFontSize(w, h) = min(h, w * 0.75) * 0.034` (`26.1 px` at `1366×768`, `36.7 px` at `1920×1080`).

### Teams

- Tagwerk defaults (`design.tokens.json`, `teams.tsx`): `red` (`#A32E2E` Fuchs), `blue` (`#2858A7` Adler), `green` (`#46545F` Wolf), `yellow` (`#855510` Biber), paired with runtime-computed `--team-*-contrast` (`#FFFFFF` default) on badges and sRGB-derived `-ring` (`32%` black), `-text` (`55%` black) and `-soft` (`85%` white) tokens. Flower Battle separates petals from leaves via `--flower-battle-petal-{red,blue,yellow,green}`.
- **Animals.** `TeamHead` (3 rem and more) stands beside the name of a team, `TeamCrest` (96 px and more) only with the team that has won alone. The shield is painted with `--team-*`, `-ring` and `-text`, so it follows the theme. Both are decoration. On phones `TeamEmblem` lays them on top of the board, before the check mark of the team choice, at the right of the team band and of the rows of the finish: the board is the same to the pixel without them, and all of a board go where one would touch a word. They need a height of 480 px, crests 700 px. A chosen head grows once (1 → 1.08 → 1, 200 ms) when the server agrees, the emblem of the winners once per game. On the big screen and for the host they stand before the name in the lobby counts and, from `lg`, in the team ranking. There they go where a bar would be shorter than 1.5 rem or the lobby would scroll. The settings of the console keep the coloured dots.

### Never

- **Never put text over Raz and Zoo.** Reserve `--landscape-h` and keep cards and copy above `.landscape`.
- **Page backgrounds belong to `body`.** `data-scene` / `data-surface` select `--scene-bg`. The two fields of a [Beamertafel](#beamertafel) may paint their own full-bleed fills.
- **Never use the raw Tailwind color palette** (`*-gray-*`, `*-red-*`, `*-green-*`, `*-blue-*`, `*-amber-*`, `*-violet-*`, `bg-white`, `bg-black/*`, `text-white`). Use mapped design tokens (`bg-surface`, `bg-overlay`, `text-ink`, `text-scene-fg`).

---

## 2. The Non-Negotiable Guardrails

Check these on every change. The three load-bearing ones first.

- [ ] **1. No `backdrop-blur` / `backdrop-filter` / `@supports backdrop-filter` anywhere in shipped code.** It breaks on flat surfaces, on mobile, and on Pi. A code review MUST grep for it and reject any hit.
      `grep -rniE 'backdrop-blur|backdrop-filter|@supports.*backdrop' packages/web/src`
- [ ] **2. No hardcoded hex colors in components.** Every color flows from a CSS custom property / theme token (see §3). Hardcoded `bg-[#...]`, `text-white` on a colored fill, `border-gray-300`, `bg-black/*` are drift.
- [ ] **3. Every active answer tile carries an ink outline and a shape icon** (`border-2 border-ink` + `ShapeIcon` + `text-answer-text`). On stage reveal, correct tiles add `border-[0.36rem]` while keeping their color, and wrong tiles switch to `border-transparent text-ink-subtle`; player tiles keep `border-hairline` on state fills.
      On a Beamertafel the grid shares its ink dividers. Each tile keeps its shape with no individual outline, and incorrect tiles reveal on `bg-surface`.

Then the rest:

- [ ] **4. In-game foreground text uses `var(--game-fg)`.** `--game-fg` defaults to `var(--scene-fg)` on `:root` (so it automatically turns white on night scenes `start`/`lobby` and `#0F2639` ink on daylight scenes). `GameWrapper` and `ThemePreviewPanel` set `--game-fg: var(--scene-fg)` (`study.tsx` binds `var(--color-field-ink)` for its light surfaces). Radix portals render outside the shell: dialog content relies on `.console-shell` (`text-ink`) or sets `text-field-ink` (`gameTheme`) directly.
- [ ] **5. Pair the themeable primary fill with the contrast token.** Use `bg-brand-primary text-primary-contrast-text` for text and icons on the primary fill. Use `Button` or the shared `button-primary` styles for hover and press. `applyTheme` keeps the same foreground at **4.5:1 or higher** across those states, including browsers without `color-mix()`. On light surfaces, use `text-primary-readable` for themed links, labels and icons. `applyTheme` tests `--color-primary` against `scenePodium.bg` (`#BBD6E4`) and falls back to the darkened accent or field ink if needed. On full state fills use `text-state-correct-text` / `text-state-wrong-text` (computed dynamically by `applyTheme`, `#FFFFFF` on Tagwerk defaults `#007353` / `#9C2632`); on their soft variants use `text-field-ink`. `--answer-text` follows the theme and may be white, so it never goes on a state fill. On tier gold/silver/diamant and gold `#FFD264` accent fills, use ink for labels.
- [ ] **6. No dark surfaces on light scene grounds.** On light scenes use `bg-surface shadow-flat`; `bg-overlay` (`rgb(15 38 57 / 0.6)`) is allowed only on `position: fixed` full-screen **modal/dialog overlay scrims** (never `bg-black/*` on in-flow cards or surfaces).
- [ ] **7. Scrim must be 0 in flat** (`--bg-scrim: 0`). Legacy dark scrims over a background murk the scene grounds.

---

## 3. Color Tokens

**Source of truth:** `packages/web/src/index.css` (`:root` + `@theme`) + `packages/common/src/validators/theme.ts`.
Components must read the CSS var — **never the literal**.

**RUNTIME-themeable vs STATIC.** Two classes of token exist:

- **RUNTIME-themeable (manager-tunable, applied by `applyTheme`):** brand primary / secondary / text / **accent**, answer fills + answer text, `--radius-theme`, `--bg-scrim`, teams, tiers, state, rank, `--timer-urgent`, streak, `--surface-muted`, footer. Defaults live in `packages/common` (`types/theme.ts` + `validators/theme.ts`); `apply.ts` writes the served theme over the `:root` defaults at runtime.
- **STATIC — `:root`-only, NOT manager-tunable:** `--surface`, `--border-hairline`, `--overlay`, `--shadow-flat`, `--color-field-cream`, `--color-field-ink`, `--accent-contrast-text`, `--board-right`, `--board-right-fg`, `--scene-*`, and `--game-fg` (`var(--scene-fg)`). These have **no theme field**; they are fixed in `index.css` and `design.tokens.json` (plus `contrastingText`-computed `-text`/`-contrast` companions updated by `applyTheme`). Tagged **STATIC** in the tables below.

### Brand / Fields

| Token | Value | Use / Rule |
|---|---|---|
| `--color-primary` | `#0C3149` | Themeable primary CTA fill. Pair with `--primary-contrast-text`. |
| `--primary-contrast-text` | `white` by default | Text on the primary fill, derived from the active primary colour by `applyTheme`. Use `text-primary-contrast-text`. |
| `--primary-readable` | Field ink until theme apply | Primary foreground for light surfaces. Use `text-primary-readable`. |
| `--color-secondary` | `#00696C` | Secondary brand colour. |
| `--color-accent` (gold) | `#FFD264` | **RUNTIME-themeable.** Canonical accent default `#FFD264` (set in `index.css @theme`, `packages/common`, and `applyTheme`). Pair with `--accent-contrast-text` (`#0F2639`); **NEVER white-on-accent on light surfaces** (podium/stage white-on-accent is an accepted STAGE convention — see §7). ⚠️ |
| `--color-field-cream` | `#E3EDF1` | **STATIC (`:root`-only).** Surface hover and soft field background. |
| `--color-field-ink` | `#0F2639` | **STATIC (`:root`-only).** Dark ink text on light surfaces and cards. |
| `--game-fg` | `var(--scene-fg)` (`#0F2639` default/daylight, `#FFFFFF` night) | **STATIC (no theme field).** Tracks the active scene ground via `html[data-scene]` (`GameWrapper`, `SoloShell`, `ThemePreviewPanel` bind `var(--scene-fg)`; `study.tsx` binds `var(--color-field-ink)`). ⚠️ |

### Surfaces

| Token | Value | Use / Rule |
|---|---|---|
| `--surface` | `#FFFFFF` | **STATIC (`:root`-only).** Cards / dialogs / surface panels. |
| `--border-hairline` | `var(--ink-subtle)` | Control edges and feedback tile rings. |
| `--overlay` | `rgb(15 38 57 / 0.6)` | **STATIC (`:root`-only).** Fixed full-screen dialog scrim (`bg-overlay`) and offline pause cover. |
| `--board-right` | `#007353` | **STATIC (`:root`-only).** Right answer chip/band with `--board-right-fg` (`#FFFFFF`). |
| `--shadow-flat` | `none` | **STATIC (`:root`-only).** Flat surfaces without drop shadows. |
| `--radius-theme` | `.25rem` | **RUNTIME-themeable.** A saved 16 means the default. Other saved radii keep their pixel value. |
| `--bg-scrim` | `0` (in flat) | **RUNTIME-themeable.** Keep at 0; legacy scrim murks scene grounds. |
| `--accent-contrast-text` | `#0F2639` | **STATIC (`:root`-only).** Ink text on accent fills. |

### Toast / overlay cards

Score and bonus cards use a white theme-rounded surface, a hairline border, a 4px left accent border and ink text. The verdict (`text-sm font-bold`) and the points of `ScoreToast` stay `text-field-ink` with no wash behind them. Achievement rows use the trophy card in §8·D. Global `Toaster` notifications (`components/Toaster.tsx:3-24`) wrap `<ToasterRaw>` in one `<div aria-live="polite">` and pass empty `ariaProps` (`NO_LIVE_REGION`) to each `<ToastBar>`, keeping toasts audible while an open Radix dialog sets `aria-hidden` on outside siblings without double announcement.

### Answer Tiles

**Rule:** `border-2 border-ink` + shape icon + ink label on active tiles (`AnswerButton.tsx`).

| Token | Value | Use / Rule |
|---|---|---|
| `--answer-1` | `#E69F00` | Tile fill. |
| `--answer-2` | `#56B4E9` | Tile fill. |
| `--answer-3` | `#22B189` | Tile fill. |
| `--answer-4` | `#CC79A7` | Tile fill. |
| `--answer-text` | `#0B0B12` | **RUNTIME-themeable.** Uniform ink label across all tiles (`packages/common` `answerTextColor` matches `index.css`). ⚠️ |

**On stage reveal**, keep each tile in place with its shape and visible letter. Correct tiles keep their answer colour, widen the ink border to `border-[0.36rem]`, add a checkmark and play `reveal.pop()` with its reduced-motion variant. Incorrect tiles lose fill and border (`border-transparent text-ink-subtle`) and show a small cross. In the chart, correct bars keep full colour, take a `border-2 border-ink` and show the check beside the count. Incorrect bars use `opacity-34` while their labels keep full contrast. With no marked solution, tiles and bars keep their answer colours. Outside the tiles every right answer carries the same check, an ink disc as large as the text (`RIGHT_MARK`), so it never depends on green. Right rows of written answers are solid `bg-board-right text-board-right-fg`. Written answers stand in one order on every screen (`rankTextResponses`), as whole rows only, with the number of the missing ones below (`RankedAnswerList`). An estimated or calculated solution is the largest text of its screen (10vh). During the open answer phase, the stage keeps the answer colours and presents the answers without interaction or keyboard focus.

**Player feedback** uses `--state-correct` or `--state-wrong` with the corresponding contrast text and the hairline ring (`border-2 border-hairline`). **Locked answer fields** use opaque `bg-surface-3 text-ink-muted`, and the player's own choice keeps `ring-2` in ink. A wrong multiple-select answer marks no single tile, because some of them may be right.

**Beamertafel reveal** keeps the same tile positions and shapes. The solution keeps its answer colour and visible check. Incorrect tiles use `bg-surface text-ink-subtle` with a cross. Green identifies a displayed solution, and projector copy describes the solution without judging the audience's answers.

**Solution cards** use a centred heading with a green check badge. Solution chips pair `bg-state-correct` with `text-state-correct-text` and keep the hairline border. Use the stage type scale for presenter headings and chips so they remain readable at a distance.

### Teams

Derived from each team base in sRGB: `-ring` mixes in 32% black, `-text` mixes in 55% black, and `-soft` mixes in 85% white; `--team-*-contrast` (`#FFFFFF` default) is computed dynamically by `applyTheme`. Use `bg-team-{red,blue,green,yellow}-soft` with `text-[var(--team-{color}-text)]` for tinted panels and `text-team-{color}-contrast` on solid team badges.

| Team | Base | Default contrast | Use / Rule |
|---|---|---|---|
| red | `#A32E2E` | `#FFFFFF` | Team color; use derived `-text` on soft fills and `-contrast` on solid fills. |
| blue | `#2858A7` | `#FFFFFF` | Team color; use derived `-text` on soft fills and `-contrast` on solid fills. |
| green | `#46545F` | `#FFFFFF` | Team color; use derived `-text` on soft fills and `-contrast` on solid fills. |
| yellow | `#855510` | `#FFFFFF` | Team color; use derived `-text` on soft fills and `-contrast` on solid fills. |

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

### State — contrast-paired text

| State | Fill | Default contrast | Rule |
|---|---|---|---|
| correct | `#007353` | `--state-correct-text: #FFFFFF` (5.87:1 ✅) | Always pair with `text-state-correct-text` (recomputed at runtime by `applyTheme` for bright themes). |
| wrong | `#9C2632` | `--state-wrong-text: #FFFFFF` (7.67:1 ✅) | Always pair with `text-state-wrong-text` (recomputed at runtime by `applyTheme` for bright themes). |

`--state-correct-soft` / `--state-wrong-soft` (`color-mix`, 78% transparent) are the soft washes for backgrounds (pair with `text-field-ink`). On player answer reveal the tile fill itself switches to the solid state colors — see **Answer Tiles** above.

### Rank / Misc

| Token | Value | Use / Rule |
|---|---|---|
| `--rank-up` | `#007353` | Rank-improved indicator. |
| `--rank-down` | `#9C2632` | Rank-dropped indicator. |
| `--timer-urgent` | `#8F201A` | Timer urgency color. |
| `--timer-track` | `#9AB3BE` | Time bar track against `--scene-bg`. |
| `--streak-color` | `#b45309` | Streak indicator. |
| `--surface-muted` | `#CEDCDE` | Muted surface. |
| `--footer-bg` | `#0C3149` | Footer background. |
| `--footer-text` | `#CBE0E9` | Footer text. |

---

## 3·B Component Inventory (Tailwind)

Pre-planned components — **compose UI from these, never freehand.** Every class is
a **Tailwind 4 utility bound to a §3 token** (no `tailwind.config`; tokens live in
`index.css @theme` + `:root`). Use mapped names such as `bg-answer-1` (D2).

**Buttons**

Use `Button` for `primary`, `secondary` (console), `stage` (game), `ghost` and `danger`. The component owns colour, hover (D4), radius, type and height. Callers set position and width. Buttons use `rounded-lg font-semibold`, `size-5` icons, `gap-2`, no shadow and no movement.

Fill the main action. Give secondary actions a 2 px border and reduce their padding by 1 px per side. Underline text actions with a 2 px stroke and 4 px offset. Icon buttons keep their navigation states without an underline. Phone buttons retain their 48 and 54 px heights.

| Size | Classes |
|---|---|
| `sm` | `min-h-11 px-3 py-2 text-sm` |
| `md` | `min-h-11 px-4 py-2 text-base` |
| `lg` | `min-h-12 px-6 py-2 text-lg` |
| `icon` | `size-11 p-0` and an accessible name |

A link that looks like a button stays a link and takes its classes from `buttonClass(variant, size)`. Each view has one `primary` action, buttons in a group share one size.

**Cards and spacing**

- Stage `Card` uses `flex flex-col gap-4 rounded-theme border-2 border-ink bg-surface p-3.75` and `text-game-fg`.
- Console `SectionCard` uses `rounded-theme bg-surface p-4 outline-1 -outline-offset-1 outline-line` without a shadow. Inner surfaces use `p-3`.
- One element owns each gap. Use `gap-4` below the page header, between cards and between fields, `gap-6` between titled groups, `mt-1` between a label and its field, and `gap-2` between buttons.

**Toast / overlay card** — portal solo cards to `document.body`, fixed at the top centre. Below `sm`, `ScoreToast` is a 44px one-line card under the header row. `SoloShell` keeps that strip free so it covers neither the question counter, the mode badge nor the question. Trophy cards sit below it.

**Answer tile** — `relative flex items-center rounded-theme border-2 border-ink bg-answer-N text-answer-text` + a shape icon (the non-color separator). On stage reveal: keep the tile and its answer fill, add `border-[0.36rem]` + check on correct tiles, or switch to `border-transparent text-ink-subtle` + cross on wrong tiles. On player reveal: swap in place to `bg-state-correct text-state-correct-text` / `bg-state-wrong text-state-wrong-text` with `border-hairline`. Long words break inside the tile and icons keep their size (`min-w-0 flex-1 wrap-anywhere`, icon `shrink-0`). `ConfidenceSelector` uses the same tiles in three equal columns.

**Beamertafel answer tile** — Use the shared grid dividers and the Beamertafel reveal fills (§3).

**Answer submit** — every board sends with `SubmitButton`, also the two forms (`form` prop). It fills its `StageAction`, which owns the width cap (`max-w-xl`) and the side padding.

**Field message** — `FIELD_ERROR` with a leading `AlertTriangle size-4`, so colour is not the only sign.

**Input** uses the shared field rules in D15. Large game fields keep `text-lg`. Use `tabular-nums` for PINs.

**Dialogs and popovers** use `rounded-theme shadow-flat`. Dialogs use a fixed `bg-overlay` scrim, `w-dialog` (`1rem` side clearance), and `console-scroll overflow-y-auto`. `DialogPanel` and `AlertDialog` accept `size?: "s" | "m" | "l" | "xl"` (`512`, `672`, `896`, and `1152` px via `.dialog-s` through `.dialog-xl`). With `size`, `.dialog-sized` caps height at `calc(100dvh - 4rem)` (with a `100vh` fallback for Chrome 100), pins the header and footer, and scrolls only the body (`[data-dialog-body]` in `DialogPanel`, `Description` in `AlertDialog`); below `40rem` (`640 px`), `m`, `l`, and `xl` fill the full viewport width and height (`100dvh` with `100%` fallback). Without `size`, dialogs use `p-6`, `max-h-dvh`, and `max-w-lg` (`512 px`; `DialogPanel` also allows `maxWidth="md"` `448 px`). Footers use `flex flex-wrap items-center justify-end gap-2` with 24 px spacing above them.

**Loading screen** — `LoadingScreen` fills the page while a connection, a quiz or a score is on its way: loader `h-20`, text `text-xl font-bold`, from `lg` `text-stage-value`. Do not draw a second one.

**Leaderboard row** — `flex items-center justify-between px-4 py-2 rounded-theme bg-surface border border-hairline text-game-fg tabular-nums`. A player's own row has `border-2 border-field-ink` instead, without a fill or a star. Rank deltas use the `--rank-up` and `--rank-down` tokens.

**Beamertafel leaderboard row** — A whole row on the shared list field, with `--stage-line` ink dividers between rows and `text-stage-row` for short entries.

**Tier badge** — `inline-flex min-h-6 items-center rounded-sm px-2 text-xs font-semibold` + fill per §3 tier token: bronze → `text-white`; silver / gold / diamant → `text-answer-text` (ink, **never white**).

**Team chip** — Use the team fill and its derived ink label from §3 Teams.

**Zeitbalken.** `TimeBar` zeigt links die Fragennummer und rechts die verbleibenden Sekunden mit `s` in tabellarischen Ziffern. Der Balken füllt die ruhige Schiene von links nach rechts in der Fokusfarbe. Voll bedeutet Zeitablauf. Auf dem Handy sitzt der 6 px hohe Balken an der Unterkante der Kopfzeile neben «Ton». Auf Beamer und Lehrpersonen-Bühne steht er oben, mit mindestens 1,4 vh Balkenhöhe und rund 7 vh grossen Ziffern. In den Spielwelten liegt er in einer flacheren Karte mit rund 4,5 vh grossen Ziffern (mindestens 26 px) gegenüber den Ständen: im Blüten-Battle oben, in Pyramide und Tiefsee am unteren Rand neben dem Zähler, auf schmalen Bildschirmen darunter. So bewegt sich nichts, wenn die Zeit kommt oder geht. Die Automatik für die Lehrperson verwendet 18 px grosse Ziffern und einen 6 px hohen Balken. In den letzten fünf Sekunden wechseln Füllung und Ziffern zur Warnfarbe, sofern die Gesamtzeit mehr als fünf Sekunden beträgt. Die Ziffern werden zusätzlich fetter. Der Füllstand läuft linear über `scaleX` ab der aktuellen Zeitbasis. Bei reduzierter Bewegung sowie «Aus» und «Ruhig» rückt er in Sekundenschritten vor. Ohne Zeitlimit entfallen Balken und Ziffern. Vor der ersten Frage bleibt der grosse Countdown eine Zahl. Der Timer kündigt einzelne Sekunden nur auf Nachfrage an (`aria-live="off"`).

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
- Host and projector text uses `text-stage-title` (`clamp(2.5rem, 6vh, 6rem)`, line height `1.2`), `text-stage-value` (`clamp(1.5rem, min(4vh, 2.25vw), 3.75rem)`) and `text-stage-label` (`clamp(1rem, min(3.4vh, 1.91vw), 2.75rem)` = `26 px` at `1366×768`). Text for the audience never measures below `26 px` when scaled to a `1366 px` stage width (`MIN_STAGE_PX = 26`); presenter controls and dialogs may. On `/display` and `/satellite`, `useDisplayTypeScale` sets root `font-size` to `max(100%, min(2.0833vh, 1.1713vw))`. Titles share `STAGE_TITLE`; beside a picture or beyond 100 characters the question shrinks to `4.8vh`, beyond 180, 300, 400 and 450 further down to `text-stage-label`, before an answer leaves the screen (`stageQuestionSize`), from `md` on, so also on a Full HD projector at 200 % scaling (960×540). A hard line break counts as a whole line. In the reveal the bars give up height next. Below 40rem the presenter clock is `5rem` and drops its label. Keep the toolbar compact.
- Components combining classes import `twMerge` from `@razzoozle/web/utils/twMerge` so theme radii, stage type sizes and flat shadows replace their defaults.

The Beamertafel adds the following tokens to the existing five stage type sizes (`title`, `answer`, `answer-long`, `value`, `label`). `stageBoardQuestionSize` selects the new question size through 64 characters, using the existing hard-break count. Longer questions and questions with media use the existing scale.

| Token | Value | Use |
|---|---|---|
| `--stage-pad` | `clamp(1rem, 4vw, 6rem)` | Shared horizontal text inset |
| `--stage-line` | `max(3px, .4vh)` | Ink divider |
| `--text-stage-number` | `min(72vh, 40vw)` | Countdown numeral |
| `--text-stage-solution` | `min(34vh, 22vw)` | Numeric solution or short calculation |
| `--text-stage-hero` | `clamp(3rem, min(12vh, 7vw), 12rem)` | Title, pause heading or featured name |
| `--text-stage-question` | `clamp(2.5rem, min(9vh, 5.6vw), 9rem)` | Short question |
| `--text-stage-row` | `clamp(1.5rem, min(7vh, 4vw), 7rem)` | Short answer, rank row or counter |

Use weight 700 for questions and rows and 800 for large words and numbers. The audience's 26 px minimum still applies.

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
| Wrong or missing `--game-fg` on a shell | Bare scene mismatch renders invisible or low-contrast text | Set `--game-fg: var(--scene-fg)` on shells (or `--color-field-ink` on light-only views). |
| `backdrop-blur` in shipped code | Breaks on flat surfaces, mobile, Pi | Zero hits. `grep -rniE 'backdrop-blur\|backdrop-filter' packages/web/src` |
| Hardcoded hex in component | Bypasses theme engine; can't be retuned at runtime | Read the CSS var. `grep -rnE 'bg-\[#\|text-\[#\|#[0-9a-fA-F]{6}' packages/web/src/**/*.tsx` |
| White label on gold/silver/diamant/accent | All fail WCAG | Ink label (`--answer-text: #0B0B12` / `#0F2639`); white on bronze and `--state-*-text` Tagwerk defaults (`applyTheme` recomputes dynamic contrast). |
| Missing border / shape icon on answer tiles | Bright fills fail 1.4.11 without non-color separator | `border-2 border-ink` + `ShapeIcon` on open tiles; `border-[0.36rem]` / `text-ink-subtle` on stage reveal; `border-hairline` on player feedback. |
| Dark `bg-black/*` on an **in-flow surface/card** | Dark surface leaks onto flat field | `bg-surface shadow-flat`; fixed full-screen dialog scrims use `bg-overlay` (`rgb(15 38 57 / 0.6)`), never `bg-black/*`. `grep -rn 'bg-black/' packages/web/src`. |
| Unbound scrim | Legacy black scrim murks scene grounds | `--bg-scrim: 0` in flat. |
| `glass-*` class or `data-theme-style="glass"` | The glass system is **removed** (§6) | Zero glass in shipped code. The back-compat test's `style:"glass"` input remains valid. |
| Meta/copy still saying "liquid-glass" | Stale brand language contradicts flat North Star | Describe the flat Tagwerk brand, its scenes and Raz and Zoo. |
| `position: fixed` overlay placed inside `SoloShell` | SoloShell's transformed / overflow-hidden wrapper becomes the containing block → the toast clips or its `z-index` is re-scoped (the in-flow achievement-badge regression) | Portal solo overlays to `document.body`, fixed top-center. Below `sm`, `ScoreToast` fades and scales within the strip under the header. The achievement stack sits just below the points card. |
| Answer tile vanishes on reveal | Tiles must stay in place on reveal, never animate out | Stage keeps the tile in place (`border-[0.36rem]` vs `border-transparent text-ink-subtle`); player swaps in place to `--state-correct` / `--state-wrong`. See §3 Answer Tiles. |

**Accepted / future-work (not drift):**
- **Podium / stage white-on-accent** is an accepted intentional **STAGE** convention (ink-text rule is for *light* surfaces).
- **Emoji-as-icons** in recap / landing is **future work**, not a current guardrail failure.
- **Dialog overlay scrims** (`bg-overlay` on `position: fixed` full-screen overlays) are allowed — in-flow surfaces/cards must avoid dark fills.

---

## 8. Before You Merge UI (quick gate)

1. Set `--game-fg: var(--scene-fg)` on any new game shell.
2. Grep `backdrop-blur` / `backdrop-filter` → must be **zero**.
3. No component-level hex — everything via token.
4. Answer tiles have their border (`border-2 border-ink` / `border-hairline`) + shape icon.
5. Tier / `#FFD264` accent fills use **ink** text; primary and state fills pair with `--primary-contrast-text` and `--state-*-text`.
6. Preview on **BOTH** daylight scenes (`#CFE7F0`/`#BBD6E4`) and night scenes (`#18445F`).
7. Verify against this document.

---

## 8·B Console (Backstage)

The admin console is the **backstage manifestation** of the same flat design language as the stage. It applies identical focus, radius, status, and spacing rules — but with its own isolated Tagwerk slate/navy surface palette. The `.console-shell` wrapper pins the brand tokens (`#0c3149` primary / `#00696c` secondary / `#ffd264` gold accent) to fixed Tagwerk defaults, ensuring that uploaded game themes never recolor the admin interface.

**North Star:** Hierarchy through depth (surface layers), not glass or blur. All interactive elements follow stage guardrails. Backwards-compatible with the flat-field system (§1).

> **Normative surface contract — Manager / Console**
>
> **Allowed component families:** ListRow, SectionCard, Badge, SelectionBar, LabelRow, ToggleField, FilterPill, OverflowMenu, NavItem, EmptyState
>
> **Tokens:** Console-pinned (`--color-primary` `#0c3149`, `--color-accent` `#ffd264`), console surfaces (`--surface-*`, `--ink-*`)
>
> **Explicit prohibition:** Manager components (ListRow, console tokens, SectionCard) NEVER appear in Game views (Player, Lobby, Leaderboard, Results). Game-answer-tiles, Game-tokens (`--answer-N`, state colors) NEVER used in Manager. The two palettes are incompatible.

---

### Console Tokens

**Source of truth:** `packages/web/src/features/manager/components/console/tokens.css` (derived from `--color-primary` via `color-mix`) + `packages/web/src/index.css` (`:root` base) + `design.tokens.json`.

**RUNTIME-themeable vs PINNED.** Two classes of token within the console:

- **RUNTIME-themeable (elsewhere in app):** `--accent-contrast` auto-derives from the themed `--color-primary` on the stage. **Inside `.console-shell`**, brand tokens (`#0c3149`, `#00696c`, `#ffd264`), `--accent-tint` (`#d9efee`), pinned `--danger-bg`, and `--accent-contrast` stay pinned even when the design tab recolors the game.
- **STATIC (`:root`-only, never themed):** Ink family, surface family, line, ring-selected, status colors.

#### Brand / Fields (Console-Pinned)

| Token | Value | Use / Rule |
|---|---|---|
| `--color-primary` (pinned) | `#0c3149` (fixed in `.console-shell`) | Dark navy, primary CTA. White text OK. **NOT themed.** |
| `--primary-contrast-text` (pinned) | `white` | Label on the console's pinned primary fill. |
| `--color-secondary` (pinned) | `#00696c` (fixed in `.console-shell`) | Dark teal accent. **NOT themed.** |
| `--color-accent` (pinned) | `#ffd264` (fixed in `.console-shell`) | Gold accent default. **NOT themed.** Pair with `--accent-contrast-text` (`#0f2639`); white-on-gold violates §2 Guardrail #5. ⚠️ |
| `--danger-bg` (pinned) | Fixed in `.console-shell`; `:root` derives it from the themed `--state-wrong` (`color-mix(in srgb, var(--state-wrong), black 10%)`, `rgb(140 34 45)` fallback) | Destructive solid action background (white text `8.82:1`). |
| `--accent-tint` | `#d9efee` (fixed in `.console-shell`) | Soft wash for selected list rows, filters and in-page tabs. Main navigation uses neutral surfaces (D4). Header and footer stay flat on `--surface`. |
| `--accent-contrast` | `color-mix(in srgb, color-mix(in srgb, var(--color-primary), black 34%), #1f2937 12%)` (`rgb(11 33 49)` fallback) | Darkened primary for legible text and icons on accent fills. Re-derived from pinned primary. |

#### Surfaces / Line (Console Palette)

| Token | Value | Use / Rule |
|---|---|---|
| `--ink` | `#0F2639` | **STATIC.** Primary text on all console surfaces (NavItem labels, card headings, body copy). Equivalent of `--game-fg` on stage. |
| `--ink-muted` | `#314A5A` | **STATIC.** Secondary labels (metadata, muted rows). |
| `--ink-medium` | `#3D5565` | **STATIC.** Mid-tone text (form hints, timestamps). |
| `--ink-subtle` | `#485E6E` | **STATIC.** Tertiary text (disabled states, footer copy). |
| `--ink-faint` | `#485E6E` | **STATIC.** Lightest text (placeholder, subtle captions). |
| `--surface-2` | `#F5F8F8` | **STATIC.** Subtle background wash (list row hover, alternating row fills). Replaces `bg-gray-50`. |
| `--surface-3` | `#E3EDF1` | **STATIC.** Filled card surface (SectionCard base, ListRow default). Replaces `bg-gray-100`. |
| `--surface-4` | `#D0DBDF` | **STATIC.** Elevated surface (modal panels, popovers, inset cards). Replaces `bg-gray-200`. |
| `--surface-5` | `#BDCCD1` | **STATIC.** Replaces `bg-gray-300` for toggle tracks and stepwise-elevation surfaces. Hover states follow D4. |
| `--line` | `#D0DBDF` | Decorative 1 px separator between manager list rows. Use `--ink-subtle` for controls and `--ink` for selections and surface boundaries. |
| `--ring-selected` | `rgb(255 255 255 / 0.8)` | **STATIC.** Focus ring on dark backgrounds; console surfaces are light, so this is rarely needed. Replaces `ring-white/80`. |

#### State Colors (W0-2, defined in console/tokens.css)

Used for status badges, indicators, and distribution. All pass AA for normal text.

| State | Fill | Text | Contrast |
|---|---|---|---|
| Online | `rgb(227 241 234)` | `rgb(25 88 64)` | 7.2:1 |
| Offline | `rgb(251 233 234)` | `rgb(156 38 50)` | 6.6:1 |
| Pending | `rgb(255 246 220)` | `rgb(107 74 0)` | 7.5:1 |

Pattern: always pair `-bg` with `-text`; never white text. `--status-*` replaces scattered `bg-green-*`, `bg-red-*`, `bg-amber-*` in the console today (F7, F8 from SDD).

**Reference:** `--state-wrong-soft` and `--state-correct-soft` from stage §3 resolve to `color-mix(in srgb, var(--state-wrong/correct), transparent 78%)`.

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

**D5 — Surface hierarchy, never `bg-white`.** Use `bg-surface` (cards, dialogs and popovers), `bg-surface-2` (list row hover), `bg-surface-3` (muted controls), and `bg-surface-4` (neutral chips). **Carve-out:** fixed modal/dialog scrims (D10) use `bg-overlay` (`rgb(15 38 57 / 0.6)`).

Die Hülle des Quiz-Editors schneidet mit `overflow-clip` ab, nicht mit `overflow-hidden`. Eine Fläche mit `overflow-hidden` rollt beim Fokussieren eines Fehlers trotzdem mit und schiebt den Kopf mit «Speichern» aus dem Bild. Scheitert das Speichern, liegt der Fokus auf dem Element, das den Fehler behebt, und dieses ist sichtbar markiert.

**D6 — Ink-on-fill rule (Guardrail #5 adapted for console).** Never white text on colored fills. On status badges (green/red/amber) and gold accent fills, use `text-ink` or the dedicated status `-text` token. White text is allowed **only** on the pinned primary (`--color-primary: #0c3149`), the pinned `--danger-bg`, `--accent-contrast` (darkened primary, intentionally lowered for AA white-text legibility; see Console Tokens table), or on stage (accepted STAGE convention, not console).

**D7 — Keyboard focus.** The shared `:focus-visible` rule in `index.css` (`@layer components`) draws a 2px primary outline with 2px offset. Form controls drop the plugin shadow. Leave the outline to this rule. Keep explicit focus utilities for existing rest, selection and error outlines, clipped controls with an inward offset, and surfaces that need a different focus colour or clearance. The skip link uses field ink. Check keyboard navigation with forced colours.

**D8 — Touch targets.** Provide at least 44×44px on mobile. Buttons including `sm` and bulk actions stay at least 44px tall at every width.

**D9 — Corners and lines.** Surfaces that touch an edge have square corners. Free-standing controls, marks and windows use `.25rem` (4 px). `rounded-sm` through `rounded-2xl` share this value. `rounded-theme` follows the school theme in play. The console pins its own `.25rem`. Switch handles use 2 px. Reserve circles for avatars, eyes, figures, the round answer shape, radio dots and slider thumbs. Use 2 px lines, `--stage-line` on the projector and 1 px `--line` between console rows. Separate windows with a scrim and an ink border. Keep surfaces flat, without shine, shadows or gradients.

Lucide icons have square caps and miter joins. Stroke width is 2 in the manager and 3 in play. Checks and crosses use `size-mark` (0.9 em) and stroke 4 in the text colour, without a circle. A selected row keeps its ink bar and a plain check on the right. Use green for correct answers, red for wrong answers and deletion, `--color-accent` for trophies and top places, and `--sonne` for primary actions and focus on night scenes. Use blue-grey for neutral status.

**D10 — Dialog standard = Radix Dialog + uniform scrim.** All modal/dialog overlays use Radix Dialog (focus-trap, Escape-to-close, return-focus). `DialogPanel` and `AlertDialog` use the `bg-overlay` scrim, the mobile drawer `bg-black/40` (the only sanctioned dark fills, fixed overlays only). In nested `DialogPanel` dialogs, overlay and content share the same stacking level so DOM order puts the newer scrim above the underlying panel. Replaces custom div + manual escape handlers + scattered `bg-black/50` / `bg-black/30` inconsistency. (See §2 Guardrail #6 carve-out.)

Fenster haben vier Stufen (`size` an `DialogPanel` und `AlertDialog`): `s` 512 px (Standard), `m` 672 px, `l` 896 px, `xl` 1152 px. Mit `size` stehen Kopf und Knopfzeile, die Mitte rollt, die Höhe ist höchstens der Bildschirm minus 64 px. Unter 640 px füllen `m`, `l` und `xl` den Bildschirm. Neben einem X steht kein Knopf «Schliessen».

**D11 — Primitives mandatory.** Compose from existing inventory: ListRow (table rows), SectionCard (section containers), EmptyState (zero-state screens), FilterPill (filter/tag UI), Badge/StatusBadge (labels), PageHeader (page titles), NavItem (navigation), SubGroup (nav grouping). No handmade row lookalikes or card re-implementations. Adopt vs. refactor; migrate ClassList + StudentList to ListRow (D13, W5).

Console search uses `SearchField` with a linked label and a leading search icon. It uses `text-base`, which also keeps iOS from zooming in. Localised search placeholders end in a space followed by `…`.

**D12 — Mobile-nav grouping (IA structure).** Below 600px breakpoint: Drawer/Sheet navigation with 4 grouped sections + SubGroup primitive. **Groups + Items (exact ordering for W0-1 documentation):**
1. **Spielbetrieb/Operations** — Play, Running Games, Results, Achievements
2. **Inhalte/Content** — Quiz, Catalog, Media, Suggestions
3. **Schule/School** — Classes, Student management, Fächer (Labels)
4. **System** — Design, Mode, AI, Satellite, User Management, My Profile, Dev

The **Schule/School** group renders **only when Klassen-Modus (System → Mode) is active**; its three items (Classes, Student management, Labels) are `gated: "klassenEnabled"`, so the empty group auto-hides when the mode is off. **User Management moved to System (2026-07-17) and is ungated — always visible, independent of Klassen-Modus** (it is a general admin function, not a school-only one).

18 flat nav items collapse into this 4-group hierarchy. Desktop rail preserves grouping via SubGroup primitive.

Die Schublade hat keinen Rahmen. Sie hebt sich durch Schleier und Schatten ab.

**D13 — List-action pattern (<600px).** Rows in lists show max. 1–2 primary actions inline; overflow goes to ⋮ menu. **Title stays always visible** (`min-w-0 flex-1` + guaranteed minimum row width): below `sm` it wraps to max. two lines and breaks long words, from `sm` it truncates on one line (`rowTitleClass`). Below `sm` the block around title and meta line reserves both title lines (stable row height for one meta line, rows with chips grow with them). Title and meta always stand together. `showLabel` turns the one action a row exists for into a labelled secondary button, for example «Übernehmen» in the running games. And below `sm` actions that do not fit beside the title move to their own line. Mobile screenshot in `manager-uiux-review/03-quiz--mobile.png` shows the problem (title vanished, width:0). Fixes W3-1 + W1-4.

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

**Umzüge.** Bedienelemente wechseln ihren Ort nur mit Joëls Ja (30.12.2026).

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
- List selection actions in `SelectionBar` (W6, point 10). The catalog keeps Create in the footer during selection.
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

Ein Knopf mit sichtbarem Wort hat keine Blase, die das Wort wiederholt. Jeder gesperrte Knopf nennt den Grund.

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


**D15 — Form standard.** `Input`, `Select`, `NumberInput` and `DateInput` use D7 focus and `min-h-11 rounded-theme border-2 border-hairline bg-surface py-1.75 text-base font-semibold text-ink`. Keep at least 16px text to avoid iOS zoom. Use `px-2.75` on inputs. Reserve `pr-9` for the select arrow. Placeholders use normal weight. Labels use `block text-sm font-medium text-ink-muted`. Hints use `text-sm` or `text-xs` with `text-ink-subtle` on white and `surface-2`, or `text-ink-medium` on `surface-3`. Reserve `ink-faint` for decoration. Native `<input type=date>` (no date-picker library). Error states use adjacent error message + `aria-invalid=true` on control + focus first invalid field. The field message is the only one: a note already standing at the field becomes that message instead of being repeated elsewhere; a toast reports a mistake only when no field can show it. Never color-only signals. Replaces custom focus-rings + divergent input heights.

**D16 — States (empty/loading/error).** Use EmptyState primitive (icon + headline + explanation + CTA) for zero-state, no results, and error screens. Loading screens carry `aria-live=polite` messaging (no dead-ends). Never leave a screen without state coverage.

**D17 — Doku canonical.** The Console (Backstage) section in `design.md` (this document, inserted before §9 Reference Docs) becomes the single source of truth for console tokens + D1–D18. Never maintain a parallel console design in CLAUDE.md or elsewhere. Judge-suggestion to put it in CLAUDE.md was **overridden** — `design.md` is the app's design constitution.

**D18 — Heading scale (linear, no skips).** Console headings follow: **h1** `text-2xl leading-8 font-bold`, from 960px `text-3xl leading-9` (one place: `PageHeader`) · **h2** `base` + `semibold` · **h3** `sm` + `semibold`. No h1→h3 jumps (F17: SectionCard was h3, should be h2). Page titles = h1, section titles = h2, card/group titles = h3. Enables heading-based nav + screen-reader outline. **Carve-out:** Dialog/modal titles are a separate semantic layer (`text-lg font-semibold`) — applied app-wide via the Radix Dialog title element, outside the page-section hierarchy. Dialog headings do not participate in outline navigation and do not reset the h-level count.

---

### Enforcement

**Gate script** `scripts/check-manager-tokens.sh` (W0-3) enforces D1, D2, and D10 scrim whitelist via grep. Colors forbidden by D1 fail CI unless marked with inline `token-ok: <reason>` comment. Example:
```tsx
// On a stage modal, white-on-primary is OK:
<button className="… text-white bg-brand-primary …" /> {/* token-ok: stage-white-on-primary */}
```
Documented exceptions such as D4 destructive intent require a one-line rationale and reviewer sign-off.

### W4 Amendments — Chip/Pill Canon (2026-07-16)

**D19 — Marks.** `Badge`, `StatusBadge` and `LabelChip` use `chipBase` with `inline-flex min-h-6 items-center rounded-sm px-2 text-xs font-semibold`. A single line measures 24 px (1.25 em on the projector). Longer content can wrap. Use `surface-3` or a status colour pair. `LabelChip` keeps its palette and optional remove action. Show ranks as plain digits.

**D20 — Filters.** Use `FilterPill` with a 2 px `border-hairline` on `surface`. Selected filters use `border-ink` and `bg-accent-tint`. Keep keyboard focus visible in both states. `activeClassName` can override the selected colours.

**D21 — Overflow menu canon.** Row overflow menus use the shared `OverflowMenu` (`components/manager/OverflowMenu.tsx`) — never a local copy. It owns the WAI-ARIA behavior (Escape on wrapper, focus into first menuitem on open, focus return on close).

**D28 — Scrollbar canon.** Every in-app scroll surface (console content, navigation rail, drawers, any `overflow-y-auto` panel) uses the themed scrollbar treatment (`.console-scroll` / `.nav-scroll`: `scrollbar-width: thin`, primary-tint rounded thumb, transparent track) — never the raw OS scrollbar. New scroll containers add the shared class; do not hand-roll per-container scrollbar CSS. `scrollbar-gutter: stable` only where layout-shift on overflow toggle matters (main content), not on narrow rails.

---

### W6 Amendments — Row-System Kanon (2026-07-22)

**Row-System-Kanon (SDD: docs/specs/manager-row-system.md R1–R27).** Vereinheitlichung aller Manager-Listenzeilen (9 Tabs) unter einheitlichen Design-Entscheidungen. Neue normative Punkte:

1. **Hover nur am Klickziel.** Der aktivierbare Zeilenkörper erhält bei Hover `bg-surface-2`. Die Hülle und passive Metadaten bleiben stabil. Die Auswahl behält `bg-accent-tint` und den 4 px breiten Balken in `--ink` am linken Rand.

2. **`console/rowStyles.ts` = Single Source.** Zustandsfarben EXKLUSIV branchen. Tailwind v4 ordnet die Basis-Utilities unabhängig von der `clsx`-Reihenfolge.

3. **Liste und Zeile.** Eine Liste ist eine Fläche: `rowListClass` zieht die Linien darüber, dazwischen und darunter, die Zeilen haben keine eigene Karte, Kontur oder Schatten. Zeilen sind mindestens 56 px hoch (`min-h-14 px-4 py-1.5`). Titel tragen `text-sm font-semibold`, Metadaten darunter `text-xs`.

4. **Kein Symbol vor dem Titel.** Zeilen zeichnen kein führendes Symbol. Jeder Aktionsknopf verwendet die eigene Hover-Fläche gemäss D4. Die Löschtaste ist in Ruhe ein graues Symbol und wird erst bei Hover und Tastaturfokus rot. Eine gewählte Option einer Einzelwahl (`SelectableRow`) zeigt den Auswahlkreis rechts.

5. **`assignTriggerClass` kompakt.** `before:-inset-y-3` erweitert die Trefferfläche auf mindestens 44 px. Bei einer Zeile reicht der freie Rand. Der Behälter nutzt `flex flex-wrap items-center gap-x-1.5 gap-y-6`, damit nur zwischen umgebrochenen Chip-Zeilen 24 px Platz bleiben. Die Chips haben keine vertikalen Aussenabstände.

6. **FilterPill und Sammelaktionen.** Beide behalten `min-h-11` bei jeder Breite.

7. **`console/listMotion.ts` = Bewegungs-Kanon.** Der Reiterinhalt blendet zentral über 140 ms ein. Listen haben keinen eigenen Container-Fade. Nur die ersten Zeilen beim ersten Besuch je Reiter und Sitzung nutzen `console-enter` (Deckkraft und 8 px, 220 ms, `cubic-bezier(0.16,1,0.3,1)`, Verzögerung `min(index, 4) * 30 ms`). Suche, Filter, Rückkehr und reduzierte Bewegung zeigen Zeilen sofort.

8. **W7-D27 wurde NICHT übernommen.** Checkbox bleibt im selection-Slot, ⋮ bleibt letzter Action-Slot — Bestand über Perfektionismus.

9. **SettingRow-Grid-Kanon.** Alle Einstellungszeilen (LabelRow/ToggleField) nutzen `sm:grid-cols-[15rem_minmax(0,1fr)]` — Label-Spalte FIX 15rem (== pl-60-Beschreibungslinie), Controls beginnen exakt dort. Jede Zeile endet mit einer Linie in `--line`. Mobile: Schalter stehen rechts neben dem Namen (`grid-cols-[minmax(0,1fr)_auto]`), Sperrgrund, Beschreibung und Status darunter über die ganze Breite. Andere Felder stapeln weiterhin unter ihrer Beschriftung. Verbot: `sm:max-w-60`-Label-Breiten verursachen Switch-Drift.

10. **Sammelleiste.** Genau EINE Komponente (`SelectionBar`). Sie ersetzt die Zeile «Alle auswählen», steht direkt über der Liste und ist immer 44 px hoch, damit sich beim ersten Häkchen keine Zeile verschiebt. In Ruhe: Häkchen mit «Alle auswählen». Mit Auswahl: Anzahl, Aktionen (Löschen zuletzt), «Auswahl aufheben». Eine einzelne Aktion steht immer als Wort da, mehrere wandern auf schmalen Fenstern ins Menü.

11. **Selection-Kanon.** Zeilen-Checkboxen IMMER als Sibling AUSSERHALB klickbarer Karten-/Zeilen-Wrapper (ListRow: selection-Prop bzw. Sibling-Div); die Karte daneben trägt `min-w-0 flex-1`. Header-Checkbox mit indeterminate; Auswahl-Scope = gefilterte IDs (useEntitySelection).

12. **Zuordnungen.** Marken für Klassen und andere Zuordnungen nutzen `Badge` gemäss D19. Die Schaltfläche zum Entfernen behält einen sichtbaren Fokus und `aria-label`.

13. **Dialog-Kanon (Bulk) & Server-Bestätigung.** AlertDialog immer mit title + description (Namens-Vorschau max 5 + manager:bulk.andNMore) + confirmDisabled während laufender Operation. Loading-Flags via Settled-Callbacks zurückgesetzt. Schreib-, Lösch-, Logout- und KI-Key-Aktionen bestätigen erst nach passender Serverantwort (`useAckQueue.ts:138-288`, `requestId` in `quizz.rs:165-193`, `clientRef`/Tuple-Bestätigung `(catalog, id)` in `catalog.rs:294,321-355`, `results:bulkDeleted` in `ConfigResults.tsx:107-135`, `emitWithAck` für persönliche KI-Keys in `ConfigProfile.tsx:26-34,119-165`); wenn ein Request (auch mit `requestId`) nach dem Timeout noch als `overdue` aussteht oder ein verworfener `requestId` wiederholt wird, wird vor dem nächsten Request neu verbunden (`useAckQueue.ts:142-170,226-234`). Das Teilen eines öffentlichen Ergebnis-Links verlangt vor dem Kopieren eine ausdrückliche `AlertDialog`-Bestätigung (`ConfigResults.tsx:177-212`), und Dialoge (`ConfigResults`, `CatalogQuestionModal`, `ConfigSkeleton`) geben den Fokus beim Schliessen an den geklickten Auslöser zurück.

    Die Sammellöschung nennt neben der Namensvorschau auch die Löschfolgen für verknüpfte Daten. Bei Lehrpersonen warnt der Dialog vor dem Mitlöschen von Klassen und Schülern. Der Bestätigungsknopf heisst «Ausgewählte löschen».

    Formulardialoge (Klasse anlegen und umbenennen, Schüler anlegen) schliessen erst nach der Erfolgsantwort. Bei einem Fehler bleiben sie mit allen Eingaben offen. Der Absendeknopf ist während der Anfrage und bei leerem Pflichtnamen gesperrt. Jedes Feld hat ein sichtbares `label`, der Platzhalter ersetzt es nicht.

14. **Select-Breiten.** Die Breite richtet sich nach dem Layout. Nebeneinander (`LabelRow`/`ToggleField` mit Beschriftung links) sind Selects am Desktop nie volle Breite: `w-full sm:w-72` (bzw. `max-w-sm`) in der Control-Spalte. Gestapelt (`layout="stacked"`, zum Beispiel im Fenster der Spieloptionen) füllt das Select seine Spalte (`sm:w-full`).

15. **i18n.** Keine neuen defaultValue-Fallbacks; Bulk-Vokabular aus manager:bulk.*.

---

### Reviewing proposals (10.3.1)

The proposals tab uses the console's existing header, navigation and footer. From 768 px the list and the review panel scroll independently. On phones a row opens the review panel and Back returns to that row. The list has no column headings. Its second line names the author, type and time, or records the outcome for decided proposals.

The review panel puts the destination and decisions above the full question. Choosing a destination changes the choice for the rest of this visit. The review uses the console's read-only question view until the local phone preview is ready. Decisions advance to the next proposal and leave Undo in the row. Rejection reasons are private and act immediately. Delete stays grey until hover or keyboard focus and asks for confirmation.

Use the shared selection bar. On wider screens pending bulk actions sit in the review panel. On phones they live in the selection bar, as does Delete for decided proposals at any width. The submission link opens a dialog with a QR code and Copy link. Notices appear above the console footer, centred.

**This section consolidates the manager console into the flat design system.** Read it alongside §1–7 (the stage guardrails apply equally). When in doubt, ask: "Is this token-driven? Does focus follow D7? Are ink colors on fills?" — those three gates catch 80% of drift.

---

## 8·C Game-Präsentator (Host / Display Screens)

Host/Display facing screens (Lobby, Question Display, Leaderboard, Podium/Recap) use the stage flat-design language over scene backgrounds (`--scene-bg`, §1·B). Applies identical token set and guardrails as stage (§1–§7).

### Beamertafel

1. Zwei Flächen teilen eine Kante, mit dem Thema oben und der Antwort, Lösung oder Liste unten, bei breiten Warteräumen, Rückblicken und Podesten auch nebeneinander.
2. Die Flächen reichen ohne Karten, Radien, Rahmen oder Schatten bis zum Rand, mit Ausnahmen für Dialoge, Bilder, Avatare und Marken in einer Zeile.
3. Eine Aussage pro Tafel ist mindestens 50 % grösser als alles andere.
4. Text beginnt links an derselben Kante, Bilder, Namen im Warteraum und das Podest bleiben mittig.
5. Antwortfarben stehen für Antworten, Grün für die Lösung, Gelb für die Schlussplätze 1 bis 3, Teamfarben für Teams und Nacht für die Zeit vor, zwischen und nach dem Spiel.
6. Beim Lesen, Antworten und Auflösen steht die Kante bei 50 % und weicht nur bei Platzbedarf, die Kacheln bleiben an ihrem Ort und die Frage behält beim Lesen und Antworten Position und Grösse.
7. Pro Tafel gibt es höchstens ein Zeitelement, einen Balken über die ganze Breite oben, der von links nach rechts läuft und bei Zeitablauf voll ist.

`StageBoard` cancels the classic `GameWrapper` inset and draws its own ink line under the toolbar. Its fields use `3vh` vertical padding and `1.6vh` between content rows. A `fixed` edge yields to the minimum space each field needs. An `auto` edge lets the first field fit its content and gives the rest to the second. The future time header reserves `10.4vh`, with `9vh` for the line and `1.4vh` for the bar.

### Allowed Component Families

- StageBoard (two full-bleed fields and an ink divider)
- AnswerButton / AnswerTile (ink frame / hairline feedback + shape icon per §3)
- LeaderboardRow (§3·B)
- TierBadge (§3·B, ink labels only)
- TeamChip (§3·B, derived -text / -contrast)
- Timer (tabular numerals, §3·B)
- Modal / Dialog (§3·B fixed scrim)
- Button (primary, stage, ghost, danger — stage versions)
- EmptyState (stage version on scene ground)

### Lobby

- On a Beamertafel, preserve the current distribution and centring of player names around the join area.
- Up to 20 players: from `lg` and a viewport height of 720px, players float around the PIN and QR code below the toolbar (`LOBBY_SLOTS`). Floating cards allow two name lines and use smaller avatars so neighbouring names stay clear. Players stand still. On narrower or shorter viewports, or while a team warning or balancing control is visible, the scrollable roster grid follows the QR code. A paired display with balanced teams keeps its floating roster and shows the team counts beside the players. Avatars stay clear of the PIN, counter, QR code and team counts.
- From the 21st player, and then until the room closes, the same stage sizes show two calm side columns left and right of the logo, PIN, counter and QR code: three cards per row, a `size-10` to `size-12` avatar above a name of at most two lines (at least 14px, growing with the height), no floating. 36 players fit without scrolling from 1280×720. With more players the last place shows `+ n`; on the host it opens the scrollable roster grid, so every player can be removed. Below 1280px (XGA projectors, tablets held sideways) the centre narrows to at most 28rem, with a smaller logo and the PIN below the address, so ordinary first names stay on one line. A host with unbalanced teams keeps the roster grid.
- From `lg` the QR code, the join text and the PIN grow with the window height. At 1366×768 the floating layout fits without scrolling; Raz and Zoo stand in the corners below the content (§1·B).

### Pairing and Dialogs of the Host

- All host dialogs use the surface card and `bg-overlay` scrim from §3·B, `text-field-ink`, and the shared `Button`: `stage` to cancel, `danger` to remove or end.
- The display status panel uses the same viewport height limit as the pairing panel and scrolls internally. On the `/display` pairing screen, the app title and fullscreen control share a header over the route's `work` scene ground (`--scene-bg: #CFE7F0`, `text-scene-fg`). Only the pairing code and QR code sit on `bg-surface text-field-ink` cards; the instruction line, join URL and waiting indicator stand directly on the scene ground in `text-[length:max(2.2vh,var(--text-stage-label))]` (`>= 26 px` at `1366×768` and at least `2.2%` of the height on upright screens). The pairing code subtracts `-mr-[0.15em]` after its last letter so it stands optically centred. When space runs out, the pairing content scrolls between header and waiting indicator.

### Recaps

- A wide Beamertafel recap can use a vertical divider, with the controls kept below the recap content.
- Below `md`, the compact award card scrolls independently of the progress and controls. Keep the opaque control row below the card and its buttons at least 44 px tall. This applies to the shared result, podium and round recap.

### Podium, Standings and Pause

- A podium Beamertafel keeps the podium centred with its rank silhouette intact. A list beside it shows whole rows only. Classic pause can use a quiet field with the resume action available to the presenter.
- **Podium with teams.** From `lg` the team ranking stands beside the podium, above the player ranking where there is one, so medals and points stay in view. A projector does so from `sm`, as nobody scrolls it. Phones keep the teams on top.
- **Leaderboard and podium ranking.** Classic `Leaderboard` shows either `top5` (extended on ties) or `all` in 1–3 columns (`rows > 24 ? 3 : rows > 10 ? 2 : 1`; no figures, the rows have the whole height). At every width a projector shows whole rows only, and `ranking-more` below them says how many follow. It reserves its row from the start for `top5` beyond 5 players and otherwise takes its room only when names are missing without resizing the measured frame.
- **Trophy line above the leaderboard.** Unlocks from the round render in `leaderboard-banner-slot` directly above the ranking as a plain `TrophyLine` (`flex items-center gap-3 font-bold text-game-fg`, `AchievementBadge` beside player name and trophy name, cycling every 3 s) — **no coloured banner band and no emoji**.
- **Overall standings.** Nobody scrolls the projector: its rows shrink to one line of text before players are left out. 30 fit from 960×540, 36 from 1366×657. The list measures how many rows it shows whole, and if names are missing, a last line says how many follow. The host scrolls instead.
- **Pause (`ExperiencePauseNotice` / `Paused.tsx`).** A classic game pauses on the night itself: the heading in `text-stage-hero` at the bottom left, below it the wait hint on displays or, for the host, the Resume button as the one yellow main action (`--sonne`, at least `text-stage-value` and 56 px high), and the figure on the right (§1·B). A game world keeps an opaque `bg-surface border-hairline text-field-ink` card (`max-w-4xl`), centred over the live scene (`z-20`), with the host toolbar within reach.

### Token Set (Stage Only)

- Brand: `--color-primary`, `--color-secondary`, `--color-accent` (runtime-themeable, NOT console-pinned)
- Answer tiles: `--answer-1` through `--answer-4`, `--answer-text`
- State: `--state-correct`, `--state-wrong`, `--state-correct-text`, `--state-wrong-text`
- Fields: `--game-fg` (`var(--scene-fg)`, bound by `GameWrapper` and `SoloShell`)
- All tokens via `color-mix` or CSS vars; never console tokens

### Critical Prohibition: No Console Contamination

**Manager/Console tokens and components MUST NOT appear in Presenter views.** Forbidden:

- Console tokens: `--surface-*`, `--ink-*`, `--line`, `--ring-selected`
- Console components: ListRow, SectionCard, SelectionBar, LabelRow, ToggleField, FilterPill (console version), NavItem (console nav)
- Console palette / pinned tokens: `--color-primary` (console `#0c3149` pin) is conceptually different from stage primary (runtime-themed)

### Scene Text on a Display

- Text that Pixi draws on `/display` and `/satellite` scales via `displayFontSize(w, h) = min(h, w * 0.75) * 0.034` (~`26.1 px` at `1366×768`, matching `text-stage-label`) so the last row can read it. Phones and the host console keep their own sizes.
- **Deep Sea: the name stands beside its fish**, in the same lane: ahead of it, or behind it where the screen ends or another name is in the way. The lanes start below the standings, whatever the aspect ratio cuts off. Where the names do not all fit, the better rank keeps its name; ranks 1 to 5 may also stand beyond obstacles (`NAMED_RANKS = 5`).
- **Deep Sea: the whole class stays in the picture.** The world grows with the quiz and the camera follows the leader. From the first score on, the others stand between the left edge and the leader by their share of the best score, so the order of the fish is the order of the points. Only before that is the class staggered at the start. An upright window cuts off the sides, so both ends keep 100 logical px to the part in view, also when the window turns. On the host the name stands above the fish; there, fish with equal points spread by half of that stagger, but stay short of the next better score. In an upright window equal leaders get their room first: 56 logical px per column, at most a third of the part in view.

### Answer Phase and Toolbar

- **Nothing overlaps.** `Answers` always renders `QuestionStage` with `fitContent`: question, media, HUD, tiles. The picture gives way first (at least 160px on the stage, 96px on phones). Content that is still too tall starts at the top (`justify-center-safe`), so the question is never cut off. On a phone below 40rem without media a long question scrolls together with the answers, and `stage-scroll-hint` says that more follows. It never ends in a box of its own.
- **Live player screens below 40rem high:** portrait shares a row between media and the HUD. Landscape puts the question beside the HUD and the media beside the answers. Media reserves its space before loading.
- **A child's phone held sideways** (`phone-sideways`: below 40rem high, 30rem to 64rem wide, never on the host or the beamer) without media shows the question beside the clock and the answers below, live and in solo. The clock measures 3rem and drops its label, the question is `text-xl`, the slider value `text-3xl`, the submit button 44px high. The solo bars shrink to one row each. On every player screen below 40rem the verdict icon stays at `max-h-16`, so its words are in view.
- **Tile padding follows the window height** (`lg:py-[clamp(0.75rem,2vh,2.5rem)]`), for tappable and revealed tiles alike.
- **Toolbar below `xl`:** progress, auto mode and phase actions (rejoin, advance, exit) share the first row. Media, diagnostics and display controls sit on the second row. Below `sm`, the fullscreen button is hidden and toolbar padding is `p-2`. The classic toolbar uses `p-4` from `sm`.
- **Host lobby on short phones:** the QR preview shrinks to keep its enlarge action in view. The dialog retains the full-size code.
- **Toolbar over a scene (`fullBleedCanvas`):** floats transparently from `xl`. Below `xl` it is opaque and stays in the flow, because its second row would cover season, weather and team values.

The shell (`GameWrapper.tsx`) binds `--game-fg: var(--scene-fg)` over the active `--scene-bg`; the stage guardrails (§2 Guardrail #5, ink labels on answer tiles and accent fills) apply in full.

---

## 8·D Game-Client (Player)

The phone views live in [`features/game/phone/`](packages/web/src/features/game/phone/). Use `Board` for the two fields and their shared edge, `PhoneFrame` for live play, and `PhoneSoloFrame` for solo, practice and assignments. The frame reserves the head and safe areas. The board takes the space left by the frame, and an open keyboard uses the visual viewport.

- **Board and edge.** Put the question, verdict or main word above the edge and the answer, explanation or main action below it. The edge sits at 62% of the available board height by default, at 56% for the finish, at 60% for the start and at 50% for avatar choice. The optional team band is outside that measurement.
- **Fill.** Use the mapped scene, primary, accent, correct or team colour with its paired ink. Fill both fields for a correct answer, the lower field for partial credit and neither for a wrong or missed answer. A landscape board leaves its lower strip clear for the background.
- **Size.** Use a 20 px side inset. At 700 px viewport height and above, the headline is 40 px, the body 22 px, the score 60 px, the question 34 px, the band 92 px and the footer 72 px high. Below that height, use 32, 19, 46, 27, 76 and 60 px respectively. Use at least 44 px for touch targets. Check 360×640, 375×667, 390×844 and 440×956.
- **Answer fields: three rules.** They hold for every question type, live, alone, in practice, in assignments and in the editor preview. The parts are `AnswerHint`, `AnswerPlace` and `EMPTY_PLACE` (`PhoneQuestionBoard.tsx`), `answerColor` and `ANSWER_CONTROL` (`utils/answers.ts`).
  1. **Colour means tap.** Tiles, word chips and the rows of «Stimmt alles?» carry the four answer colours in the order they are shown, starting again after the fourth, with the dark answer text. The colour belongs to the place and tells nothing about the solution. The shapes ▲◆●■ stay with the choice questions, because they point to the projector. Controls such as −, + and ± and the handle of the slider take the first colour. White is never tapped, except to type into a field. What is used up is grey and flat.
  2. **The answer has a place.** Where it goes there is an empty frame with a broken line. The one that is next has the accent colour and a «?», and the answer fills it. A number tile keeps its frame in its own colour. A text field has a 3 px frame, a small label inside and a placeholder. Its focus outline uses `--field-fg` like every other focus on the board.
  3. **One sentence says what to do.** It is short, in the imperative, and stands directly above the tiles or the field («Tippe das Wort für die Lücke an.»). It goes with the verdict, and in a low window the keyboard takes its room. Single choice, true or false and polls are the exception and have no sentence: the coloured tiles explain themselves, and one tap is the whole answer.
- **Waiting button.** Beside a disabled «Abgeben» stands what is missing («Noch 3 Wörter», «Noch keine Antwort»). Once nothing is missing, the count takes its place, so the bar keeps its height. A text or a number that was sent has «Wird gesendet …» on the button until the server has it.
- **Verdict on tiles.** What was right keeps its colour and gets a tick, everything else turns white, and a wrong own answer gets a cross.
- **A third piece of information.** Use an existing status line, band or footer for the extra value. Keep one main action and preserve the question and answer area.
- **Finish.** Players in the lower half of the ranking see how many answers they got right. Show their place behind «Mein Ergebnis» when the game permits it. Put points on the edge and offer the next action beneath the result. The public share keeps names and points.
- **Messages.** Use the board for the current status, including waiting, a late answer and the end of a game. Keep a draft mounted during a connection loss. Confirm an answer after acknowledgement or reconnect confirms it. The gallery continues to use `AchievementBadge` for earned trophies.

- **No `:has()` for layout that must hold on Chrome 100.** The rule is dropped there. Pass a prop instead (`mediaType`).
- `EmojiPinInput` (`EmojiPinInput.tsx:16-24,64-77,163-167,354-361`): search folds accents (`NFD` + `\p{M}`) and typographic apostrophes (`\u2019` → `'`) in translated names and legacy labels. It lowercases the text before folding `ß` to `ss`, so `Fussball` matches `fußball` and `FUẞBALL`. The picker also matches emoji symbols. It shows them in a grid of five columns, so that every cell is at least 44 px wide at 320 px. The name is the accessible name of the cell; the printed login sheet shows it under each symbol. Up and down move by row, left and right by symbol once one is active. Typing a printable character on a slot opens the picker; PIN errors render in `text-field-ink` on `bg-state-wrong-soft` with `<AlertTriangle>` while `Username.tsx:310-318` suppresses the duplicate outer alert when `EmojiPinInput` is mounted.

- Join form text (`Username`, `PlayerNameSelect`, `EmojiPinInput`): `text-field-ink`, hints and placeholders `text-field-ink/70`, hover and active row `bg-field-cream`. A chosen class name stands in full above the search field; the join button only says «join» (`join:classJoin.submit` in both forms) and points at that line with `aria-describedby`. Choosing a name focuses the first empty PIN field and leaves the emoji picker closed. An empty class list shows one `role="status"` line and no controls; a search without a hit keeps the search field. With two fields both labels are visible. Only errors about the name set `aria-invalid` and sit under the name; every other error sits before the button.
- **Connection loss while joining.** The form stays with the PIN, the name, the class list and the emoji PIN. Its button is disabled and reads `common:reconnecting`. An attempt without a reply can be sent again once the connection is back. A linked PIN goes out by itself, once per connection, until the server answers or the player types another one. A late answer to a PIN the player has replaced is ignored.
- **Solo messages.** A solo or assignment page that shows nothing but a notice (load error, unknown or closed assignment, study lock, signed out, not handed in) uses `SoloMessageCard`. It looks like `PhoneNotice`: the dark board, Raz looking in from above, from 768 px a narrow column. The first action is filled and has the focus, a second one is underlined text.
- **Assignment (`/quizz/:id/assignment/:assignmentId`).** Sign-in, overview and result stand on one `AssignmentCard`; the parts live in `features/game/components/assignment/`. Every page has one primary button, on the overview the way on (start, continue, try again, submit) or the solutions once nothing else is left. The questions run on the solo board (`PhoneSoloQuestion`): a row under the head shows the child's name and «sign out», from ten minutes before the deadline also the time, and no points. The verdict comes without solution, points, trophy or a ✓ on a tile. An answer without a reply stays locked and is sent again as it was, because the first one counts. No leaderboard, no trophies. Solutions show only after the server has released them again at that moment. Each new view hands the focus to its heading or message. The solutions name each verdict in words beside the colour and keep «back» in a bar at the bottom.
- **Shared result (`/r/:id`).** One phone board (`SharedBoard`): title and date at the top, the best three on the edge at 62 %, everyone else and the actions below. Places are plain numbers, so shared places look alike. The winner sticker (`TrophySticker`) is a 540 × 675 card on the accent colour that names the rank once; it shows no medal and no trophies.
- The emoji picker focuses its search on opening, except when a slot is tapped on a touch screen (`pointer: coarse`): the keyboard would cover the symbols. When its data arrives, it scrolls into view only while focus remains inside or on a slot. The keyboard-active emoji keeps an inset `outline-field-ink` even when the pointer hovers over another symbol.

### Critical Prohibition: No Console or Presenter Cross-Leakage

**The Player client is strictly stage-domain.** Forbidden:

- Any console token or component (§8·B family)
- Mixing Presenter-specific logic (leaderboard, display-only views) into Client views
- Manager-facing strings or controls in Player UI

The client and Presenter share the stage design system; they differ in PURPOSE, not tokens.

---

## 8·E Frageneditor

- Ab `md` stehen links die Fragenliste, in der Mitte Fragetext, Antworten und Medien und rechts Typ, Zeit und Punkte. Ab `lg` misst die Liste 300 px und die rechte Spalte 250 px. Auf dem Handy öffnet die Fragenliste eine eigene Ansicht. Die Einstellungen lassen sich unter der Frage aufklappen.
- Jede Fragenzeile ist 52 px hoch. Eine Zeile ist nie höher, wenn sie aktiv ist. Die aktive Zeile erhält `bg-surface-2` und eine linke Kante. Die Zeilenaktionen ändern die Höhe nicht.
- Der Kopf zeigt den Speicherstand als Text. Er unterscheidet zwischen ungespeicherten Änderungen, einem Entwurf in diesem Browser, einem laufenden Speichervorgang und bestätigter Speicherung. Er zeigt auch Verbindungsprobleme, Konflikte und fehlgeschlagene Sicherungen an.
- «Ansehen» ersetzt die drei Spalten: links der Beamer (1366 × 768, höchstens 900 px breit gezeigt), rechts das spielbare Handy (390 × 844, auf 0.62 verkleinert). Unter `md` steht das Handy zuoberst. Beide sind die echten Ansichten in eigenen Rahmen, ohne Uhr, Ton und Verbindung, und zeigen den Stand im Editor, auch ohne Speichern.
- Jede Ansicht hat höchstens eine Hauptaktion. Im Editor ist «Speichern» die Hauptaktion, sobald es Änderungen gibt, in «Ansehen» ist es «Zurück zum Editor». Die Spalten und Dialoge verwenden die Konsolen-Tokens.

---

## Surface-Family Sanity Check

| Surface | Tokens | Allowed Components | Forbidden |
|---------|--------|-------------------|-----------|
| Manager / Console | Console-pinned: `--color-primary` (`#0c3149`), `--surface-*`, `--ink-*` | ListRow, SectionCard, Badge, SelectionBar, NavItem, LabelRow, ToggleField, OverflowMenu | Game tokens, stage components, game-tiles |
| Presenter (Host / Display) | Stage: `--answer-N`, `--state-correct/wrong`, `--game-fg`, runtime-primary | AnswerButton, LeaderboardRow, TierBadge, Timer, Modal, Button | Console tokens, Manager components |
| Client (Player) | Scene, primary, accent, correct and team token pairs | Board, PhoneFrame, PhoneSoloFrame, PhoneAnswers, PhoneResult, PhoneFinish | Console, Manager, Presenter-specific logic |

**Golden rule:** A component built for the Manager uses `--surface-*` / `--ink-*` tokens and NEVER appears in a game view. A stage component uses answer-tile tokens or state colors and NEVER imports a console component. The three families are hermetically sealed at the token level.

---

## 9. Reference Docs

This `design.md` is the **canonical summary**. The deep-dive sources live in `docs/design/`:

- `docs/design/razzoozle-flat-design-decisions.md` — D1–D8 decisions.
- `docs/design/razzoozle-flat-palette-verified.md` — WCAG contrast proofs.
- `docs/design/razzoozle-flat-design-gap-analysis.md` — audit + brand pillars.
