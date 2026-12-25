// e2e/helpers/flower-battle.ts — extracted helpers for the flower-battle
// main-flow e2e (FLB-T6). Covers both the host/join/setup side and the
// per-question answer strategies so the spec file stays under the 400-LOC
// budget. The testid contract is mirrored from answer-flow.spec.ts
// (verified patterns only — no duplication of the answer strategy logic).
//
// Live-environment quirks learned the hard way against rust.razzoozle.xyz —
// re-reading this before debugging a fresh failure here saves re-deriving
// all of it from scratch:
//   1. managerLogin must wait for the login card to DETACH before any
//      subsequent goto() — an immediate navigation aborts the in-flight
//      login request and the session never gets established.
//   2. ConfigGameMode is auto-save (writes on toggle), not an ActionFooter
//      form — there's no save/submit button to click after flipping it.
//   3. Team mode must be chosen BEFORE the experience mode: once
//      flower_battle is selected, the team-mode select becomes disabled
//      (selectedRequiresTeams) and only displays the prior assignment.
//   4. The Startoptionen options dialog (Radix overlay) must be explicitly
//      closed before clicking Start — an open overlay eats the click.
//   5. Flower-Battle's manager/presenter view renders the garden scene
//      instead of the classic responses-view/leaderboard components — those
//      testids never appear even though the underlying status still walks
//      the classic SHOW_RESPONSES -> SHOW_LEADERBOARD -> NEXT_QUESTION
//      chain under the hood (see advanceToLeaderboardAndNext below).
//   6. SHOW_QUESTION renders the player's answer controls already visible
//      but DISABLED; only the following SELECT_ANSWER phase enables them —
//      wait for the real enabled state, not just visibility.
//   7. <input type="range"> .fill() is unreliable; use JavaScript evaluation
//      to set value and dispatch events (R25: synchronous phase transitions).
//   8. WP-20 (state-driven loop): Instead of predicting answer types before
//      they appear, detect them at runtime by checking visible testids.
//      Multiple helpers below support this: detectCurrentAnswerType() checks
//      what's visible NOW; advanceToNextQuestionAuto() advances without
//      requiring a nextQType parameter.
//   9. WP-20c (endscreen-aware advance): advanceToNextQuestionAuto now
//      checks for game end (podium or team-leaderboard) while polling for
//      the next control. Returns gracefully when game ends, no timeout throw.
import { expect, type Page } from "@playwright/test"
import quizFixture from "../fixtures/all-types-quiz.json" with { type: "json" }

const E2E_USER = process.env.E2E_USER ?? "e2e-runner"
const QUIZ_SUBJECT = "E2E All Types"

export async function managerLogin(host: Page) {
  const password = process.env.E2E_PW
  if (!password) {
    throw new Error("E2E_PW env is required for manager login")
  }
  await host.goto("/manager")
  await host.getByTestId("login-username").fill(E2E_USER)
  await host.getByTestId("login-password").fill(password)
  await host.getByTestId("login-submit").click()
  // Wait for the login card to unmount before callers navigate away —
  // an immediate goto() would abort the in-flight login request and the
  // session would never be established (observed live: config route
  // redirected back to an empty login form).
  await host.getByTestId("login-username").waitFor({ state: "detached", timeout: 30_000 })
}

/** Enable the experience-modes allow-list toggle (idempotent). */
export const ensureExperienceModesEnabled = (host: Page) =>
  ensureGameModeSwitch(host, "setting-experience-modes")

/** Enable class mode, which unlocks the vocabulary list type (idempotent). */
export const ensureKlassenModeEnabled = (host: Page) =>
  ensureGameModeSwitch(host, "setting-klassen-mode")

/** Turn on a game-mode switch. Reads current aria-checked first; only clicks
    when off, and then returns only once the server has confirmed the save.
    The value is persisted server-side, so a previous run may already have
    it on. */
