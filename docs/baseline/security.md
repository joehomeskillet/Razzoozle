# Sicherheits- und Session-Baseline

Datum: 2026-07-29 · Basis: ADR-009 (docs/adr/009-centralized-auth-session-management.md) · Relevant: Issues #552, #705, #706, #815

## Überblick

Razzoozle authentifiziert Anfragen über drei Kanäle: HTTP-Manager-Anfragen (Authorization: Bearer oder X-Manager-Token), WebSocket-Ereignisse (Token im Handshake-Payload) und Legacy-Spiele (manager_client_id aus localStorage). Diese Baseline dokumentiert die Umsetzung — nicht die Entscheidung — und trägt bekannte Grenzen ausdrücklich auf.

## HTTP-Authentifizierung

### Zentraler Gateway

`auth::ensure_manager_user(headers: &HeaderMap, db_pool: &Option<sqlx::PgPool>) -> Option<AuthUser>`

- Wird in Manager-Endpunkten aufgerufen (`assignments.rs` Zeilen `106–119`, delegiert aus `121–130` und `381–389`, wobei `authorize_manager_request` zusätzlich via `role_may_manage_assignments` auf `"admin"` | `"lehrkraft"` einschränkt)
- Prüft `Authorization: Bearer <token>` (Vorrang), fällt auf `X-Manager-Token` zurück
- Delegiert an `crate::db::users::session_user(pool, token)`
  - Token-Abfrage in `sessions` über `token_hash`, prüft `expires_at > now()` und `u.active = true`
  - Rückgabe: `Option<AuthUser>` mit `user_id` und `role`
- Zusätzliche Autorisierung auf Handler-Ebene (z.B. assignments-Results: nur Admin oder owner_id-Match)

Fail-Closed: Ungültiges/fehlendes Token → None

### Admin-spezifische Gates

- `auth::ensure_admin(headers, db_pool) -> bool`: Wrapper über `ensure_manager_user`, zusätzlich `role == "admin"`
- `auth::ensure_admin_user(headers, db_pool) -> Option<AuthUser>`: Gibt AuthUser zurück für Logging von abgelehnten Rollen

### Dev-Routen — Metriken, Observability & Log-Downloads

Die drei Dev-/Diagnose-Routengruppen im Router (`http/mod.rs` Zeilen `348–363`) unterscheiden sich bewusst in ihren Auth-Gates:

1. **Prometheus-Metriken (`GET /metrics` → `metrics::handle_metrics`, `http/metrics.rs` Zeilen `124–146`):**
   - Nutzt `authorize_dev_request(headers, _registry) -> bool` (`http/mod.rs` Zeilen `155–182`)
   - Prüft `Authorization: Bearer <key>` oder `X-Manager-Token` gegen `DEV_API_KEY` (unterstützt `DEV_API_KEY_FILE` via `config::resolve_secret`)
   - **Unabhängig von `RAZZOOLE_DEV`:** Wenn `DEV_API_KEY` fehlt oder leer ist, lehnt der Endpunkt immer fail-closed (`401`) ab
   - Timing-sicherer Vergleich: `constant_time_eq` (XOR-Akkumulator in `http/mod.rs` Zeilen `123–132`)

2. **Observability-Katalog & -Schema (`GET /api/v1/observability/events`, `GET /api/v1/observability/schema` → `http/observability.rs` Zeilen `537–559`):**
   - Nutzen `authorize_observability(headers, query_token)` (`http/observability.rs` Zeilen `487–536`)
   - Ohne `RAZZOOLE_DEV=1` → `404` („not found“, Route bleibt verborgen)
   - Mit `RAZZOOLE_DEV=1` und gesetztem `DEV_API_KEY`: erfordert `Authorization: Bearer`, `X-Manager-Token` oder `?token=` (`subtle::ConstantTimeEq` in Zeile `479`)
   - **Mit `RAZZOOLE_DEV=1` ohne konfigurierten `DEV_API_KEY`:** Zugriff im Dev-Modus offen (`http/observability.rs` Zeilen `492–495`)

