# R2-Handoff: Claude-Code-Session f34706b0

Stand: 2026-08-08, Neustart-Checkpoint

## Identität

- Session: f34706b0-3f87-43f7-bfe9-907571be5b4c
- Titel: Razzoozle Pyramiden-Szene: Design-Synthese und Sprite-Fehler beheben
- Modus: interactive
- Socket: uds:/tmp/cc-socks/593232.sock
- Repository: /nvmetank1/projects/Razzoozle/source
- Rolle: Orchestrator. Produktcode nur durch isolierte Worker; nur Orchestrator integriert.

Dieses R2-Dokument ersetzt für diese Fortsetzung die älteren, zeitlich überholten
Pyramid-Handoffs. Alte Dateien bleiben als historische Evidenz erhalten.

## Sicherer Ausgangszustand

- Shared main und lokaler Tracking-Ref origin/main:
  08e39ee685122f332939567ee42bd80d1b250cb5
- Shared main enthält ausschließlich bereits vorhandene Owner-Dateien:
  - geändert: AGENTS.md
  - geändert: CLAUDE.md
  - untracked: docs/handoff/GROK-DONE-BOARD.md
- Diese drei Pfade nicht ändern, stagen, löschen oder zurücksetzen.
- Kein Fetch, Push oder Remote-Listing: eingebettetes Gitea-Credential wurde
  festgestellt und muss zuerst rotiert werden. Keinen Credential-Wert protokollieren.
- E2E_PW ist nicht gesetzt. Authentifiziertes Live-E2E bleibt BLOCKED.
- Am Checkpoint laufen keine Task-Worker-Prozesse mehr.

Der versehentliche Deep-Sea-Write im Shared Main wurde non-destruktiv gesichert:

- Branch: recovery/cc-f347-deep-sea-leak
- Commit: 1d9b675d77a6fc516949bdd83ad296eecbfc276e
- Worktree: .claude/worktrees/recovery-cc-f347-deep-sea-leak

## Integrationsbranch

- Worktree: .claude/worktrees/integrate-cc-f347
- Branch: integrate/cc-f347-recovery
- HEAD vor diesem Dokument: 5af9a71fa0834a339bee654e4d60cf6969fc840d
- Branch war sauber.

Bereits integriert und unabhängig geprüft:

1. 6282f9f59 — chore(i18n): sync manager plural keys
2. 5af9a71fa — fix(i18n): add Chinese person classifiers

Locale-Beweise: sechs gültige manager.json-Dateien, 931 Deep-Keys je Locale,
Placeholder-Vertrag grün, Runtime-Proben 0/1/2 korrekt, locale-sync grün,
4/4 Tests grün, i18n-check grün, diff-check grün. Chinesisch nutzt nun
{{count}} 名玩家 und {{count}} 名学生.

## Branch-Matrix

### Masked Maya — fast fertig, noch nicht integrieren

- Branch: fix/pyr-masked-default-v2
- Commits:
  - fdddac1cb — fix(pyramid): default climbers to masked sprites
  - e8cc71c21 — test(pyramid): simplify masked default coverage
- Worktree sauber.
- Root-Gates: Pyramid-Rendering 177 Tests grün; vollständige Pyramid-Suite
  254 Tests grün; changed-file Oxlint grün.
- Kombinierte GitNexus-Analyse meldete HIGH mit neun Render-Flows. Warnung
  wurde dem Owner offengelegt.
- Blocker vor Cherry-Pick: bestehende explizite vector- und sprite-Tests sind
  nicht mutationsfest. Beide brauchen konkurrierende masked Assets; sprite
  muss zusätzlich reguläres Asset bereitstellen und dessen Identität prüfen.
- Sauberer Fix-Worktree fix/masked-test-review steht noch auf e8cc71c21.

Wichtig: AGY verletzte die Pfadsperre und commitete 8353b2d918418a4460328027c03a627ce2e53692
auf dem fremden Branch feat/mayafig-1-vector-maya. Dieser Commit basiert auf
anderem Code und ist fachlich ungeeignet. Nie cherry-picken. Fremd-Branch nicht
still zurücksetzen; Owner-Recovery-Entscheidung abwarten.

### Pyramid-Foreground — BLOCKED

- Branch/Commit: feat/pyr-foreground-v2 @ d95c49e72cd6cd2bd87281632341230ebe8ef73e
- Fokussierte Tests: 27 grün; changed-file Oxlint grün.
- Bindende docs/design/pyramid-polish-spec.md verlangt bei aktivem Backdrop
  leeres layer-jungle-foreground und Motiv-Budget 0.
- Neuester Claude-WP verlangt dennoch Vordergrund.
- Keine Integration ohne dokumentierte Owner-Entscheidung, welche Quelle Vorrang hat.

### Deep-Sea-Midwater — REQUEST_CHANGES und Wiring-Gate

