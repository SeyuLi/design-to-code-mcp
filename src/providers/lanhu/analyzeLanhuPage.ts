import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { chromium } from 'playwright';
import type { APIRequestContext } from 'playwright';

import { captureNetwork, parseNetworkKeywords, writeNetworkDebugFiles } from './captureNetwork.js';
import type { CapturedNetworkResponse } from './captureNetwork.js';
import {
  exportVisibleLanhuCutout,
  inspectLanhuCutoutPanel,
  writeEmbeddedLanhuAssets,
} from './exportLanhuAssets.js';
import { extractDomInfo } from './extractDomInfo.js';
import type { DomInfo } from './extractDomInfo.js';
import { normalizeLanhuData } from './normalizeLanhuData.js';
import type { LanhuExportOptions } from './normalizeLanhuData.js';
import { generatePageContext } from '../../context/generatePageContext.js';
import type { AnalyzePageInput, AnalyzePageResult } from '../DesignProvider.js';
import type { DesignAsset, DesignPage } from '../../schema/design.js';
import { ensureDir, pathExists, safeFileName, writeJson, writeText } from '../../utils/file.js';
import { getLanhuAuthStatePath } from '../../utils/path.js';

const LOGIN_EXPIRED_MESSAGE = '蓝湖登录态可能已过期，请重新调用 design_login。';
const LOGIN_REQUIRED_MESSAGE = '请先调用 design_login 并完成蓝湖登录。';
const NO_PERMISSION_MESSAGE = '当前账号可能无权访问该蓝湖原型，请确认账号权限。';
const INSUFFICIENT_DATA_MESSAGE = '未抓取到完整图层数据，已降级为截图 + DOM 信息模式。';

export async function analyzeLanhuPage(input: AnalyzePageInput): Promise<AnalyzePageResult> {
  if (!input.url) {
    throw new Error('provider=lanhu 时必须传入 url。');
  }

  const authStatePath = getLanhuAuthStatePath();
  if (!(await pathExists(authStatePath))) {
    throw new Error(LOGIN_REQUIRED_MESSAGE);
  }

  const outputDir = input.outputDir;
  const assetsDir = path.join(outputDir, 'assets');
  const debugDir = path.join(outputDir, 'debug');
  const warnings: string[] = [];
  const exportOptions = resolveLanhuExportOptions(input);

  await ensureDir(outputDir);
  await ensureDir(assetsDir);
  await ensureDir(debugDir);
  await writeJson(path.join(debugDir, 'export-options.json'), exportOptions);

  const browser = await chromium.launch({
    headless: process.env.LANHU_HEADLESS !== 'false',
  });
  const context = await browser.newContext({
    storageState: authStatePath,
    viewport: {
      width: Number(process.env.LANHU_VIEWPORT_WIDTH ?? 1440),
      height: Number(process.env.LANHU_VIEWPORT_HEIGHT ?? 900),
    },
  });
  const page = await context.newPage();
  const networkCapture = captureNetwork(page, {
    keywords: parseNetworkKeywords(),
  });

  try {
    await page.goto(input.url, {
      waitUntil: 'domcontentloaded',
      timeout: Number(process.env.LANHU_ANALYZE_TIMEOUT_MS ?? 60000),
    });
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => undefined);
    await page.waitForTimeout(2500);

    if (await isLikelyLoginPage(page.url(), await safeBodyText(page))) {
      throw new Error(LOGIN_EXPIRED_MESSAGE);
    }

    if (await isNoPermissionPage(await safeBodyText(page))) {
      throw new Error(NO_PERMISSION_MESSAGE);
    }

    const screenshotPath = path.join(outputDir, 'page.png');
    await page.screenshot({
      path: screenshotPath,
      fullPage: true,
    });

    const domInfo = await extractDomInfo(page, { maxElements: 1000 });
    const domInfoPath = path.join(outputDir, 'dom-info.json');
    await writeJson(domInfoPath, domInfo);

    const cutoutPanelInfo = await inspectLanhuCutoutPanel(page);
    await writeJson(path.join(debugDir, 'lanhu-cutout-panel.json'), cutoutPanelInfo);

    const visibleCutoutAssets = await exportVisibleLanhuCutout({
      page,
      assetsDir,
      exportOptions,
      panelInfo: cutoutPanelInfo,
      warnings,
      startIndex: 1,
    });

    const embeddedAssets = await writeEmbeddedLanhuAssets({
      domInfo,
      rawResponses: networkCapture.responses,
      assetsDir,
      exportOptions,
      warnings,
      startIndex: visibleCutoutAssets.length + 1,
    });

    const downloadedAssets = await downloadAssets({
      request: context.request,
      domInfo,
      rawResponses: networkCapture.responses,
      assetsDir,
      baseUrl: page.url(),
      exportOptions,
      warnings,
      startIndex: visibleCutoutAssets.length + embeddedAssets.length + 1,
    });
    const assets = dedupeDesignAssets([
      ...visibleCutoutAssets,
      ...embeddedAssets,
      ...downloadedAssets,
    ]);

    networkCapture.stop();

    const rawApiResponsePath = path.join(outputDir, 'raw-api-responses.json');
    await writeJson(rawApiResponsePath, networkCapture.responses);
    await writeNetworkDebugFiles(debugDir, networkCapture.responses);

    if (!hasUsefulDesignResponse(networkCapture.responses)) {
      warnings.push(INSUFFICIENT_DATA_MESSAGE);
    }

    const designPage = normalizeLanhuData({
      sourceUrl: input.url,
      outputDir,
      screenshotPath,
      domInfo,
      rawResponses: networkCapture.responses,
      assets,
      exportOptions,
      cutoutPanelInfo,
    });

    const designSchemaPath = path.join(outputDir, 'design-schema.json');
    await writeJson(designSchemaPath, designPage);

    const pageContextPath = path.join(outputDir, 'page-context.md');
    await writeText(pageContextPath, generatePageContext({
      designPage,
      framework: input.framework ?? 'vue3',
      uiLibrary: input.uiLibrary ?? 'element-plus',
      styleMode: input.styleMode ?? 'scss',
      warnings,
    }));

    return {
      designPage,
      outputDir,
      screenshotPath,
      rawApiResponsePath,
      domInfoPath,
      designSchemaPath,
      pageContextPath,
      assetsDir,
      projectRoot: input.projectRoot,
      projectConfigPath: input.projectRoot
        ? path.join(input.projectRoot, '.design-to-code-mcp', 'config.json')
        : undefined,
      warnings,
    };
  } finally {
    networkCapture.stop();
    await browser.close().catch(() => undefined);
  }
}

