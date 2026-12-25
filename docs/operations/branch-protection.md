# Branch Protection Policy für `main`

**Stand:** 2026-07-29 | **Status:** AKTIVIERT 2026-07-29 (Minimal-Set, Owner-Entscheid) | **Issues:** #780 (GitHub), #781 (Gitea) — geschlossen

---

## 1. Ist-Zustand (2026-07-29)

### Hosting-Plattform A (GitHub)

```bash
$ gh api repos/<owner>/Razzoozle/branches/main/protection
{
  "message": "Branch not protected",
  "documentation_url": "...",
  "status": 404
}
```

**Ergebnis:** Keine Schutzregeln aktiv.

### Hosting-Plattform B (Self-Hosted Git / Gitea)

```bash
$ curl -H "Authorization: token $TOKEN" \
  https://<git-host>/api/v1/repos/<owner>/Razzoozle/branches/main
{
  "protected": false,
  "required_approvals": 0,
  "enable_status_check": false,
  "user_can_push": true,
  "user_can_merge": true,
  ...
}
```

**Ergebnis:** Keine Schutzregeln aktiv. Alle Nutzer können direkt auf `main` pushen und mergen.

---

## 2. Workflow-Constraints

Dieses Projekt arbeitet mit drei Akteuren, die direkt auf `main` schreiben oder commits dort landen lassen:

### 2.1 Orchestrator (Merges Branch → main)

**Akteur:** Automatisierter oder menschlicher Orchestrator  
**Aktion:** Mergt Feature/Fix-Branches direkt auf `main` und pusht

```bash
git checkout main
git merge fix/<slug>
git push
```

**Abhängigkeit:** Keine Genehmigung erforderlich; der Merge ist das Resultat einer Review/Entscheidung,
nicht der Trigger.

**Risiko bei PR-Pflicht:** Branch-Schutz würde `Require pull request reviews` erzwingen → Merge schlägt fehl,
weil Orchestrator keinen PR öffnet.

### 2.2 Token-Sync-Workflow (Gitea)

**Datei:** `.gitea/workflows/tokens-sync.yml`

**Trigger:** `push` und `pull_request` mit Pfadfiltern sowie `workflow_dispatch`. Der Commit- und Push-Schritt läuft nur bei einem `push` auf `main`.

**Aktion:** (Zeilen 45–55)
```bash
git add \
  packages/common/src/theme-tokens.generated.ts \
  packages/web/src/tokens.generated.css \
  build/css/tokens.css \
  docs/design/LIVING_DESIGN_SYSTEM.md
git diff-index --quiet HEAD || \
  git commit -m "chore(tokens): auto-sync generated CSS, TS types, and Living Design System spec"
git push origin main
```

**Abhängigkeit:** Commits und pusht zurück zu `main` als `razzoozle-bot[bot]` (Gitea-spezifisch).

**Risiko bei Genehmigungen erforderlich:** Bot-Commit würde in der Genehmigungswarteschlange stecken, bis
ein Mensch ihn approved → Token-Syncs verzögert oder blockiert.

**Risiko bei Status-Checks erforderlich:** Wenn die Checks fehlschlagen, blockt der Push und das Workflow-Ergebnis
ist unklar (ist der Commit/Push gespeichert oder nicht?).

### 2.3 CD-Timer (Host-Polling)

**Mechanismus:** Periodischer Deploy-Timer (alle ~5 Minuten)

**Aktion:** Prüft `main`-SHA, zieht ggf. neue Commits, buildet und deployed

**Abhängigkeit:** Kein direktes Schreiben auf `main` — nur lesend.

**Risiko bei Schutz:** Keine; Timer wird blockiert, wenn Deployment-Logik selbst auf `main` schreiben würde (aktuell nicht der Fall).

### 2.4 CI (Gitea Actions)

**Datei:** `.gitea/workflows/ci.yml`

**Trigger:** Push zu `main` oder Pull-Request

