/**
 * Single success gate for e2e/stagehand/snapshot-restore.spec.ts.
 * A fresh browser context rejoins only with the stored player token, on the
 * same seat, with the score still going, and with question 2 on screen.
 * Host score alone is not a pass. Negative controls exist only here:
 *   block-player-view — drop the new player view, keep a positive host score
 *   skip-question-2 — drop question 2 after the seat and score are back
 */

export function readRejoinNegControl(env = process.env) {
  const raw = env.SNAPSHOT_RESTORE_NEG
  if (raw == null || raw === '') return null
  if (raw === 'block-player-view' || raw === 'skip-question-2') return raw
  throw new Error(`W6-1 FAIL: unknown SNAPSHOT_RESTORE_NEG "${raw}"`)
}

export function applyRejoinNegControl(observation, control) {
  if (control === 'block-player-view') {
    return { ...observation, tokenPathMounted: false, sameSeat: false }
  }
  if (control === 'skip-question-2') {
    return { ...observation, question2Visible: false }
  }
  return observation
}

export function trailingScore(text) {
  const nums = String(text).match(/\d+/g)
  if (!nums || nums.length === 0) return Number.NaN
  return Number(nums[nums.length - 1])
}

export function scoreContinuedFromRow(rowText) {
  const score = trailingScore(rowText)
  return Number.isFinite(score) && score > 0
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

export function finishSnapshotRejoin(observation, control) {
  assertSnapshotRejoin(applyRejoinNegControl(observation, control))
}
