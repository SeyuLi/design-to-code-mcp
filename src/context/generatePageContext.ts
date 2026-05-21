import path from 'node:path';

import type { DesignAsset, DesignLayer, DesignPage, DesignTokens } from '../schema/design.js';

export interface GeneratePageContextInput {
  designPage: DesignPage;
  framework: 'vue3' | 'react';
  uiLibrary: string;
  styleMode: string;
  warnings: string[];
}

export function generatePageContext(input: GeneratePageContextInput): string {
  const { designPage, framework, uiLibrary, styleMode, warnings } = input;
  const schemaPath = typeof designPage.metadata?.designSchemaPath === 'string'
    ? designPage.metadata.designSchemaPath
    : path.join(path.dirname(designPage.screenshotPath ?? ''), 'design-schema.json');
  const exportOptions = getExportOptions(designPage);

  return [
    '# 设计稿页面还原上下文',
    '',
    '## 1. 页面来源',
    '',
    `- Provider: ${designPage.provider}`,
    `- Source URL: ${designPage.sourceUrl ?? 'N/A'}`,
    `- Screenshot: ${designPage.screenshotPath ?? 'N/A'}`,
    `- Design Schema: ${schemaPath || 'N/A'}`,
    '',
    '## 2. 目标技术栈',
    '',
    `- Framework: ${framework}`,
    `- UI Library: ${uiLibrary}`,
    `- Style Mode: ${styleMode}`,
    '- Language: TypeScript',
    `- Target Platform: ${exportOptions.targetPlatform}`,
    `- Icon Export Format: ${exportOptions.iconExportFormat}`,
    `- Image Export Format: ${exportOptions.imageExportFormat}`,
    '',
    '## 3. 页面基础信息',
    '',
    `- Page Name: ${designPage.name}`,
    `- Width: ${designPage.width}`,
    `- Height: ${designPage.height}`,
    `- Background: ${designPage.backgroundColor ?? 'N/A'}`,
    '',
    '## 4. 设计 Tokens',
    '',
    renderTokens(designPage.tokens),
    '',
    '## 5. 页面结构推断',
    '',
    '根据图层坐标和 DOM 信息推断：',
    '',
    ...inferSections(designPage.layers).map((section, index) => `${index + 1}. ${section}`),
    '',
    '## 6. 主要图层',
    '',
    renderLayers(designPage.layers),
    '',
    '## 7. 图片和切图资源',
    '',
    renderAssets(designPage.assets),
    '',
    '## 8. 组件拆分建议',
    '',
    ...inferComponents(designPage.layers).map((component) => `- ${component}`),
    '',
    '## 9. 前端生成要求',
    '',
    '1. 严格根据截图和设计数据还原。',
    '2. 不要凭空添加设计稿没有的大模块。',
    '3. 优先使用 assets 目录中的真实图片。',
    '4. 使用 mock 数据驱动页面。',
    '5. 相似模块必须组件化。',
    '6. 抽离样式变量。',
    '7. 保留 loading、empty、error、hover、active、disabled 状态。',
    '8. 如果设计数据缺失，基于截图合理推断，并用 TODO 注释标记。',
    '9. 输出完整可运行代码。',
    '',
    '## 10. 采集警告',
    '',
    warnings.length > 0 ? warnings.map((warning) => `- ${warning}`).join('\n') : '- 暂无',
    '',
  ].join('\n');
}

function renderTokens(tokens?: DesignTokens): string {
  if (!tokens) {
    return [
      '### Colors',
      '',
      '- 暂无',
      '',
      '### Typography',
      '',
      '- 暂无',
      '',
      '### Radius',
      '',
      '- 暂无',
      '',
      '### Shadows',
      '',
      '- 暂无',
      '',
      '### Spacing',
      '',
      '- 暂无',
    ].join('\n');
  }

  return [
    '### Colors',
    '',
    renderList(tokens.colors.map((item) => `${item.name}: ${item.value}${item.usage ? ` (${item.usage})` : ''}`)),
    '',
    '### Typography',
    '',
    renderList(tokens.typography.map((item) => {
      const detail = [
        `${item.fontSize}px`,
        item.lineHeight ? `line-height ${item.lineHeight}px` : undefined,
        item.fontWeight ? `weight ${item.fontWeight}` : undefined,
        item.color,
      ].filter(Boolean).join(', ');
      return `${item.name}: ${detail}`;
    })),
    '',
    '### Radius',
    '',
    renderList(tokens.radius.map((item) => `${item.name}: ${item.value}px`)),
    '',
    '### Shadows',
    '',
    renderList(tokens.shadows.map((item) => `${item.name}: ${item.value}`)),
    '',
    '### Spacing',
    '',
    renderList(tokens.spacing.map((item) => `${item.name}: ${item.value}px`)),
  ].join('\n');
}

