import { isValidCommentSlug } from "../../src/bot/lib/comment-slug";

import { describe, expect, it } from "vite-plus/test";

describe("bot comment slug validation", () => {
  it("accepts post slugs and the lab comments page", () => {
    expect.hasAssertions();

    expect(isValidCommentSlug("/posts/hello-world/")).toBe(true);
    expect(isValidCommentSlug("/posts/hello_world.1/")).toBe(true);
    expect(isValidCommentSlug("/lab/comments/")).toBe(true);
  }, 10_000);

  it("rejects unsafe or unknown slugs", () => {
    expect.hasAssertions();

    expect(
      [
        "/posts/hello/extra/",
        "/posts/",
        "posts/hello/",
        "/tags/hello/",
        "/lab/comments/extra/",
        undefined,
      ].map((value) => isValidCommentSlug(value)),
    ).toStrictEqual([false, false, false, false, false, false]);
  }, 10_000);
});
