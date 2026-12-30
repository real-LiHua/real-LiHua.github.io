import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Tgcloud compiles each module in QuickJS, which rejects source over 1 MiB:
// "Error: Module code is too long (max 1048576 bytes)".
const MAX_MODULE_BYTES = 1_048_576;
// Warn before the hard limit so a chunk can be split in the build (Rolldown
// `output.codeSplitting.maxSize`) before QuickJS rejects it.
const WARN_MODULE_BYTES = 900_000;

/**
 * Find a relative `import`/`export ... from`/`import()` specifier in module code.
 * Used to keep `tgcloud/schema.js` self-contained: `tgcloud migrate --local`
 * compiles it as module `schema` and cannot resolve relative chunk imports.
 *
 * @param {string} code - Module source code.
 * @returns {string | null} - The matched import prefix, or null.
 */
export function findRelativeImport(code) {
  const match = /(?:\bfrom|\bimport)\s*\(?\s*["']\.\.?\//u.exec(String(code));
  return match ? match[0] : null;
}

const jsFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return jsFiles(full);
    }
    return entry.isFile() && entry.name.endsWith(".js") ? [full] : [];
  });

/**
 * Check emitted tgcloud modules for the 1 MiB size limit and verify that
 * `schema.js` has no relative imports.
 *
 * @param {object} [options] - Check options.
 * @param {string} [options.root] - Tgcloud build output directory.
 * @param {{ error: (msg: string) => unknown, warn: (msg: string) => unknown }} [options.logger] - Logger.
 * @returns {boolean} - True when all checks pass.
 */
export function checkTgcloudModules({ logger = console, root = path.resolve("tgcloud") } = {}) {
  let ok = true;

  const schemaPath = path.join(root, "schema.js");
  const schemaCode = existsSync(schemaPath) ? readFileSync(schemaPath, "utf8") : "";
  const relativeImport = findRelativeImport(schemaCode);
  if (relativeImport) {
    logger.error(`${schemaPath} must be self-contained (found ${relativeImport})`);
    ok = false;
  }

  const sizes = jsFiles(root)
    .map((file) => ({ bytes: statSync(file).size, file }))
    .toSorted((left, right) => right.bytes - left.bytes);

  const oversized = sizes.filter(({ bytes }) => bytes > MAX_MODULE_BYTES);
  const nearLimit = sizes.filter(
    ({ bytes }) => bytes > WARN_MODULE_BYTES && bytes <= MAX_MODULE_BYTES,
  );

  if (oversized.length > 0) {
    for (const { bytes, file } of oversized) {
      logger.error(`${file} is ${bytes} bytes (limit ${MAX_MODULE_BYTES})`);
    }
    ok = false;
  } else {
    for (const { bytes, file } of nearLimit) {
      logger.warn(`${file} is ${bytes} bytes (near ${MAX_MODULE_BYTES} limit)`);
    }
  }

  return ok;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href &&
  !checkTgcloudModules()
) {
  process.exitCode = 1;
}
