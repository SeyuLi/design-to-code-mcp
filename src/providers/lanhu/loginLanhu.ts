import { createInterface } from 'node:readline/promises';
import { stdin, stderr } from 'node:process';
import path from 'node:path';

import { chromium } from 'playwright';
import type { Page } from 'playwright';

import type { LoginInput, LoginResult } from '../DesignProvider.js';
import { ensureDir } from '../../utils/file.js';
import { logger } from '../../utils/logger.js';
import { getLanhuAuthStatePath } from '../../utils/path.js';

export interface LoginLanhuOptions extends LoginInput {
  waitForEnter?: boolean;
  waitSeconds?: number;
}

const DEFAULT_LOGIN_URL = 'https://lanhuapp.com/';

export async function loginLanhu(input: LoginLanhuOptions = {}): Promise<LoginResult> {
  const authStatePath = getLanhuAuthStatePath();
  await ensureDir(path.dirname(authStatePath));

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  const loginUrl = input.loginUrl ?? process.env.LANHU_LOGIN_URL ?? DEFAULT_LOGIN_URL;

  try {
    await page.goto(loginUrl, {
      waitUntil: 'domcontentloaded',
      timeout: Number(process.env.LANHU_ANALYZE_TIMEOUT_MS ?? 60000),
    });

    if (input.waitForEnter) {
      logger.info('请在打开的 Chromium 中完成蓝湖登录，完成后回到终端按 Enter 保存登录态。');
      const readline = createInterface({ input: stdin, output: stderr });
      await readline.question('');
      readline.close();
    } else {
      logger.info(`请在打开的 Chromium 中完成蓝湖登录。最多等待 ${input.waitSeconds ?? defaultWaitSeconds()} 秒后自动保存登录态。`);
      await waitForLikelyLogin(page, input.waitSeconds ?? defaultWaitSeconds());
    }

    await context.storageState({ path: authStatePath });
    await browser.close();

    return {
      provider: 'lanhu',
      authStatePath,
      success: true,
      message: `蓝湖登录态已保存到 ${authStatePath}`,
    };
  } catch (error) {
    await browser.close().catch(() => undefined);
    throw error;
  }
}

async function waitForLikelyLogin(page: Page, waitSeconds: number): Promise<void> {
  const deadline = Date.now() + waitSeconds * 1000;

  while (Date.now() < deadline) {
    const url = page.url().toLowerCase();
    const cookies = await page.context().cookies().catch(() => []);
    const hasLanhuCookie = cookies.some((cookie) => /lanhu|sso|auth|token|session|uid/i.test(cookie.name));
    const onLoginPage = /login|passport|auth|sso/.test(url);

    if (hasLanhuCookie && !onLoginPage) {
      await page.waitForTimeout(2500);
      return;
    }

    await page.waitForTimeout(2000);
  }
}

function defaultWaitSeconds(): number {
  const value = Number(process.env.LANHU_LOGIN_WAIT_SECONDS ?? 180);
  return Number.isFinite(value) && value > 0 ? value : 180;
}
