import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { chromium } from 'playwright';
import {
  AUTH_STATE_PATH,
  DEFAULT_TIMEOUT_MS,
  resolveJitterUrl,
} from './config.js';

type CliOptions = {
  fileId?: string;
  fileUrl?: string;
  headed: boolean;
};

function parseFlags(argv: string[]): CliOptions {
  const getValue = (flag: string) => {
    const index = argv.findIndex((entry) => entry === flag || entry.startsWith(`${flag}=`));
    if (index < 0) return undefined;
    const entry = argv[index];
    if (entry.includes('=')) {
      return entry.split('=').slice(1).join('=').trim();
    }
    return argv[index + 1]?.startsWith('--') ? undefined : argv[index + 1]?.trim();
  };

  return {
    fileId: getValue('--file-id'),
    fileUrl: getValue('--file-url'),
    headed: argv.includes('--headed'),
  };
}

async function promptForTargetUrl() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question(
      'Enter the Jitter file ID or full URL (https://jitter.video/file/?id=...): ',
    );
    const value = answer.trim();
    if (!value) {
      throw new Error('No Jitter file ID or URL was provided.');
    }

    if (value.startsWith('http://') || value.startsWith('https://')) {
      return resolveJitterUrl({ fileUrl: value });
    }

    return resolveJitterUrl({ fileId: value });
  } finally {
    rl.close();
  }
}

async function main() {
  const options = parseFlags(process.argv.slice(2));
  fs.mkdirSync(path.dirname(AUTH_STATE_PATH), { recursive: true });

  let targetUrl: string;
  try {
    targetUrl = resolveJitterUrl(options);
  } catch {
    targetUrl = await promptForTargetUrl();
  }

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    acceptDownloads: true,
  });
  const page = await context.newPage();

  page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    console.log('');
    console.log('Complete the Jitter login in the browser.');
    console.log(
      `Once the project editor is open, return here and press Enter to save auth state to ${AUTH_STATE_PATH}`,
    );
    await rl.question('Press Enter after you are logged in...');

    await context.storageState({ path: AUTH_STATE_PATH });
    console.log(`Saved auth state to ${AUTH_STATE_PATH}`);
  } finally {
    rl.close();
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
