#!/usr/bin/env node
/**
 * Audit the production build with Lighthouse.
 *
 * Builds the site (unless --skip-build), serves the standalone Node output, runs the four
 * Lighthouse categories (performance, accessibility, best-practices, seo) against representative
 * routes, writes reports under .cache/lighthouse/, and prints a per-route score summary.
 *
 * The script exits non-zero only when an audit itself fails; low category scores are reported, not
 * enforced (no budgets yet).
 *
 * Usage: node scripts/lighthouse-audit.mjs [--skip-build] [route ...]
 *
 * Examples: pnpm run lighthouse # audit /, /posts/first-reading/, /search/ node
 * scripts/lighthouse-audit.mjs / # audit exactly /
 *
 * Chrome resolution order: $CHROME_PATH, then google-chrome/chromium/chromium-browser on PATH. Set
 * CHROME_PATH to a non-standard binary.
 */
import { launch } from "chrome-launcher";
import lighthouse from "lighthouse";
import { spawn, spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** @type {(message: string) => void} */
const log = (message) => {
  process.stdout.write(`${message}\n`);
};
/** @type {(message: string) => void} */
const logError = (message) => {
  process.stderr.write(`${message}\n`);
};
const repoRoot = fileURLToPath(new URL("..", import.meta.url)),
  args = process.argv.slice(2),
  skipBuild = args.includes("--skip-build"),
  routes = args.filter((arg) => arg.startsWith("/")),
  auditRoutes = routes.length > 0 ? routes : ["/", "/posts/first-reading/", "/search/"],
  port = Number(process.env.LIGHTHOUSE_PORT ?? 4399);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  logError(`LIGHTHOUSE_PORT must be an integer in 1-65535, got: ${process.env.LIGHTHOUSE_PORT}`);
  process.exit(1);
}
const baseURL = `http://127.0.0.1:${port}`,
  reportDir = path.join(repoRoot, ".cache/lighthouse"),
  entryPoint = path.join(repoRoot, "dist/server/entry.mjs"),
  /** @type {(names: string[]) => string | undefined} */
  findOnPath = (names) =>
    names
      .flatMap((name) =>
        (process.env.PATH ?? "").split(path.delimiter).map((dir) => path.join(dir, name)),
      )
      .find((candidate) => {
        try {
          accessSync(candidate, constants.X_OK);
          return true;
        } catch {
          return false;
        }
      }),
  /** @type {() => string} */
  resolveChrome = () => {
    const chromePath = process.env.CHROME_PATH;
    if (chromePath !== undefined) {
      if (!existsSync(chromePath)) {
        throw new Error(`CHROME_PATH is set to "${chromePath}" but no file exists there.`);
      }
      return chromePath;
    }
    const found = findOnPath(["google-chrome", "chromium", "chromium-browser"]);
    if (found !== undefined) {
      return found;
    }
    throw new Error(
      "No Chrome/Chromium binary found. Searched PATH for google-chrome, chromium, chromium-browser.\n" +
        "Set CHROME_PATH=/path/to/chrome (e.g. /usr/bin/chromium) and re-run.",
    );
  },
  /** @type {() => void} */
  build = () => {
    log("[lighthouse-audit] Building site…");
    const result = spawnSync("pnpm", ["run", "build"], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    if (result.status !== 0) {
      throw new Error(
        `astro build exited with code ${String(result.status ?? "unknown")}; aborting.`,
      );
    }
  },
  /**
   * Wait for the local server to respond.
   * @param {string} url - The URL to poll.
   * @param {number} [timeoutMs] - Maximum time to wait in milliseconds.
   * @returns {Promise<void>} Resolves when the server responds.
   */
  waitForServer = async (url, timeoutMs = 30_000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      try {
        const response = await fetch(url, { redirect: "manual" });
        if (response.status < 500) {
          return;
        }
      } catch {
        // Server not up yet
      }
      if (Date.now() > deadline) {
        throw new Error(`Server at ${url} did not respond within ${timeoutMs}ms.`);
      }
      await new Promise((resolve) => {
        setTimeout(resolve, 250);
      });
    }
  },
  /** @type {(route: string) => string} */
  slugFor = (route) =>
    route === "/" ? "index" : route.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-|-$/gu, ""),
  /**
   * Run a Lighthouse audit on a single route.
   * @param {number} chromePort - The Chrome debugging port.
   * @param {string} route - The URL route to audit.
   * @returns {Promise<{ scores: Record<string, number | null>, url: string }>} The audit scores and URL.
   */
  audit = async (chromePort, route) => {
    const url = `${baseURL}${route}`,
      result = await lighthouse(url, {
        chromeFlags: [],
        logLevel: "error",
        onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
        output: ["json", "html"],
        port: chromePort,
      });
    if (!result) {
      throw new Error(`Lighthouse returned no result for ${url}`);
    }
    const { lhr, report } = result;
    mkdirSync(reportDir, { recursive: true });
    const stamp = new Date().toISOString().replaceAll(/[:.]/gu, "-"),
      slug = slugFor(route);
    writeFileSync(path.join(reportDir, `${slug}-${stamp}.report.json`), report[0]);
    writeFileSync(path.join(reportDir, `${slug}-${stamp}.report.html`), report[1]);
    /** @type {Record<string, number | null>} */
    const scores = Object.fromEntries(
      Object.entries(lhr.categories).map(([id, category]) => [
        id,
        category.score === null ? null : Math.round(category.score * 100),
      ]),
    );
    return { scores, url };
  };

