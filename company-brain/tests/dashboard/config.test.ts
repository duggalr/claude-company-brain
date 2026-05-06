import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  readDashboardConfig,
  writeDashboardConfig,
  type DashboardConfig,
} from '../../src/dashboard/config.js';

describe('readDashboardConfig', () => {
  let tmp: string;
  let brainDir: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-cfg-'));
    brainDir = join(tmp, '.company-brain');
    mkdirSync(brainDir);
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('returns null when no config file exists', () => {
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('returns null when the file is malformed YAML', () => {
    writeFileSync(join(brainDir, 'dashboard-config.yaml'), '::: not yaml :::\n  - [');
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('returns null when version is missing', () => {
    writeFileSync(join(brainDir, 'dashboard-config.yaml'), 'queries: []\n');
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('returns null when queries is not an array', () => {
    writeFileSync(join(brainDir, 'dashboard-config.yaml'), 'version: "1.0"\nqueries: not-array\n');
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('returns null when a query is missing required fields', () => {
    writeFileSync(
      join(brainDir, 'dashboard-config.yaml'),
      `version: "1.0"
queries:
  - id: foo
    connector: sentry
    label: Foo
    # description and digest_format missing
`
    );
    expect(readDashboardConfig(tmp)).toBeNull();
  });

  it('parses a valid config with one query', () => {
    writeFileSync(
      join(brainDir, 'dashboard-config.yaml'),
      `version: "1.0"
queries:
  - id: sentry_unresolved
    connector: sentry
    label: "Unresolved Sentry errors"
    description: "Total unresolved count plus top 3."
    digest_format: "Single line: count + top issue."
`
    );
    const cfg = readDashboardConfig(tmp);
    expect(cfg).not.toBeNull();
    expect(cfg?.version).toBe('1.0');
    expect(cfg?.queries).toHaveLength(1);
    expect(cfg?.queries[0].id).toBe('sentry_unresolved');
    expect(cfg?.queries[0].connector).toBe('sentry');
    expect(cfg?.queries[0].disabled).toBeUndefined();
  });

  it('preserves the disabled flag when present', () => {
    writeFileSync(
      join(brainDir, 'dashboard-config.yaml'),
      `version: "1.0"
queries:
  - id: q1
    connector: sentry
    label: Q1
    description: "..."
    digest_format: "..."
    disabled: true
`
    );
    const cfg = readDashboardConfig(tmp);
    expect(cfg?.queries[0].disabled).toBe(true);
  });

  it('preserves the order of queries', () => {
    writeFileSync(
      join(brainDir, 'dashboard-config.yaml'),
      `version: "1.0"
queries:
  - id: c
    connector: sentry
    label: C
    description: "."
    digest_format: "."
  - id: a
    connector: sentry
    label: A
    description: "."
    digest_format: "."
  - id: b
    connector: sentry
    label: B
    description: "."
    digest_format: "."
`
    );
    const cfg = readDashboardConfig(tmp);
    expect(cfg?.queries.map((q) => q.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('writeDashboardConfig', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'cb-cfg-w-'));
    mkdirSync(join(tmp, '.company-brain'));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it('writes a config that round-trips through read', () => {
    const cfg: DashboardConfig = {
      version: '1.0',
      queries: [
        {
          id: 'sentry_unresolved',
          connector: 'sentry',
          label: 'Unresolved Sentry errors',
          description: 'Total unresolved count plus top 3.',
          digest_format: 'Single line: count + top issue.',
        },
        {
          id: 'supabase_users',
          connector: 'supabase',
          label: 'Users table',
          description: 'Row count of users.',
          digest_format: 'Single line: 🗄 users <n>',
          disabled: true,
        },
      ],
    };
    writeDashboardConfig(tmp, cfg);
    const round = readDashboardConfig(tmp);
    expect(round).toEqual(cfg);
  });

  it('creates .company-brain/ if it does not exist', () => {
    const fresh = mkdtempSync(join(tmpdir(), 'cb-cfg-fresh-'));
    try {
      expect(existsSync(join(fresh, '.company-brain'))).toBe(false);
      const cfg: DashboardConfig = {
        version: '1.0',
        queries: [
          {
            id: 'q1',
            connector: 'sentry',
            label: 'Q1',
            description: 'desc',
            digest_format: 'fmt',
          },
        ],
      };
      writeDashboardConfig(fresh, cfg);
      expect(existsSync(join(fresh, '.company-brain/dashboard-config.yaml'))).toBe(true);
      expect(readDashboardConfig(fresh)).toEqual(cfg);
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  it('produces a YAML file readable by humans', () => {
    const cfg: DashboardConfig = {
      version: '1.0',
      queries: [
        {
          id: 'q1',
          connector: 'sentry',
          label: 'Q1',
          description: 'desc',
          digest_format: 'fmt',
        },
      ],
    };
    writeDashboardConfig(tmp, cfg);
    const text = readFileSync(join(tmp, '.company-brain/dashboard-config.yaml'), 'utf8');
    expect(text).toMatch(/version:/);
    expect(text).toMatch(/queries:/);
    expect(text).toMatch(/id: q1/);
  });
});
