import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_PROFILES_PATH = path.join(REPO_ROOT, 'profiles', 'executor_config.json');

export async function loadProjectConfig(projectRoot = process.cwd()) {
  const cfgPath = path.join(path.resolve(projectRoot), '.agents', 'spec-gauntlet.json');
  try {
    return JSON.parse(await fs.readFile(cfgPath, 'utf8'));
  } catch {
    return null;
  }
}

export async function resolveExecutionProfile({ projectRoot = process.cwd(), profileOverride = null } = {}) {
  const globalRaw = JSON.parse(await fs.readFile(DEFAULT_PROFILES_PATH, 'utf8'));
  const projectCfg = await loadProjectConfig(projectRoot);

  const mergedProfiles = {
    ...(globalRaw.profiles || {}),
    ...(projectCfg?.profiles || {}),
  };

  const activeName =
    profileOverride ||
    projectCfg?.activeProfile ||
    process.env.SPEC_GAUNTLET_PROFILE ||
    globalRaw.activeProfile ||
    'google_ai_pro';

  const profile = mergedProfiles[activeName];
  if (!profile) {
    throw new Error(
      `Unknown execution profile "${activeName}". Available: ${Object.keys(mergedProfiles).join(', ')}`,
    );
  }

  return {
    name: activeName,
    ...profile,
  };
}
