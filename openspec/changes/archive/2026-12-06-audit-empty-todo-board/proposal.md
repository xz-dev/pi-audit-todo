## Why

The auditor can correct existing TODOs, but it cannot notice unfinished work that the main agent never tracked. This happens both when a conversation starts without TODOs and when the agent finishes the last tracked item while another requested step remains.

## What Changes

- Check for untracked work only while the board has no `pending` or `in_progress` items. A new conversation and a board that just drained use the same rule.
- First check after 10 consecutive completed ordinary main loops of emptiness. While still empty, repeat every half of the normal loop checkpoint interval (currently 15 loops). Refilling the board stops this schedule; the next drain starts a fresh wait.
- When the conversation shows concrete unfinished work worth tracking, remind the main agent to add the missing TODO. Otherwise stay silent. The auditor does not create items or start a new main turn.
- Preserve the existing review of individual items, including overdue terminal revisions. Do not check for partial omissions on a nonempty board.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: Add a branch-relative empty-board check and an evidence-backed advisory without widening item write authority.

## Impact

Affects branch replay and scheduling in `audit/history.ts` and `audit/extension.ts`, private result validation in `audit/decision.ts`, audit tests and the README scheduling table. No new public command, configuration key, dependency or TODO tool operation.
