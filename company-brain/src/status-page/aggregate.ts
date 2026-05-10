import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { execSync } from 'node:child_process';
import { readManifest, type Manifest } from '../init/manifest.js';
import {
  readDashboardCache,
  formatRelativeAge,
  type DashboardCache,
} from '../dashboard/cache.js';
import { readDashboardConfig, type DashboardConfig } from '../dashboard/config.js';
import { readFixTracker } from '../agents/fix-tracker.js';
import { readGitRemote } from '../repo/scan.js';
import { listAgentDefinitions, readAgentCatalog, type AgentDefinition } from '../agents/definition.js';
import { openDb } from '../storage/db.js';

/* -------------------------------------------------------------------------- */
/* Public types                                                               */
/* -------------------------------------------------------------------------- */

export type ConnectorTag = 'wired' | 'partial' | 'not_configured' | 'roadmap';

export interface ConnectorStatus {
  id: string;
  label: string;
  tag: ConnectorTag;
  scopeNote: string;
  setupDocPath: string | null;
}

export interface DashboardQueryStatus {
  id: string;
  label: string;
  connector: string;
  digestLine: string | null;
  inlineBlock: string | null;
  data: unknown;
  status: 'ok' | 'error' | 'skipped';
  error: string | null;
}

export interface DashboardStatus {
  refreshedAt: string;
  refreshedAge: string;
  queries: DashboardQueryStatus[];
}

export interface InstalledAgentStatus {
  id: string;
  description: string;
  scheduleSummary: string;
  state: 'running' | 'paused' | 'not_loaded' | 'error';
  lastRunAt: string | null;
  lastRunAge: string | null;
}

export interface ProposalSummary {
  filename: string;
  relPath: string;
  mtime: string;
  ageRelative: string;
  preview: string;
  confidence: 'High' | 'Medium' | 'Low' | null;
}

export interface PRHistoryEntry {
  issueId: string;
  prUrl: string;
  prNumber: number;
  status: 'open' | 'merged' | 'closed' | 'draft';
  outcome: null | 'merged' | 'rejected';
  branch: string;
  openedAt: string;
}

export interface FactRow {
  entity: string;
  attribute: string;
  value: string;
  confirmed: boolean;
}

export interface FunnelStep {
  id: string;
  label: string;
  count: number;
  source: string;
}

export interface FunnelStatus {
  label: string;
  windowNote: string;
  refreshedAt: string;
  refreshedAge: string;
  steps: FunnelStep[];
}

export interface AccountRow {
  email: string;
  displayName: string;
  createdAt: string;
  createdAge: string;
  lastSignInAt: string | null;
  lastSignInAge: string | null;
  totalCards: number;
  cards24h: number;
  lastCardAt: string | null;
  isFounder: boolean;
}

export interface AccountsStatus {
  label: string;
  refreshedAt: string;
  refreshedAge: string;
  founderEmails: string[];
  accounts: AccountRow[];
  publicCount: number;
  founderCount: number;
}

export interface StatusData {
  project: {
    slug: string;
    rootPath: string;
    repos: { slug: string; remote: string | null }[];
    generatedAt: string;
  };
  connectors: ConnectorStatus[];
  funnel: FunnelStatus | null;
  accounts: AccountsStatus | null;
  dashboard: DashboardStatus | null;
  agents: {
    installed: InstalledAgentStatus[];
    available: { id: string; description: string }[];
    recentProposals: ProposalSummary[];
  };
  prHistory: PRHistoryEntry[];
  facts: FactRow[];
}

export interface AggregateInput {
  projectPath: string;
  pluginPath: string;
  now?: Date;
  /** Optional injectable launchctl-list reader (defaults to a real `launchctl list` shell-out). */
  launchctlList?: () => string;
}

/* -------------------------------------------------------------------------- */
/* Connector definitions                                                      */
/* -------------------------------------------------------------------------- */

interface SupportedConnectorSpec {
  id: string;
  label: string;
  /** Returns the descriptive scope note when wired, or null if missing the scope key. */
  wiredNote: (block: Record<string, unknown>) => string | null;
}

