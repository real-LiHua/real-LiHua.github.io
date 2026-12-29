import { QuickJSFFI } from "@jitl/quickjs-singlefile-browser-release-sync/ffi";
import QuickJSRaw from "@jitl/quickjs-singlefile-browser-release-sync/emscripten-module";
import {
  QuickJSWASMModule,
  isFail,
  shouldInterruptAfterDeadline,
  type QuickJSContext,
  type QuickJSHandle,
  type VmCallResult,
} from "quickjs-emscripten-core";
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
const MEMORY_LIMIT_BYTES = 64 * 1024 * 1024;
const BRIDGE_KEY = "__replBridge";
const MAX_BRIDGE_DEPTH = 6;
const MAX_BRIDGE_KEYS = 200;

let quickjsPromise: Promise<QuickJSWASMModule> | undefined;

/**
 * 加载并缓存 QuickJS WASM 模块（单次实例化，多次 /repl 复用）。
 * @returns {Promise<QuickJSWASMModule>} QuickJS 模块。
 */
const loadQuickJS = (): Promise<QuickJSWASMModule> => {
  quickjsPromise ??= (async () => {
    const wasmModule = await QuickJSRaw();
    wasmModule.type = "sync";
    return new QuickJSWASMModule(wasmModule, new QuickJSFFI(wasmModule));
  })();
  return quickjsPromise;
};

interface BridgeEnvelope {
  __replBridge: "u" | "b" | "v" | "r";
  value?: unknown;
  id?: number;
}

