## 1. Branch history and eligibility

- [x] 1.1 Extend `audit/history.ts` with branch-local replay of outstanding concurrency demand and unverified observations, separate from accepted `REVIEW_ENTRY` baselines. Verify in `audit/replay.test.ts` that legacy/malformed entries, clear-and-reuse of an ID and a sibling branch cannot invent acceptance or suppress a new revision.
- [x] 1.2 Implement absolute checkpoint selection and deduplicated target selection from current due revisions plus the surviving active group. Update `audit/maintenance.test.ts` to demonstrate 18/19/20 folding, inclusive two-active membership, replaced/transient IDs, overlap of both reasons, and strictly-over-30 eligibility rather than shortening item age to ten loops.

## 2. One inquiry for the accumulated set

- [x] 2.1 Wire startup/resume, loop checkpoints, ordinary-work expiry and `/todo-audit` to the same collector. Use `audit/extension.test.ts` to verify a no-op fresh start, an immediately due resume at 467, next ordinary checkpoint at 470, and a first working-time expiry while still at 467; idle/private time must not dispatch.
- [x] 2.2 Replace per-activation enqueue, 16-item slicing and concurrent logical jobs in `audit/extension.ts` with one pending set and one claimed inquiry. Hold a fake parent prefix open at 10 and 20, release it at 27 and assert the private runner receives `{2,3,4}` exactly once. Repeat with 37 distinct eligible IDs and assert one complete initial prompt/one receipt, not just a visually collapsed result.
- [x] 2.3 Freeze the selected batch at dispatch and accumulate arrivals independently. With a deferred runner, verify that valid completion for A/B drains C/D together, and exhaustion plus backoff instead asks A/B/C/D together. Assert no overlapping runner calls, no subset retry queues, no timer spin during backoff and unchanged bounded recovery inside the first inquiry.
- [x] 2.4 Reconcile when a prefix becomes usable or authority changes. Exercise manual cancellation, new human input, branch switch, board clear, compaction and shutdown with pending and in-flight demand. Assert no stale publication, unauthorized retry, lost still-eligible item on resume or new model call in a disabled session.

## 3. Observation, writeback and correction

- [x] 3.1 Compare unverified observations with their frozen original-evidence frontiers before dispatch. Reproduce the #31 wait using a fake work clock: multiple minutes, manual checks, ordinary checkpoints, tool-only waits and reload yield no repeat call or receipt. Verify that independently due #39 can proceed and new original progress for #31, including evidence arriving in flight, reopens consideration without granting KEEP automatically.
- [x] 3.2 Adapt prompt and settlement to mixed periodic/concurrency targets. Return one item decision per ID and one combined receipt; test a changed active group, stale dependencies, a supported independent update and an unverified sibling. Verify actual parent state, single accepted write/receipt, no repeated operation after receipt failure and `triggerTurn: false`.
- [x] 3.3 Return actionable, bounded validation diagnostics from `audit/decision.ts` and route them to the private correction and human warning. Test a bad `#31.sources` reference, missing #39, a repeated ID and unsafe/oversized input; preserve active KEEP fallback, authorization checks, existing correction limits and the retained-session final-failure diagnostic.

## 4. Documentation and integration verification

- [x] 4.1 Update `packages/rpiv-todo/README.md` and `docs/programming-thinking/todo-review.idea.lean` to match the approved scheduler. Document initial/absolute checks versus independent work deadlines and frozen retries versus re-admission. Extend the process model with coalescing and unverified suppression invariants; run `lean docs/programming-thinking/todo-review.idea.lean` and check the model examples against the delta scenarios.
- [x] 4.2 Run `npm test -- packages/rpiv-todo` and `openspec validate coalesce-todo-audit-checkpoints --strict`. Record the observed private-call counts, exact target sets and receipt counts for the 37-item, failed-batch and #31 long-wait regressions. Verify that manual commands and the standalone board still pass without modifying other watchdogs.

### Observed runner behavior

Verified with `npm test -- packages/rpiv-todo` using the injected private runtime and branch clock in `audit/extension.test.ts`. Counts below are logical inquiries unless explicitly described as child prompts; no live provider is required.

| Scenario | Target IDs in dispatch order | Parent receipts |
| --- | --- | --- |
| Checks at 10 and 20; material prefix first safe at 27 | `{2,3,4}` once at 27 | 1 |
| 37 due at once | `{1,…,37}` in one child and one initial prompt | 1, accounting for all 37 IDs |
| Arrivals during cooldown; combined admission fails again | `{1,2}` → `{1,2,3,4}` → `{1,2,3,4}`; each failed admission exhausts 3 × 3 answers; no newcomer-only call | 0, 0, then 1 |
| #31 unchanged through waits, checks and resume; #39 independently due; new observations follow | `{31}`; **zero** additional calls during the unchanged wait; then `{39}`, `{31}`, `{31}` as fresh observations arrive | 1 initially, 0 during the wait, then 3 (the last accepts the fresh KEEP) |
