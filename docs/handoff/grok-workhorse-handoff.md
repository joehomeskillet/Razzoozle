# Übergabe an grok-build — durchgeplante Arbeitspakete

**Stand:** 2026-08-07 abends, main = `a90622c08`, gepusht. Autor: Fable (Orchestrator).
**Für:** grok-build (Executor), minimax-code (zweiter Executor), antigravity-agy (Planer + Reviewer).

---

## 1. Rollen — wer macht was

| Lane | Rolle | Darf | Darf nicht |
|---|---|---|---|
| **grok-build** | Work Horse #1 | WPs aus diesem Dokument abarbeiten, exakt wie beschrieben | **Planen. Nie.** Kein WP erfinden, kein WP umdeuten, keinen Scope erweitern |
| **minimax-code** | Work Horse #2 | dito — WPs abarbeiten; läuft parallel zu grok auf disjunkten Dateien | dito. Zusätzlich: **GitNexus nie benutzen** (Lane ist daran mehrfach gescheitert) |
| **antigravity-agy** | Planer + Reviewer | Neue WPs planen (Format wie unten), fertige Branches reviewen | Selbst grosse Implementierungen |
| Orchestrator | Merge + Gate | merged **immer selbst**, prüft `claude-wp-verify`, löst Konflikte | — |

**Schleife für neue Arbeit:** agy schreibt einen Plan im WP-Format unten → grok liest ihn und
reviewt **nur auf Machbarkeit** (fehlen Dateipfade? sind Schritte konkret? ist die Abnahme
messbar?) → erst nach grok-Review wird implementiert → agy reviewt den fertigen Branch-Diff.
Grok reviewt Pläne, weil er sie ausführen muss — ein Plan, den grok nicht versteht, ist zu vage.

**Warum so kleinteilig:** grok und minimax sind zuverlässige Umsetzer, keine Architekten.
Jedes WP hier ist deshalb auf dem Niveau geplant, auf dem ein durchschnittlicher Programmierer
es ohne Rückfragen umsetzen kann: exakte Dateien, exakte Zeilen, Schrittfolge, Fallen, Abnahme.
Wenn ein WP trotzdem unklar ist: **BLOCKED melden, nicht raten.**

---

## 2. Eiserne Regeln (gelten für jedes WP, keine Ausnahmen)

1. **Eigener Worktree.** Immer:
   ```
   cd /nvmetank1/projects/Razzoozle/source
   git worktree add .claude/worktrees/<wp-id> main -b <branch>
   cd .claude/worktrees/<wp-id>
   ```
   Vor jedem Schreiben `pwd` prüfen. Heute sind zwei Worker in den Haupt-Tree geleakt.
   Fehlen `node_modules`: `pnpm install --frozen-lockfile --ignore-scripts`.
2. **Commit auf den Branch, nie pushen, nie mergen.** Der Orchestrator merged.
   **Früh und oft committen** — drei Läufe sind heute an API-Abbrüchen gestorben;
   nur wer committet hatte, verlor nichts.
3. **GitNexus nicht benutzen.** Read/Grep/Edit genügen.
4. **Keine harten Hex-Farben.** Pyramide: `resolvePyramidPalette()`. Tiefsee: `palette.*`
   (DeepSeaPalette). Blüten-Battle: `GardenPalette` / `--teams-*-base`. React/HUD: gemappte
   Token-Utilities (`text-ink`, `bg-surface-2`, …). Hex nur in `packages/web/src/index.css`.
5. **Eingefrorene Verträge:** `PYRAMID_LAYER_LABELS` (10 Einträge) und
   `TRENCH_LAYER_LABELS` (9 Einträge) niemals ändern. Wire-Enums sind
   **snake_case** serialisiert (`game_complete`, nicht PascalCase).
6. **Visuelle Bestätigung macht der Worker selbst** (`docs/design/scene-quality-direction.md`
   §8.0 — lies den Abschnitt einmal ganz). Vorschau öffnen, hinsehen, in den Report schreiben,
   **was im Bild zu sehen war**. Verboten und heute beides vorgekommen:
   ein nachgebautes Bild statt der laufenden Anwendung; die Prüfung „dem Orchestrator empfehlen".
   Bei kleinen Formen: **Ausschnitt vergrössern** — auf dem Gesamtbild sieht man nicht, ob eine
   44-px-Form stimmt.