- Branch/Commit: fix/ds-midwater-review @
  7826e3a679e453c4ced69ec5b71becf85fc5ff45
- Review-Blocker:
  - Controller exponiert getCount und getMidwaterCount.
  - Aggregator enthält den Shim
    (midwater as any).getCount?.() ?? midwater.getMidwaterCount().
  - Vertrag verlangt ausschließlich getCount am Midwater-Controller und direkten
    Aufruf durch öffentliches Aggregator-getMidwaterCount.
- TrenchScene/trenchLayers-Wiring ist GitNexus-HIGH und braucht vorherige
  Owner-Freigabe. Ohne Wiring bleibt Feature unsichtbar.
- Nicht integrieren.

### Gold-Aura — absichtlich RED und spezifikationsblockiert

- Branch/Commit: test/pyr-aura-red-v2 @
  4261f4a856970c98cebc79f0f61d51960cba6a00
- Fokussierter Stand: 6 fehlgeschlagen, 28 bestanden.
- Keine Produktionsimplementierung bis zwei Regeln entschieden sind:
  1. Cheer-Alpha-Takt/Frequenz/Phase.
  2. Re-Arm bei reducedMotion OFF während weiter aktivem Cheer.

### E2E-Slider-Lane

- Kein Code-Commit.
- Untracked test-run.log zeigt tatsächlichen Abbruch bereits bei Q2 boolean:
  answer-btn-0 fehlt nach 90 Sekunden. Das ist nicht der frühere Slider-Schritt.
- Live-Wiederholung bleibt ohne E2E_PW blockiert.

## OrcaRouter/OpenCode — fertig, außerhalb des Repositories

Geänderte Host-Dateien:

- /root/.config/opencode/opencode.json
- /root/.config/opencode/agents/orca-coder.md
- /root/.claude/agents/orca-coder.md
- /usr/local/bin/opencode-fleet

Provider orcarouter nutzt https://api.orcarouter.ai/v1, OpenAI-kompatibel,
Credential ausschließlich über ORCA_API_KEY und eine Whitelist aus fünf Modellen:

- orcarouter/orcarouter/free
- orcarouter/deepseek/deepseek-v4-flash-free
- orcarouter/deepseek/deepseek-v4-pro-free
- orcarouter/deepseek/deepseek-v4-flash
- orcarouter/deepseek/deepseek-v4-pro

Modellwahl:

    opencode-fleet run --agent orca-coder --model orcarouter/deepseek/deepseek-v4-pro-free "<WP>"

Flash-Free und Auto-Free verwenden dieselbe Form mit jeweiligem Modell-Ref.
Pro-Free und Auto-Free haben echte Edit-Tool-Probes bestanden. Flash-Free wurde
korrekt geroutet, traf aber free_quota_exhausted. Nach Review-Probes sind alle
drei Free-Pfade serverseitig erschöpft; Orca ist bis
2026-08-09T21:29:50Z markiert. Planablauf laut Owner: 2026-08-28 13:36:19.
Config/Agent/Wrapper bestanden Syntax- und Gitleaks-Prüfung. Keine Secrets in
diesem Handoff.

## Provider-/Worker-Fallstricke dieses Checkpoints

- AGY: falscher Worktree trotz expliziter Pfadsperre; Rogue-Commit siehe oben.
- Grok Build: HTTP 402, Guthaben erschöpft; bis 2026-08-09T21:49:24Z markiert.
- ClinePass: Monatslimit; bis 2026-08-19T21:49:50Z markiert.
- Cohere Command-A-Plus: fehlerhafter Literal-\n-Testedit; Prozess vor Commit
  gestoppt, dedizierter Fix-Worktree auf sauberen e8cc71c21 restauriert.
- NVIDIA qwen3-coder-480b: Modell EOL; nicht erneut verwenden.
- Zhipu-Fixlauf: hing ohne Edit; kontrolliert gestoppt.

## Neustart-Reihenfolge

1. docs/handoff/START-CC-F347-R2.md als Startprompt verwenden.
2. Shared-main-Status und alle oben genannten SHAs read-only prüfen.
3. Nie fremde Dirty-Dateien oder Rogue-Branches bereinigen.
4. Masked-Testhärtung mit neuem Autor im vorhandenen sauberen Fix-Worktree
   fertigstellen, unabhängig reviewen und gaten.
5. Erst dann fdddac1cb, e8cc71c21 und akzeptierten Testfix in
   integrate/cc-f347-recovery cherry-picken.
6. Foreground, Deep-Wiring und Aura bleiben Owner-Entscheidungsgates.
7. Vor Integrationscommit GitNexus detect_changes, vollständige Pyramid-Gates,
   Locale-Gates und bindende Token-Governance-Kette aus AGENTS.md ausführen.
8. Kein Push/Deploy, bis Credential rotiert und Owner es ausdrücklich freigibt.
