import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { plainText } from "../backends/plain-text.ts";
import { readMessages } from "../frontends/messages.ts";

const here = import.meta.dirname,
 corpus = path.join(here, "corpus"),
 skip = !process.env.TLA2TOOLS && "set TLA2TOOLS to the path of tla2tools.jar to run TLC",
 read = (file: string) => fs.readFileSync(file, "utf8"),
 maybe = (file: string) => (fs.existsSync(file) ? read(file) : ""),
 plain = (text: string) => [...plainText(readMessages(text))].join(""),

 steady = (text: string) =>
  text
    .replaceAll(/"chart-[0-9a-f]{32}"/g, '"chart"')
    .replaceAll(/\bfp \d+ and seed -?\d+/g, "fp _ and seed _")
    .replaceAll(/\[pid: \d+\]/g, "[pid: _]")
    .replaceAll(/\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/g, "_")
    .replaceAll(/ \([\d,]+ d?s\/min\)/g, "")
    .replaceAll(/ in (?:\d+d \d\dh|\d\dh \d\dmin|\d\dmin \d\ds|\d\ds) at /g, " in _ at ");

test(
  "each corpus spec's TLC output reads as plain TLC prints it at -workers 1",
  { concurrency: 4, skip },
  async (t) => {
    await Promise.all(
      fs.readdirSync(corpus).map((name) =>
        t.test(name, async () => {
          const dir = path.join(corpus, name),
           tmp = fs.mkdtempSync(path.join(os.tmpdir(), "statechart-plain-")),
           [tool, twin, out] = ["tool", "plain", "out"].map((f) => path.join(tmp, f));
          fs.mkdirSync(tool);
          fs.mkdirSync(twin);
          const view = path.join(dir, "view.mjs"),
           child = spawn(
            process.execPath,
            [
              path.join(here, "../statechart.ts"),
              path.join(dir, `${name}.tla`),
              ...(fs.existsSync(view) ? ["--view", view] : []),
              "--out",
              out,
            ],
            {
              env: {
                ...process.env,
                JAVA: path.join(here, "java.ts"),
                STATECHART_JAVA: process.env.JAVA ?? "java",
                STATECHART_PLAIN: twin,
                STATECHART_RECORD: tool,
              },
              stdio: ["ignore", "ignore", "pipe"],
            },
          );
          let stderr = "";
          child.stderr.on("data", (chunk: Buffer) => (stderr += chunk));
          await once(child, "close");
          assert.equal(stderr, "");
          const runs = fs.readdirSync(twin).filter((f) => f.endsWith(".out"));
          assert.ok(runs.includes("ChartRun.out"), "the drawing run has a plain twin");
          for (const run of runs) {
            const exit = run.replace(/\.out$/, ".exit");
            assert.equal(maybe(path.join(tool, exit)), maybe(path.join(twin, exit)), exit);
            assert.equal(
              steady(plain(read(path.join(tool, run)))),
              steady(read(path.join(twin, run))),
              run,
            );
          }
          assert.equal(
            steady(read(path.join(out, "tlc.out"))),
            steady(`${read(path.join(twin, "verdict-1.out"))}\n`),
          );
          const verdicts = new Set<string>();
          for (const run of runs)
            {if (run.startsWith("verdict-")) {verdicts.add(steady(`${read(path.join(twin, run))}\n`));}}
          for (const f of fs.readdirSync(out))
            {if (/^tlc-\w+\.out$/.test(f))
              {assert.ok(verdicts.has(steady(read(path.join(out, f)))), f);}}
        }),
      ),
    );
  },
);
