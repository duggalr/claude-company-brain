import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { runInit } from '../../src/init/run.js';
import { openDb } from '../../src/storage/db.js';
import { listFacts } from '../../src/storage/facts.js';

function makeRepo(parent: string, name: string, remoteUrl: string): string {
  const repoPath = join(parent, name);
  mkdirSync(join(repoPath, '.git'), { recursive: true });
  writeFileSync(join(repoPath, '.git/config'), `[remote "origin"]\n\turl = ${remoteUrl}\n`);
  return repoPath;
}

describe('runInit', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-init-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('multi-repo: auto-creates manifest, writes one fact per repo with sub-entities', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr2/joygram-frontend.git');
    makeRepo(tmp, 'backend', 'git@github.com:duggalr2/joygram-backend.git');

    const result = await runInit({ projectPath: tmp });

    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    expect(existsSync(manifestPath)).toBe(true);
    const manifestText = readFileSync(manifestPath, 'utf8');
    expect(manifestText).toContain('project:');
    expect(manifestText).toContain('frontend');
    expect(manifestText).toContain('backend');

    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const project = basename(tmp);
    const feFacts = listFacts(db, `${project}.frontend`);
    const beFacts = listFacts(db, `${project}.backend`);
    expect(feFacts.find((f) => f.attribute === 'repo_remote')?.value).toBe('duggalr2/joygram-frontend');
    expect(beFacts.find((f) => f.attribute === 'repo_remote')?.value).toBe('duggalr2/joygram-backend');

    expect(feFacts[0]?.confirmed).toBe(false);
    expect(beFacts[0]?.confirmed).toBe(false);

    expect(result.summary).toContain('frontend');
    expect(result.summary).toContain('backend');
    expect(result.summary).toContain('duggalr2/joygram-frontend');
    expect(result.summary).toContain('duggalr2/joygram-backend');
    expect(result.summary).toContain('unconfirmed');
    expect(result.factCount).toBe(2);
  });

  it('single-repo (root has .git): emits one fact under the project slug', async () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr2/solo.git\n`
    );

    const result = await runInit({ projectPath: tmp });
    const project = basename(tmp);

    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const facts = listFacts(db, project);
    expect(facts.find((f) => f.attribute === 'repo_remote')?.value).toBe('duggalr2/solo');
    expect(result.factCount).toBe(1);
  });

  it('no git anywhere: completes successfully with empty repos and zero facts', async () => {
    mkdirSync(join(tmp, 'docs'));
    const result = await runInit({ projectPath: tmp });

    expect(result.factCount).toBe(0);
    expect(result.summary).toContain('No repos configured');

    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    expect(existsSync(manifestPath)).toBe(true);
    const manifestText = readFileSync(manifestPath, 'utf8');
    expect(manifestText).toContain('project:');
  });

  it('idempotent: running twice does not duplicate facts and does not overwrite the manifest', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr2/joygram-frontend.git');
    makeRepo(tmp, 'backend', 'git@github.com:duggalr2/joygram-backend.git');

    await runInit({ projectPath: tmp });

    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    const project = basename(tmp);
    writeFileSync(
      manifestPath,
      `project: ${project}\nrepos:\n  - path: frontend\n    slug: frontend\n`
    );

    const result = await runInit({ projectPath: tmp });
    expect(result.manifest.repos).toHaveLength(1);
    expect(result.manifest.repos[0].slug).toBe('frontend');

    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const feFacts = listFacts(db, `${project}.frontend`);
    const repoFacts = feFacts.filter((f) => f.attribute === 'repo_remote');
    expect(repoFacts).toHaveLength(1);
  });
});

describe('runInit: connectors detection', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-init-conn-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('detects SENTRY_DSN in a repo .env and writes connectors.sentry.auto_detected to manifest', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);

    const result = await runInit({ projectPath: tmp });
    const sentryConfig = result.manifest.connectors?.sentry as Record<string, unknown> | undefined;
    expect(sentryConfig).toBeDefined();
    expect(sentryConfig?.auto_detected).toBe(true);
  });

  it('does NOT emit active_integrations when sentry is detected but project slug is missing', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);

    await runInit({ projectPath: tmp });
    const project = basename(tmp);
    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    expect(listFacts(db, project).find((f) => f.attribute === 'active_integrations')).toBeUndefined();
  });

  it('emits active_integrations when sentry is fully configured (project slug set)', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);

    await runInit({ projectPath: tmp });

    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    const project = basename(tmp);
    writeFileSync(
      manifestPath,
      `project: ${project}
repos:
  - path: frontend
    slug: frontend
connectors:
  sentry:
    project: ai-birthday-frontend
`
    );

    await runInit({ projectPath: tmp });
    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const fact = listFacts(db, project).find((f) => f.attribute === 'active_integrations');
    expect(fact?.value).toBe('sentry');
  });

  it('preserves user-set connector config (does not overwrite project slug)', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);

    await runInit({ projectPath: tmp });

    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    const project = basename(tmp);
    writeFileSync(
      manifestPath,
      `project: ${project}
repos:
  - path: frontend
    slug: frontend
connectors:
  sentry:
    auto_detected: true
    project: ai-birthday-frontend
`
    );

    const result = await runInit({ projectPath: tmp });
    const sentryConfig = result.manifest.connectors?.sentry as Record<string, unknown> | undefined;
    expect(sentryConfig?.project).toBe('ai-birthday-frontend');
    expect(sentryConfig?.auto_detected).toBe(true);
  });

  it('summary includes a hint when sentry is detected without a project slug', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);

    const result = await runInit({ projectPath: tmp });
    expect(result.summary).toContain('sentry: detected');
    expect(result.summary).toContain('connectors.sentry.project');
  });

  it('detects SUPABASE_URL in a repo .env, extracts project_ref, writes auto_detected to manifest', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SUPABASE_URL=https://abc123.supabase.co\n`);

    const result = await runInit({ projectPath: tmp });
    const supabaseConfig = result.manifest.connectors?.supabase as Record<string, unknown> | undefined;
    expect(supabaseConfig).toBeDefined();
    expect(supabaseConfig?.auto_detected).toBe(true);
    expect(supabaseConfig?.project_ref).toBe('abc123');
  });

  it('emits active_integrations including supabase when fully configured', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SUPABASE_URL=https://abc123.supabase.co\n`);

    await runInit({ projectPath: tmp });
    const project = basename(tmp);
    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const fact = listFacts(db, project).find((f) => f.attribute === 'active_integrations');
    expect(fact?.value).toBe('supabase');
  });

  it('emits active_integrations with both supabase and sentry alphabetically when both configured', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    writeFileSync(join(fePath, '.env'), `SENTRY_DSN=https://x@o1.ingest.sentry.io/2\nSUPABASE_ANON_KEY=secret\n`);

    await runInit({ projectPath: tmp });

    // User adds Sentry project slug and Supabase project_ref manually so they count as fully-configured
    const manifestPath = join(tmp, '.company-brain/manifest.yaml');
    const project = basename(tmp);
    writeFileSync(
      manifestPath,
      `project: ${project}
repos:
  - path: frontend
    slug: frontend
connectors:
  sentry:
    auto_detected: true
    project: my-sentry
  supabase:
    auto_detected: true
    project_ref: abc
`
    );

    await runInit({ projectPath: tmp });
    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const fact = listFacts(db, project).find((f) => f.attribute === 'active_integrations');
    expect(fact?.value).toBe('sentry,supabase');
  });

  it('summary includes supabase: detected line when project_ref missing', async () => {
    const fePath = join(tmp, 'frontend');
    mkdirSync(join(fePath, '.git'), { recursive: true });
    writeFileSync(join(fePath, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr/frontend.git\n`);
    // Only the service role key — no URL, so we can detect but not extract
    writeFileSync(join(fePath, '.env'), `SUPABASE_SERVICE_ROLE_KEY=secret\n`);

    const result = await runInit({ projectPath: tmp });
    expect(result.summary).toContain('supabase: detected');
    expect(result.summary).toContain('connectors.supabase.project_ref');
  });
});
