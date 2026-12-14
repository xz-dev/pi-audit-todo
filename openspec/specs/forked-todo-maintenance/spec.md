# forked-todo-maintenance Specification

## Purpose

Keep the original agent's TODO board accurate by reviewing concrete concurrency transitions and overdue items in private, then recording verified changes or reasons for retaining them.

## Requirements

### Requirement: Review new active items at settled loop boundaries
The plugin SHALL detect new `in_progress` identities on the selected branch from settled ordinary main loops and accumulate a reason to review concurrent work, rather than initiate one review per activation. At a check, a concurrency question SHALL cover the entire current active set once if it still has at least two members and a still-applicable new activation. It MUST NOT impose a maximum number of active tasks, revive transient activations or ask solely because a count remains high.

#### Scenario: Two new activations in a single loop
- **WHEN** one task stays active and two more enter `in_progress` in the same completed loop and remain active at the check
- **THEN** one inquiry requests one decision for each of the three IDs; it does not ask the same question twice.

#### Scenario: Threshold is inclusive and based on identities
- **WHEN** the set grows from one to two, or one member of an already reviewed pair is replaced by a new ID before the check
- **THEN** the current pair qualifies even though the latter change does not increase the active count.

#### Scenario: Transient activity and restored boards
- **WHEN** an activation disappears before the check, the final count is below two, or a covered active set is restored unchanged
- **THEN** that event alone causes no concurrency inquiry; independent periodic demand is still considered.

### Requirement: Review every due item or account for keeping it
The plugin SHALL retain each item's independent age since creation, last real change, or newer accepted review. Periodic eligibility begins strictly after 30 ordinary completed main loops **or** strictly after 30 minutes of accrued ordinary work. Crossing an item's threshold SHALL NOT itself schedule a check or start a model call. The plugin SHALL require evidence for a real board change. A specific reason suffices for KEEP on a non-active item. An active KEEP, whether periodic or for concurrency, SHALL identify ongoing work and cite an original record for that item in its current active period, newer than its last accepted review's evidence cutoff if present. A KEEP advances the accepted baseline, not the mutation date. An `unverified` decision SHALL record that the question was asked, without accepting a review, renewing its evidence cutoff, changing the board or authorizing a status change. A board with no items creates no **item-level** review obligation; a due empty-board omission check does not need an item ID.

#### Scenario: Exact boundaries and independence
- **WHEN** A reaches exactly 30 loops and exactly 30 minutes since its baseline
- **THEN** it is not due. After either threshold is exceeded it is eligible for the next collection, not an immediate per-item inquiry. Listing tasks, an identical write or an edit to B does not refresh A.

#### Scenario: Every status is included, terminal revisions are settled once
- **WHEN** pending, in-progress, completed and deleted items are overdue
- **THEN** the batch accounts for each; an accepted unchanged terminal revision stays settled, and a real change opens a new window.

#### Scenario: Reason instead of meaningless edits
- **WHEN** a pending item still depends on an unfinished prerequisite already accurately recorded
- **THEN** an accepted review identifies the item, prerequisite and reason for keeping it unchanged; its mutation date stays intact and the next check does not resubmit it.

#### Scenario: Empty board
- **WHEN** a new session starts with no items and the user only asks a question
- **THEN** the initial check neither forces a TODO operation nor starts a private inquiry.

#### Scenario: A second reason is not a second observation
- **WHEN** an active item has only evidence from before its last accepted review, a previous audit receipt or work on a different task
- **THEN** that evidence cannot justify KEEP or a board change. After an `unverified` result, an unchanged question is suppressed across later checks and reload; the accepted baseline does not move.

#### Scenario: Long-running work does not exhaust a keep budget
- **WHEN** successive reviews each cite a new observation of the same still-running job for the item, without a task edit
- **THEN** each review can accept the active KEEP, including after reload, regardless of prior keeps; no artificial task mutation or rewording is required.

### Requirement: Accumulate ordinary working time without self-triggering
The time condition SHALL use the union of observed ordinary work intervals of the main session and its participating child sessions. Simultaneous activity counts once. The plugin SHALL exclude idle, downtime and its own private inquiry activity. A time limit exceeded during ordinary work SHALL be detectable without waiting for a 31st loop; private child turns SHALL NOT count toward the loop limit. Reload, compaction and branch navigation SHALL respect current-branch baselines and MUST NOT invent work during observation gaps.

#### Scenario: Parallel work is not multiplied
- **WHEN** main and an ordinary child work concurrently for 20 minutes, then both remain idle for an hour, then only the child works another 11 minutes
- **THEN** an unchanged item has accumulated 31 minutes, not 51 or 91, and is due even if main completed fewer than 31 loops.

#### Scenario: Private work is not an activity source
- **WHEN** only TODO review forks are running, or the process was closed and then reopened after an hour
- **THEN** neither interval contributes ordinary working time or ordinary main loops, and neither independently causes another review.