const SUPPORTED_CONNECTORS: SupportedConnectorSpec[] = [
  {
    id: 'sentry',
    label: 'Sentry',
    wiredNote: (b) => (typeof b.project === 'string' ? `project=${b.project}` : null),
  },
  {
    id: 'supabase',
    label: 'Supabase',
    wiredNote: (b) =>
      typeof b.project_ref === 'string' ? `project_ref=${b.project_ref}` : null,
  },
  {
    id: 'posthog',
    label: 'PostHog',
    wiredNote: (b) => {
      if (b.auto_detected === true) return 'auto_detected';
      if (typeof b.project_id === 'string') return `project_id=${b.project_id}`;
      return null;
    },
  },
  {
    id: 'github',
    label: 'GitHub',
    wiredNote: (b) => (b.auto_detected === true ? 'auto_detected' : null),
  },
  {
    id: 'ga4',
    label: 'Google Analytics 4',
    wiredNote: (b) => {
      const propertyId = typeof b.property_id === 'string' ? b.property_id : null;
      const sa = typeof b.service_account_path === 'string' ? b.service_account_path : null;
      if (propertyId && sa) return `property_id=${propertyId}`;
      return null;
    },
  },
];

const ROADMAP_CONNECTORS: { id: string; label: string }[] = [
  { id: 'notion', label: 'Notion' },
  { id: 'gmail', label: 'Gmail' },
  { id: 'gcal', label: 'Google Calendar' },
  { id: 'drive', label: 'Google Drive' },
];

function determineConnectorStatus(manifest: Manifest): ConnectorStatus[] {
  const connectors = manifest.connectors ?? {};
  const out: ConnectorStatus[] = [];

  for (const spec of SUPPORTED_CONNECTORS) {
    const block = connectors[spec.id] as Record<string, unknown> | undefined;
    const setupDocPath = `docs/connectors/${spec.id}.md`;
    if (!block) {
      out.push({
        id: spec.id,
        label: spec.label,
        tag: 'not_configured',
        scopeNote: '—',
        setupDocPath,
      });
      continue;
    }
    const note = spec.wiredNote(block);
    if (note !== null) {
      out.push({ id: spec.id, label: spec.label, tag: 'wired', scopeNote: note, setupDocPath });
    } else {
      out.push({
        id: spec.id,
        label: spec.label,
        tag: 'partial',
        scopeNote: missingScopeNote(spec.id),
        setupDocPath,
      });
    }
  }

  for (const r of ROADMAP_CONNECTORS) {
    out.push({
      id: r.id,
      label: r.label,
      tag: 'roadmap',
      scopeNote: 'not yet supported',
      setupDocPath: null,
    });
  }

  return out;
}

function missingScopeNote(id: string): string {
  switch (id) {
    case 'sentry': return 'missing project key';
    case 'supabase': return 'missing project_ref key';
    case 'posthog': return 'missing project_id key';
    case 'github': return 'missing auto_detected key';
    case 'ga4': return 'missing property_id / service_account_path';
    default: return 'missing scope key';
  }
}

/* -------------------------------------------------------------------------- */
/* Dashboard                                                                  */
/* -------------------------------------------------------------------------- */

function buildDashboardStatus(
  cache: DashboardCache | null,
  config: DashboardConfig | null,
  now: Date
): DashboardStatus | null {
  if (!cache) return null;

  const configById = new Map<string, { label: string; connector: string }>();
  if (config) {
    for (const q of config.queries) {
      configById.set(q.id, { label: q.label, connector: q.connector });
    }
  }

  const queries: DashboardQueryStatus[] = cache.queries.map((q) => {
    const cfg = configById.get(q.id);
    return {
      id: q.id,
      label: cfg?.label ?? q.id,
      connector: cfg?.connector ?? '',
      digestLine: q.digest_line,
      inlineBlock: q.inline_block,
      data: q.data,
      status: q.status,
      error: q.error,
    };
  });

  return {
    refreshedAt: cache.refreshed_at,
    refreshedAge: formatRelativeAge(cache.refreshed_at, now),
    queries,
  };
}

/* -------------------------------------------------------------------------- */
/* Agents                                                                     */
/* -------------------------------------------------------------------------- */

interface LaunchctlEntry {
  pid: string;
  exit: number;
  label: string;
}

function parseLaunchctlOutput(output: string): LaunchctlEntry[] {
  const entries: LaunchctlEntry[] = [];
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    // Format: <PID>\t<exit>\t<label>  (PID may be "-")
    const parts = line.split(/\s+/);
    if (parts.length < 3) continue;
    const [pid, exitStr, label] = parts;
    const exit = Number.parseInt(exitStr, 10);
    if (Number.isNaN(exit)) continue;
    entries.push({ pid, exit, label });
  }
  return entries;
}

