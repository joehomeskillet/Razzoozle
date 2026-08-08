# W1d — Maya-Figuren-Programm + POLISH-MAX (grok-goals-5)

**Stand:** 2026-08-08 ~02:00 · Owner-Direktive: „wichtig ist in der Pyramide:
Figuren nach Mayas aussehen — riesiger Politur-Lauf dazu, Perfektion!"

Damit ist die offene Owner-Frage zu den `figur_*`-Vendor-Assets ENTSCHIEDEN:
Der Maya-Look kommt — aber **nicht** über die alten 768px-Sheets. Der Code
dokumentiert selbst (`ClimberView.ts:1-28`), dass pyrpol-2 beide Richtungen
(Keying und Tint) probiert hat und das Ornament eine 44px-Bildhöhe nicht
überlebt. Die alten Sheets gehen im asset-void-Paket mit raus; der Maya-Look
entsteht neu, auf zwei Wegen (A sofort, B als Qualitäts-Upgrade).

**Asset-Recherche (Orchestrator, 2026-08-08, Vecteezy-API):** Es gibt KEINE
44px-tauglichen Maya-Pose-Sets im Bestand. Beste Treffer sind Einzel-
Illustrationen, die als **Stil-Referenz** dienen (nicht als Sprites):
`3370322` (aztec warrior, headgear) · `3370430` (warrior profile, feathers) ·
`3370456` (warrior + totem set) · `81990399` (feathered headdress, staff) ·
`81990292` (chief, dancing). Merkmale, die auch klein lesen: **Feder-
kopfschmuck, Goldakzent (Ohrpflock/Halsband), Lendenschurz** — Silhouette
schlägt Detail (R13).

Regeln: `grok-workhorse-handoff.md` §2 · `LESSONS-lanes.md` R1–R18.

---

## G-MAYA · Die Kletterer werden Maya

**Ziel:** Ein Kletterer ist auf den ersten Blick eine Maya-Figur — bei der
echten Bildgrösse, im Crop geprüft, in allen drei Posen und vier Teamfarben.

### mayafig-1 · Maya-Vektor-Ausbau der gezeichneten Figur (Weg A, primär) · Lane grok-build
**Branch** `feat/mayafig-1-vector-maya` · **Port** 5410 ·
**Dateien:** `packages/web/src/experiences/pyramid/rendering/ClimberView.ts` (+ bestehende Tests)

Die Figur ist heute Kopf/Torso/Arme/Beine als geschlossene, team-getintete
Formen mit Ink-Kontur (Konstanten `ClimberView.ts:37-78`,
`FIGURE_DISPLAY_HEIGHT = 44`). Der Maya-Look kommt als **zusätzliche
Vektorformen im selben Idiom** (flat fills, dunkle Kontur, keine Gradients):

1. **Federkopfschmuck:** 3–5 Feder-Formen fächerförmig über `HEAD_TOP_Y`
   (Z.44). Federfarben aus `resolvePyramidPalette()`-Kanälen (Grün/Gold-Töne)
   — **NICHT** aus der Teamfarbe, die bleibt am Körper. ACHTUNG: die
   „Grün-Token-Falle" ist im Datei-Kommentar dokumentiert — lies ihn, bevor
   du Farbkanäle wählst.
2. **Goldakzent:** ein kleines Halsband-/Ohrpflock-Rechteck (≤3 px), eine
   Form, nicht mehrere — bei 44px zählt jede Kontur.
3. **Lendenschurz:** ein Dreieck/Trapez über `TORSO_BOTTOM_Y` (Z.52), Ton
   dunkler als der Torso (gleiche Team-Tint-Basis, abgedunkelt — sieh nach,
   wie die Figur heute Schattierung löst, bevor du einen neuen Weg erfindest).
4. `LABEL_Y`/`SYMBOL_Y` (Z.75-78) prüfen: der Kopfschmuck darf Label und
   Team-Symbol nicht überlappen — nötigenfalls Label-Offset um die
   Kopfschmuck-Höhe erhöhen (eigene Konstante).
5. Die drei Posen (`POSE_CONFIG`, Transform auf den Container) erben den
   Schmuck automatisch — prüfen, dass die celebrate-Rotation den Kopfschmuck
   nicht aus dem sichtbaren Bereich dreht.

