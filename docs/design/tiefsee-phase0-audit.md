# Tiefsee Phase-0-Audit (read-only, 2026-08-06)

Faktenbasis für Plan 2 (Rust `DeepSeaPayload`-Race-Form) und die Client-Phasen.
Drei parallele Audits (Rust / Client / i18n), alle Anker auf main nach Merge
der CORE-Welle 1. Ergänzt `docs/design/tiefsee-fischrennen-design.md` (BINDEND).

## 1. Rust — Projektions-Quellen

- **Score:** `Player.points` / `Player.streak` kumulieren direkt auf dem
  Player-Objekt (`rust/protocol/src/player.rs:26-27`); kein separater Store.
- **Rang (kanonisch):** `GameState::sorted_leaderboard()`
  (`rust/engine/src/state/mod.rs:792-799`), Tie-Break exakt: Punkte
  absteigend, dann `username` aufsteigend. ⚠️ Es existieren drei
  Inline-Duplikate mit abweichenden Tie-Breaks
  (`reveal_helpers.rs:511-524` nur Punkte; `mod.rs:464-469` client_id) —
  **DeepSea nutzt AUSSCHLIESSLICH `sorted_leaderboard()`** („Tie-Break wie
  Bestand" = diese Funktion).
- **Rundendaten (Reveal-Fenster):** `RoundResult { client_id, correct,
  points, streak, first_correct, response_time_ms, answered, … }`
  (`rust/engine/src/state/results.rs:4-15`), gebaut im `reveal()`-Loop
  (`mod.rs:380-432`), liegt in `last_round_results` (`mod.rs:104`) und
  `game.last_show_result_data` (Reconnect-Cache, `reveal_helpers.rs:589,
  646-647`). **Flüchtig**: wird beim nächsten Rundenstart geleert
  (`mod.rs:213-215`). ⇒ `last_correct`/Schub-Intensität muss der
  DeepSea-Builder im Post-Reveal-Fenster aus `last_round_results` ableiten —
  es gibt keinen persistenten History-Store mit berechneten Werten.
- **Identität (Design-Caveat GELÖST):** `Player.client_id`
  (`player.rs:22-23`) ist über Reconnect stabil; `Player.id` (Socket) wird
  bei `register_reconnect()` neu gesetzt (`session.rs:229-465`, Token-Match
  + client_id-Fallback). ⇒ **Renn-Bahn-Schlüssel = `client_id`, nie
  Socket-ID.**
- **Stub-Status:** `ExperiencePayload::DeepSea(DeepSeaPayload{ chase:
  ChaseState })` (`protocol/src/experience.rs:87-96, 588-609`) wird heute
  NUR in `default_payload_for_mode()` mit Nullwerten gebaut
  (`status_emit.rs:290-308`); kein Lifecycle-Tick, kein Snapshot-Feld
  (Snapshot persistiert nur den Mode-Tag, `snapshot.rs:471-482`). Toter
  Wire-Stub — Body-Ersatz gefahrlos; Docking-Punkt für einen Tick ist der
  `ModeOutcome`-Hook-Contract (`mod.rs:31-40`, Verweis #892 in
  `flower_battle_tick.rs:1-6`).
- **Emit-Generik (fertig wiederverwendbar):** `ExperienceTransition`-Envelope
  (`experience.rs:53-71`), `build_experience_transition()`
  (`status_emit.rs:199-227`, einzige Payload-Einhängestelle Zeile 225),
  `EXPERIENCE_REVISION` (prozess-global, `status_emit.rs:41`),
  `emit_experience_to_display_room()` (`status_emit.rs:230-239`),
  Phase-Mapping + Post-Reveal-Gates (`status_emit.rs:143-196, 243+`). ⇒
  Plan 2 ersetzt **nur** den DeepSea-Arm von `default_payload_for_mode`
  (+ optionaler Reveal-Hook); Envelope/Transport bleiben unberührt.

## 2. Client — Consumer-Check (Risiko §5.4 abgeräumt)

- **`ChaseState`/`DeepSeaPayload` sind client-seitig consumer-frei**: null
  Importe in `packages/` (nur Enum-Literal `'deepSeaEscape'` in
  `socket.ts:87` + Manager-Options-Einträge + Test-Fixtures). Kein
  Hand-Mirror-Typ (Konvention: Bindings werden hand-gespiegelt, nie direkt
  importiert — Kommentar `experience.ts:116` bestätigt Abwesenheit).
  **Body-Ersatz bruchfrei möglich.**
- **Display heute:** `ExperienceDisplay.tsx:25-27` brancht nur auf
  `flowerBattle`; `deepSeaEscape` fällt in den generischen content-freien
  Platzhalter (`:34-58`, Test `:88-93`).
- **Manager:** `deep_sea_escape`-Option (`ConfigSelectQuizz.tsx:80-84`,
  Icon `Waves`) hat KEIN `requiresTeams` ⇒ faktisch `false` — für das
  Per-Spieler-Rennen ist im Manager **nichts zu ändern**; Team-Assignment-UI
  bleibt schon heute ausgeblendet. Start-Gate serverseitig: nur „≥1
  Player connected" (`game_flow/experience.rs:76-79`).
- **Player-Status-Vorlage (1:1 übertragbar):** Prädikat + Store-Feld +
  `hydrate`/`receive` mit `shouldIgnoreRevision`-LWW (`player.ts:365-381`)
  + Event-Listener (`$gameId.tsx:190-194`) + Gate-Render (`:379,394`).

## 3. i18n — Inventar + Verfahren

- `selectQuizz.experienceMode.options.deep_sea_escape.{name,description}`
  existiert in ALLEN 6 Locales (de: „Tiefsee-Flucht" —
  Umbenennung auf **„Tiefseeschlucht"** ist per Design-Doc entschieden,
  reiner Content-Change).
- FLB-Vorlage für Gruppen-Platzierung: `manager.json`
  (`gameMode.sections.flowerBattle` + `gameMode.flowerBattle.*`),
  `game.json` (`flowerBattlePlayerStatus.*`, `flowerBattle.*`),
  `experience_hud.json` (`flowerBattlePresenter.*`). Tiefsee-Pendants:
  `deepSeaPlayerStatus.*`, `deepSeaPresenter.*`, optional
  `gameMode.deepSea.*` (nur falls Konfig-Tab). **Keine Vote-Dialog-Keys**
  (B pur hat keine Votes, Nicht-Ziel §7).
- Verfahren: Keys NIE von Hand — `node scripts/locale-sync.mjs apply
  <translations.json>` (idempotent, alle 6 Locales), danach
  `locale-sync.mjs check` (Paritäts-Gate).

## 4. Konsequenzen für Plan 2 (Payload-WP)

1. `ChaseState` entfernen, `DeepSeaPayload` = Race-Form
   (`players: Vec<DeepSeaPlayerState>` per Design §2, Schlüssel
   `client_id`), Bindings regenerieren.
2. Projektion `build_deep_sea_payload_from_game()`: `progress` aus
   `Player.points` normalisiert, `rank` aus `sorted_leaderboard()`,
   `streak` vom Player, `answered` aus `current_answers`,
   `last_correct` NUR im Post-Reveal-Fenster aus `last_round_results`
   (Reveal-Disziplin serverseitig erzwungen).
3. Zustandslos pro Emit — kein Snapshot-Delta nötig (Mode-Tag reicht,
   Reconnect rehydriert über den normalen Emit-Pfad).
4. Einhängestelle: DeepSea-Arm in `default_payload_for_mode`
   (`status_emit.rs:296-303`) ersetzen; optional Reveal-Hook am
   `ModeOutcome`-Contract für Boost-Events.
5. Tests: Serde-Shape, Determinismus (gleicher State ⇒ gleiche Payload),
   Reveal-Disziplin (`last_correct` nie pre-Reveal), Reconnect
   (client_id-Stabilität), Tie-Break identisch `sorted_leaderboard`.
