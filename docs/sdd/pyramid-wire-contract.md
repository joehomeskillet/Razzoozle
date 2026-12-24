# Pyramid Wire-Contract (Stateless Projection Spec)

**Status: Frozen 2026-08-06** (Wave-0 Interface-Contract, derives from design §2 and preceding Contract-Freeze tasks).

**Purpose:** Define the serialization contract for PyramidClimb team-state projection, enabling parallel P1 (Rust implementation), P2 (Client sync), and P3 (Scene render) without cross-file edits.

**Audience:** Implementers read §1–3 (Rust types, step formula, JSON examples); test writers read §4 (invariants); clients read §5 (TypeScript mirror).

---

## 1. Rust Type Definitions (Binding Standard)

Target file: `rust/protocol/src/experience.rs` — replaces TeamStep stub (lines 81–85, 630–632).

### PyramidTeamState

| Field | Type | Serde Case | Optional | pre-Reveal Value | post-Reveal Behavior |
|-------|------|-----------|----------|------------------|---------------------|
| `team_id` | `String` | `camelCase` | No | Populated from `Game.teams` | Unchanged |
| `name` | `String` | `camelCase` | No | Team name | Unchanged |
| `rank` | `i32` | `camelCase` | No | 1-based (1 = leader) | Stable sort: score desc, tie-break team_id asc |
| `score` | `i32` | `camelCase` | No | Sum of all member `points` | Updated if new round results |
| `step` | `i32` | `camelCase` | No | `round(team_avg / target × step_count)`, clamped [0, step_count] | Recalculated only if score changed |
| `delta` | `i32` | `camelCase` | No | **ALWAYS 0 pre-reveal** (reveal discipline) | Computed as `step(new_score) − step(old_score)` only in post-reveal window |
| `answered_count` | `i32` | `camelCase` | No | Count of team members with a submitted answer for current question | Unchanged until next question |
| `member_count` | `i32` | `camelCase` | No | Total members in this team | Unchanged (fixed at game start) |
| `last_ratio` | `Option<f64>` | `camelCase` | Yes (skip_if_none) | **Omitted entirely pre-reveal** (not `null`) | `correct_members / max(1, eligible_members)` only in post-reveal window |

**Rust skeleton:**

```rust
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidTeamState {
    pub team_id: String,
    pub name: String,
    pub rank: i32,
    pub score: i32,
    pub step: i32,
    pub delta: i32,
    pub answered_count: i32,
    pub member_count: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub last_ratio: Option<f64>,
}
```

### PyramidBackground

| Field | Type | Serde Case | Optional | Value Source |
|-------|------|-----------|----------|---------------|
| `seed` | `String` | `camelCase` | No | `game.flower_battle_seed.to_string()` (persisted session CSPRNG seed, same as DeepSea-Race-Form §2.1) |
| `recipe_version` | `i32` | `camelCase` | No | `PYRAMID_RECIPE_VERSION` constant (current: 1) |

**Rust skeleton:**

```rust
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidBackground {
    pub seed: String,
    pub recipe_version: i32,
}

pub const PYRAMID_RECIPE_VERSION: i32 = 1;
pub const PYRAMID_STEP_COUNT: i32 = 9;  // 9 terraces + temple platform
```

### PyramidPayload

| Field | Type | Serde Case | Optional | Value |
|-------|------|-----------|----------|-------|
| `team_steps` | `Vec<PyramidTeamState>` | `camelCase` | No | Ordered by rank (score desc, tie-break team_id asc); **deterministic iteration order** required for byte-identical serialization |
| `step_count` | `i32` | `camelCase` | No | **Always `PYRAMID_STEP_COUNT` (9).** Mirrored in payload to allow client to derive terrain height. |
| `background` | `PyramidBackground` | `camelCase` | No | Deterministic decor seed + version |

**Rust skeleton:**

```rust
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidPayload {
    pub team_steps: Vec<PyramidTeamState>,
    pub step_count: i32,
    pub background: PyramidBackground,
}
```

---

## 2. Step-Calculation Formula (Binding, No Approximation)

The `step` field (0..=step_count) is a **deterministic projection** of cumulative quiz performance into pyramid height. Applied identically pre-reveal (for consistency checks) and post-reveal (for broadcast).

### Inputs (per team, sourced from game state)

