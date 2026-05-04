import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../storage/db.js';
import { readManifest } from '../init/manifest.js';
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
