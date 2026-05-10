import { describe, it, expect } from 'vitest';
import { renderStatusHtml } from '../../src/status-page/render.js';
import type {
  StatusData,
  ConnectorStatus,
  DashboardQueryStatus,
  InstalledAgentStatus,
  ProposalSummary,
  PRHistoryEntry,
  FactRow,
} from '../../src/status-page/aggregate.js';

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                   */
/* -------------------------------------------------------------------------- */

function baseConnectors(): ConnectorStatus[] {
  return [
    {
      id: 'sentry',
      label: 'Sentry',
      tag: 'wired',
      scopeNote: 'project=joygram-io-backend',
      setupDocPath: 'docs/connectors/sentry.md',
    },
    {
      id: 'supabase',
      label: 'Supabase',
      tag: 'partial',
      scopeNote: 'missing project_ref key',
      setupDocPath: 'docs/connectors/supabase.md',
    },
    {
      id: 'posthog',
      label: 'PostHog',
      tag: 'not_configured',
      scopeNote: '—',
      setupDocPath: 'docs/connectors/posthog.md',
    },
    {
      id: 'notion',
      label: 'Notion',
      tag: 'roadmap',
      scopeNote: 'not yet supported',
      setupDocPath: null,
    },
    {
      id: 'gmail',
      label: 'Gmail',
      tag: 'roadmap',
      scopeNote: 'not yet supported',
      setupDocPath: null,
    },
  ];
}

function baseStatusData(overrides: Partial<StatusData> = {}): StatusData {
  return {
    project: {
      slug: 'demo-project',
      rootPath: '/Users/test/demo-project',
      repos: [
        { slug: 'demo', remote: 'git@github.com:org/demo.git' },
        { slug: 'demo-frontend', remote: null },
      ],
      generatedAt: '2026-05-10T12:00:00Z',
    },
    connectors: baseConnectors(),
    funnel: null,
    accounts: null,
    dashboard: null,
    agents: { installed: [], available: [], recentProposals: [] },
    prHistory: [],
    facts: [],
    ...overrides,
  };
}

/* -------------------------------------------------------------------------- */
/* Tests                                                                      */
/* -------------------------------------------------------------------------- */

