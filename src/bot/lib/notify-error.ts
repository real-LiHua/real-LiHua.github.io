import { api } from "sdk";

const ADMIN_CHAT_ID = Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID);
const MAX_MESSAGE_LENGTH = 4096;
const MAX_CHUNKS = 20;
const MAX_DEPTH = 6;
const HEADER_RESERVE = 24;

interface FormatState {
  depth: number;
  seen: WeakSet<object>;
}

const isObject = (value: unknown): value is Record<PropertyKey, unknown> =>
  typeof value === "object" && value !== null;

const nextState = (state: FormatState): FormatState => ({
  ...state,
  depth: state.depth + 1,
});

/**
 * 读取对象自身的所有属性键（含 Symbol 与不可枚举属性）。
 * @param {object} value - 目标对象。
 * @returns {(string | symbol)[]} 属性键列表。
 */
const ownKeys = (value: object): (string | symbol)[] => [
  ...Object.getOwnPropertyNames(value),
  ...Object.getOwnPropertySymbols(value),
];

/**
 * 读取属性并在 getter 抛错时保留失败信息。
 * @param {Record<PropertyKey, unknown>} value - 属性所属对象。
 * @param {string | symbol} key - 属性键。
 * @param {FormatState} state - 序列化状态。
 * @returns {string} 属性值的文本表示。
 */
const formatProperty = (
  value: Record<PropertyKey, unknown>,
  key: string | symbol,
  state: FormatState,
): string => {
  try {
    return formatValue(value[key], nextState(state));
  } catch (error) {
    return `[unreadable: ${String(error)}]`;
  }
};

/**
 * 序列化任意错误详情，处理循环引用、getter 异常与深层嵌套。
 * @param {unknown} value - 待序列化的值。
 * @param {FormatState} state - 序列化状态。
 * @returns {string} 序列化结果。
 */
const formatValue = (value: unknown, state: FormatState): string => {
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (!isObject(value)) {
    return String(value);
  }
  if (state.seen.has(value)) {
    return "[circular]";
  }
  if (state.depth >= MAX_DEPTH) {
    return "[max depth]";
  }
  state.seen.add(value);
  try {
    if (value instanceof Error) {
      return formatError(value, state);
    }
    const entries = ownKeys(value).map(
      (key) => `${String(key)}=${formatProperty(value, key, state)}`,
    );
    return Array.isArray(value) ? `[${entries.join(", ")}]` : `{${entries.join(", ")}}`;
  } finally {
    state.seen.delete(value);
  }
};

/**
 * 序列化 Error 的名称、消息、堆栈、cause 与附加属性。
 * @param {Error} error - 错误对象。
 * @param {FormatState} state - 序列化状态。
 * @returns {string} 序列化结果。
 */
const formatError = (error: Error, state: FormatState): string => {
  const parts = [`${error.name}: ${error.message}`];
  if (typeof error.stack === "string" && error.stack !== "") {
    parts.push(error.stack);
  }
  const skip = new Set<PropertyKey>(["name", "message", "stack", "cause"]);
  const extras = ownKeys(error).filter((key) => !skip.has(key));
  if (extras.length > 0) {
    const entries = extras.map(
      (key) =>
        `${String(key)}=${formatProperty(error as Record<PropertyKey, unknown>, key, state)}`,
    );
    parts.push(`properties: {${entries.join(", ")}}`);
  }
  if ("cause" in error) {
    parts.push(`cause: ${formatValue((error as { cause?: unknown }).cause, nextState(state))}`);
  }
  return parts.join("\n");
};

/**
 * 把完整错误报告拆成 Telegram 消息分片。
 * @param {string} context - 错误来源标识。
 * @param {unknown} error - 原始错误值。
 * @returns {string[]} 可直接发送的消息文本列表。
 */
export const formatErrorReport = (context: string, error: unknown): string[] => {
  const body = formatValue(error, { depth: 0, seen: new WeakSet<object>() });
  const base = `[bot error] ${context}`;
  const bodyLimit = Math.max(256, MAX_MESSAGE_LENGTH - base.length - HEADER_RESERVE);
  const parts: string[] = [];
  let offset = 0;
  while (offset < body.length && parts.length < MAX_CHUNKS) {
    let end = Math.min(offset + bodyLimit, body.length);
    if (end < body.length) {
      const breakAt = body.lastIndexOf("\n", end);
      if (breakAt > offset) {
        end = breakAt + 1;
      }
    }
    parts.push(body.slice(offset, end));
    offset = end;
  }
  if (offset < body.length) {
    const marker = "\n[details truncated]";
    const last = parts.at(-1);
    if (last !== undefined) {
      parts[parts.length - 1] = `${last.slice(0, Math.max(0, bodyLimit - marker.length))}${marker}`;
    }
  }
  return parts.map((part, index) =>
    parts.length === 1
      ? `${base}\n${part}`
      : `${base} (part ${index + 1}/${parts.length})\n${part}`,
  );
};

/**
 * 把完整的错误细节上报给 bot admin。
 * @param {string} context - 错误来源标识。
 * @param {unknown} error - 原始错误值。
 * @returns {Promise<void>} 无返回值。
 */
export const notifyError = async (context: string, error: unknown): Promise<void> => {
  try {
    for (const text of formatErrorReport(context, error)) {
      await api.sendMessage({
        chat_id: ADMIN_CHAT_ID,
        text,
      });
    }
  } catch {
    // Never let notification failures mask the original error.
  }
};
