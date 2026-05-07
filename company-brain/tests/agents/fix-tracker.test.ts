import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readFixTracker,
  writeFixTracker,
  type FixTrackerState,
} from '../../src/agents/fix-tracker.js';

const VALID: FixTrackerState = {
  version: '1.0',
  last_run_at: '2026-05-07T18:00:00Z',
  issues: {
    'JOYGRAM-IO-BACKEND-12345': {
      last_pr_url: 'https://github.com/x/y/pull/47',
      last_pr_number: 47,
      last_pr_status: 'open',
      last_pr_branch: 'agent/sentry/12345-add-guard',
      last_pr_at: '2026-05-07T18:00:00Z',
      last_pr_outcome: null,
    },
  },
};

describe('readFixTracker', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-fix-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no file exists', () => {
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('returns null when file is malformed JSON', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'), 'not json');
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('returns null when version is missing', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify({ last_run_at: 'x', issues: {} })
    );
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('returns null when issues is not an object', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify({ version: '1.0', last_run_at: 'x', issues: [] })
    );
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('parses a valid state', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify(VALID)
    );
    const state = readFixTracker(tmp);
    expect(state).toEqual(VALID);
  });

  it('returns null when an issue entry is missing required fields', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify({
        version: '1.0',
        last_run_at: 'x',
        issues: { foo: { last_pr_url: 'x' /* missing other fields */ } },
      })
    );
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('returns null when last_pr_status is invalid', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify({
        version: '1.0',
        last_run_at: 'x',
        issues: {
          a: { ...VALID.issues['JOYGRAM-IO-BACKEND-12345'], last_pr_status: 'pending' },
        },
      })
    );
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('returns null when last_pr_outcome is invalid', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify({
        version: '1.0',
        last_run_at: 'x',
        issues: {
          a: { ...VALID.issues['JOYGRAM-IO-BACKEND-12345'], last_pr_outcome: 'pending' },
        },
      })
    );
    expect(readFixTracker(tmp)).toBeNull();
  });

  it('accepts last_pr_outcome as null, "merged", or "rejected"', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    const stateWithMerged: FixTrackerState = {
      version: '1.0',
      last_run_at: 'x',
      issues: {
        a: { ...VALID.issues['JOYGRAM-IO-BACKEND-12345'], last_pr_outcome: 'merged' },
      },
    };
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      JSON.stringify(stateWithMerged)
    );
    expect(readFixTracker(tmp)?.issues.a.last_pr_outcome).toBe('merged');
  });

  it('accepts all valid pr_status values', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    for (const status of ['open', 'merged', 'closed', 'draft'] as const) {
      writeFileSync(
        join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
        JSON.stringify({
          version: '1.0',
          last_run_at: 'x',
          issues: {
            a: { ...VALID.issues['JOYGRAM-IO-BACKEND-12345'], last_pr_status: status },
          },
        })
      );
      expect(readFixTracker(tmp)?.issues.a.last_pr_status).toBe(status);
    }
  });
});

describe('writeFixTracker', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-fix-w-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('round-trips through read', () => {
    writeFixTracker(tmp, VALID);
    expect(readFixTracker(tmp)).toEqual(VALID);
  });

  it('creates the agent-state dir if missing', () => {
    expect(existsSync(join(tmp, '.company-brain/agent-state'))).toBe(false);
    writeFixTracker(tmp, VALID);
    expect(existsSync(join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'))).toBe(true);
  });

  it('writes pretty-printed JSON', () => {
    writeFixTracker(tmp, VALID);
    const text = require('node:fs').readFileSync(
      join(tmp, '.company-brain/agent-state/sentry-fix-tracker.json'),
      'utf8'
    );
    expect(text).toContain('\n');
    expect(text).toContain('  ');
  });
});
