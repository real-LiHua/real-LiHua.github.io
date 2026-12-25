import { describe, expect, it } from "vite-plus/test";

import { assertUniqueSeriesPositions } from "../../src/lib/content-validation";

describe("series position validation", () => {
  it("allows entries without a series and distinct positions", () => {
    expect.hasAssertions();

    expect(() => {
      assertUniqueSeriesPositions([
        { data: {}, id: "standalone" },
        { data: { series: { id: "notes", order: 1, title: "Notes" } }, id: "one" },
        { data: { series: { id: "notes", order: 2, title: "Notes" } }, id: "two" },
        { data: { series: { id: "other", order: 1, title: "Other" } }, id: "other" },
      ]);
    }).not.toThrow();
  }, 10_000);

  it("rejects duplicate positions in the same series with both entry IDs", () => {
    expect.hasAssertions();

    expect(() => {
      assertUniqueSeriesPositions([
        { data: { series: { id: "notes", order: 1, title: "Notes" } }, id: "first-entry" },
        { data: { series: { id: "notes", order: 1, title: "Notes" } }, id: "second-entry" },
      ]);
    }).toThrow(/notes.*1.*first-entry.*second-entry/u);
  }, 10_000);
});