7. **Flankengetriggerte Momente** (alles auf `phase=game_complete`) mit der Screenshot-Serie
   prüfen, ein Einzelbild verpasst sie:
   ```
   cd /nvmetank1/projects/Razzoozle/source/.ds-sync
   cp ../scripts/shot-series.mjs . && node shot-series.mjs \
     "http://localhost:<port>/pyramid-preview.html?teams=4&steps=9&phase=game_complete" \
     /tmp/pyfin "420,600,900,1400"
   ```
   (Kopie nach `.ds-sync` nötig — nur dort ist Playwright installiert.)
8. **Dev-Server nach jedem Screenshot gezielt beenden:** Port via
   `ss -lptn "sport = :<port>"`, dann kill auf die PID. **Nie `pkill`.**
9. **Gate je WP** (steht beim WP; Standard-Web-Gate):
   ```
   cd packages/web && CI=true ./node_modules/.bin/vitest run <scope>
   cd ../.. && CI=true pnpm exec tsc --noEmit -p packages/web
   pnpm tokens:validate && pnpm tokens:hex-lint
   git status
   ```
   Rust-WPs zusätzlich `bash rust/gate.sh`. Ausgaben **verbatim** in den Report.
10. **Report:** `claude-wp-report save --wp-id <id> --text "<Report>"`, letzte Zeile
    exakt `WP-REPORT: DONE|BLOCKED — <eine Zeile>`. Zweimal gescheitert (CLI-Timeout,
    Umgebung kaputt) → BLOCKED melden und stoppen, kein Workaround-Gebastel.

**Vorschau-Seiten:** `pyramid-preview.html?teams=4&steps=9` ·
`deep-sea-preview.html?players=30` · `garden-preview.html?teams=4` — dichte Besetzung ist
der Normalfall. Start: `cd packages/web && CI=true ./node_modules/.bin/vite --port <port> --strictPort`.

---

## 3. Repo-Stand (was heute auf main kam — nicht erneut bauen)

Podium-Routing-Fix `play.tsx` · Blüten-Battle-Sieger sichtbar · Tiefsee-Zieleinlauf
(`deepsea-celebration-effect.ts`) · Deep-Sea-Client-Verdrahtung Reconnect · Punktestand im
Tiefsee-HUD · toter Schwanzflossen-Stub entfernt · mgr-1-Dialogwarnung ·
Screenshot-Serien-Helfer `scripts/shot-series.mjs`.

**Läuft evtl. noch in anderen Lanes** — vor Beginn IMMER prüfen:
`claude-wp-report get --wp-id <id>` und `git log --oneline main..<branch>` für:
`conf-1` (feat/conf-1-confidence) · `tens-1` (feat/tens-1-final-rounds) ·
`pyratm-2` (feat/pyratm-2-inhabitants-fix) · `dspol-6` · `dspol-7` · `dsprev-1` ·
`pyratio-1` (feat/pyratio-1-last-ratio). **Existiert dort frische Arbeit, das WP überspringen.**

---

## 4. Die Arbeitspakete (Reihenfolge = Priorität)

### WP-G1 · `pyratio-2` — lastRatio am Kletterer sichtbar machen
**Branch** `feat/pyratio-2-last-ratio-display` · **Datei** ausschliesslich
`packages/web/src/experiences/pyramid/rendering/PyramidScene.ts` plus ggf. die Slot-Datei des
Kletterers (`climber*`-Dateien im selben Ordner).

Der Server schickt `PyramidTeamState.lastRatio` (0..1, Trefferquote der letzten Runde,
`undefined` wenn keine Runde lief). Die Szene **speichert ihn schon** — `PyramidScene.ts:408-413`
legt ihn in `lastTeamStates` ab — aber nichts zeichnet ihn.

