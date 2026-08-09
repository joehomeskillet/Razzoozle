# Item-Mechanic Work Packages — Orchestrator Brief

**Adressat:** Orchestrator zur Verteilung an Lanes
**Basis-Spec:** `docs/design/items-mechanic-sdd.md` (Vollständigkeit prüfen vor WP-Vergabe)

---

## WP-Struktur: 4 Wellen (Wave 0–3)

```
WAVE 0: WP #1344 (feat/items-server) — DEPENDENCY
WAVE 1: Server-Ablehnung Contract
WAVE 2: Handy-Item-UI (3 parallele WPs)
WAVE 3: Power-Up Rendering (2 parallele WPs)
```

---

## WAVE 0: Server-Item-Logik (WP #1344, bereits delegiert)

**Status:** IN PROGRESS (Branch: `feat/items-server`)

**Checkpoints für Abnahme:**
- [ ] `rust/server/src/socket/items.rs`: `items_apply_skip` & `items_apply_push_down` implementieren (kein NO-OP)
- [ ] Server-Tests: Happy-Path (item anwenden) + Fehlerfall (Inventar leer, Ziel ungültig)
- [ ] `player_token` Validierung vor Verarbeitung
- [ ] Inventar nach Erfolg dekrementieren, bei Fehler unverändert
- [ ] `bash rust/gate.sh` grün
- [ ] Diff: `rust/server/src/socket/items.rs` + `rust/engine/src/` (Pyramiden-Step-Logik)

**Übergabe an Orchestrator:** `git show feat/items-server` + Server-Gates-Output

---

## WAVE 1: Server-Ablehnung Contract (Orchestrator, 1 WP)

### WP-ID: items-server-contract

**Umfang:** ~20–30 Zeilen neuer Wire-Event oder Error-Response

**Ziel:** 
Definiere, wie Server eine Item-Anwendung ablehnt und diese Nachricht zum Client transportiert wird.

**Aktueller Stand:**
- Server hat NO-OP Handling; Client erwartet Erfolg oder schweigt
- Bei Fehler: Inventar im Client falsch (optimistic update nicht rollback)

**Anforderung:**
1. **Wire-Event definieren** oder bestehendes Error-Envelope erweitern
   - Neue Event: `player:item:rejected { itemId, reason: "out_of_stock" | "invalid_target" | "invalid_phase" | "server_error" }`
   - ODER: Bestehendes Error-Kanal (z.B. `error { code, message }`)
   
2. **Client-Handler schreiben**
   - Empfängt Ablehnung → Inventar-Rollback (restore count: consumeItem → restore)
   - Toast zeigen (i18n: `game:item:rejected:<reason>`)

3. **Vertrag dokumentieren**
   - `docs/design/items-server-contract.md`: Wire-Format, Rollback-Logik, Beispiel-Payloads

**Zielgröße:** 30 Zeilen Code (Wire-Def + Client-Handler), 20 Zeilen Doku

**Abnahmekriterien:**
- [ ] Wire-Event in `packages/common/src/types/game/socket.ts` definiert
- [ ] Client-Handler in `PyramidItemButtons.tsx` oder Socket-Context
- [ ] Tests: Ablehnung empfangen → Inventar corrected, Toast shown
- [ ] Doku-Datei mit Beispiel-Payloads
- [ ] Übergabe für Wave 2: Kanal bestätigt, Client ready

**Dependencies:** WP #1344 Server-Seite muss emit implementieren

---

## WAVE 2: Handy-Item-UI (3 parallele WPs)

### WP-2A: Handy-Inventar-Anzeige

**Umfang:** ~80–120 Zeilen Code (Component + Tests)

**Ziel:**
Handy-Spieler sehen Skip & Push-Down Zähler mit Spieltext.

**Berührte Dateien:**
- Neue: `packages/web/src/features/game/player/PlayerItemsDisplay.tsx` (new component)
- Neue: `packages/web/src/features/game/player/__tests__/PlayerItemsDisplay.test.tsx`
- Modified: `packages/web/src/features/game/player/HudLayout.tsx` oder `PlayerHud.tsx` (mount component)