- **`score`**: Sum of all member points from results; monotonically increasing.
- **`member_count`**: Total team members (static, set at game start).
- **`scored_questions_total`**: Count of questions marked `is_experience_scored_question` in the quiz definition. Source: query the active quiz session, count qualifying questions. **pyr-p0-a identifies the canonical constant/function.**
- **`MAX_QUESTION_POINTS`**: Ceiling point value per question. **pyr-p0-a identifies the canonical constant.**
- **`team_round_points`** (post-reveal only): Sum of points awarded to team in the just-revealed question. Sourced from `last_round_results` (ephemeral state, pattern: `engine/src/state/results.rs:4–15`).

### Algorithm

```
team_avg = score as f64 / max(1, member_count) as f64

target = if scored_questions_total > 0 {
           scored_questions_total as f64 * MAX_QUESTION_POINTS as f64
         } else {
           1.0  // avoid division by zero; step = 0
         }

raw = team_avg / target

step = (raw * step_count as f64).round() as i32
step = step.clamp(0, step_count)

// delta (post-reveal only): "steps gained in this round"
old_score = score - team_round_points
old_step = calculate_step(old_score, member_count, scored_questions_total, MAX_QUESTION_POINTS, step_count)
delta = step - old_step

// last_ratio (post-reveal only): "fraction of team members who answered correctly"
last_ratio = correct_members as f64 / max(1.0, eligible_members as f64)
```

### Rounding Rule

- Use banker's rounding (round-to-even) or explicit rounding at 0.5: `(raw * step_count + 0.5).floor()`. Must match Rust `f64::round()` exactly (rounds away from zero for .5). Test invariant: identical game state ⇒ identical payload bytes.

### Edge Cases

| Condition | Result |
|-----------|--------|
| `member_count = 0` | Treat as `team_avg = 0`, step = 0 |
| `scored_questions_total = 0` | Target = 1, step = 0 (no questions to climb) |
| `score > target` | Clamp to step_count (team can never exceed 9) |
| post-Reveal, `delta < 0` | Impossible (monotonic score), but clamp to 0 defensively |
| `eligible_members = 0` (no valid answers) | `last_ratio = 0.0` |

---

## 3. Post-Reveal Window (Enforce Disclosure Discipline)

The `delta` and `last_ratio` fields **MUST** only be populated when the game is in a post-reveal broadcast window. Pre-reveal broadcasts (question running, players answering) must have `delta = 0` and `lastRatio` omitted entirely.

**Post-Reveal Window states** (from `GamePhase` enum, `game_flow/experience.rs` and downstream):
- `ShowResult`
- `ShowRoundRecap`
- `ShowLeaderboard`
- `Finished`

**Helper function** (new, sharable across DeepSea + Pyramid, target: `rust/server/src/socket/manager/game_flow/projection.rs`):

```rust
pub(crate) fn in_post_reveal_window(phase: &GamePhase) -> bool {
    matches!(phase, 
        GamePhase::ShowResult 
        | GamePhase::ShowRoundRecap 
        | GamePhase::ShowLeaderboard 
        | GamePhase::Finished
    )
}
```

**Pre-Reveal (question is live):**
```rust
// All teams have delta = 0
// No team has last_ratio in the serialized output
```

**Post-Reveal (results shown):**
```rust
// delta = step_gained (may be 0 if tied or trailing)
// last_ratio = correct / eligible (optional, always Some if present)
```

---

## 4. JSON Wire Examples

### Pre-Reveal (question is running, 2 teams)

```json
{
  "mode": "pyramid",
  "data": {
    "teamSteps": [
      {
        "teamId": "team-red",
        "name": "Rot",
        "rank": 1,
        "score": 300,
        "step": 3,
        "delta": 0,
        "answeredCount": 1,
        "memberCount": 2
      },
      {
        "teamId": "team-blue",
        "name": "Blau",
        "rank": 2,
        "score": 150,
        "step": 2,
        "delta": 0,
        "answeredCount": 0,
        "memberCount": 2
      }
    ],
    "stepCount": 9,
    "background": {
      "seed": "1234567890123456789",
      "recipeVersion": 1
    }
  }
}
```

**Key observations:**
- No `lastRatio` fields anywhere (pre-reveal discipline).
- Both teams have `delta: 0`.
- `answered_count` reflects submissions so far (neutral — no correctness data).

### Post-Reveal (Rot answered correctly, Blau partially)

Same structure, modified fields:

