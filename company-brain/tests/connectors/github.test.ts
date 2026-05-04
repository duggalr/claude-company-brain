import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitHubConnector } from '../../src/connectors/github.js';
import type { ProjectContext } from '../../src/connectors/interface.js';

function makeRepo(parent: string, name: string, remoteUrl: string): string {
  const repoPath = join(parent, name);
  mkdirSync(join(repoPath, '.git'), { recursive: true });
  writeFileSync(join(repoPath, '.git/config'), `[remote "origin"]\n\turl = ${remoteUrl}\n`);
  return repoPath;
}

describe('GitHubConnector', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-gh-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('describe() returns metadata', () => {
    const c = new GitHubConnector();
    expect(c.describe()).toEqual({
      name: 'github',
      authType: 'auto-detect',
      scopeQuestion: null,
    });
  });

  it('init() returns empty config (Phase 1.5)', async () => {
    const c = new GitHubConnector();
    const ctx: ProjectContext = { rootPath: tmp, projectSlug: 'p', repos: [] };
    expect(await c.init(ctx)).toEqual({});
  });

  it('pull() emits one fact per repo with sub-entity names (multi-repo case)', async () => {
    const fePath = makeRepo(tmp, 'frontend', 'https://github.com/duggalr2/joygram-frontend.git');
    const bePath = makeRepo(tmp, 'backend', 'git@github.com:duggalr2/joygram-backend.git');
    const c = new GitHubConnector();
    const ctx: ProjectContext = {
      rootPath: tmp,
      projectSlug: 'joygram',
      repos: [
        { path: fePath, slug: 'frontend' },
        { path: bePath, slug: 'backend' },
      ],
    };
    const result = await c.pull({}, ctx, null);
    expect(result.facts).toHaveLength(2);
    const byEntity = Object.fromEntries(result.facts.map((f) => [f.entity, f.value]));
    expect(byEntity['joygram.frontend']).toBe('duggalr2/joygram-frontend');
    expect(byEntity['joygram.backend']).toBe('duggalr2/joygram-backend');
    for (const fact of result.facts) {
      expect(fact.attribute).toBe('repo_remote');
      expect(fact.confidence).toBe('EXTRACTED');
      expect(fact.source).toBe('github_connector');
    }
  });

  it('pull() uses project slug (no sub-entity) when repo is the project root itself', async () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(join(tmp, '.git/config'), `[remote "origin"]\n\turl = https://github.com/duggalr2/solo.git\n`);
    const c = new GitHubConnector();
    const ctx: ProjectContext = {
      rootPath: tmp,
      projectSlug: 'solo',
      repos: [{ path: tmp, slug: 'solo' }],
    };
    const result = await c.pull({}, ctx, null);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0].entity).toBe('solo');
    expect(result.facts[0].value).toBe('duggalr2/solo');
  });

  it('pull() skips repos without a GitHub remote and does not error', async () => {
    const noRemotePath = join(tmp, 'no-remote');
    mkdirSync(join(noRemotePath, '.git'), { recursive: true });
    writeFileSync(join(noRemotePath, '.git/config'), '');
    const fePath = makeRepo(tmp, 'frontend', 'https://github.com/duggalr2/joygram-frontend.git');
    const c = new GitHubConnector();
    const ctx: ProjectContext = {
      rootPath: tmp,
      projectSlug: 'joygram',
      repos: [
        { path: noRemotePath, slug: 'no-remote' },
        { path: fePath, slug: 'frontend' },
      ],
    };
    const result = await c.pull({}, ctx, null);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0].entity).toBe('joygram.frontend');
  });

  it('pull() returns no facts when no repos are configured', async () => {
    const c = new GitHubConnector();
    const ctx: ProjectContext = { rootPath: tmp, projectSlug: 'empty', repos: [] };
    const result = await c.pull({}, ctx, null);
    expect(result.facts).toEqual([]);
  });
});
