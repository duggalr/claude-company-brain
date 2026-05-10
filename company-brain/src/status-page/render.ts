import type {
  StatusData,
  ConnectorStatus,
  DashboardStatus,
  DashboardQueryStatus,
  FunnelStatus,
  AccountsStatus,
  AccountRow,
  InstalledAgentStatus,
  ProposalSummary,
  PRHistoryEntry,
  FactRow,
} from './aggregate.js';

/* -------------------------------------------------------------------------- */
/* Style block                                                                */
/* -------------------------------------------------------------------------- */

const STYLE_BLOCK = `
:root {
  --bg: #f6f1e8;
  --bg-card: #fbf7ef;
  --bg-sunken: #efe8d9;
  --ink: #1f1a14;
  --ink-muted: #6d6256;
  --ink-faint: #9a8f7e;
  --border: #e3d9c5;
  --border-strong: #cdbfa3;
  --accent: #1a4d3a;
  --accent-soft: #3d6b5b;
  --accent-bg: #e1ebe2;
  --accent-bg-strong: #cfdecc;
  --warn: #a8472a;
  --warn-bg: #f4e4dc;
  --info-bg: #ece5d4;

  --font-display: 'Instrument Serif', 'Times New Roman', serif;
  --font-body: 'Newsreader', Georgia, serif;
  --font-mono: 'JetBrains Mono', ui-monospace, 'Courier New', monospace;

  --measure: 68ch;
  --measure-wide: 92ch;
}

* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-body);
  font-size: 18px;
  line-height: 1.7;
  font-weight: 400;
  -webkit-font-smoothing: antialiased;
  background-image: radial-gradient(rgba(31,26,20,0.025) 1px, transparent 1px);
  background-size: 3px 3px;
}
.shell { max-width: 1100px; margin: 0 auto; padding: 80px 32px 160px; }
@media (max-width: 720px) {
  .shell { padding: 48px 20px 96px; }
  body { font-size: 17px; }
}

.eyebrow {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--ink-muted);
  font-weight: 500;
}

.header { margin-bottom: 56px; padding-bottom: 32px; border-bottom: 1px solid var(--border); }
.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  border-radius: 999px;
  background: var(--accent-bg);
  border: 1px solid var(--accent-soft);
  color: var(--accent);
  font-family: var(--font-mono);
  font-size: 12px;
  letter-spacing: 0.05em;
}
.status-pill::before {
  content: '';
  width: 6px; height: 6px; border-radius: 50%;
  background: var(--accent);
}

h1.title {
  font-family: var(--font-display);
  font-size: 96px;
  line-height: 0.95;
  font-weight: 400;
  margin: 24px 0 16px;
  letter-spacing: -0.02em;
}
h1.title em { font-style: italic; color: var(--accent); }
@media (max-width: 720px) { h1.title { font-size: 64px; } }

.subtitle {
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.5;
  color: var(--ink-muted);
  margin: 0 0 32px;
  word-break: break-all;
}

.meta-strip {
  display: grid;
  grid-template-columns: repeat(2, auto);
  gap: 32px;
  margin-top: 24px;
  padding-top: 24px;
  border-top: 1px dashed var(--border-strong);
  font-family: var(--font-mono);
  font-size: 12px;
}
.meta-strip > div { display: flex; flex-direction: column; gap: 4px; }
.meta-strip .label { color: var(--ink-faint); font-size: 10px; letter-spacing: 0.18em; text-transform: uppercase; }
.meta-strip .value { color: var(--ink); font-weight: 500; word-break: break-word; }
@media (max-width: 720px) {
  .meta-strip { grid-template-columns: 1fr; gap: 16px; }
}

h2.section {
  font-family: var(--font-display);
  font-size: 44px;
  line-height: 1.1;
  font-weight: 400;
  margin: 80px 0 24px;
  display: flex;
  align-items: baseline;
  gap: 16px;
  letter-spacing: -0.01em;
}
h2.section .num {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-faint);
  letter-spacing: 0.1em;
}
h3 {
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 400;
  margin: 40px 0 12px;
  letter-spacing: -0.01em;
}
h4 {
  font-family: var(--font-body);
  font-size: 17px;
  font-weight: 600;
  margin: 24px 0 8px;
  letter-spacing: -0.005em;
}

p { margin: 0 0 18px; max-width: var(--measure); }
ul, ol { max-width: var(--measure-wide); padding-left: 24px; }
li { margin: 6px 0; }

code {
  font-family: var(--font-mono);
  font-size: 0.88em;
  background: var(--bg-sunken);
  padding: 2px 6px;
  border-radius: 3px;
  border: 1px solid var(--border);
}

a { color: var(--accent); }
a:hover { color: var(--accent-soft); }

/* Tags / badges */
.tag {
  display: inline-block;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.05em;
  padding: 2px 8px;
  border-radius: 3px;
  border: 1px solid var(--border);
  background: var(--bg-sunken);
  color: var(--ink-muted);
  margin-right: 6px;
  vertical-align: middle;
}
.tag.shipped { background: var(--accent-bg); color: var(--accent); border-color: var(--accent-soft); }
.tag.next { background: #f1ead8; color: #7a6628; border-color: #d6c478; }
.tag.later { background: var(--bg-sunken); color: var(--ink-muted); }
.tag.design { background: var(--warn-bg); color: var(--warn); border-color: #d6a896; }

/* Agent state badges */
.tag.running { background: var(--accent-bg); color: var(--accent); border-color: var(--accent-soft); }
.tag.paused { background: #f1ead8; color: #7a6628; border-color: #d6c478; }
.tag.error { background: var(--warn-bg); color: var(--warn); border-color: #d6a896; }
.tag.idle { background: var(--bg-sunken); color: var(--ink-muted); }

/* Confidence badges */
.confidence-high { background: var(--accent-bg); color: var(--accent); border-color: var(--accent-soft); }
.confidence-medium { background: #f1ead8; color: #7a6628; border-color: #d6c478; }
.confidence-low { background: var(--bg-sunken); color: var(--ink-muted); }

/* Connector rows */
.connector-list {
  list-style: none;
  padding: 0;
  margin: 24px 0;
  max-width: var(--measure-wide);
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-card);
  overflow: hidden;
}
.connector-row {
  display: grid;
  grid-template-columns: 32px 160px 1fr;
  gap: 12px;
  padding: 12px 18px;
  align-items: baseline;
  border-bottom: 1px dashed var(--border);
  font-family: var(--font-mono);
  font-size: 13px;
}
.connector-row:last-child { border-bottom: none; }
.connector-row .icon { font-size: 14px; line-height: 1; }
.connector-row .label { font-weight: 500; color: var(--ink); }
.connector-row .scope { color: var(--ink-muted); word-break: break-word; }
.connector-icon-wired { color: var(--accent); }
.connector-icon-partial { color: var(--warn); }
.connector-icon-not-configured { color: var(--ink-faint); }
.connector-icon-roadmap { color: var(--ink-faint); }

/* Dashboard */
.dashboard-meta {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-faint);
  margin: 0 0 16px;
}
.dashboard-empty {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--ink-muted);
  background: var(--info-bg);
  border-left: 3px solid var(--border-strong);
  border-radius: 0 6px 6px 0;
  padding: 14px 18px;
  margin: 12px 0 24px;
  max-width: var(--measure-wide);
}
details.dashboard-query {
  border: 1px solid var(--border);
  background: var(--bg-card);
  border-radius: 6px;
  margin: 8px 0;
  max-width: var(--measure-wide);
}
details.dashboard-query > summary {
  cursor: pointer;
  padding: 12px 18px;
  list-style: none;
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--ink);
  display: flex;
  align-items: baseline;
  gap: 10px;
}
details.dashboard-query > summary::-webkit-details-marker { display: none; }
details.dashboard-query > summary::before {
  content: '▸';
  color: var(--ink-faint);
  font-size: 11px;
  transition: transform 0.15s ease;
}
details.dashboard-query[open] > summary::before { transform: rotate(90deg); }
details.dashboard-query[open] > summary { border-bottom: 1px dashed var(--border); }
details.dashboard-query .digest-line { flex: 1; }
.dashboard-query-body { padding: 14px 18px; }
.dashboard-query-body pre {
  background: var(--bg-sunken);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 12px 14px;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.5;
  margin: 0;
  max-height: 400px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
details.dashboard-query-data {
  margin-top: 10px;
}
details.dashboard-query-data > summary {
  cursor: pointer;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--ink-faint);
  padding: 4px 0;
}
details.dashboard-query-data > summary::-webkit-details-marker { display: none; }
details.dashboard-query-data > summary::before {
  content: '▸ ';
  color: var(--ink-faint);
}
details.dashboard-query-data[open] > summary::before { content: '▾ '; }
details.dashboard-query-data pre {
  margin-top: 8px;
  max-height: 320px;
}
.query-error, .query-skipped {
  font-family: var(--font-mono);
  font-size: 13px;
  padding: 12px 18px;
  margin: 8px 0;
  border: 1px solid var(--border);
  border-radius: 6px;
  max-width: var(--measure-wide);
}
.query-error { color: var(--warn); border-color: #d6a896; background: var(--warn-bg); }
.query-skipped { color: var(--ink-muted); background: var(--bg-card); }

/* Funnel */
.funnel-note {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-muted);
  background: var(--info-bg);
  border-left: 3px solid var(--border-strong);
  border-radius: 0 6px 6px 0;
  padding: 12px 16px;
  margin: 0 0 24px;
  max-width: var(--measure-wide);
  line-height: 1.55;
}
.funnel {
  max-width: var(--measure-wide);
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 28px 24px 20px;
  margin-bottom: 32px;
}
.funnel-step + .funnel-step { margin-top: 18px; padding-top: 18px; border-top: 1px dashed var(--border); }
.funnel-row {
  display: grid;
  grid-template-columns: 180px 1fr 140px;
  gap: 16px;
  align-items: center;
}
.funnel-label {
  font-family: var(--font-display);
  font-size: 22px;
  letter-spacing: -0.01em;
  color: var(--ink);
}
.funnel-bar-track {
  position: relative;
  height: 36px;
  background: var(--bg-sunken);
  border-radius: 4px;
  overflow: hidden;
  border: 1px solid var(--border);
}
.funnel-bar {
  height: 100%;
  background: linear-gradient(90deg, var(--accent) 0%, var(--accent-soft) 100%);
  border-radius: 3px 0 0 3px;
  transition: width 0.4s cubic-bezier(.2,.7,.2,1);
}
.funnel-figures {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
}
.funnel-count {
  font-family: var(--font-display);
  font-size: 28px;
  font-weight: 400;
  color: var(--ink);
  line-height: 1;
}
.funnel-percent {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--ink-muted);
  text-transform: uppercase;
}
.funnel-meta {
  margin-top: 6px;
  margin-left: 196px;
  display: flex;
  gap: 14px;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.04em;
  color: var(--ink-muted);
}
.funnel-meta .conv { color: var(--accent); }
.funnel-meta .dropoff { color: var(--warn); }
.funnel-source {
  margin-top: 6px;
  margin-left: 196px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.04em;
  color: var(--ink-faint);
  text-transform: uppercase;
}
@media (max-width: 720px) {
  .funnel { padding: 20px 16px 14px; }
  .funnel-row { grid-template-columns: 1fr; gap: 6px; }
  .funnel-figures { flex-direction: row; align-items: baseline; gap: 10px; }
  .funnel-meta, .funnel-source { margin-left: 0; }
}

/* Accounts */
.accounts-meta {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-faint);
  margin: 0 0 16px;
}
.accounts-table-wrap {
  max-width: var(--measure-wide);
  overflow-x: auto;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 8px;
  margin-bottom: 32px;
}
table.accounts-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--font-mono);
  font-size: 13px;
}
table.accounts-table thead th {
  text-align: left;
  padding: 12px 14px;
  font-weight: 500;
  font-size: 10px;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--ink-faint);
  background: var(--bg-sunken);
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
table.accounts-table thead th.num, table.accounts-table tbody td.num { text-align: right; }
table.accounts-table tbody td {
  padding: 12px 14px;
  border-bottom: 1px dashed var(--border);
  vertical-align: top;
  color: var(--ink);
}
table.accounts-table tbody tr:last-child td { border-bottom: none; }
table.accounts-table tbody tr.founder { background: rgba(231, 217, 178, 0.18); }
table.accounts-table tbody tr.founder td { color: var(--ink-muted); }
.account-email { font-family: var(--font-mono); font-size: 13px; word-break: break-all; }
.account-name { color: var(--ink-muted); font-size: 11px; margin-top: 2px; }
.account-when { white-space: nowrap; }
.account-when .abs { color: var(--ink); }
.account-when .rel { color: var(--ink-faint); font-size: 11px; display: block; margin-top: 2px; }
.account-cards-total { font-family: var(--font-display); font-size: 18px; line-height: 1; color: var(--ink); }
.account-cards-24h { color: var(--accent); font-size: 11px; display: block; margin-top: 4px; }
.account-cards-zero { color: var(--ink-faint); }
.account-tag-founder {
  display: inline-block;
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--ink-muted);
  background: var(--bg-sunken);
  border: 1px solid var(--border);
  border-radius: 3px;
  padding: 2px 6px;
  margin-left: 6px;
}
@media (max-width: 720px) {
  table.accounts-table { font-size: 12px; }
  table.accounts-table thead th, table.accounts-table tbody td { padding: 10px 8px; }
}

/* Agents */
.agent-list, .available-list, .proposal-list {
  list-style: none;
  padding: 0;
  margin: 16px 0 32px;
  max-width: var(--measure-wide);
}
.agent-row {
  padding: 14px 18px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 6px;
  margin-bottom: 8px;
}
.agent-row .head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}
.agent-row .id {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
}
.agent-row .schedule {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-faint);
}
.agent-row .desc {
  font-size: 15px;
  color: var(--ink-muted);
  margin: 4px 0 0;
  max-width: none;
}
.agent-row .last-run {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-faint);
  margin-top: 6px;
}
.available-row {
  padding: 10px 18px;
  border-bottom: 1px dashed var(--border);
  font-size: 15px;
  color: var(--ink-muted);
}
.available-row:last-child { border-bottom: none; }
.available-row .id {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--ink);
  margin-right: 12px;
}
.proposal-card {
  padding: 14px 18px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-left: 3px solid var(--border-strong);
  border-radius: 6px;
  margin-bottom: 8px;
}
.proposal-card.confidence-card-high { border-left-color: var(--accent); }
.proposal-card.confidence-card-medium { border-left-color: #d6c478; }
.proposal-card.confidence-card-low { border-left-color: var(--border-strong); }
.proposal-card .head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}
.proposal-card .filename {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--ink);
}
.proposal-card .age {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-faint);
}
.proposal-card .preview {
  font-size: 15px;
  color: var(--ink-muted);
  margin: 4px 0 0;
  max-width: none;
}
.empty-message {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--ink-muted);
  padding: 12px 0;
}

/* PR table */
.pr-table {
  width: 100%;
  max-width: var(--measure-wide);
  border-collapse: collapse;
  margin: 16px 0 32px;
  font-size: 14px;
}
.pr-table th, .pr-table td {
  text-align: left;
  padding: 10px 14px;
  border-bottom: 1px dashed var(--border);
  font-family: var(--font-mono);
  font-size: 12px;
  vertical-align: top;
}
.pr-table th {
  font-size: 10px;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: var(--ink-faint);
  font-weight: 500;
  border-bottom: 1px solid var(--border-strong);
}
.pr-table td a { word-break: break-all; }

/* Facts */
.facts-list {
  list-style: none;
  padding: 0;
  margin: 16px 0 32px;
  max-width: var(--measure-wide);
}
.facts-group {
  margin-bottom: 18px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.facts-group .entity-header {
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--ink-faint);
  padding: 10px 18px;
  background: var(--bg-sunken);
  border-bottom: 1px dashed var(--border);
}
.fact-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 12px;
  padding: 8px 18px;
  border-bottom: 1px dashed var(--border);
  align-items: baseline;
}
.fact-row:last-child { border-bottom: none; }
.fact-row .pair {
  font-family: var(--font-mono);
  font-size: 13px;
  color: var(--ink);
  word-break: break-word;
}
.fact-row .pair .attr { color: var(--ink-muted); }
.fact-row .pair .val { color: var(--ink); }

footer {
  margin-top: 96px;
  padding-top: 24px;
  border-top: 1px solid var(--border);
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-faint);
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
}
`;

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generatedDate(generatedAt: string): string {
  // Render YYYY-MM-DD portion of an ISO timestamp; fall back to the raw string.
  const m = generatedAt.match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : generatedAt;
}

