# Tasks

## 1. Tool module and SDK types

- [ ] 1.1 Add local `sdk.d.ts` declarations for `api.getChat`, `api.getChatMemberCount`, and `api.getChatAdministrators` with narrow result shapes; verify `vp check` type checking passes for `src/bot/sdk.d.ts`.
- [ ] 1.2 Implement `resolveBotApiTools` in `src/bot/lib/bot-api/tools.ts` with the four static-schema tools, trusted `chatId` pinning, field projection, 20-administrator cap, 8000-character truncation, and `BotApiError`/unexpected-error containment; verify unit tests cover pinning, projection, truncation, and error paths.

## 2. AI turn integration

- [ ] 2.1 Combine built-in Bot API tools with `resolveEffectiveMcpTools` in `handleAiTurn` (`src/bot/lib/ai.ts`) under the shared 32-tool and 4-step budgets, with built-ins first and unique names; verify tests cover no-MCP, MCP-saturated, and duplicate-name cases.
- [ ] 2.2 Verify `api` call arguments use snake_case and that no tool schema declares `chat_id` or free-form Bot API params; verify a model argument containing an extra `chat_id` does not redirect the call.

## 3. Validation

- [ ] 3.1 Run the smallest relevant checks (`vp test tests/unit/bot-api-tools.test.ts`, relevant `vp test tests/unit/bot-*.test.ts tests/unit/ai.test.ts`, `vp check`, `vpr check-modules`) and confirm pack stays within the 1 MiB module cap.
- [ ] 3.2 Run `openspec validate add-bot-api-tools --strict` and fix any spec formatting issues.

## Workflow follow-up

- Smoke-test in a test group and a private chat with limited bot privileges (403/400 responses) before wider rollout.
- If write-capable tools are needed later (e.g. admin-only `sendMessage`), add a separate OpenSpec change with authorization and per-turn call caps.
