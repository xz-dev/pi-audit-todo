## Why

A final assistant reply can launch a private TODO audit even when the main agent never takes another turn. Computing demand at the end and saving it for later would still leave multiple callbacks responsible for deciding what to run.

## What Changes

- Evaluate automatic checks and start eligible private audits only at a real ordinary main `turn_start`, including a tool-driven continuation. Use completed work and the current board, not the turn about to run.
- Keep completion, time, activity and board observations as facts. Do not compute eligibility, latch a request or dispatch from `turn_end`, deadlines, settlement, navigation, model changes or another audit's cleanup. Without another start there is no new automatic audit.
- Preserve the initial, periodic and empty-board schedules in completed-work units, item eligibility, batching, backoff and deduplication. Keep `/todo-audit` explicit and `/cancel-todo-audit` effective.
- **BREAKING**: A current agent-facing receipt now steers a busy agent or wakes an idle agent once. Keep accepted KEEP-only results internal and routine diagnostics in the TUI. Silence, stale results and failures do not wake the agent.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: Replace end-of-turn and asynchronous automatic decisions with start-only decisions. Allow one native continuation for a reportable receipt, including an evidenced omission.

## Impact

`audit/extension.ts` owns scheduling, cancellation, private inquiry admission and receipt delivery. Reuse `audit/history.ts` and `audit/activity.ts` for branch facts and work time. Update the lifecycle and replay tests and README. No new host hooks, configuration, storage format, dependency or coupling to Reflect or Continue is required.
