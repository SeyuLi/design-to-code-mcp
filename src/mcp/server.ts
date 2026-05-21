import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { registerTools } from './tools.js';

export function createMcpServer(): McpServer {
  const server = new McpServer({
    name: 'design-to-code-mcp',
    version: '0.1.0',
  });

  registerTools(server);

  return server;
}