async function ensureGameModeSwitch(host: Page, settingId: string) {
  await host.goto("/manager/config/gamemode")
  const toggle = host.locator(`#${settingId} [role='switch']`)
  await expect(toggle).toBeVisible({ timeout: 30_000 })
  const checked = await toggle.getAttribute("aria-checked")
  if (checked !== "true") {
    await toggle.click()
    // ConfigGameMode auto-saves on toggle (no action footer involved) and shows
    // the new state at once, so aria-checked alone does not prove a save. The
    // switch stays disabled until the server's echo carries the new value; a
    // failed save re-enables it switched off again.
    await expect(toggle).toBeEnabled({ timeout: 15_000 })
  }
  await expect(toggle).toHaveAttribute("aria-checked", "true", {
    timeout: 15_000,
  })
}

/** Pick the E2E All Types quiz row on the play tab. */
export async function selectQuizRow(host: Page) {
  await host.goto("/manager/config/play")
  const row = host
    .getByTestId(/^quizz-row-/)
    .filter({ has: host.getByText(QUIZ_SUBJECT, { exact: true }) })
    .first()
  await expect(row).toBeVisible({ timeout: 30_000 })
  await row.click()
}

/** Open the Startoptionen options panel (the experience-mode-select and
    play-team-mode live inside it; the panel is closed by default). */
export async function openOptionsPanel(host: Page) {
  await host.getByTestId("play-options-btn").click()
  await expect(host.getByTestId("play-options-panel")).toBeVisible({
    timeout: 10_000,
  })
}

/** Pick the experience mode. The rendering can vary by viewport (the
    inline RadioGroup testid "experience-mode-group" vs the options-panel
    Select "experience-mode-select"); prefer the Select since the live page
    only renders the group inside ExperienceModeSection which is exported
    but not used in the page itself. The runtime check still tolerates a
    live page variant that activates the group. */
export async function setExperienceModeFlowerBattle(host: Page) {
  const groupRadio = host.getByTestId("experience-mode-group")
  if (await groupRadio.isVisible().catch(() => false)) {
    // RadioGroup path: target the radio by value.
    await host
      .locator("#experience-mode-group input[type='radio'][value='flower_battle']")
      .check()
    return
  }
  const select = host.getByTestId("experience-mode-select")
  await expect(select).toBeVisible({ timeout: 10_000 })
  await select.selectOption("flower_battle")
}

/** Set team mode to auto. The flowerBattle option forces teamMode on
    server-side, so the "off" option is normally not rendered — but the
    RadioGroup is still visible (it just shows "self"/"auto"). Same
    RadioGroup pattern as setExperienceModeFlowerBattle above. */
export async function setTeamModeAuto(host: Page) {
  const group = host.getByTestId("play-team-mode")
  await expect(group).toBeVisible({ timeout: 10_000 })
  await host
    .locator("#play-team-mode input[type='radio'][value='auto']")
    .check()
}

/** Start the quiz, read the PIN. Returns the PIN string. */
export async function startQuizAndReadPin(host: Page): Promise<string> {
  // The options dialog is a Radix modal: while it is open its overlay
  // intercepts pointer events, so the footer start button is "visible and
  // enabled" but never actually receives the click (observed live: click
  // retried until timeout). Close it first, then start.
  const panel = host.getByTestId("play-options-panel")
  if (await panel.isVisible().catch(() => false)) {
    await host.keyboard.press("Escape")
    // mgr-1: Escape with changed options opens a discard-warning dialog —
    // "Übernehmen" (Apply) button must be clicked to keep the mode set.
    const applyBtn = host.getByRole("button", { name: /Übernehmen|Apply/ })
    if (await applyBtn.isVisible().catch(() => false)) {
      await applyBtn.click()
    }
    await panel.waitFor({ state: "hidden", timeout: 10_000 })
  }
  await host.getByTestId("quizz-start-btn").click()
  const pinEl = host.getByTestId("game-pin")
  await expect(pinEl).toBeVisible({ timeout: 30_000 })
  const pin = (await pinEl.innerText()).replace(/\s+/g, "").trim()
  expect(pin.length).toBeGreaterThan(0)
  return pin
}

