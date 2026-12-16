## Why

OpenSpec strict validation on CLI 1.14.1 and later rejects requirement prose longer than 500 characters. These requirements keep every original sentence and every existing scenario. Sentences that do not fit in the 500-character requirement body move, unchanged, into a continuation scenario. No behavior is added or removed. This change covers 2 requirements because the CLI rejects a change with more than 10 deltas.

## What Changes

- Shorten each listed requirement body to at most 500 characters by keeping its leading normative sentences.
- Move every remaining original sentence, unchanged, into a continuation scenario on that same requirement.
- Keep every existing scenario heading and its steps.

- `jev-todo-audit`: Maintenance replaces JEV entrypoints
- `todo-overlay`: Expand the TODO overlay by clicking the collapsed hint

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `jev-todo-audit`: Shorten the maintenance-entrypoint requirement body and keep the displaced sentences in a continuation scenario.
- `todo-overlay`: Shorten the collapsed-hint click requirement body and keep the displaced sentences in a continuation scenario.

## Impact

Specification wording only. No runtime behavior, configuration, command, or dependency change.
