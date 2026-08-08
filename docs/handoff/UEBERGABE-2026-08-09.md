# Übergabe — Razzoozle, Stand 2026-08-09

Adressat: die nächste Claude-Code-Session (oder codex, wenn dessen Kontingent
zurück ist). Diese Datei ist selbsttragend — wer sie liest, kann ohne
Rückfragen weiterarbeiten.

`main` steht auf `08e39ee68`, lokal und auf `origin` identisch, alle Gates grün.
Der Live-Twin https://rust.razzoozle.xyz zieht sich diesen Stand automatisch
(`razzoozle-rust-cd.timer`, Abstand rund fünf Minuten).

---

## 1. Stand: was heute fertig geworden ist

**Ton spielt wieder.** Der Twin lieferte auf *jede* `/sounds/*`-Anfrage einen
404, obwohl der Client-Teil längst gemergt war. Die Auslieferungsroute probierte
nur `{CONFIG_PATH}/sounds` — real heisst der Ordner `/config/media/sounds` — und
einen Repo-Pfad, den es im Container nicht gibt; die Dateien liegen unter
`/app/web/sounds`. Die Fallback-Kette in `rust/server/src/http/assets.rs` deckt
jetzt beide Orte ab. Live nachgeprüft: `first.mp3` und die Ambient-Loops liefern
200, im laufenden Spiel keine 404 und keine Audio-Fehler mehr.

**Proportionale Stufen** sind auf der Anzeigeseite angekommen: das additive
Wire-Feld `proportionalStep` wird in `stepMath.ts` interpoliert, der alte
ganzzahlige Pfad bleibt als Fallback.

**Item-Grundlage steht.** Zwei Typen (`skip`, `push-down`), reine Logik in
`experiences/shared/items/`, Zustandsspeicher in `features/game/items/`,
Bedienelemente auf dem Handy, Icons als `/items/bow.png` und
`/items/slingshot.png` (64×64 RGBA, freigestellt, aus lokaler Z-Image-Erzeugung,
Herkunft in `packages/web/public/items/SOURCE.md`). Die Pickups liegen sichtbar
auf den Terrassen — beim ersten Anlauf hatte die Lane 250 Zeilen mit grünen
Tests geliefert, die nichts zeichneten (`loadPickupTexture` gab bedingungslos
`null` zurück, die Fallback-Zeichnung war ein leerer Rumpf); der zweite Anlauf
lädt echte Texturen. Motiv-Zoom geprüft.

**Pyramiden-Boden lebt.** Vorher bewegte sich im unteren Bilddrittel exakt
nichts. Ein neuer `pyramid-ground.controller.ts` bringt Gras im Wind,
Staubdrift und einen wandernden Wolkenschatten.

**Gleichmässigere Punkte** (Owner-Entscheid Variante 1): logarithmischer Decay
in `rust/engine/src/scoring.rs`, `STREAK_STEP = 0.04`, misst 55 % weniger
Spreizung.

**Atmosphären-Reparatur.** Ein fehlerhafter Zeilen-Union-Merge hatte zwölf
Duplikat-Deklarationen hinterlassen (Vite lieferte 500) und beim Rollback die
Ember-Arbeit überschrieben. Beides behoben, die vier Ember-Hunks selektiv
zurückgespielt. Daraus wurde **LESSON R28**: Konflikte nie per Zeilen-Union
auflösen, und Gate-Exits nie hinter einer Pipe messen (`cmd | head; echo $?`
liefert den Exit von `head` — genau so ist der kaputte Stand durchgerutscht).

**Gitea-Abgleich abgeschlossen.** 304 offene Issues wurden gegen `main` geprüft,
jeder Schliess-Kandidat von einem zweiten Agenten adversarisch gegengeprüft.
Ergebnis: 126 Kandidaten, davon **68 an der Gegenprüfung gescheitert** und
offen geblieben, 39 gegengeprüft und **geschlossen** (mit Beleg-Kommentar am
Issue). Offen sind jetzt 266 statt 304. Die Quote — mehr als die Hälfte der
„fertig"-Kandidaten fiel durch — ist das beste Argument dafür, diese
Gegenprüfung nie wegzulassen.

Kategorien aus dem Abgleich (Rohdaten: `/tmp/issue-summary.json`, bei Bedarf neu
erzeugen):

