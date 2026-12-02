## 1. Startup trigger and regression coverage

- [x] 1.1 Add `session_start` regressions in `audit/extension.test.ts`: a current eligible item is not reviewed on attachment, idle, or an aborted or open first loop; the first completed ordinary owner loop can dispatch once. Also verify an empty board dispatches nothing after the first loop.
- [x] 1.2 In `audit/extension.ts`, arm the initial check on owner attachment and consume it in the settled ordinary `turn_end` path. Verify the new cases plus resume at 467 (initial at 468, periodic at 480) and 479 (one batch at 480). Preserve suppression of an unchanged question on repeated attachment.
- [x] 1.3 Verify that explicit branch navigation, `/todo-audit`, and a first ordinary-work deadline crossing can still dispatch before the initial loop. Run `npm test -- audit/extension.test.ts`.

## 2. Documentation and verification

- [x] 2.1 Update `README.md` to describe the first completed loop after attachment and the existing 30-loop cadence. Verify the resumed example (467 → 468 → 480), the next periodic check after first eligibility at 31 (60), and related retry/cadence wording against the scheduler.
- [x] 2.2 Run `npm test` and `openspec validate defer-startup-audit-to-first-loop --strict`.
