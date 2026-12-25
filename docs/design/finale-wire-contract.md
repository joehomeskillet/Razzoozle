# Finale-Wire-Vertrag (WP-FINALE)

**Gültig ab Commit 885dfcac0** — additives Update des `game:experience`-Envelopes mit Terminalansicht und Ergebnisprojektion.

---

## Envelope-Struktur: ExperienceTransition

Die bestehende `ExperienceTransition` wird additiv erweitert:

```rust
pub struct ExperienceTransition {
    pub mode: ExperienceMode,
    pub phase: ExperiencePhase,
    pub phase_started_at_server_ms: i64,
    pub phase_duration_ms?: Option<i64>,
    pub revision: i32,
    pub answered?: Option<i32>,
    pub total?: Option<i32>,
    pub terminal_view?: Option<TerminalViewKind>,        // 🆕 NEUE FELDER
    pub results_projection?: Option<FinalResultsProjection>, // 🆕 NEUE FELDER
    pub payload: ExperiencePayload,
}
```

**Abwärtskompatibilität:** `terminal_view` und `results_projection` sind optional und werden nicht serialisiert, wenn `None` (vgl. `rust/protocol/src/experience.rs:111-116`). Alte Clients ignorieren diese Felder sicher.

---

## Neue Enum: TerminalViewKind

Zeigt, welche Endansicht das Display darstellen soll. Wire-Werte: `"final_results"` oder `"recap_leaderboard"`.

| Variant | Wire-Wert | Bedeutung |
|---------|-----------|-----------|
| `FinalResults` | `"final_results"` | Spielergebnis des abgeschlossenen Spiels. Der Server sendet es bei `phase == GameComplete` an Host, Beamer und Satellit. |
| `RecapLeaderboard` | `"recap_leaderboard"` | Gesamtrangliste; wird angesteuert, wenn Host auf dem Presenter `manager:showLeaderboard` sendet (z. B. zum Zurückblättern). |

**Serde-Konfiguration:** `#[serde(rename_all = "snake_case")]` → Rust enum-Namen werden auf snake_case-Strings gemappt. (Vgl. `rust/protocol/src/experience.rs:43`.)

---

## Neue Projektion: GameResultPlayerProjection

Sichere Einzelspiel-Projektion ohne sensible Felder aus `FinishedData`.

| Feld | Typ | Bedeutung |
|------|-----|-----------|
| `username` | `String` | Spielername. |
| `points` | `i32` | Punkte des Spielers in diesem Spiel. |
| `rank` | `i32` | Rang des Spielers (1-basiert). |

**Serde:** `#[serde(rename_all = "camelCase")]` → Rust-Feld `username` → Wire `"username"`, etc.

---

## Neue Projektion: FinalResultsProjection

Sichere Ergebnisanzeige für alle drei Modi (Classic, FlowerBattle, PyramidClimb).

| Feld | Typ | Erforderlich | Bedeutung |
|------|-----|--------------|-----------|
| `playerRank` | `Option<i32>` | Nein | Rang des aktuellen Spielers. Wird nur auf dem personalisierten Spielerpfad gesetzt (`status_emit.rs:310`). |
| `displayResults` | `Array<GameResultPlayerProjection>` | Ja | Geordnete Liste der Spieler im Endergebnis. Auf Host/Display sendet der Server immer die vollständige Liste (`status_emit.rs:214-223,349-350`); nur auf dem Spielerpfad filtert der Server bei `endScreen = "private"` auf den eigenen Eintrag (`status_emit.rs:270-281,311-312`). Eine `top3`-Kürzung erfolgt erst beim Rendern im Client (`PlayerFinalResults.tsx:26-28`, `PlayerFinished.tsx:469`, `Podium.tsx:464,519`). |
| `teamStandings` | `Option<Array<TeamStanding>>` | Nein | Team-Ergebnisse für Team-Modi (FlowerBattle, PyramidClimb). Auf Host/Display sendet der Server alle Teams unverändert (`status_emit.rs:224,349-350`); auf dem Spielerpfad wird das Feld bei `endScreen = "private"` weggelassen (`status_emit.rs:313`). |
| `winnerTeamIds` | `Option<Array<String>>` | Nein | Siegerteams im FlowerBattle (auf dem Spielerpfad bei `endScreen = "private"` weggelassen, `status_emit.rs:314`). Das Wachstum entscheidet, ein Siegerteam kann also weniger Punkte haben. |

