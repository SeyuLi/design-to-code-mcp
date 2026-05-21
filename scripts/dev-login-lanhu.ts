import 'dotenv/config';

import { loginLanhu } from '../src/providers/lanhu/loginLanhu.js';
import { logger } from '../src/utils/logger.js';

const loginUrl = process.argv[2];

try {
  const result = await loginLanhu({
    loginUrl,
    waitForEnter: true,
  });

  logger.info(result.message);
} catch (error) {
  logger.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
