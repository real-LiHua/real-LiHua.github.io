# Tasks

## 1. REPL library (TDD)

- [x] 1.1 Add failing tests in `tests/unit/bot-repl.test.ts` for async expression/statement execution with SDK bindings, result serialization (string, `undefined`, object, circular, bigint), 4096-character chunking and 20-message truncation, and error reporting (`vp test tests/unit/bot-repl.test.ts` fails)
- [x] 1.2 Export `chunkText` from `src/bot/lib/admin-log.ts` and implement `src/bot/lib/repl.ts` so `vp test tests/unit/bot-repl.test.ts` passes
- [x] 1.3 Verify `src/bot/lib/repl.ts` reports execution and delivery failures via `notifyError` in `tests/unit/bot-repl.test.ts` (`vp test tests/unit/bot-repl.test.ts` passes)

## 2. Message handler wiring (TDD)

- [x] 2.1 Add failing handler tests in `tests/unit/bot-repl.test.ts` covering admin execution in private and group chats, non-admin permission reply with no execution, `/repl` bypassing the 1000-character body limit, and error replies (`vp test tests/unit/bot-repl.test.ts` fails)
- [x] 2.2 Dispatch `/repl` in `src/bot/handlers/message.ts` before AI conversation with `from.id === ADMIN_CHAT_ID` authorization so `vp test tests/unit/bot-repl.test.ts` passes

## 3. Validation

- [x] 3.1 Run `openspec validate add-bot-repl-command --strict` (valid), `vp check`, `vpr lint`, `vpr pack`, and `vp test tests/unit/bot-repl.test.ts tests/unit/bot-error-reporting.test.ts tests/unit/admin-log.test.ts` (20 passed). `vpr pack` builds 15 files (1.33 MB) with `sdk`/`sdk/db` external and the QuickJS subpaths bundled, with no unresolved imports. Remaining repo-wide issues are pre-existing and unrelated: `vp check`/`vpr lint` report `id-length` on `get` in the unmodified `src/bot/sdk.d.ts`, and the full unit suite has 3 failures in `design-tokens`, `prerender`, and `webmcp-client-patch`.
