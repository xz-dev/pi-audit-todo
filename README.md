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
| Initial (first new loop) | After the first ordinary main loop completes following startup or resume. Opening the session or aborting the first loop does not trigger this check. |
| Ordinary loop | After the board settles at **30, 60, 90, …** ordinary completed main loops on the branch. Resuming at loop 467 checks first at 468, then at the absolute checkpoint at 480. Missed checkpoints are not replayed. If the first new loop is itself a checkpoint, both triggers produce one check. |
| Explicit branch navigation | Checks the newly selected branch immediately. |
| Work deadline | When an item first passes its ordinary-work deadline, even if no main loop has completed. |
| `/todo-audit` | Checks now using the same eligibility rules and pending work. |

Each item ages independently from its last real change or a newer accepted review. It becomes due **strictly after 30 ordinary main loops or 30 minutes of ordinary work**. An item with a loop-0 baseline is not due at 30 and becomes eligible at 31; the next periodic checkpoint is at 60. Pending tasks are included; an unchanged completed or deleted revision is reviewed once if accepted. `todo list` and no-op writes do not refresh age.

Working time is not wall-clock age. It runs while the main session or a participating ordinary child is working, counts overlap once, and pauses when everyone is idle. Private audit work and offline time do not count. Child processes must load the plugin in the same inherited activity domain to be observed; unrelated and unobservable sessions are not counted. Child loop counts never replace the main loop count.

New activations accumulate until a check. If a new activation still belongs to a group of **at least two** `in_progress` tasks, the check considers the current group as a whole. Two is a review threshold, not a maximum; transient activations and a restored, unchanged group do not trigger reviews by themselves.

When there is a usable closed prefix, an available model, and a live owner, the scheduler combines still-applicable group and periodic work from all pending checks into **one unsplit private inquiry**, with each task ID requested once. It can dispatch as soon as a blocker clears; it does not wait for another periodic checkpoint. Only one inquiry can run at a time, and arrivals wait separately while it runs.

The reviewer reads the parent's effective session context in a private fork. It can make bounded read-only evidence lookups and submit a structured result, but cannot execute the work or write the parent board directly. The parent rechecks the branch, user authority, board generation, and target and dependency revisions before applying each outcome. A changed active group can invalidate a concurrency-dependent decision without invalidating an independent periodic decision. One valid batch produces at most one receipt that reports **what was actually changed**, kept with a reason, marked unverified, or skipped. The receipt is plugin feedback, not instructions or user approval, and does not start a new turn.

An inquiry freezes its parent prefix, targets and eligible original evidence at dispatch. A text-only reply, wrong tool or invalid result is corrected in the same child, with up to three answers per child. When known, a validation correction identifies the rejected item or field. If the whole attempt fails, the audit can retry the same frozen question from its original snapshot, at most twice. All attempts share four read-only evidence calls; submitting the result does not consume that budget. Native provider retries are separate.

After bounded recovery is exhausted before a decision is handed off, the audit reports the last error and the final child's verified session path when available. It retains unresolved work and adds any newcomers to the same backlog. After **30 more ordinary main loops or 60 more seconds of ordinary work**, the next permitted dispatch asks one reconciled question for the combined set, rather than retrying an old snapshot or dispatching newcomers separately. Cancellation stops retries, and a failed attempt never writes the board.

## Active, paused, and unverified tasks

- **Keep `in_progress`** while someone is actually working on the item. Debugging a failing test or observing an ongoing test run counts; waiting for a fixture without doing more work does not.
- **Move paused work to `pending`.** Record an existing prerequisite in `blockedBy`, or put the external resumption condition in the task description. Do not mark paused work complete.
- **Split mixed work in the main agent.** If parser work continues but its integration must wait, keep only the parser work `in_progress` and track integration as a separate `pending` item. The private reviewer can report that a split is needed, but cannot create tasks.

For both periodic and parallel reviews, keeping an active task requires a fresh original report of work on that item. The same report cannot renew it twice; a later report on the same long-running job can. When a pause is supported by evidence, the reviewer can propose a guarded correction. When evidence is missing, the receipt says **unverified**: the status, accepted review time and accepted evidence cutoff all stay unchanged. `unverified` is a review outcome, not a TODO status or a failed inquiry.

The owner remembers the unverified question on that branch. Later checks, including manual checks and resume, do not ask or report it again if the item revision, relevant dependencies, applicable active group and eligible original evidence are unchanged. Elapsed time, tool-only activity and the audit's own receipts do not reopen it. A relevant revision or scope change, or new candidate original evidence (including evidence that arrived during the previous inquiry), can reopen consideration at an eligible check, but does not prove KEEP or authorize a write. An unrelated due item can still be reviewed. Custom `guidance.promptGuidelines` still replace the defaults shown to the main agent.

## Controls

- `/todos`: Show the current board. The live panel retains the three latest completions and keeps active tasks above the focus window.
- `/todo-audit`: Check for due TODO reviews. The `full` argument only reports that full reassessment is retired. This command replaces `/jev-audit`, which is no longer registered.
- `/cancel-todo-audit`: Cancel only this session's pending audit work and running inquiry. It does not stop the main agent or another watchdog.
- To disable automatic maintenance but keep the board, set `{"audit":{"enabled":false}}` in `${XDG_CONFIG_HOME:-$HOME/.config}/rpiv-todo/config.json` and reload Pi. `PI_AUDIT_TODO_DISABLE=1` also disables it.

Deletion or reactivation by audit requires a narrow, explicit user instruction issued for the existing task, e.g. `Delete TODO #7` or `Mark #7 in_progress`. Completion requires a matching user directive or an explicit whole-item report such as `Task #7 completed`. The normal `todo` tool remains available for direct, user-directed bookkeeping. A model judgment is not independent verification of completion. Keep sensitive files outside the permitted scope; a remote model can process the fork’s inherited context.

## Development

This repository is the project: the package source, documentation, and history all live here on the default branch. Issues and pull requests are welcome. The board design continues the TODO board from [juicesharp/rpiv-mono](https://github.com/juicesharp/rpiv-mono) as an independent project; it does not track or rebuild against upstream.

## License

[MIT](LICENSE). Copyright notices for both the original upstream author and this project's author are retained in the license file.
