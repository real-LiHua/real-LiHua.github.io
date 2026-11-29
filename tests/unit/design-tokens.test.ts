import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const ALLOWED_TYPE_SIZES = new Set([
  "clamp(2rem, 6vw, 3rem)",
  "1.35rem",
  "1.2rem",
  "1.125rem",
  "1rem",
  "0.9rem",
]);

describe("reader CSS type scale", () => {
  it("uses only the seven recorded type sizes", () => {
    const css = readFileSync(new URL("../../src/styles/global.css", import.meta.url), "utf8");
    const sizes = [...css.matchAll(/font-size:\s*(?<size>[^;]+);/gu)].map((match) =>
      match.groups!.size!.trim(),
    );
    const adHocSizes = [...new Set(sizes)].filter((size) => !ALLOWED_TYPE_SIZES.has(size));

    assert.deepEqual(adHocSizes, []);
  });
});
