#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright';
import {
  AUTH_STATE_PATH,
  DEFAULT_TIMEOUT_MS,
  DOWNLOAD_DIR,
  EXPORT_TIMEOUT_MS,
  SCENE_TIMEOUT_MS,
  TARGET_FPS,
  escapeRegExp,
  parseBooleanEnv,
  resolveJitterUrl,
  sanitizeFileName,
} from './config.js';
import { cleanupStaleProcesses } from './cleanup.js';

type CliOptions = {
  fileId?: string;
  fileUrl?: string;
  headless?: boolean;
  headed?: boolean;
};

type ProjectNode = {
  id: string;
  item?: {
    type?: string;
    name?: string;
    isHidden?: boolean;
  };
};

type ArtboardEntry = {
  id: string;
  name: string;
};

const SCENE_MAX_X = Number(process.env.JITTER_SCENE_MAX_X ?? '600');
const EDITOR_READY_TIMEOUT_MS = Number(
  process.env.JITTER_EDITOR_READY_TIMEOUT_MS ?? '90000',
);
const EXPORT_SIZE = process.env.JITTER_EXPORT_SIZE?.trim() ?? '4K';
const EXPORT_PROFILE = process.env.JITTER_EXPORT_PROFILE?.trim() ?? 'mp4';

function parseFlags(argv: string[]) {
  const getValue = (flag: string) => {
    const index = argv.findIndex((entry) => entry === flag || entry.startsWith(`${flag}=`));
    if (index < 0) return undefined;
    const entry = argv[index];
    if (entry.includes('=')) {
      return entry.split('=').slice(1).join('=').trim();
    }
    return argv[index + 1]?.startsWith('--') ? undefined : argv[index + 1]?.trim();
  };

  const positional = argv.find((entry) => !entry.startsWith('--') && !entry.startsWith('-'));

  return {
    fileId: getValue('--file-id'),
    fileUrl: getValue('--file-url'),
    positional,
    headless: argv.includes('--headless') ? true : undefined,
    headed: argv.includes('--headed') ? true : undefined,
  };
}

function ensureDownloadDir() {
  fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
}

function authStateExists() {
  return fs.existsSync(AUTH_STATE_PATH);
}

function getFileIdFromTargetUrl(targetUrl: string) {
  const url = new URL(targetUrl);
  const fileId = url.searchParams.get('id');
  if (!fileId) {
    throw new Error(
      'The target URL must include an `id` query parameter so the project payload can be fetched.',
    );
  }
  return fileId;
}

function looksLikeSceneLabel(value: string) {
  const text = value.trim();
  if (!text) return false;

  const rejected = [
    'export',
    'download',
    'duplicate',
    'delete',
    'lock',
    'hide',
    'share',
    'settings',
    'undo',
    'redo',
    'play',
    'pause',
    'present',
    'help',
    'zoom',
    'menu',
    'history',
    'inspector',
    'assets',
    'layers',
  ];
  const lower = text.toLowerCase();
  if (rejected.some((word) => lower === word || lower.includes(`${word} `))) {
    return false;
  }

  return text.length <= 120;
}

async function dismissBlockingBanner(page: Page) {
  const closeButton = page
    .locator('button[class*="announcement-module--close"]')
    .first();

  if (await closeButton.isVisible().catch(() => false)) {
    await closeButton.click({ force: true }).catch(() => undefined);
  }
}

async function gotoProject(page: Page, targetUrl: string) {
  const projectId = getFileIdFromTargetUrl(targetUrl);
  const projectResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      response.url() ===
        `https://projects-backend-prod.jitter.video/v2/project/${projectId}` &&
      response.status() === 200,
    { timeout: EDITOR_READY_TIMEOUT_MS },
  );

  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
  await projectResponse;
  await page
    .getByRole('treeitem')
    .first()
    .waitFor({ state: 'visible', timeout: EDITOR_READY_TIMEOUT_MS });
  await dismissBlockingBanner(page);
}