3. **Log-Downloads (`GET /api/v1/observability/logs/server` und `/logs/client` → `http/logs.rs`):**
   - `handle_logs_server`: Server-seitige tracing-Logs (`SERVER_RING`, max 1000 Zeilen NDJSON)
   - `handle_logs_client`: Client-gefertigte Events aus `POST /api/v1/client-events` (`CLIENT_RING`, max 1000 Zeilen NDJSON)
   - Beide nutzen `authorize_log_download(headers, query_token)` (`logs.rs` Zeilen `219–269`): **doppelt fail-closed** — ohne `RAZZOOLE_DEV=1` → `404`, ohne nicht-leeren `DEV_API_KEY` → `401`
   - Token via `Authorization: Bearer`, `X-Manager-Token` oder `?token=`, verglichen über `constant_time_eq` (`logs.rs` Zeilen `202–211`)
   - Download-Format: `text/plain` (NDJSON)
   - Redaction: `REDACT_KEYS` (`logs.rs` Zeilen `82–97`), rekursiv über JSON-Tiefe (`redact_value` Zeilen `107–120`)

## Socket-Authentifizierung

### Handshake & Caching (`socket/mod.rs` Zeilen `18–98`, `main.rs` Zeilen `248–269`)

`HandlerCtx::require_user() -> Option<AuthUser>`

- Liest `sessionToken` (camelCase, `main.rs` Zeilen `251–254`), `satelliteToken` (`256–259`) und `clientId` (`245–249`) aus dem Socket.IO-Handshake-Payload (NICHT aus HTTP-Headern)
- Prüft Cache zunächst: `user_cache: Arc<RwLock<Option<CachedUserWithTimestamp>>>`
  - **Cache-TTL in Produktion: 30 Sekunden** (`socket/mod.rs` Zeile `21`)
  - **Cache-TTL in Tests (`#[cfg(test)]`): 0 Sekunden** (`socket/mod.rs` Zeile `19`, erzwingt unmittelbare Revalidierung)
- Nach Ablauf der TTL: Revalidierung gegen DB über `session_user(pool, token)`
- Speichert Ergebnis mit `cached_at: Instant::now()`

**Satellite-Display-Authentifizierung (`socket/auth.rs`):**
- `is_satellite_authenticated(&ctx.satellite_token)` / `can_authorize_display_event(ctx)` prüfen `satelliteToken` gegen die Umgebungsvariable `SATELLITE_TOKEN` (nur direkter Env-Wert, kein `_FILE`) via `subtle::ConstantTimeEq`. Fail-closed (`false`), wenn `SATELLITE_TOKEN` nicht gesetzt ist.

**Sitzungswiderruf:** Wenn eine Sitzung in der DB gelöscht wird (z.B. Benutzer deaktiviert), wird ein Handler auf derselben Socket-Verbindung bei der nächsten Anfrage erst dann benachrichtigt, wenn der Cache abläuft (bis zu 30 Sekunden später). Das ist das Reauthentifizierungs-Gap (dokumentiert in ADR-009 als akzeptiertes Risiko für Wellen nach SEC-003/SEC-004).

### Admin-Check

`HandlerCtx::require_admin() -> Option<AuthUser>`

- Ruft `require_user()` auf, filtert zusätzlich `role == "admin"`

## Login & Brute-Force-Throttle

### Login-Handler (`http/login.rs` Zeilen `30–130`)

POST `/api/login` mit Username und Password:

1. **Throttle-Schlüssel-Ableitung**
   - Extrahiert `X-Forwarded-For` (erste IP) und `X-Real-IP` Header über `request_throttle_key` (`http/mod.rs` Zeilen `265–269`)
   - Nutzt `crate::state::client_throttle_key(peer_ip, xff, real_ip)` (`state/rate_limit.rs`)
   - **Vertraute Proxys (Loopback oder Private-Range IPv4):** Prüft Header
   - **Untrusted Peer:** Ignoriert Header, bindet an direkte Peer-IP (verhindert Header-Spoofing)
   - Resultat: Pro-Client-Schlüssel (z.B. `"203.0.113.5"`)

2. **Throttle-Check** (`login.rs` Zeile `38`)
   - `RATE_LIMITER.is_auth_throttled_per_client(client_key)` — reiner Blick ohne Inkrementierung
   - Wenn über Limit (`>= 10` Fehler in 60 s): 401 mit generischer Fehlermeldung, keine Nutzeridenumeration