/* -------------------------------------------------------------------------- */
/* Section renderers                                                          */
/* -------------------------------------------------------------------------- */

function renderHeader(data: StatusData): string {
  const repos = data.project.repos;
  const reposValue =
    repos.length === 0
      ? '—'
      : repos
          .map((r) => esc(r.slug))
          .join(', ');
  return `
  <header class="header">
    <span class="status-pill">Brain Snapshot &middot; ${esc(generatedDate(data.project.generatedAt))}</span>
    <h1 class="title">${esc(data.project.slug)}<em>.</em></h1>
    <p class="subtitle">${esc(data.project.rootPath)}</p>
    <div class="meta-strip">
      <div><span class="label">Repos</span><span class="value">${reposValue}</span></div>
      <div><span class="label">Generated</span><span class="value">${esc(data.project.generatedAt)}</span></div>
    </div>
  </header>`;
}

function connectorIcon(c: ConnectorStatus): { glyph: string; cls: string } {
  switch (c.tag) {
    case 'wired':
      return { glyph: '✓', cls: 'connector-icon-wired' };
    case 'partial':
      return { glyph: '⚠', cls: 'connector-icon-partial' };
    case 'not_configured':
      return { glyph: '○', cls: 'connector-icon-not-configured' };
    case 'roadmap':
      return { glyph: '🛣', cls: 'connector-icon-roadmap' };
  }
}

