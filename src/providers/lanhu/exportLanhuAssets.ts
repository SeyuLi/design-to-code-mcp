import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { Page } from 'playwright';

import type { CapturedNetworkResponse } from './captureNetwork.js';
import type { DomInfo } from './extractDomInfo.js';
import type { LanhuExportOptions } from './normalizeLanhuData.js';
import type { DesignAsset } from '../../schema/design.js';
import { ensureDir, safeFileName } from '../../utils/file.js';

export interface LanhuCutoutPanelInfo {
  hasCutoutPanel: boolean;
  rawText?: string;
  cutoutName?: string;
  selectedPlatform?: string;
  selectedFormat?: string;
  width?: number;
  height?: number;
  visibleInputs: Array<{
    value?: string;
    placeholder?: string;
    ariaLabel?: string;
  }>;
  downloadButtonVisible: boolean;
  allCutoutsButtonVisible: boolean;
}

export interface ExportVisibleLanhuCutoutInput {
  page: Page;
  assetsDir: string;
  exportOptions: LanhuExportOptions;
  panelInfo: LanhuCutoutPanelInfo;
  warnings: string[];
  startIndex?: number;
}

export interface WriteEmbeddedAssetsInput {
  domInfo: DomInfo;
  rawResponses: CapturedNetworkResponse[];
  assetsDir: string;
  exportOptions: LanhuExportOptions;
  warnings: string[];
  startIndex?: number;
}

const PLATFORM_LABELS: Record<LanhuExportOptions['targetPlatform'], string> = {
  ios: 'iOS',
  android: 'Android',
  web: 'Web',
  'wechat-miniprogram': '微信小程序',
  pixel: '像素',
  custom: '自定义',
};

const FORMAT_LABELS: Record<string, string> = {
  svg: 'SVG',
  png: 'PNG',
  jpg: 'JPG',
  jpeg: 'JPG',
  webp: 'WebP',
  pdf: 'PDF',
};

export async function inspectLanhuCutoutPanel(page: Page): Promise<LanhuCutoutPanelInfo> {
  return page.evaluate(() => {
    const normalizeText = (value: string | null | undefined): string | undefined => {
      const text = (value ?? '').replace(/\s+/g, ' ').trim();
      return text || undefined;
    };

    const isVisible = (element: Element): boolean => {
      const rect = element.getBoundingClientRect();
      const style = window.getComputedStyle(element);
      return rect.width > 0
        && rect.height > 0
        && style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity) !== 0;
    };

    const bodyText = document.body.innerText ?? '';
    const lines = bodyText
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
    const cutoutIndex = lines.findIndex((line) => line === '切图' || line.includes('切图名称') || line.includes('下载切图'));
    const rawLines = cutoutIndex >= 0
      ? lines.slice(Math.max(0, cutoutIndex - 8), cutoutIndex + 100)
      : [];
    const rawText = rawLines.join('\n');
    const inputs = Array.from(document.querySelectorAll('input'))
      .filter(isVisible)
      .map((input) => ({
        value: normalizeText(input.value),
        placeholder: normalizeText(input.placeholder),
        ariaLabel: normalizeText(input.getAttribute('aria-label')),
      }));
    const candidateInput = inputs.find((input) => {
      if (!input.value) {
        return false;
      }

      return !/^\d+(?:px)?$/i.test(input.value)
        && !/^(png|jpg|jpeg|webp|svg|pdf|web|ios|android)$/i.test(input.value);
    });
    const nameFromLines = (() => {
      const labelIndex = rawLines.findIndex((line) => line.includes('切图名称'));
      if (labelIndex < 0) {
        return undefined;
      }

      const nextLine = rawLines[labelIndex + 1];
      return nextLine && !/^(下载|切图|位置|大小|不透明度|圆角)$/i.test(nextLine) ? nextLine : undefined;
    })();
    const platform = rawLines.find((line) => /^(iOS|Android|Web|微信小程序|像素)\b/.test(line));
    const format = rawLines.find((line) => /^(PNG|JPG|JPEG|WebP|SVG|PDF)$/i.test(line));
    const sizeMatch = rawText.match(/(\d+(?:\.\d+)?)\s*px\s*[x×]\s*(\d+(?:\.\d+)?)\s*px/i)
      ?? rawText.match(/大小\s+(\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px/i);

    return {
      hasCutoutPanel: cutoutIndex >= 0,
      rawText: rawText || undefined,
      cutoutName: candidateInput?.value ?? nameFromLines,
      selectedPlatform: platform,
      selectedFormat: format,
      width: sizeMatch ? Number(sizeMatch[1]) : undefined,
      height: sizeMatch ? Number(sizeMatch[2]) : undefined,
      visibleInputs: inputs,
      downloadButtonVisible: Array.from(document.querySelectorAll('button, [role="button"]'))
        .some((element) => isVisible(element) && /下载切图/.test(element.textContent ?? '')),
      allCutoutsButtonVisible: Array.from(document.querySelectorAll('button, [role="button"]'))
        .some((element) => isVisible(element) && /查看所有切图/.test(element.textContent ?? '')),
    };
  });
}

