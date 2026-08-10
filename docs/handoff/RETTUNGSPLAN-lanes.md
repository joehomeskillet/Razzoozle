# Rettungsplan — minimax-code- und codex-spark-Lanes (Stand 2026-08-09)

Owner-Auftrag: Plan von Fable, damit Lane-Tode (API-Fehler, Quota, Harness-Crash)
nie mehr Arbeit oder Reports kosten. Anlass: In der Nacht auf den 09.08. starben
fünf Lanes gleichzeitig am Anthropic-API-Fehler; nur committete Arbeit überlebte.

## 1. Diagnose zuerst — was „tot" wirklich heisst

`ListAgents` zeigt laufende Lane-Teammates NICHT zuverlässig an (zweimal
verifiziert: Lanes fehlten in der Liste und lieferten Minuten später Reports).
Ein Totenschein wird ausschliesslich so ausgestellt:

```bash
D=~/.claude/projects/<session-dir>/subagents
stat -c '%y' $D/agent-a<lane>-*.jsonl          # mtime älter als ~3 min UND
tail -1 $D/agent-a<lane>-*.jsonl | jq .type     # letzter Eintrag "user" (tool_result ohne Antwort)
```

mtime frisch ODER letzter Eintrag `assistant` → Lane lebt. Finger weg.

## 2. Recovery-SOP (pro toter Lane, ~2 Minuten)

1. **Stand sichern:** `git log --oneline main..<branch>` + `git -C <worktree> status --porcelain`.
   Uncommittete Reste bleiben liegen (nicht anfassen), committete Arbeit ist der Wiederanlaufpunkt.
2. **Respawn mit Zustands-Übergabe** — Vorlage:

   > FORTSETZUNG: Vorgänger-Lane starb am API-Fehler. Worktree `<pfad>` (Branch
   > `<branch>`, `<n>` Commits) existiert — NUTZE IHN, kein `git worktree add`,
   > NIEMALS `pnpm install`. Lies `git log --oneline main..HEAD` und den letzten
   > Commit-Diff, dann setze den Auftrag fort: <Original-Brief>.

3. **Nie recorden:** Transiente Tode (API/Quota/Harness) gehen NICHT in
   `routing-outcome record` — weder als fail noch als pass.
4. Bei ZWEI Toden derselben Lane auf demselben WP: Lane-Familie wechseln
   (minimax → codex/cursor bzw. spark → sol), Brief unverändert.

## 3. Prävention (steht ab jetzt in jedem Brief bzw. gilt für den Orchestrator)

- **R2 ist die Lebensversicherung:** Commit nach jedem in sich stehenden
  Schritt. Eine Lane, die 45 Minuten ohne Commit arbeitet, ist ein Totalverlust-Risiko.
- **Teil-Reports:** nach jedem Commit `wp-issue report --repo <r> --issue <n>
  --status partial --stdin` mit zwei Zeilen (was steht, was fehlt). Der Report
  überlebt die Lane.
- **Lange CLI-Läufe detached:** Läufe > ~5 min (rust/gate.sh, vitest-Vollsuite,
  minimax-run/codex-exec-Aufträge) via `nohup <cmd> > /tmp/<wp>-run.log 2>&1 &`
  starten und das Log pollen — stirbt der Harness-Agent, läuft der CLI-Prozess
  weiter, und der Nachfolger liest das Log.
- **Sink-Capture nutzen:** Der SubagentStop-Hook spiegelt finale Texte in den
  Sink (`claude-wp-report list`). Verdict-Schlusszeile ist Pflicht, sonst ist
  die auto-summary wertlos.
- **Wächter ab 3 parallelen CLI-Lanes:** ein `session-keeper` pollt
  Transcript-mtimes + Branch-Stände alle ~5 min und eskaliert Stillstand
  > 10 min an den Orchestrator (Watch-Liste = Lane-Name, Transcript-Glob,
  Branch, Worktree).

## 4. Lane-spezifisch

- **minimax-code:** Arbeitspferd der Implementierung. Stirbt der Harness-Agent,
  überlebt ein detached gestarteter `minimax-run`-Prozess — Wiederanlauf liest
  `/tmp/<wp>-run.log` und den Branch. Quota-Limit (Token-Plan) äussert sich als
  429 im Log → `agent-quota-mark-down minimax`, WP an codex/cursor.
- **codex-gpt5-spark (gpt-5.3-codex-spark):** Reviewer/Test-Schreiber, sehr
  schnell — Tode treffen selten mitten im Edit. Review-WPs sind idempotent:
  Respawn einfach neu von vorn (Reviews haben keinen Zwischenstand, der sich
  lohnt). Schreib-WPs wie Vertragsdateien: R2 + Teil-Report wie oben.
- **Erkennungsmerkmal API-Sterbewelle:** mehrere Lanes enden im selben
  ~60-Sekunden-Fenster mit letztem Eintrag `user`. Dann NICHT sofort
  respawnen — 2–3 Minuten warten (eigener Haupt-Loop lebt = API wieder da),
  dann alle in EINER Nachricht neu starten.

## 4b. Nacht-/Abwesenheits-Wache (Nachtrag 2026-08-10, empirisch)

Der stille Nachttod ist real passiert: Lane starb 45 min nach Dispatch,
lag 11 h unbemerkt tot (kein Commit, kein Teilreport), lief morgens von
selbst wieder an. Zwei Konsequenzen:

1. **Jede Lane, die ausserhalb einer aktiven Orchestrator-Sitzung
   weiterlaufen soll, bekommt beim Spawn eine Wache.**
2. **Ein session-keeper-AGENT taugt dafür NICHT** — Harness-Agenten können
   nicht schlafen/loopen und gehen nach einem Poll idle (beobachtet: idle
   nach 2 min). Das funktionierende Muster ist ein **detachtes
   Watchdog-SKRIPT** als Hintergrund-Task (`run_in_background`), dessen
   EXIT den Orchestrator automatisch weckt: Loop mit `sleep 300`, pro
   Runde (a) Sink auf Lane-Report prüfen → exit 0, (b) Transcript-mtime
   > 15 min UND keine neuen Branch-Commits → exit 1 mit Stall-Destillat,
   (c) Laufzeit-Cap ~4 h → exit 2. Vorlage: Session 2026-08-10, Task
   „Watchdog für flowreg-Lane".

## 5. Zuständigkeit

Recovery macht der Orchestrator (Fable) selbst — Lanes reparieren sich nicht
gegenseitig. Der Plan gilt zusätzlich zu LESSONS R1–R28 und ersetzt keine davon.
