# Tiefsee-Fischrennen — Design (BINDEND)

**Stand: 2026-08-06.** Owner-Entscheid (AskUserQuestion, 2× bestätigt):
**Modell B pur — Pro-Spieler-Fischrennen; die §1-Fakten des Start-Prompts
(Team-Korallenriff aufs FLB-Rig, 1:1-Battle-Ökonomie) sind gekippt.**
DECISIONS.md: `tiefsee-modell-b-pur-fischrennen-1-fakten-gekippt`.
Grundlage: ChatGPT-Spec (`docs/attachments/2026-08-05/chatgpt-tiefseeschlucht-spec.md`)
mit den Repo-Korrekturen aus `docs/design/tiefsee-start-prompt.md` §5; die
Guardrails aus §4 gelten vollständig. Dieses Dokument ersetzt den Start-Prompt
als Design-Wahrheit für Tiefsee. **Ebenfalls superseded:** die Alt-SDDs
`deep-sea-escape-pixi-motion-sdd.md` + `deep-sea-escape-wp-briefs.md`
(U-Boot-„Tiefsee-Flucht" 2026-07-30 — Ursprung des `ChaseState`-Stubs im
Protocol; deren gültige Wire-/Pfad-Erkenntnisse sind hier eingearbeitet).

## 1. Spielmodell

Jeder Spieler = oranger Cartoon-Fisch in einer Unterwasserschlucht auf dem
Beamer. Quizleistung steuert Bewegung — **rein visuelle Interpretation des
autoritativen Quiz-Zustands, keine eigene Ökonomie, keine Votes, keine
Seasons-Mechanik, keine eigene Punkte-/Sieglogik.**

| Autoritativer Quiz-Fakt (Server) | Sichtbare Reaktion |
|---|---|
| richtige Antwort (nach Reveal) | Schwimmschub vorwärts/tiefer, Blasenspur |
| Antwortzeit-Bonus | Schub-Intensität/-Länge |
| Streak | biolumineszentes Leuchten + Combo-Blasen |
| falsche Antwort (nach Reveal) | Erschrecken, kurz gebremst — KEINE erfundene Strafe |
| keine/späte Antwort | Drift ohne Fortschritt |
| Abgegeben (vor Reveal) | neutrale „konzentriert"-Mimik — nie Korrektheit |
| Rangwechsel | Überholanimation |
| kumulierter Score | Strecke/Tiefe (Fortschritt im Rennen) |
| Spielende | Zieleinlauf exakt in Server-Rangfolge, Tie-Break wie Bestand |

Raubfische/Hindernisse sind **Inszenierung** — sie verursachen nie eigenen
Schaden. **Owner-Entscheid 2026-08-06 (V1-Scope): Reaktions-Inszenierung,
nicht nur Ambient** — Raubfische reagieren auf Reveal-Ereignisse (falsche
Antwort → Hai-Silhouette zieht vorbei / Erschreck-Moment, Drift → Strömung),
strikt post-Reveal (Reveal-Disziplin), rein visuell, ohne Zufalls-Schaden.

## 2. Server-Design (Rust) — minimal, Projektion statt Engine

**Kein neues Regelwerk.** Der Quiz-Kern rechnet bereits Score, Rang,
Antwortzeit, Korrektheit; das Rennen ist eine Payload-Projektion davon.

- **Mode-Slot wiederverwenden:** `ExperienceMode::DeepSeaEscape` existiert
  end-to-end (Manager-Select `ConfigSelectQuizz.tsx`, Allow-List
  `experienceModesEnabled`, `ExperiencePayload::DeepSea` in
  `rust/protocol/src/experience.rs:588`). Der bisherige Payload-Body
  (`ChaseState`-Chase-Meter, Stub „DeepSeaEscape", ohne Produktions-Consumer
  client-seitig) wird durch die Race-Form ersetzt — verifizieren im WP, dass
  wirklich kein Consumer existiert; Snapshot-Disziplin (additiv +
  Safe-Default, `SNAPSHOT_VERSION`-Muster) gilt unverändert.
