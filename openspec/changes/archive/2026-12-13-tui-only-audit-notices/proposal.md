## Why

When a review skips #18 and #21 because the board has newer information, the main agent still receives a heading, two skip notices and a disclaimer. The operator can use that explanation, but the agent has no change to account for or decision to make.

## What Changes

- **BREAKING**: Show stale board or dependency skips, evidence already covered by a newer review, confirmed no-change outcomes and review checkpoint failures only in the TUI. Do not send even a hidden receipt for a batch containing only these notices.
- In a mixed batch, show the notices separately and send at most one visible agent receipt for actual board changes, substantive unverified findings (including work needing a split), uncertain writes and applicable missing-TODO reminders.
- Apply the same routing to automatic and manual reviews. Keep accepted KEEP reasons internal. Preserve existing history, board guards, scheduling, retries and deduplication.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: Separate operator-only diagnostics from the outcomes sent to the main agent after a review.

## Impact

The change affects receipt delivery in `audit/extension.ts`, its regression cases in `audit/extension.test.ts` and the notification contract in `README.md`. Operators without an available UI will not receive transient diagnostics in model context as a fallback. No new configuration, dependency, Pi core change or history migration is required.