### Requirement: Private decisions and bounded authority
The review SHALL inherit the effective source context of the originating main session and operate privately without interrupting ordinary work. It SHALL return item-level, evidence-backed KEEP decisions, specific proposed board operations, or an explicit unverified outcome when neither is justified. When the evidence establishes that no work on an active item is underway and it has been put aside or is waiting, the reviewer SHALL propose returning it to `pending`, recording a known tracked prerequisite or otherwise the known resumption condition. The parent SHALL apply only operations that pass existing write guards. Count, age or the child model's opinion alone SHALL NOT authorize completion, cancellation, scope expansion or task execution. A private child SHALL NOT create split tasks, mutate the parent directly, delegate execution, or publish its transcript as a result.

#### Scenario: New activity exposes a forgotten old task
- **WHEN** a second task starts and the parent's record shows the older active task has stopped until tracked prerequisite #4 finishes
- **THEN** the reflection proposes setting the older task to `pending` and recording dependency #4, rather than forcing the second task off the board or justifying KEEP with the wait.

#### Scenario: Parallel work is justified
- **WHEN** each active task has a distinct evidenced activity that is genuinely underway
- **THEN** the plugin records why keeping the set is appropriate, identifies the tasks, and does not manufacture board edits.

#### Scenario: Missing evidence for one item does not decide its siblings
- **WHEN** one task in an otherwise valid parallel review lacks evidence and a different, independent task has an evidenced, guarded correction
- **THEN** the receipt distinguishes the first task as unverified from the correction actually applied to the second; the first task does not acquire an accepted-review baseline and no additional main turn is requested.

#### Scenario: Mixed scope in a private review
- **WHEN** the private reviewer finds active and deferred deliverables in one item and an accurate correction would require creating another item
- **THEN** the receipt identifies the parts needing separation for the main agent, without creating tasks, marking the whole item paused or complete, or renewing the unsplit item as fully active.

### Requirement: Guard authoritative writeback and publish actual outcomes
Only the owning parent plugin SHALL apply a validated decision through the real parent TODO board. Before mutation it SHALL check session/branch, target and related revisions, scope, and TODO operation invariants. It SHALL avoid overwriting newer conflicting changes, reject late or duplicate result authority, and keep failed or unverified operations distinct from committed changes.

The owner SHALL record each accepted KEEP reason with its branch-local review for the corresponding item revision, not in a message to the main agent. A successful review containing only accepted keeps and no applicable omission SHALL produce no receipt, visible or hidden. Stored KEEP reasons SHALL NOT become original evidence or require rewriting historical reviews or receipts.

For manual and automatic reviews, the owner SHALL route each outcome independently:

- The TUI alone SHALL report skips caused by a newer board, active group or dependency revision, evidence already covered by a newer review, rejected or ineffective operations known to have made no change, and failures to record a review checkpoint. A checkpoint failure SHALL remain visible to the operator even if every decision was KEEP.
- For actual changes, reviewer findings of insufficient evidence or a needed split, writes whose effect is uncertain, or an applicable omission reminder, the owner SHALL send one concise, visible, plugin-attributed receipt to the original agent's context. It SHALL include only these outcomes, without repeating them in the TUI-only notice.
- With no agent-facing outcomes, the owner SHALL send no context message, including hidden messages, standalone headings or disclaimers. An unavailable or failing UI SHALL NOT cause fallback to model context, suppress an independent agent receipt, change the board or restart the review.

Delivery SHALL NOT request another main turn, claim user authorization, or instruct the main agent to perform operations already applied. Routing SHALL NOT change review eligibility, evidence, deduplication or replay of historical messages.

#### Scenario: Live board, replay and context agree
- **WHEN** a validated update changes task #7 to pending and adds dependency #4 while #9 is kept for a stated reason
- **THEN** the main `/todos`, later `todo list` and reloaded main branch show the same real update. The original agent receives the changed fields for #7, not #9's keep or the child's transcript. The branch records #9's accepted review and reason.

#### Scenario: Two reviews race or the branch changes
- **WHEN** two reflections refer to the same revision, and one commits a change before the other returns, or the owner moves to another branch
- **THEN** no stale write overwrites the new state, no duplicate success is claimed, and no old result is delivered to a different branch or session.

#### Scenario: A partial operation set or unavailable writer
- **WHEN** one operation succeeds and a later operation fails validation, or no supported parent writer is available
- **THEN** only verified successes are described as changes; rejected or unavailable operations are not marked done or counted as accepted review of those items. The main session remains usable.
- **AND** a confirmed rejection appears only in the TUI, but if the write may have persisted, the agent receives a warning to check the board before retrying.

#### Scenario: All eight decisions are accepted keeps
- **WHEN** the single review of eight overdue items accepts eight KEEP decisions and records them successfully
- **THEN** all eight reasons and accepted baselines are recorded internally, without a board mutation, context message or visible receipt
- **AND** replay preserves the baselines and any active evidence cutoffs, accepts older reviews without reasons and does not resend old receipts.

#### Scenario: Mixed maintenance and other findings
- **WHEN** #9 is returned from `in_progress` to `pending` with an updated description, #10 and #11 are kept, and #18 is skipped because its dependency changed
- **THEN** one receipt reports #9's actual changes only, both KEEP reasons remain internal, and the TUI separately explains the skip for #18.

