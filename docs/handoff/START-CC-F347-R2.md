# Startprompt — Fortsetzung f34706b0 nach Neustart

Arbeite in /nvmetank1/projects/Razzoozle/source als Orchestrator, nicht als
primärer Produktcode-Schreiber. Maximale Parallelität nur mit isolierten,
datei-eindeutigen Worktrees; nur du reviewst, gatest und integrierst.

Pflichtlektüre vor jeder Aktion:

1. /nvmetank1/projects/Razzoozle/source/AGENTS.md
2. docs/handoff/CLAUDE-CODE-PYRAMID-POLISH-HANDOFF-2026-08-08-R2.md
3. docs/design/pyramid-polish-spec.md

Session-Kontext:

- Ursprungssession f34706b0-3f87-43f7-bfe9-907571be5b4c
- main/origin-main lokal: 08e39ee685122f332939567ee42bd80d1b250cb5
- Shared main muss genau diese Owner-Dirties behalten:
  AGENTS.md, CLAUDE.md, untracked docs/handoff/GROK-DONE-BOARD.md
- Integrationsworktree:
  /nvmetank1/projects/Razzoozle/source/.claude/worktrees/integrate-cc-f347
- Integrationsbranch enthält bereits die unabhängig grünen Locale-Commits.
- Kein Fetch, Push, Remote-Listing oder Deploy bis Gitea-Credential rotiert ist.
- E2E_PW fehlt; authentifiziertes Live-E2E nicht als bestanden melden.
- Alle Shell-Kommandos mit rtk; entscheidende Ausgaben mit rtk proxy.
- GitNexus-Impact vor Symbol-Edits; detect_changes vor Commit/Integration.

Erste Aufgabe:

1. Prüfe Shared main, Integration, fix/pyr-masked-default-v2 und
   fix/masked-test-review read-only gegen R2-Handoff.
2. Lasse einen neuen, anderen Schreibautor ausschließlich bestehende explizite
   vector-/sprite-Tests in ClimberView.test.ts mutationsfest machen:
   konkurrierendes masked Asset in beiden; reguläres Sprite-Asset plus
   Identitätsassertion im sprite-Test; keine Duplikat-Tests, kein Produktcode.
3. Unabhängiger Reviewer prüft Diff und Mutationsfestigkeit. Root führt
   ClimberView-, Rendering- und vollständige Pyramid-Tests, changed-file Oxlint,
   diff-check sowie Token-Gates aus.
4. Bei PASS cherry-pickt ausschließlich Root fdddac1cb, e8cc71c21 und
   akzeptierten Testfix in integrate/cc-f347-recovery.
5. Commit 8353b2d918418a4460328027c03a627ce2e53692 vom fremden
   feat/mayafig-1-vector-maya niemals verwenden oder still zurücksetzen.

Danach STOP-Gates dem Owner vorlegen:

- Foreground d95c49e72: neuester WP gegen bindendes Motiv-Budget 0.
- Deep 7826e3a67: Shim entfernen; TrenchScene-Wiring ist GitNexus-HIGH.
- Aura 4261f4a85: Cheer-Alpha-Takt und reducedMotion-OFF-Re-Arm entscheiden.

Orca/OpenCode ist bereits als agentischer Edit-Provider eingerichtet. Modellwahl:

    opencode-fleet run --agent orca-coder --model orcarouter/orcarouter/free "<WP>"

Die Orca-Free-Pfade sind am Checkpoint serverseitig erschöpft und bis
2026-08-09T21:29:50Z markiert. Nicht in eine Quota-Schleife laufen; anderen
Autor/Provider nach Healthmap wählen. Keine Secrets in Prompts oder Reports.