function renderConnectors(data: StatusData, num: string): string {
  const rows = data.connectors
    .map((c) => {
      const { glyph, cls } = connectorIcon(c);
      return `      <li class="connector-row">
        <span class="icon ${cls}">${glyph}</span>
        <span class="label">${esc(c.label)}</span>
        <span class="scope">${esc(c.scopeNote)}</span>
      </li>`;
    })
    .join('\n');

  return `
  <section id="connectors">
    <h2 class="section"><span class="num">${num}</span>Connectors</h2>
    <ul class="connector-list">
${rows}
    </ul>
  </section>`;
}

function renderDashboardQuery(q: DashboardQueryStatus): string {
  if (q.status === 'error') {
    return `    <div class="query-error">⚠ ${esc(q.label)} — ${esc(q.error ?? 'error')}</div>`;
  }
  if (q.status === 'skipped') {
    return `    <div class="query-skipped">○ ${esc(q.label)} — ${esc(q.error ?? 'skipped')}</div>`;
  }
  const digest = q.digestLine ?? q.label;
  const inline = q.inlineBlock ?? '';
  let raw: string;
  try {
    raw = JSON.stringify(q.data, null, 2);
  } catch {
    raw = '[unserialisable data]';
  }
  return `    <details class="dashboard-query">
      <summary><span class="digest-line">${esc(digest)}</span></summary>
      <div class="dashboard-query-body">
        <pre>${esc(inline)}</pre>
        <details class="dashboard-query-data">
          <summary>raw data</summary>
          <pre>${esc(raw)}</pre>
        </details>
      </div>
    </details>`;
}

