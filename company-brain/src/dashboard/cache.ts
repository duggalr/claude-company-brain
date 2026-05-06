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

  const queries: CachedQuery[] = [];
  for (const raw of obj.queries) {
    if (!raw || typeof raw !== 'object') return null;
    const q = raw as Record<string, unknown>;
    if (
      typeof q.id !== 'string' ||
      (q.status !== 'ok' && q.status !== 'error' && q.status !== 'skipped') ||
      !(q.digest_line === null || typeof q.digest_line === 'string') ||
      !(q.inline_block === null || typeof q.inline_block === 'string') ||
      !(q.error === null || typeof q.error === 'string') ||
      !('data' in q)
    ) {
      return null;
    }
    queries.push({
      id: q.id,
      status: q.status,
      digest_line: q.digest_line as string | null,
      inline_block: q.inline_block as string | null,
      data: q.data,
      error: q.error as string | null,
    });
  }

  return {
    version: obj.version,
    refreshed_at: obj.refreshed_at,
    project: obj.project,
    queries,
  };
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
