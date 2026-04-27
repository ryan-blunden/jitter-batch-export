#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AUTH_STATE_PATH } from './config.js';

const authDir = path.dirname(AUTH_STATE_PATH);

export function runAuthClear() {
  if (fs.existsSync(AUTH_STATE_PATH)) {
    fs.rmSync(AUTH_STATE_PATH, { force: true });
    console.log(`Removed auth state at ${AUTH_STATE_PATH}`);
  } else {
    console.log(`No auth state found at ${AUTH_STATE_PATH}`);
  }

  if (fs.existsSync(authDir) && fs.readdirSync(authDir).length === 0) {
    fs.rmdirSync(authDir);
    console.log(`Removed empty auth directory at ${authDir}`);
  }
}

function isEntryPoint() {
  const scriptPath = process.argv[1];
  if (!scriptPath) return false;

  const resolvedScriptPath = fs.realpathSync(scriptPath);
  return import.meta.url === pathToFileURL(resolvedScriptPath).href;
}

if (isEntryPoint()) {
  runAuthClear();
}