**Serde:** `#[serde(rename_all = "camelCase")]` + `#[serde(skip_serializing_if = "Option::is_none")]` für optionale Felder (fehlende Felder werden ausgelassen, nicht als `null` serialisiert).

**Sicherheit (Zeile 1910–1928 in experience.rs):** Der Test `final_results_projection_no_sensitive_finished_data_fields` bestätigt, dass **keine** dieser verbotenen Felder vorhanden sind: `recap`, `subject`, `top`, `autoMode`, `endScreen` — kein Datenleck aus `FinishedData`.

---

## Beispiel-Envelopes pro Modus

`ExperienceMode` (`rust/protocol/src/game.rs:120-127`) serialisiert im `camelCase` (`"classic"`, `"flowerBattle"`, `"pyramidClimb"`, `"deepSeaEscape"`), `ExperiencePayload` (`rust/protocol/src/experience.rs:765-775`) als getaggtes Objekt `{ "mode", "data" }` (bei `Classic` ohne `data`). Optionale `None`-Felder fehlen im JSON.

### Classic-Modus: GameComplete mit FinalResults

```json
{
  "mode": "classic",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 42,
  "terminalView": "final_results",
  "resultsProjection": {
    "displayResults": [
      { "username": "Alice", "points": 500, "rank": 1 },
      { "username": "Bob", "points": 450, "rank": 2 },
      { "username": "Charlie", "points": 400, "rank": 3 }
    ]
  },
  "payload": {
    "mode": "classic"
  }
}
```

### FlowerBattle: GameComplete mit Team-Standings

```json
{
  "mode": "flowerBattle",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 50,
  "terminalView": "final_results",
  "resultsProjection": {
    "displayResults": [
      { "username": "Team Red: Alice", "points": 1000, "rank": 1 },
      { "username": "Team Blue: Bob", "points": 900, "rank": 2 }
    ],
    "teamStandings": [
      { "teamId": "red", "points": 1000, "playerCount": 1 },
      { "teamId": "blue", "points": 900, "playerCount": 1 }
    ],
    "winnerTeamIds": ["red"]
  },
  "payload": {
    "mode": "flowerBattle",
    "data": {
      "state": { "...": "FlowerBattleState" }
    }
  }
}
```

### PyramidClimb: GameComplete mit FinalResults

```json
{
  "mode": "pyramidClimb",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 60,
  "terminalView": "final_results",
  "resultsProjection": {
    "displayResults": [
      { "username": "Alice", "points": 1500, "rank": 1 }
    ]
  },
  "payload": {
    "mode": "pyramid",
    "data": {
      "teamSteps": [],
      "stepCount": 9,
      "background": { "seed": "test", "recipeVersion": 1 },
      "isFinalStretch": false,
      "itemSpawns": []
    }
  }
}
```

---

## Host-Aktion: manager:showLeaderboard

Wenn der Host zwischen Finale und Gesamtrangliste umschalten möchte, sendet er das Signal `manager:showLeaderboard` mit `{ gameId }` an den Server.

**Sequenz:**
1. Host-UI emittiert `EVENTS.MANAGER.SHOW_LEADERBOARD` (`packages/common/src/constants.ts:53`)
2. Server verarbeitet in `rust/server/src/socket/manager/game_state.rs:151-158` (`toggle_terminal_view` in `status_emit.rs:1099-1115`)
3. Server antwortet mit neuem `ExperienceTransition`:
   - `terminalView` wechselt zwischen `"final_results"` und `"recap_leaderboard"`
   - `resultsProjection` enthält die zwischengespeicherte Projektion
   - **Revision wird NICHT erhöht** (Display-Anweisung, kein State-Change)

**Beispiel-Response:**
```json
{
  "mode": "classic",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 42,
  "terminalView": "recap_leaderboard",
  "resultsProjection": {
    "displayResults": [
      { "username": "Alice", "points": 500, "rank": 1 },
      { "username": "Bob", "points": 450, "rank": 2 }
    ]
  },
  "payload": {
    "mode": "classic"
  }
}
```

---

## Implementierungsstand (WP2–5 umgesetzt)

Die Felder `terminal_view` und `results_projection` sind server- und clientseitig vollständig verdrahtet:

