# Proposal

## Why

Bot errors and AI requests are already reported to the admin chat via `TSDOWN_ADMIN_CHAT_ID`, but diagnosing live state (database rows, Telegram API responses, cache contents) still requires a deploy. An admin-only `/repl` command allows inspecting and fixing runtime state without repeated deployments.

## What Changes

- Add an admin-only `/repl <js code>` command in the message handler, authorized solely by `message.from.id === Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID)` (in any chat).
- Execute the supplied code in an async function with the platform SDK (`api`, `db`, `fetch`, `cache`, `kv`, `tasks`) and message context injected.
- Send serialized results to `TSDOWN_ADMIN_CHAT_ID` as sequential messages bounded by the Telegram 4096-character limit.
- Reply with a permission error to non-admins; report script errors to the originating chat and to the admin chat via `notifyError`.

## Capabilities

### New Capabilities

- `bot-admin-repl`: Admin authorization, async JS execution, result serialization/delivery, and error handling for the `/repl` command.

### Modified Capabilities

None.

## Impact

- `src/bot/handlers/message.ts` (command dispatch)
- `src/bot/lib/repl.ts` (new), `src/bot/lib/admin-log.ts` (export shared `chunkText`), `src/bot/lib/notify-error.ts` (reuse for error reporting)
- `tests/unit/bot-repl.test.ts` (new)
- No database or configuration changes.
