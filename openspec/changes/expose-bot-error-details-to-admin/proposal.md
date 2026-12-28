# Proposal

## Why

`src/bot/lib/notify-error.ts` currently sends only `name: message` (or a non-Error object's `description`) and truncates at 4096 characters, discarding stack traces, `cause`, and SDK fields such as `code`, `description`, `parameters`, and `method`. Several endpoints and swallowed catch blocks do not call `notifyError` at all, so the bot admin cannot diagnose failures.

## What Changes

- Serialize complete error details (name, message, stack, `cause`, own properties including non-enumerable and symbol keys) and safely handle cycles, throwing getters, and deep nesting.
- Split long error reports into sequential Telegram messages within the 4096-character limit instead of truncating the details.
- Report every error in bot endpoints, handlers, and swallowed catch blocks to `TSDOWN_ADMIN_CHAT_ID`, while keeping user-facing messages unchanged.

## Capabilities

### New Capabilities

- `bot-error-reporting`: Complete error detail serialization, chunked admin delivery, and coverage of all bot error paths.

### Modified Capabilities

None.

## Impact

Code: `src/bot/lib/notify-error.ts`, `src/bot/lib/ai.ts`, `src/bot/handlers/message.ts`, and the endpoint modules under `src/bot/endpoints/`. Tests: `tests/unit/bot-error-reporting.test.ts`. User-facing replies and the Bot API / Mini App endpoint contracts remain unchanged.
