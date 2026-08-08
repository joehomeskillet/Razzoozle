# Kampagne: bis zur spielbaren Version

**Stand:** 2026-08-07 abends · Autor: Fable (Orchestrator) · Owner-Auftrag:
„wirklich perfekt und lange vorplanen bis zum Schluss — spielbare Version,
Review, jedes Spiel e2e durchgespielt, Screenshots mit Vergleich, kritisch
sein, nach Perfektion streben."

Dieses Dokument ist die **Zielhierarchie über** dem WP-Handoff
(`grok-workhorse-handoff.md` — Rollen und eiserne Regeln gelten unverändert).
Dazu gehört verbindlich: **`LESSONS-lanes.md` lesen vor jedem WP, anhängen nach
jedem WP.**

---

## 0. Das Endziel — Definition „spielbare Version" (messbar)

Die Kampagne ist fertig, wenn ALLE sechs Punkte halten:

1. **Jeder der drei Experience-Modi einmal komplett durchgespielt, als
   wiederholbare e2e-Spec, grün:** Manager-Login → Quiz „E2E All Types" →
   Experience-Modus gesetzt → 2 Spieler joinen → alle Fragen beantwortet →
   `game_complete` → Szenen-Finale sichtbar → **Podium erreicht das Display**.
   Blüten-Battle hat das bereits (`e2e/flower-battle.spec.ts`, 24 Schritte,
   FLB-T6). Pyramide und Tiefsee brechen heute nach Q4 ab — das ist die Lücke.
2. Klassik-Modus (`e2e/answer-flow.spec.ts`) bleibt grün.
3. In keinem Durchlauf Konsolen-Fehler (404-favicon ausgenommen).
4. **Screenshot-Vergleichsblatt** (§3) aller vier Schlüsselmomente × drei
   Szenen liegt vor und ist von agy **kritisch** gegen die Referenz abgenommen —
   null offene KRITISCH-Findings.
5. `pnpm verify` grün · `bash rust/gate.sh` GO · `pnpm tokens:validate` +
   `tokens:hex-lint` ohne Befund.
6. Pro Modus mindestens ein Reconnect-Pfad e2e belegt (Spieler-Handy verliert
   Verbindung mitten im Spiel, kommt zurück, sieht seinen personalisierten
   Stand).

**Vorbedingungen für alle Durchspiel-Specs** (einmal einrichten, dann stehen
lassen): twins laufen extern · `E2E_PW` gesetzt · Quiz via
`upsert-quiz.mjs` eingespielt (W0a). Runner: `pnpm exec playwright test
--config e2e/playwright.config.ts <spec>` aus dem Repo-Root.

---

## 1. Wellenplan (Reihenfolge = Abhängigkeit)

### W0 — laufende Pakete abschliessen (kein Neustart nötig)
`conf-1` (Confidence-Wette, 5 Commits) · `tens-1` (Schlussrunden ×2) ·
`pyratio-1` (lastRatio-Anzeige) · `dspol-7` (bioGlow) · `dsprev-1` (HUD in
Preview) · `pyratm-2` (Bewohner — Branch + `wip/pyratm-2-maintree-rescue`
konsolidieren). Offenheit prüfen: `claude-wp-report get --wp-id <id>` +
`git log --oneline main..<branch>`. Verwaiste Pakete übernehmen wie im
Handoff §3 beschrieben.

### W1 — Ziel-WPs der sechs Gebiete
Kommt aus der agy-Planung mit grok-Ausführbarkeits-Review (läuft):
`docs/handoff/grok-goals.md`. Gebiete: Pyramide visuell · Tiefsee visuell ·
Referenz-Politur Blüten-Battle · Spielmechanik sichtbar · Qualitätsnetz ·
Fluss-Härtung. Jedes WP dort trägt Lane, Port, dependsOn.

### W2 — Durchspielbarkeit (die zwei grossen Lücken)

**WP-E1 · `pye2e-full`** · Branch `test/pye2e-full-playthrough` · Lane
grok-build · e2e-Vorbedingungen oben.
- **Vorbild ist `e2e/flower-battle.spec.ts` (FLB-T6) — Struktur spiegeln,
  nicht neu erfinden.** Die Host-/Join-/Setup-Helfer liegen in
  `e2e/helpers/flower-battle.ts`; was davon modus-neutral ist (Login, Quiz
  wählen, Spieler joinen, Frage beantworten), **importieren statt kopieren**.
  Exportiert der Helper etwas nicht: Export ergänzen (additiv, FLB-Spec darf
  sich nicht ändern — vorher/nachher grün laufen lassen).
- Neue Datei `e2e/pyramid-full.spec.ts`: Modus `pyramid_climb` + Team auto →
  Q1..Q10 → `game_complete` → Assertions: Krönung sichtbar (der
  Sieger-Kletterer wechselt die Pose — `getE2EIdentity()` der Szene um einen
  additiven Zähler erweitern, falls nötig; Layer-Labels NICHT anfassen) →
  Display zeigt Podium (Testid aus `play.tsx`-Podium-Pfad).
