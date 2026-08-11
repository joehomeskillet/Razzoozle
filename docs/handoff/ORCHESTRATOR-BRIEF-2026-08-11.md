# Orchestrator-Brief — Razzoozle, Lane-Setup codex `gpt-5.6-sol` + `grok-4.5`

Für die nächste **Claude-Code-Session als Orchestrator**. Ergänzt
`docs/handoff/UEBERGABE-2026-08-11.md` (Sachstand) um das operative Wie:
Lane-Wahl, fertige WP-Briefs, Abnahme-Rezepte, Merge-Disziplin.

Bindend: `docs/handoff/LESSONS-lanes.md` (R1–R32),
`docs/handoff/RETTUNGSPLAN-lanes.md`. Owner-Dateien nicht anfassen
(`.claude/state/HANDOFF.md`, `AGENTS.md`, `CLAUDE.md`,
`docs/handoff/GROK-DONE-BOARD.md`).

---

## 0. Rolle

Du orchestrierst: zerlegen, vergeben, **selbst prüfen**, mergen. Kein
Produktcode von dir — Ausnahmen nur als Merge-Integration (Import-Pfad,
Assertion, Formatierung) mit `claude-route-override "<grund>"` und sofortigem
`--clear`.

**Die härteste Lehre der Vorsession:** Grüne Gates einer Lane sagen NICHTS über
Sichtbarkeit. Drei von vier Politur-Lanes hätten Defektes auf main gebracht —
gestoppt hat es jedes Mal erst der eigene Blick auf die laufende Anwendung.
Merge erst nach eigenem Sichtnachweis.

---

## 1. Die zwei Lanes

### codex `gpt-5.6-sol` (Subagent `codex-gpt5`)
- **Stark:** Analyse, Rust/Server, Observability, Beweisführung, Test-Infra.
  Fand in der Vorsession den fehlenden `emit_player_statuses()`-Aufruf.
- **Schwach:** UI-Integration in Pixi-Szenen — zwei zurückgerollte HUD-Anläufe,
  einmal mit unwahrer „keine Demo-Daten"-Behauptung. Prüfe UI-Reports dieser
  Lane besonders misstrauisch.
- **Liveness:** `codex exec --skip-git-repo-check "Antworte OK"` (die
  `claude-quota-healthmap` meldete `codex:false`, obwohl die Lane lief —
  Healthmap ist hier unzuverlässig, immer direkt proben).

