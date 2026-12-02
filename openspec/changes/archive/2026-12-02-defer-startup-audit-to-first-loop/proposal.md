## Why

Opening or resuming a session can start a private TODO review before the main agent has done any work since attachment. Delay the initial check until the first ordinary main loop completes so opening a session alone does not trigger it.

## What Changes

- Replace the automatic startup/resume “0” check with a one-time check after the first ordinary main loop completed after attachment. Do not count historical loops or an aborted first attempt toward this trigger.
- Preserve the branch's accumulated loop count and absolute 30-loop checkpoints. If the first new loop is also a periodic checkpoint, use one check for both triggers.
- Leave explicit branch navigation, `/todo-audit`, ordinary-work deadlines, and audit eligibility and dispatch guards unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: Move the initial automatic check from owner attachment to the first new completed ordinary main loop.

## Impact

- `audit/extension.ts`: Separate owner attachment from the initial check and reuse the existing `turn_end` scheduling path.
- `audit/extension.test.ts`: Cover the actual session-start path, resuming with historical work, and overlap with an absolute checkpoint.
- `README.md`: Document the new trigger and align the checkpoint examples with the existing 30-loop cadence.
- No new commands, settings, dependencies, or persisted data formats.
