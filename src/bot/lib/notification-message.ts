import { db } from "sdk";
import { eq, and } from "sdk/db";

import { notificationMessages } from "../schema.js";

const NOW_SECONDS = () => Math.floor(Date.now() / 1000);

export interface NotificationMessageRow {
  id: number;
  messageId: number;
  chatId: number;
  tgUserId: number;
  commentId: number;
  slug: string;
  type: string;
  createdAt: number;
}

/** 记录一条机器人发出的通知消息与其对应的原始评论。 */
export const recordNotificationMessage = async (input: {
  messageId: number;
  chatId: number;
  tgUserId: number;
  commentId: number;
  slug: string;
  type?: string;
}): Promise<number> => {
  const [row] = await db
    .insert(notificationMessages)
    .values({
      chatId: input.chatId,
      commentId: input.commentId,
      createdAt: NOW_SECONDS(),
      messageId: input.messageId,
      slug: input.slug,
      tgUserId: input.tgUserId,
      type: input.type ?? "comment_reply",
    })
    .returning({ id: notificationMessages.id });
  return row.id;
};

/** 通过通知消息的 chat_id + message_id 查找对应的原始评论映射。 */
export const findNotificationMessage = async (
  chatId: number,
  messageId: number,
): Promise<NotificationMessageRow | null> => {
  const row = await db
    .select({
      chatId: notificationMessages.chatId,
      commentId: notificationMessages.commentId,
      createdAt: notificationMessages.createdAt,
      id: notificationMessages.id,
      messageId: notificationMessages.messageId,
      slug: notificationMessages.slug,
      tgUserId: notificationMessages.tgUserId,
      type: notificationMessages.type,
    })
    .from(notificationMessages)
    .where(
      and(eq(notificationMessages.chatId, chatId), eq(notificationMessages.messageId, messageId)),
    )
    .get();

  if (!row) {
    return null;
  }
  return {
    chatId: row.chatId,
    commentId: row.commentId,
    createdAt: row.createdAt,
    id: row.id,
    messageId: row.messageId,
    slug: row.slug,
    tgUserId: row.tgUserId,
    type: row.type,
  };
};

/** 删除指定的通知消息映射（例如评论被删除后清理）。 */
export const deleteNotificationMessage = async (
  chatId: number,
  messageId: number,
): Promise<void> => {
  await db
    .delete(notificationMessages)
    .where(
      and(eq(notificationMessages.chatId, chatId), eq(notificationMessages.messageId, messageId)),
    )
    .run();
};

/** 删除与某条评论相关的所有通知消息映射。 */
export const deleteNotificationMessagesByComment = async (commentId: number): Promise<void> => {
  await db.delete(notificationMessages).where(eq(notificationMessages.commentId, commentId)).run();
};