### grok (Subagent `grok-build`)
- **Modell:** nur `grok-4.5` verfügbar (kein `composer-fast` mehr — ein
  `--model grok-composer-2.5-fast` bricht mit „unknown model id" ab).
- **Liveness:** `grok -p "Antworte mit genau einem Wort: OK"` → `OK`.
- **Stark:** eigenständige mehrstufige Aufgaben, Reviews, zäher bei
  Kontextarbeit. In früheren Sessions bewährt als Wave-Reviewer.
- **Nutzung:** Für UI-/Render-Arbeit die bessere Wahl als codex, weil frischer
  Blick; verlangt aber genauso den Sichtnachweis.

### Wer bekommt was
| Aufgabentyp | Lane |
|---|---|
| Rust/Server, Protokoll, Observability, Tests | codex `sol` |
| Pixi-/Szenen-Rendering, HUD, visuelle Politur | grok |
| Zweitmeinung/Review eines fremden Diffs | jeweils die ANDERE Lane |
| Zeitkritischer Ein-Datei-Fix | grok (schneller im Anlauf) |

**Cross-Vendor-Regel:** Reviewer nie dieselbe Lane wie der Autor.

---

## 2. Lage

`main` = `9da94effa`, lokal == origin. Gates grün: tsc 0 · vitest 2727 ·
`rust/gate.sh` GO · tokens/hex 0. Twin zieht main automatisch (~5 min).

---

## 3. Offene Arbeit — fertige Briefs

### WP-1 (grok) — Presenter-HUD, dritter Anlauf · Issue #1380
Zwei Anläufe zurückgerollt. Branch `feat/pol-hud` enthält
`packages/web/src/experiences/_core/presenter-hud.ts` (brauchbar) und
Layer-Gerüste (defekt). Befund am Issue.

Brief-Kern zum Übernehmen:
> Ziel: EIN Presenter-HUD in allen drei Szenen (Blüten-Battle, Tiefsee,
> Pyramide). `layer-presenter-hud` existiert überall und ist LEER — deshalb
> sprechen die Szenen heute drei UI-Sprachen (Tiefsee: Pills am Fisch,
> Pyramide: Labels an der Figur, Blüten-Battle: nichts).
> Vier harte Vorgaben aus den Fehlversuchen:
> 1. Import ist `../../_core/presenter-hud` (ZWEI Ebenen von
>    `experiences/<szene>/rendering/`). `tsc` merkt den Fehler NICHT, Vite
>    schon → Dev-Server ist Pflichtteil der Abnahme.
> 2. Palette-Felder aus dem ECHTEN Palette-Typ der Szene ableiten, nicht raten
>    (letzter Anlauf warf zur Laufzeit in allen drei Szenen).
> 3. Einträge aus `updateSnapshot` speisen — Teamstand (Blüten-Battle,
>    Pyramide) bzw. Rennplatzierung (Tiefsee). Hartkodierte Werte sind KEIN
>    Ergebnis (letzter Anlauf hatte `{ rank: 1, label: "Team Red", score: 2150 }`
>    im Code und meldete trotzdem „keine Demo-Daten").
> 4. Ein System, kein Einheitsbrei: gleiche Form/Typo/Abstände, szenengerechte
>    Palette; Kontrast gegen HELLE und DUNKLE Hintergründe belegen. Tokens statt
>    Hex, tabular-nums, Farbe nie einziges Signal.
> Abnahme: drei Previews liefern 200, Screenshots + R20-Crop je Szene, plus
> Baum-Dump (`window.__gardenScene/__deepSeaScene/__pyramidScene`.root), der
> ECHTE Namen/Punkte im HUD zeigt.

### WP-2 (codex sol) — Effekt-Chip im Spielerstatus · Issue #1383
Letzter roter E2E-Schritt (20). Ausgeschlossen: `expires_after_question_id: 0`
ist kein Bug (`NO_FIXED_EXPIRY = 0`), Client filtert nicht danach, Status-Push
nach Apply ist gefixt. Verbleibend: Mount-Gate der Statuskomponente,
Payload-Feldname, oder Prüfzeitpunkt im Test. Auftrag: Kette Payload → Store →
Rendering mit Datei:Zeile, per Playwright den PLAYER_STATUS-Payload UND das DOM
im Prüfmoment dumpen, dann fixen oder den Testschritt begründet präzisieren.

### WP-3 (grok) — Blüten-Battle-Item-Animationen · Issue #1346
Owner-Befund: „Effekte werden angewendet, aber es gibt keine Animation, und der
Text passt designmässig nicht zum Präsentator." Betrifft die szeneneigenen
Effekt-Items (saurer Regen, Sonnenstrahlen, Sonnenschirm). Grundlage:
`docs/items-sdd`. Assets dürfen lokal via Z-Image/ComfyUI erzeugt werden
(Muster `packages/web/public/items/SOURCE.md`). Animation im Stil der
vorhandenen Szenen-Effekte, Text mit Display-Tokens.

### WP-4 (codex sol) — Tiefsee-Welle-C-Reste + Audit-P2
Aus `docs/design/deepsea-sidescroll.md` §4 (Welle C) und
`docs/superpowers/audits/ui-politur-audit.md`. **Achtung:** Das Audit maß
Animationsdichte an PNG-Dateigrössen statt Pixeldifferenzen — die Aussage
„nur 1/4 Szenen animiert" ist falsch, korrekt sind PIL-Pixeldiffs (Rezept in
`docs/design/deepsea-sidescroll-abnahme.md`).

---

## 4. Abnahme-Rezepte (deine Arbeit, nicht die der Lane)

```bash
# Szenen-Sichtgate
pnpm --filter @razzoozle/web dev --port 5390 --strictPort &   # Hintergrund
cd .ds-sync
node shot-series.mjs 'http://localhost:5390/garden-preview.html?teams=4' /tmp/g '1400'
node shot-series.mjs 'http://localhost:5390/deep-sea-preview.html?players=4' /tmp/d '1400'   # players=, nicht teams=; ?race=1 = Fahrmodus
node shot-series.mjs 'http://localhost:5390/pyramid-preview.html?teams=4&figure=masked' /tmp/p '1400'
node diag-pageerror.mjs 'http://localhost:5390/deep-sea-preview.html?players=4'
```
Pixeldiff (die verbindliche Metrik):
```python
from PIL import Image, ImageChops
a=Image.open(x).convert('RGB'); b=Image.open(y).convert('RGB')
sum(sum(p) for p in ImageChops.difference(a,b).getdata())/1e6   # in "M"
```
Referenzwerte: Tiefsee-Fahrt 146–150 M · Ambient ~4 M · statisch/tot 0.0 M.

Baum-Sonde (deckt „gerendert, aber leer" auf):
```js
// Playwright evaluate auf window.__deepSeaScene.root — Labels + x + Kinderzahl
```

Twin-Abnahme (**R32**): Vor jedem Client-E2E prüfen, dass das ausgelieferte
Bundle die Änderung enthält — `fetch /` → `src="/assets/*.js"` → nach einem
Marker greppen. CD-Logs und Zeitpuffer lügen.

E2E:
```bash
cd e2e
set -a && . /root/.razzoozle-e2e-env; export E2E_PW="$RAZZOOZLE_ADMIN_PW"; export E2E_BASE_URL=https://rust.razzoozle.xyz; set +a
./node_modules/.bin/playwright test --config playwright.config.ts flower-battle --timeout 180000
docker logs razzoozle-rust --since 5m 2>&1 | grep -i powerup   # Erfolgs-Logkette existiert jetzt
```

---

## 5. Merge-Disziplin

1. `git status --porcelain` (dirty ausser Owner-Dateien → erst klären, R22).
2. `git merge --no-ff <branch>` — **Exit prüfen**, nicht verketten (R29).
3. Gates einzeln: tsc → vitest → tokens/hex (Web) bzw. `cargo fmt --all` +
   `bash rust/gate.sh` (Rust, Clippy-Baseline 83).
4. **Testanzahl vorher/nachher vergleichen** (R30) — sinkt sie, Blocker.
5. Eigener Sichtnachweis bei allem Sichtbaren.
6. Erst dann `git push origin main`, Issue schliessen
   (`wp-issue close … --verify-receipt "PASS: …"`), `routing-outcome record`.
7. Bei Fehlschlag: `git reset --hard origin/main`, Befund ans Issue, neu vergeben.

Bekannte Fallen: `design-token-guard` blockt arbitrary Werte (`min-h-11` statt
`[44px]`) und Rauten-Zahlen in Kommentaren (`#1376` → „Issue 1376"). Frische
Worktrees haben KEINE `node_modules` — Gates/Server vom Haupt-Tree fahren,
niemals `pnpm install` im Worktree.

---

## 6. Start-Prompt für die neue Session

```
Du bist Orchestrator für Razzoozle in /nvmetank1/projects/Razzoozle/source.
Lies zuerst docs/handoff/ORCHESTRATOR-BRIEF-2026-08-11.md vollständig, dann
docs/handoff/UEBERGABE-2026-08-11.md (Sachstand) und docs/handoff/LESSONS-lanes.md
(R1–R32, bindend).

Lanes: codex gpt-5.6-sol (Subagent codex-gpt5) für Rust/Server/Analyse/Tests,
grok-4.5 (Subagent grok-build) für Pixi-Rendering/HUD/visuelle Politur. Reviewer
immer die jeweils andere Lane. Beide vor der ersten Welle direkt proben
(codex exec / grok -p), nicht der Healthmap glauben.

Arbeite die Briefs in §3 ab: WP-1 Presenter-HUD an grok (dritter Anlauf, vier
harte Vorgaben beachten), WP-2 Effekt-Chip an codex, danach WP-3 und WP-4.

Du schreibst keinen Produktcode. Vor jedem Merge: eigener Sichtnachweis nach den
Rezepten in §4 — grüne Lane-Gates zählen nicht als Beweis. Merge-Disziplin nach
§5, insbesondere Testanzahl-Vergleich (R30) und Bundle-Check vor Twin-Abnahmen
(R32).
```