**Fallen:** Nichts an den 10 `PYRAMID_LAYER_LABELS`. Keine Hex-Farben. Die
Formen-Zahl klein halten (heute ~6, Ziel ≤ 11) — jede Form kostet bei vier
Teams ×4. R13: **Abnahme NUR über vergrösserten Crop** — Gesamtbild beweist
bei 44px nichts.
**Gate:** Standard-Web-Gate, vitest-Scope `src/experiences/pyramid`.
**Abnahme:** Crop (≥4× vergrössert) je eines Kletterers pro Teamfarbe in
idle + celebrate: Kopfschmuck, Goldakzent und Schurz erkennbar, Teamfarbe
weiterhin dominant, Label frei. Ein Satz zum Bild im Report.
**dependsOn:** — (sofort baubar)

### mayafig-2 · Generierte Maya-Sprites beschaffen (Weg B, Qualitäts-Experiment) · Lane orchestrator-media
**Zielpfad** `packages/web/src/assets/experiences/pyramid/optimized/maya-climber/` ·
**dependsOn:** — (parallel zu mayafig-1; Einbau erst nach mayafig-3-Gate)

Über **@grok-imagine** (Owner-Wahl für Beschaffung): eine FÜR 44px designte
Maya-Figur, 3 Posen (idle, climb, celebrate). Stil-Prompt aus der Szene
ableiten (flat cartoon, dicke dunkle Konturen, keine Gradients; Referenz-
Optik: Vecteezy 3370322/81990399 — als Inspiration beschreiben, nicht
kopieren). **Tint-Strategie ist die Abnahme-Hürde:** Körperkern in neutralem
Hellgrau auf transparentem Grund (tintbar), Schmuck/Federn in Festfarben.
**Pflicht-Test VOR Abgabe:** auf 44px herunterskalieren und croppen — liest
die Silhouette noch als Maya? Wenn nein: Prompt vereinfachen und neu, maximal
drei Runden, danach BLOCKED mit den Proben (Weg A bleibt dann das Ergebnis).
Lizenz-/Herkunfts-Doku nach dem Muster
`packages/web/src/assets/experiences/flower-battle/source/LICENSE-SOURCES.md`.

### mayafig-3 · Sprite-Einbau hinter Option, Vektor bleibt Fallback · Lane minimax-code
**Branch** `feat/mayafig-3-sprite-option` · **Port** 5411 ·
**Dateien:** `ClimberView.ts`, `climberSlots.ts` · **dependsOn:** [mayafig-1, mayafig-2]

Das `sheets`-Plumbing existiert noch (`ClimberViewOptions`, ungenutzt seit
pyrpol-6) — reaktivieren statt neu bauen: optionale Texturen wie im
Sprite-Hydration-Contract (fehlen sie → Vektor-Pfad, der zugleich der
Reduced-Motion-Pfad bleibt). **Die dokumentierte Doppelzeichnungs-Falle
(R11) gilt:** Sprite ODER Vektor, nie beide. Team-Tint nur auf den
Sprite-Körper anwenden und im Crop verifizieren, dass er nicht zum Klotz
wird — exakt daran ist pyrpol-2 gescheitert; scheitert es wieder, BLOCKED
melden und Weg A bleibt.

### mayafig-4 · Maya-Krönung · Lane grok-build
**Branch** `feat/mayafig-4-crown-moment` · **Port** 5412 ·
**Dateien:** `ClimberView.ts`, ggf. `climberCelebrationEffect.ts` ·
**dependsOn:** [mayafig-1]

Der celebrate-Moment bekommt ein Maya-Element: der Sieger-Kletterer erhält
für die Krönung eine **grössere Feder-Krone** (2–3 zusätzliche Feder-Formen,
nur im celebrate-Zustand sichtbar — Muster: `slot.setMarkerVisible` als
Zustands-Schalter). Zurückhaltung: kein neues Effekt-System (§8.1), die
Sparkles bleiben wie sie sind.

---

## P0 · Sofort-Fixliste aus den frischen Screenshots (2026-08-08, Beweisbilder beim Orchestrator)

