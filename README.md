# Design-to-Code MCP

Design-to-Code MCP 是一个本地 stdio MCP Server，用于把设计平台页面分析成 Codex 更容易消费的上下文。当前 MVP 优先支持蓝湖 Lanhu，同时通过 `DesignProvider` 抽象预留 Figma、即时设计、MasterGo、Pixso 和本地截图等平台扩展。

## 功能设计

核心链路：

```txt
DesignProvider 抽象层
  -> LanhuProvider / FigmaProvider / LocalImageProvider
  -> 统一 Design Schema
  -> MCP Tools
  -> page-context.md + assets
  -> Codex 生成 Vue / React 页面
```

当前已实现：

- `design_configure_project`：读取或更新项目级设计偏好，保存到目标项目 `.design-to-code-mcp/config.json`。
- `design_login`：打开真实 Chromium 浏览器，保存蓝湖登录态到 `.auth/lanhu.json`。
- `design_analyze_page`：复用登录态打开蓝湖原型地址，采集截图、DOM 信息、疑似设计接口响应、资源文件，并生成 `page-context.md` 和 `design-schema.json`。
- `design_generate_frontend_prompt`：根据 `page-context.md` 生成适合 Codex 继续开发前端页面的提示词。
- `design_export_assets`：从分析结果中整理已导出的资源。
- `LocalImageProvider`：支持把本地图片作为兜底输入，生成基础设计上下文。
- `FigmaProvider`：保留可扩展骨架，后续可接入 `fileKey`、`pageId`、`nodeId`、`accessToken`。

蓝湖资源采集会优先处理：

- 右侧“切图”面板中的选中资源，自动尝试设置开发平台和切图格式后下载。
- DOM 中的 `<svg>`、`data:image/*`、mask/background 图片。
- 网络接口中的图片 URL、内嵌 SVG、data URI。

## 安装

```bash
npm install
npx playwright install chromium
```

## 开发运行

```bash
npm run dev
```

构建：

```bash
npm run build
npm start
```

## 登录蓝湖

MCP stdio 会占用 stdin，因此推荐开发时先使用脚本登录：

```bash
npm run login:lanhu
```

脚本会打开 Chromium。你可以使用微信扫码、账号密码、短信验证码或企业 SSO 登录；完成后回到终端按 Enter，登录态会保存到：

```txt
.auth/lanhu.json
```

也可以通过 MCP Tool 调用：

```json
{
  "provider": "lanhu",
  "loginUrl": "https://lanhuapp.com/"
}
```

MCP Tool 会打开浏览器并在等待窗口内尝试保存登录态。如果登录态过期，重新调用 `design_login` 或 `npm run login:lanhu` 即可。

## MCP Tools

### design_configure_project

读取或更新项目级设计偏好。用户只需要为一个项目选择一次，后续 `design_analyze_page` 会自动复用；需要调整时再次调用这个工具即可。

输入：

```ts
{
  projectRoot?: string;
  targetPlatform?: "ios" | "android" | "web" | "wechat-miniprogram" | "pixel" | "custom";
  iconExportFormat?: "svg" | "png" | "jpg" | "jpeg" | "webp" | "pdf";
  imageExportFormat?: "webp" | "png" | "jpg" | "jpeg";
}
```

示例：

```json
{
  "projectRoot": "/absolute/path/to/frontend-project",
  "targetPlatform": "web",
  "iconExportFormat": "svg",
  "imageExportFormat": "webp"
}
```

配置文件位置：

```txt
/absolute/path/to/frontend-project/.design-to-code-mcp/config.json
```

### design_login

打开设计平台登录页，让用户手动登录并保存登录态。

输入：

```ts
{
  provider: "lanhu" | "figma";
  loginUrl?: string;
}
```

输出：

```ts
{
  provider: string;
  authStatePath: string;
  success: boolean;
  message: string;
}
```

第一阶段只支持 `provider = "lanhu"`。

### design_analyze_page

分析设计稿页面，输出截图、原始数据、标准化数据和 Codex 上下文。

输入：

```ts
{
  provider: "lanhu" | "figma" | "local";
  url?: string;
  fileKey?: string;
  pageId?: string;
  imagePath?: string;
  projectRoot?: string;
  framework?: "vue3" | "react";
  uiLibrary?: "element-plus" | "antd" | "none";
  styleMode?: "scss" | "css-modules" | "tailwind";
  targetPlatform?: "ios" | "android" | "web" | "wechat-miniprogram" | "pixel" | "custom";
  iconExportFormat?: "svg" | "png" | "jpg" | "jpeg" | "webp" | "pdf";
  imageExportFormat?: "webp" | "png" | "jpg" | "jpeg";
}
```

蓝湖示例：

```json
{
  "provider": "lanhu",
  "url": "https://lanhuapp.com/...",
  "framework": "vue3",
  "uiLibrary": "element-plus",
  "styleMode": "scss",
  "targetPlatform": "web",
  "iconExportFormat": "svg",
  "imageExportFormat": "webp"
}
```

如果用户需求里没有明确平台和导出格式，调用前建议询问用户；无人指定时默认：

- 开发平台：`web`
- 图标导出：`svg`
- 图片导出：优先 `webp`，如果蓝湖或源资源不支持则保留原始格式

这些默认值会在首次分析时写入项目配置。后续同一项目会自动复用，不需要重复询问。

输出目录：

```txt
output/
└── lanhu/
    └── 20260521-103000/
        ├── page.png
        ├── page-context.md
        ├── raw-api-responses.json
        ├── dom-info.json
        ├── design-schema.json
        ├── assets/
        └── debug/
```

本地图片兜底示例：

```json
{
  "provider": "local",
  "imagePath": "/absolute/path/to/screenshot.png",
  "framework": "react",
  "uiLibrary": "antd",
  "styleMode": "css-modules"
}
```

### design_generate_frontend_prompt

根据已生成的 `page-context.md` 生成适合 Codex 的前端开发提示词。

输入：

```ts
{
  pageContextPath: string;
  framework: "vue3" | "react";
  uiLibrary: "element-plus" | "antd" | "none";
  styleMode: "scss" | "css-modules" | "tailwind";
}
```

### design_export_assets

从分析结果中导出或整理资源文件。

输入：

```ts
{
  provider: "lanhu" | "figma" | "local";
  sourcePath?: string;
  pageId?: string;
  outputDir?: string;
}
```

`sourcePath` 可以是分析输出目录，也可以直接指向 `design-schema.json`。

## Codex MCP 配置

生产构建后：

```toml
[mcp_servers.design_to_code]
command = "node"
args = ["/absolute/path/to/design-to-code-mcp/dist/index.js"]

[mcp_servers.design_to_code.env]
NODE_ENV = "production"
```

开发阶段：

```toml
[mcp_servers.design_to_code]
command = "npx"
args = ["tsx", "/absolute/path/to/design-to-code-mcp/src/index.ts"]
```

## 错误处理

- 未登录：`请先调用 design_login 并完成蓝湖登录。`
- 登录态过期：`蓝湖登录态可能已过期，请重新调用 design_login。`
- 无权限：`当前账号可能无权访问该蓝湖原型，请确认账号权限。`
- 接口数据不足：`未抓取到完整图层数据，已降级为截图 + DOM 信息模式。`
- 资源下载失败：单个资源失败会记录到 `warnings`，不会中断整体分析。

## 注意事项

- 不保存账号密码，不要求配置 token，不硬编码 Cookie。
- `.auth/`、`output/` 已加入 `.gitignore`。
- 只能访问当前登录账号有权限的页面，不绕过平台权限。
