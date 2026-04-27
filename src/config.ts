import os from 'node:os';
import path from 'node:path';

export const PLAYWRIGHT_ROOT = process.env.JITTER_PLAYWRIGHT_ROOT?.trim()
  ? path.resolve(process.env.JITTER_PLAYWRIGHT_ROOT.trim())
  : path.join(os.homedir(), '.jitter-batch-export');
export const AUTH_STATE_PATH = path.join(
  PLAYWRIGHT_ROOT,
  '.auth',
  'jitter.storage-state.json',
);
export const DOWNLOAD_DIR =
  process.env.JITTER_DOWNLOAD_DIR?.trim() || path.join(os.homedir(), 'Downloads');

export const DEFAULT_TIMEOUT_MS = Number(
  process.env.JITTER_TIMEOUT_MS ?? '120000',
);
export const SCENE_TIMEOUT_MS = Number(
  process.env.JITTER_SCENE_TIMEOUT_MS ?? '30000',
);
export const EXPORT_TIMEOUT_MS = Number(
  process.env.JITTER_EXPORT_TIMEOUT_MS ?? '180000',
);
export const TARGET_FPS = Number(process.env.JITTER_FPS ?? '30');

export function resolveJitterUrl(input: {
  fileUrl?: string;
  fileId?: string;
} = {}): string {
  const explicitUrl = input.fileUrl?.trim() ?? process.env.JITTER_FILE_URL?.trim();
  if (explicitUrl) {
    return explicitUrl;
  }

  const fileId = input.fileId?.trim() ?? process.env.JITTER_FILE_ID?.trim();
  if (fileId) {
    return `https://jitter.video/file/?id=${encodeURIComponent(fileId)}`;
  }

  throw new Error('Set JITTER_FILE_URL or JITTER_FILE_ID before running the export.');
}

export function parseBooleanEnv(value: string | undefined, defaultValue: boolean) {
  if (value === undefined) {
    return defaultValue;
  }

  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return defaultValue;
  }

  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }

  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }

  return defaultValue;
}

export function sanitizeFileName(value: string): string {
  return value
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/\s/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 160) || 'scene';
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
