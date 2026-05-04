import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { readManifest, writeManifest, ensureManifest, type Manifest } from '../../src/init/manifest.js';

describe('manifest', () => {
  let tmp: string;
  let brainDir: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-manifest-'));
    brainDir = join(tmp, '.company-brain');
    mkdirSync(brainDir);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  describe('readManifest', () => {
    it('returns null when manifest does not exist', () => {
      expect(readManifest(tmp)).toBeNull();
    });

    it('parses an existing manifest', () => {
      writeFileSync(
        join(brainDir, 'manifest.yaml'),
        `project: joygram\nrepos:\n  - path: frontend\n    slug: fe\n  - path: backend\n    slug: be\n`
      );
      const m = readManifest(tmp);
      expect(m).toEqual({
        project: 'joygram',
        repos: [
          { path: 'frontend', slug: 'fe' },
          { path: 'backend', slug: 'be' },
        ],
      });
    });

    it('defaults a missing slug to basename of path', () => {
      writeFileSync(
        join(brainDir, 'manifest.yaml'),
        `project: joygram\nrepos:\n  - path: frontend\n  - path: backend\n`
      );
      const m = readManifest(tmp);
      expect(m?.repos[0].slug).toBe('frontend');
      expect(m?.repos[1].slug).toBe('backend');
    });

    it('defaults slug to project slug when path is "."', () => {
      writeFileSync(
        join(brainDir, 'manifest.yaml'),
        `project: solo\nrepos:\n  - path: "."\n`
      );
      const m = readManifest(tmp);
      expect(m?.repos[0].slug).toBe('solo');
    });
  });

  describe('writeManifest', () => {
    it('writes a YAML manifest readable by readManifest', () => {
      const m: Manifest = {
        project: 'joygram',
        repos: [
          { path: 'frontend', slug: 'frontend' },
          { path: 'backend', slug: 'backend' },
        ],
      };
      writeManifest(tmp, m);
      expect(existsSync(join(brainDir, 'manifest.yaml'))).toBe(true);
      expect(readManifest(tmp)).toEqual(m);
    });
  });

  describe('ensureManifest', () => {
    it('returns the existing manifest if one is present (does not overwrite)', () => {
      const existing: Manifest = {
        project: 'preset',
        repos: [{ path: 'a', slug: 'a' }],
      };
      writeManifest(tmp, existing);
      const result = ensureManifest(tmp);
      expect(result).toEqual(existing);
    });

    it('creates a single-repo manifest when root has .git/', () => {
      mkdirSync(join(tmp, '.git'));
      writeFileSync(join(tmp, '.git/config'), '');
      const result = ensureManifest(tmp);
      expect(result.project).toBe(basename(tmp));
      expect(result.repos).toEqual([{ path: '.', slug: basename(tmp) }]);
    });

    it('creates a multi-repo manifest when subdirs have .git/', () => {
      mkdirSync(join(tmp, 'frontend/.git'), { recursive: true });
      writeFileSync(join(tmp, 'frontend/.git/config'), '');
      mkdirSync(join(tmp, 'backend/.git'), { recursive: true });
      writeFileSync(join(tmp, 'backend/.git/config'), '');
      const result = ensureManifest(tmp);
      expect(result.project).toBe(basename(tmp));
      const slugs = result.repos.map((r) => r.slug).sort();
      expect(slugs).toEqual(['backend', 'frontend']);
      const paths = result.repos.map((r) => r.path).sort();
      expect(paths).toEqual(['backend', 'frontend']);
    });

    it('creates an empty-repos manifest when no git is found anywhere', () => {
      const result = ensureManifest(tmp);
      expect(result.project).toBe(basename(tmp));
      expect(result.repos).toEqual([]);
    });
  });

  describe('manifest: connectors block', () => {
    it('parses an existing manifest with a connectors block', () => {
      writeFileSync(
        join(brainDir, 'manifest.yaml'),
        `project: joygram
repos:
  - path: frontend
    slug: frontend
connectors:
  sentry:
    auto_detected: true
    project: ai-birthday-frontend
`
      );
      const m = readManifest(tmp);
      expect(m?.connectors?.sentry).toEqual({
        auto_detected: true,
        project: 'ai-birthday-frontend',
      });
    });

    it('omits connectors block when absent (manifest still valid)', () => {
      writeFileSync(
        join(brainDir, 'manifest.yaml'),
        `project: solo\nrepos: []\n`
      );
      const m = readManifest(tmp);
      expect(m?.connectors).toBeUndefined();
    });

    it('writeManifest round-trips a connectors block faithfully', () => {
      const m: Manifest = {
        project: 'joygram',
        repos: [{ path: 'frontend', slug: 'frontend' }],
        connectors: {
          sentry: { auto_detected: true, project: 'ai-birthday-frontend' },
        },
      };
      writeManifest(tmp, m);
      expect(readManifest(tmp)).toEqual(m);
    });

    it('writeManifest with no connectors does not emit an empty key', () => {
      const m: Manifest = {
        project: 'solo',
        repos: [],
      };
      writeManifest(tmp, m);
      const text = readFileSync(join(brainDir, 'manifest.yaml'), 'utf8');
      expect(text).not.toContain('connectors');
    });
  });
});