export async function playerJoin(page: Page, pin: string, username: string) {
  await page.goto("/")
  // 2-step join wizard: PIN screen -> Username screen.
  await page.getByTestId("pin-input-digit-0").click()
  await page.keyboard.type(pin)
  await page.getByTestId("join-submit").click()
  await page.getByTestId("username-input").fill(username)
  await page.getByTestId("join-submit").click()
  await expect(page.getByTestId("waiting-room")).toBeVisible({
    timeout: 30_000,
  })
}

/** Click the host's start control from the lobby. The control can be
    either next-btn or quizz-start-btn depending on lobby state. */
export async function hostClickStartGame(host: Page) {
  const startOrNext = host.getByTestId("next-btn").or(
    host.getByTestId("quizz-start-btn"),
  )
  await expect(startOrNext.first()).toBeVisible({ timeout: 15_000 })
  await startOrNext.first().click()
}

// ── Per-question answer helpers (mirrored from answer-flow.spec.ts) ─────

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

async function answerChoiceLike(page: Page, index: number) {
  await page.getByTestId(`answer-btn-${index}`).click()
}

async function answerMultiSelect(page: Page, indices: number[]) {
  for (const i of indices) {
    await page.getByTestId(`answer-btn-${i}`).click()
  }
  await page.getByTestId("multi-select-submit").click()
}

async function answerSlider(page: Page, value: number) {
  // For <input type="range">, .fill() is unreliable. Use JavaScript to set the value
  // and trigger change/input events (R25: synchronous phase transitions, no setTimeout).
  const sliderInput = page.getByTestId("slider-input")
  await sliderInput.evaluate((el: HTMLInputElement, val: number) => {
    el.value = String(val)
    el.dispatchEvent(new Event("change", { bubbles: true }))
    el.dispatchEvent(new Event("input", { bubbles: true }))
  }, value)
  await page.waitForTimeout(200) // Brief settle after events
  await page.getByTestId("slider-submit").click()
}

async function answerTypeAnswer(page: Page, text: string) {
  await page.getByTestId("type-answer-input").fill(text)
  await page.getByTestId("type-answer-submit").click()
}

async function answerSentenceByWords(page: Page, words: string[]) {
  for (const word of words) {
    const chunk = page
      .getByTestId(/^sentence-chunk-/)
      .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(word)}\\s*$`) })
      .first()
    await chunk.click()
  }
  await page.getByTestId("sentence-submit").click()
}

async function answerMathematik(page: Page, value: number) {
  await page.getByTestId("mathematik-input").fill(String(value))
  await page.getByTestId("mathematik-submit").click()
}

async function answerWortarten(
  page: Page,
  tokenSolutions: number[],
  posSet: string[],
) {
  for (let i = 0; i < tokenSolutions.length; i++) {
    const posLabel = posSet[tokenSolutions[i]]
    await page.getByTestId(`wortarten-token-${i}`).click()
    await page.getByTestId(`wortarten-pos-${i}-${posLabel}`).click()
  }
  await page.getByTestId("wortarten-submit").click()
}

async function answerSequencing(
  page: Page,
  correctOrder: string[],
  items: Array<{ id: string; label: string }>,
) {
  for (const itemId of correctOrder) {
    const item = items.find((it) => it.id === itemId)
    if (!item) throw new Error(`Item ${itemId} not found in items`)
    const bankItem = page
      .getByTestId(/^sequencing-item-/)
      .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(item.label)}\\s*$`) })
      .first()
    await bankItem.click()
  }
  await page.getByTestId("sequencing-submit").click()
}

type Question = (typeof quizFixture.questions)[number]

