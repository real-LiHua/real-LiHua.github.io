import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite-plus/pack";

/**
 * Build `src/bot/schema.ts` as a standalone, self-contained `tgcloud/schema.js`.
 *
 * The main `vp pack` pass code-splits modules shared with endpoints and handlers
 * into hashed `lib/` chunks, leaving `schema.js` as a re-export shim. Tgcloud's
 * `POST /migrate` (`tgcloud migrate --yes --local`) compiles `schema.js` under the
 * canonical module name `schema` and cannot resolve relative imports to those
 * hashed chunks ("Cannot find module by name: 'lib/main-...'").
 *
 * @param {object} [options] - Build options.
 * @param {string} [options.cwd] - Project root directory.
 * @param {string} [options.outDir] - Output directory for `schema.js`.
 */
export async function buildTgcloudSchema({ cwd = process.cwd(), outDir } = {}) {
  const resolvedOutDir = outDir ?? path.join(cwd, "tgcloud");
  await build({
    clean: false,
    config: false,
    cwd,
    deps: {
      neverBundle: ["sdk", "sdk/db"],
      onlyBundle: false,
    },
    dts: false,
    entry: { schema: path.join(cwd, "src/bot/schema.ts") },
    fixedExtension: false,
    format: "es",
    minify: true,
    outDir: resolvedOutDir,
    outputOptions: {
      codeSplitting: false,
    },
    platform: "browser",
    sourcemap: false,
    target: "baseline-widely-available",
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await buildTgcloudSchema();
}
