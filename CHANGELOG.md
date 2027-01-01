# Changelog

This is **Razzoozle**, a fork of [Razzia](https://github.com/Ralex91/Razzia) (a
Kahoot-style live quiz). It documents the changes this fork carries **beyond
upstream** — it is not the upstream changelog. Razzoozle runs a single Rust
backend (`razzoozle-server` built on `axum` + `socketioxide`) serving the React
SPA behind a reverse proxy.

The format is based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

## [Release 10.5.4] — 2027-01-01

### Fixed

- Phones: every team is in view when the class chooses its teams. Where the names take too much room, each team names two and counts the rest.
- Estimates: a long unit and the average of the class stay on the screen, also on a low screen of the host.
- Rankings group the digits of the points the way the language does, for example 13,582 in English.
- Waiting room: a surname that fits in a line of its own is no longer torn.
- Deleting a design keeps the pictures that a template still uses.
- Classes: when the list cannot be loaded, the page says so and offers another try. It used to look like a school without classes.
- **New code** gives the focus back to its button.

## [Release 10.5.3] — 2026-12-31

### Fixed

**Answers and points**

- Questions and answers keep every character. «1. August» and «14. August» both read «August» in the game, «5*3*2» read «532».
- A typographic apostrophe, a long hyphen and a no-break space count as the plain ones, so «l’eau» is right where «l'eau» is the solution. **Exactly as entered** stays strict but ignores spaces at the ends.
- A right answer in the extra time keeps its points when the host shortens the clock afterwards.
- A wrong answer with bonus points of a trophy no longer reads **Partly right**.
- «12,5» in an estimate is stored as 12.5 in every browser, in the editor and in submissions.
- Practice questions no longer count in the result of a solo run, and partly right ones say so.

**Game worlds**

- Pyramid: the phones name the same winner as the projector, teams with equal points share a place, and a team slumps only when nobody was right.
- Flower battle: no attack is offered without a target, and none is lost when two teams choose the same one. **Only correct answers count** also holds for the growth. The weather and the season on the screen are the ones that count.
- Fertilizer, sunbeam and the stakes of the pyramid say what they really do. Messages of several teams follow one another.
- Without WebGL, the ranking of the deep sea is large enough to read and counts who is missing.
- Simulated players answer calculations and word classes as well.

**Projector and host**

- Long lessons and word lists fit the stage. What does not fit is counted.
- Holding Enter no longer skips the solution.
- A missing map says so instead of showing an empty field.
- The levels of certainty have the same names on every screen.

**Phones and children's pages**

- Children find their name without accents and with a space at the end.
- Every quiz keeps its own solo run in a tab. Deleted questions, lost connections and slow servers offer a way on.
- A lesson stays open until the child has read all of it. **End** ends a practice round.
- After a reload, the own pin is back on the map, also at its edge.
- The share sheet of an assignment prints once the QR code is drawn.

**Manager**

- Results count the same people in the list and in the analysis. It could show 200 % right answers.
- Imports, trophies, AI settings and lists of names ask or stay before typed text is lost.
- Dialogs keep the input when the server refuses it, and give the focus back. **Try again** repeats a refused change of an assignment.
- **All to standard** for trophies also clears the descriptions.
- All searches ignore accents and the order of words. Classes are found by the name of a person.
- AI writes quizzes in the language of the interface, and **Test connection** tests what is saved.
- The media library counts pictures used in templates.
- One is one: «1 class» instead of «1 classes» in all languages.

**After a restart**

- A running pyramid keeps its power-ups, and running games keep their start time.
- A short break of the host's connection no longer ends a quiet game.

## [Release 10.5.2] — 2026-12-31

### Fixed

- On the phone, the answers stay where they are when the choice of a target after a power-up closes. The question no longer shrinks for a moment.
- The button that adds a subject to a media file shows one plus instead of two. After a subject is removed, the focus goes to this button instead of getting lost.

## [Release 10.5.1] — 2026-12-31

### Fixed

- Ctrl+S and Cmd+S in the question editor follow the save button and leave an unchanged quiz alone.
- The title of a copy is shortened by whole characters until its suffix fits, so a quiz with a very long title can be saved as a copy.
- In the flower battle, the message about a power-up stays visible when the browser loses the WebGL graphics.
- The report of an assignment shows one line above each list instead of two, and the state of a learner stands under the name. The dividers of the name list on the assignment page are straight.

## [Release 10.5] — 2026-12-31

### Added

- **Quiz covers.** Choose a cover in the question editor or use **Automatic** to keep the suggested Raz and Zoo illustration.
- **Details beside the list.** Running games, results, catalog, media, submissions and accounts show the chosen entry on the right, on a phone in a sheet from below.
- **Analysis at a glance.** A result shows the number of learners, the average and the share of right answers for each question before it is opened.

### Changed

- **Quiz** replaces **Play** in the Manager menu. It opens **My quizzes**, the default page, with the list on the left and preparation for the next game on the right. The yellow button opens the waiting room. The same page offers copies, exports, archive and templates.
- One way to select several entries, the same on every page. Entries that a search hides stay selected and are counted before anything is deleted.
- Game defaults save by themselves and say so. The game worlds are shown with their pictures.
- The manager uses the shapes of the game: corners of 4 px, lines of 2 px.
- Raz is the icon in the browser tab, on the home screen and at the top left of the manager.

### Fixed

- Ending a running game asks with its name and PIN and never sends the request twice.
- Two label changes in quick succession on different media files are both kept.
- After the last entry of a list is deleted, the focus goes to a place that still exists.

## [Release 10.4] — 2026-12-31

### Added

