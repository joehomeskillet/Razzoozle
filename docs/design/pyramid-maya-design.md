# Maya-Pyramiden-Map (PyramidClimb) — Design

**BACKLOG — nicht beauftragt, Planungsstand 2026-08-06.** Drittes Spiel neben
Flower Battle und dem Tiefsee-Fischrennen. Struktur-Vorbild:
`docs/design/tiefsee-fischrennen-design.md` (dessen §4-Guardrails gelten hier
sinngemäß). Faktenbasis: `docs/design/tiefsee-phase0-audit.md` (Emit-Generik,
Projektions-Quellen), `docs/sdd/experience-client-framework-reference.md` §5,
`docs/sdd/flower-battle-engine-reference.md` §3. Alle Code-Anker am 2026-08-06
auf main verifiziert. [Client-Vertrag](pyramid-wps/contracts/client-contract.md)
und [Wire-Vertrag](pyramid-wps/contracts/wire-contract.md) legen die Schnittstellen fest.

## 1. Spielmodell

Team-Modus bleibt Pflicht (`requiresTeams: true` in
`ConfigSelectQuizz.tsx:69-77` unter `configurations/`; Server-Soft-Gate
`teamSetupIncomplete` in `game_flow/experience.rs:60-95` — beides unverändert).
2–4 Teams klettern eine Maya-Stufenpyramide (frontale Ansicht, breite
Treppenflucht, eine vertikale Kletter-Bahn pro Team; 4-Team-Maximum wie FLB
`computePlotAnchors`). **9 Terrassen + Tempelplattform** (El-Castillo-Motiv):
`step` 0..9, Stufe 9 = Tempel.

Kletter-Höhe = **reine Projektion des autoritativen Quiz-Zustands** über
`team_steps` — keine eigene Ökonomie, keine Votes, keine Seasons, keine eigene
Punkte-/Sieglogik (FLB-/Tiefsee-Guardrails):

| Autoritativer Quiz-Fakt (Server) | Sichtbare Reaktion |
|---|---|
| Team-Rundenergebnis gut (`delta > 0`, post-Reveal) | Team-Figur klettert `delta` Stufen hoch (Kletter-Animation, Staub/Blätter-Puff) |
| Team-Rundenergebnis schwach (`delta == 0`, post-Reveal) | Verschnaufen/Schweiß-wischen — KEINE Strafe, **nie Abstieg** (Steps sind monoton, weil kumulierte Punkte monoton sind) |
| Mitglieder haben abgegeben (vor Reveal) | neutrale „bereit"-Pose, Abgabe-Zähler am Team — nie Korrektheit |
| Rangwechsel | Überhol-Marker (Feder-Banner wechselt zum führenden Team) |
| kumulierter Team-Score | Stufen-Höhe (`step`) |
| Spielende | Schlussbild exakt in Server-Team-Rangfolge; Sieger-Team betritt die Tempelplattform |

Inszenierung (Dschungel, Fackeln, Vögel, Glyphen-Aufleuchten) ist rein
visuell und verursacht nie Schaden; Reaktions-Inszenierung strikt
post-Reveal (Reveal-Disziplin wie Tiefsee).

## 2. Server-Design (Rust) — Projektion statt Engine, kein Tick

**Kein neues Regelwerk, kein Lifecycle-Tick, kein persistenter State.**
Muster = DeepSea-Race-Form (Payload-Welle 2): zustandslose Projektion pro
Emit über die fertige Emit-Generik (`ExperienceTransition`-Envelope,
`build_experience_transition()` mit einziger Einhängestelle
`status_emit.rs:225`, `EXPERIENCE_REVISION`, Post-Reveal-Gates — Audit §1).

- **Stub-Ersatz:** heutiger Body `PyramidPayload { team_steps: Vec<TeamStep> }`
  (`protocol/src/experience.rs:630-632`, `TeamStep{team_id,step,delta}`
  Zeilen 81-85, Enum-Variante :618 — Anker nach Welle-2-Merge) wird nur in
  `default_payload_for_mode()` mit `vec![]` gebaut
  (`rust/server/src/socket/status_emit.rs:291-293`) — toter Wire-Stub analog dem inzwischen
  ersetzten `ChaseState` (DeepSea-Race-Form ist GEMERGED:
  `game_flow/deep_sea_display.rs` = 1:1-Vorbild für den Pyramid-Builder).
  Im Payload-WP verifizieren, dass `TeamStep` client- und snapshot-seitig
  consumer-frei ist (Tiefsee-Präzedenz: nur Enum-Literal + Fixtures), dann
  Body ersetzen. Feldname `team_steps` bleibt (Owner-Vorgabe: `team_steps`
  treibt die Kletter-Höhe), Elementtyp wird reicher:

  ```
  PyramidPayload {
    team_steps: Vec<PyramidTeamState>,   // ersetzt TeamStep
    step_count: i32,                     // 9 — Client rendert Terrassen daraus
    background: PyramidBackground { seed, recipe_version },  // FLB-Muster
  }
  PyramidTeamState {
    team_id, name,
    rank: i32,            // Team-Rang (Score desc; Tie-Break deterministisch, s.u.)
    score: i32,           // kumulierte Team-Punkte (Summe Player.points der Mitglieder)
    step: i32,            // 0..=step_count, monoton
    delta: i32,           // NUR im Post-Reveal-Fenster > 0 möglich; pre-Reveal immer 0
    answered_count: i32,  // Abgaben vor Reveal ok (neutral)
    member_count: i32,
    last_ratio: Option<f64>, // Anteil korrekter Mitglieder — NUR post-Reveal gesetzt
  }
  ```

