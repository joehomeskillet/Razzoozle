# Flower-Battle Rust-Engine — verbindliche Referenz

**Stand: 2026-08-05, main @ `6175de2cb`.** Diese Referenz beschreibt den
**tatsächlichen Code-Stand** nach dem Merge von Seasons V1 (WP-SEASON-0..1E),
`locust_swarm` (WP-LOCUST-1/2), dem Vote-Lifecycle-Fix #1208, der finalen
AAA-Pflanzen-Skelett-Rendering-Pipeline, Vendor-Deko und der Brand-Welle. Sie
ist **nicht** identisch mit den SDD-Dokumenten in diesem Verzeichnis — SDDs
sind Planungsartefakte, teils Wochen alt, teils nie exakt so umgesetzt.
Wo Code und SDD auseinanderlaufen, steht das hier explizit dabei
(**SDD-Korrektur**-Marker).

> Konkretes Beispiel für den Aufwand einer SDD-Prüfung: die Frontend-SDD
> `flower-battle-v3-engine-gameplay.md` (Z.81-84) behauptet, `layer-event-banner`
> sei "nie befüllt … das Event-Banner läuft komplett über DOM". Das Modul
> `packages/web/src/experiences/flower-battle/rendering/eventBanner.ts`
> existierte im Code aber längst, mit eigenem Test (es wurde als ungenutzt am
> 25.12.2026 entfernt). **Regel für diese Doku und jede
> Folge-Session: Code ist die Wahrheit, SDDs sind nur Vergleichsfolie.**

Zielgruppe: eine **neue Session**, die den Auftrag hat, Flower-Battle so zu
refaktorieren, dass ein **zweites Spiel** (nächste Experience) die
wiederverwendbaren Teile des Engines übernehmen kann, ohne das ganze Spiel zu
kopieren. Diese Doku setzt **kein** Repo-Wissen voraus — nur die drei
Rust-Crates existieren als Fakt: `rust/engine`, `rust/server`, `rust/protocol`.

---

## 1. Architektur-Überblick

Drei Rust-Crates, klar getrennte Verantwortung:

| Crate | Rolle | Kernaussage |
|---|---|---|
| `rust/engine` | **Pure-Function-Kern.** Keine Sockets, keine Uhr (außer explizit übergebener Seed/`round_ordinal`), keine DB. | Alle FlowerBattle-Regeln leben unter `rust/engine/src/flower_battle/{effects,powerups,scoring,season,votes,win_check}.rs`, re-exportiert über `flower_battle/mod.rs` (Zeilen 10-36) als die öffentliche API-Fläche des Moduls. |
| `rust/server` | **I/O-Schicht + Zustandsmaschine.** Hält `Game`-State (`state/game.rs`), Snapshot-Persistenz (`state/snapshot.rs`, `SNAPSHOT_VERSION = 9`), Socket.IO-Handler (`socket/`), die lang laufende Spiel-Lifecycle-Task (`socket/lifecycle/mod.rs::run_game_lifecycle`) sowie die FlowerBattle-spezifische Tick-Logik (`socket/lifecycle/flower_battle_tick.rs`, `flower_battle_votes_tick.rs`). | Ruft die Engine-Funktionen mit echtem State auf, projiziert das Ergebnis in Wire-Payloads und broadcastet sie. |
| `rust/protocol` | **Wire-Contract.** Serde-Typen mit `#[derive(TS)]` (ts-rs) für Socket.IO-Envelopes; `experience.rs` ist die Quelle für alles, was über `game:experience` geht. | Jeder `pub struct`/`pub enum` mit `TS`-Derive erzeugt beim Build automatisch eine `.ts`-Datei unter `rust/protocol/bindings/` (z. B. `FlowerBattlePayload.ts`, `PowerupOffer.ts`, `FlowerBattleSeasonState.ts` — aktuell 196 generierte Dateien). Frontend importiert **nur** aus `bindings/`, nie Hand-Typen. |

