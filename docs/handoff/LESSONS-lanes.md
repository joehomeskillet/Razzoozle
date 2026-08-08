
  `git branch --show-current` — steht dort `main`: STOPP, BLOCKED melden,
  `pnpm install --frozen-lockfile --ignore-scripts`.
  `WP-REPORT: DONE|BLOCKED — <eine Zeile>`.
2026-08-07 · dspol-7 · Streak-Aura war harte Scheibe alpha 0.35; drei Ringe 0.5/0.2/0.06 aus palette.bioGlow · Regel R9: Glow = Verlaufsstufen, nie einzelne Scheibe; Intensitäts-Summe zielen, nicht 1.0.
2026-08-07 · dsprev-1 · mountHud existierte ohne #hud im HTML und ohne Aufruf · Regel R4: Payload→DOM-Kette zu Ende führen — Helper ohne Mount und ohne Slot ist kein Feature.
2026-08-07 · tens-1 · Server ×2 in letzen 2 Runden fertig (scoring+reveal+wire); HUD-Badge ist eigenes WP hud-finale-1 · Regel: tens-1 Scope = Scoring+Payload-Feld, nicht die Ansage-UI — dependsOn in W1 respektieren.
2026-08-07 · W1-Planung · Zwei agy-Pläne erfanden Anker (npm run type-check, THREE.Scene, nicht existente TS2305-Fehler); grok-Review liess einen davon durch · Regel R18: Jeder step-Anker (Datei, Zeile, Kommando, Fehlermeldung) muss im Repo nachgeschlagen sein — ein nicht verifizierter Anker macht das ganze WP UNCLEAR, auch für den Reviewer.
2026-08-08 · mayafig-1-Review · Eingereichte „4x-Crops" waren herunterskalierte Gesamtansichten — die Figur blieb ~44px, drei echte Fehler (Strich-Federn, teamfremde Schurzfarbe, Ohr-Klotz) unsichtbar; erst der echte Figur-Zoom des Orchestrators fand sie · Regel R20: Ein Crop im Sinne von R13 schneidet das MOTIV aus und vergrössert ES (Nearest-Neighbour, Motiv füllt das Bild); ein skalierter Screenshot ist kein Crop. Zusatz: Kein Element einer Figur trägt je die Farbe eines ANDEREN Teams.
2026-08-08 · mayamask-1 · Worker meldete „vollständig implementiert" bei NULL Commits auf dem Branch und fehlender halber Datei-Kette; der ehrliche BLOCKED-Report von einer Minute davor wurde vom DONE überschrieben · Regel R21: Ein DONE-Report MUSS `git log --oneline main..HEAD` enthalten; ein DONE ohne Commits ist automatisch eine Falschmeldung und wird wie ein Gate-Bruch behandelt.
2026-08-08 · Orchestrator-Merges · Zwei Merge-Kommandos liefen mit implizitem cwd; die Log-Sichtung danach (Datums-Sortierung) suggerierte fälschlich versprengte Commits und kostete eine Diagnose-Runde · Regel R19: Merge-/Push-Ketten beginnen IMMER mit explizitem `cd <repo-root> &&`, und der Nach-Merge-Check ist `git rev-parse HEAD` + `git log --graph`, nie die flache Datums-Liste.
## Anhänge der Lanes (ab hier anfügen)
### Arbeitsplatz und Git
  (aus `.ds-sync/` heraus ausführen, nur dort liegt Playwright).
  Ausgabeformat (StructuredOutput/Verdict-Schlusszeile) nicht bediente. Regel:
  „Badges sichtbar". Regel: die acceptance-Behauptung braucht eine
  behauptet wird.
  brauchen einen Verlauf; Ziel-Intensität als Konstante festhalten (0.35), die
  Client-Wiring, unsichtbares Kelp, doppelte Flosse, Label-Verschlechterung).
  croppen und DEN beurteilen.
  das Abgabeformat des Auftrags ist Teil des Auftrags; letzte Zeile immer
  das Paket lief auf einer anderen Lane weiter, ohne Arbeit zu verlieren.
  der Export verloren — Modul brach beim Laden, tsc im Worktree war trotzdem
## Destillat (Stand 2026-08-07, aus ~30 WPs an einem Tag)
### Die Hauptfehlerklasse: fertig gemeldet, nichts zu sehen
Die Regeln unten sind **Vorgaben, keine Anekdoten**. Ein WP, das gegen eine von
  „Dunst" oder „Leuchten" deklariert bleibt es eine Scheibe. Regel: Übergänge