- **Raz and Zoo.** The teal question card and the orange dome take the place of the mountain lake on the start page, in the waiting room, on phones and on the projector. They look in from an edge, never cover a word, and go away where there is no room.
- **Figures setting.** The design tab offers full, reduced and off. A school with its own logo starts without figures.
- **Avatars.** Every player gets a Raz or a Zoo, in several colours and with accessories. Photos and the faces of earlier games still work.
- **Teams.** Fox, eagle, beaver and wolf show their heads in the waiting room, in the rankings and in the votes on phones.
- **Pause.** The projector, the coupled screen and the phones share one picture for a break.

### Changed

- The projector speaks the language of the phones: the question on top, the answers as full tiles down to the edge, the solution in the same place. This holds for every question type, for the rankings, the recap, the podium and the end of all three game worlds.
- The waiting room has a white field with address, PIN and QR code in the middle and the names on both sides.
- Every answer stays on the projector, up to eight gaps with twelve words each and sixteen steps.
- Trophies are tiles with one mark each.
- One shape for everything: corners of 4 px, none at the edge of a screen, lines of 2 px, no shadows on controls.
- The toolbar of the teacher has fewer frames and one main action.
- Assignments look like the phone client.
- All game worlds end with the points that decide the ranking. Equal points share a place.

### Fixed

- "All places" works while the awards are on screen, and "Back" returns to the same card.
- A poor connection is recognisable in the toolbar without colour.
- The preview in the question editor shows the projector as it is in the game.

### Removed

- The landscape with mountain, lake and ship, and the drawings that belonged to it.

## [Release 10.3.1] — 2026-12-31

### Added

- **Phones:** Answer fields are plain at first sight. What you can tap is coloured, the place that is still empty carries a question mark, and one sentence says what to do.
- **Phones:** The button that waits names what is missing, for example "3 rows to go".
- **Proposals:** A question can be proposed step by step on a phone, for eleven question types, with a preview before sending.
- **Proposals:** Teachers can edit a proposal in the question editor before taking it over.

### Changed

- The remaining time is one bar that fills from left to right, on phones, on the projector and for the teacher. The timer rings are gone.
- The last five seconds stand out only when a question lasts longer than five seconds.
- Proposal review shows the list and the full question side by side. Teachers can keep one destination, approve or reject several proposals, and undo a decision. The submission link and QR code are in the page header.
- The [design manifesto](docs/design/MANIFEST.md) describes what Razzoozle looks like and why.

### Fixed

- The vote on how sure a team is follows time added or removed by the teacher.
- A short "0 s" no longer appears when the reading time starts.
- A proposal that was sent twice, for example after a lost connection, is stored once.

### Removed

- The former phone views, about 17,000 lines that nothing used any more.

### Migration

- Migration 032 keeps deleted proposals from coming back, and stores the time and the destination of a decision. Back up the database and finish running games first, as described in [migrations](docs/operations/migrations.md).

## [Release 10.3] — 2026-12-30

This release includes the work planned as 10.1 (phones), 10.2 (console) and 10.3 (question editor). They ship together.

### Added

- **Phones:** A live game joins by itself after the sixth PIN digit. Solo runs, practice and assignments use the same new screens as live games.
- **Phones:** Sound and vibration have separate switches during a game.
- **Phones:** Every round ends with a result of its own that shows the solution, also without an answer. At the end you see how many answers were right, and "My result" shows your place and your trophies.
- **Console:** New game options: two to four teams, a time limit that can be switched off, and sound on the projector for each game. Without a time limit you reveal each question yourself and speed does not count.
- **Console:** After a game you can play it again or open its result. A running game can be resumed, and the projector stays connected for the next game.
- **Console:** A result can be read by question or by person. One person's answers can be printed on a sheet.
- **Console:** A CSV import accepts several correct answers, and rows with mistakes can be corrected in the preview.
- **Editor:** "Preview" shows the current question on the projector and on a phone that you can play, also before saving.
- **Editor:** A formula help inserts fractions, roots and powers. Alt+F opens it from a text field.
- **Editor:** Several questions can be taken at once from the catalog or from another quiz, and time or points can be changed for many questions together.
- **Editor:** Files can be dragged or pasted onto the question. Large pictures are made smaller, and MP3, WAV and OGG files are accepted as sound.
- **Editor:** An estimate question has three levels of precision: exact, approximate and rough.

### Changed

- **Phones:** All views are new. Each question fills the screen with its answers, and pairs, gaps, word classes and order are solved step by step.
- **Phones:** Lobby, avatar, team choice, countdown, pause, removal, a full or closed room and error pages have clear screens with one next step.
- **Phones:** When the connection drops, the answer fields make way for a notice and a typed answer is kept.
- **Phones:** The Back button asks before you leave a game. Winner stickers and the shared result page have the new look.
- **Phones:** Trophies are separated into collected and still to earn. Their names now say what was done, for example "3 correct in a row".
- **Console:** The console has a calmer and wider layout. The options for the next game stand beside the quiz list and are remembered.
- **Console:** Lists share one style with a steady selection bar, and dialogs are roomier. Short messages appear at the bottom, above the action bar.
- **Console:** "Display" is now called "Projector", and teacher texts speak of students.
- **Console:** Results show names at once and can hide them. CSV files use a semicolon unless you choose a comma, and sharing states that the link shows all names.
- **Console:** "Design" is down to logo, main colour, sound and motion, with a preview of projector and phone. Further settings of an older design are kept.
- **Console:** Trophy thresholds are typed in seconds instead of milliseconds.
- **Editor:** The editor has three columns on large screens. On a phone the question list is a page of its own.
- **Editor:** A new question starts with the choice of its type. The types are grouped and described in plain words.
- **Editor:** Matching pairs stand in two columns, gaps are marked inside one sentence, and a picture question is built step by step.
- **Editor:** The editor says whether your work is saved. It offers drafts kept in the browser and asks what to do when the quiz was saved elsewhere.
- **Editor:** The question list can be used with the keyboard, and Alt with the arrow keys moves a question.
- Formulas are now shown wherever question and answer texts appear, including on phones and in results.