function renderDashboard(data: StatusData, num: string): string {
  const dash: DashboardStatus | null = data.dashboard;
  let body: string;
  if (!dash) {
    body = `    <div class="dashboard-empty">No dashboard config yet. Run <code>/company-brain:dashboard --refresh</code> to set up.</div>`;
  } else if (dash.queries.length === 0) {
    body = `    <p class="dashboard-meta">Refreshed ${esc(dash.refreshedAge)}</p>
    <div class="dashboard-empty">No dashboard queries configured.</div>`;
  } else {
    const queryHtml = dash.queries.map(renderDashboardQuery).join('\n');
    body = `    <p class="dashboard-meta">Refreshed ${esc(dash.refreshedAge)}</p>
${queryHtml}`;
  }
  return `
  <section id="dashboard">
    <h2 class="section"><span class="num">${num}</span>Dashboard</h2>
${body}
  </section>`;
}

function renderFunnel(data: StatusData, num: string): string {
  const f: FunnelStatus | null = data.funnel;
  if (!f || f.steps.length === 0) return '';
  const top = f.steps[0]?.count ?? 0;
  const stepsHtml = f.steps
    .map((step, i) => {
      const widthPct = top > 0 ? Math.max(2, (step.count / top) * 100) : 2;
      const overallPct = top > 0 ? (step.count / top) * 100 : 0;
      const prev = i > 0 ? f.steps[i - 1].count : null;
      const fromPrevPct = prev !== null && prev > 0 ? (step.count / prev) * 100 : null;
      const dropOff = prev !== null ? prev - step.count : null;
      const metaLine =
        i > 0 && fromPrevPct !== null
          ? `        <div class="funnel-meta">
          <span class="conv">${fromPrevPct.toFixed(0)}% continued from ${esc(f.steps[i - 1].label)}</span>
          ${dropOff !== null && dropOff > 0 ? `<span class="dropoff">−${dropOff} dropped off</span>` : ''}
        </div>`
          : '';
      return `      <div class="funnel-step">
        <div class="funnel-row">
          <div class="funnel-label">${esc(step.label)}</div>
          <div class="funnel-bar-track"><div class="funnel-bar" style="width:${widthPct.toFixed(1)}%"></div></div>
          <div class="funnel-figures">
            <span class="funnel-count">${step.count.toLocaleString()}</span>
            <span class="funnel-percent">${overallPct.toFixed(0)}% of visitors</span>
          </div>
        </div>
${metaLine}
        <div class="funnel-source">${esc(step.source)}</div>
      </div>`;
    })
    .join('\n');
  const noteHtml = f.windowNote ? `    <p class="funnel-note">${esc(f.windowNote)}</p>` : '';
  const refreshedHtml = f.refreshedAge
    ? `    <p class="dashboard-meta">${esc(f.label)} · refreshed ${esc(f.refreshedAge)}</p>`
    : `    <p class="dashboard-meta">${esc(f.label)}</p>`;
  return `
  <section id="funnel">
    <h2 class="section"><span class="num">${num}</span>Funnel</h2>
${refreshedHtml}
${noteHtml}
    <div class="funnel">
${stepsHtml}
    </div>
  </section>`;
}

