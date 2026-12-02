## Context

`audit/extension.ts` uses `reset()` for both owner `session_start` and `session_tree`. It reconstructs the selected branch's history, loop checkpoint and work clock, then immediately requests a check. The owner `turn_end` path already settles active TODO identities and determines whether an absolute checkpoint was reached. See the [proposal](proposal.md) for the motivation and the [spec delta](specs/forked-todo-maintenance/spec.md) for the behavior contract.

## Goals / Non-Goals

**Goals:** Keep attachment initialization separate from the one-time startup trigger. Feed the initial and periodic triggers into the same settled-loop scheduling path.

**Non-Goals:** Do not redefine a completed loop, change persisted history or work accounting, or add a second dispatch path.

## Decisions

1. **Keep a one-time startup gate local to the owner attachment.** On `session_start`, restore the branch's state and arm the gate without requesting a startup check. Keep the gate separate from the scheduler's `pending` flag so normal human input or abortion can revoke queued work without losing the upcoming first-loop check. On shutdown discard the gate. For explicit `session_tree`, preserve the existing immediate check and do not re-arm a consumed startup gate; if still waiting, rebase it to the selected branch. A branch loop count of `1` cannot serve as the gate because a resumed branch can already have hundreds of loops.
2. **Consume the gate only on a newly completed ordinary owner loop.** Use the existing `turn_end` path and the replayed count, after active identities have been settled. Take the restored count as the attachment baseline; do not consume the gate on an aborted or failed turn, an open tool sequence, replay, or a participating child's turn. Pass a single check request to `opportunity()` if either the startup gate or the periodic checkpoint is due. Leave the existing deadline and manual entry points independent. An `agent_start` hook would fire too early, and a direct inquiry would bypass existing eligibility and safe-anchor checks.

## Risks / Trade-offs

- **A first turn is aborted or leaves tools open.** Keep the gate armed until a qualifying loop completes; add regression coverage for both paths.
- **A resumed branch is one loop short of an absolute checkpoint.** Exercise resume at 479 and assert one inquiry at 480. Verify that starting at 467 still leaves the next absolute checkpoint at 480.
- **The shared reset path changes explicit branch navigation or deadline behavior.** Retain the current `session_tree` and deadline behavior and test them independently of startup.
