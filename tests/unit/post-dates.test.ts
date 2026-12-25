import { describe, expect, it } from "vite-plus/test";

import { resolvePostDates } from "../../src/lib/post-dates";

const publishedAt = new Date("2026-11-04T00:00:00.000Z");

describe("post date resolution", () => {
  it("uses git creation and modification times when available", () => {
    expect.hasAssertions();

    const createdAt = new Date("2026-11-09T14:47:14.000Z"),
      updatedAt = new Date("2026-11-12T02:39:24.000Z");

    expect(resolvePostDates(publishedAt, { createdAt, updatedAt })).toStrictEqual({
      publishedAt: createdAt,
      updatedAt,
    });
  }, 10_000);

  it("falls back to the frontmatter date when git has no history", () => {
    expect.hasAssertions();

    expect(resolvePostDates(publishedAt, null)).toStrictEqual({
      publishedAt,
      updatedAt: publishedAt,
    });
  }, 10_000);
});
