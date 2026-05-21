import path from 'node:path';

import type { CapturedNetworkResponse } from './captureNetwork.js';
import type { DomElementInfo, DomInfo } from './extractDomInfo.js';
import type { DesignTargetPlatform, IconExportFormat, ImageExportFormat } from '../DesignProvider.js';
import type { DesignAsset, DesignLayer, DesignPage, DesignStyle, DesignTokens } from '../../schema/design.js';

export interface LanhuExportOptions {
  targetPlatform: DesignTargetPlatform;
  iconExportFormat: IconExportFormat;
  imageExportFormat: ImageExportFormat;
}

export interface NormalizeLanhuDataInput {
  sourceUrl: string;
  outputDir: string;
  screenshotPath: string;
  domInfo: DomInfo;
  rawResponses: CapturedNetworkResponse[];
  assets: DesignAsset[];
  exportOptions: LanhuExportOptions;
  cutoutPanelInfo?: unknown;
}

export function normalizeLanhuData(input: NormalizeLanhuDataInput): DesignPage {
  const layers = domInfoToLayers(input.domInfo.elements);
  const tokens = extractTokens(input.domInfo.elements);

  return {
    id: `lanhu-${Date.now()}`,
    name: input.domInfo.title || 'Lanhu Design Page',
    provider: 'lanhu',
    sourceUrl: input.sourceUrl,
    width: Math.round(input.domInfo.document.width),
    height: Math.round(input.domInfo.document.height),
    backgroundColor: normalizeColor(input.domInfo.document.backgroundColor),
    screenshotPath: input.screenshotPath,
    layers: [
      {
        id: 'page-root',
        name: input.domInfo.title || 'Page',
        type: 'page',
        x: 0,
        y: 0,
        width: Math.round(input.domInfo.document.width),
        height: Math.round(input.domInfo.document.height),
        visible: true,
        children: layers,
        metadata: {
          domElementCount: input.domInfo.elements.length,
        },
      },
    ],
    assets: input.assets,
    interactions: [],
    tokens,
    metadata: {
      outputDir: input.outputDir,
      designSchemaPath: path.join(input.outputDir, 'design-schema.json'),
      rawResponseCount: input.rawResponses.length,
      rawResponseUrls: input.rawResponses.map((response) => response.url).slice(0, 100),
      normalizedFrom: 'dom-and-network-mvp',
      exportOptions: input.exportOptions,
      cutoutPanelInfo: input.cutoutPanelInfo,
    },
  };
}

function domInfoToLayers(elements: DomElementInfo[]): DesignLayer[] {
  return elements
    .map((element, index): DesignLayer => {
      const style = domElementToStyle(element);
      const type = inferLayerType(element);
      const text = element.text && element.text !== element.className ? element.text : undefined;

      return {
        id: `dom-${String(index + 1).padStart(4, '0')}`,
        name: createLayerName(element, index),
        type,
        x: round(element.x),
        y: round(element.y),
        width: round(element.width),
        height: round(element.height),
        visible: true,
        text,
        style,
        metadata: {
          tag: element.tag,
          className: element.className,
          src: element.src,
          backgroundImage: element.backgroundImage,
          maskImage: element.maskImage,
          ariaLabel: element.ariaLabel,
          role: element.role,
          title: element.title,
          viewBox: element.viewBox,
          svgOuterHtml: element.svgOuterHtml,
        },
      };
    });
}

function domElementToStyle(element: DomElementInfo): DesignStyle {
  return {
    fill: normalizeColor(element.backgroundColor),
    color: normalizeColor(element.color),
    fontSize: parsePixel(element.fontSize),
    fontWeight: parseFontWeight(element.fontWeight),
    lineHeight: parsePixel(element.lineHeight),
    borderRadius: parsePixel(element.borderRadius),
    boxShadow: element.boxShadow,
  };
}

function createLayerName(element: DomElementInfo, index: number): string {
  if (element.text) {
    return element.text.slice(0, 30);
  }

  if (element.tag === 'img') {
    return `Image ${index + 1}`;
  }

  if (element.className) {
    return `${element.tag}.${element.className.split(/\s+/).slice(0, 2).join('.')}`;
  }

  return `${element.tag}-${index + 1}`;
}

