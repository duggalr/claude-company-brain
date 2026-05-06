import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface DashboardQuery {
  id: string;
  connector: string;
  label: string;
  description: string;
  digest_format: string;
  disabled?: boolean;
}

export interface DashboardConfig {
  version: string;
  queries: DashboardQuery[];
}

const CONFIG_FILENAME = 'dashboard-config.yaml';

export function dashboardConfigPath(projectPath: string): string {
  return join(projectPath, '.company-brain', CONFIG_FILENAME);
}

export function readDashboardConfig(projectPath: string): DashboardConfig | null {
  const p = dashboardConfigPath(projectPath);
  if (!existsSync(p)) return null;

  let parsed: unknown;
  try {
    parsed = parseYaml(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.version !== 'string') return null;
  if (!Array.isArray(obj.queries)) return null;

  const queries: DashboardQuery[] = [];
  for (const raw of obj.queries) {
    if (!raw || typeof raw !== 'object') return null;
    const q = raw as Record<string, unknown>;
    if (
      typeof q.id !== 'string' ||
      typeof q.connector !== 'string' ||
      typeof q.label !== 'string' ||
      typeof q.description !== 'string' ||
      typeof q.digest_format !== 'string'
    ) {
      return null;
    }
    const query: DashboardQuery = {
      id: q.id,
      connector: q.connector,
      label: q.label,
      description: q.description,
      digest_format: q.digest_format,
    };
    if (typeof q.disabled === 'boolean') query.disabled = q.disabled;
    queries.push(query);
  }

  return { version: obj.version, queries };
}

export function writeDashboardConfig(projectPath: string, config: DashboardConfig): void {
  const p = dashboardConfigPath(projectPath);
  const brainDir = join(projectPath, '.company-brain');
  if (!existsSync(brainDir)) mkdirSync(brainDir, { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, stringifyYaml(config), 'utf8');
  renameSync(tmp, p);
}
