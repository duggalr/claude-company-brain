import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanForRepos } from '../../src/init/scan-repos.js';

describe('scanForRepos', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-scan-repos-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns rootIsRepo=true and no subdirs when root has .git/', () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(join(tmp, '.git/config'), '');
    expect(scanForRepos(tmp)).toEqual({ rootIsRepo: true, subdirs: [] });
  });

  it('returns rootIsRepo=false and subdir names when root has no .git but children do', () => {
    mkdirSync(join(tmp, 'frontend/.git'), { recursive: true });
    writeFileSync(join(tmp, 'frontend/.git/config'), '');
    mkdirSync(join(tmp, 'backend/.git'), { recursive: true });
    writeFileSync(join(tmp, 'backend/.git/config'), '');
    mkdirSync(join(tmp, 'docs')); // no .git, should be skipped
    const result = scanForRepos(tmp);
    expect(result.rootIsRepo).toBe(false);
    expect(result.subdirs.sort()).toEqual(['backend', 'frontend']);
  });

  it('does NOT scan subdirs when root is a repo', () => {
    mkdirSync(join(tmp, '.git'));
    writeFileSync(join(tmp, '.git/config'), '');
    mkdirSync(join(tmp, 'frontend/.git'), { recursive: true });
    writeFileSync(join(tmp, 'frontend/.git/config'), '');
    expect(scanForRepos(tmp)).toEqual({ rootIsRepo: true, subdirs: [] });
  });

  it('returns empty when neither root nor any subdir has .git/', () => {
    mkdirSync(join(tmp, 'docs'));
    expect(scanForRepos(tmp)).toEqual({ rootIsRepo: false, subdirs: [] });
  });

  it('does not recurse into deeper levels', () => {
    mkdirSync(join(tmp, 'services/api/.git'), { recursive: true });
    writeFileSync(join(tmp, 'services/api/.git/config'), '');
    expect(scanForRepos(tmp)).toEqual({ rootIsRepo: false, subdirs: [] });
  });
});