```json
{
  "mode": "pyramid",
  "data": {
    "teamSteps": [
      {
        "teamId": "team-red",
        "name": "Rot",
        "rank": 1,
        "score": 350,
        "step": 4,
        "delta": 1,
        "answeredCount": 2,
        "memberCount": 2,
        "lastRatio": 1.0
      },
      {
        "teamId": "team-blue",
        "name": "Blau",
        "rank": 2,
        "score": 150,
        "step": 2,
        "delta": 0,
        "answeredCount": 2,
        "memberCount": 2,
        "lastRatio": 0.5
      }
    ],
    "stepCount": 9,
    "background": {
      "seed": "1234567890123456789",
      "recipeVersion": 1
    }
  }
}
```

**Changes from pre-reveal:**
- `score` updated for Rot (300 → 350).
- `step` updated for Rot (3 → 4).
- `delta` shows gain (0 → 1 for Rot, 0 for Blau).
- `lastRatio` now present (1.0 for Rot = both correct, 0.5 for Blau = one of two).

---

## 5. TypeScript Hand-Mirror (Client-Side Type)

Target file: `packages/common/src/types/game/experience.ts` — must parallel Rust types exactly.

```typescript
/**
 * Hand-mirrored from rust/protocol/bindings/PyramidTeamState.ts.
 * Do NOT auto-generate; keep source-of-truth comment.
 */
export interface PyramidTeamState {
  teamId: string
  name: string
  rank: number
  score: number
  step: number
  delta: number
  answeredCount: number
  memberCount: number
  lastRatio?: number  // Only present post-reveal
}

/**
 * Hand-mirrored from rust/protocol/bindings/PyramidBackground.ts.
 */
export interface PyramidBackground {
  seed: string
  recipeVersion: number
}

/**
 * Client-side view of the Pyramid payload body.
 * Supplements ExperiencePayload union (FLB + DeepSea unchanged).
 */
export interface PyramidState {
  teamSteps: PyramidTeamState[]
  stepCount: number
  background: PyramidBackground
}
```

Update `ExperiencePayload` union additively (append Pyramid variant, do not modify existing FLB/DeepSea types).

---

## 6. Mandatory Invariants (Test & Review Checklist)

Tests in `pyr-p1-c` (Payload Wave 1, test-only WP) verify all invariants. These are **not negotiable**; failure blocks merge to main.

### 6.1 Determinism
- **Invariant:** Identical `Game` state (same quiz, same player scores, same phase) always produces byte-identical `PyramidPayload`.
- **Test:** Serialize twice; compare bytes (not just JSON-parsed equality).
- **Why:** Enables deterministic e2e testing and snapshot matching.

### 6.2 Reveal Discipline
- **Invariant:** Pre-reveal broadcasts must have `delta === 0` for all teams and `last_ratio` **omitted entirely** (not `null`, not `undefined`; must be absent from JSON).
- **Invariant:** Post-reveal broadcasts must have `delta ∈ [−step_count, step_count]` (usually ≥ 0 by monotonicity) and `last_ratio` present for all teams.
- **Test:** Enumerate `GamePhase` values; verify Window-gate against the state.
- **Why:** Preserves quiz integrity; prevents score-leaking during active questions.

### 6.3 Monotonicity (Non-Decreasing Steps)
- **Invariant:** For any sequence of rounds, `step[n+1] >= step[n]` per team (steps never fall).
- **Test:** Property-based test: generate random score increments; verify step monotonicity.
- **Why:** Climbing is one-way (cumulative score implies permanent height).

### 6.4 Clamping
- **Invariant:** `step ∈ [0, step_count]` (0 ≤ step ≤ 9) for all teams, always.
- **Test:** Boundary tests: `score = 0` ⇒ step 0; `score >> target` ⇒ step 9.
- **Why:** Prevents renderer out-of-bounds errors.

### 6.5 Fairness (Per-Member Scoring)
- **Invariant:** Two teams with equal per-member average (`score / member_count`) must have equal `step`, regardless of absolute `member_count`.
- **Test:** Create teams {A: 2 members, 600 points}, {B: 3 members, 900 points}; verify `step_A === step_B`.
- **Why:** Prevents artificial advantage from team size.

### 6.6 Ranking Stability
- **Invariant:** Teams ordered by `score` (desc); tie-break by `team_id` (asc, lexicographic). Rank values are 1-based. Order must be identical across consecutive emits for same game state.
- **Test:** Unit test the sort explicitly; verify rank assignment (rank[0] = 1, not 0).
- **Why:** Client depends on canonical ranking order for display and edge-trigger detection.

