import Sval from "sval";
import { api, cache, db, fetch, kv, tasks } from "sdk";
import * as dbHelpers from "sdk/db";

import * as schema from "../schema.js";
import { chunkText } from "./admin-log.js";
import { notifyError } from "./notify-error.js";

const ADMIN_CHAT_ID = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);
const MAX_MESSAGE_LENGTH = 4096;
const MAX_CHUNKS = 20;
const LABEL_RESERVE = 48;
const EXECUTION_TIMEOUT_MS = 10_000;

/**
 * 将任意脚本结果序列化为可发送的文本，处理循环引用与 bigint。
 * @param {unknown} value - 脚本返回值。
 * @returns {string} 序列化后的文本。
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
 * 让出一次事件循环，供异步宿主任务推进。
 * @returns {Promise<void>} 让出后的 Promise。
 */
const yieldToEventLoop = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof setImmediate === "function") {
      setImmediate(resolve);
    } else if (typeof setTimeout === "function") {
      setTimeout(resolve, 0);
    } else {
      resolve();
    }
  });

/**
 * 在期限内等待一个 Promise 完成，防止用户 await 从不 resolve 的挂起 promise。
 * @param {Promise<TValue>} work - 待等待的 Promise。
 * @param {number} deadline - 绝对截止时间（毫秒）。
 * @returns {Promise<TValue>} 工作结果。
 * @template TValue 待返回的值类型。
 */
const withDeadline = async <TValue>(work: Promise<TValue>, deadline: number): Promise<TValue> => {
  let settled = false;
  const timeout = new Promise<never>((_resolve, reject) => {
    const check = (): void => {
      if (settled) {
        return;
      }
      if (Date.now() >= deadline) {
        reject(new Error("REPL execution timed out"));
        return;
      }
      void yieldToEventLoop().then(check);
    };
    check();
  });
  timeout.catch(() => {});
  try {
    return await Promise.race([work, timeout]);
  } finally {
    settled = true;
  }
};

export type ReplOutcome = { ok: true; value: unknown } | { ok: false; error: unknown };

/**
 * 将代码编译并执行为异步表达式/语句，返回其 Promise。
 * @param {string} code - 待执行的 JavaScript 代码。
 * @param {Record<string, unknown>} context - 可用绑定。
 * @returns {unknown} 脚本返回值（通常是 Promise）。
 */
const runInInterpreter = (code: string, context: Record<string, unknown>): unknown => {
  const interpreter = new Sval({
    ecmaVer: "latest",
    sandBox: true,
    sourceType: "script",
  });
  interpreter.import(context);

  const expression = code.replace(/;\s*$/u, "");
  try {
    interpreter.run(`exports.__repl = (async () => { return (${expression}); })();`);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    interpreter.run(`exports.__repl = (async () => { ${code} })();`);
  }
  return (interpreter.exports as Record<string, unknown>).__repl;
};

/**
 * 在纯 JS 解释器中执行 admin 代码，支持 await 并绑定平台 SDK。
 * @param {string} code - 待执行的 JavaScript 代码。
 * @param {{ chatId: number; message: unknown; tgUserId: number }} context - 消息上下文与 SDK 绑定。
 * @returns {Promise<ReplOutcome>} 执行结果；失败时 ok 为 false 且携带错误。
 */
export const evaluateRepl = async (
  code: string,
  context: { chatId: number; message: unknown; tgUserId: number },
): Promise<ReplOutcome> => {
  try {
    const result = runInInterpreter(code, {
      ...dbHelpers,
      ...schema,
      api,
      cache,
      chatId: context.chatId,
      db,
      fetch,
      kv,
      message: context.message,
      tasks,
      tgUserId: context.tgUserId,
    });
    const deadline = Date.now() + EXECUTION_TIMEOUT_MS;
    const value = await withDeadline(Promise.resolve(result), deadline);
    return { ok: true, value };
  } catch (error) {
    return { error, ok: false };
  }
};

/**
 * 执行 bot admin 的 `/repl` 代码，将结果分片发送至 admin 聊天，失败时上报。
 * @param {{ chatId: number; code: string; message: unknown; tgUserId: number }} input - 代码与消息上下文。
 * @returns {Promise<void>} 无返回值。
 */
export const runRepl = async (input: {
  chatId: number;
  code: string;
  message: unknown;
  tgUserId: number;
}): Promise<void> => {
  const { code, chatId, tgUserId, message } = input;
  const messageThreadId =
    typeof message === "object" &&
    message !== null &&
    typeof (message as { message_thread_id?: unknown }).message_thread_id === "number"
      ? (message as { message_thread_id: number }).message_thread_id
      : undefined;
  let outcome: ReplOutcome;
  try {
    outcome = await evaluateRepl(code, { chatId, message, tgUserId });
  } catch (error) {
    outcome = { error, ok: false };
  }

  if (!outcome.ok) {
    await notifyError("handlers/message:repl", outcome.error);
    const detail =
      outcome.error instanceof Error
        ? `${outcome.error.name}: ${outcome.error.message}`
        : String(outcome.error);
    try {
      await api.sendMessage({
        chat_id: chatId,
        ...(typeof messageThreadId === "number" ? { message_thread_id: messageThreadId } : {}),
        text: `❌ /repl 执行失败：${detail}`.slice(0, MAX_MESSAGE_LENGTH),
      });
    } catch (replyError) {
      await notifyError("handlers/message:repl-reply", replyError);
    }
    return;
  }

  const chunks = chunkText(
    `[repl] ${formatReplResult(outcome.value)}`,
    MAX_MESSAGE_LENGTH - LABEL_RESERVE,
  );
  const shown = chunks.slice(0, MAX_CHUNKS);
  const truncated = chunks.length > shown.length;
  try {
    for (const [index, text] of shown.entries()) {
      const label = shown.length === 1 ? "" : `[part ${index + 1}/${shown.length}] `;
      const marker = truncated && index === shown.length - 1 ? "\n[details truncated]" : "";
      await api.sendMessage({
        chat_id: ADMIN_CHAT_ID,
        ...(typeof messageThreadId === "number" ? { message_thread_id: messageThreadId } : {}),
        text: `${label}${text}${marker}`,
      });
    }
  } catch (error) {
    await notifyError("handlers/message:repl-delivery", error);
  }
};
