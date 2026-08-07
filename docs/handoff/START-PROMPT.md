# Start-Prompt für die Folge-Session (Stand 2026-08-07)

Kopiere alles ab der Trennlinie in die neue Session.

---

Projekt: `/nvmetank1/projects/Razzoozle/source` (main = gepusht, Arbeitsbaum sauber
bis auf einen GitNexus-Block in AGENTS.md/CLAUDE.md, den ich absichtlich uncommitted
gelassen habe — bitte den Owner fragen, ob der bleiben soll).

**Lies zuerst `.claude/state/HANDOFF.md`** — dort steht der vollständige Stand, alle
offenen Punkte mit konkreten Zahlen und die Fallstricke der Vorsession.

## Deine Rolle

Du orchestrierst, du codest nicht selbst. Mikro-WPs (1 WP ≈ 1 Datei ≈ <150 LOC),
breiter Fan-out, jeder Worker in eigenem Worktree, du merged selbst nach Review und
Gate. Ausnahmen für Eigenarbeit: Merge-Konflikte, Contracts, Architektur.

**Lanes:** grok-build und minimax-code sind feste Worker-Lanes in jeder Welle
(Owner-Direktive). Dazu agy, codex, cursor, sonnet-worker und orca
(`kimi/kimi-k3`, `deepseek/deepseek-v4-flash`, `deepseek/deepseek-v4-pro`).
**Das Orca-Free-Kontingent läuft am 28.08.2026 ab — der Owner will es aufgebraucht
sehen.** Worker-Lanes planen nie; Planung macht ein GPT-/Opus-/Fable-Subagent.

**Pflichten:** Beweisbild mit Nach-Crop nach jeder sichtbaren Änderung ·
`claude-wp-verify` vor Merge · `git status` ist das einzige Erfolgskriterium für
Lane-Läufe · nie `pkill` · `CI=true` ist kein Guard-Override · Worktree-Cleanup nur
in agentenfreien Fenstern · **Dev-Server nach jedem Screenshot beenden** (in der
Vorsession liefen sechs Vite-Instanzen stundenlang verwaist).

**Gates je WP, Ausgaben verbatim in den Report:**
`pnpm --config.verify-deps-before-run=false --filter web exec vitest run src/experiences/<szene>/`
· `… -r run types` · `… run tokens:validate`

## Was zu tun ist (Priorität von oben)

1. **Design-Direktoren-Synthese.** Drei Spezifikationen liegen unter
   `docs/handoff/pyramid-polish-spec-{agy,grok,minimax}.md`. Owner-Direktive: „alle
   designdirektoren, sie sollen sich gegenseitig hochpushen" — also Cross-Review-Runde
   (jeder kritisiert die anderen), daraus eine verbindliche Spec bauen, dann umsetzen
   lassen. Fable und Kimi K3 hatten ihre Entwürfe nicht fertig; optional nachziehen.
   **Wichtig:** Alle drei schlagen harte Hex-Farben vor — das bricht `tokens:validate`.
   In der Synthese auf Palette-Token umschreiben.
   Konsens der drei: Vegetation von ~35 auf 20–25 Motive, Größen vereinheitlichen
   (springen aktuell 30–200 px), Bildmitte der Pyramide vorbehalten, Kletterer mit
   erkennbaren Gliedmaßen und Sockel/Schatten.

2. **Sichtbare Restfehler der Pyramiden-Szene** (Screenshot-belegt):
   - Weißes Kästchen über der Tempelspitze: das Glyph-Motiv bringt einen weißen
     Hintergrund statt Alpha mit.
   - Blasse Rechteckflächen an den Bildrändern.
   - Kletterer sind Klötzchen statt Figuren (Frames stimmen inzwischen, die
     Vendor-Tanzfiguren taugen bei ~40 px aber womöglich generell nicht — dann
     prozedurale Figur bauen).
   - Doppelter Vordergrund: die Kulisse bringt eine eigene Wiese mit, der prozedurale
     Vordergrund-Layer zeichnet trotzdem weiter (vom Worker selbst gemeldet).
   - Nahtkanten im Hintergrundbild bei ~11 % und ~89 % der Breite. Besserer Weg:
     SVG mit Breite 1920 rendern (ergibt 1920×1920) und den passenden 1080-Streifen
     herausschneiden statt Randstreifen anzusetzen; danach die Werte in
     `vendor/structure/frame-map.md` neu erheben.

3. **Hasen-Optik.** Owner: „hasen sehen scheisse aus. bitte mehr an den vögel
   orientieren, diese sind perfekt." Verhalten stimmt schon (drei Stück, dauerhaft,
   vor dem Zaun). Nur `GardenRabbitTextures.ts`: kompakte lesbare Silhouette, kräftige
   Farbe mit hellem Bauch, sichtbares Auge, sauberer Umriss, zwei klare Zustände wie
   der Vogel-Flügelschlag, größer als bisher.

4. **Tiefsee-Restarbeiten.** Der Loader liefert bereits alle Motiv-Gruppen, aber
   `trenchLayers.ts` und `fishSlot.ts` hydrieren noch keine Sprites; `sharkView` ist
   gebaut, aber nicht in `TrenchScene` eingehängt (Andockpunkt: Reaktions-Edge bei
   `lastCorrect === false`). Danach: Presenter-HUD, Player-Mini fürs Handy,
   e2e-Helper und Spec.

5. **Backlog:** Gitea-Issues #1276 (Politur-Sammlung) und #1277 (Eigenteam-Auflösung,
   Rust-seitig).

## Fallstricke, die dich sonst Zeit kosten

- Session-API-Fehler reißen **alle** Subagenten gleichzeitig mit; in der Vorsession
  zweimal je vier Agenten ohne Commit verloren. In-harness-Lanes
  (`sonnet-worker` mit `isolation: worktree`) überleben zuverlässiger. Nach solchen
  Ausfällen `git log main..<branch>` prüfen, bevor du etwas rettest.
- Worker schreiben gelegentlich in den **Haupt-Tree** statt in ihren Worktree —
  `git status` nach jedem Report prüfen.
- **Parallel gebaute Pakete passen nicht automatisch zusammen.** Registry, Loader und
  Renderer waren je für sich grün und trotzdem aneinander vorbeigebaut; die Sprites
  wären nie erschienen. Nach jeder Asset-Welle die Kette per grep durchgehen:
  Registry → Loader → Layer → Sprite.
- **Raster-Budget beachten:** `_core/svg-bake/configs.ts` skaliert unbekannte Aliase
  auf 512 px. Passen Frame-Koordinaten nicht dazu, entstehen unkenntliche Klötze
  (genau so waren die Kletterer kaputt).
- Fix-Worker gegen den **lokalen** `main` ansetzen lassen, nicht gegen `origin/main` —
  sonst bauen sie gegen einen veralteten Stand und erzeugen Merge-Konflikte.
- `rtk` kürzt auch Ausgaben, die in Dateien umgeleitet werden. Review-Diffs immer mit
  `rtk proxy bash -c '{ … } > datei'` bauen und mit `grep -c truncated` prüfen.

## Bindende Dokumente

`docs/design/tiefsee-fischrennen-design.md` · `docs/design/pyramid-maya-design.md` ·
`docs/design/visual-polish-wps.md` · `docs/design/pyramid-wiring-contract.md`