### Fixed

- **Phones:** A private game no longer gives away places in the game worlds, and a rejoin keeps the personal review.
- **Console:** A double start opens only one game.
- **Console:** Result sheets keep the solutions of missed and practice questions and show pictures for place questions.
- **Console:** The media search tells uploads apart by their full file name.
- **Console:** Keyboard focus returns to a sensible place after deleting or closing a dialog.
- **Console:** Trophy bonus points are rounded to whole numbers before they are saved.

### Removed

- The trophy "Perfect Round". Stored settings for it are ignored.
- The many colour, background, sound and animation controls in "Design", its theme templates, preview window and landscape switches.
- The test run from the question editor. "Preview" takes its place.
- The joke lines on error pages.

### Technical

- The server sends additional optional fields, for example about rounds, the final standings and the projector connection.
- A stored design keeps settings that the new "Design" page no longer shows.

### Migration

- **Reload manager windows that are still open after the update.**
- No new migration: the ledger ends with `031` like in 10.0.

## [Release 10.0] — 2026-12-30

### Added

- Razzoozle has a new look. Joining and the waiting room are night blue with a mountain lake at the bottom of the screen, questions and results stand on light daytime colours. Logo and icons are new. Purple and the drifting shapes are gone.
- In "Design" the landscape can be switched off separately for the projector and for phones.
- Before a game the host chooses what stands between two questions: the best five in large type, or the whole class.
- The teams have animal names in all six languages and in every game: Fox (red), Eagle (blue), Wolf (grey) and Beaver (brown).

### Changed

- Everything on the projector is made for the last row: questions, answers, clock, names and points are larger, also when the host screen is projected instead of a paired one. Pictures and boards use the free room.
- The waiting room fills from the QR code outwards. Nobody moves when others join, and names stay in one piece.
- Right and wrong can be told apart without colour: the right answer has a frame and a check, wrong ones lose their fill. Long lists of written answers show whole rows and say how many are missing.
- The podium and the overall standings use the whole screen. A class of 40 fits in up to three columns.
- One plain line above the ranking names at most three trophies of a round and counts the rest.
- In the game worlds climbers and fish carry readable names. The deep sea names the best five. In the flower battle the cards below the plants are the only standings, and the vote on a power-up ends eleven seconds after the result.
- Phones keep their layout and take the new colours. Generated avatars only have friendly faces, so a known face can look different once.
- Without a time limit there is no clock and there are no time buttons. The pause looks the same in every game.
- Own CSS from the Dev tab no longer reaches the PIN page and the sign-in.

### Fixed

- When the connection drops, the view stays in place under a short notice. Text that was already typed is kept.
- The flower battle and the pyramid no longer start with everyone on the same team.
- The console, the pairing page and shared results open even when the texts of the game are not loaded yet.
- On a weak network the join page and the game open as soon as the texts of one language have arrived. If they do not come, a button to try again appears and the page keeps trying.
- After an update a phone no longer gets the page of the previous version with missing scripts.
- If a view on the paired screen fails, the next one from the game appears normally.
- The menu of a quiz row opens on phones with older browsers.

### Removed

- The eyes, stars and bubbles in the background with their sliders for speed, strength and colour, and the coloured banners above the ranking.

### Technical

- Scenes set `data-scene` and `data-surface` on `<html>`. Text on state and team colours is chosen by contrast. Sizes and rules are in `design.md` and [Theming](docs/Theming.md).
- Dialogs have the sizes `s`, `m`, `l` and `xl` and fill the screen on phones from `m` on.
- Avatars load only when one is shown. The join page no longer loads the texts of the game.
- Formulas, a selectable slider precision and a volume setting are prepared, but have no controls yet.

### Migration

- **Reload manager windows that are still open after the update.** Until then they show the old console and the old design.
- No new migration: the ledger ends with `031` like in 9.3.
- The stored design needs no change. Old default colours give way to the new ones, colours somebody chose stay. The first save in "Design" writes the new colours into `theme.json`, so keep a copy of this file before the update. The way back to 9.3.1 was [rehearsed with both releases](docs/releases/rollback-rehearsal-10.0.md).

## [Release 9.3.1] — 2026-12-30

### Changed

- Matching and fill-in-the-blank questions show their options in a shuffled order. It differs per person and stays the same after a reconnect.
- A test run from the quiz editor starts without a name, does not count for the leaderboard and leads back to the editor.
- Ctrl+Z or Cmd+Z undoes moving, deleting and duplicating questions. In text fields it still undoes typing.
- In a game with automatic teams the phone names the assigned team and no longer offers a choice.

### Fixed

- Several wrong picture codes no longer lock a whole class that shares one network address. The lock now applies to one person and shows the remaining time.
- The console shows short messages again after a hosted game.
- A double click in the question list no longer moves the question, and a second click on a quiz no longer deselects it.
- The lists on "Play", "Quiz" and "Results" are up to date when you open them.
- The media search finds names with umlauts and several words.
- Deleting a template keeps the template dialog open, and the import preview shows question numbers from ten on in full.
- Dragging a target area in an image no longer selects the image.

## [Release 9.3] — 2026-12-28

### Added

- The map template is back with its own map of Europe and six places to find.
- The server brings the quiz templates along and places them at startup. Edited templates stay as they are, and deleted ones stay away.
- "Import" for quizzes first explains the format and offers a sample file. An unreadable file keeps the dialog open for another choice.

### Changed

