# Pyramid Flood-Manifest — BACKLOG (Mikro-Split 2026-08-06)

**Maßgeblicher WP-Index** (ersetzt die 31er-Tabelle der Karte §5 als Single
Source). 53 WPs, Issues #1223–#1275, Label `backlog`, Repo
`agent-claude/Razzoozle`. Jedes Issue trägt Zuweisung + copy-paste
DISPATCH-PROMPT; gesplittete Original-Issues tragen ihren verengten Scope als
Issue-Kommentar (WP-ID dort maßgeblich). Contracts (Signatur-Freeze für
Compile-Entkopplung): `contracts/{wire,client,core7-atmosphere}-contract.md`.

Blockiert-durch leer = **sofort startbar**. `*` = Merge-Gate (Start sofort,
Merge wartet): p1-a mergt erst nach p0-a1-GO; p0-c-DONE erst nach p0-a1..a3.
Extern (§5.0 der Karte): CORE-4 auf `feat/deep-sea-scene`; CORE-5/6 bedingt.

## 1. Alle 53 WPs

| WP-ID | Issue | Dateien (Kurzform) | LOC | Agent (fest) | Fallback | blockiert-durch | Welle |
|---|---|---|---|---|---|---|---|
| pyr-p0-a1 | #1223 | read-only (packages/, snapshot.rs) | 0 | codex-gpt5 | codex-gpt5-spark | — | P0 |
| pyr-p0-a2 | #1254 | read-only (win_check.rs, server) | 0 | nv-reasoner | cohere-reasoner | — | P0 |
| pyr-p0-a3 | #1255 | read-only (deep_sea_display.rs, engine) | 0 | or-reasoner-free | kilo-free | — | P0 |
| pyr-p0-b | #1224 | read-only (locales) | 0 | groq-reasoner | nv-reasoner | — | P0 |
| pyr-p0-c | #1225 | Freeze-Vermerk contracts/ | ~40 | codex-gpt5 | codex-gpt5-spark | —* (DONE nach a1–a3) | P0 |
| pyr-p1-a | #1226 | protocol/experience.rs | ~80 | codex-gpt5 | codex-gpt5-spark | —* (Merge nach a1-GO) | P1 |
| pyr-p1-b1 | #1256 | game_flow/projection.rs (+2 Import-Zeilen) | ~30 | cerebras-coder | zhipu-coder | — | P1 |
| pyr-p1-b2 | #1227 | game_flow/pyramid_display.rs | ~120 | cursor-gpt5 | grok-build | p1-a, p1-b1 | P1 |
| pyr-p1-b3 | #1257 | status_emit.rs (Arm :291-293 + Test :1400) | ~15 | zhipu-coder | hf-coder | p1-b2 | P1 |
| pyr-p1-c1 | #1258 | protocol/experience.rs (tests-Modul) | ~60 | nim-coder | ali-coder | p1-a | P1 |
| pyr-p1-c2 | #1228 | pyramid_display.rs (#[cfg(test)]) | ~90 | grok-build | cline-coder | p1-b2 | P1 |
| pyr-p1-d1 | #1229 | bindings/ (generiert) | gen | or-coder-free | zen-coder | p1-a (echte Sequenz) | P1 |
| pyr-p1-d2 | #1259 | common/types/game/experience.ts | ~45 | or-tencent-coder | or-coder-free | — | P1 |
| pyr-p2-a1 | #1230 | web/src/index.css | ~16 | or-coder-free | zen-coder | — | P2 |
| pyr-p2-a2 | #1260 | common/theme-tokens.ts | ~16 | nim-coder | ali-coder | — | P2 |
| pyr-p2-b1 | #1231 | pyramid/rendering/pyramidPalette.ts | ~50 | ali-coder | nebius-coder | p2-a2 | P2 |
| pyr-p2-b2 | #1261 | __tests__/pyramidPalette.test.ts | ~30 | cohere-coder | mimo-coder | p2-b1 | P2 |
| pyr-p2-c1 | #1232 | pyramid/PyramidDisplay.tsx | ~60 | cline-coder | minimax-code | p1-d2 | P2 |
| pyr-p2-c2 | #1262 | __tests__/PyramidDisplay.test.tsx | ~50 | ms-coder | cohere-coder | p2-c1 | P2 |
| pyr-p2-c3 | #1263 | ExperienceDisplay.tsx + Test (Fixture-Umzug) | ~25 | minimax-code | cline-coder | p2-c1 | P2 |
| pyr-p2-d | #1233 | locales via locale-sync.mjs | keys | locale-sync | or-coder-free | p0-b | P2 |
| pyr-p3-a1 | #1234 | rendering/pyramidLayers.ts (Gerüst) | ~80 | codex-gpt5 | codex-gpt5-spark | p2-b1, p3-a2, p3-a3 | P3 |
| pyr-p3-a2 | #1264 | rendering/buildPyramidStructure.ts | ~110 | cursor-gpt5 | grok-build | p2-b1 | P3 |
| pyr-p3-a3 | #1265 | rendering/buildJungleLayers.ts | ~80 | cline-coder | minimax-code | p2-b1 | P3 |
| pyr-p3-b | #1235 | rendering/stepMath.ts + Test | ~90 | or-qwen3-next | zen-coder | — | P3 |
| pyr-p3-c1 | #1266 | rendering/climberSlots.ts | ~110 | codex-gpt5-spark | codex-gpt5 | p2-b1 | P3 |
| pyr-p3-c2 | #1236 | rendering/PyramidScene.ts | ~140 | cursor-gpt5 | grok-build | p3-a1, p3-b, p3-c1 | P3 |
| pyr-p3-d1 | #1267 | __tests__/climberSlots.test.ts | ~60 | zen-coder | nebius-coder | p3-c1 | P3 |
| pyr-p3-d2 | #1237 | __tests__/PyramidScene.test.ts | ~120 | grok-build | cline-coder | p3-c2 | P3 |
| pyr-p3-e | #1238 | attachPyramidPixiApplication.ts + Display-Mount | ~60 | cline-coder | minimax-code | **extern CORE-4**, p3-c2, p2-c1 | P3 |
| pyr-p3-f1 | #1239 | pyramid-preview.html + preview-main.ts | ~90 | antigravity-agy | codex-gpt5 | p3-c2 | P3 |
| pyr-p3-f2 | #1268 | scripts/assets/ (CORE-6) | ~80 | codex-gpt5 | codex-gpt5-spark | bedingt extern CORE-6 | P3 |
| pyr-p4-a | #1240 | _core/atmosphere/{types,noop,index}.ts | ~70 | sonnet-worker | codex-gpt5 | — | P4 |
| pyr-p4-b1 | #1241 | _core/atmosphere/particlePool.ts | ~80 | cursor-gpt5 | grok-build | p4-a | P4 |
| pyr-p4-b2 | #1269 | _core/atmosphere/wind.ts | ~60 | grok-build | cline-coder | p4-a | P4 |
| pyr-p4-c | #1242 | flower-battle/atmosphere (Imports/Adapter) | ~60 | grok-build | cline-coder | p4-a, p4-b1, p4-b2 | P4 |
| pyr-p4-d1 | #1270 | pyramid-atmosphere.constants.ts | ~30 | or-nemotron-nano | or-llama-3.3 | p4-a | P4 |
| pyr-p4-d2 | #1243 | PyramidAtmosphereController.ts | ~130 | cline-coder | minimax-code | p4-a/b1/b2, p4-d1 | P4 |
| pyr-p4-e1 | #1244 | _core/atmosphere/__tests__/ | ~70 | nim-coder | ali-coder | p4-b1, p4-b2 | P4 |
| pyr-p4-e2 | #1271 | pyramid/atmosphere/__tests__/ | ~60 | ali-coder | nim-coder | p4-d2 | P4 |
| pyr-p5-a1 | #1245 | assets source/4902462/ + LICENSE-NOTES | 0 | grok-build | codex-gpt5 | — | P5 |
| pyr-p5-a2 | #1272 | assets source/3296014/ + LICENSE-NOTES | 0 | minimax-code | grok-build | — | P5 |
| pyr-p5-a3 | #1273 | assets source/3024882/ + LICENSE-NOTES | 0 | orca-coder | ali-coder | — | P5 |
| pyr-p5-b | #1246 | _core/svg-bake/ | ~120 | codex-gpt5-spark | codex-gpt5 | — (entfällt, falls Tiefsee liefert) | P5 |
| pyr-p5-c | #1247 | loadPyramidSceneAssets.ts + Layer-Hydration (+ LICENSE-SOURCES-Konsolidierung) | ~100 | cline-coder | minimax-code | p5-a1, p5-b, p3-a2 | P5 |
| pyr-p5-d | #1248 | rendering/ClimberView.ts + Figuren-Aliase | ~120 | cursor-gpt5 | grok-build | p5-a2, p5-b, p3-c1 | P5 |
| pyr-p5-e | #1249 | Icon-Aliase + layer-glyph-decor | ~60 | or-coder-free | zen-coder | p5-a3, p5-b, p3-a1 | P5 |
| pyr-p6-a | #1250 | PyramidPresenterHud.tsx | ~70 | cline-coder | minimax-code | p2-c1, p2-d | P6 |
| pyr-p6-b1 | #1251 | PyramidPlayerStatus.tsx | ~60 | cursor-gpt5 | grok-build | p1-d2, p2-d | P6 |
| pyr-p6-b2 | #1274 | features/game player-status-Wiring (LWW) | ~80 | sonnet-worker | cursor-gpt5 | p6-b1 | P6 |
| pyr-p6-c | #1252 | e2e/helpers/pyramid.ts | ~90 | codex-gpt5 | codex-gpt5-spark | p3-e, p2-c1 | P6 |
| pyr-p6-d1 | #1275 | e2e/experience-display-content-free.spec.ts | ~12 | or-llama-3.3 | or-nemotron-nano | p2-c3 | P6 |
| pyr-p6-d2 | #1253 | e2e/pyramid.spec.ts | ~140 | grok-build | cline-coder | P3 komplett, p6-a/b/c | P6 |

