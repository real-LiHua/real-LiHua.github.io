import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { findPreparedMapleFont, mapleFontInputDirectory, pickMapleFontFile } from "./maple-font";

/** Family name reported by the Maple Mono Normal NF CN font metadata. */
export const OG_FONT_FAMILY = "Maple Mono Normal NF CN";

const projectRoot = process.cwd();

interface ResolveMapleFontOptions {
  env?: Record<string, string | undefined>;
  exists?: (fontPath: string) => boolean;
  listDirectory?: (directoryPath: string) => string[];
  root?: string;
  home?: string;
}

interface FontResolutionContext {
  env: Record<string, string | undefined>;
  exists: (fontPath: string) => boolean;
  root: string;
  home: string;
  listDirectory: (directoryPath: string) => string[];
}

/**
 * Get the system directories searched for the Maple Mono font.
 * @param {string} root - The project root directory.
 * @param {string} home - The user home directory.
 * @returns {string[]} The list of system font directories.
 */
function systemFontDirectories(root: string, home: string): string[] {
  return [
    path.join(root, "public", "fonts"),
    path.join("/usr/share/fonts", "maple"),
    path.join("/usr/local/share/fonts", "maple"),
    path.join(home, ".local", "share", "fonts", "maple"),
    path.join(home, "Library", "Fonts"),
    "/Library/Fonts",
  ];
}

/**
 * Find a Maple Mono font file in a directory.
 * @param {((directoryPath: string) => string[])} listDirectory - Directory listing function.
 * @param {string} directory - The directory to search.
 * @returns {string | undefined} The font filename, or undefined when not found.
 */
function pickSystemFontFile(
  listDirectory: (directoryPath: string) => string[],
  directory: string,
): string | undefined {
  return pickMapleFontFile(listDirectory(directory));
}

/**
 * Find the Maple Mono font in system directories.
 * @param {((directoryPath: string) => string[])} listDirectory - Directory listing function.
 * @param {string} root - The project root directory.
 * @param {string} home - The user home directory.
 * @returns {string | undefined} The absolute font path, or undefined when not found.
 */
function findSystemFont(
  listDirectory: (directoryPath: string) => string[],
  root: string,
  home: string,
): string | undefined {
  for (const directory of systemFontDirectories(root, home)) {
    const systemFont = pickSystemFontFile(listDirectory, directory);
    if (systemFont !== undefined) {
      return path.join(directory, systemFont);
    }
  }
  return undefined;
}

/**
 * Resolve the font path from the MAPLE_FONT_PATH environment variable.
 * @param {FontResolutionContext} ctx - The resolution context.
 * @returns {string | undefined} The configured font path, or undefined when not set.
 */
function resolveConfiguredPath(ctx: FontResolutionContext): string | undefined {
  const { env, exists } = ctx;
  const configuredPath = env.MAPLE_FONT_PATH?.trim();
  if (configuredPath === undefined || configuredPath === "") {
    return undefined;
  }
  if (exists(configuredPath)) {
    return configuredPath;
  }
  throw new Error(`MAPLE_FONT_PATH points to a missing font file: ${configuredPath}`);
}

/**
 * Resolve the font path from the prepared font directory.
 * @param {FontResolutionContext} ctx - The resolution context.
 * @returns {string | undefined} The prepared font path, or undefined when not found.
 */
function resolvePreparedFont(ctx: FontResolutionContext): string | undefined {
  const { root, listDirectory } = ctx;
  return findPreparedMapleFont(root, listDirectory);
}

/**
 * Resolve the font path from system directories.
 * @param {FontResolutionContext} ctx - The resolution context.
 * @returns {string | undefined} The system font path, or undefined when not found.
 */
function resolveSystemFont(ctx: FontResolutionContext): string | undefined {
  const { listDirectory, root, home } = ctx;
  return findSystemFont(listDirectory, root, home);
}

/**
 * Resolve the font path from the resolution context.
 * @param {FontResolutionContext} ctx - The resolution context.
 * @returns {string} The absolute path to a usable Maple Mono font file.
 */
function resolveFromOptions(ctx: FontResolutionContext): string {
  const configuredPath = resolveConfiguredPath(ctx);
  if (configuredPath !== undefined) {
    return configuredPath;
  }
  const preparedFont = resolvePreparedFont(ctx);
  if (preparedFont !== undefined) {
    return preparedFont;
  }
  const systemFont = resolveSystemFont(ctx);
  if (systemFont !== undefined) {
    return systemFont;
  }
  throw new Error(
    [
      "Cannot locate the Maple Mono Normal NF CN font for OpenGraph images.",
      "Install the font, run `pnpm run prepare:font` in GitHub Actions, or set MAPLE_FONT_PATH to a TTF/OTF file.",
      `Searched: ${[mapleFontInputDirectory(ctx.root), ...systemFontDirectories(ctx.root, ctx.home)].join(", ")}`,
    ].join("\n"),
  );
}

/**
 * Locate the Maple Mono Normal NF CN font used to render OpenGraph images.
 *
 * Mirrors the site font strategy: GitHub Actions prepares the verified release into
 * `.cache/maple-font/input`, while local builds use the installed system font. `MAPLE_FONT_PATH`
 * overrides both when the font lives elsewhere.
 *
 * @param {ResolveMapleFontOptions} options - Resolution overrides (env, fs, root, home).
 * @returns {string} The absolute path to a usable Maple Mono font file.
 */
export function resolveMapleFontPath(options: ResolveMapleFontOptions = {}): string {
  const ctx: FontResolutionContext = {
    env: options.env ?? process.env,
    exists: options.exists ?? existsSync,
    home: options.home ?? homedir(),
    listDirectory:
      options.listDirectory ??
      ((directoryPath: string): string[] => {
        try {
          return readdirSync(directoryPath);
        } catch {
          return [];
        }
      }),
    root: options.root ?? projectRoot,
  };
  return resolveFromOptions(ctx);
}