- **Neuer Payload-Body** (`DeepSeaPayload`), Muster = `FlowerBattlePayload`
  (eigene Variante + eigene `build_deep_sea_payload_from_game()`-Projektion,
  Envelope/`revision`/Broadcast-Pfade sind schon generisch):
  - `players: Vec<DeepSeaPlayerState>` mit `player_id`, `name`, `avatar?`,
    `team_id?`, `rank`, `score`, `streak`, `answered` (vor Reveal ok),
    `last_correct?` (NUR in Post-Reveal-Broadcasts gesetzt — Reveal-Disziplin
    liegt damit serverseitig, der Client KANN nicht leaken),
    `progress: f64` (0..1, kumulierter Score normalisiert; Zieleinlauf =
    Server-Rangfolge).
  - `background: { seed, recipe_version }` (FLB-Muster) für deterministische
    Schluchtdeko; Abschnitts-Index = Frage-Index, kein eigener Zähler.
- **Kein neuer persistenter State:** `progress`/`rank`/`streak` sind aus dem
  bestehenden Spielzustand ableitbar ⇒ Reconnect/Late-Join rehydriert über
  den normalen Snapshot + nächsten Broadcast, kein Doppel-Fisch möglich
  (Identität = `player_id`).
- **Audit-Punkt (Phase 0):** wo Streak + Antwortzeit serverseitig heute exakt
  liegen (`PlayerAnswerRecord`, Leaderboard-Pfad) — vorhandene Werte
  projizieren, nie neu berechnen.
- Determinismus-Regeln der Engine-Referenz §2.5 gelten (Seeds aus
  persistiertem Game-Seed, nie Wallclock außer Deadlines).

## 3. Client-Architektur (`packages/web/src/experiences/deep-sea/`)

Struktur = FLB-Idiome (Client-Referenz), keine neuen Muster erfinden:

- **`DeepSeaDisplay.tsx`** — rein präsentational, content-frei (nie
  Fragetext), brancht in `ExperienceDisplay.tsx` auf `mode === "deepSea"`.
  Safe-Area-Defaults + Stapel: Canvas z=0, Atmosphäre z=5, React-HUD z=20.
- **Pixi-Host** — aus der Modularisierungs-Welle: `_core/pixi-host/`
  (Canvas-Host + Attach generisch, Injektionspunkte per Referenz §5.2:
  Scene-/Asset-Factory, Fallback-Node, Background-Token, Event-Overlays).
  Deep-Sea ist der zweite Konsument, gegen den die Schnittstelle entworfen
  wird. DOM-Fallback: statische Szene (Muster `GardenStaticFallback`).
- **`TrenchScene`** — GardenScene-Idiome: ein stabiler Root, Layer-Stack als
  eigenes Label-Array (z-Kontrakt, Tests hängen an der Reihenfolge), Muster:
  `layer-water-gradient → layer-light-rays → layer-far-rock → layer-bio-decor
  → layer-predators → layer-player-fish → layer-bubbles → layer-foreground
  → layer-presenter-hud`. Snapshot-Diffing + **Edge-Trigger** (Setter feuern
  nur auf Übergängen: Boost bei `progress`/`last_correct`-Flanke, Overtake
  bei `rank`-Flanke, Streak-Glow bei `streak`-Flanke). `updateSnapshot`
  mutiert bestehende Objekte, nie Remount; Reihenfolge-stabile Fisch-Slots
  per `player_id` (Index-Reuse-Muster wie `rebuildPlotsForCount`).
  Viewport: `_core/viewport/` (1920×1080 logisch, cover-fit).
  **Positionsmodell (fremd-geprüft Groq: AGREE, 2026-08-06) — Hybrid:**
  stabile horizontale Bahn pro Fisch (Y seeded aus `player_id`,
  reconnect-stabil), X = normalisierter `progress` (score-relativ zum
  Führenden); Überholen = X-Bewegung ohne Y-Chaos. Ab ~12 Fischen
  Staffelung (Führende detailliert, Rest vereinfacht/gruppiert) —
  **Moduswechsel detailliert↔vereinfacht animiert**, nie als Sprung.
  Benannter Caveat: Fisch-Identität hängt an stabiler `player_id` über
  Reconnects — im Payload-WP verifizieren, dass Reconnect dieselbe
  `player_id` behält (kein Bahn-Sprung).
