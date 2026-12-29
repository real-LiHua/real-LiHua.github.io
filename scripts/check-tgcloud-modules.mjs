import { readdirSync, statSync } from "node:fs";
import path from "node:path";

// Tgcloud compiles each module in QuickJS, which rejects source over 1 MiB:
// "Error: Module code is too long (max 1048576 bytes)".
const MAX_MODULE_BYTES = 1_048_576;
const root = path.resolve("tgcloud");

const jsFiles = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return jsFiles(full);
    }
    return entry.isFile() && entry.name.endsWith(".js") ? [full] : [];
  });

const oversized = jsFiles(root)
  .map((file) => ({ bytes: statSync(file).size, file }))
  .filter(({ bytes }) => bytes > MAX_MODULE_BYTES);

if (oversized.length > 0) {
  for (const { bytes, file } of oversized) {
    console.error(`${file} is ${bytes} bytes (limit ${MAX_MODULE_BYTES})`);
  }
  process.exitCode = 1;
}
