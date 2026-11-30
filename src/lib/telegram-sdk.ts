import { createHash } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { AstroIntegration } from "astro";

export const telegramSdkUrl = "https://telegram.org/js/telegram-web-app.js?65";

const defaultOutputPath = fileURLToPath(
  new URL("../../public/telegram-web-app.js", import.meta.url),
);
const fetchOptions: RequestInit = {
  credentials: "omit",
  referrerPolicy: "no-referrer",
};
const webAppAssignment = /window\.Telegram\.WebApp\s*=/u;

interface SdkFetchResponse {
  ok: boolean;
  status: number;
  text: () => string | Promise<string>;
}

export interface TelegramSdkFetchOptions {
  fetchImpl?: (url: string, options: RequestInit) => SdkFetchResponse | Promise<SdkFetchResponse>;
  outputPath?: string;
}

export async function fetchTelegramSdk({
  fetchImpl = globalThis.fetch,
  outputPath = defaultOutputPath,
}: TelegramSdkFetchOptions = {}) {
  const response = await fetchImpl(telegramSdkUrl, fetchOptions);
  if (!response.ok) {
    throw new Error(`Failed to fetch Telegram SDK (${response.status}): ${telegramSdkUrl}`);
  }

  const source = await response.text();
  if (!webAppAssignment.test(source)) {
    throw new Error("Fetched response is not the Telegram SDK");
  }

  const temporaryPath = `${outputPath}.tmp-${process.pid}`;
  await mkdir(dirname(outputPath), { recursive: true });
  try {
    await writeFile(temporaryPath, source, "utf8");
    await rename(temporaryPath, outputPath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw error;
  }

  return {
    bytes: Buffer.byteLength(source, "utf8"),
    outputPath,
    sha256: createHash("sha256").update(source, "utf8").digest("hex"),
  };
}

export const telegramSdkIntegration = (
  options: TelegramSdkFetchOptions = {},
): AstroIntegration => ({
  name: "blog-telegram-sdk",
  hooks: {
    "astro:build:start": async ({ logger }) => {
      const { bytes, outputPath, sha256 } = await fetchTelegramSdk(options);
      logger.info(`Fetched Telegram SDK (${bytes} bytes, sha256 ${sha256}) to ${outputPath}`);
    },
  },
});
