import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aggregateStatus } from '../../src/status-page/aggregate.js';
import { writeManifest } from '../../src/init/manifest.js';
import { writeFixTracker, type FixTrackerState } from '../../src/agents/fix-tracker.js';
import { openDb } from '../../src/storage/db.js';

const NOW = new Date('2026-05-10T12:00:00Z');
const PLUGIN_PATH = '/fake/plugin';

function setupProject(): string {
  const tmp = mkdtempSync(join(tmpdir(), 'cb-status-'));
  mkdirSync(join(tmp, '.company-brain'), { recursive: true });
  return tmp;
}

describe('aggregateStatus', () => {
  let tmp: string;

  beforeEach(() => {
    tmp = setupProject();
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  describe('empty brain', () => {
    it('returns valid StatusData with empty fields when only manifest exists', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.project.slug).toBe('demo');
      expect(result.project.rootPath).toBe(tmp);
      expect(result.project.repos).toEqual([{ slug: 'demo', remote: null }]);
      expect(result.project.generatedAt).toBe(NOW.toISOString());
      expect(result.facts).toEqual([]);
      expect(result.dashboard).toBeNull();
      expect(result.agents.installed).toEqual([]);
      expect(result.prHistory).toEqual([]);
      expect(result.agents.recentProposals).toEqual([]);
    });
  });

  describe('connector status determination', () => {
    it('marks all 5 connectors as wired with correct scope notes when fully configured', async () => {
      writeManifest(tmp, {
        project: 'demo',
        repos: [{ path: '.', slug: 'demo' }],
        connectors: {
          sentry: { project: 'joygram-io-backend' },
          supabase: { project_ref: 'fembbabcdef' },
          posthog: { auto_detected: true, project_id: '12345' },
          github: { auto_detected: true },
          ga4: { property_id: '123', service_account_path: '/some/path.json' },
        },
      });

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      const byId = Object.fromEntries(result.connectors.map((c) => [c.id, c]));
      expect(byId.sentry.tag).toBe('wired');
      expect(byId.sentry.scopeNote).toContain('joygram-io-backend');
      expect(byId.supabase.tag).toBe('wired');
      expect(byId.supabase.scopeNote).toContain('fembb');
      expect(byId.posthog.tag).toBe('wired');
      expect(byId.github.tag).toBe('wired');
      expect(byId.github.scopeNote).toBe('auto_detected');
      expect(byId.ga4.tag).toBe('wired');
      expect(byId.ga4.scopeNote).toContain('123');
      // setupDocPath is set
      expect(byId.sentry.setupDocPath).toBe('docs/connectors/sentry.md');
    });

    it('marks a connector as partial when block exists but scope key is missing', async () => {
      writeManifest(tmp, {
        project: 'demo',
        repos: [{ path: '.', slug: 'demo' }],
        connectors: {
          sentry: { auto_detected: true }, // no `project` key
        },
      });

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      const sentry = result.connectors.find((c) => c.id === 'sentry');
      expect(sentry?.tag).toBe('partial');
      expect(sentry?.scopeNote).toContain('missing');
    });

    it('marks not_configured connectors with em dash scope note', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      const sentry = result.connectors.find((c) => c.id === 'sentry');
      expect(sentry?.tag).toBe('not_configured');
      expect(sentry?.scopeNote).toBe('—');
    });

    it('always includes the 4 roadmap connectors (notion/gmail/gcal/drive)', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      const roadmapIds = ['notion', 'gmail', 'gcal', 'drive'];
      for (const id of roadmapIds) {
        const c = result.connectors.find((x) => x.id === id);
        expect(c).toBeDefined();
        expect(c?.tag).toBe('roadmap');
        expect(c?.scopeNote).toBe('not yet supported');
        expect(c?.setupDocPath).toBeNull();
      }
    });
  });

  describe('dashboard cache', () => {
    it('returns DashboardStatus when cache exists', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      writeFileSync(
        join(tmp, '.company-brain/dashboard-cache.json'),
        JSON.stringify({
          version: '2.0',
          refreshed_at: '2026-05-10T11:00:00Z',
          project: 'demo',
          queries: [
            {
              id: 'sentry_unresolved',
              status: 'ok',
              digest_line: 'Sentry: 7 unresolved',
              inline_block: 'Sentry — 7 unresolved',
              data: { count: 7 },
              error: null,
            },
          ],
        })
      );
      writeFileSync(
        join(tmp, '.company-brain/dashboard-config.yaml'),
        `version: '1.0'
queries:
  - id: sentry_unresolved
    connector: sentry
    label: Sentry unresolved
    description: Top issues
    digest_format: simple
`
      );

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.dashboard).not.toBeNull();
      expect(result.dashboard?.refreshedAt).toBe('2026-05-10T11:00:00Z');
      expect(result.dashboard?.refreshedAge).toBe('1h ago');
      expect(result.dashboard?.queries).toHaveLength(1);
      expect(result.dashboard?.queries[0].id).toBe('sentry_unresolved');
      expect(result.dashboard?.queries[0].label).toBe('Sentry unresolved');
      expect(result.dashboard?.queries[0].connector).toBe('sentry');
      expect(result.dashboard?.queries[0].digestLine).toBe('Sentry: 7 unresolved');
      expect(result.dashboard?.queries[0].status).toBe('ok');
    });
  });

  describe('installed agents', () => {
    function writeAgent(id: string, body: string) {
      const dir = join(tmp, '.company-brain/agents');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, `${id}.yaml`), body);
    }

    it('returns running state when launchctl shows the agent with exit=0', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      writeAgent(
        'sentry-watcher',
        `id: sentry-watcher
description: Polls Sentry
prompt: /company-brain:sentry-watcher
schedule:
  type: interval
  seconds: 900
budget_usd_per_run: 4.00
notify_via: email
authority: read_only
`
      );

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () =>
          `12345\t0\tcom.companybrain.sentry-watcher.demo\n67890\t0\tcom.apple.something\n`,
      });

      expect(result.agents.installed).toHaveLength(1);
      const agent = result.agents.installed[0];
      expect(agent.id).toBe('sentry-watcher');
      expect(agent.state).toBe('running');
      expect(agent.scheduleSummary).toBe('every 15m');
    });

    it('returns error state when launchctl shows non-zero exit', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      writeAgent(
        'sentry-watcher',
        `id: sentry-watcher
description: Polls Sentry
prompt: /company-brain:sentry-watcher
schedule:
  type: interval
  seconds: 30
budget_usd_per_run: 4.00
notify_via: email
authority: read_only
`
      );

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => `12345\t78\tcom.companybrain.sentry-watcher.demo\n`,
      });

      expect(result.agents.installed[0].state).toBe('error');
      expect(result.agents.installed[0].scheduleSummary).toBe('every 30s');
    });

    it('returns paused when YAML has disabled: true', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      writeAgent(
        'sentry-watcher',
        `id: sentry-watcher
description: Polls Sentry
prompt: /company-brain:sentry-watcher
schedule:
  type: interval
  seconds: 3600
budget_usd_per_run: 4.00
notify_via: email
authority: read_only
disabled: true
`
      );

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.agents.installed[0].state).toBe('paused');
      expect(result.agents.installed[0].scheduleSummary).toBe('every 1h');
    });

    it('returns not_loaded when no launchctl line and not disabled', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      writeAgent(
        'sentry-watcher',
        `id: sentry-watcher
description: Polls Sentry
prompt: /company-brain:sentry-watcher
schedule:
  type: interval
  seconds: 900
budget_usd_per_run: 4.00
notify_via: email
authority: read_only
`
      );

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.agents.installed[0].state).toBe('not_loaded');
    });
  });

  describe('available agents catalog', () => {
    it('excludes already-installed agents from available list', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });

      // Set up a fake plugin path with two agents in its catalog
      const pluginTmp = mkdtempSync(join(tmpdir(), 'cb-plugin-'));
      mkdirSync(join(pluginTmp, 'agents'));
      writeFileSync(
        join(pluginTmp, 'agents/sentry-watcher.yaml'),
        `id: sentry-watcher
description: Polls Sentry
prompt: /company-brain:sentry-watcher
schedule:
  type: interval
  seconds: 900
budget_usd_per_run: 4.00
notify_via: email
authority: read_only
`
      );
      writeFileSync(
        join(pluginTmp, 'agents/posthog-watcher.yaml'),
        `id: posthog-watcher
description: Polls PostHog
prompt: /company-brain:posthog-watcher
schedule:
  type: interval
  seconds: 900
budget_usd_per_run: 4.00
notify_via: email
authority: read_only
`
      );

      // Install one (sentry-watcher) into the project
      mkdirSync(join(tmp, '.company-brain/agents'), { recursive: true });
      writeFileSync(
        join(tmp, '.company-brain/agents/sentry-watcher.yaml'),
        `id: sentry-watcher
description: Polls Sentry
prompt: /company-brain:sentry-watcher
schedule:
  type: interval
  seconds: 900
budget_usd_per_run: 4.00
notify_via: email
authority: read_only
`
      );

      try {
        const result = await aggregateStatus({
          projectPath: tmp,
          pluginPath: pluginTmp,
          now: NOW,
          launchctlList: () => '',
        });

        // Only posthog-watcher should be in the available list
        expect(result.agents.available).toHaveLength(1);
        expect(result.agents.available[0].id).toBe('posthog-watcher');
      } finally {
        rmSync(pluginTmp, { recursive: true, force: true });
      }
    });
  });

  describe('recent proposals', () => {
    it('returns proposals from last 7 days with confidence + preview', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      const dateDir = join(tmp, '.company-brain/agent-proposals/sentry/2026-05-08');
      mkdirSync(dateDir, { recursive: true });
      writeFileSync(
        join(dateDir, 'issue-12345.md'),
        `# Issue 12345

**Triaged by:** sentry-watcher v1
**Confidence:** High

This is the body of the proposal that should be extracted as the preview.
It spans multiple lines.
`
      );

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.agents.recentProposals).toHaveLength(1);
      const p = result.agents.recentProposals[0];
      expect(p.filename).toBe('issue-12345.md');
      expect(p.relPath).toBe('.company-brain/agent-proposals/sentry/2026-05-08/issue-12345.md');
      expect(p.confidence).toBe('High');
      expect(p.preview).toContain('body of the proposal');
      expect(p.preview).not.toContain('Triaged by');
      expect(p.preview).not.toMatch(/^#/);
    });

    it('excludes proposals older than 7 days', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      // NOW is 2026-05-10, so 2026-05-02 (8 days ago) should be excluded
      const oldDir = join(tmp, '.company-brain/agent-proposals/sentry/2026-05-02');
      mkdirSync(oldDir, { recursive: true });
      writeFileSync(join(oldDir, 'issue-old.md'), `# Old\n**Confidence:** Low\n\nOld body`);

      // Recent one
      const recentDir = join(tmp, '.company-brain/agent-proposals/sentry/2026-05-09');
      mkdirSync(recentDir, { recursive: true });
      writeFileSync(join(recentDir, 'issue-recent.md'), `# Recent\n**Confidence:** Medium\n\nRecent body`);

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.agents.recentProposals).toHaveLength(1);
      expect(result.agents.recentProposals[0].filename).toBe('issue-recent.md');
    });

    it('returns null confidence when not specified', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      const dateDir = join(tmp, '.company-brain/agent-proposals/sentry/2026-05-09');
      mkdirSync(dateDir, { recursive: true });
      writeFileSync(join(dateDir, 'issue.md'), `# Issue\n\nA body without confidence.`);

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.agents.recentProposals[0].confidence).toBeNull();
    });
  });

  describe('PR history', () => {
    it('maps fix-tracker entries to PRHistoryEntry shape', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      const trackerState: FixTrackerState = {
        version: '1.0',
        last_run_at: '2026-05-10T11:00:00Z',
        issues: {
          'DEMO-12345': {
            last_pr_url: 'https://github.com/x/y/pull/47',
            last_pr_number: 47,
            last_pr_status: 'merged',
            last_pr_branch: 'agent/sentry/12345-fix',
            last_pr_at: '2026-05-09T10:00:00Z',
            last_pr_outcome: 'merged',
          },
        },
      };
      writeFixTracker(tmp, trackerState);

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.prHistory).toHaveLength(1);
      const pr = result.prHistory[0];
      expect(pr.issueId).toBe('DEMO-12345');
      expect(pr.prUrl).toBe('https://github.com/x/y/pull/47');
      expect(pr.prNumber).toBe(47);
      expect(pr.status).toBe('merged');
      expect(pr.outcome).toBe('merged');
      expect(pr.branch).toBe('agent/sentry/12345-fix');
      expect(pr.openedAt).toBe('2026-05-09T10:00:00Z');
    });

    it('returns empty array when fix-tracker is missing', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });
      expect(result.prHistory).toEqual([]);
    });
  });

  describe('facts', () => {
    it('returns only currently-valid facts (valid_to IS NULL)', async () => {
      writeManifest(tmp, { project: 'demo', repos: [{ path: '.', slug: 'demo' }] });
      const dbPath = join(tmp, '.company-brain/facts.sqlite');
      const db = openDb(dbPath);
      // Insert one current fact and one historical (already invalidated)
      db.prepare(
        `INSERT INTO facts (entity, attribute, value, valid_from, valid_to, source, confidence, confirmed, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run('product', 'name', 'OldName', '2026-01-01T00:00:00Z', '2026-04-01T00:00:00Z', 's', 'EXTRACTED', 0, '2026-04-01T00:00:00Z');
      db.prepare(
        `INSERT INTO facts (entity, attribute, value, valid_from, valid_to, source, confidence, confirmed, last_seen_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)`
      ).run('product', 'name', 'NewName', '2026-04-01T00:00:00Z', 's', 'EXTRACTED', 1, '2026-04-01T00:00:00Z');
      db.close();

      const result = await aggregateStatus({
        projectPath: tmp,
        pluginPath: PLUGIN_PATH,
        now: NOW,
        launchctlList: () => '',
      });

      expect(result.facts).toHaveLength(1);
      expect(result.facts[0].entity).toBe('product');
      expect(result.facts[0].attribute).toBe('name');
      expect(result.facts[0].value).toBe('NewName');
      expect(result.facts[0].confirmed).toBe(true);
    });
  });
});