export async function exportVisibleLanhuCutout(input: ExportVisibleLanhuCutoutInput): Promise<DesignAsset[]> {
  if (!input.panelInfo.hasCutoutPanel || !input.panelInfo.downloadButtonVisible) {
    return [];
  }

  const selectedFormat = inferCutoutKind(input.panelInfo) === 'icon'
    ? input.exportOptions.iconExportFormat
    : input.exportOptions.imageExportFormat;
  const platformLabel = PLATFORM_LABELS[input.exportOptions.targetPlatform];
  const formatLabel = FORMAT_LABELS[selectedFormat] ?? selectedFormat.toUpperCase();

  await trySelectLanhuOption({
    page: input.page,
    openerText: /选择开发平台|iOS|Android|Web|微信小程序|像素/,
    optionLabel: platformLabel,
    warningPrefix: '选择蓝湖开发平台失败',
    warnings: input.warnings,
  });

  await trySelectLanhuOption({
    page: input.page,
    openerText: /下载切图样式|PNG|JPG|JPEG|WebP|SVG|PDF/,
    optionLabel: formatLabel,
    warningPrefix: '选择蓝湖切图格式失败',
    warnings: input.warnings,
  });

  const button = input.page.getByText('下载切图', { exact: true }).last();
  if (await button.count() === 0) {
    input.warnings.push('蓝湖切图面板存在，但未找到“下载切图”按钮。');
    return [];
  }

  try {
    const downloadPromise = input.page.waitForEvent('download', { timeout: 20000 });
    await button.click({ timeout: 5000 });
    const download = await downloadPromise;
    const suggestedName = download.suggestedFilename();
    const extension = normalizeExtension(path.extname(suggestedName) || `.${selectedFormat}`);
    const id = `asset-${String(input.startIndex ?? 1).padStart(3, '0')}`;
    const baseName = safeFileName(input.panelInfo.cutoutName ?? path.basename(suggestedName, path.extname(suggestedName)) ?? id, id);
    const localPath = path.join(input.assetsDir, `${baseName}${extension}`);

    await ensureDir(input.assetsDir);
    await download.saveAs(localPath);

    return [
      {
        id,
        name: path.basename(localPath),
        type: extensionToAssetType(extension),
        localPath,
        width: input.panelInfo.width,
        height: input.panelInfo.height,
        metadata: {
          source: 'lanhu-cutout-panel',
          requestedPlatform: input.exportOptions.targetPlatform,
          requestedFormat: selectedFormat,
          selectedPlatform: input.panelInfo.selectedPlatform,
          selectedFormat: input.panelInfo.selectedFormat,
          rawPanelText: input.panelInfo.rawText,
        },
      },
    ];
  } catch (error) {
    input.warnings.push(`蓝湖切图下载失败: ${error instanceof Error ? error.message : String(error)}`);
    return [];
  }
}

