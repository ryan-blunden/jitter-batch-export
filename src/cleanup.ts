import { execFileSync } from 'node:child_process';
import process from 'node:process';

type PsEntry = {
  pid: number;
  command: string;
};

function listProcesses(): PsEntry[] {
  const output = execFileSync('ps', ['-ax', '-o', 'pid=,command='], {
    encoding: 'utf8',
  });

  return output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^(\d+)\s+(.*)$/);
      if (!match) return null;
      return {
        pid: Number(match[1]),
        command: match[2],
      } satisfies PsEntry;
    })
    .filter((entry): entry is PsEntry => Boolean(entry));
}

function isCleanupTarget(command: string) {
  return [
    'src/export-scenes.ts',
    'src/export-direct-scenes.ts',
    'tsx src/export-',
    'Google Chrome for Testing',
    'playwright_chromiumdev_profile',
    'playwright_webkitdev_profile',
    'playwright_firefoxdev_profile',
  ].some((needle) => command.includes(needle));
}

function killPid(pid: number, signal: NodeJS.Signals | number = 'SIGTERM') {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false;
  }
}

export async function cleanupStaleProcesses(
  options: { excludePids?: number[]; browserOnly?: boolean } = {},
) {
  const excludePids = new Set(options.excludePids ?? [process.pid]);
  const processes = listProcesses();
  const targets = processes.filter(
    (entry) =>
      isCleanupTarget(entry.command) &&
      !excludePids.has(entry.pid) &&
      (!options.browserOnly || entry.command.includes('Google Chrome for Testing')),
  );
  const pids = targets.map((entry) => entry.pid).sort((a, b) => b - a);

  if (pids.length === 0) {
    return 0;
  }

  for (const pid of pids) {
    killPid(pid, 'SIGTERM');
  }

  await new Promise((resolve) => setTimeout(resolve, 1000));

  const survivors = listProcesses().filter((entry) => pids.includes(entry.pid));
  for (const entry of survivors) {
    killPid(entry.pid, 'SIGKILL');
  }

  return pids.length;
}
