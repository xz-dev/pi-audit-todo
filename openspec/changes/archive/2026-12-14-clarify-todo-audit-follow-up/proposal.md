## Why

A TODO audit can ask the main agent to add a missing task or check an uncertain write, then end with “Board bookkeeping only; this does not authorize or request additional work.” That footer contradicts the request and leaves the agent without a clear next step when it cannot verify active work.

## What Changes

- Replace the blanket disclaimer with one boundary per receipt: the audit grants no new authority. Request follow-up only within the user's existing instructions.
- Distinguish changes already applied from items needing attention. Ask the agent to check the persisted board before any retry of an uncertain write.
- For unverified items, ask the agent to establish the facts, continue authorized work that can proceed, record genuine pauses and separate active work from deferred work. Missing evidence alone does not establish a task's status.
- **BREAKING**: An omission reminder will ask the main agent both to add the missing TODO and to continue the work if still authorized and feasible. The current contract forbids the second request. The audit itself neither creates the TODO nor runs the work.
- Keep mixed results in one visible receipt. Do not request another turn, repeat applied operations or send operator-only diagnostics to the agent.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forked-todo-maintenance`: Give the main agent instructions specific to each outcome, including conditional continuation of untracked work.

## Impact

This affects new receipts in `audit/extension.ts`, regression coverage in `audit/extension.test.ts` and the explanation in `README.md`. Private review permissions, the decision format, guarded writes, scheduling, replay and deduplication stay unchanged. No new configuration, dependency or history migration is needed.
