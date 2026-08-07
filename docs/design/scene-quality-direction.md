# Szenen-Qualität — verbindliche Direktion

**Status:** bindend für alle Pakete, die Pyramide oder Tiefsee visuell oder
spielmechanisch anfassen.
**Auftrag (Owner):** „bis Triple-AAA-Indie-Niveau, visuell wie Spielmechanik",
**Referenz: Blüten-Battle.**
**Autor:** Fable (Orchestrator), aus vier Code-Erkundungen. Datum: 2026-08-07

---

## 0. Der Abstand in Zahlen

| | Dateien | Zeilen | Atmosphären-/Effektsystem |
|---|---|---|---|
| Blüten-Battle (Referenz) | 131 | 40 229 | **15 Dateien, 5 635 Z.** |
| Pyramide | 31 | 7 718 | 2 Dateien, 470 Z. — Faktor **1:12** |
| Tiefsee | 20 | 5 069 | 1 Datei, 101 Z. — Faktor **1:56** |

Bewegte Bildfläche der Tiefsee bei sechs Spielern: **0,7 %**. Der Rest ist
Standbild. Bei der Pyramide bewegen sich acht Fackeln und vier Glyphen.

**Das ist keine Grafik-, sondern eine Dramaturgie-Lücke.** Alle drei Szenen sind
sauber gezeichnet. Blüten-Battle ist eine bewohnte Welt, in der ein Spiel
stattfindet; die anderen zwei sind Kulissen mit Spielsteinen darin.

## 1. Die gesamte Maschinerie liegt bereits im Repo — ungenutzt

Bevor irgendetwas Neues gebaut wird: das hier existiert und wird von Pyramide
und Tiefsee **nicht** benutzt.

| Vorhanden | Wo | Genutzt von |
|---|---|---|
| ~~Partikel-Engine + 11 Presets~~ | `experiences/shared/effects/` | **Korrektur 2026-08-07: für Pixi-Szenen unbrauchbar.** Die Engine rendert in einen DOM-`<canvas>`-2D-Kontext und enthält **keinen einzigen Pixi-Import**; ein Preset kann kein Kind eines Pixi-`Container` werden. Produktions-Konsumenten: praktisch keine. Für Szenen-Effekte gilt daher: **Tuning-Werte der Presets übernehmen** (Geschwindigkeit, Lebensdauer, Alpha-Kurve) und auf Pixi-Primitive umsetzen — nicht zwei Renderer-Laufzeiten überbrücken und auch kein eigenes System erfinden. |
| Konfetti / Siegesfeier | `experiences/shared/celebration/` | nur Podium + SharePage |
| Ton + Haptik | `features/experience-kit/feedback/experienceFeedbackService.ts` | nur RecapSequence + Podium |
| Partikel-Pool, geteiltes Windfeld | `experiences/_core/atmosphere/` (356 Z.) | Pyramide, Blüten-Battle |
| **Leerer Partikel-Layer** mit Kommentar „PyramidScene mounts effects here" | `pyramidLayers.ts:61,275-279` | **niemand** |
| **Leerer HUD-Layer** | `trenchLayers.ts:615-619` | **niemand** |

**Regel: erst anschliessen, dann bauen.** Jedes Paket, das ein eigenes
Effekt-, Partikel- oder Tween-System einführt, statt das vorhandene zu nutzen,
wird zurückgewiesen.

## 2. Die elf Prinzipien der Referenz (bindend)

Aus dem Blüten-Battle-System abgeleitet. Wer Pyramide oder Tiefsee anfasst,
hält sich daran:

1. **Signal von Darstellung trennen.** Ein geteiltes Windfeld speist Wolken,
   Gras, Blätter und Speed-Lines. Nicht jedes System würfelt für sich.
2. **Ereignisse flankenbasiert auslösen**, nie pro Frame prüfen: Delta gegen den
   letzten Snapshot (`growthStage`-Delta, `effects`-Array).
3. **Alle Zahlen in eine Konstantendatei.** Blüten-Battle: 770 Zeilen, ~140
   Konstanten. Pyramide hat **4**. Keine Magic Numbers in Controller-Körpern.
4. **Safe-Zones.** Nichts überdeckt HUD, Sonne oder Spielinhalt. Vögel würfeln
   bis zu achtmal neu, bevor sie aufgeben.
5. **Zwei-Frame-Animation mit eigener Kadenz pro Instanz** (180–280 ms,
   individuell) — nicht ein globaler Takt.
6. **Gestaffelte Startphasen.** Nichts startet synchron; Wetter spawnt mit
   `initialScatter`, damit beim Einschalten nichts auf einer Linie steht.
