import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDashboardCache, formatRelativeAge } from '../../src/dashboard/cache.js';

describe('readDashboardCache', () => {
  let tmp: string;
  let brainDir: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-cache-'));
    brainDir = join(tmp, '.company-brain');
    mkdirSync(brainDir);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no cache file exists', () => {
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('returns null when the cache file is malformed JSON', () => {
    writeFileSync(join(brainDir, 'dashboard-cache.json'), 'not json {{');
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('returns null when version is missing', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({ refreshed_at: 'x', project: 'p', queries: [] })
    );
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('returns null when queries is not an array', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({ version: '2.0', refreshed_at: 'x', project: 'p', queries: {} })
    );
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('parses a valid cache and returns a typed object', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({
        version: '2.0',
        refreshed_at: '2026-05-05T14:23:00Z',
        project: 'joygram',
        queries: [
          {
            id: 'sentry_unresolved',
            status: 'ok',
            digest_line: '🔥 Sentry: 7 unresolved',
            inline_block: '🔥 Sentry — 7 unresolved\n  1. ...',
            data: { unresolved_count: 7, top_issues: [] },
            error: null,
          },
        ],
      })
    );
    const cache = readDashboardCache(tmp);
    expect(cache).not.toBeNull();
    expect(cache?.refreshed_at).toBe('2026-05-05T14:23:00Z');
    expect(cache?.project).toBe('joygram');
    expect(cache?.queries).toHaveLength(1);
    expect(cache?.queries[0].id).toBe('sentry_unresolved');
    expect(cache?.queries[0].status).toBe('ok');
  });

  it('handles cache with mixed ok / error / skipped queries', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({
        version: '2.0',
        refreshed_at: '...',
        project: 'p',
        queries: [
          { id: 'a', status: 'ok', digest_line: 'A', inline_block: 'A', data: {}, error: null },
          { id: 'b', status: 'error', digest_line: null, inline_block: null, data: null, error: 'PostHog 401' },
          { id: 'c', status: 'skipped', digest_line: null, inline_block: null, data: null, error: 'connector not wired' },
        ],
      })
    );
    const cache = readDashboardCache(tmp);
    expect(cache?.queries[0].status).toBe('ok');
    expect(cache?.queries[1].status).toBe('error');
    expect(cache?.queries[1].error).toBe('PostHog 401');
    expect(cache?.queries[2].status).toBe('skipped');
  });

  it('returns null when a query has an invalid status value', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({
        version: '2.0',
        refreshed_at: '...',
        project: 'p',
        queries: [
          { id: 'q1', status: 'pending', digest_line: null, inline_block: null, data: null, error: null },
        ],
      })
    );
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('returns null when a query is missing required fields', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({
        version: '2.0',
        refreshed_at: '...',
        project: 'p',
        queries: [
          { id: 'q1', status: 'ok' /* missing digest_line, inline_block, data, error */ },
        ],
      })
    );
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('returns null when a query digest_line has the wrong type', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({
        version: '2.0',
        refreshed_at: '...',
        project: 'p',
        queries: [
          { id: 'q1', status: 'ok', digest_line: 42, inline_block: null, data: {}, error: null },
        ],
      })
    );
    expect(readDashboardCache(tmp)).toBeNull();
  });

  it('accepts queries where digest_line and inline_block are explicitly null on error/skipped', () => {
    writeFileSync(
      join(brainDir, 'dashboard-cache.json'),
      JSON.stringify({
        version: '2.0',
        refreshed_at: '...',
        project: 'p',
        queries: [
          { id: 'q1', status: 'error', digest_line: null, inline_block: null, data: null, error: 'boom' },
        ],
      })
    );
    const cache = readDashboardCache(tmp);
    expect(cache).not.toBeNull();
    expect(cache?.queries[0].status).toBe('error');
    expect(cache?.queries[0].digest_line).toBeNull();
    expect(cache?.queries[0].error).toBe('boom');
  });
});

describe('formatRelativeAge', () => {
  it('returns "just now" for very recent timestamps', () => {
    const now = new Date();
    expect(formatRelativeAge(now.toISOString(), now)).toBe('just now');
  });

  it('returns minutes for sub-hour ages', () => {
    const now = new Date('2026-05-05T14:30:00Z');
    const past = new Date('2026-05-05T14:15:00Z');
    expect(formatRelativeAge(past.toISOString(), now)).toBe('15m ago');
  });

  it('returns hours for sub-day ages', () => {
    const now = new Date('2026-05-05T14:30:00Z');
    const past = new Date('2026-05-05T11:30:00Z');
    expect(formatRelativeAge(past.toISOString(), now)).toBe('3h ago');
  });

  it('returns days for older ages', () => {
    const now = new Date('2026-05-05T14:30:00Z');
    const past = new Date('2026-05-03T14:30:00Z');
    expect(formatRelativeAge(past.toISOString(), now)).toBe('2d ago');
  });
});
