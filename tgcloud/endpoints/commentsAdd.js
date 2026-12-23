import { db, EndpointError } from "sdk";
import { comments } from "../schema.js";

const POST_SLUG_PATTERN = /^\/posts\/[A-Za-z0-9._~-]+\/$/u;
const MAX_BODY_LENGTH = 1000;

const isValidPostSlug = (value) => typeof value === "string" && POST_SLUG_PATTERN.test(value);

const normalizeBody = (value) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_BODY_LENGTH) return null;
  return trimmed;
};

const nicknameOf = (user) => {
  const first = typeof user?.first_name === "string" ? user.first_name.trim() : "";
  const last = typeof user?.last_name === "string" ? user.last_name.trim() : "";
  const full = [first, last].filter(Boolean).join(" ").trim();
  if (full) return full;
  const username = typeof user?.username === "string" ? user.username.trim() : "";
  if (username) return `@${username}`;
  return "未知用户";
};

export default async function (input, ctx) {
  const user = ctx?.initData?.user;
  const tgUserId = typeof user?.id === "number" && Number.isInteger(user.id) ? user.id : null;
  if (tgUserId === null) {
    throw new EndpointError("User identity is unavailable", { code: "NO_USER" });
  }

  const slug = input?.slug;
  if (!isValidPostSlug(slug)) {
    throw new EndpointError("Invalid slug", { code: "BAD_INPUT" });
  }

  const body = normalizeBody(input?.body);
  if (!body) {
    throw new EndpointError("Invalid body", { code: "BAD_INPUT" });
  }

  const nickname = nicknameOf(user);
  const createdAt = Math.floor(Date.now() / 1000);

  const row = await db
    .insert(comments)
    .values({
      slug,
      tgUserId,
      nickname,
      body,
      createdAt,
    })
    .returning({
      id: comments.id,
      slug: comments.slug,
      nickname: comments.nickname,
      body: comments.body,
      createdAt: comments.createdAt,
    })
    .get();

  return { item: row };
}
