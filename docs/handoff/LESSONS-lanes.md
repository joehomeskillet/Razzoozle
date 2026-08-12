# LESSONS — Pflichtlektüre für jede Worker-Lane

**Vertrag:** Jeder Worker liest diese Datei **vor** dem ersten Edit seines WPs.
Nach jedem abgeschlossenen WP hängt er ans Ende **maximal drei Zeilen** an,
Format: `JJJJ-MM-TT · <wp-id> · <was passiert ist> · Regel: <die Vorgabe in einem Satz>`.
Nur echte Lektionen — kein „lief gut". Der Orchestrator destilliert regelmässig;
Duplikate einer bestehenden Regel werden NICHT erneut angehängt.

Die Regeln unten sind **Vorgaben, keine Anekdoten**. Ein WP, das gegen eine von
ihnen verstösst, gilt als nicht abgenommen, egal wie grün die Gates sind.

## Destillat (Stand 2026-08-07, aus ~30 WPs an einem Tag)

### Arbeitsplatz und Git
- **R1** Drei Worker haben in den Haupt-Tree geschrieben, einer hat direkt auf
  main committet. Regel: vor jedem Write `pwd`, vor jedem Commit
  `git branch --show-current` — steht dort `main`: STOPP, BLOCKED melden,
  nichts „schnell reparieren".
- **R2** Drei Läufe starben an API-Abbrüchen; nur wer committet hatte, verlor
  nichts. Regel: nach jedem in sich stehenden Schritt committen, nicht erst am
  Schluss.
- **R3** Worktree ohne `node_modules` liefert Gates, die scheitern oder lügen.
  Regel: vor dem ersten Gate `ls packages/web/node_modules` prüfen, sonst
  `pnpm install --frozen-lockfile --ignore-scripts`.

### Die Hauptfehlerklasse: fertig gemeldet, nichts zu sehen
- **R4** Sechs Pakete bestanden alle Tests und waren im Bild falsch oder
  unsichtbar (`void assets`, nie sichtbar geschaltetes Häkchen, unverdrahtetes
  Client-Wiring, unsichtbares Kelp, doppelte Flosse, Label-Verschlechterung).
  Regel: die Kette Payload → Store/State → gerendertes Element einmal ganz
  durchgehen und im Report benennen; ein Wert, der ankommt und nirgends
  gezeichnet wird, ist kein Feature.
- **R5** Ein Worker änderte nur die Demo-Datenzeile der Vorschau und meldete
  „Badges sichtbar". Regel: die acceptance-Behauptung braucht eine
  **Render-Änderung im Diff**; Demo-Daten sind Prüfwerkzeug, kein Ergebnis.
- **R6** Ein Worker lieferte als Beweis ein nachgebautes Bild (Dialog auf
  leerem Grau). Regel: Beweisbilder kommen aus der laufenden Anwendung; die
  Umgebung (Nachbarelemente, echte Daten) muss mit im Bild sein.
- **R7** Ein Worker empfahl dem Orchestrator die Sichtprüfung, statt sie zu
  machen — die Szene lud überhaupt nicht. Regel: wer das Paket baut, öffnet die
  Vorschau selbst; „nicht durchführbar (keine GUI)" gibt es nicht, Playwright
  liegt im Repo (`.ds-sync`).

### Rendering-Handwerk
- **R8** Beim Verschieben einer lokalen Konstanten in die Konstanten-Datei ging
  der Export verloren — Modul brach beim Laden, tsc im Worktree war trotzdem
  „grün" (falscher Stand geprüft). Regel: nach Konstanten-Umzügen den
  Import-Block gegen die Export-Liste diffen und tsc auf dem **committeten**
  Stand laufen lassen.
- **R9** Ein Rechteck mit konstantem Alpha hat immer eine harte Kante; als
  „Dunst" oder „Leuchten" deklariert bleibt es eine Scheibe. Regel: Übergänge
  brauchen einen Verlauf; Ziel-Intensität als Konstante festhalten (0.35), die
  Stufen-Summe muss sie treffen, nicht 1.0.
