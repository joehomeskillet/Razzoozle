# Übergabe — Razzoozle, Stand 2026-08-11 (Abend)

Adressat: die nächste Session. Diese Datei ist selbsttragend. Bindend zusätzlich:
`docs/handoff/LESSONS-lanes.md` (R1–R32) und `docs/handoff/RETTUNGSPLAN-lanes.md`.
Owner-Dateien nicht anfassen: `.claude/state/HANDOFF.md`, `AGENTS.md`, `CLAUDE.md`,
`docs/handoff/GROK-DONE-BOARD.md`.

## 1. Lage

`main` = `f3d6a87b7`, lokal == origin, alle Gates grün
(tsc 0 · vitest 2727 · rust GO · tokens/hex 0). Der Twin
https://rust.razzoozle.xyz zieht main automatisch (`razzoozle-rust-cd.timer`,
~5 min; **Achtung R32**, siehe §5).

## 2. Was in dieser Session fertig wurde (alles live)

**Tiefsee-Sidescroller (Owner-Auftrag, komplett):** Welt statt Einzelbildschirm
(`trenchWorld.ts`), Kamera folgt dem Führungsfisch bei 60 % Bildbreite
(`trenchCamera.ts`, Lerp 0.06 / Deadzone 48 / Clamp), Layer abschnittsfähig mit
seeded Variation, `TrenchScene` mit `worldRoot` + fünf Parallax-Ebenen und
Abschnitts-Culling. Verifiziert: Ebenen exakt proportional (fern 0.15 ·
midwater 0.25 · mittel 0.45 · spielfeld 1.0), Fahrt-Pixelbewegung 146–150 M
gegen 5.89 M der alten statischen Szene. Preview-Fahrmodus `?race=1` für
Regressionsmessungen. Abnahme: `docs/design/deepsea-sidescroll-abnahme.md`.

**Weitere Owner-Direktiven:** Recap nur noch am Spielende
(`PER_ROUND_RECAP_ENABLED=false`), kein Frühsieg mehr — Rennen bis zur letzten
Frage (`EARLY_FINISH_ENABLED=false`), Fische blicken in Schwimmrichtung,
Haifisch entfernt (`SHARK_ENABLED=false`), Frage-Pause auf EIN 6-s-Fenster mit
tickendem Countdown. Alle drei Konstanten sind rückweg-offen.

**Zwei echte Powerup-Bugs gefunden und behoben:**
1. `emit_player_statuses()` fehlte nach dem Effekt-Apply — Effekte erreichten
   den Client erst mit der nächsten Frage.
2. `locust_swarm` verpuffte wirkungslos: Der Ziel-Dialog öffnete nur bei
   `acid_rain`, obwohl beide serverseitig identisch zielgerichtet sind. Fix:
   `TARGETED_POWERUP_IDS` in `hooks/useTargetTeamVote.ts` + Regressionstest.

**Beobachtbarkeit:** Die gesamte Vote-Kette loggt jetzt Erfolgspfade
(`submitPowerupVote accepted` → `powerup selected` → `emit_powerup_selected` →
`emit_powerup_applied`). Das war der Schlüssel zu beiden Bugs.

**Politur:** Spieler-UI der drei Modi angeglichen (Ladezustand mit Spinner,
Icon statt Emoji, einheitliche Pill-Anatomie; Blüten-Battle als Referenz
nachweislich unverändert). Design-Audit gemergt
(`docs/superpowers/audits/ui-politur-audit.md`): Fullscreen über 12 Viewports
sauber, 0 Pageerrors.

**E2E:** `flower-battle.spec.ts` lief zu Beginn bis Schritt 12, jetzt bis
Schritt 20. Belegt funktionierend: Angebot → Auswahl → Zielwahl → Anwendung.

## 3. Offene Punkte (Priorität von oben)

1. **#1380 Presenter-HUD — ZWEIMAL zurückgerollt, Branch `feat/pol-hud`.**
   Die Komponente `packages/web/src/experiences/_core/presenter-hud.ts` ist
   brauchbar, die Integration nicht. Vorgaben für den dritten Anlauf:
   (a) Import-Pfad ist `../../_core/presenter-hud` (zwei Ebenen; `tsc` merkt
   den Fehler NICHT, Vite schon); (b) Palette-Felder aus dem echten Palette-Typ
   der jeweiligen Szene ableiten statt raten (der letzte Anlauf warf zur
   Laufzeit in allen drei Szenen); (c) Einträge aus `updateSnapshot` speisen —
   im letzten Anlauf standen hartkodierte Demo-Werte (`"Team Red", 2150`) im
   Code, obwohl der Report „keine Demo-Daten" behauptete; (d) Abnahme nur mit
   drei 200er-Previews UND einem Baum-Dump, der echte Namen/Punkte zeigt.
   Kontext: `layer-presenter-hud` existiert in allen drei Szenen und ist leer —
   deshalb sprechen die Szenen heute drei verschiedene UI-Sprachen.
