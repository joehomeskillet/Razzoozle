# Pyramid Wire-Contract (Wave-0-Freeze) — BACKLOG

**Status: vorformuliert 2026-08-06 (Anker live verifiziert, DeepSea-Welle 2
GEMERGED). Bindend nach pyr-p0-a-GO + pyr-p0-c-Freeze-Bestätigung.**
Implementer entwerfen NICHTS — sie übernehmen diesen Contract verbatim.
Design: `docs/design/pyramid-maya-design.md` §2.

## 1. Rust-Typen (pyr-p1-a; Datei `rust/protocol/src/experience.rs`)

Ersetzt den `TeamStep`-Stub (heute `experience.rs:81-85`, konsumiert nur vom
Stub-Arm `rust/server/src/socket/status_emit.rs:291-293` — Consumer-Freiheit
bestätigt pyr-p0-a).
`PyramidPayload` heute: `experience.rs:630-632`; Enum-Variante `:618`.
Muster-Nachbar (Race-Form, gemerged): `DeepSeaPlayerState` `:94-115`,
`DeepSeaBackground` `:121-127`, `DEEP_SEA_RECIPE_VERSION` `:129-130`.

```rust
/// Per-team climb state (PyramidClimb race form). Replaces the TeamStep stub.
/// `delta`/`last_ratio` are ONLY set in post-reveal broadcasts — reveal
/// discipline is enforced server-side (pattern: DeepSeaPlayerState).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidTeamState {
    pub team_id: String,
    pub name: String,
    /// 1-based rank: score desc, tie-break team_id asc (deterministic).
    pub rank: i32,
    /// Sum of member `Player.points` (projection, no second economy).
    pub score: i32,
    /// 0..=step_count, monotonic (cumulative score can never drop).
    pub step: i32,
    /// Steps gained in the current post-reveal window; ALWAYS 0 pre-reveal.
    pub delta: i32,
    /// Members with an answer in for the current question (pre-reveal safe).
    pub answered_count: i32,
    pub member_count: i32,
    /// Correct-member ratio 0..=1 for the revealed question — ONLY post-reveal.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_ratio: Option<f64>,
}

/// Deterministic pyramid-decor recipe input (FLB background pattern).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidBackground {
    pub seed: String,
    pub recipe_version: i32,
}

/// Bump when the client-side pyramid recipe changes incompatibly.
pub const PYRAMID_RECIPE_VERSION: i32 = 1;
/// 9 terraces + temple platform at step 9 (El-Castillo motif, design §1).
pub const PYRAMID_STEP_COUNT: i32 = 9;

/// PyramidClimb payload body — team climb projection (stateless per emit).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidPayload {
    pub team_steps: Vec<PyramidTeamState>,
    /// Mirrors PYRAMID_STEP_COUNT so the client renders terraces from data.
    pub step_count: i32,
    pub background: PyramidBackground,
}
```

Feldname `team_steps` bleibt (Owner-Vorgabe); Elementtyp wird reicher.

## 2. Step-Formel (bindend; Konstanten-Quelle via pyr-p0-a)

```text
team_avg = score as f64 / max(1, member_count) as f64
target   = scored_questions_total × MAX_QUESTION_POINTS   // fix ab Quiz-Start
raw      = if target > 0 { team_avg / target } else { 0.0 }
step     = round(raw × step_count).clamp(0, step_count)
delta    = step − step_bei(score − team_runden_punkte)     // NUR post-reveal, sonst 0
last_ratio = korrekte_mitglieder / max(1, eligible_mitglieder)  // NUR post-reveal
```

- `scored_questions_total`: Zählung über `is_experience_scored_question`
  (`rust/server/src/socket/manager/game_flow/experience.rs:97-100`).
- `MAX_QUESTION_POINTS`: reale Punkte-Obergrenze pro Frage — pyr-p0-a
  benennt die kanonische Konstante/Quelle; Formel-Skelett ist eingefroren.
- `team_runden_punkte`: Summe `RoundResult.points` der Team-Mitglieder aus
  `last_round_results` (`rust/engine/src/state/results.rs:4-15`, flüchtig).
- Monotonie folgt aus kumulierendem `score`; Tests erzwingen sie trotzdem.

## 3. Builder (pyr-p1-b; neue Datei `rust/server/src/socket/manager/game_flow/pyramid_display.rs`)

1:1-Muster: `deep_sea_display.rs` (gemerged) — Kopf-Kommentar, pure Core,
Fenster-Gate, Einhängung:

