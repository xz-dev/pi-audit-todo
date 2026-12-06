## MODIFIED Requirements

### Requirement: Review every due item or account for keeping it
The plugin SHALL retain each item's independent age since creation, last real change, or newer accepted review. Periodic eligibility begins strictly after 30 ordinary completed main loops **or** strictly after 30 minutes of accrued ordinary work. Eligibility is not itself a separate model call. The plugin SHALL require evidence for a real board change. A specific reason suffices for KEEP on a non-active item. An active KEEP, whether periodic or for concurrency, SHALL identify ongoing work and cite an original record for that item in its current active period, newer than its last accepted review's evidence cutoff if present. A KEEP advances the accepted baseline, not the mutation date. An `unverified` decision SHALL record that the question was asked, without accepting a review, renewing its evidence cutoff, changing the board or authorizing a status change. A board with no items creates no **item-level** review obligation; a due empty-board omission check does not need an item ID.

#### Scenario: Exact boundaries and independence
- **WHEN** A reaches exactly 30 loops and exactly 30 minutes since its baseline
- **THEN** it is not due; at 31 loops it is eligible for collection, and time strictly over 30 minutes can independently cause a check. Listing tasks, an identical write or an edit to B does not refresh A.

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

The owning session SHALL also check on positive multiples of thirty ordinary main loops counted from the branch's origin. It SHALL NOT reset the branch count on resume, dispatch historical checkpoints or round a recent activation backward to a past checkpoint. If the first new completed loop is also an absolute loop checkpoint, both triggers SHALL result in one check. A first ordinary-work deadline crossing SHALL check without a main loop. Manual checks and these independent triggers SHALL use the same eligibility, pending work and reservations. They SHALL NOT make an empty-board omission check due early. A check with no eligible demand SHALL start no inquiry. Model availability, a closed replayable parent prefix and owner authority are still required to dispatch.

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
- **WHEN** the branch stays at loop 467 and ordinary child work takes an item past its 30-minute work limit for the first time
- **THEN** the time trigger can dispatch it together with other accumulated demand at a safe anchor without waiting for the first new ordinary main loop or for 480. Idle time, private review time and cooldown expiry alone do not constitute new evidence about an unverified item.

#### Scenario: Explicit branch navigation and manual check remain independent
- **WHEN** the user explicitly selects a different branch or runs `/todo-audit` with eligible demand before the first new ordinary main loop
- **THEN** that trigger can check and dispatch eligible demand at a safe anchor without waiting for the initial check.

## ADDED Requirements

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
A due omission check SHALL assess whether the originating conversation establishes concrete unfinished work worth tracking. On a verified omission, the owner SHALL send the main agent an extension-attributed reminder identifying the missing work and asking it to add the TODO. The omission result SHALL NOT create or modify any TODO, request execution of the work, or start a new main turn. If nothing actionable remains, evidence is insufficient, the same omission has already been reported on the same evidence, or the result no longer applies to the current empty period, the owner SHALL send no omission reminder.

#### Scenario: A requested step was never tracked
- **WHEN** the user requested a fix and verification, the only TODO was the fix, and at the due check the original conversation establishes that verification is still outstanding
- **THEN** the main agent receives a reminder identifying verification as the missing TODO; the board stays unchanged unless the main agent acts.

#### Scenario: Empty is the correct state
- **WHEN** the due check finds only a fully answered question, finished work, or an optional suggestion the user never requested
- **THEN** no omission reminder is sent and no TODO is created.

#### Scenario: Recheck or stale reply
- **WHEN** a later check finds the same omission on the same evidence, including after resume, or the board refills before a private answer returns
- **THEN** no duplicate or stale reminder reaches the main agent.