3. **Passwort-Verifikation & Concurrency-Schutz** (`http/login.rs`, `db/users/mod.rs`)
   - `db::users::find_user_for_login(pool, username)` sucht Benutzer
   - `check_credentials` belegt vor der Auswertung des Kontos einen der 6 Plätze in `PASSWORD_SLOTS`. Bei Überlast nach `100 ms` antwortet der Handler mit `503`.
   - `db::users::verify_password(permit, hash, password)` prüft Passwort (Argon2id/PBKDF2-Verify unter Permit)
   - **Fehler bei User nicht gefunden ODER Passwort falsch OR inaktivem Konto:**
     - `RATE_LIMITER.record_auth_failure_per_client(client_key)` — nur bei tatsächlichem Fehler inkrementieren
     - Gleichzeitig 401 mit identischer Fehlermeldung

4. **Rate-Limits** (`state/mod.rs`, `state/rate_limit.rs`)
   - `AUTH_RATE_MAX_PER_CLIENT: i32 = 10` — blockiert nach 10 Fehlern pro Client-Key (`count >= 10`)
   - `SOLO_RATE_WINDOW_MS: u64 = 60_000` — Fenster von 60 Sekunden
   - Fenster-Reset: Automatisch bei Fenster-Ablauf

5. **Session-Mint & Session-Cap** (`http/login.rs`, `db/users/mod.rs`)
   - `db::users::open_session` erstellt und begrenzt Sitzungen in einer Transaktion. `mint_session` erzeugt ein zufälliges 256-Bit-Token in Base64url und speichert dessen SHA-256-Hash.
   - Sitzungen gelten 7 Tage. Pro Benutzer bleiben höchstens 30 Sitzungen. Gültige Sitzungen, die ein Spiel leiten, haben Vorrang, danach folgen die neue Sitzung und die übrigen nach letzter Nutzung.
   - Wenn alle Plätze durch gültige Sitzungen belegt sind, die ein Spiel leiten, antwortet der Login mit `409`.

### Trusted-Proxy-Logik (`state/rate_limit.rs`)

```rust
fn is_trusted_proxy(ip: IpAddr) -> bool {
    if ip.is_loopback() { return true; }
    match ip {
        IpAddr::V4(ipv4) => ipv4.is_private(),
        IpAddr::V6(_ipv6) => false,  // IPv6 nicht vertraut
    }
}
```

**Vertraute Proxys:** 127.0.0.1, ::1, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16

**Sicherheits-Implikation:** Bei direktem Zugriff von privaten IPv4-Adressen vertraut der Server den Forwarding-Headern und verwendet sie zur Drosselung. Die Firewall muss den Backend-Port auf lokale Administration über Loopback und die explizit zugelassenen IP-Adressen der Reverse-Proxys beschränken. Die Proxys müssen eingehende Forwarding-Header durch verifizierte Werte ersetzen.

## Sicherheits-Header

### Zentrale Layer (http/security_headers.rs)

Alle Responses erhalten Headers via Middleware nach `.fallback()`:

- **X-Content-Type-Options: nosniff** (Zeile 25–28)
  - Verhindert MIME-Sniffing in Browsern
  - z.B. behandelt hochgeladenes Bild nicht als JavaScript

- **X-Frame-Options: SAMEORIGIN** (Zeile 34–37)
  - Blockiert Cross-Origin-Framing
  - Ermöglicht aber Same-Origin-Framing (falls die App iframes braucht)

- **Referrer-Policy: strict-origin-when-cross-origin** (Zeile 43–46)
  - Cross-Origin-Anfragen senden nur Origin (nicht URL/Query)
  - Same-Origin-Anfragen behalten vollständigen Referrer
  - Schutz: Wenn PIN/Tokens versehentlich in URL landen, leaken sie nicht zu Third Parties

### Nicht enthalten: Content-Security-Policy

**Absichtlich ausgelassen** (`security_headers.rs` Zeilen `6–8`):
- Das Frontend nutzt weiterhin Inline-Styles, sodass eine strikte `style-src`-CSP ohne Refactoring bestehende Ansichten brechen würde
- Alternative Mitigierungen/Evaluation folgen in `SEC-008`

## Spielverwaltung & Ownership

### `is_game_host()` (`main.rs` Zeilen `63–97`)

Drei-Ebenen-Ownership-Check:

1. **`hostToken`** (`main.rs` Zeilen `70, 93–96`)
   - Wenn `payload.hostToken` vorhanden und nicht `null`: autoritativ
   - Vergleich: `v.as_str() == Some(game.host_token.as_str())`

