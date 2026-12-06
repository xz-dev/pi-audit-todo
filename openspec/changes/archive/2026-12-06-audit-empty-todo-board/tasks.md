## 1. Track continuous empty periods

- [x] 1.1 Extend `audit/history.ts` replay with the start of the current empty period. In `audit/replay.test.ts` cover a branch empty from origin, last-item completion inside a tool loop, clear, terminal-only edits, a refill followed by a drain, and reloading the same branch. Verify a drain in loop 42 uses 42, not 41, as its baseline.
- [x] 1.2 Add the relative due calculation using a fixed first wait of 10 and half of `CHECK_INTERVAL` for repeats. Test exact boundaries (9/10, 24/25), base 60 (10/40/70), and drain at 42 (52/67 at base 30); leave item aging and absolute checkpoint tests unchanged.

## 2. Ask one private question and deliver only actionable findings

- [x] 2.1 Extend the private request/result contract in `audit/decision.ts` and `audit/extension.ts` to carry an optional board-level question without a task ID. In `audit/decision.test.ts` verify no-finding and original-source-backed finding results, reject unexpected omission answers and unrecognized references, and retain item-only validation.
- [x] 2.2 Wire live completed-loop boundaries into the existing owner and inquiry slot in `audit/extension.ts`. Verify in `audit/extension.test.ts` that a fresh empty board is first checked at 10, a pending or active board is not, and a refill cancels the previous wait. Exercise restart after nine empty loops, aborted/open loops, disabled auditing and coincident overdue terminal work; the last case must produce one inquiry with both questions.
- [x] 2.3 Validate the empty period and evidence again before delivering an attributed, non-turn-triggering reminder to the main agent. Add integration cases for an outstanding verification step, an answered question, a late refill or superseding completion, and repeated evidence after reload. Assert the exact missing step is named only in the first case, no duplicate is delivered, and the omission result never changes the board.

## 3. Document and verify both review paths

- [x] 3.1 Update the README scheduling table and examples. Verify it distinguishes an empty board from a board with no rows, relative omission checks from absolute item checks, and a reminder from a TODO mutation.
- [x] 3.2 Run `npm test` and `openspec validate audit-empty-todo-board --strict` to verify the new scenarios and existing item-maintenance regressions together.