- **Fisch-Layer** — pro Spieler ein Fisch-Sprite-Ensemble mit
  Mimik-Zustands-Mapping (ChatGPT-Tabelle übernommen): idle / abgegeben /
  richtig / falsch / keine Antwort / Streak / Sieg / Niederlage (nicht
  demütigend). Team-Modus: Teamfarbe als Sekundär-Marker (Flossenband/Aura
  aus `--team-*`-Tokens — Grün-Token-Falle beachten: Team-Tints NIE aus
  Palette-Kanälen), plus Symbol/Label (Gefahr/Team nie nur über Farbe, a11y).
- **Atmosphäre** — Controller-Vertrag der Referenz §2.1 (fixer Pool, seeded
  Mulberry32, reducedMotion bei Konstruktion eingefroren, Quality-Tabelle,
  ein Szenen-Ticker, Noop-Aggregator bei `static`): Blasen-Partikel,
  Licht-Strahlen, Biolumineszenz-Puls, Raubfisch-Silhouetten. Ob gegen
  `_core/atmosphere/` oder als Copy+Anpassen entsteht, entscheidet das
  Extraktions-WP (L-Einstufung, YAGNI-Abwägung dort — Referenz §5.4 Punkt 6).
- **Palette** — Mechanismus aus `_core/color/` + eigener Token-Satz
  `--deep-sea-*` (Petrol→Indigo→Navy-Verlauf, Akzente Cyan/Violett/Bio-Grün,
  Spielerfische Orange, Gegner kaltes Blau; dedizierter `ink`-Kanal von
  Anfang an — Lehre aus der Grün-Token-Falle). Neue Farben NUR als
  semantische Tokens über die Token-Pipeline; kein Hex im Szenen-Code;
  `tokens:*`-Kette ist Gate jedes UI-WPs.
- **Assets** — Vecteezy per API (Key vorhanden): Hai-Set `18977601`, orange
  Cartoon-Fische `224207`; EPS→SVG-Rezept, Lizenz-Eintrag LICENSE-SOURCES.md,
  keine Hotlinks. Bake über `_core/svg-bake/` (`bakeSvgForPixi` mit
  Token-Map-Parameter, `targetRasterSize` ×3-Heuristik); Mimik/Dynamik-FX
  als Alpha-Maske + Tint (Faustregel der Referenz §2.3). Fallback: Szene
  bleibt mit prozeduralen Graphics-Platzhaltern grün (Sprite-Hydration-
  mit-Fallback-Idiom).
- **HUD** — kein Sonder-HUD: `experiences/shared/hud/` + bestehende
  Punkte/Rang/Timer/Counter-Anzeigen; Safe-Zones wie FLB, bewegte Fische
  verdecken nie Frage/Timer/Controls (Guardrail §4).
- **Player-Handy** — eigener Fisch + Zustand + kurze Reveal-Reaktion,
  Antwort-Controls haben immer Vorrang; KEIN Geschicklichkeits-Input.
  **Owner 2026-08-06: Player-Mini ist V1-Scope** — Reihenfolge bleibt
  Presenter zuerst, Player-Fisch-Ansicht als eigener WP nach dem
  Presenter-Gate, aber vor dem V1-Abschluss.
- **a11y/Motion** — Deko `aria-hidden`, Live-Regions für Statuswechsel,
  reduced-motion vollständig (statisch-sichtbar-Muster, Transitions snappen),
  keine schnellen Blinkeffekte, Kontraste im Designsystem.
- **Beweis-Harness** — generalisierter Capture-Harness
  (`EXPERIENCE_CAPTURE_*`, eigene Preview-Seite `deep-sea-preview.html`,
  Beweis-Prädikat über Szenen-Graph-Labels statt Pixel-Raten, zwei
  unabhängige Signale pro Probe); E2E nach FLB-Muster inkl.
  Content-Freiheits-Gate und Reveal-Disziplin-Schritt.

## 4. Wiederverwendung / Modularisierungs-Welle (VOR dem Bau)

Durch B pur schrumpft die Rust-Extraktion auf **null**: Offer/Vote-,
Season- und Growth-Framework haben keinen zweiten Konsumenten ⇒ die
YAGNI-Gates der Engine-Referenz §3.1 greifen (nicht spekulativ extrahieren).
Rust-seitig braucht Tiefsee nur die ohnehin generischen Muster: Envelope-
Variante, Snapshot-Disziplin, Determinismus-Konventionen (Doku, kein Refactor).

