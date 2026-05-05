import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  detectSentryFromEnv,
  detectSupabaseFromEnv,
  extractSupabaseProjectRef,
  detectPosthogFromEnv,
  detectGithubFromEnv,
  detectGa4FromEnv,
  extractGa4PropertyId,
  extractGa4ServiceAccountPath,
} from '../../src/init/detect-env.js';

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

describe('detectPosthogFromEnv', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-detect-posthog-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns false when no env files have PostHog keys', () => {
    writeFileSync(join(tmp, '.env'), `OTHER=foo\n`);
    expect(detectPosthogFromEnv([tmp])).toBe(false);
  });

  it('detects POSTHOG_API_KEY', () => {
    writeFileSync(join(tmp, '.env'), `POSTHOG_API_KEY=phc_abc123\n`);
    expect(detectPosthogFromEnv([tmp])).toBe(true);
  });

  it('detects NEXT_PUBLIC_POSTHOG_KEY in .env.local', () => {
    writeFileSync(join(tmp, '.env.local'), `NEXT_PUBLIC_POSTHOG_KEY=phc_xyz\n`);
    expect(detectPosthogFromEnv([tmp])).toBe(true);
  });

  it('detects NEXT_PUBLIC_POSTHOG_HOST', () => {
    writeFileSync(join(tmp, '.env'), `NEXT_PUBLIC_POSTHOG_HOST=https://us.posthog.com\n`);
    expect(detectPosthogFromEnv([tmp])).toBe(true);
  });

  it('ignores commented PostHog lines', () => {
    writeFileSync(join(tmp, '.env'), `# POSTHOG_API_KEY=phc_abc\n`);
    expect(detectPosthogFromEnv([tmp])).toBe(false);
  });

  it('detects VITE_POSTHOG_KEY', () => {
    writeFileSync(join(tmp, '.env'), `VITE_POSTHOG_KEY=phc_vite\n`);
    expect(detectPosthogFromEnv([tmp])).toBe(true);
  });

  it('detects POSTHOG_KEY', () => {
    writeFileSync(join(tmp, '.env'), `POSTHOG_KEY=phc_plain\n`);
    expect(detectPosthogFromEnv([tmp])).toBe(true);
  });
});

describe('detectGithubFromEnv', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-detect-github-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns false when no env files have GitHub token keys', () => {
    writeFileSync(join(tmp, '.env'), `OTHER=foo\n`);
    expect(detectGithubFromEnv([tmp])).toBe(false);
  });

  it('detects GITHUB_TOKEN', () => {
    writeFileSync(join(tmp, '.env'), `GITHUB_TOKEN=ghp_abc123\n`);
    expect(detectGithubFromEnv([tmp])).toBe(true);
  });

  it('detects GH_TOKEN in .env.local', () => {
    writeFileSync(join(tmp, '.env.local'), `GH_TOKEN=ghp_xyz\n`);
    expect(detectGithubFromEnv([tmp])).toBe(true);
  });

  it('detects GITHUB_PAT', () => {
    writeFileSync(join(tmp, '.env'), `GITHUB_PAT=ghp_pat123\n`);
    expect(detectGithubFromEnv([tmp])).toBe(true);
  });

  it('ignores commented GitHub token lines', () => {
    writeFileSync(join(tmp, '.env'), `# GITHUB_TOKEN=ghp_abc\n`);
    expect(detectGithubFromEnv([tmp])).toBe(false);
  });
});

describe('detectGa4FromEnv', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-detect-ga4-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns false when no env files have GA4 keys', () => {
    writeFileSync(join(tmp, '.env'), `OTHER=foo\n`);
    expect(detectGa4FromEnv([tmp])).toBe(false);
  });

  it('detects GA4_PROPERTY_ID', () => {
    writeFileSync(join(tmp, '.env'), `GA4_PROPERTY_ID=123456789\n`);
    expect(detectGa4FromEnv([tmp])).toBe(true);
  });

  it('detects GOOGLE_APPLICATION_CREDENTIALS', () => {
    writeFileSync(join(tmp, '.env'), `GOOGLE_APPLICATION_CREDENTIALS=/path/to/creds.json\n`);
    expect(detectGa4FromEnv([tmp])).toBe(true);
  });

  it('ignores commented GA4 lines', () => {
    writeFileSync(join(tmp, '.env'), `# GA4_PROPERTY_ID=123\n`);
    expect(detectGa4FromEnv([tmp])).toBe(false);
  });
});

describe('extractGa4PropertyId', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-ga4-prop-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when GA4_PROPERTY_ID is not present', () => {
    writeFileSync(join(tmp, '.env'), `OTHER=foo\n`);
    expect(extractGa4PropertyId([tmp])).toBeNull();
  });

  it('extracts GA4_PROPERTY_ID value', () => {
    writeFileSync(join(tmp, '.env'), `GA4_PROPERTY_ID=123456789\n`);
    expect(extractGa4PropertyId([tmp])).toBe('123456789');
  });

  it('handles quoted values', () => {
    writeFileSync(join(tmp, '.env'), `GA4_PROPERTY_ID="987654321"\n`);
    expect(extractGa4PropertyId([tmp])).toBe('987654321');
  });
});

describe('extractGa4ServiceAccountPath', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-ga4-sa-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when GOOGLE_APPLICATION_CREDENTIALS is not present', () => {
    writeFileSync(join(tmp, '.env'), `OTHER=foo\n`);
    expect(extractGa4ServiceAccountPath([tmp])).toBeNull();
  });

  it('extracts GOOGLE_APPLICATION_CREDENTIALS value', () => {
    writeFileSync(join(tmp, '.env'), `GOOGLE_APPLICATION_CREDENTIALS=/path/to/creds.json\n`);
    expect(extractGa4ServiceAccountPath([tmp])).toBe('/path/to/creds.json');
  });

  it('passes through shell-style paths as-is (no expansion)', () => {
    writeFileSync(join(tmp, '.env'), `GOOGLE_APPLICATION_CREDENTIALS=$HOME/secrets/creds.json\n`);
    expect(extractGa4ServiceAccountPath([tmp])).toBe('$HOME/secrets/creds.json');
  });

  it('handles quoted paths', () => {
    writeFileSync(join(tmp, '.env'), `GOOGLE_APPLICATION_CREDENTIALS="/home/user/creds.json"\n`);
    expect(extractGa4ServiceAccountPath([tmp])).toBe('/home/user/creds.json');
  });
});
