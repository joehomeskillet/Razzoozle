/**
 * e2e/stagehand/snapshot-restore.spec.ts — browser rejoin contract
 *
 * The player answers question 1, that browser is closed, and a fresh context
 * rejoins only with the stored player token. The same seat must come back
 * (player footer shows the same username), the host leaderboard score for
 * that seat must still be going (> 0), and question 2 must load.
 * A positive host score without the player view is a failure. So is a rejoin
 * that never reaches question 2. PIN and name are not a fallback.
 *
 * Restart conditions: the original player Stagehand is closed; the next
 * Stagehand is a new context; localStorage receives only
 * `player_token:<gameId>`; the only player navigation is `/party/<gameId>`.
 * Question order is the seeded fixture, question 1 then question 2.
 *
 * Negative controls (this setup only, off unless SNAPSHOT_RESTORE_NEG is set):
 *   block-player-view — do not open the party route; host score is still read
 *   skip-question-2 — do not advance to question 2
 * Both must fail. See snapshot-restore-verdict.mjs.
 *
 * Run: E2E_PW=… npx tsx e2e/stagehand/snapshot-restore.spec.ts
 */
import { Stagehand } from '@browserbasehq/stagehand';
import type { Page } from '@browserbasehq/stagehand/lib/v3/understudy/page.js';
import { newStagehand } from './config';
import { seededQuizIds } from './seed-quiz-id';
import quizFixture from '../fixtures/all-types-quiz.json';
import {
  finishSnapshotRejoin,
  readRejoinNegControl,
  sameSeatFromFooter,
  scoreContinuedFromRow,
} from './snapshot-restore-verdict.mjs';

const BASE_URL = process.env.E2E_BASE_URL ?? 'https://rust.razzoozle.xyz';
const PLAYER_NAME = 'Snapshot-Player';
const testIdSel = (id: string) => `[data-testid="${id}"]`;
const testIdPrefixSel = (prefix: string) => `[data-testid^="${prefix}"]`;

function requireE2EPassword(): string {
  const password = process.env.E2E_PW;
  if (!password) throw new Error('E2E_PW environment variable is required for manager login.');
  return password;
}

async function waitForTestId(page: Page, id: string, timeout = 15_000) {
  await page.waitForSelector(testIdSel(id), { state: 'visible', timeout });
}

async function isTestIdVisible(page: Page, id: string): Promise<boolean> {
  return page.locator(testIdSel(id)).isVisible().catch(() => false);
}

async function resolveQuizId(page: Page, firstQuestion: string): Promise<string> {
  if (!page.url().startsWith(BASE_URL)) await page.goto(BASE_URL);
  const ids = seededQuizIds();

  const candidates = ids.filter((id) => id.startsWith('e2e-all-ty-'));
  for (const id of candidates) {
    const matches = await page.evaluate(
      async ({ url, expectedFirst, n }) => {
        const response = await fetch(url);
        if (!response.ok) return false;
        const body = (await response.json()) as { questions?: Array<{ question: string }> };
        return body.questions?.length === n && body.questions?.[0]?.question === expectedFirst;
      },
      {
        url: `${BASE_URL}/api/quizz/${id}/solo`,
        expectedFirst: firstQuestion,
        n: quizFixture.questions.length,
      },
    );
    if (matches) return id;
  }
  throw new Error('No fixture-matching e2e-all-ty quiz found');
}

async function joinPlayer(page: Page, pin: string) {
  await page.goto(BASE_URL);
  await waitForTestId(page, 'pin-input-digit-0');
  await page.locator(testIdSel('pin-input-digit-0')).click();
  await page.type(pin);
  await page.locator(testIdSel('join-submit')).click();
  await waitForTestId(page, 'username-input');
  await page.locator(testIdSel('username-input')).fill(PLAYER_NAME);
  await page.locator(testIdSel('join-submit')).click();
  await waitForTestId(page, 'waiting-room');
}

