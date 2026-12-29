import { api } from "sdk";

import type { AIMessage } from "./ai.js";
import { notifyError } from "./notify-error.js";

const ADMIN_CHAT_ID = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);
const MAX_MESSAGE_LENGTH = 4096;

export const chunkText = (text: string, limit: number): string[] => {
  const chunks: string[] = [];
  let offset = 0;
  while (offset < text.length) {
    let end = Math.min(offset + limit, text.length);
    if (end < text.length) {
      const breakAt = text.lastIndexOf("\n", end);
      if (breakAt > offset) {
        end = breakAt + 1;
      }
    }
    chunks.push(text.slice(offset, end));
    offset = end;
  }
  return chunks;
};

/**
 * 把一次 AI 请求的完整消息记录到 bot admin 聊天，便于排查。
 * 记录失败不得影响对话本身。
 * @param context - 记录上下文标识。
 * @param chatId - 会话 ID。
 * @param tgUserId - Telegram 用户 ID。
 * @param messages - 发送给模型的完整消息列表。
 * @returns {Promise<void>} 无返回值。
 */
export const logAIMessages = async (
  context: string,
  chatId: number,
  tgUserId: number,
  messages: AIMessage[],
): Promise<void> => {
  if (!Number.isFinite(ADMIN_CHAT_ID) || ADMIN_CHAT_ID === 0) {
    return;
  }
  try {
    const body = [
      `[${context}] chat=${chatId} user=${tgUserId} messages=${messages.length}`,
      ...messages.map((message) => `--- ${message.role} ---\n${message.content}`),
    ].join("\n\n");
    // Reserve room for the `[part i/n]` label so no chunk exceeds the limit.
    const chunks = chunkText(body, MAX_MESSAGE_LENGTH - 32);
    for (const [index, text] of chunks.entries()) {
      const label = chunks.length === 1 ? "" : `[part ${index + 1}/${chunks.length}] `;
      await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `${label}${text}` });
    }
  } catch (error) {
    await notifyError("handlers/message:ai-log", error);
  }
};
