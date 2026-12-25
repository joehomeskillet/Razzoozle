// e2e/flower-battle.spec.ts — Flower-Battle main-flow e2e (FLB-T6).
//
// Scenario: manager login -> enable experience and team modes -> create
// a test-owned copy of "E2E All Types" -> set experience mode flower_battle + team mode
// auto -> 2 players join -> host starts game -> Q1..Q3 answered by P1
// (correct/fast) and P2 (wrong/delayed) -> powerup offer poll -> vote
// acid_rain -> target vote -> assert acid_rain effect on P2 -> display
// route (world-shell) shows no question-text -> Q4..Q12 -> game
// completed -> cleanup 4 contexts.
//
// FIX for WP-OFFER-TIMING (Issue 1358): Offer fires after Q2 with 8-second
// timeout. E2E step 14 (original) polled AFTER Q3 answered (8+ seconds later),
// causing the offer to expire. Solution: Check powerup offer immediately after
// Q2 reveal (step 14), before advancing to Q3.
//
// FIX for FLB-1372 (Issue 1372): Vote resolution occurs BEFORE the NEXT
// question's reveal (flower_battle_votes_tick.rs → lifecycle/mod.rs:395).
// The powerup selection is only emitted AFTER Q3-reveal, so the target vote
// dialog cannot appear immediately after vote-submit; it appears only after
// Q3 is answered. Spec choreography corrected: Step 14 vote-submit → Step 15
// advance to Q3 + answer Q3 → Step 16 target-vote-dialog appears (post-reveal)
// → Step 17 target selection + submit.
//
// FIX for Issue 1383 (step 20): Effect chip window is milliseconds (rev4→rev5
// during Q3 growth). Test refactored to verify payload arrival (real guarantee)
// instead of DOM visibility in Q4 (not guaranteed). Component rendering tested
// separately in FlowerBattlePlayerStatus.test.tsx.
//
// FIX for Issue 1383/1387 (step 20, step 21, step 25): fertilizer powerup is not
// a status (not in activeEffects). Test now branches on chosen powerup type:
// Status types (acid_rain, locust_swarm, sunbeam, umbrella_shield) verify
// activeEffects payload; non-status types (fertilizer) verify powerupApplied
// event frame. Steps 21 and 25 fixed: garden-battle-canvas-host (live canvas)
// replaces phantom flower-garden-scene (fallback-only).
//
// The host advances all twelve scored questions through the between-round
// control. The host, display and phones then show the live finale projection.
import { expect, test, type Page } from "@playwright/test"
import quizFixture from "./fixtures/all-types-quiz.json" with { type: "json" }
import {
  answerOneQuestion,
  advanceToLeaderboardAndNext,
  hostClickStartGame,
  playerJoin,
} from "./helpers/flower-battle"
import { finishExperienceGame, openLiveGame, type LiveGame } from "./helpers/live-game"

// E-12rev filter: 17 Fragen → 12 scored. Unscored (filtered):
// Index 3 (poll), 10 (brainstorm), 11 (confidence), 12 (micro-lesson), 16 (word-cloud)
// Verbleibend: 0,1,2, 4,5,6,7,8,9, 13,14,15
const SCORED_QUESTION_INDICES = [0, 1, 2, 4, 5, 6, 7, 8, 9, 13, 14, 15]

const PLAYER1 = "FlbP1"
const PLAYER2 = "FlbP2"

// Issue 1383: Powerup types are split into two categories based on how the
// engine resolves them.
//
// Status powerups (acid_rain, locust_swarm, sunbeam, umbrella_shield) are
// stateful effects: they are applied in resolve_votes_before_reveal (the
// backend engine.rs module), which runs BEFORE the next question's reveal.
// These effects appear in the playerStatus payload's activeEffects array and
// are consumed immediately in apply_question_growth (during base growth
// calculation). Test step 20 polls playerStatus frames for the activeEffects
// payload to verify effect delivery.
//
// Non-status powerups (fertilizer) are instant/one-shot effects: they do not
// enter activeEffects because they have no duration. Instead, the backend
// emits a separate powerupApplied event frame to signal completion. Test
// step 20 branches on powerup type: for non-status, poll powerupApplied
// event frames instead of playerStatus.activeEffects.
const STATUS_POWERUP_TYPES = ["acid_rain", "locust_swarm", "sunbeam", "umbrella_shield"]


