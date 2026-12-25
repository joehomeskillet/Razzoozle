# ADR: Least-Privilege- und Mandantenmodell für Razzoozle Userportal

**Status:** accepted (Owner 2026-08-13); **Implementation:** Sequential phases required (Phase 0 → Phase 1 → Phase 2+)  
**Autor(in):** Claude (Agent-Dispatch)  
**Datum:** 2026-08-13  
**Kontext:** Issue #862 + abhängige Issues #471, #859, #861, #858, #815  
**Entscheidung:** Foundation für die gesamte Portal-Autorisierung; Security-Critical

---

## 1. Zusammenfassung

Razzoozle muss ein explizites, typisiertes Least-Privilege-Modell für das geplante Userportal (Self-Paced Assignments, Quiz-Freigaben, Ergebniseinsicht) einführen. Das aktuelle Modell — globale Rollenstrings (`admin|lehrkraft|user`) plus `owner_id: Option<i64>` — reicht nicht aus und fungiert als Privilege-Footgun (`None` bedeutet implizit Admin/Global).

Dieses ADR legt fest:
- **Verbindliche Principals** (Rollen + Service-Accounts)
- **Principal × Action × Resource × Scope-Matrix** mit konkreten Razzoozle-Konzepten
- **Zentrale `authorize()` Funktion** (HTTP + Socket vereinheitlicht)
- **Schema-Migrationen** für `organization_id` und Memberships
- **Taktung abhängiger WPs** (#859, #861, #858 mit expliziter Atomarität)
- **Negativ-Tests** (Cross-Owner, Cross-Tenant, falsche Rollen)

**Nicht-Ziel:** Noch keine Implementierung in Rust/TypeScript; erst Policy, dann Code.

### Temporale Abhängigkeit (Phasing Constraint)

Dieses ADR ist **nur akzeptiert unter der Bedingung, dass Implementierungen die Phasen sequenziell durchführen**:
- **Phase 0** (Schema + Migrations) MUSS vor Phase 1 abgeschlossen sein
- **Phase 1** (zentrale authorize()-Funktion) MUSS vor Phase 2 deployed sein
- **Phase 2+** (Quiz-Sichtbarkeit, Token-Consumption, Ergebnisse) hängt von Phase 1 ab

Jede Phase in einer separaten Welle. Keine Parallel-Implementierung von Phase 0 + Phase 1 ohne explizite Architektur-Genehmigung (Dependency-Cycle-Risiko).

---

## 2. Ist-Analyse (Autorisierungslücken)

### 2.1 Probleme der aktuellen Architektur

| Problem | Befund | Risiko |
|---------|--------|--------|
| **Keine Organisationen** | `owner_id` ist numerisch, keine Owner-Typ (Lehrkraft, Schule, Klasse). Namespace-Kollisionen möglich. | P1: Quizze fremder Organisationen sichtbar/nutzbar |
| **`None` als Admin-Fallback** | Viele Endpunkte behandeln `owner_id = None` als globale Berechtigung statt Fail-Closed. | P1: Impliziter Admin-Zugang für alle `None`-Ressourcen |
| **Keine Atomarität bei Versuchslimits** | `COUNT(*)` + `INSERT` separate Operationen; parallele Requests können Limit überschreiten. | P2: Student kann X Versuche versprechen, aber >X ausgeben |
| **Student-Tokens nicht konsumiert** | `create_solo_session()` erzeugt Token, aber `handle_solo_score()` nutzt ihn nicht. Keine Bindung an Zielauftrag. | P1: Jeder PIN + jede Assignment-ID = akzeptiert; Identität ist Client-Behauptung |
| **Quiz-Sichtbarkeit fehlt** | Alle Quizze global lesbar; Lösungen ohne Berechtigung abrufbar. | P1: Prüfungsfragen öffentlich + Lösungen vorab lesbar |
| **Keine Rate-Limits auf Capability-URLs** | 48-Bit Assignment-ID (UUID gekürzt) ohne IP-Rate-Limiting. | P3: Enumeration schwierig aber denkbar; Hardening sinnvoll |
| **Legacy Fallback (`client_id`)** | Socket-Handler `is_game_host()` akzeptiert alte `manager_client_id` ohne Session. | P2: localStorage-Token reicht statt Session |

### 2.2 Betroffene Endpunkte (Status quo)

```
HTTP:
  POST /api/login                    ← Rollenstring; keine org_id
  GET  /api/quizzes                  ← Öffentlich nur public, angemeldet zusätzlich eigene IDs
  GET  /api/quizzes/{id}             ← Keine Ownership-Prüfung
  GET  /api/quizz/{id}/study         ← Gemeinsame Freigabe für Lösungen gemäss §4.1
  POST /api/assignments              ← Quiz-Owner nicht geprüft
  POST /api/assignments/{id}/score   ← solo_sessions.token nicht konsumiert
  GET  /api/assignment/:id           ← Capability-URL, keine Rate-Limits

Socket:
  is_game_host()                     ← owner_user_id = None ODER client_id-Fallback
  hostToken validation               ← Prüfung vor User-Auth
```

---

## 3. Verbindliche Principals (Rollen + Scope)

### 3.1 Human-Sessions

| Principal | Scope | Beschreibung |
|-----------|-------|-------------|
| **`platform_admin`** | Global | Expliziter Notfall-Principal; Break-Glass für alle Organisationen. Minimal nutzen. |
| **`organization_admin`** | Single Organization (org_id) | Verwaltet Benutzer, Klassen, Quizze, Ergebnisse _innerhalb_ einer Schule. Keine Cross-Org-Zugriffe. |
| **`teacher`** | Single Organization + eigene Ressourcen | Erstellt/managed Quizze und Assignments innerhalb eigenem Klassenzusammenhang. Nur zugewiesene Klassen. |
| **`co_teacher`** | Klasse oder Ressource (explizit freigegeben) | Nur wenn ausdrücklich Mitglied einer Klasse oder per Freigabe eingebunden. |
| **`student`** | Klasse + Klassenzuweisungen | Gebunden an Klassenmitgliedschaft und Roster. Portal-Token verweist auf Student-ID + Klasse + Schule. |
| **`guardian`** | Student (als Vertreter) — zukünftig | Keine implizite Student-Rechtevererbung; explizite Delegation. |

### 3.2 Service-Principals & Capabilities

| Principal | Modus | Bindung | TTL | Beschreibung |
|-----------|-------|---------|-----|-------------|
| **`assignment_student_token`** | Capability (Einmal-Token) | Assignment-ID + Student-ID + org_id + Klasse | ≤24h | Assignment-specific; wird bei Submit konsumiert. |
| **`quiz_share_link`** | Capability (hochentropisch) | Quiz-ID + Sichtbarkeit (link\|public) | Konfigurierbar | Share-Token erlaubt Zugriff ohne Login. Nicht in Logs speichern. |
| **`ai_service_principal`** | Service (nicht human) | API-Key + Rate-Limit | Selbstbestimmend | für AI-Inference; getrennt von Teacher-Sessions. |

### 3.3 Anonymous Principal

| Kontext | Aktion | Bindung |
|---------|--------|---------|
| Quiz-ID im Solo- oder Lern-Link | `quiz.study` | Freigabe nach §4.1 ohne Anmeldung |
| Assignment über Capability-URL | `assignment.read` (Metadaten) | Nur 48-Bit UUID gekürzt (Capability) |

---

## 4. Principal × Action × Resource × Scope Matrix

### 4.1 Quiz-Ressource

| Principal | Action | Scope | Bedingung | Ergebnis |
|-----------|--------|-------|-----------|----------|
| **`platform_admin`** | `quiz.read`, `quiz.manage`, `quiz.share` | Alle | Keine | ALLOW |
| **`organization_admin`** | `quiz.read`, `quiz.manage` | org_id | Quiz gehört Org-Admin oder ist org_id-Mitglied | ALLOW |
| **`teacher`** | `quiz.create` | org_id | Neue Quiz | ALLOW |
| **`teacher`** | `quiz.manage`, `quiz.share` | org_id | Quiz.owner_user_id == actor.user_id | ALLOW |
| **`teacher`** | `quiz.assign` | org_id | Quiz.visibility ∈ {org, private} + owner_org_id == actor.org_id | ALLOW |
| **`co_teacher`** | `quiz.read` | org_id + Klasse | Klasse.co_teachers enthält actor | ALLOW |
| **`student`** | `quiz.read` (Metadaten) | org_id + Klasse | Zugewiesen via Assignment | ALLOW |
| **`anonymous`** | `quiz.read` (Übersicht) | Öffentlich | Quiz.visibility == `public` | ALLOW |
| Eigentümer und Admin | `quiz.study` | Verwaltetes Quiz | Auch bei `private`, offenem Auftrag und laufendem Spiel | ALLOW |
| Alle anderen, auch Gäste | `quiz.study` | Bekannte Quiz-ID | `public`, `link` oder `org`, kein offener bewerteter Auftrag und kein laufendes Live-Spiel mit diesem Quiz | ALLOW |
| Alle | Andere Actions | — | — | DENY |

**Entscheid vom 25.12.2026.** Die Freigabe gilt für den Lernmodus und die Lösung nach einer falschen Solo-Antwort.
`may_see_solutions` in `rust/server/src/http/solo.rs` prüft beide Anfragen sowie das Feld `studyAllowed` beim Solo-Start und beim Speichern des Solo-Ergebnisses.
Dieses Feld steuert nur die Schaltfläche. Der Server prüft den Zugriff bei jeder Ausgabe von Lösungen erneut.
Bei einem Datenbankfehler gibt es keine Freigabe. Ohne Verwaltungsrecht sperren auch fehlende oder unbekannte Sichtbarkeit.
Ein Auftrag ohne Frist bleibt offen. Bei einer Frist gilt er erst nach deren Ablauf als geschlossen.
Der Warteraum zählt bereits zum Spiel. Nach Spielende sperrt der Eintrag in der Registry das Lernen nicht mehr.
Bei einer vorübergehenden Sperre antwortet der Lernmodus mit HTTP 403 und `assignment_open` oder `game_live`.
Die öffentliche Übersicht enthält weiterhin nur `public`. Ein Auftrag nennt die Quiz-ID im Link und im Feld `quizzId`.

### 4.2 Assignment-Ressource

| Principal | Action | Scope | Bedingung | Ergebnis |
|-----------|--------|-------|-----------|----------|
| **`teacher`** | `assignment.create` | org_id + Klasse | Quiz.owner_org_id == actor.org_id | ALLOW |
| **`teacher`** | `assignment.manage` | org_id | assignment.teacher_user_id == actor.user_id | ALLOW |
| **`student`** | `assignment.attempt_reserve` | org_id + Klasse | Klasse-Roster + verbleibendes Kontingent | ALLOW (atomar) |
| **`student`** | `assignment.submit` | org_id | studentToken gültig + nicht konsumiert | ALLOW (konsumieren) |
| **`organization_admin`** | `assignment.read_results` | org_id | Alle Assignments in Org sichtbar | ALLOW |
| **`teacher`** | `assignment.read_results_own` | org_id | assignment.teacher_user_id == actor | ALLOW |
| **`student`** | `assignment.read_results_own` | org_id | result.student_id == actor.student_id | ALLOW |

### 4.3 Ergebnisse & Audit

| Principal | Action | Scope | Bedingung | Ergebnis |
|-----------|--------|-------|-----------|----------|
| **`platform_admin`** | `results.export`, `audit.read` | Global | Keine | ALLOW |
| **`organization_admin`** | `results.export`, `audit.read_org` | org_id | Schul-Audit | ALLOW |
| **`teacher`** | `results.read_class` | Klasse | Zielklasse ist zugewiesen | ALLOW |
| **`student`** | `results.read_own` | Student | Eigene Ergebnisse | ALLOW |
| **`guardian`** | `results.read_student` | Student (repr.) | Explizite Delegation | ALLOW (zukünftig) |

### 4.4 Student-Token-Lifecycle

```
1. Mint (Assignment-Create):
   - Trigger: Teacher erstellt Zuweisung für Klasse
   - Output: Token { student_id, assignment_id, org_id, class_id, exp, hash }
   - Storage: solo_sessions.token_hash (gehashed), used=false

2. Transport:
   - Über QR-Code oder PIN + Link in Schüler-Portal
   - Server SENDET niemals Token-Plaintext in Logs/Responses

3. Validation (bei Submit):
   - SELECT … WHERE token_hash = HASH(plaintext) AND used = false
   - Prüfe Ablauf, Schüler-Klasse-Zuordnung, Assignment-Status
   - FAIL-CLOSED: Token ungültig/verbraucht/fremd → 4xx gleiches Ergebnis

4. Consumption (atomar):
   - UPDATE solo_sessions SET used = true, consumed_at = NOW() WHERE id = … AND used = false RETURNING id
   - Race-Test: identisches Token bei parallelen Requests → genau einer Gewinner

5. Revocation:
   - Student wird deaktiviert → alle Tokens mit student_id werden revoked
   - Assignment wird widerrufen → alle Tokens für assignment_id werden revoked
```

---

## 5. Schema-Migration für `organization_id`

### 5.1 Datenbank-Änderungen (Migrationsschritte)

```sql
-- 1. Neue organization-Tabelle
CREATE TABLE organizations (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  owner_user_id BIGINT REFERENCES users(id)
);

-- 2. Rückwärtskompatibilität: "Default Org" für Legacy
INSERT INTO organizations (name, owner_user_id)
VALUES ('_legacy_default', NULL);

-- 3. organization_id zu bestehenden Tabellen
ALTER TABLE quizzes ADD COLUMN organization_id BIGINT REFERENCES organizations(id);
ALTER TABLE users ADD COLUMN organization_id BIGINT REFERENCES organizations(id);
ALTER TABLE classes ADD COLUMN organization_id BIGINT REFERENCES organizations(id);

-- 4. Backfill: owner_user_id → Lookup User.organization_id → Update Quiz.organization_id
UPDATE quizzes q
  SET organization_id = (SELECT organization_id FROM users WHERE id = q.owner_user_id LIMIT 1)
  WHERE organization_id IS NULL;

-- 5. Migrations-Constraint (optional, staging: CONSTRAINT … NOT NULL nach Testing)
ALTER TABLE quizzes ALTER COLUMN organization_id SET NOT NULL;

-- 6. Memberships für Multi-Org + Co-Teachers
CREATE TABLE organization_memberships (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  organization_id BIGINT NOT NULL REFERENCES organizations(id),
  role VARCHAR(50) NOT NULL, -- 'admin', 'teacher', 'member'
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE (user_id, organization_id)
);

-- 7. Class Memberships (für Co-Teachers + Roster)
CREATE TABLE class_memberships (
  id BIGSERIAL PRIMARY KEY,
  class_id BIGINT NOT NULL REFERENCES classes(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  role VARCHAR(50) NOT NULL, -- 'teacher', 'co_teacher', 'student'
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE (class_id, user_id)
);
```

### 5.2 Rückwärtskompatibilität

- **Bestandsquizze** werden automatisch der "Default Org" zugewiesen (`_legacy_default`)
- **Legacy-Logins** nutzen weiterhin globale Rollen; Lookup auf `users.organization_id`
- **Neue Quizze** MÜSSEN `organization_id` setzen (Constraint NICHT NULL in Prod nach Übergangsphase)
- **Migration reversibel** bis Deployments stabil, dann Default-Org löschen

---

## 6. Zentrale `authorize()` Funktion

### 6.1 Signatur (Rust)

```rust
pub struct AuthContext {
    pub actor_id: u64,
    pub actor_role: String,      // 'admin', 'teacher', 'co_teacher', 'student', 'guardian'
    pub organization_id: Option<u64>,
    pub class_id: Option<u64>,
    pub student_id: Option<u64>,
    pub session_token_hash: String,
}

pub enum Action {
    Quiz(QuizAction),
    Assignment(AssignmentAction),
    Results(ResultsAction),
    Audit(AuditAction),
}

pub enum Decision {
    Allow,
    DenyReason(String),  // Audit-freundlich
}

pub async fn authorize(
    ctx: &AuthContext,
    action: &Action,
    resource: &Resource,
    db: &sqlx::PgPool,
) -> Decision;
```

### 6.2 Aufruf-Muster

**HTTP-Handler** (Axum):
```rust
// Extract session from header
let ctx = extract_auth_context(&headers, &state.db_pool).await?;

// Resolve resource (Quiz, Assignment, etc.)
let resource = fetch_resource(resource_id, &state.db_pool).await?;

// Central decision
let decision = authorize(&ctx, &Action::Quiz(QuizAction::Read), &resource, &state.db_pool).await;

match decision {
    Decision::Allow => Ok(Json(resource.data())),
    Decision::DenyReason(reason) => {
        audit_log(&ctx, "DENY", &resource, &reason).await;
        Err((StatusCode::FORBIDDEN, Json(json!({"error": "Forbidden"}))))
    }
}
```

**Socket-Handler** (socket.io):
```rust
// socket.on("attempt_assignment", |socket, data| async {
    let ctx = extract_auth_from_socket(&socket).await?;
    let assignment = db::fetch_assignment(data.assignment_id).await?;
    
    match authorize(&ctx, &Action::Assignment(AssignmentAction::Attempt), &assignment, &db).await {
        Decision::Allow => {
            // Proceed with socket logic
        }
        Decision::DenyReason(reason) => {
            socket.emit("error", json!({"reason": reason})).await;
            audit_log(&ctx, "SOCKET_DENY", &assignment, &reason).await;
        }
    }
// })
```

### 6.3 Platzierung im Axum-Stack

```
Router (hauptrouter/mod.rs)
  ├─ Middleware: SecurityHeaders (CSP, HSTS, X-Frame-Options)
  ├─ Middleware: RateLimit (IP-basiert)
  ├─ Route: GET /api/health (öffentlich)
  ├─ Route Gruppe: /api/auth
  │    └─ POST /login (explicit deny-closed)
  │    └─ POST /logout
  ├─ Route Gruppe: /api/quizzes
  │    ├─ GET / (→ authorize(actor, quiz.read))
  │    ├─ GET /:id (→ authorize(actor, quiz.read))
  │    └─ POST / (→ authorize(actor, quiz.create))
  ├─ Route Gruppe: /api/quizz/:id
  │    ├─ GET /solo (studyAllowed)
  │    ├─ POST /solo-score (aktualisiert studyAllowed ausser bei Aufträgen)
  │    ├─ GET /study (Freigabe nach §4.1)
  │    └─ POST /check-answer (correctAnswer nach §4.1)
  ├─ Route Gruppe: /api/assignments
  │    └─ POST /:id/score (→ authorize + consume studentToken)
  └─ ...
```

Jeder **resource-Handler** MUSS:
1. Extract AuthContext aus Headers (`X-Manager-Token`, etc.)
2. Fetch Resource aus DB
3. Call `authorize()` mit Action + Resource
4. Audit-Log (strukturiert: Actor, Action, Resource, Decision, Reason)
5. Fail-closed falls `DenyReason`

---

## 7. Taktung abhängiger Work-Packages

### 7.1 Sequenz & Abhängigkeiten

```
Phase 0: Schema & Migration (1 WP)
  └─ WP-0: Create organization_id + memberships tables + backfill + rückwärts-kompatibel
      Abhängig von: Nichts (Foundation)

Phase 1: Zentrale authorize() (1 WP)
  └─ WP-1: Rust-Funktion authorize() + test-matrix (Principal × Action × Resource)
      Abhängig von: WP-0
      Parallel mit: nichts (erst Auth)

Phase 2: Quiz-Sichtbarkeit (#859) (2 WPs)
  ├─ WP-2a: Sichtbarkeits-Enum (private|org|link|public) + DB-Migration
  │   Abhängig von: WP-0, WP-1
  │   Output: Quiz.visibility column + Enum
  │
  └─ WP-2b: Sichtbarkeit im Index und Freigabe der Lösungen nach §4.1
      Abhängig von: WP-2a
      Tests: Cross-Owner negativ (fremder Teacher → DENY), Sichtbarkeits-Matix

Phase 3: Student-Token & Versuchslimit (#861 + #858) (3 WPs parallel)
  ├─ WP-3a: solo_sessions.token_hash + used-Spalte + Backfill + Consumption-Semantik
  │   Abhängig von: WP-0, WP-1
  │   Atomare Operationen: UPDATE … WHERE used=false RETURNING
  │
  ├─ WP-3b: POST /api/assignments/:id/score: Token konsumieren + Versuchslimit prüfen
  │   Abhängig von: WP-3a
  │   Tests: Parallele Submit, Idempotency, Versuchs-Überschreitung
  │
  └─ WP-3c: Attempt-Reservation (Student-Token Mint) + Klassen-Roster-Binding
      Abhängig von: WP-3a
      Optional: Async-Voraus-Reservierung für schnelles QR-Scan

Phase 4: Ergebnis-Autorisierung & Audit (#815 Spec) (1-2 WPs)
  └─ WP-4: Results-Endpunkte (GET /api/results, export) nutzen authorize(results.read_*)
      Abhängig von: WP-1, Phase 3
      Tests: Teacher liest nur eigene Klasse, Student nur eigene Ergebnisse

Phase 5: Portal-Integration (Self-Paced #471) (2-3 WPs)
  ├─ WP-5a: Portal-Authentifizierung (PIN + Token Mint)
  ├─ WP-5b: Portal-UI konsumiert Token bei Submit
  └─ (weitere je nach Frontend-Komplexität)
      Abhängig von: Alle Phasen 0-4 fertig
```

### 7.2 Micro-WP-Zerlegung (Ziel: je WP ~1 Datei, <150 LOC Diff)

**Beispiel WP-1 (authorize() Funktion):**
```
diff:
  + src/auth/authorize.rs        (150 LOC) — Principal × Action Matrix + Entscheidungslogik
  + src/auth/mod.rs             (20 LOC) — Exports
  + src/auth/test_authorize.rs   (200 LOC) — Tests (ABER separate Datei/Counter nicht gezählt)
Commits: 1–2 pro WP (Implementierung + Tests können separiert sein)
```

**Beispiel WP-2b (Quiz-Endpunkte):**
```
diff:
  ~ src/http/solo.rs            (50 LOC) — authorize() calls + filtering logic
  ~ src/http/assignments.rs     (30 LOC) — authorize() calls
  + src/http/tests_quiz_auth.rs  (150 LOC) — Negativ-Tests
Commits: 1
```

Richtlinie: Wenn eine Datei >150 LOC Delta wächst → in Sub-WPs aufteilen (z. B. Read-Path vs. Write-Path).

---

## 8. Nicht-Ziele

- **Keine ABAC (Attribute-Based Access Control)** in Phase 1; Principal × Action × Resource Matrix reicht.
- **Keine Grafik-UI für Org-Verwaltung** in Phase 1; nur DB-Migrationen + API-Endpunkte.
- **Keine Audit-Visualisierung**; strukturierte Logs reichen (Actor, Action, Resource, Decision, Reason, Timestamp).
- **Keine Delegation von Teacher-Rollen** (Co-Teacher-Freigabe ist Klasse-only, keine Org-wide Delegation in Phase 1).
- **Keine Rollback auf alte Default-Org-Struktur** nach Migration; Clean-Break nach `NOT NULL` Constraint.
- **Keine Multi-Org-Schüler** (ein Student → eine Org, keine Schul-Wechsel im Portal ohne Datenlöschung).

---

## 9. Autorisierungsinvarianten (Verbindlich)

1. **Default-Deny:** Keine Rechte ohne explizite Policy-Einordnung
2. **Zentraler authorize()-Contract:** HTTP + Socket nutzen denselben Code
3. **Org/Owner/Member-Scope in jeder DB-Query:** Kein Leak über Org-Grenzen
4. **NULL/fehlende Owner-ID bedeutet nie Admin:** Immer Fail-Closed
5. **Tenant/Owner aus Session/Ressource ableiten, nie aus URL/Payload**
6. **Cross-Tenant-Fehler einheitlich:** Keine Existenz-Oracles
7. **Student-Token:** bindet Subject, Org, Klasse, Assignment, Ablauf
8. **Rollenänderung/Deaktivierung widerrufen Sessions zeitnah**
9. **Structured Audit:** Actor, Action, Resource, Outcome, Policy-Reason; KEINE Secrets/Tokenwerte
10. **Postgres-RLS:** Defense-in-depth, NICHT Ersatz für Anwendungspolicy

---

## 10. Negativ-Test-Matrix (Acceptance Criteria)

| Szenario | Expect | Evdenz |
|----------|--------|--------|
| Fremder Teacher liest Quiz einer anderen | DENY | E2E Test: Teacher A erstellt Quiz, Teacher B (anderer Org) → DENY |
| Student versucht Quiz fremder Klasse | DENY | E2E Test: Student in Klasse A, Quiz-Access für Klasse B → DENY |
| Parallele Assignment-Submits mit `maxAttempts=1` | Genau 1 Accept | Integration Test: N requests gleichzeitig, nur 1 kommt durch |
| Student konsumiert Token zweimal | 2. Versuch DENY | Token-Consumption Test: 1. gültig, 2. verbraucht → DENY |
| Deaktivierter Student versucht Submission | DENY | Student Deaktivierung → revoke token → DENY |
| Gast mit Quiz-ID während eines Auftrags oder Live-Spiels | Keine Lösungen | Lernmodus gesperrt, falsche Solo-Antwort ohne `correctAnswer` |
| Legacy `client_id` ohne Session | DENY | Socket Test: alter client_id + kein session_token → DENY |

---

## 11. Rollout & Rollback-Strategie

### 11.1 Rollout

1. **Staging:** Alle Phasen in Staging mit Production-ähnlicher Last testen
2. **Feature-Flag:** `AUTHORIZE_MODE=legacy|hybrid|new` (Standard: legacy für N Tage)
3. **Hybrid-Phase:** Alte + neue Checks in Parallel, Logs vergleichen
4. **Cutover:** `AUTHORIZE_MODE=new` nach X Tagen ohne Divergenzen
5. **Beobachtung:** Audit-Logs auf unerwartete DENY-Rate prüfen

### 11.2 Rollback

- **Datenbankänderungen reversibel bis Tag N:** `organization_id` Spalten können NULL sein
- **Code-Revert:** Feature-Flag `AUTHORIZE_MODE=legacy` → alte Logik
- **Default Org behalten:** Zu teuer zu löschen; reuse für Rollback-Szenario

---

## 12. Implementierungs-Checkliste

- [ ] **Phase 0:** Migration + organization_id + memberships Tabellen
- [ ] **Phase 1:** authorize() Funktion + Unit-Test-Matrix
- [ ] **Phase 2a:** Quiz.visibility Enum + DB-Spalte
- [ ] **Phase 2b:** /api/quizzes Endpunkte mit authorize()
- [ ] **Phase 3a:** solo_sessions.token_hash + used-Flag + Backfill
- [ ] **Phase 3b:** /api/assignments/{id}/score mit Token-Konsumption
- [ ] **Phase 3c:** Attempt-Reservation (atomar)
- [ ] **Phase 4:** Results + Audit authorize()
- [ ] **Phase 5:** Portal-Integration (Self-Paced #471)
- [ ] **Negativ-Test-Matrix** komplett abgehakt
- [ ] **Audit-Logging** live und verifiziert
- [ ] **Performance-Test:** authorize() <5ms P99 (DB-Abfragen gecacht oder indexed)

---

## 13. Abhängige Issues & Handoff

| Issue | Titel | Abhängig von dieser ADR | Nächster Schritt |
|-------|-------|-------------------------|------------------|
| #859 | Quiz-Sichtbarkeit | Ja (Phase 2) | Implementierungs-WP nach ADR-Approval |
| #861 | Assignment-Versuchslimit | Ja (Phase 3) | Atomar-Design in Rust |
| #858 | Student-Token Consumption | Ja (Phase 3) | Token-Lifecycle implementieren |
| #815 | Auth-Negativkarte | Ja (Foundation) | Negativ-Test-Cases Übernehmen |
| #471 | Self-Paced Portal | Ja (Phase 5) | Abhängig: alle Phasen 0-4 stable |

---

## 14. Glossar

- **Principal:** Eine authentifizierte Entität (User, Service) mit Rolle + Scope
- **Action:** Atomare Aktivität (read, write, manage, share)
- **Resource:** Quiz, Assignment, Ergebnis, etc.
- **Scope:** Namespace der Entität (Org, Klasse, Student-ID)
- **Capability:** Hochentropisches Token für Einmal-Zugriff ohne Login (Share-Link, Student-Token)
- **Fail-Closed:** Default Deny; keine Rechte ohne explizite Policy
- **Audit-Log:** Strukturiert; immer Actor, Action, Resource, Decision, Reason, Timestamp
- **organization_id:** Neue PK-Spalte; groupiert Benutzer, Klassen, Quizze

---

## 15. Quellen & Referenzen

- Issue #862 (Diese ADR)
- Issue #859 (Quiz-Sichtbarkeit)
- Issue #861 (Versuchslimit-Atomarität)
- Issue #858 (Student-Token)
- Issue #815 (Auth-Negativkarte)
- Issue #471 (Self-Paced Portal)
- `rust/server/src/http/login.rs` (aktuelle Auth)
- `rust/server/src/http/solo.rs` (Assignment-Submit)
- `rust/server/src/http/assignments.rs` (Assignment-CRUD)
