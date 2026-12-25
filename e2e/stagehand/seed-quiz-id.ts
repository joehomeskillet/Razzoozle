import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEED_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '.seed-quiz-ids.json');

/**
 * Quiz ids returned by e2e/scripts/upsert-quiz.mjs.
 * Fresh fixtures are `org`, so an anonymous GET /api/quizzes does not list them.
 * Direct /api/quizz/:id/solo links stay usable for the content check.
 */
export function seededQuizIds(): string[] {
  const ids: string[] = [];
  const fromEnv = process.env.E2E_QUIZ_ID?.trim();
  if (fromEnv) {
    ids.push(fromEnv);
  }
  try {
    const parsed = JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Record<string, unknown>;
    for (const id of Object.values(parsed)) {
      if (typeof id === 'string' && id.trim() && !ids.includes(id.trim())) {
        ids.push(id.trim());
      }
    }
  } catch {
    // The seed script has not written e2e/.seed-quiz-ids.json yet.
  }
  if (ids.length === 0) {
    throw new Error(
      'No seeded quiz id. Run e2e/scripts/upsert-quiz.mjs and pass the printed E2E_QUIZ_ID ' +
        '(the script also writes e2e/.seed-quiz-ids.json). Org fixtures are hidden from the anonymous quiz index.',
    );
  }
  return ids;
}
