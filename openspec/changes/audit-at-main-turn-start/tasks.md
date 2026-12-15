## 1. Establish the automatic boundary

- [ ] 1.1 Update `audit/extension.test.ts` to drive distinct main starts, completed tool batches, final replies and settlement. Observe automatic evaluations separately from private prompts. At a terminal checkpoint assert zero evaluations, zero deferred decisions and zero new prompts after the final completion. With a tool-driven next start assert one evaluation and one eligible prompt there.
- [ ] 1.2 Separate fact recording and immediate revocation in `audit/extension.ts` from automatic admission. Verify that turn end, clock/activity changes, child work, board updates, navigation, compaction, model selection, settlement and inquiry cleanup cannot evaluate, queue or dispatch an automatic check, even with a usable prefix.
- [ ] 1.3 Evaluate and reserve only at the owning ordinary `turn_start`. Remove end-time demand flags and dispatch timers. Verify that a start uses the closed prefix including the previous tool results, never counts itself and lets the main request proceed without waiting for review.

## 2. Preserve scheduling and authority

- [ ] 2.1 Use branch totals and handled-check baselines for startup, navigation, absolute loop/work checkpoints and continuous empty periods. In `audit/maintenance.test.ts` and the lifecycle harness verify resume at 467, starts observing 468 and 480, the 10/25/40 omission schedule, refill, and a child-only crossing of minute 40 without a main start.
- [ ] 2.2 Reconcile one current batch at a permitted start after missing checkpoints, a blocked prefix, an active job or backoff. Verify no early per-item checks, no parallel jobs, one initial prompt for 37 IDs, and no re-asking unchanged evidence on receipt or replay. Keep bounded retries inside the original job.
- [ ] 2.3 Preserve disabled mode, explicit `/todo-audit`, cancellation, input takeover and branch authority. Test input before prompt persistence, aborted tools reported as completed, a replaced anchor and branch selection. Verify no stale launch, write or delivery, and no automatic check from the command's cleanup.

## 3. Deliver reportable results

- [ ] 3.1 Change the filtered receipt in `settle()` to native steering with turn triggering. Replace non-wake expectations in `audit/extension.test.ts`. Verify a busy parent receives one insertion, an idle parent gets one ordinary request without user input, and neither gets another wake message. Cover automatic and manual reviews, mixed findings and omissions.
- [ ] 3.2 Verify KEEP-only, diagnostic-only, failed, revoked, empty and replayed results produce no wake. Exercise a receipt-driven next start and assert it cannot spend the same checkpoint or repeat the same omission. Verify a failed receipt does not retry committed writes.

## 4. Verify the complete change

- [ ] 4.1 Update `README.md` to distinguish completed counts from start-time checks and result-time delivery. Check its startup, time, branch, manual and empty-board examples against the lifecycle tests and remove obsolete no-wake guarantees.
- [ ] 4.2 Run `npm test`, `npx --no-install tsc --noEmit` and `openspec validate audit-at-main-turn-start --strict`. Confirm the replay suite passes and report evaluation, private-prompt and wake counts for the terminal and continuing traces.