#### Scenario: Only stale results for parallel tasks
- **WHEN** a manual or automatic review skips #18 and #21 because newer board information supersedes the review
- **THEN** the TUI identifies both skipped items and why, and the agent receives no audit message now or on resume.

#### Scenario: No change or newer review coverage
- **WHEN** one proposed update has no effect and another item's evidence is already covered by a newer review
- **THEN** both explanations appear only in the TUI, without a new agent receipt or a claimed board change.

#### Scenario: Checkpoint failure without a board change
- **WHEN** all decisions are KEEP but the review checkpoint cannot be saved
- **THEN** the operator sees a warning about the checkpoint, without a context message or disclosure of KEEP reasons.

#### Scenario: Unverified work still needs attention
- **WHEN** a review identifies active and deferred parts of #5 that need separate tasks, lacks evidence for #6 and skips stale #7
- **THEN** the visible agent receipt identifies both parts of #5 and the uncertainty about #6; only the TUI notice mentions the skip for #7.

#### Scenario: Omission reminder survives unavailable notifications
- **WHEN** a current review has a valid omission reminder and a TUI-only diagnostic, but the UI is absent or fails to display the notice
- **THEN** the agent receives the reminder once without the diagnostic, no new turn starts, and resuming with the same evidence does not repeat it.

### Requirement: Scope follow-up requests to the reported outcomes
For both automatic and manual reviews, the owner SHALL tell the main agent which changes already took effect and which findings require action. The receipt SHALL assign instructions to the relevant items by outcome, not by review trigger. It SHALL give shared instructions once per group of affected items and state once that the audit grants no new authority. It SHALL NOT deny that follow-up is requested, expand the user's instructions or start another main turn.

- For an applied change, the receipt SHALL report the actual change and its reason as already applied, without requesting that operation again.
- For an `unverified` finding, the receipt SHALL identify the uncertainty and ask the agent to verify the facts before correcting the board. Missing evidence alone SHALL NOT be treated as proof of inactivity, completion or a reason to restart work.
- For unverified active work, the receipt SHALL ask the agent to continue outstanding work that the user still authorizes and that can proceed. It SHALL direct the agent to keep only work actually underway `in_progress`, record paused work as `pending` with a known prerequisite or resumption condition, and separate active and deferred portions when necessary without losing scope.
- For a write with an uncertain effect, the receipt SHALL ask the agent to check the persisted board before retrying. It SHALL limit any retry to a change that is still missing and valid.

#### Scenario: Two tasks lack evidence of parallel activity
- **WHEN** a combined maintenance and parallel review cannot establish current activity for #42 and #43
- **THEN** one receipt identifies what is unknown for each task and gives one set of instructions for both to verify progress, continue authorized work where possible and correctly track paused work
- **AND** the receipt neither demands simultaneous execution nor assumes either task has stopped.

#### Scenario: Only part of a task can proceed
- **WHEN** the reviewer reports that parser work on #5 is active but integration waits for #4
- **THEN** the receipt identifies both portions and asks the main agent to track them separately, keeping the active work `in_progress` and the deferred work `pending` with its prerequisite
- **AND** the audit does not create the split or mark the entire item paused or complete.

#### Scenario: A pending item has an uncertain prerequisite
- **WHEN** a periodic review cannot verify why a pending item is waiting
- **THEN** the receipt asks the agent to check the missing fact without instructing it to start the task solely because evidence is missing.

#### Scenario: Applied changes need no repetition
- **WHEN** a manual review only changes #9 from `in_progress` to `pending` because it depends on #4
- **THEN** the receipt identifies the applied change and reason without asking the agent to repeat the update, retry a write or resume #9.

#### Scenario: Mixed results need distinct actions
- **WHEN** a review applies a change to #9, lacks evidence for #10, cannot confirm whether a write to #11 persisted, keeps #12 and skips stale #13
- **THEN** one visible receipt reports #9 as applied, requests progress verification for #10 and asks the agent to check the persisted board for #11
- **AND** the receipt limits retry guidance to #11 and makes retry conditional on the change still being missing and valid
- **AND** it states the authority boundary once, omits #12 and #13, and does not trigger a turn.

### Requirement: Standalone and co-installed operation
Maintenance SHALL work without installing or activating a public JEV, Reflect or Continue extension. If Continue Watchdog is installed separately, the two extensions SHALL keep independent commands, ownership, activity accounting, children, timers, locks, budgets, hooks, result channels and cancellation. Each SHALL remain independently switchable; internal review work SHALL NOT constitute ordinary activity, a continuation decision, or a callback for the other.

#### Scenario: Standalone and both load orders
- **WHEN** the audit runs alone, or both it and Continue Watchdog run in either load order with ordinary inputs held constant
- **THEN** the audit produces the same due decisions; there is no duplicate watchdog registration, change to user package settings, spurious Continue wake, reset or budget charge from the review.

#### Scenario: Independent cancellation
- **WHEN** one extension cancels its private inquiry, is disabled, or shuts down while the other remains enabled
- **THEN** it cancels only its own work and makes no change to the other extension's lock, outstanding decision or result publication.

