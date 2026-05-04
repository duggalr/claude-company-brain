import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Read .git/config and extract the GitHub repo identity (owner/repo) from the
 * origin remote. Returns null if no .git/config, no origin, or non-GitHub.
 */
export function readGitRemote(repoPath: string): string | null {
  const configPath = join(repoPath, '.git', 'config');
  if (!existsSync(configPath)) return null;

  const text = readFileSync(configPath, 'utf8');
  const originBlock = extractSection(text, 'remote "origin"');
  if (!originBlock) return null;

  const url = extractKey(originBlock, 'url');
  if (!url) return null;

  return parseGitHubUrl(url);
}

function extractSection(config: string, header: string): string | null {
  const re = new RegExp(`\\[${escapeRegex(header)}\\]\\s*\\n([\\s\\S]*?)(?=\\n\\[|$)`);
  const m = config.match(re);
  return m ? m[1] : null;
}

function extractKey(section: string, key: string): string | null {
  const re = new RegExp(`^\\s*${escapeRegex(key)}\\s*=\\s*(.+)$`, 'm');
  const m = section.match(re);
  return m ? m[1].trim() : null;
}

function parseGitHubUrl(url: string): string | null {
  // https://github.com/owner/repo(.git)?
  let m = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (m) return `${m[1]}/${m[2]}`;
  // git@github.com:owner/repo(.git)?
  m = url.match(/^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (m) return `${m[1]}/${m[2]}`;
  return null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