async function waitForRejoinedSeat(page: Page, username: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isTestIdVisible(page, 'player-footer')) {
      const footerText = await page.locator(testIdSel('player-footer')).innerText();
      if (sameSeatFromFooter(footerText, username)) {
        return { mounted: true, sameSeat: true };
      }
    }
    await page.waitForTimeout(400);
  }
  const footerVisible = await isTestIdVisible(page, 'player-footer');
  return { mounted: footerVisible, sameSeat: false };
}

async function hostScoreContinued(managerPage: Page, username: string): Promise<boolean> {
  const rowId = `leaderboard-row-${username}`;
  for (let step = 0; step < 20; step += 1) {
    if (await isTestIdVisible(managerPage, rowId)) {
      const rowText = await managerPage.locator(testIdSel(rowId)).innerText();
      if (scoreContinuedFromRow(rowText)) return true;
    } else if (!(await isTestIdVisible(managerPage, 'leaderboard-table'))) {
      if (await isTestIdVisible(managerPage, 'next-btn')) {
        await managerPage.locator(testIdSel('next-btn')).click().catch(() => {});
      }
    }
    await managerPage.waitForTimeout(1_200);
  }
  return false;
}

async function playerReachedQuestion2(
  managerPage: Page,
  playerPage: Page,
  question: string,
): Promise<boolean> {
  for (let step = 0; step < 12; step += 1) {
    const text = await playerPage
      .locator(testIdSel('question-text'))
      .first()
      .innerText()
      .catch(() => '');
    if (text.includes(question)) return true;
    if (await isTestIdVisible(managerPage, 'next-btn')) {
      await managerPage.locator(testIdSel('next-btn')).click().catch(() => {});
    }
    await managerPage.waitForTimeout(1_200);
  }
  return false;
}

