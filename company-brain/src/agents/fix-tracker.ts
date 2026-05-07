import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';

export type PRStatus = 'open' | 'merged' | 'closed' | 'draft';
export type PROutcome = null | 'merged' | 'rejected';

const PR_STATUS_VALUES = ['open', 'merged', 'closed', 'draft'] as const;
const PR_OUTCOME_VALUES = [null, 'merged', 'rejected'] as const;

export interface FixTrackerIssueEntry {
  last_pr_url: string;
  last_pr_number: number;
  last_pr_status: PRStatus;
  last_pr_branch: string;
  last_pr_at: string;
  last_pr_outcome: PROutcome;
}

export interface FixTrackerState {
  version: string;
  last_run_at: string;
  issues: Record<string, FixTrackerIssueEntry>;
}

const FILENAME = 'sentry-fix-tracker.json';

export function fixTrackerPath(projectPath: string): string {
  return join(projectPath, '.company-brain', 'agent-state', FILENAME);
}

function isPRStatus(v: unknown): v is PRStatus {
  return typeof v === 'string' && (PR_STATUS_VALUES as readonly string[]).includes(v);
}

function isPROutcome(v: unknown): v is PROutcome {
  return v === null || (typeof v === 'string' && (PR_OUTCOME_VALUES as readonly (string | null)[]).includes(v));
}

function parseIssueEntry(raw: unknown): FixTrackerIssueEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (
    typeof e.last_pr_url !== 'string' ||
    typeof e.last_pr_number !== 'number' ||
    typeof e.last_pr_branch !== 'string' ||
    typeof e.last_pr_at !== 'string'
  ) return null;
  if (!isPRStatus(e.last_pr_status)) return null;
  if (!isPROutcome(e.last_pr_outcome)) return null;
  return {
    last_pr_url: e.last_pr_url,
    last_pr_number: e.last_pr_number,
    last_pr_status: e.last_pr_status,
    last_pr_branch: e.last_pr_branch,
    last_pr_at: e.last_pr_at,
    last_pr_outcome: e.last_pr_outcome,
  };
}

export function readFixTracker(projectPath: string): FixTrackerState | null {
  const p = fixTrackerPath(projectPath);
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

  const issues: Record<string, FixTrackerIssueEntry> = {};
  for (const [id, raw] of Object.entries(obj.issues as Record<string, unknown>)) {
    const entry = parseIssueEntry(raw);
    if (!entry) return null;
    issues[id] = entry;
  }

  return {
    version: obj.version,
    last_run_at: obj.last_run_at,
    issues,
  };
}

export function writeFixTracker(projectPath: string, state: FixTrackerState): void {
  const p = fixTrackerPath(projectPath);
  const dir = dirname(p);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  renameSync(tmp, p);
}
