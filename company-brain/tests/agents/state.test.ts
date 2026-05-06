import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readSentryWatcherState,
  writeSentryWatcherState,
  type SentryWatcherState,
} from '../../src/agents/state.js';

describe('readSentryWatcherState', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-watcher-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no state file exists', () => {
    expect(readSentryWatcherState(tmp)).toBeNull();
  });

  it('returns null when the state file is malformed JSON', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agent-state/sentry-watcher.json'), 'not json {{');
    expect(readSentryWatcherState(tmp)).toBeNull();
  });

  it('returns null when version is missing', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({ last_run_at: 'x', issues: {} })
    );
    expect(readSentryWatcherState(tmp)).toBeNull();
  });

  it('returns null when issues is not an object', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({ version: '1.0', last_run_at: 'x', issues: [] })
    );
    expect(readSentryWatcherState(tmp)).toBeNull();
  });

  it('parses a valid state file', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({
        version: '1.0',
        last_run_at: '2026-05-06T14:30:00Z',
        issues: {
          '12345': {
            last_seen_at: '2026-05-06T14:30:00Z',
            last_event_count: 142,
            last_triaged_at: '2026-05-06T14:30:00Z',
            last_proposal_path: '.company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md',
          },
        },
      })
    );
    const state = readSentryWatcherState(tmp);
    expect(state).not.toBeNull();
    expect(state?.version).toBe('1.0');
    expect(state?.last_run_at).toBe('2026-05-06T14:30:00Z');
    expect(state?.issues['12345'].last_event_count).toBe(142);
  });

  it('accepts null for last_triaged_at and last_proposal_path on never-triaged entries', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({
        version: '1.0',
        last_run_at: 'x',
        issues: {
          '12345': {
            last_seen_at: 'x',
            last_event_count: 5,
            last_triaged_at: null,
            last_proposal_path: null,
          },
        },
      })
    );
    const state = readSentryWatcherState(tmp);
    expect(state).not.toBeNull();
    expect(state?.issues['12345'].last_triaged_at).toBeNull();
    expect(state?.issues['12345'].last_proposal_path).toBeNull();
  });

  it('returns null when an issue entry is missing required fields', () => {
    mkdirSync(join(tmp, '.company-brain/agent-state'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agent-state/sentry-watcher.json'),
      JSON.stringify({
        version: '1.0',
        last_run_at: 'x',
        issues: {
          '12345': { last_seen_at: 'x' /* missing event_count, triaged_at, proposal_path */ },
        },
      })
    );
    expect(readSentryWatcherState(tmp)).toBeNull();
  });
});

describe('writeSentryWatcherState', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-watcher-w-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('round-trips through read', () => {
    const state: SentryWatcherState = {
      version: '1.0',
      last_run_at: '2026-05-06T14:30:00Z',
      issues: {
        '12345': {
          last_seen_at: '2026-05-06T14:30:00Z',
          last_event_count: 142,
          last_triaged_at: '2026-05-06T14:30:00Z',
          last_proposal_path: '.company-brain/agent-proposals/sentry/2026-05-06/issue-12345.md',
        },
      },
    };
    writeSentryWatcherState(tmp, state);
    expect(readSentryWatcherState(tmp)).toEqual(state);
  });

  it('creates the agent-state directory if missing', () => {
    const state: SentryWatcherState = {
      version: '1.0',
      last_run_at: 'x',
      issues: {},
    };
    expect(existsSync(join(tmp, '.company-brain/agent-state'))).toBe(false);
    writeSentryWatcherState(tmp, state);
    expect(existsSync(join(tmp, '.company-brain/agent-state/sentry-watcher.json'))).toBe(true);
  });

  it('writes pretty-printed JSON', () => {
    const state: SentryWatcherState = {
      version: '1.0',
      last_run_at: 'x',
      issues: {},
    };
    writeSentryWatcherState(tmp, state);
    const text = readFileSync(join(tmp, '.company-brain/agent-state/sentry-watcher.json'), 'utf8');
    expect(text).toContain('\n');
    expect(text).toContain('  ');
  });
});
