# Design

## Context

Bot modules run in the tgcloud V8 isolate and report errors to the admin chat through `api.sendMessage({ chat_id: Number(import.meta.env.TSDOWN_ADMIN_CHAT_ID), text })`. The existing `notifyError` sends a single short string; see `src/bot/docs/tgcloud-sdk.md` for `BotApiError` fields and `src/bot/sdk.d.ts` for `EndpointError`.

## Goals / Non-Goals

**Goals:**

- Give the bot admin enough detail to diagnose every error without a local console.
- Keep admin reporting best-effort so it never masks the original error or changes user-facing behavior.

**Non-Goals:**

- Exposing error details to end users or changing endpoint error codes/descriptions.
- Persisting errors or adding a separate logging backend.

## Decisions

- **Serialization in `src/bot/lib/notify-error.ts`:** `formatValue` handles primitives, arrays, plain objects, and `Error` instances; `formatError` prints `${name}: ${message}`, `stack`, non-excluded own properties (`Object.getOwnPropertyNames` + `Object.getOwnPropertySymbols`, including non-enumerable `code`/`description`/`parameters`/`method`), and `cause`. A `WeakSet` guards cycles, `MAX_DEPTH = 6` bounds nesting, and per-property `try/catch` preserves throwing getters as `[unreadable: ...]`.
- **Chunking:** `formatErrorReport` splits the serialized report on line boundaries where possible into messages of at most 4096 characters, labelled `[bot error] <context> (part i/n)` when multiple chunks are needed. `MAX_CHUNKS = 20` (~80 KB) prevents runaway spam; a remaining tail is replaced with `[details truncated]` so truncation is explicit.
- **Coverage:** `notifyError` is called from every catch block in `src/bot/handlers/`, `src/bot/endpoints/`, and `src/bot/lib/ai.ts`, including previously swallowed errors (AI model failure, corrupt conversation history, confirmation reply failure, membership check failure) and expected `EndpointError` rejections.
- **Failure isolation:** `notifyError` catches `api.sendMessage` failures, preserving the existing behavior that notification failures never mask the original error.

## Risks / Trade-offs

- **Expected user input errors reach the admin chat** → intentional per the requirement that all errors be exposed; reports are labelled with their context so input errors can be distinguished from server failures.
- **20-chunk cap** → pathological errors larger than ~80 KB are marked `[details truncated]`; avoids Telegram rate-limit failures and unbounded message loops.
- **Admin chat ID configured at pack time** → an unset `TSDOWN_ADMIN_CHAT_ID` still results in silent notification failure, as no admin destination exists.

## Migration Plan

None: no database or configuration changes; deploy bot modules as usual.
