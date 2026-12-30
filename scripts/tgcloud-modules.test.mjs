import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "vite-plus/test";
import { checkTgcloudModules, findRelativeImport } from "./check-tgcloud-modules.mjs";
import { buildTgcloudSchema } from "./pack-tgcloud-schema.mjs";

const EXPECTED_SCHEMA_EXPORTS = [
  "aiConversations",
  "aiUsage",
  "commentNotificationSettings",
  "commentReactions",
  "commentUpvotes",
  "comments",
  "notificationMessages",
];

const MOCK_SDK_DB = `
const column = () => ({
  notNull() { return this; },
  default() { return this; },
  primaryKey() { return this; },
});
const colMap = new Proxy({}, { get: () => column() });
export const text = (name) => Object.assign(column(), { kind: "text", name });
export const integer = (name) => Object.assign(column(), { kind: "integer", name });
export const index = (name) => ({ name, on(...cols) { return { name, cols }; } });
export function table(name, columns, extra) {
  return { name, columns, indexes: extra ? extra(colMap) : undefined };
}
`;

async function withTempDir(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), "tgcloud-schema-test-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

test("buildTgcloudSchema emits a self-contained schema.js that only imports sdk/db", async () => {
  await withTempDir(async (dir) => {
    const projectDir = path.resolve(import.meta.dirname, "..");
    const outDir = path.join(dir, "tgcloud");
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, "handlers-keep.js"), "export default 1;\n");

    await buildTgcloudSchema({ cwd: projectDir, outDir });

    // Existing sibling build output is preserved.
    assert.equal(
      await readFile(path.join(outDir, "handlers-keep.js"), "utf8"),
      "export default 1;\n",
    );

    const code = await readFile(path.join(outDir, "schema.js"), "utf8");
    assert.equal(findRelativeImport(code), null);
    assert.deepEqual(
      [...code.matchAll(/\bfrom\s*["'](?<specifier>[^"']+)["']/gu)].map(
        (match) => match.groups?.specifier,
      ),
      ["sdk/db"],
    );

    // Evaluate the bundle against a stand-in for the platform `sdk/db` module.
    await writeFile(path.join(dir, "mock-sdk-db.mjs"), MOCK_SDK_DB);
    const executable = code.replaceAll(
      'from"sdk/db"',
      `from"${pathToFileURL(path.join(dir, "mock-sdk-db.mjs")).href}"`,
    );
    const schemaUrl = path.join(dir, "schema-eval.mjs");
    await writeFile(schemaUrl, executable);
    const schemaModule = await import(pathToFileURL(schemaUrl).href);

    assert.deepEqual(Object.keys(schemaModule).toSorted(), EXPECTED_SCHEMA_EXPORTS);
    assert.equal(schemaModule.comments.name, "comments");
    assert.equal(schemaModule.notificationMessages.name, "notification_messages");
    assert.deepEqual(Object.keys(schemaModule.comments.indexes), ["slugCreatedIdx"]);
  });
});

test("findRelativeImport detects relative static and dynamic imports only", () => {
  const relativeSamples = [
    'export{x}from"./lib/main-ac481b9e.js";',
    'import { a } from "../lib/schema.js";',
    'import "./lib/polyfill.js";',
    'const m = await import("./lib/chunk.js");',
  ];
  for (const code of relativeSamples) {
    assert.notEqual(findRelativeImport(code), null, `expected relative import in: ${code}`);
  }

  const nonRelativeSamples = [
    'import{index as e,integer as t,table as n,text as r}from"sdk/db";',
    'import { db } from "sdk";',
    "export default { schema: true };",
  ];
  for (const code of nonRelativeSamples) {
    assert.equal(findRelativeImport(code), null, `expected no relative import in: ${code}`);
  }
});

test("checkTgcloudModules rejects relative imports in schema.js and oversized modules", async () => {
  await withTempDir(async (dir) => {
    const errors = [];
    const warnings = [];
    const logger = {
      error: (msg) => errors.push(msg),
      warn: (msg) => warnings.push(msg),
    };

    await writeFile(path.join(dir, "schema.js"), 'import{table}from"sdk/db";export{table};\n');
    assert.equal(checkTgcloudModules({ logger, root: dir }), true);
    assert.deepEqual(errors, []);

    // Exact failure mode of tgcloud migrate --yes --local.
    await writeFile(
      path.join(dir, "schema.js"),
      'export{a as comments}from"./lib/main-ac481b9e.js";\n',
    );
    assert.equal(checkTgcloudModules({ logger, root: dir }), false);
    assert.ok(errors.some((msg) => msg.includes("must be self-contained")));

    errors.length = 0;
    await writeFile(path.join(dir, "schema.js"), 'import{table}from"sdk/db";\n');
    await writeFile(path.join(dir, "big.js"), `// ${"x".repeat(1_048_576)}`);
    assert.equal(checkTgcloudModules({ logger, root: dir }), false);
    assert.ok(errors.some((msg) => msg.includes("(limit 1048576)")));
  });
});
