## Context

`audit/extension.ts` currently closes the foreground gate at `turn_start`. It computes startup, loop and omission checks at `turn_end`. `opportunity()` also examines the work clock and can claim a job from a timer, an activity update, `agent_settled`, a board update or a previous job's `finally`. `pending` and `pendingOmission` bridge these events. In contrast, `settle()` already selects one reportable receipt but explicitly disables turn triggering.

## Goals / Non-Goals

**Goals:** Give the automatic decision one owner and one point in time. Keep the last complete board and work totals available for the next real main turn. Make result delivery independent of how long the parent kept working.

**Non-Goals:** No new scheduling service, persisted request queue, per-item timers, host patch, change to review prompts, or change to the set of reportable outcomes. Manual command admission and bounded retries inside an admitted inquiry remain separate.

## Decisions

### 1. Separate accounting from deciding

Keep the existing branch replay, completed tool-batch accounting, settled active identities and `WorkClock`. A completion can record facts and an abort can revoke authority. Neither computes startup, checkpoint, item, concurrency or omission eligibility. A clock tick can persist time or refresh progress, but cannot request work. Remove automatic deadline dispatch and the shared callback path that can call `claim` from outside a main start. Keep cancellation and stale-job checks live even when no new audit is allowed.

At the owning ordinary `turn_start`, sample the current branch, settled board and accrued work. Use the last closed replayable prefix, not an unfinished batch. Check ownership, enabled state, scope, backoff, model and the single in-flight slot. Decide and reserve at that start before returning to the parent; run the existing private inquiry asynchronously. Do not await its answer. `agent_start` or a user input hook would miss tool-driven turns. Merely moving `claim` would leave stale precomputed decisions behind.

### 2. Compare work totals, not queued decisions

Use the existing branch-local progress baselines as cursors for checks actually handled. On attachment, record the current totals, not historical requests. At a start compare completed loops and accrued time with those baselines. Detect crossed absolute 30-loop and 10-minute boundaries, the first completed loop since attachment and the current empty period's 10/25/40/... schedule. Do not count the starting turn. A board that drained at 42 first qualifies at a start observing 52 completed loops. An omission-only check cannot advance item maintenance early.

Consume coincident opportunities once, even when a completed check finds nothing. If the owner cannot check or claim yet, do not advance past unexamined work. At a later start derive the current union from the live board, not from a cached set of IDs or a pending boolean. Record only actual review outcomes and failure/cancellation baselines. After exhausted retries, compare the existing backoff against current totals at a later start; a deadline or child cleanup never launches a replacement. Continue using per-revision observations and empty-period identity to reject duplicates.

Branch navigation rebinds accounting; the selected board is first considered at a main start, not in `session_tree`. Never carry a check from a discarded scope. Preserve input and abort revocation, including the case where an assistant completed but its tool was aborted. Pi can emit `turn_start` before the prompt's message events: do not claim on the old user's authority when an input has invalidated that source. Never wait for `message_start` to fire a delayed audit.

### 3. Deliver one existing receipt through Pi

Keep the final authority, freshness, writeback and omission checks. For a nonempty agent-facing receipt use the existing `pi.sendMessage` with `deliverAs: "steer"` and `triggerTurn: true`. Pi handles the busy/idle choice at delivery. Do not send a second wake message or replay a receipt on resume. `triggerTurn: false` only appends a message; a separate idle check and wake could race with ordinary work. The delivery is not new user input or evidence. A resulting native turn cannot spend the same checkpoint twice.

## Risks / Trade-offs

- [No next turn] → An otherwise eligible final checkpoint can go unreviewed. This is intentional; `/todo-audit` remains available.
- [A late result now costs a main request] → Trigger only for the filtered receipt. Assert one delivery per job and zero for KEEP-only, diagnostic-only, stale, failed or duplicate results.
- [Moving checks loses work or replays old checks] → Exercise blocked starts, timer jumps, branch resets, new input, compaction, backoff and mixed batches with a fake clock. Count eligibility evaluations separately from actual private prompts.

## Migration Plan

Deploy the scheduler and delivery changes together. Reuse existing branch entries; do not replay historical receipts. Roll back by restoring the previous extension version and reloading. Already submitted native messages are not retractable.