function defaultLaunchctlList(): string {
  try {
    return execSync('launchctl list', { encoding: 'utf8' });
  } catch {
    return '';
  }
}

function formatScheduleSummary(agent: AgentDefinition): string {
  if (agent.schedule.type === 'cron') return agent.schedule.expression;
  const seconds = agent.schedule.seconds;
  if (seconds % 3600 === 0) return `every ${seconds / 3600}h`;
  if (seconds % 60 === 0) return `every ${seconds / 60}m`;
  return `every ${seconds}s`;
}

function readLastRun(homeDir: string, agentId: string, projectSlug: string, now: Date): { at: string | null; age: string | null } {
  const outPath = join(homeDir, '.company-brain-logs', `${agentId}-${projectSlug}.out`);
  if (!existsSync(outPath)) return { at: null, age: null };
  try {
    const stat = statSync(outPath);
    const iso = stat.mtime.toISOString();
    return { at: iso, age: formatRelativeAge(iso, now) };
  } catch {
    return { at: null, age: null };
  }
}

function buildInstalledAgents(
  projectPath: string,
  projectSlug: string,
  launchctlOutput: string,
  now: Date
): InstalledAgentStatus[] {
  const defs = listAgentDefinitions(projectPath);
  if (defs.length === 0) return [];

  const homeDir = process.env.HOME ?? '';
  const launchctlEntries = parseLaunchctlOutput(launchctlOutput);
  const out: InstalledAgentStatus[] = [];

  for (const def of defs) {
    const label = `com.companybrain.${def.id}.${projectSlug}`;
    const entry = launchctlEntries.find((e) => e.label === label);
    let state: InstalledAgentStatus['state'];
    if (def.disabled === true) {
      state = 'paused';
    } else if (entry) {
      state = entry.exit === 0 ? 'running' : 'error';
    } else {
      state = 'not_loaded';
    }
    const lastRun = readLastRun(homeDir, def.id, projectSlug, now);
    out.push({
      id: def.id,
      description: def.description,
      scheduleSummary: formatScheduleSummary(def),
      state,
      lastRunAt: lastRun.at,
      lastRunAge: lastRun.age,
    });
  }

  return out;
}

function buildAvailableAgents(
  pluginPath: string,
  installed: InstalledAgentStatus[]
): { id: string; description: string }[] {
  const installedIds = new Set(installed.map((a) => a.id));
  const catalog = readAgentCatalog(pluginPath);
  return catalog
    .filter((a) => !installedIds.has(a.id))
    .map((a) => ({ id: a.id, description: a.description }));
}

/* -------------------------------------------------------------------------- */
/* Proposals                                                                  */
/* -------------------------------------------------------------------------- */

const PROPOSALS_REL = '.company-brain/agent-proposals/sentry';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function walkRecentProposals(projectPath: string, now: Date): ProposalSummary[] {
  const root = join(projectPath, PROPOSALS_REL);
  if (!existsSync(root)) return [];

  const cutoff = now.getTime() - SEVEN_DAYS_MS;

  let dateDirs: string[];
  try {
    dateDirs = readdirSync(root);
  } catch {
    return [];
  }

  const proposals: ProposalSummary[] = [];
  for (const dirName of dateDirs) {
    // Parse YYYY-MM-DD
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dirName)) continue;
    const dirDate = new Date(`${dirName}T00:00:00Z`);
    if (Number.isNaN(dirDate.getTime())) continue;
    // Allow any date whose start-of-day is within the last 7 calendar days
    if (dirDate.getTime() < cutoff - 24 * 60 * 60 * 1000) continue;
    if (dirDate.getTime() < cutoff) {
      // Directory is exactly on the boundary; still acceptable since it's "within last 7 calendar days"
    }

    const dirPath = join(root, dirName);
    let files: string[];
    try {
      files = readdirSync(dirPath);
    } catch {
      continue;
    }
    for (const f of files) {
      if (!f.endsWith('.md')) continue;
      const fullPath = join(dirPath, f);
      let stat;
      try {
        stat = statSync(fullPath);
      } catch {
        continue;
      }
      if (stat.mtime.getTime() < cutoff) continue;

      const { preview, confidence } = extractProposalPreview(fullPath);
      const mtimeIso = stat.mtime.toISOString();
      proposals.push({
        filename: f,
        relPath: `${PROPOSALS_REL}/${dirName}/${f}`,
        mtime: mtimeIso,
        ageRelative: formatRelativeAge(mtimeIso, now),
        preview,
        confidence,
      });
    }
  }

  proposals.sort((a, b) => (a.mtime < b.mtime ? 1 : a.mtime > b.mtime ? -1 : 0));
  return proposals;
}