| Kategorie | Anzahl | Bedeutung |
|---|---|---|
| geschlossen | 39 | belegt umgesetzt, gegengeprüft |
| widerlegt | 68 | „fertig" behauptet, hielt nicht stand → bleibt offen |
| teilweise | 57 | angefangen, Rest fehlt |
| offen | 142 | nichts davon im Code auffindbar |
| gegenstandslos | 6 | betrifft entfernten Code |

---

## 2. Gemessener Politur-Stand

Frame-zu-Frame-Pixeldifferenz am Vorschaubild, 900→1400 ms, 1600×900:

| Szene | Bewegung | Urteil |
|---|---|---|
| Blüten-Battle (Referenz) | 5.75M | Zielniveau |
| Tiefsee | 5.89M | Zielniveau |
| Pyramide | 0.50M | rund ein Zehntel — schwächste der drei |

Die Bewegungs-Heatmap der Pyramide über ein 4×3-Raster (in Tausend):

```
oben :  180k    4k   15k   94k     ← Wolken, Vögel
mitte:    3k   73k   47k   17k
unten:    4k   16k   25k   27k     ← vor dem Boden-Controller: 0k, 6k, 0k, 0k
```

Messbefehl (Dev-Server auf einem freien Port starten, danach beenden):

```bash
pnpm --filter @razzoozle/web dev --port 5399 --strictPort &
cd .ds-sync && node shot-series.mjs 'http://localhost:5399/pyramid-preview.html?teams=4' /tmp/p '900,1400'
python3 -c "
from PIL import Image, ImageChops
a=Image.open('/tmp/p-900ms.png').convert('RGB'); b=Image.open('/tmp/p-1400ms.png').convert('RGB')
print(sum(sum(p) for p in ImageChops.difference(a,b).getdata())/1e6, 'M')"
```

Eine Politur-Analyse mit sechs Linsen lief; ihre Befunde wurden allesamt von der
Gegenprüfung kassiert oder blieben unbestätigt, weil der Lauf ins Kontingent-Limit
fiel. Die Rohbefunde stehen im Workflow-Journal
(`~/.claude/projects/-nvmetank1-projects/…/workflows/wf_f5752196-c87/journal.jsonl`)
und sind als **Hypothesen** brauchbar, nicht als Aufträge. Die wiederkehrenden
Themen: keine Ebene vor der Spielfläche, nur ein Grünwert zwischen Horizont und
Pyramide, keine Lichtquelle im Bild, Sieg- und Fehlerfeedback zu klein, um
gesehen zu werden.

---

## 3. Was NICHT auf main ist (offene Branches)

| Branch | Commits | Zustand |
|---|---|---|
| `fix/pyr-aura-gold` | 3 | codex' Arbeit an masked-Default + Gold-Ring, **ungeprüft** — Lane starb am Kontingent |
| `test/pyr-figure-aura-red` | 2 | 16 Abnahmetests, 5 korrekt rot — die Vorlage für den Ring-Umbau |
| `fix/pyr-figure-aura` | 3 | **defekt, nicht mergen**: `redrawAura()` nutzt weiter `AURA_WIDTH` und `teamTint`, während die Konstante schon gelöscht ist |
| `integrate/cc-f347-recovery` | 10 | codex' eigener Stand: masked-Default, Pyramid-Tests, i18n-Plural-Keys, zwei Handoff-Dokumente |

Alle übrigen heute erzeugten Branches (`feat/items-engine`,
`feat/pyr-foreground`, `feat/ds-midwater`, `feat/items-ux`,
`chore/locale-parity`, `test/flb-slider`) sind **leer** — die Lanes starben am
Anthropic-Kontingent, bevor sie committen konnten. Die Aufträge dazu stehen in
§5 und können unverändert neu vergeben werden.

---

## 4. Aktiver Auftrag von codex (hat Vorrang vor der Politur)

Alle drei Spielmodi bekommen ein natives Finale.

- Die Anzeige zeigt die Teamplatzierung; Tiefsee ohne Teams zeigt die
  Rennplatzierung. Das Spielerhandy zeigt die persönliche Platzierung.
- Ein Host-Knopf „Gesamtrangliste" öffnet das vorhandene `Podium`/`RecapSequence`;
  „Zurück" zeigt das Finale ohne erneute Animation.
- Host, Anzeige und Satellit wechseln synchron.

Vom Owner bereits entschieden, **nicht erneut fragen**: Die Ergebnisansicht
*ersetzt* das Finale (kein Overlay), und Host, Beamer und Satellit laufen
synchron.