**Anforderungen (EARS):**
```
GIVEN a player on Pyramid with inventory { skip: 1, push-down: 0 }
WHEN the game enters select_answer phase
THEN the Handy HUD displays:
  - "Skip: 1" in readable text (min 16px, mobile-friendly)
  - "Push-Down: 0" (visually disabled or grayed)
WHEN skip count → 0 (after use)
THEN display updates to "Skip: 0" (disabled state)
```

**Design-Constraints:**
- Component Generator: `pnpm g:player PlayerItemsDisplay`
- CSS: Mapped tokens only (`text-ink`, `bg-surface`, no hex)
- Layout: 44px touch targets minimum
- Viewport: 375px mobile-first, tested via `pnpm tokens:neural`

**Abnahmekriterien:**
- [ ] Component renders count via `useItemRegistryStore().countFor(…)`
- [ ] Disabled state when count = 0 (opacity 0.5, cursor not-allowed)
- [ ] Touch targets ≥ 44px
- [ ] Tokens: no hex, no arbitrary classes (pass `pnpm tokens:validate`)
- [ ] Vitest: 100% coverage (render, enable/disable, count updates)
- [ ] Sicht-Nachweis: Screenshot aus laufender App (Player-HUD sichtbar)
- [ ] git diff: ≤120 Zeilen

**Eskalation:** Wenn Touch-Target oder Viewport-Breite unklar → Owner fragen vor Start

---

### WP-2B: Handy-Team-Picker (Push-Down Zielauswahl)

**Umfang:** ~120–180 Zeilen Code (Modal + Team-List + Tests)

**Ziel:**
Spieler können Push-Down Zielteam wählen, ohne eigenes Team zu wählen (Constraint).

**Berührte Dateien:**
- Neue: `packages/web/src/features/game/player/ItemTargetModal.tsx` (modal component)
- Neue: `packages/web/src/features/game/player/__tests__/ItemTargetModal.test.tsx`
- Modified: `packages/web/src/features/game/player/PlayerItemsDisplay.tsx` (trigger modal)

**Anforderungen (EARS):**
```
GIVEN a player on Pyramid taps "Push-Down" button (count > 0)
WHEN the ItemTargetModal opens
THEN the modal displays all teams (except player's own team, dimmed or hidden)
  AND each team is a large tap-target (≥ 44px)
  AND player's own team shows disabled indicator
WHEN the player taps a valid target team T
THEN the modal closes and player:item:apply emitted with { itemId: "push-down", targetTeamId: T }
WHEN the player taps Cancel or backdrop
THEN the modal closes, nothing emitted, button stays enabled
```

**Design-Constraints:**
- Modal: Overlay at z-index above game (use existing modal patterns from quiz-UI)
- Team-Display: TeamBadge + TeamName (use existing Team-components)
- Keyboard: ESC closes, Tab cycles
- Touch: no scroll-bounce, safe area on mobile

**Abnahmekriterien:**
- [ ] Modal opens on Push-Down button tap
- [ ] Own team hidden/disabled (no tap possible)
- [ ] Valid teams are ≥44px tap targets
- [ ] Vitest: open → select → emit, open → cancel → close
- [ ] Tokens validation pass
- [ ] Sicht-Nachweis: Modal open mit 3+ Teams sichtbar
- [ ] git diff: ≤180 Zeilen

---

### WP-2C: Ablehnung-Toast & Handy-Icon-Assets

**Umfang:** ~60 Zeilen (Toast handler) + 30–60 min (ComfyUI Assets)

**Ziel:**
Client zeigt Toast bei Server-Ablehnung; Asset-Files für Icons verfügbar.

**Berührte Dateien:**
- Modified: `PyramidItemButtons.tsx` oder Socket-Context (add rejection listener)
- Neue: Toast-Component (hook in bestehenden Toast-Stack oder library)
- Neue: `/items/bow.png`, `/items/slingshot.png` (wenn noch nicht vorhanden)
- Modified: `packages/web/public/items/SOURCE.md` (Herkunft dokumentieren)

**Anforderungen:**
```
GIVEN server emits player:item:rejected { itemId: "skip", reason: "server_error" }
THEN a Toast appears for 4–5s with text "Item nicht verfügbar" (i18n)
THEN the client's local inventory is restored (optimistic rollback)
```

