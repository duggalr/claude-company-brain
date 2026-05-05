import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { runInit } from '../../src/init/run.js';
import { formatDigest } from '../../src/digest/format.js';

function makeRepo(parent: string, name: string, remoteUrl: string): string {
  const repoPath = join(parent, name);
  mkdirSync(join(repoPath, '.git'), { recursive: true });
  writeFileSync(join(repoPath, '.git/config'), `[remote "origin"]\n\turl = ${remoteUrl}\n`);
  return repoPath;
}

describe('formatDigest', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-digest-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns empty string when no .company-brain/ exists at the path', () => {
    expect(formatDigest({ projectPath: tmp })).toBe('');
  });

  it('returns empty string when .company-brain/ exists but manifest is missing', () => {
    mkdirSync(join(tmp, '.company-brain'));
    expect(formatDigest({ projectPath: tmp })).toBe('');
  });

  it('returns empty string when manifest exists but facts.sqlite is missing', () => {
    mkdirSync(join(tmp, '.company-brain'));
    writeFileSync(join(tmp, '.company-brain/manifest.yaml'), `project: solo\nrepos: []\n`);
    expect(formatDigest({ projectPath: tmp })).toBe('');
  });

  it('renders a multi-repo digest with sub-entity facts', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    makeRepo(tmp, 'backend', 'git@github.com:duggalr/backend.git');
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    const project = basename(tmp);

    expect(digest).toContain(`## Company Brain — ${project}`);
    expect(digest).toContain(`Project root: ${tmp}`);
    expect(digest).toContain('Repos (2):');
    expect(digest).toContain('frontend');
    expect(digest).toContain('backend');
    expect(digest).toContain('Facts (2, 2 unconfirmed)');
    expect(digest).toContain(`${project}.frontend.repo_remote = duggalr/frontend`);
    expect(digest).toContain(`${project}.backend.repo_remote = duggalr/backend`);
  });

  it('renders a single-repo digest under the project slug (no sub-entity)', async () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr/solo.git\n`
    );
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    const project = basename(tmp);

    expect(digest).toContain(`## Company Brain — ${project}`);
    expect(digest).toContain('Repos (1):');
    expect(digest).toContain('Facts (1, 1 unconfirmed)');
    expect(digest).toContain(`${project}.repo_remote = duggalr/solo`);
  });

  it('renders an empty-repos digest with "Facts: none yet."', async () => {
    mkdirSync(join(tmp, 'docs')); // not a git repo
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    const project = basename(tmp);

    expect(digest).toContain(`## Company Brain — ${project}`);
    expect(digest).toContain('Facts: none yet.');
    expect(digest).not.toContain('Repos (0)');
  });
});

describe('formatDigest: connectors rendering', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-digest-conn-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('renders configured Sentry connector with project slug', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    // Manually inject a fully-configured sentry connector into the manifest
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

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('Connectors:');
    expect(digest).toContain('sentry: project=ai-birthday-frontend');
    expect(digest).toContain('@sentry MCP');
  });

  it('renders detected-but-unconfigured Sentry connector with hint', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    writeFileSync(join(tmp, 'frontend/.env'), `SENTRY_DSN=https://abc@o123.ingest.sentry.io/456\n`);
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('sentry: detected');
    expect(digest).toContain('manifest.yaml');
  });

  it('omits Connectors section when manifest has no connectors block', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).not.toContain('Connectors:');
  });

  it('renders configured Supabase connector with project_ref', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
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
  supabase:
    project_ref: abc123
`
    );

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('Connectors:');
    expect(digest).toContain('supabase: project_ref=abc123');
  });

  it('renders detected-but-unconfigured Supabase with hint', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    writeFileSync(join(tmp, 'frontend/.env'), `SUPABASE_SERVICE_ROLE_KEY=secret\n`);
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('supabase: detected');
  });

  it('renders configured PostHog connector with project_id', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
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
  posthog:
    project_id: my-ph-project
`
    );

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('Connectors:');
    expect(digest).toContain('posthog: project_id=my-ph-project');
    expect(digest).toContain('@posthog MCP');
  });

  it('renders detected-only PostHog (no project_id) with MCP hint', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    writeFileSync(join(tmp, 'frontend/.env'), `POSTHOG_API_KEY=phc_abc\n`);
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('posthog: detected');
    expect(digest).toContain('@posthog MCP');
  });

  it('renders detected GitHub connector', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    writeFileSync(join(tmp, 'frontend/.env'), `GITHUB_TOKEN=ghp_abc\n`);
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('github: detected');
    expect(digest).toContain('@github MCP');
  });

  it('renders fully configured GA4 connector with property_id', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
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
  ga4:
    property_id: '123456789'
    service_account_path: /tmp/sa.json
`
    );

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('Connectors:');
    expect(digest).toContain('ga4: property_id=123456789');
    expect(digest).toContain('@ga4-analytics MCP');
  });

  it('renders detected-only GA4 with missing fields hint', async () => {
    makeRepo(tmp, 'frontend', 'https://github.com/duggalr/frontend.git');
    writeFileSync(join(tmp, 'frontend/.env'), `GA4_PROPERTY_ID=123\n`);
    await runInit({ projectPath: tmp });

    const digest = formatDigest({ projectPath: tmp });
    expect(digest).toContain('ga4: detected');
    expect(digest).toContain('connectors.ga4.property_id');
    expect(digest).toContain('connectors.ga4.service_account_path');
  });
});