- At the end of a flower battle the highest flower wins. Quiz points decide between teams on the same stage, and teams that are equal in both win together. The game still runs to the last question.
- The console settings for power-ups, acid rain and the sun-point threshold apply from the next flower battle. They were only stored before. The target level is gone from the console, because it had no effect.
- In auto mode the host sees in every view when the game continues by itself, also after the reveal and in the game worlds. The time comes from the server and stops during a pause.
- Joining loads about nine KiB less.

### Fixed

- Small projectors show long questions with up to twelve lines and all answers. The podium and the ranking say how many names are missing.
- A child who joins during a question sees the current number of players. A late reply to a replaced game PIN no longer opens the old room.
- In very low windows a child never confirms a slider value it cannot see.
- When a child continues on another device, its card stays in place in the lobby.
- Importing children again after a lost connection creates none twice, also after a server restart.
- A game whose quiz is deleted while it runs keeps its result.
- Unsaved logo drafts no longer pile up in the media storage. Older, incomplete designs work in games.
- `migrate` reads `DATABASE_URL_FILE` like the server, and `AI_KEY_ENCRYPTION_KEY_FILE` takes effect. With Docker Compose, users can store their own AI keys now, and one secret holds the database URL for both services. Setting a variable together with its `_FILE` variant is refused.

### Migration

- Migration `031` stores which children an import has already created. The way back to 9.2 or 9.1 is `db/rollback/031_down.sql`, to 8.x also `030_down.sql`. Both scripts refuse a ledger that does not end with their own migration. The guides for backup, update and return were [rehearsed on a disposable installation](docs/releases/rollback-rehearsal-9.3.md).

## [Release 9.2] — 2026-12-27

### Added

- A design chosen for a quiz applies to its games and solo runs, for the children, the host and the projector alike.
- The catalog shows the solution of each question and finds questions by it.
- The projector explains why quiz points decide a flower battle when no team reaches stage 10.

### Changed

- The question editor puts the cursor into a new field, or into an empty question after the type is chosen. A new matching pair takes over the choices of the last one.
- "Undo" in the editor appears only when something was lost. It never removes what was typed afterwards.
- Phones held sideways show the question beside the timer and all answers without scrolling. Long questions are no longer cut off.
- The projector keeps all four answers in view with long questions, shows the whole podium with four teams and up to 36 children in the overall ranking.
- The deep sea keeps the whole class in the picture, in the order of the points.
- The dialogs for deleting children say that their assignment attempts go as well.

### Fixed

- Ending a game early keeps the results of the rounds that were already scored. Awards and bonus rules survive a server restart.
- Children with very short or long names can join in class mode. Deactivated children no longer appear in the list.
- Two children with the same name keep their own points in the results.
- Maths answers exactly at the allowed tolerance count as correct. The typo mode also accepts one letter too many.
- The host keeps the controls after reloading the page, and a double click no longer skips a view. The answer counter follows children who join late.
- Practice and solo no longer overwrite each other. Reloading does not give more time, and open study solutions close when a game or an assignment starts.
- A lost connection while joining keeps the game PIN, the name and the emoji PIN.
- AI help keeps the right answers and no longer invents numbers. Imports report an ambiguous row instead of guessing.
- Two tabs with the same quiz or template no longer overwrite each other. The mouse wheel never changes a number.
- The media library names every use of a picture before it is deleted. A new logo replaces the old one only when it is saved.
- Deleting several items keeps the selection of those that could not be deleted.
- The host can resume a paused classic game from the pause view.

### Removed

- The map template, because its picture was missing.

## [Release 9.1] — 2026-12-26

### Added

- Children see in an assignment when the solutions become available. A new deadline and released solutions appear without another sign-in.
- Partly correct answers have their own line in the results of an assignment.

### Fixed

- A correct answer in extended time now scores. The points follow the time the class really had.
- An ended game no longer sends anything into the next waiting room.
- A child without a team who reconnects joins a team and counts for it.
- Removing a child from the waiting room works while the child is reconnecting.
- Votes in the flower battle and the remaining time of a paused leaderboard survive a server restart.

### Changed

- One spelling for colours and sizes in the web client. Nothing looks different.

## [Release 9] — 2026-12-26

### Added

- Teachers assign a quiz to a class with a deadline, a number of attempts and a choice about solutions. Children open a link or QR code, pick their name and enter their emoji PIN.
- Children see right or wrong after each question and the solutions after the deadline. They can stop, sign in again on another device and go on where they were. The best attempt counts.
- Results › Assignments shows who has submitted, every attempt and the share of right answers per question. Assignments can be changed, closed, reopened and deleted, and downloaded as a CSV file.
- A printable handout carries the title, class, deadline, link and QR code, but no names.

### Changed

- An assignment keeps the questions as they were when it was handed out. Later edits to the quiz do not reach it.
- Free solo, practice and study of a quiz are closed while an assignment for it is open. Owners and administrators keep access.
- A quiz with assignments can only be deleted after its assignments.

### Fixed

- Deleting classes, students or accounts at the same moment as a child's answer no longer ends in a database deadlock.
- An update no longer reloads the console while a dialog is open.

### Security

- Five wrong PINs pause a child's sign-in for one minute, ten for five minutes. The teacher can lift the pause. The rest of the class is never affected.
- Changing a PIN, leaving the class or deactivating a child ends its access at once. Names, PINs and access tokens never appear in logs.

### Migration

- Migration `030` adds the tables for attempts and access. The way back to 8.x is `db/rollback/030_down.sql`, see the [migration runbook](docs/operations/migrations.md).

## [Release 8.3] — 2026-12-26

### Added

