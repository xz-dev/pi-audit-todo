## Why

A long foreground wait produced 15 `unverified` receipts for the same TODO in one delivery burst; 14 carried the same maintenance key. Per-activation reviews, 16-item slices and time-based retries of an unchanged question spend model calls without giving the operator new information.

## What Changes

- **BREAKING** (automatic scheduling, not the TODO tool API): replace one review per activation with a startup/resume check and ordinary main-branch checkpoints at 10, 20, 30, … . An item still ages independently; a first crossing of the existing ordinary-work time limit can trigger a combined review between checkpoints.
- Accumulate *items*, not missed invocations. When it is safe to dispatch, ask one private inquiry for all still-applicable items, once per ID. Do not split large sets, replay missed checkpoints, or start another inquiry while one is running.
- Keep each admitted inquiry's evidence and correction budget frozen. After terminal failure, retain unresolved work and combine it with later arrivals at the next permitted admission. After a valid answer, send at most one board receipt for the batch.
- Remember an `unverified` observation separately from an accepted review. Without a changed question or new candidate evidence, do not spend another inquiry or send another receipt, including on resume. Make validation corrections identify the failing item/field when known.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: checkpoint scheduling, accumulated single-batch dispatch, replayable suppression of unchanged unverified items, and actionable correction feedback.

## Impact

The affected surface is the TODO audit scheduler, branch-history replay, result validation and receipts in `packages/rpiv-todo/audit/`, its tests, the package README and the TODO review process model. Existing manual commands, disable/cancel controls, authority checks, original-evidence rules and independent watchdogs stay in place. No new external service or dependency is proposed.
