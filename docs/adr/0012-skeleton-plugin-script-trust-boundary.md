# ADR 0012: Skeleton-Plugin-Script Trust-Boundary

**Datum:** 2026-08-13  
**Status:** accepted (Owner 2026-08-13, Option C)  
**Autor:** Claude Code  
**Tags:** security, architecture, skeleton-system, plugin-system  

---

## Kontext

Razzoozle's Skeleton- und Plugin-Systeme ermöglichen Kunden, die Spieloberfläche anzupassen — ein Kernfeature für Branding und Kundenspezifischer Nutzung. Heute zwei Mechanismen:

### Skeleton-System
- **theme.json:** Farbwerte, Radien, Scrim-Opazität, Asset-Pfade — strukturiert, validiert
- **theme.css:** Beliebiges CSS, injiziert als `<link>` nach Basis-Styles; lädt von `/theme/skeleton.json`
- **theme.js:** Beliebiger JavaScript-Code, **ausgeführt auf jedem verbundenen Client** (Spielergeräte + Host); erhält minimales Global `window.razzoozle = { theme, skeletonVersion }`

### Plugin-System
- **plugin.json manifest:** strukturiert (id, version, name, capabilities, hooks, sandbox enum)
- **Client UI bundle:** beliebiger JS/HTML, lädt ZIP-Ressourcen
- **Server hooks:** Optional Lifecycle-Handler (v1) oder Server-Capability-Registry (v2)
- **Sandbox-enum:** `"none"` (aktuell, in-process) oder `"iframe"` (reserviert v2)

### Aktueller Trust-Modell
- **Authentifizierung:** Manager-Auth erforderlich zum Hochladen/Aktivieren (HTTP Auth oder Session-Token)
- **Runtime-Schutz:** keine — theme.js läuft mit vollständiger DOM-Zugriff; Plugins laden beliebige Code
- **Validierung:** nur strukturell (Zod-Validierung der JSON-Manifest); kein Code-Scanning oder Capability-Checking

### Sicherheits-Realität (Findings)
Aus der Security-Audit (`verify-security-modules.md`, §5, **valid**):
- **Stored-XSS Risiko:** theme.js kann lesend auf Input-Daten zugreifen, auslesend auf Session-Tokens (localStorage/sessionStorage), exfiltrierend über Fetch/Beacon
- **Kapazität:** theme.js hat die gleiche Netzwerk- und DOM-Fähigkeit wie die Host-App
- **Persistenz:** Theme-Version wird gecacht; eine infizierte version bleibt über Page-Reloads

**Annahmen:** Manager-Auth filtert schlecht gemeinten Code NICHT (Manager kann kompromittiert sein, oder Code wird versehentlich aus untrusted Quelle kopiert). Das ist ein realistisches Szenario bei Kundenthemen oder Auto-Generated Skeletons von LLM-Prompts.

---

## Entscheidungsfrage

**Wo verläuft die Trust-Boundary zwischen Host und Skeleton-/Plugin-Code?**

Konkret:
1. **Input-Seite:** Welche Daten (Request-Body, Session, DOM-State, lokale Storage) darf Skeleton-/Plugin-Code lesen?
2. **Execution-Seite:** Welche Operationen (DOM-Mutation, Fetch, Cookie-Zugriff, Service-Worker-Registrierung) sind erlaubt oder blockiert?
3. **Host-Validation:** Was validiert/inspiziert der Host VOR Injection/Ausführung?
4. **Granularität:** Ist "Manager-Gating" die einzige Grenze, oder sind Capability-Level (z.B. "render-only", "read-theme", "full") nötig?

---

## Optionen

### Option A: Manager-Gating als einziger Schutz (Status Quo)

**Ansatz:**
- Auth = Gatekeeper; jeder Auth'd Manager kann beliebigen Code hochladen
- Keine Runtime-Restrictions
- theme.js + Plugin-Code laufen mit vollem Zugriff auf DOM, Netzwerk, Storage

**Trade-offs:**
- ✅ Einfach zu implementieren (läuft bereits)
- ✅ Maximal flexibel für legitime Anwendungsfälle (Tracking, Custom-Animationen, A/B-Testing)
- ❌ Kompromittierte Manager-Sessions = Sicherheitsleck für alle Spieler
- ❌ LLM-generierte Skeletons ohne Übersicht auf Inhalt (Prompt-Injection-Risiko)
- ❌ Versehentliches Hochladen von Snippet aus untrusted Quelle (z.B. Code-Snippet vom StackOverflow)

