import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "vite-plus/test";

/**
 * @typedef {Object} PackageJson
 * @property {Record<string, string>} dependencies The direct runtime dependencies.
 * @property {Record<string, string>} devDependencies The direct development dependencies.
 */

/**
 * @param {unknown} value - A value that may be a map of dependency names to versions.
 * @returns {value is Record<string, string>} - Whether the value is a string map.
 */
function isStringMap(value) {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return Object.values(value).every((entry) => typeof entry === "string");
}

/**
 * @param {unknown} value - A parsed package.json object.
 * @returns {value is PackageJson} - Whether it declares both dependency maps.
 */
function isPackageJson(value) {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const dependencyMaps = Object.entries(value).filter(
    ([name]) => name === "dependencies" || name === "devDependencies",
  );
  return dependencyMaps.length === 2 && dependencyMaps.every(([, entry]) => isStringMap(entry));
}

/**
 * @param {string} text - JSON text to parse.
 * @returns {unknown} - The parsed value.
 */
function parseJson(text) {
  return JSON.parse(text);
}

test("satteri is the configured renderer without direct remark or rehype dependencies", async () => {
  const astroConfig = await readFile(new URL("../astro.config.ts", import.meta.url), "utf8"),
    markdownModule = await readFile(new URL("../src/lib/markdown.ts", import.meta.url), "utf8");
  const parsedPackageJson = parseJson(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.ok(
    isPackageJson(parsedPackageJson),
    "package.json is missing a dependencies or devDependencies map",
  );
  const forbiddenDirectDependencies = Object.keys({
    ...parsedPackageJson.dependencies,
    ...parsedPackageJson.devDependencies,
  }).filter((name) => /^(?:unified|remark-|rehype-)/u.test(name));

  assert.deepEqual(forbiddenDirectDependencies, []);
  assert.match(astroConfig, /processor:\s*markdownProcessor/u);
  assert.match(markdownModule, /satteri\(/u);
  assert.doesNotMatch(astroConfig, /\b(?:unified|remark|rehype)\b/u);

  const dependencyTree = execFileSync("pnpm", ["why", "unified", "remark", "rehype"], {
    encoding: "utf8",
  });
  assert.match(dependencyTree, /unified@/u);
  assert.match(dependencyTree, /remark-/u);
  assert.match(dependencyTree, /rehype-/u);
});