Abhängigkeitsrichtung: `server` → `engine` + `protocol`; `engine` kennt
`protocol` nicht (reine Domänenlogik, testbar ohne Wire-Format);
`protocol` kennt weder `engine` noch `server`. Das ist bereits die
Trennung, die eine Extraktion für ein zweites Spiel erleichtert (siehe
Abschnitt 3) — sie ist aber **innerhalb** von `engine::flower_battle` nicht
weiter unterteilt: alles hängt an einem Modul-Namespace.

### 1.1 Datenfluss einer Runde (die zentrale Kette)

Diese Kette ist der wichtigste Teil dieser Doku — sie verbindet Engine und
Server konkret, mit Datei:Zeile-Ankern.

```
run_game_lifecycle()                         rust/server/src/socket/lifecycle/mod.rs:270
  │
  ├─ arm_abort()                             …/lifecycle/mod.rs:383
  ├─ resolve_votes_before_reveal(io, …)       …/lifecycle/mod.rs:388  ──┐ (S1: VOR Reveal)
  │    → evaluate_all_votes(...)              flower_battle_votes_tick.rs:44
  │        VoteState::evaluate_at()  → VotingResult (5 Varianten)
  │        terminal? → apply_effects() + game.flower_battle_votes.remove()  (siehe 2.2, #1208)
  │
  ├─ perform_reveal_and_broadcast(...)         …/lifecycle/mod.rs:397   (S2: Reveal)
  │
  └─ after_reveal_tick(io, game_ref, …)        …/lifecycle/mod.rs:412 ──┐ (S3: NACH Reveal)
        │                                       flower_battle_tick.rs:50
        ├─ apply_growth_from_answers(game)      flower_battle_tick.rs:120
        │     ├─ Season/Wetter fortschalten     advance_season_weather() (nur wenn season_state.mode != Off)
        │     ├─ pro Team: team_round_ratio()→ratio_to_base_growth()→apply_question_growth()
        │     │     apply_question_growth()     engine/flower_battle/effects.rs:306
        │     │       → QuestionGrowthResult { round, autumn_reward_eligible,
        │     │                                 spring_bonus_applied, winter_dormant_suppressed }
        │     ├─ Sun-Points: base_growth_to_sunpoints() + Summer-Perfect-Bonus (SDD §5 Schritt 9)
        │     └─ apply_finale_dormant_growth(effects, season)   effects.rs:513
        │
        ├─ emit_round_resolved(), emit_flb_snapshot()
        ├─ Letzte Frage → Ergebnis zeigen, dann Spielende
        │
        ├─ Weitere Frage → generate_offers_after_growth(io, game, …)
        │              für jedes Team über Threshold:
        │              offer_and_open_vote(io, game, team_id, …)  flower_battle_tick.rs:258
        │                ├─ Anti-Clobber-Guard: game.flower_battle_votes.contains_key(team_id) → return false
        │                ├─ existing_offer_or_create() (Registry-Cache, reconnect-stabil)
        │                └─ VoteState::new_powerup() → game.flower_battle_votes.insert(...)
        │
        ├─ Spielende → rank_teams(), mark_victory_resolved(), Phase = Finished
        │              danach Ergebnis speichern und gameCompleted senden
        │
        └─ emit_player_statuses(io, game_id, &mut game)   (Payload-Projektion, siehe 1.2)
```

Das Spiel läuft bis zur letzten Frage. Stufe 10 ist die Obergrenze für jede
Blüte. Sind weitere Fragen offen, geht das Spiel auch nach einem Neustart
weiter. Die Zielstufe in den Einstellungen wird gespeichert und hat keinen
Einfluss auf den Spielablauf oder die Wertung.

Die höchste Wachstumsstufe gewinnt. Bei gleicher Stufe entscheiden die
Quizpunkte. Bei gleichem Punktestand teilen sich die Teams den Rang.
`rank_teams` berechnet diese Reihenfolge für das Finale nach der letzten
Frage, den gespeicherten Stand bei «Beenden» nach gewerteten Runden und die
Wiederherstellung. Das gespeicherte Ergebnis und der Ranglisten-CSV
enthalten die Teamwertung. Die Rangliste der Kinder folgt weiterhin ihren
Quizpunkten.