**Aufwand:** 0 (keine Änderung)  
**Anwendbar:** nur für vollständig vertrauenswürdige Manager + organisatorischer Veto gegen Automation

### Option B: Content-Security-Policy (CSP) für theme.js + Capability-Gating für Plugins

**Ansatz:**
- theme.js erhält CSP-Direktiven, die Fetch/Beacon blockieren (nur localStorage/theme-Zugriff erlaubt)
- Plugins registrieren Capabilities (z.B. "render-slot", "lifecycle-hooks", "external-fetch"); Host lädt nur erlaubte Plugins
- Beide: Strukturelle Validierung des Input vor Injection (AST-Scan nach verdächtigen Patterns)

**Trade-offs:**
- ✅ Deutlich sicherer: theme.js kann keine Daten exfiltrieren
- ✅ Plugins sind Capability-gated; Host stellt sicher, dass nur Plugins mit "external-fetch" Netzwerk nutzen
- ✅ Delegation an Manager bleibt: "Welche Capabilities darf dieses Plugin haben?"
- ⚠️ CSP-Umgehungen möglich (z.B. via img.src mit Daten-Beacon, Service-Worker-Workaround)
- ❌ AST-Scan ist Heuristik; kann evaded werden (Eval, Function constructor)
- ❌ LLM-generierte Skeletons brauchen noch Review + Capability-Deklaration

**Aufwand:** mittel (~40–80 Zeilen pro Komponente für CSP-Meta, ~20 Zeilen für Capability-Registry)  
**Anwendbar:** für Szenarien, wo LLM-Code gering Vertrauen hat, aber Rendering-Flexibilität nötig ist

### Option C: iframe-Sandbox für theme.js + Hybrid-Gating für Plugins (Recommended)

**Ansatz:**
- theme.js läuft in einer `<iframe sandbox="allow-same-origin allow-popups">` (kein Scripts extern, kein Netzwerk)
- Theme-Tokens werden via `postMessage` übergeben (IPC statt Global-Zugriff)
- Plugins mit hohemTrust (Capabilities: lifecycle-hooks, server-handler): in-process (Option A)
- Plugins mit niedrigem Trust: iframe-Sandbox (nur DOM-Render erlaubt)
- AST-Scan als Gate vor iframe-Injection

**Trade-offs:**
- ✅ Höchster Schutz: theme.js kann keine Netzwerk-, Cookies, oder Exfiltration
- ✅ Rendering-Flexibilität bleibt: DOM-Zugriff innnerhalb iframe
- ✅ Skalierbar: Capability-Pyramide (low-trust →iframe, high-trust → in-process)
- ❌ Komplexer: postMessage-Overhead, iframe-DOM-Navigation-Issues
- ❌ iframe-Performance: zusätzliche Rendering-Kontext, speziell auf mobil
- ❌ CSS-Scope: iframe isoliert CSS-Seiteneffekte, aber theme.css injiziert global (muss gelöst werden)

**Aufwand:** hoch (~200–300 Zeilen für iframe-Runtime, postMessage-IPC, Capability-Dispatch)  
**Anwendbar:** für High-Security-Deployment, wo LLM-Automation oder User-Generated Skeletons Standard sind

---

## Empfehlung: Option C (iframe-Sandbox mit Hybrid-Gating)

**Rationale:**
1. **Realistische Threat-Model:** LLM-generierte Skeletons und Manager-Session-Compromises sind echte Szenarien (siehe Audit-Findings).
2. **Backwards-kompatibel:** Alte Themes/Plugins laufen zunächst in-process (Option A-Verhalten), neue Themes können Sandbox opt-in nutzen.
3. **Skalierbar:** Capability-Gating ermöglicht Automatisierung ohne Sicherheits-Regression (LLM-Prompt kann "low-trust" Theme erzeugen, Host injiziert automatisch in iframe).
4. **Performance Adressierbar:** iframe-Rendering wird cache-able, postMessage-Overhead gering bei Theme-Tokens (gering Frequenz).

**Konkrete Implementierung (Stufen):**

**Phase 1 (MVP):**
- theme.js läuft in `<iframe sandbox="allow-same-origin">` mit `<meta http-equiv="Content-Security-Policy" content="script-src 'unsafe-inline'">` (Inline-JS erlaubt, aber kein Fetch/Beacon)
- Theme-Tokens via postMessage vor iframe-Load
- theme.css bleibt global injiziert (kein iframe nötig)
- Plugin-Capability-Registry: Server warnt wenn Plugin keine Capabilities deklariert