function extractProposalPreview(filepath: string): {
  preview: string;
  confidence: ProposalSummary['confidence'];
} {
  let body: string;
  try {
    body = readFileSync(filepath, 'utf8');
  } catch {
    return { preview: '', confidence: null };
  }

  const confMatch = body.match(/\*\*Confidence:\*\*\s*(High|Medium|Low)/);
  const confidence = (confMatch ? confMatch[1] : null) as ProposalSummary['confidence'];

  // Strip leading markdown headers and "**Triaged by:**" lines.
  const lines = body.split('\n');
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('#')) continue;
    if (/^\*\*Triaged by:\*\*/.test(trimmed)) continue;
    if (/^\*\*Confidence:\*\*/.test(trimmed)) continue;
    kept.push(line);
  }
  const collapsed = kept.join(' ').replace(/\s+/g, ' ').trim();
  const preview = collapsed.slice(0, 120);
  return { preview, confidence };
}

/* -------------------------------------------------------------------------- */
/* PR history                                                                 */
/* -------------------------------------------------------------------------- */

function buildPRHistory(projectPath: string): PRHistoryEntry[] {
  const tracker = readFixTracker(projectPath);
  if (!tracker) return [];
  const out: PRHistoryEntry[] = [];
  for (const [issueId, e] of Object.entries(tracker.issues)) {
    out.push({
      issueId,
      prUrl: e.last_pr_url,
      prNumber: e.last_pr_number,
      status: e.last_pr_status,
      outcome: e.last_pr_outcome,
      branch: e.last_pr_branch,
      openedAt: e.last_pr_at,
    });
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Facts                                                                      */
/* -------------------------------------------------------------------------- */

interface RawFactRow {
  entity: string;
  attribute: string;
  value: string;
  confirmed: number;
}

function readFacts(projectPath: string): FactRow[] {
  const sqlitePath = join(projectPath, '.company-brain', 'facts.sqlite');
  if (!existsSync(sqlitePath)) return [];
  let db;
  try {
    db = openDb(sqlitePath);
  } catch {
    return [];
  }
  try {
    const rows = db
      .prepare(
        `SELECT entity, attribute, value, confirmed FROM facts WHERE valid_to IS NULL ORDER BY entity, attribute`
      )
      .all() as unknown as RawFactRow[];
    return rows.map((r) => ({
      entity: r.entity,
      attribute: r.attribute,
      value: r.value,
      confirmed: r.confirmed === 1,
    }));
  } finally {
    db.close();
  }
}

/* -------------------------------------------------------------------------- */
/* Funnel                                                                     */
/* -------------------------------------------------------------------------- */

interface RawFunnelStep {
  id?: unknown;
  label?: unknown;
  count?: unknown;
  source?: unknown;
}

interface RawFunnelCache {
  label?: unknown;
  window_note?: unknown;
  refreshed_at?: unknown;
  steps?: unknown;
}

function readFunnel(projectPath: string, now: Date): FunnelStatus | null {
  const path = join(projectPath, '.company-brain', 'funnel-cache.json');
  if (!existsSync(path)) return null;
  let parsed: RawFunnelCache;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as RawFunnelCache;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.steps)) return null;

  const steps: FunnelStep[] = (parsed.steps as RawFunnelStep[]).map((s) => ({
    id: typeof s.id === 'string' ? s.id : '',
    label: typeof s.label === 'string' ? s.label : '',
    count: typeof s.count === 'number' && Number.isFinite(s.count) ? s.count : 0,
    source: typeof s.source === 'string' ? s.source : '',
  }));

  const refreshedAt = typeof parsed.refreshed_at === 'string' ? parsed.refreshed_at : '';
  return {
    label: typeof parsed.label === 'string' ? parsed.label : 'User funnel',
    windowNote: typeof parsed.window_note === 'string' ? parsed.window_note : '',
    refreshedAt,
    refreshedAge: refreshedAt ? formatRelativeAge(refreshedAt, now) : '',
    steps,
  };
}

/* -------------------------------------------------------------------------- */
/* Accounts                                                                   */
/* -------------------------------------------------------------------------- */

interface RawAccount {
  email?: unknown;
  display_name?: unknown;
  created_at?: unknown;
  last_sign_in_at?: unknown;
  total_cards?: unknown;
  cards_24h?: unknown;
  last_card_at?: unknown;
}