async function runSnapshotRestore() {
  const password = requireE2EPassword();
  const q1 = quizFixture.questions[0] as { question: string; solutions: number[] };
  const q2 = quizFixture.questions[1] as { question: string };

  const managerStagehand: Stagehand = newStagehand();
  const playerStagehand: Stagehand = newStagehand();
  let rejoinedStagehand: Stagehand | undefined;
  let originalPlayerClosed = false;

  await managerStagehand.init();
  await playerStagehand.init();
  const managerPage = managerStagehand.context.activePage();
  const playerPage = playerStagehand.context.activePage();
  if (!managerPage || !playerPage) throw new Error('Stagehand did not produce active pages');

  try {
    await managerPage.goto(`${BASE_URL}/manager`);
    await waitForTestId(managerPage, 'login-password');
    await managerPage.locator(testIdSel('login-username')).fill(process.env.E2E_USER ?? 'admin');
    await managerPage.locator(testIdSel('login-password')).fill(password);
    await managerPage.locator(testIdSel('login-submit')).click();
    await managerPage.waitForSelector(testIdPrefixSel('quizz-row-'), {
      state: 'visible',
      timeout: 15_000,
    });

    const quizId = await resolveQuizId(managerPage, q1.question);
    await managerPage.locator(testIdSel(`quizz-row-${quizId}`)).click();
    await waitForTestId(managerPage, 'quizz-start-btn');
    await managerPage.locator(testIdSel('quizz-start-btn')).click();
    const pinDeadline = Date.now() + 20_000;
    let pinText = '';
    while (Date.now() < pinDeadline) {
      if (await isTestIdVisible(managerPage, 'game-pin')) {
        pinText = await managerPage.locator(testIdSel('game-pin')).innerText();
        break;
      }
      const body = await managerPage.evaluate(() => document.body.innerText.toLowerCase());
      if (
        body.includes('rate') ||
        body.includes('limit') ||
        body.includes('zu viele') ||
        body.includes('throttl') ||
        body.includes('busy') ||
        body.includes('beschäft') ||
        body.includes('serverbusy')
      ) {
        throw new Error(
          'W6-1 FAIL: game-create rate limited (10/h limit). ' +
          'Prior test suite may have exhausted quota. ' +
          'Wait 1 hour or run in isolation.'
        );
      }
      if (await isTestIdVisible(managerPage, 'quizz-start-btn')) {
        await managerPage.locator(testIdSel('quizz-start-btn')).click().catch(() => {});
      }
      await managerPage.waitForTimeout(800);
    }
    const pin = pinText.replace(/\D/g, '');
    if (!/^\d{6}$/.test(pin)) {
      throw new Error(
        'W6-1 FAIL: game-pin never appeared. ' +
        `Expected PIN format \\d{6}, got "${pinText}". ` +
        'Game creation likely failed due to server error or rate limit.'
      );
    }

    await joinPlayer(playerPage, pin);
    const gameId = new URL(playerPage.url()).pathname.split('/').filter(Boolean).at(-1);
    if (!gameId) throw new Error(`Could not derive game id from ${playerPage.url()}`);
    const tokenKey = `player_token:${gameId}`;
    const playerToken = await playerPage.evaluate((key) => localStorage.getItem(key), tokenKey);
    if (!playerToken) throw new Error(`Join did not persist ${tokenKey}`);

    await managerPage.locator(testIdSel('next-btn')).click();
    await waitForTestId(playerPage, `answer-btn-${q1.solutions[0]}`, 45_000);
    const q1Text = await playerPage.locator(testIdSel('question-text')).innerText();
    if (!q1Text.includes(q1.question)) throw new Error(`Expected Q1 "${q1.question}", got "${q1Text}"`);
    await playerPage.locator(testIdSel(`answer-btn-${q1.solutions[0]}`)).click();
    // Host-side progress (responses or any post-answer state)
    const answeredDeadline = Date.now() + 30_000;
    while (Date.now() < answeredDeadline) {
      if (
        (await isTestIdVisible(managerPage, 'responses-view')) ||
        (await isTestIdVisible(managerPage, 'next-btn'))
      ) {
        break;
      }
      await managerPage.waitForTimeout(400);
    }

    await playerStagehand.close();
    originalPlayerClosed = true;

    // Fresh context. The saved token is the only credential written below.
    rejoinedStagehand = newStagehand();
    await rejoinedStagehand.init();
    const rejoinedPage = rejoinedStagehand.context.activePage();
    if (!rejoinedPage) throw new Error('Fresh Stagehand did not produce an active player page');

    const neg = readRejoinNegControl();
    let tokenPathMounted = false;
    let sameSeat = false;

    // block-player-view keeps this page off the party route. The host score
    // is still read, and the verdict must fail.
    if (neg !== 'block-player-view') {
      await rejoinedPage.goto(BASE_URL);
      await rejoinedPage.evaluate(
        ({ key, token }) => localStorage.setItem(key, token),
        { key: tokenKey, token: playerToken },
      );
      await rejoinedPage.goto(`${BASE_URL}/party/${gameId}`);
      const stored = await rejoinedPage.evaluate((key) => localStorage.getItem(key), tokenKey);
      const seat = await waitForRejoinedSeat(rejoinedPage, PLAYER_NAME, 20_000);
      tokenPathMounted = stored === playerToken && seat.mounted;
      sameSeat = stored === playerToken && seat.sameSeat;
    }

    const scoreContinued = await hostScoreContinued(managerPage, PLAYER_NAME);
    // skip-question-2 does not click the host forward. Missing question 2 fails.
    const question2Visible =
      neg === 'skip-question-2' || !tokenPathMounted || !sameSeat || !scoreContinued
        ? false
        : await playerReachedQuestion2(managerPage, rejoinedPage, q2.question);

    finishSnapshotRejoin(
      { tokenPathMounted, sameSeat, scoreContinued, question2Visible },
      neg,
    );
    console.log(
      `W6-1 passed: ${PLAYER_NAME} rejoined on the same seat with the score and question 2.`,
    );
  } finally {
    await managerStagehand.close();
    if (!originalPlayerClosed) await playerStagehand.close();
    if (rejoinedStagehand) await rejoinedStagehand.close();
  }
}

runSnapshotRestore().then(
  () => process.exit(0),
  (error) => {
    console.error('W6-1 snapshot-restore failed:', error);
    process.exit(1);
  },
);