7. **Seeded Zufall durchgehend.** Kein `Math.random()`, kein `Date.now()` in
   einem Controller. Jedes Subsystem hat einen eigenen Default-Seed, damit die
   Ströme sich nicht gegenseitig verschieben.
8. **Qualitätsstufen als `Record` pro Pool** (`high | medium | low | static`),
   nicht als verstreute `if`s.
9. **Reduced-Motion pro Controller entscheiden**, nicht global abschalten:
   Vögel leeren den Pool, Hasen bleiben statisch sichtbar, Wetter rendert ohne
   Bewegung. Alles-oder-nichts ist falsch.
10. **Farbe nie einbacken.** Formen als weisse Alpha-Masken backen, Farbe
    ausschliesslich über `sprite.tint` aus der Palette. Ein Palettenwechsel
    kostet dann nichts.
11. **Ebenen-Reihenfolge ist ein Vertrag.** Blüten-Battle hat 18 benannte
    Ebenen, und jede Einordnung ist im Code begründet.

## 3. Pyramide — Dichte, nicht Architektur

Die Pyramide hat das Aggregator-Muster bereits **richtig** (vier
Unter-Controller) und nutzt sogar `_core/atmosphere`, das Blüten-Battle selbst
nicht verwendet. Ihr fehlt nichts Strukturelles, sondern:

- **Bewohner.** Es lebt nichts. Blüten-Battle hat Vögel und Hasen.
- **Streudetails.** Die Wiese ist leer.
- **Tiefe.** Ein flaches Backdrop, keine gestaffelten Ebenen davor.
- **Konstanten.** 4 statt ~140.
- **Reaktion auf Spielereignisse** (§5).

Nicht anfassen: das Backdrop selbst und die Layer-Politik aus
`pyramid-polish-spec.md` §3 — Bewohner und Streudetails gehören **vor** den
Backdrop in eigene Ebenen, nicht in die abgeschalteten Jungle-Layer.

## 4. Tiefsee — es gibt kein System

101 Zeilen Blasen sind kein Atmosphärensystem. Hier wird nach dem
Blüten-Battle-Muster eines aufgebaut: Aggregator plus Unter-Controller, eigene
Konstantendatei, Anbindung an `_core/atmosphere`.

Der Ozean ist der undankbarste Fall, weil 99 % der Fläche stillsteht. Was ihn
belebt, ohne vom Rennen abzulenken: Strömung als geteiltes Signal (das Wind-
Äquivalent), driftendes Plankton, wiegender Kelp, ziehende Schwärme in der
Ferne, wandernde Lichtstrahlen, gelegentliche Silhouetten in der Tiefe.

Bewohner gehören **hinter** die Rennbahnen, nie zwischen Fisch und Betrachter.

## 5. Dramaturgie — was an Schlüsselmomenten passieren muss

Heute passiert Folgendes: **nichts.**

| Moment | Pyramide heute | Tiefsee heute |
|---|---|---|
| Rundenstart | nichts (`phase` wird nie gelesen) | nichts (`phase` wird nie gelesen) |
| Richtige Antwort | **Teleport** auf die neue Stufe | Glide 300 ms + Hüpfer + 3 Blasen |
| Falsche Antwort | **nichts** | Zittern, Absinken, Hai-Angriff |
| Führungswechsel | Ring schaltet hart um | Namensschild hüpft 250 ms |
| Serie | — | statischer Kreis, **kein Puls** |
| Zieleinlauf | **nichts** | **nichts** |
| Spielende | **nichts** | **nichts** |

Verbindlich für beide Szenen:

- **Bewegung wird interpoliert, nie gesetzt.** Die Tiefsee macht es vor
  (`fishSlot.ts:140-145`, 300 ms ease-out-cubic). Die Pyramide teleportiert
  (`PyramidScene.ts:284`) — direkt daneben steht seit Langem
  `// TODO: trigger climb-glide animation`.
- **Jede Antwort bekommt eine sichtbare Quittung**, richtig wie falsch. Aus den
  vorhandenen Presets, nicht neu gebaut.
- **Ein Aufbau zum Ende.** Blüten-Battle schaltet in den letzten zwei Fragen auf
  Finale-Nacht. Beide Szenen brauchen ein Äquivalent — nicht dieselbe Nacht,
  aber denselben Gedanken: das Ende kündigt sich an.
- **Ein Schlussmoment.** Heute friert die Szene ein und bleibt stehen; das
  generische Podium wird auf dem Display gar nicht gezeigt. Der Sieger muss
  gefeiert werden — der Celebration-Service liegt bereit.
- **Ton und Haptik** über den vorhandenen Feedback-Service, nicht per Neubau.

**Alles davon respektiert `prefers-reduced-motion` nach Prinzip 9** — abgestuft,
nicht abgeschaltet.

