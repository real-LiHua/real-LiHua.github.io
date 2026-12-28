import { EndpointError, db, api } from "sdk";
import { eq } from "sdk/db";

import { Base64 } from "js-base64";
import { isValidCommentSlug } from "../lib/comment-slug.js";
import { comments } from "../schema.js";
import { isNotificationEnabled } from "../lib/notification-settings.js";
import { recordNotificationMessage } from "../lib/notification-message.js";
import { notifyError } from "../lib/notify-error.js";

const MAX_BODY_LENGTH = 1000,
  MILLISECONDS_PER_SECOND = 1000;

/** Encodes a string as unpadded base64url over its UTF-8 bytes. */
const toBase64Url = (value: string): string => Base64.encodeURL(value);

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

const avatarUrlOf = (user: unknown): string | undefined => {
  if (!isUserRecord(user)) {
    return undefined;
  }
  const { username, photo_url: photoUrl } = user;
  if (typeof photoUrl === "string" && photoUrl.startsWith("https://")) {
    return photoUrl;
  }
  const normalizedUsername = typeof username === "string" ? username.trim() : "";
  if (/^[A-Za-z0-9_]{5,32}$/.test(normalizedUsername)) {
    return `https://t.me/i/userpic/320/${normalizedUsername}.jpg`;
  }
  return undefined;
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

const normalizeParentId = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    return null;
  }
  return value;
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
  parentId?: number | null;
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
  parentId?: number | null;
  slug: string;
  tgUserId: number;
}): Promise<CommentRow | undefined> {
  const { authorLogin, avatarUrl, body, createdAt, parentId, slug, tgUserId } = input;
  const [item] = await db
    .insert(comments)
    .values({
      authorLogin,
      avatarUrl,
      body,
      createdAt,
      nickname: authorLogin,
      parentId: parentId ?? undefined,
      slug,
      tgUserId,
    })
    .returning({
      authorLogin: comments.authorLogin,
      avatarUrl: comments.avatarUrl,
      body: comments.body,
      createdAt: comments.createdAt,
      id: comments.id,
      parentId: comments.parentId,
      slug: comments.slug,
    });
  return item;
}

/** 发送评论回复通知（内联，不走后台任务）。 */
async function sendReplyNotification(input: {
  parentCommentId: number;
  replierTgUserId: number;
  replierNickname: string;
  replyBody: string;
  slug: string;
}): Promise<void> {
  const { parentCommentId, replierTgUserId, replierNickname, replyBody, slug } = input;

  const parent = await db
    .select({
      id: comments.id,
      tgUserId: comments.tgUserId,
    })
    .from(comments)
    .where(eq(comments.id, parentCommentId))
    .get();

  if (!parent) {
    return;
  }

  const authorTgUserId = parent.tgUserId;
  const adminChatId = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);
  if (authorTgUserId === replierTgUserId && authorTgUserId !== adminChatId) {
    return;
  }

  const enabled = await isNotificationEnabled(authorTgUserId);
  if (!enabled) {
    return;
  }

  const truncatedBody = replyBody.length > 120 ? `${replyBody.slice(0, 120)}…` : replyBody;
  const startAppParam = toBase64Url(slug);
  const postUrl = `https://t.me/Li_Hua_bot?startapp=${startAppParam}`;

  const text =
    `💬 有人回复了你的评论\n\n` +
    `来自：${replierNickname}\n` +
    `回复：${truncatedBody}\n\n` +
    `👉 直接回复这条消息即可回复评论。\n` +
    `🔗 查看原文：${postUrl}`;

  const sent = await api.sendMessage({
    chat_id: authorTgUserId,
    text,
  });

  const messageId =
    typeof (sent as { message_id?: number }).message_id === "number"
      ? (sent as { message_id: number }).message_id
      : null;

  if (messageId) {
    await recordNotificationMessage({
      chatId: authorTgUserId,
      commentId: parentCommentId,
      messageId,
      slug,
      tgUserId: authorTgUserId,
      type: "comment_reply",
    });
  }
}

export default async function commentsAdd(
  input?: EndpointInput,
  ctx?: EndpointContext,
): Promise<{ item: CommentRow | undefined }> {
  try {
    const tgUserId = requireTgUserId(ctx);
    const { body, slug } = requireValidSlugBody(input);
    const parentId = normalizeParentId(input?.parentId);
    const nickname = nicknameOf(ctx?.initData?.user);
    const avatarUrl = avatarUrlOf(ctx?.initData?.user);
    const item = await insertComment({
      authorLogin: nickname,
      avatarUrl,
      body,
      createdAt: Math.floor(Date.now() / MILLISECONDS_PER_SECOND),
      parentId,
      slug,
      tgUserId,
    });

    // 如果是回复评论，立即通知被回复评论的作者（可选通知）
    if (parentId && item?.id) {
      try {
        await sendReplyNotification({
          parentCommentId: parentId,
          replierNickname: nickname,
          replierTgUserId: tgUserId,
          replyBody: body,
          slug,
        });
      } catch (error) {
        await notifyError("commentsAdd:notification", error);
      }
    }

    return { item };
  } catch (error) {
    await notifyError("commentsAdd", error);
    throw error;
  }
}
