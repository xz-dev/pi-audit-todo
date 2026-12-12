## MODIFIED Requirements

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

### Requirement: Guard authoritative writeback and publish actual outcomes
Only the owning parent plugin SHALL apply a validated decision through the real parent TODO board. Before mutation it SHALL check session/branch, target and related revisions, scope, and TODO operation invariants. It SHALL avoid overwriting newer conflicting changes, reject late or duplicate result authority, and keep failed or unverified operations distinct from committed changes.

The owner SHALL record each accepted KEEP reason with its branch-local review for the corresponding item revision, not in a message to the main agent. A successful review containing only accepted keeps and no applicable omission SHALL produce no receipt, visible or hidden. For actual changes, unverified outcomes, relevant skips or failures, or an applicable omission reminder, the owner SHALL send one concise plugin-attributed receipt to the original agent's context excluding accepted keeps. This applies to manual and automatic reviews. A failure to record the review SHALL remain reportable even if every decision was KEEP. Delivery SHALL NOT request another main turn, claim user authorization, or instruct the main agent to perform operations already applied. Stored KEEP reasons SHALL NOT become original evidence or require rewriting historical reviews or receipts.

#### Scenario: Live board, replay and context agree
- **WHEN** a validated update changes task #7 to pending and adds dependency #4 while #9 is kept for a stated reason
- **THEN** the main `/todos`, later `todo list` and reloaded main branch show the same real update. The original agent receives the changed fields for #7, not #9's keep or the child's transcript. The branch records #9's accepted review and reason.

#### Scenario: Two reviews race or the branch changes
- **WHEN** two reflections refer to the same revision, and one commits a change before the other returns, or the owner moves to another branch
- **THEN** no stale write overwrites the new state, no duplicate success is claimed, and no old result is delivered to a different branch or session.

#### Scenario: A partial operation set or unavailable writer
- **WHEN** one operation succeeds and a later operation fails validation, or no supported parent writer is available
- **THEN** only verified successes are described as changes; rejected or unavailable operations are not marked done or counted as accepted review of those items. The main session remains usable.

#### Scenario: All eight decisions are accepted keeps
- **WHEN** the single review of eight overdue items accepts eight KEEP decisions and records them successfully
- **THEN** all eight reasons and accepted baselines are recorded internally, without a board mutation, context message or visible receipt
- **AND** replay preserves the baselines and any active evidence cutoffs, accepts older reviews without reasons and does not resend old receipts.

#### Scenario: Mixed maintenance and other findings
- **WHEN** #9 is returned from `in_progress` to `pending` with an updated description and #10 and #11 are kept
- **THEN** one receipt reports #9's actual changes only, while both KEEP reasons remain internal
- **AND** an unverified decision, skip, checkpoint failure or valid omission reminder alongside a KEEP is likewise reported without the accepted KEEP.
