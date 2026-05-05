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

const POSTHOG_KEYS = [
  'POSTHOG_API_KEY',
  'POSTHOG_KEY',
  'NEXT_PUBLIC_POSTHOG_KEY',
  'VITE_POSTHOG_KEY',
  'PUBLIC_POSTHOG_KEY',
  'NEXT_PUBLIC_POSTHOG_HOST',
];

const GITHUB_TOKEN_KEYS = [
  'GITHUB_TOKEN',
  'GITHUB_PAT',
  'GH_TOKEN',
];

const GA4_KEYS = [
  'GA4_PROPERTY_ID',
  'GOOGLE_APPLICATION_CREDENTIALS',
];

const GA4_PROPERTY_ID_KEYS = ['GA4_PROPERTY_ID'];
const GA4_SERVICE_ACCOUNT_KEYS = ['GOOGLE_APPLICATION_CREDENTIALS'];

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
 * Returns true if any well-known PostHog env var is set in any .env file
 * under any of the given paths.
 */
export function detectPosthogFromEnv(searchPaths: string[]): boolean {
  return scanEnvFiles(searchPaths, POSTHOG_KEYS).length > 0;
}

/**
 * Returns true if any well-known GitHub token env var is set in any .env file
 * under any of the given paths.
 */
export function detectGithubFromEnv(searchPaths: string[]): boolean {
  return scanEnvFiles(searchPaths, GITHUB_TOKEN_KEYS).length > 0;
}

/**
 * Returns true if any well-known GA4 env var is set in any .env file
 * under any of the given paths.
 */
export function detectGa4FromEnv(searchPaths: string[]): boolean {
  return scanEnvFiles(searchPaths, GA4_KEYS).length > 0;
}

/**
 * Scans .env files for GA4_PROPERTY_ID and returns the first value found,
 * or null if not present.
 */
export function extractGa4PropertyId(searchPaths: string[]): string | null {
  const matches = scanEnvFiles(searchPaths, GA4_PROPERTY_ID_KEYS);
  return matches.length > 0 ? matches[0] : null;
}

/**
 * Scans .env files for GOOGLE_APPLICATION_CREDENTIALS and returns the first
 * value found, or null if not present. Shell-style paths (e.g. $HOME/...) are
 * passed through as-is; the MCP handles expansion at runtime.
 */
export function extractGa4ServiceAccountPath(searchPaths: string[]): string | null {
  const matches = scanEnvFiles(searchPaths, GA4_SERVICE_ACCOUNT_KEYS);
  return matches.length > 0 ? matches[0] : null;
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
