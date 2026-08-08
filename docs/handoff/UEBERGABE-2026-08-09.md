# Übergabe — Razzoozle, Stand 2026-08-09 (Nacht, nach codex-Integration)

Adressat: die nächste Claude-Code-Session. Diese Datei ist selbsttragend — wer
sie liest, kann ohne Rückfragen weiterarbeiten.

`main` steht auf `8bfe7f74a`, lokal und auf `origin` identisch, alle Gates grün
(tsc 0, 2549 Vitest, Token-Kette 0). Der Live-Twin https://rust.razzoozle.xyz
zieht sich diesen Stand automatisch (`razzoozle-rust-cd.timer`, ~5 Minuten).

## 0. Rolle und Lane-Plan der neuen Session (Owner-Direktive)

**Du orchestrierst — du schreibst keinen Produktcode.** Zerlege in Mikro-WPs
(1 WP ≈ 1 Datei ≈ <150 geänderte Zeilen), vergib parallel, prüfe adversarisch,
merge selbst. Lanes laut Owner:

- **4–5 minimax-code-Sessions parallel** (MiniMax-M3, Token-Plan) — die
  Arbeitspferde für Implementierung.
- **codex-Lanes** (`codex-gpt5` mit `gpt-5.6-sol` xhigh, dazu `codex-gpt5-spark`
  mit exakt `gpt-5.3-codex-spark` — sehr schnell, ideal als Test-Schreiber und
  Diff-Reviewer nach jeder Integrationsstufe).
- **cursor: `gpt-5.6-luna-xhigh-fast` AUSPROBIEREN und beurteilen** — der Owner
  will wissen, wie gut diese Stufe arbeitet. Gib ihr 1–2 echte WPs und notiere
  das Urteil (Qualität, Tempo, Regeltreue) im Abschlussbericht.
- Vor jeder Welle `claude-quota-healthmap`; Anthropic-Lanes waren bis 1:20 Uhr
  gesperrt, minimax/codex/cursor haben eigene Kontingente.

**codex' Recovery-Arbeit ist integriert** (Merge `8bfe7f74a`): Figur-Default
„masked" (Ganzkörper-Maya mit Maske) an allen drei Stellen, gehärtete
Pyramiden-Tests, Plural-Schlüssel in sechs Sprachen.

**spark-Nachreview des Merges liegt vor: WAVE-REVIEW: FINDINGS(1).**
Default-Umstellung sauber (alle drei Stellen, explizite Modi erreichbar, kein
`sprite.tint` auf vorgefärbten Texturen), Tests prüfen beobachtbares Verhalten,
kein Konflikt mit Tweens/Pickups. **Blockierender i18n-Befund:** Die
Basisschlüssel `players`, `questions` und `studentCount` in
`packages/web/src/locales/*/manager.json` haben inkonsistente Semantik über die
Sprachen — de/en führen sie als Singular ohne `{{count}}`, es/fr/it/zh als
Plural (teils mit `{{count}}`); de hat bei `studentCount` zudem identische
`_one`/`_other`-Werte. Code, der den Basisschlüssel als einheitlichen Fallback
rendert, zeigt je Sprache anderes. → Als kleines WP vergeben: Semantik pro
Schlüssel vereinheitlichen (Basis = Fallback OHNE `{{count}}`, Zählformen nur
in `_one`/`_other`), NUR über `scripts/locale-sync.mjs`, nie JSON von Hand.
Voller Report: `claude-wp-report list`, Eintrag `auto-…-spark-rev`.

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

| Branch | Zustand |
|---|---|
| `integrate/cc-f347-recovery` | **INTEGRIERT** als `8bfe7f74a` — erledigt |
| `test/pyr-figure-aura-red` | 16 Abnahmetests. Nach der codex-Integration sind die masked-Tests grün; **nur die 3 Aura-Tests sind noch rot** (drei Strokes 9.5/5.5/2.6, Glint, kein teamTint). NICHT nach main mergen, bevor der Ring implementiert ist — die Suite wäre sonst rot. |
| `fix/aura-gold-impl` | Worktree `.claude/worktrees/aura-gold`. Eine luna-Lane hatte beim Session-Ende die RED-Tests gemergt, Implementierung evtl. als wip-Commit gesichert — Branch-Log prüfen, dann fertigbauen oder neu vergeben. |
| `feat/finale-wire` | Worktree `.claude/worktrees/fin-wire`. WP1-Lane (Wire-Vertrag) war mitten in `rust/protocol/src/experience.rs`; wip-Commit evtl. gesichert — prüfen, weiterführen oder neu vergeben (Auftragstext in §4a). |
| `fix/pyr-aura-gold` | nur die RED-Tests, keine Implementierung — kann zugunsten von `fix/aura-gold-impl` entfallen |
| `fix/pyr-figure-aura` | **defekt, nicht mergen**: `redrawAura()` nutzt `AURA_WIDTH`/`teamTint`, die Konstante ist gelöscht |