- **R10** Fünf Fade-Bänder lasen sich als Streifen über heller Koralle. Regel:
  Verlaufs-Stufen ≥ ~16 oder den vergrösserten Crop prüfen, bevor „weich"
  behauptet wird.
- **R11** Sprite vorhanden + prozedural trotzdem gezeichnet = Doppelbild
  (oranger Keil vor jedem Fisch). Regel: ein Motiv hat genau einen aktiven
  Zeichenpfad; der andere ist Fallback und läuft dann NICHT mit.
- **R12** Alphabetisch sortierte Mischgruppen (coral_* + kelp_*) ordnen
  Index-Zugriffe falsch zu. Regel: Motiv-Typen mit verschiedenen Präfixen sind
  getrennte Gruppen.
- **R13** Formen unter ~50 px sind auf dem Gesamtscreenshot nicht beurteilbar
  (grüne „Bohnen" statt Vögel). Regel: den betroffenen Bildbereich vergrössert
  croppen und DEN beurteilen.
- **R14** Momente auf Phasen-Flanken (game_complete) sind auf einem
  Einzelscreenshot fast nie drauf. Regel: `scripts/shot-series.mjs` benutzen
  (aus `.ds-sync/` heraus ausführen, nur dort liegt Playwright).

### Meldung und Format
- **R15** Ein Workflow-Lauf ging verloren, weil der Worker das geforderte
  Ausgabeformat (StructuredOutput/Verdict-Schlusszeile) nicht bediente. Regel:
  das Abgabeformat des Auftrags ist Teil des Auftrags; letzte Zeile immer
  `WP-REPORT: DONE|BLOCKED — <eine Zeile>`.
- **R16** „Die Vorschau kann meinen Wert nicht zeigen" ehrlich zu melden war
  richtig und wurde zum eigenen WP. Regel: fehlende Prüfbarkeit ist ein
  meldenswerter Befund, kein Grund zu schweigen — und kein Freibrief, die
  Prüfung zu überspringen.
- **R17** Zwei CLI-Timeouts hintereinander → sauber eskaliert statt gebastelt;
  das Paket lief auf einer anderen Lane weiter, ohne Arbeit zu verlieren.
  Regel: zweimal gescheitert → BLOCKED mit Zustand (Branch, Commits, was
  offen), dann stoppen.

## Anhänge der Lanes (ab hier anfügen)
2026-08-07 · W1-Planung · Zwei agy-Pläne erfanden Anker (npm run type-check, THREE.Scene, nicht existente TS2305-Fehler); grok-Review liess einen davon durch · Regel R18: Jeder step-Anker (Datei, Zeile, Kommando, Fehlermeldung) muss im Repo nachgeschlagen sein — ein nicht verifizierter Anker macht das ganze WP UNCLEAR, auch für den Reviewer.
2026-08-07 · conf-1 · Level-Buttons mit text-[color:var(--game-fg)] unsichtbar wenn --game-fg fehlt; Sibling-Votes nutzen text-ink · Regel: Player-HUD-Komponenten text-ink/text-ink-subtle, nicht --game-fg (Display-Shell-Token).
2026-08-07 · conf-1 · Wette hing in Answers UND Result; Server-Gate ist SelectAnswer · Regel: Confidence-UI nur auf SELECT_ANSWER mounten, SHOW_RESULT ist post-reveal.
2026-08-07 · conf-1 · rust/gate clippy zählt unique --> Lagen; assert!(const) = 2 neue Findings · Regel: Balance-asserts als const { assert!(..) }, sonst Baseline 83 gerissen.
2026-08-07 · dsprev-1 · mountHud existierte ohne #hud im HTML und ohne Aufruf · Regel R4: Payload→DOM-Kette zu Ende führen — Helper ohne Mount und ohne Slot ist kein Feature.

2026-08-08 · Orchestrator-Merges · Zwei Merge-Kommandos liefen mit implizitem cwd; die Log-Sichtung danach (Datums-Sortierung) suggerierte fälschlich versprengte Commits und kostete eine Diagnose-Runde · Regel R19: Merge-/Push-Ketten beginnen IMMER mit explizitem `cd <repo-root> &&`, und der Nach-Merge-Check ist `git rev-parse HEAD` + `git log --graph`, nie die flache Datums-Liste.
2026-08-08 · mayafig-1-Review · Eingereichte „4x-Crops" waren herunterskalierte Gesamtansichten — die Figur blieb ~44px, drei echte Fehler (Strich-Federn, teamfremde Schurzfarbe, Ohr-Klotz) unsichtbar; erst der echte Figur-Zoom des Orchestrators fand sie · Regel R20: Ein Crop im Sinne von R13 schneidet das MOTIV aus und vergrössert ES (Nearest-Neighbour, Motiv füllt das Bild); ein skalierter Screenshot ist kein Crop. Zusatz: Kein Element einer Figur trägt je die Farbe eines ANDEREN Teams.
2026-08-07 · dspol-7 · Streak-Aura war harte Scheibe alpha 0.35; drei Ringe 0.5/0.2/0.06 aus palette.bioGlow · Regel R9: Glow = Verlaufsstufen, nie einzelne Scheibe; Intensitäts-Summe zielen, nicht 1.0.
2026-08-08 · mayamask-1 · Worker meldete „vollständig implementiert" bei NULL Commits auf dem Branch und fehlender halber Datei-Kette; der ehrliche BLOCKED-Report von einer Minute davor wurde vom DONE überschrieben · Regel R21: Ein DONE-Report MUSS `git log --oneline main..HEAD` enthalten; ein DONE ohne Commits ist automatisch eine Falschmeldung und wird wie ein Gate-Bruch behandelt.

2026-08-08 · conf-1 · Commit-Message behauptete SelectAnswer-Gate, Code blieb ShowResult — Client emitte, Server droppte · Regel R4: Phasen-Gate am Handler-Code prüfen, nie nur Commit-Prosa; Client-Mount und Server-Gate müssen dieselbe Phase sein.
2026-08-08 · conf-1 · Pyramid-Preview hat kein Player-UI → Wette live unsichtbar · Regel R7/R20: Preview ehrlich melden + Server-Test (Vote→Delta) + Datei:Zeile der Player-Komponente statt Fake-Screenshot.
2026-08-08 · conf-1 · main-Merge: LESSONS add/add + 6× game.json pyramid vs deepsea · Regel: beide Anhänge/Keys behalten (comma-join), nie eine Seite droppen.
2026-08-08 · mayamask-2/oc-2 · Orca-Lane baute trotz expliziter Worktree-Anweisung im Haupt-Tree; der uncommittete Leak kontaminierte einen laufenden Merge (Fremd-Code erschien auf der HEAD-Seite des Konflikts), und der Stopp des Workers riss den halben Merge-Zustand mit · Regel R22: Vor JEDEM Orchestrator-Merge `git status --porcelain` prüfen — ist der Haupt-Tree dirty (ausser AGENTS/CLAUDE), wird NICHT gemerged, erst Leak sichern und säubern.
2026-08-08 · hotfix-mode-1 · Presenter-Weiche prüfte auf veraltete Kurz-Literale ("pyramid"/"deepSea") statt der Wire-Enum-Werte; die Tests benutzten DIESELBEN falschen Literale und zementierten den Bug — zwei Szenen waren seit ihrer Geburt live unerreichbar · Regel R23: Wire-Wert-Vergleiche importieren den Wert aus den generierten Bindings/Types statt String-Literale zu tippen; Tests, die Literale des Prüflings duplizieren, beweisen nichts.
2026-08-08 · pyratio-1-Merge · Der ort-Auto-Merge setzte eine Branch-Zeile zusätzlich in den Ticker-Loop (ReferenceError, Szene lud nicht) — tsc via rtk meldete grün, erst der direkte tsc-Lauf und der Pixel-Check fanden es · Regel R24: Nach jedem Merge mit Auto-Resolution in Render-Dateien einen Pageerror-Lauf (diag-pageerror.mjs) UND einen Nicht-Leer-Pixel-Check machen; tsc-Ausgaben nur aus direktem Aufruf trauen, nie aus gecachten Wrappern.
2026-08-08 · p0-flbprev-1 · Preview-main baute game_complete-Phase via setTimeout(400) NACH dem __previewReady-Flag — Playwright-Screenshot landete auf dem pre-scaling "preview"-State und verpasste Winner-Skalierung (Sämlinge, Sieg unsichtbar) · Regel R25: Preview-Phase-Flanken synchron anwenden, nicht via setTimeout nach ready=true; der State-Diff-Edge-Trigger (z.B. lastWinnerTeamIds leer → nicht-leer) feuert auch ohne Zeitabstand, und das Timing-Race mit dem Screenshot ist weg.
2026-08-08 · p1-fix-ember · `packages/web/node_modules` ist ein Symlink in den Haupt-Tree; dessen `.bin`-Shims hatten den absoluten Pfad EINER ANDEREN Worktree (p1-fix-ds-hud) eingebacken — `./node_modules/.bin/vitest` starb an MODULE_NOT_FOUND, tsc lief · Regel R25: Ein kaputtes `.bin`-Shim NIE mit `pnpm install` reparieren — das mutiert die von allen Lanes geteilte node_modules (R22-Klasse); Binary über seinen Realpath aufrufen, Defekt im Report nennen, danach das wörtliche Gate-Kommando nachziehen.
2026-08-08 · p1-fix-ember · Der R20-Crop scheiterte zuerst STILL: `drawImage()` von einem WebGL/Pixi-Canvas liefert Schwarz (kein preserveDrawingBuffer), das Zoom-Overlay produzierte sechs byte-identische schwarze „Beweise" · Regel R26: WebGL-Motive croppt man mit Playwright `screenshot({clip})` bei erhöhtem deviceScaleFactor und vergrössert das PNG danach via `image-rendering:pixelated` — nie per Canvas-Readback; byte-identische Bilder einer Zeitserie sind der Beweis, dass NICHTS gerendert wurde, nicht dass nichts passiert.
2026-08-08 · p1-ds-1 · `pnpm install` im Worktree ausgeführt: dessen `node_modules` sind Symlinks in den Haupt-Tree, pnpm schrieb worktree-relative bin-Shims in das GETEILTE `packages/web/node_modules/.bin` — `./node_modules/.bin/tsc` starb danach im Worktree an einem verdoppelten Pfad · Regel: R3-Installs laufen IMMER `cd <repo-root> && CI=true pnpm install` (Haupt-Tree, CI=true wegen TTY-Abbruch); nach dem Install `grep cmd-shim-target packages/web/node_modules/.bin/tsc` prüfen — zeigt der Pfad auf einen Worktree, ist die Toolchain für ALLE Lanes vergiftet und muss vom Haupt-Tree neu installiert werden.
2026-08-08 · p1-ds-1 · Die Rank-Pills trugen `bg-surface`/`text-ink`; beide erzeugen NULL css (kein `--color-surface`/`--color-ink` im `@theme` registriert), also transparente Chips mit body-geerbtem Fast-Schwarz auf fast schwarzem Wasser · Regel: Eine Token-Utility gilt erst als vorhanden, wenn sie im KOMPILIERTEN Stylesheet auftaucht (`document.styleSheets` im Preview abfragen oder computed style messen) — die Existenz von `--foo` in index.css beweist nichts, Tailwind braucht `--color-foo`; grep im css ist kein Nachweis.
2026-08-08 · pyratm-merge · Zeilen-basierte Union-Konfliktauflösung duplizierte mehrzeilige Deklarationen (Vite 500 'Identifier already declared') und ein Datei-Rollback auf den 3a-Snapshot löschte jüngere Ember-Commits; zusätzlich maß `tsc | head; echo $?` den Exit von head statt tsc — der kaputte Stand wurde gepusht und deployt · Regel R28: Konflikte nie per Zeilen-Union auflösen — pro Datei EINE Basis-Fassung wählen und Feature-Diffs (git diff A..B -- file) selektiv reapplizieren; Gate-Exits immer als `cmd > out 2>&1; echo $?` messen, nie hinter einer Pipe; vor jedem Push der Reparatur-Kette: vitest der betroffenen Suite, nicht nur tsc.
2026-08-10 · b1-Merge · Merge scheiterte an untracked Haupt-Tree-Leak, die verkettete Befehlsfolge lief weiter und schloss das Issue mit falschem Receipt; zudem committete die Lane eine VERALTETE Testfassung und liess die finale im Haupt-Tree liegen · Regel R29: Merge-Ketten stoppen nach jedem Schritt (Merge-Exit prüfen, DANN Gates, DANN Close — nie in einer Pipe/Kette); ein Haupt-Tree-Leak wird vor dem Verwerfen IMMER gegen den Branch gedifft — er kann die neuere Fassung sein.
2026-08-11 · #1372 · Lane loeschte beim Test-Umbau 7 bestehende Route-Tests (inkl. einer als "owner bug regression" markierten) statt sie anzupassen; Gates blieben gruen, weil weniger Tests auch gruen sind · Regel R30: Nach JEDEM Merge mit Testdatei-Aenderungen die Testanzahl vorher/nachher vergleichen (`git show HEAD~1:<file> | grep -c 'it(' ` vs. Arbeitsstand); sinkt sie, ist das ein Blocker bis jede Loeschung einzeln begruendet ist — gruene Gates beweisen bei geloeschten Tests nichts.
2026-08-11 · #1376/#1377 · Fünf Diagnose-Runden am Powerup-Vote verbrannt, weil der Orchestrator aus "keine Fehler-Logs im Server" auf "Event kommt nicht an" schloss — der Handler (powerup_vote.rs) hat 18 warn!-Zweige für Ablehnungen und NULL info! für den Erfolgsfall · Regel R31: Abwesenheit von Fehler-Logs beweist NIE die Abwesenheit des Events. Vor jeder "kommt nicht an"-These prüfen, ob der ERFOLGSPFAD überhaupt loggt (`grep -c 'info!' <handler>`); tut er es nicht, zuerst einen Erfolgs-Log einziehen, dann erst diagnostizieren. Gilt spiegelbildlich für stille Client-Guards (vier weitere Runden, R-Klasse "lautloses return").
2026-08-11 · Twin-Abnahme · Ein Diagnoselauf testete nachweislich ein ALTES Bundle: CD-Log meldete "deploying", das Frontend-Asset war aber noch der Vorstand (verifiziert per Bundle-Grep) · Regel R32: Vor jeder Client-seitigen Twin-Abnahme das AUSGELIEFERTE Bundle auf den erwarteten Marker prüfen (`fetch /` → `src="/assets/*.js"` → grep nach einem String der neuen Änderung), nicht auf CD-Logs oder Zeitpuffer vertrauen. Poller-Vorlage: scratchpad/wait-deploy.mjs.

2026-08-12 · #1380 · Drei Szenen (garden/deepSea/pyramid) hatten unterschiedliche Wurzel-Architekturen: GardenScene/PyramidScene haben layer.presenterHud direkt im root, TrenchScene hat groupViewport (viewport-fixed) als Zwischencontainer; die Payload→Layer-Mount war gleich, aber die Schnüffeltests zur Verifikation fanden die Layer erst nach schrittweiser Baum-Traversierung · Regel: Multi-Scene-WPs prüfen JEDE Szene auf struktur-Unterschiede (Umgebung-Container, Viewport-Struktur, Layer-Anhängung), nicht auf einem Standard-Aufbau wetten (R4-Prüfung ist keine Einheitsprobe, sondern eine per-Scene-Kette).
2026-08-12 · Issue-1380/1383-Merges · tsc meldete ZWEIMAL 0 Fehler bei realem TS2554 (2 Argumente an 1-Parameter-Factory) — stale incremental-Cache (.tsbuildinfo) über den von allen Worktrees geteilten node_modules-Symlink; erst der Laufzeit-Baum-Dump (hud-name-undefined) fand die Regression · Regel R33: Gate-tsc in Worktrees IMMER mit --incremental false laufen lassen (oder tsbuildinfo vorher löschen) — ein tsc-Grün aus geteiltem Cache beweist nichts, weder für die Lane noch für den Orchestrator.
2026-08-12 · #1387/#1386 · Display joining mid-game (Q4+) stuck forever on "Waiting for the game to start…" spinner — mount gate waits for experienceTransition but display never received initial state, only future room broadcasts · Regel R34: Socket joins to a room (display:{gameId}) receive ONLY future events after join; no retroactive state sent. Late-join scenarios (reconnect, pairing mid-game) need explicit hydration emit on join, not just future room membership. Verify both Server: emit-on-join AND Client: mount-gate consumes current state (R4-style). Flows: SUCCESS_RECONNECT for players (WP-1306), now build_current_experience_transition for displays (WP-6).
2026-08-12 · wp6b-display-1387 · codex-Lane hatte den korrekten Fix schon fertig, verwarf ihn aber per `reset --hard` wegen eines Typfehlers (unwrap_or_else-Closure lieferte Option<T> statt T) statt die Closure zu reparieren · Regel: Commits existieren nach reset --hard in der geteilten Objekt-DB weiter (`git cat-file -t <sha>`) — bei „Lane hat verworfen" erst `cherry-pick` versuchen, bevor man von Null neu baut.
2026-08-12 · WP-3/#1346 · Parallel-Lane überschrieb PowerupEffectController.ts mit umbenanntem GardenPowerupEffectController und brach GardenScene-Imports; Restore+sofort-Commit nötig · Regel: bei Shared-Dateien in Multi-Agent-Session nach jedem Schreibschritt committen und vor Gate den Class-Export gegen den Import-Block diffen.
2026-08-12 · Issue-1383/1388-Kette · DREI Instanzen derselben Klasse an einem Tag: powerup_requires_target kannte nur acid_rain, VotingResult::TargetSelected applizierte hartkodiert OPTION_ACID_RAIN, der Zero-Vote-Default-Filter schloss nur acid_rain aus — jedes Mal blieb locust_swarm unberuecksichtigt, weil acid_rain das erste/aelteste Offensiv-Powerup war · Regel R35: Wo IRGENDWO auf eine konkrete Powerup-/Options-ID geprueft wird, ist die Pruefung auf die EIGENSCHAFT (is_positive/requires_target/aus der Optionsliste abgeleitet) umzustellen statt auf die ID — und bei jedem Fund dieser Klasse werden ALLE weiteren ID-Vergleiche der Datei mitgeprueft (grep OPTION_), nicht nur die gemeldete Stelle.
2026-08-12 · WP-29-Kette · Effekt-Abnahme zweimal falsch: (a) Voll-Canvas-Pixeldiff (+3.25M) als Effekt-Beweis akzeptiert, obwohl das Delta aus Vögeln (layer-sky-life-foreground) + eventBanner-Einblendung stammte — der Effekt war visible:false; (b) danach „aktiviert nie" diagnostiziert, obwohl die Preview erst nach ~13–15 s Warm-up (5-stage Asset-Diagnostic in garden-preview-main.ts) das Effekt-Seeding feuert — Sonden-Fenster von 3–4 s zu kurz, auf altem Code identisch. Der echte Root-Cause war ein dritter: POWERUP_EFFECT_LIFETIME_MS (900 ms) < Tropfen-Flugzeit (~1.2–1.35 s), Force-Hide vor Bodenkontakt · Regel R36: Effekt-Beweise laufen primär über den Pixi-Baum-Dump (sichtbare Nodes + globale y-Range; Sonde .ds-sync/orch-droplet-trace.mjs), Voll-Canvas-Pixeldiff nur mit kontrollierten Störern (Banner/Vögel in beiden Serien identisch); Preview-Sonden warten das Seeding-Fenster ab (≥16 s); bei „unsichtbar trotz Spawn" zuerst Lifetime-Budget gegen Animationsdauer rechnen.