Diese Reihenfolge ist **binding** — der Modul-Kommentar in
`flower_battle_tick.rs:1-19` nennt sie explizit "Order (binding)" und begründet
sie: Votes müssen vor dem Reveal ausgewertet sein (sonst zeigt der Reveal
veraltete Effekt-Zustände), Wachstum/Sun-Points/Offers erst danach (sie hängen
von den *aufgelösten* Antworten ab), Sieg-Check erst nach Wachstum.

### 1.2 Payload-Projektion → Broadcast

`build_flower_battle_payload_from_game()`
(`rust/server/src/socket/manager/game_flow/flower_battle_display.rs:17`) baut
aus dem internen `Game`-State (`EffectsState`, `SeasonState`,
`flower_battle_sun_points`, `flower_battle_votes`) das Wire-`FlowerBattlePayload`
(`rust/protocol/src/experience.rs`). `emit_flb_snapshot()`
(`socket/lifecycle/flower_battle_emit.rs:39`) und
`emit_flb_snapshot_to_socket()` (`socket/status_emit.rs:613`, für gezielte
Reconnect-Fälle) sind die beiden Broadcast-Pfade. Jeder Broadcast trägt eine
monoton steigende `revision` (Reserve-Funktion `flower_battle_emit.rs:16-19`) —
Last-Writer-Wins-Schutz gegen Race-Reordering auf dem Client.

---

## 2. Subsysteme

### 2.1 Effects-Pipeline (`engine/src/flower_battle/effects.rs`, 542 Zeilen)

`EffectsState` (Zeilen 88-101) ist der komplette Session-Zustand: pro Team
`growth_stage: HashMap<String, u8>`, `active: Vec<FlowerBattleEffect>`
(max. **ein** negativer Effekt pro Team gleichzeitig), `applied_offers` als
Idempotenz-Map (`offer_id → AppliedEffect`), `max_growth_stage` und
`victory_resolved` als globale Sperre.