- **Server / Snapshot / Reconnect (`status_emit.rs`, `snapshot.rs`, `lifecycle/mod.rs`, `display.rs`):**
  - `cache_final_results` (`status_emit.rs:231-243`) und `project_final_results` (`:208-227`) speichern die vollständige Projektion und `TerminalViewKind::FinalResults`; `build_experience_transition` (`:349-353`) liefert sie bei `ExperiencePhase::GameComplete` unverändert aus (keine serverseitige `top3`-Kürzung; nur der Spielerpfad filtert `endScreen = "private"` in `build_player_finale_replay`).
  - `finish_with` (`lifecycle/mod.rs:759-789`) ruft `save_finished_result` (`:718-737`) auf: fehlgeschlagene Snapshot-Speicherungen werden im Sekundentakt (`RESULT_SAVE_RETRY`) bis zu einer Frist von 5 Sekunden (`RESULT_SAVE_DEADLINE`) wiederholt; bei anhaltendem Fehler nach Ablauf der 5 Sekunden sendet der Server das Finale trotzdem (`publishing with result still pending`). `snapshot.rs:189-190,911-914` sichert `terminalView` und `finalResultsProjection`.
  - `display.rs:280-310,365-380` liefert den Terminal-Zustand auch für Classic- und spät gekoppelte Beamer.
- **Presenter-Shell & Finale-Komponenten:**
  - `FinalePresenter.tsx` routet `"final_results"` (Classic `Podium`, `FlowerBattleFinalResults`, `PyramidFinalResults`, `DeepSeaFinalResults`) und `"recap_leaderboard"` (`FinalStandings`).
  - Ein Beamer mit laufender DeepSea-, PyramidClimb- oder FlowerBattle-Szene zeigt das Szenenende ab dessen erstem gerenderten Bild für 2 Sekunden, dann das Finale. Bis zum ersten Bild gilt ein Ersatz-Timer von 10 Sekunden. Ist die Szene bereit und der Tab ausgeblendet, pausiert der Timer. Ein nach Spielende geöffneter Beamer zeigt direkt das Finale (`ExperienceDisplay.tsx:53-101,120-123`).
- **Player-Ende & E2E:**
  - `build_player_finale_replay` (`status_emit.rs:249-326`) und `PlayerFinalResults.tsx` (`:26-28`) zeigen das Finale (serverseitige `private`-Filterung auf dem Spielerpfad, clientseitige `top3`/`private`-Darstellungsregeln in `PlayerFinalResults.tsx`, `PlayerFinished.tsx:469` und `Podium.tsx:464,519`); abgedeckt durch `packages/web/src/pages/__tests__/finale.test.tsx` und `e2e/game-end.spec.ts`.

---

## Validierungschecks (rust/protocol/src/experience.rs)

Die folgenden Tests bestätigen die Integrität:

1. **final_results_projection_has_game_result_player_like_fields** (1812–1836) — Struktur, Serde-Serialisierung, Feldnamen camelCase
2. **terminal_view_kind_wire_values** (1839–1847) — Enum-Werte sind `"final_results"` und `"recap_leaderboard"`
3. **experience_transition_with_terminal_view_pyramid** (1850–1888) — Komplettes Envelope, Serde-Roundtrip
4. **experience_transition_terminal_view_optional_and_omitted_when_absent** (1891–1907) — Optional-Felder nicht serialisiert, wenn `None`
5. **final_results_projection_no_sensitive_finished_data_fields** (1910–1928) — Keine verbotenen Felder (`recap`, `subject`, `top`, `autoMode`, `endScreen`)

**Alle 5 Tests grün ✅** (Commit 885dfcac0: "Rust-Tests grün (68 gesamt)").

---

## TypeScript-Bindings

- `rust/protocol/bindings/TerminalViewKind.ts` — `"final_results" | "recap_leaderboard"`
- `rust/protocol/bindings/GameResultPlayerProjection.ts` — `username: string, points: number, rank: number`
- `rust/protocol/bindings/FinalResultsProjection.ts` — `playerRank?: number, displayResults, teamStandings?, winnerTeamIds?`
- `rust/protocol/bindings/ExperienceTransition.ts` — `terminalView?: TerminalViewKind, resultsProjection?: FinalResultsProjection`

Alle ts-rs-generiert, **frisch ab Commit 885dfcac0**.

---

## Status

✅ **IMPLEMENTIERT & VERIFIZIERT** — Additives, abwärtskompatibles Update mit vollständiger Server-, Snapshot-, Display-, Presenter- und Player-Verdrahtung.

---

**Dokument generiert:** 2026-08-09 · Review Commit 885dfcac0 · Quellen: experience.rs, protocol/bindings, status_emit.rs
