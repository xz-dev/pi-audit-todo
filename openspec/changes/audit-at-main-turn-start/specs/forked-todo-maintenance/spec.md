## MODIFIED Requirements

### Requirement: Review new active items at settled loop boundaries
The plugin SHALL record the settled `in_progress` identities on the selected branch after an ordinary main loop. Recording those identities SHALL NOT evaluate a trigger or request a review. At a check, a concurrency question SHALL cover the entire current active set once if it still has at least two members and a still-applicable new activation. It MUST NOT impose a maximum number of active tasks, revive transient activations or ask solely because a count remains high.

#### Scenario: Two new activations in a single loop
- **WHEN** one task stays active and two more enter `in_progress` in the same completed loop and remain active at the check
- **THEN** one inquiry requests one decision for each of the three IDs; it does not ask the same question twice.

#### Scenario: Threshold is inclusive and based on identities
- **WHEN** the set grows from one to two, or one member of an already reviewed pair is replaced by a new ID before the check
- **THEN** the current pair qualifies even though the latter change does not increase the active count.

#### Scenario: Transient activity and restored boards
- **WHEN** an activation disappears before the check, the final count is below two, or a covered active set is restored unchanged
- **THEN** that event alone causes no concurrency inquiry; independent periodic demand is still considered.

### Requirement: Private decisions and bounded authority
The review SHALL inherit the originating main session's source context and work privately without interrupting ordinary work. It SHALL return an evidence-backed KEEP, a specific proposed board operation, or unverified when neither is justified. If an active item is waiting, the reviewer SHALL propose pending and the known prerequisite or resumption condition.

#### Scenario: New activity exposes a forgotten old task
- **WHEN** a second task starts and the parent's record shows the older active task has stopped until tracked prerequisite #4 finishes
- **THEN** the reflection proposes setting the older task to `pending` and recording dependency #4, rather than forcing the second task off the board or justifying KEEP with the wait.

#### Scenario: Parallel work is justified
- **WHEN** each active task has a distinct evidenced activity that is genuinely underway
- **THEN** the plugin records why keeping the set is appropriate, identifies the tasks, and does not manufacture board edits.

#### Scenario: Missing evidence for one item does not decide its siblings
- **WHEN** one task in an otherwise valid parallel review lacks evidence and a different, independent task has an evidenced, guarded correction
- **THEN** the single receipt distinguishes the unverified finding from the applied correction; the first task acquires no accepted-review baseline
- **AND** the owner delivers that receipt once, not one continuation per finding.

#### Scenario: Mixed scope in a private review
- **WHEN** the private reviewer finds active and deferred deliverables in one item and an accurate correction would require creating another item
- **THEN** the receipt identifies the parts needing separation for the main agent, without creating tasks, marking the whole item paused or complete, or renewing the unsplit item as fully active.

### Requirement: Guard authoritative writeback and publish actual outcomes
Only the owning parent plugin SHALL apply a validated decision on the real parent TODO board after checking session, branch, revisions, scope, and TODO invariants. It SHALL reject stale, conflicting, and duplicate authority. The owner SHALL route each outcome independently and SHALL deliver at most one current nonempty receipt, steering a busy main agent or waking an idle one once.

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
- **THEN** all eight reasons and accepted baselines are recorded internally, without a board mutation, context message, visible receipt or wake
- **AND** replay preserves the baselines and any active evidence cutoffs, accepts older reviews without reasons, does not resend old receipts, and does not treat stored KEEP reasons as original evidence or rewrite historical reviews or receipts.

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
- **THEN** the agent receives the reminder once without the diagnostic, with one wake if idle, and resuming with the same evidence does not repeat it
- **AND** the UI failure does not copy the diagnostic into model context, suppress or duplicate the receipt, change the board, or restart the review.

#### Scenario: A busy parent receives a receipt
- **WHEN** a current finding is ready while the parent is executing a tool batch
- **THEN** one steering delivery inserts the receipt at a native boundary without splitting the batch or starting a parallel parent run.

#### Scenario: A private job outlives the final answer
- **GIVEN** a private review was admitted at an earlier start and main has since become idle
- **WHEN** its valid reportable result arrives without further user input
- **THEN** one ordinary main request receives the receipt
- **AND** neither a duplicate callback nor the resulting turn start reopens that same audit solely because the receipt arrived, and the receipt does not wait for user input, claim user authorization, or ask the agent to repeat an applied operation.

### Requirement: Scope follow-up requests to the reported outcomes
For both automatic and manual reviews, the owner SHALL tell the main agent which changes already took effect and which findings require action. The receipt SHALL assign instructions to the relevant items by outcome, not by review trigger. It SHALL give shared instructions once per group of affected items and state once that the audit grants no new authority. A continuation for the receipt SHALL NOT deny that follow-up is requested or expand the user's instructions.

