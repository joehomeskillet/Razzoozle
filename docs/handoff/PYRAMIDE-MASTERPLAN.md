# Pyramide — Masterplan (geprüft)

Stand 2026-08-13 mittags · Autor: Fable-Prüf-Fork (Owner-Auftrag: Plan auf Herz
und Nieren prüfen) · Eingangs-Artefakte: agy-Brainstorm, 2 Sonnet-SDDs
(`wp-briefs-r2/pyr-item-usable-client.md`, `pyr-item-collect-animation.md`) —
jede übernommene Behauptung wurde gegen den Code verifiziert; Korrekturen an den
Artefakten sind in §1/§4 vermerkt.

## 1. IST-Zustand (verifiziert, mit Ankern)

**Architektur:** Die Pyramide hat KEIN eigenes Engine-Modul (rust/engine kennt
nur `flower_battle/`); ihre Mechanik lebt server-seitig:
- Step-Projektion inkl. Item-Wirkung: `rust/server/src/socket/manager/game_flow/pyramid_display.rs:87-94`
  (`step -= push_down_steps`) — das Pyramid-Äquivalent zu `apply_question_growth`.
- Autoritativer Item-Verbrauch: `rust/server/src/socket/items.rs:37-227`
  (`player:item:apply`; Skip = Instant-Wait, PushDown VERLANGT `targetTeamId`,
  sonst `InvalidTarget`-Deny; accept/deny-Logs vorhanden).
- Sofort-Re-Projektion an den Beamer: `status_emit.rs:362-376`
  (`emit_pyramid_item_update`, nur Phase SelectAnswer, nur an `display:{game_id}`).
- Wire-Payload: `PyramidPayload { team_steps, step_count, background,
  is_final_stretch }` (protocol/experience.rs:741-747). KEINE Items im Payload —
  der Server kennt keine Pickup-Positionen.
- Inventar: server-seitig `PlayerItemInventory{skip:1, push_down:1}`
  (game.rs:23-59, geseedet, nie erhöht); client-seitig gespiegelt in
  `features/game/items/itemRegistryStore.ts` (+ `PyramidItemButtons.tsx`,
  emittiert `EVENTS.PLAYER.ITEM_APPLY`, SEC-01-Token-Gate).
- V3-Vorrat: `PendingItemVote`/`PendingItemVoteStatus` (experience.rs:656-698,
  golden-serde-Tests :1379ff) — Team-Vote-Contract EXISTIERT, wird aber von
  KEINER Server-Zeile benutzt (grep leer). Bewusster Wave-0-Freeze ohne Wave 1+.

**Display-Pickups (rein dekorativ):** `pyramid-pickups.controller.ts` (330 LOC)
rendert 3 Pickups auf Steps 2/5/8 mit fertiger Collect-Pop-Animation
(1.0→1.4 + Fade, 300ms), gemountet in `PyramidScene.ts:355-360` auf
`layers.particles`. Der Collect emittiert NICHTS (TODO :275, bewusst R23).

**Drei verifizierte Bugs, warum die Collect-Animation praktisch nie feuert**
(Fund des collect-SDD, von mir nachgeprüft):
1. Koordinaten-Mismatch: Pickups werden IMMER flach platziert
   (`laneXForTeamSlot`/`terraceYForStep`, :183-240), die Kollision vergleicht
   aber backdrop-bewusste Climber-Koordinaten (:257-263) — im Produktions-
   Normalfall (`useBackdropStepMath=true`, PyramidScene.ts:247-249) zwei
   verschiedene Koordinatensysteme.
2. 4er-Hardcode: `laneXForTeamSlot(i % 4, 4)` (:204) statt echter Teamzahl —
   bei 2/3 Teams liegt jedes Pickup >40px (`COLLECTION_PROXIMITY_PX=34`)
   neben jeder Lane; Kollision geometrisch unerreichbar.
3. NaN-Race: erster Ticker-Tick kann vor der ersten Snapshot laufen
   (`teamStates=[]` → Modulo 0 → NaN-Positionen, permanent).