### 6.7 Step-Count Invariant
- **Invariant:** Every payload's `step_count` equals `PYRAMID_STEP_COUNT` (constant 9).
- **Test:** Assert `step_count == 9` in every generated payload.
- **Why:** Client assumes fixed terrain height; value in payload is redundant but required for client-side determinism (no magic constants).

### 6.8 Member-Count Edge Case
- **Invariant:** `member_count = 0` is defensively handled (team_avg = 0, step = 0), but should not occur in practice (game forbids empty teams). If it does, no panic.
- **Test:** Explicit zero-member team serialization.
- **Why:** Prevents div-by-zero; satisfies Rust safety rules.

---

## 7. Scope Clarification (What This Contract Covers)

✅ **Included:**
- Rust struct definitions (names, types, serialization format).
- Step-calculation algorithm (formula, inputs, edge cases).
- Reveal-window enforcement (pre- vs. post-reveal field visibility).
- JSON wire format (examples, field naming, optional-field omission).
- TypeScript mirror (client-side types, hand-written, version-stable).
- Invariants (determinism, reveal discipline, monotonicity, fairness, ranking).

❌ **Excluded (handled separately in Wave-1+ WPs):**
- Builder function implementation (pyr-p1-b: aggregation logic, source data binding).
- Client rendering & interaction (pyr-p2+: `PyramidDisplay`, scene, climber animation).
- Asset mapping & stylization (pyr-p4+: tokens, palette, atmosphere).
- Performance optimization (pyr-p5+: caching, multi-threaded ranking, etc.).

---

## 8. References & Supersession

- **Design:** `docs/design/pyramid-maya-design.md` §2 (Server-Design, Projection Pattern).
- **Contracts (Freeze Verified):**
  - `docs/design/pyramid-wps/contracts/wire-contract.md` — Rust types, builder contract.
  - `docs/design/pyramid-wps/contracts/client-contract.md` — Client tokens, layers, scene API (no changes to wire format).
  - `docs/design/pyramid-wps/contracts/core7-atmosphere-contract.md` — Atmosphere controller interface (no changes to wire format).
- **Predecessor Audits:**
  - `docs/design/tiefsee-phase0-audit.md` — Emit-Generic precedent (DeepSea-Race-Form, post-reveal pattern).
  - `docs/sdd/flower-battle-engine-reference.md` §3 — Team-mode guardrails.
- **This Document:** Single source of truth for the network/storage wire contract. Implementers read this, not the individual WP contract files.

---

## 9. Gate Checklist (Before Freezing)

- [ ] Rust skeleton compiles (types are syntactically sound).
- [ ] `PYRAMID_STEP_COUNT` and `PYRAMID_RECIPE_VERSION` are constants in `experience.rs`.
- [ ] Serde derives match `camelCase` naming (test: manual JSON round-trip).
- [ ] Post-reveal window helper function is shared (not duplicated from DeepSea).
- [ ] Step-formula unit tests pass for edge cases (member_count=0, scored_questions=0, score >> target).
- [ ] JSON examples are valid (run through `serde_json::from_str` + to_string).
- [ ] TypeScript mirror types compile without errors.
- [ ] This document was committed to main (not a branch).

---

**Document Revision:** 1  
**Frozen By:** pyr-p0-c (2026-08-06)  
**Next Review:** Upon pyr-p1-c merge (Payload Wave 1 payload types ready for client sync).


---

## 10. Collect-Grant Item Spawns Contract (W0-Freeze, pyr-collect-grant)

**Status: Additive Wire-Contract (R23 — new types, no changes to existing payloads)**

### 10.1 PyramidItemSpawn Type

Live server state of one collectible pickup slot (position + type + idempotency generation). Always exactly 3 entries, ordered by `slot_index`. Positions live in the SAME `step` domain as `PyramidTeamState.step` (0..=9) — NOT `proportional_step`.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidItemSpawn {
    /// Stable slot identity (0..3), constant across respawns.
    pub slot_index: i32,
    /// Terrace 1..=8 (never 0 = start, never 9 = temple/finish).
    pub step: i32,
    /// Fixed per `slot_index` — see §10.2 (never re-rolled on respawn).
    pub item_id: ItemTypeId,
    /// Increments on every collect+respawn. The idempotency/generation key
    /// — a (team_id, slot_index, spawn_seq) triple can grant at most once.
    pub spawn_seq: u32,
}
```

`PyramidPayload` gains `pub item_spawns: Vec<PyramidItemSpawn>,` (appended after `is_final_stretch`, matches append-only precedent). Length always 3.

### 10.2 PyramidItemCounts Type

Per-player item inventory mirror for reconnect resync (protocol-native mirror of `server::state::game::PlayerItemInventory`).

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PyramidItemCounts {
    pub skip: i32,
    pub push_down: i32,
}
```