**Aktion:** 
- `lint-typecheck`: Linting, Typecheck, Token-Gates
- `rust` (derzeit deaktiviert per `if: ${{ false }}`)
- `build`: Docker-Image-Build nur auf `push ... main`

**Abhängigkeit:** Nur lesend; keine Commits/Pushes an `main`.

**Risiko bei Status-Check-Pflicht:** Wenn Status-Checks erforderlich werden, muss CI BESTANDEN sein, bevor Merge erlaubt ist.
Dies würde den Orchestrator blockieren, es sei denn, `Require status checks to pass` wird als **optional** konfiguriert
oder der Orchestrator hat eine Exception.

---

## 3. Was würde durch Branch-Schutz kaputtgehen?

### Regel: "Require pull request reviews before merging"

**Problem:**
- Orchestrator öffnet keinen PR; er merged direkt via `git merge`.
- Regel würde den Merge ablehnen mit `blocked by missing reviewers`.

**Kosten:** Orchestrator-Workflow komplett blockiert. Token-Syncs, Hotfixes und tägliche Deployment-Zyklen
würden einfrieren.

**Lösung:** Regel müsste Exceptions haben (z. B. `authorized_dismissal_actors`) — aber in Gitea/GitHub ist
eine Exception für den direkten Merge kompliziert (PRs sind das Modell, nicht Merges ohne PR).

### Regel: "Require status checks to pass before merging"

**Problem (gering):**
- Wenn CI temporär fehlschlägt, kann Orchestrator nicht mergen.
- Token-Sync-Workflow: wenn Checks fehlschlagen, wird der Auto-Commit-Push blockiert. Ist der Commit dann
  lokal erstellt, aber der Push nicht durchgegangen? (Unklar, abhängig von `git push`-Semantik unter
  Branch-Schutz).

**Kosten:** 
- Alle Merges müssen auf CI-Grün warten.
- Token-Sync-Failures wären explizit, aber ggf. unklar auf dem Workflow-Run (Commit da, Push blockiert?).

**Gewinn:**
- Unkorrekte oder unvollständige Commits landen nicht auf `main`.

### Regel: "Dismiss stale reviews"

**Problem:** Keine (nur relevant, wenn überhaupt Reviews erzwungen).

**Kosten:** Keine (Review-Enforcement ist nicht geplant).

### Regel: "Require branches to be up to date before merging"

**Problem:** Wenn `main` sich schnell ändert, müssen Branches häufig rebasiert werden.

**Kosten:** Aufwand beim Orchestrator-Merge; rebase erforderlich vor jedem Merge.

**Gewinn:** Reduziertes Risiko von konflikt-massierten Merges.

### Regel: "Prevent force pushes" + "Prevent deletion"

**Problem:** Keine (Orchestrator und Token-Sync nutzen normale, nicht-force-Operationen).

**Kosten:** Keine (normale Workflows nicht betroffen).

**Gewinn:**
- Verhindert `git push --force` oder `git push --force-with-lease` zu `main`.
- Verhindert versehentliche `git push --delete origin main`.
- Schaltet accidental-overwrite scenarios aus.

---

## 4. Vorschlag: Minimale, nicht-blockierende Schutzregeln

Da Orchestrator-Merges und Token-Syncs direkt zu `main` gehen, biete ich ein Set an, das **Unfälle verhindert**,
ohne die bestehenden Workflows zu blockieren:

### GitHub

**Regel 1: Prevent force pushes**
- Blockiert `git push -f`, `git push --force-with-lease`.
- Erlaubt normale Fast-Forward- und Merge-Commits.

| Aspekt | Detail |
|--------|--------|
| Verhindert | Accidental Force-Overwrite (z. B. `git push -f nach lokalem rebase`) |
| Kostet | Nichts für legale Workflows |
| Enforcement | Auf Push-Zeit; blockiert sofort |

**Regel 2: Prevent deletions**
- Blockiert `git push --delete origin main`.
- Verhindert versehentliche Branchlöschung.

| Aspekt | Detail |
|--------|--------|
| Verhindert | Accidental Branch Deletion |
| Kostet | Nichts für legale Workflows |
| Enforcement | Auf Push-Zeit; blockiert sofort |

