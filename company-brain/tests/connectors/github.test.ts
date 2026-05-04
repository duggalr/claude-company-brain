import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitHubConnector } from '../../src/connectors/github.js';

describe('GitHubConnector', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-gh-'));
    mkdirSync(join(tmp, '.git'), { recursive: true });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('describe() returns metadata', () => {
    const c = new GitHubConnector();
    const d = c.describe();
    expect(d.name).toBe('github');
    expect(d.authType).toBe('auto-detect');
  });

  it('init() returns the detected repo as config', async () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr2/joygram.git\n`
    );
    const c = new GitHubConnector();
    const config = await c.init({ path: tmp, slug: 'joygram' });
    expect(config).toEqual({ repo: 'duggalr2/joygram' });
  });

  it('init() returns empty config when no GitHub remote', async () => {
    const c = new GitHubConnector();
    const config = await c.init({ path: tmp, slug: 'joygram' });
    expect(config).toEqual({});
  });

  it('pull() yields a repo_remote fact when configured', async () => {
    const c = new GitHubConnector();
    const result = await c.pull({ repo: 'duggalr2/joygram' }, { path: tmp, slug: 'joygram' }, null);
    expect(result.facts).toHaveLength(1);
    expect(result.facts[0]).toMatchObject({
      entity: 'joygram',
      attribute: 'repo_remote',
      value: 'duggalr2/joygram',
      confidence: 'EXTRACTED',
      source: 'github_connector',
    });
  });

  it('pull() yields no facts when no repo configured', async () => {
    const c = new GitHubConnector();
    const result = await c.pull({}, { path: tmp, slug: 'joygram' }, null);
    expect(result.facts).toEqual([]);
  });
});
