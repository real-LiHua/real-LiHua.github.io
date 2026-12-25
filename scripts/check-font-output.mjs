import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const { dirname, join, relative, resolve, sep } = path;

/**
 * Find all CSS files in a directory recursively.
 * @param {string} directory - The directory to search.
 * @returns {Promise<string[]>} List of CSS file paths.
 */
async function findCssFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const filePath = join(directory, entry.name);
      if (entry.isDirectory()) {
        return findCssFiles(filePath);
      }
      if (entry.isFile() && entry.name.endsWith(".css")) {
        return [filePath];
      }
      return [];
    }),
  );
  return nested.flat();
}

/**
 * Check that generated font output contains only local WOFF2 assets.
 * @param {string} outputDir - The output directory to check.
 * @returns {Promise<{ cssFiles: string[]; fontFiles: string[] }>} The CSS and font file paths.
 */
export async function checkFontOutput(outputDir) {
  const cssFiles = await findCssFiles(outputDir);
  const fontFiles = new Set();
  let hasFontFace = false;

  for (const cssPath of cssFiles) {
    const css = await readFile(cssPath, "utf8");
    const fontFaces = css.match(/@font-face\s*\{[^}]*\}/giu) ?? [];
    for (const fontFace of fontFaces) {
      hasFontFace = true;
      const urls = [
        ...fontFace.matchAll(/url\(\s*(?<quote>['"]?)(?<source>[^'")]+)\k<quote>\s*\)/giu),
      ];
      for (const { groups } of urls) {
        const source = groups?.source ?? "";
        if (/^(?:https?:)?\/\//iu.test(source) || /^data:/iu.test(source)) {
          throw new Error(`Generated font CSS contains an external font URL: ${source}`);
        }
        if (!/\.woff2(?:[?#]|$)/iu.test(source)) {
          continue;
        }

        const pathPart = decodeURIComponent(source.split(/[?#]/u, 1)[0]);
        const fontPath = pathPart.startsWith("/")
          ? resolve(outputDir, `.${pathPart}`)
          : resolve(dirname(cssPath), pathPart);
        const relativePath = relative(outputDir, fontPath);
        if (relativePath.startsWith(`..${sep}`) || relativePath === "..") {
          throw new Error(`Generated font asset is outside the site output: ${source}`);
        }
        const statResult = await stat(fontPath);
        if (!statResult.isFile()) {
          throw new Error(`Generated WOFF2 font asset does not exist: ${source}`);
        }
        fontFiles.add(fontPath);
      }
    }
  }

  if (!hasFontFace || fontFiles.size === 0) {
    throw new Error("No generated local WOFF2 font assets were found in the site output");
  }
  return { cssFiles, fontFiles: [...fontFiles] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.env.GITHUB_ACTIONS === "true") {
    const outputDir = process.argv[2] ?? "dist/client";
    const result = await checkFontOutput(outputDir);
    process.stdout.write(`Verified ${result.fontFiles.length} local WOFF2 font asset(s).\n`);
  } else {
    process.stdout.write("Font output verification skipped outside GitHub Actions.\n");
  }
}