Die übrigen am 2026-08-08 erzeugten Branches (`feat/items-engine`,
`feat/pyr-foreground`, `feat/ds-midwater`, `feat/items-ux`,
`chore/locale-parity`, `test/flb-slider`) sind **leer** — die Lanes starben am
Kontingent. Aufträge stehen in §5, unverändert neu vergeben.

### 4a. Finale-Welle: WP1-Auftragstext (bei Neuvergabe wörtlich verwendbar)

WP1 = Wire-Vertrag, MUSS vor WP2–5 fertig sein: Bestehendes
`game:experience`-Envelope ADDITIV um die Terminal-View erweitern (Finale der
Szene vs. Gesamtrangliste) plus sichere Ergebnis-Projektion — es gibt bereits
`GameResultPlayer` in `rust/protocol/src/results_display.rs`
(WIEDERVERWENDEN); rohes `FinishedData` (`rust/protocol/src/status.rs`) darf
NIE auf den Draht. Host-Aktion `manager:showLeaderboard` (Konstante +
Rust-Typ + Payload; prüfen, ob ein Toggle-Feld die kleinere Lösung ist).
ts-rs-Bindings regenerieren (Freshness-Check in `rust/gate.sh` muss grün
sein). Serde-Roundtrip-Tests RED→GREEN. Abschluss: Vertragsdatei
`docs/design/finale-wire-contract.md` (jedes Feld ein Satz, Beispiel-Envelope
pro Modus) — WP2–5 arbeiten NUR gegen diese Datei. Danach spark-Review des
Vertrags, erst dann WP2–5 parallel vergeben (Zuschnitt in §4).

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

1. **Finale-Welle: WP1 IST GEMERGT — mit spark-Review starten, dann WP2–5.**
   Der Wire-Vertrag ist auf main (Merge von `feat/finale-wire`, Commit
   885dfcac0): `manager:showLeaderboard` in beiden constants,
   `TerminalViewKind`, `GameResultPlayerProjection`, `FinalResultsProjection`,
   `ExperienceTransition.terminal_view` als additives `Option`-Feld, Bindings
   regeneriert (Freshness-Check grün), Rust-Gate GO, 2565 Vitest grün.
   **Ein Mangel:** die Vertragsdatei `docs/design/finale-wire-contract.md`
   fehlt. Erster Zug der neuen Session: spark (exakt `gpt-5.3-codex-spark`)
   reviewt den Vertrag am Diff (`git show 885dfcac0` + Merge) UND schreibt
   dabei die Vertragsdatei (jedes Feld ein Satz, Beispiel-Envelope pro Modus).
   Erst nach spark-Freigabe WP2–5 auf 4 minimax-Lanes parallel (Zuschnitt §4):
   Server/Snapshot/Reconnect · Presenter-Shell+Routen · Finale aller drei
   Modi · Player-Ende+E2E.

2. **ERLEDIGT — Gold-Ring ist auf main.** `fix/aura-gold-impl` wurde vor dem
   Neustart fertig (luna-max-fast), vom Orchestrator verifiziert und gemergt:
   alle 2565 Tests grün inkl. der 16 Abnahmetests, tsc 0, Token-Kette 0,
   Sichtprüfung per Motiv-Zoom bestätigt (Ganzkörper-Maya mit Maske, goldener
   Führungs-Marker statt rotem Ring). Wichtig fürs Verständnis: die
   Preview-Seite `pyramid-preview.html` hat einen EIGENEN `mask`-Fallback
   (`packages/web/src/dev/pyramid-preview-main.ts:58`) — wer den
   Produktions-Default sehen will, hängt `&figure=masked` an oder testet im
   echten Spiel. Optionales Folge-WP: den Preview-Fallback auf „masked"
   angleichen, damit Preview und Produktion dasselbe zeigen.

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
