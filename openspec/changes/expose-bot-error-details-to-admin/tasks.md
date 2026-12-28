# Tasks

## 1. Complete error detail reporting

- [x] 1.1 Serialize `name`, `message`, `stack`, `cause`, and own properties in `src/bot/lib/notify-error.ts`, handling cycles, throwing getters, and depth limits
- [x] 1.2 Split reports into at most 4096-character numbered messages with an explicit truncation marker when the 20-chunk cap is reached
- [x] 1.3 Call `notifyError` from every catch block in `src/bot/handlers/`, `src/bot/endpoints/`, and `src/bot/lib/`
- [x] 1.4 Add `tests/unit/bot-error-reporting.test.ts` covering detail serialization, chunking, failure isolation, and catch-block coverage

## 2. Validation

- [x] 2.1 Run `openspec validate expose-bot-error-details-to-admin --strict`, `vp test tests/unit/bot-error-reporting.test.ts`, `vpr lint`, and `vp pack`
