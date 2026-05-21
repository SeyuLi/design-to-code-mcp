import path from 'node:path';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { generateFrontendPrompt } from '../context/generateFrontendPrompt.js';
import {
  readProjectConfig,
  resolveProjectConfigForAnalyze,
  writeProjectConfig,
} from '../config/projectConfig.js';
import { createProvider } from '../providers/providerFactory.js';
import type { DesignAsset, DesignPage, DesignProviderType } from '../schema/design.js';
import { copyFileToDir, isDirectory, pathExists, readJson } from '../utils/file.js';
import { ensureAbsolutePath, makeTimestampedOutputDir } from '../utils/path.js';

const AnalyzeProviderSchema = z.enum(['lanhu', 'figma', 'local']);
const LoginProviderSchema = z.enum(['lanhu', 'figma']);
const FrameworkSchema = z.enum(['vue3', 'react']).default('vue3');
const UiLibrarySchema = z.enum(['element-plus', 'antd', 'none']).default('element-plus');
const StyleModeSchema = z.enum(['scss', 'css-modules', 'tailwind']).default('scss');
const TargetPlatformSchema = z.enum(['ios', 'android', 'web', 'wechat-miniprogram', 'pixel', 'custom']);
const IconExportFormatSchema = z.enum(['svg', 'png', 'jpg', 'jpeg', 'webp', 'pdf']);
const ImageExportFormatSchema = z.enum(['webp', 'png', 'jpg', 'jpeg']);

export function registerTools(server: McpServer): void {
  server.registerTool(
    'design_configure_project',
    {
      title: 'Configure design project preferences',
      description: '读取或更新项目级设计还原偏好。配置保存到目标项目 .design-to-code-mcp/config.json，后续分析自动复用。',
      inputSchema: {
        projectRoot: z.string().optional().describe('目标前端项目根目录。未传时使用 DESIGN_PROJECT_ROOT、Codex 工作区或当前进程目录。'),
        targetPlatform: TargetPlatformSchema.optional().describe('蓝湖开发平台，例如 web、ios、android、wechat-miniprogram、pixel、custom。'),
        iconExportFormat: IconExportFormatSchema.optional().describe('图标切图导出格式，例如 svg。'),
        imageExportFormat: ImageExportFormatSchema.optional().describe('图片切图优先导出格式，例如 webp。'),
      },
    },
    async (input) => {
      const hasUpdate = input.targetPlatform !== undefined
        || input.iconExportFormat !== undefined
        || input.imageExportFormat !== undefined;
      const state = hasUpdate
        ? await writeProjectConfig({
            projectRoot: input.projectRoot,
            targetPlatform: input.targetPlatform,
            iconExportFormat: input.iconExportFormat,
            imageExportFormat: input.imageExportFormat,
          })
        : await readProjectConfig(input.projectRoot);

      return jsonToolResult({
        projectRoot: state.projectRoot,
        configPath: state.configPath,
        exists: state.exists,
        config: state.config,
        message: hasUpdate
          ? '项目级设计偏好已更新，后续 design_analyze_page 会自动复用。'
          : state.exists
            ? '已读取项目级设计偏好。'
            : '当前项目还没有配置文件；未指定时将使用默认 web + svg + webp。',
      });
    },
  );

  server.registerTool(
    'design_login',
    {
      title: 'Design platform login',
      description: '打开设计平台登录页，让用户手动登录并保存本地登录态。第一阶段支持 provider=lanhu。',
      inputSchema: {
        provider: LoginProviderSchema,
        loginUrl: z.string().optional(),
      },
    },
    async (input) => {
      const providerType = input.provider as DesignProviderType;
      const provider = createProvider(providerType);

      if (!provider.login) {
        throw new Error(`${providerType} provider does not support login yet.`);
      }

      const result = await provider.login({
        loginUrl: input.loginUrl,
      });

      return jsonToolResult(result);
    },
  );

  server.registerTool(
    'design_analyze_page',
    {
      title: 'Analyze design page',
      description: '分析设计稿页面，输出截图、原始数据、标准化 Design Schema 和 page-context.md。',
      inputSchema: {
        provider: AnalyzeProviderSchema,
        url: z.string().optional(),
        fileKey: z.string().optional(),
        pageId: z.string().optional(),
        imagePath: z.string().optional(),
        projectRoot: z.string().optional().describe('目标前端项目根目录。用于读取 .design-to-code-mcp/config.json。'),
        framework: FrameworkSchema.optional(),
        uiLibrary: UiLibrarySchema.optional(),
        styleMode: StyleModeSchema.optional(),
        targetPlatform: TargetPlatformSchema.optional().describe('临时覆盖并保存到项目配置的蓝湖开发平台。'),
        iconExportFormat: IconExportFormatSchema.optional().describe('临时覆盖并保存到项目配置的图标切图导出格式。'),
        imageExportFormat: ImageExportFormatSchema.optional().describe('临时覆盖并保存到项目配置的图片切图优先导出格式。'),
      },
    },
    async (input) => {
      const providerType = input.provider as DesignProviderType;
      const provider = createProvider(providerType);
      const projectConfig = await resolveProjectConfigForAnalyze({
        projectRoot: input.projectRoot,
        targetPlatform: input.targetPlatform,
        iconExportFormat: input.iconExportFormat,
        imageExportFormat: input.imageExportFormat,
      });
      const outputDir = makeTimestampedOutputDir(providerType);
      const result = await provider.analyzePage({
        url: input.url,
        fileKey: input.fileKey,
        pageId: input.pageId,
        imagePath: input.imagePath,
        projectRoot: projectConfig.projectRoot,
        outputDir,
        framework: input.framework ?? 'vue3',
        uiLibrary: input.uiLibrary ?? 'element-plus',
        styleMode: input.styleMode ?? 'scss',
        targetPlatform: projectConfig.config.targetPlatform,
        iconExportFormat: projectConfig.config.iconExportFormat,
        imageExportFormat: projectConfig.config.imageExportFormat,
      });

      return jsonToolResult({
        provider: providerType,
        projectRoot: projectConfig.projectRoot,
        projectConfigPath: projectConfig.configPath,
        projectConfig: projectConfig.config,
        outputDir: result.outputDir,
        screenshotPath: result.screenshotPath,
        pageContextPath: result.pageContextPath,
        designSchemaPath: result.designSchemaPath,
        rawApiResponsePath: result.rawApiResponsePath,
        domInfoPath: result.domInfoPath,
        assetsDir: result.assetsDir,
        warnings: result.warnings,
      });
    },
  );

  server.registerTool(
    'design_generate_frontend_prompt',
    {
      title: 'Generate frontend prompt',
      description: '根据已生成的 page-context.md 生成适合 Codex 继续开发前端页面的提示词。',
      inputSchema: {
        pageContextPath: z.string(),
        framework: FrameworkSchema,
        uiLibrary: UiLibrarySchema,
        styleMode: StyleModeSchema,
      },
    },
    async (input) => {
      const prompt = await generateFrontendPrompt({
        pageContextPath: ensureAbsolutePath(input.pageContextPath),
        framework: input.framework,
        uiLibrary: input.uiLibrary,
        styleMode: input.styleMode,
      });

      return jsonToolResult({ prompt });
    },
  );

  server.registerTool(
    'design_export_assets',
    {
      title: 'Export design assets',
      description: '从设计稿分析结果中导出或整理资源文件。sourcePath 可指向输出目录或 design-schema.json。',
      inputSchema: {
        provider: AnalyzeProviderSchema,
        sourcePath: z.string().optional(),
        pageId: z.string().optional(),
        outputDir: z.string().optional(),
      },
    },
    async (input) => {
      const result = await exportAssetsFromSchema({
        sourcePath: input.sourcePath,
        outputDir: input.outputDir,
      });

      return jsonToolResult(result);
    },
  );
}

