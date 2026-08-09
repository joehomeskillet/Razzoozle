# Finale Wire-Vertrag — Natives Finale für alle Modi

Additive Erweiterung des `game:experience`-Envelopes (S2C) für sichere Ergebnisanzeigen in Flower-Battle, Deep-Sea und Pyramid. Entwurf: Host steuert Endansicht; Clients (Beamer, Satellit, Player-HUDs) synchronisieren Terminal-View und Projektionsdaten ohne Zugriff auf sensible `FinishedData` (z. B. Antwortblatt, Scoring-Details).

## Typdefinitionen

### `TerminalViewKind` (Rust: `rust/protocol/src/experience.rs:37–50`)

Enum mit zwei Varianten, die steuern, welche Endansicht gerade angezeigt wird.

- **`FinalResults`**: Spielergebnis / Abschluss der aktuellen Szene. Zeigt individuellen Rang und Ergebnis-Ranking an.
- **`RecapLeaderboard`**: Gesamtrangliste über alle Szenen hinweg. Host drückt „Zurück"-Button oder ähnlich, um nach dem Finale zur Übersicht zu springen.

Serde-Namen: snake_case auf dem Draht (`final_results`, `recap_leaderboard`). TypeScript-Binding: `TerminalViewKind = "final_results" | "recap_leaderboard"`.

### `GameResultPlayerProjection` (Rust: `rust/protocol/src/experience.rs:52–57`)

Sichere Projektion eines Einzelspielers ohne sensible `FinishedData`-Felder (z. B. Antwortblatt, Lösungszeiten).

