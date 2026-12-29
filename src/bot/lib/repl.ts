import { api, cache, db, fetch, kv, tasks } from "sdk";

import { chunkText } from "./admin-log.js";
import { notifyError } from "./notify-error.js";

const ADMIN_CHAT_ID = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);
const MAX_MESSAGE_LENGTH = 4096;
const MAX_CHUNKS = 20;
const LABEL_RESERVE = 48;

const REPL_PARAMETERS = [
  "api",
  "db",
  "fetch",
  "cache",
  "kv",
  "tasks",
  "message",
  "chatId",
  "tgUserId",
];

type AsyncFunction = (...values: unknown[]) => Promise<unknown>;
type AsyncFunctionConstructor = new (...parameterNames: string[]) => AsyncFunction;

const AsyncFunctionCtor = Object.getPrototypeOf(async function asyncFunctionPlaceholder() {
  return undefined;
}).constructor as AsyncFunctionConstructor;

/**
 * 编译 `/repl` 代码：优先按表达式求值，语法错误时按语句体执行。
 * @param code - 待执行的 JavaScript 代码。
 * @returns 绑定 SDK 后可直接调用的异步函数。
 */
const compileRepl = (code: string): AsyncFunction => {
  const expression = code.replace(/;\s*$/u, "");
  try {
    return new AsyncFunctionCtor(...REPL_PARAMETERS, `return (${expression});`);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    return new AsyncFunctionCtor(...REPL_PARAMETERS, code);
  }
};

/**
 * 将任意脚本结果序列化为可发送的文本，处理循环引用与 bigint。
 * @param value - 脚本返回值。
 * @returns 序列化后的文本。
 */
export const formatReplResult = (value: unknown): string => {
  if (typeof value === "string") {
    return value;
  }
  if (value === undefined) {
    return "undefined";
  }
  if (typeof value === "bigint") {
    return `${value}n`;
  }
  if (typeof value !== "object" || value === null) {
    return String(value);
  }
  const ancestors: unknown[] = [];
  try {
    return (
      JSON.stringify(
        value,
        function replacer(this: unknown, _key: string, current: unknown): unknown {
          if (typeof current === "bigint") {
            return `${current}n`;
          }
          if (typeof current === "object" && current !== null) {
            while (ancestors.length > 0 && ancestors.at(-1) !== this) {
              ancestors.pop();
            }
            if (ancestors.includes(current)) {
              return "[Circular]";
            }
            ancestors.push(current);
          }
          return current;
        },
        2,
      ) ?? String(value)
    );
  } catch {
    return String(value);
  }
};

/**
 * 执行 bot admin 的 `/repl` 代码，将结果分片发送至 admin 聊天，失败时上报。
 * @param input - 代码与消息上下文。
 * @returns {Promise<void>} 无返回值。
 */
export const runRepl = async (input: {
  code: string;
  chatId: number;
  tgUserId: number;
  message: unknown;
}): Promise<void> => {
  const { code, chatId, tgUserId, message } = input;
  try {
    const runner = compileRepl(code);
    const result = await runner(api, db, fetch, cache, kv, tasks, message, chatId, tgUserId);
    const chunks = chunkText(
      `[repl] ${formatReplResult(result)}`,
      MAX_MESSAGE_LENGTH - LABEL_RESERVE,
    );
    const shown = chunks.slice(0, MAX_CHUNKS);
    const truncated = chunks.length > shown.length;
    for (const [index, text] of shown.entries()) {
      const label = shown.length === 1 ? "" : `[part ${index + 1}/${shown.length}] `;
      const marker = truncated && index === shown.length - 1 ? "\n[details truncated]" : "";
      await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `${label}${text}${marker}` });
    }
  } catch (error) {
    await notifyError("handlers/message:repl", error);
    const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    try {
      await api.sendMessage({
        chat_id: chatId,
        text: `❌ /repl 执行失败：${detail}`.slice(0, MAX_MESSAGE_LENGTH),
      });
    } catch (replyError) {
      await notifyError("handlers/message:repl-reply", replyError);
    }
  }
};
