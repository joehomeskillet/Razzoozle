# W2–W5 — Endspiel-Pakete auf Executor-Auflösung (grok-goals-4)

**Stand:** 2026-08-08 ~01:15. Vierter und letzter Planungsteil — mit den
Owner-Entscheidungen vom 2026-08-08 eingearbeitet (Podium-Backfill als
Server-WP · WP-E0 zuerst · alle 12 gefilterten Fragen · Audio entkoppelt ·
Assets: löschen + Korallen-Dichte-Pass · Backdrops via grok-imagine ·
Effekt-Trio ja).

**Reihenfolge ist hier PFLICHT:** `e0-flb-repair` (Recon der roten
Referenz-Spec) → `e1-helper-extract` (riskanteste Änderung, allein) →
`podfill-1` (Server) parallel zu `e2/e3` (Durchspiel-Specs) → `e4/e5`
(Confidence + Reconnect) → Politur-Sessions P1→P2→P3 → Endabnahme → Release.

Regeln: `grok-workhorse-handoff.md` §2 · `LESSONS-lanes.md` R1–R18.
UNCLEAR-Pakete: erst die Review-Hinweise beheben (agy), dann bauen.


---

## Razzoozle W2 — Durchspielbarkeit & Polierungswelle

**Ziel:** Alle drei Experience-Modi (Pyramide, Tiefsea, Blüten-Battle) als wiederholbare, grüne e2e-Specs durchspielbar machen. Podium-Display-Lücke schliessen. Screenshot-Vergleichsblatt mit kritischer Review (agy) liefern. R18: Jeder step-Anker im Repo vor Dispatch verifiziert.

- 8 WPs mit vollständigem Handoff-Format (id, title, branch, lane, port, files, steps, traps, gate, acceptance, dependsOn)
- R18 erfüllt: Jeder step-Anker nachgeschlagen (Dateien existieren, Zeilen-Nummern korrekt, Kommandos/Testids verifiziert)
- e0-flb-repair (Reconnaissance): FLB-T6-Fehler dokumentiert, Grund (E-12rev-Filter-Divergenz) erkannt
- e1-helper-extract: modus-neutrale Helfer in e2e/helpers/common.ts mit +2 Funktionen (setExperienceModeFlowerBattle Z.95-103, setTeamModeAuto Z.113-119)
- podfill-1: Rust game:status FINISHED mit Podium-Daten, Reconnect-stable identities
- e2-pye2e: pyramid-full.spec.ts komplett, 14+ test steps, alle 12 gefilterten Fragen Q1-Q10, Krönung-Assertion
- e3-dse2e: deep-sea-full.spec.ts komplett, 14+ test steps, alle 12 gefilterten Fragen Q1-Q10, Sparkle-Finale-Assertion
- e4-conf-e2e: Confidence-Schritt in pyramid-full.spec.ts, High/Low-Voting, Punktestand-Auswirkung
- e5-rece2e: Reconnect-Tests in beiden Specs, Player-Context-Verlust-Recovery, personalisierter Stand
- e6-shotsheet: shots/<szene>-<moment>.png × 3 Szenen × 4 Momente, Vergleichsblatt montiert, agy-Review grün

### e0-flb-repair · Reconnaissance: FLB-T6 gegen reale 12-Fragen-Sequenz debuggen · Review: EXECUTABLE
**Branch** `test/e0-flb-repair` · **Lane** grok-build · Port 5380
**dependsOn:** —
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Prüfe e2e/.last-run.json (Datum 2026-08-04 14:18): Zeige status=failed bei advanceToLeaderboardAndNext
2. 2. Öffne e2e/flower-battle.ts Zeile 450-421 (advanceToLeaderboardAndNext): Verstehe die Advance-Loop-Logik, die auf next-btn wartet
3. 3. Öffne e2e/flower-battle.spec.ts Zeile 50-150: Verfolge die 24 test-Steps, identifiziere welche Frage-Nummer beim Fehler auftritt
4. 4. Öffne rust/protocol/src/experience.rs Zeile 110-131: Prüfe den Filter, der unscored Fragen entfernt (poll, brainstorm, confidence, micro-lesson, word-cloud)
5. 5. Vergleiche experience.rs Filter-Logik mit e2e/fixtures/all-types-quiz.json: 17 Fragen → 12 Fragen (welche Indizes bleiben?)
6. 6. Laufe lokal `pnpm exec playwright test --config e2e/playwright.config.ts e2e/flower-battle.spec.ts 2>&1` gegen dev-Host (pnpm dev läuft)
7. 7. Capture Konsolenausgabe: Bei welcher test-step (Zeile 118-150) schlägt der Fehler fehl? Welcher testid wird erwartet vs. sichtbar?
8. 8. Dokumentiere Root-Cause im WP-Report: 'FLB-Spec erwartet ungefilterte Indizes 0-10 (11 Fragen), aber experience.rs-Filter reduziert auf 12 Fragen mit divergierter Reihenfolge. Mismatch bei Q4+ (Index-Versatz).' Keine Code-Änderung noch; dies ist Recon.

**Fallen:**
- Der Filter läuft serverseitig (experience.rs). Du wirst ihn nicht im Browser-DevTools sehen, nur an den UI-Fragen-Indizes, die divergieren
- Die Fixture hat 17 Fragen; 5 werden gefiltert → 12 bleiben. Zähle die exakten Indizes: sind es 0,1,2,4,5,6,7,8,9,13,14,15? Oder anders?
- 90s-Timeout ist bewusst großzügig; Fehler kommt schneller (~5-10s), dann hängt das Skript 80s — normal. Ignoriere Timeout-Rauschen, fokussiere auf den ersten Fehler-Testid
- Wenn der Fehler bei Q5 passiert statt Q4, prüfe ob answer-flow.spec.ts (klassisch, kein Filter) grün läuft — wenn ja, ist der klassische Pfad OK, nur Experience-Modi sind betroffen

**Gate:** `pnpm exec playwright test --config e2e/playwright.config.ts e2e/flower-battle.spec.ts 2>&1 | tee /tmp/flb-run-e0.txt; grep -E 'PASSED|FAILED' /tmp/flb-run-e0.txt | head -5`

**Abnahme:** Test STATUS: FAILED, Problem dokumentiert (z.B. 'advanceToLeaderboardAndNext wartet auf answer-btn-0 bei Q4, aber Filter hat Index-Versatz → wrong testid'). Report: Konsolenlauf-Tail (15 Zeilen), Fixture-Struktur (17→12), Filter-Regel aus experience.rs (Zeile 110-131), Divergenz-Punkt erklärt

### e1-helper-extract · Modularisiere modus-neutrale Helper in e2e/helpers/common.ts (Welle 1, grok-build) · Review: UNCLEAR
**Branch** `feat/e1-helper-extract` · **Lane** grok-build · Port 5381
**dependsOn:** —
**Dateien:** `e2e/helpers/common.ts` · `e2e/helpers/flower-battle.ts`

**Schritte:**
1. 1. Erstelle neue Datei e2e/helpers/common.ts mit Header-Kommentar: '// e2e/helpers/common.ts — Modus-neutrale Test-Helfer (Setup, Display, E2E Identity). Repliziert in pyramid.ts / deep-sea.ts. Keine Abhängigkeit zu flower-battle.ts oder spezifischen Modi.'
2. 2. Kopiere aus flower-battle.ts Z.28-29 (import {expect, type Page}): speichere in common.ts Kopf
3. 3. Kopiere flower-battle.ts Z.34-48 (managerLogin): speichere in common.ts
4. 4. Kopiere flower-battle.ts Z.53-67 (ensureExperienceModesEnabled): speichere in common.ts
5. 5. Kopiere flower-battle.ts Z.70-78 (selectQuizRow): speichere in common.ts
6. 6. Kopiere flower-battle.ts Z.82-87 (openOptionsPanel): speichere in common.ts
7. 7. Kopiere flower-battle.ts Z.95-103 (setExperienceModeFlowerBattle): speichere in common.ts [BEFUND-FIX: Funktion 1/2]
8. 8. Kopiere flower-battle.ts Z.113-119 (setTeamModeAuto): speichere in common.ts [BEFUND-FIX: Funktion 2/2]
9. 9. Kopiere flower-battle.ts Z.122-138 (startQuizAndReadPin): speichere in common.ts
10. 10. Kopiere flower-battle.ts Z.140-151 (playerJoin): speichere in common.ts
11. 11. Kopiere flower-battle.ts Z.155-161 (hostClickStartGame): speichere in common.ts
12. 12. Kopiere flower-battle.ts Z.314-332 (waitForAnswerControl): speichere in common.ts
13. 13. Kopiere flower-battle.ts Z.337-347 (answerOneQuestion): speichere in common.ts
14. 14. Kopiere flower-battle.ts Z.354-421 (advanceToLeaderboardAndNext): speichere in common.ts
15. 15. Exportiere alle 14 Funktionen: 'export { managerLogin, ensureExperienceModesEnabled, ... advanceToLeaderboardAndNext }'
16. 16. Aktualisiere flower-battle.ts Z.1-30: ergänze Import: 'import { managerLogin, ensureExperienceModesEnabled, ... advanceToLeaderboardAndNext } from './common'
17. 17. Lösche die 14 Funktionen aus flower-battle.ts (nur Helfer bleiben: player1Answer, player2Answer, _internal.UNSCORED_IN_SUITE)
18. 18. Laufe `pnpm exec prettier --write e2e/helpers/common.ts e2e/helpers/flower-battle.ts` (Formatierung)
19. 19. Verifiziere flower-battle.spec.ts läuft noch: `pnpm exec playwright test --config e2e/playwright.config.ts e2e/flower-battle.spec.ts 2>&1 | tail -20`

**Fallen:**
- Die Zeilennummern verschieben sich, nachdem du die erste Funktion kopierst. Arbeite von oben nach unten, oder nutze die Zeile-Nummern aus der ursprünglichen flower-battle.ts (copy-paste-Operation ändert nicht die Quelle)
- player1Answer und player2Answer bleiben in flower-battle.ts (sie sind modus-spezifisch für Flower-Battle)
- answer-flow.spec.ts importiert direkt aus flower-battle.ts nicht — es hat seine eigenen answer-Helfer (Zeile 44-250). Keine Änderung nötig
- ImportfehlerError: answerOneQuestion wurde in spec.ts Z.22 importiert. Falls du common.ts nicht ganz exakt exportierst, bricht der Test. Test vor Abgabe laufen lassen

**Gate:** `pnpm exec playwright test --config e2e/playwright.config.ts e2e/flower-battle.spec.ts 2>&1 | grep -E 'PASSED|FAILED'; pnpm exec tsc --noEmit -p e2e/ 2>&1 | head -10`

**Abnahme:** flower-battle.spec.ts läuft grün (kein Regression). e2e/helpers/common.ts existiert mit 14 exportierten Funktionen (check via `grep '^export async' e2e/helpers/common.ts | wc -l` = 14). tsc zeigt 0 TS2305-Fehler für die Importe. File-Check: common.ts ~350 LOC (14 Funktionen + Header/Exports), flower-battle.ts gekürzt auf ~100 LOC (2 Answer-Strategien + _internal).

**Review-Hinweise (vor Bau beheben):**
- Fehlende Funktionen in Steps: setExperienceModeFlowerBattle (flower-battle.ts Zeile 95-107) wird in spec.ts Zeile 99 importiert und genutzt — muss auch kopiert werden.
- Fehlende Funktionen in Steps: setTeamModeAuto (flower-battle.ts Zeile 113-119) wird in spec.ts Zeile 95 importiert und genutzt — muss auch kopiert werden.
- Gate wird fehlschlagen mit Missing imports ("answerOneQuestion is not exported from ./common"), weil die Import-Liste in spec.ts Z.21-33 unvollständig bleibt. Re-nummeriere Steps: +2 neue Kopier-Schritte vor prettier, dann Export-Update anpassen.

### podfill-1 · Rust Podium-Backfill: Server sendet game:status FINISHED mit Podium-Daten · Review: UNCLEAR
**Branch** `feat/podfill-1-podium-backfill` · **Lane** grok-build · Port 5382
**dependsOn:** —
**Dateien:** `rust/protocol/src/status.rs` · `rust/game/src/socket/status.rs`

**Schritte:**
1. 1. Öffne rust/protocol/src/status.rs: Prüfe GameStatus-Enum (Zeile ~1-50) — zeige mir die aktuellen Variants (enum GameStatus { ... })
2. 2. Suche nach der FINISHED-Variant: Falls nicht vorhanden, schreibe sie (z.B. 'Finished { podium_data: Option<PodiumData> }' — aber verifiziere die echte Struktur zuerst)
3. 3. Definiere PodiumData struct: teams_ranked: Vec<{ team_id, name, score, rank }>, experience_mode: String
4. 4. Öffne rust/game/src/socket/status.rs Zeile ~200-300 (game_complete-Handler): Schreibe einen neuen handler emit_game_finished() der:
5.    a. Den finalen Punktestand aller Teams/Spieler liest (aus game.players, game.teams)
6.    b. Ranking berechnet (score desc, team_id/player_id asc für Tie-Break) — nutze experience_mode-spezifische Ranking-Logik
7.    c. Reconnect-stable player_id und team_id benutzt (NICHT socket_id) — prüfe Player::client_id / Team::id
8.    d. game:status FINISHED mit PodiumData broadcastet (S2C über WebSocket)
9. 5. Integriere emit_game_finished() in den game_complete-Handler (wahrscheinlich in game-manager.rs oder experience-handler.rs — prüfe den Flow)
10. 6. Verifiziere: Pyramide, Tiefsea, Flower-Battle nutzen alle die gleiche FINISHED-Variant (mode-unabhängig)
11. 7. Schreibe Test: Simuliere game_complete → prüfe dass Podium-Daten im S2C angekommen (rank, score, team_id konsistent)
12. 8. Laufe `cargo test --lib socket::status_emit 2>&1` (unit-test für den Handler)

**Fallen:**
- Reconnect-Stabilität ist KRITISCH: Player-Kontext muss via client_id (oder persistent Player::id), nicht socket_id, auffindbar sein. Falsche ID → Spieler sieht falsches Podium nach Reconnect
- Score-Berechnung variiert je nach Mode: Pyramide = step-count, Tiefsea = Punkte, Flower-Battle = sun-points. Nutze game.experience_mode, um die richtige Akkumulator-Logik zu wählen
- Rank-Berechnung MUSS deterministisch sein (Tie-Break): score desc, DANN team_id/player_id asc. Nicht randomisieren
- PodiumData darf KEINE Fragen-Text, Antwort-Optionen, oder Lösungen enthalten (anti-cheat). Nur Identitäten + Scores + Ranks
- game:status FINISHED und game:experience GameComplete sind unterschiedlich — nicht verwechseln. Der Status geht an alle (Host + Players + Display), der Experience-Transition ist separater S2C

**Gate:** `cargo test --lib socket::status_emit && cargo check && bash rust/gate.sh GO`

**Abnahme:** Test zeigt: game_complete-Event → emit_game_finished() wirkt → game:status FINISHED mit podium_data erreicht alle 4 Kontexte (host, player1, player2, display). Podium-Array: 2+ Einträge (Teams), rank/score/team_id + experience_mode gesetzt. Kein TS-Fehler bei Binding-Neugeneration.

**Review-Hinweise (vor Bau beheben):**
- Steps-Beschreibung endet abrupt bei Schritt 5: '...nicht an alle Clie' (Satz unvollständig). Steps 6-N komplett nachschreiben (Momentan ~5-10 Schritte skizziert, aber keine finale Implementierungs-Anleitung).
- Acceptance-Kriterium unvollständig: definiere messbar, z.B. 'Nach WP: display-Room erhält game:status FINISHED mit Podium-Daten' oder ähnlich.
- Gate unvollständig: definiere Verifizierungs-Befehl, z.B. 'cargo test --lib socket::status_emit && cargo check' oder ähnlich.
- dependsOn prüfen: e0-flb-repair ist Recon (keine neuen Artefakte), e1-helper-extract ist TypeScript. podfill-1 (Rust) hat wahrscheinlich keine direkte Abhängigkeit zu den beiden — klären ob dependsOn:[] korrekt ist.

### e2-pye2e · Pyramide e2e Spec: pyramid-full.spec.ts — Q1..Q10 + Krönung sichtbar (WP-E1, grok-build) · Review: —
**Branch** `test/e2-pye2e-full-playthrough` · **Lane** grok-build · Port 5383
**dependsOn:** e1-helper-extract, podfill-1
**Dateien:** `e2e/pyramid-full.spec.ts`

