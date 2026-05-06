#!/usr/bin/env -S npx tsx
/**
 * Reads a WatcherSummary JSON object from stdin, sends a Resend email
 * if any issues were triaged. Reads RESEND_API_KEY, NOTIFY_TO_EMAIL,
 * NOTIFY_FROM_EMAIL from env (loaded by the wrapper from ~/.company-brain/secrets.env).
 */
import { readFileSync } from 'node:fs';

export interface TriageEntry {
  id: string;
  title: string;
  confidence: 'High' | 'Medium' | 'Low';
  hypothesis_summary: string;
  proposal_path: string;
  trigger: 'new' | 'escalating';
}

export interface SkipEntry {
  id: string;
  reason: string;
}

export interface WatcherSummary {
  status: string;
  project: string;
  ran_at: string;
  triaged: TriageEntry[];
  skipped: SkipEntry[];
  errors: unknown[];
}

export interface NotifyConfig {
  apiKey: string;
  to: string;
  from: string;
}

export interface NotifyResult {
  sent: boolean;
  error?: string;
}

export function formatEmailSubject(summary: WatcherSummary): string {
  const n = summary.triaged.length;
  const word = n === 1 ? 'issue' : 'issues';
  return `[company-brain] ${summary.project}: ${n} new Sentry ${word} triaged`;
}

export function formatEmailBody(summary: WatcherSummary): string {
  const lines: string[] = [];
  lines.push(`The watcher agent triaged ${summary.triaged.length} new/escalating issue(s) for ${summary.project}:`);
  lines.push('');

  summary.triaged.forEach((t, i) => {
    const triggerNote = t.trigger === 'escalating' ? ' (escalating)' : '';
    lines.push(`${i + 1}. issue-${t.id} — ${t.title}${triggerNote} (${t.confidence} confidence)`);
    lines.push(`   Hypothesis: ${t.hypothesis_summary}`);
    lines.push(`   Proposal: ${t.proposal_path}`);
    lines.push('');
  });

  lines.push(`Run /company-brain:dashboard in ${summary.project} for current state.`);
  lines.push('');
  lines.push(`— company-brain agent at ${summary.ran_at}`);
  return lines.join('\n');
}

export async function sendNotification(summary: WatcherSummary, config: NotifyConfig): Promise<NotifyResult> {
  if (summary.triaged.length === 0) {
    return { sent: false };
  }

  const body = {
    from: config.from,
    to: [config.to],
    subject: formatEmailSubject(summary),
    text: formatEmailBody(summary),
  };

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const errText = response.text ? await response.text() : '';
      return { sent: false, error: `Resend ${response.status}: ${errText}` };
    }

    return { sent: true };
  } catch (e) {
    return { sent: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function main() {
  const stdinText = readFileSync(0, 'utf8').trim();
  let summary: WatcherSummary;
  try {
    summary = JSON.parse(stdinText);
  } catch (e) {
    console.error('notify-email: invalid JSON on stdin');
    process.exit(1);
  }

  if (!summary || typeof summary !== 'object' || !Array.isArray(summary.triaged) || typeof summary.project !== 'string') {
    console.error('notify-email: malformed WatcherSummary on stdin (missing required fields)');
    process.exit(1);
  }

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFY_TO_EMAIL;
  const from = process.env.NOTIFY_FROM_EMAIL ?? 'onboarding@resend.dev';

  if (!apiKey || !to) {
    console.error('notify-email: missing RESEND_API_KEY or NOTIFY_TO_EMAIL');
    process.exit(1);
  }

  const result = await sendNotification(summary, { apiKey, to, from });
  if (result.sent) {
    console.log(`notify-email: sent for ${summary.triaged.length} issue(s)`);
  } else if (result.error) {
    console.error(`notify-email: failed — ${result.error}`);
    process.exit(1);
  } else {
    console.log('notify-email: skipped (no issues triaged)');
  }
}

// Only run main if invoked directly (not when imported by tests)
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