- **Step-Formel (Prinzip; Feinjustierung im Payload-WP):** fixes Gipfel-Ziel
  aus der Quiz-Form, nicht relativ zum Führenden (kein Gummiband):
  `team_avg = score / max(1, member_count)` (Fairness bei ungleichen
  Teamgrößen), `target = gewertete Fragen × Max-Punkte/Frage`
  (`is_experience_scored_question`-Zählung), `step =
  round(team_avg / target × step_count)`, geklemmt 0..=step_count.
  Monoton, deterministisch, zustandslos.
- **Reveal-Disziplin serverseitig erzwungen** (Tiefsee-Muster):
  `delta`/`last_ratio` werden ausschließlich im Post-Reveal-Fenster aus
  `last_round_results` (`engine/src/state/results.rs:4-15`, flüchtig —
  Audit §1) abgeleitet: `delta = step(score) − step(score − Runden-Punkte)`.
  Pre-Reveal: `delta = 0`, `last_ratio = None` — der Client KANN nicht leaken.
- **Rang/Tie-Break:** Teams nach `score` absteigend, Tie-Break `team_id`
  aufsteigend — deterministisch. Audit-WP prüft, ob eine kanonische
  Team-Ranking-Helper-Funktion existiert (`win_check.rs`/`team_scores`-Pfad
  aus `check_mode_outcome`) und nutzt sie statt einer Neuberechnung
  (Duplikat-Falle der Player-Leaderboards, Audit §1 ⚠️).
