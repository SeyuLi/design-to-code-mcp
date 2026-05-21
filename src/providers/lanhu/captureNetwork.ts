import path from 'node:path';

import type { Page, Response } from 'playwright';

import { ensureDir, safeFileName, writeJson } from '../../utils/file.js';

export interface CapturedNetworkResponse {
  id: string;
  url: string;
  method: string;
  status: number;
  contentType?: string;
  matchedKeywords: string[];
  receivedAt: string;
  body?: unknown;
  textPreview?: string;
}

export interface CaptureNetworkOptions {
  keywords?: string[];
  maxBodyBytes?: number;
  maxResponses?: number;
}

export interface NetworkCapture {
  responses: CapturedNetworkResponse[];
  stop(): void;
}

const DEFAULT_KEYWORDS = [
  'project',
  'design',
  'page',
  'layer',
  'asset',
  'measure',
  'annotation',
  'prototype',
  'mark',
  'style',
  'component',
];

export function parseNetworkKeywords(input = process.env.LANHU_NETWORK_KEYWORDS): string[] {
  if (!input) {
    return DEFAULT_KEYWORDS;
  }

  const keywords = input
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  return keywords.length > 0 ? keywords : DEFAULT_KEYWORDS;
}

export function captureNetwork(page: Page, options: CaptureNetworkOptions = {}): NetworkCapture {
  const responses: CapturedNetworkResponse[] = [];
  const keywords = options.keywords ?? parseNetworkKeywords();
  const maxBodyBytes = options.maxBodyBytes ?? 1024 * 1024;
  const maxResponses = options.maxResponses ?? 200;

  const handler = async (response: Response) => {
    if (responses.length >= maxResponses) {
      return;
    }

    const request = response.request();
    const url = response.url();
    const headers = response.headers();
    const contentType = headers['content-type'];
    const lowerUrl = url.toLowerCase();
    const matchedKeywords = keywords.filter((keyword) => lowerUrl.includes(keyword.toLowerCase()));
    const isJsonLike = contentType?.includes('json') || contentType?.includes('javascript');

    if (!isJsonLike && matchedKeywords.length === 0) {
      return;
    }

    try {
      const bodyBuffer = await response.body();
      const text = bodyBuffer.length <= maxBodyBytes ? bodyBuffer.toString('utf8') : '';
      const body = isJsonLike && text ? safeParseJson(text) : undefined;

      responses.push({
        id: `response-${String(responses.length + 1).padStart(3, '0')}`,
        url,
        method: request.method(),
        status: response.status(),
        contentType,
        matchedKeywords,
        receivedAt: new Date().toISOString(),
        body: body ?? undefined,
        textPreview: body ? undefined : text.slice(0, 3000),
      });
    } catch {
      responses.push({
        id: `response-${String(responses.length + 1).padStart(3, '0')}`,
        url,
        method: request.method(),
        status: response.status(),
        contentType,
        matchedKeywords,
        receivedAt: new Date().toISOString(),
        textPreview: 'Unable to read response body.',
      });
    }
  };

  page.on('response', handler);

  return {
    responses,
    stop() {
      page.off('response', handler);
    },
  };
}

export async function writeNetworkDebugFiles(debugDir: string, responses: CapturedNetworkResponse[]): Promise<void> {
  await ensureDir(debugDir);

  await Promise.all(responses.map((response, index) => {
    const fileName = `${String(index + 1).padStart(3, '0')}-${safeFileName(getHostName(response.url), 'response')}.json`;
    return writeJson(path.join(debugDir, fileName), response);
  }));
}

function getHostName(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'response';
  }
}

function safeParseJson(text: string): unknown | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