2. **Authenticated User + Admin Bypass** (`main.rs` Zeilen `73–84`)
   - Wenn Benutzer authentifiziert und `role == "admin"`: Besitzer (Zeilen `75–77`)
   - Wenn `user_id` mit `game.owner_user_id` matcht: Besitzer (Zeilen `79–83`)

3. **Legacy-Fallback** (`main.rs` Zeilen `88–92`)
   - Nur wenn `game.owner_user_id == None` (Pre-Wave-1-Spiel oder alter Snapshot)
   - Fallback auf `game.manager_client_id` (ephemerer Client-Schlüssel aus Browser-`localStorage`)
   - **Risiko:** `client_id` liegt im Browser-`localStorage`, angreifbar bei XSS
   - **Protokollierung:** Ablehnungen auf Handler-Ebene (z. B. `socket/manager/game_flow/mod.rs`, `socket/manager/players.rs`, `socket/display.rs`) werden mit `tracing::warn!("... check=is_game_host ...")` geloggt

### Tests (`main.rs` Zeilen `464–532`)

- `is_game_host_accepts_correct_token` / `is_game_host_rejects_wrong_token` (`464–478`)
- `is_game_host_owner_user_id_matches` / `rejects_non_owner` (`489–511`)
- Legacy-Spiele (`owner_user_id == None`) **ohne** Benutzer-Auth und ohne passenden `manager_client_id` werden **abgelehnt** (`514–522`)
- Admin-Rolle **übergeht** Legacy-Fallback (`524–532`)

## Logging, Geheimnisse & Client-Telemetry

### Redaction-Regel (`http/logs.rs` Zeilen `82–120`)

DEV-gated Endpunkte `GET /api/v1/observability/logs/server` und `/logs/client` (via `authorize_log_download`):

```rust
const REDACT_KEYS: &[&str] = &[
    "password",
    "managerPassword",
    "apiKey",
    "devApiKey",
    "key",
    "token",        // ← generisch
    "authorization",
    "cookie",
    "dataUrl",
    "baseUrl",
    "solutions",
    "correct",
    "acceptedAnswers",
    "answerText",
];
```

**Bekannte Lücke:** Spezialisierte camelCase-Tokens wie `hostToken`, `sessionToken`, `clientToken`, `deviceToken` sind **NICHT** gelistet — sie erscheinen ungeheim in Logs (bis SEC-007, geplant).

**Redaction-Scope:** 
- Exact-Match auf Schlüsselnamen (z.B. `k.as_str()`)
- Rekursive Tiefe über `redact_value()`

**Risiko-Bewertung:**
- DEV-Logs sind dev-gated (nur mit `DEV_API_KEY`)
- Aber einmal heruntergeladen, sind Tokens sichtbar
- `hostToken` ist UUIDv4 (122 Bit), `sessionToken` auch kritisch

**Client-Events-Ingestion (`http/client_events.rs` Zeilen `199–345`):**
- `POST /api/v1/client-events` (ohne Auth für Client-Telemetrie; Feldlängen- und Wertgrenzen validiert, ungültige Payloads → `400`)
- Pro `clientId`: `20` Events / `60 s` (max `10.000` LRU-Buckets; Überschreitung wird verworfen und mit `204` beantwortet)
- `client-error` & `join-failure` werden zu 100 % behalten, übrige Typen zu 10 % gesampelt (`SAMPLE_RATE = 0.1`), durch `redact_value()` bereinigt und in `CLIENT_RING` gespeichert

## Unverschlüsselte Metadaten & Assignments

### Assignment-Zugriff ohne Auth (`http/mod.rs`, `http/assignments.rs`)

`GET /api/assignment/:id` (Singular; ohne `/v1` oder Plural):

- **Keine Auth-Prüfung** (nur `safe_asset_id(&id)` Validierung)
- Gibt Assignment-Metadaten zurück: `id`, `quizzId`, `createdAt`, `deadline`, `maxAttempts`, `requireIdentifier`, `showCorrectAnswers`
- **Schreib-/Ergebnis-Routen dagegen geschützt:** `POST /api/assignment` und `GET /api/assignment/:id/results` verlangen `authorize_manager_request` (nur Rollen `admin` und `lehrkraft`; `lehrkraft` sieht via `can_view_assignment_results` nur eigene `owner_id`-Einträge)
- **PIN-Validierung (`POST /api/assignment/:id/validate-pin`, `http/assignments.rs`):** begrenzt zuerst die Anzahl plausibler Anfragen je Client über `check_pin_client_rate`. Danach prüft der Handler die Emoji-PIN und zählt Fehler je Assignment und Schüler über `check_pin_rate`. Bei Erfolg erzwingt er `maxAttempts` atomar via DB-Advisory-Lock und erstellt ein `studentToken` für 120 Minuten.