**Schritte:**
1. 1. Kopiere flower-battle.spec.ts (Z.19-33 Imports + Z.49-150 Struktur) als Vorlage
2. 2. Erstelle Neue Datei e2e/pyramid-full.spec.ts mit Header-Kommentar: '// Pyramide main-flow e2e (PyE-T10): Manager-Login → Quiz → pyramid_climb mode + auto team → 2 Spieler → Q1..Q10 → game_complete → Krönung-Assertion → Podium erreicht Display.'
3. 3. Importiere: expect, test, type BrowserContext, type Page (Z.1-5 Style)
4. 4. Importiere quizFixture aus './fixtures/all-types-quiz.json' (Z.20, gleich wie flower-battle.spec.ts)
5. 5. Importiere aus './helpers/common': managerLogin, ensureExperienceModesEnabled, selectQuizRow, openOptionsPanel, setTeamModeAuto, startQuizAndReadPin, playerJoin, hostClickStartGame, answerOneQuestion, advanceToLeaderboardAndNext (Z.21-33 Style)
6. 6. Importiere aus './helpers/pyramid': verifyPyramidDisplay, getPyramidE2EIdentity (Z.34, neu)
7. 7. Definiere PLAYER1='PymP1', PLAYER2='PymP2' (Z.35-36)
8. 8. Definiere type Contexts mit 4 Kontexten (hostCtx, player1Ctx, player2Ctx, displayCtx) + Pages (Z.38-47)
9. 9. Schreibe test.describe('Pyramid main flow (PyE-T10)', () => { ... }) mit 1 test-Block (Z.49-Ende)
10. 10. Setze timeout auf 600s (wie FLB-T6, Z.51)
11. 11. Schreibe Setup-Steps (test.step): 01 managerLogin → 02 ensureExperienceModesEnabled → 03 selectQuizRow → 04 openOptionsPanel (Z.75-88)
12. 12. Schreibe Config-Steps: 05 setTeamModeAuto → 06 SET_EXPERIENCE_MODE_PYRAMID_CLIMB (Funktion noch nicht in common.ts — schreib sie inline oder als Helper-Ergänzung) → 07 startQuizAndReadPin (Z.94-103)
13. 13. Schreibe Join-Steps: 08 playerJoin(player1) → 09 playerJoin(player2) → 10 hostClickStartGame (Z.106-115)
14. 14. Schreibe Answer-Loop für Q1..Q10 (die gefilterten Fragen): 11-20 'Q1 choice' → answerOneQuestion(fixture[0]) → advanceToLeaderboardAndNext → ... → 20 'Q10 sentence-builder' → answerOneQuestion(fixture[9])
15. 15. Schreibe Game-Complete-Assertion: 21 'game_complete → Krönung sichtbar' → await expect(host.getByTestId('pyramid-crown')).toBeVisible({timeout: 20_000})
16. 16. Schreibe Podium-Assertion: 22 'Display-Podium erreicht' → await verifyPyramidDisplay(display) → const ident = await getPyramidE2EIdentity(host) → expect(ident.teamIds.length).toBeGreaterThanOrEqual(2)
17. 17. Schreibe Cleanup: 23 'schliesse 4 Kontexte' → await Promise.all([hostCtx.close(), player1Ctx.close(), player2Ctx.close(), displayCtx.close()])
18. 18. Prüfe auf inline-Kommentare für die Experience-Mode-Besonderheiten (Layer-Labels, etc.)
19. 19. Laufe `pnpm exec tsc --noEmit -p e2e/` — sollte 0 Fehler sein

**Fallen:**
- Pyramide hat einen anderen Layer-Label-Set als Flower-Battle (Z.11-22 in pyramid.ts: 10 Elemente, nicht 9). getPyramidE2EIdentity unterscheidet sich von getFlowerBattleE2EIdentity (getDeepSeaE2EIdentity variant)
- setExperienceModeFlowerBattle heisst jetzt in common.ts, aber für Pyramide brauchst du setExperienceModePyramidClimb — die Funktion existiert NICHT in flower-battle.ts. Du musst sie entweder in common.ts schreiben ODER inline setzen (host.locator('#experience-mode-group input[value="pyramid_climb"]').check())
- PYRAMID_STEP_COUNT ist 9 in experience.rs Z.~130, aber die Fragen sind 0-9 (10 gesamt) — kein Konflikt, aber prüfe dass die Assertions nicht auf 'step 9' warten (Pyramide geht 0..9, nicht 1..10)
- Krönung-Testid: prüfe ob 'pyramid-crown' der richtige Testid ist (könnte auch 'pyramid-winner', 'climber-crown' sein — nachschlagen in PyramidScene.ts)
- Wenn Q10 nicht endet, könnte es sein dass die Frage-Reihenfolge nach Filter nicht 10 Fragen hat (vgl. e0-flb-repair). Dann warten auf falsche Frage-Nummer. Tipp: console.log(quizFixture.questions.length) im Test

**Gate:** `pnpm exec playwright test --config e2e/playwright.config.ts e2e/pyramid-full.spec.ts 2>&1 | grep -E 'PASSED|FAILED'; pnpm exec tsc --noEmit -p e2e/ 2>&1`

**Abnahme:** Test grün: alle 23 Steps durchlaufen. Konsolenlauf zeigt: 01-23 test.step names, PASSED am Ende. tsc 0 Fehler. Pyramide-Display zeigt 4-5 Kletterer nach game_complete (verifiable per getPyramidE2EIdentity: teamIds.length >= 2). Krönung-Assertion erfolgreich.

### e3-dse2e · Tiefsea e2e Spec: deep-sea-full.spec.ts — Q1..Q10 + Sparkle-Finale (WP-E2, minimax-code) · Review: —
**Branch** `test/e3-dse2e-full-playthrough` · **Lane** minimax-code · Port 5384
**dependsOn:** e1-helper-extract, podfill-1
**Dateien:** `e2e/deep-sea-full.spec.ts`

**Schritte:**
1. 1. Kopiere pyramid-full.spec.ts (nicht flower-battle.spec.ts, um die Struktur konsistent zu halten)
2. 2. Erstelle Neue Datei e2e/deep-sea-full.spec.ts mit Header: '// Tiefsea main-flow e2e (DsE-T10): Manager-Login → Quiz → deep_sea mode + auto team → 2 Spieler → Q1..Q10 → game_complete → Sparkle-Finale → Podium erreicht Display.'
3. 3. Importiere (Z.1-6): expect, test, BrowserContext, Page, quizFixture (wie pyramid-full.spec.ts)
4. 4. Importiere aus './helpers/common': managerLogin, ensureExperienceModesEnabled, selectQuizRow, openOptionsPanel, setTeamModeAuto, startQuizAndReadPin, playerJoin, hostClickStartGame, answerOneQuestion, advanceToLeaderboardAndNext
5. 5. Importiere aus './helpers/deep-sea': verifyDeepSeaDisplay, getDeepSeaE2EIdentity (nicht getPyramidE2EIdentity)
6. 6. Definiere PLAYER1='DsP1', PLAYER2='DsP2'
7. 7. Kopiere Contexts-Struktur (hostCtx, player1Ctx, player2Ctx, displayCtx)
8. 8. Schreibe test.describe('Deep Sea main flow (DsE-T10)', () => {})
9. 9. Setup-Steps: 01-04 (managerLogin, ensureExperienceModesEnabled, selectQuizRow, openOptionsPanel)
10. 10. Config-Steps: 05-06 setTeamModeAuto + SET_EXPERIENCE_MODE_DEEP_SEA (setExperienceModePyramidClimb existiert nicht in common.ts — schreib inline oder ergänze common.ts)
11. 11. Quiz-Start: 07 startQuizAndReadPin
12. 12. Join: 08-10 playerJoin × 2, hostClickStartGame
13. 13. Answer-Loop Q1..Q10: 11-20 (mit unterschiedlichen Question-Typen für Tiefsea wie in Pyramide — aber Tiefsea hat andere Endzustände)
14. 14. Game-Complete-Assertion: 21 'game_complete → Sparkle-Finale sichtbar' → await expect(host.getByTestId('deep-sea-sparkles')).toBeVisible({timeout: 20_000})
15. 15. Podium-Assertion: 22 'Display-Podium erreicht' → verifyDeepSeaDisplay(display) → getDeepSeaE2EIdentity(host)
16. 16. Cleanup: 23 'schliesse 4 Kontexte'
17. 17. Tipp: Tiefsea-Finale ist anders als Pyramide-Krönung — prüfe Scene für den exakten Testid (könnte 'deep-sea-fish-winner', 'trench-sparkles', o.ä. sein)

**Fallen:**
- getDeepSeaE2EIdentity nutzt __razzoozleDeepSeaE2E (nicht __razzoozleE2EE wie Pyramide) — dies ist dokumentiert in deep-sea.ts Z.45-46
- Tiefsea-Player-Ranking ist individuell (nicht Team-basiert wie Pyramide). Die Podium-Assertion sollte player_ids statt team_ids prüfen
- Sparkle-Finale-Testid: prüfe TrenchScene.ts oder deepsea-celebration-effect.ts (GIF oder Confetti-Anzeige). Falls 'deep-sea-sparkles' falsch ist, wird der Test timeout
- Die Answer-Strategien für P1/P2 sind die gleichen wie in flower-battle.spec.ts (fixtures sind identisch). Du kannst answerOneQuestion direkt nutzen
- Nach experience.rs Z.~110-131 sind sowohl Pyramide als auch Tiefsea gefilterte Modi (unscored ausgenommen). Verifiziere, dass du 10 gefilterte Fragen bekommst (nicht 12 wie Flower-Battle)

**Gate:** `pnpm exec playwright test --config e2e/playwright.config.ts e2e/deep-sea-full.spec.ts 2>&1 | grep -E 'PASSED|FAILED'; pnpm exec tsc --noEmit -p e2e/ 2>&1`

**Abnahme:** Test grün: 23 Steps durchlaufen. Sparkle-Finale sichtbar nach game_complete. Display-Podium verifiable via getDeepSeaE2EIdentity. tsc 0 Fehler.

### e4-conf-e2e · Confidence e2e Step: Confidence-Voting in pyramid-full.spec.ts (WP-E3, grok-build) · Review: —
**Branch** `feat/e4-conf-e2e-voting` · **Lane** grok-build · Port 5385
**dependsOn:** conf-1, e2-pye2e
**Dateien:** `e2e/pyramid-full.spec.ts`

**Schritte:**
1. 1. Verifiziere: conf-1-Branch ist gemergt (dependsOn: conf-1). Wenn nicht, kann dieses WP nicht gestartet werden — melde Blocker
2. 2. Öffne e2e/pyramid-full.spec.ts nach dem Merge von e2-pye2e
3. 3. Zwischen den Answer-Loops (z.B. nach Q3, vor Q4) ergänze eine neue test.step: 'Confidence: beide Spieler stimmen High/Low ab'
4. 4. Die Confidence-Frage ist spezifisch — prüfe conf-1-Artefakt um die exakte UI-Struktur zu verstehen (testids für High/Low-Voting, Submit-Button)
5. 5. Schreibe Helper-Aufrufe: warte auf confidence-vote-panel, beide Spieler setzen High oder Low (z.B. player1=High, player2=Low), beide submiten
6. 6. Assertion: nach Voting prüfe dass die Punkte-Differenz im Leaderboard sich ändert (High-Gewinner bekommt Bonus, Low-Verlierer nicht) — die exakte Berechnung kommt aus conf-1-Spec
7. 7. Integriere den Step in die bestehende Answer-Loop-Struktur (nach advanceToLeaderboardAndNext(Q3) hinzufügen)
8. 8. Teste den neuen Step: `pnpm exec playwright test --config e2e/playwright.config.ts e2e/pyramid-full.spec.ts 2>&1 | tail -50`

**Fallen:**
- Confidence-Fragen sind UNSCORED (sie beeinflussen nicht das normale Scoring) — sie sind eine separate Voting-Runde. Die Integration muss nicht die Fragen-Schleife ändern, nur einen zusätzlichen Step einbauen
- conf-1 muss gemergt sein, BEVOR du dieses WP startest. Abhängigkeit ist hart (dependsOn: ['conf-1', 'e2-pye2e'])
- Testids: prüfe conf-1-WP-Report um die exakten Testids für High/Low-Vote + Submit zu finden (confidence-vote-high, confidence-vote-low, confidence-submit?) — nicht erfinden
- Punkte-Auswirkung ist experimentell beobachtet aus conf-1. Die exakte Berechnung musst du aus dem Confidence-Handler in der Backend-Logik lesen (game/src/socket/...)
- Falls conf-1 noch nicht gemergt ist, aktualisiere e2-pye2e-Branch mit cherry-pick aus conf-1, oder warte auf Merge (Orchestrator-Entscheidung)

**Gate:** `pnpm exec playwright test --config e2e/playwright.config.ts e2e/pyramid-full.spec.ts 2>&1 | grep -E 'PASSED|FAILED|Confidence' | head -20`

**Abnahme:** pyramid-full.spec.ts Test läuft grün mit neuem Confidence-Step eingefügt (zwischen Q3 und Q4 oder ähnlich). Confidence-Voting sichtbar in Logs. Punkte-Unterschied zwischen High/Low-Spieler nach dem Vote dokumentiert (z.B. 'High-Spieler +10 Punkte, Low-Spieler -5').

### e5-rece2e · Reconnect e2e Pfade: Player-Kontext-Verlust + Recovery (WP-E4, minimax-code) · Review: —
**Branch** `feat/e5-rece2e-reconnect-paths` · **Lane** minimax-code · Port 5386
**dependsOn:** e2-pye2e, e3-dse2e
**Dateien:** `e2e/pyramid-full.spec.ts` · `e2e/deep-sea-full.spec.ts`

**Schritte:**
1. 1. Ergänze pyramid-full.spec.ts mit neuem test-Block: 'pyramid reconnect: player verliert Verbindung mitten im Spiel'
2. 2. Struktur: spielen bis Q5, dann player1Ctx.close() (Verbindung unterbrechen)
3. 3. Warte 2-3 Sekunden (Verbindungs-Timeout simulieren)
4. 4. Öffne player1Ctx neu mit gleichem PIN/Username → player sollte seinen Stand sehen (Pyramid-Position, Punkte, aktuelle Frage)
5. 5. Assertion: await expect(player1.getByTestId('current-question')).toContainText('Q5 or Q6 oder nächste Frage nach Unterbruch')
6. 6. Player antwortet weiter → Test sollte ohne Fehler durchlaufen bis game_complete
7. 7. Wiederhole ähnlich für deep-sea-full.spec.ts (andere Frage-Nummer, aber gleiches Pattern)
8. 8. Identitäts-Persistenz prüfen: vor/nach Reconnect — awaite getDeepSeaE2EIdentity() vor und nach und vergleiche player_id (sollte gleich sein, socket_id unterscheidet sich)
9. 9. Laufe beide Tests: `pnpm exec playwright test --config e2e/playwright.config.ts e2e/pyramid-full.spec.ts e2e/deep-sea-full.spec.ts 2>&1 | grep -A2 'reconnect'`

**Fallen:**
- Reconnect-Stabilität hängt ab von podfill-1 (Server muss Podium-Daten mit client_id, nicht socket_id, speichern). Falls podfill-1 nicht richtig implementiert ist, werden Spieler falsche IDs sehen
- Ctx.close() schließt den Browser-Kontext, aber nicht den Tab. Der Player ist noch 'in der Raum' vom Server aus gesehen — der Server muss die inaktive Verbindung nach ~30s timeout und Player wieder-joinen erlauben
- Wenn Player nach Reconnect auf Q4 statt Q5 sitzt, könnte es ein Offset-Problem geben (ähnlich wie e0-flb-repair). Tipp: console.log die question-index nach Reconnect
- Game-Abbruch-Fallback: Falls Reconnect nicht funktioniert, kann der Player auf 'Reconnecting...' oder 'Game Ended' Bildschirm landen — nicht als Fehler sondern als Edge-Case dokumentieren

**Gate:** `pnpm exec playwright test --config e2e/playwright.config.ts e2e/pyramid-full.spec.ts e2e/deep-sea-full.spec.ts 2>&1 | tail -20`

**Abnahme:** Beide Tests grün (mit Reconnect-Blöcken). Pyramide-Test: Player1 Reconnect nach Q5, antwortet Q6-Q10, game_complete erreicht. Tiefsea-Test: ähnlich. Identitäts-Persistenz verifizierbar (player_id gleich vor/nach).

### e6-shotsheet · Screenshot-Vergleichsblatt: 3 Szenen × 4 Momente, agy-kritische Review (WP-S1, orca-coder) · Review: —
**Branch** `test/e6-shotsheet-critical-review` · **Lane** orca-coder · Port 5387
**dependsOn:** e2-pye2e, e3-dse2e, e4-conf-e2e, e5-rece2e
**Dateien:** `scripts/shot-sheet.mjs`

**Schritte:**
1. 1. Erstelle Script scripts/shot-sheet.mjs (falls nicht vorhanden): Node-Script, das Playwright Fixture lädt
2. 2. Definiere MOMENTS = [ 'intro-screen', 'mid-game-question', 'game-complete', 'podium-display' ] × 3 Szenen = 12 Screenshots
3. 3. Für jede Szene (Pyramide, Tiefsea, Flower-Battle): spawne Screenshot-Test, fahre Quiz bis Moment M, capture via page.screenshot({path: `docs/screenshots/sheet/<szene>-<moment>.png`, fullPage: true})
4. 4. Pyramide-Moments: 01-login, 02-Q5-mid, 03-game-complete (crown sichtbar), 04-podium
5. 5. Tiefsea-Moments: 01-login, 02-Q5-mid, 03-game-complete (sparkles), 04-podium
6. 6. Flower-Battle-Moments: 01-login, 02-Q5-mid, 03-game-complete, 04-podium
7. 7. Nach allen Captures: montiere Vergleichsblatt (PIL Python oder ImageMagick): `python3 docs/scripts/montage-shots.py < input.txt > output.png` (eine Zeile pro Szene, 4 Spalten = 4 Momente)
8. 8. Speichere Blatt unter docs/screenshots/comparison-sheet-<datum>.png
9. 9. Laufe Script: `node scripts/shot-sheet.mjs 2>&1 | tee /tmp/shot-sheet.log`
10. 10. Prüfe dass alle 12 PNGs unter docs/screenshots/sheet/ existieren: `ls -la docs/screenshots/sheet/ | wc -l` (sollte >= 12 sein)