- Bestehende `e2e/pyramid.spec.ts` (Preview-Ebene) bleibt unverändert daneben.
- Gate: beide Pyramid-Specs + FLB-Spec grün, tsc sauber.

**WP-E2 · `dse2e-full`** · Branch `test/dse2e-full-playthrough` · Lane
minimax-code · identisches Muster für `deep_sea`: neue
`e2e/deep-sea-full.spec.ts`, Q1..Q10 → Zieleinlauf-Assertion (Sparkle-Moment
oder additiver Identity-Zähler) → Podium. `e2e/deep-sea.spec.ts` bleibt.

**WP-E3 · `conf-e2e`** · dependsOn: [conf-1, WP-E1] · Lane grok-build ·
Confidence-Schritt in `pyramid-full.spec.ts` ergänzen: vor einer Auflösung
stimmen beide Spieler High/Low, Assertion auf den Einsatz-Ausschlag im
Punktestand. Erst planbar im Detail, wenn conf-1 gemerged ist — agy schreibt
dann die exakten Testids nach.

**WP-E4 · `rece2e-1`** · dependsOn: [WP-E1] · Lane minimax-code · Reconnect-
Pfad je Modus: Spieler-Kontext schliessen, neu öffnen, personalisierter Stand
da (`deep_sea_player_status` / Pyramiden-Pendant). Ein Test pro Modus, im
jeweiligen full-Spec als eigener test()-Block.

### W3 — Screenshot-Vergleich und Kritik (§3-Protokoll)
**WP-S1 · `shotsheet-1`** · Lane orca-coder (deepseek-flash) · Branch
`test/shotsheet-1` · Script `scripts/shot-sheet.mjs`: fährt für jede Szene die
vier Schlüsselmomente ab (§3), legt PNGs unter
`docs/screenshots/sheet/<szene>-<moment>.png` ab und montiert pro Szene ein
Vergleichsblatt (PIL/python3 ist auf dem Host; alternativ reines
Nebeneinander-Compositing in Node mit vorhandenen Mitteln — keine neue
Dependency).
**WP-S2 · `critique-1`** · dependsOn: [WP-S1] · agy (Reviewer-Rolle) ·
Kritik-Durchgang §3.2. Ergebnis: Findings-Liste KRITISCH/WICHTIG/SCHÖN, jede
mit Bildverweis. KEINE Fixes im selben WP.

### W4 — Fix-Welle aus der Kritik
Der Orchestrator schneidet aus den KRITISCH+WICHTIG-Findings Mikro-WPs
(Handoff-Format) und verteilt auf grok/minimax/orca. Nicht vorab planbar —
der Rahmen steht, die Inhalte kommen aus W3.

### W5 — Endabnahme
Alle sechs Endziel-Punkte (§0) nacheinander abhaken, jede Behauptung mit
Beleg (Spec-Läufe verbatim, Bilder, Gate-Ausgaben). Dann Owner-Demo:
Startprompt „ein Spiel pro Modus live durchspielen", echte Geräte-Simulation
(Manager + Display + 2 Handys als vier Browser-Kontexte).

---

## 2. Wer macht was (unverändert aus dem Handoff, hier nur die Kampagnen-Sicht)

- **minimax-code ist das primäre Work-Horse (Owner-Direktive 2026-08-08):**
  aggressiv und parallel als Subagent auf alles Ausführbare — das `lane`-Feld
  der WPs ist ab jetzt eine Empfehlung, minimax darf jedes Executor-WP nehmen.
  grok-build bleibt zweites Work-Horse (vorwärts; minimax rückwärts bzw. nach
  Orchestrator-Zuteilung, nie dasselbe WP).
- **agy plant und prüft ALLES:** jeder neue Plan entsteht bei agy, jeder
  fertige Branch geht durch agy-Review, die Politur-Kritiken fährt agy.
- **agy** plant neue WPs (W1 läuft, W4 kommt) und fährt die Kritik-Durchgänge
  (WP-S2, Endabnahme-Review). Jeden agy-Plan reviewt grok auf Ausführbarkeit,
  BEVOR gebaut wird.
- **orca-Lanes** nehmen kleine/mechanische WPs (Free-Kontingent bis 28.08.
  aufbrauchen).
- **Der Orchestrator merged immer selbst**, prüft `claude-wp-verify`, schneidet
  W4 und führt die LESSONS-Destillate.

---

## 3. Screenshot-Vergleichsprotokoll (Pflicht in W3 und W5)

