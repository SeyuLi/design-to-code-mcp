import path from 'node:path';

import type {
  DesignTargetPlatform,
  IconExportFormat,
  ImageExportFormat,
} from '../providers/DesignProvider.js';
import { ensureDir, pathExists, readJson, writeJson } from '../utils/file.js';

export interface DesignExportPreferences {
  targetPlatform: DesignTargetPlatform;
  iconExportFormat: IconExportFormat;
  imageExportFormat: ImageExportFormat;
}

export interface DesignProjectConfig extends DesignExportPreferences {
  version: 1;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectConfigState {
  projectRoot: string;
  configPath: string;
  exists: boolean;
  config: DesignProjectConfig;
}

export interface ProjectConfigInput {
  projectRoot?: string;
  targetPlatform?: DesignTargetPlatform;
  iconExportFormat?: IconExportFormat;
  imageExportFormat?: ImageExportFormat;
}

export const DEFAULT_EXPORT_PREFERENCES: DesignExportPreferences = {
  targetPlatform: 'web',
  iconExportFormat: 'svg',
  imageExportFormat: 'webp',
};

export function resolveTargetProjectRoot(projectRoot?: string): string {
  const envProjectRoot = process.env.DESIGN_PROJECT_ROOT
    ?? process.env.CODEX_WORKSPACE
    ?? process.env.WORKSPACE_ROOT
    ?? process.env.INIT_CWD;
  const candidate = projectRoot ?? envProjectRoot ?? process.cwd();

  return path.isAbsolute(candidate) ? candidate : path.resolve(process.cwd(), candidate);
}

export function getProjectConfigPath(projectRoot?: string): string {
  return path.join(resolveTargetProjectRoot(projectRoot), '.design-to-code-mcp', 'config.json');
}

export async function readProjectConfig(projectRoot?: string): Promise<ProjectConfigState> {
  const resolvedProjectRoot = resolveTargetProjectRoot(projectRoot);
  const configPath = getProjectConfigPath(resolvedProjectRoot);
  const exists = await pathExists(configPath);

  if (!exists) {
    const now = new Date().toISOString();
    return {
      projectRoot: resolvedProjectRoot,
      configPath,
      exists: false,
      config: {
        version: 1,
        ...DEFAULT_EXPORT_PREFERENCES,
        createdAt: now,
        updatedAt: now,
      },
    };
  }

  const rawConfig = await readJson<Partial<DesignProjectConfig>>(configPath);
  const now = new Date().toISOString();
  const createdAt = typeof rawConfig.createdAt === 'string' ? rawConfig.createdAt : now;

  return {
    projectRoot: resolvedProjectRoot,
    configPath,
    exists: true,
    config: {
      version: 1,
      targetPlatform: rawConfig.targetPlatform ?? DEFAULT_EXPORT_PREFERENCES.targetPlatform,
      iconExportFormat: rawConfig.iconExportFormat ?? DEFAULT_EXPORT_PREFERENCES.iconExportFormat,
      imageExportFormat: rawConfig.imageExportFormat ?? DEFAULT_EXPORT_PREFERENCES.imageExportFormat,
      createdAt,
      updatedAt: typeof rawConfig.updatedAt === 'string' ? rawConfig.updatedAt : createdAt,
    },
  };
}

export async function writeProjectConfig(input: ProjectConfigInput): Promise<ProjectConfigState> {
  const current = await readProjectConfig(input.projectRoot);
  const now = new Date().toISOString();
  const config: DesignProjectConfig = {
    ...current.config,
    targetPlatform: input.targetPlatform ?? current.config.targetPlatform,
    iconExportFormat: input.iconExportFormat ?? current.config.iconExportFormat,
    imageExportFormat: input.imageExportFormat ?? current.config.imageExportFormat,
    updatedAt: now,
  };

  await ensureDir(path.dirname(current.configPath));
  await writeJson(current.configPath, config);

  return {
    ...current,
    exists: true,
    config,
  };
}

export async function resolveProjectConfigForAnalyze(input: ProjectConfigInput): Promise<ProjectConfigState> {
  const hasOverride = input.targetPlatform !== undefined
    || input.iconExportFormat !== undefined
    || input.imageExportFormat !== undefined;

  if (hasOverride) {
    return writeProjectConfig(input);
  }

  const current = await readProjectConfig(input.projectRoot);
  if (current.exists) {
    return current;
  }

  return writeProjectConfig({
    projectRoot: input.projectRoot,
    ...DEFAULT_EXPORT_PREFERENCES,
  });
}
