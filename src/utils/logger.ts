export const logger = {
  info(message: string, ...args: unknown[]) {
    console.error(`[design-to-code-mcp] ${message}`, ...args);
  },
  warn(message: string, ...args: unknown[]) {
    console.error(`[design-to-code-mcp][warn] ${message}`, ...args);
  },
  error(message: string, ...args: unknown[]) {
    console.error(`[design-to-code-mcp][error] ${message}`, ...args);
  },
};
