import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");

test("build fetches the Telegram SDK before Astro builds", async () => {
  const packageJson = JSON.parse(await read("../../package.json"));
  assert.match(packageJson.scripts.build, /node scripts\/fetch-telegram-sdk\.mjs && astro build/u);
});

test("site loads the build-time local Telegram SDK", async () => {
  const layout = await read("../../src/layouts/SiteLayout.astro");
  assert.match(layout, /sdk\.src = "\/telegram-web-app\.js"/u);
  assert.doesNotMatch(layout, /https:\/\/telegram\.org\/js\/telegram-web-app\.js/u);
});
