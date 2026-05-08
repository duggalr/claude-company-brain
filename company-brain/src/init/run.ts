import { mkdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import type { Database } from '../storage/db.js';
import { openDb } from '../storage/db.js';
import { insertFact, getCurrentFact } from '../storage/facts.js';
import { ConnectorRegistry } from '../connectors/registry.js';
import { GitHubConnector } from '../connectors/github.js';
import type { Connector, FactProposal, ProjectContext, RepoContext } from '../connectors/interface.js';
import { ensureManifest, writeManifest, type Manifest } from './manifest.js';
import {
  detectSentryFromEnv,
  detectSupabaseFromEnv,
  extractSupabaseProjectRef,
  detectPosthogFromEnv,
  detectGithubFromEnv,
  detectGa4FromEnv,
  extractGa4PropertyId,
  extractGa4ServiceAccountPath,
} from './detect-env.js';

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

  let manifest = ensureManifest(rootPath);
  manifest = mergeDetectedConnectors(rootPath, manifest);
  writeManifest(rootPath, manifest);

  const ctx = buildProjectContext(rootPath, manifest);

  const db = openDb(join(brainDir, 'facts.sqlite'));

  const registry = buildRegistry();
  const proposals = await runConnectors(registry, ctx);

  const integrationsFact = buildActiveIntegrationsFact(manifest);
  if (integrationsFact) proposals.push(integrationsFact);

  for (const p of proposals) {
    upsertProposal(db, p);
  }

  const summary = formatSummary(ctx, manifest, proposals);
  return { summary, factCount: proposals.length, manifest };
}

/**
 * Run env-file detection across all repo paths and merge detected connectors
 * into the manifest. Detection only ADDS — never overwrites existing connector
 * config the user has already filled in. So if the user already set
 * `connectors.sentry.project`, this preserves it.
 */
function mergeDetectedConnectors(rootPath: string, manifest: Manifest): Manifest {
  const repoPaths = manifest.repos.map((r) =>
    isAbsolute(r.path) ? r.path : resolve(rootPath, r.path)
  );

  const next: Manifest = { ...manifest, connectors: { ...(manifest.connectors ?? {}) } };

  if (detectSentryFromEnv(repoPaths)) {
    const existing = next.connectors!.sentry ?? {};
    next.connectors!.sentry = { auto_detected: true, ...existing };
  }

  if (detectSupabaseFromEnv(repoPaths)) {
    const existing = (next.connectors!.supabase ?? {}) as Record<string, unknown>;
    const detected: Record<string, unknown> = { auto_detected: true };
    const ref = extractSupabaseProjectRef(repoPaths);
    if (ref) detected.project_ref = ref;
    next.connectors!.supabase = { ...detected, ...existing };
  }

  if (detectPosthogFromEnv(repoPaths)) {
    const existing = (next.connectors!.posthog ?? {}) as Record<string, unknown>;
    next.connectors!.posthog = { auto_detected: true, ...existing };
  }

  if (detectGithubFromEnv(repoPaths)) {
    const existing = (next.connectors!.github ?? {}) as Record<string, unknown>;
    next.connectors!.github = { auto_detected: true, ...existing };
  }

  if (detectGa4FromEnv(repoPaths)) {
    const existing = (next.connectors!.ga4 ?? {}) as Record<string, unknown>;
    const detected: Record<string, unknown> = { auto_detected: true };
    const propertyId = extractGa4PropertyId(repoPaths);
    if (propertyId) detected.property_id = propertyId;
    const serviceAccountPath = extractGa4ServiceAccountPath(repoPaths);
    if (serviceAccountPath) detected.service_account_path = serviceAccountPath;
    next.connectors!.ga4 = { ...detected, ...existing };
  }

  // Drop empty connectors block to keep manifest tidy
  if (Object.keys(next.connectors!).length === 0) delete next.connectors;
  return next;
}

/**
 * Emit an `active_integrations` fact for the project entity if any connector
 * is *fully configured* (auto_detected alone is not enough — the user must
 * have provided the scoping info, e.g. project slug for Sentry).
 */