- **Kein Tick, kein Snapshot-Feld:** alles aus bestehendem Zustand ableitbar
  ⇒ Reconnect/Late-Join über normalen Snapshot + nächsten Broadcast, kein
  `SNAPSHOT_VERSION`-Bump. Der `ModeOutcome`-Hook-Contract
  (`engine/src/state/mod.rs:31-40`, Docking #884) bleibt V1 ungenutzt —
  kein Early-Finish; das Spiel endet mit dem Quiz (Nicht-Ziel §7).
- **Background-Seed:** `background.seed` aus dem persistierten Game-Seed nach
  dem Verfahren, das Payload-Welle 2 (DeepSea) etabliert — Pyramid kopiert
  exakt dieses Muster (Abhängigkeits-Fakt, nicht neu entwerfen).
- **Einhängestelle:** nur der Pyramid-Arm von `default_payload_for_mode`
  wird durch `build_pyramid_payload_from_game()` ersetzt (+ Post-Reveal-Pfad);
  Envelope/Transport unberührt. Bindings-Regeneration (ts-rs) im selben WP.

## 3. Client-Architektur (`packages/web/src/experiences/pyramid/`)

Struktur = FLB-/Tiefsee-Idiome, keine neuen Muster:

- **`PyramidDisplay.tsx`** — rein präsentational, content-frei (nie
  Fragetext), brancht in `ExperienceDisplay.tsx` auf `mode === "pyramid"`.
  Safe-Area-Defaults + Stapel Canvas z=0 / Atmosphäre z=5 / React-HUD z=20;
  `shared/stage/` nutzen. ⚠️ Tiefsee-Welle 3 hat den
  Generic-Fallback-Test auf `mode: "pyramid"` umgestellt
  (Plan Task 2 Step 3) — der Pyramid-Branch-WP muss diese Fallback-Coverage
  auf einen anderen Fake-Mode umziehen, sonst stirbt sie still.
- **Pixi-Host:** `_core/pixi-host/` (CORE-4, entsteht in Tiefsee-Welle 3) —
  Pyramid ist der **dritte Konsument** und der Härtetest der Schnittstelle.
  DOM-Fallback: statisches Pyramiden-Standbild mit Team-Positionen
  (Muster `GardenStaticFallback`).
- **`PyramidScene`** — GardenScene-/TrenchScene-Idiome: ein stabiler Root,
  Layer-Stack als Label-Array (z-Kontrakt, Tests hängen an der Reihenfolge):
  `layer-sky → layer-sun → layer-jungle-far → layer-jungle-mid →
  layer-pyramid → layer-glyph-decor → layer-team-climbers →
  layer-jungle-foreground → layer-particles → layer-presenter-hud`.
  Snapshot-Diffing + Edge-Trigger (Setter nur auf Flanken: Climb bei
  `step`-Flanke, Überhol-Marker bei `rank`-Flanke, Verschnaufen bei
  `delta == 0`-Post-Reveal-Flanke — Flankenerkennung über `last_ratio`
  none→some). `updateSnapshot` mutiert bestehende Objekte, nie Remount;
  Team-Slots per `team_id` (Index-Reuse wie `rebuildPlotsForCount`).
  Viewport: `_core/viewport/` (1920×1080 logisch, cover-fit). Stufen- und
  Bahn-Geometrie als **pure Mathe-Modul** (`stepMath.ts`: Terrassen-Y aus
  `step_count`, Bahn-X aus Team-Slot, Kletterpfad-Interpolation) — pur
  testbar, deterministisch, kein `Math.random()` (`_core/random/` seeded).
  Max 4 Teams ⇒ kein Clutter-/30-Entity-Problem wie beim Fischrennen.
- **Team-Kletterer** — pro Team ein Figuren-Ensemble mit Pose-Mapping:
  idle / bereit (abgegeben) / klettern / verschnaufen / jubeln (Gipfel) /
  Schlussbild (Niederlage nicht demütigend — Terrassen-Rast statt Sturz).
  Teamfarbe als Sekundär-Marker aus `--team-*`-Tokens (Grün-Token-Falle:
  Team-Tints NIE aus Palette-Kanälen), plus Team-Label/Symbol — Information
  nie nur über Farbe (a11y).
- **Atmosphäre** — gegen die neue `_core/atmosphere/`-Basis (Extraktion jetzt
  gerechtfertigt, Begründung in der Modularisierungs-Karte §2): treibende
  Blätter, Fackel-Glut auf den Terrassen, ziehende Wolken, Glyphen-Puls.
  Controller-Vertrag der Client-Referenz §2.1 (fixer Pool, seeded Mulberry32,
  reducedMotion bei Konstruktion eingefroren, Quality-Tabelle, ein
  Szenen-Ticker, Noop-Aggregator bei `static`).
- **Palette** — Mechanismus aus `_core/color/` + eigener Token-Satz
  `--pyramid-*`: Sandstein/Ocker/Terracotta für Stein, sattes Dschungel-Grün,
  Türkis-Himmel, Gold/Jade-Akzente, Fackel-Orange — und **dedizierter
  `--pyramid-ink`-Kanal von Anfang an** (Lehre Grün-Token-Falle,
  `gardenPalette.ts:77-87`). Neue Farben NUR als semantische Tokens über die
  Token-Pipeline; kein Hex im Szenen-Code; `tokens:*`-Kette ist Gate jedes
  UI-WPs (verbatim in den Report).
- **HUD** — kein Sonder-HUD: `experiences/shared/hud/` + bestehende
  Rang/Timer/Counter-Anzeigen; Safe-Zones wie FLB, Kletterer verdecken nie
  Frage/Timer/Controls.
- **Player-Handy** — Team-Status-Mini (eigene Stufe, Team-Rang, kurze
  Reveal-Reaktion), Antwort-Controls immer Vorrang, KEIN
  Geschicklichkeits-Input. Vorlage: Player-Status-Muster aus dem
  Phase-0-Audit §2 (`player.ts:365-381` LWW + Gate-Render). Reihenfolge:
  Presenter zuerst, Player-Mini als eigener WP nach dem Presenter-Gate.
- **a11y/Motion** — Deko `aria-hidden`, Live-Region für Rang-/Stufenwechsel,
  reduced-motion vollständig (Kletter-Transition snapt, statisch-sichtbar),
  keine schnellen Blinkeffekte.
- **Beweis-Harness** — `pyramid-preview.html` (+ `pyramid-preview-main.ts`)
  gegen den generalisierten Capture-Harness (CORE-6; falls bei Baustart noch
  nicht existiert, wird er hier generalisiert — zweiter Konsument).
  Beweis-Prädikat über Szenen-Graph-Labels (`layer-pyramid`,
  `climber-<team_id>`), zwei unabhängige Signale pro Probe; E2E nach
  FLB-Muster inkl. Content-Freiheits-Gate und Reveal-Disziplin-Schritt.

## 4. Asset-Mapping (Vecteezy, Owner-benannt — lizenzieren, nicht hotlinken)

Rezept: Memory `reference_vecteezy_api` (Bearer-Key + Account-ID im Pfad,
v2 resources download → url → zip; EPS→SVG via gs + pdftocairo; ~1.2 s
Rate-Limit-Sleep). Lizenz-Doku:
`packages/web/src/assets/experiences/pyramid/source/LICENSE-SOURCES.md`
(Format-Vorlage flower-battle). Bake über `_core/svg-bake/` (CORE-5,
Voraussetzung) mit `--pyramid-*`-Token-Map + ×3-Raster-Heuristik; dynamische
team-getönte Figuren als Alpha-Maske + `sprite.tint` (Faustregel Referenz
§2.3). Bis zur Asset-Welle: prozedurale Graphics-Platzhalter (Stufenpyramide
ist als Graphics trivial — Szene bleibt ohne Assets grün).

| Set | Vecteezy-ID | Vorläufige Verwendung (final nach Sichtung im Asset-WP) |
|---|---|---|
| maya civilization cartoon set | 3296014 | **Figuren + Belebtes:** Team-Kletterer-Posen (Alpha-Maske + Team-Tint), Jubel/Verschnaufen-Mimik, ggf. Tier-Deko |
| maya civilization set | 4902462 | **Struktur + Kulisse:** Pyramide/Tempel, Stufen-Texturen, Stelen, Masken, Dschungel-Deko (statisch, `bakeSvgForPixi` mit Palette) |
| maya culture icon set | 3024882 | **Icons/Glyphen:** HUD-Symbole, Glyphen-Deko an Terrassen, Rang-/Event-Marker (Überhol-Feder, Gipfel-Sonne) |

Fallback: Ressourcen können API-unavailable sein (Präzedenz 51287681) →
Alternativen suchen + Owner-Auswahl, nicht raten.

## 5. i18n

`selectQuizz.experienceMode.options.pyramid_climb.{name,description}`
existiert in allen 6 Locales; de-Name auf **„Maya-Pyramide"** umbenennen
(reiner Content-Change, analog „Tiefseeschlucht"). Neue Gruppen nach
FLB-Vorlage: `pyramidPlayerStatus.*` (game.json), `pyramidPresenter.*`
(experience_hud.json); keine Vote-Dialog-Keys (keine Votes). Keys NIE von
Hand — `node scripts/locale-sync.mjs apply` + `check` (Paritäts-Gate).

## 6. Risiken + frühe Gates (testen, nicht rückblicken)

1. **Stufen-Geometrie/Lesbarkeit** — frontal mit 4 Bahnen auf einer
   Treppenflucht muss auf dem Beamer sofort lesbar sein (wer führt?).
   Erstes Beweisbild direkt nach dem Szenen-Gerüst-WP mit 4 simulierten
   Teams auf unterschiedlichen Stufen; Owner-Review vor Figuren-Politur.
2. **Step-Normalisierung** — Gipfel-Ziel bei kurzen Quizzes/Practice-Fragen
   und ungleichen Teamgrößen: Property-Tests im Payload-WP (Monotonie,
   0..=step_count-Clamp, per-Member-Fairness, Determinismus gleicher State
   ⇒ gleiche Payload).
3. **Reveal-Disziplin** — serverseitig erzwungen (`delta`/`last_ratio` nur
   post-Reveal); E2E-Schritt prüft Presenter VOR Auflösung.
4. **`TeamStep`-Stub-Ersatz** — Consumer-Check (Client + Snapshot-Restore)
   bevor der Body ersetzt wird (Tiefsee-Präzedenz sagt consumer-frei, für
   Pyramid separat verifizieren).
5. **CORE-4-Schnittstellen-Lücken** — dritter Konsument kann Injektionspunkte
   aufdecken, die FLB/Tiefsee nicht brauchten: Canvas früh mounten
   (im Szenen-Gerüst-WP), nicht erst bei Politur.
6. **Fallback-Test-Kollision** — Tiefsee-Welle 3 nutzt `mode: "pyramid"` als
   Generic-Fallback-Fixture; Branch-WP muss die Coverage umziehen (§3).
7. **Vecteezy-Verfügbarkeit** — Sets vor der Asset-Welle per API sichten;
   bei Nichtverfügbarkeit Owner-Auswahl von Alternativen.

## 7. Nicht-Ziele (explizit)

Keine zweite Punktewährung/Sieglogik · keine Votes/Offers/Powerups · keine
Seasons-/Wetter-Mechanik (Dschungel-Deko rein visuell) · kein Abstieg/keine
Strafen (Steps monoton) · kein Early-Finish über `ModeOutcome` in V1
(Docking-Punkt #884 bleibt offen) · kein Geschicklichkeits-Gameplay · keine
neuen Runtime-Dependencies · keine spekulative Rust-Extraktion
(Offer/Vote/Season bleiben FLB — Begründung in der Modularisierungs-Karte) ·
Player-Handy-Ansicht erst nach Presenter-Gate · kein Manager-Umbau
(`requiresTeams` + Soft-Gate bleiben wie sie sind).
