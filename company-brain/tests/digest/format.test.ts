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
