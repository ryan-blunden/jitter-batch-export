#!/usr/bin/env node

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { cleanupStaleProcesses } from './cleanup.js';

export async function runCleanup() {
  const killed = await cleanupStaleProcesses();
  if (killed === 0) {
    console.log('No exporter or Playwright browser processes found.');
    return;
  }

  console.log(`Killed ${killed} exporter/browser process(es).`);
}

function isEntryPoint() {
  const scriptPath = process.argv[1];
  if (!scriptPath) return false;

  const resolvedScriptPath = fs.realpathSync(scriptPath);
  return import.meta.url === pathToFileURL(resolvedScriptPath).href;
}

if (isEntryPoint()) {
  runCleanup().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
