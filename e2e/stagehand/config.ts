import { Stagehand } from '@browserbasehq/stagehand';
import { z } from 'zod';
import { readFileSync } from 'fs';

// No default: the specs sign in as admin, create users and start games.
const { E2E_BASE_URL } = process.env;
if (!E2E_BASE_URL) {
  throw new Error('E2E_BASE_URL is required: the address of the test server, e.g. http://localhost:3012');
}
export const BASE_URL: string = E2E_BASE_URL;

export function newStagehand() {
  const stagehand = new Stagehand({
    env: 'LOCAL',
    model: {
      modelName: 'mistral/mistral-small-latest',
      apiKey: readFileSync('/root/.mistral-key', 'utf8').trim(),
    },
    cacheDir: '.stagehand-cache',
    localBrowserLaunchOptions: {
      executablePath: '/usr/bin/google-chrome',
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--headless=new'],
    },
  });
  
  return stagehand;
}
