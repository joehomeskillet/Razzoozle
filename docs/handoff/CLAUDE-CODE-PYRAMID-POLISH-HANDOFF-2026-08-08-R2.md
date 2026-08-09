# R2-Handoff: Claude-Code-Session f34706b0

Stand: 2026-08-09, Integrations-Checkpoint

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
  festgestellt und muss zuerst rotiert werden. Zusätzlich wurde ein Cursor-Credential
  über Prozessargumente exponiert; beide Credentials rotieren. Keine Werte protokollieren.
- E2E_PW ist nicht gesetzt. Authentifiziertes Live-E2E bleibt BLOCKED.
- Am Checkpoint laufen keine Task-Worker-Prozesse mehr.

Der versehentliche Deep-Sea-Write im Shared Main wurde non-destruktiv gesichert:

- Branch: recovery/cc-f347-deep-sea-leak
- Commit: 1d9b675d77a6fc516949bdd83ad296eecbfc276e
- Worktree: .claude/worktrees/recovery-cc-f347-deep-sea-leak

## Integrationsbranch

- Worktree: .claude/worktrees/integrate-cc-f347
- Branch: integrate/cc-f347-recovery
- HEAD vor diesem Dokument: 515faec77fcaf5604164a190ffd84354cd1b1210
- Branch war sauber.

Bereits integriert und unabhängig geprüft:

1. 6282f9f59 — chore(i18n): sync manager plural keys
2. 5af9a71fa — fix(i18n): add Chinese person classifiers
3. fdddac1cb als 7de1d269c — fix(pyramid): default climbers to masked sprites
4. e8cc71c21 als 3b705c506 — test(pyramid): simplify masked default coverage
5. 96ac623e0 als 086e1a8ff — test(pyramid): harden explicit figure mode coverage
6. c9350ef43 als 61340a058 — test(pyramid): narrow climber sprite assertions
7. 0e20561ed als 515faec77 — test(pyramid): cover vector sprite misrouting

Frische Locale-Beweise: sechs gültige manager.json-Dateien, 931 Deep-Keys je
Locale, Placeholder-Vertrag grün, Runtime-Proben 0/1/2 korrekt, locale-sync,
parity und i18n grün, 4/4 Node-Tests grün, Status sauber. Chinesisch nutzt nun
{{count}} 名玩家 und {{count}} 名学生.

Für die Gates wurde ausschließlich als gitignorierte Worktree-Infrastruktur
packages/web/node_modules auf den bestehenden Pfad im Shared Main verlinkt.

## Branch-Matrix

### Masked Maya — integriert und unabhängig grün

- Branch: fix/pyr-masked-default-v2
- Commits:
  - fdddac1cb — fix(pyramid): default climbers to masked sprites
  - e8cc71c21 — test(pyramid): simplify masked default coverage
- Source-Commit-Kette: fdddac1cb, e8cc71c21, 96ac623e0, c9350ef43, 0e20561ed.
- Lokal integriert als 7de1d269c, 3b705c506, 086e1a8ff, 61340a058, 515faec77.
- Unabhängiges Code-Review: READY. Strikte R2-Mutation: PASS, keine überlebenden
  A-Mutanten.
- Frische Gates: fokussierte drei Dateien 63/63, Rendering 177/177, vollständige
  Pyramid-Suite 254/254, Web-tsc Exit 0, Oxlint für sechs geänderte Dateien 0/0,
  diff-check sauber.
- Frische Token-Kette: validate, hex-lint, wasm, morph, neural und daemon Exit 0;
  ai-audit Exit 0 mit 70 bestehenden Governance-Hinweisen und Kontrast
  0 bekannt/0 neu. Die Kette erzeugte keine Änderungen.
- Combined GitNexus result: HIGH, 20 changed symbols, 14 changed files,
  9 render flows. Warnung bleibt ausdrücklich bestehen.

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

## UI/UX Pro Max — fertig, außerhalb des Repositories

- Quelle: nextlevelbuilder/ui-ux-pro-max-skill.
- Installiert unter /root/.codex/skills/ui-ux-pro-max und für den Codex-Skillpfad
  angepasst; nicht im Razzoozle-Repository committed.
- Schema validiert, gebündelte Tests 36/36 grün, Smoke-Proben 2/2 grün.
- Ab nächster Session als ui-ux-pro-max verfügbar; Suche ist read-only.
- Persistenz-Guard: nur vertrauenswürdige, symlink-freie Projektwurzeln und
  einfache einzeilige Projektnamen. --force niemals ohne ausdrückliche Freigabe.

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
4. Masked Maya ist vollständig integriert und frisch gegatet; nichts erneut
   cherry-picken oder umarbeiten.
5. Foreground, Deep-Wiring und Aura dem Owner als Entscheidungsgates vorlegen.
6. Keine weiteren Integrationsschritte ohne jeweilige dokumentierte Freigabe.
7. Kein Push/Deploy, bis beide exponierten Credentials rotiert sind und der
   Owner es ausdrücklich freigibt.
