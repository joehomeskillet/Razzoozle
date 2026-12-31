# Raz and Zoo character system

Raz is the curious, attentive turquoise question card who accompanies learning
and explanations. Zoo is the enthusiastic, rounded orange character who
accompanies game actions, buzzers and celebrations. Both express themselves
through their eyes, posture, hands and props. Their base designs are visible in
[`raz/curious`](../../packages/web/src/assets/rz/raz/rz-raz-curious.svg) and
[`zoo/curious`](../../packages/web/src/assets/rz/zoo/rz-zoo-curious.svg).

This guide describes the 10.4 implementation. The final section records the
follow-up work planned at `integrate/r14` commit `693b9422c`.

## Drawing and colour

- Use the 3.1.0 package geometry. Raz's full body is a 224 × 212 card with a
  corner radius of 25 and a baseline tilt of −15°. Zoo is about 250 units wide
  with a rounded top and a flat base. The standard arm and leg strokes are
  24 and 22 units wide respectively. Use a flat shadow. Individual poses can
  vary in tilt and scale. See `src/friends.mjs` in the source archive.
- Eye centres are 74 SVG units apart in their local coordinate system. An open
  eye has cream, gold iris and pupil radii of 35, 21.5 and 15.5 respectively.
  The pupil travels at most 15 units from centre and the iris follows 73% of its
  offset. Keep faces free of mouths, noses and eyebrows. See `eye()` and
  `eyes()` in the archive's `src/art.mjs` and the checked-in curious poses.
