/**
 * Single success gate for e2e/stagehand/snapshot-restore.spec.ts.
 * A fresh browser context rejoins only with the stored player token, on the
 * same seat, with the exact Q1 score in the host leaderboard and the player
 * footer, and with question 2 on screen.
 * Negative controls name which browser action the spec skipped. They do not
 * rewrite a successful observation into a failure:
 *   block-player-view — party route was not opened; the captured score must
 *     still be on the host, and the token assertion must then fail
 *   skip-question-2 — the host was not advanced; question 2 must really be
 *     absent after the token, the seat, and the score are back
 */

export function readRejoinNegControl(env = process.env) {
  const raw = env.SNAPSHOT_RESTORE_NEG
  if (raw == null || raw === '') return null
  if (raw === 'block-player-view' || raw === 'skip-question-2') return raw
  throw new Error(`W6-1 FAIL: unknown SNAPSHOT_RESTORE_NEG "${raw}"`)
}

/** Runs inside the browser so visibility and text come from the same DOM read. */
export function readVisibleText(selector) {
  for (const element of document.querySelectorAll(selector)) {
    if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
    const { width, height } = element.getBoundingClientRect()
    if (width > 0 && height > 0) return element.innerText
  }
  return null
}

function pointsValue(pointsText) {
  const text = String(pointsText).trim()
  if (!/^[+-]?\d+$/.test(text)) return Number.NaN
  const points = Number(text)
  return Number.isSafeInteger(points) ? points : Number.NaN
}

export function displayedScoreMatches(pointsText, expectedScore) {
  const expected = Number(expectedScore)
  if (!Number.isFinite(expected) || expected <= 0) return false
  return pointsValue(pointsText) === expected
}

// The host next button is visible while the question is still open. A Q1
// result counts only when the result screen is up and the footer shows the
// points the server awarded. Zero, a missing number, or a bare next button
// are not that result.
export function confirmedQ1Score(pointsText, answerResultVisible) {
  if (answerResultVisible !== true) return null
  const score = pointsValue(pointsText)
  if (!Number.isFinite(score) || score <= 0) return null
  return score
}

export function sameSeatFromFooter(nameText, username) {
  return nameText === username
}

export function assertSnapshotRejoin(observation) {
  if (!observation.tokenPathMounted) {
    throw new Error(
      'W6-1 FAIL: fresh context did not rejoin through the stored player token',
    )
  }
  if (!observation.sameSeat) {
    throw new Error('W6-1 FAIL: rejoined player is not the same seat')
  }
  if (!observation.scoreContinued) {
    throw new Error('W6-1 FAIL: score did not continue for the rejoined seat')
  }
  if (!observation.question2Visible) {
    throw new Error('W6-1 FAIL: question 2 did not load after rejoin')
  }
}

function expectControlFailure(observation, control, expected) {
  try {
    assertSnapshotRejoin(observation)
  } catch (error) {
    if (expected.test(error.message)) throw error
    throw new Error(
      `W6-1 FAIL: negative control ${control} failed unexpectedly: ${error.message}`,
    )
  }
  throw new Error(`W6-1 FAIL: negative control ${control} did not fail`)
}

export function finishSnapshotRejoin(observation, control) {
  if (control == null || control === '') {
    assertSnapshotRejoin(observation)
    return
  }
  if (control === 'block-player-view') {
    if (!observation.scoreContinued) {
      throw new Error(
        'W6-1 FAIL: block-player-view precondition missing: score did not continue',
      )
    }
    expectControlFailure(
      observation,
      control,
      /stored player token|not the same seat/,
    )
    return
  }
  if (control === 'skip-question-2') {
    if (
      !observation.tokenPathMounted ||
      !observation.sameSeat ||
      !observation.scoreContinued
    ) {
      throw new Error(
        'W6-1 FAIL: skip-question-2 precondition missing: token, seat, or score',
      )
    }
    expectControlFailure(observation, control, /question 2 did not load/)
    return
  }
  throw new Error(`W6-1 FAIL: unknown negative control "${control}"`)
}
