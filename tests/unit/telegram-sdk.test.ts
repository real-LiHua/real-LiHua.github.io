import type { AstroIntegrationLogger } from "astro";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vite-plus/test";

import { telegramSdkIntegration } from "../../src/lib/telegram-sdk";

const read = async (filePath: string): Promise<string> =>
  (await import("node:fs/promises")).readFile(new URL(filePath, import.meta.url), "utf8");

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

describe("telegram-sdk hook", () => {
  it("the Astro build hook uses the local public SDK asset", async () => {
    expect.hasAssertions();

    const directory = await mkdtemp(path.join(tmpdir(), "telegram-sdk-test-")),
      outputPath = path.join(directory, "telegram-web-app.js");
    try {
      await writeFile(outputPath, "window.Telegram.WebApp = {};", "utf8");

      const integration = telegramSdkIntegration({ outputPath }),
        hook = integration.hooks["astro:build:start"],
        logger = createLogger();

      expect(hook).toBeDefined();

      await hook!({
        logger,
        setPrerenderer: vi.fn<() => void>(),
      });

      expect(logger.info).toHaveBeenCalledTimes(1);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }, 10_000);

  it("fails when the local public SDK asset is missing", async () => {
    expect.hasAssertions();

    const integration = telegramSdkIntegration({
        outputPath: path.join(tmpdir(), `missing-telegram-sdk-${process.pid}.js`),
      }),
      hook = integration.hooks["astro:build:start"];

    await expect(
      hook!({
        logger: createLogger(),
        setPrerenderer: vi.fn<() => void>(),
      }),
    ).rejects.toThrow(/ENOENT/u);
  }, 10_000);
});

describe("telegram-sdk static deployment", () => {
  it("layout loads the local SDK and integration has no network fetch", async () => {
    expect.hasAssertions();

    const integrationSource = await read("../../src/lib/telegram-sdk.ts");
    const layout = await read("../../src/layouts/SiteLayout.astro");

    expect(integrationSource).toMatch(/"astro:build:start"/u);
    expect(integrationSource).not.toMatch(/fetch\(/u);
    expect(integrationSource).not.toMatch(/telegram\.org/u);

    expect(layout).toMatch(/<script is:inline src="\/telegram-web-app\.js"><\/script>/u);
    expect(layout).not.toMatch(/https:\/\/telegram\.org\/js\/telegram-web-app\.js/u);
  }, 10_000);
});