- The question editor undoes deleting a question, changing its type and removing an answer, a pair or a blank.
- Saving an incomplete quiz lists every question that needs work. A click leads to the field.
- The quiz list offers four ways to start: from a template, import, with AI, or empty. It can be sorted by last edited.
- Imports show a preview with an editable title and name the lines that do not fit. German column names work, and tables saved by Excel keep their umlauts.
- Practice stands beside study on the solo start page and after a solo game.
- A round recap after every question can be switched on for classic games. It is off by default.
- A paired projector shows the names and figures of the children in the waiting room.

### Changed

- The question list shows text, type, time and solution of each question. Pictures, sound and video take one line until they are used.
- Every question type uses the same cards, rows and buttons. Time and points fit beside the question without scrolling on a laptop.
- The waiting room has two large, calm eyes behind the PIN. Figures arrive once and then stand still.
- Buttons, fields, dialogs, focus frames and type sizes follow one rule in the console, the game, solo, submissions and on the projector.
- AI help says at once when no provider is set up and leads to the settings.

### Fixed

- AI suggestions never overwrite a filled answer and only report success when something changed.
- The points card in solo no longer covers a long question on small phones.
- Several rare faults in live games, the console and submitted questions.

### Removed

- Ten components that were never connected.

## [Release 8.2] — 2026-12-26

### Changed

- The console navigation is calm: one neutral surface marks the current page, hovering only darkens the text. No violet glow, bar or ring.
- The final summary on phones and in solo lists partly right answers on their own instead of counting them as wrong.
- Sentence questions with two parts start in a random order. Before, they were always swapped and gave the answer away.
- The hint in the pyramid grows with the screen and no longer covers team names on the host.

### Fixed

- Changing the address of an older picture, video or sound in the editor no longer deletes it. Saving asks for the media type first.
- The PIN in the waiting room no longer gets smaller on wider screens.

### Removed

- Twelve shark pictures that were loaded by the deep sea but never shown.

### Security

- Changes to AI settings and keys and provider tests are logged with the account, never with the key. Provider tests are limited per account.
- Guessing assignment links is slowed down. New links are longer, existing links stay valid.
- The event catalogue of the developer mode needs a key.

## [Release 8.1] — 2026-12-26

### Fixed

- The host ranking shows whole rows and says how many players follow. Scrolling shows the rest.
- Solo questions no longer carry a pale strip over the last answers.

## [Release 8] — 2026-12-26

### Added

- Classes of 21 to 36 children stand in two calm columns beside the PIN and the QR code. Nobody covers anybody any more.
- Whole class lists can be added at once. Names that fail stay in the list for a second try.
- Children can open the study mode of public and shared quizzes. It closes by itself while an assignment is open or a game with this quiz is running.
- The game can be paused while a question is read out, and in all three worlds. Phones, host and projector show the pause.
- Partly right answers are named as such, on phones, in solo and in practice.
- A plus/minus button beside maths answers, because phone number pads have no minus key.

### Changed

- The projector is easier to read from the back: larger type in all worlds, larger awards, whole names and a three-step podium.
- Projector and host show the same award card and move on together.
- Console, question editor, solo, join and result pages were reworked: one button height, one wording, quieter lists, clearer empty states.
- The first question starts faster on old phones. The start bundle no longer contains the editor and the worlds.
- Won trophies have a coloured medal and a ring. Locked ones stay grey.
- The container image contains the server and nothing else, not even a shell.

### Fixed

- A server restart during a pause, a team vote or a pyramid wager keeps timers, votes and stakes.
- A display that reconnects after the reveal shows the solution again.
- Text typed beside an "add" button in the editor is no longer lost when saving.
- Exports without names no longer contain an ID that leads back to the names.
- Result tables and CSV files show whole blank sentences, pin positions, decimal averages and the right verdict for every question type.
- Sounds and confetti play once per question, also after a pause or a reconnect.
- Practice questions no longer count towards the solo leaderboard.

### Security

- A private quiz can only be started or assigned by its owner or an administrator.
- Phones no longer receive the stored order of sequencing questions before the reveal.
- A login that is under way does not survive a password reset.
- Error responses contain no database details. Submissions are limited per client and in total.

## [Release 7] — 2026-12-25

### Changed

- Ranking and podium on the projector show whole rows and say how many players follow. Teams move beside the players when space is short.
- Awards explain their numbers. A tie no longer singles out one player.
- The theme preview uses the same parts as the game. The host view background setting now applies to the host stage.

### Fixed

- Solo, practice and assignment pages no longer shift after an answer, and muted answers stay readable in every theme.

## [Release 6] — 2026-12-25

### Fixed

- Confetti on the podium is visible again and fills the screen.
- The join address in the waiting room no longer breaks in the middle of a word.

## [Release 5] — 2026-12-25

### Fixed

- A read-only host tab shows only the game it switched to. The slider hint says when no selectable answer matches the target.
- A downward swipe during a question does not reload the page on Android phones.

### Technical

- The GitHub container checks pin action releases that exist, and one test no longer depends on the number of processor cores.

## [Release 4] — 2026-12-25

### Changed

- The waiting room shows up to 20 players around the logo, PIN and QR code without covering them. Short screens switch to a scrolling grid with full names.
- The projector pairing page fits a laptop screen. The question counter appears with the first question instead of in the waiting room.
- A slider whose answer lies between two steps can be saved. The editor shows a hint with the nearest step.

### Fixed

- Android phones with Chrome 100 show focus rings, shadows and even digits again, and a swipe on the question or the answers scrolls the page. Tested in a real Chromium 100 and an older WebKit.
- A tab that hosts one game keeps it when another tab already controls the game it tries to open.
- A slow sign-in no longer holds up hosts and displays of other accounts. Quizzes with an unusual stored format no longer hide the quiz list or the media library.
- The media picker offers a retry when the list does not arrive.

### Technical

- Lint and script tests block a merge again. The 421 open lint errors are resolved.

## [Release 3] — 2026-12-25

