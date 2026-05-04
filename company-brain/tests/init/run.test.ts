import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { runInit } from '../../src/init/run.js';
import { openDb } from '../../src/storage/db.js';
import { listFacts } from '../../src/storage/facts.js';

describe('runInit', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-init-'));
    mkdirSync(join(tmp, '.git'), { recursive: true });
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr2/joygram.git\n`
    );
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('creates .company-brain/ with a populated facts.sqlite', async () => {
    const result = await runInit({ projectPath: tmp });

    expect(existsSync(join(tmp, '.company-brain'))).toBe(true);
    expect(existsSync(join(tmp, '.company-brain/facts.sqlite'))).toBe(true);

    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const facts = listFacts(db, basename(tmp));
    const repoFact = facts.find((f) => f.attribute === 'repo_remote');
    expect(repoFact?.value).toBe('duggalr2/joygram');
    expect(repoFact?.confirmed).toBe(false);

    expect(result.summary).toContain('repo_remote');
    expect(result.summary).toContain('duggalr2/joygram');
    expect(result.summary).toContain('unconfirmed');
  });

  it('returns a summary even when no facts are detected', async () => {
    rmSync(join(tmp, '.git'), { recursive: true });
    const result = await runInit({ projectPath: tmp });
    expect(result.summary).toContain('No facts detected');
  });

  it('is idempotent — running twice does not duplicate facts', async () => {
    await runInit({ projectPath: tmp });
    await runInit({ projectPath: tmp });

    const db = openDb(join(tmp, '.company-brain/facts.sqlite'));
    const facts = listFacts(db, basename(tmp));
    const repoFacts = facts.filter((f) => f.attribute === 'repo_remote');
    expect(repoFacts).toHaveLength(1);
  });
});