export async function player1Answer(q: Question, page: Page) {
  switch (q.type) {
    case "choice":
    case "boolean":
      await answerChoiceLike(page, q.solutions![0])
      return
    case "poll":
      await answerChoiceLike(page, 0)
      return
    case "slider":
      await answerSlider(page, q.correct!)
      return
    case "multiple-select":
      await answerMultiSelect(page, q.solutions!)
      return
    case "type-answer":
      await answerTypeAnswer(page, q.acceptedAnswers![0])
      return
    case "sentence-builder":
      await answerSentenceByWords(page, q.chunks!)
      return
    case "mathematik":
      await answerMathematik(page, q.correct!)
      return
    case "wortarten":
      await answerWortarten(page, q.solutions!, q.posSet!)
      return
    case "sequencing":
      await answerSequencing(page, q.correctOrder!, q.items!)
      return
    default:
      throw new Error(`Q1-10 unsupported type for P1: ${q.type}`)
  }
}

export async function player2Answer(q: Question, page: Page) {
  switch (q.type) {
    case "choice":
      await answerChoiceLike(page, 0)
      return
    case "boolean":
      await answerChoiceLike(page, 1)
      return
    case "poll":
      await answerChoiceLike(page, 1)
      return
    case "slider":
      await answerSlider(page, q.min!)
      return
    case "multiple-select":
      await answerMultiSelect(page, [2, 3])
      return
    case "type-answer":
      await answerTypeAnswer(page, "London")
      return
    case "sentence-builder":
      await answerSentenceByWords(page, [...q.chunks!].reverse())
      return
    case "mathematik":
      await answerMathematik(page, 43)
      return
    case "wortarten":
      await answerWortarten(
        page,
        q.solutions!.map((s) => (s + 1) % q.posSet!.length),
        q.posSet!,
      )
      return
    case "sequencing":
      await answerSequencing(page, [...q.correctOrder!].reverse(), q.items!)
      return
    default:
      throw new Error(`Q1-10 unsupported type for P2: ${q.type}`)
  }
}

export async function waitForAnswerControl(page: Page, qType: string) {
  const id =
    qType === "slider"
      ? "slider-input"
      : qType === "type-answer"
        ? "type-answer-input"
        : qType === "sentence-builder"
          ? "sentence-chunk-0"
          : qType === "mathematik"
            ? "mathematik-input"
            : qType === "wortarten"
              ? "wortarten-token-0"
              : qType === "sequencing"
                ? "sequencing-item-0"
                : "answer-btn-0"
  const control = page.getByTestId(id)
  await expect(control).toBeVisible({ timeout: 45_000 })
  // SHOW_QUESTION renders the answer controls already DISABLED; only the
  // following SELECT_ANSWER phase enables them (observed live: click timed
  // out on a visible-but-disabled answer-btn). Wait for the real window.
  await expect(control).toBeEnabled({ timeout: 45_000 })
}

export async function answerOneQuestion(
  q: Question,
  player1: Page,
  player2: Page,
) {
  await waitForAnswerControl(player1, q.type)
  await Promise.all([player1Answer(q, player1), player2Answer(q, player2)])
  await expect(
    player2
      .getByTestId("answer-submitted")
      .or(player2.getByTestId("answer-result"))
      .first(),
  ).toBeVisible({ timeout: 10_000 })
}

/** Advance through leaderboard/recap to the next question's answer
    control. Re-clicks next-btn only while the leaderboard is still up. */
