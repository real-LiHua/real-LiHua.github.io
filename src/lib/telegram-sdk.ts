import { access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { AstroIntegration } from "astro";

export const telegramSdkPublicPath = "/telegram-web-app.js";

const defaultOutputPath = fileURLToPath(
  new URL("../../public/telegram-web-app.js", import.meta.url),
);

export interface TelegramSdkOptions {
  outputPath?: string;
}

export const telegramSdkIntegration = ({
  outputPath = defaultOutputPath,
}: TelegramSdkOptions = {}): AstroIntegration => ({
  hooks: {
    "astro:build:start": async ({ logger }): Promise<void> => {
      await access(outputPath);
      logger.info(`Using local Telegram SDK asset: ${path.relative(process.cwd(), outputPath)}`);
    },
  },
  name: "blog-telegram-sdk",
});
