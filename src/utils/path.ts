import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFile = fileURLToPath(import.meta.url);
const inferredProjectRoot = path.resolve(path.dirname(currentFile), '..', '..');

export const projectRoot = process.env.DESIGN_MCP_ROOT
  ? path.resolve(process.env.DESIGN_MCP_ROOT)
  : inferredProjectRoot;

export function resolveFromRoot(...segments: string[]): string {
  return path.resolve(projectRoot, ...segments);
}

export function getAuthDir(): string {
  return path.resolve(projectRoot, process.env.DESIGN_MCP_AUTH_DIR ?? '.auth');
}

export function getOutputRoot(): string {
  return path.resolve(projectRoot, process.env.DESIGN_MCP_OUTPUT_DIR ?? 'output');
}

export function getTimestamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');

  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    '-',
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join('');
}

export function makeTimestampedOutputDir(provider: string): string {
  return path.join(getOutputRoot(), provider, getTimestamp());
}

export function getLanhuAuthStatePath(): string {
  return path.join(getAuthDir(), 'lanhu.json');
}

export function ensureAbsolutePath(inputPath: string): string {
  return path.isAbsolute(inputPath) ? inputPath : path.resolve(projectRoot, inputPath);
}
