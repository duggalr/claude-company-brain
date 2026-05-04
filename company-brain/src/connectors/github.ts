import type { Connector, ConnectorDescription, RepoContext, PullResult } from './interface.js';
import { readGitRemote } from '../repo/scan.js';

export class GitHubConnector implements Connector {
  describe(): ConnectorDescription {
    return {
      name: 'github',
      authType: 'auto-detect',
      scopeQuestion: null,
    };
  }

  async init(ctx: RepoContext): Promise<Record<string, unknown>> {
    const repo = readGitRemote(ctx.path);
    return repo ? { repo } : {};
  }

  async pull(
    config: Record<string, unknown>,
    ctx: RepoContext,
    _since: Date | null
  ): Promise<PullResult> {
    const repo = typeof config.repo === 'string' ? config.repo : null;
    if (!repo) return { facts: [] };

    return {
      facts: [
        {
          entity: ctx.slug,
          attribute: 'repo_remote',
          value: repo,
          confidence: 'EXTRACTED',
          source: 'github_connector',
        },
      ],
    };
  }
}