**Regel 3 (Optional): Require status checks to pass**
- Die CI-Jobs der jeweiligen Plattform müssen grün sein (siehe §6). Das Rust-Gate läuft derzeit in keiner CI, es bleibt lokal `rust/gate.sh`.
- Nur empfohlen, nicht blockierend (falls implementiert, als `Draft` in der Konfiguration).

| Aspekt | Detail |
|--------|--------|
| Verhindert | Commits mit fehlgeschlagenen Tests auf `main` |
| Kostet | Orchestrator muss auf CI-Durchlauf warten |
| Enforcement | Pre-Merge-Check; blockiert Merge, wenn Checks laufen oder fehlschlagen |
| Workaround | Wenn CI hängt, Orchestrator kann (mit Warnung) die Regel temporär aussetzen |

**Nicht empfohlen (blockiert Workflows):**
- ❌ Require pull request reviews
- ❌ Require multiple approvals
- ❌ Require conversation resolution
- ❌ Require status checks to pass (stark, nur als Option mit Workaround)

### Gitea

Identisch zu GitHub, mit Gitea-spezifischem UI:

**Regel 1: Prevent force pushes** → `Enable push` + `Disable force push`

**Regel 2: Prevent deletions** → `Enable branch protection` + `Prevent branch deletion`

**Regel 3 (Optional): Require status checks** → `Enable status check` + Configs für die Checks

---

## 5. Implementierungs-Sicherung

Falls diese Regeln aktiviert werden:

### Vor Aktivierung testen

1. **Force-Push und Löschung:** Den Wegwerf-Branch `protection-probe` mit mindestens einem eigenen Test-Commit auf dem jeweiligen Remote anlegen. Darauf dieselben Schutzregeln und Ausnahmen wie für `main` konfigurieren. Die folgenden Befehle in einem Testklon gegen den Probe-Branch ausführen:
   ```bash
   git fetch origin refs/heads/protection-probe
   git push --force origin FETCH_HEAD~1:refs/heads/protection-probe
   git push origin --delete protection-probe
   ```
   Beide Pushes müssen wegen der Schutzregeln abgelehnt werden. Danach prüfen, dass `protection-probe` weiterhin auf den ursprünglichen Test-Commit zeigt.

2. **Normaler Push:** Im Testklon von `protection-probe` aus einen weiteren Test-Commit anlegen und ohne Force-Option auf denselben Wegwerf-Branch pushen:
   ```bash
   git push origin HEAD:refs/heads/protection-probe
   ```
   Der Fast-Forward-Push muss erfolgreich sein.

### Nach Aktivierung prüfen

Beim nächsten pfadpassenden `push` auf `main` mit generierten Änderungen im Log von `.gitea/workflows/tokens-sync.yml` prüfen, dass der Schritt `Commit Auto-Fixed Tokens & Specs if Changed` ausgeführt wurde und `git push origin main` den erzeugten Commit übertragen hat. Den Commit auf dem Remote-Branch `main` bestätigen. Ein übersprungener Schritt oder `Everything up-to-date` liefert keinen Nachweis für die Push-Berechtigung.

### Im Fehlerfall Escalation

Falls eine Regel einen kritischen Workflow blockiert:

```bash
# Temporär Regel disabled (Admin-UI oder API)
# Merge durchführen
# Regel re-enabled
# Post-Merge: Issue dokumentieren
```

---

## 6. Aktivierung 2026-07-29

**Status:** Owner-Entscheid bestätigt; minimales Regelset aktiviert.

### GitHub (Implementiert)

```bash
printf '{"required_status_checks":null,"enforce_admins":false,"required_pull_request_reviews":null,"restrictions":null,"allow_force_pushes":false,"allow_deletions":false}' | \
  gh api -X PUT repos/<owner>/Razzoozle/branches/main/protection --input -
```

**Verifizierung (GET):**
```json
{
  "force": false,
  "del": false,
  "pr_reviews": false,
  "checks": false
}
```

