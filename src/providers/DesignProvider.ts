import type { DesignAsset, DesignPage } from '../schema/design.js';

export type DesignTargetPlatform = 'ios' | 'android' | 'web' | 'wechat-miniprogram' | 'pixel' | 'custom';
export type IconExportFormat = 'svg' | 'png' | 'jpg' | 'jpeg' | 'webp' | 'pdf';
export type ImageExportFormat = 'webp' | 'png' | 'jpg' | 'jpeg';

export interface AnalyzePageInput {
  url?: string;
  fileKey?: string;
  pageId?: string;
  imagePath?: string;
  projectRoot?: string;
  outputDir: string;
  framework?: 'vue3' | 'react';
  uiLibrary?: string;
  styleMode?: 'scss' | 'css-modules' | 'tailwind';
  targetPlatform?: DesignTargetPlatform;
  iconExportFormat?: IconExportFormat;
  imageExportFormat?: ImageExportFormat;
}

export interface LoginInput {
  loginUrl?: string;
}

export interface LoginResult {
  provider: string;
  authStatePath: string;
  success: boolean;
  message: string;
}

export interface AnalyzePageResult {
  designPage: DesignPage;
  outputDir: string;
  screenshotPath?: string;
  rawApiResponsePath?: string;
  domInfoPath?: string;
  designSchemaPath: string;
  pageContextPath: string;
  assetsDir?: string;
  projectRoot?: string;
  projectConfigPath?: string;
  warnings: string[];
}

export interface DesignProvider {
  type: string;

  login?(input: LoginInput): Promise<LoginResult>;

  analyzePage(input: AnalyzePageInput): Promise<AnalyzePageResult>;

  exportAssets?(input: AnalyzePageInput): Promise<DesignAsset[]>;
}