`PyramidPlayerStatus` gains `pub item_counts: PyramidItemCounts,` (appended).

### 10.3 PlayerItemGranted S2C Event

Server-authoritative inventory increment when a player's team's climber reaches (or is already past, in one jump) a pickup's step. R23 additive event.

```rust
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PlayerItemGranted {
    pub game_id: String,
    pub item_id: ItemTypeId,
    /// Authoritative post-grant count for `item_id` (client sets, not adds —
    /// closes any optimistic-drift window).
    pub new_count: u8,
    /// Which team's climb triggered the grant (toast copy context).
    pub team_id: String,
}
```

Wire constant: `player:item:granted` (`constants::player::ITEM_GRANTED`).

### 10.3a Live `PyramidPlayerStatus` (`player:pyramidStatus`)

Players never receive `game:experience` during the game (that envelope carries all standings and belongs to the display). Their client learns about its own team from `PyramidPlayerStatus`, sent to each connected player's own socket:

- right before every `SELECT_ANSWER` (this makes the item buttons usable),
- after every accepted Push-Down (the possible targets changed),
- after every post-reveal `resolution` (own step and granted items are up to date), and
- to the acting player only, after a refused `player:item:apply`.

The same payload is part of `player:successReconnect`. It has the player's own team row, `itemCounts`, and additively `targetTeamIds: string[]`: the teams the server would accept as a Push-Down target right now (above step 0, own team excluded), sorted by id, empty without an own team. No steps, scores or ranks of other teams.

There is no `revision`: the live event and the whole reconnect payload (status, question, answer lock, inventory) are both built and sent under the same Game guard, so an older state cannot reach a socket after a newer one.

`player:item:apply` carries the required `questionIndex` (zero-based), the question on screen when the player tapped. The server refuses the item without consuming it when another question is open.

Wire constant: `constants::player::PYRAMID_STATUS`.

### 10.4 JSON Examples

Post-reveal, one grant already happened:

```json
{
  "mode": "pyramid",
  "data": {
    "teamSteps": [ /* unchanged shape */ ],
    "stepCount": 9,
    "background": { "seed": "123...", "recipeVersion": 1 },
    "isFinalStretch": false,
    "itemSpawns": [
      { "slotIndex": 0, "step": 2, "itemId": "skip", "spawnSeq": 0 },
      { "slotIndex": 1, "step": 6, "itemId": "push-down", "spawnSeq": 1 },
      { "slotIndex": 2, "step": 8, "itemId": "push-down", "spawnSeq": 0 }
    ]
  }
}
```

Slot 1 shows `spawnSeq: 1` and a new `step: 6` (was 5) — a team already collected generation 0 there and it respawned. Grant event emitted once at that transition:

```json
{ "gameId": "game-1", "itemId": "push-down", "newCount": 2, "teamId": "team-red" }
```

### 10.5 Scope & Invariants

- **R-1 Server-only trigger:** Grant evaluation reads only server-authoritative `step` (same source as `current_team_step`). Client never sends "I collected" — no new C2S event.
- **R-2 Idempotency:** `(team_id, slot_index, spawn_seq)` grants once. Prevents farming via PushDown oscillation.
- **R-3 Crossing, not Exact-Match:** Trigger is `team.step >= slot.step`, not `==` — teams can skip a slot and redeem anyway.
- **R-6 Socket Delivery:** Emitted only to connected sockets; inventory incremented for all team members (online + offline); reconnect fetches via `item_counts`.
- **R-7 Throttle:** At most one `player:item:granted`-emit per `(client_id, item_id, spawn_seq)` — test ensures repeated evaluation without state-change yields 0 events.

---

**Document Revision:** 2  
**W0-Contract Added:** 2026-08-13  
**Status:** Contract-Freeze for W0 (types only, engine deferred to W1-B).
