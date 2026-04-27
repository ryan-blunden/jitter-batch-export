import { cleanupStaleProcesses } from './cleanup.js';

async function main() {
  const killed = await cleanupStaleProcesses();
  if (killed === 0) {
    console.log('No exporter or Playwright browser processes found.');
    return;
  }

  console.log(`Killed ${killed} exporter/browser process(es).`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
