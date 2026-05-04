import { mkdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type { Database } from 'better-sqlite3';
import { openDb } from '../storage/db.js';
import { insertFact, getCurrentFact } from '../storage/facts.js';
import { ConnectorRegistry } from '../connectors/registry.js';
import { GitHubConnector } from '../connectors/github.js';
import type { Connector, FactProposal, ProjectContext, RepoContext } from '../connectors/interface.js';
import { ensureManifest, type Manifest } from './manifest.js';

export interface RunInitInput {
  projectPath: string;
}

export interface RunInitResult {
  summary: string;
  factCount: number;
  manifest: Manifest;
}

export async function runInit(input: RunInitInput): Promise<RunInitResult> {
  const rootPath = resolve(input.projectPath);

  const brainDir = join(rootPath, '.company-brain');
  mkdirSync(brainDir, { recursive: true });

  const manifest = ensureManifest(rootPath);
  const ctx = buildProjectContext(rootPath, manifest);

  const db = openDb(join(brainDir, 'facts.sqlite'));

  const registry = buildRegistry();
  const proposals = await runConnectors(registry, ctx);

  for (const p of proposals) {
    upsertProposal(db, p);
  }

  const summary = formatSummary(ctx, manifest, proposals);
  return { summary, factCount: proposals.length, manifest };
}

function buildProjectContext(rootPath: string, manifest: Manifest): ProjectContext {
  const repos: RepoContext[] = manifest.repos.map((r) => ({
    path: isAbsolute(r.path) ? r.path : resolve(rootPath, r.path),
    slug: r.slug,
  }));
  return {
    rootPath,
    projectSlug: manifest.project,
    repos,
  };
}

function buildRegistry(): ConnectorRegistry {
  const r = new ConnectorRegistry();
  r.register(new GitHubConnector());
  return r;
}

async function runConnectors(registry: ConnectorRegistry, ctx: ProjectContext): Promise<FactProposal[]> {
  const all: FactProposal[] = [];
  for (const c of registry.list()) {
    const config = await c.init(ctx);
    const result = await c.pull(config, ctx, null);
    all.push(...result.facts);
  }
  return all;
}

/**
 * Idempotent upsert: if a current fact already exists for the (entity, attribute)
 * pair, leave it alone. (Phase 3 will queue contradictions; Phase 1.5 ignores them.)
 * If no current fact exists, insert.
 */
function upsertProposal(db: Database, p: FactProposal): void {
  const current = getCurrentFact(db, p.entity, p.attribute);
  if (current) return;
  insertFact(db, {
    entity: p.entity,
    attribute: p.attribute,
    value: p.value,
    source: p.source,
    confidence: p.confidence,
    evidence: p.evidence,
  });
}

function formatSummary(ctx: ProjectContext, manifest: Manifest, proposals: FactProposal[]): string {
  const lines: string[] = [];
  lines.push(`# Company Brain — ${ctx.projectSlug}`);
  lines.push('');

  if (manifest.repos.length === 0) {
    lines.push('No repos configured. The brain is initialized but has nothing to scan yet.');
    lines.push('Edit `.company-brain/manifest.yaml` to add repo entries, then run init again.');
    lines.push('');
    return lines.join('\n');
  }

  lines.push(`Project root: \`${ctx.rootPath}\``);
  lines.push('');
  lines.push('Repos in this brain:');
  for (const r of manifest.repos) {
    lines.push(`- \`${r.slug}\` (\`${r.path}\`)`);
  }
  lines.push('');

  if (proposals.length === 0) {
    lines.push('No facts detected from configured repos.');
    lines.push('');
    return lines.join('\n');
  }

  lines.push('Detected facts (each is **unconfirmed** — run `/review` in Phase 3 to confirm):');
  lines.push('');

  const byEntity = new Map<string, FactProposal[]>();
  for (const p of proposals) {
    const list = byEntity.get(p.entity) ?? [];
    list.push(p);
    byEntity.set(p.entity, list);
  }
  for (const [entity, facts] of byEntity) {
    lines.push(`### \`${entity}\``);
    lines.push('');
    lines.push('| Attribute | Value | Source | Confidence |');
    lines.push('|---|---|---|---|');
    for (const f of facts) {
      lines.push(`| \`${f.attribute}\` | ${f.value} | ${f.source} | ${f.confidence} |`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
