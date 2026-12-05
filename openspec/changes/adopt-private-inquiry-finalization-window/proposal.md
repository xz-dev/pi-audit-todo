## Why

The Todo audit should turn its existing evidence into a decision before spending a retry or abandoning eligible maintenance.

## What Changes

- Adopt the shared finalization window after the four-call evidence allowance, without adding helpers or weakening result validation.
- Update the shared dependency pin, lockfile and applicable approval entry.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: define prompted, same-child result-only completion after evidence exhaustion.

## Impact

Private Todo audit execution and tests. Implements the Todo slice of `pi-extension-utils` change `add-private-inquiry-finalization-window`.
