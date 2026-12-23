import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TELEGRAM_COMMENT_MAX_LENGTH,
  getTelegramUserId,
  isValidPostSlug,
  nicknameFromTelegramUser,
  normalizeCommentBody,
  normalizeTelegramCommentInput,
} from "../../src/lib/telegram-comments";

describe("telegram comment helpers", () => {
  it("accepts valid post slugs only", () => {
    assert.equal(isValidPostSlug("/posts/hello-world/"), true);
    assert.equal(isValidPostSlug("/posts/hello_world.1/"), true);
    assert.equal(isValidPostSlug("/posts/hello/extra/"), false);
    assert.equal(isValidPostSlug("/posts/"), false);
    assert.equal(isValidPostSlug("posts/hello/"), false);
    assert.equal(isValidPostSlug("/tags/hello/"), false);
  });

  it("normalizes and validates comment body", () => {
    assert.equal(normalizeCommentBody("  hi  "), "hi");
    assert.equal(normalizeCommentBody("   "), null);
    assert.equal(normalizeCommentBody(""), null);
    assert.equal(normalizeCommentBody(123), null);
    assert.equal(
      normalizeCommentBody("a".repeat(TELEGRAM_COMMENT_MAX_LENGTH)),
      "a".repeat(TELEGRAM_COMMENT_MAX_LENGTH),
    );
    assert.equal(normalizeCommentBody("a".repeat(TELEGRAM_COMMENT_MAX_LENGTH + 1)), null);
  });

  it("normalizes input", () => {
    assert.deepEqual(normalizeTelegramCommentInput({ slug: "/posts/a/", body: " hi " }), {
      slug: "/posts/a/",
      body: "hi",
    });
    assert.equal(normalizeTelegramCommentInput({ slug: "/bad/", body: "hi" }), null);
    assert.equal(normalizeTelegramCommentInput({ slug: "/posts/a/", body: " " }), null);
  });

  it("derives nickname from Telegram user", () => {
    assert.equal(
      nicknameFromTelegramUser({ first_name: "Ada", last_name: "Lovelace" }),
      "Ada Lovelace",
    );
    assert.equal(nicknameFromTelegramUser({ first_name: "Ada" }), "Ada");
    assert.equal(nicknameFromTelegramUser({ username: "ada" }), "@ada");
    assert.equal(nicknameFromTelegramUser({}), "未知用户");
    assert.equal(nicknameFromTelegramUser(null), "未知用户");
  });

  it("reads Telegram user id as integer", () => {
    assert.equal(getTelegramUserId({ id: 123 }), 123);
    assert.equal(getTelegramUserId({ id: "123" }), null);
    assert.equal(getTelegramUserId({}), null);
    assert.equal(getTelegramUserId(null), null);
  });
});