Schritte:
1. Lies `PyramidScene.ts:340-425` (Team-Schleife) und die Slot-API des Kletterers
   (`slot.setMarkerVisible` existiert bereits als Vorbild für einen Zustands-Schalter).
2. Bau am Kletterer-Slot eine kleine Zustandsanzeige: **drei Stufen** — läuft
   (`lastRatio >= 0.67`), wackelt (`0.34–0.66`), strauchelt (`< 0.34`); bei `undefined` nichts
   anzeigen. Form frei, aber klein (≤ 10 px), **unter oder neben dem Namenslabel**, nie über dem
   Kletterer. Farbe aus `resolvePyramidPalette()` — KEIN Ampel-Hex.
3. Update in derselben Team-Schleife, in der auch `setMarkerVisible` gesetzt wird.
4. **Vorschau-Falle:** auf main setzt `pyramid-preview-main.ts:78` `lastRatio` nur bei
   `n % 5 === 0` — bei vier Teams also **nie**. Schritt 0 dieses WPs: die Bedingung auf
   `n % 2 === 0` ändern (eine Zeile, gehört mit ins WP), sonst ist das Ergebnis nicht prüfbar.
   Dann beide Fälle prüfen: Team mit Wert, Team ohne.

Fallen: `rendering/atmosphere/` NICHT anfassen (fremdes WP `pyratm-2` arbeitet dort).
Ein Vorgänger hat hier nur die Demo-Datenzeile geändert und „Badges sichtbar" gemeldet —
das WP gilt erst, wenn im Bild etwas Neues zu sehen ist.
**Gate:** Standard-Web-Gate, vitest-Scope `src/experiences/pyramid`.
**Abnahme:** Screenshot zeigt die Anzeige an Teams mit Wert und ihr Fehlen an Teams ohne;
ein Satz dazu im Report.

### WP-G2 · `pyrrm-1` — Reduced-Motion-Lücken der Pyramiden-Atmosphäre
**Branch** `fix/pyrrm-1-reduced-motion` · **Datei**
`packages/web/src/experiences/pyramid/rendering/atmosphere/PyramidAtmosphereController.ts`.

Befund (gap-1, verifizieren!): Torch-Pulse und Glyph-Pulse laufen auch bei
`prefers-reduced-motion` weiter. Prinzip 9 der Direktion: Reduced-Motion wird **pro Controller**
entschieden — reduziert, nicht tot.

Schritte:
1. Grep im File nach `reducedMotion` — sieh, wie Wolken/Laub es bereits behandeln.
2. Torch-Pulse und Glyph-Pulse: bei `reducedMotion` die Animation stoppen, aber den
   **statischen Endzustand** zeigen (Fackel leuchtet konstant mittel, Glyphe konstant sichtbar).
   Nicht das Element entfernen.
3. Visuell: ein Bild normal, eines mit Reduced-Motion (Playwright:
   `browserContext` mit `reducedMotion: 'reduce'`; Muster in `e2e/`-Specs oder
   `scratchpad/shot-reduced.mjs` falls vorhanden).

Falle: Wenn `pyratm-2` (fremdes WP) denselben File anfasst, zuerst
`git log main..feat/pyratm-2-inhabitants-fix -- <datei>` prüfen; bei Überschneidung BLOCKED
melden, der Orchestrator sequenziert.
**Gate:** Standard-Web-Gate, Scope `src/experiences/pyramid`.
**Abnahme:** beide Screenshots + Satz, was sich unterscheidet.

### WP-G3 · `pye2e-2` — Pyramiden-e2e-Spec reparieren
**Branch:** auf `test/pye2e-1-pyramid-spec` aufsetzen
(`git worktree add .claude/worktrees/pye2e-2 test/pye2e-1-pyramid-spec -b test/pye2e-2-pyramid-spec-fix`).
**Dateien** `e2e/pyramid.spec.ts`, `e2e/helpers/pyramid.ts` (im Repo-Root-e2e-Ordner, nicht
packages/web).

