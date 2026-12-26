import { api, db } from "sdk";
import { eq } from "sdk/db";

import { comments } from "../schema.js";
import { findNotificationMessage } from "../lib/notification-message.js";
import { notifyError } from "../lib/notify-error.js";

const NOW_SECONDS = () => Math.floor(Date.now() / 1000);

interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramMessage {
  message_id?: number;
  chat?: { id?: number; type?: string };
  from?: TelegramUser;
  text?: string;
  reply_to_message?: {
    message_id?: number;
    chat?: { id?: number };
  };
}

const nicknameOf = (user: unknown): string => {
  if (!user || typeof user !== "object") {
    return "未知用户";
  }
  const u = user as TelegramUser;
  const first = typeof u.first_name === "string" ? u.first_name.trim() : "";
  const last = typeof u.last_name === "string" ? u.last_name.trim() : "";
  const full = [first, last].filter(Boolean).join(" ").trim();
  if (full !== "") {
    return full;
  }
  const username = typeof u.username === "string" ? u.username.trim() : "";
  if (username !== "") {
    return `@${username}`;
  }
  return "未知用户";
};

const normalizeBody = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > 1000) {
    return null;
  }
  return trimmed;
};

/** 处理用户对机器人通知消息的回复，将其转换为评论回复。 */
export default async function handleMessage(message: TelegramMessage): Promise<void> {
  try {
    const replyTo = message?.reply_to_message;
    const replyToMessageId = replyTo?.message_id;
    const chatId = message?.chat?.id ?? replyTo?.chat?.id;

    if (
      typeof replyToMessageId !== "number" ||
      typeof chatId !== "number" ||
      typeof message?.from?.id !== "number"
    ) {
      return;
    }

    const notification = await findNotificationMessage(chatId, replyToMessageId);
    if (!notification) {
      return;
    }

    // 只允许通知接收者本人回复
    if (notification.tgUserId !== message.from.id) {
      return;
    }

    // 仅处理评论回复类型的通知（未来其他类型可在此分支扩展）
    if (notification.type !== "comment_reply") {
      return;
    }

    const body = normalizeBody(message.text);
    if (body === null) {
      return;
    }

    const replierId = message.from.id;
    const nickname = nicknameOf(message.from);

    // 插入回复评论
    await db.insert(comments).values({
      authorLogin: nickname,
      body,
      createdAt: NOW_SECONDS(),
      nickname,
      parentId: notification.commentId,
      slug: notification.slug,
      tgUserId: replierId,
    });

    // 给用户一个确认消息
    try {
      await api.sendMessage({
        chat_id: chatId,
        text: "✅ 已发布你的回复。",
      });
    } catch {
      // 忽略确认消息失败
    }
  } catch (error) {
    await notifyError("handlers/message", error);
  }
}
