## Why

OpenSpec strict validation on CLI 1.14.1 and later rejects requirement prose longer than 500 characters. These requirements keep every original sentence and every existing scenario. Sentences that do not fit in the 500-character requirement body move, unchanged, into a continuation scenario. No behavior is added or removed. This change covers 9 requirements because the CLI rejects a change with more than 10 deltas.

## What Changes

- Shorten each listed requirement body to at most 500 characters by keeping its leading normative sentences.
- Move every remaining original sentence, unchanged, into a continuation scenario on that same requirement.
- Keep every existing scenario heading and its steps.

- `forked-todo-maintenance`: Review every due item or account for keeping it
- `forked-todo-maintenance`: Accumulate ordinary working time without self-triggering
- `forked-todo-maintenance`: Default guidance distinguishes active work from unfinished work
- `forked-todo-maintenance`: Retry a failed private audit without repeating its trigger
- `forked-todo-maintenance`: Correct invalid terminal answers in the same audit child
- `forked-todo-maintenance`: Suppress unchanged unverified questions, not new evidence
- `forked-todo-maintenance`: Finish retries before parent writeback or final failure reporting
- `forked-todo-maintenance`: Show live progress for the owned private audit
- `forked-todo-maintenance`: Classify and bound the terminal audit warning

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: Shorten nine requirement bodies to at most 500 characters and keep the displaced sentences in continuation scenarios.

## Impact

Specification wording only. No runtime behavior, configuration, command, or dependency change.