function formatWhen(iso: string | null): { abs: string; rel: string } {
  if (!iso) return { abs: '—', rel: '' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { abs: iso, rel: '' };
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = d.getUTCDate();
  const year = d.getUTCFullYear();
  const hours = String(d.getUTCHours()).padStart(2, '0');
  const mins = String(d.getUTCMinutes()).padStart(2, '0');
  return { abs: `${month} ${day}, ${year} · ${hours}:${mins} UTC`, rel: '' };
}

function renderAccountRow(a: AccountRow): string {
  const created = formatWhen(a.createdAt);
  const lastSeen = formatWhen(a.lastSignInAt);
  const cards24hLine =
    a.cards24h > 0 ? `<span class="account-cards-24h">+${a.cards24h} in 24h</span>` : '';
  const totalCardsCell =
    a.totalCards === 0
      ? `<span class="account-cards-total account-cards-zero">0</span>`
      : `<span class="account-cards-total">${a.totalCards.toLocaleString()}</span>${cards24hLine}`;
  const founderTag = a.isFounder
    ? ` <span class="account-tag-founder">founder</span>`
    : '';
  const displayName = a.displayName || '—';
  return `        <tr class="${a.isFounder ? 'founder' : ''}">
          <td>
            <div class="account-email">${esc(a.email)}${founderTag}</div>
            <div class="account-name">${esc(displayName)}</div>
          </td>
          <td class="account-when">
            <span class="abs">${esc(created.abs)}</span>
            <span class="rel">${esc(a.createdAge)}</span>
          </td>
          <td class="num">${totalCardsCell}</td>
          <td class="account-when">
            <span class="abs">${esc(lastSeen.abs)}</span>
            <span class="rel">${esc(a.lastSignInAge ?? '')}</span>
          </td>
        </tr>`;
}

function renderAccounts(data: StatusData, num: string): string {
  const a: AccountsStatus | null = data.accounts;
  if (!a || a.accounts.length === 0) return '';
  const meta = `${a.publicCount} public · ${a.founderCount} founder${a.founderCount === 1 ? '' : 's'} · sorted by created date (newest first)`;
  const refreshedHtml = a.refreshedAge
    ? `    <p class="accounts-meta">${esc(meta)} · refreshed ${esc(a.refreshedAge)}</p>`
    : `    <p class="accounts-meta">${esc(meta)}</p>`;
  const rows = a.accounts.map(renderAccountRow).join('\n');
  return `
  <section id="accounts">
    <h2 class="section"><span class="num">${num}</span>Accounts</h2>
${refreshedHtml}
    <div class="accounts-table-wrap">
      <table class="accounts-table">
        <thead>
          <tr>
            <th>Account</th>
            <th>Created</th>
            <th class="num">Cards</th>
            <th>Last seen</th>
          </tr>
        </thead>
        <tbody>
${rows}
        </tbody>
      </table>
    </div>
  </section>`;
}

function agentStateBadge(state: InstalledAgentStatus['state']): string {
  switch (state) {
    case 'running':
      return `<span class="tag running">✓ running</span>`;
    case 'paused':
      return `<span class="tag paused">⏸ paused</span>`;
    case 'error':
      return `<span class="tag error">⚠ error</span>`;
    case 'not_loaded':
      return `<span class="tag idle">○ not loaded</span>`;
  }
}

function renderInstalledAgent(a: InstalledAgentStatus): string {
  const lastRun = a.lastRunAge
    ? `<div class="last-run">Last run: ${esc(a.lastRunAge)}</div>`
    : `<div class="last-run">No runs recorded yet</div>`;
  return `      <li class="agent-row">
        <div class="head">
          ${agentStateBadge(a.state)}
          <span class="id">${esc(a.id)}</span>
          <span class="schedule">${esc(a.scheduleSummary)}</span>
        </div>
        <p class="desc">${esc(a.description)}</p>
        ${lastRun}
      </li>`;
}

function renderAvailableAgent(a: { id: string; description: string }): string {
  return `      <li class="available-row"><span class="id">${esc(a.id)}</span>${esc(a.description)}</li>`;
}

function confidenceBadge(c: ProposalSummary['confidence']): string {
  if (c === 'High') return `<span class="tag confidence-high">High</span>`;
  if (c === 'Medium') return `<span class="tag confidence-medium">Medium</span>`;
  if (c === 'Low') return `<span class="tag confidence-low">Low</span>`;
  return `<span class="tag idle">—</span>`;
}

function proposalCardClass(c: ProposalSummary['confidence']): string {
  if (c === 'High') return 'confidence-card-high';
  if (c === 'Medium') return 'confidence-card-medium';
  if (c === 'Low') return 'confidence-card-low';
  return '';
}

function renderProposal(p: ProposalSummary): string {
  return `      <li class="proposal-card ${proposalCardClass(p.confidence)}">
        <div class="head">
          ${confidenceBadge(p.confidence)}
          <span class="filename">${esc(p.filename)}</span>
          <span class="age">${esc(p.ageRelative)}</span>
        </div>
        <p class="preview">${esc(p.preview)}</p>
      </li>`;
}

function renderAgents(data: StatusData, num: string): string {
  const { installed, available, recentProposals } = data.agents;

  const installedBlock =
    installed.length === 0
      ? `    <p class="empty-message">(none installed)</p>`
      : `    <ul class="agent-list">
${installed.map(renderInstalledAgent).join('\n')}
    </ul>`;

  const availableBlock =
    available.length === 0
      ? `    <p class="empty-message">(no additional pre-built agents)</p>`
      : `    <ul class="available-list">
${available.map(renderAvailableAgent).join('\n')}
    </ul>`;

  const proposalsBlock =
    recentProposals.length === 0
      ? `    <p class="empty-message">No proposals in the last 7 days.</p>`
      : `    <ul class="proposal-list">
${recentProposals.map(renderProposal).join('\n')}
    </ul>`;

  return `
  <section id="agents">
    <h2 class="section"><span class="num">${num}</span>Agents</h2>
    <h3>Installed</h3>
${installedBlock}
    <h3>Available</h3>
${availableBlock}
    <h3>Recent proposals</h3>
${proposalsBlock}
  </section>`;
}

function renderPRs(data: StatusData, num: string): string {
  if (data.prHistory.length === 0) {
    return `
  <section id="prs">
    <h2 class="section"><span class="num">${num}</span>Sentry auto-PRs</h2>
    <p class="empty-message">No auto-PRs opened yet.</p>
  </section>`;
  }
  const rows = data.prHistory
    .map((pr: PRHistoryEntry) => {
      return `        <tr>
          <td>${esc(pr.issueId)}</td>
          <td><a href="${esc(pr.prUrl)}" target="_blank" rel="noopener noreferrer">#${esc(String(pr.prNumber))}</a></td>
          <td>${esc(pr.status)}</td>
          <td>${esc(pr.openedAt)}</td>
        </tr>`;
    })
    .join('\n');
  return `
  <section id="prs">
    <h2 class="section"><span class="num">${num}</span>Sentry auto-PRs</h2>
    <table class="pr-table">
      <thead>
        <tr><th>Issue</th><th>PR</th><th>Status</th><th>Opened</th></tr>
      </thead>
      <tbody>
${rows}
      </tbody>
    </table>
  </section>`;
}

function renderFacts(data: StatusData, num: string): string {
  if (data.facts.length === 0) {
    return `
  <section id="facts">
    <h2 class="section"><span class="num">${num}</span>Project facts</h2>
    <p class="empty-message">No facts recorded yet.</p>
  </section>`;
  }

  // Group by entity, preserving incoming order (already sorted by entity then attribute).
  const groups: { entity: string; rows: FactRow[] }[] = [];
  const groupIndex = new Map<string, number>();
  for (const f of data.facts) {
    let idx = groupIndex.get(f.entity);
    if (idx === undefined) {
      idx = groups.length;
      groupIndex.set(f.entity, idx);
      groups.push({ entity: f.entity, rows: [] });
    }
    groups[idx].rows.push(f);
  }

  const groupHtml = groups
    .map((g) => {
      const rows = g.rows
        .map((f) => {
          const badge = f.confirmed
            ? `<span class="tag shipped">confirmed</span>`
            : `<span class="tag later">unconfirmed</span>`;
          return `        <li class="fact-row">
          <span class="pair"><span class="attr">${esc(g.entity)}.${esc(f.attribute)}</span> = <span class="val">${esc(f.value)}</span></span>
          ${badge}
        </li>`;
        })
        .join('\n');
      return `    <div class="facts-group">
      <div class="entity-header">${esc(g.entity)}</div>
      <ul class="facts-list" style="margin:0">
${rows}
      </ul>
    </div>`;
    })
    .join('\n');

  return `
  <section id="facts">
    <h2 class="section"><span class="num">${num}</span>Project facts</h2>
${groupHtml}
  </section>`;
}

function renderFooter(data: StatusData): string {
  return `
  <footer>
    <span>Generated by <code>/company-brain:status-page</code> &middot; re-run to refresh</span>
    <span>${esc(data.project.generatedAt)}</span>
  </footer>`;
}

/* -------------------------------------------------------------------------- */
/* Entry point                                                                */
/* -------------------------------------------------------------------------- */

export function renderStatusHtml(data: StatusData): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Company Brain — ${esc(data.project.slug)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Newsreader:ital,opsz,wght@0,6..72,300..700;1,6..72,300..700&family=JetBrains+Mono:ital,wght@0,400;0,500;0,700;1,400&display=swap" rel="stylesheet">
<style>${STYLE_BLOCK}</style>
</head>
<body>
<div class="shell">
${renderHeader(data)}
${(() => {
  const sections: string[] = [];
  let n = 1;
  const next = (): string => String(n++).padStart(2, '0');
  sections.push(renderConnectors(data, next()));
  if (data.funnel) sections.push(renderFunnel(data, next()));
  if (data.accounts) sections.push(renderAccounts(data, next()));
  sections.push(renderDashboard(data, next()));
  sections.push(renderAgents(data, next()));
  sections.push(renderPRs(data, next()));
  sections.push(renderFacts(data, next()));
  return sections.join('\n');
})()}
${renderFooter(data)}
</div>
</body>
</html>
`;
}
