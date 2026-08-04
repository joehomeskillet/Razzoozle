# Blüten-Battle V3 — QA-Baseline (Stand 2026-08-04)

Begleitdokument zu `docs/sdd/flower-battle-v3-engine-gameplay.md`. Zwei
Quellen sind hier zusammengeführt: (1) manuelle Live-Screenshot-Befunde vom
User am 2026-08-04, (2) code-verifizierte QA-Infra-Fakten aus dem
Discovery-Flood (TOOLBAR-BASELINE-Domäne, echte Datei:Zeile-Belege). Beide
Quellen sind unten klar getrennt ausgewiesen — nichts hier ist erfunden oder
kombiniert, wo keine Evidenz vorliegt.

## Live-Screenshot-Befunde (User, 2026-08-04)

Manuelle Sichtung des laufenden Presenter-Displays. Diese Liste ist der
aktuelle visuelle Ist-Zustand, gegen den spätere V3-Wellen abzugleichen sind:

| Befund | Einordnung |
|---|---|
| Drei kubistische Vögel | **Gewollt** — siehe Standing-Override (a) in der SDD, kein Bug |
| Leeres Box-Artefakt links-mitte (~x270/y450) | **Ungeklärt** — braucht Repro/Zuordnung zu einem Layer/Controller, bevor eine WP dagegen geplant wird |
| Rohe weiße Windlinien | Optisch auffällig, keine Layer-Zuordnung im Screenshot bestätigt — Kandidat für Atmosphäre-Politur, kein bestätigter Bug |
| Mini-Töpfe an der Zaunlinie | Größe/Position wirkt unstimmig — betrifft vermutlich `optimized/plants/` bzw. `GardenScene.ts` Plot-Rendering, siehe Override (b) Team-Plot-Uplift |
| "blue 0/10"-Karte unten links zeigt nur 1 Team | Zähl-/Anzeigefehler in einer Team-Card — Ursache noch nicht auf Code-Ebene verifiziert |
| Sonne mit fehlendem Keil oben rechts | Sichtbares Rendering-Artefakt (Clipping oder Sprite-Ausschnitt) — Ursache noch nicht auf Code-Ebene verifiziert |

**Wichtig:** Nur der erste Punkt (Vögel) hat eine bestätigte technische
Erklärung (Alpha-Ecken-Messung, siehe SDD §Asset-Pipeline). Die übrigen fünf
Befunde sind reine visuelle Beobachtungen ohne Code-Diagnose in dieser
Discovery-Runde — vor jeder Fix-WP muss zuerst die Ursache im Scene-Graph/
Asset-Pipeline lokalisiert werden (kein Blind-Fix).

## Bekannte Test-Baselines

- **Vitest:** 2 bekannte FU-D-Fails (Stand 2026-08-04, aus laufender Session
  gemeldet — nicht Teil dieser Discovery-JSON, sondern paralleler
  Test-Wellen-Status).
- **TypeScript:** 51 `tsc`-Errors aktueller Stand, erwartet 0 nach Abschluss
  der T-Welle (paralleler Fix-Strang, außerhalb dieses Discovery-Scopes).

Diese beiden Zahlen sind Momentaufnahmen aus der laufenden Session, nicht aus
dem Discovery-Flood — vor dem Merge einer V3-Welle sind sie neu zu verifizieren
(`pnpm -r run types`, `pnpm -r --if-present run test`).

## Toolbar-Freeze-Referenz

Code-verifiziert (TOOLBAR-BASELINE-Domäne, Discovery 2026-08-04):

- `presenter-toolbar`-Testid mit 3 Varianten in
  `packages/web/src/features/game/components/GameWrapper/GameWrapper.tsx`:
  flow mit Controls (Z.307-459, `data-toolbar-variant="flow"`, 3 Gruppen —
  Progress+Auto-Toggle, AV/Display/GameControl/RejoinQr/Fullscreen,
  Next+Exit), flow-Fallback ohne Controls (Z.461-532), overlay-Variante für
  immersive Displays (Z.534ff.).
- Bestehende Regressions-Coverage prüft nur Anwesenheit/Variante/
  Klassen-Substring (`GameWrapper.test.tsx` Z.278,306,496-497,521-522,
  547-549,572) — **kein** Snapshot der vollständigen
  Button-Reihenfolge/-Anzahl.
- **Kein** Freeze-/Baseline-Artefakt im Repo (`grep` auf "freeze"/"baseline"
  gegen `GameWrapper.tsx`/`.test.tsx` = 0 Treffer).
- User hat den aktuellen Ist-Zustand der presenter-toolbar per Screenshot am
  2026-08-04 bestätigt (Standing-Override c in der SDD) — dieser bestätigte
  Zustand ist ab jetzt die Referenz, gegen die `WP-TOOLBARFREEZE-01`
  (Baseline-Snapshot-Test) gebaut werden muss. Kein Redesign, nur Beweis.

### Vorhandene visuelle Baselines (nicht die Toolbar)

16 DPR-Baseline-PNGs existieren bereits unter
`packages/web/src/experiences/flower-battle/__tests__/visual-output/fb-hud3/`
(4 Viewports × DPR 1-4), erzeugt von
`packages/web/src/__tests__/e2e/visualScreenshots.spec.tsx` gegen die
`flower-battle-presenter-hud`-Fixture — das ist die HUD-Fixture, **nicht**
der GameWrapper-Toolbar-Subtree. Ob diese 16 PNGs versioniert/committed sind,
ist ungeklärt (`WP-BASELINE-COMMIT-01`).

## Verify-Gate-Deckung (Ist-Zustand)

`pnpm verify` (`package.json:13`) = `tokens:gate && -r run types && oxlint &&
-r --if-present run test`. Das deckt **nicht** ab:

- die FB-HUD-3 Playwright-Visual-Spec (separater lokaler
  `playwright.config.ts` unter `packages/web/src/__tests__/e2e/`)
- die e2e/Stagehand-Suite (`e2e/` Root-Workspace, ~18 NL-Specs +
  `e2e/golden-frames/` Node-vs-Rust-Parity-Harness)
- `garden:manifest` (nur `packages/web/package.json:13`, fehlt im Root)

Ein grünes `pnpm verify` sagt also nichts über Toolbar-visuelle Regression,
Presenter-HUD-DPR-Baselines oder e2e-Flow-Bruch aus.

## Offene Verifikationen

- **P01–P14:** Katalog ist außerhalb dieser Discovery-Distillation geführt
  (paralleler Wellen-Status der laufenden Session) — hier bewusst **nicht**
  nacherfunden. Vor Merge der V3-Wellen 2/3 muss der vollständige P01–P14-
  Katalog gegen den dann aktuellen Code-Stand neu abgeglichen werden.
- **Vollständiger e2e-Lauf steht aus:** weder die Stagehand-Suite noch die
  FB-HUD-3-Visual-Spec sind Teil von `pnpm verify` (s.o.) — vor jedem
  V3-Merge mit sichtbaren Rendering-/Toolbar-Änderungen ist ein manueller
  `pnpm exec playwright test --config
  packages/web/src/__tests__/e2e/playwright.config.ts` plus ein
  Stagehand-Lauf gegen `e2e/` fällig.
- Die sechs Live-Screenshot-Befunde oben (außer Vögel) brauchen jeweils
  eine Code-Zuordnung, bevor sie in eine WP übersetzt werden.
- Die beiden Test-Baseline-Zahlen (2 Vitest-Fails, 51 tsc-Errors) sind vor
  jedem V3-Merge neu zu ziehen, nicht als fixer Referenzwert zu behandeln.