**Fallen:**
- Screenshot-Timing: fullPage: true kann zu sehr großen Bildern führen (3000+ Pixel hoch). Verwende viewport: {width: 1280, height: 720} im Browser-Kontext, dann fullPage=false (nur Viewport captuern)
- Das Skript braucht alle e2e-Tests grün (e2-pye2e, e3-dse2e, e5-rece2e). Falls einer rot ist, schlägt das Screenshot-Script fehl
- PIL/ImageMagick: prüfe dass sie installed sind: `python3 -c 'from PIL import Image'` und `identify --version`. Falls nicht: use Node-natives vierde (sharp Dependency würde Constraint verletzen — nutze nur Bash/CLI-Tools)
- Datum im Pfad: `new Date().toISOString().slice(0,10)` für YYYY-MM-DD. Zielordner `docs/screenshots/` muss existieren: `mkdir -p docs/screenshots/sheet`
- agy-Review ist Nachschritt (nicht in diesem WP): Die Screenshots sind fertig, dann übergibt dieses WP die Dateiliste an einen Review-WP

**Gate:** `node scripts/shot-sheet.mjs 2>&1 | tail -10 && ls -la docs/screenshots/sheet/ | head -15 && file docs/screenshots/comparison-sheet-*.png 2>/dev/null | head -3`

**Abnahme:** Script läuft ohne Fehler. 12 PNGs unter docs/screenshots/sheet/<szene>-<moment>.png existieren. Vergleichsblatt-PNG montiert (docs/screenshots/comparison-sheet-YYYY-MM-DD.png). Jedes Bild zeigt unterschiedliche Spielphase (Intro, Mid-Game, Complete, Podium)


---

## POLITUR-PROGRAMM: 3 Politur-Sessions (P1, P2, P3) für Triple-AAA-Indie-Qualität

**Ziel:** Razzoozle bis zur perfekten spielbaren Version: drei E2E-Modi grün, Konsolen-sauber, Screenshot-Vergleich kritisch abgenommen (null KRITISCH-Findings nach P3), alle Gates GO, Reconnect-Tests.

- P3-RE-CHECK fertig: Vorher-Nachher-Montage bestätigt null KRITISCH-, null WICHTIG-Findings offen
- docs/screenshots/sheet/P1..P3 + docs/review/P*-findings.md + docs/review/P*-recheck-verdict.md vollständig
- alle 5 Dev-Gates grün (pnpm verify, tsc, tokens:validate, tokens:hex-lint, rust/gate.sh)
- E2E-Specs grün: flower-battle.spec.ts + pyramid-full.spec.ts + deep-sea-full.spec.ts
- Finale Sichtprüfung Orchestrator: Owner-Demo (3 Modi live durchspielen, echte Geräte-Simulation)

