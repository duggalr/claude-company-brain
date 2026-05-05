import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../storage/db.js';
import { readManifest, type Manifest } from '../init/manifest.js';
import type { Database } from 'better-sqlite3';

export interface FormatDigestInput {
  projectPath: string;
}

interface FactRowRaw {
  entity: string;
  attribute: string;
  value: string;
  confirmed: number;
}

export function formatDigest(input: FormatDigestInput): string {
  const brainDir = join(input.projectPath, '.company-brain');
  if (!existsSync(brainDir)) return '';

  const manifest = readManifest(input.projectPath);
  if (!manifest) return '';

  const sqlitePath = join(brainDir, 'facts.sqlite');
  if (!existsSync(sqlitePath)) return '';

  let db: Database;
  try {
    db = openDb(sqlitePath);
  } catch {
    return '';
  }

  const rows = db
    .prepare(`SELECT entity, attribute, value, confirmed FROM facts WHERE valid_to IS NULL ORDER BY entity, attribute`)
    .all() as FactRowRaw[];

  const lines: string[] = [];
  lines.push(`## Company Brain — ${manifest.project}`);
  lines.push('');
  lines.push(`Project root: ${input.projectPath}`);

  if (manifest.repos.length > 0) {
    const slugs = manifest.repos.map((r) => r.slug).join(', ');
    lines.push(`Repos (${manifest.repos.length}): ${slugs}`);
  }

  const connectorLines = renderConnectorsForDigest(manifest);
  if (connectorLines.length > 0) {
    lines.push('Connectors:');
    lines.push(...connectorLines);
  }

  lines.push('');

  if (rows.length === 0) {
    lines.push('Facts: none yet.');
  } else {
    const unconfirmed = rows.filter((r) => r.confirmed === 0).length;
    lines.push(`Facts (${rows.length}, ${unconfirmed} unconfirmed):`);
    for (const r of rows) {
      lines.push(`- ${r.entity}.${r.attribute} = ${r.value}`);
    }
  }
  lines.push('');

  return lines.join('\n');
}

function renderConnectorsForDigest(manifest: Manifest): string[] {
  const lines: string[] = [];
  const connectors = manifest.connectors ?? {};

  const sentry = connectors.sentry as Record<string, unknown> | undefined;
  if (sentry) {
    const project = typeof sentry.project === 'string' ? sentry.project : null;
    if (project) {
      lines.push(`- sentry: project=${project} (use the @sentry MCP, scope queries to this project)`);
    } else {
      lines.push(`- sentry: detected (project slug not configured — edit .company-brain/manifest.yaml)`);
    }
  }

  const supabase = connectors.supabase as Record<string, unknown> | undefined;
  if (supabase) {
    const ref = typeof supabase.project_ref === 'string' ? supabase.project_ref : null;
    if (ref) {
      lines.push(`- supabase: project_ref=${ref} (use the @supabase MCP, scope queries to this project)`);
    } else {
      lines.push(`- supabase: detected (project_ref not configured — edit .company-brain/manifest.yaml)`);
    }
  }

  return lines;
}
