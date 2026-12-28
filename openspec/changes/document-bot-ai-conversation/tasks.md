# Tasks

## 1. Requirement baseline verification

- [ ] 1.1 Compare every requirement and scenario in `specs/bot-ai-conversation/spec.md` against `src/bot/handlers/message.ts`, `src/bot/lib/ai.ts`, `src/bot/lib/notify-error.ts`, and `src/bot/schema.ts` (including the working-tree `IGNORED_TG_USER_IDS` short-circuit) and resolve any mismatch before archive
- [ ] 1.2 Run `openspec validate document-bot-ai-conversation --strict` and confirm it reports no errors or warnings

## Workflow follow-up

- Align `src/bot/docs/ai-conversation.md` with `specs/bot-ai-conversation/spec.md` in a separate change if the Chinese implementation note should be refreshed (explicitly out of scope per `design.md`).
- Archive this change after review to publish `bot-ai-conversation` into `openspec/specs/`.