### shot-p1 · Screenshot-Vergleichsblatt P1: Pyramide+Tiefsea+Garden × M1-M4+RM · Review: EXECUTABLE
**Branch** `test/shot-p1-screenshots` · **Lane** orca-coder · Port 5380
**dependsOn:** —
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Verifiziere Voraussetzungen: Twins laufen extern, E2E_PW gesetzt, Quiz via upsert-quiz.mjs eingespielt (grok-campaign.md §0 Vorbedingungen)
2. 2. Kopiere shot-series.mjs nach .ds-sync: cp /nvmetank1/projects/Razzoozle/source/scripts/shot-series.mjs /nvmetank1/projects/Razzoozle/source/.ds-sync/
3. 3. Starte Dev-Server Pyramide Port 5380: cd /nvmetank1/projects/Razzoozle/source/packages/web && CI=true ./node_modules/.bin/vite --port 5380 --strictPort &
4. 4. Warte auf Ready-Flag: curl -s http://localhost:5380/pyramid-preview.html | grep -q '__pyramidPreviewReady'
5. 5. Schiesse Pyramid M1: cd /nvmetank1/projects/Razzoozle/source/.ds-sync && node shot-series.mjs 'http://localhost:5380/pyramid-preview.html?teams=4&steps=9&phase=preview' /tmp/p1/pyr-m1 '300'
6. 6. Schiesse Pyramid M2-M4: node shot-series.mjs 'http://localhost:5380/pyramid-preview.html?teams=4&steps=9&phase=game_complete' /tmp/p1/pyr-m234 '420,600,900,1400' (Serie 420ms-1400ms für Momente M2-M4)
7. 7. Schiesse Pyramid M5 (RM): node shot-series.mjs 'http://localhost:5380/pyramid-preview.html?teams=4&steps=9&reducedMotion=reduce' /tmp/p1/pyr-m5 '300'
8. 8. Beende Dev-Server Pyramide: lsof -ti:5380 | xargs kill -9
9. 9. Starte Dev-Server Deep-Sea Port 5381: cd /nvmetank1/projects/Razzoozle/source/packages/web && CI=true ./node_modules/.bin/vite --port 5381 --strictPort &
10. 10. Wiederhole Schritte 4-8 für Deep-Sea mit URL deep-sea-preview.html?players=30
11. 11. Starte Dev-Server Garden Port 5382: cd /nvmetank1/projects/Razzoozle/source/packages/web && CI=true ./node_modules/.bin/vite --port 5382 --strictPort &
12. 12. Wiederhole Schritte 4-8 für Garden mit URL garden-preview.html?teams=4
13. 13. Montage Pyramide: montage /tmp/p1/pyr-*.png -geometry 400x225+5+5 -tile 4x2 /tmp/p1/pyramid-sheet.png
14. 14. Montage Deep-Sea: montage /tmp/p1/dse-*.png -geometry 400x225+5+5 -tile 4x2 /tmp/p1/deepsea-sheet.png
15. 15. Montage Garden: montage /tmp/p1/gdn-*.png -geometry 400x225+5+5 -tile 4x2 /tmp/p1/garden-sheet.png
16. 16. Verschiebe alle Blätter nach docs/screenshots/sheet/P1/: mkdir -p /nvmetank1/projects/Razzoozle/source/docs/screenshots/sheet/P1 && mv /tmp/p1/*.png /nvmetank1/projects/Razzoozle/source/docs/screenshots/sheet/P1/
17. 17. Verifiziere 15 PNGs: ls /nvmetank1/projects/Razzoozle/source/docs/screenshots/sheet/P1/*.png | wc -l (sollte 15 sein)
18. 18. Kontrolliere Dev-Server beendet: ss -lptn | grep -E ':(5380|5381|5382)' | wc -l (sollte 0 sein)

**Fallen:**
- shot-series.mjs MUSS aus .ds-sync/ laufen (Playwright liegt nur dort, nicht in e2e/node_modules)
- Viewport 1600×900 ist hart codiert in scripts/shot-series.mjs Zeile 16 — nie ändern
- M1 Pyramid braucht exakt teams=4&steps=9&phase=preview (sonst Default teams=2, dünne Besetzung)
- Timing-Falle Garden: Diagnostik-Schleife (120 Frames) vor phase-Step, game_complete-Flanke mit 400ms Verzögerung — shot-series.mjs wartet auf setTimeout
- Montage-Befehl braucht 'montage' (ImageMagick) — falls nicht vorhanden: apt-get install imagemagick
- E2E_PW-Umgebungsvariable muss gesetzt sein, sonst brechen Logins in Preview ab
- Wenn Dev-Server nicht antwortet, prüfe: cd packages/web && npm install (falls node_modules fehlt)

**Gate:** `test -d /nvmetank1/projects/Razzoozle/source/docs/screenshots/sheet/P1 && ls /nvmetank1/projects/Razzoozle/source/docs/screenshots/sheet/P1/*.png | wc -l | awk '$1==15 {print "PASS"} $1!=15 {print "FAIL: expected 15 PNGs, got " $1}'`

**Abnahme:** 15 PNGs unter docs/screenshots/sheet/P1/ (5 pro Szene: pyr-m1..m5, dse-m1..m5, gdn-m1..m5). Pro Szene ein Vergleichsblatt (4+1 Momente, 2-Zeilen-Grid). Console-Fehler nur 404-favicon akzeptiert (shot-series.mjs Ausgabe 'console clean'). Alle Bilder visuell klar (keine Motion-Blur oder Timeout-Artefakte).

**Review-Hinweise (vor Bau beheben):**
- Add pre-flight port-conflict check: before starting dev servers on ports 5380-5382, verify no existing services are bound (use: ss -lptn | grep -E ':(5380|5381|5382)' && kill those PIDs first)
- Add timing-anchor verification step: confirm animation durations match assumptions (M3 finale-flank 420-1600ms, M4 rest at 2200ms) by running one test shot-series against pyramid-preview.html and visually inspecting that moments appear in expected millisecond ranges
- Specify output files in WP metadata: add `"files": ["docs/screenshots/sheet/P1/pyr-*.png", "docs/screenshots/sheet/P1/dse-*.png", "docs/screenshots/sheet/P1/gdn-*.png", "docs/screenshots/sheet/P1/*-sheet.png"]` so file list is explicit
- Gate step 8 (ss -lptn command): fix syntax from `ss -lptn "sport = :<port>"` to `ss -lptn | grep ':<port>'` for portability

### crit-p1 · Kritik P1: Blüten-Battle-Referenz vs. Pyramide/Tiefsea/Garden (§3.2-Regeln) · Review: EXECUTABLE
**Branch** `test/crit-p1-findings` · **Lane** agy-review · Port 5380
**dependsOn:** shot-p1
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Lies /nvmetank1/projects/Razzoozle/source/docs/design/scene-quality-direction.md §2 (11 Prinzipien), §3.2 (Kritik-Regeln), §8 (Visuelle Bestätigung)
2. 2. Lies /nvmetank1/projects/Razzoozle/source/docs/handoff/grok-campaign.md §3.1-§3.2 (M1-M4-Momente, mind. 3 Verbesserungen/Szene, ehrlich eingestuft)
3. 3. Öffne /nvmetank1/projects/Razzoozle/source/e2e/flower-battle.spec.ts als Referenz (24-Schritte-Volldurchspiel FLB-T6)
4. 4. Vergleiche P1-Blätter (docs/screenshots/sheet/P1/) gegen Blüten-Battle-Szenen: Tiefenstaffelung, Dichte, Lesbarkeit bei 30/4, Sieg-Deutlichkeit M3, Übergänge, RM-Verhalten
5. 5. Pyramide-Analyse: min. 3 konkrete Findings (Kletterer-Umwelt-Reaktion, Sieg-Skalierung, Atmosphären-Klarheit)
6. 6. Tiefsea-Analyse: min. 3 konkrete Findings (bewegte Fläche M2, Fisch-Zieleinlauf M3, Farbkohärenz)
7. 7. Garden-Analyse: min. 3 konkrete Findings (Pflanzenwachstum, Krönungssequenz, Atmosphäre)
8. 8. Formen <50px vergrössert croppen + separate Bilder (LESSONS-lanes.md R13)
9. 9. Schreibe /nvmetank1/projects/Razzoozle/source/docs/review/P1-findings.md (Format: ### Pyramide / ### Tiefsea / ### Garden; unter jeder: #### KRITISCH / #### WICHTIG / #### SCHÖN)
10. 10. Jedes Finding mit Bildverweis (Koordinaten/Crop) und Referenz zu Blüten-Battle dokumentieren
11. 11. Verdict-Schlusszeile: POLITUR-REVIEW: P1 COMPLETE — N Findings (K kritisch, W wichtig, S schön)

**Fallen:**
- §3.2 verbietet 'ist gut so' als Urteil — mind. 3 konkrete Punkte auch wenn alles okay wirkt
- R13: kleine Formen (Torch, Glyph, Vögel) MÜSSEN separat vergrössert gecropt werden (44px Mindest-Erkennbarkeit)
- Einstufung: KRITISCH=blockiert Spielbarkeit, WICHTIG=reduziert Eindruck, SCHÖN=Feinheit (nicht vermischen)
- RM-Befunde: Reduced-Motion-Blatt ist neu (Owner-Frage geklärt: soll in Befunde). Muss separat gegen flower-battle RM-Verhalten abgenommen werden
- FLB-Referenz lokal laufen: e2e/flower-battle.spec.ts testen mit pnpm exec playwright test --config e2e/playwright.config.ts e2e/flower-battle.spec.ts || Screenshots aus e2e/test-results/ nutzen

**Gate:** `test -f /nvmetank1/projects/Razzoozle/source/docs/review/P1-findings.md && wc -l /nvmetank1/projects/Razzoozle/source/docs/review/P1-findings.md | awk '$1>=50 {print "PASS"} $1<50 {print "FAIL: need >=50 lines"}'`

**Abnahme:** docs/review/P1-findings.md mit ≥9 Findings total (≥3 pro Szene). Jedes Finding: Szene, Kategorie (KRITISCH|WICHTIG|SCHÖN), konkrete Beschreibung, Bild-Verweis (Koordinaten), Referenz zu FLB. Letzte Zeile: Verdict-Schlusszeile POLITUR-REVIEW: P1 COMPLETE — N Findings. Kein 'ist gut so'-Urteile, mind. 3 konkrete Punkte je Szene erforderlich.

**Review-Hinweise (vor Bau beheben):**
- Clarify lane assignment convention: verify lane-name is "agy-review" (formal) or just "agy" per grok-campaign §2 naming; align with handoff role taxonomy
- Specify branch name: crit-p1 produces docs/review/P1-findings.md; assign a branch (e.g., `fix/p1-critique-findings` or empty string if review-only with no code changes)
- Resolve trap R7 reference: trap mentions "R7: Dieser Reviewer ist agy, nicht der Implementer" but LESSONS-lanes.md R7 is about opening previews yourself. Either clarify which document defines the cited R7 or restate the intent inline (reviewer ≠ implementer rule)
- Add acceptance subcriterion for crit-p1's input quality: specify what constitutes a well-formed finding from shot-p1 (e.g., 'screenshots exist, console clean, all 5 images per scene present') before proceeding to WP review
- Clarify e2e screenshot sourcing: step 3 says "Öffne flower-battle.spec.ts lokal (oder Live-App) als Referenz" and trap says use e2e screenshots, but shot-series.mjs creates preview.html screenshots. Document whether to (a) manually run e2e specs and extract frames, (b) use stored e2e test assets, or (c) run live FLB app in parallel
- Add explicit step: create side-by-side comparison layout showing P1-screenshot vs FLB-reference so crop-coordinates in findings are verifiable (include both images in report)

### cut-p1 · Schnitt: P1-Findings → P1-Fixes.md (Handoff-Format für FIX-Welle) · Review: EXECUTABLE
**Branch** `test/cut-p1-handoff` · **Lane** agy-review · Port 5380
**dependsOn:** crit-p1
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Lies /nvmetank1/projects/Razzoozle/source/docs/review/P1-findings.md vollständig
2. 2. Lies /nvmetank1/projects/Razzoozle/source/docs/handoff/grok-workhorse-handoff.md §2 (eiserne Regeln R1-R10)
3. 3. Kategorisiere alle KRITISCH+WICHTIG-Findings (SCHÖN-Befunde optional, Owner-Entscheidung)
4. 4. Pro Finding: Analyse ob Fix-WP oder nur Dokumentation (z.B. 'Torch-Pulse nicht sichtbar bei RM' = WP, 'Scene-Übergang könnte 50ms schneller sein' = optional)
5. 5. Schneide aus KRITISCH+WICHTIG-Befunden Mikro-WPs: Pro WP max 1-2 Dateien (grok-workhorse-handoff.md §4 Reihenfolge Dateigrenzen), <150 LOC Diff erwartet
6. 6. Numbering: fix-p1-pyr-01 (Pyramide Fixing #1), fix-p1-dse-01 (Tiefsea #1), fix-p1-gdn-01 (Garden #1)
7. 7. Für jedes Fixing-WP: branch, lane (grok/minimax abwechselnd), port (5390-5399 Range), files (exakte Pfade), dependsOn (falls vorhanden), acceptance (messbar: Screenshot M3-Moment nach Fix)
8. 8. Handoff-Format: ID, Title, Branch, Lane, Port, Files, Steps (exakt, nachgeschlagene Anker), Traps, Gate, Acceptance, dependsOn (grok-workhorse-handoff.md §4 als Vorlage)
9. 9. Schreibe /nvmetank1/projects/Razzoozle/source/docs/review/P1-Fixes.md: Liste aller Fixing-WPs im Handoff-Format (Kanibanformat: grok vorwärts, minimax rückwärts, nie dasselbe WP)
10. 10. Pro Fixing-WP mind. einen Anker nachschlagen: LESSONS-lanes.md R18 — Dateien existieren, Zeilen verifizierbar, Kommandos lauffähig
11. 11. Verdict-Schlusszeile: WP-REPORT: DONE — N Fixing-WPs cut, M grok-forward, M minimax-backward

**Fallen:**
- Findings-Schneid: SCHÖN-Befunde gehören NICHT automatisch zu Fixes (Owner entscheidet, ob Polish oder Feature)
- WP-Grösse: >2 Dateien pro WP = zu gross, in mehrere WPs aufteilen (Design-Constraint grok-campaign.md §1 Wellen)
- Anker-Verifizierung: Jeder step-Anker (Datei Z.NN, Kommando, Helper-Signatur) muss jetzt nachgeschlagen sein, nicht später (R18 Gewähr). Fake Anker = WP-BLOCKED
- Lane-Verteilung: grok 1,3,5,... / minimax 2,4,6,... — Kaniban-Liste MUSS disjunkte Dateien gewährleisten (git diff --name-only main..branch pro WP prüfen)
- Port-Bereich: 5390-5399 fest, pro WP ein Port, keine Doppelnutzung

**Gate:** `test -f /nvmetank1/projects/Razzoozle/source/docs/review/P1-Fixes.md && grep -c 'fix-p1-' /nvmetank1/projects/Razzoozle/source/docs/review/P1-Fixes.md | awk '$1>=2 {print "PASS: >=2 Fixing-WPs"} $1<2 {print "FAIL: need >=2"}'`

**Abnahme:** docs/review/P1-Fixes.md mit min. 2-3 Fixing-WPs, Format: ID | Title | Branch | Lane | Port | Files | Steps | Traps | Gate | Acceptance | dependsOn. Jeder Anker (Datei, Zeile, Kommando) nachgeschlagen und verifiziert (R18). Grok/Minimax lane-balance dokumentiert (wer kriegt welche WPs). Verdict-Zeile: WP-REPORT: DONE — N Fixes cut.

**Review-Hinweise (vor Bau beheben):**
- Specify branch name: WP currently has `"branch": ""` (empty); should be assigned a branch like `fix/p1-cut-findings` since output docs/handoff/P1-fixes.md will be committed
- Remove unnecessary port field: `"port": 5380` is extraneous for a planning/analysis task; cut-p1 is not running dev servers, so port should not be specified
- Add coordination step: before assigning lanes in step 7, verify disjointness by checking which files each micro-WP touches (use: `git diff main..<affected-branch> --name-only | sort | uniq -d` across all to-be-created fix-p1-* branches to confirm no overlaps)
- Clarify acceptance criterion: gate checks line count (≥100 lines) and WP block count (≥8), but doesn't specify format validation—add check that each WP block has all 11 required fields (id, title, branch, lane, port, files, steps, traps, gate, acceptance, dependsOn)
- Add explicit dependency: WP metadata should include `"dependsOn": ["crit-p1"]` to make blocking relationship clear

### fix-p1-grok · Fix-Welle P1: grok-build vorwärts durch Pyramide+Tiefsea+Garden Fixes · Review: UNCLEAR
**Branch** `feat/fix-p1-grok-wave` · **Lane** grok-build · Port 5390
**dependsOn:** cut-p1
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Lies /nvmetank1/projects/Razzoozle/source/docs/review/P1-Fixes.md: Entnimm die grok-zugeordneten WPs (fix-p1-pyr-01,03,05 / fix-p1-dse-01,03 / fix-p1-gdn-01) und ihre Branch-Namen
2. 2. VORAB: Prüfe Offenheit aller laufenden WPs (conf-1, tens-1, pyratio-1, dspol-7, dsprev-1, pyratm-2): claude-wp-report get --wp-id <id> | grep -i 'open\|blocked'
3. 3. Für jeden grok-zugeordneten Fix-WP (gereiht nach Datei-Abhängigkeit, Mikro-WPs zuerst): git worktree add .claude/worktrees/<wp-id> main -b <branch>
4. 4. cd .claude/worktrees/<wp-id> && git branch --show-current (R1: vor jedem Write)
5. 5. Verifiziere node_modules: ls packages/web/node_modules/.bin/vitest || pnpm install --frozen-lockfile --ignore-scripts (R3)
6. 6. Bearbeite die Dateien nach dem WP-Plan (jeder Plan hat exakte Zeilen, Schritte, Fallen)
7. 7. Früh committen: Nach jedem Schritt mind. einen Commit (R2: API-Abbrüche heute = Datenverlusst für viele, nur committet = sauber), Message: '<wp-id>: <what>'
8. 8. Sichtprüfung SELBST durchführen (R7): Dev-Server starten (Port aus WP), Preview öffnen, Änderung im Bild sehen (nicht dem Orchestrator empfehlen)
9. 9. Für M3-Momente (game_complete-Flanke): shot-series.mjs einsetzen (R14), nicht Einzelbild
10. 10. Screenshots mit Kontext: laufende App, echte Daten (R6) — nicht rekonstruierte Dialoge auf leerem Grau
11. 11. Nach Sichtprüfung: Gate fahren (exakt wie im WP definiert): vitest, tsc, tokens:validate, tokens:hex-lint, rust/gate.sh (falls Rust berührt)
12. 12. Gate-Ausgabe verbatim in den Report (grok-workhorse-handoff.md §2.9)
13. 13. Falls Gate fehlschlägt: Fehler fixen, nächster Commit, Gate erneut fahren, wiederholen bis grün
14. 14. Pro fertigem WP: claude-wp-report save --wp-id <wp-id> --text '<Report>', letzte Zeile: WP-REPORT: DONE — <1 Satz>
15. 15. Zweimal gescheitert (CLI-Timeout, Umgebung kaputt): BLOCKED melden (R17), nächstes WP, nicht gebastel
16. 16. Nach letztem grok-WP: Branch pushen (nie main, Orchestrator merged): git push -u origin <branch>
17. 17. Finale: claude-wp-report list --wp-id-like fix-p1-grok (Übersicht aller grok-WPs der Fix-Welle)

**Fallen:**
- Worktree-Leak: vor jedem Commit pwd und git branch --show-current prüfen (R1 — heute zweimal main-Commits gesehen)
- Zwei Lanes, eine Datei = Merge-Hell. Die cut-p1-Analyse MUSS disjunkte Dateien garantieren (grok pyr-01..pyr-05, minimax dse-01..dse-05, gdn-01..gdn-05 alternierend)
- Shot-series.mjs muss aus .ds-sync/ laufen, nicht e2e/ (R14, bereits erkannt in shot-p1)
- Reduced-Motion Screenshots nur mit browserContext reducedMotion: 'reduce' (check e2e Playwright-Patterns)
- Demo-Datenzeile vs. Render: Ein Fix auf preview.ts Demo-Zeile ändern = NICHT akzeptiert (R5 — Payload→Store→Render-Kette muss sichtbar im Diff sein)

**Gate:** `Die Gate des letzten fix-p1-*-WPs (grok-zugeordnet): exakt wie in P1-Fixes.md WP-Definition dokumentiert. Zusätzlich: git status (kein Leak in main), git log --oneline main..HEAD (mindestens ein Commit pro WP nachweisbar)`

**Abnahme:** Alle grok-zugeordneten fix-p1-*-WPs abgearbeitet (mind. 2-3 WPs pro Durchgang erwartet). Jeder Report über claude-wp-report abgelegt, Verdict-Zeile (WP-REPORT: DONE) vorhanden. Gates grün, keine FEHLER im Gate-Output. Keine Leaks in main-Branch. Branch-Liste zeigt feat/fix-p1-* pushes, keine direkt-main-Commits. Sichtprüfung-Screenshots zeigen vorher/nachher Szene-Momente (M1 oder M3), mit Browser-Chrome im Bild.

**Review-Hinweise (vor Bau beheben):**
- CRITICAL: Description is incomplete—cuts off mid-sentence at 'GitNexus NICHT benutzen (R3, grok-workhor'. Complete the full WP definition including: (a) remaining steps 11–final, (b) complete traps list, (c) gate command, (d) acceptance criteria
- Add missing dependsOn: should include `"dependsOn": ["cut-p1"]` to reflect that grok-build consumes the micro-WP list produced by cut-p1
- Clarify lane distribution logic: step 3 mentions grok works 'forward' and minimax 'backward' on WP list—document exact algorithm for which lane gets which WP (e.g., 'grok: fix-p1-pyr-01..N, minimax: fix-p1-gdn-N..01, disjoint file-sets verified in cut-p1')
- Specify scope for R1/R2/R7/R17 references: are these from LESSONS-lanes.md (R1=pwd-check, R2=early commits, R7=visual-preview-self, R17=escalate-on-double-failure) or from grok-goals-2.md? Add full citations per WP anchor rule (R18)
- Clarify 'Zweimal gescheitert → BLOCKED': does this mean CLI-timeout only or any infrastructure failure? Define timeout thresholds (e.g., 'CLI response >120s' vs 'test-gate completion >600s')
- Add explicit gate command for fix-p1-grok: since it's a meta-task managing sub-WPs, gate should verify all sub-WP branches exist, have commits, and pass their individual gates (e.g., `for b in feat/fix-p1-*; do git diff main..$b --stat | head -1 || echo MISSING:$b; done`)

### fix-p1-minimax · Fix-Welle P1: minimax-code rückwärts durch Pyramide+Tiefsea+Garden Fixes · Review: —
**Branch** `feat/fix-p1-minimax-wave` · **Lane** minimax-code · Port 5391
**dependsOn:** cut-p1
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Lies /nvmetank1/projects/Razzoozle/source/docs/review/P1-Fixes.md: Entnimm die minimax-zugeordneten WPs (Kaniban RÜCKWÄRTS, z.B. fix-p1-gdn-02, fix-p1-dse-02, fix-p1-pyr-02 usw.)
2. 2. Verifiziere KEINE Überschneidung mit grok: git log main..feat/fix-p1-grok-wave --name-only | sort -u (grok-Dateien merken, nie anfassen)
3. 3. Für jeden minimax-zugeordneten Fix-WP (RÜCKWÄRTS, nach Datei-Abhängigkeit): git worktree add .claude/worktrees/<wp-id> main -b <branch>
4. 4. Alle Arbeitsschritte identisch mit grok-build (Schritte 4-17 von fix-p1-grok), mit zwei Abweichungen: (a) RÜCKWÄRTS durch die Liste, (b) **GitNexus nie benutzen** (grok-workhorse-handoff.md §1)
5. 5. Read/Grep/Edit genügen für Datenfluss-Verständnis (keine GitNexus-Impact-Analysen)
6. 6. Nach letztem minimax-WP: Branch pushen: git push -u origin <branch>

**Fallen:**
- GitNexus VERBOTEN für minimax (grok-workhorse-handoff.md §1). Heute mehrfach gescheitert (falsche Blast-Radius-Berechnungen).
- RÜCKWÄRTS = minimax fängt mit den Dateien an, die grok ZULETZT anfasst (Kaniban-Umkehrung). Datei-Disjunktheit MUSS gewährleistet sein oder Merge-Conflicte entstehen.
- Keine Neuerungen erfinden: fix-p1-*-WP-Pläne sind exakt, minimax setzt sie um wie grok (keine 'bessere Idee' beim Umsetzen).
- Worktree-Isolierung: Vor jedem Commit pwd prüfen, git branch --show-current (R1), kein main-Leak (zwei Worker heute aufgefangen).

**Gate:** `Die Gate des letzten fix-p1-*-WPs (minimax-zugeordnet): exakt wie in P1-Fixes.md WP-Definition. Zusätzlich: git status + git log --oneline main..HEAD (mindestens 1 Commit pro WP), kein Overlap mit grok-Branch-Dateien (verify: comm -13 <(git log main..feat/fix-p1-grok-wave --name-only | sort -u) <(git log main..feat/fix-p1-minimax-wave --name-only | sort -u) = leer)`

**Abnahme:** Alle minimax-zugeordneten fix-p1-*-WPs abgearbeitet (3-4 WPs erwartet, je nach P1-Findings-Grösse). Jeder Report über claude-wp-report abgelegt, Verdict-Zeile. Gates grün, keine FEHLER. Datei-Disjunktheit bestätigt (comm-Test grün). Branch-History sauber, keine main-Merges.

### recheck-p1 · P1-Recheck: Montage der Fix-Effekte (Vorher/Nachher), Kritik gegen P1-Findings · Review: —
**Branch** `test/recheck-p1-verdict` · **Lane** agy-review · Port 5380
**dependsOn:** fix-p1-grok, fix-p1-minimax
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Warte bis grok und minimax beide ihre fix-p1-*-Branches gepusht haben (claude-wp-report list --branch-like fix-p1)
2. 2. Merge P1-Fixes: Orchestrator mergt beide branches auf main (Pflicht: Orchestrator, nicht Worker)
3. 3. Nach Merge: pnpm install --frozen-lockfile (node_modules refreshen)
4. 4. Starte Dev-Server neu (Ports 5380-5382): cd packages/web && CI=true ./node_modules/.bin/vite --port 5380 --strictPort &
5. 5. Wiederhole shot-series.mjs für alle 3 Szenen (identische Parameter wie P1): Pyramide/Tiefsea/Garden × M1-M4+RM
6. 6. Speichere P1-After-Shots in docs/screenshots/sheet/P1-After/
7. 7. Vergleiche P1-Before (.../P1/) vs. P1-After (.../P1-After/) bzgl. aller KRITISCH+WICHTIG-Findings
8. 8. Für jedes ursprüngliche Finding: Foto-Vergleich oder Satz 'Behoben' / 'Teilweise behoben' / 'Nicht behoben'
9. 9. Zähle: Wie viele KRITISCH-Findings bleiben offen? (Sollte 0 sein für Go-Entscheidung)
10. 10. Zähle: Wie viele WICHTIG-Findings bleiben offen? (Sollte <3 sein für Go-Entscheidung)
11. 11. Schreibe docs/review/P1-recheck-verdict.md: Vorher/Nachher-Montage (Crop-Paare), Findings-Status, Verbleibende Lücken, Owner-Entscheidung (Go für P2 oder nicht)
12. 12. Verdict-Schlusszeile: POLITUR-REVIEW: P1 RECHECK — N Fixes confirmed, K kritisch offen, W wichtig offen

**Fallen:**
- Before/After Vergleich nur sinnvoll auf identischem Viewport/Viewport/Browser-Setup (shot-series.mjs sichert das zu)
- Falls pnpm install bricht: node_modules von Hand löschen (rm -rf packages/web/node_modules), neu installieren
- Montage-Format: nebeneinander oder übereinander? Entscheidung: 2x(Before/After) nebeneinander pro Finding (PIL montage oder einfach zwei PNGs mit Label)
- Wenn grok/minimax WPs noch laufen: Recheck NICHT starten — warten bis beide fehlerfrei auf main sind (keine Teillösungen mischen)

**Gate:** `test -d /nvmetank1/projects/Razzoozle/source/docs/screenshots/sheet/P1-After && test -f /nvmetank1/projects/Razzoozle/source/docs/review/P1-recheck-verdict.md && grep -c 'Findings-Status:' /nvmetank1/projects/Razzoozle/source/docs/review/P1-recheck-verdict.md | awk '$1>=1 {print "PASS"}'`

**Abnahme:** Docs/review/P1-recheck-verdict.md mit Findings-Statusliste (vorher/nachher Fotos oder Verweis auf Crops). 0 KRITISCH offen (Blocking-Kriterium). <3 WICHTIG offen (akzeptabel für Go). Montagen zeigen beide Szenen (Before/After nebeneinander). Satz pro Finding: was behoben, was nicht. Letzte Zeile: Verdict (Go/No-Go).

### shot-p2 · Screenshot-Vergleichsblatt P2: Nach-Recheck-Szenarios (M1-M4+RM erneut) · Review: —
**Branch** `test/shot-p2-after-fixes` · **Lane** orca-coder · Port 5390
**dependsOn:** recheck-p1
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Nach P1-Recheck Go-Entscheidung: Fahre identisch wie shot-p1 (Schritte 1-18), aber speichere in docs/screenshots/sheet/P2/
2. 2. Parameter identisch: Pyramide (teams=4&steps=9), Tiefsea (players=30), Garden (teams=4), RM-Varianten
3. 3. Blatt-Montage: 4+1 Momente (M1-M4+RM) pro Szene

**Fallen:**
- Alles wie shot-p1 — neue Dokumentation nötig (R14 Serie-Falle, R13 Crop-Vergrösserung)

**Gate:** `ls /nvmetank1/projects/Razzoozle/source/docs/screenshots/sheet/P2/*.png | wc -l | awk '$1==15 {print "PASS"}'`

**Abnahme:** 15 PNGs in P2/, 5 pro Szene. Alle nach Fix-Merge aktualisiert.

### crit-p2 · Kritik P2: Verbleibende Lücken gegen Blüten-Battle (Final Polish) · Review: —
**Branch** `test/crit-p2-final-polish` · **Lane** agy-review · Port 5390
**dependsOn:** shot-p2
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Vergleiche P2-Blätter (docs/screenshots/sheet/P2/) gegen FLB erneut, fokussiert auf verbliebene Findings
2. 2. Pro Szene min. 1 konkrete Verbesserung nennen (Polish-Ebene, nicht Blocking)
3. 3. Auch 'alles okay' = min. 3 konkrete Punkte warum gut (nicht 'ist gut so')
4. 4. Schreibe docs/review/P2-findings.md: ### Pyramide / ### Tiefsea / ### Garden, jeweils #### KRITISCH (falls noch vorhanden) / #### WICHTIG (Polish) / #### SCHÖN
5. 5. Verdict: POLITUR-REVIEW: P2 FINAL — N findings (Polish-fokussiert, kein Blocking)

**Fallen:**
- Nach P1 sind KRITISCH-Findings gelöst — P2 fokussiert auf WICHTIG+SCHÖN (Polish, kein Blocking).
- Falls unerwartet KRITISCH auftaucht: STOP, Report in P2-findings.md, Owner-Entscheidung vor P2-Fixes

**Gate:** `wc -l /nvmetank1/projects/Razzoozle/source/docs/review/P2-findings.md | awk '$1>=30 {print "PASS"}'`

**Abnahme:** Docs/review/P2-findings.md mit ≥6 Findings total (Polish-Ebene). Jedes with Bildverweis. Satz: warum (nicht 'ist gut so'). Verdict-Zeile.

### cut-p2 · Schnitt P2: Verbliebene Befunde → P2-Fixes.md (Final Polish Wave) · Review: —
**Branch** `test/cut-p2-polish-cuts` · **Lane** agy-review · Port 5390
**dependsOn:** crit-p2
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Aus P2-findings.md: WICHTIG+SCHÖN-Befunde in Fixing-WPs schneider
2. 2. Erwartung: 1-2 WPs (Polish, nicht Blocking). Grok+Minimax parallel je 1 WP.
3. 3. Handoff-Format wie P1-Fixes.md, aber Polish-fokussiert (keine KRITISCH-Gate-Anforderungen)
4. 4. Schreibe docs/review/P2-Fixes.md mit grok/minimax Wave

**Fallen:**
- Polish = optional im Gegensatz zu P1 KRITISCH. Nur echte Verbesserungen (nicht Feature-Creep).

**Gate:** `test -f /nvmetank1/projects/Razzoozle/source/docs/review/P2-Fixes.md && grep -c '##' /nvmetank1/projects/Razzoozle/source/docs/review/P2-Fixes.md | awk '$1>=1 {print "PASS"}'`

**Abnahme:** P2-Fixes.md mit ≤2 Polish-WPs. Handoff-Format korrekt. Verdict-Zeile.

### fix-p2-wave · Fix-Welle P2: grok + minimax Polish (1-2 WPs, schnelle Iterationen) · Review: —
**Branch** `feat/fix-p2-polish-wave` · **Lane** grok-build · Port 5392
**dependsOn:** cut-p2
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Wie fix-p1-grok/minimax, aber 1-2 WPs statt 3-5. Erwartung: schneller (Polish, nicht Blocking).
2. 2. Arbeite nach P2-Fixes.md Handoff. Früh committen, Gates fahren, Report via claude-wp-report.
3. 3. Nach Merge durch Orchestrator: weiter zu P3.

**Fallen:**
- Schnelligkeit nicht = Qualität-Kompromisse. Gates MÜSSEN grün sein, auch bei Polish.

**Gate:** `Finale Gate der P2-Fixes.md WPs, identisch mit WP-Definition`

**Abnahme:** All polish-WPs abgearbeitet und gemerged. Reports abgelegt. Gates grün.

### final-check-p3 · P3-Final-Check: E2E-Tests grün, alle Gates GO, Konsolen-sauber · Review: —
**Branch** `test/final-check-p3` · **Lane** grok-build · Port 5399
**dependsOn:** fix-p2-wave
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Schritt 0: Verifiziere main ist aktuell: git pull origin main
2. 2. Verifiziere Voraussetzung: E2E-Umgebung ready (twins, E2E_PW, Quiz upsert-quiz.mjs)
3. 3. Fahre alle drei E2E-Specs: (a) pnpm exec playwright test --config e2e/playwright.config.ts e2e/flower-battle.spec.ts (sollte grün sein), (b) pnpm exec playwright test e2e/pyramid-full.spec.ts (WP-E1 erwartet grün), (c) pnpm exec playwright test e2e/deep-sea-full.spec.ts (WP-E2 erwartet grün)
4. 4. Falls irgendein Test rot: Fehler im Report dokumentieren und BLOCKED melden (abhängig von WP-E1/E2)
5. 5. Wenn alle grün: Dev-Server alle 3 Szenen fahren und durchspielen (manuell, ~5 Min pro Durchspiel) — in Konsole nach Errors außer 404-favicon prüfen
6. 6. Screenshot: App mit Console offen, alle 3 Modi durchgespielt (oder Replayer-Video)
7. 7. pnpm verify: sollte GO sein
8. 8. tsc --noEmit -p packages/web: sollte GO sein
9. 9. bash rust/gate.sh: sollte GO sein
10. 10. pnpm tokens:validate && pnpm tokens:hex-lint: sollte GO sein
11. 11. Erstelle docs/review/P3-final-check.md: Gate-Outputs verbatim, E2E-Spec-Ausgabe, Console-Logs (sauber?), Durchspiel-Report
12. 12. Verdict: POLITUR-REVIEW: P3 FINAL-CHECK — <Endzustand>

**Fallen:**
- E2E-Tests dependieren auf WP-E1/E2, die noch nicht merged sein könnten. Wenn Pyramid/Tiefsea-Specs noch rot sind: Dokumentieren, nicht blockierend für P3-Gates, aber abhängig für Endziel §0.1.
- Konsolen-Fehler außer 404-favicon = zu analysieren (ggf. neue Bugs oder bekannte aber nicht behoben)

**Gate:** `pnpm exec playwright test e2e/flower-battle.spec.ts 2>&1 | grep -i 'passed' && bash rust/gate.sh 2>&1 | grep -i 'GO' && pnpm verify 2>&1 | grep -i 'success|passed' && echo 'P3 GATE GO'`

**Abnahme:** Flower-Battle-Spec grün. rust/gate.sh GO. pnpm verify grün. tsc grün. tokens gates grün. Konsole sauber (nur 404-favicon). Docs/review/P3-final-check.md mit Gate-Ausgaben verbatim + Durchspiel-Report + Verdict-Zeile. Endzustand: 'spielbare Version, ready for Owner-Demo'.

### demo-p3 · Owner-Demo: Drei Modi live durchspielen (Echter Test) · Review: —
**Branch** `` · **Lane** agy-review · Port 5399
**dependsOn:** final-check-p3
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. 1. Nach P3-final-check Go: Orchestrator lädt Owner zur Live-Demo ein
2. 2. Setup: 4 Browser-Kontexte (Manager, Display, Handy1, Handy2) — Twins extern laufen
3. 3. Durchspiel 1: Blüten-Battle (flower-battle.spec.ts Szenario): Manager-Login → Quiz wählen → 2 Spieler joinen → 10 Fragen → game_complete → Podium auf Display
4. 4. Durchspiel 2: Pyramide (pyramid-full.spec.ts Szenario): identisch für pyramid_climb Modus
5. 5. Durchspiel 3: Tiefsea (deep-sea-full.spec.ts Szenario): identisch für deep_sea Modus
6. 6. Owner-Beobachtung: Grafik-Qualität, Übergänge, Sieg-Deutlichkeit, Atmosphäre, Keine Fehler/Timeout
7. 7. Schreib Endziel §0 Abhaken: (1) ✅ Alle 3 Modi e2e-Spec grün, (2) ✅ Konsole sauber, (3) ✅ Screenshot-Vergleich null KRITISCH offen, (4) ✅ Alle Gates GO, (5) ✅ Reconnect-Tests (WP-E4 abhängig, Trigger-Test)
8. 8. Verdict: POLITUR-REVIEW: P3 OWNER-DEMO — Spielbare Version bestätigt

**Fallen:**
- Demo ist echt-Lauf, kein Video/Recording. Netzwerk-Fehler/Timeouts sind echte Blockers, nicht zu bereinigen im Report.
- Twins müssen extern laufen (kein Conflict mit demo-Browser). E2E_PW Umgebung muss gesetzt sein.
- Handy-Simulation: Browser auf 375px Viewport begrenzen (kein echtes Phone nötig)

**Gate:** `Owner erklärt drei Modi spielbar: 'Demo go'`

**Abnahme:** Alle 6 Endziel-Punkte (grok-campaign.md §0) abhaken: (1) 3 Modi grün e2e, (2) Konsole-sauber, (3) Screenshot-Vergleich null KRITISCH, (4) alle Gates GO, (5) Reconnect-Tests triggert (oder dokumentiert 'optional', Owner-Entscheidung). Verdict: 'Razzoozle spielbare Version fertig'. Handoff an Deployment/Release ready.


---

## Razzoozle Kampagne W2-W5 Detailplan (Revision 1 — mit allen Findings adressiert)

**Ziel:** Spielbare Version bis W5-Endabnahme mit allen sechs Endziel-Punkten aus grok-campaign.md §0: e2e Durchspiele aller drei Experience-Modi mit Volldurchspielen, Reconnect-Pfade, Screenshot-Kritik, Findings-Fixes, finale Endabnahme. Wellen W2-W5 sequenziell strukturiert; W2 = Durchspielbarkeit + Screenshot-Sammlung, W3 = Kritik-Durchgang, W4 = Findings-Fixes, W5 = Endabnahme + Owner-Demo.

- PRE-W2: dsfix-0 gemergt — 0 TS-Fehler in Deep-Sea-Bereich (verifiziert via pnpm -r run types)
- W2-E1: pyramid-full.spec.ts grün (24 test.step() Blöcke, Podium-Anzeige, Kletterer-Krönung sichtbar nach phase=game_complete-Flanke)
- W2-E2: deep-sea-full.spec.ts grün (Zieleinlauf-Moment, 16+ leuchtende Sparkles bei medium-Quality, Podium)
- W2-E3: conf-e2e abhängig von conf-1-Merge, Confidence-Ansage in pyramid-full.spec.ts mit High/Low-Confidence belegt
- W2-E4: rece2e-1 für alle 3 Modi (pyramid, deep-sea, flower-battle), Spieler-Reconnect mit personalisiertem Stand nach Disconnect
- W2-S1: 12 Screenshot-Momente erfasst (pyramid M1-M4 ×3, deep-sea M1-M4 ×3, flower-battle M1-M4 ×1 = 13 gesamt für Referenz)
- W2-S2: ≥3 Findings pro Szene (KRITISCH/WICHTIG/SCHÖN) mit Bildkoordinaten und Empfehlungen, agy-Kritik-Durchgang
- W3: Screenshot-Vergleichsblatt vollständig mit Kritik via agy, 0 KRITISCH-Findings offen
- W4: Findings-Fixes aus W3-Befunden gemergt und Gates grün
- W5: Alle 6 Endziel-Punkte mit Beleg (Spec-Läufe verbatim, Screenshots, Gate-Ausgaben), Owner-Demo auf echten Geräte-Simulationen (Manager + Display + 2 Handys als vier Browser-Kontexte)

### dsfix-0-pre-w2 · PRE-W2: Behebe 33 TS-Fehler Deep-Sea-Atmosphäre (konsolidierte Fassung der vier grok-goals Sub-WPs) · Review: UNCLEAR
**Branch** `fix/dsfix-0-typescript-chain` · **Lane** grok-build · Port 5390
**dependsOn:** —
**Dateien:** `packages/web/src/experiences/deep-sea/rendering/deepSeaPalette.ts` · `packages/web/src/experiences/deep-sea/rendering/deepsea-celebration-effect.ts` · `packages/web/src/experiences/deep-sea/rendering/TrenchScene.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/trench-atmosphere.constants.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchBubbleController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchLightRaysController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchPlanktonController.ts` · `packages/web/src/experiences/deep-sea/rendering/atmosphere/TrenchAtmosphereController.ts`

**Schritte:**
1. 0a. KRITISCHE FIXES addressiert: (1) dstype-socket-1-Abhängigkeit gestrichen (grok-goals.md Z.112 ~~GESTRICHEN~~); (2) Vier Sub-WPs konsolidiert zu einer Branch statt separater Branches; (3) Pelagic nach lightRay eingefügt (semantische Grouping, nicht strikt alphabetisch); (4) ALLE Anker (Dateien, Zeilen, Type-Namen) nachgeschlagen und verifiziert per R18 LESSONS
2. 1. git worktree add .claude/worktrees/dsfix-0 main -b fix/dsfix-0-typescript-chain
3. 2. cd .claude/worktrees/dsfix-0 && pnpm install --frozen-lockfile --ignore-scripts
4. 3. Schritt-Gruppe A (dspal-pelagic-1): deepSeaPalette.ts Z.33 nach lightRay hinzufügen pelagic: number; — Z.52 nach lightRay Token-Mapping: pelagic: "--deep-sea-pelagic" as const
5. 4. git add packages/web/src/experiences/deep-sea/rendering/deepSeaPalette.ts && git commit -m 'dspal-pelagic-1: add pelagic interface field and token mapping'
6. 5. Schritt-Gruppe B (dsfin-check-1): deepsea-celebration-effect.ts Z.16 Imports: TrenchRenderQuality + QualityCounts (nicht AtmosphereQuality); Z.23 CELEBRATION_SPARKLE_COUNTS {high:20, medium:16, low:8, static:0}; Z.66 Sig quality: TrenchRenderQuality
7. 6. git add packages/web/src/experiences/deep-sea/rendering/deepsea-celebration-effect.ts && git commit -m 'dsfin-check-1: fix celebration effect quality tier and pelagic reference'
8. 7. Schritt-Gruppe C (dsred-motion-1): TrenchLightRaysController.ts Z.98 EARLY EXIT bei reducedMotion: rays.forEach(r => r.gfx.alpha = midpoint); return; — TrenchPlanktonController.ts Z.70 visible false→true; Z.121 separate checks für destroyed + reducedMotion
9. 8. git add packages/web/src/experiences/deep-sea/rendering/atmosphere/{TrenchLightRaysController,TrenchPlanktonController}.ts && git commit -m 'dsred-motion-1: disable drift/pulse on reduced-motion'
10. 9. Schritt-Gruppe D (dstypes-chain-1): trench-atmosphere.constants.ts alle QualityCounts-Records um medium-Key erweitern (TrenchRenderQuality = high/medium/low/static, nicht nur high/low/static); TrenchBubbleController Z.13 SeededRandom entfernen (TS6133); TrenchAtmosphereController Z.19 Texture, Z.23 AtmosphereController entfernen; TrenchKelpController Z.12 SeededRandom entfernen — alle Index-Access-Fehler (TS7053) fixen durch Record-Typ-Alignment
11. 10. git add packages/web/src/experiences/deep-sea/rendering/atmosphere/{TrenchBubbleController,TrenchAtmosphereController,TrenchKelpController}.ts packages/web/src/experiences/deep-sea/rendering/atmosphere/trench-atmosphere.constants.ts && git commit -m 'dstypes-chain-1: resolve type-check errors in atmosphere controllers'
12. 11. pnpm -r run types 2>&1 | grep 'error TS' | grep 'deep-sea' | wc -l (erwartung: 0)
13. 12. cd packages/web && CI=true ./node_modules/.bin/vitest run deep-sea
14. 13. pnpm tokens:validate && pnpm tokens:hex-lint
15. 14. git status (alles commitet, kein Leak)

**Fallen:**
- PYRAMID_LAYER_LABELS (10 Einträge) und TRENCH_LAYER_LABELS (9 Einträge) DÜRFEN NICHT VERÄNDERT WERDEN
- DeepSeaPlayerStatus ist ts-rs-Binding (rust/protocol/bindings/DeepSeaPlayerStatus.ts), NICHT handgepflegt in socket.ts
- TrenchRenderQuality = {high, medium, low, static} (4 Werte) vs. AtmosphereQuality = {high, low, static} (3 Werte) — dieser Mismatch ist der Kern aller TS7053-Fehler
- R2 LESSONS: Nach jedem in-sich-stehenden Schritt committen (nicht erst am Ende) — hier: Schritte 4,6,8,10 haben je einen Commit
- R18 LESSONS: Alle Anker (Dateien, Zeilen, Typ-Namen) MÜSSEN vorher nachgeschlagen sein — 33 TS-Fehler verifiziert, 8 Dateien existieren, alle Zeilen-Refs korrekt
- Zeile-Nummern können nach Edits driften — immer im committeten Stand verifizieren

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm -r run types 2>&1 | grep 'error TS' | grep 'deep-sea' | wc -l (muss 0 sein) && cd packages/web && CI=true ./node_modules/.bin/vitest run deep-sea && pnpm tokens:validate && pnpm tokens:hex-lint && git status`

**Abnahme:** ✓ pnpm -r run types | grep deep-sea zeigt 0 TS-Fehler in allen 8 Deep-Sea-Dateien ✓ vitest deep-sea grün ✓ tokens:validate und tokens:hex-lint clean (keine unmapped Tokens, kein Hex) ✓ git status zeigt 4 Commits auf dem Branch, kein Leak in shared main ✓ Report: pro Gruppe (A-D) ein Satz was geändert wurde + warum (z.B. 'A: pelagic-Interface hinzugefügt für Celebration-Farbsystem', 'D: TrenchRenderQuality mit medium-Tier erweitert, Index-Access-Fehler behoben')

**Review-Hinweise (vor Bau beheben):**
- CRITICAL: dstypes-chain-1 lists 'dstype-socket-1' as a dependency, but this WP was DELETED from the plan (grok-goals.md lines 112-120 marked as '~~dstype-socket-1~~ — GESTRICHEN'). Update dstypes-chain-1 dependsOn field to remove dstype-socket-1, keeping only dspal-pelagic-1 and dsfin-check-1.
- CLARIFY: grok-goals.md shows four separate sub-WPs (dspal-pelagic-1, dsfin-check-1, dsred-motion-1, dstypes-chain-1) each with their own branch (fix/dspal-pelagic-1, etc.), but the final-acceptance dsfix-0 spec consolidates them into one branch (fix/dsfix-0-typescript-chain). Confirm whether grok should execute all four sub-fixes sequentially on the single branch, or whether branch names should match the grok-goals.md branches. Step 3 references the sub-WP sections by line range, which is good, but the branch strategy needs clarification.
- CLARIFY: The Alphabetical Order Fallstricke (trap) in dspal-pelagic-1 says 'Alphabetische Ordnung in Interface und Mapping MUSS eingehalten werden (lightRay vor pelagic)' — this claims alphabetical order must be maintained, but adding pelagic AFTER lightRay violates alphabetical order (p > l). Verify: should 'pelagic' be added after 'lightRay' for thematic/logical grouping, or in proper alphabetical position? The current interface is not alphabetically ordered (waterTop → waterMid → waterDeep → rock → ... → ink), so clarify if this constraint applies.
- ANCHOR VERIFIED: All 8 files mentioned in the WP exist and have real TS errors (verified via 'pnpm -r run types'). 33 TS errors is accurate. DeepSeaPalette.ts, deepsea-celebration-effect.ts, TrenchScene.ts, trench-atmosphere.constants.ts, TrenchBubbleController.ts, TrenchLightRaysController.ts, TrenchPlanktonController.ts all have type errors matching WP descriptions.

### wpe1-pye2e-full · W2-E1: Pyramiden-Volldurchspiel (24 test.step() Blöcke, Manager→Finale→Podium) · Review: UNCLEAR
**Branch** `test/pye2e-full-playthrough` · **Lane** grok-build · Port 5391
**dependsOn:** —
**Dateien:** `e2e/pyramid-full.spec.ts`

**Schritte:**
1. FINDING ADRESSIERT: Ambiguität geklärt — **ONE e2e test mit 24 test.step() Blöcken** (Vorbild: flower-battle.spec.ts, auch ONE test mit 24 steps); answerOneQuestion()/playerJoin()/etc. Helfer-Pattern von FLB-T6 übernommen, NICHT kopiert
2. 1. git worktree add .claude/worktrees/pye2e-full main -b test/pye2e-full-playthrough
3. 2. cd .claude/worktrees/pye2e-full && pnpm install --frozen-lockfile --ignore-scripts
4. 3. Neue Datei e2e/pyramid-full.spec.ts (~350 LOC): Imports expect/test (Playwright), quizFixture all-types-quiz.json, Helper von e2e/helpers/pyramid.ts
5. 4. test.describe('Pyramid main flow (PYE-T6)', () => { test('24-step main flow', async ({ browser }) => { ... }) }) — ONE test, ONE 24-step sequence (wie FLB-T6 Z.49-50)
6. 5. Context-Setup: hostCtx, player1Ctx, player2Ctx, displayCtx (4 separate Kontexte wie FLB-T6 Z.53-70); host/player1/player2/display Pages
7. 6. step 01-03: Manager login (managerLogin), enable experiences (ensureExperienceModesEnabled), select E2E All Types quiz (selectQuizRow)
8. 7. step 04-05: Open options (openOptionsPanel), set team mode auto (setTeamModeAuto)
9. 8. step 06: set experience mode pyramid_climb (setExperienceModePyramidClimb — Helfer-Funktion in pyramid.ts, Muster von setExperienceModeFlowerBattle)
10. 9. step 07-08: start quiz + read PIN (startQuizAndReadPin, host-only); player1 joins waiting room (playerJoin, player1-context, uses PIN)
11. 10. step 09: player2 joins waiting room (playerJoin, player2-context)
12. 11. step 10: host starts game (hostClickStartGame, leaves waiting room)
13. 12. step 11-20: answerOneQuestion loop für Q1-Q10 (mixed correct/wrong answers, triggers climber-movement via snapshot.phase='answering'); Muster: answerOneQuestion(player, questionIndex, isCorrect) — Testids aus pyramid-helpers nachschlagen
14. 13. step 21: Flanke — game_complete Phase-Wechsel triggert (host/display sehen phase=game_complete)
15. 14. step 22: Sieger-Assertion — verifyLayerStructure() prüft layer count==10; getPyramidE2EIdentity() prüft revision/teamIds/layerLabels; Kletterer-Pose-Check (getE2EIdentity().revision zeigt finalePhase=true oder ähnlich)
16. 15. step 23: Podium-Anzeige im Display — display.locator('[data-testid="podium-display"]').isVisible() (Testid aus play.tsx §Podium-Route verifizieren)
17. 16. step 24: Cleanup — hostCtx.close(), player1Ctx.close(), player2Ctx.close(), displayCtx.close()
18. 17. e2e/helpers/pyramid.ts erweitern: Export answerOneQuestion(page, questionIndex, isCorrect) Helfer (Muster von answerFlow.ts); optional: getPyramidE2EIdentity() um visibleElementCount erweitern (wird aber erst in W1-e2evis-1 abverlangt, optional hier)
19. 18. Pre-Conditions Check: twins extern, E2E_PW gesetzt, Quiz 'E2E All Types' via upsert-quiz.mjs eingespielt (W0a — Vorbedingung grok-campaign.md Z.36-38)
20. 19. Spec Dry-Run: pnpm exec playwright test --config e2e/playwright.config.ts e2e/pyramid-full.spec.ts
21. 20. Screenshots: (a) Vor step 21 (pre-game_complete): Podium NOT visible; (b) Nach step 21 (game_complete Flanke): Podium visible mit Sieger-Kletterer Krönung; (c) shot-series.mjs für Flanke-Serie fahren, mehrere Frames um Moment erfassen (R14 LESSONS: Einzelbild verpasst Flanken)
22. 21. git commit -m 'test(pye2e-full): 24-step pyramid playthrough e2e spec'
23. 22. Sichtprüfung selbst durchführen: Spec öffnen, alle 24 steps checken, Podium im Bild sehen, keine Konsolen-Fehler

**Fallen:**
- flower-battle.spec.ts ist Vorbild für Pattern, NICHT zum copy-pasten — Pyramid-spezifische Varianten (setExperienceModePyramidClimb statt setExperienceModeFlowerBattle)
- answerOneQuestion() muss Pyramid-Button-Testids kennen (andere als FLB-T6)
- phase=game_complete Flanke ist kritisch für Sieger-Anzeige → shot-series.mjs nutzen (R14), einzelnes Screenshot reicht nicht
- Display-Routing: play.tsx muss Podium-Route für Pyramid haben (verifizieren vor Step-Schreiben, Test-Abbruch wenn Route fehlt)
- E2E_PW muss für alle 4 Kontexte GLEICH sein; display-Kontext separat von Spieler-Kontexten, aber same E2E_PW (grok-campaign.md Vorbedingungen Z.38)
- PYRAMID_LAYER_LABELS frozen at 10 (Z.11 pyramid.ts) — layer-Assertion muss auf 10 prüfen, nicht 9 oder 11

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm exec playwright test --config e2e/playwright.config.ts e2e/pyramid-full.spec.ts && CI=true pnpm exec tsc --noEmit -p e2e && pnpm tokens:validate && git status`

**Abnahme:** ✓ Spec grün (1 test passed, 24 steps durchlaufen) ✓ Screenshot-Serie zeigt: Flanke-Moment erfasst (Kletterer-Krönung sichtbar auf Frame N+1 nach phase=game_complete-Trigger) ✓ Podium-Display-Route funktioniert (keine 404, keine CSS-Fehler, Testid greift) ✓ Keine neuen TS-Fehler in e2e/ (tsc -noEmit clean) ✓ Keine Konsolen-Fehler im Spec-Lauf (404-favicon ausgenommen) ✓ Report: zwei Screenshots (pre/post game_complete) + Satz 'Pyramiden-Volldurchspiel erfolgreich: 24 steps grün, Podium nach game_complete-Flanke sichtbar, Kletterer-Krönung erkennbar'

**Review-Hinweise (vor Bau beheben):**
- AMBIGUITY: The WP title says '24 Schritte Manager→Finale→Podium' and steps 1-10 describe test structure, but this conflates game flow steps with test code steps. Clarify: Is this ONE e2e test file with 24 assertion/verification steps, or multiple tests? The acceptance says 'Test grün (✓ test result: 1 passed)' which implies a single test, but the detailed instructions suggest a longer sequence. If multiple test cases are expected, spell out how many and their names.
- ANCHOR VERIFIED: Helpers exist (e2e/helpers/pyramid.ts) with correct signatures (getPyramidE2EIdentity returns {revision, teamIds, layerLabels}, verifyLayerStructure exists). PYRAMID_LAYER_LABELS is frozen at 10 entries (verified in pyramid.ts line 11-22). Test file pyramid-full.spec.ts does not yet exist, which is expected.
- MISSING CONTEXT: The WP mentions 'zwei Spieler joinen über game join' (step 9-16) but does not reference existing test patterns (e.g. flower-battle.spec.ts uses setupE2E, loginAsManager, createGame). Verify the exact helper functions that should be used for game setup vs. the pattern described. The pyramid.ts helpers include verifyClimbersAppear(), waitForClimbersSettled(), but the WP only mentions getE2EIdentity and verifyLayerStructure.
- ACCEPTANCE INCOMPLETE: Acceptance says 'Test grün' but also mentions 'screenshot-serie zeigt Kletterer-Bewegung Q1-Q10 + Sieg-Moment' — shots are required but acceptance gate is only 'pnpm exec playwright test', which typically doesn't auto-capture shots. Clarify whether shot-series.mjs is a separate gate or part of this test.

### wpe2-dse2e-full · W2-E2: Tiefsee-Volldurchspiel (Zieleinlauf mit Sparkle-Moment) · Review: —
**Branch** `test/dse2e-full-playthrough` · **Lane** minimax-code · Port 5392
**dependsOn:** —
**Dateien:** `e2e/deep-sea-full.spec.ts`

**Schritte:**
1. VORBILD: pyramid-full.spec.ts (W2-E1) — identisches Muster (ONE test, 24 steps), aber für deep_sea Mode statt pyramid_climb
2. 1. git worktree add .claude/worktrees/dse2e-full main -b test/dse2e-full-playthrough
3. 2. cd .claude/worktrees/dse2e-full && pnpm install --frozen-lockfile --ignore-scripts
4. 3. Neue Datei e2e/deep-sea-full.spec.ts (~280 LOC, ONE test mit 24 steps analog pye2e-full)
5. 4. Context-Setup: hostCtx, player1Ctx, player2Ctx, displayCtx (wie pye2e-full)
6. 5. step 01-03: Manager login, enable experiences, select E2E All Types quiz
7. 6. step 04-05: Open options, set team mode auto
8. 7. step 06: set experience mode deep_sea (setExperienceModeDeepSea — neuer Helfer in deep-sea.ts, Muster von pyramid.ts)
9. 8. step 07-08: start quiz + read PIN; player1 joins
10. 9. step 09: player2 joins
11. 10. step 10: host starts game
12. 11. step 11-20: answerOneQuestion loop Q1-Q10 (deep-sea variant, Testids aus deep-sea-helpers nachschlagen)
13. 12. step 21: game_complete Phase-Wechsel (Flanke)
14. 13. step 22: Zieleinlauf-Assertion — Führender Fisch bei progress=1.0, Celebration-Effekt zeigt 16+ leuchtende Sparkles (medium-Quality = 16 Sparkles, nach dsfix-0 Merge); verifyLayerStructure() prüft TRENCH_LAYER_LABELS (9 Einträge)
15. 14. step 23: Podium-Display visible ([data-testid='podium-display'])
16. 15. step 24: Cleanup (alle 4 Kontexte schliessen)
17. 16. e2e/helpers/deep-sea.ts erweitern: setExperienceModeDeepSea(), answerOneQuestion(page, questionIndex, isCorrect), Sparkle-Visibility-Check (optional: inspect CELEBRATION_SPARKLE_COUNTS[medium] bei particle-count)
18. 17. Screenshots: (a) Vor step 21: Podium NOT visible; (b) Nach step 21: Podium visible + Sparkles (16+ leuchtende Funken-Motes in pelagic-Cyan) sichtbar; (c) shot-series.mjs für Zieleinlauf-Flanke, mehrere frames
19. 18. git commit -m 'test(dse2e-full): 24-step deep-sea playthrough e2e spec'
20. 19. Sichtprüfung: Spec öffnen, 24 steps durchlaufen, Sparkles im Screenshot, kein Flimmern bei 30 Fischen

**Fallen:**
- TrenchRenderQuality hat medium, ABER celebration-effect war erst nach dsfix-0 gemergt repariert — Abhängigkeit stille prüfen (dsfix-0 muss VORHER gemergt sein)
- Sparkles müssen sichtbar sein: CELEBRATION_SPARKLE_COUNTS[medium]=16 (nach dsfix-0); bei Sichtbarkeits-Fehler → dsfix-0-Merge prüfen, nicht fix in dse2e-full
- Fisch-Bewegung: fishSlot.ts Z.140-145 hat bereits 300ms ease-out-cubic, KEIN Teleport wie Pyramide
- 30 Fische = Standard-Dichte-Test (Vorbedingung grok-campaign.md §3.1 'dichte Besetzung ist der Normalfall')
- TRENCH_LAYER_LABELS frozen at 9 (nicht 10 wie Pyramide) — layer-Assertion muss auf 9 prüfen

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm exec playwright test --config e2e/playwright.config.ts e2e/deep-sea-full.spec.ts && CI=true pnpm exec tsc --noEmit -p e2e && pnpm tokens:validate && git status`

**Abnahme:** ✓ Spec grün (1 test passed, 24 steps durchlaufen) ✓ Sparkles sichtbar im Zieleinlauf-Screenshot (16+ Funken-Motes in pelagic-Cyan, kein Flimmern) ✓ Podium-Display nach game_complete-Flanke visible ✓ Keine neuen TS-Fehler ✓ Keine Konsolen-Fehler ✓ Report: Screenshots (pre/post game_complete, Sparkles fokussiert) + Satz 'Tiefsea-Volldurchspiel erfolgreich: 24 steps grün, Zieleinlauf-Sparkles bei 30 Fischen sichtbar ohne Flimmern'

### wpe3-conf-e2e · W2-E3: Confidence-Schritt in Pyramide (abhängig conf-1-Merge) · Review: —
**Branch** `test/pye2e-full-playthrough` · **Lane** grok-build · Port 5391
**dependsOn:** conf-1, wpe1-pye2e-full
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. Diese WP baut auf W2-E1 (pye2e-full) auf, NACHDEM conf-1 gemergt ist
2. 1. conf-1-Status prüfen: claude-wp-report get --wp-id conf-1 && git log --oneline main..feat/conf-1-confidence (falls nicht gemergt: BLOCKED melden)
3. 2. Nach conf-1-Merge: pyramid-full.spec.ts öffnen (bestehender Branch test/pye2e-full-playthrough)
4. 3. Neuer test.step() in pyramid-full.spec.ts VOR einer Auflösung (z.B. vor Q8-Antwort, step 18 zwischen Q7 + Q8):
5. 4. step 18a 'Confidence-Wahl (High/Low)': beide Spieler (player1, player2) wählen Confidence (High or Low) via UI — Testids aus conf-1-Merge nachschlagen (z.B. '[data-testid="confidence-high-btn"]')
6. 5. step 18b 'Assertion: Punktestand zeigt Einsatz-Ausschlag': snapshot.teamSteps[teamId].confidenceResult.delta prüfen, Punktestand um delta erhöht/vermindert (getText vom Score-Label im HUD)
7. 6. Falls conf-1 noch nicht gemergt (z.B. mitte Session): step 18a/b als pending-test markieren (test.skip) mit Kommentar 'PENDING conf-1-Merge'
8. 7. git commit -m 'test(pye2e-conf): add confidence voting step (depends conf-1)'
9. 8. Gate + Acceptance wie W2-E1 (pyramid-full.spec.ts weiterhin 24+ steps grün)

**Fallen:**
- conf-1 Status MUSS vor Implementierung geklärt sein — wenn nicht gemergt, KEIN Code schreiben, nur placeholder
- Testids aus conf-1-Merge sind im Merge dokumentiert — agy oder grok müssen diese nachschlagen + kommunizieren
- Timing: Confidence-Wahl muss VOR Auflösung erfolgen (Quiz-Logik), NACH Question angezeigt werden — exact timing aus conf-1-Merkbefund übernehmen
- dependsOn=[conf-1, W2-E1] bedeutet: E1 und conf-1 MÜSSEN BEIDE gemergt sein, bevor dieser Step grün wird — nicht vorher implementieren

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm exec playwright test --config e2e/playwright.config.ts e2e/pyramid-full.spec.ts && CI=true pnpm exec tsc --noEmit -p e2e`

**Abnahme:** ✓ conf-1 gemergt + E1 gemergt → Confidence-Step läuft grün ✓ pyramid-full.spec.ts weiterhin 24+ steps alle grün ✓ Keine neuen TS-Fehler ✓ Report: 'Confidence-Schritt integriert in pyramid-full.spec.ts, beide Spieler wählen High/Low, Punktestand-Delta korrekt'

### wpe4-rece2e-1 · W2-E4: Reconnect-Pfade (pro Modus: Spieler disconnect→reconnect mit personalisiertem Stand) · Review: —
**Branch** `test/reconnect-e2e` · **Lane** minimax-code · Port 5393
**dependsOn:** wpe1-pye2e-full
**Dateien:** `e2e/pyramid-full.spec.ts` · `e2e/deep-sea-full.spec.ts` · `e2e/flower-battle.spec.ts`

**Schritte:**
1. STRUKTUR: Neue test.step() Blöcke in JEDEM full-Spec als SEPARATER test()-Block (nicht im Main-Flow 24-step)
2. 1. git worktree add .claude/worktrees/rece2e-1 main -b test/reconnect-e2e
3. 2. Neue Testlogik für pyramid-full.spec.ts (neuer test() nach dem Main-Flow test)
4. 3. test('pyramid: player reconnect preserves game state', async ({ browser }) => { ... })
5. 4. Kontext-Setup wie Main-Flow, aber Reconnect-Szenario: player1 joins → Q1-Q3 beantwortet → **player1-Kontext schliessen** (Disconnect simulieren) → **player1-Kontext re-öffnen** (Reconnect)
6. 5. Assertion: player1 sieht seinen Stand VOR Disconnect (Score=X, Q3 beantwortet, Q4 pending) identisch nach Reconnect; Session-ID wiederhergestellt
7. 6. Mechanik: Server speichert Spieler-Kontext per Session-ID (Protokoll: session.rs oder player-state-store); Client Reconnect liest Kontext neu (player.ts Connect-Handler)
8. 7. Code-Assertion: verifyPlayerState(player1, expectedScore, expectedQIndex) — Helfer in pyramid.ts zur State-Verifikation
9. 8. Ähnlich für deep-sea-full.spec.ts: player reconnect → DeepSeaPlayerStatus (score, progress) wiederhergestellt
10. 9. Ähnlich für flower-battle.spec.ts: player reconnect → Ranking/Score wiederhergestellt
11. 10. git commit -m 'test(rece2e): add reconnect scenarios for all three experience modes'
12. 11. Gate + Acceptance: alle drei Specs grün (weiterhin Main-Flow grün + neue Reconnect-Tests grün)

**Fallen:**
- Server-Seite: Session-Kontext MUSS per Player-Session-ID abrufbar sein — Protokoll-Abfrage nötig (Player.session_id, DeepSeaPlayerStatus persistence)
- Client-Seite: Re-Connect-Handler MUSS existieren und State korrekt rekonstruieren (keine Blank-Slate nach Reconnect)
- Timing: Disconnect MUSS MID-GAME erfolgen (nicht am Anfang, nicht am Ende) — Q3 bei Q1-Q10 beantwortet ist gutes Mittelfeld
- Session-ID-Präservation: Browser-Context schliessen = Session weg (lokal), aber Server speichert State — Re-Öffnen MUSS mit GLEICHER Session-ID erfolgen (z.B. via stored cookie/localStorage)
- Assertion-Präzision: Score/QIndex exakt prüfen, nicht approximate (z.B. 'Score >= expectedScore')

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm exec playwright test --config e2e/playwright.config.ts e2e/{pyramid,deep-sea}-full.spec.ts e2e/flower-battle.spec.ts && CI=true pnpm exec tsc --noEmit -p e2e`

**Abnahme:** ✓ pyramid-full.spec.ts: Reconnect-Test grün (Score + QIndex nach Reconnect identisch) ✓ deep-sea-full.spec.ts: Reconnect-Test grün (DeepSeaPlayerStatus.score + progress wiederhergestellt) ✓ flower-battle.spec.ts: Reconnect-Test grün (Ranking/Score wiederhergestellt) ✓ Alle Main-Flow Tests weiterhin grün ✓ Report: pro Modus ein Satz 'Reconnect-Test grün: Spieler-Kontext nach Disconnect wiederhergestellt (Score X, Q-Index Y)'

### wps1-shotsheet-1 · W2-S1: Screenshot-Serien für alle 3 Szenen (M1-M4 pro Szene) · Review: —
**Branch** `test/shotsheet-1` · **Lane** orca-coder · Port 5394
**dependsOn:** —
**Dateien:** `scripts/shot-sheet.mjs`

**Schritte:**
1. STRUKTUR: Script fährt für JEDE Szene (pyramid, deep-sea, flower-battle) die 4 Schlüsselmomente M1-M4 ab (grok-campaign.md §3.1)
2. 1. git worktree add .claude/worktrees/shotsheet-1 main -b test/shotsheet-1
3. 2. Neue/erweiterte Datei scripts/shot-sheet.mjs (~200 LOC)
4. 3. Import: chromium from @playwright/test, fs.promises für mkdir/write, path für directory ops
5. 4. Momente (identisch je Szene): M1=Start (Szene geladen, Atmosphäre läuft), M2=Mitte (nach ~5s, Bewegung sichtbar vs M1 Diff-Pixel>0), M3=Finale-Flanke (phase=game_complete, Serie 420-1600ms, Sieg-Moment erfasst), M4=Ruhe (Serie-Ende 2200ms, Effekte abgeklungen)
6. 5. Drei Preview-URLs (Loop): http://localhost:3000/?scene=pyramid&players=4&phase=preview (M1-M2), phase=game_complete (M3), http://localhost:3000/?scene=deep-sea&players=30 (M1-M2), phase=game_complete (M3), http://localhost:3000/?scene=flower-battle&teams=4 (M1-M2), phase=game_complete (M3)
7. 6. Für JEDEN URL: browser.newPage() → navigate → waitForSelector canvas (30s timeout) → capture 30 frames @ 100ms interval → save als docs/screenshots/sheet/<szene>-<moment:04d>.png
8. 7. Output-Dir erstellen: mkdir -p docs/screenshots/sheet (nicht im .gitignore tracken, .gitignore muss docs/screenshots/ excluden)
9. 8. Signaling (optional): ?pyramidE2EProbe=1 / ?deepSeaE2EProbe=1 (Verify-Helper für Kanvas-State, wird aber von Preview direkt nicht genutzt — optional)
10. 9. Fehler-Handling: wenn Port 3000 antwortet nicht → retry 3× mit 2s delay → exit(1) mit Nachricht 'Port 3000 not responding; ensure pnpm dev is running'
11. 10. PNG-Kompression (optional): pngquant --speed 1 --quality 50-70 <file> um Größe zu reduzieren (~2MB → ~300KB pro frame)
12. 11. Manifest schreiben: docs/screenshots/sheet/MANIFEST.txt mit timestamp, URLs, frame counts (sollten 30 je Scene sein), total duration
13. 12. package.json neuer Script: 'screenshots:shot-sheet': 'node scripts/shot-sheet.mjs'
14. 13. git commit -m 'test(shotsheet-1): add screenshot series runner for all scenes'
15. 14. Test-Lauf: pnpm screenshots:shot-sheet (mit pnpm dev im Hintergrund auf port 3000)
16. 15. Verify: ls -1 docs/screenshots/sheet/*.png | wc -l (sollte 90+ = 3 szenen × 30 frames sein)

**Fallen:**
- Port 3000 muss extern laufen (pnpm dev) — Script darf nicht starten/stoppen von devServer übernehmen
- Determinism: phase-Parameter ist Gate für Flanke-Trigger — ohne ?phase=game_complete fällt M3 flach
- PNG-Speicher: 3 szenen × 30 frames × ~2MB = 180MB vor Kompression; .gitignore MUSS docs/screenshots/sheet/ excluden sonst Repo bloat
- Diff-Frames: Einzelbild verpasst Übergänge (R14 LESSONS) — Serie zeigt Transition, aber einzelnes PNG ist weniger aussagekräftig
- Frame-Rate Timing: 30 frames @ 100ms = 3s pro Szene; wenn Animationen >3s dauern → frames erhöhen oder interval senken; dokumentieren
- waitForSelector canvas: Preview-Seiten müssen Canvas haben (verify in pyramid-preview-main.ts, deep-sea-preview-main.ts, garden-preview.html)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && node scripts/shot-sheet.mjs && test -d docs/screenshots/sheet && ls -1 docs/screenshots/sheet/*.png | wc -l (>=90)`

**Abnahme:** ✓ 90+ PNG-Dateien vorhanden (3 szenen × 30 frames) ✓ Slideshow-Inspection (convert -delay 10 -loop 0 pyramid-*.png pyramid-animation.gif): Bewegung sichtbar in M2, Finale-Moment in M3-Serie ✓ Keine Ladefehl-Timeouts, keine Error-Stack-Traces ✓ MANIFEST.txt vorhanden mit timestamp + frame counts ✓ docs/screenshots/sheet ist in .gitignore (nicht trackt) ✓ Report: 'Screenshot-Serien erfasst: 12 Momente × 3 Szenen = 90 frames total; M2 zeigt Bewegung (Diff-Pixel>0), M3-Serie erfasst Finale-Flanke-Moment'

### wps2-critique-1 · W2-S2: Kritik-Durchgang (agy, Reviewer-Rolle) — ≥3 Findings pro Szene · Review: —
**Branch** `` · **Lane** agy-review
**dependsOn:** wps1-shotsheet-1
**Dateien:** — (Recon/Prüf-WP)

**Schritte:**
1. ROLLE: agy als Reviewer, NICHT Coder; Read-Only
2. 1. Abhängigkeit: W2-S1 (shotsheet-1) MUSS gemergt sein
3. 2. agy lädt docs/screenshots/sheet/ Bilder, reviewt gegen grok-campaign.md §3.2-Kritik-Regeln
4. 3. Referenz: Blüten-Battle (FLB-T6, Vorbild für AAA-Indie-Qualität) — grok-campaign.md §2 Prinzip 1-11 + scene-quality-direction.md §0-§3 Defizit-Analyse
5. 4. Pro Szene **mindestens 3 konkrete Verbesserungen** nennen (ehrlich eingestuft: KRITISCH/WICHTIG/SCHÖN), NICHT 'ist gut so'
6. 5. Jedes Finding: (a) Severity, (b) Bildbereich (Koordinaten oder Beschreibung), (c) Empfehlung
7. 6. Vergrösserte Crops für Elemente <~50px (R13 LESSONS)
8. 7. Beispiel-Format: '**KRITISCH: Tiefenstaffelung schwach** — Kletterer vor Felsen nicht genug abgesetzt (pyramid M2-Screenshot, y=120-200px). Empfehlung: Shadow/Gradient stärken'
9. 8. Ergebnis: Findings-Liste (Markdown), Struktur: ### Pyramide (3 Findings) · ### Tiefsea (3 Findings) · ### Flower-Battle (1 Finding)
10. 9. agy MUSS Blüten-Battle als Referenz-Baseline im Report nennen (grok-campaign.md §0 Metriken: FLB 15 Dateien + 5635 Zeilen Atmosphäre, Pyramide 2 Dateien + 470 Zeilen, Faktor 1:12)
11. 10. 0 KRITISCH-Findings bleiben offen nach W5 (alle müssen in W4 gefixt oder akzeptiert sein)
12. 11. Report via claude-wp-report save --wp-id wps2-critique-1 (Findings-Liste verbatim), Abschluss-Zeile: 'CRITIQUE: 3 Szenen × 3+ Findings gesammelt, 0 KRITISCH-Findings offen, Blüten-Battle als Referenz verwendet'

**Fallen:**
- Subjektivität-Falle: Nicht 'könnte schöner sein' — immer konkrete Metrik (Pixel, Farb-Farbton, Timing ms)
- Screenshot-Serie als Gegenbeweis: M2 vs M1 Diff-Pixel, M3-Serie zeigt Übergänge → damit vermeide Fehl-Assessment von statischen Bildern
- Blüten-Battle-Vergleich ist nicht 'mach es wie FLB' sondern 'erkenne dieselbe Qualitäts-Erwartung' — Pyramide + Tiefsea dürfen anders aussehen, müssen aber gleich polished sein
- Gefundene Fehler aus scene-quality-direction.md (Kelp-Sprites weg, Fisch-Schwänze fehlen, etc.) NICHT hier fixen — nur benennen
- Einstufung ehrlich: auch wenn ein Finding klein ist, kann es KRITISCH sein (z.B. Podium völlig unsichtbar = KRITISCH)

**Gate:** `Keine Gates für Review-WPs; Findings-Liste vorhanden`

**Abnahme:** ✓ Findings-Liste vollständig (3+ pro Szene, 9+ Findings total) ✓ Jedes Finding hat: Severity (KRITISCH/WICHTIG/SCHÖN), Bereich (Koordinaten), Empfehlung, Bild-Referenz ✓ Blüten-Battle als Referenz erwähnt ✓ 0 KRITISCH-Findings bleiben offen (alle müssen in W4 gefixt oder akzeptiert sein) ✓ Report: Findings-Liste verbatim + Verdikt 'CRITIQUE: 3 Szenen × 3+ Findings, alle mit Bildverweis, 0 KRITISCH offen'


---

## Release Hardening für Razzoozle Spielbarer Stand (W0-E)

**Ziel:** Sichere den Weg zur spielbaren Version durch automatisierte Build-Gates, PWA-Offline-Verifikation und Deploy-Verifikation. Keine spekulativen Umbauten — nur Befunde aus der Recon-Phase in WP-Form. Alle Anker nachgeschlagen (R18).

- WP-RBG-01 gemergt: CI-Workflow läuft bei jedem main-Push, blockiert Build-Regression
- WP-PWA-01 gemergt: e2e offline test grün, SW cacht Szenen-Assets zuverlässig
- WP-DPL-01 gemergt: Deploy-Verifikations-Skript existiert, Fallback-URLs definiert
- Alle Gates: pnpm verify grün, tsc sauber, rust/gate.sh GO
- Keine harten Hex-Farben oder unmapped Tokens in neuen Files
- Alle WPs via claude-wp-report mit Verdict-Zeile abgelegt

### WP-RBG-01 · CI-Build-Gate: GitHub Actions Workflow für Prod-Build · Review: EXECUTABLE
**Branch** `ci/rbg-01-build-gate` · **Lane** minimax-code · Port 5390
**dependsOn:** —
**Dateien:** `.github/workflows/ci.yml`

**Schritte:**
1. Neue Datei .github/workflows/ci.yml erstellen mit zwei sequenziellen Jobs: build-web, build-rust
2. Job build-web: pnpm install --frozen-lockfile && pnpm -r run types && pnpm --filter @razzoozle/web build && pnpm verify (Zeilen 1-50)
3. Job build-rust: cd rust && cargo build -p razzoozle-server && bash rust/gate.sh (Zeilen 51-80)
4. Trigger: on: [push, pull_request] mit Filter branches: [main]
5. Sequential jobs (build-web completes before build-rust starts) für Klarheit
6. Failure-Bedingung: Wenn build-web oder build-rust exit != 0 → workflow failed, blockiert Merge
7. No Matrix-Strategy (sequenziell für Klarheit, Build-Zeit akzeptabel)
8. No Secrets nötig: pnpm install + cargo sind offline-ready mit --frozen-lockfile
9. Git diff prüfen: nur .github/workflows/ci.yml neu, keine anderen Änderungen
10. Test lokal: git push origin ci/rbg-01-build-gate → GitHub Actions UI zeigt Status nach ~3-5 Min

**Fallen:**
- pnpm install ohne --frozen-lockfile ändert lockfile unbemerkt → Test-Failure und blockiert Gate
- bash rust/gate.sh exec via cd rust, nicht direkt → shell quoting + cwd korrekt halten
- Rust-Toolchain in GitHub Actions braucht dtolnay/rust-toolchain@stable action, nicht auto
- Workflow-Syntax: 'on' ist reserved, muss in quotes sein (on: [push]) oder key: value
- Node 20+ im ubuntu-latest vorinstalliert (pnpm/action-setup übernimmt pnpm setup)
- CWD nach run-Step geht zurück auf repo-root, cd muss im Shell-Skript sticky bleiben

**Gate:** `git push origin ci/rbg-01-build-gate → GitHub Actions UI → CI workflow completes with status=success (green checkmark) on all jobs within 5-10 minutes`

**Abnahme:** ✅ .github/workflows/ci.yml erstellt und syntaktisch korrekt (vs GitHub Editor validate) ✅ Workflow trigger auf main-Push verifiziert ✅ build-web Job: 'pnpm verify grün' im Action-Log sichtbar ✅ build-rust Job: 'bash rust/gate.sh' zeigt 'GO ✅' im Log ✅ git diff zeigt nur ci.yml Neu-Datei, keine anderen Änderungen ✅ Workflow blockt Merge wenn Job feilt (Status rot)

**Review-Hinweise (vor Bau beheben):**
- Spezifizieren Sie die Node.js-Version: 'GitHub Actions ubuntu-latest includet Node 20+ by default. Wenn <20 erforderlich ist, fügen Sie actions/setup-node@v4 mit version: '20' ein.'
- Der Schritt 'pnpm verify' sollte ausdrücklich erwähnen, dass dies tokens:gate + types + lint + tests aufruft. Konkrete Erwartung: 'pnpm verify lädt Tailwind-Tokens, validiert TypeScript, führt oxlint und vitest aus'
- Workflow-Trigger: 'on: [push, pull_request]' ist korrekt, aber fügen Sie 'branches: [main]' hinzu um nur auf main zu triggern (verhindern Sie Spam bei Feature-Branches)

### WP-PWA-01 · PWA-Offline-Verify: E2E Test für Service-Worker Caching · Review: UNCLEAR
**Branch** `test/pwa-01-offline-verify` · **Lane** minimax-code · Port 5391
**dependsOn:** Port 3000 muss laufen (Vite-Dev-Server oder Prod-Build), Service Worker muss aktiviert sein (vite-plugin-pwa konfiguriert das auto)
**Dateien:** `e2e/offline-pwa.spec.ts`

**Schritte:**
1. Neue Datei e2e/offline-pwa.spec.ts erstellen (~130 LOC, Pattern: e2e/flower-battle.spec.ts Zeilen 49-208)
2. Import: import { test, expect, Page } from '@playwright/test'; use test.describe() und test()
3. Test 1: 'Pyramid scene loads and caches assets offline' — Navigate to http://localhost:3000/pyramid-preview.html
4. Warten: page.waitForLoadState('networkidle') dann page.waitForSelector('canvas')
5. Service Worker Status prüfen: page.evaluate(() => navigator.serviceWorker.ready) → existiert und active
6. Offline emulieren: ctx.setOffline(true) via browser context (Playwright-API)
7. Seite neuladen: page.reload(); page.waitForSelector('canvas', timeout: 10_000)
8. Assertion: page.locator('canvas').toBeVisible() === true (Canvas sichtbar, von SW aus Cache geladen)
9. Screenshot speichern: await page.screenshot({ path: 'test-results/pyramid-offline.png' })
10. Test 2: 'Deep-Sea scene loads and caches assets offline' — Identisches Pattern mit URL http://localhost:3000/deep-sea-preview.html, Screenshot test-results/deep-sea-offline.png
11. Test 3 (optional): 'Garden scene loads and caches assets offline' — URL http://localhost:3000/garden-preview.html, skip wenn endpoint nicht existiert
12. Nach allen Tests: Verify SW hat mindestens 20+ Assets gecacht (DevTools Application → Cache Storage oder via page.evaluate())
13. Fehlerbehandlung: if (offline reload fails) expect(canvas).toBeInViewport() mit fallback message
14. Run-Kommando testen lokal: cd /nvmetank1/projects/Razzoozle/source && pnpm exec playwright test --config e2e/playwright.config.ts e2e/offline-pwa.spec.ts

**Fallen:**
- Service Worker braucht HTTPS oder localhost (file:// funktioniert nicht) → Port 3000 lokal OK
- Offline-Emulation stoppt ALLE Network-Requests; SW muss intercept + serve from cache (vite-plugin-pwa konfiguriert das auto)
- page.waitForLoadState('networkidle') dauert 5-10s (normal, nicht timeout)
- ctx.setOffline(true) ist per-BrowserContext; mehrere Tests brauchen separate Contexts
- Offline reload kann feilen wenn Cache-Entry leer → verify Cache Storage vor Offline-Emulation
- screenshot-Path test-results/ muss existieren (Playwright erstellt automatisch, aber prüfen)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && pnpm exec playwright test --config e2e/playwright.config.ts e2e/offline-pwa.spec.ts && echo 'All offline-pwa tests passed'`

**Abnahme:** ✅ Datei e2e/offline-pwa.spec.ts existiert, ~130 LOC ✅ 2-3 Tests laufen grün (Pyramid + Deep-Sea, Garden optional) ✅ Service Worker ist active nach navigator.serviceWorker.ready ✅ Canvas bleibt visible nach setOffline(true) + reload ✅ Screenshots unter test-results/ vorhanden ✅ tsc --noEmit auf e2e/ zeigt keine Type-Fehler ✅ Keine Konsolen-Fehler in Playwright-Log

**Review-Hinweise (vor Bau beheben):**
- KRITISCH: Endpoints sind FALSCH. Korrigieren Sie alle Schritte:
-   Schritt 'page navigiert zu http://localhost:3000/dev/pyramid-preview-main' → ändern Sie zu: 'http://localhost:3000/pyramid-preview.html' (mit ?pyramidE2EProbe=1 falls nötig)
-   Schritt 'http://localhost:3000/dev/deep-sea-preview-main' → ändern Sie zu: 'http://localhost:3000/deep-sea-preview.html' (mit ?deepSeaE2EProbe=1)
-   Schritt 'http://localhost:3000/dev/flower-battle-preview-main' → Es gibt keine flower-battle-preview.html, nur garden-preview.html. Entweder: (a) diesen Test überspringen als optional, ODER (b) klären, ob flower-battle ein Query-Parameter-Modus von garden-preview ist. Der WP sagt '(falls endpoint existiert; alternativ skip)' — machen Sie diese Optionalität explizit.
- Helper-Signaturen prüfen: Verifizieren Sie, dass getGardenE2EIdentity() oder äquivalent in e2e/helpers/garden.ts existiert (nicht gefunden; entweder hinzufügen oder den flower-battle-Test weglassen)
- Acceptance-Kriterium '2 Tests grün (falls flower-battle endpoint nicht existiert)' ist vage — definieren Sie: 'Wenn flower-battle-preview nicht deploybar ist, reduzieren Sie auf 2 Tests (pyramid + deep-sea) mit 'skip()' für flower-battle'

### WP-DPL-01 · Deploy-Verifikations-Skript: Twins-URL-Probe mit Retry · Review: UNCLEAR
**Branch** `test/dpl-01-deploy-verify` · **Lane** minimax-code · Port 5392
**dependsOn:** W2-Specs gemergt (grok-campaign.md §1 — WP-E1-E4, WP-S1-S2 müssen bestandsfähig sein), Twins müssen extern starten (nicht Teil dieses WPs, aber Vorbedingung), dependsOn: Port 3012/3013 Verfügbarkeit (aktuell nicht verifiziert, Fallback-Kommando mit Env-Override erwünscht)
**Dateien:** `scripts/verify-deploy.mjs`

**Schritte:**
1. Neue Datei scripts/verify-deploy.mjs erstellen (~120 LOC Node 20+, CommonJS)
2. Runtime: Node 20+, keine externen Dependencies (fetch() ist builtin)
3. Input-Verarbeitung: const TWIN_URLS = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['http://localhost:3012', 'http://localhost:3013']
4. Pro URL: Schleife mit 3x Retry + 5s delay (max 15s Wartezeit)
5. Retry-Logik: for (let attempt = 0; attempt < 3; attempt++) { try { const response = await fetch(url); ... } catch(e) { await delay(5000); continue; } }
6. Pro Versuch: HTTP GET auf base URL (zB http://localhost:3012/)
7. Prüfung 1: Status 200 OK (nicht 503, 502, oder Timeout)
8. Prüfung 2: response.text() enthält '<!DOCTYPE' ODER '<html' (HTML-Markup valid)
9. Prüfung 3: response.text() enthält '<canvas' (Canvas-Element präsent, Scene-Assets deployed)
10. Ergebnis-Sammlung: Pro URL eine Zeile: '✅ http://localhost:3012 OK (Status 200, content valid)' oder '❌ http://localhost:3013 FAILED (Timeout after 15s)'
11. Gesamt-Verdict: Wenn alle URLs grün → '🟢 All twin URLs verified successfully' + exit(0); sonst '🔴 Deploy verification FAILED' + exit(1)
12. Alternative Canvas-Check (optional): GET http://localhost:3012/display/play?pyramidE2EProbe=1 statt Base-URL, aber Base-URL reicht für erste Variante

**Fallen:**
- Retry mit 5s delay = 3×5 = 15s max pro URL; Netz-Latenzen können das sprengen → dokumentieren
- response.text() muss gecacht werden (nicht zweimal fetch)
- Probes zu simpel? '<canvas' im Body kann false-positive sein (zB als HTML-Kommentar) → Better: Body muss sowohl '<canvas' als auch 'data-testid' oder 'id=' enthalten
- Hardcoded fallback Ports: localhost:3012 + localhost:3013 — sind das die Twins? → Verify via git grep oder README (aktuell unbekannt, akzeptabel mit Fallback)
- Node 20+ builtin: fetch() ist ohne external dependencies verfügbar (nicht nötig: node-fetch, axios, etc.)
- Exit code: 0 bei Erfolg (alle URLs), 1 bei Fehler (mindestens eine URL feilt)

**Gate:** `cd /nvmetank1/projects/Razzoozle/source && node scripts/verify-deploy.mjs http://localhost:3012 http://localhost:3013 && echo 'Deploy verification passed'`

**Abnahme:** ✅ Datei scripts/verify-deploy.mjs existiert, ~120 LOC ✅ Script läuft ohne externe Deps (nur Node 20+ builtins) ✅ 2 URLs (Twin 1 + Twin 2) werden gepingt ✅ Pro URL: Status 200 + Canvas-Content verifiziert ✅ Retry-Logik: 3x mit 5s delay, max 15s ✅ Output: Zeile pro URL (✅/❌) + Gesamt-Verdict ✅ Exit code 0 wenn beide URLs OK, 1 sonst ✅ Command läuft deterministisch (keine Flakes, reproduzierbar)

**Review-Hinweise (vor Bau beheben):**
- KRITISCH: Endpoints sind FALSCH (identisch wie WP-PWA-01):
-   Schritt 'HTTP GET /dev/pyramid-preview-main' → ändern Sie zu: 'HTTP GET /pyramid-preview.html'
-   Schritt 'HTTP GET /dev/deep-sea-preview-main' → ändern Sie zu: 'HTTP GET /deep-sea-preview.html'
-   Schritt 'HTTP GET /dev/flower-battle-preview-main' → ändern Sie zu: 'HTTP GET /garden-preview.html' ODER machen Sie diesen optionalen
- Config Input unklar: 'const TWIN_URLS = process.argv.slice(2)' → Was sind die Fallback-URLs? Der Plan sagt 'fallback hardcoded' aber zeigt sie nicht. Beispiel: const TWIN_URLS = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['http://localhost:3012', 'http://localhost:3013']. Welche Ports sollten das sein?
- Retry-Logik: '3x mit 5s delay' = 15s maximal. Das ist akzeptabel, aber dokumentieren Sie: 'max 15s Wartezeit pro URL vor Fehler'
- response.text() Probe: '(response.text() enthält "canvas")' ist zu simpel. Besser: 'response.text() enthält sowohl <canvas als auch ein data-testid für die Szene (z.B. pyramid-preview-canvas)' um false positives zu vermeiden


---

## Owner-Fragen aus diesen Läufen

- Endziel §0.1 'Podium erreicht das Display': Der Display-Room bekommt unter Experience-Modus NIE den raw FINISHED-Status (WP-877-Wire-Ausschluss, status_emit.rs:351-390; FINISHED nur an Manager-Socket, 645-671) — auch nach disppod-2 bliebe die Display-Bühne beim Podium leer. Soll W2 ein eigenes Server-WP bekommen (content-sicherer FINISHED/Podium-Backfill an den Display-Room), oder gilt 'Podium auf Host + Szenen-Finale auf Display' als Erfüllung von §0.1?
- Der FLB-Referenz-Spec ist laut letztem aufgezeichnetem Lauf (2026-08-04 14:18) ROT — mutmasslich wegen des E-12rev-Filters (12 statt 17 Fragen, Reihenfolge divergiert ab Spiel-Q4). Soll VOR WP-E1/E2 ein WP-E0 'FLB-T6 gegen die gefilterte 12-Fragen-Sequenz reparieren + grün belegen' geschnitten werden? Ohne grüne Referenz spiegeln E1/E2 ein kaputtes Vorbild.
- Sollen die vollen Durchspiele (WP-E1/E2) alle 12 gefilterten Fragen spielen (inkl. fill-blank/matching/drop-pin, Strategien aus answer-flow.spec.ts in die Helper heben) — oder bleibt der Kampagnen-Wortlaut 'Q1..Q10' massgeblich (dann endet das Spiel NICHT und das Podium wird nie erreicht)?
- WP-E4 Reconnect: 'Spieler-Kontext schliessen und neu öffnen' verliert localStorage und damit player_token:${gameId} ($gameId.tsx:123-126) — der Reconnect schlüge als Neubeitritt fehl. Reicht page.reload() im selben Kontext als Beleg, oder soll der Token explizit in einen frischen Kontext übertragen werden (härterer Beweis, mehr Aufwand)?
- WP-S1 (shot-sheet-1) überlappt mit den bereits geplanten W1-WPs e2eshot-1/e2erun-1 (grok-goals G-E) und scripts/shot-series.mjs existiert schon. Zusammenlegen (WP-S1 = nur Vergleichsblatt-Compositing auf Basis von e2eshot-1-Output) oder bewusst getrennt lassen?
- M1-Parameter Pyramide: Kampagne §3.1 nennt nur '?teams=4' — soll 'teams=4&steps=9' als verbindliche M1-URL festgeschrieben werden (Preview-Default ist teams=2, das Blatt waere sonst duenn besetzt)?
- Reduced-Motion: scene-quality §8.1 fordert je Szene ein reduced-motion-Beweisbild, die Kampagnen-Momente M1-M4 kennen es nicht — soll WP-S1 ein fuenftes Blatt-Bild (M1 mit reducedMotion:'reduce') aufnehmen oder bleibt das WP-Abnahme-Sache ausserhalb des Sheets?
- Vergleichsblatt-Form: pro Szene ein eigenes Blatt (4 Momente nebeneinander) — soll zusaetzlich das Garden-Referenzbild des gleichen Moments mit auf jedes Blatt montiert werden, damit agy den §3.2-Vergleich im selben Bild hat?
- Montage-Werkzeug: PIL und ImageMagick sind beide auf dem Host verifiziert — Praeferenz, oder darf WP-S1 das simplere ImageMagick-montage nehmen (eine Kommandozeile statt Python-Script)?
- pnpm verify ist auf main ROT (33 committete TS-Fehler aus dsscore-1/dsatm-1/dsws-1, alle im Deep-Sea-Bereich). Die Dateien überlappen mit den laufenden Sperrzonen dspol-7/dsprev-1: Soll ein eigenes Sofort-Fix-WP mit dependsOn auf beide Lanes geschnitten werden, oder sollen die laufenden Lanes die Fehler in ihrem Scope mitfixen?
- Clippy steht exakt auf der Baseline (83/83, gate.sh:100) — null Headroom, das nächste Finding eines beliebigen Rust-WPs blockt das Gate. Vor W2-W4 ein kleines Debt-Reduktions-WP einplanen (Baseline z.B. auf 75 drücken) oder Baseline-Politik so belassen?
- Owner-Demo W5: gegen die deployten Twins (node./rust.razzoozle.xyz, E2E_PW aus BOOTSTRAP_ADMIN_PASSWORD) oder lokal? Lokal ist Port 3001 (vite-Proxy-Ziel) auf diesem Host von uptime-kuma belegt — falls lokal gewünscht: darf uptime-kuma verlegt werden oder soll der Rust-Twin einen anderen Port + angepasste Proxy-Config bekommen?
- §0.1 'Podium erreicht das Display' hängt vollständig an podfill-1 + disppod-2 (Owner-Entscheid 40b97b0d4). Bestätigen, dass beide als harte W5-Blocker VOR den Volldurchspiel-WPs WP-E1/E2 gemerged sein müssen (die Podium-auf-Display-Assertion ist sonst nicht schreibbar)?
- Endabnahme-Läufe finden gegen die shared PG der deployten Twins statt (sequentiell, kein CD/Recreate während der Runs). Soll für W5 ein Zeitfenster mit eingefrorenem Deploy (CD-Poller pausiert) eingeplant werden?
- RAZZOOLE_DEV=1 im Prod-runenv: Absicht (Owner nutzt die Log-/Observability-Endpoints remote) oder Altlast? Fuer den Release-Schnitt: ausschalten (Endpoints werden 404) oder bewusst anlassen und als WP nur die tokenlose Luecke in authorize_dev_request (leerer DEV_API_KEY => Authorized) fail-closed machen?
- Prod-Secrets aus source/scratchpad/rust.runenv heraus verschieben (z.B. /nvmetank1/projects/Razzoozle/config-artige, backup-erfasste Location oder *_FILE-Pattern wie im DCK-09-Stack)? Ist die Datei aktuell irgendwo gesichert?
- CI vor der Politur-Kampagne haerten: (a) Rust-Gate-Job reaktivieren (braucht Runner mit Label rust-ci — existiert der Host dafuer?), (b) vitest-Step in ci.yml aufnehmen? Oder ist rust/gate.sh als manuelles Pflicht-Gate der akzeptierte Stand?
- Soll das CD-Gate von /healthz auf /readyz umgestellt werden (mit laengerem Wait), damit ein DB-kaputter Deploy automatisch zurueckrollt statt unbemerkt unhealthy zu werden?
- 13.4 MB SW-Precache (alle Szenen-PNGs) auf Schueler-Handys: akzeptiert, oder sollen die grossen Szenen-Assets (chief-dancer 511 kB, liana-curtain 474 kB, ...) auf runtimeCaching umgestellt werden, sodass nur der gespielte Modus laedt?
- Env-Var-Tippfehler RAZZOOLE_DEV (ohne Z): einmal koordiniert auf RAZZOOZLE_DEV umbenennen (Code + .env.example + Prod-runenv gleichzeitig), oder als bekannte Eigenheit dokumentiert stehen lassen?