interface DownloadAssetsInput {
  request: APIRequestContext;
  domInfo: DomInfo;
  rawResponses: CapturedNetworkResponse[];
  assetsDir: string;
  baseUrl: string;
  exportOptions: LanhuExportOptions;
  warnings: string[];
  startIndex?: number;
}

async function downloadAssets(input: DownloadAssetsInput): Promise<DesignAsset[]> {
  const assetUrls = collectAssetUrls(input.domInfo, input.rawResponses, input.baseUrl);
  const assets: DesignAsset[] = [];

  for (const url of assetUrls.slice(0, 80)) {
    try {
      const response = await input.request.get(url, {
        timeout: 15000,
        headers: {
          accept: buildImageAcceptHeader(input.exportOptions),
        },
      });
      if (!response.ok()) {
        input.warnings.push(`资源下载失败 ${url}: HTTP ${response.status()}`);
        continue;
      }

      const body = await response.body();
      const contentType = response.headers()['content-type'];
      const extension = inferAssetExtension(url, contentType);
      const id = `asset-${String((input.startIndex ?? 1) + assets.length).padStart(3, '0')}`;
      const name = `${id}${extension}`;
      const localPath = path.join(input.assetsDir, name);

      await writeFile(localPath, body);

      assets.push({
        id,
        name,
        type: extensionToAssetType(extension),
        url,
        localPath,
        metadata: {
          source: 'remote-url',
          requestedPlatform: input.exportOptions.targetPlatform,
          requestedImageFormat: input.exportOptions.imageExportFormat,
          requestedIconFormat: input.exportOptions.iconExportFormat,
          contentType,
        },
      });
    } catch (error) {
      input.warnings.push(`资源下载失败 ${url}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return assets;
}

function resolveLanhuExportOptions(input: AnalyzePageInput): LanhuExportOptions {
  return {
    targetPlatform: input.targetPlatform ?? 'web',
    iconExportFormat: input.iconExportFormat ?? 'svg',
    imageExportFormat: input.imageExportFormat ?? 'webp',
  };
}

function buildImageAcceptHeader(exportOptions: LanhuExportOptions): string {
  const preferredImageMime = exportOptions.imageExportFormat === 'jpg'
    ? 'image/jpeg'
    : `image/${exportOptions.imageExportFormat}`;

  return [
    exportOptions.iconExportFormat === 'svg' ? 'image/svg+xml' : undefined,
    preferredImageMime,
    'image/webp',
    'image/png',
    'image/jpeg',
    'image/gif',
    '*/*;q=0.8',
  ].filter(Boolean).join(',');
}

function dedupeDesignAssets(assets: DesignAsset[]): DesignAsset[] {
  const seen = new Set<string>();
  const result: DesignAsset[] = [];

  for (const asset of assets) {
    const key = asset.localPath ?? asset.url ?? asset.name;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    result.push(asset);
  }

  return result.map((asset, index) => ({
    ...asset,
    id: `asset-${String(index + 1).padStart(3, '0')}`,
  }));
}

function collectAssetUrls(domInfo: DomInfo, rawResponses: CapturedNetworkResponse[], baseUrl: string): string[] {
  const urls = new Set<string>();

  for (const element of domInfo.elements) {
    for (const candidate of [element.src, ...extractBackgroundUrls(element.backgroundImage)]) {
      addAssetUrl(urls, candidate, baseUrl);
    }
  }

  for (const response of rawResponses) {
    for (const candidate of collectStringValues(response.body)) {
      if (isLikelyAssetUrl(candidate)) {
        addAssetUrl(urls, candidate, baseUrl);
      }
    }

    for (const candidate of response.textPreview?.match(/https?:\/\/[^\s"'<>\\]+\.(?:png|jpe?g|webp|gif|svg)(?:\?[^\s"'<>\\]*)?/gi) ?? []) {
      addAssetUrl(urls, candidate, baseUrl);
    }
  }

  return Array.from(urls);
}

function addAssetUrl(urls: Set<string>, candidate: string | undefined, baseUrl: string): void {
  if (!candidate || candidate.startsWith('data:') || candidate.startsWith('blob:')) {
    return;
  }

  if (!isLikelyAssetUrl(candidate)) {
    return;
  }

  try {
    urls.add(new URL(candidate, baseUrl).href);
  } catch {
    return;
  }
}

function extractBackgroundUrls(value?: string): string[] {
  if (!value) {
    return [];
  }

  return Array.from(value.matchAll(/url\(["']?(.+?)["']?\)/g)).map((match) => match[1]);
}

function collectStringValues(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }

  if (Array.isArray(value)) {
    return value.flatMap(collectStringValues);
  }

  if (value && typeof value === 'object') {
    return Object.values(value).flatMap(collectStringValues);
  }

  return [];
}

function isLikelyAssetUrl(value: string): boolean {
  return /\.(png|jpe?g|webp|gif|svg)(?:\?|#|$)/i.test(value)
    || /image|asset|oss|cdn|static|upload/i.test(value);
}

function inferAssetExtension(url: string, contentType?: string): `.${DesignAsset['type']}` {
  const cleanPath = safeFileName(path.basename(new URL(url).pathname), 'asset');
  const extension = path.extname(cleanPath).toLowerCase();

  if (['.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(extension)) {
    return extension as `.${DesignAsset['type']}`;
  }

  if (contentType?.includes('svg')) {
    return '.svg';
  }

  if (contentType?.includes('png')) {
    return '.png';
  }

  if (contentType?.includes('jpeg') || contentType?.includes('jpg')) {
    return '.jpg';
  }

  if (contentType?.includes('webp')) {
    return '.webp';
  }

  if (contentType?.includes('gif')) {
    return '.gif';
  }

  return '.unknown';
}

function extensionToAssetType(extension: string): DesignAsset['type'] {
  const value = extension.replace('.', '').toLowerCase();
  if (['svg', 'png', 'jpg', 'jpeg', 'webp', 'gif'].includes(value)) {
    return value as DesignAsset['type'];
  }

  return 'unknown';
}

function hasUsefulDesignResponse(responses: CapturedNetworkResponse[]): boolean {
  return responses.some((response) => response.matchedKeywords.length > 0 && response.body !== undefined);
}

async function safeBodyText(page: import('playwright').Page): Promise<string> {
  try {
    return await page.locator('body').innerText({ timeout: 5000 });
  } catch {
    return '';
  }
}

async function isLikelyLoginPage(url: string, bodyText: string): Promise<boolean> {
  const lowerUrl = url.toLowerCase();
  return /login|passport|auth|sso/.test(lowerUrl)
    || /扫码登录|验证码|账号密码|企业登录/.test(bodyText);
}

async function isNoPermissionPage(bodyText: string): Promise<boolean> {
  return /无权限|没有权限|暂无权限|访问受限|加载失败|403|not authorized|permission denied/i.test(bodyText);
}
