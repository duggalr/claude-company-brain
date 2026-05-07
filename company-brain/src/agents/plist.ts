import type { AgentDefinition } from './definition.js';

export interface PlistConfig {
  agent: AgentDefinition;
  pluginPath: string;
  projectPath: string;
  projectSlug: string;
  homeDir: string;
  path: string;  // PATH env var to embed in the plist's EnvironmentVariables.
                 // Captured from the user's interactive shell at /agent-install time.
                 // launchd's default PATH is too narrow for typical dev tool locations.
}

export function plistLabel(agentId: string, projectSlug: string): string {
  return `com.companybrain.${agentId}.${projectSlug}`;
}

export function plistFilename(agentId: string, projectSlug: string): string {
  return `${plistLabel(agentId, projectSlug)}.plist`;
}

export function generatePlist(config: PlistConfig): string {
  const { agent, pluginPath, projectPath, projectSlug, homeDir, path } = config;

  if (agent.schedule.type === 'cron') {
    throw new Error(
      `cron schedules are not yet supported in v1 of the lifecycle framework. ` +
      `Agent "${agent.id}" uses cron expression "${agent.schedule.expression}". ` +
      `Use type=interval for now.`
    );
  }

  // Wrapper lives outside ~/Documents (TCC-protected on macOS Sequoia+).
  // /agent-install copies it from the plugin to ~/.company-brain/scripts/ at install time.
  const wrapperPath = `${homeDir}/.company-brain/scripts/sentry-watcher.sh`;

  const label = plistLabel(agent.id, projectSlug);
  const outPath = `${homeDir}/.company-brain-logs/${agent.id}-${projectSlug}.out`;
  const errPath = `${homeDir}/.company-brain-logs/${agent.id}-${projectSlug}.err`;
  const seconds = agent.schedule.seconds;

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${label}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${wrapperPath}</string>
    <string>${projectPath}</string>
  </array>
  <key>StartInterval</key>
  <integer>${seconds}</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${path}</string>
  </dict>
  <key>StandardOutPath</key>
  <string>${outPath}</string>
  <key>StandardErrorPath</key>
  <string>${errPath}</string>
</dict>
</plist>
`;
}