- **Pure Core (Signatur-Freeze für den Mikro-Split, pyr-p1-b2):**

  ```rust
  /// One aggregated input row per team, already in canonical rank order.
  pub(crate) struct TeamAggregate {
      pub team_id: String,
      pub name: String,
      pub score: i32,
      pub member_count: i32,
      pub answered_count: i32,
      pub round_points: i32,          // 0 outside the post-reveal window
      pub correct_members: i32,       // only meaningful post-reveal
      pub eligible_members: i32,
  }
  fn project_teams(
      aggregates: &[TeamAggregate],
      scored_questions_total: i32,
      post_reveal: bool,
  ) -> Vec<PyramidTeamState>
  ```

  — unit-testbar ohne `Game` (Muster `project_players`, `deep_sea_display.rs:21-47`).
- **Post-Reveal-Fenster (eigenes Split-WP pyr-p1-b1):** `in_post_reveal_window(&GamePhase)` existiert privat in `deep_sea_display.rs:51-60` (ShowResult | ShowRoundRecap | ShowLeaderboard | Finished). **TEILEN, nicht kopieren:** heben nach neuem Modul `rust/server/src/socket/manager/game_flow/projection.rs` als `pub(crate) fn in_post_reveal_window(phase: &GamePhase) -> bool` (+ `mod projection;`-Registrierung), `deep_sea_display.rs` importiert es — DeepSea-Verhalten byte-gleich (zweiter Konsument, Karte §1). Konsumenten-WPs bauen gegen diese Signatur.
- **Korrektheit je Spieler:** `game.engine.result_for(&client_id)` (Muster `deep_sea_display.rs:68-75`).
- **Team-Aggregation:** Gruppierung über `Player.team_id`; `score` = Summe `points`, `member_count` = Mitglieder mit diesem `team_id`; kanonischen Team-Ranking-Helfer nutzen falls pyr-p0-a einen benennt, sonst lokal `sort_by(score desc, team_id asc)` — NICHT das Player-Leaderboard-Duplikat-Muster.
- **Seed:** `game.flower_battle_seed.to_string()` — WP-#939A-Präzedenz, persistierter Session-CSPRNG-Seed, NICHT `game_id` (exakt wie `deep_sea_display.rs:78-85` inkl. Kommentar).
- **Einhängung:** Pyramid-Arm `rust/server/src/socket/status_emit.rs:291-293` ersetzt durch `pyramid_display::build_pyramid_payload_from_game(game)` (DeepSea-Vorbild: `:294`). Envelope/Transport unberührt.
- **Regressions-Anker:** Test `pyramid_and_deep_sea_preserve_post_reveal_resolution` (`status_emit.rs:1400`) muss weiter grün sein bzw. wird auf die Race-Form angepasst (Erwartung: Pyramid-Arm liefert jetzt echte Daten).

## 4. JSON-Beispiele (Serde-Shape-Tests, pyr-p1-c)

Pre-Reveal (Frage läuft, 2 Teams):

```json
{
  "mode": "pyramid",
  "data": {
    "teamSteps": [
      { "teamId": "team-red", "name": "Rot", "rank": 1, "score": 300,
        "step": 3, "delta": 0, "answeredCount": 1, "memberCount": 2 },
      { "teamId": "team-blue", "name": "Blau", "rank": 2, "score": 150,
        "step": 2, "delta": 0, "answeredCount": 0, "memberCount": 2 }
    ],
    "stepCount": 9,
    "background": { "seed": "1234567890123456789", "recipeVersion": 1 }
  }
}
```

Post-Reveal (Rot hat die Runde gewonnen): identisch, aber
`"delta": 1, "lastRatio": 1.0` bei Rot und `"delta": 0, "lastRatio": 0.5`
bei Blau. `lastRatio` fehlt pre-Reveal komplett
(`skip_serializing_if`), ist nie `null`.

## 5. TS-Hand-Mirror (pyr-p1-d; `packages/common/src/types/game/experience.ts`)

Konvention: Client importiert NIE aus `rust/protocol/bindings/` — Hand-Mirror
mit Herkunfts-Kommentar (Bestands-Konvention, Kommentar `experience.ts:116`;
DeepSea-Mirror der Welle 3 als Nachbar-Muster):