**Asset-Anforderungen:**
- Skip Icon: Bogen, 64×64 RGBA PNG, freigestellt
- Push-Down Icon: Schleuder, 64×64 RGBA PNG, freigestellt
- Erzeugt via ComfyUI (Z-Image) oder lokale Graphics
- SOURCE.md: Prompt + Seed + Model pro Asset

**Abnahmekriterien:**
- [ ] Toast listener registered in Socket/Context
- [ ] Toast appears with correct text (no "undefined" or generic error)
- [ ] Inventar restored on rejection (test via store selector)
- [ ] Toast auto-dismiss after 4–5s or manual close button
- [ ] Icons uploaded & served from `/items/` (404 check)
- [ ] SOURCE.md documents: prompt, source model, date
- [ ] Vitest: rejection handler, inventory rollback
- [ ] git diff (code): ≤60 Zeilen

**Dependencies:** WP 1 (Contract) must be complete so handler knows the event shape

---

## WAVE 3: Power-Up Rendering (2 parallel WPs)

### WP-3A: Power-Up Animation (Presenter Scene)

**Umfang:** ~150–200 Zeilen Code (Animator + Ticker integration)

**Ziel:**
Blüten-Battle Presenter zeigt Power-Up-Drop mit Animation (fade-in → scale → glow).

**Berührte Dateien:**
- Neue: `packages/web/src/scenes/flower-battle/power-up-animator.ts` (pure animation logic)
- Modified: `packages/web/src/scenes/flower-battle/presenter.ts` (mount animator)
- Neue Tests: `__tests__/power-up-animator.test.ts`

**Anforderungen (EARS):**
```
GIVEN server emits flower_battle:power_up_applied { powerUpId: "sunbeam", teamId: "team_a", timestamp }
WHEN the Presenter-Scene's Pixi stage is active
THEN a 64×64 sprite of sunbeam appears at team_a's banner position
  AND animates: opacity 0 → 1 (0.3s), scale 0.8 → 1.0 (0.3s), glow pulse (0.2s)
  AND stays visible until next grow phase or clear event
  AND stacks if multiple power-ups drop to same team (grid or overlap)
```

**Design-Patterns:**
- Use existing Pixi.Ticker pattern from `pyramid-ground.controller.ts` or `pyramid-birds.controller.ts`
- Tween library: check if `gsap` or hand-rolled deltas; follow existing pattern
- Sprite loading: use `loadPickupTexture` pattern from items PR as reference
- Z-order: above team-banner but below question-text

**Abnahmekriterien:**
- [ ] Sprite loads from `/items/power-up-*.png` (5 variants)
- [ ] Animation plays: 0.3s opacity fade, 0.3s scale, 0.2s glow
- [ ] Sprite queued until clear or next phase
- [ ] Multiple drops: visible stacking (no overflow, responsive layout)
- [ ] Vitest: frame-by-frame tween math, stack limit logic
- [ ] Sicht-Nachweis: Playwright frame-series during power-up-drop, 3+ frames showing animation
- [ ] git diff: ≤200 Zeilen

**Dependencies:** 
- WP-2C Assets (5 Power-Up PNG files in `/items/`)
- Server must emit `flower_battle:power_up_applied` wire event

---

### WP-3B: Power-Up Text-Overlay & i18n

**Umfang:** ~100–150 Zeilen Code (Label positioning + i18n)

**Ziel:**
Power-Up-Spritemit beschrifteter Label (Team-Name + Power-Up-Name) zeigen.

**Berührte Dateien:**
- Modified: `power-up-animator.ts` (add label-text rendering)
- Modified: `packages/web/src/locales/*/game.json` (i18n entries)
  - Keys: `game:powerup:fertilizer`, `game:powerup:sunbeam`, etc.
  - Keys: `game:powerup:applied` (template: "{teamName} activated {powerUpName}")
- New: CSS for label positioning (Tailwind or Pixi.Text styling)

**Anforderungen:**
```
GIVEN a power-up animation is playing
WHEN the sprite reaches full visibility (after fade-in)
THEN a label appears below the sprite with text:
  "{Team-Name} · {Power-Up-Localized-Name}"
  e.g., "Team A · Sonnenstrahl"
WHEN the animation completes or clears
THEN the label fades out with the sprite
```