### Added

- Three visual live modes (`pyramidClimb`, `deepSeaEscape`, `flowerBattle`) alongside classic play. The all-types fixture now covers 17 question types, and all six locales include the `experience_hud` namespace.

### Changed

- The quiz entry, teacher sign-in and waiting room show the new logo. The join screen keeps PIN entry, player selection and keyboard focus clear, including when joining a class with an emoji PIN.
- Live answer fields are easier to read and tap on small screens and easier to see on a projector. Players see confirmation when the server accepts their answer.
- The quiz editor fits smaller screens, shows validation errors at the fields that need attention, and can recover older drafts.
- Teachers can return to a waiting room after leaving it. Players can reconnect after a network interruption in the same tab.

### Fixed

- After an incorrect solo answer, the solution appears when the player has access to it. Graded assignments keep the solution hidden.
- After a restart, the server can reopen an interrupted question from a usable checkpoint. Answers already in that checkpoint count once, and players who still need to answer get time to reconnect.

### Technical

- The web build targets Chrome 100 and iOS 16.0. Joining no longer loads the animated stage renderer. The stage can lower its rendering quality on slower devices.
- Media and fonts stream with cache validation. Recovery handles failed page and translation loads, and assignment PIN checks have a separate per-client budget.

### Migration

- Migrations `023`–`029` add experience-mode configuration, organizations, quiz visibility, hashed solo session tokens, legacy organization repair, and persistent catalog add requests. See the [migration runbook](docs/operations/migrations.md) for the embedded `razzoozle-server migrate` command and the backup and ledger checks for existing databases.

## [3.0.0] — 2026-07-23

**Breaking: Rust-only deployment.** The Node.js backend and dual-stack Docker
compose files have been removed; the Rust server with `axum` + `socketioxide` is
now the sole backend. Deployment is simplified to a single Rust-based `docker
build` workflow. 🔥 Manager console redesigned with unified row-system layout
across 9 tabs. Consistent game UI (presenter, player, display). Class mode
with server-enforced join and emoji PINs. Full i18n parity (6 languages, 8
namespaces). The e2e fixture covers 9 question types.

### Added

- **Manager console redesign** — unified row-system (`ListRow` component) across
  all 9 config tabs (users, quizzes, classes, students, results, themes,
  settings, achievements, plugins). Multi-select checkboxes now live *inside*
  the row, with compact checkmark/selection state. Shared `SelectAllControl`
  component replaces duplicated select-all logic.
- **Bulk actions & management** — unified toolbar for bulk delete, activate,
  deactivate, and assign operations across tabs (users, classes, students,
  results). Confirmation dialogs prevent accidental data loss. Localized bulk
  vocabulary (de/en/es/fr/it/zh).
- **Game UI consistency wave** — new `GameAudience` socket contract, unified
  spacing tokens, shared motion foundations. `QuestionStage`, `GameHud`,
  `AnswerRevealPanel`, and `RecapPanel` redesigned for visual/interactive parity
  across presenter, player, and audience display. Auto-advance countdown moved to
  bottom-center for all question types.
- **Class mode & class-based gameplay** — classes and students management UI
  with status badges, filters, and bulk operations. Server-side enforcement of
  class-only join (players must hold a valid class pin). Emoji PIN system for
  secure, memorable student access. Inactive class guards prevent game startup.
- **Achievement visibility contracts** — achievements and award badges now
  respect gameplay-context conditions (e.g., hidden until player meets reveal
  thresholds, only shown post-game recap).
- **i18n completeness** — all 8 namespaces (`common`, `display`, `errors`,
  `game`, `manager`, `quizz`, `results`, `submit`) present across
  `de/en/es/fr/it/zh`.
- **Design tokens manifest** — centralized `design.tokens.json` for Figma sync
  and design system governance.

### Changed

- **Game recap sequence** — fixed phase transitions; recap completion now
  properly gates the advance button to avoid race conditions in auto-advance
  mode. Answer reveal patterns unified across all question types.
- **Podium and awards** — single-winner layout with optional auto-celebration
  mode; award card logic consolidated. Labeled points display. Safe celebration
  layers prevent button-click interference.
- **Presenter leaderboard scaling** — responsive scaling for beamer projection
  and kiosk displays.
- **Game-lobby improvements** — prioritized avatar picker composition (picker
  deferred until opened). Compact wait-state layout for mobile views.

### Fixed

- **Wortarten rendering** — define game foreground color inside radix portals to
  prevent CSS cascade issues (P0 white-on-white text).
- **Recap advance timing** — recap-aware helpers prevent hidden next-button
  clicks during phase transitions.
- **E2E latency budgets** — remote test runs now allow 120 s for race conditions.
- **Node 22 compatibility** — fixed `json` import attribute syntax in e2e suite.

### Security

- **Admin account protection** — admin users cannot delete or deactivate their
  own account; guards enforced both on UI and server-side to prevent accidental
  lockout.
- **Rate-limiting on bulk operations** — protect manager endpoints from abuse
  when performing bulk delete, activate, deactivate, or assign operations.
- **Inactive student login guards** — prevent login attempts using credentials
  for deactivated student accounts.

### Removed

- **Removed Node.js backend and dual-stack Docker support** — `compose.node.yml`,
  `compose.rust.yml`, root-level `Dockerfile`, and `docker/supervisord.conf`
  deleted. Deployment now requires only `rust/Dockerfile` and standard
  `docker build` + `docker run`. Self-hosters relying on Node.js backend must
  migrate to the Rust backend.

### Tests

- **e2e all-types fixture & flow** — `e2e/fixtures/all-types-quiz.json` covers
  `choice`, `boolean`, `slider`, `poll`, `multiple-select`, `type-answer`,
  `sentence-builder`, `mathematik`, and `wortarten`.
