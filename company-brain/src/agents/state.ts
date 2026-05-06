import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

export interface SentryWatcherIssueEntry {
  last_seen_at: string;
  last_event_count: number;
  last_triaged_at: string | null;
  last_proposal_path: string | null;
}

export interface SentryWatcherState {
  version: string;
  last_run_at: string;
  issues: Record<string, SentryWatcherIssueEntry>;
}

const STATE_FILENAME = 'sentry-watcher.json';

export function sentryWatcherStatePath(projectPath: string): string {
  return join(projectPath, '.company-brain', 'agent-state', STATE_FILENAME);
}

export function readSentryWatcherState(projectPath: string): SentryWatcherState | null {
  const p = sentryWatcherStatePath(projectPath);
  if (!existsSync(p)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.version !== 'string') return null;
  if (typeof obj.last_run_at !== 'string') return null;
  if (!obj.issues || typeof obj.issues !== 'object' || Array.isArray(obj.issues)) return null;

  const issues: Record<string, SentryWatcherIssueEntry> = {};
  for (const [id, raw] of Object.entries(obj.issues as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') return null;
    const e = raw as Record<string, unknown>;
    if (
      typeof e.last_seen_at !== 'string' ||
      typeof e.last_event_count !== 'number' ||
      !(e.last_triaged_at === null || typeof e.last_triaged_at === 'string') ||
      !(e.last_proposal_path === null || typeof e.last_proposal_path === 'string')
    ) {
      return null;
    }
    issues[id] = {
      last_seen_at: e.last_seen_at,
      last_event_count: e.last_event_count,
      last_triaged_at: e.last_triaged_at as string | null,
      last_proposal_path: e.last_proposal_path as string | null,
    };
  }

  return { version: obj.version, last_run_at: obj.last_run_at, issues };
}

export function writeSentryWatcherState(projectPath: string, state: SentryWatcherState): void {
  const p = sentryWatcherStatePath(projectPath);
  const dir = dirname(p);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  renameSync(tmp, p);
}