**Ergebnis:** Regeln 1 und 2 aktiv; Force-Push blockiert, Branch-Löschung blockiert.

### Self-Hosted Git / Gitea (Implementiert)

```bash
curl -X POST -H "Authorization: token $TOKEN" -H "Content-Type: application/json" \
  https://<git-host>/api/v1/repos/<owner>/Razzoozle/branch_protections \
  -d '{"branch_name":"main","enable_push":true}'
```

**Verifizierung (GET `/branch_protections/main`):**
```json
{
  "enable_push": true,
  "enable_force_push": false,
  "enable_status_check": false,
  "required_approvals": 0
}
```

**Ergebnis:** Regeln 1 und 2 aktiv; Force-Push blockiert, Branch-Löschung blockiert.

### Beweis: Verstoss-Szenarien auf Probe-Branch getestet

Tests liefen auf Probe-Branch `protection-probe`, nicht auf `main` — mit identischer Regel-Konfiguration.

**Gitea:**
```
! [remote rejected] main~1 -> protection-probe (pre-receive hook declined)   # Force-Push
! [remote rejected] protection-probe (pre-receive hook declined)             # Löschung
5de0d73ed..b180ecae4 wp/clp-d3 -> protection-probe                           # FF-Push ging durch
```

**GitHub:**
```
! [remote rejected] …~1 -> protection-probe (protected branch hook declined) # Force-Push
! [remote rejected] protection-probe (protected branch hook declined)        # Löschung
e0ee6cc78..9095c4310 -> protection-probe                                     # FF-Push ging durch
```

### Regel 3 (Status-Checks) — nicht aktiviert

**Vorbedingung:** CI-Soft-Fails müssen behoben sein. Stand der Workflow-Dateien:
- **Gitea (#781), `.gitea/workflows/ci.yml`:** Der Job `rust` (`rust gate`) ist mit `if: ${{ false }}` deaktiviert. Im Job `lint-typecheck` (`lint + typecheck`) ist nur der letzte Schritt `Lint (warn-only)` fehlertolerant (`continue-on-error: true`), die übrigen Schritte blockieren. **Vorbedingung NICHT erfüllt.**
- **GitHub (#780), `.github/workflows/`:** Es gibt keinen Rust-Job und kein `continue-on-error`. Als Statuschecks kommen die Jobs `Container Static Checks`, `Build Container (amd64)`, `Container Smoke Tests`, `Container Security Scan` (`container-ci.yml`) und `tokens-sync` (`tokens-sync.yml`, mit Typecheck, oxlint und Tests) infrage. Beide Workflows laufen nur bei passenden Pfaden; als Pflichtcheck bliebe ein nicht gestarteter Job offen und würde den Merge blockieren.

Solange das Rust-Gate fehlt und der Lint-Schritt fehlertolerant ist, bleibt **Regel 3 nicht aktiviert**. Den Fast-Forward-Push gemäss [Prüfung nach Aktivierung](#nach-aktivierung-prüfen) bei einem regulären `push`-Lauf auf `main` prüfen.

---

## 7. Zur Freigabe — erledigt

✅ **Status:** Minimales Regelset (Regeln 1 und 2) aktiviert.

✅ **Explizite Freigabe:** Owner-Entscheid 2026-07-29 bestätigt.

✅ **Test-Durchlauf:** Probe-Branch-Tests bestätigen Force-Push & Deletion blockiert, FF-Push erfolgreich.

✅ **API-Calls:** Regeln per GitHub/Gitea API aktiviert (siehe §6).

**Geplante Regeln (aktiviert):**
- ✅ Prevent force pushes (beide Plattformen) — **LIVE**
- ✅ Prevent deletions (beide Plattformen) — **LIVE**
- ⚠️ Require status checks (optional, Vorbedingung noch nicht erfüllt)

**Nicht aktiviert:**
- ❌ Require pull request reviews (blockiert Orchestrator)
- ❌ Require multiple approvals (blockiert Token-Sync)
- ❌ Require conversation resolution (blockiert Workflows)