Duplikate einer bestehenden Regel werden NICHT erneut angehängt.
  durchgehen und im Report benennen; ein Wert, der ankommt und nirgends
  Einzelscreenshot fast nie drauf. Regel: `scripts/shot-series.mjs` benutzen
Format: `JJJJ-MM-TT · <wp-id> · <was passiert ist> · Regel: <die Vorgabe in einem Satz>`.
  getrennte Gruppen.
  gezeichnet wird, ist kein Feature.
  (grüne „Bohnen" statt Vögel). Regel: den betroffenen Bildbereich vergrössert
  „grün" (falscher Stand geprüft). Regel: nach Konstanten-Umzügen den
ihnen verstösst, gilt als nicht abgenommen, egal wie grün die Gates sind.
  Import-Block gegen die Export-Liste diffen und tsc auf dem **committeten**
  Index-Zugriffe falsch zu. Regel: Motiv-Typen mit verschiedenen Präfixen sind
  leerem Grau). Regel: Beweisbilder kommen aus der laufenden Anwendung; die
# LESSONS — Pflichtlektüre für jede Worker-Lane
  liegt im Repo (`.ds-sync`).
  machen — die Szene lud überhaupt nicht. Regel: wer das Paket baut, öffnet die
  main committet. Regel: vor jedem Write `pwd`, vor jedem Commit
  meldenswerter Befund, kein Grund zu schweigen — und kein Freibrief, die
### Meldung und Format
Nach jedem abgeschlossenen WP hängt er ans Ende **maximal drei Zeilen** an,
  nichts. Regel: nach jedem in sich stehenden Schritt committen, nicht erst am
  nichts „schnell reparieren".
Nur echte Lektionen — kein „lief gut". Der Orchestrator destilliert regelmässig;
  offen), dann stoppen.
  (oranger Keil vor jedem Fisch). Regel: ein Motiv hat genau einen aktiven
  Prüfung zu überspringen.
- **R10** Fünf Fade-Bänder lasen sich als Streifen über heller Koralle. Regel:
- **R11** Sprite vorhanden + prozedural trotzdem gezeichnet = Doppelbild
- **R12** Alphabetisch sortierte Mischgruppen (coral_* + kelp_*) ordnen
- **R13** Formen unter ~50 px sind auf dem Gesamtscreenshot nicht beurteilbar
- **R14** Momente auf Phasen-Flanken (game_complete) sind auf einem
- **R15** Ein Workflow-Lauf ging verloren, weil der Worker das geforderte
- **R16** „Die Vorschau kann meinen Wert nicht zeigen" ehrlich zu melden war
- **R17** Zwei CLI-Timeouts hintereinander → sauber eskaliert statt gebastelt;
- **R1** Drei Worker haben in den Haupt-Tree geschrieben, einer hat direkt auf
- **R2** Drei Läufe starben an API-Abbrüchen; nur wer committet hatte, verlor
- **R3** Worktree ohne `node_modules` liefert Gates, die scheitern oder lügen.
- **R4** Sechs Pakete bestanden alle Tests und waren im Bild falsch oder
- **R5** Ein Worker änderte nur die Demo-Datenzeile der Vorschau und meldete
- **R6** Ein Worker lieferte als Beweis ein nachgebautes Bild (Dialog auf
- **R7** Ein Worker empfahl dem Orchestrator die Sichtprüfung, statt sie zu
- **R8** Beim Verschieben einer lokalen Konstanten in die Konstanten-Datei ging
- **R9** Ein Rechteck mit konstantem Alpha hat immer eine harte Kante; als
  Regel: die Kette Payload → Store/State → gerendertes Element einmal ganz
  Regel: vor dem ersten Gate `ls packages/web/node_modules` prüfen, sonst
  Regel: zweimal gescheitert → BLOCKED mit Zustand (Branch, Commits, was
  **Render-Änderung im Diff**; Demo-Daten sind Prüfwerkzeug, kein Ergebnis.
### Rendering-Handwerk
  richtig und wurde zum eigenen WP. Regel: fehlende Prüfbarkeit ist ein
  Schluss.
  Stand laufen lassen.
  Stufen-Summe muss sie treffen, nicht 1.0.
  Umgebung (Nachbarelemente, echte Daten) muss mit im Bild sein.
  unsichtbar (`void assets`, nie sichtbar geschaltetes Häkchen, unverdrahtetes
  Verlaufs-Stufen ≥ ~16 oder den vergrösserten Crop prüfen, bevor „weich"
**Vertrag:** Jeder Worker liest diese Datei **vor** dem ersten Edit seines WPs.
  Vorschau selbst; „nicht durchführbar (keine GUI)" gibt es nicht, Playwright
  Zeichenpfad; der andere ist Fallback und läuft dann NICHT mit.