#### Scenario: Two tasks lack evidence of parallel activity
- **WHEN** a combined maintenance and parallel review cannot establish current activity for #42 and #43
- **THEN** one receipt identifies what is unknown for each task and gives one set of instructions for both to verify progress, continue authorized work where possible and correctly track paused work
- **AND** the receipt neither demands simultaneous execution nor assumes either task has stopped.

#### Scenario: Only part of a task can proceed
- **WHEN** the review finds that parser work on #5 is active but integration waits for #4
- **THEN** the receipt identifies both portions and asks the main agent to track them separately, keeping the active work `in_progress` and the deferred work `pending` with its prerequisite
- **AND** the audit does not create the split or mark the entire item paused or complete.

#### Scenario: A pending item has an uncertain prerequisite
- **WHEN** a periodic review cannot verify why a pending task is waiting
- **THEN** the receipt asks the agent to check the missing fact without instructing it to start the task solely because evidence is missing. Missing evidence is not proof of inactivity, completion, or a reason to restart work.

#### Scenario: Applied changes need no repetition
- **WHEN** a manual review only changes #9 from `in_progress` to `pending` because it depends on #4
- **THEN** the receipt identifies the applied change and reason without asking the agent to repeat the update, retry a write or resume #9.

#### Scenario: Mixed results need distinct actions
- **WHEN** a review applies a change to #9, lacks evidence for #10, cannot confirm whether a write to #11 persisted, keeps #12 and skips stale #13
- **THEN** one visible receipt reports #9 as applied, requests progress verification for #10 and asks the agent to check the persisted board for #11
- **AND** the receipt limits retry guidance to #11 and makes retry conditional on the change still being missing and valid
- **AND** it states the authority boundary once, omits #12 and #13, and requests only one continuation.

### Requirement: Check on attachment, absolute loop checkpoints and independent work deadlines
Only an owning main agent's real ordinary turn_start, including a tool-driven next turn, SHALL evaluate and admit a new automatic inquiry. It SHALL use the closed completed-work prefix and SHALL NOT count the starting turn, open a turn just to check, or await it. Non-start events, including turn_end, SHALL only record facts or invalidate authority. They SHALL NOT evaluate, retain, or dispatch an automatic check, and SHALL NOT block cancellation, delivery, bounded recovery, or /todo-audit.

#### Scenario: No startup audit while idle or after an aborted first loop
- **WHEN** the owner attaches with eligible work but no new complete ordinary main loop
- **THEN** attachment, idle, failed, aborted and incomplete work do not satisfy the initial check
- **AND** completing the first valid loop only records work; the next main start checks the current board once.

#### Scenario: First loop on an empty board
- **WHEN** a new conversation finishes its first ordinary main loop with an empty board and continues
- **THEN** the initial check at the next start launches no inquiry.

#### Scenario: Terminal checkpoint without a next turn
- **GIVEN** a valid board question and no outstanding audit
- **WHEN** the final answer closes loop 30 and main settles without another turn
- **THEN** neither the end nor later idle callbacks evaluate the automatic trigger, retain a decision or issue a private request.

#### Scenario: Activity at loops 18, 19 and 20
- **WHEN** tasks become active in loops 18, 19, 20 and 30 and remain active as the tool-driven next turn starts
- **THEN** the start observing 30 completions asks once for all four IDs, with no per-activation calls and no request at loop 30 end.

#### Scenario: Resume at 467, including repeated attachment
- **WHEN** a branch resumes at 467 completed loops with eligible work and no other trigger
- **THEN** the start observing 468 completions checks first and the start observing 480 checks the absolute grid
- **AND** repeated attachment does not replay checkpoints or duplicate an unchanged question.

#### Scenario: Initial check and periodic checkpoint coincide
- **WHEN** the owner resumes at 479, finishes an ordinary loop and starts another
- **THEN** the initial and loop-480 checks produce one collection without shifting later checkpoints.

#### Scenario: Child work while the foreground is waiting
- **WHEN** the branch stays at 467 loops and ordinary child work advances the clock from 30 to 40 minutes with an item last changed at minute zero
- **THEN** exactly 30 minutes is insufficient and neither the child nor a timer evaluates or dispatches an audit
- **AND** the next eligible main start considers the minute-40 crossing with current work. Idle time, private work and cooldown expiry are not new evidence.

#### Scenario: Adjacent deadlines across different turns
- **WHEN** A, B, C and D become time-eligible at minutes 31, 33, 36 and 39 without another checkpoint
- **THEN** the first permitted main start at or after accrued minute 40 asks once for `{A,B,C,D}`, not once per deadline.

#### Scenario: Either grid collects both types of demand
- **WHEN** a start observes 90 completed loops and minute 35, with A due by time at 31 and B due by loop age
- **THEN** the loop check collects both; accepted unchanged items are not repeated at minute 40
- **AND** if the start instead observes loop 90 and minute 40 together, both crossings yield at most one private inquiry.