### 3.1 Die vier Schlüsselmomente (identisch je Szene, dichte Besetzung)
| Moment | Parameter | Was das Bild zeigen muss |
|---|---|---|
| M1 Start | `?players=30` bzw. `?teams=4` | Szene komplett geladen, Atmosphäre läuft |
| M2 Mitte | dito, nach ~5 s | Bewegung sichtbar verschieden von M1 (Diff-Pixel > 0) |
| M3 Finale-Flanke | `&phase=game_complete`, Serie 420–1600 ms | der Sieg-Moment ist AUF dem Bild (Serie, nie Einzelbild — R14) |
| M4 Ruhe danach | Serie-Ende 2200 ms | Effekte abgeklungen, nichts hängt |

### 3.2 Kritik-Regeln (für agy — „kritisch sein" ist Owner-Auftrag)
- Referenz ist Blüten-Battle. Jede Abweichung nach unten wird benannt, auch
  wenn sie „okay" aussieht: Tiefenstaffelung, Dichte, Lesbarkeit bei 30,
  Sieg-Deutlichkeit, Übergänge.
- Pro Szene mindestens **drei** konkrete Verbesserungen nennen — „ist gut so"
  ist als Gesamturteil unzulässig, Perfektion ist der Auftrag. Einstufung
  ehrlich: nicht alles ist KRITISCH.
- Jedes Finding referenziert das Bild und die Stelle (Crop-Koordinaten oder
  beschriebener Bereich), damit daraus ein WP schneidbar ist.
- Vergrösserte Crops für alles unter ~50 px (R13).

---

## 4. Lesson-Learning (Pflichtmechanik)

1. `LESSONS-lanes.md` **lesen vor jedem WP** — die Regeln R1–R17 sind
   Abnahmekriterien.
2. **Anhängen nach jedem WP** (max drei Zeilen, Format steht in der Datei).
   Auch Planungs- und Review-WPs hängen an, wenn sie etwas gelernt haben.
3. Der Orchestrator destilliert nach jeder Welle: neue Zeilen → Regeln
   (nummeriert weiter), Duplikate raus, hartnäckige Muster → Startprompts der
   Lanes.
4. Ein WP, dessen Fehler bereits als Regel dokumentiert war, geht mit Verweis
   auf die Regel zurück — ohne neue Diskussion.

---

## 5. Start-Prompts (ersetzen die aus dem Handoff §5)

> **Kanonische Fassung:** `docs/handoff/START-grok.md` — dort liegt der
> copy-paste-fertige Prompt inkl. minimax-Abweichung. Die Blöcke unten sind
> die Kurzfassung.

### grok-build
```
Repo: /nvmetank1/projects/Razzoozle/source

Lies in dieser Reihenfolge, vollständig:
1. docs/handoff/grok-campaign.md   (Ziel + Wellen — du stehst in der niedrigsten offenen Welle)
2. docs/handoff/grok-workhorse-handoff.md §2 (eiserne Regeln)
3. docs/handoff/LESSONS-lanes.md   (Regeln R1-R17 sind Abnahmekriterien)

Deine Rolle: Executor, kein Planer. Arbeite die WPs der niedrigsten offenen
Welle VORWÄRTS ab (W0-Reste zuerst; Offenheit prüfen: claude-wp-report get
--wp-id <id> und git log --oneline main..<branch>). W1-WPs stehen in
docs/handoff/grok-goals.md, sobald vorhanden.

Pro WP: eigener Worktree · früh committen · NIE auf main committen (R1: vor
jedem Commit git branch --show-current) · Gates fahren · Sichtprüfung SELBST
(R7), Flanken als Serie (R14), kleine Formen vergrössert (R13) · LESSONS
anhängen · Report via claude-wp-report save, letzte Zeile
WP-REPORT: DONE|BLOCKED — <eine Zeile>.

Unklar oder zweimal gescheitert: BLOCKED mit Zustand melden (R17), nächstes WP.
```

### minimax-code
Identisch, mit zwei Abweichungen: **RÜCKWÄRTS** durch die WP-Liste der
jeweiligen Welle (nie dasselbe WP wie grok), und GitNexus ist für diese Lane
gesperrt.

### antigravity-agy
```
Repo: /nvmetank1/projects/Razzoozle/source
Lies grok-campaign.md + grok-workhorse-handoff.md + LESSONS-lanes.md.
Deine Rolle: Planer und Reviewer, kein Massen-Implementierer.
(a) REVIEW fertiger Branches: git diff main..<branch> gegen das WP — Scope,
Hex-Verbot, eingefrorene Verträge, und das Hauptfehlermuster R4/R5 (berechnet
aber nie angezeigt / Demo-Daten statt Render-Änderung). Verdikt
APPROVE|FINDINGS mit konkreten, WP-schneidbaren Punkten.
(b) PLANE auf Anforderung neue WPs im Handoff-§4-Format — jeder Plan geht vor
der Umsetzung an grok zum Ausführbarkeits-Review.
(c) KRITIK-Durchgänge nach §3.2 der Kampagne: Referenz ist Blüten-Battle,
mindestens drei Verbesserungen pro Szene, ehrlich eingestuft.
```
