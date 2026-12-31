import { api } from "sdk";

import { runRepl } from "../repl.js";

const ADMIN_CHAT_ID = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);
const REPL_USAGE = "用法：/repl <js 代码>，例如 /repl await api.getMe()";

export const handleReplCommand = async (input: {
  args: string;
  chatId: number;
  message: { text?: string; chat?: { type?: string }; message_thread_id?: number };
  tgUserId: number;
}): Promise<boolean> => {
  const { args, chatId, message, tgUserId } = input;
  const messageThreadId = message.message_thread_id;
  const isAdmin =
    Number.isFinite(ADMIN_CHAT_ID) && ADMIN_CHAT_ID !== 0 && tgUserId === ADMIN_CHAT_ID;
  if (!isAdmin) {
    await api.sendMessage({
      chat_id: chatId,
      ...(typeof messageThreadId === "number" ? { message_thread_id: messageThreadId } : {}),
      text: "❌ 无权限使用 /repl。",
    });
    return true;
  }
  if (args === "") {
    await api.sendMessage({
      chat_id: ADMIN_CHAT_ID,
      ...(typeof messageThreadId === "number" ? { message_thread_id: messageThreadId } : {}),
      text: REPL_USAGE,
    });
    return true;
  }
  await runRepl({ chatId, code: args, message, tgUserId });
  return true;
};