### Requirement: Default guidance distinguishes active work from unfinished work
The built-in `todo` guidance SHALL reserve `in_progress` for work actually underway on the named task, including work by an identifiable ordinary worker or running job. It SHALL distinguish investigating a blocker from waiting for it. It SHALL direct the main agent to move wholly paused work to `pending`, to record an existing prerequisite with `blockedBy` or otherwise describe the resumption condition, and to split independently actionable work from deferred work when an item mixes both. Pausing or splitting SHALL NOT be represented as completion of unfinished scope. Configured guidance overrides SHALL retain their existing replacement semantics.

#### Scenario: Same failing test, different task states
- **WHEN** a test fails and the agent is investigating the failure on this task
- **THEN** the default guidance directs the agent to keep the task `in_progress`, not mark it completed
- **WHEN** that investigation stops until a maintainer supplies a fixture, with no other work underway on the item
- **THEN** the guidance directs the agent to set it to `pending` and record the fixture as the resumption condition, without inventing a dependency ID.

#### Scenario: Part of the work can continue
- **WHEN** the agent is implementing the parser but the independently deliverable integration work must wait for tracked task #4
- **THEN** the default guidance directs the main agent to track the two parts separately, leave only the parser work `in_progress`, and record the integration work as `pending` with `blockedBy: [4]`
- **AND** neither the original scope nor the remaining obligation is silently dropped or declared complete.

### Requirement: Retry a failed private audit without repeating its trigger
For each admitted maintenance or parallel review, the plugin SHALL allow one initial whole attempt and at most two immediate retries to obtain a private decision. Any returned or thrown inquiry failure before decision handoff SHALL qualify, without error-text or status-code matching. Each retry SHALL start after cleanup of the preceding attempt, use the same job reservation, original anchor, selected model/thinking, target IDs and captured board/evidence scope, and use a fresh child and result file if setup reaches that point. Acceptance, cancellation or loss of job authority SHALL end retries. No attempt SHALL advance the ordinary work clock or loop count merely by running.

#### Scenario: Recovery from unlike failures
- **WHEN** lazy runtime acquisition fails before a child exists, the next attempt's provider fails after native recovery, and the third attempt returns a valid decision
- **THEN** the same admitted job accepts that decision without waiting for a new main loop, timer or manual command
- **AND** only its successful child can supply the decision; no fourth attempt or terminal failure notice occurs.

#### Scenario: Cancellation between attempts
- **WHEN** `/cancel-todo-audit`, a new user input, owner shutdown or a branch change revokes the job while a failed attempt is draining
- **THEN** no replacement child or correction is started; a late answer, warning or receipt from the revoked job is not published.

### Requirement: Correct invalid terminal answers in the same audit child
The plugin SHALL allow at most three ordinary terminal result answers per whole attempt, including the first. A normally completed answer that does not submit the designated result, a rejected tool batch, or a result that fails validation SHALL receive a concrete correction in the same child while budget and authority remain. The correction SHALL identify the specific rejected rule when known, a safe item or field identifier when relevant, and the next permitted action: use `write` alone to submit the complete result at the designated result file. Unknown details SHALL NOT be invented. Corrections SHALL NOT echo arbitrary arguments, malformed payloads, or private transcript excerpts, relax validation, or publish an invalid answer as a board result. The operator SHALL see an actual re-ask in the live audit status instead of a separate per-answer warning. Native provider recovery SHALL remain separate. Valid helper-only progress is not a terminal answer. The four evidence calls available to one logical TODO review SHALL be shared across its children and corrections, not replenished on a fresh fork. A designated result write alone SHALL remain available at zero and SHALL NOT spend a helper call.

After the fourth evidence call without a submitted decision, the same child SHALL be explicitly prompted to finalize through the designated result file on its next model request. Up to five result-only rounds SHALL use a separate allowance from ordinary terminal answers and whole attempts. A valid decision SHALL end the window immediately; window exhaustion SHALL use the existing retry policy. Existing validator and board-commit rules SHALL remain in force.

#### Scenario: A bad evidence label is not a missing task
- **WHEN** a proposed update for #31 cites a source outside the allowed original records, or the response instead omits requested #39
- **THEN** the first correction identifies `#31.sources` and the invalid reference when safe; the second identifies missing `#39`
- **AND** the same-child ordinary answer budget and separate final-failure notice are preserved.

#### Scenario: The child says “done” instead of calling write
- **WHEN** the child finishes the first answer with ordinary text and no result write
- **THEN** the same child is told that no result was submitted and is asked to write the complete result at the designated path; audit progress reflects the actual correction without emitting a warning
- **AND** a valid second answer ends the inquiry without opening a new child or publishing the text reply.

#### Scenario: A mixed batch and a wrong destination need different corrections
- **WHEN** a child requests a designated result write and a helper in one response, or requests a lone write to a different destination
- **THEN** no call in that batch executes, and the re-ask distinguishes the mixed batch from the wrong destination without quoting unintended paths or arguments.

