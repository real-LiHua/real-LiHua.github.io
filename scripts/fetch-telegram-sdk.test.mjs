import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fetchTelegramSdk, telegramSdkUrl } from "./fetch-telegram-sdk.mjs";

const validSdk = "window.Telegram.WebApp = {};";

const response = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: () => body,
});

test("fetches the pinned Telegram SDK into the local public asset", async () => {
  const directory = await mkdtemp(join(tmpdir(), "telegram-sdk-test-"));
  const outputPath = join(directory, "nested", "telegram-web-app.js");
  const calls = [];
  try {
    const result = await fetchTelegramSdk({
      fetchImpl: (...args) => {
        calls.push(args);
        return response(200, validSdk);
      },
      outputPath,
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], telegramSdkUrl);
    assert.deepEqual(calls[0][1], { credentials: "omit", referrerPolicy: "no-referrer" });
    assert.equal(await readFile(outputPath, "utf8"), validSdk);
    assert.match(result.sha256, /^[a-f\d]{64}$/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("rejects an unsuccessful Telegram SDK response", async () => {
  const pending = fetchTelegramSdk({
    fetchImpl: () => response(503, validSdk),
    outputPath: join(tmpdir(), `telegram-sdk-error-${process.pid}.js`),
  });
  await assert.rejects(pending, /Telegram SDK \(503\)/u);
});

test("rejects a response that is not the Telegram SDK", async () => {
  const pending = fetchTelegramSdk({
    fetchImpl: () => response(200, "<html>not the SDK</html>"),
    outputPath: join(tmpdir(), `telegram-sdk-invalid-${process.pid}.js`),
  });
  await assert.rejects(pending, /not the Telegram SDK/u);
});