function jsonToolResult<T extends object>(result: T) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(result, null, 2),
      },
    ],
    structuredContent: result as { [key: string]: unknown },
  };
}

interface ExportAssetsInput {
  sourcePath?: string;
  outputDir?: string;
}

async function exportAssetsFromSchema(input: ExportAssetsInput): Promise<{ assetsDir: string; assets: DesignAsset[] }> {
  if (!input.sourcePath) {
    throw new Error('design_export_assets 需要传入 sourcePath，可指向分析输出目录或 design-schema.json。');
  }

  const sourcePath = ensureAbsolutePath(input.sourcePath);
  const schemaPath = await resolveDesignSchemaPath(sourcePath);
  const designPage = await readJson<DesignPage>(schemaPath);
  const assets = designPage.assets ?? [];

  if (!input.outputDir) {
    return {
      assetsDir: path.dirname(assets.find((asset) => asset.localPath)?.localPath ?? schemaPath),
      assets,
    };
  }

  const assetsDir = path.join(ensureAbsolutePath(input.outputDir), 'assets');
  const copiedAssets: DesignAsset[] = [];

  for (const asset of assets) {
    if (!asset.localPath || !(await pathExists(asset.localPath))) {
      copiedAssets.push(asset);
      continue;
    }

    const localPath = await copyFileToDir(asset.localPath, assetsDir, asset.name);
    copiedAssets.push({
      ...asset,
      localPath,
    });
  }

  return {
    assetsDir,
    assets: copiedAssets,
  };
}

async function resolveDesignSchemaPath(sourcePath: string): Promise<string> {
  if (await isDirectory(sourcePath)) {
    const schemaPath = path.join(sourcePath, 'design-schema.json');
    if (await pathExists(schemaPath)) {
      return schemaPath;
    }

    throw new Error(`未在输出目录中找到 design-schema.json: ${sourcePath}`);
  }

  if (!(await pathExists(sourcePath))) {
    throw new Error(`sourcePath 不存在: ${sourcePath}`);
  }

  return sourcePath;
}