#### Scenario: Wrong tool, then exhaustion
- **WHEN** all three ordinary terminal answers use a rejected tool batch or fail result validation
- **THEN** disallowed effects do not execute, only answers 1 and 2 can cause a same-child correction, and answer 3 fails this whole attempt
- **AND** if all three whole attempts fail this way there are at most nine ordinary terminal answers in three children, not a fourth child; this is not a cap on provider requests.

#### Scenario: Replacement does not replenish evidence calls
- **WHEN** the first child uses three of the review's four evidence calls before its provider fails
- **THEN** the replacement child can use at most one further evidence call, and can still submit a valid result with `write` after that call.

#### Scenario: No child response to correct
- **WHEN** the prompt settles without an assistant response of its own, or the provider returns an execution error after native recovery
- **THEN** the failure does not consume a format correction or validate an inherited reply; the current job uses the next whole attempt if available.

#### Scenario: One batch consumes the remaining calls
- **WHEN** an admitted evidence batch spends the last of four calls
- **THEN** the next request sees the batch evidence and a designated-result instruction, with only the result write available
- **AND** a missing or invalid result cannot update the task board.

### Requirement: Check on attachment, absolute loop checkpoints and independent work deadlines
On startup or resume, the owning session SHALL run one initial check on its selected branch after the first ordinary main loop completed after attachment. Attachment alone SHALL NOT trigger this check; neither replayed history nor an aborted, failed, or still-open loop SHALL satisfy it. Explicit branch navigation SHALL continue to check the newly selected branch immediately under the existing eligibility rules.

The owning session SHALL check at positive multiples of **30 completed ordinary main loops** and independently at positive multiples of **10 minutes of accrued ordinary work** on the selected branch. Both schedules SHALL use the branch's accumulated totals, not time since the last dispatch or the age of any item. Main and participating ordinary child work count once when overlapping; idle time, downtime and private audit work do not advance the clock. Neither schedule SHALL reset on resume, replay missed checkpoints or round eligibility backward.

Either checkpoint SHALL consider the union of all currently eligible questions, regardless of which threshold made an item due. Coincident checks SHALL produce one collection, including when the initial check coincides with a periodic checkpoint. Manual checks and these independent triggers SHALL share eligibility, pending work and reservations. They SHALL NOT make an empty-board omission check due early. A check with no eligible demand SHALL start no inquiry. Model availability, a closed replayable parent prefix and owner authority are still required to dispatch.

From the start of an ordinary foreground turn, including model generation and any tool execution, the owner SHALL accumulate automatic demand without starting a new automatic inquiry, even if an older replayable prefix is available. At the first successfully completed ordinary turn boundary it SHALL reconsider the accumulated demand together with any coincident checks against the settled board. If dispatch is permitted, it SHALL start one unsplit inquiry for the remaining eligible questions, without waiting for another checkpoint or for the whole agent run to end. A turn boundary alone SHALL NOT create a new check. A blocked dispatch SHALL retain applicable demand until the next permitted opportunity. An inquiry already admitted SHALL keep its frozen scope and existing recovery budget.

#### Scenario: No startup audit while idle or after an aborted first loop
- **WHEN** the owner attaches to a branch with eligible demand and no independent trigger fires
- **THEN** attachment and idle time start no inquiry
- **AND** an aborted or still-open first loop does not trigger the initial check
- **AND** the first completed ordinary main loop triggers one check against the current board.

#### Scenario: First loop on an empty board
- **WHEN** the first ordinary main loop of a new conversation completes with an empty board
- **THEN** the initial check starts no inquiry.

#### Scenario: Activity at loops 18, 19 and 20
- **WHEN** three tasks start across loops 18, 19 and 20 with no independent trigger, a fourth enters `in_progress` in loop 30 itself, and all four are still active at the end of loop 30
- **THEN** the loop-30 check includes the final loop's activation and sends one group question for the four IDs; there were no per-activation calls at 18, 19 or 20.

#### Scenario: Resume at 467, including repeated attachment
- **WHEN** the owner resumes a branch at 467 completed ordinary main loops with outstanding eligible demand and no independent trigger fires
- **THEN** it does not check at attachment, runs its initial check at 468, and next checks on the absolute loop checkpoint at 480
- **AND** repeated attachment does not replay historical checkpoints or duplicate an unchanged question.

#### Scenario: Initial check and periodic checkpoint coincide
- **WHEN** the owner resumes at loop 479 and completes the first new ordinary main loop
- **THEN** the initial check and the absolute loop-480 checkpoint produce one check, and any later absolute checkpoint keeps its original schedule.

#### Scenario: Child work while the foreground is waiting
- **WHEN** no foreground turn is running, the branch stays at loop 467 and ordinary child work advances the branch clock from 30 to 40 minutes, with an item last changed at minute zero and no other trigger
- **THEN** exactly 30 minutes is not enough and passing the threshold starts no inquiry. At minute 40 the owner can dispatch the due item with all pending work without waiting for a main loop. Idle time, private review time and cooldown expiry alone do not constitute new evidence about an unverified item.

