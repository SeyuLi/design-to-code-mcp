import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { generatePageContext } from '../../context/generatePageContext.js';
import type { AnalyzePageInput, AnalyzePageResult, DesignProvider } from '../DesignProvider.js';
import type { DesignAsset, DesignPage } from '../../schema/design.js';
import { copyFileToDir, ensureDir, pathExists, writeJson, writeText } from '../../utils/file.js';
import { ensureAbsolutePath } from '../../utils/path.js';

export class LocalImageProvider implements DesignProvider {
  type = 'local';

  async analyzePage(input: AnalyzePageInput): Promise<AnalyzePageResult> {
    if (!input.imagePath) {
      throw new Error('provider=local 时必须传入 imagePath。');
    }

    const sourceImagePath = ensureAbsolutePath(input.imagePath);
    if (!(await pathExists(sourceImagePath))) {
      throw new Error(`本地图片不存在: ${sourceImagePath}`);
    }

    const outputDir = input.outputDir;
    const assetsDir = path.join(outputDir, 'assets');
    await ensureDir(outputDir);
    await ensureDir(assetsDir);

    const imageExtension = path.extname(sourceImagePath) || '.png';
    const screenshotPath = await copyFileToDir(sourceImagePath, outputDir, `page${imageExtension}`);
    const assetPath = await copyFileToDir(sourceImagePath, assetsDir, `source${imageExtension}`);
    const dimensions = await readImageDimensions(sourceImagePath);

    const asset: DesignAsset = {
      id: 'asset-001',
      name: `source${imageExtension}`,
      type: extensionToAssetType(imageExtension),
      localPath: assetPath,
      width: dimensions.width,
      height: dimensions.height,
    };

    const designPage: DesignPage = {
      id: `local-${Date.now()}`,
      name: path.basename(sourceImagePath),
      provider: 'local',
      sourceUrl: sourceImagePath,
      width: dimensions.width,
      height: dimensions.height,
      screenshotPath,
      layers: [
        {
          id: 'page-root',
          name: path.basename(sourceImagePath),
          type: 'page',
          x: 0,
          y: 0,
          width: dimensions.width,
          height: dimensions.height,
          visible: true,
          children: [
            {
              id: 'image-root',
              name: 'Local screenshot',
              type: 'image',
              x: 0,
              y: 0,
              width: dimensions.width,
              height: dimensions.height,
              visible: true,
              metadata: {
                sourceImagePath,
              },
            },
          ],
        },
      ],
      assets: [asset],
      interactions: [],
      tokens: {
        colors: [],
        typography: [],
        radius: [],
        shadows: [],
        spacing: [],
      },
      metadata: {
        outputDir,
        designSchemaPath: path.join(outputDir, 'design-schema.json'),
        normalizedFrom: 'local-image',
        exportOptions: {
          targetPlatform: input.targetPlatform ?? 'web',
          iconExportFormat: input.iconExportFormat ?? 'svg',
          imageExportFormat: input.imageExportFormat ?? 'webp',
        },
      },
    };

    const warnings = ['本地图片模式仅提供截图上下文，请根据截图合理推断布局和组件。'];
    const designSchemaPath = path.join(outputDir, 'design-schema.json');
    const pageContextPath = path.join(outputDir, 'page-context.md');

    await writeJson(designSchemaPath, designPage);
    await writeText(pageContextPath, generatePageContext({
      designPage,
      framework: input.framework ?? 'vue3',
      uiLibrary: input.uiLibrary ?? 'none',
      styleMode: input.styleMode ?? 'scss',
      warnings,
    }));

    return {
      designPage,
      outputDir,
      screenshotPath,
      pageContextPath,
      designSchemaPath,
      assetsDir,
      projectRoot: input.projectRoot,
      projectConfigPath: input.projectRoot
        ? path.join(input.projectRoot, '.design-to-code-mcp', 'config.json')
        : undefined,
      warnings,
    };
  }

  async exportAssets(input: AnalyzePageInput): Promise<DesignAsset[]> {
    const result = await this.analyzePage(input);
    return result.designPage.assets;
  }
}

async function readImageDimensions(filePath: string): Promise<{ width: number; height: number }> {
  const buffer = await readFile(filePath);
  const pngDimensions = readPngDimensions(buffer);
  if (pngDimensions) {
    return pngDimensions;
  }

  const jpegDimensions = readJpegDimensions(buffer);
  if (jpegDimensions) {
    return jpegDimensions;
  }

  return {
    width: 0,
    height: 0,
  };
}

function readPngDimensions(buffer: Buffer): { width: number; height: number } | undefined {
  const isPng = buffer.length >= 24
    && buffer[0] === 0x89
    && buffer[1] === 0x50
    && buffer[2] === 0x4e
    && buffer[3] === 0x47;

  if (!isPng) {
    return undefined;
  }

  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function readJpegDimensions(buffer: Buffer): { width: number; height: number } | undefined {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return undefined;
  }

  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    const marker = buffer[offset + 1];
    const size = buffer.readUInt16BE(offset + 2);
    const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

    if (isStartOfFrame) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }

    offset += 2 + size;
  }

  return undefined;
}

function extensionToAssetType(extension: string): DesignAsset['type'] {
  const value = extension.replace('.', '').toLowerCase();
  if (['svg', 'png', 'jpg', 'jpeg', 'webp', 'gif'].includes(value)) {
    return value as DesignAsset['type'];
  }

  return 'unknown';
}