const isPlainData = (value: unknown, depth = 0, seen = new Set<unknown>()): boolean => {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (typeof value !== "object" || depth > MAX_BRIDGE_DEPTH || seen.has(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== Array.prototype && prototype !== null) {
    return false;
  }
  seen.add(value);
  const entries = Object.values(value as Record<string, unknown>);
  if (entries.length > MAX_BRIDGE_KEYS) {
    return false;
  }
  return entries.every((entry) => isPlainData(entry, depth + 1, seen));
};

/**
 * 在 QuickJS 侧初始化宿主桥接与环境变量。
 * 宿主对象以引用 ID 表示，通过代理按需读写属性并调用异步方法。
 */
const BRIDGE_SOURCE = `
(function () {
  const KEY = ${JSON.stringify(BRIDGE_KEY)};
  const cache = new Map();
  function decodeEnv(env) {
    if (env === null || typeof env !== "object") return env;
    if (KEY in env) {
      if (env[KEY] === "u") return undefined;
      if (env[KEY] === "b") return BigInt(env.value);
      if (env[KEY] === "r") return wrap(env.id);
      if (env[KEY] === "v") return decodeNested(env.value);
    }
    return decodeNested(env);
  }
  function decodeNested(value) {
    if (Array.isArray(value)) return value.map(decodeEnv);
    if (value && typeof value === "object") {
      const out = {};
      for (const key of Object.keys(value)) out[key] = decodeEnv(value[key]);
      return out;
    }
    return value;
  }
  function encode(value) {
    return JSON.stringify(value, function (_key, current) {
      if (current === undefined) return { [KEY]: "u" };
      if (typeof current === "bigint") return { [KEY]: "b", value: current.toString() };
      if (current && typeof current === "object" && current.__hostId !== undefined) {
        return { [KEY]: "r", id: current.__hostId };
      }
      return current;
    });
  }
  function wrap(id) {
    if (cache.has(id)) return cache.get(id);
    const target = __bridgeIsFunction(id) ? function () {} : {};
    const keysOf = function () {
      return Array.from(new Set([...Reflect.ownKeys(target), ...JSON.parse(__bridgeKeys(id))]));
    };
    const proxy = new Proxy(target, {
      get(_target, prop) {
        if (typeof prop === "symbol") return undefined;
        if (prop === "__hostId") return id;
        if (prop === "then") return undefined;
        if (prop === "toJSON") return () => "[host object]";
        return decodeEnv(JSON.parse(__bridgeGet(id, prop)));
      },
      apply(_target, _thisArg, args) {

        return __bridgeApply(id, "", encode(args)).then(function (raw) {
          return decodeEnv(JSON.parse(raw));
        }, function (raw) {
          const info = JSON.parse(raw);
          const error = new Error(info.message);
          if (info.stack) error.stack = info.stack;
          throw error;
        });
      },
      ownKeys: keysOf,
      getOwnPropertyDescriptor(target, prop) {
        return Reflect.getOwnPropertyDescriptor(target, prop) ??
          (JSON.parse(__bridgeKeys(id)).includes(prop)
            ? { enumerable: true, configurable: true }
            : undefined);
      },
      has(target, prop) {
        return Reflect.has(target, prop) || JSON.parse(__bridgeKeys(id)).includes(prop);
      },
    });
    cache.set(id, proxy);
    return proxy;
  }
  function materialize(value, seen) {
    if (typeof value === "bigint") return String(value) + "n";
    if (value === null || typeof value !== "object") return value;
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    if (value.__hostId !== undefined) {
      const id = value.__hostId;
      const out = {};
      for (const key of JSON.parse(__bridgeKeys(id))) {
        out[key] = materialize(decodeEnv(JSON.parse(__bridgeGet(id, key))), seen);
      }
      return out;
    }
    if (Array.isArray(value)) return value.map((entry) => materialize(entry, seen));
    const out = {};
    for (const key of Object.keys(value)) out[key] = materialize(value[key], seen);
    return out;
  }
  Object.assign(globalThis, {
    __initEnv: function (json) {
      const env = decodeEnv(JSON.parse(json));
      for (const key of Object.keys(env)) globalThis[key] = env[key];
    },
    __materialize: function (value) {
      return materialize(value, new WeakSet());
    },
  });
})();
`;

interface ReplBridge {
  pendingJobs: Array<() => Promise<void>>;
  encode: (value: unknown) => string;
  register: (value: unknown) => number;
  decode: (json: string) => unknown;
  /** 释放桥接函数与全局绑定，避免运行时释放时遗留 GC 对象导致 abort。 */
  disposeBridge: () => void;
}

/**
 * 创建单个 /repl 执行的宿主桥接。
 * @param vm - QuickJS 上下文。
 * @returns {ReplBridge} 宿主与 QuickJS 之间的编解码器和待处理异步任务队列。
 */
const createBridge = (vm: QuickJSContext, rootEnv: Record<string, unknown>): ReplBridge => {
  const refs: unknown[] = [];
  const pendingJobs: Array<() => Promise<void>> = [];

  const register = (value: unknown): number => {
    refs.push(value);
    return refs.length - 1;
  };

  const encode = (value: unknown): string => {
    try {
      if (value === undefined) {
        return JSON.stringify({ __replBridge: "u" } satisfies BridgeEnvelope);
      }
      if (typeof value === "bigint") {
        return JSON.stringify({ __replBridge: "b", value: String(value) } satisfies BridgeEnvelope);
      }
      if (isPlainData(value)) {
        return JSON.stringify({ __replBridge: "v", value } satisfies BridgeEnvelope);
      }
      return JSON.stringify({ __replBridge: "r", id: register(value) } satisfies BridgeEnvelope);
    } catch {
      return JSON.stringify({ __replBridge: "r", id: register(value) } satisfies BridgeEnvelope);
    }
  };

  const decode = (json: string): unknown => {
    const decodeValue = (value: unknown, depth = 0): unknown => {
      if (value === null || typeof value !== "object" || depth > MAX_BRIDGE_DEPTH) {
        return value;
      }
      if (Array.isArray(value)) {
        return value.map((entry) => decodeValue(entry, depth + 1));
      }
      const record = value as Record<string, unknown>;
      if (BRIDGE_KEY in record) {
        const marker = record[BRIDGE_KEY];
        if (marker === "u") return undefined;
        if (marker === "b") return BigInt(String(record.value));
        if (marker === "r") return refs[Number(record.id)];
        if (marker === "v") return decodeValue(record.value, depth + 1);
      }
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(record)) {
        out[key] = decodeValue(entry, depth + 1);
      }
      return out;
    };
    return decodeValue(JSON.parse(json) as unknown);
  };

  const isFunctionFunction = vm.newFunction("__bridgeIsFunction", (idHandle) => {
    return typeof refs[vm.getNumber(idHandle)] === "function" ? vm.true : vm.false;
  });
  const getFunction = vm.newFunction("__bridgeGet", (idHandle, propHandle) => {
    const target = refs[vm.getNumber(idHandle)] as Record<string, unknown> | undefined;
    const prop = vm.getString(propHandle);
    try {
      return vm.newString(encode(target?.[prop]));
    } catch (error) {
      const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      return vm.newString(JSON.stringify({ message: detail }));
    }
  });

  const keysFunction = vm.newFunction("__bridgeKeys", (idHandle) => {
    const target = refs[vm.getNumber(idHandle)];
    try {
      const own = target && typeof target === "object" ? Object.keys(target) : [];
      const prototype = target && typeof target === "object" ? Object.getPrototypeOf(target) : null;
      const inherited =
        prototype &&
        prototype !== Object.prototype &&
        prototype !== Array.prototype &&
        prototype !== null
          ? Object.getOwnPropertyNames(prototype).filter((key) => key !== "constructor")
          : [];
      return vm.newString(
        JSON.stringify([...new Set([...own, ...inherited])].slice(0, MAX_BRIDGE_KEYS)),
      );
    } catch {
      return vm.newString("[]");
    }
  });
  const applyFunction = vm.newFunction("__bridgeApply", (idHandle, propHandle, argsJsonHandle) => {
    const target = refs[vm.getNumber(idHandle)];
    const prop = vm.getString(propHandle);
    const fn = (prop === "" ? target : (target as Record<string, unknown> | undefined)?.[prop]) as
      | ((...args: unknown[]) => unknown)
      | undefined;
    const deferred = vm.newPromise();
    if (typeof fn !== "function") {
      vm.newString(JSON.stringify({ message: "TypeError: host method is not callable" })).consume(
        deferred.reject,
      );
      return deferred.handle;
    }
    const args = (JSON.parse(vm.getString(argsJsonHandle)) as unknown[]).map((entry) =>
      decode(JSON.stringify(entry)),
    );
    pendingJobs.push(async () => {
      try {
        const result = await fn(...args);
        vm.newString(encode(result)).consume(deferred.resolve);
      } catch (error) {
        const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        const stack = error instanceof Error && error.stack ? error.stack : undefined;
        vm.newString(JSON.stringify({ message: detail, stack })).consume(deferred.reject);
      }
    });
    return deferred.handle;
  });

  const bridgeFunctions = [isFunctionFunction, getFunction, keysFunction, applyFunction];
  vm.setProp(vm.global, "__bridgeIsFunction", isFunctionFunction);
  vm.setProp(vm.global, "__bridgeGet", getFunction);
  vm.setProp(vm.global, "__bridgeKeys", keysFunction);
  vm.setProp(vm.global, "__bridgeApply", applyFunction);
  vm.unwrapResult(vm.evalCode(BRIDGE_SOURCE)).dispose();

  const encodedRootEnv = JSON.stringify(encode(rootEnv));

  vm.unwrapResult(vm.evalCode(`__initEnv(${encodedRootEnv})`)).dispose();
  return {
    pendingJobs,
    encode,
    register,
    decode,
    disposeBridge: () => {
      // 宿主函数必须在运行时释放前手动 dispose，否则 JS_FreeRuntime 会因
      // 遗留 GC 对象 abort。
      for (const key of ["__bridgeIsFunction", "__bridgeGet", "__bridgeKeys", "__bridgeApply"]) {
        vm.setProp(vm.global, key, vm.undefined);
      }
      for (const handle of bridgeFunctions) handle.dispose();
    },
  };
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
 * 让出一次事件循环，等待宿主异步任务（SDK 调用）推进。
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
 * @param work - 待等待的 Promise。
 * @param deadline - 绝对截止时间（毫秒）。
 * @returns {Promise<T>} 工作结果。
 */
const withDeadline = async <T>(work: Promise<T>, deadline: number): Promise<T> => {
  let settled = false;
  const timeout = new Promise<never>((_resolve, reject) => {
    const check = (): void => {
      if (settled) return;
      if (Date.now() >= deadline) {
        reject(new Error("REPL execution timed out"));
        return;
      }
      void yieldToEventLoop().then(check);
    };
    check();
  });
  timeout.catch(() => undefined);
  try {
    return await Promise.race([work, timeout]);
  } finally {
    settled = true;
  }
};

/**
 * 排空宿主桥接任务与 QuickJS 待执行 job，直到用户代码的 Promise 结束。
 * @param bridge - 宿主桥接。
 * @param vm - QuickJS 上下文。
 * @param deadline - 绝对截止时间（毫秒）。
 * @returns {Promise<void>} 排空完成。
 */
const drainBridge = async (
  bridge: ReplBridge,
  vm: QuickJSContext,
  deadline: number,
): Promise<void> => {
  while (bridge.pendingJobs.length > 0 || vm.runtime.hasPendingJob()) {
    if (Date.now() > deadline) throw new Error("REPL execution timed out");
    if (bridge.pendingJobs.length > 0) {
      const jobs = bridge.pendingJobs.splice(0);
      await Promise.all(jobs.map((job) => job()));
    }
    const jobsResult = vm.runtime.executePendingJobs();
    if (isFail(jobsResult)) {
      const error = errorToHostError(vm, jobsResult.error);
      jobsResult.error.dispose();
      throw error;
    }
    if (bridge.pendingJobs.length === 0 && !vm.runtime.hasPendingJob()) break;
    await yieldToEventLoop();
  }
};

/**
 * 把 QuickJS 错误值转换为宿主 Error，避免直接抛出 QuickJS 异常导致 Promise 无法正常 settle。
 * @param vm - QuickJS 上下文。
 * @param errorHandle - 错误值句柄。
 * @returns {Error} 包含名称、消息与堆栈的宿主错误。
 */
const errorToHostError = (vm: QuickJSContext, errorHandle: QuickJSHandle): Error => {
  const parts: string[] = [];
  try {
    if (vm.typeof(errorHandle) !== "object" && vm.typeof(errorHandle) !== "function") {
      const dumped = vm.dump(errorHandle);
      parts.push(typeof dumped === "string" ? dumped : String(dumped));
      return new Error(parts.join("\n"));
    }
    const name = vm.getProp(errorHandle, "name");
    const message = vm.getProp(errorHandle, "message");
    parts.push(`${vm.getString(name)}: ${vm.getString(message)}`);
    name.dispose();
    message.dispose();
    const stack = vm.getProp(errorHandle, "stack");
    if (vm.typeof(stack) === "string") {
      parts.push(vm.getString(stack));
      stack.dispose();
    }
  } catch {
    parts.push("unknown error");
  }
  return new Error(parts.join("\n"));
};

export type ReplOutcome = { ok: true; value: unknown } | { ok: false; error: unknown };

/**
 * 在 QuickJS 中执行 admin 代码，支持 await 并桥接平台 SDK。
 * @param code - 待执行的 JavaScript 代码。
 * @param context - 消息上下文与 SDK 绑定。
 * @returns {Promise<ReplOutcome>} 执行结果；失败时 ok 为 false 且携带错误。
 */
export const evaluateRepl = async (
  code: string,
  context: { message: unknown; chatId: number; tgUserId: number },
): Promise<ReplOutcome> => {
  let vm: QuickJSContext | undefined;
  let bridge: ReplBridge | undefined;
  let resultHandle: QuickJSHandle | undefined;
  try {
    const QuickJS = await loadQuickJS();
    vm = QuickJS.newContext();
    vm.runtime.setMemoryLimit(MEMORY_LIMIT_BYTES);
    vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + EXECUTION_TIMEOUT_MS));
    bridge = createBridge(vm, {
      api,
      db,
      fetch,
      cache,
      kv,
      tasks,
      ...dbHelpers,
      ...schema,
      message: context.message,
      chatId: context.chatId,
      tgUserId: context.tgUserId,
    });

    const expression = code.replace(/;\s*$/u, "");
    const wrapped = `(async () => { return (${expression}); })()`;
    let evalResult = vm.evalCode(wrapped, "repl.js");
    if (evalResult.error) {
      const errorName = vm.getProp(evalResult.error, "name");
      const name = vm.getString(errorName);
      errorName.dispose();
      if (name === "SyntaxError") {
        evalResult.error.dispose();
        evalResult = vm.evalCode(`(async () => { ${code} })()`, "repl.js");
        if (evalResult.error) {
          const error = errorToHostError(vm, evalResult.error);
          evalResult.error.dispose();
          throw error;
        }
      } else {
        const error = errorToHostError(vm, evalResult.error);
        evalResult.error.dispose();
        throw error;
      }
    }
    const promiseHandle = vm.unwrapResult(evalResult);
    const finalResult = vm.resolvePromise(promiseHandle);
    promiseHandle.dispose();

    const deadline = Date.now() + EXECUTION_TIMEOUT_MS;
    await drainBridge(bridge, vm, deadline);
    const final = await withDeadline(finalResult, deadline);
    if (isFail(final)) {
      const error = errorToHostError(vm, final.error);
      final.error.dispose();
      return { ok: false, error };
    }
    resultHandle = final.value;

    const materialized = vm.unwrapResult(vm.evalCode("__materialize", "repl.js"));
    const call = vm.unwrapResult(vm.callFunction(materialized, vm.undefined, [resultHandle]));
    materialized.dispose();
    try {
      return { ok: true, value: vm.dump(call) };
    } finally {
      call.dispose();
    }
  } catch (error) {
    return { ok: false, error };
  } finally {
    bridge?.disposeBridge();
    resultHandle?.dispose();
    vm?.dispose();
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
  let outcome: ReplOutcome;
  try {
    outcome = await evaluateRepl(code, { chatId, tgUserId, message });
  } catch (error) {
    outcome = { ok: false, error };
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
      await api.sendMessage({ chat_id: ADMIN_CHAT_ID, text: `${label}${text}${marker}` });
    }
  } catch (error) {
    await notifyError("handlers/message:repl-delivery", error);
  }
};