function inferLayerType(element: DomElementInfo): DesignLayer['type'] {
  if (['svg', 'path', 'use'].includes(element.tag) || isLikelyIconElement(element)) {
    return 'vector';
  }

  if (element.tag === 'img' || element.src || element.backgroundImage) {
    return 'image';
  }

  if (element.text) {
    return 'text';
  }

  if (['section', 'main', 'header', 'footer', 'nav', 'article', 'aside', 'div'].includes(element.tag)) {
    return 'frame';
  }

  if (['button', 'input', 'textarea', 'select'].includes(element.tag)) {
    return 'component';
  }

  if (element.width <= 2 || element.height <= 2) {
    return 'line';
  }

  return 'unknown';
}

function isLikelyIconElement(element: DomElementInfo): boolean {
  return /icon|svg|symbol|glyph/i.test(`${element.className ?? ''} ${element.ariaLabel ?? ''} ${element.role ?? ''}`)
    || Boolean(element.svgOuterHtml)
    || Boolean(element.maskImage);
}

function extractTokens(elements: DomElementInfo[]): DesignTokens {
  const colors = new Map<string, string>();
  const typography = new Map<string, { fontSize: number; lineHeight?: number; fontWeight?: number | string; color?: string }>();
  const radius = new Map<number, number>();
  const shadows = new Map<string, string>();
  const spacing = new Map<number, number>();

  for (const element of elements) {
    for (const color of [normalizeColor(element.color), normalizeColor(element.backgroundColor)]) {
      if (color && !isTransparent(color) && colors.size < 40) {
        colors.set(color, color);
      }
    }

    const fontSize = parsePixel(element.fontSize);
    if (fontSize && typography.size < 30) {
      const key = [
        fontSize,
        parsePixel(element.lineHeight) ?? '',
        parseFontWeight(element.fontWeight) ?? '',
        normalizeColor(element.color) ?? '',
      ].join('-');
      typography.set(key, {
        fontSize,
        lineHeight: parsePixel(element.lineHeight),
        fontWeight: parseFontWeight(element.fontWeight),
        color: normalizeColor(element.color),
      });
    }

    const borderRadius = parsePixel(element.borderRadius);
    if (borderRadius !== undefined && borderRadius > 0 && radius.size < 20) {
      radius.set(borderRadius, borderRadius);
    }

    if (element.boxShadow && shadows.size < 20) {
      shadows.set(element.boxShadow, element.boxShadow);
    }

    for (const value of [element.x, element.y, element.width, element.height]) {
      const rounded = Math.round(value);
      if (rounded > 0 && rounded <= 160 && rounded % 2 === 0 && spacing.size < 30) {
        spacing.set(rounded, rounded);
      }
    }
  }

  return {
    colors: Array.from(colors.values()).map((value, index) => ({
      name: `color-${index + 1}`,
      value,
    })),
    typography: Array.from(typography.values()).map((value, index) => ({
      name: `font-${index + 1}`,
      ...value,
    })),
    radius: Array.from(radius.values()).map((value, index) => ({
      name: `radius-${index + 1}`,
      value,
    })),
    shadows: Array.from(shadows.values()).map((value, index) => ({
      name: `shadow-${index + 1}`,
      value,
    })),
    spacing: Array.from(spacing.values()).sort((a, b) => a - b).map((value, index) => ({
      name: `space-${index + 1}`,
      value,
    })),
  };
}

function parsePixel(value?: string): number | undefined {
  if (!value || value === 'normal') {
    return undefined;
  }

  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? round(parsed) : undefined;
}

function parseFontWeight(value?: string): number | string | undefined {
  if (!value) {
    return undefined;
  }

  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : value;
}

function normalizeColor(value?: string): string | undefined {
  if (!value || isTransparent(value)) {
    return undefined;
  }

  return value;
}

function isTransparent(value: string): boolean {
  return value === 'transparent' || value === 'rgba(0, 0, 0, 0)';
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
