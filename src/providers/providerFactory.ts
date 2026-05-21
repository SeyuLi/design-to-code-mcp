import { FigmaProvider } from './figma/FigmaProvider.js';
import { LanhuProvider } from './lanhu/LanhuProvider.js';
import { LocalImageProvider } from './local/LocalImageProvider.js';
import type { DesignProvider } from './DesignProvider.js';
import type { DesignProviderType } from '../schema/design.js';

export function createProvider(providerType: DesignProviderType): DesignProvider {
  switch (providerType) {
    case 'lanhu':
      return new LanhuProvider();
    case 'figma':
      return new FigmaProvider();
    case 'local':
      return new LocalImageProvider();
    case 'jsdesign':
    case 'mastergo':
    case 'pixso':
      throw new Error(`${providerType} provider is not implemented yet.`);
    default:
      return assertNever(providerType);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unsupported provider: ${String(value)}`);
}
