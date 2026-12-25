import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  finishSnapshotRejoin,
  readRejoinNegControl,
  sameSeatFromFooter,
  scoreContinuedFromRow,
} from './snapshot-restore-verdict.mjs'

const rejoined = {
  tokenPathMounted: true,
  sameSeat: true,
  scoreContinued: true,
  question2Visible: true,
}

test('a blocked player view fails even when the host score continued', () => {
  assert.throws(
    () => finishSnapshotRejoin(rejoined, 'block-player-view'),
    /stored player token/,
  )
})

test('a missing question 2 fails after the seat and score are back', () => {
  assert.throws(
    () => finishSnapshotRejoin(rejoined, 'skip-question-2'),
    /question 2/,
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

test('leaderboard text continues only when the trailing score is positive', () => {
  assert.equal(scoreContinuedFromRow('1\nSnapshot-Player\n100'), true)
  assert.equal(scoreContinuedFromRow('1 Snapshot-Player 0'), false)
  assert.equal(scoreContinuedFromRow('Snapshot-Player'), false)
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