#### Scenario: Adjacent deadlines across different turns
- **WHEN** A, B, C and D become eligible at accrued minutes 31, 33, 36 and 39 across separate ordinary turns, with no intervening trigger or pending demand
- **THEN** those turn ends do not cause four inquiries. The minute-40 check produces one initial private request for `{A,B,C,D}` at the first permitted dispatch, with each ID included once.

#### Scenario: Either grid collects both types of demand
- **WHEN** A became time-eligible at minute 31 and B is due by loop age when loop 90 closes at minute 35
- **THEN** the loop checkpoint collects both without waiting for minute 40. If both are accepted and unchanged, minute 40 does not repeat them.
- **AND** if loop 90 instead closes exactly at minute 40, the two triggers produce one collection and at most one initial inquiry.

#### Scenario: A pause or resume does not move the grid
- **WHEN** the branch pauses at 36 minutes of accrued work and later resumes after an hour offline
- **THEN** the next time checkpoint is at 40 accrued minutes, not 46. The separate initial check after attachment does not reset that grid or replay past checks.

#### Scenario: Missed checkpoints accumulate work rather than requests
- **WHEN** dispatch is blocked at minutes 40 and 50, and the next permitted opportunity is at minute 53
- **THEN** one inquiry covers all still-eligible work including later arrivals, without replaying two checks or waiting for minute 60. After a failed inquiry the same rule applies at the first opportunity allowed by the existing retry backoff.

#### Scenario: Explicit branch navigation and manual check remain independent
- **WHEN** the user explicitly selects a different branch or runs `/todo-audit` with eligible demand before the first new ordinary main loop
- **THEN** that trigger can check and dispatch eligible demand at a safe anchor without waiting for the initial check or the end of a foreground turn, without bypassing reservations or repeating covered work.

#### Scenario: Staggered deadlines during generation and a long tool wait
- **WHEN** the branch has completed 88 loops, #12 becomes due during model generation, #9, #10, #11, #17 and #20 are also due at the minute-90 checkpoint during the tool wait, and #16 and #13 become due before the turn ends just short of minute 100
- **THEN** no new automatic inquiry starts during generation or the wait, despite a usable older prefix
- **AND** with all eight items still eligible and no other outstanding demand or blocker, the end of loop 89 starts exactly one initial private inquiry for `{9,10,11,12,13,16,17,20}`, once per ID, on the closed history including the tool result.

#### Scenario: A delayed check sees the final board even without a long-running tool
- **WHEN** #9 and #10 become eligible during generation after minute 90, a failed attempt is retried, and #11 becomes eligible before loop 109 closes at minute 96, with no other trigger or prior backlog
- **THEN** neither the retry nor loop 109 starts a review. The minute-100 checkpoint during the next turn collects all three for one inquiry when loop 110 closes, if they remain eligible
- **AND** if #11 was instead edited and is no longer due, only #9 and #10 are included.

#### Scenario: A previous inquiry finishes during a new turn
- **WHEN** a previously admitted inquiry for A finishes after a work checkpoint finds B due during an open foreground turn and C comes due before that turn ends
- **THEN** A can settle but its completion does not dispatch B early; B and C are considered together at the boundary. If A is still running at that boundary, they wait for the next permitted dispatch without a second concurrent inquiry.

#### Scenario: Deferred work loses authority
- **WHEN** the owner aborts, cancels the review, changes branch, clears the board or receives new human input before deferred work can dispatch
- **THEN** no old demand is dispatched on the authority of the interrupted turn. Later checks use the current authorized branch and existing cancellation backoff.


### Requirement: Accumulate one unsplit question per dispatch
The owner SHALL accumulate outstanding demand across trigger sources and missed opportunities on its current branch. At the first permitted dispatch it SHALL reconcile against the live board and submit the union of all still-applicable pending and newly eligible items in **one** private inquiry, with one result requested per ID. It SHALL NOT queue historical invocation snapshots, divide that union into count-limited calls, or run two logical inquiries at once. A valid decision SHALL produce at most one parent receipt reporting actual item-level outcomes. Bounded corrective answers and whole attempts of the same logical inquiry are not independent batches.

#### Scenario: Missed windows accumulate items, not jobs
- **WHEN** #2 and #3 qualify at loop 30, #4 qualifies at 60, and a usable parent prefix first becomes available at 67
- **THEN** exactly one inquiry asks for `{2,3,4}` at 67, without waiting for 90. An ID needed both for concurrency and for periodic maintenance occurs once.

#### Scenario: More than two legacy batches
- **WHEN** 37 distinct items are waiting at dispatch and the first answer is valid
- **THEN** one private initial prompt requests all 37, not 16+16+5 calls, with at most one board receipt. An inability to fit the full question is a visible failure, not permission to omit items or secretly split it.

#### Scenario: New demand during a successful inquiry
- **WHEN** an inquiry for A and B is running and C and D become eligible
- **THEN** its anchor and question remain frozen, and no second inquiry starts. After a valid result for A and B, the next permitted dispatch covers both C and D without re-asking A and B solely because C and D arrived.

