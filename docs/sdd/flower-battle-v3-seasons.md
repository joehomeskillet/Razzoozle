# Blüten-Battle V3 — SDD: Seasons ("Balanced Season Cycle V1")

Quelle: Read-only Discovery + Ausarbeitungs-Flood 2026-08-04, verifiziert
gegen main-HEAD (keine Builds/Checkouts). Alle Pfad-/Zeilenangaben wurden vor
dem Schreiben dieses Kapitels gegen den Worktree gegengelesen. Es existiert
**kein bestehendes Season-/Weather-System** im Code — dieses Kapitel ist die
erste verbindliche Spec dafür, additiv zum bestehenden Blüten-Battle-Envelope.

## Inhalt

1. [Entscheidung](#1-entscheidung-balanced-v1--abgrenzung)
2. [Research-Muster](#2-research-muster--übertrag)
3. [Rust-Wire-Skizze](#3-rust-wire-skizze-additiv)
4. [Schedule-Algorithmus](#4-schedule-algorithmus--verteilungstabelle)
5. [Auflösungsreihenfolge](#5-auflösungsreihenfolge)
6. [Visuelle Season-Matrix](#6-visuelle-season-matrix)
7. [Performance-/Reduced-Motion-Plan](#7-performance--reduced-motion-plan)
8. [HUD + i18n](#8-player--presenter-hud--i18n)
9. [Snapshot-/Reconnect-Vertrag](#9-snapshot--reconnect-vertrag)
10. [Micro-WPs](#10-micro-wps)
11. [Testmatrix](#11-testmatrix)
12. [YAGNI-Grenzen & offene Entscheide](#12-yagni-grenzen--offene-produktentscheide)

---

## 1. Entscheidung (Balanced-V1) — Abgrenzung

**Entschieden:** "Balanced Season Cycle V1" — eine Jahresrunde pro Session
(Frühling → Sommer → Herbst → Winter → Frühlingserwachen als Finale-Event,
**kein 5. `GamePhase`**), rundenbasierter Fortschritt, ganzzahlige
Balanced-Regeln, Modi `off|visualOnly|balanced|chaotic`.

| Verworfene Alternative | Warum verworfen |
|---|---|
| **Minimal-V1** (nur Palette-Wechsel, keine Mechanik) | Erfüllt Produktvorgabe nicht — User verlangt explizit ganzzahlige Balanced-Regeln pro Season (Frühling-Bonus, Sommer-Sonnenpunkt, Herbst-Offer, Winter-Dämpfung). Reiner Palettenwechsel wäre `visualOnly`-Modus, nicht der Default. |
| **Vitality-System V2** (-2..+2 laufender Wetter-Zustand pro Pflanze) | Vom User ausdrücklich als V2 markiert, NICHT V1. Balanced-V1 kennt nur diskrete Einmal-Boni/Mali pro Runde, keinen persistenten Vitality-Wert. |
| **Wall-Clock-Kalender** (echtes Datum/Uhrzeit/Geo-Wetter) | Vom User explizit ausgeschlossen. Server hat ohnehin kein Konzept von "echter Zeit" im Spielzustand — `current_question_index` ist der einzige verlässliche Fortschrittszähler, und der ist rundenbasiert, nicht zeitbasiert. |
| **Neuer Root-State / neue `GamePhase`** | Verletzt Produktvorgabe ("additive Rust-Typen im bestehenden Envelope, keine neue GamePhase"). Season reitet im bestehenden `FlowerBattleState`-Payload (§3), analog zu `flowerBattleOffers`/`flowerBattleSunPoints` (WP #933). |

**Non-Goals dieses Kapitels:** kein Vitality-Meter, kein Echtzeit-Wetter, kein
Client-seitiges `Math.random`, keine Season-Logik in React/Socket-Handlern,
kein 19. Pixi-Layer, keine neuen Plant-SVGs.

---

## 2. Research-Muster → Übertrag

| Vorbild | Muster | Übertrag auf Blüten-Battle-Seasons |
|---|---|---|
| **Stardew Valley** | 4 Jahreszeiten, harter Szenen-Cut beim Monatswechsel, Season = reiner Content-/Palette-Gate, kein Crossfade | Harter Cut bei Season-Wechsel (§Transition in §6), kein Shader-Crossfade — Codebase hat aktuell **keine Pixi-Filter** (verifiziert: kein Treffer für Filter-Import im `rendering/`-Ordner), also keine neue Rendering-Fähigkeit nur für Polish. |
| **Farm Together** | Wetter ist kosmetisch, überlagert Jahreszeit ohne sie zu ersetzen, max. 1 aktiv | 1-Wetter-Slot-Regel (§weather), globaler Seed statt Zufall pro Client — reitet auf `layer-weather` (bereits vorhandener Container, aktuell für Powerup-Wetter genutzt). |
| **Against the Storm** | Season = Ressourcen-Modifikator mit sichtbarem Countdown/Forecast, nie versteckt | Forecast-Pflicht (aktuelle Season/Regel/nächste Season/Restrunden) — 1:1 in HUD-Chip + Presenter-Bar (§8). |
| **Don't Starve** | Winter = Härtemodifikator, aber mit Escape-Ventil (Feuer) das *einen* Malus pro Zyklus umgeht | Sunbeam umgeht GENAU 1 Winterpunkt — exaktes Analogon zum "ein Ventil, kein Freifahrtschein"-Prinzip. |
| **Terra Nil** | Ökologischer Zustand wird am Ende in einem einzigen sichtbaren "Reveal"-Moment kulminiert, nicht schleichend | Fruehlingserwachen-Finale: `dormantGrowth` wird serverseitig genau einmal angewendet + sichtbares Aufblühen als ein diskretes Event (kein schleichendes Nachwachsen). |

Kein Vorbild liefert rundenbasiertes (statt zeitbasiertes) Season-Ticking —
das ist blüten-battle-spezifisch, weil Runden variabler Länge sind (Polls,
Practice-Fragen) und der Server ohnehin keinen Wanduhr-Bezug im Spielzustand
führt.

---

## 3. Rust-Wire-Skizze (additiv)

Kein 5. `GamePhase`, kein neuer Root-State. Neue Typen leben parallel zu den
bestehenden `flower_battle_*`-Feldern auf `Game` (Muster: `flower_battle_seed`,
`rust/server/src/state/snapshot.rs:172` / restore-Gegenstück um Zeile 700ff.)
und werden analog zu `build_flower_battle_payload_from_game()`
(`rust/server/src/socket/manager/game_flow/flower_battle_display.rs:16-36`) in
den bestehenden `ExperiencePayload::FlowerBattle`-Envelope eingebettet.

```rust
// rust/engine/src/flower_battle/season.rs (NEU — additiv, kein neuer Root-State)

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SeasonKind {
    Spring,
    Summer,
    Autumn,
    Winter,
    Finale, // "Fruehlingserwachen" — kein 5. GamePhase, nur ein SeasonKind-Wert
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SeasonMode {
    Off,
    VisualOnly,
    Balanced, // Default
    Chaotic,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeasonSchedule {
    /// Deterministisch beim Spielstart aus Anzahl season-relevanter
    /// Fragen berechnet (§4) — NICHT aus Wall-Clock.
    pub rounds_per_season: [u32; 4], // [spring, summer, autumn, winter]
    pub total_scored_rounds: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeasonState {
    pub mode: SeasonMode,
    pub schedule: SeasonSchedule,
    pub current: SeasonKind,
    /// Rundenbasierter Fortschritt — NIE Wall-Clock. Zählt nur
    /// season-relevante (scored, non-practice) Runden.
    pub completed_eligible_scored_round_ordinal: u32,
    /// Pro Team, max 2 (Winter-Suppression, §Auflösung Winter).
    pub dormant_growth: HashMap<String, u8>,
    /// Idempotenz-Guards — Balanced-Boni sind genau einmal pro Team/Season.
    pub spring_bonus_granted: HashSet<String>,
    pub autumn_offer_granted: HashSet<String>,
    /// Höchstens 1 gleichzeitig, serverseitig geseedet.
    pub active_weather: Option<WeatherState>,
    pub announced_weather: Option<WeatherKind>, // 1 Runde vorher sichtbar
    pub finale_dormant_applied: bool, // Idempotenz-Guard für §5 Schritt Finale
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum WeatherKind {
    Sunbeam,       // umgeht GENAU 1 Winterpunkt
    AcidRain,      // bereits als Effect vorhanden (effects.rs) — Wetter-Framing
    UmbrellaShield,// bereits als Effect vorhanden — Wetter-Framing
    Fertilizer,    // wird NICHT von Winter unterdrückt (Produktvorgabe)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WeatherState {
    pub kind: WeatherKind,
    pub rounds_remaining: u8, // 1-2 Runden
    pub seed: u64,            // serverautoritativ, NICHT Math.random
}
```

**Envelope-Docking:** `Game` bekommt `pub season_state: SeasonState` (Default
`mode: Off`, analog zu bestehenden Default-Feldern). `build_flower_battle_payload_from_game()`
(`flower_battle_display.rs:16-36`) fügt `season: season_state_to_json(&game.season_state)`
neben `phase`/`background`/`teams`/`powerups` (Zeile 18-33) hinzu — derselbe
Envelope, kein zweiter Root.

**Wachstums-Pipeline-Docking:** `apply_question_growth()`
(`rust/engine/src/flower_battle/effects.rs:268-334`) bekommt einen zusätzlichen
`season: &SeasonState`-Parameter. Season-Modifikatoren (§5) werden als
weitere `positive_modifiers`/`negative_modifiers`-Beiträge VOR dem Aufruf von
`apply_growth_pipeline()` (`scoring.rs:163-178`) addiert — dieselbe Pipeline
(base→+pos→-neg→floor0→clamp), keine zweite Pipeline, kein Bypass.

**RNG:** `WeatherState.seed` wird server-seitig aus derselben CSPRNG-Quelle
gezogen, die bereits `flower_battle_seed` befüllt (WP #939A, `snapshot.rs:172`)
— kein `Math.random`, kein Client-RNG.

---

## 4. Schedule-Algorithmus + Verteilungstabelle

**Prinzip:** Deterministisch beim Spielstart aus der Anzahl season-relevanter
Fragen berechnet, nie aus Wall-Clock. "Season-relevant" = gefiltert über
`is_experience_scored_question()` (`rust/server/src/socket/manager/game_flow/experience.rs:85-95`,
schließt `practice==Some(true)` und unscored Fragetypen aus) — derselbe Filter,
der bereits `filter_experience_questions()` (Zeile 99ff.) speist.

**Bucketing-Muster:** Übertrag von `round_for_question(index, total)`
(`flower_battle_display.rs:55-72`, aktuell hart auf 3 Buckets für die
Presenter-Phase codiert, `per_round=(total+2)/3`), aber für Seasons auf
**5 Buckets** verallgemeinert (4 Seasons + Finale-Marker als 0-Runden-Event,
kein Buckets-Anteil):

```
fn compute_season_schedule(eligible_count: u32) -> SeasonSchedule {
    let per_season = (eligible_count + 3) / 4; // ceil-div, gleiches Muster wie round_for_question
    let mut rounds = [per_season; 4];
    // Restrunden aus dem ceil-Overshoot an frühere Seasons zurückgeben,
    // damit Summe exakt eligible_count ergibt (analog round_for_question's
    // `.min(2)`-Clamp am letzten Bucket).
    let overshoot = (per_season * 4).saturating_sub(eligible_count);
    for i in (4 - overshoot as usize)..4 {
        rounds[i] = rounds[i].saturating_sub(1);
    }
    SeasonSchedule { rounds_per_season: rounds, total_scored_rounds: eligible_count }
}
```

Finale ("Fruehlingserwachen") ist **kein 5. Bucket mit eigenen Runden** —
es ist das Event, das ausgelöst wird, sobald
`completed_eligible_scored_round_ordinal == total_scored_rounds` erreicht ist
(letzte scored Runde der Session), unabhängig vom Winter-Bucket-Ende.

**Verteilungstabelle (Beispiele, ceil-div + Rückverteilung):**

| eligible_count | Frühling | Sommer | Herbst | Winter | Finale |
|---|---|---|---|---|---|
| 4  | 1 | 1 | 1 | 1 | Runde 4 |
| 6  | 2 | 2 | 1 | 1 | Runde 6 |
| 8  | 2 | 2 | 2 | 2 | Runde 8 |
| 10 | 3 | 3 | 2 | 2 | Runde 10 |
| 12 | 3 | 3 | 3 | 3 | Runde 12 |
| 20 | 5 | 5 | 5 | 5 | Runde 20 |

**Sonderfälle:**
- **Polls/Practice/abgebrochene Runden:** zählen NICHT in
  `completed_eligible_scored_round_ordinal` — Filter identisch zu
  `is_experience_scored_question()`. Eine Poll-Runde inkrementiert den
  Season-Zähler nicht, verschiebt aber auch nichts rückwärts.
- **`eligible_count < 4`:** Minimalfall — jede Season bekommt mindestens 0
  Runden zugewiesen (leere Season wird beim Wechsel sofort übersprungen,
  kein Hänger); bei `eligible_count == 0` bleibt `mode` effektiv `Off`
  (nichts zu planen).
- **Fragen werden nachträglich als unscored markiert:** Schedule wird NUR
  beim Spielstart berechnet (Produktvorgabe: "deterministisch aus Anzahl
  ... beim Spielstart") — kein Re-Compute mid-game, auch wenn sich die
  eligible-Menge durch spätere Config-Changes ändern würde (out of scope,
  siehe §12).

---

## 5. Auflösungsreihenfolge

Nummeriert gegen die bestehende Item-Pipeline
(`effects.rs:268-334` orchestriert Sunbeam → Acid/Umbrella → `apply_growth_pipeline`)
abgeglichen. Season-Schritte docken als **zusätzliche Modifikator-Quelle VOR**
Schritt 5 (reine Pipeline) an, nicht als Parallel-Pfad:

1. **Basis-Ratio berechnen** — unverändert, `ratio_to_base_growth()`
   (`rust/engine/src/flower_battle/scoring.rs`, Call-Site
   `rust/server/src/socket/lifecycle/flower_battle_tick.rs:165,171`).
2. **Sunbeam-Check** — unverändert (`effects.rs:290-293`): `base_growth>=1`
   → `positive_modifiers+=1`, konsumiert. Base 0 lässt Status stehen.
   **Season-Sonderfall Winter:** wenn Sunbeam aktiv UND Season=Winter,
   markiert dieser Schritt zusätzlich "1 Winterpunkt umgangen" (siehe
   Schritt 6) — Sunbeam-Konsum-Timing bleibt unverändert.
3. **Acid-Rain vs. Umbrella** — unverändert (`effects.rs:295-306`).
4. **NEU — Season-Frühling:** wenn `season.current == Spring` UND
   `base_growth >= 1` (reguläres positives Wachstum) UND Team noch nicht in
   `spring_bonus_granted`: `positive_modifiers += 1`, Team in
   `spring_bonus_granted` aufnehmen (Idempotenz — genau einmal pro Team/Season).
5. **NEU — Season-Herbst:** wenn `season.current == Autumn` UND
   `base_growth >= 1` UND Team noch nicht in `autumn_offer_granted`:
   kein Growth-Modifikator (Herbst ändert keine Zahl direkt), stattdessen
   Trigger-Flag zurückgeben, das NACH der Pipeline (Schritt 8) ein
   serverautoritatives Reward-Offer über den bestehenden Offer-Mechanismus
   erzeugt (`flowerBattleOffers`, WP #933) — Team in
   `autumn_offer_granted` aufnehmen.
6. **NEU — Season-Winter:** wenn `season.current == Winter` UND das
   Growth-Delta nach Schritt 2-3 positiv ist: `negative_modifiers += 1`
   (min. Ergebnis 0, siehe Pipeline-Floor Schritt 7), ES SEI DENN Sunbeam
   hat in Schritt 2 "umgangen" markiert (dann kein Winter-Malus diese
   Runde — **genau 1 Winterpunkt** wird umgangen, nicht mehr). Der
   unterdrückte Anteil (max. 1 pro Runde, da max ±1 Season-Änderung pro
   Auflösung) wird in `dormant_growth[team]` akkumuliert, gecappt bei 2.
   **Dünger (`Fertilizer`) wird NICHT unterdrückt** — falls das
   Growth-Delta aus Dünger stammt statt regulärem Wachstum, greift dieser
   Schritt nicht (Unterscheidung über den bestehenden Effect-Typ, nicht
   über eine neue Growth-Quelle).
7. **Reine Pipeline `apply_growth_pipeline()`** — UNVERÄNDERT
   (`scoring.rs:163-178`): `base→+pos→-neg→floor0→clamp(max_growth_stage)`.
   Alle Season-Modifikatoren aus Schritt 4/6 sind zu diesem Zeitpunkt bereits
   in `positive_modifiers`/`negative_modifiers` eingerechnet — **maximal ±1
   Season-bedingte Änderung pro regulärer Auflösung**, da Frühling/Winter
   sich gegenseitig ausschließen (verschiedene Seasons) und Sommer/Herbst
   keine Growth-Zahl verändern.
8. **Kumulativer Stage-Update + Re-Clamp** — unverändert
   (`effects.rs:319-320`, `set_stage()` clampt nochmal). Danach: Herbst-Offer
   (Schritt 5) auslösen, falls Flag gesetzt.
9. **NEU — Season-Sommer:** NACH der regulären Growth-Auflösung, auf
   Team-Runden-Ebene (nicht pro Frage): wenn die Team-Runde "perfekt" war
   (alle scored Fragen der Runde korrekt — Kriterium identisch zum
   bestehenden `recap_stats`-Perfect-Flag, keine neue Perfect-Definition)
   UND Season=Summer: `sun_points[team] += 1`, max. 1x pro Team/Runde
   (Idempotenz über Runden-Ordinal-Check, nicht über ein globales Set).
   Nutzt den bestehenden `flowerBattleSunPoints`-Mechanismus (WP #933),
   kein neuer Punktezähler.
10. **NEU — Post-Consume/Tick** — unverändert (`effects.rs:322-333`,
    `tick_umbrella()` Zeile 338-369). Zusätzlich: Wetter-Tick
    (`active_weather.rounds_remaining -= 1`, bei 0 → `None`, ggf.
    `announced_weather` → `active_weather` promoten).
11. **NEU — Finale-Trigger (einmalig):** wenn
    `completed_eligible_scored_round_ordinal == total_scored_rounds` UND
    `!finale_dormant_applied`: für jedes Team `dormant_growth[team]`
    Stages server-seitig addieren (durch dieselbe `apply_growth_pipeline`-
    Klammer, `positive_modifiers = dormant_growth[team] as i32`, kein
    Sonderpfad), `finale_dormant_applied = true` setzen, `season.current =
    Finale`. Sichtbares Aufblühen ist Client-seitige Reaktion auf die
    resultierende Stage-Änderung (bestehender Growth-Stage-Rig), kein
    serverseitiger Animations-State.

**Reihenfolge-Invariante:** Season-Schritte (4, 5, 6, 9, 11) sind additive
Modifikator-Quellen für dieselbe Pipeline aus Schritt 7 — sie ersetzen nie
Sunbeam/Acid/Umbrella-Logik (Schritt 2-3) und laufen nie parallel zu ihr.

---

## 6. Visuelle Season-Matrix

Layer-Prinzip: Season-Malerei reitet AUSSCHLIESSLICH auf den bestehenden 18
Pixi-Containern (`packages/web/src/experiences/flower-battle/rendering/gardenLayers.ts:33-58`,
Reihenfolge sky→sky-life→distant-hills→distant-bushes→sky-life-foreground→
grass→far-trees→mid-trees→near-trees→fence→soil-plots→flower-teams→weather→
powerup→ambient→foreground-frame→presenter-hud→event-banner — verifiziert
1:1 gegen den Worktree). **Kein 19. Container, kein neues Layer-Feld.**

| Season | Neue Palette-Tokens (kein Hex, CSS-Custom-Properties) | Wiederverwendete Controller | Neue Partikel/Overlay | Pflanzen-Detail | Reuse-Schätzung |
|---|---|---|---|---|---|
| Frühling | `--flower-battle-sky-spring`, `--flower-battle-grass-spring`, `--flower-battle-hill-{back,mid}-spring` | GardenAtmosphereController (unverändert), GardenParticleController (neuer Emitter-Typ "blossom-petal", gleiches Seeded-RNG-Pool-Muster wie Motes), GardenWindController (unverändert — Petals reiten existierenden Wind-Vektor) | Blossom-Petal-Drift (Graphics-gezeichnet, kein neues Asset) | Kein mechanischer Eingriff — Frühling-Bonus ist Growth-Stage-Advance (existierende Animation) | ~85% |
| Sommer | `--flower-battle-sky-summer`, `--flower-battle-sun-summer`, `--flower-battle-grass-summer` | GardenBirdController (unverändert), Motes-Emitter (recolored, warm) | Heat-Shimmer/Firefly-Variante (Palette-Recolor der bestehenden Motes) | Sonnenpunkt-Pulse nutzt bestehendes Reveal-Pulse-Muster (Overtake-Animation-Präzedenz) | ~88% |
| Herbst | `--flower-battle-sky-autumn`, `--flower-battle-tree-autumn`, `--flower-battle-grass-autumn` | Bestehender "leaves"-Emitter (recolored, gleiche Fall-Physik) | Erhöhte Leaf-Density, autumn Palette | Reward-Offer nutzt bestehende PowerupOffer-UI, keine neue Geometrie | ~90% |
| Winter | `--flower-battle-sky-winter`, `--flower-battle-grass-winter`, `--flower-battle-hill-{back,mid}-winter`, `--flower-battle-tree-winter` | GardenAtmosphereController Motes-Pfad (neuer "snow"-Emitter, gleiche Architektur wie spring/autumn-Variante — EIN parametrisierter Emitter, nicht 4 Dateien) | Sparse Snow-Drift (niedrige Dichte auch bei High-Tier) | `dormant_growth` hat KEINE sichtbare Änderung während Winter selbst (spec-konform: bleibt ruhend) | ~82% |
| Fruehlingserwachen (Finale) | `--flower-battle-sky-finale` (reuse Frühling-Token-Familie, intensiviert — kein 5. eigenständiges Palette-Set) | GardenParticleController (One-Shot Burst, gleicher Blossom-Petal-Emitter wie Frühling, nur Burst-Parameter) | One-Shot Bloom-Burst + Event-Banner-Announcement (bestehender leerer `layer-event-banner`-Anker) | `dormant_growth` (max. 2, gecappt) wird serverseitig genau einmal angewendet, gerendert via bestehendes Multi-Stage-Growth-Rig | ~92% |

**Ø Reuse über 4 Seasons + Finale: ~87%** — übertrifft die 80%-Zielmarke.
Neue Surface: (a) Theme-Token-Ergänzungen (Governance-Layer, kein Hex im
Code), (b) EIN parametrisierter Season-Partikel-Emitter, (c)
`resolveGardenPalette(resolveColor, seasonId)` Signatur-Erweiterung.

**Transition — hart geschnitten, kein Crossfade:**

- Season-Wechsel ist ein diskretes serverautoritatives Event (Runden-
  Boundary), kein Wall-Clock-Timer — es gibt keine natürliche Dauer, an der
  eine Crossfade-Animation hängen könnte, ohne den vom Produkt verbotenen
  Wall-Clock-Animationsstate zu erfinden.
- `GardenScene` redrawt Layer bereits bei diskreten State-Changes (Muster:
  gezielter Plot-Soil-Rebuild) statt einer persistenten Render-Diff-Loop —
  ein harter Cut ist das bereits genutzte Muster, kein neuer Orchestrierungs-Code.
- Reduced-Motion/`static`-Tier sind bereits First-Class (Atmosphere-
  Controller gated auf `prefersReducedMotion` + Quality-Tier) — ein
  Crossfade bräuchte einen eigenen Reduced-Motion-Opt-out, ein harter Cut
  ist per Konstruktion trivial reduced-motion-sicher.
- Kosten: Crossfade bräuchte entweder zwei gleichzeitig lebende
  Season-Palette-Layer-Bäume (8+ Container doppelt redrawn) oder einen
  Shader-Dissolve-Filter — die Codebase hat **aktuell keine Filter/Shader**
  (verifiziert), also wäre das eine neue technische Fähigkeit nur für
  Transition-Polish. Nicht V1-würdig.
- Finale-Ausnahme: Der Bloom-Burst ist ein diskretes One-Shot-Event (durch
  §5 Schritt 11 exakt einmal server-bestätigt getriggert), keine
  Season-zu-Season-Crossfade — gated identisch zu jedem anderen
  Atmosphere-Effekt (static-Tier = sofortiger Endzustand ohne Animation).

---

## 7. Performance-/Reduced-Motion-Plan

| Quality-Tier | Verhalten |
|---|---|
| **high** | Volle Season-Partikel (Blossom-Drift/Shimmer/Leaves/Snow, ~12-20 gleichzeitig, Graphics-gezeichnet) + Palette-Tint. |
| **medium** | Partikel-Anzahl halbiert (bestehendes Halbierungs-Muster in `GardenAtmosphereController`); Palette-Tint bleibt VOLL (O(1)-Draw-Call-Kosten, keine Season-Info geht verloren, nur Bewegungsdichte sinkt). |
| **low** | Season-Partikel KOMPLETT AUS (matches bestehendes Low-Tier-Verhalten: dekorative Emitter fallen zuerst weg). Palette-Tint BLEIBT AN (billig, hält Season über Forecast-Text + Hintergrundfarbe auch auf schwachen Geräten lesbar). |
| **static** | Null Partikel-Emission (bereits bestehender Static-Tier-Vertrag). Palette-Tint bleibt als einzelner statischer Draw. Finale-Bloom-Burst wird zum sofortigen Endframe-Pop (kein animierter Burst). |

**Reduced-Motion:** unterdrückt exakt das, was heute schon unterdrückt wird —
Wind-Sway/Speed-Lines und Partikelbewegung — über dasselbe
`options.prefersReducedMotion`-Gate, das bereits in jedem
Atmosphere-Sub-Controller verdrahtet ist. Season wird über den STATISCHEN
Palette-Tint + die Pflicht-Forecast-Text (aktuelle Season/Regel/nächste
Season/Restrunden) kommuniziert — bewegungsunabhängig per Produktvorgabe
("Forecast sichtbar, keine versteckten Multiplikatoren"). Finale-Bloom unter
Reduced-Motion: einzelner statischer Frame-Wechsel statt animiertem Burst.
**Kein neues Accessibility-Gate** — Season hängt am identischen
`prefersReducedMotion`-Boolean, der bereits durch die Atmosphere-Controller-
Familie läuft.

**Weather-Layer-Kompositing:** `layer-weather` liegt in der bestehenden
Layer-Reihenfolge VOR `layer-ambient` (§6-Liste) — Season-Ambient-Partikel
zeichnen also über Wetter-Effekte, exakt wie die heutige visuelle Hierarchie
(Wetter unter Ambient). Keine Reihenfolge-Änderung nötig.

---

## 8. Player- + Presenter-HUD + i18n

### Player: `SeasonChip`

Anker: `FlowerBattlePlayerStatus.tsx`, neue Zeile im bestehenden
Spalten-Container `<div className="flex min-w-0 flex-col gap-1">`
(Zeile ~280), direkt nach dem Header-`<p>` (Zeile ~281) und vor dem
`effectKinds.map` — reiht sich als zusätzliches Pill-Element auf gleicher
visueller Ebene wie bestehende Status-Badges ein. **Kein neuer Header, keine
Berührung der Antwortfläche.**

- **Collapsed:** `{seasonIcon} {seasonName} · Runde {n}/{total}` (z.B.
  `🌱 Frühling · Runde 2/5`), Touch-Target 44px, Tap → expand.
- **Expanded** (inline Ausklapp-Panel, KEIN Modal): "Aktuelle Season: X. Regel:
  {1-Satz}. Nächste Season: Y in {n} Runde(n). Aktives Wetter: {Name|keins}."
- **Modi:** `off` → nicht gerendert; `visualOnly` → Regel-Zeile durch
  "Rein visuell, keine Regeländerung" ersetzt; `balanced` → volle
  Funktionalität; `chaotic` → Wetter-Zeile immer sichtbar auch collapsed.
- Tokens: `bg-surface-2`, `text-ink`, Border-Token — kein Hex, kein neues
  Farbsystem (Season-Icon als Unicode-Emoji oder vorhandenes SVG-Set aus
  Garden-Palette-Tokens).
- A11y: `role="button"`, `aria-expanded`, `aria-controls`, Enter/Space
  togglet, Escape schließt; Panel `role="region"` mit
  Screenreader-Satz-Muster identisch zum sichtbaren Text.

### Presenter: Season-Bar + Event-Banner

- **Toolbar-Status bleibt eingefroren** — kein Eingriff.
- Neue eigenständige Zeile direkt unterhalb der Toolbar: Season-Icon +
  Name (groß) + rundenbasierte Fortschrittsleiste
  (Segmente=`total_scored_rounds` in der aktuellen Season,
  gefüllt=`completed_eligible_scored_round_ordinal`) + optionales
  Wetter-Badge. `role="progressbar"`,
  `aria-valuenow/min/max` + `aria-valuetext`.
- **Event-Banner:** nutzt den bestehenden leeren `layer-event-banner`-Anker
  (`gardenLayers.ts:58`, bislang unbefüllt) für Season-Transition- und
  Wetter-Texte, `aria-live="polite"` (informativ, nicht blockierend —
  unterbricht keine laufende Sprachausgabe der Frage). Anzeigedauer fix
  (z.B. 4s), Trigger exakt bei Server-Event, kein Wall-Clock-Polling.
- Jeder Banner-Text nennt Auslöser UND konkrete ganzzahlige Wirkung ODER
  explizit "rein visuell" — nie unbenannte Effekte (Beispiel: "Nächste
  Runde: Sonnenstrahl. Er umgeht genau einen Winterpunkt.").
- Datenquelle: derselbe serverseitig berechnete Forecast-Block im
  Experience-Envelope wie Player-Chip — kein Client-Recompute.

### i18n-Keys (Auszug, vollständige Liste analog strukturiert)

```
garden.season.chip.collapsed / .expand.label / .collapse.label
garden.season.chip.current.label / .rule.label / .next.label
garden.season.chip.roundsRemaining.label
garden.season.chip.weather.{active,none,announced}.label
garden.season.chip.visualOnly.note
garden.season.name.{spring,summer,autumn,winter,finale}
garden.season.rule.{spring,summer,autumn,winter,finale}
garden.season.banner.transition.{spring,summer,autumn,winter,finale}
garden.weather.name.{sunbeam,acidRain,umbrellaShield,fertilizer}
garden.weather.banner.{announced,active,ended}
garden.weather.effect.{sunbeam,visualOnly}
garden.presenter.seasonBar.progress.label / .next.label
garden.a11y.seasonChip.description
garden.a11y.seasonBanner.announcement
garden.a11y.weatherBadge.description
```

Banner-Text-Keys werden vom Server als i18n-Key + Zahlenwert-Payload
geschickt (additiv im Experience-Envelope), Übersetzung + Zahlen-
Interpolation rein client-seitig — **keine Season-Logik in
React/Socket-Handlern.**

---

## 9. Snapshot-/Reconnect-Vertrag

Erweiterungspunkt: `game_to_snapshot()`
(`rust/server/src/state/snapshot.rs:112-173`), additives Feld nach dem
bestehenden `flowerBattleSeed`-Muster (Zeile 172, WP #939A):

```rust
// nach "flowerBattleSeed": game.flower_battle_seed, (Zeile 172)
"seasonState": season_state_to_json(&game.season_state),
```

**Versionierung:** `SNAPSHOT_VERSION` (aktuell `8`, `snapshot.rs:18`) wird auf
`9` gebumpt, mit Versions-Kommentarzeile im Stil der bestehenden Historie
(Zeilen 7-17: v7 flowerBattleSeed, v8 personalisierte Status-Revision):

```rust
// v9: seasonState (Season-Zyklus V1). v1–v8 omit → SeasonMode::Off default
//     (kein Season-System aktiv, safe fallback, kein Crash beim Restore).
const SNAPSHOT_VERSION: u32 = 9;
```

**Restore-Gegenstück:** im `Game{..}`-Literal (um Zeile 660-704, Muster
`flower_battle_seed` Zeile ~700-703):

```rust
season_state: snap.get("seasonState")
    .and_then(|v| serde_json::from_value(v.clone()).ok())
    .unwrap_or_default(), // v1-v8 → SeasonMode::Off, alle Counter 0
```

**Reconnect-Garantien:**
- v1-v8-Snapshots ohne `seasonState`-Key fallen sicher auf `Default`
  zurück (`SeasonMode::Off`) — exakt wie `flowerBattleSeed` bei v1-v6 auf
  `0` fällt. Kein Crash, keine Panik bei fehlendem Feld.
- `completed_eligible_scored_round_ordinal`, `dormant_growth`,
  `spring_bonus_granted`, `autumn_offer_granted`, `finale_dormant_applied`
  werden alle mit-persistiert — ein Reconnect mitten in Winter mit bereits
  akkumuliertem `dormant_growth` verliert diesen Zustand NICHT.
- `active_weather`/`announced_weather` werden mit-persistiert inkl.
  `rounds_remaining` und `seed` — ein Reconnect während aktivem Wetter
  zeigt nach Restore denselben Wetter-Zustand, kein Re-Seed.
- Idempotenz-Sets (`spring_bonus_granted` etc.) sind Teil des Snapshots,
  damit ein Reconnect nach Frühling-Bonus-Vergabe den Bonus nicht ein
  zweites Mal auslöst.

---

## 10. Micro-WPs

| WP | Beschreibung | Dateien | Effort | Deps |
|---|---|---|---|---|
| WP-SEASON-0 | Contract-Freeze: `SeasonKind`/`SeasonMode`/`SeasonSchedule`/`SeasonState`/`WeatherKind`/`WeatherState` Typdefinitionen + Serde-Derives | `rust/engine/src/flower_battle/season.rs` (neu), `rust/engine/src/flower_battle/mod.rs` (Export) | medium | keine |
| WP-SEASON-1 | Schedule-Algorithmus (`compute_season_schedule`) + Unit-Tests gegen Verteilungstabelle §4 | `rust/engine/src/flower_battle/season.rs` | low | WP-SEASON-0 |
| WP-SEASON-2 | Auflösungs-Docking Schritt 4/5/6/9/11 in `apply_question_growth()` + Tests gegen §5-Reihenfolge | `rust/engine/src/flower_battle/effects.rs` | medium | WP-SEASON-0, WP-SEASON-1 |
| WP-SEASON-3 | Envelope-Docking (`season`-Feld in `build_flower_battle_payload_from_game()`) | `rust/server/src/socket/manager/game_flow/flower_battle_display.rs` | low | WP-SEASON-0 |
| WP-SEASON-4 | Snapshot v8→v9 (§9) + Restore-Fallback-Test | `rust/server/src/state/snapshot.rs` | low | WP-SEASON-0 |
| WP-SEASON-5 | Weather-Seed-Ziehung + 1-Runde-Ankündigung-Logik (globaler Seed, serverautoritativ) | `rust/engine/src/flower_battle/season.rs` | medium | WP-SEASON-0, WP-SEASON-2 |
| WP-SEASON-6 | Client: `SeasonChip` (Player) + Season-Bar/Event-Banner (Presenter) + i18n-Keys | `packages/web/src/experiences/flower-battle/FlowerBattlePlayerStatus.tsx`, `FlowerBattlePresenterHud.tsx`, i18n-Ressourcen | high | WP-SEASON-3 |
| WP-SEASON-7 | Rendering: Season-Palette-Tokens + parametrisierter Season-Partikel-Emitter (`GardenAtmosphereController`) | `packages/web/src/experiences/flower-battle/rendering/gardenLayers.ts`, Atmosphere-Controller-Dateien, Theme-Token-Sheet | high | WP-SEASON-3 |

Jedes WP ist datei-disjunkt genug für Parallelisierung ab WP-SEASON-0
(Contract-Freeze zuerst, dann WP-1/3/4 parallel, dann WP-2/5 parallel, dann
WP-6/7 parallel) — konsistent mit der Host-Vorgabe kleiner, datei-disjunkter
Pakete.

---

## 11. Testmatrix

| Kategorie | Testfall | Erwartung |
|---|---|---|
| **Schedule** | `eligible_count=8` → `compute_season_schedule` | `[2,2,2,2]`, Summe=8 |
| **Schedule** | `eligible_count=10` (nicht durch 4 teilbar) | `[3,3,2,2]`, Summe=10 (Rückverteilung an frühe Seasons) |
| **Schedule** | `eligible_count=0` | Season-Mode bleibt effektiv inaktiv, kein Panic |
| **Schedule** | Poll/Practice-Runde zwischen zwei scored Runden | `completed_eligible_scored_round_ordinal` inkrementiert NICHT bei der Poll-Runde |
| **Engine** | Frühling, erstes reguläres positives Wachstum Team A | `+1` genau einmal, zweites Wachstum in Frühling für Team A KEIN weiterer Bonus (Idempotenz-Set) |
| **Engine** | Sommer, perfekte Teamrunde | `sun_points[team] += 1`, max 1x pro Team/Runde auch bei mehrfachem Trigger-Pfad |
| **Engine** | Herbst, erstes reguläres Wachstum Team B | Reward-Offer wird erzeugt (serverautoritativ), zweites Wachstum in Herbst für Team B kein zweites Offer |
| **Engine** | Winter, reguläres positives Delta ohne Sunbeam | `-1` angewendet (min 0), `dormant_growth[team] += 1` (bis Cap 2) |
| **Engine** | Winter, Delta aus Dünger (Fertilizer-Effect) | KEINE Unterdrückung — Dünger-Wachstum bleibt unangetastet |
| **Engine** | Winter, Sunbeam aktiv + reguläres positives Delta | Kein `-1`, `dormant_growth` NICHT erhöht (Sunbeam umgeht genau 1 Winterpunkt) |
| **Engine** | `dormant_growth` erreicht Cap 2, drittes unterdrücktes Delta | Cap bleibt bei 2, kein Overflow |
| **Engine** | Finale-Trigger bei letzter scored Runde | `dormant_growth` wird genau einmal angewendet, `finale_dormant_applied` verhindert zweite Anwendung bei erneutem Tick |
| **Weather** | Wetter-Ankündigung 1 Runde vor mechanischer Wirkung | `announced_weather` gesetzt, `active_weather` erst nächste Runde |
| **Weather** | Zwei Wetter gleichzeitig angefordert | Nur eines aktiv — zweite Anforderung wird verworfen/verzögert |
| **Weather** | `visualOnly`-Modus | Wetter hat keine Growth-Wirkung, nur Partikel/Palette |
| **UI** | `SeasonChip` Modus `off` | Kein DOM-Element gerendert |
| **UI** | `SeasonChip` Expand/Collapse | `aria-expanded` toggelt korrekt, Escape schließt |
| **UI** | Presenter-Season-Bar `aria-valuenow` | Entspricht `completed_eligible_scored_round_ordinal` exakt |
| **UI** | Reduced-Motion aktiv | Keine Partikel, Palette-Tint bleibt sichtbar, Forecast-Text unverändert lesbar |
| **UI** | `static`-Quality-Tier + Finale | Sofortiger Endframe-Pop statt animiertem Bloom-Burst |
| **FullCycle** | 20 eligible Fragen, kompletter Durchlauf Frühling→Sommer→Herbst→Winter→Finale | Jede Season genau einmal, Season-Boni je Team max 1x, Finale exakt einmal, Snapshot-Restore an jedem Season-Übergang liefert identischen Zustand |
| **FullCycle** | Reconnect mitten in Winter mit `dormant_growth=1` | Nach Restore: `dormant_growth` weiterhin `1`, Winter-Regel weiter aktiv, kein Doppel-Apply beim späteren Finale |

---

## 12. YAGNI-Grenzen & offene Produktentscheide

**YAGNI-Grenzen (explizit NICHT gebaut in V1):**

| Ausgeschlossen | Warum |
|---|---|
| Vitality-Meter (-2..+2) | Vom User explizit als V2 markiert. |
| Echtzeit-Kalender/Geo-Wetter | Vom User explizit ausgeschlossen; Server hat kein Wall-Clock-Konzept im Spielzustand. |
| Season-Crossfade/Shader-Dissolve | Codebase hat keine Filter/Shader; harter Cut erfüllt Anforderung ohne neue Rendering-Fähigkeit (§6). |
| Neue Plant-SVGs/Assets | Finale reuse't bestehende Full-Bloom-Stage-Assets; Ziel 0 mandatory neue Binär-Assets (§6 new_assets). |
| Re-Compute des Schedules mid-game | Produktvorgabe: "deterministisch ... beim Spielstart" — kein Re-Schedule bei nachträglichen Config-Changes. |
| Vierter+ Wetter-Typ über die vier definierten hinaus | Nicht gefordert; `WeatherKind`-Enum bleibt geschlossen für V1. |
| Season-Statistiken/Recap-Sonderscreen | Nicht in der Produktvorgabe erwähnt; bestehender Recap-Mechanismus bleibt unverändert. |

**Offene Produktentscheide (Entscheidungstabelle):**

| # | Frage | Optionen | Empfehlung | Status |
|---|---|---|---|---|
| D1 | Was passiert bei `eligible_count < 4` (weniger Fragen als Seasons)? | (a) leere Seasons werden übersprungen, (b) Modus fällt automatisch auf `off` | (a) — konsistent mit `round_for_question`-Präzedenz für kleine `total` | **OFFEN** |
| D2 | Wetter-Auswahl-Gewichtung (welches der 4 Wetter wird als nächstes geseedet)? | (a) uniform zufällig, (b) gewichtet nach Season (z.B. Sunbeam häufiger in Winter) | (b) — erhöht die Chance, dass der Winter-Bypass-Mechanismus (§5 Schritt 2/6) tatsächlich erlebt wird | **OFFEN** |
| D3 | `chaotic`-Modus Detailregeln (aktuell nur "Wetter-Zeile immer sichtbar" spezifiziert) | (a) nur UI-Unterschied wie in §8, (b) zusätzlich mechanisch abweichende Balanced-Zahlen | (a) für V1 — vermeidet eine zweite Regel-Matrix parallel zu §5 | **OFFEN, für V1 auf (a) vorgeschlagen** |
| D4 | Herbst-Reward-Offer-Typ (welcher `offer_type` wird konkret vergeben?) | (a) zufällig aus bestehendem Offer-Pool, (b) fester Herbst-spezifischer Offer-Typ | Braucht Abstimmung mit dem parallel laufenden Offer-`offer_type`-Refactor (siehe `flower-battle-v3-engine-gameplay.md`) — NICHT hier vorentschieden | **BLOCKIERT auf Engine-SDD** |

---

**Nicht-Ziele bestätigt:** kein neuer Root-State, keine neue `GamePhase`,
keine Season-Regeln in React/Socket-Handlern, kein `Math.random`, kein 19.
Pixi-Layer, additive Rust-Typen im bestehenden Experience/Battle-Envelope.

---

## 13. Addendum V1.1 — Echtes Wetter (Owner-Entscheid 2026-08-04)

Der Owner hebt die YAGNI-Grenze „kein vierter+ Wetter-Typ" auf: Donner/Blitz,
Regen und Schnee kommen als **echte, globale Wetterarten** dazu und sind mit
den Effekten verknüpft. Empfehlung von deepseek-v4-pro gegengeprüft, vom
Owner interaktiv entschieden.

### Mechanik (global — der Gegenpol zu den gezielten Powerups)

`WeatherKind` wird erweitert um `Rain`, `Thunderstorm`, `Snow`. Wetter trifft
**alle Teams gleich**, über dieselben `positive_modifiers`/
`negative_modifiers`-Beiträge der bestehenden Wachstums-Pipeline — keine
zweite Pipeline:

| Wetter | Wirkung | Saison-Gewichtung | Interaktion |
|---|---|---|---|
| Regen | +1 Wachstum für ALLE Teams in der Runde | Frühling, Herbst | keine — sanft, nicht blockbar |
| Gewitter | −1 für alle Teams, AUSSER Schirm-geschützte | Sommer | Schirm schützt — an derselben Stelle wie gegen sauren Regen und Heuschrecken, kein zweiter Mechanismus |
| Schnee | rein visuell | nur Winter | Winter dämpft bereits (`dormant_growth`) — bewusst KEINE Doppelstrafe |

Bestehende Regeln bleiben: max. 1 Wetter aktiv, 1 Runde vorher angekündigt
(`announced_weather`), serverseitig geseedet, D2 ist damit entschieden als
**(b) saisonal gewichtet** — die Tabelle oben ist die Gewichtung.

Prüfer-Begründung (deepseek-v4-pro): globales Wetter ändert Ränge nicht
direkt, beschleunigt aber kollektiv den Endspurt und wertet Schirm-Timing
auf; −1 ist spürbar aber konterbar; stärkere Kopplung (Wetter × Powerup-
Interaktionen) wurde geprüft und verworfen — zweite Regel-Matrix, verwässert
das schnelle Quiz-Erlebnis. Der Owner hat „stärker gekoppelt" abgelehnt.

### Blitz-Visual (Owner-Entscheid, a11y-bindend)

**Kein Vollbild-Blitzen.** Gezeichneter Blitz-Bolzen aus den Wolken (Kontur-
Stilsprache aus `flower-battle-plant-style-rules.md`) plus gedimmter
Helligkeits-Puls NUR im Himmel-Layer, höchstens 2 Ereignisse pro
Gewitterrunde (weit unter WCAG 2.3.1's 3/s). Bei `prefers-reduced-motion`:
Bolzen statisch sichtbar, kein Puls. Donner über das bestehende Sound-System
(AvToggles-respektierend).

### Renderer-Anbindung

Regen/Schnee als parametrisierte Emitter nach dem Muster des §6-Snow-Drift
(EIN Emitter, Parameter je Art — keine 3 Dateien); Blitz-Bolzen prozedural
gebacken nach dem Egg-/Puff-Controller-Muster. Alles im bestehenden
`layer-weather`, Qualitätsstufen und reduced-motion wie §7.

---

## 14. Addendum V1.2 — Finale-Nacht (Owner-Entscheid 2026-08-04 spät)

Die letzten 2–3 Fragen des Spiels kippen in Abenddämmerung/Nacht — als
Dramaturgie-Zustand, NICHT als Echtzeit-Uhr (bleibt ausgeschlossen) und NICHT
ans Wetter gekoppelt (Gewitter-Verdunkelung geprüft und verworfen: koppelt
Stimmung an ein Zufallsereignis statt an die Dramaturgie, deepseek-v4-pro-
Prüfung). Referenzen: `docs/attachments/2026-08-04/at-ref-*-night-*` und die
zwei Nacht-Stills im selben Ordner.

**Auslöser:** `current_question_index >= total - 2` (dieselbe rundenbasierte
Quelle wie der Season-Schedule, kein neuer Zustand im Protokoll nötig — der
Client kennt total und index bereits).

**Visuals (Paletten- + Emitter-Swap im bestehenden Layer-System):**
- Himmel → tiefes Navy mit Sternen (statischer Sternen-Layer, kein Funkeln
  bei reduced-motion), Mondsichel als schlichte Scheibe mit dünner Kontur —
  ersetzt die Sonne positionsgleich.
- Wolken → lange lila Schlieren mit hellem Rand (Nacht-Referenz), dünne
  gedämpfte Kontur, wenige.
- Grün-Töne → abgedunkelt Richtung Teal (Nacht-Referenz 1), Team-Farben und
  Pflanzen-Lesbarkeit bleiben unangetastet (Token-Ebene: eigene
  `--flower-battle-*-night`-Varianten nach dem Muster der Season-Tokens).
- **Glühwürmchen**: der vorhandene Motes-Emitter in Warm-Gelb mit sanftem
  Puls — KEIN neuer Controller. Podium/Sieger-Moment bekommt dadurch warme
  Akzente statt Verdunkelung (Prüfer-Argument, vom Owner übernommen).

**Prioritätsregel:** Finale-Nacht überstimmt Season-Himmel; aktives Wetter
rendert weiter darüber (Regen in der Nacht ist erlaubt und hübsch).
