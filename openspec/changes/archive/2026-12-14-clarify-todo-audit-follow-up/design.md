## Context

`settle` in `audit/extension.ts` knows what the parent actually wrote, which findings remain unresolved and which reminders survived the freshness checks. The heading describes the review's scope, not those outcomes. A single `maintenance and parallel work` receipt can include a successful correction, a missing fact and an uncertain write. See `proposal.md` for why a single instruction for the whole batch fails.

## Goals / Non-Goals

**Goals:** Make each next step unambiguous, including when the same instruction applies to several IDs. Distinguish a request to continue previously authorized work from a grant of authority.

**Non-Goals:** Do not change the private reviewer prompt in `audit/decision.ts`, its decision schema, the default `todo` guidance, write guards or scheduling. The reviewer's bookkeeping-only restriction remains correct. The main agent decides how to act under the user's current instructions.

## Decisions

### Select guidance at the existing outcome branches

Keep the scope heading and factual lines in their current order. Label successful changes as applied. Collect IDs for shared guidance only when adding reportable lines, after stale and no-change checks. Append each applicable instruction once, naming its targets. Do not derive actions from the heading or from the entire list of reviewed IDs: both include items that can be silent or already settled.

`unverified` covers missing evidence and a need to split work. Preserve the reason, including both portions of a proposed split. Ask the agent to check the facts for every unverified item. Use the checked board status to target continuation and conditional split guidance to active items. For other statuses, request verification without suggesting activation. This avoids guessing from free text in different languages or adding a new decision kind. An uncertain write is a separate outcome, even though its message also contains “unverified”.

Example of one mixed receipt:

```text
TODO audit · maintenance and parallel work
Applied: #9 in_progress → pending; dependencies: #4. Waiting for the fixture.
#42 unverified: No current report confirms the compatibility check.
#43 unverified: No independent activity confirms the link review.
#44 write unverified: The board may already contain the update.

For #42 and #43, verify actual progress before correcting the board.
Continue authorized work that can proceed. Keep only active work in_progress.
Mark paused work pending. Record its prerequisite or resumption condition.
If only part can proceed, track the deferred part separately.

For #44, check the persisted board. Retry only if the change is missing and still valid.

This audit grants no new authority. Stay within the user's existing instructions.
```

An applied-only receipt needs the factual lines and authority boundary, not an action block. A non-active finding can say `For #5, verify the missing fact before changing the board.`

### Ask for both tracking and conditional continuation

Use the existing validated omission description and the same freshness and duplicate checks. A reminder that asks only for a TODO can leave the user-requested step unfinished. An unconditional command could override a pause or start work twice. Give the main agent both the next step and the condition:

```text
Untracked work: Verify the CLI.
Add the missing TODO. Continue if the work is still authorized and can proceed.
If blocked, track it as pending with its prerequisite or resumption condition.
```

Include this block only for a reportable omission, even when the review also covers terminal items. Use the same single authority boundary as in the mixed example.

### Keep delivery separate from execution

Retain one visible `pi-audit-todo` message with `deliverAs: "steer"` and `triggerTurn: false`. Keep the existing key and `omissionSources`. Do not start a turn to enforce the request. Do not emit a heading, guidance or footer without an agent-facing outcome. KEEP reasons stay internal and transient diagnostics stay in the TUI.

## Risks / Trade-offs

- A missing report can look like a stopped task. → Ask for verification first. Do not infer a status change or demand parallel execution.
- A long batch can obscure which items need action. → Share instructions by outcome and list only the affected IDs. Check mixed receipts at the actual delivery boundary.
- The agent may receive a reminder after circumstances change. → Keep the existing freshness checks and condition continuation on current instructions and feasibility.

## Migration Plan

Apply the wording only to newly published receipts. Do not rewrite or resend historical messages. Reverting the formatting change restores the previous wording for future receipts without changing stored decisions or the board.
