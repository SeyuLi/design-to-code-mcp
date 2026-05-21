#!/usr/bin/env node
import 'dotenv/config';

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { createMcpServer } from './mcp/server.js';
import { logger } from './utils/logger.js';

const server = createMcpServer();
const transport = new StdioServerTransport();

await server.connect(transport);

logger.info('design-to-code-mcp server started.');
