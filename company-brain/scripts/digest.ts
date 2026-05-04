#!/usr/bin/env -S npx tsx
import { resolve } from 'node:path';
import { appendFileSync } from 'node:fs';
import { formatDigest } from '../src/digest/format.js';

const projectPath = resolve(process.argv[2] ?? process.cwd());

// DEBUG (Phase 2 verification — remove once hook firing is confirmed):
// always log when this script runs, regardless of whether a brain exists.
try {
  appendFileSync(
    '/tmp/company-brain-hook.log',
    `${new Date().toISOString()} SessionStart digest fired — argv=${JSON.stringify(process.argv)} PWD=${process.env.PWD ?? '(unset)'} resolved=${projectPath}\n`
  );
} catch {
  // never let logging break the hook
}

const digest = formatDigest({ projectPath });

if (digest) {
  process.stdout.write(digest);
  if (!digest.endsWith('\n')) process.stdout.write('\n');
}

process.exit(0);
