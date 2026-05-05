import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ENV_FILENAMES = ['.env', '.env.local', '.env.production', '.env.development'];

const SENTRY_DSN_KEYS = [
  'SENTRY_DSN',
  'NEXT_PUBLIC_SENTRY_DSN',
  'VITE_SENTRY_DSN',
  'PUBLIC_SENTRY_DSN',
];

const SUPABASE_KEYS = [
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'PUBLIC_SUPABASE_URL',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
];

const SUPABASE_URL_KEYS = [
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'PUBLIC_SUPABASE_URL',
];

/**
 * Returns true if any of the well-known Sentry DSN env vars is set in any
 * .env file under any of the given paths. Commented-out lines (`#`) are
 * ignored. Missing dirs are tolerated.
 */
export function detectSentryFromEnv(searchPaths: string[]): boolean {
  return scanEnvFiles(searchPaths, SENTRY_DSN_KEYS).length > 0;
}

/**
 * Returns true if any well-known Supabase env var is set in any .env file
 * under any of the given paths.
 */
export function detectSupabaseFromEnv(searchPaths: string[]): boolean {
  return scanEnvFiles(searchPaths, SUPABASE_KEYS).length > 0;
}

/**
 * Scans .env files for any Supabase URL variable, then extracts the project
 * ref from the URL (leftmost subdomain of `*.supabase.co`). Returns the first
 * project ref found, or null if no usable URL is present.
 */
export function extractSupabaseProjectRef(searchPaths: string[]): string | null {
  const matches = scanEnvFiles(searchPaths, SUPABASE_URL_KEYS);
  for (const value of matches) {
    const ref = parseSupabaseRef(value);
    if (ref) return ref;
  }
  return null;
}

/**
 * Walks each given path, reads each known env filename, returns all VALUES
 * (one per matching key). Commented lines are ignored. Missing dirs/files are tolerated.
 */
function scanEnvFiles(searchPaths: string[], keys: string[]): string[] {
  const values: string[] = [];
  for (const dir of searchPaths) {
    if (!existsSync(dir)) continue;
    for (const filename of ENV_FILENAMES) {
      const path = join(dir, filename);
      if (!existsSync(path)) continue;
      const text = readFileSync(path, 'utf8');
      values.push(...extractValuesForKeys(text, keys));
    }
  }
  return values;
}

function extractValuesForKeys(envText: string, keys: string[]): string[] {
  const out: string[] = [];
  const lines = envText.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    if (keys.includes(key)) {
      const value = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      out.push(value);
    }
  }
  return out;
}

function parseSupabaseRef(url: string): string | null {
  // Match https://<ref>.supabase.co or https://<ref>.supabase.in (rarely)
  const m = url.match(/^https?:\/\/([a-z0-9-]+)\.supabase\.(co|in)/i);
  return m ? m[1] : null;
}
