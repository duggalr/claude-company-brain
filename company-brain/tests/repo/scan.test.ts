import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readGitRemote } from '../../src/repo/scan.js';

describe('readGitRemote', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-scan-'));
    mkdirSync(join(tmp, '.git'), { recursive: true });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('parses an HTTPS GitHub remote', () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[core]\n\trepositoryformatversion = 0\n[remote "origin"]\n\turl = https://github.com/duggalr2/joygram.git\n`
    );
    expect(readGitRemote(tmp)).toBe('duggalr2/joygram');
  });

  it('parses an SSH GitHub remote', () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = git@github.com:duggalr2/joygram.git\n`
    );
    expect(readGitRemote(tmp)).toBe('duggalr2/joygram');
  });

  it('handles HTTPS remote without .git suffix', () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://github.com/duggalr2/joygram\n`
    );
    expect(readGitRemote(tmp)).toBe('duggalr2/joygram');
  });

  it('returns null when there is no .git/config', () => {
    rmSync(join(tmp, '.git'), { recursive: true });
    expect(readGitRemote(tmp)).toBeNull();
  });

  it('returns null when there is no origin remote', () => {
    writeFileSync(join(tmp, '.git/config'), `[core]\n\trepositoryformatversion = 0\n`);
    expect(readGitRemote(tmp)).toBeNull();
  });

  it('returns null for non-GitHub remotes', () => {
    writeFileSync(
      join(tmp, '.git/config'),
      `[remote "origin"]\n\turl = https://gitlab.com/user/proj.git\n`
    );
    expect(readGitRemote(tmp)).toBeNull();
  });
});
