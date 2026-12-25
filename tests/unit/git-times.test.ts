import { describe, expect, it } from "vite-plus/test";

import { parseGitLogDates } from "../../src/lib/git-times";

describe("git log date parsing", () => {
  it("treats the newest commit as modified and the oldest as created", () => {
    expect.hasAssertions();

    const times = parseGitLogDates("2026-11-12T10:39:24+08:00\n2026-11-09T22:47:14+08:00\n");

    expect(times?.updatedAt.toISOString()).toBe("2026-11-12T02:39:24.000Z");
    expect(times?.createdAt.toISOString()).toBe("2026-11-09T14:47:14.000Z");
  }, 10_000);

  it("ignores blank lines and invalid dates", () => {
    expect.hasAssertions();

    const times = parseGitLogDates("\nnot-a-date\n2026-11-12T10:39:24+08:00\n\n");

    expect(times?.createdAt.toISOString()).toBe("2026-11-12T02:39:24.000Z");
    expect(times?.updatedAt.toISOString()).toBe("2026-11-12T02:39:24.000Z");
  }, 10_000);

  it("returns null when the log has no usable dates", () => {
    expect.hasAssertions();

    expect(parseGitLogDates("")).toBeNull();
    expect(parseGitLogDates("not-a-date\n")).toBeNull();
  }, 10_000);
});