interface RawAccountsCache {
  label?: unknown;
  refreshed_at?: unknown;
  founder_emails?: unknown;
  accounts?: unknown;
}

function readAccounts(projectPath: string, now: Date): AccountsStatus | null {
  const path = join(projectPath, '.company-brain', 'accounts-cache.json');
  if (!existsSync(path)) return null;
  let parsed: RawAccountsCache;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as RawAccountsCache;
  } catch {
    return null;
  }
  if (!Array.isArray(parsed.accounts)) return null;

  const founderEmails = Array.isArray(parsed.founder_emails)
    ? (parsed.founder_emails as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  const founderSet = new Set(founderEmails.map((e) => e.toLowerCase()));

  const accounts: AccountRow[] = (parsed.accounts as RawAccount[]).map((a) => {
    const email = typeof a.email === 'string' ? a.email : '';
    const createdAt = typeof a.created_at === 'string' ? a.created_at : '';
    const lastSignInAt = typeof a.last_sign_in_at === 'string' ? a.last_sign_in_at : null;
    return {
      email,
      displayName: typeof a.display_name === 'string' ? a.display_name : '',
      createdAt,
      createdAge: createdAt ? formatRelativeAge(createdAt, now) : '',
      lastSignInAt,
      lastSignInAge: lastSignInAt ? formatRelativeAge(lastSignInAt, now) : null,
      totalCards: typeof a.total_cards === 'number' ? a.total_cards : 0,
      cards24h: typeof a.cards_24h === 'number' ? a.cards_24h : 0,
      lastCardAt: typeof a.last_card_at === 'string' ? a.last_card_at : null,
      isFounder: founderSet.has(email.toLowerCase()),
    };
  });

  // Sort by createdAt DESC (newest first); empty createdAt sorts last.
  accounts.sort((a, b) => {
    if (!a.createdAt && !b.createdAt) return 0;
    if (!a.createdAt) return 1;
    if (!b.createdAt) return -1;
    return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
  });

  const refreshedAt = typeof parsed.refreshed_at === 'string' ? parsed.refreshed_at : '';
  return {
    label: typeof parsed.label === 'string' ? parsed.label : 'Authenticated accounts',
    refreshedAt,
    refreshedAge: refreshedAt ? formatRelativeAge(refreshedAt, now) : '',
    founderEmails,
    accounts,
    publicCount: accounts.filter((a) => !a.isFounder).length,
    founderCount: accounts.filter((a) => a.isFounder).length,
  };
}

/* -------------------------------------------------------------------------- */
/* Repo info                                                                  */
/* -------------------------------------------------------------------------- */

function buildRepoInfo(projectPath: string, manifest: Manifest): { slug: string; remote: string | null }[] {
  return manifest.repos.map((r) => {
    const repoDir = r.path === '.' ? projectPath : join(projectPath, r.path);
    const remote = readGitRemote(repoDir);
    return { slug: r.slug, remote };
  });
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

export async function aggregateStatus(input: AggregateInput): Promise<StatusData> {
  const now = input.now ?? new Date();
  const launchctlList = input.launchctlList ?? defaultLaunchctlList;

  const manifest = readManifest(input.projectPath);
  const projectSlug = manifest?.project ?? basename(input.projectPath);
  const repos = manifest ? buildRepoInfo(input.projectPath, manifest) : [];

  const connectors = manifest
    ? determineConnectorStatus(manifest)
    : determineConnectorStatus({ project: projectSlug, repos: [] });

  const cache = readDashboardCache(input.projectPath);
  const config = readDashboardConfig(input.projectPath);
  const dashboard = buildDashboardStatus(cache, config, now);

  const funnel = readFunnel(input.projectPath, now);
  const accounts = readAccounts(input.projectPath, now);

  const launchctlOutput = launchctlList();
  const installed = buildInstalledAgents(input.projectPath, projectSlug, launchctlOutput, now);
  const available = buildAvailableAgents(input.pluginPath, installed);
  const recentProposals = walkRecentProposals(input.projectPath, now);

  const prHistory = buildPRHistory(input.projectPath);
  const facts = readFacts(input.projectPath);

  return {
    project: {
      slug: projectSlug,
      rootPath: input.projectPath,
      repos,
      generatedAt: now.toISOString(),
    },
    connectors,
    funnel,
    accounts,
    dashboard,
    agents: { installed, available, recentProposals },
    prHistory,
    facts,
  };
}