**Spielbarkeit — die zwei echten Lücken** (Fund des usable-client-SDD,
nachgeprüft; korrigiert agy-Brainstorm #2):
1. TOTER MOUNT: `PyramidItemButtons` ist in `PyramidDisplay.tsx:40,265`
   (Kiosk/Beamer — dort gibt es kein `player.id`) gemountet, NICHT in der
   Spieler-Route `pages/party/$gameId.tsx` (importiert die Komponente nicht).
   Spieler sehen die Buttons nie.
2. KEIN targetTeamId: `handleApply` (PyramidItemButtons.tsx:151-169) sammelt
   nie ein Ziel-Team → PushDown wird server-seitig IMMER abgelehnt
   (items.rs:102-115). Zusätzlich: Deny erreicht den Spieler nie
   (`emit_pyramid_item_update` geht nur an den Display-Room) — der
   optimistische Inventar-Decrement bleibt hängen.

**HUD-Doppelstruktur (Vorsicht bei HUD-WPs):** Es existieren React-HUD
(`PyramidPresenterHud.tsx`, trägt u.a. deriveHotStreakTeamIds + seit heute die
finalStretch-Badges) UND Pixi-HUD (`_core/presenter-hud.ts`-Factory, seit
WP-1380). Vor jedem HUD-WP klären, welche Schicht den Ziel-Aspekt rendert.

## 2. Owner-Meldungen — Status

| Meldung | Stand |
|---|---|
| Fullscreen füllt nicht | Fix deployt (display-stage-Klasse entfernt, 49c4a36b9); Beamer-Bestätigung offen |
| Hüpfende Punkte (3× gemeldet) | Stufe 1 erledigt: Gras-Büschel + pyr-fg-v2 entfernt (3a52d13ad). Stufe 2 IN ARBEIT (WP pyr-remove-dots): Insekten-Controller + Dust/Motes werden abgeklemmt (PyramidAtmosphereController.ts:566 insects, ground-controller dust). FALLS danach weiter etwas hüpft: Alternativ-Hypothese aus agy-Brainstorm prüfen — HUD-Delta-Anzeige ohne Easing bzw. climberReaction-Wobble (unverifiziert) |
| Farbige Punkte | = Dust/Motes, in pyr-remove-dots enthalten; Pickup-Fallback-Kreise (Jade) sind eine zweite mögliche Quelle — wenn Textur-Load scheitert, bleiben Jade-Kreise stehen (pickups-controller :102-152). Wird durch W-C-R4-Labels diagnostizierbar |
| Item-Einsammel-Animation | Animation EXISTIERT, feuert wegen der 3 Bugs (§1) nie → Welle C |
| Items im Spieler-Client spielbar | Server fertig; Client-Mount tot + PushDown ohne Ziel → Welle B |
| Team-Fortschritts-Anzeige | IN ARBEIT (WP pyr-progress-hud, Pixi-HUD-Factory analog DeepSea rank+score+progress) |

## 3. Massnahmen-Katalog in Wellen

Gates-Standard für alle Web-WPs: `tsc --noEmit --incremental false`
(packages/web) + vitest NUR auf betroffene Dateien (Volllauf macht der
Orchestrator pro Merge-Batch) + `pnpm tokens:validate` vom REPO-ROOT bei
UI-Klassen. Rust-WPs: `bash rust/gate.sh` GO, Clippy-Baseline exakt 83.
R36 für alles Visuelle: Pixi-Baum-Dump/Unit-Boundary, kein Voll-Canvas-Diff;
Pyramid-Preview braucht Warm-up-Puffer.

### Welle A — läuft bereits (Sichtbarkeit)
- A1 pyr-remove-dots (grok): Insekten + Dust weg, Vögel bleiben. Beweis: Baum-Dump 0 sichtbare insect/dust-Nodes + Screenshot.
- A2 pyr-progress-hud (cursor): Fortschritt je Team im Pixi-HUD (stepsClimbed/step_count als Balken).

### Welle B — Items spielbar (aus usable-client-SDD, geprüft; NUR Client)
Reihenfolge: B0 → B1–B4 parallel (dateidisjunkt) → B5.
- B0 Mount-Contract-Doku (codex, S): docs-Abschnitt — Mount-Ort $gameId.tsx,
  Phase-Gate aus `status.name===SELECT_ANSWER` (die Spieler-Route hat KEIN
  game:experience — sie hängt nicht im display-Room!), Kandidaten-Quelle TEAMS.
- B1 Mount auf Spieler-Route (grok, S): Import + JSX neben PyramidPlayerStatus
  ($gameId.tsx:367-374-Block). ACHTUNG Hotspot: Datei wurde heute mehrfach
  geändert (lazy/Suspense-Umbau, PlayerFinalResults) — vom AKTUELLEN main
  branchen. Akzeptanz: Buttons sichtbar bei PyramidClimb+SELECT_ANSWER,
  disabled sonst; R36-Screenshots 375/390/440px.
- B2 Toten Kiosk-Mount entfernen (free, S): PyramidDisplay.tsx:40,265.
- B3 PushDown-Target-Picker (cursor, M): neue schlanke Komponente, reused
  `TargetTeamChips` aus TargetTeamVote (Import, kein Fork), kein Countdown
  (Instant-Apply). Kandidaten = Teams ohne eigenes.
- B4 Buttons→Picker-Verdrahtung + Toast (minimax, S-M): requiresTarget öffnet
  Picker; erst onSelect → consume + emit mit targetTeamId; Erfolgs-Toast
  (react-hot-toast-Muster aus $gameId.tsx).
- B5 Tests (free/grok, S): Picker-Tests, Buttons-Target-Flow, Mount-Präsenz
  Spieler-Route + Absenz Kiosk. R30: bestehende 7 Buttons-Tests bleiben.

### Welle C — Collect-Animation real machen (aus collect-SDD, geprüft)
Phase 1 (dekorativ, aber SICHTBAR — kein Server-Diff):
- C1 Geometrie-Fix (grok, M): initializeSlots backdrop-bewusst (gleiche Zweige
  wie PyramidScene.ts:528-542), echte teamStates.length statt 4er-Hardcode,
  Init erst bei nicht-leerer Snapshot (NaN-Race). EARS R1-R3 des SDD.
- C2 R36-Labels + Testhärtung (free, S): `.label` je Pickup-Sprite
  (pickup-icon-{itemId}-{slot}, Muster PowerupEffectController), schwache
  toBeDefined-Tests durch echte Zustands-Assertions ersetzen (EARS R4-R5).
- C3 Sichtnachweis (Orchestrator): Preview-Serie — Climber über Step 2/5/8
  führen, Pop-Animation im Baum-Dump + Crop.

### Welle D — Feedback-Parität zu Blüten-Battle
- D1 PushDown-Ack (codex, S, Rust+Client): additives Ack/Deny-Event an den
  auslösenden Socket (heute: Deny verpufft, Decrement hängt — §1). Owner-
  Entscheid 2 unten; Empfehlung JA.
- D2 Item-SFX (codex, S): 2 Slots (itemSkip, itemPushDown) im dep-freien
  Generator (generate-flower-sfx.mjs-Muster) + Trigger am Apply-Accept.
- D3 Apply-Effekt am Beamer (grok, M): PushDown-Impact sichtbar machen
  (kurzer Knockback-Flash am getroffenen Team; gepoolt, Edge-Trigger,
  R36-Baum-Dump). Vorbild GardenPowerupEffectController.
- D4 Sammel-/Apply-Toast beim Spieler (in B4 enthalten; Collect-Toast erst
  mit Phase-2-Grant sinnvoll).
- D5 Finale-Celebrate-Ausbau (grok, L): climberCelebrationEffect existiert,
  wird nur bei rank==1 benutzt — volle Celebrate-Szene. NACH D1-D3.

### Welle E — bewusst zurückgestellt (nicht dispatchen)
- Team-Vote für Items (PendingItemVote-Wave 1+): Contract liegt bereit,
  Individual-Apply genügt vorerst (Owner-Entscheid 4).
- Collect-Grant (Sammeln erhöht Inventar): NEUE Server-Mechanik — Payload
  bräuchte Pickup-Positionen, Grant-Event, Respawn-Logik (Brainstorm #14).
  Owner-Entscheid 1.
- Neue Item-Typen Shield/Boost (Vorschlag aus SDD; R23-Breaking): Entscheid 3.
- Preview-Teamnamen-i18n, Pose-Varianz, Backdrop-Perf (Brainstorm C 11-13): P3.

## 4. Risiken-Register

| Risiko | Gegenmassnahme |
|---|---|
| $gameId.tsx-Hotspot (heute 3× geändert: lazy, FinalResults, Tests) | B1/B4 vom aktuellen main; Merge seriell; voller vitest im Batch |
| HUD-Doppelstruktur React vs Pixi (§1) | Vor jedem HUD-WP rendernde Schicht per Baum-Dump verifizieren |
| Pickup-Fallback-Jade-Kreise könnten die «farbigen Punkte» sein | Nach A1 erneut Owner-Blick; C2-Labels machen es diagnostizierbar |
| agy-Brainstorm-Anker teils unverifiziert (#3 grüne Wolken-Token, #5 HUD-Delta, climberSlots.ts existiert nicht als genannter Ort) | Nur SDD-verifizierte Anker dispatchen; agy-Hypothesen erst nach A1-Ergebnis prüfen |
| R30: schwache pickup-Tests | C2 ersetzt Assertions, löscht keine Tests |
| R32: Beamer sieht alten Stand | Nach jedem Wellen-Push Entry-Hash-Poller |
| PushDown-Deny unsichtbar → Schüler-Frust | D1 priorisieren (direkt nach B) |
| Preview-Warm-up ~13-15s (R36) | Sonden mit ≥16s-Fenster |

## 5. Owner-Entscheide (mit Empfehlung)

1. **Collect-Grant (Phase 2):** Sollen eingesammelte Items das Inventar
   ERHÖHEN (echte Server-Mechanik: Positionen im Payload, Grant-Event,
   Respawn — Aufwand L)? Empfehlung: JETZT NEIN — erst Welle C (Animation
   sichtbar, Aufwand M), Grant als eigenes Vorhaben danach.
2. **PushDown-Ack-Event (D1):** Neues additives Ack/Deny an den Spieler?
   Empfehlung: JA (S; behebt hängenden Inventar-Decrement).
3. **Neue Item-Typen Shield/Boost:** Empfehlung: NACH B+C+D, als eigene
   Welle mit Wire-Contract-Freeze (R23).
4. **Team-Vote für Items** (PendingItemVote aktivieren) statt Individual-
   Apply? Empfehlung: NEIN vorerst — Individual ist live-fähig, Vote-Contract
   bleibt eingefroren für später.
5. **Finale-Celebrate (D5, Aufwand L):** Jetzt einplanen oder nach der
   nächsten Beamer-Session entscheiden? Empfehlung: nach Beamer-Session.

## 6. Non-Goals (explizit)

- Kein Engine-Modul-Neubau für die Pyramide (Server-seitige Mechanik reicht
  für B/C/D).
- Keine neuen npm/cargo-Dependencies; keine Vendor-Assets (Kletterer sind
  prozedural — #1272/#1273 WONTFIX bleibt).
- Kein Umbau der bestehenden HotStreak-/Squash&Stretch-Logik (heutige
  Rückweisungs-Historie).
- PyramidConfidenceSelector-Mount (ebenfalls tot, Fussnote im SDD) ist ein
  SEPARATES Ticket — nicht in Welle B hineinziehen.
- Kein Voll-Canvas-Pixeldiff als Beweis (R36).