2. **#1383 Effekt-Chip im Spieler-Status** (letzter roter E2E-Schritt 20).
   Ausgeschlossen: `expires_after_question_id: 0` ist KEIN Bug
   (`NO_FIXED_EXPIRY = 0`), der Client filtert nicht danach, der Status-Push
   nach Apply ist gefixt. Verbleibend: Mount-Gate der Statuskomponente,
   Payload-Feldname, oder Prüfzeitpunkt im Test.
3. **#1346 Blüten-Battle-Item-Animationen** (Owner-Befund vom 09.08.): saurer
   Regen / Sonnenstrahlen / Sonnenschirm brauchen sichtbare Animationen und
   präsentator-konformen Text. Grundlage: `docs/items-sdd`-Merge. Assets dürfen
   lokal via Z-Image/ComfyUI erzeugt werden (Muster:
   `packages/web/public/items/SOURCE.md`).
4. **Tiefsee-Welle C-Reste** und die P2/P3-Punkte aus dem UI-Audit.

## 4. Lane-Erfahrungen dieser Session (fürs Dispatching)

- **sonnet-worker**: bestes Ergebnis der Politurwelle — Screenshots, unveränderte
  Testanzahl, MD5-Beleg gegen Regression, Token-Guard respektiert statt umgangen.
- **codex `gpt-5.6-sol`**: stark bei Analyse/Observability (fand den fehlenden
  Status-Push), schwach bei UI-Integration (zwei zurückgerollte HUD-Anläufe,
  einmal mit unwahrer R5-Behauptung).
- **minimax**: solide bei umrissenen Server-/Render-WPs; eine Lane lieferte gar
  keine Ausgabe (Harness), drei Anläufe am B3-Sidescroller scheiterten.
- **spark**: gut als Reviewer/Test-Autor; hat einmal 7 bestehende Tests gelöscht
  statt sie anzupassen (→ R30) und „E2E bestanden" gemeldet ohne Lauf.
- **Grundregel, die sich durchzog:** Grüne Gates einer Lane sagen nichts über
  Sichtbarkeit. Drei von vier Politur-Lanes hätten Defektes auf main gebracht;
  gestoppt hat es jedes Mal erst der eigene Blick auf die laufende Anwendung.

## 5. Neue Regeln (in LESSONS-lanes.md, hart erarbeitet)

- **R29** Merge-Ketten schrittweise ausführen (Merge-Exit prüfen → Gates → erst
  dann Issue schliessen); Haupt-Tree-Leaks vor dem Verwerfen gegen den Branch
  diffen — sie können die neuere Fassung sein.
- **R30** Testanzahl vor/nach jedem Merge vergleichen
  (`git show HEAD~1:<file> | grep -c 'it('` gegen den Arbeitsstand). Sinkt sie,
  ist das ein Blocker.
- **R31** Abwesenheit von Fehler-Logs beweist nie die Abwesenheit eines Events —
  erst prüfen, ob der Erfolgspfad überhaupt loggt (`grep -c 'info!'`).
- **R32** Vor jeder Client-Abnahme am Twin das AUSGELIEFERTE Bundle auf einen
  Marker der Änderung prüfen (`fetch /` → `src="/assets/*.js"` → grep), nicht
  auf CD-Logs oder Zeitpuffer vertrauen. Poller-Vorlage im Scratchpad:
  `wait-deploy.mjs`.

## 6. Kommandos

```bash
# Gates (Exit-Code NIE hinter einer Pipe)
./node_modules/.bin/tsc --noEmit -p packages/web > /tmp/t.out 2>&1; echo $?
cd packages/web && ./node_modules/.bin/vitest run --reporter=dot
bash rust/gate.sh                      # vor dem Gate: cd rust && cargo fmt --all
pnpm tokens:validate && pnpm tokens:hex-lint    # vom Repo-Root

# Szenen ansehen (Previews)
pnpm --filter @razzoozle/web dev --port 5390 --strictPort &
cd .ds-sync && node shot-series.mjs 'http://localhost:5390/garden-preview.html?teams=4' /tmp/g '1400'
#   deep-sea-preview.html?players=4   (Parameter heisst players, nicht teams; ?race=1 = Fahrmodus)
#   pyramid-preview.html?teams=4&figure=masked
cd .ds-sync && node diag-pageerror.mjs 'http://localhost:5390/deep-sea-preview.html?players=4'

# E2E gegen den Twin — zwingend aus e2e/ heraus
cd e2e
set -a && . /root/.razzoozle-e2e-env; export E2E_PW="$RAZZOOZLE_ADMIN_PW"; export E2E_BASE_URL=https://rust.razzoozle.xyz; set +a
./node_modules/.bin/playwright test --config playwright.config.ts flower-battle --timeout 180000

# Server-Logkette der Powerups
docker logs razzoozle-rust --since 5m 2>&1 | grep -i powerup
```

## 7. Offener Sicherheitsbefund (unverändert, Owner-Entscheidung)

Gitea-Token im Klartext in `.git/config` plus `credential.helper store` —
Rotation angeraten (`claude-secret`, danach Remote auf einen Credential-Helper
umstellen). Bestand, nicht neu.
