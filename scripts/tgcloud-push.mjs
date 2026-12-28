import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const MAX_CAPTURE_CHARS = 64 * 1024;
const DEFAULT_RETRY_DELAYS_MS = [5_000, 10_000];

function resolveTgcloudBin() {
  const require = createRequire(import.meta.url);
  const packagePath = require.resolve("@tgcloud/cli/package.json");
  const pkg = JSON.parse(readFileSync(packagePath, "utf8"));
  const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.tgcloud;
  return path.resolve(path.dirname(packagePath), bin ?? "bin/tgcloud.js");
}

/**
 * Classify the final `Error:` block of `tgcloud push` output. Platform-side Bot
 * API calls (webhook sync on push), connection failures, and upstream 5xx
 * responses are transient; module, auth, and config errors are deterministic.
 *
 * @param {string} output - Combined stdout/stderr from a failed push.
 * @returns {boolean} - True when retrying the push may succeed.
 */
export function isTransientPushError(output) {
  // eslint-disable-next-line no-control-regex -- Strip ANSI escape sequences from CLI output.
  const clean = String(output).replaceAll(/\u001B\[[0-?]*[ -/]*[@-~]/gu, "");
  const lines = clean.split(/[\r\n]+/u).map((line) => line.trimStart());
  let lastError = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].startsWith("Error:")) {
      lastError = index;
      break;
    }
  }
  if (lastError === -1) {
    return false;
  }

  const errorText = lines.slice(lastError).join("\n");
  if (
    /Module error:|Invalid module:|TGCLOUD_TOKEN|Invalid token format|FORBIDDEN_TYPE/u.test(
      errorText,
    )
  ) {
    return false;
  }
  if (/\bHTTP 4\d\d\b/u.test(errorText) && !/\bHTTP 429\b/u.test(errorText)) {
    return false;
  }

  return (
    errorText.includes("Bot API request failed") ||
    errorText.includes("Could not reach the tgcloud server") ||
    /Invalid response from server \(not JSON\)\. HTTP 5\d\d/u.test(errorText) ||
    /\bHTTP 50[234]\b/u.test(errorText) ||
    /Try again in \d+ seconds|too many requests/iu.test(errorText) ||
    errorText.includes("The upload window expired")
  );
}

/**
 * Run `tgcloud` once via its Node entry point, forwarding stdout/stderr live
 * while capturing the tail for error classification.
 *
 * @param {string[]} args - Arguments passed to tgcloud.
 * @param {{ cliPath?: string }} [options] - Optional CLI path override for tests.
 * @returns {Promise<{ exitCode: number, output: string }>} - Exit code and combined output tail.
 */
export function runTgcloudOnce(args, { cliPath = resolveTgcloudBin() } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      env: process.env,
      stdio: ["inherit", "pipe", "pipe"],
    });
    let captured = "";
    const capture = (chunk) => {
      captured = (captured + chunk.toString("utf8")).slice(-MAX_CAPTURE_CHARS);
    };

    child.stdout.on("data", (chunk) => {
      process.stdout.write(chunk);
      capture(chunk);
    });
    child.stderr.on("data", (chunk) => {
      process.stderr.write(chunk);
      capture(chunk);
    });
    child.on("error", (error) => {
      const message = `\nError: failed to start tgcloud: ${error.message}\n`;
      process.stderr.write(message);
      capture(message);
      resolve({ exitCode: 1, output: captured });
    });
    child.on("close", (code, signal) => {
      if (signal) {
        capture(`\nError: tgcloud terminated by signal ${signal}\n`);
      }
      resolve({ exitCode: code ?? (signal ? 1 : 0), output: captured });
    });
  });
}

/**
 * Retry `tgcloud push` on transient platform errors only. `tgcloud push` is an
 * atomic batch deploy, so re-running it after a failed request is safe.
 *
 * @param {object} [options] - Test and retry configuration.
 * @param {string[]} [options.args] - Arguments for tgcloud.
 * @param {number} [options.maxAttempts] - Maximum total attempts.
 * @param {number[]} [options.retryDelaysMs] - Backoff delays between attempts.
 * @param {(args: string[]) => Promise<{ exitCode: number, output: string }>} [options.runOnce] - Runner.
 * @param {(ms: number) => Promise<void>} [options.sleep] - Delay function.
 * @param {{ write: (chunk: string) => unknown }} [options.stderr] - Destination for retry notices.
 * @returns {Promise<{ exitCode: number, attempts: number }>} - Final exit code and attempt count.
 */
export async function pushWithRetry({
  args = ["push", "--force"],
  maxAttempts = 3,
  retryDelaysMs = DEFAULT_RETRY_DELAYS_MS,
  runOnce = (pushArgs) => runTgcloudOnce(pushArgs),
  sleep = (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
  stderr = process.stderr,
} = {}) {
  let lastExitCode = 1;
  let attempts = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    attempts = attempt;
    const result = await runOnce(args);
    lastExitCode = result.exitCode;
    if (lastExitCode === 0) {
      return { attempts, exitCode: 0 };
    }
    if (attempt >= maxAttempts || !isTransientPushError(result.output)) {
      break;
    }

    const delayMs = retryDelaysMs[attempt - 1] ?? retryDelaysMs.at(-1) ?? 5_000;
    stderr.write(
      `\ntgcloud push failed with a transient platform error (attempt ${attempt}/${maxAttempts}); retrying in ${Math.round(delayMs / 1000)}s...\n`,
    );
    await sleep(delayMs);
  }

  return { attempts, exitCode: lastExitCode === 0 ? 1 : lastExitCode };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await pushWithRetry({
    args: process.argv.length > 2 ? process.argv.slice(2) : ["push", "--force"],
  });
  process.exitCode = result.exitCode;
}
