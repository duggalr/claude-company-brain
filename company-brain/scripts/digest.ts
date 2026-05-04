#!/usr/bin/env -S npx tsx
import { resolve } from 'node:path';
import { formatDigest } from '../src/digest/format.js';

const projectPath = resolve(process.argv[2] ?? process.cwd());
const digest = formatDigest({ projectPath });

if (digest) {
  process.stdout.write(digest);
  if (!digest.endsWith('\n')) process.stdout.write('\n');
}

process.exit(0);
