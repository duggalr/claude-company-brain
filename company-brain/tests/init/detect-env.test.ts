import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectSentryFromEnv, detectSupabaseFromEnv, extractSupabaseProjectRef } from '../../src/init/detect-env.js';

describe('detectSentryFromEnv', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-detect-env-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns false when no env files exist', () => {
    expect(detectSentryFromEnv([tmp])).toBe(false);
  });

  it('returns false when env files exist but no SENTRY_DSN', () => {
    writeFileSync(join(tmp, '.env'), `OTHER_VAR=foo\nFOO=bar\n`);
    expect(detectSentryFromEnv([tmp])).toBe(false);
  });

  it('detects SENTRY_DSN in .env', () => {
    writeFileSync(
      join(tmp, '.env'),
      `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`
    );
    expect(detectSentryFromEnv([tmp])).toBe(true);
  });

  it('detects NEXT_PUBLIC_SENTRY_DSN in .env.local', () => {
    writeFileSync(
      join(tmp, '.env.local'),
      `NEXT_PUBLIC_SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`
    );
    expect(detectSentryFromEnv([tmp])).toBe(true);
  });

  it('handles commented-out lines (does not detect)', () => {
    writeFileSync(
      join(tmp, '.env'),
      `# SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\nOTHER=foo\n`
    );
    expect(detectSentryFromEnv([tmp])).toBe(false);
  });

  it('detects across multiple repos when given multiple paths', () => {
    const repoA = join(tmp, 'a');
    const repoB = join(tmp, 'b');
    mkdirSync(repoA);
    mkdirSync(repoB);
    writeFileSync(join(repoB, '.env.production'), `SENTRY_DSN=https://x@y/z\n`);
    expect(detectSentryFromEnv([repoA, repoB])).toBe(true);
  });

  it('handles missing directories gracefully', () => {
    expect(detectSentryFromEnv([join(tmp, 'does-not-exist')])).toBe(false);
  });
});

describe('detectSupabaseFromEnv', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-detect-supabase-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns false when no env files have Supabase keys', () => {
    writeFileSync(join(tmp, '.env'), `OTHER=foo\n`);
    expect(detectSupabaseFromEnv([tmp])).toBe(false);
  });

  it('detects SUPABASE_URL', () => {
    writeFileSync(join(tmp, '.env'), `SUPABASE_URL=https://abc123.supabase.co\n`);
    expect(detectSupabaseFromEnv([tmp])).toBe(true);
  });

  it('detects NEXT_PUBLIC_SUPABASE_URL in .env.local', () => {
    writeFileSync(join(tmp, '.env.local'), `NEXT_PUBLIC_SUPABASE_URL=https://abc123.supabase.co\n`);
    expect(detectSupabaseFromEnv([tmp])).toBe(true);
  });

  it('detects SUPABASE_SERVICE_ROLE_KEY even without a URL', () => {
    writeFileSync(join(tmp, '.env'), `SUPABASE_SERVICE_ROLE_KEY=eyJhbGc...\n`);
    expect(detectSupabaseFromEnv([tmp])).toBe(true);
  });

  it('ignores commented Supabase lines', () => {
    writeFileSync(join(tmp, '.env'), `# SUPABASE_URL=https://abc.supabase.co\n`);
    expect(detectSupabaseFromEnv([tmp])).toBe(false);
  });
});

describe('extractSupabaseProjectRef', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-supabase-ref-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no Supabase URL is present', () => {
    writeFileSync(join(tmp, '.env'), `OTHER=foo\n`);
    expect(extractSupabaseProjectRef([tmp])).toBeNull();
  });

  it('extracts ref from SUPABASE_URL', () => {
    writeFileSync(join(tmp, '.env'), `SUPABASE_URL=https://abc123.supabase.co\n`);
    expect(extractSupabaseProjectRef([tmp])).toBe('abc123');
  });

  it('extracts ref from NEXT_PUBLIC_SUPABASE_URL', () => {
    writeFileSync(join(tmp, '.env.local'), `NEXT_PUBLIC_SUPABASE_URL=https://my-proj-xyz.supabase.co\n`);
    expect(extractSupabaseProjectRef([tmp])).toBe('my-proj-xyz');
  });

  it('handles quoted values', () => {
    writeFileSync(join(tmp, '.env'), `SUPABASE_URL="https://abc123.supabase.co"\n`);
    expect(extractSupabaseProjectRef([tmp])).toBe('abc123');
  });

  it('returns null for non-Supabase URLs', () => {
    writeFileSync(join(tmp, '.env'), `SUPABASE_URL=https://abc.example.com/foo\n`);
    expect(extractSupabaseProjectRef([tmp])).toBeNull();
  });

  it('extracts from the first matching env file across multiple paths', () => {
    const repoA = join(tmp, 'a');
    const repoB = join(tmp, 'b');
    mkdirSync(repoA);
    mkdirSync(repoB);
    writeFileSync(join(repoB, '.env'), `SUPABASE_URL=https://aaa.supabase.co\n`);
    expect(extractSupabaseProjectRef([repoA, repoB])).toBe('aaa');
  });
});
