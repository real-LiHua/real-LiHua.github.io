# Design

## Context

Bot modules run in the tgcloud V8 isolate and are bundled from `src/bot/` to `tgcloud/` via `vp pack` (see `vite.config.ts`). `TSDOWN_ADMIN_CHAT_ID` is injected at pack time and is the only administrator identity in the project; `src/bot/lib/notify-error.ts` already reports full error details to that chat and `src/bot/lib/admin-log.ts` already chunks long messages under the 4096-character Telegram limit. `src/bot/handlers/message.ts` parses `/<command>` messages with `BOT_COMMAND_RE` before routing to the AI conversation.

## Goals / Non-Goals

**Goals:**

- Let the administrator run async JS with live SDK bindings from any chat, while strictly blocking non-admins.
- Reuse existing admin error reporting and chunking conventions.

**Non-Goals:**

- Multi-admin identities, persistent REPL sessions, or command history across messages.
- A sandboxed JS interpreter; the caller is already the bot administrator.
- Deploying or migrating cloud code as part of this change.

## Decisions

- **Authorization:** `message.from.id === Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID)` (finite, non-zero) in `handleMessage`, before `handleAIConversation` and before its 1000-character `normalizeBody` limit so longer `/repl` snippets up to Telegram's 4096-character message limit are accepted. Non-admins get a `无权限` reply and no execution.
- **Execution:** Build an async function constructor via `Object.getPrototypeOf(async function () {}).constructor` in `src/bot/lib/repl.ts`, bind `api`, `db`, `fetch`, `cache`, `kv`, `tasks` from `sdk` plus `message`, `chatId`, `tgUserId`. Try `return (<code>)` first for expression-friendly REPL semantics; on `SyntaxError` only, fall back to the raw code as statements. Any other error (notably `EvalError` from disabled code generation) is reported immediately.
- **Serialization:** Strings verbatim; `undefined` as `"undefined"`; primitives via `String`; objects/arrays via `JSON.stringify(value, replacer, 2)` with a `WeakSet` stack to mark cycles as `[Circular]` and bigints as `<n>n`, falling back to `String(value)` on serialization failure.
- **Delivery:** Reuse `chunkText` exported from `src/bot/lib/admin-log.ts` (splitting on newlines with a 32-character reserve for the part label) and send sequential `api.sendMessage` calls to `ADMIN_CHAT_ID`, capped at 20 messages with `[details truncated]` on the final message when exceeded.
- **Errors:** Script errors call `notifyError("handlers/message:repl", error)` for full admin reporting and reply with a concise `❌ /repl 执行失败：<name>: <message>` to the originating chat. Result-delivery failures are reported via `notifyError("handlers/message:repl-result", error)`.

## Risks / Trade-offs

- **V8 isolate may disallow code generation from strings** → `AsyncFunction` compilation will throw `EvalError`; the spec requires reporting it to admin. Verify on the cloud runtime after deploy; if disallowed, a interpreter-based fallback needs a separate change.
- **Admin has full bot privileges** → intentional; authorization is bound to `from.id` only, so a compromised admin account or forwarded message from that ID can execute arbitrary code.
- **Splitting through chunking may cut JSON across messages** → acceptable for admin diagnostics; each chunk stays under Telegram's 4096-character limit and parts are numbered.

## Migration Plan

Deploy the new/updated bot modules as usual (`vpr deploy`); no database or `tgcloud.jsonc` changes.
