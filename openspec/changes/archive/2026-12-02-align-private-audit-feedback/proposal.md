## Why

TODO audit currently emits repeated warnings whose answer counter restarts for each child. A generic tool-batch rejection reaches both the operator and the reviewing model, but tells neither which rule was violated. TODO, Reflect, Continue, and Ask need the same private-review feedback mechanics without sharing their business decisions or tool permissions.

## What Changes

- Give TODO audit a single live, Reflect-style progress row. Distinguish whole child attempts from answer corrections and show only one warning on terminal inquiry failure, with a bounded last-error preview and truthful final-child session evidence.
- Replace generic rejection feedback, when the cause is known, with a specific reason and an actionable correction. Keep tool admission, response validation, and retry limits intact.
- Adopt shared private-review lifecycle, diagnostic, correction-prompt, and progress-formatting primitives from the existing `pi-extension-utils` package. Extend the existing private inquiry implementation instead of creating another state machine or another plugin.
- Plan adoption by all four consumers. Keep TODO board authority, watchdog continuation and reflection policy, and Ask's verified-question publication gate in their owning plugins. Preserve their different tools, result transports, retry limits, and privacy rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: Show live audit progress in place of per-correction warnings; distinguish failure classes and show actionable correction feedback and only final-child diagnostic evidence.

## Impact

- This repo-local change owns TODO's integration, dependency update, and behavior tests. It is the first consumer leg of [`pi-extension-utils:share-private-inquiry-feedback`](https://github.com/xz-dev/pi-extension-utils/blob/main/openspec/changes/archive/2026-12-02-share-private-inquiry-feedback/proposal.md), which supplies the shared artifact and coordinates the four adapters in the same implementation session. This change alone does not authorize edits in other repositories.
- TODO's existing commands, board overlay, scheduler, apply guards, accepted receipts, and cooldown stay unchanged. No public review tool, new configuration, or requirement to co-install a watchdog is introduced.