- Use night, a dark primary surface or white. On the day scene use artwork only
  from 9 rem. Keep mascot art off green, yellow, team and answer surfaces.
  Cream-outlined team heads are the team-colour exception, and on a phone the
  [large figures of the boards](#phone-boards) stand on green and yellow. See the
  [design rules](../../design.md#raz-and-zoo-featurescharacters) and
  [`prepare-character-art.mjs`](../../scripts/prepare-character-art.mjs).
- `--raz` is turquoise, `--zoo` orange, `--figure-cream` the eye and outline
  cream, `--figure-gold` the iris gold and `--figure-line` the dark pupil and
  line colour. The values live in [`design.tokens.json`](../../design.tokens.json)
  and [`index.css`](../../packages/web/src/index.css). Use these fixed artwork
  tokens for inline figures. Keep copy and controls on their own semantic tokens.
  Prepared standalone SVGs carry their own palette. Inline crests can inherit
  `--crest`, `--crest-dark` and `--crest-light` through the import script and
  [`art/crest.ts`](../../packages/web/src/features/characters/art/crest.ts).

## Asset catalogue and component API

SVGs live in `packages/web/src/assets/rz/<group>/rz-<group>-<key>.svg`. Import
the named drawing or typed map from the relevant
[`art` module](../../packages/web/src/features/characters/art). Each group has
its own registry.

| Registry | Contents |
| --- | --- |
| `raz.ts`, `zoo.ts` | `neutral`, `curious`, `ready`, `peek`, `happy`, `wink`, `down` (360:280) |
| `duo.ts` | `curious`, `ready`, `buzz`, `peek`, `star`, `highfive` (640:360) |
| `full.ts` | Full-body poses such as Raz with a book or magnifying glass and Zoo with a flag, idea or trophy |
| `story.ts`, `live.ts` | Story scenes and a live chart (720:396). The dark-ground offline drawing has a light cable |
| `avatar.ts`, `team.ts`, `crest.ts` | 24 costumes, four team heads and four crests available as lazy inline SVG markup |
| `trophy.ts`, `recap.ts`, `power.ts`, `world.ts` | 13 trophies, 15 recap motifs, five power-ups and four game-world images |
| `gesture.ts` | Eight lazy gestures, each paired with a still and aspect ratio |

- [`CharacterArt`](../../packages/web/src/features/characters/CharacterArt.tsx)
  takes `src`, optional `ratio` (width divided by height, default `1`),
  `className`, `loading` (`eager` or `lazy`) and `fallback`. It renders a
  decorative image with `alt=""`, async decoding and the given aspect ratio.
  When the image fails, the fallback takes its place.
- [`CharacterGesture`](../../packages/web/src/features/characters/CharacterGesture.tsx)
  takes a typed `name`, an `eventKey` (`string` or `number`) and optional
  `className` and `fallback`. It reserves the registered ratio while loading,
  then inserts the local SVG inline under `aria-hidden="true"`. A failed import
  falls back to the registered still and a failed still uses `fallback`.
- [`useCharacters(place)`](../../packages/web/src/features/characters/useCharacters.ts)
  reads the active theme and returns `off`, `still` or `full`. The places are
  `entry`, `lobby`, `pause`, `notice`, `empty` and `moment`. The hook uses the
  stage surface on host, display and satellite routes. `resolveCharacters`
  accepts an explicit theme, place and surface for callers such as previews.

## Placement and responsive layout

Keep one mascot moment per view. On live, solo and practice phone boards,
keep the existing layout, copy, controls and flow. Their figures are
described under [phone boards](#phone-boards). The slot of the figures at the
bottom and its space reservation are in
[`__root.tsx`](../../packages/web/src/pages/__root.tsx) and
[`Board.tsx`](../../packages/web/src/features/game/phone/Board.tsx).
The projector and wide entry give back the edge space when figures are off.
Phones keep the reserved space so text and controls stay in place.

Keep mascot decoration out of question reading, answer entry, the reveal and
interim standings, and on the projector out of per-question results. Raz resembles answer colour 3
and Zoo answer colour 1. Their presence could cue an answer or outcome and
compete with the question, controls or timer. A neutral, confirmed submission
may use the same pose for everyone. Separate recap cards may show award art.
Only the phone's own verdict has a figure. Keep question and solution tiles
clear. Player avatars and achievement badges keep their own meaning. See the
[answer tokens](../../design.md#answer-tiles),
[`PhoneQuestion.tsx`](../../packages/web/src/features/game/phone/states/PhoneQuestion.tsx),
[`PhoneResult.tsx`](../../packages/web/src/features/game/phone/states/PhoneResult.tsx)
and the recap call sites below.

### Phone boards

The owner chose these figures on 30 December 2026. Raz and Zoo look in over an
edge of the board, large and cropped, never small and standing beside the words.
[`PhoneFigure`](../../packages/web/src/features/game/phone/PhoneFigure.tsx) draws
them with the `Figure` and `Hand` of
[`FigureScene`](../../packages/web/src/components/FigureScene.tsx). A view passes
it to the `figure` slot of its `Board`.

| Board | Figure |
| --- | --- |
| Right | Zoo cheers from the lower end. Where tiles fill the lower field, behind the edge above them |
| Partly right | Zoo stands at the same places, calm, and looks up at the words |
| Wrong or no answer | Raz peeks over the edge at the solution, both hands on it. Beside long words he looks in from the right |
| Answer given | Both look ahead, the same for everyone |
| Break | Both lean on each other with closed eyes |
| End, also of a solo run | Raz looks down from the top right. Where the words stand there, from the right |
| End, place 1 | A tile on the night at the right: Zoo with a crown |
| End, places 2 and 3 | Raz looks in from the right, eyes closed and content |
| Collection and trophies at the end | Raz looks over the edge of the list at the number |
| Page not found, full or locked game | Raz looks down from the top right |
| New trophy | None. The tile of the trophy is the picture. End with teams: none, the crest |

- Both eyes are always whole. Only the body is cropped, by the end, the side or an
  edge of the board.
- A figure is out of the flow, so no text moves. It is measured against every word,
  control and picture. Where it would touch one it gets smaller, then it is gone.
  It stands behind an edge only where the edge can be seen, and only its hands may
  lie on the row of the solution.
  Below 480 px viewport height there is none.
- The result shows a still. At the end the figure comes in once (320 ms), not again
  when the board returns from another view.
- The verdict and the end need Full (`moment`). Waiting, breaks and notices also
  show their still picture in Reduced.
- [`phoneBounds.figures.spec.ts`](../../packages/web/src/__tests__/e2e/phoneBounds.figures.spec.ts)
  compares every text and every pixel of the words with and without figures.

### Current use

| Place | Pose | Size | Condition and source |
| --- | --- | --- | --- |
| Round or end-of-game recap card | The award's `recapArt` motif | 4 rem, 8 rem from `md`, 13 rem on `lg` from 54 rem viewport height | Full mode and registered key. The award glyph is the fallback. [RecapSequence](../../packages/web/src/features/game/components/RecapSequence.tsx) |
| End-of-game podium cue | `victory`, or `story/victory` on resumed progress or with reduced motion | 30 vh high, from `md` and 34 rem viewport height | Full mode, end-of-game recap and non-player audience. Below the size threshold the glyph remains. [RecapSequence](../../packages/web/src/features/game/components/RecapSequence.tsx) |
| Projector title, classic pause and waiting projector | Zoo with the flag, Zoo with closed eyes and a mug, Raz with an hourglass, drawn inline from the shapes of `FigureScene` | Body 45 to 60 % of the board height, from `md` | Reduced or Full. The figure looks in and moves what it holds once, in Full mode and only when the start or pause was seen. [StageFigure](../../packages/web/src/features/game/components/stage/StageFigure.tsx) |
| Phone avatar picker | Four Raz and four Zoo costumes per set, with generated colours and expressions | 4 rem faces, 10 rem preview (4 rem below 480 px height) | When figures are available for the phone lobby. Off offers eight DiceBear faces. [AvatarPicker](../../packages/web/src/features/game/components/join/AvatarPicker.tsx) |
| Trophies, phone finish and round achievement row | Trophy tiles with a tier field and one symbol | 2.75 rem on phone finish, up to 4 rem in the round row and a larger tile in the gallery | Off uses the plain artwork. Custom tier colours provide the field for earned trophies. [Badge](../../packages/web/src/features/game/achievements/AchievementBadge.tsx), [gallery](../../packages/web/src/features/game/components/TrophyGallery.tsx), [phone finish](../../packages/web/src/features/game/phone/states/FinishTrophies.tsx), [round row](../../packages/web/src/features/game/components/states/Leaderboard.tsx) |
| Empty trophy collection | Raz with a magnifying glass | Up to 9 rem wide | Reduced or Full, at least 480 px in both dimensions, on the empty collection view. [Trophies route](../../packages/web/src/pages/trophies/index.tsx), [gallery](../../packages/web/src/features/game/components/TrophyGallery.tsx) |
| Play options | Selected world cover | 6 rem high, 10 rem from `sm`, hidden below 480 px height | Lazy image below the existing select. Remains available in Off. [OptionsDialog](../../packages/web/src/features/manager/components/configurations/play/OptionsDialog.tsx) |
| Game-world display intro | Selected world cover | Half the display area height, from `sm` and 480 px height | Requires a quiz title, a supported non-classic stage and `answered === 0`. Shows in `intro` and during first-question scene loading. Terminal views skip it. [ExperienceDisplay](../../packages/web/src/features/game/components/display/ExperienceDisplay.tsx) |
| Game-world display finale | Small cover beside the standings title | 3 rem high, from `xl` and 700 px height | Lazy image in supported non-classic final results. `game_failed` omits it. [FinalePresenter](../../packages/web/src/features/game/components/display/FinalePresenter.tsx) |

## Theme and avatar identities

The Manager Design tab exposes **Off**, **Reduced** and **Full** after Motion.
The optional `characterMode` field stores `off`, `reduced` or `full`.
Off suppresses mascot art on consumers of `useCharacters`. Reduced allows
stills at entry, in lobbies, on pauses and notices, and in empty states. Full
allows art and event gestures where the view supports them. World covers are
game-world illustrations. The current options, intro and finale call sites
use their own rules, as shown above.

At entry and in the lobby, a legacy animated background of `none` suppresses
figures for the relevant surface (`playerGame` or `managerGame`) even with an
explicit Full choice. When that override does not apply, the quiz template's
explicit choice takes precedence over the global choice. With neither choice
set, a custom logo or app title on either design defaults to Off. Stock
branding defaults to Full.
The design setting is in [ConfigTheme](../../packages/web/src/features/manager/components/configurations/theme/ConfigTheme.tsx).
The precedence lives in the [theme store](../../packages/web/src/features/theme/store.ts)
and [character resolver](../../packages/web/src/features/characters/useCharacters.ts).
The current [DesignPreview](../../packages/web/src/features/manager/components/configurations/theme/DesignPreview.tsx)
uses the actual Raz and Zoo scene and follows the draft's visibility setting.

Cached manager clients can omit `characterMode` when saving. The server keeps
the stored value on an ordinary save. An explicit reset clears the choice and
a revision restore uses the saved revision. See the
[Rust theme type](../../rust/protocol/src/theme.rs) and
[theme save path](../../rust/server/src/socket/manager/theme/apply.rs).

New figure IDs use `dicebear:<figure>:<costume>.b<background>.l<look>.c<colour>`
with an optional `.m` for mirroring. Earlier IDs such as `dicebear:raz:beanie`
still resolve. Keep costume keys and part numbers stable in
[`avatarId.ts`](../../packages/web/src/features/characters/avatarId.ts).
On the phone board, **Another** cycles through three sets of four costumes
per figure. Keep asset URLs and data URLs out of figure IDs. Photo uploads and
ordinary `dicebear:<style>:<seed>` identities still work. On joining,
[`Username.tsx`](../../packages/web/src/features/game/components/join/Username.tsx)
assigns a figure when the lobby allows figures and a DiceBear avatar otherwise.
[`Avatar.tsx`](../../packages/web/src/components/Avatar.tsx) resolves the local
costume lazily and shows initials for unknown or failed images. Cached clients
without a character registry can use their initials fallback. The avatar view
ignores mascot mode for already chosen identities. The
[snapshot restore](../../rust/server/src/state/snapshot.rs) uses the existing
[avatar length check](../../rust/server/src/state/registry.rs) for saved strings,
so the costume IDs need no snapshot format change.

## Motion and accessibility

The one-shot SVG timings below come from the corresponding files in
[`assets/rz/gesture`](../../packages/web/src/assets/rz/gesture). The registry
makes all eight available. Only the victory cue is wired to `CharacterGesture`
in this revision.

| Gesture | Duration | Event |
| --- | ---: | --- |
| `wave` | 1,080 ms | Assignment overview greeting (planned) |
| `flag` | 1,180 ms | Classic projector title before countdown (planned) |
| `buzz` | 520 ms | Answer accepted for this game and question, after the acknowledgement (planned) |
| `idea` | 940 ms | Finish with a route to solutions (planned) |
| `wait` | 1,380 ms | Projector waiting for a game (planned) |
| `jump` | 860 ms | Eligible game finish, solo finish or assignment after `scoreSent` (planned) |
| `pause` | 2,200 ms | Confirmed pause (planned) |
| `victory` | 1,460 ms | End-of-game podium cue. Round recaps skip it |

Use a stable `eventKey` for the confirmed event, including game, question and
state where the gesture can recur. Keep restored or reconnected views static
and avoid art that reveals a private rank or celebrates a failure.
[`RecapSequence`](../../packages/web/src/features/game/components/RecapSequence.tsx)
selects the victory still if the initial stored progress is past the first
step or already paused. Award cards advance after 4,000 ms by default. A
display following the host adds 3,000 ms of grace. The local final cue holds
for 2,000 ms when it handles the handoff. These timers run independently of
the gesture. Keep game flow independent of `animationend`, and avoid
continuous loops.

[`preferences.ts`](../../packages/web/src/features/theme/preferences.ts)
selects stills for Calm, Off or system `prefers-reduced-motion: reduce`. The
SVG animation rules also require `prefers-reduced-motion: no-preference`.
Decorative art carries no accessible name, focus or interaction. Put meaning
in nearby translated text and label real controls, such as the avatar-picker
buttons. Keep UI text out of the SVG. Preserve the view's text, glyph or
initials if artwork fails. Preserve the SVG aspect ratio. Keep controls usable
at small sizes and with long translations. See the
[art and gesture API](#asset-catalogue-and-component-api) and
[picker buttons](../../packages/web/src/features/game/components/join/AvatarPicker.tsx).

## Loading budget

Keep the PIN entry pair within **4 KiB gzip** (10.4 design target) and the join
path within **420.83 KiB gzip**. [`pnpm bundle:budget`](../../scripts/bundle-budget.test.mjs)
enforces the join total, checks that the avatar registry is outside the static
join path and checks that the larger SVG groups stay in separate files. The
4 KiB pair target applies when the entry pair is integrated.

[`vite.config.ts`](../../packages/web/vite.config.ts) targets Chrome 100 and
iOS 16.0, keeps avatar, crest, power, recap, team, trophy and world art out of
automatic JS inlining, and gives emitted `/assets/rz-*` a same-origin
`characters` runtime cache ahead of `web-assets`. Keep these files out of the
precache. Load gestures only when needed and use local assets throughout.
[`art/story.ts`](../../packages/web/src/features/characters/art/story.ts)
exports pause and offline drawings as inline assets for notice consumers.
If the public `PhoneNotice` chunk is unavailable,
[`ErrorPage`](../../packages/web/src/components/ErrorPage.tsx) shows its
inline text notice. With no app shell available, the standalone
[offline page](../../packages/web/public/offline.html) uses the stock logo
injected by Vite. Vite names the shell cache after its HTML so a new worker
does not reuse a shell that points to old chunks.

## Add a pose

1. Read the generators in a private working copy of the 3.1.0 source archive.
   Change `src/art.mjs` for a head or duo pose, or `src/friends.mjs` for a
   full-body pose. Reuse the shared eye and body helpers and give the pose a
   stable key. Keep the shipped SVGs generated.
2. Run `node src/art.mjs` from the package copy. Review the SVG and its
   `viewBox`, including the outlines and eyes at the intended display size.
3. From the repository root, prepare the SVGs using the **package root** as
   input. [`prepare-character-art.mjs`](../../scripts/prepare-character-art.mjs)
   reads `svg/<group>` and `animation/svg` underneath it.

   ```sh
   node scripts/prepare-character-art.mjs /path/to/Razzoozle-v3 packages/web/src/assets/rz
   ```

   Review the generated diff. The script strips titles, root roles, accessible
   names, fixed root sizes and four-pointed AI stars. It rejects active SVG
   content, adds the cream team outlines and themeable crest fills, and removes
   the mouth from `speed_demon`. The retired `perfect_round` trophy is skipped.
4. Register the drawing in the matching `features/characters/art/<group>.ts`
   module. Use a named export or the existing typed map, and record a
   non-square ratio. For a gesture, pair the lazy `?raw` import with the still
   and choose a confirmed event in the caller.
5. Add the artwork to an allowed slot, using the current theme resolver and a
   text, glyph or initials fallback as appropriate. Check the rendered component
   with reduced motion, custom branding and a failed asset load. On phones,
   check 375 × 667, 390 × 844 and 440 × 956 in portrait.
   [`art.test.ts`](../../packages/web/src/features/characters/art.test.ts) checks
   registration and safe SVGs, and
   [`CharacterGesture.test.tsx`](../../packages/web/src/features/characters/CharacterGesture.test.tsx)
   covers playback and fallback. Recheck the join budget if its assets change.

## Origin and licence

The project owner delivered `Razzoozle-Claude-Code-v3.zip` on 30 December 2026.
Version 3.1.0 adds the vector generators with the same drawings and gestures.
The app uses generated vectors. The generators, fonts and six AI sketches
from the archive stay outside the app bundle. The archive supplies the project's
MIT text for code excerpts. The characters and the logo are not under MIT: they
may be used only as part of Razzoozle, not in other products. See
[Third-party notices](../../THIRD_PARTY_NOTICES.md#raz-and-zoo).

## Original 10.4 follow-up plan

These packages follow the reference revision above. The approved scope comes
from the 10.4 plan, including its phone-layout override.

- `z010` — Replace the landscape in entry, sign-in, lobby and Design preview.
  Use curious Raz on the left and curious Zoo on the right at entry, in the
  existing space. Drive entry gaze from the focused PIN cell index. The plan
  uses three positions, half the normal travel, a 240 ms transition and a
  60 ms offset between figures. Remove the ranking edge art.
- `z013` — Team heads and winner crests. Keep phone team bands in place. Use
  cream outlines on all team heads. Use theme-coloured winner crests from 96 px.
- `z014` — Notices, errors, offline and pause views. Apply the small-height
  limits and keep the standalone offline fallback self-contained.
- `z015` — End-of-game, solo, practice and assignment artwork. Night podium
  treatment applies to the projector, teacher and shared result. Completed
  assignments keep their existing surfaces.
- `z020` — Classic start `flag` on the projector.
- `z022` — Power-up and target-team art in voting, using free space while
  preserving the phone text position.
- `z040`–`z044` — Projector layout, lobby, question, reveal and final views in
  the approved phone design language. Preserve the question and answer
  artwork exclusions.
- `z012b` — Procedurally generated Raz and Zoo avatars with part-based IDs.
  Keep existing costume IDs readable and retain DiceBear offers in Off.
