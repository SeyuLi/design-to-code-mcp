import { analyzeLanhuPage } from './analyzeLanhuPage.js';
import { loginLanhu } from './loginLanhu.js';
import type {
  AnalyzePageInput,
  AnalyzePageResult,
  DesignProvider,
  LoginInput,
  LoginResult,
} from '../DesignProvider.js';
import type { DesignAsset } from '../../schema/design.js';

export class LanhuProvider implements DesignProvider {
  type = 'lanhu';

  async login(input: LoginInput): Promise<LoginResult> {
    return loginLanhu(input);
  }

  async analyzePage(input: AnalyzePageInput): Promise<AnalyzePageResult> {
    return analyzeLanhuPage(input);
  }

  async exportAssets(input: AnalyzePageInput): Promise<DesignAsset[]> {
    const result = await this.analyzePage(input);
    return result.designPage.assets;
  }
}
