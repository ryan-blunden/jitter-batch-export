import fs from 'node:fs';
import path from 'node:path';
import { AUTH_STATE_PATH } from './config.js';

const authDir = path.dirname(AUTH_STATE_PATH);

function main() {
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

main();
