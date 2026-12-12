## 1. Reproduce separate dispatches before changing receipts

- [x] 1.1 Use the fake clock and runner in `audit/extension.test.ts` at 88 completed loops. Make #12 due during generation, five more due by the minute-90 checkpoint during the tool wait, and #16 and #13 due before minute 100. Verify the current code starts early, then require zero automatic starts until loop 89 closes and one initial prompt with all eight IDs and the tool result in scope. Replace the immediate-dispatch expectation for both `toolUse` and `stop` tool blocks.
- [x] 1.2 Cover #9 and #10 becoming due during generation, a failed attempt and retry, then #11 becoming due before loop 109 ends at minute 96. Require no inquiry at 109 without a trigger, then one for all three after the minute-100 check and loop 110 closure, or just #9 and #10 if #11 was edited. Use synthetic entries, not private session files.
- [x] 1.3 Pin cross-turn batching without a long wait: items first eligible at minutes 31, 33, 36 and 39 produce no per-item or per-turn calls and one initial request at minute 40 absent other triggers. Verify loop 90 at minute 35 can collect both time- and loop-eligible items sooner, and coincident loop/time checkpoints never duplicate a batch.

## 2. Coalesce automatic work before dispatch

- [x] 2.1 Replace per-item timer admission in `audit/extension.ts` with the next absolute 10-minute work checkpoint. Preserve the 30-loop grid and strict item ages in `audit/history.ts`. Test equality at 30, no trigger at 30 minutes plus 1 ms, the next time check at 40, child-only accrual, idle exclusion, resume at 36, and a clock crossing during rearm.
- [x] 2.2 Track the owner turn and gate automatic admission without stopping time accounting. Reconcile pending demand once at a successful ordinary turn end. Pass the three batching cases in section 1 and verify that checks blocked at minutes 40 and 50 drain together at 53 if then permitted.
- [x] 2.3 Exercise model selection, compaction, board notifications and a prior inquiry finishing during the turn. Verify no early drain, no changed in-flight prompt, no concurrent inquiry, and one combined dispatch when the boundary and existing blockers permit it.
- [x] 2.4 Preserve explicit checks, revocation, retry delays and reload behavior. Verify a retry wake-up neither shifts nor consumes a future work checkpoint, failed demand joins later arrivals, and no stale dispatch or stuck turn gate survives cancellation or settlement.

## 3. Retain accepted KEEP reasons without sending them

- [x] 3.1 Store an optional sanitized `keepReason` on accepted KEEP review rows in `audit/extension.ts` and `audit/history.ts`. In `audit/replay.test.ts` verify old and new rows restore the same age and evidence cutoffs, and optional reason text cannot authorize a review or serve as original evidence.
- [x] 3.2 Exclude accepted keeps from outgoing lines. Update tests that use message counts as completion signals to wait for review records or runner settlement instead. Assert one eight-item inquiry, eight recorded reasons, zero board edits and zero messages; retain the 37-item unsplit-prompt assertion and test manual KEEP silence too.
- [x] 3.3 Verify the mixed case commits #9's status and description once and sends one receipt for #9 only, with #10 and #11 recorded internally. Check `unverified`, stale skips, rejected writes, checkpoint failure and omission reminders remain reportable alongside keeps, without starting a main turn.

## 4. Document and verify the combined behavior

- [x] 4.1 Update `README.md` to distinguish the 10-minute and 30-loop collection grids from strict item eligibility, turn-end dispatch, child-only and manual checks, and internal KEEP records. Verify the timing table includes the minute-31 through minute-40 example.
- [x] 4.2 Run `npm test`, `./node_modules/.bin/tsc --noEmit`, `openspec validate coalesce-audits-at-turn-end --strict` and `git diff --check`. Confirm all three batching cases assert private request counts independently of visible messages.