#### Scenario: A pause or resume does not move the grid
- **WHEN** a branch pauses at 36 minutes of accrued work and resumes after an hour offline
- **THEN** the next time boundary remains 40 accrued minutes, not 46. The initial check does not change that grid.

#### Scenario: Missed checkpoints accumulate work rather than requests
- **WHEN** checks are blocked at minutes 40 and 50 and a permitted main turn starts at 53
- **THEN** one inquiry covers all still-eligible work including later arrivals, without replaying two checks or waiting for 60. After failure the same rule applies at a start permitted by backoff.

#### Scenario: Explicit branch navigation and manual check remain independent
- **WHEN** the user explicitly selects a different branch before a new main loop
- **THEN** navigation alone does not check or dispatch; the next main start can consider the selected branch
- **AND** an explicit `/todo-audit` can check eligible work immediately at a safe anchor without bypassing reservations or repeating covered work.

#### Scenario: Staggered deadlines during generation and a long tool wait
- **WHEN** loop 89 spans the minute-90 boundary and eight items #9, #10, #11, #12, #13, #16, #17 and #20 become eligible before it closes just short of minute 100
- **THEN** generation, tool execution and turn end evaluate no automatic trigger despite an older usable prefix
- **AND** at the next main start one private inquiry covers all eight still-eligible IDs once, including the completed tool result in its source.

#### Scenario: A delayed check sees the final board even without a long-running tool
- **WHEN** #9 and #10 become eligible after minute 90 during generation, a provider attempt retries, #11 becomes eligible before loop 109 closes at minute 96, and loop 110 crosses minute 100 with no other trigger
- **THEN** neither the retry nor either end dispatches; the next start considers all three together
- **AND** if #11 was edited and is no longer due, only #9 and #10 are included.

#### Scenario: A previous inquiry finishes during a new turn
- **WHEN** A's already admitted inquiry finishes while B and C become eligible across a work checkpoint in an open foreground turn
- **THEN** A can publish its own result but its completion cannot evaluate or dispatch another check. The next permitted start considers B and C together without overlapping A.

#### Scenario: Deferred work loses authority
- **WHEN** the owner aborts, cancels, changes branch, clears the board or receives new human input before a check can launch
- **THEN** no old decision survives or dispatches on the interrupted turn's authority. Later checks use the current authorized branch and existing cancellation backoff.

#### Scenario: Absolute grids are handled once
- **WHEN** an authorized start observes completed loops and accrued ordinary work on the selected branch
- **THEN** it checks crossed positive multiples of 30 completed ordinary loops and of 10 minutes of accrued work, using absolute totals rather than time since dispatch or item age
- **AND** overlapping main and child work counts once, while idle time, downtime, and private audit work do not, and resume does not reset either grid or replay a handled checkpoint
- **AND** either grid collects every currently eligible item question in one coincident collection, and a blocked check is reconsidered only from current facts at a later start, with no retained trigger, job, or frozen item list.

#### Scenario: An omission-only opportunity does not move item maintenance
- **WHEN** the only due automatic question at a start is an omission, or the only due question is an item check
- **THEN** the omission does not advance the item checkpoint and the item check does not make an omission due
- **AND** no eligible question produces no inquiry, and a manual check shares eligibility, reservations, backoff, and deduplication without making an omission due early.

### Requirement: Accumulate one unsplit question per dispatch
The owner SHALL derive the union of still-applicable questions from live facts at the first permitted main start or explicit check, and SHALL ask once per ID in one private inquiry. It SHALL NOT queue automatic decisions or snapshots, split that union, or run two logical inquiries at once. A valid decision SHALL produce at most one parent receipt of actual outcomes. Bounded retries of the same inquiry are not new batches.

#### Scenario: Missed windows accumulate items, not jobs
- **WHEN** #2 and #3 qualify at loop 30, #4 qualifies at 60, and the first start with a usable prefix observes 67 completed loops
- **THEN** exactly one inquiry asks for `{2,3,4}` without waiting for 90. An ID needed for both concurrency and periodic maintenance occurs once.

#### Scenario: More than two legacy batches
- **WHEN** 37 distinct items are eligible at dispatch and the first answer is valid
- **THEN** one private initial prompt requests all 37, not 16+16+5 calls, with at most one board receipt. An inability to fit the full question is a visible failure, not permission to omit items or secretly split it.

#### Scenario: New demand during a successful inquiry
- **WHEN** an inquiry for A and B is running and C and D become eligible across a checkpoint
- **THEN** its anchor and question remain frozen, and no second inquiry starts. After a valid result for A and B, the next permitted start covers both C and D without re-asking A and B solely because C and D arrived.

