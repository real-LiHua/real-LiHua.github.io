import { createHash } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { AstroIntegration } from "astro";

export const telegramSdkUrl = "https://telegram.org/js/telegram-web-app.js?65";
export const telegramSdkFallbackUrl = "https://real-lihua.github.io/telegram-web-app.js";

const defaultOutputPath = fileURLToPath(
    new URL("../../public/telegram-web-app.js", import.meta.url),
  ),
  fetchOptions: RequestInit = {
    credentials: "omit",
    referrerPolicy: "no-referrer",
  },
  webAppAssignment = /window\.Telegram\.WebApp\s*=/u;

interface SdkFetchResponse {
  ok: boolean;
  status: number;
  text: () => string | Promise<string>;
}

export interface TelegramSdkFetchOptions {
  fetchImpl?: (url: string, options: RequestInit) => SdkFetchResponse | Promise<SdkFetchResponse>;
  outputPath?: string;
}

export interface SdkFetchResult {
  bytes: number;
  outputPath: string;
  sha256: string;
}

async function fetchSdkSource(
  fetchImpl: NonNullable<TelegramSdkFetchOptions["fetchImpl"]>,
  url: string,
): Promise<string> {
  const response = await fetchImpl(url, fetchOptions);
  if (!response.ok) {
    throw new Error(`Failed to fetch Telegram SDK (${response.status}): ${url}`);
  }

  const source = await response.text();
  if (!webAppAssignment.test(source)) {
    throw new Error(`Fetched response is not the Telegram SDK: ${url}`);
  }

  return source;
}

const asError = (value: unknown): Error =>
  value instanceof Error ? value : new Error(String(value));

export async function fetchTelegramSdk({
  fetchImpl = globalThis.fetch,
  outputPath = defaultOutputPath,
}: TelegramSdkFetchOptions = {}): Promise<SdkFetchResult> {
  let source: string;
  try {
    source = await fetchSdkSource(fetchImpl, telegramSdkUrl);
  } catch (primaryError) {
    try {
      source = await fetchSdkSource(fetchImpl, telegramSdkFallbackUrl);
    } catch (fallbackError) {
      throw new Error(
        `Failed to fetch Telegram SDK: ${asError(primaryError).message}; fallback: ${
          asError(fallbackError).message
        }`,
        { cause: fallbackError },
      );
    }
  }

  const temporaryPath = `${outputPath}.tmp-${process.pid}`;
  await mkdir(path.dirname(outputPath), { recursive: true });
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
  hooks: {
    "astro:build:start": async ({ logger }): Promise<void> => {
      const { bytes, outputPath, sha256 } = await fetchTelegramSdk(options);
      logger.info(`Fetched Telegram SDK (${bytes} bytes, sha256 ${sha256}) to ${outputPath}`);
    },
  },
  name: "blog-telegram-sdk",
});