export async function advanceToLeaderboardAndNext(
  host: Page,
  player1: Page,
  nextQType: string,
) {
  const controlId =
    nextQType === "slider"
      ? "slider-input"
      : nextQType === "type-answer"
        ? "type-answer-input"
        : nextQType === "sentence-builder"
          ? "sentence-chunk-0"
          : nextQType === "mathematik"
            ? "mathematik-input"
            : nextQType === "wortarten"
              ? "wortarten-token-0"
              : nextQType === "sequencing"
                ? "sequencing-item-0"
                : "answer-btn-0"
  // Mirrors the proven advance loop from answer-flow.spec.ts: the host can
  // sit in responses-view, round-recap or leaderboard between questions —
  // watching only the leaderboard row stalls on the other two (observed
  // live: player showed the "Nice!" result screen while the loop waited).
  // Flower-battle's own manager status walks the SAME classic chain under
  // the hood (SHOW_RESPONSES -> SHOW_LEADERBOARD -> NEXT_QUESTION), just
  // with the garden scene painted over every one of those phases, so a
  // single click can land on an intermediate hop and never actually reach
  // NEXT_QUESTION (observed live: host frozen on "1 / 12" with an enabled
  // Next button that visually never seems to do anything). Click on every
  // iteration where the garden scene shows an enabled Next button; the
  // check right below only returns once player1's NEXT answer control is
  // actually up, so this can't over-click into player1's SELECT_ANSWER
  // window (no repeat click fires once that control is visible).
  //
  // Loop/assert budget (15 * 3s + 90s, up from 10 * 2s + 30s): this is a
  // shared dev host running many concurrent agent browsers — measured via
  // trace action timestamps under load, a single "instant" isVisible /
  // isEnabled check here can take seconds instead of milliseconds, stretching
  // one loop iteration from ~2s to ~17s. The loop returns immediately the
  // moment player1's control is up regardless of the ceiling, so a bigger
  // budget costs nothing on a quiet host and only helps under load.
  for (let s = 0; s < 15; s++) {
    if (await host.getByTestId("round-recap").isVisible().catch(() => false)) {
      // Recap self-advances; nudge via its own buttons, never the toolbar.
      await host.getByTestId("recap-final-advance").click({ timeout: 2_000 }).catch(() => {})
      await host.getByTestId("recap-advance").first().click({ timeout: 2_000 }).catch(() => {})
    } else if (
      (await host.getByTestId("responses-view").isVisible().catch(() => false)) ||
      (await host.getByTestId("leaderboard-row-FlbP1").isVisible().catch(() => false)) ||
      // Flower-Battle presenter renders the garden scene instead of the
      // classic responses-view/leaderboard, so those testids never appear
      // (observed live: host sat on "2 / 12" with an enabled Next button
      // while the loop refused to click). Treat a visible flower-battle
      // display plus an enabled next-btn as an advanceable state.
      ((await host.getByTestId("flower-battle-display").isVisible().catch(() => false)) &&
        (await host.getByTestId("next-btn").isEnabled().catch(() => false)))
    ) {
      await host.getByTestId("next-btn").click().catch(() => {})
    }
    await host.waitForTimeout(3_000)
    // Check AFTER the click+settle wait, not before: the outgoing question's
    // OWN answer control can share the identical testid with the incoming
    // one (choice and boolean questions both render their first option as
    // "answer-btn-0"), so checking before any click/wait can match the
    // outgoing question's still-mounted (disabled, about-to-unmount) button
    // and return without the host ever having clicked Next (observed live:
    // host + player both frozen on the pre-advance question indefinitely).
    if (await player1.getByTestId(controlId).isVisible().catch(() => false)) return
  }
  await expect(player1.getByTestId(controlId)).toBeVisible({ timeout: 90_000 })
}

// ── WP-20: State-driven loop helpers ─────────────────────────────────────

/** WP-20: Detect what answer type is currently visible on the page,
    without waiting. Returns null if no control is visible.
    Used in state-driven question loop to recognize question type at runtime. */
export async function detectCurrentAnswerType(page: Page): Promise<string | null> {
  const typeMap = [
    { type: "slider", testid: "slider-input" },
    { type: "type-answer", testid: "type-answer-input" },
    { type: "sentence-builder", testid: "sentence-chunk-0" },
    { type: "mathematik", testid: "mathematik-input" },
    { type: "wortarten", testid: "wortarten-token-0" },
    { type: "sequencing", testid: "sequencing-item-0" },
    { type: "choice-or-boolean", testid: "answer-btn-0" },
  ]

  for (const entry of typeMap) {
    const visible = await page
      .getByTestId(entry.testid)
      .isVisible({ timeout: 0 })
      .catch(() => false)
    if (visible) return entry.type
  }
  return null
}

