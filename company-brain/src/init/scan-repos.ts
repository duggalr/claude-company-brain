import { readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export interface ScanResult {
  /** True if the root path itself contains a .git/ directory. */
  rootIsRepo: boolean;
  /** Names (not full paths) of immediate subdirectories that contain .git/.
   *  Empty if rootIsRepo is true (we don't double-scan). */
  subdirs: string[];
}

export function scanForRepos(rootPath: string): ScanResult {
  if (existsSync(join(rootPath, '.git'))) {
    return { rootIsRepo: true, subdirs: [] };
  }

  const entries = readdirSync(rootPath);
  const subdirs: string[] = [];
  for (const name of entries) {
    if (name.startsWith('.')) continue; // skip hidden
    const full = join(rootPath, name);
    let isDir = false;
    try {
      isDir = statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (!isDir) continue;
    if (existsSync(join(full, '.git'))) {
      subdirs.push(name);
    }
  }
  return { rootIsRepo: false, subdirs };
}
