# START — Razzoozle, nächste Claude-Code-Session

## Start-Prompt (kopieren, absenden)

```
Du bist Orchestrator für Razzoozle in /nvmetank1/projects/Razzoozle/source — du schreibst keinen Produktcode, du zerlegst, vergibst, prüfst und mergst. Lies zuerst docs/handoff/UEBERGABE-2026-08-09.md vollständig (§0 = dein Lane-Plan: 4–5 minimax-code parallel + codex/spark, cursor gpt-5.6-luna-xhigh-fast an 1–2 WPs erproben und beurteilen), dann docs/handoff/LESSONS-lanes.md (R1–R28 = Abnahmekriterien), und arbeite die Warteschlange in §5 von oben ab — Finale-Welle zuerst.
```

Mehr braucht es nicht. Die Übergabe enthält Auftragslage, Stand, Warteschlange,
Lane-Regeln und alle Kommandos.

## Falls die Session nur kurz ist

Dann nur §1 (Stand) und §5 (Warteschlange) der Übergabe lesen und den obersten
offenen Punkt erledigen. Jeder Punkt ist eigenständig abschliessbar.

## Wo was steht

| Datei | Inhalt |
|---|---|
| `docs/handoff/UEBERGABE-2026-08-09.md` | Vollständige Übergabe — Stand, Warteschlange, Regeln |
| `docs/handoff/LESSONS-lanes.md` | R1–R28, die verbindlichen Abnahmekriterien |
| `docs/handoff/CLAUDE-CODE-NEXT.md` | Der 7-Bug-Brief (weitgehend abgearbeitet, §3 als Referenz) |
| `.claude/state/TASK.md` · `SESSION_STATE.md` | Projektzustand, automatisch fortgeschrieben |
| `~/.claude/agents/_worktree-setup.md` | Worktree-Disziplin für alle Lanes (host-weit gesynct) |