**Bekannte Grenzen (`GET /api/assignment/:id`):**
- Assignment-ID (`id`) ist eine 48-Bit-Kennung (hex-String)
- Ohne Authentifizierung abrufbar → Capability-URL (Issue #815)

## Häufige Raten-Limits & Ressourcen-Caps

Häufige Rate-Limits und Caps im Rust-Server (`rust/server/src/`):

| Limit / Cap | Wert | Schlüssel / Scope | Fenster | Quelle |
|---|---|---|---|---|
| Solo / Practice / Study APIs (`GET /api/quizz/:id/solo`, `/study`, `POST .../check-answer`, `.../solo-score`, `.../practice-score`) | `1200` Requests | `request_throttle_key` (Client-IP aus direkter Verbindung oder vertrauenswürdigem Proxy-Header) | `60 s` | `state/mod.rs`, `http/solo.rs` |
| Login Throttle (`POST /api/login`) | `10` Fehlversuche (`count >= 10`) | `client_throttle_key` | `60 s` | `state/mod.rs`, `http/login.rs` |
| Login Parallelität (`PASSWORD_SLOTS`) | `6` gleichzeitige Hash-Prüfungen (`100 ms` Timeout → `503`) | global | — | `db/users/mod.rs:15–31` |
| Submissions (`manager:submitQuestion`, `manager:enhancePrompt`, `manager:submitUploadImage`) | `3` pro Client (`SUBMISSION_RATE_MAX_PER_CLIENT`) | `clientId` | `60 s` | `state/mod.rs`, `socket/manager/public.rs`, `media_ai/handlers.rs` |
| Submissions + Bild-KI Global (`generateImage`, `editImage`, `enhancePrompt`, `submitQuestion`, `submitUploadImage`) | `60` gesamt (`SUBMISSION_GLOBAL_MAX`) | global | `60 s` | `state/mod.rs`, `socket/manager/public.rs`, `media_ai/handlers.rs` |
| Assignment-PIN-Prüfungen pro Client (`check_pin_client_rate`) | `600` Anfragen mit plausiblen IDs, unabhängig vom Ergebnis. Bei ausgeschöpftem Budget antwortet der Handler mit `429`. | `request_throttle_key` | `60 s` | `state/mod.rs`, `state/rate_limit.rs`, `http/assignments.rs` |
| PIN-Fehlversuchszähler (`check_pin_rate`) | `PIN_RATE_MAX_PER_CLIENT = 3`. Nur `failed=true` erhöht den Zähler. Der vierte Fehler löst die Sperre aus. | `assignment:{id}:{student_id}`, `klassen:{game_id}:{client_ip}` oder `display-pin:{source}` | `60 s` | `state/mod.rs`, `state/rate_limit.rs` |
| Assignment-PIN-Fehlversuche je Assignment und Schüler | Der Handler prüft den vierten Versuch noch. Scheitert er, erhält die nächste Anfrage mit demselben Schlüssel `429` bis zum Ablauf des Fensters. | `assignment:{id}:{student_id}` | `60 s` | `http/assignments.rs` |
| PIN-Fehlversuche bei Klassen-Live-Join und Display-Pairing | Klassen-Live-Join meldet bei Sperre ungültige Zugangsdaten. Display-Pairing meldet `errors:game.serverBusy`. Eine übereinstimmende Spiel-ID mit gültiger PIN darf beim Display-Pairing die Sperre passieren. | `klassen:{game_id}:{client_ip}` bzw. `display-pin:{source}` | `60 s` | `socket/player/login/class_login.rs`, `socket/display.rs` |
| PIN-Versuche Klassen Live-Join (`check_klassen_pin_rate`) | `5` Fehlversuche (`count >= 5`) | `{game_id}:{client_ip}` | `5 min` | `state/mod.rs`, `state/rate_limit.rs`, `socket/player/login/class_login.rs` |
| PIN-Versuche Klassen pro Schüler (`check_student_pin_rate`) | `5` Fehlversuche (`count >= 5`) | `klassen:{game_id}:{student_id}` | `5 min` | `state/mod.rs`, `state/rate_limit.rs`, `socket/player/login/class_login.rs` |
| Game-Erstellung & Template-Klon (`game:create`, `POST /api/templates/create-from`) | `60` pro Schlüssel (`GAME_CREATE_RATE_MAX_PER_USER`) | `user:{user_id}` / `template-create:{user_id}` | `1 h` | `state/mod.rs`, `socket/game.rs`, `http/templates.rs` |
| Bild-KI | `30 s` Cooldown, `5` pro `clientId` (1h GC), `10 / h` | `clientId` | `30 s` / `1 h` | `media_ai/throttle.rs` |
| Text-KI | `4 s` Cooldown, max `20` (1h GC) | `clientId` | `4 s` / `1 h` | `socket/ai_ratelimit.rs`, `rust/protocol/src/constants.rs` |
| Client Telemetry (`POST /api/v1/client-events`) | `20` Events (`10.000` LRU-Buckets) | `clientId` | `60 s` | `http/client_events.rs:202–204` |
| Aktive Spiele / Spieler pro Spiel | `100` Spiele (`MAX_ACTIVE_GAMES`), `200` Spieler (`MAX_PLAYERS_PER_GAME`) | Server / pro Spiel | — | `state/mod.rs:25–26` |
| Sitzungen pro Benutzer (`MAX_SESSIONS_PER_USER`) | maximal `30`, mit Vorrang für gültige Sitzungen, die ein Spiel leiten | pro `user_id` | — | `db/users/mod.rs` |

Die beiden Tabellen für `check_pin_client_rate` und `check_pin_rate` halten jeweils höchstens 10.000 Schlüssel. Wenn kein Platz frei gemacht werden kann, lehnen sie einen neuen Schlüssel ab.

## Bekannte Grenzen & Sicherheitskompromisse

### 1. Vertrauensbereich für Proxy-Header

- **Annahme:** Loopback oder Private-Range = vertraut
- **Realität:** Gesamtes privates Netz ist Vertrauensbereich
- **Konsequenz:** Wenn der Server in einem offenen Netzwerk erreichbar ist oder Private-IPs geroutet werden, kann ein Angreifer X-Forwarded-For/X-Real-IP spoofing nutzen, um Throttle zu umgehen
- **Mitigation:** Firewall-Regeln müssen den Backend-Port auf lokale Administration über Loopback und die explizit zugelassenen IP-Adressen der Reverse-Proxys beschränken.

### 2. Socket-Cache-Reauthentifizierung (30 Sekunden)

- **Annahme:** Session-Widerruf ist keine Echtzeit-Anforderung
- **Realität:** Ein deaktivierter Benutzer kann bis 30 Sekunden nach Deaktivierung noch Socket-Events auf derselben Verbindung senden
- **Konsequenz:** Kritische Handler müssen explizit `require_user()` aufrufen
- **Status:** Akzeptiert für Wellen nach SEC-003/SEC-004 (nicht sofort adressiert)

### 3. Legacy-Fallback auf manager_client_id

- **Annahme:** Alte Snapshots ohne `owner_user_id` brauchen `manager_client_id` für Kompatibilität
- **Realität:** `client_id` liegt in Browser-localStorage (UUIDv4), angreifbar bei XSS
- **Konsequenz:** Pre-Wave-1 Spiele sind angreifbar, bis sie neuinstanziert oder migriert sind
- **Mitigation:** Mit Warnung geloggt; Admin-Bypass tritt nie ohne Auth auf
- **Status:** Audit geplant in SEC-005 (wie viele alte Spiele noch aktiv?)

### 4. Keine Content-Security-Policy

- **Annahme:** Inline-Styles im Frontend sind ohne Umbau nicht mit strikter CSP kompatibel (`security_headers.rs` Zeilen `6–8`)
- **Realität:** XSS-Schutz durch CSP fehlt
- **Konsequenz:** Inline-Script-Injection ist nicht durch CSP mitigiert
- **Mitigation:** Alternativ: Input-Sanitization, Output-Encoding
- **Status:** SEC-008 wird Alternativen evaluieren

### 5. Token-Redaction in Logs unvollständig

- **Annahme:** `token` (generisch) wird redacted
- **Realität:** `hostToken`, `sessionToken`, `clientToken` usw. sind **NICHT** gelistet
- **Konsequenz:** Spezialisierte Tokens erscheinen ungeheim in DEV-Logs
- **Mitigation:** Dev-Logs sind dev-gated, aber einmal heruntergeladen sichtbar
- **Status:** SEC-007 wird REDACT_KEYS erweitern

### 6. Assignment-Metadaten öffentlich abrufbar

- **Annahme:** Assignment-IDs sind Capability-URLs (schwache Geheime)
- **Realität:** `GET /api/assignment/:id` hat keine Auth, gibt Metadaten zurück
- **Konsequenz:** Mit 48-Bit-Schlüssel theoretisch durchsuchbar (Schreib- und Ergebnis-Endpunkte erfordern dagegen `admin` oder `lehrkraft`)
- **Status:** Intentional per Issue #815; weitere Klärung in SEC-002

## Architektur-Zusammenfassung

```
HTTP-Request
  ↓
  Header: Authorization: Bearer oder X-Manager-Token
  ↓
  auth::ensure_manager_user()
  ↓
  session_user(pool, token)  ← Single Source of Truth
  ↓
  returns Option<AuthUser> {user_id, role}
  ↓
  Handler-spezifische Autorisierung (z.B. can_view_assignment_results)

WebSocket-Connect
  ↓
  Handshake-Payload: {clientId, sessionToken, satelliteToken}
  ↓
  HandlerCtx::require_user()
  ↓
  Prüft Cache (30s TTL) → session_user(pool, token)
  ↓
  Speichert Ergebnis + Timestamp
  ↓
  Nachfolgende Handler nutzen Cache, bis TTL abläuft
```

## Referenzen

- `rust/server/src/auth/mod.rs`: Zentrale Manager-Token-Auflösung (`ensure_manager_user`, `ensure_admin`)
- `rust/server/src/db/users/mod.rs`: `PASSWORD_SLOTS`, `open_session`, `mint_session` und `session_user`
- `rust/server/src/socket/mod.rs`: `HandlerCtx::require_user()` Cache-Logik (`18–98`)
- `rust/server/src/socket/auth.rs`: `is_satellite_authenticated()` (`SATELLITE_TOKEN`)
- `rust/server/src/main.rs`: `is_game_host()` mit Legacy-Fallback (`63–97`), Tests (`464–532`)
- `rust/server/src/http/login.rs`: Login-Handler mit Throttle & Semaphore (`30–130`)
- `rust/server/src/state/mod.rs`: Rate-Limit- und Cap-Konstanten (`25–102`)
- `rust/server/src/state/rate_limit.rs`: `check_pin_client_rate`, `check_pin_rate`, `is_trusted_proxy` und `client_throttle_key`
- `rust/server/src/http/security_headers.rs`: Security-Header-Middleware (`1–49`)
- `rust/server/src/http/logs.rs`: Logging, `REDACT_KEYS` & `authorize_log_download` (`82–120`, `202–269`)
- `rust/server/src/http/mod.rs`: Dev-route auth `authorize_dev_request` (`155–182`) für `/metrics`
- `rust/server/src/http/observability.rs`: `authorize_observability` (`487–536`) für `/api/v1/observability/{events,schema}`
- `rust/server/src/http/client_events.rs`: Telemetry-Validation & Rate-Limiter (`199–345`)
- `rust/server/src/http/assignments.rs`: `handle_get_assignment`, `handle_validate_pin`, `handle_create_assignment` und `handle_get_assignment_results`
- ADR-009: `docs/adr/009-centralized-auth-session-management.md`
- Issues: #552 (Baseline), #705/#706 (Login Throttle), #815 (Assignment Capability-URLs)

## Nachgelagerte Wellen

- **SEC-001:** Rollout dieser Baseline-Dokumentation
- **SEC-002:** Authentifizierung von `handle_get_assignment()` klären (öffentlich oder geheim?)
- **SEC-003, SEC-004:** Socket-Reauthentifizierungs-Gaps adressieren (kritische Handler)
- **SEC-005:** Legacy-Fallback-Audit (wie viele `owner_user_id IS NULL` Spiele existieren noch?)
- **SEC-006:** Broadcast-Sender-Spezifikation kodifizieren
- **SEC-007:** REDACT_KEYS erweitern (hostToken, sessionToken, clientToken, etc.)
- **SEC-008:** Content-Security-Policy Alternativen evaluieren
