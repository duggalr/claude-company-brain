import type { Confidence } from '../storage/facts.js';

export type AuthType = 'auto-detect' | 'api-key' | 'mcp-bridge' | 'service-account' | 'local';

export interface RepoContext {
  /** Absolute path to a single repo directory. */
  path: string;
  /** Short identifier for this repo within the project (e.g. 'frontend'). */
  slug: string;
}

export interface ProjectContext {
  /** Absolute path to the project root. May or may not itself be a git repo. */
  rootPath: string;
  /** The project's top-level entity name (e.g. 'joygram'). */
  projectSlug: string;
  /** All repos that are part of this project. May be empty. */
  repos: RepoContext[];
}

export interface ConnectorDescription {
  name: string;
  authType: AuthType;
  scopeQuestion: string | null;
}

export interface FactProposal {
  entity: string;
  attribute: string;
  value: string;
  confidence: Confidence;
  source: string;
  evidence?: string;
}

export interface PullResult {
  /** Structured fact proposals — written into the facts store, born unconfirmed. */
  facts: FactProposal[];
}

export interface Connector {
  describe(): ConnectorDescription;
  /** Returns connector-specific config to persist (currently unused; reserved for Phase 4). */
  init(ctx: ProjectContext): Promise<Record<string, unknown>>;
  /** Pulls data given the project's repos and any persisted config. `since` is null on first pull. */
  pull(config: Record<string, unknown>, ctx: ProjectContext, since: Date | null): Promise<PullResult>;
}

/**
 * Convention: which entity should a per-repo fact be attributed to?
 * - If repo is the project root itself (path === rootPath), use the project slug as-is.
 * - Otherwise use a sub-entity name in dot notation: "<projectSlug>.<repoSlug>".
 */
export function entityForRepo(ctx: ProjectContext, repo: RepoContext): string {
  if (repo.path === ctx.rootPath) return ctx.projectSlug;
  return `${ctx.projectSlug}.${repo.slug}`;
}