async function collectSceneNames(page: Page): Promise<string[]> {
  const treeItems = page.getByRole('treeitem');
  const count = await treeItems.count();
  const scenes: string[] = [];

  for (let index = 0; index < count; index += 1) {
    const treeItem = treeItems.nth(index);
    const visible = await treeItem.isVisible().catch(() => false);
    if (!visible) continue;

    const label = (
      (await treeItem.getAttribute('aria-label').catch(() => null)) ??
      (await treeItem.getAttribute('title').catch(() => null)) ??
      (await treeItem.innerText().catch(() => ''))
    )
      .replace(/\s+/g, ' ')
      .trim();

    const sceneName = label.replace(/^Expand group\s+/i, '').trim();
    if (!looksLikeSceneLabel(sceneName)) continue;

    const box = await treeItem.boundingBox().catch(() => null);
    if (box && box.width > 0 && box.height > 0 && box.x <= SCENE_MAX_X) {
      scenes.push(sceneName);
    }
  }

  return scenes;
}

async function fetchArtboards(page: Page, targetUrl: string): Promise<ArtboardEntry[]> {
  const fileId = getFileIdFromTargetUrl(targetUrl);
  const response = await page.request.get(
    `https://projects-backend-prod.jitter.video/v2/project/${fileId}`,
  );

  if (!response.ok()) {
    throw new Error(
      `Failed to load project payload for ${fileId}: ${response.status()} ${response.statusText()}`,
    );
  }

  const payload = (await response.json()) as {
    project?: {
      nodes?: ProjectNode[];
    };
  };

  const nodes = payload.project?.nodes ?? [];
  return nodes
    .filter((node) => node.item?.type === 'artboard' && !node.item?.isHidden)
    .map((node) => ({
      id: node.id,
      name: node.item?.name?.trim() || node.id,
    }));
}

function buildArtboardQueues(artboards: ArtboardEntry[]) {
  const queues = new Map<string, ArtboardEntry[]>();

  for (const artboard of artboards) {
    const key = artboard.name.toLowerCase();
    const entries = queues.get(key) ?? [];
    entries.push(artboard);
    queues.set(key, entries);
  }

  return queues;
}

function takeArtboardId(
  queues: Map<string, ArtboardEntry[]>,
  sceneName: string,
): ArtboardEntry {
  const key = sceneName.toLowerCase();
  const entries = queues.get(key);
  if (!entries || entries.length === 0) {
    throw new Error(`Could not find an artboard ID for scene "${sceneName}".`);
  }

  const entry = entries.shift();
  if (!entry) {
    throw new Error(`Could not assign an artboard ID for scene "${sceneName}".`);
  }

  return entry;
}

function buildExportUrl(fileId: string, artboardId: string) {
  const url = new URL('https://jitter.video/exports/');
  url.searchParams.set('file', fileId);
  url.searchParams.set('fps', String(TARGET_FPS));
  url.searchParams.set(
    'overrides',
    Buffer.from(JSON.stringify([{ artboardId }]), 'utf8').toString('base64'),
  );
  url.searchParams.set('profile', EXPORT_PROFILE);
  url.searchParams.set('size', EXPORT_SIZE);
  return url.toString();
}

async function setExportFps(page: Page, fps: number) {
  const fpsPattern = new RegExp(`\\b${fps}\\s*fps\\b`, 'i');
  const trigger = page.getByRole('combobox').filter({ hasText: /fps/i }).first();

  if (!(await trigger.isVisible().catch(() => false))) {
    return;
  }

  const currentText = await trigger.innerText().catch(() => '');
  if (fpsPattern.test(currentText)) {
    return;
  }

  await trigger.click({ timeout: EXPORT_TIMEOUT_MS });

  const options = [
    page.getByRole('option', { name: fpsPattern }).first(),
    page.getByRole('menuitem', { name: fpsPattern }).first(),
    page.getByText(fpsPattern, { exact: false }).first(),
  ];

  for (const option of options) {
    if (await option.isVisible().catch(() => false)) {
      await option.click({ timeout: EXPORT_TIMEOUT_MS, force: true });
      return;
    }
  }
}

async function waitForDownloadLink(page: Page) {
  const link = page.getByRole('link', { name: /download/i }).first();
  await link.waitFor({ state: 'visible', timeout: EXPORT_TIMEOUT_MS });
  return link;
}

