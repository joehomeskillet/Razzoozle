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

/** Enable the setting that exposes team assignment in the play dialog. */
export const ensureTeamModeEnabled = (host: Page) =>
  ensureGameModeSwitch(host, "setting-team-mode")

/** Enable class mode, which unlocks the vocabulary list type (idempotent). */
export const ensureKlassenModeEnabled = (host: Page) =>
  ensureGameModeSwitch(host, "setting-klassen-mode")

/** Turn on a game-mode switch. Reads current aria-checked first; only clicks
    when off, and then returns only once the server has confirmed the save.
    The value is persisted server-side, so a previous run may already have
    it on. */
async function ensureGameModeSwitch(host: Page, settingId: string) {
  await host.goto("/manager/config/gamemode")
  if (settingId === "setting-experience-modes") await host.getByTestId("gamemode-worlds").click()
  if (settingId === "setting-klassen-mode") await host.getByTestId("gamemode-school").click()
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

/** Set the teams to automatic. */
export async function setTeamModeAuto(host: Page) {
  const panel = host.getByTestId("play-options-panel")
  const classOff = panel.getByTestId("play-klassen-mode").locator('input[value="off"]')
  if (await classOff.isVisible()) await classOff.locator("..").click()
  const auto = panel.getByTestId("play-team-mode").locator('input[value="auto"]')
  // The game worlds with teams prescribe it.
  if (await auto.isChecked()) return
  await expect(auto).toBeEnabled({ timeout: 10_000 })
  await auto.locator("..").click()
  await expect(auto).toBeChecked()
}

/** Start the quiz, read the PIN. Returns the PIN string. */
export async function startQuizAndReadPin(host: Page): Promise<string> {
  // The options dialog is a Radix modal: while it is open its overlay
  // intercepts pointer events, so the footer start button is "visible and
  // enabled" but never actually receives the click (observed live: click
  // retried until timeout). Close it first, then start.
  const panel = host.getByTestId("play-options-panel")
  if (await panel.isVisible()) {
    await panel.getByTestId("play-options-apply-btn").click()
    await expect(panel).toBeHidden()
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
  const sliderInput = page.getByTestId("slider-input")
  await sliderInput.evaluate((el: HTMLInputElement, val: number) => {
    // Use the native setter so React observes the changed value on input.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(val))
    el.dispatchEvent(new Event("input", { bubbles: true }))
  }, value)
  await expect(sliderInput).toHaveValue(String(value))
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

/** One choice of a step-by-step answer. The next step takes no tap for 300 ms, so that a double tap does not answer it. */
export async function pickStep(page: Page, testId: string) {
  await page.getByTestId(testId).click()
  await page.waitForTimeout(350)
}

async function answerWortarten(
  page: Page,
  tokenSolutions: number[],
  posSet: string[],
) {
  for (let i = 0; i < tokenSolutions.length; i++) {
    await pickStep(page, `wortarten-pos-${i}-${posSet[tokenSolutions[i]]}`)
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

/** The ids of the tiles follow the shuffled order, so pick by the words. */
export async function pickOption(page: Page, step: number, text: string, prefix = "") {
  await page
    .getByTestId(new RegExp(`^${prefix}slot-option-${step}-`))
    .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`) })
    .first()
    .click()
  // The next step takes a tap only after the lock against double taps.
  await page.waitForTimeout(350)
}

async function answerSlots(page: Page, slots: { correctIndex: number; options: string[] }[], offset: number) {
  for (const [index, slot] of slots.entries()) {
    await pickOption(page, index, slot.options[(slot.correctIndex + offset) % slot.options.length])
  }
  await page.getByTestId("slot-submit").click()
}

async function answerDropPin(page: Page, relX: number, relY: number) {
  const frame = page.getByTestId("hotspot-image")
  const image = frame.locator("img")
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth), {
    message: "The drop-pin picture has loaded",
    timeout: 10_000,
  }).toBeGreaterThan(0)
  const sizing = await image.evaluate((image: HTMLImageElement) => ({
    width: image.naturalWidth,
    height: image.naturalHeight,
  }))
  const box = await frame.boundingBox()
  if (!box || !sizing.width || !sizing.height) throw new Error("Drop-pin image has no rendered size")
  const scale = Math.min(box.width / sizing.width, box.height / sizing.height)
  await frame.click({ position: {
    x: (box.width - sizing.width * scale) / 2 + relX * sizing.width * scale,
    y: (box.height - sizing.height * scale) / 2 + relY * sizing.height * scale,
  } })
  await page.getByTestId("hotspot-submit").click()
}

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
    case "fill-blank":
    case "matching":
      return answerSlots(page, (q.slots ?? q.leftItems)!, 0)
    case "drop-pin": {
      const zone = q.hotspots![0]
      return answerDropPin(page, zone.x + zone.w / 2, zone.y + zone.h / 2)
    }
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
    case "fill-blank":
    case "matching":
      return answerSlots(page, (q.slots ?? q.leftItems)!, 1)
    case "drop-pin":
      return answerDropPin(page, 0.85, 0.85)
    default:
      throw new Error(`Q1-10 unsupported type for P2: ${q.type}`)
  }
}

function answerControlId(type: string): string | RegExp {
  switch (type) {
    case "slider": return "slider-input"
    case "type-answer": return "type-answer-input"
    case "sentence-builder": return "sentence-chunk-0"
    case "mathematik": return "mathematik-input"
    case "wortarten": return /^wortarten-pos-0-/
    case "sequencing": return "sequencing-item-0"
    case "fill-blank":
    case "matching": return "slot-option-0-0"
    case "drop-pin": return "hotspot-image"
    default: return "answer-btn-0"
  }
}

export async function waitForAnswerControl(page: Page, qType: string) {
  const control = page.getByTestId(answerControlId(qType)).first()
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
  // In the pyramid the team's vote covers the waiting board as soon as the answer is in.
  await Promise.all([player1, player2].map((player) =>
    // The vote for a target takes the place of the note as soon as the offer runs out.
    expect(player.getByTestId(/^(answer-submitted|answer-result|pyramid-confidence-selector|flb-target-vote)$/).filter({ visible: true }).first())
      .toBeVisible({ timeout: 15_000 }),
  ))
}

/** Advance revealed answers without closing the next question's answer window. */
export async function advanceToLeaderboardAndNext(host: Page, player: Page, nextQType: string) {
  const control = player.getByTestId(answerControlId(nextQType)).first()
  const next = host.getByTestId("next-btn").and(host.getByRole("button", { name: /^(Weiter|Next)$/ }))
  const recap = host.getByTestId("recap-final-advance").or(host.getByTestId("recap-advance")).first()
  for (let step = 0; step < 30; step++) {
    if (await control.isVisible() && await control.isEnabled()) return
    if (await recap.isVisible() && await recap.isEnabled()) {
      await recap.click()
    } else if (await next.isVisible() && await next.isEnabled()) {
      await next.click()
    }
    await host.waitForTimeout(1_000)
  }
  await waitForAnswerControl(player, nextQType)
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
    { type: "wortarten", testid: /^wortarten-pos-0-/ },
    { type: "sequencing", testid: "sequencing-item-0" },
    { type: "choice-or-boolean", testid: "answer-btn-0" },
  ]

  for (const entry of typeMap) {
    const visible = await page
      .getByTestId(entry.testid)
      .first()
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
    // heading is t("finalResults.standings") = "Leaderboard"
    // (locales/en/game.json:583) and the host toolbar's "Leaderboard"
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
