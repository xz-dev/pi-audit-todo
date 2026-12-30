# pi-audit-todo

A persistent TODO board for [Pi](https://github.com/earendil-works/pi), with private background reviews that keep the board up to date without restarting the main agent. It combines the `rpiv-todo` tool, `/todos` command, and live panel with audited writeback. It does **not** use or install JEV. Private reviews use the main session’s selected model and can incur inference cost.

## Install

Tested with Pi **1.5.2** and **1.6.0**, including the `1.6.0-xz.437.1` build. Install the package and restart Pi:

```sh
pi install git:github.com/xz-dev/pi-audit-todo
```

This plugin **replaces** `rpiv-todo`; disable or remove the old TODO extension and `pi-jev-todo-audit` before loading it. Do not load two providers of `todo` or `/todos`. Existing TODO snapshots replay under the same keys; old JEV opinions do not count as reviews. You can keep Continue Watchdog, Reflect Watchdog, or JEV installed independently for other uses. The new package does not modify their settings, commands, or lifecycle.

## What runs in the background

A **check** collects eligible work; it does not necessarily start a private review.

| Check | When it runs |
| --- | --- |
| Initial (first new loop) | At the first main start that observes an ordinary loop completed after startup or resume. Opening the session, idle time, or an aborted or failed first loop only records that fact. |
| Ordinary loop | At a main start that observes **30, 60, 90, …** completed ordinary loops. Resuming at loop 467 checks at the start observing 468, then at the start observing 480. Missed checkpoints are not replayed. If the first new loop is itself a checkpoint, both triggers produce one check. |
| Empty-board omissions | At a main start that observes **10** completed ordinary loops with no `pending` or `in_progress` items, then every **half of the ordinary loop interval** (currently 15 loops) while the board stays empty. |
| Explicit branch navigation | Rebinds accounting to the selected branch and does not check. The next main start can consider that branch. |
| Working time | At a main start that observes **10, 20, 30, … minutes** of accrued ordinary work, including work recorded while only a participating child was busy. Resuming at minute 36 leaves the next time check at the start that observes minute 40. |
| `/todo-audit` | Checks immediately when the closed prefix can be reviewed, using the same eligibility rules. A blocked check is not retained; run the command again after the turn closes. It does not make an omission check due early. |

An empty board can still contain `completed` or `deleted` rows. A new conversation that stays empty checks for omissions at starts observing loops **10, 25, 40, …**. If the last unfinished item clears at loop 42, the next eligible starts observe 52 and 67. Adding a `pending` or `in_progress` item stops this schedule; the next drain starts a fresh 10-loop wait. Reopening the same branch neither resets the wait nor replays missed checks. A concrete, evidence-backed omission prompts the main agent to add the missing TODO and continue the work if it is still authorized and can proceed. The auditor itself does not add the task or execute it. No finding means no omission message and no wake. Partial omissions on a nonempty board are not checked.

Each item ages independently from its last real change or a newer accepted review. It becomes due **strictly after 30 ordinary main loops or 30 minutes of ordinary work**. An item with a loop-0 baseline is not due by loop age at 30 and becomes eligible at 31. Pending tasks are included; an unchanged completed or deleted revision is reviewed once if accepted. `todo list` and no-op writes do not refresh age.

**The 10-minute interval is a check schedule, not an item deadline.** Either checkpoint collects all eligible items, regardless of which limit they passed. If four items become eligible at minutes **31, 33, 36 and 39**, the minute-40 check batches all four into one request unless another check intervenes. If loop 90 ends at minute 35, the scheduler can wait for minute 40 to include the last two. Coincident checks do not duplicate requests.

**Nearby checkpoints share a batch.** When one ordinary checkpoint is reached and the other is at most 15 loops or 5 work minutes ahead, the scheduler waits only if the later checkpoint would add another eligible ID. It rechecks the live board at each main start, never reviews an item early, and stops waiting at 15 loops or 5 work minutes past the first checkpoint (measured on the clock that crossed first). Initial checks, manual checks, due omissions and retries of unexamined work bypass this wait.

Working time is not wall-clock age. It runs while the main session or a participating ordinary child is working, counts overlap once, and pauses when everyone is idle. Private audit work and offline time do not count. Child processes must load the plugin in the same inherited activity domain to be observed; unrelated and unobservable sessions are not counted. Child loop counts never replace the main loop count.

New activations accumulate until a check. If a new activation still belongs to a group of **at least two** `in_progress` tasks, the check considers the current group as a whole. Two is a review threshold, not a maximum; transient activations and a restored, unchanged group do not trigger reviews by themselves.

Completed loops, accrued work, activity and board edits are facts. Automatic judgment happens only at a real ordinary main `turn_start`, including the next start after tools, and it uses the closed prefix rather than the turn about to run. Turn end, settlement, timers, model changes, compaction, navigation, child activity and another audit's cleanup do not evaluate, queue or dispatch a check. A final reply that closes a checkpoint sends nothing when main does not start again. `/todo-audit` can still check immediately when the prefix is closed.

With a usable closed prefix, an available model and a live owner, the scheduler combines outstanding group and periodic work into **one unsplit private inquiry**, once per ID, plus an omission question if due. It does not replay missed checkpoints. Only one inquiry can run at a time; later arrivals join the next permitted batch.

The reviewer reads the parent's effective session context in a private fork. It can make bounded read-only evidence lookups and submit a structured result, but cannot execute the work or write the parent board directly. The parent rechecks the branch, user authority, board generation, and target and dependency revisions before applying each outcome. A changed active group can invalidate a concurrency-dependent decision without invalidating an independent periodic decision.

An inquiry freezes its parent prefix, targets and eligible original evidence at dispatch. A text-only reply, wrong tool or invalid result is corrected in the same child, with up to three answers per child. When known, a validation correction identifies the rejected item or field. If the whole attempt fails, the audit can retry the same frozen question from its original snapshot, at most twice. All attempts share four read-only evidence calls; submitting the result does not consume that budget. Native provider retries are separate.

A fork size limit is different from a transient failure. The audit reports it once and pauses automatic retries while this attachment's branch still contains the failed anchor. Use `/todo-audit` to retry explicitly, or select a branch without that prefix. A valid decision clears the pause. Existing private JSONL files are not deleted.

For other failures, after bounded recovery is exhausted before a decision is handed off, the audit reports the last error and the final child's verified session path when available. It retains unresolved work and adds any newcomers to the same backlog. After **30 more ordinary main loops or 60 more seconds of ordinary work**, the next permitted dispatch asks one reconciled question for the combined set, rather than retrying an old snapshot or dispatching newcomers separately. Cancellation stops retries, and a failed attempt never writes the board.

## Who sees audit results?

Automatic reviews and `/todo-audit` use the same rules:

- **TUI only:** One transient notice groups stale results, evidence already covered by a newer review, and rejected or ineffective operations that changed nothing. A failed review checkpoint makes it a warning. If the TUI is unavailable, these details still stay out of model context.
- **Main agent and operator:** One visible receipt groups instructions by outcome when there are changes, unverified findings or an evidenced omission to report. It steers a busy agent or wakes an idle agent once, asks for follow-up only within the user's existing instructions, and grants no new authority. A pure KEEP, a TUI-only diagnostic, a stale result or a failure does not wake the agent. The receipt-driven start does not spend that checkpoint again.
- **Internal only:** Accepted KEEP reasons stay in the branch's review records. A successful all-KEEP review without a missing TODO stays silent.

**Mixed review:** If the audit moves #9 to `pending`, cannot verify activity on #10 and loses confirmation of a write to #11, the receipt labels #9 as **applied**. It asks the agent to verify progress on #10 and continue authorized work where possible. For #11, the agent should check the persisted board and retry only if the change is missing and still valid. If the audit keeps #12 and skips stale #13, neither appears in the receipt. Only the TUI explains the skip.

**Missing TODO:** If you requested a fix and verification but only the fix was tracked and completed, the reminder asks the agent to add the verification TODO and run the check if still authorized and feasible. If a test fixture is missing, the agent should record the task as `pending` and name the fixture it needs.

## How the audit chooses the next action

Before keeping an item unchanged, the reviewer compares it with the latest user request, related tasks and later work. When a guarded correction cannot resolve a finding, the reviewer asks **one question per item**, in this order:

| Question | When to ask | What the main agent should do |
| --- | --- | --- |
| What remains? (`scope`) | Requirements changed, another task covered some or all of the work, or one item mixes active and deferred work. | Reconcile the remaining scope. Update or split it. Delete only if obsolete and explicitly authorized. |
| Does the result meet the goal? (`result`) | An output lacks acceptance evidence, or a later result contradicts completion. | Check the acceptance criteria. Preserve unfinished work without repeating verified steps. |
| Is it still blocked? (`blocker`) | A dependency, approval or resumption condition may be outdated or incorrect. | Check that condition. Record the actual prerequisite or correct the stale dependency. |
| When should work start or resume? (`timing`) | Pending work missed its planned start, or work repeatedly shifted elsewhere even without a milestone. | Check priorities and prerequisites. Decide whether to start now or identify the next checkpoint or blocker. |

For example, if #18 supplied the maintenance notes from #12, check which release checks still belong to #12 before revisiting its timing. If client acceptance was due after a successful build but work moved to documentation, revisit its timing. An accurate wait for a fixture or a planned later turn stays silent.

These are follow-ups on `unverified` findings, not new task states or permission to act. A specific follow-up requires a relevant original message after task creation. Age, task order and missing records alone do not prove neglect. If activity is unclear, check the current job or output before restarting anything. Otherwise check the specific missing fact. The receipt groups items that need the same action.

## Active, paused, and unverified tasks

- **Keep `in_progress`** while someone is actually working on the item. Debugging a failing test or observing an ongoing test run counts; waiting for a fixture without doing more work does not.
- **Move paused work to `pending`.** Record an existing prerequisite in `blockedBy`, or put the external resumption condition in the task description. Do not mark paused work complete.
- **Split mixed work in the main agent.** If parser work continues but its integration must wait, keep only the parser work `in_progress` and track integration as a separate `pending` item. The private reviewer can report that a split is needed, but cannot create tasks.

For both periodic and parallel reviews, keeping an active task requires a fresh original report of work on that item. The same report cannot renew it twice; a later report on the same long-running job can. When a pause is supported by evidence, the reviewer can propose a guarded correction. When evidence is missing, the receipt says **unverified**: the status, accepted review time and accepted evidence cutoff all stay unchanged. `unverified` is a review outcome, not a TODO status or a failed inquiry.

The owner remembers the unverified question on that branch. Later checks, including manual checks and resume, do not ask or report it again if the item revision, relevant dependencies, applicable active group and eligible original evidence are unchanged. Elapsed time, tool-only activity and the audit's own receipts do not reopen it. A relevant revision or scope change, or new candidate original evidence (including evidence that arrived during the previous inquiry), can reopen consideration at an eligible check, but does not prove KEEP or authorize a write. An unrelated due item can still be reviewed. Custom `guidance.promptGuidelines` still replace the defaults shown to the main agent.

## Controls

- `/todos`: Show the current board. The live panel retains the three latest completions and keeps active tasks above the focus window.
- `/todo-audit`: Check for due TODO reviews now. The `full` argument only reports that full reassessment is retired. This command replaces `/jev-audit`, which is no longer registered. If the current turn is not a safe anchor, the check is not saved; run the command again.
- `/cancel-todo-audit`: Cancel only this session's running inquiry. The unexamined check stays due behind the existing backoff and is not launched from the cancellation itself. It does not stop the main agent or another watchdog.
- To disable automatic maintenance but keep the board, set `{"audit":{"enabled":false}}` in `${XDG_CONFIG_HOME:-$HOME/.config}/rpiv-todo/config.json` and reload Pi. `PI_AUDIT_TODO_DISABLE=1` also disables it.

Deletion or reactivation by audit requires a narrow, explicit user instruction issued for the existing task, e.g. `Delete TODO #7` or `Mark #7 in_progress`. Completion requires a matching user directive or an explicit whole-item report such as `Task #7 completed`. The normal `todo` tool remains available for direct, user-directed bookkeeping. A model judgment is not independent verification of completion. Keep sensitive files outside the permitted scope; a remote model can process the fork’s inherited context.

## Development

This repository is the project: the package source, documentation, and history all live here on the default branch. Issues and pull requests are welcome. The board design continues the TODO board from [juicesharp/rpiv-mono](https://github.com/juicesharp/rpiv-mono) as an independent project; it does not track or rebuild against upstream.

## License

Licensed under [AGPL-3.0-only](LICENSE). Code contributed before 6ace50d was released under the MIT License (see [LICENSE-MIT](LICENSE-MIT)); those notices are retained. Copyright notices for both the original upstream author and this project's author are retained in [LICENSE-MIT](LICENSE-MIT).
