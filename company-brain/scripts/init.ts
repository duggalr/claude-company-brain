#!/usr/bin/env -S npx tsx
import { runInit } from '../src/init/run.js';
import { resolve } from 'node:path';

const projectPath = resolve(process.argv[2] ?? process.cwd());

try {
  const result = await runInit({ projectPath });
  console.log(result.summary);
  console.error(`\n[company-brain] init complete — ${result.factCount} fact(s) written to ${projectPath}/.company-brain/facts.sqlite`);
} catch (err) {
  console.error(`[company-brain] init failed:`, err);
  process.exit(1);
}