Der Branch existiert und ist inhaltlich richtig, hat aber TS-Diagnostik-Fehler:
1. `pyramid.spec.ts:5` nutzt Import-Attribute (`with { type: … }`) — die e2e-tsconfig kann das
   nicht. Sieh nach, wie `e2e/deep-sea.spec.ts` denselben Import löst, und mach es identisch.
2. Mehrfach „Expected 1 arguments, but got 2" (`pyramid.ts:96,103,112,128,135`,
   `pyramid.spec.ts:154`) — eine Helper-Signatur wird falsch aufgerufen. Signatur im Helper
   nachlesen, Aufrufe angleichen.
3. Ungenutzte Variable `timeoutMs` (`pyramid.ts:149`) entfernen oder benutzen.
4. Spec laufen lassen (gleicher Runner wie `deep-sea.spec.ts` — Kommando aus deren Kopfkommentar
   oder `package.json`-Scripts im Root; Ausgabe verbatim in den Report).

**Gate:** e2e-Lauf der Spec + `CI=true pnpm exec tsc --noEmit -p packages/web` (muss sauber
bleiben) — die e2e-Dateien haben ggf. eine eigene tsconfig; wenn ja, die prüfen.
**Abnahme:** Spec grün, null neue TS-Fehler.

### WP-G4 · `dsdet-1` — Streudetails Tiefsee-Boden (Dichte, Prinzip 3)
**Branch** `feat/dsdet-1-seafloor-density` · **Datei** ausschliesslich
`packages/web/src/experiences/deep-sea/rendering/trenchLayers.ts`.

Der Meeresboden wiederholt wenige Motive; die Direktion verlangt Dichte über **Konstanten**,
nicht Magie. Es existieren bereits `paintSeafloorDecor`, `drawStarfish`, `drawShell`
(`trenchLayers.ts:249-294`) und Sprite-Gruppen `terrain`/`decor` (59 Texturen geladen).

Schritte:
1. Lies `createTrenchLayers` und die bestehende Boden-Bestückung (Zeile ~249-320).
2. Erhöhe die Streuung: mehr Positionen, drei Grössenstufen, leichte Rotations-/Tint-Varianz —
   **alles über benannte Konstanten** am Dateikopf (`SEAFLOOR_DECOR_COUNT`, `…_SCALE_STEPS`, …),
   seeded (bestehenden Seed-Helper der Datei benutzen, kein `Math.random()`).
3. Sprites gewinnen, prozeduraler Zweig bleibt Fallback — **nie beides übereinander zeichnen**
   (dieser Fehler kam hier schon vor, Direktion §6).
4. Safe-Zone: keine Details in die Fahrspur der Fische (y-Bereiche der Lanes), nichts vor die
   HUD-Zone unten links.

Fallen: `foreground-vignette` (Zeile ~610) gehört WP `dspol-6` — nicht anfassen. Die 9
`TRENCH_LAYER_LABELS` unverändert.
**Gate:** Standard-Web-Gate, Scope `src/experiences/deep-sea`.
**Abnahme:** Vorher/Nachher-Screenshot `?players=30`; Satz, was dichter wurde und dass keine
Doppelzeichnung entstand.

### WP-G5 · `flbcheck-1` — Sieger-Anzeige Blüten-Battle visuell verifizieren
**Kein Code-WP, reine Prüfung** (heute gemerged `7451eb8fb`, aber ohne echten Sieg-Screenshot
abgenommen — der Preview-Schalter fehlte).

Schritte:
1. `garden-preview.html?teams=4` — prüfen, ob die Vorschau einen Parameter für den
   Sieg-Zustand hat (`grep -n "phase\|winner" packages/web/src/dev/garden-preview-main.ts`).
2. Fehlt er: nachrüsten **nach dem Muster von `pyramid-preview-main.ts:48-54 und :120-128`**
   (Phase-Parameter + verzögertes zweites `updateSnapshot` für die Flanke) — Branch
   `feat/flbcheck-1-preview-winner`, nur die zwei Dev-Dateien.
3. Screenshot-Serie über die Flanke (Regel 7). Erwartung laut Merge: Sieger-Pflanzen skalieren,
   Sieger-Gesicht erscheint (`teamFlowerFactory.ts:50`).
