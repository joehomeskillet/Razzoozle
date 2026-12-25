/**
 * Single success gate for e2e/stagehand/snapshot-restore.spec.ts.
 * A fresh browser context rejoins only with the stored player token, on the
 * same seat, with the exact Q1 score still in the player footer, and with
 * question 2 on screen. A positive host score alone is not a pass.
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

export function trailingScore(text) {
  const nums = String(text).match(/\d+/g)
  if (!nums || nums.length === 0) return Number.NaN
  return Number(nums[nums.length - 1])
}

export function displayedScoreMatches(text, expectedScore) {
  const expected = Number(expectedScore)
  if (!Number.isFinite(expected) || expected <= 0) return false
  return trailingScore(text) === expected
}

// The host next button is visible while the question is still open. A Q1
// result counts only when the result screen is up and the footer shows the
// points the server awarded. Zero, a missing number, or a bare next button
// are not that result.
export function confirmedQ1Score(footerText, answerResultVisible) {
  if (answerResultVisible !== true) return null
  const score = trailingScore(footerText)
  if (!Number.isFinite(score) || score <= 0) return null
  return score
}

export function sameSeatFromFooter(footerText, username) {
  const lines = String(footerText)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return lines.some((line) => line === username || line.startsWith(`${username} `))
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
