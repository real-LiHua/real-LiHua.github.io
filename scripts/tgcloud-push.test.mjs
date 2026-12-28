import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "vite-plus/test";
import { isTransientPushError, pushWithRetry, runTgcloudOnce } from "./tgcloud-push.mjs";

test("classifies platform Bot API and network/5xx push failures as transient", () => {
  const transientOutputs = [
    "Checking changes...\n\n- Deploying 15 changes...\nError: Bot API request failed\n",
    "\u001B[2m- Deploying 15 changes...\u001B[22m\r\u001B[31mError: \u001B[39mBot API request failed\n",
    "Error: Could not reach the tgcloud server at https://cloud.telegram.org. Check your connection (or the TG_CLOUD_API_URL setting).\n",
    "Error: Invalid response from server (not JSON). HTTP 500\n",
    "Error: Invalid response from server (not JSON). HTTP 502\n",
    "Error: Bad Gateway (HTTP 503)\n",
    "Error: Too many requests. Try again in 12 seconds.\n",
    "Error: The upload window expired. The upload window expired — run push again.\n",
    "Error: Static files were not prepared. The upload window expired — run push again.\n",
    "- Deploying 15 changes...\nWarning: transient note\nError: Bot API request failed\n\n",
  ];
  for (const output of transientOutputs) {
    assert.equal(isTransientPushError(output), true, `expected transient for: ${output}`);
  }
});

test("never retries module validation, auth, config, or unknown failures", () => {
  const permanentOutputs = [
    "Error: Module error: ReferenceError: TransformStream is not defined [handlers/message:1:256]\n",
    "Error: Module error: Invalid module: Cannot find module by name: 'node:buffer'\n",
    "Error: TGCLOUD_TOKEN (app8134529408...abcd): Bot API request failed. token is invalid or expired.\n",
    'Error: TGCLOUD_TOKEN has invalid format. Expected "app<id>:<secret>".\n',
    'Error: Invalid token format. Expected "app<id>:<secret>".\n',
    "Error: Invalid response from server (not JSON). HTTP 401\n",
    "Error: Invalid response from server (not JSON). HTTP 403\n",
    'Error: Static source folder "dist/client/" not found\n',
    "Checking changes...\n",
    "Process exited without an Error: line and HTTP 500 in notes\n",
    // A module error that mentions the earlier failed attempt's message must not retry.
    "Error: Bot API request failed\nError: Module error: ReferenceError: x is not defined\n",
  ];
  for (const output of permanentOutputs) {
    assert.equal(isTransientPushError(output), false, `expected non-transient for: ${output}`);
  }
});

test("succeeds on first attempt without sleeping or extra stderr output", async () => {
  let calls = 0;
  let slept = 0;
  let stderrText = "";
  const result = await pushWithRetry({
    runOnce: async () => {
      calls += 1;
      return { exitCode: 0, output: "Done in 1.0s\n" };
    },
    sleep: async (ms) => {
      slept += ms;
    },
    stderr: { write: (chunk) => (stderrText += chunk) },
  });

  assert.equal(result.exitCode, 0);
  assert.equal(result.attempts, 1);
  assert.equal(calls, 1);
  assert.equal(slept, 0);
  assert.equal(stderrText, "");
});

test("retries transient Bot API failure and returns success when a later attempt passes", async () => {
  const outcomes = [
    { exitCode: 1, output: "- Deploying 15 changes...\nError: Bot API request failed\n" },
    {
      exitCode: 1,
      output: "Error: Could not reach the tgcloud server at https://cloud.telegram.org\n",
    },
    { exitCode: 0, output: "Done in 1.0s\n" },
  ];
  const calls = [];
  const delays = [];
  let stderrText = "";
  const result = await pushWithRetry({
    args: ["push", "--force"],
    runOnce: async (args) => {
      calls.push(args);
      return outcomes.shift();
    },
    sleep: async (ms) => {
      delays.push(ms);
    },
    stderr: { write: (chunk) => (stderrText += chunk) },
  });

  assert.equal(result.exitCode, 0);
  assert.equal(result.attempts, 3);
  assert.deepEqual(calls, [
    ["push", "--force"],
    ["push", "--force"],
    ["push", "--force"],
  ]);
  assert.deepEqual(delays, [5000, 10_000]);
  assert.match(stderrText, /attempt 1\/3/u);
  assert.match(stderrText, /attempt 2\/3/u);
});

test("fails immediately on deterministic module errors", async () => {
  let calls = 0;
  const result = await pushWithRetry({
    runOnce: async () => {
      calls += 1;
      return {
        exitCode: 1,
        output: "Error: Module error: ReferenceError: TransformStream is not defined\n",
      };
    },
    sleep: async () => {
      throw new Error("must not sleep on non-transient failure");
    },
    stderr: { write: () => {} },
  });

  assert.equal(calls, 1);
  assert.equal(result.exitCode, 1);
  assert.equal(result.attempts, 1);
});

test("stops after maxAttempts when transient failures persist", async () => {
  let calls = 0;
  const result = await pushWithRetry({
    maxAttempts: 2,
    retryDelaysMs: [100],
    runOnce: async () => {
      calls += 1;
      return { exitCode: 7, output: "Error: Bot API request failed\n" };
    },
    sleep: async () => {},
    stderr: { write: () => {} },
  });

  assert.equal(calls, 2);
  assert.equal(result.attempts, 2);
  assert.equal(result.exitCode, 7);
});

test("runTgcloudOnce streams stdout/stderr and captures combined output and exit code", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "tgcloud-push-test-"));
  const scriptPath = path.join(directory, "fake-cli.mjs");
  await writeFile(
    scriptPath,
    [
      'console.log("checking stdout");',
      'console.error("Error: Bot API request failed");',
      "process.exitCode = 3;",
    ].join("\n"),
  );

  const written = { stderr: "", stdout: "" };
  const originalWriteOut = process.stdout.write.bind(process.stdout);
  const originalWriteErr = process.stderr.write.bind(process.stderr);
  process.stdout.write = (chunk) => {
    written.stdout += chunk.toString();
    return true;
  };
  process.stderr.write = (chunk) => {
    written.stderr += chunk.toString();
    return true;
  };

  try {
    const result = await runTgcloudOnce(["push", "--force"], { cliPath: scriptPath });
    assert.equal(result.exitCode, 3);
    assert.match(result.output, /checking stdout/u);
    assert.match(result.output, /Error: Bot API request failed/u);
    assert.equal(isTransientPushError(result.output), true);
  } finally {
    process.stdout.write = originalWriteOut;
    process.stderr.write = originalWriteErr;
    await rm(directory, { force: true, recursive: true });
  }

  assert.match(written.stdout, /checking stdout/u);
  assert.match(written.stderr, /Error: Bot API request failed/u);
});
