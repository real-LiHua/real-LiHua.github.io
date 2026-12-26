import { describe, expect, it } from "vite-plus/test";

import { collectSubtreeIds } from "../../src/bot/lib/comment-tree";

describe("collectSubtreeIds helper", () => {
  it("returns the root and all of its descendants", () => {
    expect.hasAssertions();

    const comments = [
      { id: 1, parentId: null },
      { id: 2, parentId: 1 },
      { id: 3, parentId: 1 },
      { id: 4, parentId: 2 },
      { id: 5, parentId: null },
    ];

    expect(collectSubtreeIds(1, comments)).toStrictEqual([1, 2, 3, 4]);
  });

  it("handles deep chains", () => {
    expect.hasAssertions();

    const comments = [
      { id: 1, parentId: null },
      { id: 2, parentId: 1 },
      { id: 3, parentId: 2 },
      { id: 4, parentId: 3 },
    ];

    expect(collectSubtreeIds(1, comments)).toStrictEqual([1, 2, 3, 4]);
  });
});

describe("collectSubtreeIds edge cases", () => {
  it("returns just the root when it has no replies", () => {
    expect.hasAssertions();

    const comments = [
      { id: 1, parentId: null },
      { id: 2, parentId: null },
    ];

    expect(collectSubtreeIds(2, comments)).toStrictEqual([2]);
  });

  it("ignores comments outside the subtree", () => {
    expect.hasAssertions();

    const comments = [
      { id: 1, parentId: null },
      { id: 2, parentId: 1 },
      { id: 3, parentId: 999 },
      { id: 4, parentId: null },
    ];

    expect(collectSubtreeIds(1, comments)).toStrictEqual([1, 2]);
  });

  it("handles a missing root by returning it alone", () => {
    expect.hasAssertions();

    expect(collectSubtreeIds(42, [{ id: 1, parentId: null }])).toStrictEqual([42]);
  });
});
