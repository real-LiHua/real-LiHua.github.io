import {
  TELEGRAM_COMMENT_MAX_LENGTH,
  getTelegramUserId,
  isValidPostSlug,
  nicknameFromTelegramUser,
  normalizeCommentBody,
  normalizeTelegramCommentInput,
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
