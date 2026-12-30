import { api, db } from "sdk";

import { comments } from "../schema.js";
import { findNotificationMessage } from "../lib/notification-message.js";
import { notifyError } from "../lib/notify-error.js";
import { runRepl } from "../lib/repl.js";
import {
  getConversation,
  handleAiTurn,
  isAIEnabled,
  saveConversation,
  setAIEnabled,
  systemPrompt,
  truncateMessages,
} from "../lib/ai.js";
import { handleMcpCommand, handleToolsCommand } from "../lib/mcp/commands.js";
import { defaultParser } from "../lib/commands/parser.js";

const NOW_SECONDS = () => Math.floor(Date.now() / 1000);
const ADMIN_CHAT_ID = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);

interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TelegramMessage {
  message_id?: number;
  message_thread_id?: number;
  is_topic_message?: boolean;
  chat?: { id?: number; type?: string };
  from?: TelegramUser;
  text?: string;
  reply_to_message?: {
    message_id?: number;
    chat?: { id?: number };
  };
}

const BOT_COMMAND_RE =
  /^\/(?<command>[a-z0-9_]+)(?:@(?<username>[A-Za-z0-9_]+))?(?:\s+(?<args>[\s\S]*))?$/iu;

const nicknameOf = (user: unknown): string => {
  if (!user || typeof user !== "object") {
    return "未知用户";
  }
  const tgUser = user as TelegramUser;
  const full = [tgUser.first_name, tgUser.last_name]
    .filter((part): part is string => typeof part === "string" && part.trim() !== "")
    .map((part) => part.trim())
    .join(" ")
    .trim();
  if (full !== "") {
    return full;
  }
  const username = typeof tgUser.username === "string" ? tgUser.username.trim() : "";
  return username === "" ? "未知用户" : `@${username}`;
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

const parseBotCommand = (
  text: string,
): { args: string; command: string } | { ignored: true } | null => {
  const parsed = defaultParser.parse(text);
  if (!parsed) {
    return null;
  }
  if (parsed.ignored) {
    return { ignored: true };
  }
  return { args: parsed.args, command: parsed.name };
};

const reply = async (chatId: number, text: string, messageThreadId?: number): Promise<void> => {
  await api.sendMessage({
    chat_id: chatId,
    ...(typeof messageThreadId === "number" ? { message_thread_id: messageThreadId } : {}),
    text: text.slice(0, 4096),
  });
};

async function handleCommentReply(message: TelegramMessage, chatId: number): Promise<boolean> {
  const replyToMessageId = message.reply_to_message?.message_id;
  if (typeof replyToMessageId !== "number" || !message.from) {
    return false;
  }

  const notification = await findNotificationMessage(chatId, replyToMessageId);
  if (!notification) {
    return false;
  }
  if (notification.tgUserId !== message.from.id || notification.type !== "comment_reply") {
    return true;
  }

  const body = normalizeBody(message.text);
  if (body === null) {
    return true;
  }

  const nickname = nicknameOf(message.from);
  await db.insert(comments).values({
    authorLogin: nickname,
    body,
    createdAt: NOW_SECONDS(),
    nickname,
    parentId: notification.commentId,
    slug: notification.slug,
    tgUserId: message.from.id,
  });

  try {
    await reply(chatId, "✅ 已发布你的回复。", message.message_thread_id);
  } catch (error) {
    await notifyError("handlers/message:confirmation", error);
  }
  return true;
}

const IGNORED_TG_USER_IDS = new Set([
  107_550_100,
  889_839_684,
  8_134_529_408, // @Li_Hua_bot（生产环境）— 忽略测试环境 bot 的消息
  7_527_776_928, // @Li_Hua_Test_bot（测试环境）— 忽略生产环境 bot 的消息
]);

/**
 * 处理用户对机器人通知消息的回复；未命中时走私聊 AI 对话。
 * @param {TelegramMessage} message - Telegram 消息。
 * @returns {Promise<void>} 无返回值。
 */
export default async function handleMessage(message: TelegramMessage): Promise<void> {
  try {
    const chatId = message.chat?.id;
    const tgUserId = message.from?.id;
    if (typeof chatId !== "number" || typeof tgUserId !== "number") {
      return;
    }
    if (IGNORED_TG_USER_IDS.has(tgUserId)) {
      return;
    }

    if (await handleCommentReply(message, chatId)) {
      return;
    }

    if (await handleReplCommand(message, chatId, tgUserId)) {
      return;
    }

    const parsed = parseBotCommand(typeof message.text === "string" ? message.text.trim() : "");
    const { allCommands } = await import("../lib/commands/registry.js");
    const ctx = { chatId, chatType: message.chat?.type ?? "", message, tgUserId };
    for (const def of allCommands()) {
      if (!parsed || parsed.ignored || def.name !== parsed.command) continue;
      if (await def.handler(ctx)) {
        return;
      }
    }

    await handleAIConversation(message, chatId, tgUserId);
  } catch (error) {
    await notifyError("handlers/message", error);
  }
}

const HELP_TEXT =
  "可用命令：\n/ai on — 开启 AI 对话\n/ai off — 关闭 AI 对话\n/ai clear — 清空对话历史\n/mcp help — MCP 配置\n直接发消息即可与 AI 对话。";

const REPL_USAGE = "用法：/repl <js 代码>，例如 /repl await api.getMe()";

async function handleReplCommand(
  message: TelegramMessage,
  chatId: number,
  tgUserId: number,
): Promise<boolean> {
  const parsed = parseBotCommand(typeof message.text === "string" ? message.text.trim() : "");
  if (!parsed || "ignored" in parsed || parsed.command !== "repl") {
    return false;
  }
  const isAdmin =
    Number.isFinite(ADMIN_CHAT_ID) && ADMIN_CHAT_ID !== 0 && tgUserId === ADMIN_CHAT_ID;
  if (!isAdmin) {
    await reply(chatId, "❌ 无权限使用 /repl。", message.message_thread_id);
    return true;
  }
  if (parsed.args === "") {
    await reply(ADMIN_CHAT_ID, REPL_USAGE, message.message_thread_id);
    return true;
  }
  await runRepl({ chatId, code: parsed.args, message, tgUserId });
  return true;
}

async function handleCommand(input: {
  command: { args: string; command: string };
  chatId: number;
  messageThreadId?: number;
  tgUserId: number;
}): Promise<boolean> {
  const { args, command: name } = input.command;
  const { chatId, messageThreadId, tgUserId } = input;
  if (name === "help" && args === "") {
    await reply(chatId, HELP_TEXT, messageThreadId);
    return true;
  }
  if (name !== "ai") {
    return false;
  }

  switch (args.toLowerCase()) {
    case "on": {
      await setAIEnabled(tgUserId, true);
      await reply(chatId, "✅ 已开启 AI 对话。", messageThreadId);
      return true;
    }
    case "off": {
      await setAIEnabled(tgUserId, false);
      await reply(chatId, "✅ 已关闭 AI 对话。", messageThreadId);
      return true;
    }
    case "clear": {
      await saveConversation(chatId, tgUserId, []);
      await reply(chatId, "✅ 已清空对话历史。", messageThreadId);
      return true;
    }
    case "help":
    case "": {
      await reply(chatId, HELP_TEXT, messageThreadId);
      return true;
    }
    default: {
      await reply(chatId, `未知命令：/ai ${args}\n\n${HELP_TEXT}`, messageThreadId);
      return true;
    }
  }
}

/**
 * 处理私聊与群组中的 AI 对话（含命令与模型调用）。
 * @param {TelegramMessage} message - Telegram 消息。
 * @param {number} chatId - 会话 ID。
 * @param {number} tgUserId - 用户 ID。
 * @returns {Promise<void>} 无返回值。
 */
async function handleAIConversation(
  message: TelegramMessage,
  chatId: number,
  tgUserId: number,
): Promise<void> {
  if (!["private", "group", "supergroup"].includes(message.chat?.type ?? "")) {
    return;
  }

  const body = normalizeBody(message.text);
  if (body === null) {
    return;
  }

  const command = parseBotCommand(body);
  if (command) {
    if ("ignored" in command) {
      return;
    }
    await handleCommand({ chatId, command, messageThreadId: message.message_thread_id, tgUserId });
    return;
  }

  if (!(await isAIEnabled(tgUserId))) {
    return;
  }

  const history = await getConversation(chatId, tgUserId);
  const messages = truncateMessages([
    { content: systemPrompt(), role: "system" },
    ...history,
    { content: body, role: "user" },
  ]);

  await handleAiTurn({ chatId, chatType: message.chat?.type ?? "", history, messages, tgUserId });
}
