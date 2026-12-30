# Document Inventory

**Date:** 2026-12-30

## Overview

Git tracks 262 Markdown files across the repository, including this inventory.
The `docs/` tree contains 256 files in total. It has 203 Markdown files,
50 images, one server configuration, one performance baseline in JSON and one SDD manifest in YAML.
The tables below count Markdown only.

The tiers follow ADR-004. **Aktuell** identifies a working reference.
**Historisch** identifies a record of an earlier state. For current UI decisions,
start with the [design manifesto](design/MANIFEST.md).

---

## Document Inventory

| Pfad | Zweck | Stufe | Zustand | Anmerkung |
|------|-------|-------|---------|-----------|
| README.md | Public-facing project introduction, features, quickstart | Tier 1: Entry Points | Aktuell | Primary public-facing document; links to all major docs |
| AGENTS.md | Agent onboarding, architecture map, key commands, gotchas | Tier 1: Entry Points | Aktuell | De facto canonical for project structure and developer workflow |
| CLAUDE.md | Developer command reference | Tier 1: Entry Points | Aktuell | Command cheat sheet; cross-referenced from AGENTS.md |
| design.md | UI measurements, tokens and implementation details | Tier 1: Entry Points | Aktuell | Read the design manifesto first |
| CODEX.md | Codex agent configuration / start prompt | Tier 1: Meta & Info | Aktuell | Agent-specific onboarding and configuration |
| CONTRIBUTING.md | Contribution guidelines | Tier 1: Meta & Info | Aktuell | Guidelines for external contributors |
| SECURITY.md | Security policy and disclosure | Tier 1: Meta & Info | Aktuell | CVE reporting and security process |
| SUPPORT.md | Support policy and contact | Tier 1: Meta & Info | Aktuell | User support information |
| THIRD_PARTY_NOTICES.md | Third-party notices and licences | Tier 1: Meta & Info | Aktuell | — |
| CHANGELOG.md | Release changelog and version history | Tier 1: Changelog | Aktuell | Historical release notes (kept current via releases) |
| README.de.md | Localized README (Deutsch) | Tier 1: Localized | Aktuell | German translation of main README |
| README.es.md | Localized README (Español) | Tier 1: Localized | Aktuell | Spanish translation of main README |
| README.fr.md | Localized README (Français) | Tier 1: Localized | Aktuell | French translation of main README |
| README.it.md | Localized README (Italiano) | Tier 1: Localized | Aktuell | Italian translation of main README |
| README.zh.md | Localized README (中文) | Tier 1: Localized | Aktuell | Chinese translation of main README |
| docs/adr/001-ci-source-of-truth.md | CI and deployment pipeline governance | Tier 2: ADR | Aktuell | Establishes how CI/CD decisions are made |
| docs/adr/002-github-gitea-roles.md | GitHub and Gitea repository role definition | Tier 2: ADR | Aktuell | Defines dual-mirror strategy and repo responsibilities |
| docs/adr/003-supported-toolchains.md | Supported development toolchains | Tier 2: ADR | Aktuell | Node, Rust, Python, Docker version requirements |
| docs/adr/004-documentation-source-of-truth.md | Four-tier documentation hierarchy | Tier 2: ADR | Aktuell | Governance framework for all documentation (this inventory's basis) |
| docs/adr/005-version-and-tag-schema.md | Versioning and release tagging strategy | Tier 2: ADR | Aktuell | Semantic versioning and tag format rules |
| docs/adr/006-embedded-migration-architecture.md | Architecture for embedded system migrations | Tier 2: ADR | Aktuell | Design decisions for embedded/offline scenarios |
| docs/adr/007-http-api-documentation-strategy.md | HTTP API documentation approach | Tier 2: ADR | Aktuell | How REST/HTTP endpoints are documented |
| docs/adr/008-mcp-server-host-only-tool.md | MCP server as host-only development tool | Tier 2: ADR | Aktuell | MCP usage and scope within dev environment |
| docs/adr/009-centralized-auth-session-management.md | Centralized authentication and session handling | Tier 2: ADR | Aktuell | Auth architecture and session state management |
| docs/adr/010-authoritative-protocol-types.md | Authoritative wire protocol and type definitions | Tier 2: ADR | Aktuell | How ts-rs and protocol types are generated and maintained |
| docs/adr/011-modularization-boundaries-and-priority.md | Crate and module boundary definitions | Tier 2: ADR | Aktuell | Modularization strategy and priority (monolith guards, etc.) |
| docs/adr/0012-skeleton-plugin-script-trust-boundary.md | Trust boundary for plugin scripts | Tier 2: ADR | Aktuell | — |
| docs/adr/012-experience-kit-boundaries.md | Experience Kit boundaries | Tier 2: ADR | Aktuell | — |
| docs/adr/013-pixi-spine-hybrid-presenter.md | PixiJS and Spine presenter architecture | Tier 2: ADR | Aktuell | — |
| docs/Configuration.md | User guide: server configuration | Tier 2: Reference | Aktuell | Deployment configuration options for end users |
| docs/LOW-LATENCY-MODE.md | User guide: low-latency network mode | Tier 2: Reference | Aktuell | Special configuration for low-latency environments |
| docs/README.md | Internal wiki index and docs table of contents | Tier 2: Reference | Aktuell | Navigation hub for all docs/ subdirectories |
| docs/Self-Hosting.md | User guide: self-hosting and deployment | Tier 2: Reference | Aktuell | How to deploy Razzoozle in self-hosted environments |
| docs/Theming.md | User guide: UI theming and customization | Tier 2: Reference | Aktuell | Theming configuration and customization guide |
| docs/backlog-sdd-start.md | Backlog and roadmap starting spec | Tier 2: Reference | Aktuell | Feature backlog planning document |
| docs/build-baseline.md | Build environment baseline specifications | Tier 2: Reference | Aktuell | Required dependencies and build environment setup |
| docs/rezept-neuer-fragetyp.md | Recipe: adding a new question type | Tier 2: Reference | Aktuell | Step-by-step guide for implementing new question types |
| docs/wave6-7-sdd.md | Wave 6-7 software design specification | Tier 2: Reference | Aktuell | Planning document for waves 6-7 features |
| docs/architecture/experience-kit.md | Experience Kit components and responsibilities | Tier 2: Reference | Aktuell | — |
| docs/development/README.md | Local development setup | Tier 2: Reference | Aktuell | — |
| docs/document-inventory.md | Tracked Markdown and supporting file counts | Tier 2: Reference | Aktuell | — |
| docs/finding-register.md | Project findings register | Tier 2: Reference | Aktuell | — |
| docs/governance/git-object-inventory.md | Git object inventory | Tier 2: Reference | Historisch | Dated record |
| docs/governance/history-cleanup-decision.md | History cleanup decision | Tier 2: Reference | Aktuell | — |
| docs/governance/history-cleanup-runbook.md | History cleanup runbook | Tier 2: Reference | Aktuell | — |
| docs/module-boundaries.md | Module boundaries and layering | Tier 2: Reference | Aktuell | — |
| docs/openapi-status.md | OpenAPI coverage | Tier 2: Reference | Aktuell | — |
| docs/repository-metadata.md | Repository metadata | Tier 2: Reference | Aktuell | — |
| docs/design/LIVING_DESIGN_SYSTEM.md | Living design system specifications (auto-generated) | Tier 2: Design | Aktuell | Auto-generated from W3C tokens; design tokens and utilities |
| docs/design/NGINX_RUST_ONLY_REFERENCE.md | NGINX and Rust-only deployment reference | Tier 2: Design | Historisch | References old Rust-only deployment model; now superseded by Node/Rust hybrid |
| docs/design/answer-reveal-sdd.md | Answer reveal animation and timing spec | Tier 2: Design | Aktuell | Design spec for answer reveal behavior |
| docs/design/api-llm-harmonization-sdd.md | API and LLM harmonization specification | Tier 2: Design | Aktuell | Design for unified API/LLM protocol handling |
| docs/design/bulk-import-sdd.md | Bulk question import feature spec | Tier 2: Design | Aktuell | Design for bulk import functionality |
| docs/design/content-import-sdd.md | Content import and ingestion spec | Tier 2: Design | Aktuell | Design for content import features |
| docs/design/drop-pin-direct-manipulation.md | Drop-pin direct manipulation UX spec | Tier 2: Design | Aktuell | UX design for drop-pin question interactions |
| docs/design/drop-pin-sdd.md | Drop-pin question type specification | Tier 2: Design | Aktuell | Full design doc for drop-pin feature |
| docs/design/fill-blank-matching-sdd.md | Fill-blank and matching question types spec | Tier 2: Design | Aktuell | Design for fill-in-the-blank and matching questions |
| docs/design/gameui-slider-control.md | Game UI slider control design | Tier 2: Design | Aktuell | Design spec for slider controls in game UI |
| docs/design/host-analytics-sdd.md | Host analytics and reporting spec | Tier 2: Design | Aktuell | Design for host-side analytics features |
| docs/design/kahoot-remediation-sdd.md | Kahoot feature remediation specification | Tier 2: Design | Aktuell | Design for implementing missing Kahoot features |
| docs/design/question-preview-sdd.md | Question preview feature specification | Tier 2: Design | Aktuell | Design for question preview in manager |
| docs/design/question-type-contract.md | Question type protocol contract | Tier 2: Design | Aktuell | Interface contract for implementing question types |
| docs/design/quiz-templates-sdd.md | Quiz templates and presets specification | Tier 2: Design | Aktuell | Design for quiz template system |
| docs/design/razzoozle-backlog-completion-sdd.md | Razzoozle backlog completion specification | Tier 2: Design | Aktuell | Design for feature completion roadmap |
| docs/design/sdd-466-puzzle-sequencing.md | SDD-466: Puzzle sequencing feature | Tier 2: Design | Aktuell | Design spec for puzzle sequencing |
| docs/design/sdd-467-word-cloud.md | SDD-467: Word cloud question type | Tier 2: Design | Aktuell | Design spec for word cloud feature |
| docs/design/sdd-468-brainstorming.md | SDD-468: Brainstorming feature | Tier 2: Design | Aktuell | Design spec for brainstorming mode |
| docs/design/sdd-469-confidence-rating.md | SDD-469: Confidence rating feature | Tier 2: Design | Aktuell | Design spec for confidence rating |
| docs/design/sdd-470-micro-lessons.md | SDD-470: Micro lessons feature | Tier 2: Design | Aktuell | Design spec for micro lessons |
| docs/design/sdd-471-self-paced-assignments.md | SDD-471: Self-paced assignments | Tier 2: Design | Aktuell | Design spec for self-paced learning |
| docs/design/sdd-472-ghost-replay-mode.md | SDD-472: Ghost replay mode | Tier 2: Design | Aktuell | Design spec for replay mode |
| docs/design/sdd-473-challenge-mode.md | SDD-473: Challenge mode | Tier 2: Design | Aktuell | Design spec for challenge/competition mode |
| docs/design/sdd-474-qa-live-moderation.md | SDD-474: Q&A live moderation | Tier 2: Design | Aktuell | Design spec for live Q&A moderation |
| docs/design/sdd-475-lobby-music-presets.md | SDD-475: Lobby music presets | Tier 2: Design | Aktuell | Design spec for music/audio in lobby |
| docs/design/sdd-476-seeded-question-randomization.md | SDD-476: Seeded question randomization | Tier 2: Design | Aktuell | Design spec for deterministic shuffling |
| docs/design/sdd-477-manager-participant-cap.md | SDD-477: Manager participant capacity limits | Tier 2: Design | Aktuell | Design spec for participant caps and limits |
| docs/design/sdd-478-results-export-png-pdf.md | SDD-478: Results export to PNG/PDF | Tier 2: Design | Aktuell | Design spec for export functionality |
| docs/design/sdd-479-bulk-question-import.md | SDD-479: Bulk question import | Tier 2: Design | Aktuell | Design spec for bulk import features |
| docs/design/sdd-480-quiz-version-history-rollback.md | SDD-480: Quiz version history and rollback | Tier 2: Design | Aktuell | Design spec for version control on quizzes |
| docs/design/sdd-481-document-content-extractor.md | SDD-481: Document content extraction | Tier 2: Design | Aktuell | Design spec for extracting content from documents |
| docs/design/self-paced-sdd.md | Self-paced learning mode specification | Tier 2: Design | Aktuell | Design spec for self-paced mode |
| docs/design/socket-role-exclusivity-sdd.md | Socket role exclusivity specification | Tier 2: Design | Aktuell | Design spec for role-based socket access |
| docs/design/socket-role-transition-states.md | Socket role transition state machine | Tier 2: Design | Aktuell | State machine for role transitions |
| docs/design/study-practice-modes-sdd.md | Study and practice modes specification | Tier 2: Design | Aktuell | Design spec for study/practice learning modes |
| docs/design/MANIFEST.de.md | Design manifesto in German | Tier 2: Design | Aktuell | German edition |
| docs/design/MANIFEST.md | Design manifesto in English | Tier 2: Design | Aktuell | First reference for UI decisions |
| docs/design/adr-mandantenmodell.md | Tenant model decision | Tier 2: Design | Aktuell | — |
| docs/design/anim-runtime-research-2026-07-30.md | Animation runtime research | Tier 2: Design | Historisch | Dated record |
| docs/design/deep-sea-escape-pixi-motion-sdd.md | Deep Sea motion and puppet rig proposal | Tier 2: Design | Historisch | Dated record |
| docs/design/deep-sea-sprite-hydration-contract.md | Deep Sea sprite hydration contract | Tier 2: Design | Aktuell | — |
| docs/design/deepsea-sidescroll-abnahme.md | Side-scrolling race acceptance criteria | Tier 2: Design | Aktuell | — |
| docs/design/deepsea-sidescroll.md | Side-scrolling race layout and mechanics | Tier 2: Design | Aktuell | — |
| docs/design/experience-kit-migration-map.md | Experience Kit migration and reuse map | Tier 2: Design | Aktuell | — |
| docs/design/experience-modes-ssd.md | Structure of the experience modes | Tier 2: Design | Aktuell | — |
| docs/design/finale-mode-results.md | Finale results and rankings | Tier 2: Design | Aktuell | — |
| docs/design/finale-wire-contract.md | Finale wire protocol | Tier 2: Design | Aktuell | — |
| docs/design/flower-battle-asset-inventory.md | Flower Battle asset inventory | Tier 2: Design | Aktuell | — |
| docs/design/flower-battle-import-gate-checklist.md | Flower Battle asset import checks | Tier 2: Design | Aktuell | — |
| docs/design/flower-battle-pixi-spine-sdd.md | Flower Battle renderer specification | Tier 2: Design | Aktuell | — |
| docs/design/frontend-stack-inventory-wp01.md | Frontend stack for Flower Battle | Tier 2: Design | Historisch | Dated record |
| docs/design/manager-actionfooter-pattern.md | Manager footer actions and placement | Tier 2: Design | Aktuell | — |
| docs/design/pixi-spine-license-gate.md | PixiJS and Spine licence checks | Tier 2: Design | Aktuell | — |
| docs/design/pyramid-climb-asset-sources.md | Pyramid Climb asset provenance | Tier 2: Design | Aktuell | — |
| docs/design/pyramid-climb-pixi-motion-sdd.md | Pyramid Climb motion specification | Tier 2: Design | Aktuell | — |
| docs/design/pyramid-climb-rendering-research.md | Pyramid scene graph research | Tier 2: Design | Historisch | Dated record |
| docs/design/pyramid-maya-design.md | Maya assets and climber constraints | Tier 2: Design | Aktuell | — |
| docs/design/pyramid-polish-spec.md | Pyramid layer geometry and proportions | Tier 2: Design | Aktuell | — |
| docs/design/pyramid-wiring-contract.md | Pyramid asset integration contract | Tier 2: Design | Aktuell | — |
| docs/design/pyramid-wps/contracts/client-contract.md | Pyramid client contract | Tier 2: Design | Aktuell | — |
| docs/design/pyramid-wps/contracts/core7-atmosphere-contract.md | Pyramid atmosphere contract | Tier 2: Design | Aktuell | — |
| docs/design/pyramid-wps/contracts/wire-contract.md | Pyramid wire protocol | Tier 2: Design | Aktuell | — |
| docs/design/scene-quality-direction.md | Scene behaviour across game modes | Tier 2: Design | Aktuell | — |
| docs/design/tiefsee-fischrennen-design.md | Deep Sea fish race design | Tier 2: Design | Aktuell | — |
| docs/design/tiefsee-phase0-audit.md | Race baseline and tie-breaking rules | Tier 2: Design | Historisch | Dated record |
| docs/design/wp-02-03-canvas-host-prep.md | Canvas host API and lifecycle | Tier 2: Design | Aktuell | — |
| docs/sdd/2026-07-27-razzoozle-rest-delivery-false-completion-audit.md | REST API delivery and false completion audit | Tier 2: SDD | Aktuell | Analysis of REST delivery and completion tracking issues (recent) |
| docs/sdd/2026-07-28-lehrkraft-auswertung.md | Teacher evaluation and reporting spec | Tier 2: SDD | Aktuell | Design spec for teacher evaluation features (recent) |
| docs/sdd/2026-07-28-schuelerportal-und-zuweisung.md | Student portal and assignment management spec | Tier 2: SDD | Aktuell | Design for student portal features (recent) |
| docs/sdd/2026-07-28-solo-assignment-targets.md | Solo assignment target specifications | Tier 2: SDD | Aktuell | Design spec for solo assignment features (recent) |
| docs/sdd/2026-07-28-solo-multiplayer-parity.md | Solo and multiplayer parity analysis | Tier 2: SDD | Aktuell | Design spec for feature parity (recent) |
| docs/sdd/2026-07-28-solo-scoring-parity.md | Solo and multiplayer scoring alignment | Tier 2: SDD | Aktuell | Design for scoring consistency (recent) |
| docs/sdd/2026-07-29-error-handling-und-logging.md | Error handling and logging architecture | Tier 2: SDD | Aktuell | Design spec for error/logging (most recent) |
| docs/sdd/fill-blank-matching-contract-freeze.md | Fill-blank and matching contract freeze | Tier 2: SDD | Historisch | Older feature contract; represented in current design docs |
| docs/sdd/game-solo-multiplayer-refactor/00-charter.md | Game solo/multiplayer refactor charter | Tier 2: SDD | Aktuell | Master charter for major game architecture refactor |
| docs/sdd/game-solo-multiplayer-refactor/01-current-game-architecture.md | Current game architecture inventory | Tier 2: SDD | Aktuell | Baseline architecture for refactor planning |
| docs/sdd/game-solo-multiplayer-refactor/02-CHECKLIST.md | Refactor implementation checklist | Tier 2: SDD | Aktuell | Task tracking for refactor work |
| docs/sdd/game-solo-multiplayer-refactor/02-SUMMARY.md | Refactor summary and findings | Tier 2: SDD | Aktuell | High-level summary of refactor scope |
| docs/sdd/game-solo-multiplayer-refactor/02-flow-inventory.md | Game flow inventory (current state) | Tier 2: SDD | Aktuell | Complete catalog of game flows |
| docs/sdd/game-solo-multiplayer-refactor/02b-server-side-flows.md | Server-side game flow specification | Tier 2: SDD | Aktuell | Rust server flow details |
| docs/sdd/game-solo-multiplayer-refactor/03-solo-ux-audit.md | Solo mode UX audit | Tier 2: SDD | Historisch | UX analysis of solo gameplay |
| docs/sdd/game-solo-multiplayer-refactor/04-multiplayer-ux-audit.md | Multiplayer mode UX audit | Tier 2: SDD | Historisch | UX analysis of multiplayer gameplay |
| docs/sdd/game-solo-multiplayer-refactor/05-class-mode-join-spec.md | Class mode join flow specification | Tier 2: SDD | Aktuell | Design spec for class/team join flows |
| docs/sdd/game-solo-multiplayer-refactor/06-security-and-identity.md | Security and identity specifications | Tier 2: SDD | Aktuell | Security requirements for game modes |
| docs/sdd/game-solo-multiplayer-refactor/07-state-machine-and-events.md | State machine and event specifications | Tier 2: SDD | Aktuell | Protocol for game state and events |
| docs/sdd/game-solo-multiplayer-refactor/08-api-and-data-contracts.md | API and data contract definitions | Tier 2: SDD | Aktuell | Wire protocol and data format specs |
| docs/sdd/game-solo-multiplayer-refactor/09-error-and-reconnect-behaviour.md | Error handling and reconnect behavior | Tier 2: SDD | Aktuell | Resilience and recovery specifications |
| docs/sdd/game-solo-multiplayer-refactor/10-accessibility.md | Accessibility audit | Tier 2: SDD | Historisch | Contrast and interaction findings from the review |
| docs/sdd/game-solo-multiplayer-refactor/11-implementation-plan.md | Implementation plan and roadmap | Tier 2: SDD | Aktuell | Staged implementation strategy |
| docs/sdd/game-solo-multiplayer-refactor/13-grok-primary-review.md | Grok agent primary review | Tier 2: SDD | Historisch | Cross-review findings by Grok agent |
| docs/sdd/game-solo-multiplayer-refactor/14-codex-primary-review.md | Codex agent primary review | Tier 2: SDD | Historisch | Cross-review findings by Codex agent |
| docs/sdd/game-solo-multiplayer-refactor/15-cross-review.md | Cross-review adjudication | Tier 2: SDD | Historisch | Reconciliation of review findings |
| docs/sdd/game-solo-multiplayer-refactor/16-adjudication-log.md | Adjudication and decision log | Tier 2: SDD | Aktuell | Record of design decisions made |
| docs/sdd/game-solo-multiplayer-refactor/19-game-component-inventory.md | Game component inventory | Tier 2: SDD | Historisch | Complete list of game components |
| docs/sdd/game-solo-multiplayer-refactor/20-game-state-and-event-inventory.md | Game state and event inventory | Tier 2: SDD | Aktuell | Complete catalog of state and events |
| docs/sdd/game-solo-multiplayer-refactor/21-game-modularization-plan.md | Game modularization plan | Tier 2: SDD | Aktuell | Refactoring strategy for code organization |
| docs/sdd/game-solo-multiplayer-refactor/25-game-element-audit.md | Game element audit | Tier 2: SDD | Historisch | Complete element and component audit |
| docs/sdd/game-solo-multiplayer-refactor/phase0-gaps-and-duplication.md | Phase 0: gaps and duplication analysis | Tier 2: SDD | Aktuell | Baseline analysis of code issues |
| docs/sdd/manager-ui-ux-refactor/18-component-api-guidelines.md | Manager component API guidelines | Tier 2: SDD | Aktuell | API contract for manager components |
| docs/sdd/2026-12-26-auftraege-an-klassen.md | Assignments to classes | Tier 2: SDD | Aktuell | — |
| docs/sdd/experience-client-framework-reference.md | Client framework for experience modes | Tier 2: SDD | Aktuell | — |
| docs/sdd/flower-battle-engine-reference.md | Flower Battle engine reference | Tier 2: SDD | Aktuell | — |
| docs/sdd/flower-battle-locust-swarm-contract.md | Locust swarm contract | Tier 2: SDD | Aktuell | — |
| docs/sdd/flower-battle-plant-render-contract.md | Plant rendering contract | Tier 2: SDD | Aktuell | — |
| docs/sdd/flower-battle-plant-skeleton-contract.md | Plant skeleton contract | Tier 2: SDD | Aktuell | — |
| docs/sdd/flower-battle-plant-style-rules.md | Plant drawing and asset rules | Tier 2: SDD | Aktuell | — |
| docs/sdd/flower-battle-v3-engine-gameplay.md | Flower Battle gameplay and engine | Tier 2: SDD | Aktuell | — |
| docs/sdd/flower-battle-v3-seasons.md | Season rules and reference images | Tier 2: SDD | Aktuell | — |
| docs/sdd/items-mechanic/sdd.md | Item mechanics specification | Tier 2: SDD | Aktuell | — |
| docs/sdd/items-mechanic/tasks.md | Item implementation tasks | Tier 2: SDD | Aktuell | — |
| docs/sdd/pyramid-wire-contract.md | Pyramid wire protocol | Tier 2: SDD | Aktuell | — |
| docs/architecture/README.md | Architecture documentation index | Tier 2: Deployment | Aktuell | Navigation hub for architecture docs |
| docs/containers/baseline.md | Container and deployment baseline | Tier 2: Deployment | Aktuell | Docker, Kubernetes, and container specifications |
| docs/operations/branch-protection.md | Main branch protection | Tier 2: Deployment | Aktuell | — |
| docs/operations/configuration.md | Environment configuration | Tier 2: Deployment | Aktuell | — |
| docs/operations/migrations.md | Database migrations | Tier 2: Deployment | Aktuell | — |
| docs/operations/repository-settings.md | Repository description and settings | Tier 2: Deployment | Aktuell | — |
| docs/operations/self-hosting.md | Self-hosting and operations | Tier 2: Deployment | Aktuell | — |
| docs/releases/process.md | Release and deployment process | Tier 2: Deployment | Aktuell | — |
| docs/releases/rollback-rehearsal-10.0.md | Rollback rehearsal for version 10.0 | Tier 2: Deployment | Historisch | Dated record |
| docs/releases/rollback-rehearsal-9.3.md | Rollback rehearsal for version 9.3 | Tier 2: Deployment | Historisch | Dated record |
| docs/releases/tag-mapping.md | Release tag mapping | Tier 2: Deployment | Aktuell | — |
| docs/gaps/kahoot-feature-matrix-2026.md | Kahoot feature gap matrix | Tier 2: Research | Aktuell | Comparison of Razzoozle vs. Kahoot features |
| docs/gaps/kahoot-gap-analysis-2026-07-23.md | Kahoot gap analysis (2026-07-23) | Tier 2: Research | Aktuell | Detailed gap analysis and remediation roadmap |
| docs/security/rust-razzoozle-security-audit-2026-07-13.md | Rust/Razzoozle security audit (2026-07-13) | Tier 2: Research | Aktuell | Security assessment findings and recommendations |
| docs/audit/experience-kit-animation-inventory.md | Animation inventory and motion constraints | Tier 2: Research | Historisch | Dated record |
| docs/baseline/modules.md | Module and import baseline | Tier 2: Research | Historisch | Dated record |
| docs/baseline/receipt.md | Baseline collection receipt | Tier 2: Research | Historisch | Dated record |
| docs/baseline/releases.md | Release tag baseline | Tier 2: Research | Historisch | Dated record |
| docs/baseline/security.md | Security and session baseline | Tier 2: Research | Historisch | Dated record |
| docs/baseline/workflows.md | Workflow baseline | Tier 2: Research | Historisch | Dated record |
| docs/perf/dicebear-measurement.md | DiceBear performance measurements | Tier 2: Research | Historisch | Dated record |
| docs/perf/web-bundle-baseline.md | Web bundle size baseline | Tier 2: Research | Aktuell | — |
| docs/perf/wp774-summary.md | Performance review for issue 774 | Tier 2: Research | Historisch | Dated record |
| docs/perf/x3-precache.md | Web precache and join payload | Tier 2: Research | Aktuell | — |
| docs/qa/flower-battle-v3-baseline.md | Flower Battle QA baseline | Tier 2: Research | Historisch | Dated record |
| docs/planning/audit-followup-sdd-2026-07-15.md | Audit followup specifications (2026-07-15) | Tier 2: Planning | Historisch | Session planning (historical) |
| docs/planning/backlog-2026-07-16.md | Backlog snapshot (2026-07-16) | Tier 2: Planning | Historisch | Session backlog (historical) |
| docs/planning/i18n-guard-sdd-2026-07-15.md | Internationalization guard specification (2026-07-15) | Tier 2: Planning | Historisch | Feature spec (historical) |
| docs/planning/klassenmanager-fixes-sdd-2026-07-14.md | Classroom manager fixes (2026-07-14) | Tier 2: Planning | Historisch | Bug fix planning (historical) |
| docs/planning/labels-sdd-2026-07-14.md | Labels feature specification (2026-07-14) | Tier 2: Planning | Historisch | Feature spec (historical) |
| docs/planning/manager-followup-implementation-matrix.md | Manager followup implementation matrix | Tier 2: Planning | Historisch | Implementation tracking (historical) |
| docs/planning/manager-followup-sdd-2026-07-22.md | Manager followup specification (2026-07-22) | Tier 2: Planning | Historisch | Feature spec (recent historical) |
| docs/planning/p6-skeleton-structural-tail-sdd.md | P6 skeleton structural tail specification | Tier 2: Planning | Historisch | Feature spec (historical) |
| docs/planning/p6-users-structural-tail-sdd.md | P6 users structural tail specification | Tier 2: Planning | Historisch | Feature spec (historical) |
| docs/planning/razzoozle-backlog-completion-wps.md | Razzoozle backlog completion work packages | Tier 2: Planning | Historisch | Backlog planning (historical) |
| docs/planning/schuelerverwaltung-ausbau-sdd-2026-07-14.md | Student management expansion (2026-07-14) | Tier 2: Planning | Historisch | Feature spec (historical) |
| docs/planning/security-wave-sdd-2026-07-15.md | Security wave specification (2026-07-15) | Tier 2: Planning | Historisch | Security feature planning (historical) |
| docs/planning/wave2-addendum-waveD-2026-07-14.md | Wave 2 addendum for wave D (2026-07-14) | Tier 2: Planning | Historisch | Session planning (historical) |
| docs/planning/wave2-feature-bug-sdd-2026-07-14.md | Wave 2 feature and bug specifications (2026-07-14) | Tier 2: Planning | Historisch | Session planning (historical) |
| docs/planning/wave2b-addendum-sdd-2026-07-14.md | Wave 2B addendum (2026-07-14) | Tier 2: Planning | Historisch | Session planning (historical) |
| docs/planning/welle2-modularisierung-sdd-2026-07-15.md | Modularization wave 2 (2026-07-15) | Tier 2: Planning | Historisch | Refactoring planning (historical) |
| docs/handoff/LESSONS-lanes.md | Implementation lessons from parallel work | Tier 2: Planning | Historisch | Dated record |
| docs/handoff/MAGICTOOLS-TOP25.md | Asset processing tools | Tier 2: Planning | Historisch | Dated record |
| docs/handoff/RETTUNGSPLAN-lanes.md | Recovery of parallel work | Tier 2: Planning | Historisch | Dated record |
| docs/handoff/vecteezy-recipe.md | Vecteezy asset processing procedure | Tier 2: Planning | Historisch | Dated record |
| docs/handover/cross-review-status.md | Cross-review status | Tier 2: Planning | Historisch | Dated record |
| docs/handover/garden-atmosphere-handover.md | Garden renderer handover | Tier 2: Planning | Historisch | Dated record |
| docs/handover/garden-atmosphere-review-AGY.md | Garden renderer review | Tier 2: Planning | Historisch | Dated record |
| docs/handover/garden-atmosphere-review-CURSOR-brief.md | Garden rendering review scope | Tier 2: Planning | Historisch | Dated record |
| docs/handover/garden-atmosphere-review-DEEPSEEK-brief.md | Garden performance review scope | Tier 2: Planning | Historisch | Dated record |
| docs/handover/garden-atmosphere-review-fused.md | Consolidated garden rendering review | Tier 2: Planning | Historisch | Dated record |
| docs/handover/issue-900-AGY-analysis.md | Issue 900 analysis | Tier 2: Planning | Historisch | Dated record |
| docs/handover/issue-900-body.md | Issue 900 description | Tier 2: Planning | Historisch | Dated record |
| docs/handover/issue-900-status.md | Issue 900 status | Tier 2: Planning | Historisch | Dated record |
| docs/handover/review-status.md | Review status | Tier 2: Planning | Historisch | Dated record |
| docs/agents/i18n-guard.md | Internationalization guard automation | Tier 2: Utilities | Aktuell | Agent script for i18n consistency checks |
| docs/agents/locale-sync.md | Locale synchronization automation | Tier 2: Utilities | Aktuell | Agent script for locale file management |
| docs/specs/manager-row-system.md | Manager row system technical specification | Tier 2: Utilities | Aktuell | Detailed technical spec for row-based UI system |
| db/README.md | Database setup and schema documentation | Tier 3 | Aktuell | Postgres database schema and setup guide |
| rust/README.md | Rust server: build, test, performance, crates | Tier 3 | Aktuell | Rust workspace documentation and build instructions |
| packages/web/src/components/ui/ActionFooter.manifest.md | ActionFooter component contract | Tier 3 | Aktuell | — |
| packages/web/src/experiences/flower-battle/__tests__/visual-baselines/README.md | Flower Battle visual baselines | Tier 3 | Aktuell | — |
| packages/web/src/experiences/flower-battle/rendering/atmosphere/README.md | Atmosphere renderer reference | Tier 3 | Aktuell | — |
| packages/web/src/experiences/shared/items/assets.md | Item artwork reference | Tier 3 | Aktuell | — |
| packages/web/public/items/PowerUps/SOURCE.md | Asset sources and licence notes | Tier 3 | Aktuell | — |
| packages/web/public/items/SOURCE.md | Asset sources and licence notes | Tier 3 | Aktuell | — |
| packages/web/public/sounds/ambient/SOURCE.md | Asset sources and licence notes | Tier 3 | Aktuell | — |
| packages/web/src/assets/experiences/deep-sea/source/LICENSE-SOURCES.md | Asset sources and licence notes | Tier 3 | Aktuell | deep-sea |
| packages/web/src/assets/experiences/deep-sea/vendor/coral/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | deep-sea |
| packages/web/src/assets/experiences/deep-sea/vendor/decor/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | deep-sea |
| packages/web/src/assets/experiences/deep-sea/vendor/fish/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | deep-sea |
| packages/web/src/assets/experiences/deep-sea/vendor/kelp/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | deep-sea |
| packages/web/src/assets/experiences/deep-sea/vendor/rock/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | deep-sea |
| packages/web/src/assets/experiences/flower-battle/optimized/atmosphere/SOURCES.md | Asset sources and licence notes | Tier 3 | Aktuell | flower-battle |
| packages/web/src/assets/experiences/flower-battle/source/LICENSE-SOURCES.md | Asset sources and licence notes | Tier 3 | Aktuell | flower-battle |
| packages/web/src/assets/experiences/pyramid/optimized/maya-climber-masked/SOURCE.md | Asset sources and licence notes | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/optimized/maya-climber/SOURCE.md | Asset sources and licence notes | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/optimized/maya-masks/LICENSE-SOURCES.md | Asset sources and licence notes | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/source/LICENSE-SOURCES.md | Asset sources and licence notes | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/source/vendor/clouds/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/source/vendor/fauna/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/source/vendor/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/source/vendor/jungle/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/source/vendor/stone/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | pyramid |
| packages/web/src/assets/experiences/pyramid/source/vendor/structure/frame-map.md | Sprite frame mapping | Tier 3 | Aktuell | pyramid |
| e2e/golden-frames/README.md | Golden frames test documentation | Other | Aktuell | E2E test baseline documentation |
| e2e/stagehand/README.md | Stagehand E2E testing framework | Other | Aktuell | Stagehand-based test framework documentation |
| examples/plugins/starter/ADDON-SKELETON.md | Example plugin skeleton | Other | Aktuell | Plugin development template |
| .github/ISSUE_TEMPLATE/bug_report.md | GitHub bug report template | Other | Aktuell | Issue template for bug reports |
| .github/ISSUE_TEMPLATE/feature_request.md | GitHub feature request template | Other | Aktuell | Issue template for feature requests |
| packages/web/THIRD_PARTY_LICENSES.md | Third-party licenses | Other | Aktuell | License attribution for dependencies |
| .gitea/issue_template/bug.md | Bug report template | Other | Aktuell | — |
| .gitea/issue_template/feature.md | Feature request template | Other | Aktuell | — |
| secrets.example/README.md | Example configuration instructions | Other | Aktuell | — |
| artifacts/flower-battle/plant-after/README.md | Plant comparison images | Other | Historisch | Dated record |
| artifacts/flower-battle/plant-art-v-grok/README.md | Plant comparison images | Other | Historisch | Dated record |
| artifacts/flower-battle/plant-art/README.md | Plant comparison images | Other | Historisch | Dated record |
| artifacts/flower-battle/plant-baseline-skeleton/README.md | Plant comparison images | Other | Historisch | Dated record |
| artifacts/flower-battle/plant-baseline/README.md | Plant comparison images | Other | Historisch | Dated record |
| artifacts/flower-battle/plant-sink-fix/README.md | Plant comparison images | Other | Historisch | Dated record |
| .claude/state/HANDOFF.md | Implementation handover | Tier 4: Operational | Historisch | Dated record |
| scratchpad/garden-atmosphere-report.md | Garden atmosphere report | Tier 4: Operational | Historisch | Dated record |

---

## Summary by Status

| Status | Files |
|--------|------:|
| Aktuell | 197 |
| Historisch | 65 |
| **Total** | **262** |

## Summary by Tier

| Tier | Files |
|------|------:|
| Tier 1: Entry Points | 4 |
| Tier 1: Meta & Info | 5 |
| Tier 1: Changelog | 1 |
| Tier 1: Localized | 5 |
| Tier 2: ADR | 14 |
| Tier 2: Reference | 19 |
| Tier 2: Design | 67 |
| Tier 2: SDD | 45 |
| Tier 2: Deployment | 11 |
| Tier 2: Research | 14 |
| Tier 2: Planning | 30 |
| Tier 2: Utilities | 3 |
| Tier 3 | 27 |
| Other | 15 |
| Tier 4: Operational | 2 |
| **Total** | **262** |

Counts follow `git ls-files '*.md'` and `git ls-files docs` at the date above.
