import type { Confidence } from '../storage/facts.js';

export type AuthType = 'auto-detect' | 'api-key' | 'mcp-bridge' | 'service-account' | 'local';

export interface RepoContext {
  /** Absolute path to the project root being initialized. */
  path: string;
  /** Project slug — derived from the directory name unless overridden. */
  slug: string;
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
  /** Returns connector-specific config to persist in manifest.yaml. */
  init(ctx: RepoContext): Promise<Record<string, unknown>>;
  /** Returns the data the connector pulled. `since` is null on first pull. */
  pull(config: Record<string, unknown>, ctx: RepoContext, since: Date | null): Promise<PullResult>;
}