#### Scenario: New demand during repeated failure
- **WHEN** the admitted inquiry for A and B exhausts its bounded recovery before handing off a decision, and C and D accrue before the next permitted admission
- **THEN** no result from the failed inquiry is applied. At retry eligibility, there is one new inquiry for all still-applicable members of `{A,B,C,D}`, not a retry queue for `{A,B}` plus a second call for `{C,D}`. Failure of the combined inquiry repeats the same accumulation rule without a hot retry loop.

#### Scenario: Demand becomes stale or loses authority
- **WHEN** an item changes revision or a concurrency reason disappears before dispatch, or the owner cancels, changes branch, clears the board or receives new human input while a review is in flight
- **THEN** no stale request gains writeback or publication authority. Reconcile remaining demand from the authorized current branch; do not drain a cancelled queue into it. An independently due terminal revision is not dropped just because it stopped being active.


### Requirement: Suppress unchanged unverified questions, not new evidence
An `unverified` outcome SHALL suppress repeat dispatch and publication for the same item revision, question scope and candidate original evidence window, across timers, checkpoints, manual checks and resume. Its own receipt, a new retry number, an elapsed interval, a tool-only wait and a replayed anchor SHALL NOT reopen that question. A new candidate original observation, a relevant board revision change or a materially different active group SHALL permit reconsideration at an eligible check, without treating that change alone as proof. A sibling's `unverified` result SHALL NOT suppress an independent verified operation or KEEP.

#### Scenario: Long wait on #31 with a separate due #39
- **WHEN** #31 was reported unverified and the working clock advances through repeated retry intervals with no new candidate evidence, including across resume
- **THEN** there is no further inquiry or receipt for that unchanged question. If #39 is independently due it can be reviewed without re-asking #31; if fresh original progress for #31 then becomes available it can be included at the next check.

### Requirement: Finish retries before parent writeback or final failure reporting
The plugin SHALL hand off at most one accepted decision per job to the existing guarded writeback. A rejected, partial or unverified board operation, checkpoint, refresh or receipt failure after handoff SHALL NOT restart the inquiry. If all three whole attempts fail while the job is current, the plugin SHALL issue exactly one human-only terminal warning. It SHALL identify the audit and final failure, include a bounded terminal-safe preview of the last error when present, and give the verified full absolute path to the last attempt's retained private JSONL or an explicit unavailable reason. It SHALL NOT substitute an earlier child or the parent, expose the transcript to the main model, mark a review accepted, or trigger a main turn. Due items SHALL remain subject to existing per-revision backoff, not immediate re-enqueue.

#### Scenario: Last failure has or lacks a retained session
- **WHEN** all attempts fail and the final attempt leaves a verified private session
- **THEN** the warning contains that child's path and final error, not the history of earlier errors; the review baseline remains unchanged
- **WHEN** the last attempt instead fails before a fork exists, even if an earlier attempt left a file
- **THEN** the warning identifies the final setup failure and reports no private session without borrowing the earlier path.

#### Scenario: Review becomes eligible later
- **WHEN** the last current attempt fails on a still-due revision
- **THEN** it is not retried on the next eligibility check while both backoff thresholds remain unmet; a later check after thirty ordinary loops or sixty seconds of accrued ordinary work can admit a new job.

#### Scenario: The board write succeeded but the receipt failed
- **WHEN** the parent has already applied a validated update and an error occurs delivering its receipt
- **THEN** it neither obtains another private decision nor repeats the update or claims a second success.

### Requirement: Show live progress for the owned private audit
A current admitted TODO audit SHALL present one live status row below the editor in TUI, and equivalent plain status text in RPC when supported. It SHALL label TODO audit, the actual active phase, elapsed time since logical admission, the current whole-attempt number and limit, and the separate terminal-answer number and limit when known. Phases SHALL distinguish preparing a child, waiting for the model, executing admitted evidence helpers, validating a result, and requesting a correction when those stages occur. Helper-only progress and native provider recovery SHALL NOT advance the terminal-answer counter. The row SHALL prioritize identity, phase, and both counters ahead of secondary detail at narrow widths. It SHALL NOT replace the TODO board, expose private content, affect work accounting, or add messages or model requests. The row SHALL clear when the audit settles or loses authority; late updates from that audit SHALL NOT repaint or clear a successor.

#### Scenario: Answer correction and whole retry show different counters
- **WHEN** the first child rejects answer 1 and starts a correction, then the job advances to a fresh second child after the first attempt fails
- **THEN** the correction shows child 1 of 3 and answer 2 of 3; the replacement shows child 2 of 3 and starts at answer 1 of 3 when its first result request begins
- **AND** elapsed time does not reset, and neither transition emits a warning.

#### Scenario: No result attempt advances while tools or native recovery run
- **WHEN** the current child uses admitted evidence helpers or the host retries a provider request before a terminal response
- **THEN** progress does not advance the terminal-answer counter or claim a correction was sent
- **AND** tool display contains at most admitted tool names, never arguments, outputs, or private stream content.

