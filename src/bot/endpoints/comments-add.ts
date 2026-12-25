import { EndpointError, db } from "sdk";

import { comments } from "../schema.js";

const MAX_BODY_LENGTH = 1000,
  MILLISECONDS_PER_SECOND = 1000,
  POST_SLUG_PATTERN = /^\/posts\/[A-Za-z0-9._~-]+\/$/u;

const isUserRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
const isValidPostSlug = (value: unknown): value is string =>
  typeof value === "string" && POST_SLUG_PATTERN.test(value);

const nicknameOf = (user: unknown): string => {
  if (!isUserRecord(user)) {
    return "未知用户";
  }
  const { first_name: firstName, last_name: lastName, username } = user;
  const first = typeof firstName === "string" ? firstName.trim() : "";
  const last = typeof lastName === "string" ? lastName.trim() : "";
  const full = [first, last].filter(Boolean).join(" ").trim();
  if (full !== "") {
    return full;
  }
  const normalizedUsername = typeof username === "string" ? username.trim() : "";
  if (normalizedUsername !== "") {
    return `@${normalizedUsername}`;
  }
  return "未知用户";
};

const normalizeBody = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > MAX_BODY_LENGTH) {
    return null;
  }
  return trimmed;
};

interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface CommentRow {
  body: string;
  createdAt: number;
  id: number;
  nickname: string;
  slug: string;
}

interface EndpointContext {
  initData?: { user?: TelegramUser } & Record<string, unknown>;
}

type EndpointInput = Record<string, unknown>;

const requireTgUserId = (ctx: EndpointContext | undefined): number => {
  const user = ctx?.initData?.user;
  const tgUserId = typeof user?.id === "number" && Number.isInteger(user.id) ? user.id : null;
  if (tgUserId === null) {
    throw new EndpointError("User identity is unavailable", { code: "NO_USER" });
  }
  return tgUserId;
};

const requireValidSlugBody = (input: EndpointInput | undefined): { body: string; slug: string } => {
  const slug = input?.slug;
  if (!isValidPostSlug(slug)) {
    throw new EndpointError("Invalid slug", { code: "BAD_INPUT" });
  }
  const body = normalizeBody(input?.body);
  if (body === null) {
    throw new EndpointError("Invalid body", { code: "BAD_INPUT" });
  }
  return { body, slug };
};

async function insertComment(input: {
  body: string;
  createdAt: number;
  nickname: string;
  slug: string;
  tgUserId: number;
}): Promise<CommentRow | undefined> {
  const { body, createdAt, nickname, slug, tgUserId } = input;
  return db
    .insert(comments)
    .values({ body, createdAt, nickname, slug, tgUserId })
    .returning({
      body: comments.body,
      createdAt: comments.createdAt,
      id: comments.id,
      nickname: comments.nickname,
      slug: comments.slug,
    })
    .get();
}

export default async function commentsAdd(
  input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<{ item: CommentRow | undefined }> {
  const tgUserId = requireTgUserId(ctx);
  const { body, slug } = requireValidSlugBody(input);
  const item = await insertComment({
    body,
    createdAt: Math.floor(Date.now() / MILLISECONDS_PER_SECOND),
    nickname: nicknameOf(ctx?.initData?.user),
    slug,
    tgUserId,
  });
  return { item };
}
