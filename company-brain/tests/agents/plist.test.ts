import { describe, it, expect } from 'vitest';
import { generatePlist, plistFilename, type PlistConfig } from '../../src/agents/plist.js';

const BASE_CONFIG: PlistConfig = {
  agent: {
    id: 'sentry-watcher',
    description: 'd',
    prompt: '/company-brain:sentry-watcher',
    schedule: { type: 'interval', seconds: 900 },
    budget_usd_per_run: 1.0,
    notify_via: 'email',
    authority: 'read_only',
  },
  pluginPath: '/Users/rahul/plugins/company-brain',
  projectPath: '/Users/rahul/projects/joygram',
  projectSlug: 'joygram',
  homeDir: '/Users/rahul',
  path: '/Users/rahul/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin',
};

describe('generatePlist', () => {
  it('produces a valid plist XML with the right Label', () => {
    const xml = generatePlist(BASE_CONFIG);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('<plist version="1.0">');
    expect(xml).toContain('<key>Label</key>');
    expect(xml).toContain('<string>com.companybrain.sentry-watcher.joygram</string>');
  });

  it('includes the wrapper script path and project path in ProgramArguments', () => {
    const xml = generatePlist(BASE_CONFIG);
    expect(xml).toContain('<key>ProgramArguments</key>');
    expect(xml).toContain('<string>/Users/rahul/.company-brain/scripts/sentry-watcher.sh</string>');
    expect(xml).toContain('<string>/Users/rahul/projects/joygram</string>');
  });

  it('uses StartInterval for interval schedules', () => {
    const xml = generatePlist(BASE_CONFIG);
    expect(xml).toContain('<key>StartInterval</key>');
    expect(xml).toContain('<integer>900</integer>');
  });

  it('throws on cron schedules (deferred to v1.5)', () => {
    const cronConfig: PlistConfig = {
      ...BASE_CONFIG,
      agent: {
        ...BASE_CONFIG.agent,
        schedule: { type: 'cron', expression: '0 9 * * *' },
      },
    };
    expect(() => generatePlist(cronConfig)).toThrow(/cron/i);
  });

  it('includes RunAtLoad', () => {
    const xml = generatePlist(BASE_CONFIG);
    expect(xml).toContain('<key>RunAtLoad</key>');
    expect(xml).toContain('<true/>');
  });

  it('includes log paths', () => {
    const xml = generatePlist(BASE_CONFIG);
    expect(xml).toContain('<key>StandardOutPath</key>');
    expect(xml).toContain('<string>/Users/rahul/.company-brain-logs/sentry-watcher-joygram.out</string>');
    expect(xml).toContain('<key>StandardErrorPath</key>');
    expect(xml).toContain('<string>/Users/rahul/.company-brain-logs/sentry-watcher-joygram.err</string>');
  });

  it('embeds the captured PATH in EnvironmentVariables', () => {
    const xml = generatePlist(BASE_CONFIG);
    expect(xml).toContain('<key>EnvironmentVariables</key>');
    expect(xml).toContain('<key>PATH</key>');
    expect(xml).toContain('<string>/Users/rahul/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>');
  });
});

describe('plistFilename', () => {
  it('matches the expected pattern', () => {
    expect(plistFilename('sentry-watcher', 'joygram')).toBe('com.companybrain.sentry-watcher.joygram.plist');
  });
});
