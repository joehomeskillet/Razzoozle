# Maya-Pyramide — Modularisierungs-Karte + WP-Zerlegung

**BACKLOG — nicht beauftragt, Planungsstand 2026-08-06.** Neubewertung der
Extraktions-Karten (Client-Referenz §5, Engine-Referenz §3) unter der neuen
Bedingung: **drei Konsumenten** (Flower Battle, Tiefsee-Fischrennen,
Maya-Pyramide). Design: `docs/design/pyramid-maya-design.md`.

Stand der Abhängigkeiten bei Planung (2026-08-06): CORE-1..3
(`_core/{viewport,random,color}`) gemerged (verifiziert: Verzeichnisse
existieren); CORE-4 (`_core/pixi-host/`) in Arbeit (Tiefsee-Szenen-Welle 3);
DeepSea-Payload-Welle 2 (Rust Race-Form) in Arbeit; CORE-5/6 offen.

## 1. Rust — Neubewertung bei drei Spielen

| Kandidat | Entscheid | Begründung |
|---|---|---|
| Offer/Vote generisch (`experience_core::offer_vote`) | **WEITER NEIN** | YAGNI-Gate der Engine-Referenz §3.1 verlangt einen zweiten Konsumenten. Pyramid hat keine Votes/Offers (Nicht-Ziel §7), Tiefsee auch nicht (B pur). Konsumenten-Zahl für dieses Subsystem bleibt 1 — Spiel Nr. 3 ändert daran nichts. |
| Season-Framework-Split (Zahlenmechanik vs. FLB-Regeln) | **WEITER NEIN** | Pyramid hat keine Season-/Wetter-Mechanik (Deko rein visuell, client-seitig). Kein zweiter Konsument der Schedule-/Draw-Mathe. |
| Scoring-Parametrisierung (`GROWTH_RATIO_TIER_*` als Parameter) | **WEITER NEIN** | Pyramid nutzt keine Growth-Tiers und kein `team_round_ratio`: `step` ist Projektion der kumulierten `Player.points` pro Team, `delta` fällt aus der Score-Differenz im Post-Reveal-Fenster ab. Kein Konsument der FLB-Kurve. |
| Effekt-Choke-Point-/Snapshot-Konventionen | **gelten als Doku** | Bereits Konvention (Engine-Referenz §3, S). Pyramid fügt keine Snapshot-Felder hinzu ⇒ kein `SNAPSHOT_VERSION`-Bump, nur Disziplin. |
| Payload-Projektion | **Muster existiert, kein Extrakt** | `ExperiencePayload`-Enum + eigene `build_*_payload_from_game()`-Funktion pro Modus; Envelope/`revision`/Broadcast generisch (Phase-0-Audit §1). Pyramid bekommt seine Variante ersetzt, fertig. |
| **NEU: Post-Reveal-Projektions-Helfer (Server)** | **JA, klein (S) — nach Welle-2-Merge prüfen** | DeepSea-Builder (Welle 2) und Pyramid-Builder brauchen identische Fakten: „bin ich im Post-Reveal-Fenster" + Zugriff `last_round_results` + Game-Seed-Ableitung für `background.seed`. Zweiter Konsument real ⇒ gemeinsamer Helfer in `socket/` (z. B. neben `status_emit.rs`) statt Copy. Gate: nur extrahieren, was Welle 2 tatsächlich dupliziert — entscheidet der Pyramid-Audit-WP am gemergten Code. |
| **NEU: Team-Score-Aggregation** | **Wiederverwendung, kein Neubau** | Team-Summen + Team-Sieger existieren im FLB-Pfad (`check_mode_outcome`/`win_check.rs`). Audit-WP prüft, ob ein kanonischer Helfer existiert und ob er FLB-frei genug ist; sonst kleine pure Funktion im Pyramid-Builder — NICHT die Player-Leaderboard-Duplikat-Falle wiederholen (Phase-0-Audit §1 ⚠️: drei Inline-Duplikate mit abweichenden Tie-Breaks). |

## 2. Client — Neubewertung bei drei Spielen

