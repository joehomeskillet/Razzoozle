# Design-Spec: Flower-Battle Power-up-Vote + Ziel-Team-Wahl — Cream-White (2026-08-04)

> Lead-Decision: „UI neu denken, aber greif das Vorhandene auf. Razzoozle cream white."
> Ersetzt die Optik der Welle W5 (revertiert in 366fc4425); Funktion/Events bleiben.
> Kanonische Basis: root `design.md` (Cream #F4F1EA · Ink #0E1120 · Amber #ff9900 · §2-Guardrails).

## 1. Vier Dimensionen
- **Purpose:** Spieler stimmt in ≤8s über 1 von 3 Power-ups ab (danach ggf. Ziel-Team). Eine Primäraktion pro Screen: „Abstimmen".
- **Tone:** Warm, papierig, ruhig — Brettspiel-Karte auf Papier, kein Neon-Game-HUD. Benannter Stil: „Razzoozle Buzz cream front-of-house".
- **Constraints:** Ephemeres Modal über laufendem Spiel (Handy 375–440px), Server-Countdown, reduced-motion, alle 6 Locales, Token-only.
- **Differentiation:** Die 3 Power-up-Karten als cremeweiße „Spielkarten" mit Amber-Auswahlzustand — Teamfarbe NUR als kleiner runder Chip, nie als Fläche.

## 2. Was bleibt (Vorhandenes aufgreifen)
- Komponenten `FlowerPowerupVote.tsx` + `TargetTeamVote.tsx` + `useTargetTeamVote` + Tests: Struktur, Radix-AlertDialog, radiogroup-Semantik, `CircularTimer`-Countdown (monoNow+clockOffset), aria-live-Status, SEC-01-playerToken-Payload — ALLES unverändert.
- Wire-Events: POWERUP_OFFERED/SELECTED/APPLIED + SUBMIT_POWERUP_VOTE/SUBMIT_POWERUP_TARGET_VOTE (beidseitig vorhanden).
- Scrim `bg-black/40` auf dem fixed Overlay: erlaubt (design.md §2.6 Carve-out für Modal-Scrims).

## 3. Was sich ändert (Cream-White-Restyle)
**Modal-Fläche:** `bg-[--surface]` (weiß) auf Scrim, `border: 1px solid var(--border-hairline)`, `--shadow-flat`, `rounded-[--radius-theme]`. Text ink via `--game-fg`/`--answer-text`. KEINE dunklen Flächen, KEIN backdrop-blur, KEINE Team-Vollfarbe als Kartenfläche.
**Power-up-Karten (3):** weiße Karte + hairline-Ring; Icon in Amber-Kreis-Badge (`bg-[--color-accent]/10`, Icon `text-[--color-accent]`); Titel semibold ink, Beschreibung `opacity-80`. Ausgewählt: Ring wird 2px amber (`ring-[--color-accent]`) + Haken-Badge amber mit `--accent-contrast-text` — Auswahl NIE nur über Farbe (Ring + Haken = Nicht-Farb-Signale). Hit-Target ≥44px.
**Ziel-Team-Optionen:** weiße Karte + hairline; links runder Team-Farb-Chip (`size-3 rounded-full`, Team-Token), Teamname ink. Auswahl wie oben (amber Ring + Haken). Teamfarbe = Chip only.
**Submit-Button:** bestehender `Button`-Primary (violet, weiße Schrift erlaubt lt. design.md §2.5). Disabled bis Auswahl; nach Submit „locked"-Zustand mit Spinner + Label (Label bleibt sichtbar).
**Countdown:** CircularTimer in Amber; letzte 3s `--timer-urgent`.
**Motion:** Eintritt über bestehenden Reveal-Contract (useReveal-Preset „card"/fade-up, nur transform/opacity); `reveal.reduced` → sofortige Sichtbarkeit ohne Translate. Kein neues Motion-Vokabular.

## 4. Zustände (alle designen)
offer-aktiv (3 Karten) · ausgewählt-unsubmitted · locked/submitted (Karten disabled + Status „Stimme abgegeben — warte auf Team") · Countdown abgelaufen (Modal schließt, kein Dead-End: aria-live-Hinweis) · target-vote-Phase (analog) · reconnect mitten in Offer (Snapshot stellt Restzeit/Zustand her — vorhandene Logik).

## 5. testid-Contract (für e2e #946, EINFRIEREN)
`flb-powerup-vote` (Dialog) · `flb-powerup-option-<kind>` · `flb-powerup-submit` · `flb-target-vote` (Dialog) · `flb-target-option-<teamId>` · `flb-target-submit`.

## 6. Wiring-Vertrag ($gameId.tsx — NICHT wie vor dem Revert!)
- Mounts von FlowerPowerupVote + TargetTeamVote im Player NUR während Flower-Gameplay (bestehendes `isFlowerBattleGameplay`-Prädikat).
- POWERUP_OFFERED/SELECTED/APPLIED/SNAPSHOT-Handler zurück (Referenz: `git show 366fc4425^:packages/web/src/pages/party/$gameId.tsx`).
- **KEIN** `playerTopbarReplacement`, **KEINE** FlowerTopbarVariant, klassische Player-Topbar bleibt IMMER sichtbar (das war der Revert-Grund).
- GAME_COMPLETED cleart Powerup-State (wie vor Revert).

## 7. Abnahme
design.md §2-Guardrails 1–7 eingehalten · `pnpm tokens:validate/hex-lint` grün · Viewports 375/390/440 ohne Overlap · Keyboard: radiogroup pfeiltasten-navigierbar, focus-visible-Ring · alle 6 Locales (bestehende Keys wiederverwenden; neue in Report listen) · reduced-motion verifiziert.
