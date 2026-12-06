## Context

`replayAudit` already reconstructs completed ordinary main loops and the authoritative task snapshots on the selected branch. `CHECK_INTERVAL` schedules absolute checkpoints; `LOOP_LIMIT` sets individual item age. They happen to both be 30, but they serve different purposes. `collectTargets` returns item IDs and `claim` returns early when there are none. A terminal-only board can therefore have due item reviews but no unfinished work. See `proposal.md` for the two ways work goes untracked.

## Goals / Non-Goals

**Goals:** Make the same empty-period schedule replayable for new and existing conversations. Reuse the owned private inquiry and parent message delivery; keep omission evidence separate from item decisions.

**Non-goals:** No recurring check for missing siblings on a nonempty board, wall-clock fallback, new config knob, second reviewer or automatic TODO mutation from an omission finding.

## Decisions

1. **Measure consecutive emptiness, not time since the last TODO call.** Derive an empty-period start from settled board transitions on branch replay. The origin is loop 0 for a fresh empty branch. If a tool completes the last unfinished item during loop N, anchor at that loop's closure, not at the earlier snapshot inside the tool call: first due is N + 10. For changes between loops use the current completed count. Reads, no-ops and changes between terminal statuses do not restart an empty period. Any newly unfinished item invalidates its old period. Reuse the branch evidence rather than a process-local timer that restarts on attach.

2. **Use a relative loop deadline alongside the normal absolute checkpoint.** First offset is always 10. For repeats derive the spacing from `CHECK_INTERVAL`, not `LOOP_LIMIT` or a literal 15; round a fractional half up to the next whole loop. Anchor due boundaries to the start, not to when a delayed review returns. On resume reconstruct the position and wait for the next live boundary, rather than issuing catch-up calls. Attachment, manual checks and work timers alone cannot advance the empty-period counter. Keep normal item triggers and their eligibility unchanged.

3. **Include an optional board-level question in the same private inquiry.** Admit when an item question or a due empty-period question is present. Freeze the latter against its branch, empty period and original conversation prefix. If both kinds are due, ask once and validate each part against its own authority; do not invent item `#0` or treat an empty item array as an omission result. Coalesce pending empty deadlines while blocked. Use the existing owner, disable, cancellation, bounded retry and safe-fork rules instead of running a parallel scheduler.

4. **Return a finding, not an item operation.** The extra answer either reports no evidenced omission or names concrete outstanding work with original source references. Use the existing eligible evidence map; a prior extension reminder is not proof of new work. Before publication recheck ownership, user scope, the same empty period and whether newer evidence supersedes the finding. Deliver verified findings via the existing non-triggering parent steer, explicitly asking the main agent to track the missing step, not to perform it. Record the supporting references with the reminder on the branch so replay can suppress a duplicate finding on unchanged evidence. A valid no-finding answer produces no omission receipt or board write; independent item outcomes still use their usual path.

## Risks / Trade-offs

- **False reminders during discussion or after completion** → Require affirmative evidence that work remains outstanding and is worth tracking; lack of TODOs is not evidence. Silence is correct for optional ideas and answered questions.
- **A refill or newer completion races the child reply** → Recheck against the live branch before sending; a refill followed by another drain is a different period even if both snapshots look empty.
- **Extra private calls on long empty conversations** → Check only at the relative boundaries and share the existing in-flight slot. The trade-off is intentional: a nonempty but incomplete board stays outside this feature.

## Migration Plan

No board migration. Derive timing from the existing branch history and add reminder metadata only on new deliveries. On upgrade, do not replay deadlines already passed; on rollback, existing TODO snapshots and item reviews remain usable.
