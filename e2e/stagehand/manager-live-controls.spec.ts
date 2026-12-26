/**
 * e2e/stagehand/manager-live-controls.spec.ts — W6-3 / R6–R8
 *
 * Host live controls:
 *   R6 answer window on Q2 ends via the main button «Auflösen» (manager:abortQuiz)
 *   R7 adjustTimer +10s → the player's deadline moves by ten seconds
 *   R8 the same main button «Auflösen» closes Q1 before the natural deadline
 * Panel duplicates «Frage überspringen» / «Auflösen» are gone; do not click them.
 *
 * Both questions stay open for 90 s, and a reveal must show within
 * REVEAL_WITHIN_MS. A button without effect therefore fails the run instead of
 * passing on the natural deadline.
 *
 * Seed: E2E_BASE_URL=… E2E_PW=… node e2e/scripts/upsert-quiz.mjs e2e/fixtures/live-controls-quiz.json
 * Run: E2E_BASE_URL=… E2E_PW=… npx tsx e2e/stagehand/manager-live-controls.spec.ts
 * Serial only.
 */
import { Stagehand } from '@browserbasehq/stagehand';
import type { Page } from '@browserbasehq/stagehand/lib/v3/understudy/page.js';
import { expect } from '@playwright/test';
import { z } from 'zod';
import { BASE_URL, newStagehand } from './config';
import { seededQuizIds } from './seed-quiz-id';
import quizFixture from '../fixtures/live-controls-quiz.json';

function requireE2EPassword(): string {
  const pw = process.env.E2E_PW;
  if (!pw) throw new Error('E2E_PW environment variable is required');
  return pw;
}
function e2eUsername(): string {
  return process.env.E2E_USER ?? 'admin';
}

const PinSchema = z.object({
  pin: z.string().regex(/^\d{6}$/),
});

const testIdSel = (id: string) => `[data-testid="${id}"]`;
const testIdPrefixSel = (prefix: string) => `[data-testid^="${prefix}"]`;

async function waitForTestId(page: Page, id: string, timeout = 15_000) {
  await page.waitForSelector(testIdSel(id), { state: 'visible', timeout });
}
async function waitForTestIdPrefix(page: Page, prefix: string, timeout = 15_000) {
  await page.waitForSelector(testIdPrefixSel(prefix), { state: 'visible', timeout });
}
async function isTestIdVisible(page: Page, id: string) {
  return page.locator(testIdSel(id)).isVisible().catch(() => false);
}

/** Reveal labels of the toolbar main button (game:controls.revealAnswer). */
const REVEAL_MAIN_LABELS = [
  'Reveal answer',
  'Auflösen',
  'Révéler la réponse',
  'Mostrar respuesta',
  'Mostra risposta',
  '揭晓答案',
];

/**
 * End the answer window via the toolbar main button (next-btn), not a
 * removed panel duplicate. The label must be «Auflösen» / revealAnswer.
 */
async function clickMainReveal(page: Page) {
  await waitForTestId(page, 'next-btn', 20_000);
  const raw = await page.locator(testIdSel('next-btn')).innerText();
  const label = raw.replace(/\s+/g, ' ').trim();
  if (!REVEAL_MAIN_LABELS.includes(label)) {
    throw new Error(
      `Expected main button «Auflösen» (game:controls.revealAnswer), got "${label}"`,
    );
  }
  await page.locator(testIdSel('next-btn')).click();
  console.log(`Clicked main reveal: "${label}"`);
}

/** Far below the 90 s answer window, generous for a loaded host. */
const REVEAL_WITHIN_MS = 5_000;

/** Reveal through the main button and require the results before the deadline. */
async function expectMainReveal(page: Page, rule: string) {
  if (await isTestIdVisible(page, 'responses-view')) {
    throw new Error(`${rule}: results were already visible before the click`);
  }
  await clickMainReveal(page);
  await waitForTestId(page, 'responses-view', REVEAL_WITHIN_MS);
  console.log(`${rule} main reveal OK (results within ${REVEAL_WITHIN_MS} ms)`);
}

/** Click a control-panel button by aria-label candidates (en+de). */
async function clickControlByAria(page: Page, ...labels: string[]) {
  await waitForTestId(page, 'game-control-panel', 20_000);
  const clicked = await page.evaluate((cands) => {
    const panel = document.querySelector('[data-testid="game-control-panel"]');
    if (!panel) return null;
    const buttons = Array.from(panel.querySelectorAll('button'));
    for (const b of buttons) {
      const aria = (b.getAttribute('aria-label') ?? '').trim();
      const title = (b.getAttribute('title') ?? '').trim();
      if (cands.includes(aria) || cands.includes(title)) {
        (b as HTMLButtonElement).click();
        return aria || title;
      }
    }
    return null;
  }, labels);
  if (!clicked) {
    throw new Error(`No control button matching aria/title in: ${labels.join(' | ')}`);
  }
  console.log(`Clicked control: "${clicked}"`);
}

type DeadlineWindow = Window & { r7Deadlines: number[] };

