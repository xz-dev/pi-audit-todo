# Tasks: thirty-loop-checkpoints

## 1. Constant change

- [x] 1.1 Change `CHECK_INTERVAL` from `10` to `30` in `audit/history.ts` and verify `audit/extension.ts` has no hard-coded cadence literal of its own (it must keep consuming only the shared constant, including for the post-failure loop backoff); verify with `grep -n "10" audit/extension.ts audit/history.ts` that no stray cadence ten survives and `npx tsc --noEmit` passes

## 2. Test updates

- [x] 2.1 Renumber checkpoint-cadence literals and expectations in `audit/extension.test.ts` (checkpoint arithmetic such as resume-at-467 expecting next checkpoint 480 instead of 470, activation cadence scenarios, backoff thresholds) to the thirty-loop cadence and verify `npx vitest run audit/extension.test.ts` passes
- [x] 2.2 Renumber cadence-dependent literals in `audit/maintenance.test.ts` and verify `npx vitest run audit/maintenance.test.ts` passes
- [x] 2.3 Check `audit/replay.test.ts` and the remaining test files (`todo.*.test.ts`, `config.test.ts`, `ship-manifest.test.ts`) for cadence-dependent expectations, renumber where the ten-loop checkpoint rhythm is encoded, and verify each touched file passes under `npx vitest run <file>`

## 3. Regression

- [x] 3.1 Run the full suite with `npm test` and verify all files pass green with the new cadence
