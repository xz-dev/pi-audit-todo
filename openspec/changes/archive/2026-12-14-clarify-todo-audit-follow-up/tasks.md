## 1. Give each reported item the right instructions

- [x] 1.1 Extend `audit/extension.test.ts` with a combined review of #42 and #43, an unverified pending item and an applied-only manual review. Run `npm test -- audit/extension.test.ts` and confirm the current receipt fails the new assertions for scoped actions and the contradictory footer.
- [x] 1.2 In `audit/extension.ts`, label applied changes and group unverified IDs by the guidance they need. Verify the receipt names each missing fact, gives active items one shared progress, continuation, pause and split instruction block, and asks for verification without activation for the pending item. Confirm applied-only receipts request no repeat operation.
- [x] 1.3 Give uncertain writes separate persisted-board and conditional retry instructions. Exercise a mixed review with an applied change, a split finding, an uncertain write, a KEEP and a stale result. Verify one visible, non-triggering receipt with one authority boundary, no blanket denial and no retry guidance for unrelated IDs. Check the board and operator notices separately.

## 2. Request continuation of evidenced omissions

- [x] 2.1 Extend the omission cases in `audit/extension.test.ts` to cover outstanding verification and a missing fixture. Confirm the existing reminder identifies the work but fails to request conditional continuation or explain how to track blocked work.
- [x] 2.2 Update the eligible omission reminder in `audit/extension.ts`. Verify it requests both tracking and authorized continuation when feasible, and pending status with the blocker otherwise. Confirm no audit-created task, work execution or new turn, including when a terminal item is reviewed in the same batch.
- [x] 2.3 Run `npm test -- audit/extension.test.ts` and verify stale, duplicate and unsupported omissions stay silent, resume does not resend a reminder, and KEEP-only or operator-only results send no agent message.

## 3. Document and verify the complete change

- [x] 3.1 Update `README.md` to distinguish follow-up requests from new authority. Check the mixed receipt and omission examples against the scenarios in `specs/forked-todo-maintenance/spec.md`.
- [x] 3.2 Run `npm test`, `npx --no-install tsc --noEmit`, `openspec validate clarify-todo-audit-follow-up --strict` and `git diff --check`. Confirm all pass.