Technische Richtung: das bestehende `game:experience` erweitern, kein neues
Top-Level-Ereignis; Host-Aktion über `manager:showLeaderboard`; nur die sichere
`GameResultPlayer`-Projektion übertragen, **niemals rohes `FinishedData`**;
Endansicht und Revision im Snapshot festhalten, damit ein Wiederverbinden in
allen drei Modi funktioniert; die Pixi-Szene beim Ansichtswechsel montiert
lassen und nur pausieren/verbergen, nicht neu erzeugen.

Berührte Stellen: `ExperienceDisplay.tsx`, `useManagerGameSession.ts`,
`party/manager/$gameId.tsx`, `display/play.tsx`, `satellite/$gameId.tsx`,
`rust/server/src/socket/status_emit.rs`, `socket/manager/game_state.rs`,
`state/snapshot.rs`.

Zuschnitt in fünf Pakete, Paket 1 zuerst, danach 2–5 parallel: (1) Wire-Vertrag,
(2) Server/Snapshot/Wiederverbinden, (3) gemeinsame Presenter-Hülle und Routen,
(4) Finale aller drei Modi, (5) Spieler-Ende und E2E. Nach Paket 1 und nach der
Gesamtintegration prüft `codex-gpt5-spark` (Modell `gpt-5.3-codex-spark`)
unabhängig gegen den Diff.

---

## 5. Warteschlange (von oben abarbeiten)

1. **`fix/pyr-aura-gold` prüfen und entscheiden.** Die Lane kam nicht mehr zum
   Gate. Selbst fahren: voller Testlauf, `tsc`, Token-Kette, dazu ein Bild aus
   der laufenden App mit Motiv-Zoom auf die rote Figur. Zwei Fragen: steht dort
   eine Ganzkörperfigur mit Maske statt einer schwebenden Maske, und ist der rote
   Ring einem goldenen gewichen? Die 16 Tests aus `test/pyr-figure-aura-red`
   sind das Abnahmekriterium — 5 davon müssen von rot auf grün kippen. Wenn der
   Stand nicht trägt: verwerfen und gegen die Tests neu bauen lassen, `fix/pyr-figure-aura`
   dabei ignorieren (siehe §3).

2. **codex' Finale-Auftrag** (§4) in fünf Paketen vergeben.

