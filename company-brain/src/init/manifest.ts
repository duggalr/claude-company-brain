import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { scanForRepos } from './scan-repos.js';

export interface ManifestRepo {
  path: string;
  slug: string;
}

/**
 * Free-form per-connector config. Each connector defines its own keys.
 * Conventions:
 *  - `auto_detected: true` if init found a signal that the connector is wired.
 *  - Connector-specific scope keys (Sentry: `project`, Supabase: `project_ref`, etc.).
 */
export type ConnectorConfig = Record<string, unknown>;

export interface Manifest {
  project: string;
  repos: ManifestRepo[];
  connectors?: Record<string, ConnectorConfig>;
}

interface RawManifest {
  project: string;
  repos?: Array<{ path: string; slug?: string }>;
  connectors?: Record<string, ConnectorConfig>;
}

const MANIFEST_FILENAME = 'manifest.yaml';

function manifestPath(rootPath: string): string {
  return join(rootPath, '.company-brain', MANIFEST_FILENAME);
}

export function readManifest(rootPath: string): Manifest | null {
  const path = manifestPath(rootPath);
  if (!existsSync(path)) return null;
  const text = readFileSync(path, 'utf8');
  const raw = parseYaml(text) as RawManifest;
  const projectSlug = raw.project;
  const repos: ManifestRepo[] = (raw.repos ?? []).map((r) => ({
    path: r.path,
    slug: r.slug ?? defaultSlug(r.path, projectSlug),
  }));
  return {
    project: projectSlug,
    repos,
    ...(raw.connectors ? { connectors: raw.connectors } : {}),
  };
}

export function writeManifest(rootPath: string, manifest: Manifest): void {
  const brainDir = join(rootPath, '.company-brain');
  if (!existsSync(brainDir)) mkdirSync(brainDir, { recursive: true });
  const out: RawManifest = {
    project: manifest.project,
    repos: manifest.repos.map((r) => ({ path: r.path, slug: r.slug })),
  };
  if (manifest.connectors) out.connectors = manifest.connectors;
  const text = stringifyYaml(out);
  writeFileSync(manifestPath(rootPath), text, 'utf8');
}

/**
 * Read the manifest if it exists; otherwise scan for repos and write a default
 * manifest based on what was found. Always returns a Manifest.
 *
 * NOTE: ensureManifest does NOT auto-populate connectors. That happens later
 * (during runInit) once the connector-detection scan has run.
 */
export function ensureManifest(rootPath: string): Manifest {
  const existing = readManifest(rootPath);
  if (existing) return existing;

  const project = basename(rootPath);
  const scan = scanForRepos(rootPath);

  let repos: ManifestRepo[];
  if (scan.rootIsRepo) {
    repos = [{ path: '.', slug: project }];
  } else {
    repos = scan.subdirs.map((name) => ({ path: name, slug: name }));
  }

  const manifest: Manifest = { project, repos };
  writeManifest(rootPath, manifest);
  return manifest;
}

function defaultSlug(path: string, projectSlug: string): string {
  if (path === '.') return projectSlug;
  return basename(path);
}
