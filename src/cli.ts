#!/usr/bin/env node

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runAuth } from './auth.js';
import { runAuthClear } from './auth-clear.js';
import { runCleanup } from './cleanup-cli.js';
import { runExport } from './export-direct-scenes.js';

function printUsage() {
  console.log(`Usage:
  jitter-batch-export <file-id-or-url> [--headless|--headed]
  jitter-batch-export export <file-id-or-url> [--headless|--headed]
  jitter-batch-export auth [--file-id <id> | --file-url <url>] [--headed]
  jitter-batch-export auth-clear
  jitter-batch-export cleanup

Environment:
  JITTER_HEADLESS=false  Force a visible browser by default
`);
}

async function main(argv: string[] = process.argv.slice(2)) {
  const [command, ...rest] = argv;

  if (command === '--help' || command === '-h' || command === 'help') {
    printUsage();
    return;
  }

  if (!command) {
    await runExport([]);
    return;
  }

  switch (command) {
    case 'auth':
      await runAuth(rest);
      return;
    case 'auth-clear':
      runAuthClear();
      return;
    case 'cleanup':
      await runCleanup();
      return;
    case 'export':
      await runExport(rest);
      return;
    default:
      await runExport(argv);
  }
}

function isEntryPoint() {
  const scriptPath = process.argv[1];
  if (!scriptPath) return false;

  const resolvedScriptPath = fs.realpathSync(scriptPath);
  return import.meta.url === pathToFileURL(resolvedScriptPath).href;
}

if (isEntryPoint()) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