/** @type {import("chrome-launcher").LaunchResult | null} */
let chrome = null,
  exitCode = 0,
  /** @type {ReturnType<typeof spawn> | null} */
  server = null;
try {
  if (!skipBuild) {
    build();
  }
  if (!existsSync(entryPoint)) {
    throw new Error(
      `Built server entry not found at ${path.relative(repoRoot, entryPoint)}; run without --skip-build.`,
    );
  }
  const chromePath = resolveChrome();
  log(`[lighthouse-audit] Serving build at ${baseURL}…`);
  server = spawn("node", [entryPoint], {
    cwd: repoRoot,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stderr.on("data", (chunk) => {
    process.stderr.write(String(chunk));
  });
  await waitForServer(`${baseURL}/`);

  log(`[lighthouse-audit] Using Chrome at ${chromePath}`);
  chrome = await launch({
    chromeFlags: ["--headless=new", "--no-sandbox", "--disable-gpu"],
    chromePath,
    logLevel: "error",
  });

  /** @type {Array<{ scores: Record<string, number | null>; url: string }>} */
  const summaries = [];
  for (const route of auditRoutes) {
    log(`[lighthouse-audit] Auditing ${baseURL}${route}…`);
    summaries.push(await audit(chrome.port, route));
  }

  const header = ["route", "performance", "accessibility", "best-practices", "seo"],
    widths = [32, 12, 14, 15, 6],
    /** @type {(cells: unknown[]) => string} */
    row = (cells) =>
      cells
        .map((cell, index) => String(cell).padEnd(widths[index]))
        .join(" ")
        .trimEnd();
  log(`\n${row(header)}`);
  log(row(header.map((_separator, index) => "-".repeat(widths[index] - 1))));
  for (const summary of summaries) {
    log(
      row([
        summary.url.replace(baseURL, ""),
        summary.scores.performance ?? "n/a",
        summary.scores.accessibility ?? "n/a",
        summary.scores["best-practices"] ?? "n/a",
        summary.scores.seo ?? "n/a",
      ]),
    );
  }
  log(`\n[lighthouse-audit] Reports written to ${path.relative(repoRoot, reportDir)}/`);
} catch (error) {
  exitCode = 1;
  logError(
    `[lighthouse-audit] Audit failed: ${error instanceof Error ? error.message : String(error)}`,
  );
} finally {
  chrome?.kill();
  if (server !== null && !server.killed) {
    server.kill("SIGTERM");
  }
}
process.exit(exitCode);