4. Report: WAS ist zu sehen. Wenn nichts passiert → Befund mit Konsolen-Log, KEIN eigener Fix
   am Renderer — das wird ein neues WP für agy-Planung.

**Gate:** falls Code angefasst: Standard-Web-Gate, Scope `src/experiences/flower-battle`.

### WP-G6 · `dsfincheck-1` — Tiefsee-Zieleinlauf visuell verifizieren
Wie WP-G5, für die Tiefsee (heute gemerged `add8f2460`,
`deepsea-celebration-effect.ts`): prüfen ob `deep-sea-preview.html` einen `phase`-Parameter hat
(Muster: `grep -n "phase" packages/web/src/dev/deep-sea-preview-main.ts`), sonst nachrüsten
(Branch `feat/dsfincheck-1-preview-phase`, nur Dev-Dateien), Serie schiessen, Befund melden.
Erwartung: Zieleinlauf-Moment für den führenden Fisch, kein Feuerwerk, bei 30 Fischen kein
Flimmern.

### WP-G7 · `pyrbuild-1` — Spannungsaufbau vor dem Pyramiden-Finale
**Nur nach agy-Plan + grok-Plan-Review** (Design-Entscheidungen nötig). Direktions-§5:
vor `game_complete` fehlt ein Aufbau-Moment (letzte Runde angekündigt, Licht/Dichte zieht an).
agy plant zuerst: welcher Wire-Wert kündigt die letzte Runde an (existiert
`final_round`-Phase? `rust/protocol/src/experience.rs` lesen), was genau ändert sich im Bild,
welche Controller. Erst dann bauen.

---

## 5. Start-Prompt für grok-build (copy-paste)

> **ÜBERHOLT (2026-08-07 abends):** Die aktuellen Start-Prompts stehen in
> `grok-campaign.md` §5 — sie schliessen die Kampagnen-Wellen und die
> LESSONS-Pflicht ein. Die Prompts unten bleiben als Referenz stehen.

```
Repo: /nvmetank1/projects/Razzoozle/source

Lies ZUERST vollständig: docs/handoff/grok-workhorse-handoff.md
Dann: docs/design/scene-quality-direction.md §8.0 (Abnahme).

Deine Rolle: Executor. Du planst nicht, du erweiterst keinen Scope, du
erfindest keine WPs. Du arbeitest die Arbeitspakete aus §4 des Handoffs in
Reihenfolge ab — beginnend mit dem ersten, das noch offen ist (Offenheit
prüfen wie in §3 beschrieben: claude-wp-report get + Branch-Log).

Pro WP: eigener Worktree wie in §2 Regel 1 · früh committen · Gates fahren ·
visuelle Bestätigung SELBST machen und den Bildbefund in den Report schreiben ·
Report via claude-wp-report save, letzte Zeile WP-REPORT: DONE|BLOCKED.
Nie pushen, nie mergen, nie pkill, kein GitNexus.

Wenn ein WP unklar ist oder zweimal fehlschlägt: BLOCKED melden und zum
nächsten WP gehen. Nach jedem abgeschlossenen WP kurz melden und mit dem
nächsten offenen weitermachen.
```

**Start-Prompt minimax-code:** identisch, aber: „Beginne mit dem LETZTEN offenen WP der Liste
und arbeite rückwärts" — so kollidieren die beiden Lanes nicht auf demselben Paket. Zusätzlich
gilt für minimax: GitNexus ist tabu (Lane-spezifische Ausfälle).

**Start-Prompt agy (Planer/Reviewer):** „Lies das Handoff. Reviewe fertige Branches
(`git diff main..<branch>`) gegen das jeweilige WP: Scope eingehalten? Abnahme belegt?
Bildbefund plausibel? Danach: plane WP-G7 im WP-Format aus §4 (Dateien, Schritte, Fallen,
Gate, Abnahme) und leg den Plan als docs/handoff/wp-g7-plan.md ab — grok reviewt ihn vor
der Umsetzung auf Ausführbarkeit."
