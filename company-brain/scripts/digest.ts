#!/usr/bin/env -S npx tsx
import { resolve } from 'node:path';
import { formatDigest } from '../src/digest/format.js';

const projectPath = resolve(process.argv[2] ?? process.cwd());
const digest = formatDigest({ projectPath });

if (digest) {
  // Wrap in Claude Code's structured hook output envelope so the digest is
  // injected as additional context for Claude in the session preamble.
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: digest,
      },
    }) + '\n'
  );
}

process.exit(0);