/** Read the player's SELECT_ANSWER packets before the browser rounds the timer. */
async function captureDeadlines(page: Page) {
  // Send plain JavaScript so tsx's keepNames helpers stay out of the browser.
  await page.addInitScript(String.raw`(() => {
    const deadlines = [];
    window.r7Deadlines = deadlines;
    const record = (data) => {
      for (const packet of data.split('\x1e')) {
        if (!packet.startsWith('42["game:status",')) continue;
        const [, status] = JSON.parse(packet.slice(2));
        const deadline = status.data?.answerDeadlineAtServerMs;
        if (status.name === 'SELECT_ANSWER' && Number.isSafeInteger(deadline) &&
            deadline !== deadlines.at(-1)) {
          deadlines.push(deadline);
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

const readDeadlines = (page: Page) => page.evaluate(() => (window as DeadlineWindow).r7Deadlines);

async function resolveQuizId(page: Page): Promise<string> {
  if (!page.url().startsWith(BASE_URL)) await page.goto(BASE_URL);
  const ids = seededQuizIds();
  for (const candidate of ids) {
    const ok = await page.evaluate(
      async ({ url, n, first }) => {
        const res = await fetch(url);
        if (!res.ok) return false;
        const body = (await res.json()) as { questions?: Array<{ question: string }> };
        return body.questions?.length === n && body.questions?.[0]?.question === first;
      },
      {
        url: `${BASE_URL}/api/quizz/${candidate}/solo`,
        n: quizFixture.questions.length,
        first: quizFixture.questions[0].question,
      },
    );
    if (ok) return candidate;
  }
  throw new Error(`No fixture-matching quiz among ${ids.join(',')}`);
}

async function joinPlayer(page: Page, pin: string, name: string) {
  await page.goto(BASE_URL);
  await waitForTestId(page, 'pin-input-digit-0');
  await page.locator(testIdSel('pin-input-digit-0')).click();
  await page.type(pin);
  await page.locator(testIdSel('join-submit')).click();
  await waitForTestId(page, 'username-input');
  await page.locator(testIdSel('username-input')).fill(name);
  await page.locator(testIdSel('join-submit')).click();
  await waitForTestId(page, 'waiting-room');
}

async function run() {
  const q1 = quizFixture.questions[0];
  const q2 = quizFixture.questions[1];
  if (!q1 || !q2) throw new Error('Fixture needs ≥2 questions');

  const managerSh: Stagehand = newStagehand();
  const playerSh: Stagehand = newStagehand();
  await managerSh.init();
  await playerSh.init();
  const manager = managerSh.context.activePage();
  const player = playerSh.context.activePage();
  if (!manager || !player) throw new Error('No active page');

  try {
    await manager.goto(`${BASE_URL}/manager`);
    await waitForTestId(manager, 'login-password');
    await manager.locator(testIdSel('login-username')).fill(e2eUsername());
    await manager.locator(testIdSel('login-password')).fill(requireE2EPassword());
    await manager.locator(testIdSel('login-submit')).click();
    await waitForTestIdPrefix(manager, 'quizz-row-');

    const quizId = await resolveQuizId(manager);
    await manager.locator(testIdSel(`quizz-row-${quizId}`)).click();
    await waitForTestId(manager, 'quizz-start-btn');
    await manager.locator(testIdSel('quizz-start-btn')).click();
    await waitForTestId(manager, 'game-pin');

    const { pin } = await managerSh.extract(
      'Locate the 6-digit PIN code displayed on the screen for players to join.',
      PinSchema,
    );
    console.log(`PIN ${pin}`);

    await captureDeadlines(player);
    await joinPlayer(player, pin, 'Ctrl-P1');
    await waitForTestId(manager, 'next-btn');
    await manager.locator(testIdSel('next-btn')).click();

    // Wait for Q1 answer control
    await player.waitForSelector(testIdSel('answer-btn-0'), { state: 'visible', timeout: 45_000 });
    const t1 = await player.locator(testIdSel('question-text')).first().innerText();
    if (!t1.includes(q1.question)) {
      throw new Error(`Expected Q1 "${q1.question}", got "${t1}"`);
    }
    console.log('Q1 visible — testing live controls');

    // R7 first: +10s while answer window is open (before skip/reveal closes it).
    const deadlines = await readDeadlines(player);
    const deadlineBefore = deadlines.at(-1);
    if (deadlineBefore === undefined) throw new Error('R7: missing initial server deadline');
    await clickControlByAria(
      manager,
      'Add 10 seconds',
      '10\u00a0Sekunden dazugeben',
      'Ajouter 10 secondes',
      'Añadir 10 segundos',
      'Aggiungi 10 secondi',
    );
    await expect.poll(async () => (await readDeadlines(player))[deadlines.length], {
      message: 'R7: server must extend the player deadline by exactly 10000 ms',
    }).toBe(deadlineBefore + 10_000);
    console.log('R7 adjustTimer OK (server deadline moved by 10000 ms)');
    if (!(await isTestIdVisible(manager, 'game-control-panel'))) {
      throw new Error('game-control-panel disappeared after +10s');
    }

    // R8: the main button «Auflösen» ends the answer window (manager:abortQuiz).
    await expectMainReveal(manager, 'R8');

    // R6: the same main button aborts the next question's answer window.
    // There is no separate «Frage überspringen» control.
    // Advance manager through responses/recap/leaderboard to Q2.
    for (let step = 0; step < 12; step++) {
      const text = await player
        .locator(testIdSel('question-text'))
        .first()
        .innerText()
        .catch(() => '');
      if (text.includes(q2.question)) break;
      if (await isTestIdVisible(manager, 'next-btn')) {
        await manager.locator(testIdSel('next-btn')).click().catch(() => {});
      }
      await manager.waitForTimeout(1_200);
    }

    await player.waitForSelector(testIdSel('answer-btn-0'), { state: 'visible', timeout: 45_000 });
    const t2 = await player.locator(testIdSel('question-text')).first().innerText();
    if (!t2.includes(q2.question)) {
      throw new Error(`Expected Q2 "${q2.question}" before skip test, got "${t2}"`);
    }

    await expectMainReveal(manager, 'R6');

    console.log('W6-3 manager-live-controls PASSED');
  } finally {
    await managerSh.close();
    await playerSh.close();
  }
}

run().then(
  () => process.exit(0),
  (err) => {
    console.error('W6-3 manager-live-controls FAILED:', err);
    process.exit(1);
  },
);