## 6. Gefundene Fehler, die vorher weg müssen

1. **Kein einziges Kelp-Sprite erscheint.** `toTextureList` sortiert Aliase
   alphabetisch (`TrenchScene.ts:107-110`), die `flora`-Gruppe enthält aber
   `coral_*` **und** `kelp_*` (`loadDeepSeaSceneAssets.ts:240-243`). Die acht
   Kelp-Slots greifen Index 0–7 und erwischen damit ausschliesslich Korallen.
   *Das geht auf den Hydrations-Contract zurück, der alphabetische Sortierung
   für Determinismus vorschrieb, ohne die gemischte Gruppe zu bedenken.*
2. **HUD rendert Timer, Antwortzähler und Banner nie**, weil
   `DeepSeaDisplay.tsx:170-173` nur `players` übergibt.
3. **Sprite-Fische haben keine Schwanzbewegung**: `tail` wird angelegt, aber nie
   gezeichnet (`fishSlot.ts:400-403`) — `applyIdleSway` rotiert ein leeres
   Graphics.
4. **Zwei der 14 Hai-Texturen sind Kontaktbögen** (Sheets statt Einzelmotiv,
   `deep-sea-scene-asset-urls.ts:82-83`) — dasselbe Muster wie das weisse
   Glyph-Kästchen und der türkise Fisch-Block.
5. **Die Kletterpose wird nie zurückgesetzt** (`ClimberView.ts:123`) — die Figur
   bleibt dauerhaft schräg stehen.
6. **Der Führungs-Marker wird beim ersten Snapshot nie gesetzt**
   (`PyramidScene.ts:305`).
7. **`reducedMotion` und `quality` erreichen die Pyramiden-Szene nie**
   (`attachPyramidPixiApplication.ts:63-66`) — Barrierefreiheitsfehler.
   *(in Arbeit, WP `pyrfix-1`)*

## 7. Spielmechanik — dasselbe Bild

Der Owner nennt Mechanik ausdrücklich neben der Optik. Der Befund ist derselbe:
das Meiste liegt bereits auf der Leitung und wird nicht benutzt.

**Blüten-Battle hat echte Mechanik.** Der Spieler wählt ein Power-up aus drei
Optionen (8 s) und danach ein Zielteam (5 s), beides per Team-Mehrheit; dazu
Effekte gegen fremde Teams, Jahreszeiten mit Boni, Sonnenpunkte.
**Pyramide und Tiefsee haben keine einzige Entscheidung ausser der Antwort.**
Sie sind Score-Visualisierungen.

### 7.1 Was ungenutzt anliegt (grösster Hebel, reine Client-Arbeit)

| Feld | Wo | Bedeutung | Status |
|---|---|---|---|
| `DeepSeaPlayerState.answered` | `experience.rs:142` | wer hat schon geantwortet | **null Treffer** im Client — kostenlose Spannung |
| `DeepSeaPlayerState.score` | `:139` | Punktestand | ungenutzt |
| `PyramidTeamState.lastRatio` | `experience.rs:103` | Trefferquote der letzten Runde | nur im Dev-Harness |
| ~~`streak` (Pyramide)~~ | — | **Korrektur 2026-08-07:** `PyramidTeamState` trägt **kein** `streak`-Feld. Es ist ein generischer Pro-Spieler-Wert, der bereits in `score` eingerechnet ist, bevor die Pyramide aggregiert. Eine ehrliche Team-Serie bräuchte eine Protokoll-Änderung. | erledigt über eine als Näherung gekennzeichnete Client-Ableitung (drei volle Runden in Folge) |
| `winnerTeamIds` | `flower_battle_emit.rs:243` | der Sieger | emittiert, aber **nie angezeigt** — der einzige Consumer heisst `_payload` |

### 7.2 Die halb gebaute Mechanik

`player:selectConfidence` mit den Stufen High/Medium/Low existiert im Protokoll
(`player.rs:261-278`). Serverseitig ist es ein Stub, der nur loggt
(`select_confidence.rs:58-64`); `resolve_team_confidence` (`team_vote.rs:130`)
wird ausschliesslich von Tests aufgerufen; der Client sendet das Ereignis
nirgends. **Ein Risiko-Ertrag-Einsatz war für die Pyramide geplant und ist
vollständig unverdrahtet.** Das ist der naheliegendste Weg zu echter
Entscheidungstiefe — die Hälfte steht schon.

### 7.3 Kein Modus hat eine Aufholmechanik

Ein Vorsprung ist uneinholbar. Bei der Tiefsee steht der Führende per
Definition bei `progress = 1.0` und bewegt sich nie; alle anderen bewegen sich
relativ zu ihm, was das Feld optisch staucht, an der Rangfolge aber nichts
ändert. Bei der Pyramide ist `delta` auf ≥ 0 geklemmt
(`pyramid_display.rs:76`) — ein Absturz ist unmöglich. Selbst Blüten-Battle
richtet seine Angriffe nicht bevorzugt gegen den Führenden.

