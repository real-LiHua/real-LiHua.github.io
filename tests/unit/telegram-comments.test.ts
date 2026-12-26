import {
  TELEGRAM_COMMENT_MAX_LENGTH,
  getTelegramUserId,
  isValidPostSlug,
  nicknameFromTelegramUser,
  normalizeCommentBody,
  normalizeTelegramCommentInput,
  nestCommentItems,
} from "../../src/lib/telegram-comments";

import { describe, expect, it } from "vite-plus/test";

describe("telegram comment helpers — slug validation", () => {
  it("accepts valid post slugs", () => {
    expect.hasAssertions();

    expect(isValidPostSlug("/posts/hello-world/")).toBe(true);
    expect(isValidPostSlug("/posts/hello_world.1/")).toBe(true);
    expect(isValidPostSlug("/lab/comments/")).toBe(true);
  }, 10_000);

  it("rejects invalid post slugs", () => {
    expect.hasAssertions();

    expect(isValidPostSlug("/posts/hello/extra/")).toBe(false);
    expect(isValidPostSlug("/posts/")).toBe(false);
    expect(isValidPostSlug("posts/hello/")).toBe(false);
    expect(isValidPostSlug("/tags/hello/")).toBe(false);
    expect(isValidPostSlug("/lab/comments/extra/")).toBe(false);
  }, 10_000);
});

describe("telegram comment helpers — body normalization", () => {
  it("normalizes and validates comment body", () => {
    expect.hasAssertions();

    expect(normalizeCommentBody("  hi  ")).toBe("hi");
    expect(normalizeCommentBody("   ")).toBeNull();
    expect(normalizeCommentBody("")).toBeNull();
    expect(normalizeCommentBody(123)).toBeNull();
  }, 10_000);

  it("enforces the maximum comment body length", () => {
    expect.hasAssertions();

    expect(normalizeCommentBody("a".repeat(TELEGRAM_COMMENT_MAX_LENGTH))).toBe(
      "a".repeat(TELEGRAM_COMMENT_MAX_LENGTH),
    );
    expect(normalizeCommentBody("a".repeat(TELEGRAM_COMMENT_MAX_LENGTH + 1))).toBeNull();
  }, 10_000);
});

describe("telegram comment helpers — input normalization", () => {
  it("normalizes input", () => {
    expect.hasAssertions();

    expect(normalizeTelegramCommentInput({ body: " hi ", slug: "/posts/a/" })).toStrictEqual({
      body: "hi",
      slug: "/posts/a/",
    });
    expect(normalizeTelegramCommentInput({ body: "hi", slug: "/bad/" })).toBeNull();
    expect(normalizeTelegramCommentInput({ body: " ", slug: "/posts/a/" })).toBeNull();
  }, 10_000);
});

describe("telegram comment helpers — nickname", () => {
  it("derives nickname from Telegram user", () => {
    expect.hasAssertions();

    expect(nicknameFromTelegramUser({ first_name: "Ada", last_name: "Lovelace" })).toBe(
      "Ada Lovelace",
    );
    expect(nicknameFromTelegramUser({ first_name: "Ada" })).toBe("Ada");
    expect(nicknameFromTelegramUser({ username: "ada" })).toBe("@ada");
    expect(nicknameFromTelegramUser({})).toBe("未知用户");
    expect(nicknameFromTelegramUser(null)).toBe("未知用户");
  }, 10_000);
});

describe("telegram comment helpers — user id", () => {
  it("reads Telegram user id as integer", () => {
    expect.hasAssertions();

    expect(getTelegramUserId({ id: 123 })).toBe(123);
    expect(getTelegramUserId({ id: "123" })).toBeNull();
    expect(getTelegramUserId({})).toBeNull();
    expect(getTelegramUserId(null)).toBeNull();
  }, 10_000);
});

describe("telegram comment helpers — nesting", () => {
  it("nests flat replies under their parent", () => {
    expect.hasAssertions();

    const roots = nestCommentItems([
      { body: "root", id: 1, parentId: null },
      { body: "reply", id: 2, parentId: 1 },
      { body: "another reply", id: 3, parentId: 1 },
    ]);

    expect(roots).toHaveLength(1);
    expect(roots[0].id).toBe(1);
    expect(roots[0].body).toBe("root");
    expect(roots[0].replies.map((reply) => reply.id)).toStrictEqual([2, 3]);
    expect(roots[0].replies[0].body).toBe("reply");
  });

  it("nests replies at any depth", () => {
    expect.hasAssertions();

    const roots = nestCommentItems([
      { id: 1, parentId: null },
      { id: 2, parentId: 1 },
      { id: 3, parentId: 2 },
      { id: 4, parentId: 1 },
    ]);

    expect(roots).toHaveLength(1);
    expect(roots[0].replies.map((reply) => reply.id)).toStrictEqual([2, 4]);
    expect(roots[0].replies[0].replies.map((reply) => reply.id)).toStrictEqual([3]);
  });
});

describe("telegram comment helpers — orphan replies", () => {
  it("keeps items without a parent as roots", () => {
    expect.hasAssertions();

    const roots = nestCommentItems([
      { id: 1, parentId: null },
      { id: 2, parentId: undefined },
      { id: 3, parentId: 1 },
    ]);

    expect(roots.map((root) => root.id)).toStrictEqual([1, 2]);
    expect(roots[0].replies.map((reply) => reply.id)).toStrictEqual([3]);
  });

  it("keeps orphan replies as roots instead of dropping them", () => {
    expect.hasAssertions();

    const roots = nestCommentItems([
      { id: 1, parentId: null },
      { id: 2, parentId: 999 },
    ]);

    expect(roots.map((root) => root.id)).toStrictEqual([1, 2]);
    expect(roots[1].replies).toStrictEqual([]);
  });
});

describe("telegram comment helpers — input handling", () => {
  it("does not mutate the input items", () => {
    expect.hasAssertions();

    const items = [
      { id: 1, parentId: null },
      { id: 2, parentId: 1 },
    ];
    nestCommentItems(items);

    expect(items[0]).not.toHaveProperty("replies");
    expect(items[1]).not.toHaveProperty("replies");
  });
});
