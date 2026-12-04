import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  fetchTelegramSdk,
  telegramSdkFallbackUrl,
  telegramSdkIntegration,
  telegramSdkUrl,
} from "../../src/lib/telegram-sdk";

const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
const validSdk = "window.Telegram.WebApp = {};";
const response = (status: number, body: string) => ({
  ok: status >= 200 && status < 300,
  status,
  text: () => body,
});

test("the Astro build hook fetches the pinned SDK into the public asset", async () => {
  const directory = await mkdtemp(join(tmpdir(), "telegram-sdk-test-"));
  const outputPath = join(directory, "nested", "telegram-web-app.js");
  const calls: [string, RequestInit][] = [];
  try {
    const integration = telegramSdkIntegration({
      fetchImpl: (url, options) => {
        calls.push([url, options]);
        return response(200, validSdk);
      },
      outputPath,
    });
    const hook = integration.hooks["astro:build:start"];
    assert.ok(hook);
    await hook({
      logger: { info() {} },
      setPrerenderer() {},
    } as unknown as Parameters<typeof hook>[0]);

    assert.deepEqual(calls, [
      [telegramSdkUrl, { credentials: "omit", referrerPolicy: "no-referrer" }],
    ]);
    assert.equal(await readFile(outputPath, "utf8"), validSdk);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("falls back to the mirror when the pinned URL fails", async () => {
  const directory = await mkdtemp(join(tmpdir(), "telegram-sdk-fallback-"));
  const outputPath = join(directory, "telegram-web-app.js");
  const urls: string[] = [];
  try {
    await fetchTelegramSdk({
      fetchImpl: (url) => {
        urls.push(url);
        if (url === telegramSdkUrl) {
          throw new Error("network down");
        }
        return response(200, validSdk);
      },
      outputPath,
    });

    assert.deepEqual(urls, [telegramSdkUrl, telegramSdkFallbackUrl]);
    assert.equal(await readFile(outputPath, "utf8"), validSdk);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("falls back to the mirror when the pinned URL returns an error", async () => {
  const directory = await mkdtemp(join(tmpdir(), "telegram-sdk-fallback-"));
  const outputPath = join(directory, "telegram-web-app.js");
  try {
    await fetchTelegramSdk({
      fetchImpl: (url) =>
        url === telegramSdkUrl ? response(503, validSdk) : response(200, validSdk),
      outputPath,
    });

    assert.equal(await readFile(outputPath, "utf8"), validSdk);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("reports both failures when the pin and the mirror fail", async () => {
  const outputPath = join(tmpdir(), `telegram-sdk-double-error-${process.pid}.js`);
  const pending = fetchTelegramSdk({
    fetchImpl: (url) => response(url === telegramSdkUrl ? 503 : 404, validSdk),
    outputPath,
  });
  await assert.rejects(pending, /Telegram SDK \(503\).*Telegram SDK \(404\)/u);
});

test("rejects an unsuccessful Telegram SDK response", async () => {
  const outputPath = join(tmpdir(), `telegram-sdk-error-${process.pid}.js`);
  const pending = fetchTelegramSdk({
    fetchImpl: () => response(503, validSdk),
    outputPath,
  });
  await assert.rejects(pending, /Telegram SDK \(503\)/u);
});

test("rejects a response that is not the Telegram SDK", async () => {
  const outputPath = join(tmpdir(), `telegram-sdk-invalid-${process.pid}.js`);
  const pending = fetchTelegramSdk({
    fetchImpl: () => response(200, "<html>not the SDK</html>"),
    outputPath,
  });
  await assert.rejects(pending, /not the Telegram SDK/u);
});

test("no node script fetches the SDK and the site loads the local asset", async () => {
  const packageJson = JSON.parse(await read("../../package.json"));
  assert.equal(packageJson.scripts.build, "astro build");
  assert.equal(packageJson.scripts["test:sdk"], undefined);

  const config = await read("../../astro.config.ts");
  assert.match(config, /telegramSdkIntegration\(\)/u);
  assert.doesNotMatch(config, /fetch-telegram-sdk\.mjs/u);

  const integration = await read("../../src/lib/telegram-sdk.ts");
  assert.match(integration, /"astro:build:start"/u);

  const layout = await read("../../src/layouts/SiteLayout.astro");
  assert.match(layout, /sdk\.src = "\/telegram-web-app\.js"/u);
  assert.doesNotMatch(layout, /https:\/\/telegram\.org\/js\/telegram-web-app\.js/u);
});