### p0-flbprev-1 · Garden-Preview: Sieg mit ausgewachsenen Pflanzen zeigen · Lane minimax-code
**Branch** `fix/p0-flbprev-growth` · **Dateien:** nur `packages/web/src/dev/garden-preview-main.ts`
Befund: Bei `?phase=game_complete` sind die Demo-Pflanzen Sämlinge — die
1,1×-Sieger-Skalierung und das Gesicht sind darauf **unsichtbar**; Normal-
und Finale-Screenshot sind identisch. Bei gesetztem `phase=game_complete`
die Demo-Teams mit voller Wachstumsstufe erzeugen. Zusätzlich hängt der
Status-Kasten bei „init Pixi…" — Status-Update nach Diagnose-Ende fixen.
**Abnahme:** Finale-Screenshot unterscheidet sich sichtbar vom Normalbild.

### p0-dsstreak-1 · Orange Partikel-Striche im Tiefsee-Finale · Lane grok-build
**Branch** `fix/p0-dsstreak` · **Dateien:** `packages/web/src/experiences/deep-sea/rendering/deepsea-celebration-effect.ts`
Befund: Bei 700 ms nach der Flanke stehen zwei **lang gezogene orange
Striche** im oberen Bild — vermutlich zu stark gestreckte Celebration-
Partikel; sie lesen als Renderfehler, nicht als Funken. Partikel-Form/
Geschwindigkeits-Streckung prüfen (Konstanten der Datei), auf Funken-Format
bringen. **Abnahme:** Serie 420–1600 ms ohne Strich-Artefakte, Funken lesen
als Funken.

*(bioGlow-Scheiben = W0-Rest `dspol-7`, Sieg-Verstärkung = `pyrfx-2` in
goals-1 — beide hochpriorisiert, nicht neu geplant.)*

---

## POLISH-MAX · Der grosse Politur-Lauf (erweitert P1–P3 aus goals-2/-4)

Das bestehende Politur-Programm (SHOT → KRITIK → SCHNITT → FIX → RE-CHECK,
drei Sessions) bleibt der Motor. POLISH-MAX erweitert ihn:

**Fünf Kritik-Dimensionen** (statt nur §3.2-Allgemein), jede mit Pflicht-Crop:
- **D1 Charakter:** Lesen die Figuren (Kletterer/Fische/Pflanzen) auf
  Ist-Grösse als das, was sie sein sollen? Maya-Look der Kletterer explizit
  gegen die Stil-Referenzen. Crop-Pflicht (R13).
- **D2 Partikel:** jeder Effekt im Standbild UND in der Serie — Form,
  Streckung, Dichte, Abklingen (der Strich-Befund oben ist der Präzedenzfall).
- **D3 Leerlauf:** was zeigt die Szene VOR der ersten Frage und ZWISCHEN
  Fragen — tote Luft benennen.
- **D4 Übergänge:** jede Phasen-Flanke als Serie — hart/weich, demontiert
  etwas sichtbar (der play.tsx-Befund war so einer)?
- **D5 Konsistenz:** die drei Szenen als Familie — Label-Stil, HUD-Position,
  Effekt-Sprache, Häkchen-Idiom einheitlich?

**Verschärfte Messlatte:** mindestens **5 Findings pro Szene und Session**
(statt 3); „ist gut so" bleibt als Gesamturteil unzulässig; P3-Abnahme
unverändert null KRITISCH/WICHTIG offen.

**Neuer Abschluss-Durchgang P-CHAR** (nach mayafig-Einbau, vor Endabnahme):
ein reiner Charakter-Politur-Durchgang über alle Figuren der drei Szenen —
agy-Kritik NUR Dimension D1, mit Vergrösserungs-Crops jeder Figurenart in
jeder Pose, gegen die Referenz und die Stil-Referenzen. Findings → eine
letzte Fix-Welle.

**Einordnung in die Wellen:** P0-Fixliste sofort (vor W2 erlaubt, kleine
Dev-/Effekt-Fixes) · mayafig-1 sofort · mayafig-2 parallel (Orchestrator) ·
mayafig-3/-4 danach · POLISH-MAX-Dimensionen gelten ab P1 · P-CHAR nach
mayafig, vor W5.