Schnitt-Ausnahmen (begründet in den Issues): p3-b (pure Funktionen + Tests),
p2-c3 (Branch + Test-Update untrennbar, ~25 LOC), p3-e (Integrationspunkt),
p6-d2 (Abschluss-Spec).

## 2. FLUT-START — 16 sofort startbare WPs (eine Dispatch-Nachricht)

Alle Prompts liegen copy-paste-fertig im jeweiligen Issue-Body (Abschnitt
„DISPATCH-PROMPT"). Lane-Deckelung eingehalten: max. 3 (codex), sonst ≤1–2
pro Lane, 14 verschiedene Lanes — kein Quota-Engpass killt die Breite.

| # | WP-ID | Issue | Agent | Typ |
|---|---|---|---|---|
| 1 | pyr-p0-a1 | #1223 | codex-gpt5 | read-only Audit |
| 2 | pyr-p0-a2 | #1254 | nv-reasoner | read-only Audit |
| 3 | pyr-p0-a3 | #1255 | or-reasoner-free | read-only Audit |
| 4 | pyr-p0-b | #1224 | groq-reasoner | read-only i18n-Inventar |
| 5 | pyr-p0-c | #1225 | codex-gpt5 | Contract-Freeze (DONE nach 1–3) |
| 6 | pyr-p1-a | #1226 | codex-gpt5 | Rust Wire-Typen (Merge nach a1-GO) |
| 7 | pyr-p1-b1 | #1256 | cerebras-coder | Rust projection.rs-Hebung |
| 8 | pyr-p1-d2 | #1259 | or-tencent-coder | TS Hand-Mirror (Contract wörtlich) |
| 9 | pyr-p2-a1 | #1230 | or-coder-free | CSS-Token-Block |
| 10 | pyr-p2-a2 | #1260 | nim-coder | Token-Union |
| 11 | pyr-p3-b | #1235 | or-qwen3-next | stepMath pur + Tests |
| 12 | pyr-p4-a | #1240 | sonnet-worker | CORE-7 types+noop (worktree) |
| 13 | pyr-p5-a1 | #1245 | grok-build | Vecteezy Set 4902462 |
| 14 | pyr-p5-a2 | #1272 | minimax-code | Vecteezy Set 3296014 |
| 15 | pyr-p5-a3 | #1273 | orca-coder | Vecteezy Set 3024882 |
| 16 | pyr-p5-b | #1246 | codex-gpt5-spark | CORE-5 svg-bake (Vorprüfung eingebaut) |

**Nachrück-Logik (Orchestrator):** Sobald ein Blocker gemergt ist, das
nächste WP aus §1 mit leer gewordener Spalte dispatchen — z. B. schaltet
p2-a2-Merge sofort p2-b1 frei; p2-b1-Merge schaltet p3-a2, p3-a3, p3-c1
gleichzeitig frei (3er-Nachrück-Welle); p4-a-Merge schaltet p4-b1, p4-b2,
p4-d1 frei. Reviewer je Welle: Karte §5.2. Merge-Reihenfolge bei
Datei-Berührung: p1-b1 vor p1-b2 vor p1-b3 (alle anderen datei-disjunkt).
