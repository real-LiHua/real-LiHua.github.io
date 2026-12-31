import { api } from "sdk";

import { saveConversation, setAIEnabled } from "../ai.js";

const HELP_TEXT =
  "可用命令：\n/ai on — 开启 AI 对话\n/ai off — 关闭 AI 对话\n/ai clear — 清空对话历史\n/mcp help — MCP 配置\n直接发消息即可与 AI 对话。";

const reply = async (chatId: number, text: string, messageThreadId?: number): Promise<void> => {
  await api.sendMessage({
    chat_id: chatId,
    ...(typeof messageThreadId === "number" ? { message_thread_id: messageThreadId } : {}),
    text: text.slice(0, 4096),
  });
};

export const handleAiCommand = async (input: {
  args: string;
  chatId: number;
  messageThreadId?: number;
  tgUserId: number;
}): Promise<boolean> => {
  const { args, chatId, messageThreadId, tgUserId } = input;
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
};

export const handleHelpCommand = async (input: {
  chatId: number;
  messageThreadId?: number;
}): Promise<boolean> => {
  await reply(input.chatId, HELP_TEXT, input.messageThreadId);
  return true;
};

export const handleClearCommand = async (input: {
  chatId: number;
  messageThreadId?: number;
  tgUserId: number;
}): Promise<boolean> => {
  await saveConversation(input.chatId, input.tgUserId, []);
  await reply(input.chatId, "✅ 已清空对话历史。", input.messageThreadId);
  return true;
};