function renderLayers(layers: DesignLayer[]): string {
  const flattened = flattenLayers(layers)
    .filter((layer) => layer.type !== 'page')
    .sort((a, b) => (b.width * b.height) - (a.width * a.height))
    .slice(0, 80);

  if (flattened.length === 0) {
    return '- 暂无可用图层';
  }

  return flattened.map((layer) => {
    const style = layer.style
      ? [
          layer.style.fill ? `fill=${layer.style.fill}` : undefined,
          layer.style.color ? `color=${layer.style.color}` : undefined,
          layer.style.fontSize ? `fontSize=${layer.style.fontSize}` : undefined,
          layer.style.borderRadius ? `radius=${layer.style.borderRadius}` : undefined,
        ].filter(Boolean).join(', ')
      : '';

    return [
      `- name: ${layer.name}`,
      `  type: ${layer.type}`,
      `  rect: x=${round(layer.x)}, y=${round(layer.y)}, width=${round(layer.width)}, height=${round(layer.height)}`,
      layer.text ? `  text: ${layer.text}` : undefined,
      style ? `  style: ${style}` : undefined,
    ].filter(Boolean).join('\n');
  }).join('\n');
}

function renderAssets(assets: DesignAsset[]): string {
  if (assets.length === 0) {
    return '- 暂无可用资源';
  }

  return assets.map((asset) => [
    `- name: ${asset.name}`,
    `  localPath: ${asset.localPath ?? 'N/A'}`,
    `  width: ${asset.width ?? 'N/A'}`,
    `  height: ${asset.height ?? 'N/A'}`,
    `  layerId: ${asset.layerId ?? 'N/A'}`,
  ].join('\n')).join('\n');
}

function renderList(items: string[]): string {
  return items.length > 0 ? items.map((item) => `- ${item}`).join('\n') : '- 暂无';
}

function flattenLayers(layers: DesignLayer[]): DesignLayer[] {
  return layers.flatMap((layer) => [layer, ...flattenLayers(layer.children ?? [])]);
}

function inferSections(layers: DesignLayer[]): string[] {
  const allLayers = flattenLayers(layers);
  const hasInput = allLayers.some((layer) => /input|select|textarea|form|搜索|筛选|输入/.test(`${layer.name} ${layer.text ?? ''}`));
  const hasCards = allLayers.some((layer) => layer.type === 'frame' || layer.type === 'rect');
  const hasModal = allLayers.some((layer) => /modal|drawer|dialog|弹窗|抽屉/.test(`${layer.name} ${layer.text ?? ''}`));

  return [
    'Header',
    'Main Content',
    hasCards ? 'Card List / Content Blocks' : 'Content Blocks',
    hasInput ? 'Form Area / Filter Area' : 'Action Area',
    hasModal ? 'Modal / Drawer / Empty State' : 'Empty / Error State',
  ];
}

function inferComponents(layers: DesignLayer[]): string[] {
  const names = new Set(['PageHeader', 'ActionBar', 'ContentSection', 'EmptyState']);
  const allLayers = flattenLayers(layers);

  if (allLayers.some((layer) => /搜索|筛选|input|search|filter/.test(`${layer.name} ${layer.text ?? ''}`))) {
    names.add('SearchBar');
  }

  if (allLayers.some((layer) => /table|表格/.test(`${layer.name} ${layer.text ?? ''}`))) {
    names.add('DataTable');
  }

  if (allLayers.some((layer) => layer.type === 'rect' || layer.type === 'frame')) {
    names.add('DataCard');
  }

  return Array.from(names);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function getExportOptions(designPage: DesignPage): {
  targetPlatform: string;
  iconExportFormat: string;
  imageExportFormat: string;
} {
  const metadata = designPage.metadata?.exportOptions;

  if (metadata && typeof metadata === 'object') {
    const options = metadata as Record<string, unknown>;

    return {
      targetPlatform: typeof options.targetPlatform === 'string' ? options.targetPlatform : 'web',
      iconExportFormat: typeof options.iconExportFormat === 'string' ? options.iconExportFormat : 'svg',
      imageExportFormat: typeof options.imageExportFormat === 'string' ? options.imageExportFormat : 'webp',
    };
  }

  return {
    targetPlatform: 'web',
    iconExportFormat: 'svg',
    imageExportFormat: 'webp',
  };
}
