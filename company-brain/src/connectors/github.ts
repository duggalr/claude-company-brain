import type { Connector, ConnectorDescription, ProjectContext, PullResult, FactProposal } from './interface.js';
import { entityForRepo } from './interface.js';
import { readGitRemote } from '../repo/scan.js';

export class GitHubConnector implements Connector {
  describe(): ConnectorDescription {
    return {
      name: 'github',
      authType: 'auto-detect',
      scopeQuestion: null,
    };
  }

  async init(_ctx: ProjectContext): Promise<Record<string, unknown>> {
    // Phase 1.5: no persisted config — every pull re-reads .git/config.
    return {};
  }

  async pull(
    _config: Record<string, unknown>,
    ctx: ProjectContext,
    _since: Date | null
  ): Promise<PullResult> {
    const facts: FactProposal[] = [];
    for (const repo of ctx.repos) {
      const remote = readGitRemote(repo.path);
      if (!remote) continue;
      facts.push({
        entity: entityForRepo(ctx, repo),
        attribute: 'repo_remote',
        value: remote,
        confidence: 'EXTRACTED',
        source: 'github_connector',
      });
    }
    return { facts };
  }
}