**Phase 2 (Hardening):**
- AST-Scan für theme.js vor Injection (Regex auf verdächtige Pattern: `fetch(`, `.xhr(`, `postMessage`, Eval, Function)
- Capability-Enforcement: Plugin mit Capability "external-fetch" darf Fetch; ohne → blockiert
- Test-Gate: Skeleton-Upload läuft AST-Scan + Capability-Check; Fail = Reject oder Sandbox-Erzwingung

**Phase 3 (Full Sandbox):**
- iframe-CSS-Scoping: theme.css wird in iframe-Stylesheet rewritten (prefixing zu `.skeleton-theme { ... }`)
- Plugin-Sandbox-Dispatch: Low-Trust Plugins landen in iframe, High-Trust in-process

---

## Konsequenzen

### Positiv
1. **Erhöhte Sicherheit:** theme.js kann keine Spielerdaten exfiltrieren.
2. **LLM-Ready:** Automatisierte Skeleton-Generierung wird Sicherheitsfall (iframe-Default).
3. **Skalierbar:** Hybrid-Modell erlaubt Trade-offs (Performance vs. Security) pro Plugin.
4. **Audit-Spur:** AST-Scan protokolliert verdächtige Code-Muster; Manager kann Review-Empfehlung bekommen.

### Kosten
1. **Komplexität:** iframe-Runtime + postMessage-IPC erfordern Test-Coverage.
2. **Performance:** iframe-Overhead auf mobil ist messbar (mittel-Priorität).
3. **CSS-Scoping:** theme.css-Isolierung erfordert AST-Rewrite oder Sandboxing (komplex).
4. **Adoption:** Alte Themes müssen Opt-in für Sandbox sein (Rückwärts-Kompatibilität).

### Abhängigkeiten
- Neue Dependenzen: nein (iframe ist browser-nativ, postMessage ist standard)
- Breaking Changes: nein (Status quo wird bevormundet bis explicit opt-in)
- API-Änderungen: `window.razzoozle` global wird zu postMessage-Kanal (Compat-Shim nötig)

---

## Alternativen (verworfen)

### Alt-1: Nur CSP, kein iframe
Bietet nicht genug Schutz; CSP ist bypassbar via Service-Worker oder alternative Exfiltration (img.src beacon, dns-prefetch). iframe ist stärker.

### Alt-2: Nur AST-Scan, kein Sandbox
Heuristik-basiert; ebenfalls bypassbar. Scanning ist eine notwendige Vorbedingung, aber nicht ausreichend Kontrolle.

### Alt-3: Nur Plugins Sandboxen, theme.js privilegiert
theme.js ist genauso risikobehaftet wie Plugins (siehe Audit). Asymmetrischer Schutz ist nicht gerechtfertigt.

### Alt-4: Vollständiger Code-Review vor Upload (kein Sandbox)
Skaliert nicht mit LLM-Automation. Manueller Review wird Bottleneck.

---

## Implementierungs-Notizen

### Phase 1 Konkretisierung
1. **Datei:** `packages/web/src/features/theme/skeleton-runtime-sandbox.ts` — iframe-Lifecycle und postMessage-IPC
2. **Datei:** `packages/common/src/validators/skeleton-ast.ts` — AST-Scan für theme.js
3. **Test:** `packages/web/src/features/theme/__tests__/skeleton-runtime-sandbox.test.ts` — iframe-Injection und Capability-Gating
4. **Gate:** `bash rust/gate.sh` erweitern um Skeleton-AST-Audit

### Nicht im Scope dieses ADRs
- Spezifische CSP-Direktiven (separate ADR SEC-013 o.ä.)
- iframe-Performance-Optimierung (separate Perf-Task)
- Alte-Theme-Migration (dokumentiert in CHANGELOG, nicht ADR)

---

## Referenzen

- **Security-Audit:** `docs/security/verify-security-modules.md` §5, Status valid
- **Skeleton-Doku:** `packages/common/src/skeleton-doc.ts` (renderSkeletonJs — XSS-Warnung bei Zeile 318)
- **Plugin-Validator:** `packages/common/src/validators/plugin.ts` (sandbox enum Zeile 64)
- **Verwandtes:** ADR 009 (Centralized Auth), ADR 011 (TBD — Threat Model)

---

## Status

**proposed** — Wartet auf Owner-Freigabe. Nach Annahme: Phase-1-Implementierung in SEC-012-01, SEC-012-02, SEC-012-03 splitten (je eine Primärdatei pro WP gemäß §11.3-Größenregeln).