```ts
/** Hand-mirrored from rust/protocol/bindings/PyramidTeamState.ts. */
export interface PyramidTeamState {
  teamId: string
  name: string
  rank: number
  score: number
  step: number
  delta: number
  answeredCount: number
  memberCount: number
  lastRatio?: number
}

/** Hand-mirrored from rust/protocol/bindings/PyramidBackground.ts. */
export interface PyramidBackground {
  seed: string
  recipeVersion: number
}

/** Client-side view of the Pyramid payload body. */
export interface PyramidState {
  teamSteps: PyramidTeamState[]
  stepCount: number
  background: PyramidBackground
}
```

`ExperiencePayload`-Mirror additiv erweitern (FLB-/DeepSea-Shapes
unangetastet; an die REALE aktuelle Deklaration anpassen, nicht neu
schreiben).

## 6. Invarianten (Testpflicht pyr-p1-c)

1. Determinismus: gleicher Game-State ⇒ byte-gleiche Payload.
2. Reveal-Disziplin: pre-Reveal NIE `delta ≠ 0`, NIE `lastRatio` präsent.
3. Monotonie: step(n+1) ≥ step(n) über beliebige Runden-Sequenzen.
4. Clamp: step ∈ [0, step_count] auch bei target = 0 / leeren Teams.
5. Fairness: 2 Teams mit gleichem per-Member-Schnitt ⇒ gleicher step,
   unabhängig von member_count.
6. Rang: score desc, tie-break team_id asc; stabil über Emits.
7. `stepCount` im Payload === `PYRAMID_STEP_COUNT`.

## 7. Personalisierter Reconnect-Status (pyws-1, schließt #1277/#1306)

Befund p6-b2: der Broadcast trägt nur `teamSteps[]` — ein Client kann daraus
nicht ableiten, WELCHER Eintrag sein eigenes Team ist.
`SUCCESS_RECONNECT.player` (`PlayerReconnectInfo`) bleibt bewusst
modus-agnostisch (`username`, `points`, geteilt von allen Modi) — kein
`teamId` dort.

**Entscheidung:** das im Repo etablierte Muster übernehmen —
`PlayerSuccessReconnect` (`rust/protocol/src/player.rs`) bekommt additiv ein
zweites optionales, personalisiertes Feld neben
`flower_battle_player_status`:

```rust
#[serde(skip_serializing_if = "Option::is_none")]
#[ts(optional)]
pub pyramid_player_status: Option<PyramidPlayerStatus>,
```

`PyramidPlayerStatus` (`rust/protocol/src/experience.rs`, Nachbar von
`PyramidTeamState`/`PyramidPayload`) trägt nur, was
`PyramidPlayerStatus.tsx` tatsächlich rendert — kein `name` (Pyramid-Teams
haben keinen eigenen Anzeigenamen; `PyramidTeamState.name` ist bereits
`=== team_id`, siehe `pyramid_display::aggregate_teams`), kein `revision`
(keine live personalisierte Push-Route existiert — Client-Wiring bleibt
Folge-WP, siehe §8):

```rust
pub struct PyramidPlayerStatus {
    pub game_id: String,
    pub team_id: Option<String>,
    /// Mirrors PyramidPayload.step_count (= PYRAMID_STEP_COUNT).
    pub step_count: i32,
    /// Rest: dieselben Feld-Semantiken wie PyramidTeamState (rank/score/
    /// step/delta/answered_count/member_count) für das EIGENE Team.
    /// 0, wenn team_id fehlt oder kein Aggregat-Eintrag existiert — nie
    /// geraten (Muster: FlowerBattlePlayerStatus.growth_stage/sun_points).
    pub rank: i32,
    pub score: i32,
    pub step: i32,
    pub delta: i32,
    pub answered_count: i32,
    pub member_count: i32,
}
```

**Befüllung** (`pyramid_display::player_status_for_reconnect`, Nachbar von
`build_pyramid_payload_from_game` — teilt sich dessen Projektion über einen
gemeinsamen `build_team_steps`-Kern, keine zweite Formel-Implementierung):
`None` außerhalb PyramidClimb; sonst dieselbe stateless Team-Step-Projektion
wie der Broadcast, gefiltert auf `Player.team_id` (getrimmt, leer ⇒ `None`
— nie das erste Aggregat / geraten, Muster:
`flower_battle_emit::player_status_for_reconnect`).

## 8. Client-Wiring — bewusst NICHT in pyws-1

`$gameId.tsx`-Gate-Render + `usePyramidPlayerStatusSync` +
`PyramidPlayerStatus`-Komponente bleiben ein Folge-WP. pyws-1 endet, wenn
der Server das Feld korrekt liefert (Rust-Gate grün).
