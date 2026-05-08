import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from '../storage/db.js';
import { readManifest, type Manifest } from '../init/manifest.js';
import { readDashboardCache, formatRelativeAge, type DashboardCache } from '../dashboard/cache.js';
import type { Database } from '../storage/db.js';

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
    .all() as unknown as FactRowRaw[];

  const cache = readDashboardCache(input.projectPath);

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

  const dashLines = renderDashboardForDigest(cache);
  if (dashLines.length > 0) {
    lines.push('');
    lines.push(...dashLines);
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

  const ga4 = connectors.ga4 as Record<string, unknown> | undefined;
  if (ga4) {
    const propertyId = typeof ga4.property_id === 'string' ? ga4.property_id : null;
    const serviceAccountPath = typeof ga4.service_account_path === 'string' ? ga4.service_account_path : null;
    const mcpName = typeof ga4.mcp_name === 'string' ? ga4.mcp_name : 'ga4-analytics';
    if (propertyId && serviceAccountPath) {
      lines.push(`- ga4: property_id=${propertyId} (use the @${mcpName} MCP)`);
    } else {
      lines.push(`- ga4: detected — please add connectors.ga4.property_id and connectors.ga4.service_account_path to .company-brain/manifest.yaml`);
    }
  }

  const github = connectors.github as Record<string, unknown> | undefined;
  if (github && github.auto_detected === true) {
    const mcpName = typeof github.mcp_name === 'string' ? github.mcp_name : 'github';
    lines.push(`- github: detected (use the @${mcpName} MCP for live repo / issue / PR queries)`);
  }

  const posthog = connectors.posthog as Record<string, unknown> | undefined;
  if (posthog) {
    const projectId = typeof posthog.project_id === 'string' ? posthog.project_id : null;
    const mcpName = typeof posthog.mcp_name === 'string' ? posthog.mcp_name : 'posthog';
    if (projectId) {
      lines.push(`- posthog: project_id=${projectId} (use the @${mcpName} MCP)`);
    } else {
      lines.push(`- posthog: detected (use the @${mcpName} MCP)`);
    }
  }

  const sentry = connectors.sentry as Record<string, unknown> | undefined;
  if (sentry) {
    const project = typeof sentry.project === 'string' ? sentry.project : null;
    const mcpName = typeof sentry.mcp_name === 'string' ? sentry.mcp_name : 'sentry';
    if (project) {
      lines.push(`- sentry: project=${project} (use the @${mcpName} MCP, scope queries to this project)`);
    } else {
      lines.push(`- sentry: detected (project slug not configured — edit .company-brain/manifest.yaml)`);
    }
  }

  const supabase = connectors.supabase as Record<string, unknown> | undefined;
  if (supabase) {
    const ref = typeof supabase.project_ref === 'string' ? supabase.project_ref : null;
    const mcpName = typeof supabase.mcp_name === 'string' ? supabase.mcp_name : 'supabase';
    if (ref) {
      lines.push(`- supabase: project_ref=${ref} (use the @${mcpName} MCP, scope queries to this project)`);
    } else {
      lines.push(`- supabase: detected (project_ref not configured — edit .company-brain/manifest.yaml)`);
    }
  }

  return lines;
}

/**
 * Render the "Today's numbers" section directly from the cache.
 * Layout only — does not interpret query data; just emits the digest_line
 * strings that /company-brain:dashboard --refresh wrote into the cache.
 */
function renderDashboardForDigest(cache: DashboardCache | null): string[] {
  if (!cache) return [];
  if (!cache.queries || cache.queries.length === 0) return [];

  const age = formatRelativeAge(cache.refreshed_at);
  const lines: string[] = [];
  lines.push(`### Today's numbers (cached, refreshed ${age})`);
  lines.push('');

  for (const q of cache.queries) {
    if (q.status === 'ok' && q.digest_line) {
      lines.push(q.digest_line);
    } else if (q.status === 'error') {
      lines.push(`⚠ ${q.id}: refresh failed (${q.error ?? 'unknown'})`);
    } else if (q.status === 'skipped') {
      lines.push(`○ ${q.id}: skipped (${q.error ?? 'connector not wired'})`);
    }
  }

  lines.push('');
  lines.push('Run `/company-brain:dashboard --refresh` to update.');
  return lines;
}
