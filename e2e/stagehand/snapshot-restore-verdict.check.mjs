import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  confirmedQ1Score,
  displayedScoreMatches,
  finishSnapshotRejoin,
  readRejoinNegControl,
  sameSeatFromFooter,
} from './snapshot-restore-verdict.mjs'

const rejoined = {
  tokenPathMounted: true,
  sameSeat: true,
  scoreContinued: true,
  question2Visible: true,
}

const viewBlocked = {
  tokenPathMounted: false,
  sameSeat: false,
  scoreContinued: true,
  question2Visible: false,
}

test('a blocked player view fails when the captured score is still there', () => {
  assert.throws(
    () => finishSnapshotRejoin(viewBlocked, 'block-player-view'),
    /stored player token/,
  )
})

test('a blocked player view does not count when the score is missing', () => {
  assert.throws(
    () =>
      finishSnapshotRejoin(
        { ...viewBlocked, scoreContinued: false },
        'block-player-view',
      ),
    /precondition missing: score did not continue/,
  )
})

test('a blocked player view does not invent a failure when the view is open', () => {
  assert.throws(
    () => finishSnapshotRejoin(rejoined, 'block-player-view'),
    /did not fail/,
  )
})

test('a missing question 2 fails after the seat and score are back', () => {
  assert.throws(
    () => finishSnapshotRejoin({ ...rejoined, question2Visible: false }, 'skip-question-2'),
    /question 2 did not load/,
  )
})

test('skip-question-2 does not count when the seat or score is missing', () => {
  assert.throws(
    () =>
      finishSnapshotRejoin(
        { ...rejoined, question2Visible: false, scoreContinued: false },
        'skip-question-2',
      ),
    /precondition missing: token, seat, or score/,
  )
})

test('skip-question-2 does not invent a failure when question 2 is visible', () => {
  assert.throws(
    () => finishSnapshotRejoin(rejoined, 'skip-question-2'),
    /did not fail/,
  )
})

test('a different seat fails even when the host score continued', () => {
  assert.throws(
    () => finishSnapshotRejoin({ ...rejoined, sameSeat: false }, null),
    /same seat/,
  )
})

test('a score that did not continue fails', () => {
  assert.throws(
    () => finishSnapshotRejoin({ ...rejoined, scoreContinued: false }, null),
    /score did not continue/,
  )
})

test('the full browser rejoin contract passes', () => {
  finishSnapshotRejoin(rejoined, null)
})

test('the displayed score matches only the captured Q1 score', () => {
  assert.equal(displayedScoreMatches('Snapshot-Player\n900', 900), true)
  assert.equal(displayedScoreMatches('1\nSnapshot-Player\n900', 900), true)
  assert.equal(displayedScoreMatches('Snapshot-Player\n0', 900), false)
  assert.equal(displayedScoreMatches('Snapshot-Player\n100', 900), false)
  assert.equal(displayedScoreMatches('Snapshot-Player', 900), false)
  assert.equal(displayedScoreMatches('Snapshot-Player\n900', 0), false)
})

test('a Q1 result is the result screen with a positive footer score', () => {
  assert.equal(confirmedQ1Score('Snapshot-Player\n900', true), 900)
  assert.equal(confirmedQ1Score('Snapshot-Player\n900', false), null)
  assert.equal(confirmedQ1Score('Snapshot-Player\n0', true), null)
  assert.equal(confirmedQ1Score('Snapshot-Player', true), null)
})

test('the player footer identifies the same username', () => {
  assert.equal(sameSeatFromFooter('Snapshot-Player\n100', 'Snapshot-Player'), true)
  assert.equal(sameSeatFromFooter('Snapshot-Player 100', 'Snapshot-Player'), true)
  assert.equal(sameSeatFromFooter('Other\n100', 'Snapshot-Player'), false)
})

test('unknown negative controls are rejected', () => {
  assert.throws(
    () => readRejoinNegControl({ SNAPSHOT_RESTORE_NEG: 'pin-fallback' }),
    /unknown SNAPSHOT_RESTORE_NEG/,
  )
  assert.equal(readRejoinNegControl({}), null)
})
