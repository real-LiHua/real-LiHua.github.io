import "./polyfills.js";
import { api, cache, db } from "sdk";
import { logAIMessages } from "./admin-log.js";
import { resolveBotApiTools } from "./bot-api/tools.js";
import { resolveVfsTools } from "./vfs/tools.js";
import {
  buildXsaiTools,
  loadEffectiveMcpServers,
  MAX_TOOLS_PER_TURN,
  resolveMcpToolsForServers,
} from "./mcp/tools.js";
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
export const systemPrompt = (): string => "你是一只猫娘。";

/**
 * 调用模型生成文本。
 * @param messages - 发送给模型的消息列表。
 * @returns 模型回复文本。
 */
export async function chatCompletion(
  messages: AIMessage[],
  options?: { tools?: unknown[]; maxSteps?: number },
): Promise<string> {
  if (!AI_API_KEY) {
    throw new AIError("MISSING_KEY", "AI_API_KEY is not configured");
  }

  const result = await generateText(model, {
    input: messages,
    ...(options?.tools?.length
      ? { maxSteps: options.maxSteps ?? 4, tools: options.tools as any }
      : {}),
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
export const resolveEffectiveMcpTools = async (input: {
  chatId: number;
  chatType: string;
  tgUserId: number;
}): Promise<ReturnType<typeof buildXsaiTools>> => {
  const servers = await loadEffectiveMcpServers(input);
  const resolved: ReturnType<typeof buildXsaiTools> = [];
  for (const server of servers) {
    try {
      const listed = await resolveMcpToolsForServers([server]);
      resolved.push(...buildXsaiTools(listed));
    } catch (error) {
      await notifyError("lib/ai:mcp-discovery", error);
      // One server failure is isolated; other servers still expose tools.
    }
  }
  return resolved;
};

export interface AiTurnInput {
  chatId: number;
  chatType: string;
  history: AIMessage[];
  messageThreadId?: number;
  messages: AIMessage[];
  tgUserId: number;
}

/** 执行一次带 Bot API、VFS 与 MCP 工具的模型回合并持久化对话历史。 */
export const handleAiTurn = async (input: AiTurnInput): Promise<void> => {
  const mcpTools = await resolveEffectiveMcpTools({
    chatId: input.chatId,
    chatType: input.chatType,
    tgUserId: input.tgUserId,
  });
  const tools = [
    ...resolveBotApiTools({ chatId: input.chatId }),
    ...resolveVfsTools({ tgUserId: input.tgUserId }),
    ...mcpTools,
  ].slice(0, MAX_TOOLS_PER_TURN);
  let answer: string;
  try {
    await logAIMessages("ai request", input.chatId, input.tgUserId, input.messages);
    answer = await chatCompletion(input.messages, { maxSteps: 4, tools });
  } catch (error) {
    await notifyError("lib/ai:handleAiTurn", error);
    await replyAi(input.chatId, "❌ 暂时不可用，稍后再试。", input.messageThreadId);
    return;
  }

  await saveConversation(input.chatId, input.tgUserId, [
    ...input.history,
    { content: input.messages.at(-1)!.content, role: "user" },
    { content: answer, role: "assistant" },
  ]);
  await replyAi(input.chatId, answer, input.messageThreadId);
};

const replyAi = async (chatId: number, text: string, messageThreadId?: number): Promise<void> => {
  await api.sendMessage({
    chat_id: chatId,
    ...(typeof messageThreadId === "number" ? { message_thread_id: messageThreadId } : {}),
    text: text.slice(0, 4096),
  });
};

export const truncateMessages = (
  messages: AIMessage[],
  maxTokens: number = AI_MAX_CONTEXT_TOKENS,
): AIMessage[] => {
  const systemMessages = messages.filter((message) => message.role === "system");
  const otherMessages = messages.filter((message) => message.role !== "system");
  let total = systemMessages.reduce((sum, message) => sum + estimateTokens(message.content), 0);
  const result: AIMessage[] = [...systemMessages];
  const selected: AIMessage[] = [];
  for (let index = otherMessages.length - 1; index >= 0; index -= 1) {
    const message = otherMessages[index];
    const tokens = estimateTokens(message.content);
    if (total + tokens > maxTokens) {
      break;
    }
    total += tokens;
    selected.unshift(message);
  }
  return [...result, ...selected];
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
  // Cache.delete 未在本地 sdk 类型中声明；写入 false 等价于“未禁用”。
  await cache.set(disabledCacheKey(tgUserId), !enabled, { ttl: 86_400 * 30 });
};
