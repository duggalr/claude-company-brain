#!/usr/bin/env -S npx tsx
/**
 * CLI wrapper for the status page generator.
 * Reads all per-project state, renders an HTML snapshot, writes to disk.
 *
 * Usage:
 *   render-status.ts <project-path> --plugin-path <plugin-path>
 *
 * Exit codes:
 *   0 — wrote file, printed path on stdout
 *   1 — runtime error (read failure, parse error)
 *   2 — usage error (missing args)
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { aggregateStatus } from '../src/status-page/aggregate.js';
import { renderStatusHtml } from '../src/status-page/render.js';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const projectPath = args[0];
  const pluginPathFlagIndex = args.indexOf('--plugin-path');
  const pluginPath = pluginPathFlagIndex >= 0 ? args[pluginPathFlagIndex + 1] : '';

  if (!projectPath) {
    console.error('usage: render-status.ts <project-path> --plugin-path <plugin-path>');
    process.exit(2);
  }
  if (!pluginPath) {
    console.error('error: --plugin-path is required');
    process.exit(2);
  }

  const data = await aggregateStatus({ projectPath, pluginPath });
  const html = renderStatusHtml(data);
  const outPath = join(projectPath, '.company-brain', 'status.html');
  writeFileSync(outPath, html, 'utf8');
  console.log(outPath);
}

main().catch((e) => {
  console.error(`render-status: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