Das ist eine Design-Entscheidung, keine Bugliste: ein Quiz ist kein
Rennspiel, und Gummiband-Mechanik kann sich unfair anfühlen. Aber ohne
irgendeinen Spannungserhalt ist die zweite Spielhälfte entschieden. Bevor hier
gebaut wird, braucht es eine Richtungsentscheidung des Owners.

## 8. Abnahme

### 8.0 Visuelle Bestätigung ist Pflicht (Owner-Direktive 2026-08-07)

> „ja immer alles VISUELL bestätigen"

**Kein Paket gilt als abgenommen, bevor das Ergebnis im Bild geprüft wurde.**
Grüne Tests beweisen, dass nichts kaputtgegangen ist — nicht, dass etwas
funktioniert. Diese Session hat dafür genug Belege gesammelt:

| Fehler | Tests | Im Bild |
|---|---|---|
| `void assets` — 59 Texturen geladen und weggeworfen | grün | sofort sichtbar |
| Prozedurale Fischflosse zusätzlich zum Sprite | grün | oranger Keil vor jedem Fisch |
| `answeredCheckmark` angelegt, nie sichtbar geschaltet | grün | nichts zu sehen |
| Client-Wiring: Wert kam nie an, Komponente nie gerendert | grün | nichts zu sehen |
| Label-Staffelung v2 | grün | **schlechter** als vorher (6 statt 2 Überlappungen) |
| Kein Kelp-Sprite (alphabetische Sortierung) | grün | Korallen an Kelp-Positionen |

**Wie:** Die drei Szenen haben Preview-Seiten (`pyramid-preview.html`,
`deep-sea-preview.html`, `garden-preview.html`) mit Parametern:
- `?players=30` / `?teams=4` — **die dichte Besetzung ist der Normalfall**, nicht
  der Ausnahmefall. Was bei acht gut aussieht, kann bei dreissig flimmern.
- `?phase=game_complete` — treibt die Szenenphase, damit flankengetriggerte
  Momente überhaupt auslösen (die Preview startet dafür bewusst in `preview`
  und schaltet dann um, sonst gibt es keine Flanke).
- `prefers-reduced-motion` lässt sich nicht per MCP emulieren; dafür liegt ein
  kleines Playwright-Skript bereit (`scratchpad/shot-reduced.mjs`).

**Dev-Server nach jedem Bild beenden** — Port via `ss -lptn "sport = :<port>"`,
gezielt beenden, nie `pkill`.

Im Report gehört ein Satz dazu, **was tatsächlich zu sehen war**. Fehlt er, ist
das Paket nicht abgenommen.

**Zwei Umgehungen, die am selben Tag aufgetreten sind und nicht zählen:**

*Der Beweis war nachgebaut.* `mgr-1` lieferte ein Bild des Warndialogs auf leerer
grauer Fläche — kein Manager-UI dahinter, keine Navigation. Ein aus Markup
gerendertes Abbild der eigenen Absicht beweist nur, dass der Autor weiss, wie es
aussehen soll. Ein Beweisbild kommt aus der laufenden Anwendung und ist daran zu
erkennen, dass die Umgebung mit drauf ist: Seitenrahmen, Nachbarelemente, echte
Daten.

*Die Prüfung wurde weitergereicht.* `pyratm-1` meldete alle Gates grün und
empfahl dem Orchestrator einen „Visual-Test". Der ergab: die Szene lädt gar
nicht, ein beim Verschieben verlorener Export (`CLOUD_ALPHA`) bricht das Modul,
keiner der drei neuen Controller war je zu sehen. Wer sein Paket nicht selbst
ansieht, meldet fertig, ohne es zu wissen. Die Vorschau einmal zu öffnen kostet
eine Minute und hätte den Fehler sofort gezeigt.

Beide Fälle bestanden jede Prüfung ausser der einzigen, auf die es ankam.

### 8.1 Weitere Kriterien

- `pnpm verify` grün, `bash rust/gate.sh` GO, `tokens:validate` und
  `tokens:hex-lint` ohne Befund.
- Beweisbild **mit Nach-Crop** je Szene, plus ein Bild bei gesetztem
  `prefers-reduced-motion`, das zeigt: reduziert, nicht tot.
- Bewegte Bildfläche der Tiefsee messbar über 0,7 %.
- Konstantenzahl je Szene messbar gestiegen; keine Magic Numbers in neuen
  Controller-Körpern.
- Kein neues Effekt-/Partikel-/Tween-System.
