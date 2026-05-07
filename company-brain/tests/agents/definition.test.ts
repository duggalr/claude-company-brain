import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readAgentDefinition,
  writeAgentDefinition,
  listAgentDefinitions,
  readAgentCatalog,
  type AgentDefinition,
} from '../../src/agents/definition.js';

const VALID = `
id: sentry-watcher
description: Polls Sentry every 15 min
prompt: /company-brain:sentry-watcher
schedule:
  type: interval
  seconds: 900
budget_usd_per_run: 1.00
notify_via: email
authority: read_only
`;

describe('readAgentDefinition', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-agent-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no file exists', () => {
    expect(readAgentDefinition(tmp, 'nonexistent')).toBeNull();
  });

  it('returns null on malformed YAML', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agents/x.yaml'), '::: not yaml');
    expect(readAgentDefinition(tmp, 'x')).toBeNull();
  });

  it('returns null when id is missing', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agents/x.yaml'),
      VALID.replace(/^id: .*$/m, '')
    );
    expect(readAgentDefinition(tmp, 'x')).toBeNull();
  });

  it('returns null when schedule.type is unknown', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agents/x.yaml'),
      `id: x
description: d
prompt: p
schedule: { type: hourly }
budget_usd_per_run: 1.0
notify_via: email
authority: read_only
`
    );
    expect(readAgentDefinition(tmp, 'x')).toBeNull();
  });

  it('returns null when notify_via is invalid', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agents/x.yaml'),
      VALID.replace('notify_via: email', 'notify_via: pushover')
    );
    expect(readAgentDefinition(tmp, 'x')).toBeNull();
  });

  it('returns null when authority is invalid', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agents/x.yaml'),
      VALID.replace('authority: read_only', 'authority: full_access')
    );
    expect(readAgentDefinition(tmp, 'x')).toBeNull();
  });

  it('parses a valid interval schedule', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agents/sentry-watcher.yaml'), VALID);
    const a = readAgentDefinition(tmp, 'sentry-watcher');
    expect(a).not.toBeNull();
    expect(a?.id).toBe('sentry-watcher');
    expect(a?.schedule).toEqual({ type: 'interval', seconds: 900 });
    expect(a?.budget_usd_per_run).toBe(1.00);
    expect(a?.notify_via).toBe('email');
    expect(a?.authority).toBe('read_only');
    expect(a?.disabled).toBeUndefined();
  });

  it('parses a valid cron schedule', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(
      join(tmp, '.company-brain/agents/x.yaml'),
      `id: x
description: d
prompt: p
schedule:
  type: cron
  expression: "0 9 * * *"
budget_usd_per_run: 0.5
notify_via: none
authority: read_only
`
    );
    const a = readAgentDefinition(tmp, 'x');
    expect(a?.schedule).toEqual({ type: 'cron', expression: '0 9 * * *' });
  });

  it('preserves the disabled flag', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agents/x.yaml'), VALID + '\ndisabled: true\n');
    const a = readAgentDefinition(tmp, 'x');
    expect(a?.disabled).toBe(true);
  });
});

describe('writeAgentDefinition', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-agent-w-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('round-trips through read', () => {
    const def: AgentDefinition = {
      id: 'sentry-watcher',
      description: 'Polls Sentry every 15 min',
      prompt: '/company-brain:sentry-watcher',
      schedule: { type: 'interval', seconds: 900 },
      budget_usd_per_run: 1.00,
      notify_via: 'email',
      authority: 'read_only',
    };
    writeAgentDefinition(tmp, def);
    const round = readAgentDefinition(tmp, 'sentry-watcher');
    expect(round).toEqual(def);
  });

  it('creates the agents directory if missing', () => {
    const def: AgentDefinition = {
      id: 'x',
      description: 'd',
      prompt: 'p',
      schedule: { type: 'interval', seconds: 60 },
      budget_usd_per_run: 0.1,
      notify_via: 'none',
      authority: 'read_only',
    };
    expect(existsSync(join(tmp, '.company-brain/agents'))).toBe(false);
    writeAgentDefinition(tmp, def);
    expect(existsSync(join(tmp, '.company-brain/agents/x.yaml'))).toBe(true);
  });
});

describe('listAgentDefinitions', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-agent-l-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns empty array when dir missing', () => {
    expect(listAgentDefinitions(tmp)).toEqual([]);
  });

  it('returns all valid YAMLs in the dir', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agents/a.yaml'), VALID.replace('sentry-watcher', 'a'));
    writeFileSync(join(tmp, '.company-brain/agents/b.yaml'), VALID.replace('sentry-watcher', 'b'));
    const list = listAgentDefinitions(tmp);
    expect(list).toHaveLength(2);
    expect(list.map((a) => a.id).sort()).toEqual(['a', 'b']);
  });

  it('skips malformed YAMLs', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agents/good.yaml'), VALID.replace('sentry-watcher', 'good'));
    writeFileSync(join(tmp, '.company-brain/agents/bad.yaml'), '::: malformed');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const list = listAgentDefinitions(tmp);
    warnSpy.mockRestore();
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('good');
  });

  it('warns to stderr when skipping malformed YAMLs', () => {
    mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
    writeFileSync(join(tmp, '.company-brain/agents/good.yaml'), VALID.replace('sentry-watcher', 'good'));
    writeFileSync(join(tmp, '.company-brain/agents/bad.yaml'), '::: malformed');

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    listAgentDefinitions(tmp);

    const warnings = warnSpy.mock.calls.map((args) => args.join(' '));
    expect(warnings.some((w) => w.includes('bad.yaml') && w.includes('skipping'))).toBe(true);

    warnSpy.mockRestore();
  });
});

describe('readAgentCatalog', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-cat-'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns empty when plugin agents dir is missing', () => {
    expect(readAgentCatalog(tmp)).toEqual([]);
  });

  it('returns all valid YAMLs from <plugin>/agents/', () => {
    const agentsDir = join(tmp, 'agents');
    mkdirSync(agentsDir, { recursive: true });
    writeFileSync(join(agentsDir, 'sentry-watcher.yaml'), VALID);
    const catalog = readAgentCatalog(tmp);
    expect(catalog).toHaveLength(1);
    expect(catalog[0].id).toBe('sentry-watcher');
  });
});