**i18n Structure:**
```json
{
  "game:powerup": {
    "fertilizer": "Dünger",
    "sunbeam": "Sonnenstrahl",
    "umbrella_shield": "Regenschirm",
    "acid_rain": "Saurer Regen",
    "locust_swarm": "Heuschreckenschwarm"
  },
  "game:powerup:applied": "{team} · {powerup}"
}
```

**Abnahmekriterien:**
- [ ] Label text appears 0.3s after sprite fade-in (sync with animation)
- [ ] i18n keys present in all 6 locales (de, en, es, fr, it, zh) via `scripts/locale-sync.mjs`
  - NO manual JSON edits, script only
- [ ] Label positioning: below sprite, no clipping, readable size (14–16px)
- [ ] Label fades out with sprite (same timeline)
- [ ] Vitest: label text content, i18n keys present, positioning logic
- [ ] Sicht-Nachweis: Screenshot with label visible (crop of sprite + label)
- [ ] `pnpm tokens:validate` pass (no hardcoded colors in label)
- [ ] git diff: ≤150 Zeilen

**Dependencies:** WP-3A (animator must be live before label renders)

---

## Wave-To-Wave Dependencies

```
WAVE 1 (Contract)
  ↓ (client ready for rejection handling)
WAVE 2 (Handy-UI)
  ├─ WP-2A: independent (display only)
  ├─ WP-2B: depends on WP-2A (uses picker trigger)
  └─ WP-2C: Toast + Assets (independent, but Assets used by WP-3A)
    ↓
WAVE 3 (Power-Ups)
  ├─ WP-3A: depends on WP-2C (Asset files)
  └─ WP-3B: depends on WP-3A (animator must exist)
```

**Parallel in Same Wave:** 
- WP-2A, WP-2B, WP-2C can start simultaneously once WP #1344 + WP-1 are integrated
- WP-3A, WP-3B must be sequential (3B needs 3A ready)

---

## Acceptance Gates (Pro WP)

All WPs follow R-Lessons:

### R2: Commit after stable checkpoint
- Incremental commits: "Add component skeleton", "Implement count display", "Add tests", etc.
- `git log --oneline main..HEAD` must show ≥2 commits per WP

### R4: Payload → DOM chain complete
- Inventory changes must flow to render
- Sicht-Nachweis from running app (not mock screenshot)

### R5: Acceptance claim needs Render-Diff
- `git diff main` must show Component/Style changes, not just test data
- Demo-Spielstand zählt nicht

### R7: Sichtprüfung selbst durchführen
- Kein "ist nicht durchführbar", Playwright liegt im Repo (`.ds-sync/`)
- Video-Screen oder Crop of real game

### R18: Jeder Step-Anker nachgeschlagen
- Datei:Zeile must be in Repo (grep verify)
- Keine erfundenen Pfade

### R21: DONE-Report braucht `git log --oneline main..HEAD`
- Falsches oder leeres Log = automatisch keine Abnahme

---

## Orchestrator Checklist vor Vergabe

- [ ] WP #1344 in Progress oder Done?
- [ ] Owner-Entscheidungen geklärt? (§9 der SDD)
- [ ] Lanes verfügbar? (codex/minimax quota checked via `claude-quota-healthmap`)
- [ ] Worktrees prepared? (eigener Branch pro Lane, `git fetch` done)
- [ ] Feature-Branch `feat/items-*` exists oder muss erstellt werden?
- [ ] Tests-Struktur klar? (Vitest in `packages/web`, Rust in `rust/`)

---

## Post-Integration Verification

Nach dem Merge jedes WP (vor dem nächsten):

```bash
cd /nvmetank1/projects/Razzoozle/source
pnpm tokens:validate && pnpm tokens:hex-lint && pnpm tokens:ai-audit
npm run type-check
cd packages/web && pnpm vitest run --coverage
bash rust/gate.sh
# Visual check if applicable: cd .ds-sync && node shot-series.mjs ...
```

---

**End of WP Brief.** Orchestrator takes this, fills in Owner-decisions (§9 SDD), and distributes WPs to Lanes with Worktree + Branch names.
