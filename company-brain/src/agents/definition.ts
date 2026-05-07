import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export type AgentScheduleInterval = { type: 'interval'; seconds: number };
export type AgentScheduleCron = { type: 'cron'; expression: string };
export type AgentSchedule = AgentScheduleInterval | AgentScheduleCron;

export type AgentNotifyVia = 'email' | 'none';
export type AgentAuthority = 'read_only';

export interface AgentDefinition {
  id: string;
  description: string;
  prompt: string;
  schedule: AgentSchedule;
  budget_usd_per_run: number;
  notify_via: AgentNotifyVia;
  authority: AgentAuthority;
  disabled?: boolean;
}

const AGENTS_DIR_RELATIVE = '.company-brain/agents';

export function agentDefinitionPath(projectPath: string, id: string): string {
  return join(projectPath, AGENTS_DIR_RELATIVE, `${id}.yaml`);
}

function parseAgentObject(parsed: unknown): AgentDefinition | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;

  if (typeof obj.id !== 'string') return null;
  if (typeof obj.description !== 'string') return null;
  if (typeof obj.prompt !== 'string') return null;
  if (typeof obj.budget_usd_per_run !== 'number') return null;
  if (obj.notify_via !== 'email' && obj.notify_via !== 'none') return null;
  if (obj.authority !== 'read_only') return null;

  if (!obj.schedule || typeof obj.schedule !== 'object') return null;
  const sched = obj.schedule as Record<string, unknown>;
  let schedule: AgentSchedule;
  if (sched.type === 'interval' && typeof sched.seconds === 'number') {
    schedule = { type: 'interval', seconds: sched.seconds };
  } else if (sched.type === 'cron' && typeof sched.expression === 'string') {
    schedule = { type: 'cron', expression: sched.expression };
  } else {
    return null;
  }

  const def: AgentDefinition = {
    id: obj.id,
    description: obj.description,
    prompt: obj.prompt,
    schedule,
    budget_usd_per_run: obj.budget_usd_per_run,
    notify_via: obj.notify_via,
    authority: obj.authority,
  };
  if (typeof obj.disabled === 'boolean') def.disabled = obj.disabled;
  return def;
}

export function readAgentDefinition(projectPath: string, id: string): AgentDefinition | null {
  const p = agentDefinitionPath(projectPath, id);
  if (!existsSync(p)) return null;
  let parsed: unknown;
  try {
    parsed = parseYaml(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
  return parseAgentObject(parsed);
}

export function writeAgentDefinition(projectPath: string, def: AgentDefinition): void {
  const p = agentDefinitionPath(projectPath, def.id);
  const dir = dirname(p);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const tmp = `${p}.tmp`;
  writeFileSync(tmp, stringifyYaml(def), 'utf8');
  renameSync(tmp, p);
}

export function listAgentDefinitions(projectPath: string): AgentDefinition[] {
  const dir = join(projectPath, AGENTS_DIR_RELATIVE);
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => f.endsWith('.yaml'));
  const out: AgentDefinition[] = [];
  for (const f of files) {
    let parsed: unknown;
    try {
      parsed = parseYaml(readFileSync(join(dir, f), 'utf8'));
    } catch {
      continue;
    }
    const def = parseAgentObject(parsed);
    if (def) out.push(def);
  }
  return out;
}

export function readAgentCatalog(pluginPath: string): AgentDefinition[] {
  const dir = join(pluginPath, 'agents');
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => f.endsWith('.yaml'));
  const out: AgentDefinition[] = [];
  for (const f of files) {
    let parsed: unknown;
    try {
      parsed = parseYaml(readFileSync(join(dir, f), 'utf8'));
    } catch {
      continue;
    }
    const def = parseAgentObject(parsed);
    if (def) out.push(def);
  }
  return out;
}