test.describe("Flower Battle main flow (FLB-T6)", () => {
  test("25-step main flow + confidentiality gate", async ({ browser, baseURL }) => {
    test.setTimeout(600_000)

    const hostCtx = await browser.newContext()
    const player1Ctx = await browser.newContext()
    const player2Ctx = await browser.newContext()
    const displayCtx = await browser.newContext()
    const host = await hostCtx.newPage()
    const player1 = await player1Ctx.newPage()
    const player2 = await player2Ctx.newPage()
    const display = await displayCtx.newPage()

    // WebSocket frame capture for effect-payload verification (Issue 1383).
    // The effect exists for milliseconds during Q3→Q4 transition: applied in
    // resolve_votes_before_reveal (pre-Q3 reveal), consumed immediately in
    // apply_question_growth (during Q3 growth calculation). This test verifies
    // the payload chain works (frame arrives with activeEffects), not that the
    // UI chip remains visible in Q4 (it doesn't — product design constraint).
    const playerStatusFrames = {
      p1: [] as any[],
      p2: [] as any[],
    }

    // Issue 1383: Capture powerupApplied frames for non-status powerups (e.g. fertilizer).
    // Socket.io frames carry an engine.io numeric prefix ("42[...]"), so the
    // raw payload is NOT valid JSON — strip to the first "[" and parse the
    // wire tuple ["game:flowerBattle:powerupApplied", payload].
    const powerupAppliedFrames = {
      p1: [] as any[],
      p2: [] as any[],
    }

    // Socket.io WebSocket frame sniffer factory (Issue 1383).
    // Socket.io frames carry an engine.io numeric prefix ("42[...]"), so raw
    // payloads are NOT valid JSON. The factory strips to the first "[" and
    // parses the wire tuple [eventName, payload]. Handles both framereceived
    // (server→client messages) and framesent (client→server messages).
    //
    // Usage:
    //   const frames = [] as any[]
    //   createSocketEventSniffer(page, "game:flowerBattle:playerStatus", frames, "received")
    //   createSocketEventSniffer(page, "player:flowerBattle:submitPowerupVote", frames, "sent")
    const createSocketEventSniffer = (
      page: Page,
      eventName: string,
      sink: any[],
      direction: "received" | "sent",
    ) => {
      page.on("websocket", (ws) => {
        const event = direction === "received" ? "framereceived" : "framesent"
        ws.on(event, (frame) => {
          const raw = frame.payload.toString()
          if (!raw.includes(eventName)) return
          const start = raw.indexOf("[")
          if (start < 0) return
          try {
            const tuple = JSON.parse(raw.slice(start))
            if (Array.isArray(tuple) && tuple[0] === eventName && tuple[1]) {
              sink.push(tuple[1])
            }
          } catch {
            // Non-JSON frame, ignore
          }
        })
      })
    }

    // socket.io frames carry an engine.io numeric prefix ("42[...]"), so the
    // raw payload is NOT valid JSON — strip to the first "[" and parse the
    // wire tuple ["game:flowerBattle:playerStatus", payload] (verified via
    // orchestrator wire dump, Issue 1383).
    createSocketEventSniffer(player1, "game:flowerBattle:playerStatus", playerStatusFrames.p1, "received")
    createSocketEventSniffer(player2, "game:flowerBattle:playerStatus", playerStatusFrames.p2, "received")
    createSocketEventSniffer(player1, "game:flowerBattle:powerupApplied", powerupAppliedFrames.p1, "received")
    createSocketEventSniffer(player2, "game:flowerBattle:powerupApplied", powerupAppliedFrames.p2, "received")

    // WP-13: Sniffer for client-sent submitPowerupVote frames (framesent, not framereceived).
    // Helps diagnose if vote frame was dropped before reaching server (Issue B).
    const powerupVoteSentFrames = {
      p1: [] as any[],
      p2: [] as any[],
    }

    // Capture frames sent by client to server (framesent event on websocket).
    createSocketEventSniffer(player1, "player:flowerBattle:submitPowerupVote", powerupVoteSentFrames.p1, "sent")
    createSocketEventSniffer(player2, "player:flowerBattle:submitPowerupVote", powerupVoteSentFrames.p2, "sent")

    let game: LiveGame | undefined
    try {
      // Only offensive powerups need a separate target vote.
      let expectsTargetVote = false
      let chosenOptionId = ""
      game = await test.step("01–07 open the Flower Battle lobby with auto teams", () =>
        openLiveGame(host, {
          questions: quizFixture.questions.map((question) => {
            const { media, ...fields } = question
            return {
              ...fields,
              time: 60,
              ...(media && { media: {
                ...media,
                url: media.url.replace("http://localhost:3000/", new URL("/", baseURL).href),
              } }),
            }
          }),
          experienceMode: "flower_battle",
          autoTeams: true,
        }),
      )
      const { pin } = game

      await test.step("08 player1 joins waiting room", async () => {
        await playerJoin(player1, pin, PLAYER1)
      })

      await test.step("09 player2 joins waiting room", async () => {
        await playerJoin(player2, pin, PLAYER2)
      })

      await test.step("10 host starts game (leave room)", async () => {
        await hostClickStartGame(host)
      })

      await test.step("11 Q1 choice: P1 correct, P2 wrong", async () => {
        await answerOneQuestion(quizFixture.questions[SCORED_QUESTION_INDICES[0]], player1, player2)
      })

      await test.step("12 advance to Q2 boolean", async () => {
        await advanceToLeaderboardAndNext(host, player1, "boolean")
      })

      await test.step("13 Q2 boolean: P1 correct (Wahr), P2 wrong", async () => {
        await answerOneQuestion(quizFixture.questions[SCORED_QUESTION_INDICES[1]], player1, player2)
      })

      // FIX: Poll for powerup offer IMMEDIATELY after Q2 reveal, before Q3.
      // Offer fires with 8-second timeout (POWERUP_VOTE_TIMEOUT_MS).
      // Offer lebt nur POWERUP_VOTE_TIMEOUT_MS (8s) — Vote + Target-Vote
      // MÜSSEN direkt nach dem Q2-Offer passieren, Q3 kommt danach.
      await test.step("14 powerup offer (fires after Q2): pick first option + submit", async () => {
        await expect(player1.getByTestId("flb-powerup-vote")).toBeVisible({
          timeout: 10_000,
        })
        // Offer-Typ ist pro game_id geseedet (offer_seed) — die konkrete
        // Option variiert pro Lauf. NUR offensive Powerups (acid_rain,
        // locust_swarm) verlangen anschliessend eine Ziel-Wahl; defensive
        // (sunbeam, umbrella_shield, fertilizer, …) wirken sofort aufs eigene
        // Team. Darum bevorzugt ein offensives wählen, sonst das erste.
        const offensive = player1
          .getByTestId(/^flb-powerup-option-(acid_rain|locust_swarm)$/)
          .first()
        const usedOffensive = await offensive.isVisible().catch(() => false)
        const option = usedOffensive
          ? offensive
          : player1.getByTestId(/^flb-powerup-option-/).first()
        await expect(option).toBeVisible({ timeout: 5_000 })
        // Issue 1383: Capture chosen powerup type (e.g. "flb-powerup-option-fertilizer").
        const testIdAttr = await option.getAttribute("data-testid")
        if (testIdAttr) {
          // Extract type from "flb-powerup-option-<type>"
          const parts = testIdAttr.split("-")
          chosenOptionId = parts[parts.length - 1]
        }
        await option.click()
        await player1.getByTestId("flb-powerup-submit").click()
        // WP-13: Verify submitPowerupVote frame was sent (Issue B: diagnose vote-verlust)
        let framesSent = powerupVoteSentFrames.p1.length
        if (framesSent === 0) {
          // Retry once if frame didnt arrive
          await player1.waitForTimeout(100)
          await player1.getByTestId("flb-powerup-submit").click()
          await player1.waitForTimeout(200)
        }
        framesSent = powerupVoteSentFrames.p1.length
        expect(framesSent).toBeGreaterThan(0, "submitPowerupVote frame must be sent by client (vote-verlust diagnostic)")
        expectsTargetVote = usedOffensive
      })

      // FLB-1372: Vote resolution occurs BEFORE the NEXT question's reveal
      // (flower_battle_votes_tick.rs::evaluate_all_votes, called from
      // lifecycle/mod.rs:395 inside resolve_votes_before_reveal before question
      // reveal). So the powerup selection is only emitted AFTER Q3-reveal.
      // The target vote dialog is mounted via (flowerBattleGameplay || targetVoteSelection),
      // so it appears only when selection is present (post-reveal), not immediately.
      // Step 15–16: advance to Q3 + answer Q3.
      await test.step("15 advance to Q3 slider", async () => {
        await advanceToLeaderboardAndNext(host, player1, "slider")
      })

      await test.step("16 Q3 slider: P1 correct, P2 wrong", async () => {
        await answerOneQuestion(quizFixture.questions[SCORED_QUESTION_INDICES[2]], player1, player2)
      })

      // Post-reveal: target vote selection is now populated and dialog mounts.
      await test.step("17 target vote dialog appears (nur bei offensivem Powerup)", async () => {
        if (!expectsTargetVote) {
          test.info().annotations.push({
            type: "info",
            description:
              "Defensives Powerup gewählt — kein Ziel nötig, Schritt übersprungen.",
          })
          return
        }
        await expect(player1.getByTestId("flb-target-vote")).toBeVisible({
          timeout: 10_000,
        })
      })

      await test.step("18 target vote: pick the only other team + submit", async () => {
        if (!expectsTargetVote) return
        const target = player1.getByTestId(/^flb-target-option-/).first()
        await expect(target).toBeVisible({ timeout: 5_000 })
        await target.click()
        await player1.getByTestId("flb-target-submit").click()
      })

      await test.step("19 advance to Q4", async () => {
        await advanceToLeaderboardAndNext(host, player1, "choice")
      })

      await test.step("20 playerStatus payload contains activeEffects (Issue 1383)", async () => {
        // Root cause verified: Effect applied in resolve_votes_before_reveal (pre-Q3 reveal),
        // consumed immediately in apply_question_growth (Q3 growth calc due to base_growth=0).
        // Chip-visibility window: milliseconds between rev4 and rev5.
        //
        // Real guarantee: Payload DOES arrive with activeEffects before consumption.
        // This test verifies the payload chain (not UI persistence in Q4, which is not guaranteed).
        // Component rendering test lives in FlowerBattlePlayerStatus.test.tsx.
        //
        // Issue 1383: Branch on powerup type. Status types (acid_rain, locust_swarm,
        // sunbeam, umbrella_shield) appear in activeEffects. Non-status types
        // (fertilizer) trigger powerupApplied event instead.

        await expect(player2.getByTestId("flower-battle-player-status")).toBeVisible({
          timeout: 15_000,
        })

        // Determine powerup effect type and poll accordingly.
        const isStatusPowerup = STATUS_POWERUP_TYPES.includes(chosenOptionId)

        if (isStatusPowerup) {
          // Status powerups: poll for activeEffects payload.
          let foundActiveEffect = false
          let attempts = 0
          const maxAttempts = 100 // ~20s at 200ms intervals
          while (!foundActiveEffect && attempts < maxAttempts) {
            attempts++
            foundActiveEffect =
              playerStatusFrames.p1.some((frame) => frame.activeEffects?.length > 0) ||
              playerStatusFrames.p2.some((frame) => frame.activeEffects?.length > 0)
            if (!foundActiveEffect) {
              await player1.waitForTimeout(200)
            }
          }
          expect(foundActiveEffect).toBe(true)
        } else {
          // Non-status powerups (e.g. fertilizer): poll for powerupApplied event frame.
          let foundPowerupApplied = false
          let attempts = 0
          const maxAttempts = 100 // ~20s at 200ms intervals
          while (!foundPowerupApplied && attempts < maxAttempts) {
            attempts++
            foundPowerupApplied =
              powerupAppliedFrames.p1.length > 0 ||
              powerupAppliedFrames.p2.length > 0
            if (!foundPowerupApplied) {
              await player1.waitForTimeout(200)
            }
          }
          expect(foundPowerupApplied).toBe(true)
        }
      })

      await test.step("21 confidentiality: display route shows garden scene, NO question-text", async () => {
        const pinText = pin
        await displayCtx.addInitScript(
          ([p]) => {
            try {
              window.sessionStorage.setItem("display.pin", p)
            } catch {
              /* ignore */
            }
          },
          [pinText] as const,
        )
        await display.goto("/display/play")
        await expect(display.getByTestId("flower-battle-display")).toBeVisible({
          timeout: 30_000,
        })
        // Issue 1383/1387: garden-battle-canvas-host is the live canvas host for display route.
        // flower-garden-scene is fallback-only (static render on quality='static' or init error).
        await expect(display.getByTestId("garden-battle-canvas-host")).toBeVisible({
          timeout: 15_000,
        })
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        const displayText = await display.locator("body").innerText()
        expect(displayText).not.toContain("Red Planet")
        expect(displayText).not.toContain("Mars")
      })

      await test.step("22 Q4..Q12: answer every scored question", async () => {
        for (let round = 3; round < SCORED_QUESTION_INDICES.length; round++) {
          const question = quizFixture.questions[SCORED_QUESTION_INDICES[round]]
          await answerOneQuestion(question, player1, player2)
          const next = quizFixture.questions[SCORED_QUESTION_INDICES[round + 1]]
          if (next) {
            await expect(player1.getByTestId("answer-result")).toBeVisible({ timeout: 20_000 })
            await advanceToLeaderboardAndNext(host, player1, next.type)
          }
        }
      })

      await test.step("23–25 real finale on host, display and phones", async () => {
        await finishExperienceGame(game!)
        await expect(player1.getByTestId("flb-powerup-vote")).toHaveCount(0)
        await expect(player1.getByTestId("flower-battle-player-status")).toHaveCount(0)
        await expect(display.getByTestId("finale-container")).toBeVisible()
        await expect(display.getByTestId("question-text")).toHaveCount(0)
        await expect(player1.getByTestId("finale-container")).toBeVisible()
        await expect(player2.getByTestId("finale-container")).toBeVisible()
      })
    } finally {
      try {
        await game?.cleanup()
      } finally {
        await Promise.all([hostCtx, player1Ctx, player2Ctx, displayCtx].map((context) => context.close()))
      }
    }
  })
})
