import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ENV_FILENAMES = ['.env', '.env.local', '.env.production', '.env.development'];

const SENTRY_DSN_KEYS = [
  'SENTRY_DSN',
  'NEXT_PUBLIC_SENTRY_DSN',
  'VITE_SENTRY_DSN',
  'PUBLIC_SENTRY_DSN',
];

/**
 * Returns true if any of the well-known Sentry DSN env vars is set in any
 * .env file under any of the given paths. Commented-out lines (`#`) are
 * ignored. Missing dirs are tolerated.
 */
export function detectSentryFromEnv(searchPaths: string[]): boolean {
  for (const dir of searchPaths) {
    if (!existsSync(dir)) continue;
    for (const filename of ENV_FILENAMES) {
      const path = join(dir, filename);
      if (!existsSync(path)) continue;
      const text = readFileSync(path, 'utf8');
      if (containsSentryDsn(text)) return true;
    }
  }
  return false;
}

function containsSentryDsn(envText: string): boolean {
  const lines = envText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    if (SENTRY_DSN_KEYS.includes(key)) return true;
  }
  return false;
}