#### Scenario: Narrow terminal and session replacement
- **WHEN** an active row is resized and the user switches sessions before another private event arrives
- **THEN** narrow rendering retains audit identity and phase before secondary detail, and the old row disappears without repainting or clearing the new session's UI
- **AND** an unsupported or throwing UI does not alter review authority, retries, or cleanup.

### Requirement: Classify and bound the terminal audit warning
After the last failed attempt of a still-current TODO audit, its single human-only terminal warning SHALL distinguish final invalid-result exhaustion, setup failure, and execution failure. It SHALL preview only the final nonblank error, sanitized and limited to two display rows including its label and an in-width ellipsis on truncation. Width SHALL use terminal display columns measured at emission, with an 80-column fallback, accounting for host padding. A separate evidence clause SHALL give the verified full absolute path to the final attempt's retained private JSONL or an explicit unavailable reason. The path SHALL NOT be clipped to the preview limit. The warning SHALL NOT expose private transcript excerpts or include the diagnostic in main-model context. Recovery, cancellation and loss of authority SHALL NOT produce a terminal failure warning. This presentation does not change retry eligibility or the existing per-revision backoff.

#### Scenario: Final error is wider than the terminal
- **WHEN** the final error is multiline or contains wide characters and does not fit within two display rows
- **THEN** the one warning clips only the sanitized error preview and shows an ellipsis within the second row; the exact verified path remains copyable separately.

### Requirement: Check for omissions during continuous empty-board periods
The owner SHALL treat a board as empty for omission checks exactly when it has no `pending` or `in_progress` items, regardless of completed or deleted history. The empty period starts at branch origin if no work has been tracked, or at the boundary where the last unfinished item leaves the board. The first check SHALL become due after 10 subsequent completed ordinary main loops. While the same empty period continues, checks SHALL recur every half of the normal loop checkpoint interval, relative to the first due boundary, not the branch's absolute checkpoints. Only completed ordinary main loops advance the schedule. Any pending or in-progress item ends the period; there SHALL be no special first check on a nonempty board. Resume SHALL preserve the selected branch's progress without replaying missed checks or restarting the wait.

#### Scenario: New conversation never creates an item
- **WHEN** a new conversation remains empty with a normal checkpoint interval of 30 loops
- **THEN** the first omission check is due at loop 10, not 1 or 9; subsequent checks are due at 25, 40 and 55, not merely because loop 30 occurs.
- **AND** with the normal interval changed to 60, the same schedule is 10, 40 and 70.

#### Scenario: Refilling and draining the board
- **WHEN** a pending item exists at loop 10 and the last unfinished item becomes completed at the end of loop 42
- **THEN** there is no omission check at 10 and, at the default interval, the new empty period is due at 52 and 67.
- **AND** if an item instead enters `pending` or `in_progress` before 52, the check at 52 is cancelled; the next drain starts another full 10-loop wait.

#### Scenario: Resume without spending or resetting the wait
- **WHEN** the owner resumes after nine completed loops of emptiness, waits idle, then completes one ordinary main loop with the board still empty
- **THEN** attachment and idle time do not start an omission inquiry; the completed loop makes the first check due once.

#### Scenario: Terminal revisions still get their own review
- **WHEN** an omission check and review of an overdue completed revision are eligible at the same dispatch
- **THEN** one private inquiry covers both questions. An empty board alone neither settles that revision nor authorizes an item mutation.

### Requirement: Remind the main agent only about evidenced omissions
A due omission check SHALL assess whether the originating conversation establishes concrete unfinished work worth tracking. On a verified omission, the owner SHALL send the main agent an extension-attributed reminder identifying the missing work. It SHALL ask the agent to add the missing TODO and to continue that work if the user's existing instructions still authorize it and it can proceed. If the work is blocked, the reminder SHALL ask the agent to track it as pending with the known prerequisite or resumption condition. The omission result itself SHALL NOT create or modify any TODO, execute the work, grant new authority or start a new main turn. If nothing actionable remains, evidence is insufficient, the same omission has already been reported on the same evidence, or the result no longer applies to the current empty period, the owner SHALL send no omission reminder.

#### Scenario: A requested step was never tracked
- **WHEN** the user requested a fix and verification, the only TODO was the fix, and at the due check the original conversation establishes that verification is still outstanding
- **THEN** the main agent receives a reminder to add the verification TODO and to perform the verification if still authorized and feasible
- **AND** the audit starts no turn, runs no verification and leaves the board unchanged unless the main agent acts.

#### Scenario: Missing work depends on an external fixture
- **WHEN** the user requested integration testing but the required fixture is unavailable and the unfinished step is untracked
- **THEN** the reminder asks the main agent to add the pending TODO and record the missing fixture as the resumption condition, without asking it to bypass the blocker.

#### Scenario: Empty is the correct state
- **WHEN** the due check finds only a fully answered question, finished work, or an optional suggestion the user never requested
- **THEN** no omission reminder is sent and no TODO is created.

#### Scenario: Recheck or stale reply
- **WHEN** a later check finds the same omission on the same evidence, including after resume, or the board refills before a private answer returns
- **THEN** no duplicate or stale reminder reaches the main agent.

