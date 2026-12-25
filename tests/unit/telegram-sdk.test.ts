import type { AstroIntegrationLogger } from "astro";
import {
  fetchTelegramSdk,
  telegramSdkFallbackUrl,
  telegramSdkIntegration,
  telegramSdkUrl,
} from "../../src/lib/telegram-sdk";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";

const read = async (filePath: string): Promise<string> =>
  readFile(new URL(filePath, import.meta.url), "utf8");
const validSdk = "window.Telegram.WebApp = {};";
const response = (
  status: number,
  body: string,
): {
  ok: boolean;
  status: number;
  text: () => string;
} => ({
  ok: status >= 200 && status < 300,
  status,
  text: () => body,
});

const createLogger = (): AstroIntegrationLogger => ({
  close: vi.fn<() => void>(),
  debug: vi.fn<() => void>(),
  error: vi.fn<() => void>(),
  flush: vi.fn<() => void>(),
  fork: (): AstroIntegrationLogger => createLogger(),
  info: vi.fn<() => void>(),
  label: "test",
  options: { destination: { write: vi.fn<() => void>() }, level: "info" },
  warn: vi.fn<() => void>(),
});

const makeNetworkFallbackFetch =
  (urls: string[]): ((url: string) => ReturnType<typeof response>) =>
  (url: string) => {
    urls.push(url);
    if (url === telegramSdkUrl) {
      throw new Error("network down");
    }
    return response(200, validSdk);
  };

const makeStatusFallbackFetch = (url: string): ReturnType<typeof response> =>
  url === telegramSdkUrl ? response(503, validSdk) : response(200, validSdk);

const makeDoubleFailureFetch = (url: string): ReturnType<typeof response> =>
  response(url === telegramSdkUrl ? 503 : 404, validSdk);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readPackageJson = async (filePath: string): Promise<Record<string, unknown>> => {
  const parsed: unknown = JSON.parse(await read(filePath));
  if (!isRecord(parsed)) {
    throw new Error(`${filePath} is not a JSON object`);
  }
  return parsed;
};

const readScripts = async (filePath: string): Promise<Record<string, string | undefined>> => {
  const parsed = await readPackageJson(filePath);
  const { scripts } = parsed;
  if (!isRecord(scripts)) {
    return {};
  }
  const entries: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(scripts)) {
    entries[name] = typeof value === "string" ? value : undefined;
  }
  return entries;
};

describe("telegram-sdk hook", () => {
  it("the Astro build hook fetches the pinned SDK into the public asset", async () => {
    expect.hasAssertions();

    const directory = await mkdtemp(path.join(tmpdir(), "telegram-sdk-test-")),
      outputPath = path.join(directory, "nested", "telegram-web-app.js"),
      calls: [string, RequestInit][] = [];
    try {
      const integration = telegramSdkIntegration({
          fetchImpl: (url, options) => {
            calls.push([url, options]);
            return response(200, validSdk);
          },
          outputPath,
        }),
        hook = integration.hooks["astro:build:start"];

      expect(hook).toBeDefined();

      await hook!({
        logger: createLogger(),
        setPrerenderer: vi.fn<() => void>(),
      });

      expect(calls).toStrictEqual([
        [telegramSdkUrl, { credentials: "omit", referrerPolicy: "no-referrer" }],
      ]);
      await expect(readFile(outputPath, "utf8")).resolves.toBe(validSdk);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }, 10_000);
});

describe("telegram-sdk fetch", () => {
  it("falls back to the mirror when the pinned URL fails", async () => {
    expect.hasAssertions();

    const directory = await mkdtemp(path.join(tmpdir(), "telegram-sdk-fallback-")),
      outputPath = path.join(directory, "telegram-web-app.js"),
      urls: string[] = [];
    try {
      await fetchTelegramSdk({
        fetchImpl: makeNetworkFallbackFetch(urls),
        outputPath,
      });

      expect(urls).toStrictEqual([telegramSdkUrl, telegramSdkFallbackUrl]);
      await expect(readFile(outputPath, "utf8")).resolves.toBe(validSdk);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }, 10_000);

  it("falls back to the mirror when the pinned URL returns an error", async () => {
    expect.hasAssertions();

    const directory = await mkdtemp(path.join(tmpdir(), "telegram-sdk-fallback-")),
      outputPath = path.join(directory, "telegram-web-app.js");
    try {
      await fetchTelegramSdk({
        fetchImpl: makeStatusFallbackFetch,
        outputPath,
      });

      await expect(readFile(outputPath, "utf8")).resolves.toBe(validSdk);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }, 10_000);
});

describe("telegram-sdk errors", () => {
  it("reports both failures when the pin and the mirror fail", async () => {
    expect.hasAssertions();

    const outputPath = path.join(tmpdir(), `telegram-sdk-double-error-${process.pid}.js`),
      pending = fetchTelegramSdk({
        fetchImpl: makeDoubleFailureFetch,
        outputPath,
      });

    await expect(pending).rejects.toThrow(/Telegram SDK \(503\).*Telegram SDK \(404\)/u);
  }, 10_000);

  it("rejects an unsuccessful Telegram SDK response", async () => {
    expect.hasAssertions();

    const outputPath = path.join(tmpdir(), `telegram-sdk-error-${process.pid}.js`),
      pending = fetchTelegramSdk({
        fetchImpl: () => response(503, validSdk),
        outputPath,
      });

    await expect(pending).rejects.toThrow(/Telegram SDK \(503\)/u);
  }, 10_000);

  it("rejects a response that is not the Telegram SDK", async () => {
    expect.hasAssertions();

    const outputPath = path.join(tmpdir(), `telegram-sdk-invalid-${process.pid}.js`),
      pending = fetchTelegramSdk({
        fetchImpl: () => response(200, "<html>not the SDK</html>"),
        outputPath,
      });

    await expect(pending).rejects.toThrow(/not the Telegram SDK/u);
  }, 10_000);
});

describe("telegram-sdk static deployment", () => {
  it("no node script fetches the SDK and the site loads the local asset", async () => {
    expect.hasAssertions();

    const scripts = await readScripts("../../package.json");

    expect(scripts.build).toBe("astro build");
    expect(scripts["test:sdk"]).toBeUndefined();

    const config = await read("../../astro.config.ts");

    expect(config).toMatch(/telegramSdkIntegration\(\)/u);
    expect(config).not.toMatch(/fetch-telegram-sdk\.mjs/u);
  }, 10_000);

  it("build hook and layout load the local SDK", async () => {
    expect.hasAssertions();

    const integration = await read("../../src/lib/telegram-sdk.ts");

    expect(integration).toMatch(/"astro:build:start"/u);

    const layout = await read("../../src/layouts/SiteLayout.astro");

    expect(layout).toMatch(/sdk\.src = "\/telegram-web-app\.js"/u);
    expect(layout).not.toMatch(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/u);
  }, 10_000);

  it("build script is astro build", async () => {
    expect.hasAssertions();

    const scripts = await readScripts("../../package.json");

    expect(scripts.build).toBe("astro build");
  }, 10_000);
});
