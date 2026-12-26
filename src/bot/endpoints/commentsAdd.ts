import { EndpointError, db } from "sdk";

import { isValidCommentSlug } from "../lib/comment-slug.js";
import { comments } from "../schema.js";
import { notifyError } from "../lib/notify-error.js";

const MAX_BODY_LENGTH = 1000,
  MILLISECONDS_PER_SECOND = 1000;

const isUserRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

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
  authorLogin: string;
  avatarUrl?: string;
  body: string;
  createdAt: number;
  id: number;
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
  if (!isValidCommentSlug(slug)) {
    throw new EndpointError("Invalid slug", { code: "BAD_INPUT" });
  }
  const body = normalizeBody(input?.body);
  if (body === null) {
    throw new EndpointError("Invalid body", { code: "BAD_INPUT" });
  }
  return { body, slug };
};

async function insertComment(input: {
  authorLogin: string;
  avatarUrl?: string;
  body: string;
  createdAt: number;
  slug: string;
  tgUserId: number;
}): Promise<CommentRow | undefined> {
  const { authorLogin, avatarUrl, body, createdAt, slug, tgUserId } = input;
  const [item] = await db
    .insert(comments)
    .values({ authorLogin, avatarUrl, body, createdAt, nickname: authorLogin, slug, tgUserId })
    .returning({
      authorLogin: comments.authorLogin,
      avatarUrl: comments.avatarUrl,
      body: comments.body,
      createdAt: comments.createdAt,
      id: comments.id,
      slug: comments.slug,
    });
  return item;
}

export default async function commentsAdd(
  input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<{ item: CommentRow | undefined }> {
  try {
    const tgUserId = requireTgUserId(ctx);
    const { body, slug } = requireValidSlugBody(input);
    const item = await insertComment({
      authorLogin: nicknameOf(ctx?.initData?.user),
      body,
      createdAt: Math.floor(Date.now() / MILLISECONDS_PER_SECOND),
      slug,
      tgUserId,
    });
    return { item };
  } catch (error) {
    await notifyError("commentsAdd", error);
    throw error;
  }
}