| Kern | Status | Entscheid für Pyramid |
|---|---|---|
| CORE-1..3 `_core/{viewport,random,color}` | gemerged | direkt nutzen, nichts zu tun. |
| CORE-4 `_core/pixi-host/` | in Arbeit (Tiefsee-Welle 3) | **Voraussetzung.** Pyramid = dritter Konsument = Härtetest der Injektionspunkte; fehlende Punkte werden im Pyramid-Szenen-WP nachinjiziert (kleines CORE-4-Delta-WP, nicht Fork). |
| CORE-5 `_core/svg-bake/` | offen | **Voraussetzung der Pyramid-Asset-Welle** (drei Vecteezy-Vektor-Sets). Falls die Tiefsee-Asset-Phase sie bis dahin nicht gebaut hat, baut die Pyramid-Asset-Welle sie (Token-Map + Raster-Budget als Input, Referenz §5.2) — dann mit zwei realen Token-Maps (`--deep-sea-*`, `--pyramid-*`) als Beweis. |
| CORE-6 Capture-Harness generalisieren | offen | **JA im Preview-WP.** `EXPERIENCE_CAPTURE_*`-Envs, Server-Boot/Ready-Wait/Manifest/Contact-Sheet 1:1, pro Experience Preview-Seite + Beweis-Prädikat + Grid (Referenz §5.2). Pyramid ist zweiter (mit Tiefsee dritter) Konsument. |
| **NEU CORE-7 `_core/atmosphere/`-Basis** | offen | **JA — die Referenz-Bedingung ist erfüllt.** §5.4 Punkt 6 und die Schlusszeile der Client-Referenz („mehr Abstraktion erst bei Spiel Nr. 3") haben die Extraktion explizit auf jetzt vertagt. Ohne sie entsteht die dritte Inline-Kopie des Musters (FLB-Framework + Tiefsee-Inline-Bubbles aus Welle 3 + Pyramid). Scope bewusst schmal: Controller-Contract-Typen (`update(deltaMs)`/`destroy()`/Quality), Noop-Aggregator-Fabrik, Particle-Pool-Basis (fixer Pool, seeded Phasen, Quality-Tabelle als Daten, reducedMotion eingefroren), pure Wind-Mathe (`GardenWindController` ist Pixi-frei). **Fauna/Wetter bleiben je Spiel** (Vogel/Ei/Locust = FLB; Blätter/Fackel-Glut = Pyramid). FLB-Umstellung = eigenes behavior-neutrales WP (bestehende Tests sind das Netz); DeepSea-Retrofit optional später, KEIN Zwang. |
| Display-Shell / HUD / Stage | `shared/` | bereits generisch (Referenz §5.1) — nutzen, keine neue Extraktion. Szenen-Idiome (Label-z-Kontrakt, Edge-Trigger, Sprite-Hydration-mit-Fallback) bleiben Konvention, kein Code-Extrakt. |

## 3. Mikro-WP-Zerlegung

Regeln: 1 WP ≈ 1 Datei ≈ <150 LOC Diff; Tests/Docs/CLI eigene WPs;
Interface-Contract einfrieren (Wave-0), dann parallel; jede Welle ≥3
datei-disjunkte WPs; kleine WPs → Free-Pool zuerst; UI-WPs fahren die
`tokens:*`-Kette verbatim in den Report. Aufwand S/M/L.

### Welle P0 — Audit + Contract-Freeze (read-only/docs, 3 WPs parallel)

| WP | Inhalt | Aufwand |
|---|---|---|
| P0-A | Rust-Audit: `TeamStep`-Consumer-Check (Client + Snapshot-Restore), Team-Score-/Team-Ranking-Quellen (`win_check.rs`), Post-Reveal-Duplikat-Check gegen den gemergten DeepSea-Builder (Welle 2), Game-Seed-Verfahren für `background.seed` | S |
| P0-B | i18n-Inventar `pyramid_climb` (6 Locales), Key-Plan `pyramidPlayerStatus.*`/`pyramidPresenter.*`, Umbenennungs-Text „Maya-Pyramide" | S |
| P0-C | Wire-Contract-Freeze: `PyramidTeamState`/`PyramidPayload`-Felder + Step-Formel als Interface-Doc (Grundlage für parallele P1/P2/P3) | S |

**Gate:** P0-A bestätigt Stub-Freiheit + benennt die wiederzuverwendenden
Helfer, sonst zurück ins Design.

### Welle P1 — Rust-Payload (nach Welle-2-Merge + P0; 4 WPs, datei-disjunkt)

| WP | Inhalt | Aufwand |
|---|---|---|
| P1-A | `protocol/src/experience.rs`: `TeamStep` → `PyramidTeamState`, `PyramidPayload` Race-Form (+ Serde-Attribute) | S |
| P1-B | Server: `build_pyramid_payload_from_game()` (neue Datei neben `flower_battle_display.rs`-Muster) + Pyramid-Arm in `default_payload_for_mode` ersetzen; ggf. Post-Reveal-Helfer-Extraktion aus P0-A | M |
| P1-C | Tests (eigene Datei): Serde-Shape, Determinismus (gleicher State ⇒ gleiche Payload), Reveal-Disziplin (`delta`/`last_ratio` nie pre-Reveal), Monotonie + Clamp + per-Member-Fairness der Step-Formel, Team-Tie-Break | M |
| P1-D | Bindings-Regeneration (ts-rs) + Hand-Mirror in `packages/common/src/types/game/experience.ts` (`PyramidTeamState`, `PyramidState`; `ExperiencePayload` additiv erweitern) | S |

Reihenfolge: A → {B, D} parallel → C (gegen B). `bash rust/gate.sh` als Gate.

### Welle P2 — Client-Foundation (nach P0-C; 4 WPs parallel, unabhängig von P1 dank Contract-Freeze)

| WP | Inhalt | Aufwand |
|---|---|---|
| P2-A | `--pyramid-*`-Token-Familie: `packages/web/src/index.css` + `theme-tokens.ts`-Union (inkl. `--pyramid-ink` von Anfang an) | S |
| P2-B | `experiences/pyramid/rendering/pyramidPalette.ts` + Test (Muster `deepSeaPalette`, Map `satisfies` + Resolver-Loop) | S |
| P2-C | `PyramidDisplay.tsx`-Shell (content-frei, Standings-Streifen) + `ExperienceDisplay`-Branch + Tests; **Generic-Fallback-Fixture von `mode:"pyramid"` auf anderen Fake-Mode umziehen** | M |
| P2-D | i18n-Keys via `locale-sync.mjs apply` + `check` (inkl. de-Rename „Maya-Pyramide") | S |

### Welle P3 — Szene (nach P2 + CORE-4-Merge)

| WP | Inhalt | Aufwand |
|---|---|---|
| P3-A | `pyramidLayers.ts`: Layer-z-Kontrakt (Design §3) + prozedurale Platzhalter (Stufenpyramide als Graphics, Dschungel-Silhouetten, Himmel) | M |
| P3-B | `stepMath.ts`: pure Mathe (Terrassen-Y, Bahn-X pro Team-Slot, Kletterpfad-Interpolation, Clamps) + eigener Test-WP-Anteil hier zulässig (pure Funktionen) | S |
| P3-C | `PyramidScene.ts`: Root, Snapshot-Diff, Edge-Trigger (step/rank/delta-Flanken), Team-Slots per `team_id`, `getE2EIdentity()` | M |
| P3-D | `PyramidScene.test.ts` (eigenes WP, gegen eingefrorene Szenen-API): Layer-Order, Identitäts-Stabilität, je Flanke genau ein Trigger, reduced-motion snapt | M |
| P3-E | `attachPyramidPixiApplication.ts` + Canvas-Mount via `ExperienceCanvasHost` in `PyramidDisplay` (+ CORE-4-Delta-WP falls Injektionspunkt fehlt) | S |
| P3-F | `pyramid-preview.html` + `pyramid-preview-main.ts` (`?teams=2..4&steps=…`), CORE-6-Generalisierung des Capture-Harness hier, falls noch offen | M |

Reihenfolge: {A, B, F-Harness-Gerüst} parallel → C → {D, E, F-Finish}
parallel. **Sichtbarkeits-Gate:** Beweisbild 4 Teams auf unterschiedlichen
Stufen → Owner-Review VOR Welle P4/P5.

### Welle P4 — Atmosphäre (CORE-7; nach P3-Gate)

| WP | Inhalt | Aufwand |
|---|---|---|
| P4-A | `_core/atmosphere/`: Contract-Typen + Noop-Aggregator (aus FLB extrahiert, verhaltensneutral) | S |
| P4-B | `_core/atmosphere/`: Particle-Pool-Basis + Quality-Tabellen-Schema + pure Wind-Mathe | M |
| P4-C | FLB-Umstellung auf die Basis (nur Import-Pfade/Adapter, null Verhaltens-Delta; FLB-Tests = Netz) | M |
| P4-D | Pyramid-Controller gegen die Basis: Blätter, Fackel-Glut, Wolken (+ Glyphen-Puls) | M |
| P4-E | Tests Basis + Pyramid-Controller (eigenes WP) | S |

Reihenfolge: {A, B} parallel → {C, D, E} parallel.

### Welle P5 — Assets (parallel zu P4 startbar: P5-A sofort, Rest nach CORE-5)

| WP | Inhalt | Aufwand |
|---|---|---|
| P5-A | Vecteezy-Zug Sets 3296014/4902462/3024882 (API-Rezept), EPS→SVG, Motiv-Sichtung + finales Mapping, `LICENSE-SOURCES.md` — kein Produktions-Code | M |
| P5-B | CORE-5 `_core/svg-bake/` (falls noch nicht durch Tiefsee existiert): Token-Map + Raster-Budget als Parameter | M |
| P5-C | Struktur/Kulisse einbinden: Bake-Map + Layer-Hydration (Sprite-mit-Fallback-Idiom) | M |
| P5-D | Kletterer-Figuren: Alpha-Maske + Team-Tint, Pose-Mapping | M |
| P5-E | Icon-/Glyphen-Set: HUD-Marker, Terrassen-Deko | S |

Reihenfolge: {A, B} parallel → {C, D, E} parallel.

### Welle P6 — HUD/Player/E2E (nach P4/P5)

| WP | Inhalt | Aufwand |
|---|---|---|
| P6-A | Presenter-HUD-Ergänzungen (`shared/hud/`, Team-Rang-Zeile, Safe-Zones) | S |
| P6-B | Player-Handy-Status-Mini (LWW-Muster aus Audit §2; eigener WP nach Presenter-Gate) | M |
| P6-C | E2E-Helpers `e2e/helpers/pyramid.ts` (Team-Setup wiederverwenden aus FLB-Helpers) | S |
| P6-D | E2E-Spec Vollflow (Reveal-Disziplin-Schritt, Content-Freiheit, reduced-motion; 400-LOC-Budget, Helper ausgelagert) | M |

Reihenfolge: {A, B, C} parallel → D.

## 4. Abhängigkeits-Reihenfolge (gesamt)

```
extern:  DeepSea-Payload-Welle 2 ──► P1        CORE-4 (Tiefsee-Welle 3) ──► P3
P0 (Audit/Freeze) ──► P1 (Rust) ─┐
                 └──► P2 (Client-Foundation) ──► P3 (Szene) ──► [Owner-Gate]
                                                   ├──► P4 (CORE-7 Atmosphäre)
                                                   ├──► P5 (Assets; P5-A jederzeit)
                                                   └──► P6 (HUD/Player/E2E, nach P4/P5)
```

Nicht-Ziele der Karte: kein spekulatives Plugin-System, keine
Rust-Extraktionen über die zwei benannten S-Kandidaten hinaus, kein
DeepSea-Atmosphäre-Retrofit als Pflicht, keine Parametrisierung „auf Vorrat".

## 5. WP-Index (Gitea-Trail, angelegt 2026-08-06, Label `backlog`)

Alle Issues in `agent-claude/Razzoozle`, Titel-Präfix `backlog(pyramid)`,
Body mit BACKLOG-Sperrvermerk (Ausführung erst nach Owner-Freigabe).
Lane-Vorschläge nach Dispatch-Direktive 2026-07-07 (Subscription-first;
kleine mechanische WPs → Free-Pool).

| WP-ID | Issue | Welle | Lane | Effort | Abhängigkeiten |
|---|---|---|---|---|---|
| pyr-p0-a | #1223 | P0 | codex-gpt5 | medium | DeepSea-Welle 2 gemerged |
| pyr-p0-b | #1224 | P0 | groq-reasoner | low | — |
| pyr-p0-c | #1225 | P0 | codex-gpt5 | medium | pyr-p0-a |
| pyr-p1-a | #1226 | P1 | codex-gpt5 | medium | pyr-p0-a (GO), pyr-p0-c |
| pyr-p1-b | #1227 | P1 | cursor-gpt5 | medium | pyr-p1-a, pyr-p0-a/c |
| pyr-p1-c | #1228 | P1 | grok-build | medium | pyr-p1-b, pyr-p0-c |
| pyr-p1-d | #1229 | P1 | or-coder-free | low | pyr-p1-a, pyr-p0-c |
| pyr-p2-a | #1230 | P2 | or-coder-free | low | — |
| pyr-p2-b | #1231 | P2 | nim-coder | low | pyr-p2-a |
| pyr-p2-c | #1232 | P2 | cline-coder | medium | pyr-p0-c, pyr-p2-a/b (ideal p1-d) |
| pyr-p2-d | #1233 | P2 | locale-sync | low | pyr-p0-b |
| pyr-p3-a | #1234 | P3 | codex-gpt5 | medium | pyr-p2-a/b, pyr-p0-c |
| pyr-p3-b | #1235 | P3 | or-qwen3-next | low | pyr-p0-c |
| pyr-p3-c | #1236 | P3 | cursor-gpt5 | high | pyr-p3-a/b, pyr-p0-c |
| pyr-p3-d | #1237 | P3 | grok-build | medium | pyr-p3-c |
| pyr-p3-e | #1238 | P3 | cline-coder | medium | CORE-4, pyr-p3-c, pyr-p2-c |
| pyr-p3-f | #1239 | P3 | antigravity-agy | medium | pyr-p3-c/e (Gerüst früher) |
| pyr-p4-a | #1240 | P4 | codex-gpt5 | medium | — (nach P3-Gate) |
| pyr-p4-b | #1241 | P4 | cursor-gpt5 | medium | pyr-p4-a |
| pyr-p4-c | #1242 | P4 | grok-build | medium | pyr-p4-a/b |
| pyr-p4-d | #1243 | P4 | cline-coder | medium | pyr-p4-a/b, pyr-p3-c |
| pyr-p4-e | #1244 | P4 | nim-coder | low | pyr-p4-b/d |
| pyr-p5-a | #1245 | P5 | grok-build | medium | — (jederzeit) |
| pyr-p5-b | #1246 | P5 | codex-gpt5 | medium | — (vor P5-C/D/E) |
| pyr-p5-c | #1247 | P5 | cline-coder | medium | pyr-p5-a/b, pyr-p3-a |
| pyr-p5-d | #1248 | P5 | cursor-gpt5 | medium | pyr-p5-a/b, pyr-p3-c |
| pyr-p5-e | #1249 | P5 | or-coder-free | low | pyr-p5-a/b, pyr-p3-a |
| pyr-p6-a | #1250 | P6 | cline-coder | low | pyr-p2-c/d, pyr-p3-e |
| pyr-p6-b | #1251 | P6 | cursor-gpt5 | medium | Presenter-Gate, pyr-p1-d, pyr-p2-d |
| pyr-p6-c | #1252 | P6 | codex-gpt5 | low | pyr-p3-e, pyr-p2-c |
| pyr-p6-d | #1253 | P6 | grok-build | medium | pyr-p6-a/b/c, P3 komplett |

Schnitt-Ausnahmen (begründet in den Issues): pyr-p2-b und pyr-p3-b tragen
ihre Tests im selben WP (reine Muster-Kopie bzw. pure Funktionen mit
vollständiger Contract-Spec — ein Split erzeugte nur Leerlauf).
