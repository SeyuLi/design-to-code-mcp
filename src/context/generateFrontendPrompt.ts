import { readFile } from 'node:fs/promises';

export interface GenerateFrontendPromptInput {
  pageContextPath: string;
  framework: 'vue3' | 'react';
  uiLibrary: 'element-plus' | 'antd' | 'none';
  styleMode: 'scss' | 'css-modules' | 'tailwind';
}

export async function generateFrontendPrompt(input: GenerateFrontendPromptInput): Promise<string> {
  const context = await readFile(input.pageContextPath, 'utf8');
  const screenshot = matchLine(context, 'Screenshot');
  const designSchema = matchLine(context, 'Design Schema');
  const assetsDir = screenshot && screenshot !== 'N/A'
    ? screenshot.replace(/\/page\.[a-z0-9]+$/i, '/assets')
    : '请查看 page-context.md 中的资源列表';

  return [
    '请基于以下设计稿上下文生成前端页面。',
    '',
    '## 输入材料',
    '',
    `- page-context.md: ${input.pageContextPath}`,
    `- screenshot: ${screenshot ?? '见 page-context.md'}`,
    `- assetsDir: ${assetsDir}`,
    `- design-schema.json: ${designSchema ?? '见 page-context.md'}`,
    '',
    '## 技术栈',
    '',
    `- ${formatFramework(input.framework)}`,
    '- TypeScript',
    `- ${formatUiLibrary(input.uiLibrary)}`,
    `- ${formatStyleMode(input.styleMode)}`,
    '',
    '## 开发要求',
    '',
    '1. 先分析页面结构，不要直接写代码。',
    '2. 给出组件拆分方案。',
    '3. 按组件拆分输出完整代码。',
    '4. 页面使用 mock 数据驱动。',
    '5. 所有图片优先从 assetsDir 引入。',
    '6. 样式尽量使用设计 tokens。',
    '7. 保证高还原度。',
    '8. 保留 loading、empty、error、hover、active、disabled 状态。',
    '9. 输出文件目录结构。',
    '10. 所有代码可直接放入 Vite 项目运行。',
    '11. 不允许凭空添加设计稿中不存在的大模块。',
    '12. 如果图层数据不完整，请以截图为准，并用 TODO 标记推断位置。',
    '',
    '## 输出目录建议',
    '',
    '```txt',
    'src/',
    '├── views/',
    '│   └── GeneratedPage/',
    input.framework === 'vue3' ? '│       ├── index.vue' : '│       ├── index.tsx',
    '│       ├── components/',
    '│       ├── mock/',
    '│       └── styles/',
    '└── assets/',
    '```',
    '',
    '## 设计上下文摘要',
    '',
    context.slice(0, 8000),
  ].join('\n');
}

function matchLine(context: string, label: string): string | undefined {
  const match = context.match(new RegExp(`^- ${label}:\\s*(.+)$`, 'm'));
  return match?.[1]?.trim();
}

function formatFramework(framework: GenerateFrontendPromptInput['framework']): string {
  return framework === 'vue3' ? 'Vue 3' : 'React';
}

function formatUiLibrary(uiLibrary: GenerateFrontendPromptInput['uiLibrary']): string {
  if (uiLibrary === 'none') {
    return 'No UI Library';
  }

  return uiLibrary === 'element-plus' ? 'Element Plus' : 'Ant Design';
}

function formatStyleMode(styleMode: GenerateFrontendPromptInput['styleMode']): string {
  if (styleMode === 'scss') {
    return 'SCSS';
  }

  if (styleMode === 'css-modules') {
    return 'CSS Modules';
  }

  return 'Tailwind CSS';
}
