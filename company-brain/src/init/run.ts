import { mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { openDb } from '../storage/db.js';
import { insertFact, getCurrentFact, type FactRow } from '../storage/facts.js';
import { ConnectorRegistry } from '../connectors/registry.js';
import { GitHubConnector } from '../connectors/github.js';
import type { Connector, FactProposal, RepoContext } from '../connectors/interface.js';

export interface RunInitInput {
  projectPath: string;
}

export interface RunInitResult {
  summary: string;
  factCount: number;
}

export async function runInit(input: RunInitInput): Promise<RunInitResult> {
  const ctx: RepoContext = {
    path: input.projectPath,
    slug: basename(input.projectPath),
  };

  const brainDir = join(input.projectPath, '.company-brain');
  mkdirSync(brainDir, { recursive: true });
  const db = openDb(join(brainDir, 'facts.sqlite'));

  const registry = buildRegistry();
  const proposals = await runConnectors(registry, ctx);

  for (const p of proposals) {
    upsertProposal(db, p);
  }

  const summary = formatSummary(ctx, proposals);
  return { summary, factCount: proposals.length };
}

function buildRegistry(): ConnectorRegistry {
  const r = new ConnectorRegistry();
  r.register(new GitHubConnector());
  return r;
}

async function runConnectors(registry: ConnectorRegistry, ctx: RepoContext): Promise<FactProposal[]> {
  const all: FactProposal[] = [];
  for (const c of registry.list()) {
    const config = await c.init(ctx);
    const result = await c.pull(config, ctx, null);
    all.push(...result.facts);
  }
  return all;
}

/**
 * Idempotent upsert: if a current fact with the same value exists, do nothing.
 * If a current fact with a different value exists, leave it (Phase 3 will handle
 * contradictions). If no current fact exists, insert.
 */
function upsertProposal(db: Database, p: FactProposal): void {
  const current = getCurrentFact(db, p.entity, p.attribute);
  if (current && current.value === p.value) return;
  if (current && current.value !== p.value) return; // Phase 3 will queue this; Phase 1 ignores.
  insertFact(db, {
    entity: p.entity,
    attribute: p.attribute,
    value: p.value,
    source: p.source,
    confidence: p.confidence,
    evidence: p.evidence,
  });
}

function formatSummary(ctx: RepoContext, proposals: FactProposal[]): string {
  if (proposals.length === 0) {
    return `# Company Brain — ${ctx.slug}\n\nNo facts detected. Add connectors with /connect or run /company-brain init again after configuring sources.\n`;
  }

  const lines: string[] = [];
  lines.push(`# Company Brain — ${ctx.slug}`);
  lines.push('');
  lines.push('Here is what I think this project is. Each fact is **unconfirmed**.');
  lines.push('Run `/review` (Phase 3) to confirm or correct.');
  lines.push('');
  lines.push('| Attribute | Value | Source | Confidence |');
  lines.push('|---|---|---|---|');
  for (const p of proposals) {
    lines.push(`| \`${p.attribute}\` | ${p.value} | ${p.source} | ${p.confidence} |`);
  }
  lines.push('');
  return lines.join('\n');
}