- **Manager checkbox regression suite** — checkbox-in-ListRow selection and
  SelectAllControl unit tests added to prevent future multi-select breakage.
- **Podium and recap fixtures** — score-cap margin verification, single-winner
  layout, award card state transitions.

### i18n

- Full locale key coverage: 6 languages × 8 namespaces. Added bulk-action
  vocabulary (bulk.selectedOfTotal, bulk actions toast messages), game-UI keys
  (countdown, recap, podium, achievement reveal), and manager-console keys
  (class assignment, student status, results deletion).

### Migration

- **Database schema updates (22 migrations)** — the `v3.0.0` tag includes
  `001`–`022` under `db/migrations/`, covering core tables (`001`), Node parity,
  recap, solo results, blobs and users (`002–009`), and modes, classes, roles,
  student PINs, labels, sessions and active flags (`010–022`).

### Rollback

- **Database rollback to 2.0.0 state** — The embedded migrator only applies
  migrations forward and ships no down migrations. Do not reverse the schema by
  hand: that leaves the schema and the `_sqlx_migrations` ledger out of step.
  Restore the backup taken before the upgrade into a new, empty database, which
  brings schema and ledger back together, and point the previous release at it.
  Data written after that backup is not in it. See
  [Restore from Backup](docs/operations/migrations.md#restore-from-backup).

## [2.0.0] — 2026-07-09

**The 2.0 milestone.** The Rust backend reaches full gameplay parity and the
repository is streamlined so anyone can self-host it without development ballast.

### Added

- **Rust backend at parity** — every one of the 82 client→server socket events
  (gameplay, scoring, manager, player, display, media/AI, achievements, recap) is
  handled by the Rust `axum` + `socketioxide` server alongside the Node.js server.
  Both speak the same protocol over one shared Postgres database.
- **Two self-contained Docker Compose stacks** — `compose.node.yml` and
  `compose.rust.yml`, each bringing its own Postgres and running independently
  (distinct project names, ports and volumes) so both backends can run side by
  side for parity testing. Modern spec: build blocks, healthchecks, named volumes,
  `${VAR:-default}` env, and one-time schema apply via Postgres
  `docker-entrypoint-initdb.d`. nginx proxies `/_rust/*` to the Rust service.

### Changed

- **Slim, honest README** (6 languages) — trimmed to a one-line pitch, a
  quickstart, a focused feature list and a single truthful backend-parity
  statement; Rust internals moved to `rust/README.md`.
- **Node is the default backend for a bare `docker build`** so the standalone
  image works without an external reverse proxy; the compose files set the
  backend explicitly.
- The Rust image no longer bundles the git-ignored `config/quizz`, so a fresh
  clone builds with no host-only runtime data.

### Removed

- **Development ballast** (~55 files) — Rust-port spikes, host-specific
  ops/deploy scripts and systemd units, one-time file→Postgres migration scripts,
  an internal ADR, and the stale v1.1 release notes.
- **Brand backgrounds + theme presets** from `branding/` (the logos are kept);
  the app seeds a neutral default when they are absent.
- The obsolete single-image `compose.yml` and the separate
  `docker-compose.postgres.yml`, replaced by the two stacks above.

## [1.2.0] — 2026-06-19

Code-health, security and accessibility release, plus a new manager addon
system. Full audit and recommendation ledger in `docs/health-audit/`.

### Added

- **Manager addon system** — upload, enable, and configure JavaScript addons
  from the manager console (own tab, capability badges, persisted config). Ships
  a copy-paste starter skeleton (`examples/plugins/starter/`) with an authoring
  contract (`ADDON-SKELETON.md`).

### Security

- **Hardened the unauthenticated surface** — per-game player cap and active-game
  cap, a quiz-existence check plus an entry cap on solo-score submission, a
  server-wide rate limit on the public solo endpoints, and a brute-force throttle
  on manager authentication. All limits are tunable named constants.

### Changed

- **Accessibility** — labelled answer sliders and text inputs with value
  announcements, AA-contrast placeholders, a labelled lobby pair-code input,
  reduced-motion-gated leaderboard animation, and focus-trapped modals.
- **Performance** — the ~1.9 MB avatar (DiceBear) bundle is now lazy-loaded off
  the universal join path (initials fallback until the picker is opened).
- **i18n** — locale parity across en/de/es/fr/it/zh and a localized share title.
- **Tooling** — lint driven to zero (oxlint), a CI lint step added, `oxlint`
  pinned, and assorted de-duplication / extraction refactors.

### Fixed

- Solo-score endpoint returned `500` instead of `404` for an unknown quiz id.

### Tests

- Suite now at **592 automated tests**, with new coverage for the security
  guards (zip-slip / rate-limit / caps) and previously untested critical paths
  (solo endpoints, team standings, theme + achievement persistence).


## [1.0.0] — 2026-06-15

First public Razzoozle release — [github.com/joehomeskillet/Razzoozle](https://github.com/joehomeskillet/Razzoozle).

### Added

- **Kahoot-faithful game screens** — answer tiles with shape icons
  (triangle / diamond / circle / square), a circular countdown timer and an
  answers-received counter, on the presenter, player phone and desktop.
- Own npm scope `@razzoozle/*`, EN/DE/中文 README, renamed container, v1.0.0.

### Changed

- More spacing between manager-config nav items and Design-tab sections.
- Razzoozle branding throughout (no upstream logo flash on load).

## [Lobby + mobile bugfixes] — 2026-06-13

Three field-reported bugs, fixed and verified end-to-end (unit tests +
Playwright against a production container). See
`docs/bugfixes/2026-06-13-lobby-mobile-slider.md` for root-cause analysis and
Gitea issues #1–#3.

### Fixed

- **Lobby no longer kicks players on a transient disconnect (#1).** A brief
  network blip while *waiting* in the lobby (mobile wifi↔LTE switch, tab
  backgrounding, screen lock) used to remove the player immediately — on
  reconnect they were "not found" and bounced to the join screen. The lobby now
  graces a dropped player exactly like an in-progress game: the player is kept
  and `PLAYER.RECONNECT` recovers the session. A genuinely-gone player is cleared
  after a 45 s grace window so the host roster doesn't accumulate ghosts. An
  intentional in-app leave still removes immediately. Covered by 5 new socket
  tests; proven live (offline→online keeps the player in the game).
- **Small/old phones: all answers reachable, page scrolls (#2).** On short
  viewports two of the four answer tiles (or the slider's submit button) were cut
  off below the fold with no way to scroll. The player content area is now a
  proper scroll region (`min-h-0` + `overflow-y-auto`) and the question/media
  block no longer greedily claims the full height, so over-tall content is
  reachable instead of clipped. Tile padding is phone-first (`py-3 sm:py-5
  lg:py-10`); desktop/beamer layout is unchanged.
- **Slider renders in every browser (#3).** The range control used
  `appearance-none` without vendor pseudo-element styling, so the thumb was
  invisible/undraggable on Safari/iOS and older Android WebViews. Added explicit
  `::-webkit-slider-runnable-track` / `::-webkit-slider-thumb` (with thumb
  centering) and `::-moz-range-track` / `::-moz-range-thumb` rules under a
  dedicated `.quiz-range` class; the thumb uses the runtime theme accent.

## [Optimize pass] — 2026-06-06

An 8-wave hardening and optimization pass across the `common` / `socket` / `web`
pnpm monorepo. Headline results: TypeScript went **RED → GREEN** in all three
packages, the test suite grew **21 → 125** tests, oxlint findings dropped
**258 → ~110**, the player's initial payload shrank **~3.8 MB → ~1.1 MB**, and
the server was **load-proven at 600 concurrent players** (< 10% socket CPU) with
**crash-recovery verified by `kill -9`**.

### Added

- **Crash recovery.** The socket server now snapshots live game state and
  restores it on restart, so a hard crash (verified with `kill -9`) no longer
  loses an in-progress game.
- **Health & lifecycle.** Added a `/healthz` endpoint, graceful shutdown
  handling, and a Docker `HEALTHCHECK` so the container reports real readiness.
- **PWA.** Integrated `vite-plugin-pwa` with an event-safe service worker
  (registration is gated so it never disrupts a running quiz), plus matching
  nginx cache rules for the service worker.
- **Display robustness.** Host (manager) reconnects no longer kill the lobby —
  a grace window keeps the game alive across a brief manager blip.
- **Accessibility.** Keyboard drag-and-drop for ordering questions, a QR-code
  `title`, a player disconnect banner, a kick-confirmation step, and an
  accessible `ResultModal` dialog.

### Changed

- **Branding.** The themed `appTitle` now renders above the
  login screen in place of the default Razzia logo.
- **Display / beamer mode.** `/display` hides the manager-only controls so the
  beamer view is clean for the audience; the fullscreen button on the beamer was
  restored.
- **Kiosk legibility.** Question and answer text scale up for 4K beamer
  projection while staying phone-safe via `lg:` breakpoints.
- **Architecture.** Single-sourced shared types and constants in `common`,
  killed duplicate `DISPLAY` socket keys (a TS2717 build-breaker), broke the
  `answerColor` allocation cycle, centralized `DEFAULT_MANAGER_PASSWORD`, and
  added `Answer.clientId` plumbing. Input validation was hardened with Zod.
- **Motion.** Introduced a shared motion + scrim foundation for consistent,
  reduced-motion-aware transitions.
- **Copy.** Corrected the English "Quizz" → "Quiz".

### Fixed

- **`ResultModal` crash.** Resolved a runtime crash from nesting a
  `react-alert-dialog` `DialogTitle` inside a `react-dialog`.
- **Scoring.** Slider answers outside the configured tolerance no longer earn
  partial credit.
- **PWA deploys.** Switched the HTML shell to a `NetworkFirst` strategy so a new
  deploy lands after a single reload instead of a stale-cache wait.

### Performance

- **Initial payload ~3.8 MB → ~1.1 MB**, driven by converting `background.png`
  to WebP (2.7 MB → 91 KB) and by code-splitting.
- **Code-splitting.** Route-level splitting via TanStack Router's
  `autoCodeSplitting`, plus a separated vendor chunk.
- **Load.** Proven stable at **600 concurrent players** at under 10% socket CPU.
- Serving stack supports HTTP/3 (via Caddy) and PWA caching.

### Security

- **Path traversal fixed.** Client-supplied ids are no longer used directly to
  build file paths.
- **Dependency bump.** Pinned `ws` to `^8.20.1` via a pnpm override to address
  [GHSA-58qx-3vcg-4xpx](https://github.com/advisories/GHSA-58qx-3vcg-4xpx).

### Tests

- Added **94 new Vitest tests** in the socket package covering display pairing,
  scoring, timers, the player↔manager lifecycle, config, the client registry,
  and game lifecycle.
- Overall suite grew **21 → 125** tests; a root `test` / `verify` gate
  (`types` + oxlint + tests) now runs across all packages.
- TypeScript compiles clean (**RED → GREEN**) in `common`, `socket`, and `web`;
  oxlint findings reduced **258 → ~110** (Prettier + oxlint `--fix` sweep, with
  a test-file override).

### i18n

- Localized all previously hardcoded German strings — `ConfigTheme`,
  `QuestionEditorType`, `ResultModal`, and host-facing strings — adding
  **68 keys** across **de / en / es / fr / it**.