describe('renderStatusHtml', () => {
  it('starts with <!doctype html>', () => {
    const html = renderStatusHtml(baseStatusData());
    expect(html.trimStart().toLowerCase().startsWith('<!doctype html>')).toBe(true);
  });

  it('ends with </html> (allowing trailing whitespace)', () => {
    const html = renderStatusHtml(baseStatusData());
    expect(html.trimEnd().toLowerCase().endsWith('</html>')).toBe(true);
  });

  it('includes the project slug inside the <title> tag', () => {
    const html = renderStatusHtml(baseStatusData());
    const titleMatch = html.match(/<title>([^<]*)<\/title>/);
    expect(titleMatch).not.toBeNull();
    expect(titleMatch![1]).toContain('demo-project');
  });

  it('renders each wired connector with a check marker and scope note', () => {
    const html = renderStatusHtml(baseStatusData());
    // Sentry is wired with scope note "project=joygram-io-backend"
    expect(html).toContain('✓'); // check mark
    expect(html).toContain('project=joygram-io-backend');
    expect(html).toContain('Sentry');
  });

  it('renders each roadmap connector with the roadmap marker and "not yet supported"', () => {
    const html = renderStatusHtml(baseStatusData());
    // Roadmap marker = 🛣
    expect(html).toContain('🛣'); // 🛣
    expect(html).toContain('not yet supported');
    expect(html).toContain('Notion');
    expect(html).toContain('Gmail');
  });

  it('shows a "no dashboard config" message when data.dashboard is null', () => {
    const html = renderStatusHtml(baseStatusData({ dashboard: null }));
    expect(html.toLowerCase()).toContain('no dashboard config');
  });

  it('renders one <details> per dashboard query when dashboard is populated', () => {
    const queries: DashboardQueryStatus[] = [
      {
        id: 'sentry-top-issues',
        label: 'Top Sentry issues',
        connector: 'sentry',
        digestLine: 'Sentry: 12 unresolved issues this week',
        inlineBlock: '  - issue-1: NullPointerException (42 events)\n  - issue-2: TimeoutError (18 events)',
        data: { issues: [{ id: 'issue-1' }, { id: 'issue-2' }] },
        status: 'ok',
        error: null,
      },
      {
        id: 'posthog-funnel',
        label: 'Funnel',
        connector: 'posthog',
        digestLine: 'Signup completion: 42%',
        inlineBlock: '  - signup_view: 1000\n  - signup_submit: 420',
        data: { steps: 3 },
        status: 'ok',
        error: null,
      },
    ];
    const data = baseStatusData({
      dashboard: {
        refreshedAt: '2026-05-10T11:30:00Z',
        refreshedAge: '30m ago',
        queries,
      },
    });
    const html = renderStatusHtml(data);
    const detailMatches = html.match(/<details\b/g) ?? [];
    // Each query has at least one <details> wrapper (and a nested raw-data details)
    // Expect >= 2 details (one per query) at minimum.
    expect(detailMatches.length).toBeGreaterThanOrEqual(queries.length);
  });

  it("includes each query's digestLine in the rendered output", () => {
    const queries: DashboardQueryStatus[] = [
      {
        id: 'q1',
        label: 'Q1',
        connector: 'sentry',
        digestLine: 'UNIQUE_DIGEST_LINE_ONE',
        inlineBlock: 'block1',
        data: {},
        status: 'ok',
        error: null,
      },
      {
        id: 'q2',
        label: 'Q2',
        connector: 'posthog',
        digestLine: 'UNIQUE_DIGEST_LINE_TWO',
        inlineBlock: 'block2',
        data: {},
        status: 'ok',
        error: null,
      },
    ];
    const html = renderStatusHtml(
      baseStatusData({
        dashboard: { refreshedAt: '2026-05-10T11:30:00Z', refreshedAge: '30m ago', queries },
      })
    );
    expect(html).toContain('UNIQUE_DIGEST_LINE_ONE');
    expect(html).toContain('UNIQUE_DIGEST_LINE_TWO');
  });

  it("renders each query's inlineBlock inside a <pre>", () => {
    const queries: DashboardQueryStatus[] = [
      {
        id: 'q1',
        label: 'Q1',
        connector: 'sentry',
        digestLine: 'digest',
        inlineBlock: 'INLINE_BLOCK_MARKER_XYZ',
        data: {},
        status: 'ok',
        error: null,
      },
    ];
    const html = renderStatusHtml(
      baseStatusData({
        dashboard: { refreshedAt: '2026-05-10T11:30:00Z', refreshedAge: '30m ago', queries },
      })
    );
    // The inline_block should appear inside a <pre>...</pre>
    const preBlocks = html.match(/<pre[^>]*>[\s\S]*?<\/pre>/g) ?? [];
    const found = preBlocks.some((b) => b.includes('INLINE_BLOCK_MARKER_XYZ'));
    expect(found).toBe(true);
  });

  it('shows "(none installed)" message when no agents are installed', () => {
    const html = renderStatusHtml(baseStatusData());
    expect(html).toContain('(none installed)');
  });

  it('renders recent proposals with a confidence badge', () => {
    const proposals: ProposalSummary[] = [
      {
        filename: 'issue-abc.md',
        relPath: '.company-brain/agent-proposals/sentry/2026-05-10/issue-abc.md',
        mtime: '2026-05-10T10:00:00Z',
        ageRelative: '2h ago',
        preview: 'A user-facing crash in the checkout page that needs investigation',
        confidence: 'High',
      },
      {
        filename: 'issue-def.md',
        relPath: '.company-brain/agent-proposals/sentry/2026-05-10/issue-def.md',
        mtime: '2026-05-10T08:00:00Z',
        ageRelative: '4h ago',
        preview: 'Slow query in the dashboard; not user-blocking',
        confidence: 'Low',
      },
    ];
    const html = renderStatusHtml(
      baseStatusData({
        agents: { installed: [], available: [], recentProposals: proposals },
      })
    );
    // Confidence badges
    expect(html).toContain('High');
    expect(html).toContain('Low');
    // Preview text
    expect(html).toContain('A user-facing crash in the checkout page');
    expect(html).toContain('Slow query in the dashboard');
  });

  it('shows "No auto-PRs opened yet" when prHistory is empty', () => {
    const html = renderStatusHtml(baseStatusData({ prHistory: [] }));
    expect(html).toContain('No auto-PRs opened yet');
  });

  it('renders PR history entries with their URL as <a href>', () => {
    const prs: PRHistoryEntry[] = [
      {
        issueId: 'sentry-123',
        prUrl: 'https://github.com/org/demo/pull/42',
        prNumber: 42,
        status: 'merged',
        outcome: 'merged',
        branch: 'fix/sentry-123',
        openedAt: '2026-05-09T12:00:00Z',
      },
      {
        issueId: 'sentry-456',
        prUrl: 'https://github.com/org/demo/pull/43',
        prNumber: 43,
        status: 'open',
        outcome: null,
        branch: 'fix/sentry-456',
        openedAt: '2026-05-10T08:00:00Z',
      },
    ];
    const html = renderStatusHtml(baseStatusData({ prHistory: prs }));
    expect(html).toMatch(/<a\s+href="https:\/\/github\.com\/org\/demo\/pull\/42"/);
    expect(html).toMatch(/<a\s+href="https:\/\/github\.com\/org\/demo\/pull\/43"/);
  });

  it('groups facts by entity (same-entity rows appear together)', () => {
    const facts: FactRow[] = [
      { entity: 'project', attribute: 'codename', value: 'phoenix', confirmed: true },
      { entity: 'project', attribute: 'started', value: '2025-01-01', confirmed: true },
      { entity: 'team', attribute: 'lead', value: 'Alice', confirmed: false },
    ];
    const html = renderStatusHtml(baseStatusData({ facts }));
    // Each entity name should appear at least once.
    expect(html).toContain('project');
    expect(html).toContain('team');
    // Both project facts should appear.
    expect(html).toContain('codename');
    expect(html).toContain('started');
    expect(html).toContain('phoenix');
    // The "project" group label should appear before "team" (rough grouping check).
    const projectIdx = html.indexOf('codename');
    const teamIdx = html.indexOf('lead');
    expect(projectIdx).toBeLessThan(teamIdx);
    // Both project rows should appear before any team row.
    const startedIdx = html.indexOf('started');
    expect(startedIdx).toBeLessThan(teamIdx);
  });

  it('shows "No facts recorded yet" when facts list is empty', () => {
    const html = renderStatusHtml(baseStatusData({ facts: [] }));
    expect(html).toContain('No facts recorded yet');
  });

  it('HTML-escapes user content (script tags rendered as text)', () => {
    const facts: FactRow[] = [
      {
        entity: 'note',
        attribute: 'content',
        value: '<script>alert("x")</script>',
        confirmed: false,
      },
    ];
    const html = renderStatusHtml(baseStatusData({ facts }));
    // Raw <script> must NOT appear in the rendered output (apart from intentional escaped text).
    expect(html).toContain('&lt;script&gt;');
    // Specifically the literal user-supplied script tag should NOT round-trip as HTML.
    expect(html).not.toContain('<script>alert("x")</script>');
  });

  it('produces a self-contained document with no <script> tags at all', () => {
    // Use rich data so all sections render content.
    const queries: DashboardQueryStatus[] = [
      {
        id: 'q1',
        label: 'Q1',
        connector: 'sentry',
        digestLine: 'digest',
        inlineBlock: 'block',
        data: {},
        status: 'ok',
        error: null,
      },
    ];
    const installed: InstalledAgentStatus[] = [
      {
        id: 'sentry-watcher',
        description: 'Polls Sentry for new issues',
        scheduleSummary: 'every 15m',
        state: 'running',
        lastRunAt: '2026-05-10T11:00:00Z',
        lastRunAge: '1h ago',
      },
    ];
    const html = renderStatusHtml(
      baseStatusData({
        dashboard: { refreshedAt: '2026-05-10T11:30:00Z', refreshedAge: '30m ago', queries },
        agents: {
          installed,
          available: [{ id: 'posthog-watcher', description: 'Watch PostHog funnels' }],
          recentProposals: [],
        },
        facts: [{ entity: 'x', attribute: 'y', value: 'z', confirmed: true }],
      })
    );
    expect(html).not.toMatch(/<script\b/i);
  });
});
