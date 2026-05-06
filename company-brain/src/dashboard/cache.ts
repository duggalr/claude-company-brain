import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type QueryStatus = 'ok' | 'error' | 'skipped';

export interface CachedQuery {
  id: string;
  status: QueryStatus;
  digest_line: string | null;
  inline_block: string | null;
  data: unknown;
  error: string | null;
}

export interface DashboardCache {
  version: string;
  refreshed_at: string;
  project: string;
  queries: CachedQuery[];
}

const CACHE_FILENAME = 'dashboard-cache.json';

export function readDashboardCache(projectPath: string): DashboardCache | null {
  const cachePath = join(projectPath, '.company-brain', CACHE_FILENAME);
  if (!existsSync(cachePath)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.version !== 'string') return null;
  if (typeof obj.refreshed_at !== 'string') return null;
  if (typeof obj.project !== 'string') return null;
  if (!Array.isArray(obj.queries)) return null;

  return obj as unknown as DashboardCache;
}

/**
 * Returns "just now" / "Nm ago" / "Nh ago" / "Nd ago" for a given ISO timestamp,
 * relative to `now` (defaults to the current time). Coarse human-friendly format.
 */
export function formatRelativeAge(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  const diffMs = now.getTime() - then.getTime();
  if (diffMs < 60_000) return 'just now';
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay}d ago`;
}