function buildActiveIntegrationsFact(manifest: Manifest): FactProposal | null {
  const integrations: string[] = [];
  const connectors = manifest.connectors ?? {};
  if (isGa4Configured(connectors.ga4)) integrations.push('ga4');
  if (isGithubConfigured(connectors.github)) integrations.push('github');
  if (isPosthogConfigured(connectors.posthog)) integrations.push('posthog');
  if (isSentryConfigured(connectors.sentry)) integrations.push('sentry');
  if (isSupabaseConfigured(connectors.supabase)) integrations.push('supabase');

  if (integrations.length === 0) return null;
  integrations.sort();
  return {
    entity: manifest.project,
    attribute: 'active_integrations',
    value: integrations.join(','),
    confidence: 'EXTRACTED',
    source: 'init_orchestrator',
  };
}

function isSentryConfigured(cfg: unknown): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  const project = (cfg as Record<string, unknown>).project;
  return typeof project === 'string' && project.length > 0;
}

function isSupabaseConfigured(cfg: unknown): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  const ref = (cfg as Record<string, unknown>).project_ref;
  return typeof ref === 'string' && ref.length > 0;
}

function isPosthogConfigured(cfg: unknown): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  const c = cfg as Record<string, unknown>;
  return c.auto_detected === true || (typeof c.project_id === 'string' && c.project_id.length > 0);
}

function isGithubConfigured(cfg: unknown): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  return (cfg as Record<string, unknown>).auto_detected === true;
}

function isGa4Configured(cfg: unknown): boolean {
  if (!cfg || typeof cfg !== 'object') return false;
  const c = cfg as Record<string, unknown>;
  return (
    typeof c.property_id === 'string' && c.property_id.length > 0 &&
    typeof c.service_account_path === 'string' && c.service_account_path.length > 0
  );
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

  const connectorLines = renderConnectorLines(manifest);
  if (connectorLines.length > 0) {
    lines.push('Connectors detected:');
    lines.push(...connectorLines);
    lines.push('');
  }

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

function renderConnectorLines(manifest: Manifest): string[] {
  const lines: string[] = [];
  const connectors = manifest.connectors ?? {};

  const ga4 = connectors.ga4 as Record<string, unknown> | undefined;
  if (ga4) {
    const propertyId = typeof ga4.property_id === 'string' ? ga4.property_id : null;
    const serviceAccountPath = typeof ga4.service_account_path === 'string' ? ga4.service_account_path : null;
    if (propertyId && serviceAccountPath) {
      lines.push(`- ga4: property_id=\`${propertyId}\` (use the @ga4-analytics MCP)`);
    } else {
      lines.push(`- ga4: detected — please add connectors.ga4.property_id and connectors.ga4.service_account_path to \`.company-brain/manifest.yaml\``);
    }
  }

  const github = connectors.github as Record<string, unknown> | undefined;
  if (github && github.auto_detected === true) {
    lines.push(`- github: detected (use the @github MCP for live repo / issue / PR queries)`);
  }

  const posthog = connectors.posthog as Record<string, unknown> | undefined;
  if (posthog) {
    const projectId = typeof posthog.project_id === 'string' ? posthog.project_id : null;
    if (projectId) {
      lines.push(`- posthog: project_id=\`${projectId}\` (use the @posthog MCP)`);
    } else {
      lines.push(`- posthog: detected (use the @posthog MCP)`);
    }
  }

  const sentry = connectors.sentry as Record<string, unknown> | undefined;
  if (sentry) {
    const project = typeof sentry.project === 'string' ? sentry.project : null;
    if (project) {
      lines.push(`- sentry: project=\`${project}\` (use the @sentry MCP)`);
    } else {
      lines.push(`- sentry: detected — please add \`connectors.sentry.project\` (your Sentry project slug) to \`.company-brain/manifest.yaml\``);
    }
  }

  const supabase = connectors.supabase as Record<string, unknown> | undefined;
  if (supabase) {
    const ref = typeof supabase.project_ref === 'string' ? supabase.project_ref : null;
    if (ref) {
      lines.push(`- supabase: project_ref=\`${ref}\` (use the @supabase MCP)`);
    } else {
      lines.push(`- supabase: detected — please add \`connectors.supabase.project_ref\` to \`.company-brain/manifest.yaml\``);
    }
  }

  return lines;
}