async function exportArtboard(
  context: BrowserContext,
  fileId: string,
  sceneName: string,
  artboardId: string,
) {
  const exportPage = await context.newPage();
  exportPage.setDefaultTimeout(DEFAULT_TIMEOUT_MS);

  const exportUrl = buildExportUrl(fileId, artboardId);
  console.log(`Opening export tab for ${sceneName}`);
  await exportPage.goto(exportUrl, { waitUntil: 'domcontentloaded' });
  await setExportFps(exportPage, TARGET_FPS);
  const downloadLink = await waitForDownloadLink(exportPage);
  console.log(`Clicking download for ${sceneName}`);

  const [download] = await Promise.all([
    exportPage.waitForEvent('download', { timeout: EXPORT_TIMEOUT_MS }),
    downloadLink.click({ timeout: EXPORT_TIMEOUT_MS }),
  ]);

  const filePath = path.join(DOWNLOAD_DIR, `${sanitizeFileName(sceneName)}.mp4`);
  await download.saveAs(filePath);
  console.log(`Downloaded ${filePath}`);

  await exportPage.close().catch(() => undefined);
}

export async function runExport(argv: string[] = process.argv.slice(2)) {
  const flags = parseFlags(argv);
  ensureDownloadDir();

  if (!authStateExists()) {
    throw new Error(
      `Missing auth state at ${AUTH_STATE_PATH}. Run \`npm run auth\` first.`,
    );
  }

  let targetUrl: string;
  let shuttingDown = false;
  try {
    targetUrl = resolveJitterUrl(flags);
  } catch {
    const positional = flags.positional?.trim();
    if (positional) {
      targetUrl = positional.startsWith('http://') || positional.startsWith('https://')
        ? positional
        : resolveJitterUrl({ fileId: positional });
    } else {
      throw new Error(
        'Provide a Jitter file ID or full URL as a positional argument, or use --file-id/--file-url.',
      );
    }
  }

  console.log(`Using target URL: ${targetUrl}`);

  const headless =
    flags.headless ??
    (flags.headed === true ? false : parseBooleanEnv(process.env.JITTER_HEADLESS, true));

  const browser = await chromium.launch({ headless });
  const context = await browser.newContext({
    acceptDownloads: true,
    storageState: AUTH_STATE_PATH,
  });
  const page = await context.newPage();

  let cleanedUp = false;
  const cleanup = async (forceBrowserKill = false) => {
    if (cleanedUp) return;
    cleanedUp = true;
    await context.close().catch(() => undefined);
    const closeBrowser = browser.close().catch(() => undefined);
    if (forceBrowserKill) {
      const timeout = new Promise<void>((resolve) => {
        setTimeout(resolve, 3000);
      });
      await Promise.race([closeBrowser, timeout]).catch(() => undefined);
      await cleanupStaleProcesses({ browserOnly: true, excludePids: [process.pid] }).catch(
        () => undefined,
      );
    } else {
      await closeBrowser;
    }
  };

  const handleSignal = (signal: NodeJS.Signals) => {
    shuttingDown = true;
    console.log(`Received ${signal}, closing browser...`);
    void cleanup(true).finally(() => {
      process.exitCode = signal === 'SIGINT' ? 130 : 143;
      process.exit();
    });
  };

  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);

  try {
    page.setDefaultTimeout(DEFAULT_TIMEOUT_MS);
    await gotoProject(page, targetUrl);

    const sceneNames = await collectSceneNames(page);
    if (sceneNames.length === 0) {
      throw new Error(
        'No scene entries were detected in the project editor.',
      );
    }

    const artboards = await fetchArtboards(page, targetUrl);
    const queues = buildArtboardQueues(artboards);

    const exports = sceneNames.map((sceneName) => {
      const artboard = takeArtboardId(queues, sceneName);
      return { sceneName, artboardId: artboard.id };
    });

    console.log(`Detected ${exports.length} scene(s)`);

    const fileId = getFileIdFromTargetUrl(targetUrl);
    for (let index = 0; index < exports.length; index += 1) {
      const entry = exports[index];
      console.log(`Exporting [${index + 1}] ${entry.sceneName}`);
      await exportArtboard(context, fileId, entry.sceneName, entry.artboardId);
    }
  } finally {
    process.removeListener('SIGINT', handleSignal);
    process.removeListener('SIGTERM', handleSignal);
    await cleanup();
  }
}

function isEntryPoint() {
  const scriptPath = process.argv[1];
  if (!scriptPath) return false;

  const resolvedScriptPath = fs.realpathSync(scriptPath);
  return import.meta.url === pathToFileURL(resolvedScriptPath).href;
}

if (isEntryPoint()) {
  runExport().catch((error) => {
    if (
      error instanceof Error &&
      (/Target page, context or browser has been closed/.test(error.message) ||
        /net::ERR_ABORTED/.test(error.message))
    ) {
      return;
    }
    console.error(error);
    process.exitCode = 1;
  });
}
