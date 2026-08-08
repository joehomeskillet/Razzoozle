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
- Der Integrationsbranch enthält bis einschließlich 515faec77 die unabhängig
  grünen Locale- und Masked-Maya-Commits.
- Kein Fetch, Push, Remote-Listing oder Deploy bis eingebettetes Gitea-Credential
  und über Prozessargumente exponiertes Cursor-Credential rotiert sind.
- E2E_PW fehlt; authentifiziertes Live-E2E nicht als bestanden melden.
- Alle Shell-Kommandos mit rtk; entscheidende Ausgaben mit rtk proxy.
- GitNexus-Impact vor Symbol-Edits; detect_changes vor Commit/Integration.

Verifizierter Integrationsstand:

- Masked Source-Kette fdddac1cb, e8cc71c21, 96ac623e0, c9350ef43, 0e20561ed
  ist lokal als 7de1d269c, 3b705c506, 086e1a8ff, 61340a058, 515faec77 integriert.
- Unabhängiges Review READY; strikte R2-Mutation PASS ohne A-Überlebende.
- Frische Gates: 63/63 fokussiert, 177/177 Rendering, 254/254 Pyramid, Web-tsc 0,
  Oxlint 0/0, diff-check sauber. Token-Kette komplett Exit 0; ai-audit meldet
  70 bestehende Hinweise und Kontrast 0 bekannt/0 neu; keine Mutation.
- Combined GitNexus result: HIGH, 20 changed symbols, 14 changed files,
  9 render flows.
- Locale-sync/parity/i18n grün, Node-Tests 4/4, Status sauber.
- packages/web/node_modules-Symlink ist nur gitignorierte Worktree-Infrastruktur.
- Commit 8353b2d918418a4460328027c03a627ce2e53692 vom fremden
  feat/mayafig-1-vector-maya niemals verwenden oder still zurücksetzen.

Nächste Aufgabe:

1. Prüfe Shared main und Integrations-HEAD read-only gegen R2-Handoff.
2. Lege dem Owner die drei folgenden STOP-Gates vor; keine davon selbst
   entscheiden oder integrieren.
3. Kein Push/Deploy.

Danach STOP-Gates dem Owner vorlegen:

- Foreground d95c49e72: neuester WP gegen bindendes Motiv-Budget 0.
- Deep 7826e3a67: Shim entfernen; TrenchScene-Wiring ist GitNexus-HIGH.
- Aura 4261f4a85: Cheer-Alpha-Takt und reducedMotion-OFF-Re-Arm entscheiden.

Orca/OpenCode ist bereits als agentischer Edit-Provider eingerichtet. Modellwahl:

    opencode-fleet run --agent orca-coder --model orcarouter/orcarouter/free "<WP>"

Die Orca-Free-Pfade sind am Checkpoint serverseitig erschöpft und bis
2026-08-09T21:29:50Z markiert. Nicht in eine Quota-Schleife laufen; anderen
Autor/Provider nach Healthmap wählen. Keine Secrets in Prompts oder Reports.

UI/UX Pro Max ist hostweit unter /root/.codex/skills/ui-ux-pro-max installiert,
Codex-adaptiert und ab dieser neuen Session verfügbar. Schema, 36/36 Tests und
2/2 Smoke-Proben sind grün. Suche ist read-only. Persistieren nur in
vertrauenswürdige, symlink-freie Projektwurzeln mit einfachen einzeiligen Namen;
--force nur nach ausdrücklicher Freigabe. Nicht als Repo-Commit darstellen.