#### Scenario: New demand during repeated failure
- **WHEN** the admitted inquiry for A and B exhausts its bounded recovery before handing off a decision, and C and D accrue before the next permitted admission
- **THEN** no result from the failed inquiry is applied. The first permitted start after backoff considers all still-applicable members of `{A,B,C,D}` once, without a retry queue or a hot retry loop.

#### Scenario: Demand becomes stale or loses authority
- **WHEN** an item changes revision or a concurrency reason disappears before dispatch, or the owner cancels, changes branch, clears the board or receives new human input while a review is in flight
- **THEN** no stale request gains writeback or publication authority. Reconcile remaining demand from the authorized current branch; do not drain a cancelled queue into it. An independently due terminal revision is not dropped just because it stopped being active.

### Requirement: Check for omissions during continuous empty-board periods
The owner SHALL treat a board as empty for omission checks exactly when it has no pending or in_progress items. Only at an ordinary main start SHALL the owner apply that continuous empty period's 10-loop boundary and later half-interval schedule. Only completed ordinary main loops advance it. A pending or in-progress item ends the period, and resume SHALL NOT replay missed checks or restart the wait.

#### Scenario: New conversation never creates an item
- **WHEN** a new conversation remains empty with a normal interval of 30 loops
- **THEN** omission checks occur at starts observing 10, 25, 40 and 55 completed loops, not 1, 9 or merely 30
- **AND** with the normal interval changed to 60, the same schedule is 10, 40 and 70 completed loops. Completed or deleted rows do not make the board nonempty. The period starts at branch origin when nothing was tracked, and it is not an absolute branch checkpoint.

#### Scenario: Refilling and draining the board
- **WHEN** a pending item exists at loop 10 and the last unfinished item becomes completed at the end of loop 42
- **THEN** there is no omission check at 10 and the next eligible starts observe 52 and 67 completed loops
- **AND** if an item enters `pending` or `in_progress` before the first such start, the check is cancelled; the next drain starts another full 10-loop wait.

#### Scenario: Resume without spending or resetting the wait
- **WHEN** the owner resumes after nine completed loops of emptiness, waits idle, then completes one ordinary main loop with the board still empty
- **THEN** neither attachment, idle nor the tenth completion evaluates or launches an omission inquiry. The next main start checks once if still empty.

#### Scenario: Terminal revisions still get their own review
- **WHEN** an omission check and review of an overdue completed revision are eligible at the same dispatch
- **THEN** one private inquiry covers both questions. An empty board alone neither settles that revision nor authorizes an item mutation.

### Requirement: Remind the main agent only about evidenced omissions
A due omission check SHALL decide whether the conversation shows concrete unfinished work worth tracking. A verified omission SHALL appear once as an extension-attributed reminder in the single agent receipt, and delivery SHALL steer busy main or wake idle main once. The reminder SHALL NOT create or modify a TODO, execute the work, or grant new authority. Insufficient, duplicate, or inapplicable results SHALL NOT send a reminder or a wake.

#### Scenario: A requested step was never tracked
- **WHEN** the user requested a fix and verification, the only TODO was the fix, and the current evidence establishes that verification is still outstanding
- **THEN** the main agent receives a reminder to add the verification TODO and to perform the verification if still authorized and feasible
- **AND** receipt delivery steers a busy agent or wakes an idle agent once, but the audit runs no verification and leaves the board unchanged unless the main agent acts.

#### Scenario: Missing work depends on an external fixture
- **WHEN** the user requested integration testing but the required fixture is unavailable and the unfinished step is untracked
- **THEN** the reminder asks the main agent to add the pending TODO and record the missing fixture as the resumption condition, without asking it to bypass the blocker.

#### Scenario: Empty is the correct state
- **WHEN** the due check finds only a fully answered question, finished work, or an optional suggestion the user never requested
- **THEN** no omission reminder is sent, no continuation is requested and no TODO is created.

#### Scenario: Recheck or stale reply
- **WHEN** a later check finds the same omission on the same evidence, including after resume, or the board refills before a private answer returns
- **THEN** no duplicate or stale reminder reaches or wakes the main agent.

## ADDED Requirements

### Requirement: A private child cannot act for the parent
A private child SHALL NOT create split tasks, mutate the parent directly, delegate execution, or publish its transcript as a result. The parent SHALL apply only operations that pass existing write guards. Count, age, or the child model's opinion alone SHALL NOT authorize completion, cancellation, scope expansion, or task execution.

#### Scenario: The child proposes and the parent guards the write
- **WHEN** the private reviewer proposes a board operation
- **THEN** the parent applies it only through existing write guards, and count, age, or the child's opinion alone does not authorize completion, cancellation, scope expansion, or execution
- **AND** the child does not create tasks, mutate the parent directly, delegate execution, or publish its transcript.