**Schirm-Choke-Point:** Alle drei "globalen"/team-übergreifenden Wetter- bzw.
Debuff-Effekte — `acid_rain`, `locust_swarm`, `thunderstorm` (letzteres als
Season-Wetter, `season.rs::WeatherKind`) — laufen über denselben Engpass:
`apply_question_growth()` (effects.rs:306-499). Diese eine Funktion liest den
aktuellen `active`-Zustand des Teams, wendet **in fester Reihenfolge**
Fertilizer (sofort, +2) → Sunbeam (+1 bei nächstem Wachstum) → Acid-Rain
(-1, konsumiert) → Locust-Swarm (blockt das *gesamte* Rundenwachstum auf 0,
konsumiert, effects.rs:389-397, "kein zweiter Schutzmechanismus — acid_rain
und locust_swarm schließen sich gegenseitig aus") an, floort auf 0, clamped auf
`max_growth_stage`. Kein anderer Code-Pfad darf Wachstum mutieren — das ist
der Grund, warum diese eine Funktion als "Choke Point" bezeichnet wird: jede
neue Debuff-Art muss hier eingehängt werden, sonst umgeht sie alle Schutz-
Invarianten (max. 1 negativ, Idempotenz, Victory-Guard).

Konstanten: `FERTILIZER_GROWTH_BONUS=2`, `SUNBEAM_GROWTH_BONUS=1`,
`ACID_RAIN_GROWTH_PENALTY=1`, `UMBRELLA_INITIAL_QUESTIONS=2` (effects.rs:16-24).
`apply_effects()` (Zeile 217) ist die Idempotenz-Grenze für Offer-Resolution:
zweiter Aufruf mit derselben `offer_id` gibt das gecachte `AppliedEffect`
zurück statt erneut zu mutieren.

### 2.2 Powerup-Offer/Vote-Lifecycle — die heutige Lehre (#1208)

Zwei Engine-Module + zwei Server-Tick-Module bilden zusammen den Lifecycle:

- **Offer-Generierung** (`engine/flower_battle/powerups/mod.rs`, 338 Zeilen):
  `OFFER_THRESHOLD = 3` Sun-Points lösen einen Offer aus
  (`should_trigger_offer`/`consume_and_excess`, Zeilen 20, 70-78 — Beispiel im
  Docstring: `5 sun → (triggered=true, remaining=2)`). Der Seed ist
  deterministisch: FNV-1a-Hash über `(game_id, team_id, question_index)`
  (`offer_seed`, Zeile 93) — **niemals Systemzeit**. `existing_offer_or_create`
  cached über einen Registry-`HashMap`, damit ein Reconnect denselben Offer
  (gleiche `id`/Optionen/`expires_at`) wiedersieht statt einen neuen zu würfeln.
- **Vote-Sammlung** (`engine/flower_battle/votes.rs`, 452 Zeilen): `VoteState`
  ist **nie snapshotted** (Kommentar Zeile 45 "in-memory only"), reine
  Laufzeit-Struktur. Mehrheit via `resolve_majority` (Wiederverwendung aus
  #880, `team_vote`-Modul), Tie-Break per seed-geordneter Permutation
  (`determine_winner`, Zeile 191). Null Stimmen → nur positiver Default
  (`positive_defaults_from_options`, Zeile 210 — **nie** `acid_rain`).
- **Server-Orchestrierung — Offer öffnen** (`flower_battle_tick.rs:258-267`,
  `offer_and_open_vote`): der Anti-Clobber-Guard ist ein einziger
  `contains_key`-Check auf `game.flower_battle_votes`. **Genau dieser Guard war
  die Quelle des heute gefixten Bugs.**
- **Server-Orchestrierung — Vote auswerten** (`flower_battle_votes_tick.rs`,
  `evaluate_all_votes`, Zeilen 44-165): iteriert alle offenen Votes,
  wertet `VoteState::evaluate_at()` aus, behandelt alle fünf
  `VotingResult`-Varianten (`Pending`, `AlreadyResolved`, `PowerupSelected`,
  `TargetSelected`, `AcidRainSkippedNoTarget`).

**Der Bug (#1208, gemergt heute als PR aus `fix/flb-powerup-vote-regression`):**
Vor dem Fix blieb ein terminal aufgelöster Vote-Eintrag in
`game.flower_battle_votes` liegen — `VotingResult::AlreadyResolved` und die
anderen terminal-Zweige haben die Map nie bereinigt. Weil `offer_and_open_vote`
seinen Anti-Clobber-Guard rein über `contains_key(team_id)` entscheidet, hat
das betroffene Team **für immer** keinen neuen Offer mehr bekommen — jede
spätere Sun-Point-Schwelle wurde stillschweigend verschluckt, und der
Powerup-Vote-Overlay blieb für den Spieler hängen (weil der Client nie ein
Terminal-Signal für das *nächste* Voting sah). Der Fix
(`flower_battle_votes_tick.rs:60-165`, Diff siehe `git show 3b5648466`) führt
ein lokales `vote_closed: bool`-Flag ein, das bei **jedem** terminalen
`VotingResult`-Zweig (inkl. `AlreadyResolved`, das defensiv genauso behandelt
wird) auf `true` gesetzt wird, und ruft danach
`game.flower_battle_votes.remove(&team_id)` (Zeile 159) auf.

**Lehre für jedes neue Spiel, das dieses Muster übernimmt:** eine
"aktiver Vorgang läuft schon"-Map (egal ob Votes, Offers, Cooldowns) **muss**
bei jedem Terminal-Zustand explizit geräumt werden — ein reiner
`contains_key`-Anti-Clobber-Guard ohne garantierten Cleanup-Pfad ist ein
Leck, das ausschließlich sichtbar wird, wenn der *nächste* Vorgang für
dasselbe Team fällig wird (spätes, schwer reproduzierbares Symptom).

### 2.3 Season-System (`engine/src/flower_battle/season.rs`, 292 Zeilen)

`SeasonKind` (Spring/Summer/Autumn/Winter + **Finale** als eigener Wert,
*keine* fünfte `GamePhase* — Zeile 18: "Finale is a SeasonKind value, never a
5th GamePhase (SDD §1)"*). `SeasonMode` gated die gesamte Mechanik:
`Off` (Default/Fallback für Pre-v9-Snapshots), `Cosmetic` (nur visuell, keine
Regel-Effekte) und `Balanced`/`Chaotic` (mechanisch aktiv — Produkt-Default ist
`Balanced`, Zeile 31). Dieses Mode-Gating zieht sich durch den gesamten Code:
z. B. prüft `apply_growth_from_answers` (`flower_battle_tick.rs:213`)
`matches!(season_state.mode, Balanced | Chaotic)`, bevor der Summer-
Perfect-Bonus überhaupt gewertet wird.

- **Schedule:** `compute_season_schedule(eligible_count)` (Zeile 130) verteilt
  gewertete Runden per Ceil-Div auf 4 Seasons, Rest wandert zu den frühesten
  Seasons — Summe ist immer exakt `eligible_count`. Aktivierungs-Gate
  `evaluate_season_start_gate` (Zeile 166, D1-Owner-Entscheidung
  2026-08-04): mindestens 4 gewertete Fragen nötig (eine pro Season).
- **Wetter:** `weather_seed(game_seed, round_ordinal)` (Zeile 176) leitet
  deterministisch aus dem **persistierten** `Game::flower_battle_seed`
  ab — nie Wallclock, nie ein frischer `Math.random`-Äquivalent (RNG-Contract
  SDD §3). `draw_weather()` (Zeile 220) ist ein gewichteter, season-abhängiger
  Draw, der bei einer All-Null-Gewichtstabelle defensiv auf `Sunbeam` zurückfällt
  statt zu paniken. Wetterarten sind teils bestehende Powerup-Effekte "unter
  Wetter-Framing" wiederverwendet (Sunbeam/AcidRain/UmbrellaShield/Fertilizer),
  teils neue globale (team-unabhängige) Wetterlagen (Rain/Thunderstorm/Snow,
  Owner-Entscheidung SDD §13/Addendum V1.1).
- **§5-Mechaniken** (WP-SEASON-1E, heute gemergt): Spring-Bonus,
  Winter-Dormancy (`accumulate_dormant_growth`, gecappt bei 2,
  `winter_dormant_suppressed`-Flag aus `QuestionGrowthResult`), Summer-
  Sun-Point-Bonus (ein Bonus-Punkt, wenn *alle* eligible Teammitglieder
  perfekt beantwortet haben — `flower_battle_tick.rs:213-238`), Finale
  ("Frühlingserwachen", `is_finale_night`, Zeile 276): einmalige Anwendung
  jedes Teams `dormant_growth` über dieselbe `apply_growth_pipeline`-Klammer
  (`apply_finale_dormant_growth`, effects.rs:513), idempotent via
  `finale_dormant_applied`-Flag, inert außerhalb `Balanced`/`Chaotic`.

### 2.4 Snapshot-Versionierung (`server/src/state/snapshot.rs`, 1702 Zeilen)

`const SNAPSHOT_VERSION: u32 = 9` (Zeile 21). Prinzip: **rein additiv** —
jede neue Version fügt ein Feld hinzu, entfernt nie eines; ältere Snapshots
(niedrigere `version`) werden beim Restore mit einem **Safe Default**
aufgefüllt statt die Restore-Funktion scheitern zu lassen (Kommentar Zeile
710: "v9 (…) v1-v8 Snapshots omit it → safe default on restore"). Konkret für
Seasons: `SeasonState` selbst kam mit v9 dazu; ein v1-v8-Snapshot hat schlicht
kein `seasonState`-Feld und wird beim Restore mit `SeasonMode::Off` (=
mechanisch inert) initialisiert — **das** ist der "v7-Seed-Präzedenzfall": ein
altes Spiel, das vor dem `flower_battle_seed`-Feld gespeichert wurde, bekommt
beim Restore einen frisch generierten Seed statt eines fehlenden. Test-Beweis:
`test_season_state_snapshot_roundtrip_v8_to_v9` (Zeile 1514).
`(1..=SNAPSHOT_VERSION).contains(&version)`-Guard (Zeile 886) lehnt Versionen
außerhalb des bekannten Bereichs beim Restore hart ab (kein Downgrade-Pfad,
kein "unbekannte Version, versuch's trotzdem").

**Muster für jedes neue Spiel:** dieselbe additiv-mit-Safe-Default-Strategie
gilt engine-weit für `Game` (nicht nur FlowerBattle) — ein zweites Spiel, das
denselben `Game`-Struct-Slot nutzt, **muss** dieselbe Version-Guard-Disziplin
übernehmen, sonst bricht das additive Versprechen für alle Modi gleichzeitig.

### 2.5 Determinismus-Regeln

Durchgängiges Prinzip im gesamten `flower_battle`-Modul: **jeder Zufall ist
ein deterministischer Hash/LCG über feste Eingaben, nie Systemzeit/RNG-Crate**.
Drei konkrete Seed-Ableitungen:

| Seed | Herkunft | Datei:Zeile |
|---|---|---|
| Offer-Seed | FNV-1a über `(game_id, team_id, question_index)` | `powerups/mod.rs:93` |
| Vote-Tie-Break-Seed | derselbe Offer-Seed, weitergereicht an `VoteState` | `votes.rs` (`new_powerup`), `flower_battle_tick.rs:294` |
| Wetter-Seed | FNV/LCG über `(flower_battle_seed, round_ordinal)` — `flower_battle_seed` selbst ist ein **einmal generierter, persistierter** CSPRNG-Wert (WP #939A) | `season.rs:176` |

Einzige erlaubte Wallclock-Nutzung im ganzen Subsystem: `expires_at` für
Vote-Deadlines (`now + POWERUP_VOTE_TIMEOUT_MS`, `flower_battle_tick.rs:14-19`
dokumentiert das explizit als Ausnahme — "nur das Deadline nutzt Wallzeit,
damit Clients ein gemeinsames Vote-Fenster teilen", der Seed selbst bleibt
zeitfrei). Jede Regressions-Prüfung für ein neues Spiel sollte gezielt nach
`SystemTime`/`Instant::now`/`chrono::Utc::now` **innerhalb** von
`engine::flower_battle` greppen — ein Treffer außerhalb der Deadline-Berechnung
ist ein Determinismus-Bruch.

---

## 3. Modularitäts-Karte — Kernstück für das nächste Spiel

Bewertung: **FLB-spezifisch** (bleibt im FlowerBattle-Modul) vs.
**generisch-wiederverwendbar** (Extraktionskandidat für ein
`experience_core`-Framework, das ein zweites Spiel mitbenutzen kann).

| Subsystem | Einstufung | Extraktionsvorschlag | Aufwand | Kopplung heute (hart) |
|---|---|---|---|---|
| **Offer/Vote-Framework** (Threshold-Trigger → Offer-Registry → `VoteState`-Sammlung → Mehrheits-/Tie-Break-Resolution) | **Generisch** — nichts an `determine_winner`, `VoteState`, `resolve_majority` (aus `team_vote`) ist Pflanzen-spezifisch; nur die *Optionen* (`OPTION_FERTILIZER` etc.) sind FLB. | Neues Modul `rust/engine/src/experience_core/offer_vote.rs`: generisches `VoteState<T: Eq+Hash+Clone>` + `determine_winner<T>` (ist **bereits generisch über `T`**, siehe votes.rs:191) + eine `OfferRegistry<K, V>`-Abstraktion über `existing_offer_or_create`. FlowerBattle behält nur die Options-Enums + Wiring. | **M** | Hart: `flower_battle_tick.rs::offer_and_open_vote` (Z.258-267) hängt direkt an `game.flower_battle_votes: HashMap<String, VoteState>` als konkretes `Game`-Feld — kein Trait/Interface dazwischen. Jede Extraktion muss zuerst dieses Feld hinter ein generisches "aktive Votes pro Team"-Interface ziehen, ohne den `contains_key`-Anti-Clobber-Guard aus 2.2 zu verlieren. |
| **Season-Framework** (Schedule-Verteilung, gewichteter Wetter-Draw, Mode-Gating Off/Cosmetic/Balanced/Chaotic) | **Teilgenerisch** — `compute_season_schedule`, `season_for_index`, `weather_seed`/`draw_weather` sind reine Zahlen-Funktionen ohne FLB-Bezug; `WeatherKind`-Varianten und die §5-Mechaniken (Spring-Bonus, Dormancy, Summer-Perfect, Finale-Growth) sind FLB-Regeln. | `experience_core::season_schedule` für die Zahlenmechanik (Schedule + Wetter-Draw), FlowerBattle-eigenes `season.rs` bleibt für WeatherKind-Bedeutung + §5-Effekte. | **M** | Mittel: `SeasonState` (season.rs:92) trägt sowohl generische Felder (`schedule`, `current`, `finale_night`) als auch FLB-spezifische Sets (`autumn_offer_granted`, `spring_bonus_granted`) im selben Struct — Trennung erfordert Struct-Split, aber keine Fremd-Abhängigkeiten außerhalb des Moduls. |
| **Effekt-Choke-Punkt-Muster** (eine Funktion = einziger Mutations-Pfad für eine Ressource, mit fester Anwendungsreihenfolge + Idempotenz-Map) | **Generisch als Muster**, konkret **FLB-spezifisch** als Code (`apply_question_growth` kennt Fertilizer/Sunbeam/AcidRain/Locust hart verdrahtet). | Kein Code-Extrakt — das Muster selbst (ein Choke-Point + `applied_offers`-Idempotenz-Map + `active: Vec<Effect>` mit Cap) als **Konvention** in einer neuen Modul-Doku/ADR für das nächste Spiel festschreiben, nicht als Trait erzwingen (YAGNI: eine generische `Effect`-Trait-Hierarchie für 2 Call-Sites ist Overengineering, bis ein zweites Spiel dieselbe Effekt-Menge tatsächlich braucht). | **S** | Keine — reines Doku-/Architektur-Artefakt, kein Rust-Refactor nötig. |
| **Snapshot additiv + Safe-Default-Restore** | **Generisch** — betrifft bereits `Game` als Ganzes, nicht nur FlowerBattle (siehe 2.4). | Keine neue Extraktion — das Muster existiert schon crate-weit in `state/snapshot.rs`; ein zweites Spiel muss nur denselben additiven Stil für **seine** neuen Felder befolgen (Doku-Pflicht, kein Code-Split). | **S** | Keine — ist bereits der geltende Stil, nur Disziplin nötig. |
| **Growth/Scoring-Pipeline** (`scoring.rs`: `team_round_ratio`, `time_factor`, `ratio_to_base_growth`, `apply_growth_pipeline`) | **Teilgenerisch** — `time_factor` (Antwortzeit-Gewichtung) und `apply_growth_pipeline` (Basis→Modifikatoren→Floor→Clamp) sind reine Zahlenfunktionen ohne Pflanzen-Bezug; die konkreten Tier-Schwellen (`GROWTH_RATIO_TIER_1..3`) sind FLB-Balancing-Konstanten. | Funktionen bleiben wo sie sind (`scoring.rs` ist bereits pure/generic genug), nur bei Bedarf eines zweiten Spiels mit *anderer* Wachstumskurve als generische Parameter statt Consts übergeben — **jetzt noch nicht extrahieren** (YAGNI: ein Konsument allein rechtfertigt keine Parametrisierung). | **S** (falls/wenn ein zweites Spiel andere Tiers braucht) | Keine strukturelle Kopplung, nur Constants. |
| **Payload-Projektion** (`build_flower_battle_payload_from_game`, `emit_flb_snapshot*`) | **FLB-spezifisch** — direkt an `FlowerBattlePayload`/`ExperiencePayload::FlowerBattle` gebunden. | Kein Extrakt nötig: `ExperiencePayload` ist bereits eine Enum mit einer Variante pro Modus (`experience.rs`) — ein zweites Spiel bekommt einfach seine eigene Variante + eigene `build_*_payload`-Funktion, das Envelope (`ExperienceTransition`, Revision-Counter) ist schon generisch. | — (kein Aufwand, Muster existiert) | Keine — das Envelope-Pattern ist bereits der Extraktionspunkt. |

### 3.1 Empfohlene Reihenfolge (falls das Refactoring tatsächlich beauftragt wird)

1. **S** — Choke-Point- und Snapshot-Konventionen als kurzes ADR/Doku-Kapitel
   festschreiben (kein Code, reine Leitplanke für das zweite Spiel-Team).
2. **M** — Offer/Vote-Framework generisch machen (`VoteState<T>` ist laut
   Signatur teilweise schon generisch, aber `Game.flower_battle_votes` als
   konkretes Feld blockiert — das ist der Schritt mit dem größten Hebel, weil
   *jedes* rundenbasierte Team-Voting-Spiel ihn braucht).
3. **M** — Season-Framework Struct-Split (Zahlenmechanik vs. FLB-Regeln), nur
   falls das zweite Spiel tatsächlich ein Season/Wetter-Konzept übernehmen
   soll — sonst zurückstellen (YAGNI-Gate: erst bauen, wenn ein zweiter
   Konsument real ansteht, nicht spekulativ vorab).
4. **S** (bedingt) — Growth-Tier-Konstanten parametrisieren, nur wenn Schritt 3
   zeigt, dass das zweite Spiel andere Balancing-Zahlen braucht.

Nicht empfohlen: eine generische `Effect`-Trait-Hierarchie oder ein
"Experience-Engine-Framework" vorab bauen, bevor ein zweites Spiel konkret in
Arbeit ist — das widerspricht sowohl dem YAGNI-Grundsatz als auch der
beobachtbaren Historie dieses Repos (die Season-/Locust-/Vote-Subsysteme sind
alle inkrementell, WP-für-WP, gegen konkrete Anforderungen gewachsen, nie
vorab generalisiert).

---

## 4. Datei-Index (Kurzreferenz)

| Bereich | Datei | Zeilen |
|---|---|---|
| Engine-Regeln | `rust/engine/src/flower_battle/effects.rs` | 542 |
| Engine-Regeln | `rust/engine/src/flower_battle/votes.rs` | 452 |
| Engine-Regeln | `rust/engine/src/flower_battle/season.rs` | 292 |
| Engine-Regeln | `rust/engine/src/flower_battle/scoring.rs` | 400 |
| Engine-Regeln | `rust/engine/src/flower_battle/powerups/mod.rs` | 338 |
| Engine-Regeln | `rust/engine/src/flower_battle/win_check.rs` | 91 |
| Engine-Regeln | `rust/engine/src/flower_battle/mod.rs` (Public API) | 36 |
| Server-Tick | `rust/server/src/socket/lifecycle/flower_battle_tick.rs` | 969 |
| Server-Tick | `rust/server/src/socket/lifecycle/flower_battle_votes_tick.rs` | 255 |
| Server-Tick | `rust/server/src/socket/lifecycle/flower_battle_emit.rs` | 460 |
| Server-Lifecycle | `rust/server/src/socket/lifecycle/mod.rs` | 773 |
| Server-Flow | `rust/server/src/socket/manager/game_flow/flower_battle_display.rs` | 609 |
| Server-State | `rust/server/src/state/snapshot.rs` | 1702 |
| Server-State | `rust/server/src/state/game.rs` | 578 |
| Wire-Contract | `rust/protocol/src/experience.rs` | 1283 |
| Wire-Bindings | `rust/protocol/bindings/FlowerBattle*.ts`, `Powerup*.ts` | 19 generierte Dateien |

Client-seitige Gegenstücke (AAA-Pflanzen-Renderer, Vendor-Deko, Brand-Welle,
`eventBanner.ts`) liegen unter `packages/web/src/experiences/flower-battle/`
und sind **nicht** Teil dieser Rust-Engine-Referenz — dafür existieren die
separaten Frontend-SDDs in diesem Verzeichnis (`flower-battle-plant-*-contract.md`,
`flower-battle-locust-swarm-contract.md`).

---

## 5. Gate

Docs-only Änderung — keine Rust-/TypeScript-Dateien berührt. Kein
`markdownlint` im Repo vorhanden (`package.json` hat kein `lint:md`-Script,
kein globaler `markdownlint`/`markdownlint-cli2` installiert). `node_modules`
ist in diesem frischen Worktree nicht installiert; ein vollständiger
`pnpm install` nur um einen `tsc`-Lauf gegen eine reine Markdown-Änderung zu
rechtfertigen, wäre reiner Overhead ohne Aussagekraft (kein Code geändert,
kein Signal gewonnen). **Gate = "docs-only, kein Code-Gate"** — ehrlich
dokumentiert statt eines Pro-forma-Laufs ohne Substanz.
