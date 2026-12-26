import { api } from "sdk";
import { db, eq } from "sdk/db";

import { comments, notificationMessages } from "../schema.js";
import { isNotificationEnabled } from "../lib/notification-settings.js";
import { recordNotificationMessage } from "../lib/notification-message.js";
import { notifyError } from "../lib/notify-error.js";

interface SendCommentNotificationInput {
  /** 被回复的原始评论 ID */
  parentCommentId: number;
  /** 回复评论的作者 Telegram 用户 ID */
  replierTgUserId: number;
  /** 回复评论的作者昵称 */
  replierNickname: string;
  /** 回复正文（会被截断展示） */
  replyBody: string;
  /** 评论所属 slug */
  slug: string;
}

interface CommentRow {
  id: number;
  authorLogin: string;
  nickname: string;
  tgUserId: number;
  slug: string;
  body: string;
  createdAt: number;
}

/** 发送评论回复通知给原作者。若原作者未开启通知，则不发送。 */
export default async function sendCommentNotification(
  input: SendCommentNotificationInput,
): Promise<void> {
  try {
    const { parentCommentId, replierTgUserId, replierNickname, replyBody, slug } = input;

    // 查询原始评论及其作者
    const parent = await db
      .select({
        authorLogin: comments.authorLogin,
        body: comments.body,
        createdAt: comments.createdAt,
        id: comments.id,
        nickname: comments.nickname,
        slug: comments.slug,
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
    // 通知不可发给自己（管理员除外，方便测试）
    if (authorTgUserId === replierTgUserId && authorTgUserId !== adminChatId) {
      return;
    }

    const enabled = await isNotificationEnabled(authorTgUserId);
    if (!enabled) {
      return;
    }

    const truncatedBody = replyBody.length > 120 ? `${replyBody.slice(0, 120)}…` : replyBody;
    const startAppParam = btoa(slug)
      .replaceAll('+', "-")
      .replaceAll('/', "_")
      .replaceAll(/=+$/g, "");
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
  } catch (error) {
    await notifyError("sendCommentNotification", error);
    throw error;
  }
}
