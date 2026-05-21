import type {
  AnalyzePageInput,
  AnalyzePageResult,
  DesignProvider,
} from '../DesignProvider.js';

export class FigmaProvider implements DesignProvider {
  type = 'figma';

  async analyzePage(_input: AnalyzePageInput): Promise<AnalyzePageResult> {
    throw new Error('FigmaProvider is not implemented yet. Planned inputs: fileKey, pageId, nodeId, accessToken.');
  }
}
