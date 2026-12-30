# Items & Power-Ups — Specification Design Document

**Version:** 1.0 (IST-Analyse + Spec-Struktur für Implementierungswellen)
**Adressat:** WP-Orchestrator + Implementierungs-Lanes

---

## 1. Überblick: Item-Systeme in Razzoozle

Razzoozle hat **zwei unabhängige Item-Systeme**:

### 1.1 Pyramiden-Items (Inventory, Skeleton-Phase, Client-ready)

**Status:** Client FERTIG (WP p0-add-items-skeleton), Server IN PROGRESS (WP #1344, Branch `feat/items-server`)

**Spielmechanik:**
- Jeder Spieler startet mit `skip: 1` und `push-down: 1`
- Items können nur während `select_answer`-Phase verwendet werden
- `skip`: Spieler überspringt die aktuelle Frage, keine Auswirkung auf andere Spieler
- `push-down`: Spieler wählt ein gegnerisches Team und sendet es 1 Stufe nach unten (Rückstoss-Mechanik mit Clamp bei Minimum)

**Code-Orte:**
- Datentypen & Descriptor: [`packages/web/src/experiences/shared/items/itemTypes.ts:50-65`](file:///../packages/web/src/experiences/shared/items/itemTypes.ts#L50-L65)
- State-Machine (reine Funktionen): [`packages/web/src/experiences/shared/items/ItemRegistry.ts`](file:///../packages/web/src/experiences/shared/items/ItemRegistry.ts)
- React Store: [`packages/web/src/features/game/items/itemRegistryStore.ts`](file:///../packages/web/src/features/game/items/itemRegistryStore.ts)
- UI (Pyramid HUD): [`packages/web/src/features/game/items/PyramidItemButtons.tsx:1-190`](file:///../packages/web/src/features/game/items/PyramidItemButtons.tsx#L1-L190)
- Icons: `/items/bow.png` (64×64 RGBA, Skip), `/items/slingshot.png` (64×64 RGBA, Push-Down)
- Quelle: [`packages/web/public/items/SOURCE.md`](file:///../packages/web/public/items/SOURCE.md)
- Server (NO-OP heute): [`rust/server/src/socket/items.rs:40-78`](file:///../rust/server/src/socket/items.rs#L40-L78)

---

### 1.2 Blüten-Battle Power-Ups (Server-generiert, kein Player-Inventar)

**Status:** Server-vollständig, Client-Visualisierung FEHLT (keine Animation, Text-Einblendung passt designmässig nicht)

**Spielmechanik:**
- Server dropt Macht-Ups bei Akkumulation von `3` Sonnenpunkte pro Team
- Power-Ups sind Team-weit (nicht pro Spieler), werden aber vom Server emittiert
- Effekte sind PERMANENT bis zum nächsten Drop oder Round-Ende

| Power-Up | ID | Effekt | Ziel | Animation |
| --- | --- | --- | --- | --- |
| Dünger | `fertilizer` | +1 Wachstum sofort | Eigenes Team | ❌ FEHLT |
| Sonnenstrahl | `sunbeam` | +1 zu nächstem Wachstum | Eigenes Team | ❌ FEHLT |
| Regenschirm | `umbrella_shield` | Schützt vor Angriffen (aktuell keine Effekte davon) | Eigenes Team | ❌ FEHLT |
| Saurer Regen | `acid_rain` | −1 von nächstem Wachstum | Gegnerisches Team | ❌ FEHLT |
| Heuschreckenschwarm | `locust_swarm` | Wachstumsstopp diese Runde | Gegnerisches Team | ❌ FEHLT |

**Code-Orte:**
- Types: [`packages/web/src/features/game/components/player/flower-battle.types.ts:15-19`](file:///../packages/web/src/features/game/components/player/flower-battle.types.ts#L15-L19)
- Server-Logik: [`rust/engine/src/flower_battle/powerups/mod.rs:24-30`](file:///../rust/engine/src/flower_battle/powerups/mod.rs#L24-L30)
- Client render-Stub: `scenes/flower-battle/presenter-drop-animation.ts` (existiert noch nicht oder ist minimal)

---

### 1.3 Tiefsee: Keine Items

Tiefsee besitzt **kein Item-System**. State-Struktur [`DeepSeaState`](file:///../packages/common/src/types/game/experience.ts#L168-L171) enthält nur Spieler-Positionen und Fortschritt.

---

## 2. Handy-UX für Items (Ausstehende Features)

**Aktuelle Situation:**
- Items funktionieren auf dem Präsentator-Gerät (Admin-Konsole)
- Spieler-Geräte haben **KEINE** visuelle Rückmeldung oder Bedienung

**Erforderlich für Handy-UI:**

### 2.1 Bestandsanzeige
- **Was:** Zeige für jeden Item-Typ die Anzahl an (z.B. "Skip: 1 / Push-Down: 0")
- **Wo:** Handy-HUD, separat oder integriert in den Frage-Bereich
- **Komponente:** Evtl. neuer Player-Mini-HUD-Block oder Integration in existierende Handy-Frage-UI
- **Länder:** Touch-Ziele min. 44px; Text lesbar auf 375px Breite

### 2.2 Zielauswahl für Push-Down
- **Was:** Spieler muss Ziel-Team wählen BEVOR item genutzt wird
- **Wo:** Modal/Dropdown nach „Push-Down" Tap
- **Constraint:** Spieler kann NICHT sein eigenes Team wählen
- **Feedback:** Visuelle Bestätigung nach Auswahl (Team-Badge/Farbe)

### 2.3 Ablehnung (Server-Response)
- **Was:** Server lehnt Item ab (wenn Server-Check fehlschlägt) → Spieler-Gerät zeigt Fehler
- **Art:** Toast / Inline-Fehler für 3–5s
- **Text-Examples:** "Item nicht verfügbar", "Team konnte nicht geändert werden" (i18n über `t("game:item:rejected")`  etc.)

### 2.4 Visual Polish
- Hover/Focus: Buttons mit `:hover:` und `:focus-visible:` (existiert bereits für Präsentator, muss auf Player übertragen werden)
- Icons: Ebenso wie Skip/Push-Down 64×64 oder optionale Skalierung
- Disablement: Visuell klar (opacity 0.5, cursor not-allowed) wenn Item-Count = 0

---

## 3. Schnittstellen & Datenfluss

### 3.1 Wire-Vertrag (Client → Server)

**Event:** `player:item:apply`

```typescript
{
  "gameId": string,
  "questionIndex": number, // nullbasierte Frage auf dem Bildschirm beim Tippen
  "itemId": "skip" | "push-down",
  "targetTeamId"?: string, // nur für push-down obligatorisch
  "playerToken": string
}
```

**Quelle in Wire-Definition:** [`packages/common/src/types/game/socket.ts:441-446`](file:///../packages/common/src/types/game/socket.ts#L441-L446)

### 3.2 Server-Seite (WP #1344, feat/items-server)

**Anforderungen nach Übergabe §5.4:**

1. **Inventar serverseitig führen**
   - Zustand speichern: welche Items wurden bereits genutzt
   - Bei Ablehnung: Inventar NICHT decrementieren (Rückstoss = Rollback)

2. **Push-Down Mechanik**
   - Zielteam-Validierung: Team existiert, ist verschieden vom Sender
   - Rückstoss anwenden: Senke Team 1 Stufe (aber nicht unter Minimum)
   - Clamp: `max(0, current_step - 1)` ; bei Minimum (0) = NO-OP

3. **Skip Mechanik**
   - Spieler Skip anmelden
   - Nächste Frage überspringen (wie wenn timeout → auto-continue)

4. **Ablehnung**
   - Gründe: Inventar leer, Phase falsch, andere Frage offen als beim Tippen (`questionIndex`), Team-Validierung, anderer Server-Fehler
   - An Client zurück: neuer WireEvent (z.B. `item:rejected` + Grund) ODER bestehender Error-Kanal
   - Inventar unverändert

5. **Player-Token Prüfung**
   - `player_token` aus Request validieren (existiert, gehört zu gameId)

**Code-Ort heute:** [`rust/server/src/socket/items.rs:40-78`](file:///../rust/server/src/socket/items.rs#L40-L78)
- Aktuell: `fn items_apply_skip(…)` + `items_apply_push_down(…)` stubs (loggen und verwerfen, "NO-OP")

---

### 3.3 Client → UI (Store → Components)

**Flow:**

```
PyramidItemButtons.tsx
  → reads: phase, useItemRegistryStore().countFor(gameId, playerId, itemId)
  → on tap: useSocket().emit("player:item:apply", { itemId, targetTeamId? })
           + useItemRegistryStore().consume(…) [optimistic update]
  → if consume fails (return consumeOk=false): re-enable button, don't emit
  → if emit succeeds: inventory already down, done
```

**Blüten-Battle Power-Ups:**
- Server emittiert via `flower_battle:power_up_applied` (oder existierender Channel)
- Client reagiert in Presenter-Scene (Animationen FEHLEN)
- Kein Client-Inventar, keine Player-Buttons

---

## 4. Asset-Pipeline & Quellen

### 4.1 Icons (existiert)

| Item | Quelle | Datei | Format | Größe |
| --- | --- | --- | --- | --- |
| Skip (Bogen) | Z-Image lokal | `/items/bow.png` | RGBA PNG | 64×64 |
| Push-Down (Schleuder) | Z-Image lokal | `/items/slingshot.png` | RGBA PNG | 64×64 |

**Herkunft dokumentiert in:** [`packages/web/public/items/SOURCE.md`](file:///../packages/web/public/items/SOURCE.md)

### 4.2 Power-Up-Sprites (FEHLT — Animation)

Für Blüten-Battle Power-Ups brauchen wir visuell unterscheidbare, animierbare Sprites:

| Power-Up | Konzept | Größe | BG | Notizen |
| --- | --- | --- | --- | --- |
| Dünger | Pflanzendünger/Blattgold | 64×64 | freigestellt | grüne Töne |
| Sonnenstrahl | Lichtstrahl durchs Blätter-Dach | 64×64 | freigestellt | gelb-orange |
| Regenschirm | Schirm über grüner Pflanze | 64×64 | freigestellt | blau/grün |
| Saurer Regen | Dunkle Wolke mit Tropfen | 64×64 | freigestellt | grau/violett-braun |
| Heuschreckenschwarm | Schwarm silhouettiert | 64×64 | freigestellt | braun/grau |

**Erzeugungsweg:** ComfyUI (Z-Image-Pipeline lokal, siehe Konni-Muster), nachgeprüft gegen Flower-Battle-Palette (Koralle, Blatt, Erden), Herkunft in SOURCE.md

---

## 5. Lücken-Inventar (Was fehlt)

| Kategorie | Bestand | Aktion |
| --- | --- | --- |
| **Pyramiden-Items** | | |
| - Client-UI (Buttons, Icons) | ✅ FERTIG | — |
| - Server-Logik | 🔨 WIP (WP #1344) | Abwarten + Review |
| - Handy-Bestandsanzeige | ❌ FEHLT | WP: Handy-Inventar-Display |
| - Handy-Zielauswahl (push-down) | ❌ FEHLT | WP: Handy-Team-Picker |
| - Server-Ablehnung an Client | ⚠️ UNKLAR | Contract festlegen (WP1) |
| **Blüten-Battle Power-Ups** | | |
| - Server-Logik | ✅ FERTIG | — |
| - Client-Präsentation (Animator) | ❌ FEHLT | WP: Power-Up-Animationen |
| - Text-Einblendung (UI) | ❌ FEHLT | WP: Power-Up-Textoverlay |
| - Spieler-Handy-Feedback | ❌ FEHLT | (Priorität niedrig: Power-Ups sind Team-Effekte) |
| **Allgemein** | | |
| - Tiefsee-Items | N/A | (aktuell nicht vorgesehen) |

---

## 6. Abhängigkeiten & Wave-Plan

### 6.1 Abhängigkeitsbaum

```
WAVE 0: WP #1344 (feat/items-server, Server-Logik)
  ↓ (server muss komplett bevor handy-ui testen kann)
WAVE 1: Server-Validierung & Ablehnung (Contract festlegen)
  ↓
WAVE 2: Handy-Item-UI (parallel: Animationen + Buttons)
  ├─ WP: Handy-Bestandsanzeige (skip, push-down count)
  ├─ WP: Handy-Team-Picker (push-down target)
  ├─ WP: Handy-Fehler-Toast (Ablehnung)
  └─ WP: Power-Up-Sprite-Assets (5 Sprites via ComfyUI)
WAVE 3: Blüten-Battle Power-Up Rendering
  ├─ WP: Power-Up-Animationen (Drop → Aufstieg/Effekt)
  └─ WP: Power-Up-Text-Overlay (i18n, Position)
```

### 6.2 Parallele Lanes (innerhalb einer Wave)

- **Wave 1 (Server-Contract):** 1 Lane (orchestrator schreibt, dann Peer-Review)
- **Wave 2 (Handy + Assets):** 2–3 Lanes parallel
  - Lane A: Handy-Bestandsanzeige + Team-Picker (UI/React)
  - Lane B: Fehler-Toast + Accessibilty (UX)
  - Lane C: Sprite-Assets (ComfyUI-Run + SOURCE.md + Integration)
- **Wave 3 (Power-Ups):** 2 Lanes parallel
  - Lane A: Animationen (Pixijs Ticker/Tweens)
  - Lane B: Text-Overlay (DOM/Tailwind)

---

## 7. EARS-Anforderungen (Pro Item-Typ)

### 7.1 Pyramiden-Items: Skip

```
GIVEN a player in select_answer phase with skip count ≥ 1
WHEN the player taps the Skip button
THEN the server receives player:item:apply { itemId: "skip", targetTeamId: null }
  AND the client optimistically decrements skip count to 0
  AND the server marks the player as skip-answering
  AND the next question is skipped for this player only
  AND all other players continue normally
```

### 7.2 Pyramiden-Items: Push-Down

```
GIVEN a player in select_answer phase with push-down count ≥ 1
WHEN the player taps the Push-Down button and selects a target team T (not their own)
THEN the server receives player:item:apply { itemId: "push-down", targetTeamId: T }
  AND the client optimistically decrements push-down count to 0
  AND the server validates: T exists, T ≠ player.teamId
  AND the server applies: rank_step_delta = max(0, current_step - 1)
  AND the display updates to show T's new rank immediately (rank re-sort)
  AND if server rejects (validation fails): client receives item:rejected event
    AND local inventory is restored (push-down count ← 1)
    AND a toast shows "Team konnte nicht geändert werden" (i18n)
```

### 7.3 Blüten-Battle: Power-Up-Drop (Server-to-Presenter)

```
GIVEN a team has accumulated 3 sun-points during grow phase
WHEN the server emits flower_battle:power_up_applied { powerUpId: X, teamId: T, timestamp }
THEN the Presenter-Scene receives the event
  AND a 64×64 sprite of power-up X appears at the team banner T
  AND the sprite animates: fade-in → scale-up → glow (0.5s)
  AND the sprite remains visible until next grow phase (or clear)
  AND optional: a text-label appears below (team name + power-up name, i18n)
```

---

## 8. Design-Referenzen (Tokens, Layout)

### 8.1 Pyramiden-UI (Buttons)

**Quelle:** [`PyramidItemButtons.tsx:76-90`](file:///../packages/web/src/features/game/items/PyramidItemButtons.tsx#L76-L90)

```tsx
"inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
"border-[var(--border-hairline)] bg-surface text-ink"
"hover:bg-surface-3"
"focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
```

- **Token:** `--border-hairline`, `--color-surface`, `--color-ink`, `--color-primary`
- **Handy-Variant:** identisch, aber möglicherweise größere Padding (`px-4 py-2` statt `px-3 py-1`)

### 8.2 Power-Up-Animation (Platzhalter)

- Keine existierenden Animationen → `scenes/flower-battle/` unter Tweets (Pixi.js Ticker-Patterns) studieren
- Text-Overlay: CSS auf `--game-fg` oder `text-game-fg` (siehe Finale-Designs)

---

## 9. Offene Entscheidungen (Owner-Rückfragen)

1. **Server-Ablehnung Kanal:** Neuer `item:rejected` Wire-Event oder existierender Error-Kanal erweitern?
   - **Priorität:** MUSS vor Wave 2 geklärt sein
   
2. **Handy-Item-Platzierung:** Separate HUD-Box oder integriert in Frage-Panel?
   - **Priorität:** Design-Decision vor Wave 2

3. **Power-Up Text-Label:** Permanent, kurz, oder nur on-drop?
   - **Priorität:** Design vor Wave 3

---

## 10. Testing-Gates pro WP

Jede WP braucht:
1. **Unit-Tests:** ItemRegistry.ts, consumeItem-Logik, inventoryKey Roundtrip
2. **Component-Tests (Vitest):** Button-Render, disabled state, click emit
3. **Sicht-Nachweis:** Handy in Browser (375px) oder Playwright screenshot mit Motiv-Zoom
4. **Server-Gate:** Rust `items.rs` compile + Server-Tests (Fehlerfall, Happy-Path)
5. **E2E-Optionen:** Flower-battle.spec.ts erweitern mit Item-Anwendung (wenn server live)

---

## 11. Referenzen & Related Specs

- **Finale-Wire-Contract:** `docs/design/finale-wire-contract.md` (Terminal-View, nicht item-bezogen)
- **Flower-Battle-Asset-Inventory:** `docs/design/flower-battle-asset-inventory.md`
- [Pyramiden-Client-Vertrag](../../design/pyramid-wps/contracts/client-contract.md)

---

**Nächste Aktion:** Orchestrator nimmt diese Spec, schreibt WP-Zuschnitte (Wave 0–3) und vergibt Lanes.
