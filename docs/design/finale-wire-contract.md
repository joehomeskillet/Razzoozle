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
| `FinalResults` | `"final_results"` | Spielergebnis der aktuellen Szene (Einzelfrage oder Finale). Wird bei `phase == GameComplete` auf allen drei Displays (Host, Beamer, Satellit) synchron angezeigt. |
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
| `playerRank` | `Option<i32>` | Nein | Rang des aktuellen Spielers. Wird nur gesetzt, wenn der Host den Spieler verfolgt. |
| `displayResults` | `Array<GameResultPlayerProjection>` | Ja | Geordnete Liste der Spieler im Endergebnis (Top-5 oder alle). |
| `teamStandings` | `Option<Array<TeamStanding>>` | Nein | Team-Ergebnisse für Team-Modi (FlowerBattle, PyramidClimb). |
| `winnerTeamIds` | `Option<Array<String>>` | Nein | Siegerteams im FlowerBattle. Das Wachstum entscheidet, ein Siegerteam kann also weniger Punkte haben. |

**Serde:** `#[serde(rename_all = "camelCase")]` + `#[serde(skip_serializing_if = "Option::is_none")]` für optionale Felder.

**Sicherheit (Zeile 1780–1798 in experience.rs):** Der Test `final_results_projection_no_sensitive_finished_data_fields` bestätigt, dass **keine** dieser verbotenen Felder vorhanden sind: `recap`, `subject`, `top`, `autoMode`, `endScreen` — kein Datenleck aus `FinishedData`.

---

## Beispiel-Envelopes pro Modus

### Classic-Modus: GameComplete mit FinalResults

```json
{
  "mode": "classic",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 42,
  "terminalView": "final_results",
  "resultsProjection": {
    "playerRank": 2,
    "displayResults": [
      { "username": "Alice", "points": 500, "rank": 1 },
      { "username": "Bob", "points": 450, "rank": 2 },
      { "username": "Charlie", "points": 400, "rank": 3 }
    ],
    "teamStandings": null
  },
  "payload": { "data": "..." }
}
```

### FlowerBattle: GameComplete mit Team-Standings

```json
{
  "mode": "flower_battle",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 50,
  "terminalView": "final_results",
  "resultsProjection": {
    "playerRank": null,
    "displayResults": [
      { "username": "Team Red: Alice", "points": 1000, "rank": 1 },
      { "username": "Team Blue: Bob", "points": 900, "rank": 2 }
    ],
    "teamStandings": [
      { "team_id": "red", "name": "Red", "score": 1000 },
      { "team_id": "blue", "name": "Blue", "score": 900 }
    ]
  },
  "payload": { "data": "..." }
}
```

### PyramidClimb: GameComplete mit FinalResults

```json
{
  "mode": "pyramid_climb",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 60,
  "terminalView": "final_results",
  "resultsProjection": {
    "playerRank": 1,
    "displayResults": [
      { "username": "Alice", "points": 1500, "rank": 1 }
    ],
    "teamStandings": null
  },
  "payload": { "data": "..." }
}
```

---

## Host-Aktion: manager:showLeaderboard

Wenn der Host die Gesamtrangliste anzeigen möchte, sendet er das Signal `manager:showLeaderboard` mit `{ gameId }` an den Server.

**Sequenz:**
1. Host-UI emittiert `EVENTS.MANAGER.SHOW_LEADERBOARD` (`packages/common/src/constants.ts:53`)
2. Server verarbeitet in `rust/server/src/socket/manager/game_state.rs`
3. Server antwortet mit neuem `ExperienceTransition`:
   - `terminalView` wechselt zu `"recap_leaderboard"`
   - `resultsProjection` enthält die aktuelle Gesamtrangliste
   - **Revision wird NICHT erhöht** (Display-Anweisung, kein State-Change)

**Beispiel-Response:**
```json
{
  "mode": "classic",
  "phase": "game_complete",
  "revision": 42,
  "terminalView": "recap_leaderboard",
  "resultsProjection": {
    "playerRank": 2,
    "displayResults": [
      { "username": "Alice", "points": 500, "rank": 1 },
      { "username": "Bob", "points": 450, "rank": 2 }
    ],
    "teamStandings": null
  },
  "payload": { "data": "..." }
}
```

---

## Offene Implementierungsfragen für WP2–5

**Diese Felder werden derzeit immer auf `None` gesetzt (rust/server/src/socket/status_emit.rs:223-224).** WP2–5 müssen implementieren:

### WP2 (Server/Snapshot/Reconnect)
- Wo wird `terminal_view` und `results_projection` mit echten Daten gefüllt, wenn `phase == GameComplete`?
- Snapshot muss `terminal_view` + `results_projection` + `revision` speichern für Reconnect

### WP3 (Presenter-Shell + Routen)
- Presenter-UI prüft auf `terminalView`-Wechsel und rendert entsprechende Komponente
- `manager:showLeaderboard`-Handler: Transition mit `terminalView: "recap_leaderboard"` senden

### WP4 (Finale aller drei Modi)
- Classic: `resultsProjection` mit Top-N-Spielern füllen
- FlowerBattle: `resultsProjection` + `teamStandings` füllen
- PyramidClimb: `resultsProjection` mit finalen Rängen füllen

### WP5 (Player-Ende + E2E)
- Player-UI: Quando erhält `terminalView: "final_results"`, zeigt Endergebnis
- E2E-Test: Verifiziert, dass `terminal_view` und `resultsProjection` auf allen Displays sync sind

---

## Validierungschecks (rust/protocol/src/experience.rs)

Die folgenden Tests bestätigen die Integrität:

1. **final_results_projection_has_game_result_player_like_fields** (1686–1709) — Struktur, Serde-Serialisierung, Feldnamen camelCase
2. **terminal_view_kind_wire_values** (1712–1720) — Enum-Werte sind `"final_results"` und `"recap_leaderboard"`
3. **experience_transition_with_terminal_view_pyramid** (1723–1758) — Komplettes Envelope, Serde-Roundtrip
4. **experience_transition_terminal_view_optional_and_omitted_when_absent** (1761–1777) — Optional-Felder nicht serialisiert, wenn `None`
5. **final_results_projection_no_sensitive_finished_data_fields** (1780–1798) — Keine verbotenen Felder (`recap`, `subject`, `top`, `autoMode`, `endScreen`)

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

✅ **STRUKTURELL SAUBER** — Additives, abwärtskompatibles Update. Optionale Felder, saubere Serde-Konfiguration, FinishedData-Sicherheit bestätigt, Testabdeckung vollständig.

**Für WP2–5:** Strukturen bereit. Implementierung muss Orte definieren, wo Felder mit echten Daten gefüllt werden (derzeit immer `None`) und Snapshot diese Felder speichern.

---

**Dokument generiert:** 2026-08-09 · Review Commit 885dfcac0 · Quellen: experience.rs, protocol/bindings, status_emit.rs