3. **E2E: Slider-Schritt.** `e2e/flower-battle.spec.ts:55` kommt bis Schritt 14
   („advance to Q3 slider") und läuft dort in den Timeout. Auth, der
   mgr-1-Dialog und die 17→12-Fragenfilterung sind bereits repariert. Artefakte
   des letzten Fehllaufs liegen unter
   `e2e/test-results/flower-battle-…-chromium/` (Screenshots, `error-context.md`,
   `trace.zip`). Wahrscheinlich fehlt im Helfer die Slider-Interaktion —
   Tastatur ist dort robuster als Ziehen.

4. **Leergelaufene Aufträge neu vergeben** — die Beschreibungen sind vollständig,
   nur die Lanes fehlten:
   - Items-Server-Mechanik: `rust/server/src/socket/items.rs` nimmt
     `player:item:apply` an, loggt und verwirft es („NO-OP" steht im Code).
     Bestand serverseitig führen, `push-down` wendet eine Stufe Rückstoss an
     (nie unter die unterste), `skip` überspringt die Frage, Ablehnung muss beim
     Client ankommen, `player_token` prüfen.
   - Pyramiden-Vordergrundebene: neuer Sub-Controller nach dem Muster von
     `pyramid-birds.controller.ts`, dunkle Blätter und Ranken am Bildrand, die
     Kletterpfade bleiben frei.
   - Tiefsee-Mittelwasser: die grosse leere Fläche oben rechts bekommt ferne
     Silhouetten und feine Schwebepartikel, deutlich blasser als das
     vorhandene Plankton am Boden.
   - Item-Bedienung: Bestandsanzeige, Zielauswahl für `push-down` (eigenes Team
     nicht wählbar), Rückmeldung bei Ablehnung, Touch-Ziele ≥ 44 px.
   - Sprachparität: sechs Sprachen tief-identisch halten — **ausschliesslich**
     über `scripts/locale-sync.mjs`, nie die JSON-Dateien von Hand.
   - Szenen-Klänge: vorhandene Dateien an Ereignisse hängen (Aufstieg,
     Führungswechsel, Item, Sieg), Blüten-Battle liefert das Muster.
   - Bildraten-Messung über alle Szenen und Qualitätsstufen; Änderungen nur bei
     belegtem Engpass.

5. **Politur-Runde 3** erst danach, und mit eigener Sichtprüfung statt auf die
   unbestätigten Hypothesen aus §2 zu bauen.

6. **Sicherheitsbefund, Owner-Entscheidung nötig:** Das `origin`-Remote trägt
   ein Zugriffstoken im Klartext in `.git/config`, und `credential.helper store`
   legt Zugangsdaten unverschlüsselt ab. Bestand, nicht neu — aber eine Rotation
   des Gitea-Tokens ist angeraten (`claude-secret`, danach Remote auf einen
   Credential-Helper umstellen).

---

## 6. Lane-Regeln (heute geschärft)

Die Worktree-Disziplin steht jetzt host-weit in
`~/.claude/agents/_worktree-setup.md` und ist in 49 schreibfähige
Lane-Definitionen, `~/.codex/AGENTS.md`, `~/.grok/AGENTS.md`,
`~/.gemini/GEMINI.md` sowie die Projektdateien `.cursorrules` und `.clinerules`
gesynct. Kern: eigener Worktree mit vorherigem `git fetch`, niemals im geteilten
Haupt-Tree arbeiten, **niemals `pnpm install` im Worktree** (`node_modules` ist
ein geteilter Symlink — ein Install legt parallele Lanes lahm), Exit-Codes nie
hinter einer Pipe messen.

Was heute schiefging und warum die Regeln so lauten:

- Eine Lane meldete DONE für 250 Zeilen Code, der nichts zeichnete. Tests waren
  grün, weil sie nur Positionslogik prüften. → Beweisbild aus der laufenden App
  mit Motiv-Zoom ist Pflicht, sonst zählt „fertig" nicht (R5/R6/R7).
- Zwei Tests behaupteten „kein `teamTint`" und blieben grün, während der Code
  nachweislich teamgetönt zeichnete — die Assertion griff an der
  Pixi-Datenstruktur vorbei. → Ein Test für noch nicht umgesetztes Verhalten
  MUSS heute rot sein; wer ihn schreibt, weist die rote Meldung nach.
- Eine Lane installierte trotz Verbot im Worktree und meldete danach BLOCKED.
- Eine Lane arbeitete im Haupt-Tree statt im Worktree.

Nach jedem schreibenden Auftrag: `claude-wp-verify --branch <branch> --base main`.
Ein leerer Branch-Diff bei gleichzeitiger Fertigmeldung ist eine Falschmeldung.

Kontingente (Stand heute Abend): Anthropic-Lanes bis 1:20 Uhr gesperrt, grok
erschöpft. codex läuft mit `gpt-5.6-sol` (xhigh) — die Modellwahl steht in
`~/.codex/config.toml`. Über cursor sind `gpt-5.6-sol-*` und `gpt-5.6-luna-*` bis
`-max` erreichbar (`cursor-agent --list-models`). Vor jeder Welle
`claude-quota-healthmap` fragen.

---

## 7. Kommandos

```bash
# Gates (Exit-Code nie hinter einer Pipe messen)
./node_modules/.bin/tsc --noEmit -p packages/web > /tmp/t.out 2>&1; echo $?
cd packages/web && ./node_modules/.bin/vitest run          # von hier: ./node_modules, NICHT ../../
bash rust/gate.sh
pnpm tokens:validate && pnpm tokens:hex-lint

# Live-Diagnose am Twin (startet ein echtes Spiel und liest die Konsole mit)
cd .ds-sync && node diag-pyramid-live.mjs
cd .ds-sync && node diag-deepsea-live.mjs

# E2E gegen den Twin — zwingend aus e2e/ heraus, sonst kollidieren zwei
# Playwright-Installationen ("did not expect test.describe() to be called here")
cd e2e
set -a && . /root/.razzoozle-e2e-env; export E2E_PW="$RAZZOOZLE_ADMIN_PW"; export E2E_BASE_URL=https://rust.razzoozle.xyz; set +a
./node_modules/.bin/playwright test --config playwright.config.ts flower-battle --timeout 180000

# Auslieferung
journalctl -u razzoozle-rust-cd.service -n 20 --no-pager
```

Owner-Dateien nicht anfassen: `.claude/state/HANDOFF.md`, `AGENTS.md`,
`CLAUDE.md`, `docs/handoff/GROK-DONE-BOARD.md`.
