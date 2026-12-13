## 1. Separate notices from agent receipts

- [x] 1.1 Update the stale-only and mixed-review cases in `audit/extension.test.ts`. Run `npm test -- audit/extension.test.ts` and confirm the current behavior fails because skips reach the agent, including when #18 and #21 are the only results.
- [x] 1.2 Route stale task, group and dependency results to a guarded, grouped TUI notification in `audit/extension.ts`. Verify manual and automatic skip-only reviews send no message, and a mixed review reports the independent change once without skip lines, extra turns or duplicate writes.
- [x] 1.3 Route already-covered evidence, confirmed rejections, no-op updates and review checkpoint failures to the TUI. Verify routine notices are informational, a failed checkpoint warns even after all KEEP decisions, and a successful all-KEEP review stays silent.

## 2. Preserve agent feedback and replay

- [x] 2.1 Exercise genuine uncertainty, a required split and a write that may have persisted alongside operator notices. Verify one visible, non-triggering receipt retains the relevant findings or warning, excludes diagnostic text and preserves board state and review records on replay.
- [x] 2.2 Exercise a valid omission reminder with absent and throwing notification UIs. Verify no diagnostic falls back to context, the reminder still arrives once, and the same evidence after resume causes neither a duplicate reminder nor an extra write.

## 3. Document and verify

- [x] 3.1 Update `README.md` to distinguish transient notices, visible agent receipts and internal KEEP records. Check the skip-only and mixed examples against the capability scenarios.
- [x] 3.2 Run `npm test`, `npx --no-install tsc --noEmit`, `openspec validate tui-only-audit-notices --strict` and `git diff --check`; verify all pass.