/** WP-20c: Advance through leaderboard/recap to the next question without
    requiring a nextQType parameter. Also checks for game end (endscreen)
    while polling, returning gracefully if the game has finished. */
export async function advanceToNextQuestionAuto(host: Page, player1: Page) {
  for (let s = 0; s < 15; s++) {
    if (await host.getByTestId("round-recap").isVisible().catch(() => false)) {
      await host.getByTestId("recap-final-advance").click({ timeout: 2_000 }).catch(() => {})
      await host.getByTestId("recap-advance").first().click({ timeout: 2_000 }).catch(() => {})
    } else if (
      (await host.getByTestId("responses-view").isVisible().catch(() => false)) ||
      (await host.getByTestId("leaderboard-row-FlbP1").isVisible().catch(() => false)) ||
      ((await host.getByTestId("flower-battle-display").isVisible().catch(() => false)) &&
        (await host.getByTestId("next-btn").isEnabled().catch(() => false)))
    ) {
      await host.getByTestId("next-btn").click().catch(() => {})
    }
    await host.waitForTimeout(3_000)

    // Poll for ANY answer control to appear (state-driven, not type-predicted)
    const detectedType = await detectCurrentAnswerType(player1)
    if (detectedType) return
  }

  // Fallback: wait for ANY control with extended timeout
  // WP-20c: Also check for endscreen (game may have ended)
  const pollStart = Date.now()
  const FALLBACK_TIMEOUT = 90_000
  while ((Date.now() - pollStart) < FALLBACK_TIMEOUT) {
    const detectedType = await detectCurrentAnswerType(player1)
    if (detectedType) return

    // Check if game has ended (endscreen visible on host)
    // WP-24: "podium"/"team-leaderboard" are the CLASSIC endscreen testids
    // (states/Podium.tsx, TeamLeaderboard.tsx) — reachable only via the
    // CurrentComponent branch in pages/party/manager/$gameId.tsx, which is
    // bypassed whenever `experienceTransition` is set. Flower-Battle games
    // always populate experienceTransition (mode="flowerBattle"), so the
    // manager instead renders ExperienceDisplay -> FinalePresenter ->
    // FlowerBattleFinalResults, whose root carries data-testid=
    // "finale-container" (features/game/components/display/
    // FlowerBattleFinalResults.tsx:63) — the SAME shared testid used by
    // every *FinalResults sibling (Pyramid/DeepSea/Player), confirming it's
    // the stable anchor for the "final_results" terminalView family. Its
    // heading is t("finalResults.standings") = "Final standings"
    // (locales/en/game.json:583) and the host toolbar's "Overall standings"
    // button is t("manager:showLeaderboard") (locales/en/manager.json:1179)
    // — both match what's observed live at game end. Check ALL THREE
    // testids (OR) so classic non-experience games keep working too.
    const podiumVisible = await host
      .getByTestId("podium")
      .isVisible({ timeout: 0 })
      .catch(() => false)
    const teamLeaderboardVisible = await host
      .getByTestId("team-leaderboard")
      .isVisible({ timeout: 0 })
      .catch(() => false)
    const finaleContainerVisible = await host
      .getByTestId("finale-container")
      .isVisible({ timeout: 0 })
      .catch(() => false)
    if (podiumVisible || teamLeaderboardVisible || finaleContainerVisible) {
      // Game has ended; return gracefully (outer loop will detect endscreen and break)
      return
    }

    await player1.waitForTimeout(500)
  }

  throw new Error(
    "Timeout waiting for any answer control after advancing (expected next question did not appear)"
  )
}

export const _internal = {
  UNSCORED_IN_SUITE: ["poll", "brainstorm", "confidence", "micro-lesson", "word-cloud"] as const,
}
