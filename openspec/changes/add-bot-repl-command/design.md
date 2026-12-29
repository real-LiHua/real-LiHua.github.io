# Design

## Context

Bot modules run in the tgcloud V8 isolate and are bundled from `src/bot/` to `tgcloud/` via `vp pack` (see `vite.config.ts`). `TSDOWN_ADMIN_CHAT_ID` is injected at pack time and is the only administrator identity in the project; `src/bot/lib/notify-error.ts` already reports full error details to that chat and `src/bot/lib/admin-log.ts` already chunks long messages under the 4096-character Telegram limit. `src/bot/handlers/message.ts` parses `/<command>` messages with `BOT_COMMAND_RE` before routing to the AI conversation.

## Goals / Non-Goals

**Goals:**

- Let the administrator run async JS with live SDK bindings from any chat, while strictly blocking non-admins.
- Reuse existing admin error reporting and chunking conventions.

**Non-Goals:**

- Multi-admin identities, persistent REPL sessions, or command history across messages.
- A network-exposed REPL or a general-purpose plugin runtime: the QuickJS engine is embedded per execution in the bot process, and only the bot administrator can invoke it.
- Deploying or migrating cloud code as part of this change.

## Decisions

- **Authorization:** `message.from.id === Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID)` (finite, non-zero) in `handleMessage`, before `handleAIConversation` and before its 1000-character `normalizeBody` limit so longer `/repl` snippets up to Telegram's 4096-character message limit are accepted. Non-admins get a `无权限` reply and no execution.
- **Execution:** Run the code in an embedded QuickJS WASM runtime (`quickjs-emscripten-core@0.32.0` with the sync single-file browser variant) instead of `AsyncFunction`, because the cloud V8 isolate disables dynamic code generation. The runtime module is instantiated once and cached; each `/repl` creates a context, a 64 MiB memory limit, and a 10 s interrupt/deadline. The code is wrapped as `(async () => { return (<code>); })()` and, only on `SyntaxError`, retried as `(async () => { <code> })()` for statement-style input.
- **Host bridge:** Host objects (`api`, `db`, `fetch`, `cache`, `kv`, `tasks`, `db`/`sdk/db` helpers, `schema` tables, `message`, `chatId`, `tgUserId`) are registered by ID and exposed to QuickJS through a Proxy that reads properties via `__bridgeGet`, enumerates keys via `__bridgeKeys`, and calls methods via `__bridgeApply`, which resolves a QuickJS promise when the host job finishes. `drainBridge` runs host jobs and QuickJS pending jobs together (with an event-loop yield) until the script promise settles. Values crossing the boundary use an envelope (`undefined`/`bigint`/host ref/plain data) so cyclic and bigint results survive; `__materialize` converts host refs to plain data, bigints to `"<n>n"` strings and cycles to `[Circular]` before `vm.dump`.
- **Lifetime:** All bridge globals and host function handles are disposed before `vm.dispose()`, and every QuickJS result/error handle (including rejected promises and `executePendingJobs` failures) is disposed. Missing this leaks handles and makes `JS_FreeRuntime` abort with `Assertion failed: list_empty(&rt->gc_obj_list)`; `evaluateRepl` returns a host `Error` (`errorToHostError`) instead of leaking a QuickJS exception.
- **Serialization:** Strings verbatim; `undefined` as `"undefined"`; primitives via `String`; objects/arrays via `__materialize` + `vm.dump` (JSON-safe) with cycles as `[Circular]` and bigints as `10n`, falling back to `String(value)` on serialization failure.
- **Delivery:** Reuse `chunkText` exported from `src/bot/lib/admin-log.ts` (splitting on newlines with a 32-character reserve for the part label) and send sequential `api.sendMessage` calls to `ADMIN_CHAT_ID`, capped at 20 messages with `[details truncated]` on the final message when exceeded. Send failures are caught and reported through `notifyError("handlers/message:repl-delivery", error)` so one failed chunk does not escape as an unhandled rejection.
- **Errors:** Script errors (including rejected awaited SDK calls) call `notifyError("handlers/message:repl", error)` for full admin reporting and reply with a concise `❌ /repl 执行失败：<name>: <message>` to the originating chat.

## Risks / Trade-offs

- **V8 isolate may disallow code generation from strings** → the original `AsyncFunction` implementation threw `EvalError` on the cloud runtime. QuickJS WASM executes natively, so this change removes that failure mode, at the cost of a WASM bundle and a smaller language surface (no Node builtins, limited newer syntax/APIs, no dynamic `import` unless wired). Admin-only use makes missing features acceptable; errors are reported to the admin.
- **QuickJS lifecycle leaks abort runtime disposal** → unfreed handles/globals trigger `JS_FreeRuntime` assertions. The implementation disposes bridge functions, globals, promise/error handles and the context in a `finally`; this is covered by the error-path and long-running tests.
- **Admin has full bot privileges** → intentional; authorization is bound to `from.id` only, so a compromised admin account or forwarded message from that ID can execute arbitrary code.
- **Memory/time caps** → 64 MiB QuickJS memory and a 10 s interrupt/deadline limit runaway scripts; they fail with a concise admin-reported error instead of hanging the worker.
- **Splitting through chunking may cut JSON across messages** → acceptable for admin diagnostics; each chunk stays under Telegram's 4096-character limit and parts are numbered.

## Migration Plan

Deploy the new/updated bot modules as usual (`vpr deploy`); no database or `tgcloud.jsonc` changes.
