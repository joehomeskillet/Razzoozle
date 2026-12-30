/**
 * e2e/stagehand/snapshot-restore.spec.ts — browser rejoin contract
 *
 * The player answers question 1. The browser stays open until the result
 * screen is up and the server has named the Q1 score. The host advances to the
 * leaderboard before the player browser closes. A fresh context rejoins with
 * the stored player token. The phone shows no name or total during play, so the
 * server's answer to that token must name the same username, and it and the
 * host row must both carry the exact Q1 score. The host then advances and the
 * player must see the expected text of question 2.
 *
 * Restart conditions: the original player Stagehand is closed; the next
 * Stagehand is a new context; localStorage receives only
 * `player_token:<gameId>`; the only player navigation is `/party/<gameId>`.
 * Question order is the seeded fixture, question 1 then question 2.
 *
 * Negative controls (this setup only, off unless SNAPSHOT_RESTORE_NEG is set):
 *   block-player-view — do not open the party route. The host must still show
 *     the captured score, and the token assertion must then fail.
 *   skip-question-2 — do not click the host forward. Question 2 is still read.
 *     The question-2 assertion must fail, and the token, seat, and score must
 *     already be back.
 * Neither control rewrites a successful observation. See snapshot-restore-verdict.mjs.
 *
 * Run: E2E_PW=… npx tsx e2e/stagehand/snapshot-restore.spec.ts
 */
import { Stagehand } from '@browserbasehq/stagehand';
import type { Page } from '@browserbasehq/stagehand/lib/v3/understudy/page.js';
import { BASE_URL, newStagehand } from './config';
import { seededQuizIds } from './seed-quiz-id';
import quizFixture from '../fixtures/all-types-quiz.json';
import {
  confirmedQ1Score,
  displayedScoreMatches,
  finishSnapshotRejoin,
  readRejoinNegControl,
  readVisibleText,
  sameSeat as isSameSeat,
} from './snapshot-restore-verdict.mjs';

const PLAYER_NAME = 'Snapshot-Player';
const testIdSel = (id: string) => `[data-testid="${id}"]`;
const testIdPrefixSel = (prefix: string) => `[data-testid^="${prefix}"]`;

type SeatWindow = Window & { ownSeat?: { username?: string; points?: number } };

/** Keep what the server tells this phone about its own seat. */
async function captureSeat(page: Page) {
  // Send plain JavaScript so tsx's keepNames helpers stay out of the browser.
  await page.addInitScript(String.raw`(() => {
    const record = (data) => {
      for (const packet of data.split('\x1e')) {
        if (!packet.startsWith('42[')) continue;
        const [event, body] = JSON.parse(packet.slice(2));
        if (event === 'player:successReconnect') window.ownSeat = { ...body.player };
        if (event === 'game:status' && body.name === 'SHOW_RESULT') {
          window.ownSeat = { ...window.ownSeat, points: body.data.myPoints };
        }
      }
    };

    window.WebSocket = class extends WebSocket {
      constructor(url, protocols) {
        super(url, protocols);
        if (this.url.includes('/socket.io/')) {
          this.addEventListener('message', ({ data }) => {
            if (typeof data === 'string') record(data);
          });
        }
      }
    };
    window.XMLHttpRequest = class extends XMLHttpRequest {
      constructor() {
        super();
        this.addEventListener('load', () => {
          if (this.responseURL.includes('/socket.io/') && typeof this.response === 'string') {
            record(this.response);
          }
        });
      }
    };
  })()`);
}

const readSeat = (page: Page) => page.evaluate(() => (window as SeatWindow).ownSeat);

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
  await waitForTestId(page, 'username-input');
  await page.locator(testIdSel('username-input')).fill(PLAYER_NAME);
  await page.locator(testIdSel('join-submit')).click();
  await waitForTestId(page, 'waiting-room');
}

async function waitForRejoinedSeat(page: Page, username: string, timeoutMs: number) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (isSameSeat((await readSeat(page))?.username, username)) {
      return { mounted: true, sameSeat: true };
    }
    await page.waitForTimeout(400);
  }
  return { mounted: (await readSeat(page)) != null, sameSeat: false };
}

async function waitForConfirmedQ1Score(playerPage: Page, managerPage: Page): Promise<number> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const score = confirmedQ1Score(
      (await readSeat(playerPage))?.points,
      await isTestIdVisible(playerPage, 'answer-result'),
    );
    if (score != null) return score;
    await managerPage.waitForTimeout(400);
  }
  throw new Error(
    'W6-1 FAIL: timed out before a confirmed Q1 result. Refusing to close the player.',
  );
}

async function seatKeepsScore(page: Page, expected: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const seat = await readSeat(page);
    if (displayedScoreMatches(seat?.points, expected) && isSameSeat(seat?.username, PLAYER_NAME)) {
      return true;
    }
    await page.waitForTimeout(400);
  }
  return false;
}

async function hostShowsExactScore(
  managerPage: Page,
  username: string,
  expected: number,
): Promise<boolean> {
  const mainRow = `${testIdSel(`leaderboard-row-${username}`)} > div:first-child`;
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const name = await managerPage.evaluate(readVisibleText, `${mainRow} > span > span[title]`);
    const points = await managerPage.evaluate(readVisibleText, `${mainRow} > span:last-child`);
    if (name === username && displayedScoreMatches(points, expected)) {
      return true;
    }
    await managerPage.waitForTimeout(400);
  }
  return false;
}

async function playerReachedQuestion2(
  managerPage: Page,
  playerPage: Page,
  question: string,
  advance: boolean,
): Promise<boolean> {
  if (advance) {
    await waitForTestId(managerPage, 'leaderboard-table');
    await managerPage.locator(testIdSel('next-btn')).click();
  }
  const deadline = Date.now() + (advance ? 15_000 : 1_200);
  while (Date.now() < deadline) {
    const text = await playerPage.evaluate(readVisibleText, testIdSel('question-text'));
    if (text === question) return true;
    await playerPage.waitForTimeout(400);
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

    await captureSeat(playerPage);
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
    // next-btn is already visible while the question is open, so it does not
    // confirm that the server scored the answer. Close only after the result.
    const q1Score = await waitForConfirmedQ1Score(playerPage, managerPage);

    await waitForTestId(managerPage, 'responses-view');
    await managerPage.locator(testIdSel('next-btn')).click();
    await waitForTestId(managerPage, 'leaderboard-table');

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
    let scoreContinued = false;

    // block-player-view skips only the party route. The captured score is
    // still read on the host, and the token assertion then fails for real.
    if (neg !== 'block-player-view') {
      await captureSeat(rejoinedPage);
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
      const [seatScore, hostScore] = await Promise.all([
        seatKeepsScore(rejoinedPage, q1Score, 8_000),
        hostShowsExactScore(managerPage, PLAYER_NAME, q1Score),
      ]);
      scoreContinued = seatScore && hostScore;
    } else {
      scoreContinued = await hostShowsExactScore(managerPage, PLAYER_NAME, q1Score);
    }

    let question2Visible = false;
    // skip-question-2 skips only the host click. The question text is still read.
    if (tokenPathMounted && sameSeat && scoreContinued) {
      question2Visible = await playerReachedQuestion2(
        managerPage,
        rejoinedPage,
        q2.question,
        neg !== 'skip-question-2',
      );
      if (
        neg === 'skip-question-2' &&
        !question2Visible &&
        !isSameSeat((await readSeat(rejoinedPage))?.username, PLAYER_NAME)
      ) {
        throw new Error('W6-1 FAIL: skip-question-2 lost the rejoined player view');
      }
    }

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
