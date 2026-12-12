## Context

`arm` in `audit/extension.ts` watches the next individual deadline. `opportunity` can immediately call `claim`, which asks `collectTargets` in `audit/history.ts` for everything due **at that instant**. An older closed prefix is usable during some open tool calls. Before a tool call is even recorded, replay can also show a closed prefix while the model is generating. Neither condition means the foreground turn has finished.

The observed sequence was `[12] [9] [10] [11] [17,20] [16] [13]`, all at completed-loop count 88. The first deadline preceded the tool call. #11 crossed its deadline while the #10 inquiry was in flight; #17 and #20 had the same deadline and were collected together. No component divided an eight-item question. Pi queued the independently produced messages until the turn ended. See `proposal.md` for the effect.

## Goals / Non-Goals

**Goals:** Reduce repeated model context by collecting adjacent expiries on a shared work-time grid, even across foreground turns. Use turn completion to release pending work, not to schedule it. Measure initial private inquiries, board changes, internal reviews and parent messages separately.

**Non-Goals:** No tool-name checks, time-based debounce, fixed batch size, changes to Pi's message queue, or waiting for an entire multi-turn agent run to settle. No new control over review cadence or evidence policy.

## Decisions

1. **Align collection, not item age.** Replace the per-item minimum in `arm` with the next positive multiple of 10 minutes on the branch's `WorkClock`. Compute it from the accumulated total, just as `nextCheckpoint` aligns loop checks to multiples of 30. Preserve `dueItems` and its strict `> 30 minutes OR > 30 loops` test. Do not round an item into eligibility early. Either grid can collect items due by either measure. For example, items becoming eligible at minutes 31, 33, 36 and 39 share a single minute-40 check unless another trigger intervenes. A rolling delay from the last item would drift or starve older items.

   Track the next work checkpoint separately from the existing retry wake-up. While work accrues, wake for the earlier of the two. Sample the clock and detect a crossed checkpoint before advancing the target, including on pause or rearm. A delayed callback spanning multiple checkpoints sets pending demand once and advances to the next future multiple. Pause while idle; on branch restoration derive the next multiple from replayed work, not wall time. At 36 minutes, four more minutes of ordinary work reach 40 even after a long pause. Overlapping main and child activity counts once, and child-only activity can reach a checkpoint without a main loop. Keep the existing retry backoff independent of both periodic grids.

2. **Separate checking from starting an inquiry.** Track the owning session's foreground turn from `turn_start`, before any activity notification can cause admission. Do not infer it from `hasOpenLoop` (misses generation) or `clock.busy` (also true during child-only work). A checkpoint sets the existing pending signal, not a queue of frozen prompts. Guard automatic admission in the shared `opportunity` path, not only the timer callback: model changes, board updates, compaction and an earlier inquiry's `finally` can all try to drain work.

3. **Release on the ordinary boundary, not on tool completion alone.** At the owner's successful `turn_end`, after tool results and settled activation accounting, combine pending work with any coincident startup, loop, work-time or omission checks. Reuse one `claim` against the latest authorized history. Include items newly due since a blocked checkpoint; discard obsolete revisions and suppressed questions. With no trigger or backlog, a turn end does not check items just because their age changed. If there is no usable prefix, model or free reservation, retain demand for the next permitted opportunity. A subsequent foreground turn again prevents an automatic start while it is open. Do not edit a submitted question to add arrivals or change its retry budget.

   In the eight-item example the minute-90 check falls inside the foreground turn. At loop 89's close just before minute 100, the single pending check also picks up #16 and #13. In the mixed example loop 109 ends between checkpoints; the minute-100 check in the next turn supplies the trigger for one inquiry at loop 110.

4. **Keep the boundary local to the owner.** A failed attempt followed by recovery is not a completed loop; keep automatic work pending across the retry. Clear transient turn state on final settlement so a missing successful boundary cannot block future child-only work. Abort, cancellation, input, clear, owner loss and branch reset retain their existing authority and delay rules; cancellation must not reopen automatic dispatch inside a still-running turn. Keep explicit `/todo-audit` and branch selection distinct from automatic opportunities. They may check immediately under the existing safety guards, not bypass an in-flight inquiry or cooldown. On reload rely on branch history and the existing first-loop check, not a persisted queue of previous turns.

5. **Separate KEEP history from outgoing lines.** In `settle`, after live revision, dependency and evidence checks, attach the validated, sanitized reason to the accepted KEEP's existing `pi-audit-todo:review` row as optional `keepReason`. Keep the accepted revision, age, evidence cutoff and group coverage logic intact. Do not attach the field to changes or rejected keeps. Replay tolerates missing or malformed optional text without changing review authority. These custom entries are metadata, not original evidence or parent messages.

   Build outgoing lines from non-KEEP outcomes, including stale skips, downgraded `unverified` decisions, persistence failures and applicable omissions. Use the existing nonempty-lines condition after recording reviews and checking omissions. `display: false` would still inject a message into model context; filtering whole batches would lose real changes. Keep progress and terminal warnings independent of receipt publication.

## Risks / Trade-offs

- A time-eligible item can wait up to 10 more minutes of ordinary work for collection, plus any dispatch blockers → a loop checkpoint or explicit check can collect it sooner. Once pending, drain at the first safe opportunity rather than waiting for another checkpoint.
- Re-entrant callbacks can drain demand early or twice → exercise a previous inquiry settling during a turn, coincident checkpoints and activity notifications with the existing fake clock and deferred runner.
- A quiet result could hide lost bookkeeping → assert the persisted review rows and replayed baselines, and surface checkpoint failures even in all-KEEP batches.
- Reasons add session metadata → retain only the validated bounded reason, never a private transcript or a second copy in a message.

## Migration Plan

Ship scheduler, optional review field, tests and README together. Do not rewrite earlier entries. Older builds can ignore `keepReason` and still use the original baseline fields. Reverting restores earlier dispatch and publication behavior for future reviews; neither upgrade nor rollback reissues historical receipts.
