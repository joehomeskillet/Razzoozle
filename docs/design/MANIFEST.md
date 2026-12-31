# The Razzoozle design manifesto

[Deutsch](MANIFEST.de.md) · [Measurements and tokens](../../design.md)

## Who we design for

A class, a family or a club plays one quiz together. Someone in the back row must be able to read the question from 8 metres away. Anyone picking up a phone must see at once what to tap. Nobody should need the host to explain the screen.

## What guides us

- Put content directly on the surface without a surrounding card.
- Give each board one message.
- Join two surfaces along one edge.
- Give each colour a job.
- Raz and Zoo react while the words explain.
- Never mock a wrong answer.
- When in doubt, leave it out.

![Sketch: A sequence of answers moves from small labels on a card to numbered rows across the full green surface.](manifest/surface.webp)

_Sketch · The steps in the solution share a left edge._

## Twelve rules of form

| # | Element | Rule |
| ---: | --- | --- |
| 1 | Corners | Use 0 px where surfaces, tiles, rows or bars meet an edge. Use 4 px (0.25 rem) for freestanding buttons, fields, dialogs, menus, pictures and badges. |
| 2 | Circles | Reserve round shapes for avatars, eyes, characters, the ● answer, radio dots and slider thumbs. Switch radii are 4 px on the track and 2 px on the thumb. |
| 3 | Lines | Use 2 px of `--ink` between surfaces and for selection, `--ink-subtle` around controls. Use `--stage-line` (3–4 px) on the projector. Only Manager list separators use 1 px of `--line`. |
| 4 | Depth | A scrim and a 2 px border set a dialog apart. Keep surfaces flat. |
| 5 | Surfaces | At most 2 surfaces share 1 edge. White for answering and working, Day for questions, Night before, between and after rounds. |
| 6 | Actions | Fill the single primary button, without a border on dark surfaces. Give secondary buttons a 2 px border. Underline text actions at 2 px with a 4 px offset. Use weight 600 and a height of 44 px, or 48 or 54 px on phones. |
| 7 | Icons | Use Lucide with square caps and miter joins. Stroke width 2 in Manager, 3 in play. Only the 4 answer shapes and character artwork take a fill. Reserve the sparkle for AI. |
| 8 | Checks and crosses | Use the text colour, stroke width 4 and 0.9 em height. Place the bare mark at the right of a row or before the verdict. Reserve boxes and radio dots for selection. |
| 9 | Badges and ranks | Use a rectangle with 4 px corners, 24 px high (1.25 em on the projector), 8 px padding, weight 600 and `surface-3` or a status colour. Put a bare rank number on the left. Give teams a full row of colour. |
| 10 | Colour | Green means correct. Yellow (`--color-accent`) marks places 1–3. In Manager, the primary action is yellow even on white when it starts a game or accepts a suggestion. Use `--sonne` for the primary action and focus on Night, red for wrong answers or deletion, blue-grey for status. |
| 11 | Type | Rubik 500, 600, 700, 800. Use 7 phone styles, the projector scale below and 14, 16 or 20 px in Manager (12 px only in badges). Align left. Centre only the podium, lobby names and pictures. |
| 12 | Motion | Use `--ease-console`. Allow 150 ms for colour and presses, 240 ms for surfaces and dialogs, 600 ms for numbers and bars. Pressing darkens by one step. Only Raz and Zoo bounce. |

## Three surfaces

**Phone.** The phone sets the pattern. Keep the question and the next action in reach, even with the keyboard open. Keep the 10.3 text positions, controls and order in live games, solo play and practice. A picture takes spare space or disappears.

**Projector.** Make the main message at least 50% larger than the rest. At 1366 × 768, use 92 px for a title, 69 px for a short question, 54 px for a row and at least 26 px for audience text. Keep the question still as answers open. Keep tiles in place through the reveal. Divide the space below the header in half. Move the edge only if the content needs more room. One bar fills from left to right across the top. Full means time is up.

![Sketch: The question stays in place when four answer tiles appear below it. The time bar spans the top.](manifest/projector.webp)

_Sketch · Reading and answering on the projector._

