import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from '@playwright/test'
import {
  confirmedQ1Score,
  displayedScoreMatches,
  readVisibleText,
  sameSeatFromFooter,
} from './snapshot-restore-verdict.mjs'

test('the points element must show the complete captured Q1 score', () => {
  assert.equal(displayedScoreMatches('900', 900), true)
  assert.equal(displayedScoreMatches('+900', 900), true)
  assert.equal(displayedScoreMatches('0', 900), false)
  assert.equal(displayedScoreMatches('100', 900), false)
  assert.equal(displayedScoreMatches('-900', 900), false)
  assert.equal(displayedScoreMatches('rank 1: 900', 900), false)
})

test('a Q1 result needs a positive points value', () => {
  assert.equal(confirmedQ1Score('900', true), 900)
  assert.equal(confirmedQ1Score('0', true), null)
  assert.equal(confirmedQ1Score('-900', true), null)
  assert.equal(confirmedQ1Score('', true), null)
})

test('the name element must identify exactly the same username', () => {
  assert.equal(sameSeatFromFooter('Snapshot-Player', 'Snapshot-Player'), true)
  assert.equal(sameSeatFromFooter('Snapshot-Player Junior', 'Snapshot-Player'), false)
  assert.equal(sameSeatFromFooter('Other', 'Snapshot-Player'), false)
})

test('question text is readable only when visible, and DOM errors propagate', async () => {
  const browser = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await browser.newPage()
    const selector = '[data-testid="question-text"]'
    await page.setContent('<section hidden><h2 data-testid="question-text">Question 2</h2></section>')
    assert.equal(await page.evaluate(readVisibleText, selector), null)
    await page.locator('section').evaluate((section) => { section.hidden = false })
    assert.equal(await page.evaluate(readVisibleText, selector), 'Question 2')
    await assert.rejects(page.evaluate(readVisibleText, '['), /not a valid selector/)
  } finally {
    await browser.close()
  }
})
