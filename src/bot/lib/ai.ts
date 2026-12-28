import "./polyfills.js";
import { cache, db } from "sdk";
import { and, eq } from "sdk/db";
import { generateText } from "@xsai/text";
import { chat } from "@xsai/text-chat";

import { aiConversations } from "../schema.js";
import { notifyError } from "./notify-error.js";

export interface AIMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export class AIError extends Error {
  public readonly type: string;
  constructor(type: string, message: string) {
    super(message);
    this.name = "AIError";
    this.type = type;
  }
}

const AI_BASE_URL =
  (import.meta.env.TSDOWN_OPENAI_BASE_URL as string | undefined) ?? "https://api.openai.com/v1";
const AI_API_KEY = import.meta.env.TSDOWN_OPENAI_API_KEY as string | undefined;
const AI_MODEL = (import.meta.env.TSDOWN_OPENAI_MODEL as string | undefined) ?? "gpt-4o-mini";
const AI_MAX_HISTORY = 20;
const AI_MAX_CONTEXT_TOKENS = 4096;

const model = chat({
  apiKey: AI_API_KEY,
  baseURL: AI_BASE_URL,
  model: AI_MODEL,
});

const nowSeconds = (): number => Math.floor(Date.now() / 1000);
const disabledCacheKey = (tgUserId: number): string => `ai:disabled:${tgUserId}`;

/**
 * 站点助手的系统提示词。
 * @returns 系统提示词文本。
 */
export const systemPrompt = (): string =>
  `
你是 real-LiHua 站点的 Telegram 机器人助手。
用中文简洁、友好地回答；不要编造站点不存在的功能；不确定就说不知道。
每条回复控制在 2 段以内，避免长篇大论。
`.trim();

/**
 * 调用模型生成文本。
 * @param messages - 发送给模型的消息列表。
 * @param opts - 生成参数。
 * @returns 模型回复文本。
 */
export async function chatCompletion(
  messages: AIMessage[],
  opts?: { temperature?: number; maxTokens?: number },
): Promise<string> {
  if (!AI_API_KEY) {
    throw new AIError("MISSING_KEY", "AI_API_KEY is not configured");
  }

  const result = await generateText(model, {
    input: messages,
    maxOutputTokens: opts?.maxTokens,
    temperature: opts?.temperature ?? 0.7,
  });

  if (!result.text) {
    throw new AIError("EMPTY_REPLY", "AI returned empty content");
  }
  return result.text;
}

/**
 * 估算文本的 token 数（按字符 / 4 粗略计算）。
 * @param text - 待估算文本。
 * @returns 粗略 token 数。
 */
const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

/**
 * 把消息列表截进上下文 token 上限，保留 system 与最近若干轮。
 * @param messages - 原始消息列表。
 * @param maxTokens - 上下文 token 上限。
 * @returns 截断后的消息列表。
 */
export const truncateMessages = (
  messages: AIMessage[],
  maxTokens: number = AI_MAX_CONTEXT_TOKENS,
): AIMessage[] => {
  const systemMessages = messages.filter((message) => message.role === "system");
  const otherMessages = messages.filter((message) => message.role !== "system");
  let total = systemMessages.reduce((sum, message) => sum + estimateTokens(message.content), 0);
  const result: AIMessage[] = [...systemMessages];
  for (let index = otherMessages.length - 1; index >= 0; index -= 1) {
    const message = otherMessages[index];
    const tokens = estimateTokens(message.content);
    if (total + tokens > maxTokens) {
      break;
    }
    total += tokens;
    result.unshift(message);
  }
  return result;
};

/**
 * 获取或创建用户的 AI 对话历史。
 * @param chatId - Telegram 会话 ID。
 * @param tgUserId - Telegram 用户 ID。
 * @returns 历史消息列表。
 */
export const getConversation = async (chatId: number, tgUserId: number): Promise<AIMessage[]> => {
  const row = await db
    .select({ messages: aiConversations.messages })
    .from(aiConversations)
    .where(and(eq(aiConversations.chatId, chatId), eq(aiConversations.tgUserId, tgUserId)))
    .get();
  if (!row) {
    return [];
  }
  try {
    return JSON.parse(row.messages) as AIMessage[];
  } catch (error) {
    await notifyError("lib/ai:getConversation", error);
    return [];
  }
};

/**
 * 保存对话历史，只保留最近 AI_MAX_HISTORY 条。
 * @param chatId - Telegram 会话 ID。
 * @param tgUserId - Telegram 用户 ID。
 * @param messages - 要保存的消息列表。
 */
export const saveConversation = async (
  chatId: number,
  tgUserId: number,
  messages: AIMessage[],
): Promise<void> => {
  const trimmed = messages.slice(-AI_MAX_HISTORY);
  const now = nowSeconds();
  const existing = await db
    .select({ id: aiConversations.id })
    .from(aiConversations)
    .where(and(eq(aiConversations.chatId, chatId), eq(aiConversations.tgUserId, tgUserId)))
    .get();
  const payload = { messages: JSON.stringify(trimmed), updatedAt: now };
  if (existing) {
    await db.update(aiConversations).set(payload).where(eq(aiConversations.id, existing.id)).run();
    return;
  }
  await db
    .insert(aiConversations)
    .values({
      chatId,
      createdAt: now,
      messages: JSON.stringify(trimmed),
      model: AI_MODEL,
      tgUserId,
      updatedAt: now,
    })
    .run();
};

/**
 * AI 功能是否对用户开启（默认开启）。
 * @param tgUserId - Telegram 用户 ID。
 * @returns 是否开启。
 */
export const isAIEnabled = async (tgUserId: number): Promise<boolean> => {
  const disabled = await cache.get<boolean>(disabledCacheKey(tgUserId));
  return disabled !== true;
};

/**
 * 开启或关闭用户的 AI 功能。
 * @param tgUserId - Telegram 用户 ID。
 * @param enabled - 是否开启。
 */
export const setAIEnabled = async (tgUserId: number, enabled: boolean): Promise<void> => {
  // cache.delete 未在本地 sdk 类型中声明；写入 false 等价于“未禁用”。
  await cache.set(disabledCacheKey(tgUserId), !enabled, { ttl: 86_400 * 30 });
};