Client-Welle nach Referenz §5.4, Reihenfolge:

| WP | Inhalt | Aufwand |
|---|---|---|
| CORE-1 | `_core/viewport/` (fitLogicalViewport, computeVisibleLogicalRect, logicalSize als Parameter) | S |
| CORE-2 | `_core/random/` (Mulberry32-SeededRandom konsolidieren, Forbidden-Use-Doku mit) | S |
| CORE-3 | `_core/color/` (resolveThemeColor unverändert verschieben) | S |
| CORE-4 | `_core/pixi-host/` (Injektionspunkte §5.2) — zeitgleich mit erstem Deep-Sea-Szenen-WP entwerfen | M |
| CORE-5 | `_core/svg-bake/` (Token-Map + Raster-Budget als Input) | M |
| CORE-6 | Capture-Harness generalisieren | M |
| — | `_core/atmosphere/` | L — Entscheid im WP (Copy+Anpassen zulässig) |

FLB wird auf die Kerne **umgestellt** (Import-Pfade, kein Verhaltens-Delta;
Gates + bestehende Tests sind das Netz), nicht kopiert.

## 5. Risiken + frühe Gates (testen, nicht rückblicken)

1. **Beamer-Clutter ab ~12+ Spielern** — Staffelung/Bahnen-Cluster, Führende
   detailliert, Rest vereinfacht, kein Y-Stapeln; Strategie im ersten
   Szenen-WP anlegen, nicht nachrüsten.
2. **30-Spieler-Performance-Gate** (Owner 2026-08-06: Zielgröße ~30,
   Schulklasse) — früher Prototyp-Test (Preview-Harness mit 30 simulierten
   Fischen, Reveal-Burst) BEVOR Fisch-Layer-Politur.
3. **Reveal-Disziplin** — serverseitig erzwungen (`last_correct` nur
   post-Reveal); E2E-Schritt prüft Presenter VOR Auflösung.
4. **Payload-Stub-Ersatz** — verifizieren, dass `ChaseState` wirklich
   consumer-frei ist (Client + Snapshot-Restore) bevor der Body ersetzt wird.

## 6. Phasen (je Phase Mikro-WPs, Owner-Beweisbilder an den Sichtbarkeits-Gates)

0. **Audit** (read-only): Streak/Antwortzeit/Leaderboard-Quellen serverseitig;
   ChaseState-Consumer-Check; i18n-Namespace-Plan („Tiefseeschlucht", 6 Locales).
1. **Modularisierungs-Welle** CORE-1..3 (S, parallel), dann CORE-4/5 mit dem
   Deep-Sea-Gerüst, CORE-6 sobald erste Szene sichtbar.
2. **Payload-WP** (Rust): DeepSeaPayload-Race-Form + Projektion + Tests
   (Serde-Shape, Reconnect, Reveal-Disziplin) + Bindings-Regeneration.
3. **Szenen-Gerüst**: TrenchScene + Layer-Stack + Palette/Tokens +
   Preview-Harness ⇒ erstes Beweisbild.
4. **Fisch-Layer**: Slots, Mimik-Mapping, Edge-Trigger, Overtake,
   Raubfisch-Reaktions-Inszenierung (Reveal-Flanken) ⇒ 30-Spieler-Gate.
5. **Assets**: Vecteezy-Zug + Bake + Lizenz-Doku (Platzhalter bis dahin).
6. **HUD/Manager/i18n + Player-Mini**: Display-Branch, Manager-Texte,
   Locales; Player-Mini-Fisch (eigener WP, nach Presenter-Gate, V1-Scope).
7. **E2E + Politur**: Vollflow, Content-Freiheit, reduced-motion, Team-Modus.

## 7. Nicht-Ziele (explizit)

Keine zweite Punktewährung/Sieglogik · keine Votes/Offers/Powerups · keine
Seasons-/Wetter-Mechanik (Strömungs-Deko ist rein visuell) · kein
Geschicklichkeits-Gameplay · keine neuen Runtime-Dependencies · kein
Korallenriff-Rig / keine SkeletonPlant-Wiederverwendung · keine spekulative
Rust-Extraktion · Player-Handy-Fischszene erst nach Presenter-Gate.