- **`username: String`**: Display-Name des Spielers oder Team-Labels (z. B. „Alice", „Team Red", „Player 3").
- **`points: i32`**: Erzielte Punkte in dieser Szene (Ganzzahl).
- **`rank: i32`**: Rang dieses Spielers im Ranking dieser Szene (1-basiert; Rang 1 = bestes Ergebnis).

Beispiel (Blüten-Battle):
```json
{
  "username": "Alice",
  "points": 450,
  "rank": 1
}
```

### `FinalResultsProjection` (Rust: `rust/protocol/src/experience.rs:59–71`)

Sichere Ergebnis-Projektion für Finale-Ansicht. Enthält Rankings und optionale Team-Zusammenfassungen, aber NIEMALS rohes `FinishedData`.

- **`playerRank: Option<i32>`** (TS: `playerRank?: number`): Der Rang des lokalen Spielers (1-basiert; `None`/`undefined` wenn nicht anwendbar, z. B. bei Beamer-Anzeige). Optional; wird aus JSON weggelassen, wenn `None`.
- **`displayResults: Vec<GameResultPlayerProjection>`** (TS: `displayResults: GameResultPlayerProjection[]`): Liste der top-N Spieler in Rangfolge (aufsteigend nach Rank). Mindestens 1, maximal ca. 10–20 (abhängig vom Modus und Bildschirmgröße).
- **`teamStandings: Option<Vec<TeamStanding>>`** (TS: `teamStandings?: TeamStanding[]`): Optionale Team-Zusammenfassung bei Team-basierten Modi (Blüten-Battle, Pyramide). `None`/`undefined` bei Solo-Modi. Wird aus JSON weggelassen, wenn `None`.

Beispiel (Pyramide, Team-Modus):
```json
{
  "playerRank": 1,
  "displayResults": [
    {
      "username": "Team Red",
      "points": 1000,
      "rank": 1
    },
    {
      "username": "Team Blue",
      "points": 950,
      "rank": 2
    }
  ],
  "teamStandings": [
    {
      "teamId": 1,
      "teamName": "Red",
      "totalPoints": 5230,
      "scenesWon": 2
    },
    {
      "teamId": 2,
      "teamName": "Blue",
      "totalPoints": 5180,
      "scenesWon": 1
    }
  ]
}
```

Beispiel (Deep-Sea, Solo-Modus, Beamer-Anzeige ohne Player-Rank):
```json
{
  "displayResults": [
    {
      "username": "Player 1",
      "points": 320,
      "rank": 1
    },
    {
      "username": "Player 2",
      "points": 280,
      "rank": 2
    },
    {
      "username": "Player 3",
      "points": 220,
      "rank": 3
    }
  ]
}
```

### `ExperienceTransition` — Erweiterung (Rust: `rust/protocol/src/experience.rs:108–116`)

Die bestehende `ExperienceTransition`-Struktur wird ADDITIV erweitert um zwei optionale Felder:

- **`terminal_view: Option<TerminalViewKind>`** (TS: `terminalView?: TerminalViewKind`): Welche Endansicht wird gerade angezeigt. `None`/`undefined` für alle nicht-Finale-Phasen (z. B. `Question`, `TransitionBetween`). Wird aus JSON weggelassen, wenn `None`.
- **`results_projection: Option<FinalResultsProjection>`** (TS: `resultsProjection?: FinalResultsProjection`): Die sichere Ergebnis-Projektion für die aktuelle Terminal-View. `None`/`undefined` wenn `terminal_view` auch `None` ist, oder in Nicht-Finale-Phasen. Wird aus JSON weggelassen, wenn `None`.

Alle anderen Felder von `ExperienceTransition` bleiben unverändert: `mode`, `phase`, `phaseStartedAtServerMs`, `phaseDurationMs`, `revision`, `answered`, `total`, `payload`.

**Abwärtskompatibilität**: Clients, die diese Felder nicht verstehen, ignorieren sie einfach (weil sie in JSON fehlen oder als `null` kodiert sind). Alte Clients funktionieren weiterhin.

## Envelope-Beispiele nach Modus

### Flower-Battle — Szenen-Abschluss (FinalResults)

**Moment**: Szene endet, `phase: GameComplete`, `terminal_view: FinalResults` wird gesendet.

```json
{
  "mode": "flower_battle",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 42,
  "terminalView": "final_results",
  "resultsProjection": {
    "playerRank": 3,
    "displayResults": [
      {
        "username": "Alice",
        "points": 480,
        "rank": 1
      },
      {
        "username": "Bob",
        "points": 450,
        "rank": 2
      },
      {
        "username": "You (Team Yellow)",
        "points": 420,
        "rank": 3
      }
    ],
    "teamStandings": [
      {
        "teamId": 1,
        "teamName": "Red",
        "totalPoints": 3200,
        "scenesWon": 2
      },
      {
        "teamId": 2,
        "teamName": "Blue",
        "totalPoints": 3100,
        "scenesWon": 1
      },
      {
        "teamId": 3,
        "teamName": "Yellow",
        "totalPoints": 3050,
        "scenesWon": 0
      }
    ]
  },
  "payload": {
    "flower_battle": {
      "team": "yellow",
      "garden_layout": {
        "seed": "game-42-garden",
        "recipe_version": 1
      }
    }
  }
}
```

### Deep-Sea — Szenen-Abschluss (FinalResults), Solo-Modus

**Moment**: Tauchgang endet, `phase: GameComplete`, `terminal_view: FinalResults`, `playerRank` nur auf Player-HUDs (Beamer zeigt Rank `undefined`).

```json
{
  "mode": "deep_sea",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000005000,
  "revision": 13,
  "terminalView": "final_results",
  "resultsProjection": {
    "playerRank": 2,
    "displayResults": [
      {
        "username": "Player 7",
        "points": 560,
        "rank": 1
      },
      {
        "username": "You",
        "points": 540,
        "rank": 2
      },
      {
        "username": "Player 3",
        "points": 490,
        "rank": 3
      }
    ]
  },
  "payload": {
    "deep_sea": {
      "trench_depth": 8000,
      "atmosphere": {
        "seed": "game-42-trench",
        "recipe_version": 1,
        "theme": "midnight"
      }
    }
  }
}
```

### Pyramid Climb — Szenen-Abschluss (FinalResults), Team-Modus

**Moment**: Etappe abgeschlossen, `phase: GameComplete`, `terminal_view: FinalResults` mit Team-Rankings.

```json
{
  "mode": "pyramid_climb",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000010000,
  "revision": 9,
  "terminalView": "final_results",
  "resultsProjection": {
    "playerRank": 1,
    "displayResults": [
      {
        "username": "Team Red",
        "points": 1200,
        "rank": 1
      },
      {
        "username": "Team Green",
        "points": 1050,
        "rank": 2
      }
    ],
    "teamStandings": [
      {
        "teamId": 1,
        "teamName": "Red",
        "totalPoints": 8400,
        "scenesWon": 3
      },
      {
        "teamId": 2,
        "teamName": "Green",
        "totalPoints": 7900,
        "scenesWon": 2
      }
    ]
  },
  "payload": {
    "pyramid_climb": {
      "team_steps": [9, 8, 7],
      "step_count": 9,
      "background": {
        "seed": "game-42-pyramid",
        "recipe_version": 1
      }
    }
  }
}
```

### Nach Host-Aktion `manager:showLeaderboard` (RecapLeaderboard)

**Moment**: Host drückt „Gesamtrangliste anzeigen" während Finale läuft. `terminal_view` wechselt zu `RecapLeaderboard`.

```json
{
  "mode": "flower_battle",
  "phase": "game_complete",
  "phaseStartedAtServerMs": 1700000000000,
  "revision": 43,
  "terminalView": "recap_leaderboard",
  "resultsProjection": {
    "playerRank": 3,
    "displayResults": [
      {
        "username": "Alice",
        "points": 2850,
        "rank": 1
      },
      {
        "username": "Bob",
        "points": 2800,
        "rank": 2
      },
      {
        "username": "You (Team Yellow)",
        "points": 2750,
        "rank": 3
      }
    ],
    "teamStandings": [
      {
        "teamId": 1,
        "teamName": "Red",
        "totalPoints": 13200,
        "scenesWon": 3
      },
      {
        "teamId": 2,
        "teamName": "Blue",
        "totalPoints": 13100,
        "scenesWon": 2
      },
      {
        "teamId": 3,
        "teamName": "Yellow",
        "totalPoints": 12950,
        "scenesWon": 1
      }
    ]
  },
  "payload": { "flower_battle": { ... } }
}
```

## Host-Aktion: `manager:showLeaderboard`

**Wire-Name**: `manager:showLeaderboard` (beide: `rust/protocol/src/constants.rs:259` und `packages/common/src/constants.ts`).

**Richtung**: Client → Server (Host drückt Button).

**Payload**: Keine Parameter erwartet.

```typescript
// Manager sendet:
socket.emit("manager:showLeaderboard")
```

**Server-Verarbeitung**:
1. Host muss authentifiziert sein (Manager).
2. Ein aktives Spiel mit `phase: GameComplete` muss laufen.
3. Server aktualisiert `terminal_view` auf `RecapLeaderboard` (falls nicht bereits).
4. Server sendet neues `ExperienceTransition`-Envelope mit `terminal_view: RecapLeaderboard` + aktualisierter `results_projection` (Gesamt-Punkte statt Szenen-Punkte).
5. Alle Clients (Beamer, Satelliten, Player-HUDs) empfangen das Envelope und rendern die Gesamtrangliste.

**Rückkehr von Gesamtrangliste zu Szenenergebnis**: Host drückt „Szenendetails anzeigen" oder ähnlich. Server sendet `terminal_view: FinalResults` mit `results_projection` für die aktuelle Szene.

## Snapshot & Reconnect

**Endansicht + Revision im Snapshot**: Neue Felder `terminal_view` und `results_projection` sind Teil des Snapshot (`rust/server/src/gamestate.rs` oder `snapshot.rs`), damit Reconnect-Clients in allen drei Modi die korrekte Terminal-View erhalten, auch wenn sie nach dem Finale zurückkommen.

**Snapshot-Struktur** (vereinfacht):
```rust
pub struct GameSnapshot {
    pub experience: ExperienceTransition,  // Hier liegen terminal_view + results_projection
    pub revision: i32,
    // ... rest ...
}
```

Reconnect-Flow:
1. Player verbindung ab, dann neu (z. B. Web-App-Refresh).
2. Server schickt aktuellen Snapshot.
3. Snapshot enthält `terminal_view: RecapLeaderboard` (falls Host das gerade angezeigt hat).
4. Client rendert die Gesamtrangliste, nicht das Szenenergebnis.

## Testabdeckung (neue Tests in Commit 885dfcac0)

Alle Tests in `rust/protocol/src/experience.rs:1682–1798`:

1. **`final_results_projection_has_game_result_player_like_fields`**: Struktur-Check; verifiziert, dass `playerRank`, `displayResults`, `username`, `points`, `rank` vorhanden sind.
2. **`terminal_view_kind_wire_values`**: Enum-Serde; `FinalResults` → `"final_results"`, `RecapLeaderboard` → `"recap_leaderboard"`.
3. **`experience_transition_with_terminal_view_pyramid`**: Roundtrip; Pyramide mit `terminal_view: FinalResults` + `results_projection`. Serialisiert → Deserialisiert → Vergleich.
4. **`experience_transition_terminal_view_optional_and_omitted_when_absent`**: Optionalität; `terminal_view: None` wird NICHT in JSON geschrieben (`skip_serializing_if`).
5. **`final_results_projection_no_sensitive_finished_data_fields`**: Verifiziert, dass kein Feld aus `FinishedData` (z. B. Antwortblatt) in der Projektion vorhanden ist. Liste der verbotenen Felder: `answers`, `answer_times`, `answer_metadata`, `score_breakdown`, usw.

Alle Tests im Commit: ✅ OK (68 Tests gesamt, alle grün).

## Rust-Gate & TS-Bindings

- **Rust**: `cargo test --lib experience` — alle 68 Tests passieren.
- **TypeScript**: Bindings werden von `ts-rs` automatisch generiert und sind fresh nach Commit 885dfcac0:
  - `rust/protocol/bindings/TerminalViewKind.ts` (6 Zeilen)
  - `rust/protocol/bindings/GameResultPlayerProjection.ts` (6 Zeilen)
  - `rust/protocol/bindings/FinalResultsProjection.ts` (8 Zeilen)
  - `rust/protocol/bindings/ExperienceTransition.ts` (updated, +2 Zeilen)

## Abhängigkeiten für WP2–5

### WP2: Server/Snapshot/Reconnect

**Benötigt**: Die Vertragsdatei und Commit 885dfcac0 (eben live). Definiert:
- Wo `terminal_view` + `results_projection` in `ExperienceTransition` passen.
- Wie sie in Snapshot gespeichert werden.
- Reconnect-Verhalten (Client erhält `terminal_view` aus Snapshot).

**Neue Aufgaben für WP2**:
- `GameSnapshot` erweitern (falls nicht bereits): `terminal_view` + `results_projection` einfrieren.
- Host-Aktion `manager:showLeaderboard` implementieren: Server-Handler setzen `terminal_view: RecapLeaderboard`, neue `results_projection` mit Gesamt-Punken emittieren.
- Snapshot-Dump/Restore testen (Roundtrip mit neuen Feldern).

### WP3: Presenter-Shell + Routen

**Benötigt**: Vertrag + WP2-Output (funktionierendes Snapshot mit `terminal_view`).

**Neue Aufgaben**:
- Router-Layout für Finale-Ansicht: `FinalResults` vs. `RecapLeaderboard` als Unterschied.
- Beamer-Komponente: zeigt `displayResults` + `teamStandings` (kein `playerRank`).
- Player-HUD: zeigt `playerRank` + `displayResults`.
- Übergänge: von Frage → `FinalResults` → `RecapLeaderboard` → (Host drückt „Zurück") → nächste Szene oder Spielende.

### WP4: Finale aller drei Modi

**Benötigt**: Vertrag + WP3-Output (funktionierendes Presenter-Layout).

**Neue Aufgaben**:
- Blüten-Battle: `FinalResultsProjection` mit `teamStandings` beim Szenende.
- Deep-Sea: `FinalResultsProjection` ohne `teamStandings` (Solo-Modus).
- Pyramide: `FinalResultsProjection` mit `teamStandings` beim Etappen-Abschluss.
- Daten-Quelle: `FinishedData` → sichere `GameResultPlayerProjection`-Liste projizieren (kein sensibles Material).

### WP5: Player-Ende + E2E

**Benötigt**: Vertrag + WP2–4 (alles zusammen funktionierend).

**Neue Aufgaben**:
- Teste Reconnect nach Finale in allen drei Modi (muss `terminal_view` aus Snapshot behalten).
- Teste Host-Aktion `manager:showLeaderboard` (wechselt auf `RecapLeaderboard`).
- E2E: Start-Spiel → Frage → Szenenergebnis → Gesamtrangliste → nächste Szene oder Ende.

## Zusammenfassung: Keine Blocker

- ✅ Vertrag ist additiv; alte Clients ignorieren neue Felder.
- ✅ Keine `FinishedData`-Leckage; nur `GameResultPlayerProjection` auf dem Draht.
- ✅ Serde/TS-Konsistenz verifiziert (Tests + frische Bindings).
- ✅ Alle neuen Felder vorhanden für WP2–5 (snapshot, routing, projections, reconnect).
- ✅ Testabdeckung: 5 neue Tests; Roundtrips, Optionalität, Serde-Namen.

**WP2–5 können sofort starten.**