**Manager (10.5).** Open **Quiz** to manage quizzes and prepare the next game under **My quizzes**. Each quiz has a cover image. The list sits on the left and details of the selected item on the right. On narrow screens, the details open in a bottom sheet. Keep the primary action with the details. Use yellow for starting a game or approving a submission.

Keep shapes angular. Separate rows with one line and mark the selection with a bar on the left. Use rectangular segments for filters and underline text actions. Give the editor columns without cards.

![Sketch: Rectangular filter segments replace pills. A dark outline marks the selected source.](manifest/filters.webp)

_Sketch · Choosing a source in Manager._

## Raz and Zoo

Raz is a curious, tilted turquoise question card. Raz waits, reads and looks towards the solution. Zoo has a round orange back and a flat base. Zoo cheers. Eyes, posture, hands and props tell the story. Neither has a mouth, nose or eyebrows.

Allow one scene per view. At entry Raz stands on the left and Zoo on the right. They can appear in the lobby, during pauses, on notices, in empty lists, in recaps and at the finish. After the server accepts an answer everyone gets the same neutral reaction.

Keep them out of reading, answering, the shared reveal and interim standings. Their colours could suggest an answer. Keep answer tiles, solution text, team colours and QR codes clear. Never give away a private rank.

On phones, Raz and Zoo peek in over the edges, large and cropped. Both look ahead after an answer is submitted. They lean against each other during a break.

Use a still for the verdict. For a correct answer, Zoo cheers from the bottom edge. For a wrong answer, Raz peeks out from behind the solution. Nobody laughs. Raz waves for partial credit and waits when time runs out.

At the finish, Raz looks down at the score from the top edge. For first place, Zoo wears a crown. The cropped tile sits to the right of the number. The team crest stands alone. In the collection, Raz looks at the trophy count.

![Sketch: Zoo raises both arms at the bottom edge. Raz peers over the solution “Bern”. Zoo wears a crown beside the 1.](manifest/verdict.webp)

_Sketch · Correct, wrong and first place on a phone. Text and numbers stay clear._

**Trophies and game symbols** are square tiles with a 0 px corner radius. The tier colour fills the tile edge to edge. Each tile shows a cropped view of Raz or Zoo and one large object in ink. In the top left, 1 to 4 small squares indicate the tier. A new trophy replaces the character on the results board.

![Sketch: Four tiles show an hourglass, a target, a bell and a crown. Each tile adds one small square from left to right.](manifest/trophies.webp)

_Sketch · The four tiers remain distinct without colour._

The project owner supplied the drawings in `Razzoozle-Claude-Code-v3.zip` on 30 December 2026. Version 3.1.0 adds vector generators for the same drawings and gestures. The artwork licence remains unresolved. The MIT licence for the code does not cover the drawings.

## Colour, type, motion and access

Use semantic tokens so schools can keep their colours and logos. Use the matching contrast token for text on each surface. Pair each answer colour with its shape (▲ ◆ ● ■) and text. On the projector green identifies the solution. Only a player's phone can say whether they got it right.

Keep text legible at 200% zoom. Give controls accessible names, visible keyboard focus and targets of at least 44 × 44 px. Keep decorative art out of the reading order.

Play a gesture once, after the event is confirmed. Use a still for reduced motion, reconnects and restored games. The game continues even if the picture never loads.

## What we leave out

- Shadows, gradients and gloss suggest depth where a line already separates the content.
- Pills blur the difference between a label and a button. Glass makes contrast depend on what lies behind it.
- Emoji vary across devices and make unreliable icons.
- Decorative landscapes take space from the question. Four-pointed sparkles would suggest an AI action.

## Before adding a view

- What should someone in the back row read first from 8 metres away?
- Can a player spot the next action on a small phone with the keyboard open?
- Do the words and shapes still make sense without colour, art or movement?
- Can someone use the keyboard alone and follow the focus at 200% zoom?
- What can we remove without losing the answer, the solution or the next step?

## Release status

**10.3** introduced the colour system, the phone client and Manager with the question editor.

**10.4** introduces Raz and Zoo, new avatars and trophy tiles, and more angular shapes. The projector follows the phone’s layout rules. The sketches illustrate these design rules.

**10.5** brings the rebuilt [Manager workspace](MANAGER_WORKSPACE.md), with selectable quiz covers and Raz as the app icon.