export async function writeEmbeddedLanhuAssets(input: WriteEmbeddedAssetsInput): Promise<DesignAsset[]> {
  const candidates = collectEmbeddedCandidates(input.domInfo, input.rawResponses);
  const uniqueCandidates = dedupeCandidates(candidates);
  const assets: DesignAsset[] = [];

  await ensureDir(input.assetsDir);

  for (const candidate of uniqueCandidates.slice(0, 100)) {
    const id = `asset-${String((input.startIndex ?? 1) + assets.length).padStart(3, '0')}`;
    const extension = normalizeExtension(candidate.extension);
    const localPath = path.join(input.assetsDir, `${safeFileName(candidate.name ?? id, id)}${extension}`);

    try {
      await writeFile(localPath, candidate.content);
      assets.push({
        id,
        name: path.basename(localPath),
        type: extensionToAssetType(extension),
        localPath,
        width: candidate.width,
        height: candidate.height,
        metadata: {
          source: candidate.source,
          requestedPlatform: input.exportOptions.targetPlatform,
          requestedIconFormat: input.exportOptions.iconExportFormat,
          requestedImageFormat: input.exportOptions.imageExportFormat,
          actualFormat: extension.replace('.', ''),
        },
      });
    } catch (error) {
      input.warnings.push(`内嵌资源保存失败 ${candidate.name ?? id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return assets;
}

async function trySelectLanhuOption(input: {
  page: Page;
  openerText: RegExp;
  optionLabel: string;
  warningPrefix: string;
  warnings: string[];
}): Promise<void> {
  try {
    const opener = input.page.getByText(input.openerText).last();
    if (await opener.count() > 0) {
      await opener.click({ timeout: 2500 });
      await input.page.waitForTimeout(250);
    }

    const option = input.page.getByText(input.optionLabel, { exact: true }).last();
    if (await option.count() > 0) {
      await option.click({ timeout: 2500 });
      await input.page.waitForTimeout(250);
    }
  } catch (error) {
    input.warnings.push(`${input.warningPrefix}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

interface EmbeddedCandidate {
  name?: string;
  extension: string;
  content: Buffer | string;
  source: string;
  width?: number;
  height?: number;
}

function collectEmbeddedCandidates(domInfo: DomInfo, rawResponses: CapturedNetworkResponse[]): EmbeddedCandidate[] {
  const candidates: EmbeddedCandidate[] = [];

  for (const [index, element] of domInfo.elements.entries()) {
    if (element.svgOuterHtml) {
      candidates.push({
        name: element.ariaLabel ?? element.title ?? element.className ?? `svg-${index + 1}`,
        extension: '.svg',
        content: element.svgOuterHtml,
        source: 'dom-inline-svg',
        width: element.width,
        height: element.height,
      });
    }

    for (const value of [element.src, element.backgroundImage, element.maskImage]) {
      collectFromString(value, element.ariaLabel ?? element.title ?? element.className, `dom-${index + 1}`, candidates);
    }
  }

  for (const response of rawResponses) {
    collectFromUnknown(response.body, response.id, `network-${response.id}`, candidates);
    collectFromString(response.textPreview, response.id, `network-${response.id}-preview`, candidates);
  }

  return candidates;
}

function collectFromUnknown(value: unknown, inheritedName: string | undefined, source: string, candidates: EmbeddedCandidate[]): void {
  if (typeof value === 'string') {
    collectFromString(value, inheritedName, source, candidates);
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => collectFromUnknown(item, inheritedName, `${source}-${index}`, candidates));
    return;
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const name = findObjectName(record) ?? inheritedName;

    for (const [key, child] of Object.entries(record)) {
      collectFromUnknown(child, name, `${source}-${key}`, candidates);
    }
  }
}

function collectFromString(value: string | undefined, name: string | undefined, source: string, candidates: EmbeddedCandidate[]): void {
  if (!value) {
    return;
  }

  for (const dataUri of extractDataUris(value)) {
    const parsed = parseDataUri(dataUri);
    if (parsed) {
      candidates.push({
        name,
        extension: parsed.extension,
        content: parsed.content,
        source: `${source}-data-uri`,
      });
    }
  }

  for (const svg of extractSvgSnippets(value)) {
    candidates.push({
      name,
      extension: '.svg',
      content: svg,
      source: `${source}-inline-svg`,
    });
  }
}

function findObjectName(record: Record<string, unknown>): string | undefined {
  for (const key of ['name', 'title', 'label', 'cutName', 'sliceName', 'symbolName', 'componentName', 'fileName']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }

  return undefined;
}

function extractDataUris(value: string): string[] {
  return value.match(/data:image\/(?:svg\+xml|png|jpe?g|webp|gif)[^"'\s)<>]+/gi) ?? [];
}

function parseDataUri(uri: string): { extension: string; content: Buffer | string } | undefined {
  const commaIndex = uri.indexOf(',');
  if (commaIndex < 0) {
    return undefined;
  }

  const header = uri.slice(0, commaIndex);
  const data = uri.slice(commaIndex + 1);
  const mime = header.match(/^data:([^;,]+)/i)?.[1]?.toLowerCase();
  const extension = mimeToExtension(mime);
  const isBase64 = /;base64/i.test(header);

  try {
    return {
      extension,
      content: isBase64 ? Buffer.from(data, 'base64') : decodeURIComponent(data),
    };
  } catch {
    return undefined;
  }
}

function extractSvgSnippets(value: string): string[] {
  const decoded = decodeHtmlEntities(value);
  return Array.from(decoded.matchAll(/<svg\b[\s\S]*?<\/svg>/gi)).map((match) => match[0]);
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function dedupeCandidates(candidates: EmbeddedCandidate[]): EmbeddedCandidate[] {
  const seen = new Set<string>();
  const result: EmbeddedCandidate[] = [];

  for (const candidate of candidates) {
    const hash = createHash('sha1').update(candidate.content).digest('hex');
    if (seen.has(hash)) {
      continue;
    }

    seen.add(hash);
    result.push(candidate);
  }

  return result;
}

function inferCutoutKind(info: LanhuCutoutPanelInfo): 'icon' | 'image' {
  const name = info.cutoutName ?? '';
  if (/icon|svg|arrow|chevron|close|menu|search|edit|delete|plus|minus|line|图标/i.test(name)) {
    return 'icon';
  }

  if (info.width && info.height && info.width <= 128 && info.height <= 128) {
    return 'icon';
  }

  return 'image';
}

function mimeToExtension(mime?: string): string {
  if (mime?.includes('svg')) {
    return '.svg';
  }

  if (mime?.includes('png')) {
    return '.png';
  }

  if (mime?.includes('jpeg') || mime?.includes('jpg')) {
    return '.jpg';
  }

  if (mime?.includes('webp')) {
    return '.webp';
  }

  if (mime?.includes('gif')) {
    return '.gif';
  }

  return '.unknown';
}

function normalizeExtension(extension: string): string {
  const value = extension.startsWith('.') ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
  return value === '.jpeg' ? '.jpg' : value;
}

function extensionToAssetType(extension: string): DesignAsset['type'] {
  const value = extension.replace('.', '').toLowerCase();
  if (['svg', 'png', 'jpg', 'jpeg', 'webp', 'gif'].includes(value)) {
    return value as DesignAsset['type'];
  }

  return 'unknown';
}
