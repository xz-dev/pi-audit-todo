## Why

Eight TODOs produced seven private reviews during one long foreground turn because each item's work deadline could start a separate inquiry. To save input tokens, batch adjacent deadlines across turns before sending the model its context; hiding messages or delaying only until the current turn ends still allows one request per nearby deadline.

## What Changes

- **BREAKING**: Replace per-item time triggers with shared checkpoints at **10, 20, 30, … minutes of accrued ordinary work** alongside **30, 60, 90, … completed main loops**. Either checkpoint collects all eligible items. An item's periodic eligibility still requires **more than 30 minutes or more than 30 loops** since its own baseline. Becoming eligible does not trigger a request.
- **BREAKING**: If a check falls during generation or tool execution, accumulate demand until the next successful ordinary turn end. Reconcile once against the live board and send one unsplit question for all outstanding eligible IDs, including later arrivals. A turn end by itself is not a periodic check.
- Keep startup, manual and branch checks, empty-board omission timing, evidence guards, single-flight execution and retry limits. Child-only work advances the same clock. Blocked or failed checks accumulate items, not one request per missed checkpoint.
- **BREAKING**: Record accepted KEEP reasons on the branch instead of sending them to the main agent. Send no message for a successful all-KEEP batch. In mixed batches report only actual changes, uncertainty, skips, failures or an applicable omission reminder. Leave existing messages intact.
- Verify the reduction in private inquiries separately from the reduction in receipts, including staggered deadlines and a real status correction.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: Change when automatic reviews may start and where accepted KEEP reasons are recorded.

## Impact

The affected surfaces are the scheduler and receipt writer in `audit/extension.ts`, review history in `audit/history.ts`, audit regression tests and `README.md`. Automatic corrections can wait until the next shared checkpoint and, if blocked, the next permitted dispatch. No Pi core change, new dependency, configuration switch, TODO tool change or historical migration is required.
